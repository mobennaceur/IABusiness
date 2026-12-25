import { z } from 'zod';
import { AUDIT_AXES, RECO_STATUSES, SEVERITIES, type RecoStatus } from '@shared/domain.ts';
import { addBusinessDays, dayOf, minDay, today } from '@shared/dates.ts';
import { ofName, plural } from '@shared/format.ts';
import { AUDIT_SYSTEM, auditSchema, inert, attr, packed } from '@engine/ai/prompts.ts';
import { auditByRules, scoreAudit, type AuditFinding, type AuditInput } from '@engine/audit/rules.ts';
import { jaccard, quoteFound, stems, truncate } from '@engine/text.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { enqueue, FatalJobError, type JobEnd, type JobHandler } from '../kernel/jobs.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { notify, settle } from '../kernel/notify.ts';
import { route, type Host, type Route } from '../kernel/route.ts';
import { affairName } from './affairs.ts';
import { orRules } from './ai/gateway.ts';
import { MODES } from './analysis.ts';
import { loadFindings, loadPlan, PERSON } from './common.ts';
import { retainedLessons } from './knowledge.ts';
import { completeGate } from './lifecycle.ts';

export async function auditInput(db: Db, affairId: string): Promise<AuditInput> {
  const a = await affairName(db, affairId),
    findings = await loadFindings(db, affairId),
    { edges } = (await loadPlan(db, [affairId])).get(affairId)!;
  const tasks = await db.q<any>(
    `select t.id, t.code, t.title, t.kind, t.gate, t.status, t.assignee_id, u.first_name || ' ' || u.last_name as assignee_name, t.acceptance, t.start_on, t.due_on, t.effort_days, t.progress, coalesce((select array_agg(finding_id) from task_findings x where x.task_id = t.id), '{}') as finding_ids from tasks t left join users u on u.id = t.assignee_id where t.affair_id = $1 and t.parent_id is null and coalesce(t.gate, '') not in ('audit', 'validation', 'proposition', 'remise') and coalesce(t.family, '') not in ('Chiffrage', 'Proposition')`,
    [affairId],
  );
  const deliverables = await db.q<any>(
    `select d.id, d.title, d.section, d.status, d.required, d.task_id, t.code as task_code, coalesce((select v.content from deliverable_versions v where v.deliverable_id = d.id order by v.version desc limit 1), '') as content from deliverables d join tasks t on t.id = d.task_id where d.affair_id = $1 and t.status <> 'annulee' order by t.position, d.position`,
    [affairId],
  );
  const settled = new Set(
    (
      await db.q<any>(`select finding_id from client_questions where affair_id = $1 and status in ('posee', 'repondue') and finding_id is not null`, [
        affairId,
      ])
    ).map((x) => x.findingId as string),
  );
  const missions = ['regie', 'hybride'].includes(a.serviceType)
    ? await db.q<any>(
        `select m.id, m.title, m.headcount, coalesce((select jsonb_agg(jsonb_build_object('name', k.first_name || ' ' || k.last_name, 'confirmed', k.availability = 'confirmee', 'rateGap', coalesce(x.proposed_rate, k.daily_rate) - m.rate_ceiling, 'late', coalesce(k.available_from > m.start_on, false))) from candidacies x join consultants k on k.id = x.consultant_id where x.mission_id = m.id and x.status in ('shortlist', 'en_validation', 'valide')), '[]') as shortlisted from missions m where m.affair_id = $1`,
        [affairId],
      )
    : undefined;
  return {
    clientName: a.clientName,
    serviceType: a.serviceType,
    today: today(),
    dueDay: a.dueAt ? dayOf(a.dueAt) : null,
    findings,
    tasks,
    edges,
    deliverables,
    settled,
    missions,
    lessons: await retainedLessons(db, affairId),
  };
}
export async function runAudit(host: Host, auditId: string, report: (p: number, s: string) => Promise<void> = async () => {}): Promise<void> {
  const db = host.db,
    q = await db.one<any>(`select * from quality_audits where id = $1`, [auditId]);
  if (!q) throw new FatalJobError('Audit supprimé.');
  await db.update('quality_audits', auditId, { status: 'en_cours' });
  await report(20, 'Contrôle de couverture et de cohérence');
  const input = await auditInput(db, q.affairId),
    rules = auditByRules(input).map((f) => ({ ...f, origin: 'regles' }));
  let all: (AuditFinding & { origin: string })[] = rules,
    engine = 'regles',
    model: string | null = null;
  const stats: Record<string, unknown> = { regles: rules.length, contributions: input.deliverables.filter((d) => d.content).length };
  const deep = await orRules(host, q.engine, 'audit', async () => {
    await report(45, 'Relecture par le modèle');
    const texts = input.deliverables.filter((d) => d.content.trim()),
      r = await host.ai.run(db, {
        purpose: 'audit',
        system: AUDIT_SYSTEM,
        schema: auditSchema,
        effort: 'high',
        affairId: q.affairId,
        userId: q.createdBy,
        context: `<exigences client="${attr(input.clientName)}">\n${input.findings.map((f) => `${f.code} [${f.category}, ${f.obligation}] ${inert(f.title)} : ${inert(f.statement)}`).join('\n')}\n</exigences>\n<contributions>\n${texts.map((d) => `<contribution id="${d.id}" titre="${attr(d.title)}" rubrique="${attr(d.section ?? '')}">\n${inert(d.content)}\n</contribution>`).join('\n')}\n</contributions>`,
        prompt: `Audite ce dossier avant chiffrage.\n<planning>${packed(input.tasks.map((t) => ({ code: t.code, titre: t.title, statut: t.status, responsable: t.assigneeName, echeance: t.dueOn })))}</planning>\n<deja_releve>${packed(rules.slice(0, 40).map((x) => x.problem))}</deja_releve>${input.lessons?.length ? `\n<enseignements_retenus>${packed(input.lessons.map((l) => `${l.title} : ${l.content}`))}</enseignements_retenus>` : ''}`,
      });
    model = r.model;
    engine = 'claude';
    const by = new Map(input.deliverables.map((d) => [d.id, d])),
      codes = new Map(input.findings.map((f) => [f.code, f])),
      extra: typeof all = [];
    let dropped = 0;
    for (const x of r.data.anomalies) {
      const d = x.objet ? by.get(x.objet) : null,
        f = x.objet ? codes.get(x.objet) : null;
      if (x.passage && !(d ? [d] : texts).some((y) => quoteFound(x.passage!, y.content))) {
        dropped++;
        continue;
      } // passage introuvable : anomalie non retenue
      if (
        rules.some(
          (y) =>
            y.axis === x.axe &&
            ((x.passage && y.passage && jaccard(stems(y.passage), stems(x.passage)) > 0.7) || jaccard(stems(y.problem), stems(x.probleme)) > 0.6),
        )
      )
        continue;
      extra.push({
        axis: x.axe,
        rule: 'claude',
        severity: x.criticite,
        objectType: d ? 'livrable' : f ? 'exigence' : null,
        objectId: d?.id ?? f?.id ?? null,
        objectLabel: d?.title ?? (f ? `${f.code} ${f.title}` : 'Ensemble du dossier'),
        passage: x.passage,
        problem: x.probleme,
        suggestion: x.proposition,
        rationale: x.justification,
        origin: 'claude',
      });
    }
    all = [...rules, ...extra].sort(
      (a, b) => ['bloquante', 'majeure', 'mineure'].indexOf(a.severity) - ['bloquante', 'majeure', 'mineure'].indexOf(b.severity),
    );
    Object.assign(stats, { claude: extra.length, citationsRefusees: dropped });
  });
  if (deep.reason) stats.repli = deep.reason;
  const { score, axes } = scoreAudit(all);
  await db.tx(async (t) => {
    // Une recommandation déjà refusée avec motif n'est pas reproposée à l'identique.
    const refused = await t.q<any>(`select f.rule, f.object_id, f.problem from quality_findings f where f.affair_id = $1 and f.status = 'refusee'`, [
        q.affairId,
      ]),
      keep = all.filter(
        (x) => !refused.some((r) => r.rule === x.rule && r.objectId === x.objectId && jaccard(stems(r.problem), stems(x.problem)) > 0.8),
      );
    await t.insert(
      'quality_findings',
      keep.map((x, position) => ({ id: newId('rec'), auditId, affairId: q.affairId, position, ...x })),
    );
    await t.update('quality_audits', auditId, {
      status: 'termine',
      engine,
      model,
      score,
      axes,
      stats: { ...stats, ecarteesPrecedemment: all.length - keep.length },
      finishedAt: new Date().toISOString(),
    });
    const a = await affairName(t, q.affairId);
    await journal(t, SYSTEM, {
      action: 'auditer',
      objectType: 'audit',
      objectId: auditId,
      affairId: q.affairId,
      summary: `Audit ${q.number} : score ${score}, ${keep.length} recommandations`,
      details: { axes, ...stats },
    });
    await notify(t, [a.ownerId, q.createdBy], {
      kind: 'audit',
      title: `Audit terminé sur ${a.reference}, score ${score}`,
      body: `${plural(keep.filter((x) => x.severity === 'bloquante').length, 'anomalie bloquante', 'anomalies bloquantes')}`,
      link: `/affaires/${q.affairId}/audit`,
      affairId: q.affairId,
    });
  });
}
export const auditJobs: Record<string, JobHandler> = { audit: (host, job, report) => runAudit(host, job.payload.auditId, report) };
export const auditEnds: Record<string, JobEnd> = {
  audit: async (host, job, message) => {
    await host.db.q(
      `update quality_audits set status = 'echec', error = $2, finished_at = now() where id = $1 and status in ('en_attente', 'en_cours')`,
      [job.payload.auditId, message.slice(0, 500)],
    );
  },
};

export const qualityRoutes: Route[] = [
  route({
    method: 'POST',
    path: '/affaires/:affairId/audits',
    tag: 'Audit qualité',
    summary: 'Lancer un audit du dossier',
    access: { affaire: 'audit.lancer' },
    body: z.object({ engine: z.enum(MODES).default('auto') }),
    async handler(c) {
      if (['qualification', 'analyse'].includes(c.affair.stage)) throw conflict('Le dossier n’a pas encore de contribution à auditer.');
      if (await c.db.one(`select 1 from quality_audits where affair_id = $1 and status in ('en_attente', 'en_cours')`, [c.affair.id]))
        throw conflict('Un audit est déjà en cours.');
      const number = ((await c.db.one<any>(`select max(number) as n from quality_audits where affair_id = $1`, [c.affair.id]))?.n ?? 0) + 1,
        id = newId('aud');
      await c.db.insert('quality_audits', { id, affairId: c.affair.id, number, engine: c.body.engine, createdBy: c.user.id });
      return { id, jobId: await enqueue(c.db, 'audit', { auditId: id }, { affairId: c.affair.id, userId: c.user.id }) };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/audits',
    tag: 'Audit qualité',
    summary: 'Lire les audits et le plan d’amélioration',
    access: { affaire: ['audit.lancer', 'audit.decider', 'chiffrage.valider'] },
    async handler(c) {
      const audits = await c.db.q<any>(
        `select q.*, ${PERSON('u', 'author')} from quality_audits q left join users u on u.id = q.created_by where q.affair_id = $1 order by q.number desc`,
        [c.affair.id],
      );
      const findings = audits[0]
        ? await c.db.q<any>(
            `select f.*, ${PERSON('u', 'decider')}, t.code as task_code, t.status as task_status from quality_findings f left join users u on u.id = f.decided_by left join tasks t on t.id = f.task_id where f.audit_id = $1 order by f.position`,
            [audits[0].id],
          )
        : [];
      const live = scoreAudit(findings.filter((f) => ['ouverte', 'acceptee', 'modifiee'].includes(f.status)));
      return { audits, findings, live: audits[0]?.status === 'termine' || audits[0]?.status === 'clos' ? live : null };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/audits/:auditId/recommandations/:recoId',
    tag: 'Audit qualité',
    summary: 'Accepter, modifier ou refuser une recommandation',
    access: { affaire: 'audit.decider' },
    body: z.object({
      status: z.enum(['acceptee', 'modifiee', 'refusee', 'traitee', 'ouverte']),
      text: z.string().trim().max(3000).optional(),
      note: z.string().trim().max(1000).optional(),
      createTask: z.boolean().default(false),
      /** Transmet la demande de refus à une direction, quand on ne peut pas refuser soi-même. */ ask: z.boolean().default(false),
    }),
    async handler(c) {
      const f = await c.db.one<any>(
          `select f.*, q.status as audit_status, q.number from quality_findings f join quality_audits q on q.id = f.audit_id where f.id = $1 and f.audit_id = $2 and f.affair_id = $3`,
          [c.params.recoId, c.params.auditId, c.affair.id],
        ),
        b = c.body;
      if (!f) throw notFound('Recommandation');
      if (f.auditStatus === 'clos') throw conflict('Cet audit est clos. Lancez-en un nouveau.');
      if (b.status === 'refusee' && (!b.note || b.note.length < 8)) throw invalid('Un refus doit être justifié.');
      if (b.status === 'refusee' && f.severity === 'bloquante' && !c.can('affaire.deroger')) {
        if (!b.ask) throw forbidden('Le refus d’une anomalie bloquante relève d’une direction. Transmettez-lui la demande.');
        const who = `${c.user.firstName} ${c.user.lastName}`,
          heads = await c.db.q<any>(
            `select d.director_id as id from affairs a join divisions d on d.id = a.division_id where a.id = $1 union select u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.key = 'direction_commerciale' and u.active`,
            [c.affair.id],
          );
        await c.db.update('quality_findings', f.id, { decisionNote: `Refus demandé par ${who} : ${b.note}` });
        await notify(
          c.db,
          heads.map((x) => x.id),
          {
            kind: 'audit',
            title: `Refus d’une anomalie bloquante demandé sur ${c.affair.reference}`,
            body: `${f.problem} Motif ${ofName(who)} : ${b.note}`,
            link: `/affaires/${c.affair.id}/audit`,
            affairId: c.affair.id,
            awaits: `anomalie:${f.id}`,
          },
          c.user.id,
        );
        await journal(
          c.db,
          c.user,
          {
            action: 'demander',
            objectType: 'recommandation',
            objectId: f.id,
            affairId: c.affair.id,
            summary: `Refus d’une anomalie bloquante demandé à la direction : ${f.problem}`.slice(0, 240),
            details: { motif: b.note },
          },
          c.requestId,
        );
        return { taskId: f.taskId, asked: true };
      }
      // Dire qu'une anomalie bloquante est traitée ne suffit pas : le contrôle est rejoué, ou une nouvelle version du texte doit exister.
      if (b.status === 'traitee' && f.severity === 'bloquante' && !(c.can('affaire.deroger') && (b.note ?? '').length >= 8)) {
        const audit = await c.db.one<any>(`select finished_at from quality_audits where id = $1`, [f.auditId]),
          still =
            f.origin === 'regles'
              ? auditByRules(await auditInput(c.db, c.affair.id)).some(
                  (x) => x.rule === f.rule && x.objectId === f.objectId && jaccard(stems(x.problem), stems(f.problem)) > 0.8,
                )
              : f.objectType === 'livrable' &&
                !(await c.db.one(`select 1 from deliverable_versions where deliverable_id = $1 and created_at > $2`, [
                  f.objectId,
                  audit!.finishedAt,
                ]));
        if (still)
          throw conflict(
            f.origin === 'regles'
              ? 'Le contrôle relève encore cette anomalie : corrigez la contribution, ou transmettez la demande de refus à une direction.'
              : 'Aucune nouvelle version de la contribution depuis l’audit : corrigez-la avant de déclarer l’anomalie traitée.',
          );
      }
      if (b.status === 'modifiee' && !b.text) throw invalid('Indiquez la correction retenue.');
      await settle(c.db, `anomalie:${f.id}`);
      let taskId = f.taskId as string | null;
      if (b.createTask && ['acceptee', 'modifiee'].includes(b.status) && !taskId) {
        const link =
            f.objectType === 'livrable'
              ? await c.db.one<any>(
                  `select t.id, t.activity_id, t.assignee_id from deliverables d join tasks t on t.id = d.task_id where d.id = $1`,
                  [f.objectId],
                )
              : f.objectType === 'tache'
                ? await c.db.one<any>(`select id, activity_id, assignee_id from tasks where id = $1`, [f.objectId])
                : null,
          n = await c.db.one<any>(
            `select coalesce(max(substring(code from '\\d+')::int), 0) + 1 as n, coalesce(max(position), 0) + 1 as p from tasks where affair_id = $1 and code ~ '^T\\d+$'`,
            [c.affair.id],
          ),
          now = today(),
          due = c.affair.dueAt ? minDay(addBusinessDays(now, 2), dayOf(c.affair.dueAt)) : addBusinessDays(now, 2);
        taskId = newId('tch');
        await c.db.insert('tasks', {
          id: taskId,
          affairId: c.affair.id,
          code: `T${String(n!.n).padStart(2, '0')}`,
          kind: 'tache',
          phase: 'consolidation',
          family: 'Correction d’audit',
          title: truncate(`Corriger : ${f.problem}`, 140),
          description: b.text ?? f.suggestion,
          rationale: `Recommandation de l’audit ${f.number}. ${f.rationale}`,
          activityId: link?.activityId ?? null,
          assigneeId: link?.assigneeId ?? c.affair.ownerId,
          priority: f.severity === 'bloquante' ? 'P1' : f.severity === 'majeure' ? 'P2' : 'P3',
          startOn: now,
          dueOn: due,
          effortDays: 0.5,
          acceptance: [{ text: 'La correction est visible dans la contribution concernée', done: false }],
          origin: f.origin,
          originRef: { audit: f.auditId, recommandation: f.id, after_audit: 'true' },
          position: n!.p,
          createdBy: c.user.id,
        });
        await notify(
          c.db,
          [link?.assigneeId ?? c.affair.ownerId],
          {
            kind: 'tache',
            title: `Correction demandée par l’audit sur ${c.affair.reference}`,
            body: f.problem,
            link: `/affaires/${c.affair.id}/taches?tache=${taskId}`,
            affairId: c.affair.id,
          },
          c.user.id,
        );
      }
      await c.db.update(
        'quality_findings',
        f.id,
        b.status === 'ouverte'
          ? { status: 'ouverte', decisionText: null, decisionNote: null, decidedBy: null, decidedAt: null }
          : {
              status: b.status,
              decisionText: b.text ?? f.decisionText,
              decisionNote: b.note ?? f.decisionNote,
              decidedBy: c.user.id,
              decidedAt: new Date().toISOString(),
              taskId,
            },
      );
      await journal(
        c.db,
        c.user,
        {
          action: 'decider',
          objectType: 'recommandation',
          objectId: f.id,
          affairId: c.affair.id,
          summary:
            `Recommandation ${SEVERITIES[f.severity as keyof typeof SEVERITIES].toLowerCase()} ${RECO_STATUSES[b.status as RecoStatus].toLowerCase()} : ${f.problem}`.slice(
              0,
              240,
            ),
          details: b,
        },
        c.requestId,
      );
      return { taskId };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/audits/:auditId/cloture',
    tag: 'Audit qualité',
    summary: 'Clore l’audit',
    access: { affaire: 'audit.lancer' },
    async handler(c) {
      const q = await c.db.one<any>(`select * from quality_audits where id = $1 and affair_id = $2`, [c.params.auditId, c.affair.id]);
      if (!q) throw notFound('Audit');
      if (q.status !== 'termine') throw conflict(q.status === 'clos' ? 'Cet audit est déjà clos.' : 'Cet audit n’est pas terminé.');
      const open = await c.db.one<any>(
        `select count(*) filter (where status = 'ouverte')::int as undecided, count(*) filter (where severity = 'bloquante' and status in ('acceptee', 'modifiee'))::int as blocking from quality_findings where audit_id = $1`,
        [q.id],
      );
      if (open!.undecided) throw conflict(`${plural(open!.undecided, 'recommandation attend', 'recommandations attendent')} une décision.`);
      if (open!.blocking)
        throw conflict(
          `${plural(open!.blocking, 'anomalie bloquante acceptée n’est pas encore traitée', 'anomalies bloquantes acceptées ne sont pas encore traitées')}.`,
        );
      const rest = await c.db.q<any>(`select axis, severity from quality_findings where audit_id = $1 and status in ('acceptee', 'modifiee')`, [
          q.id,
        ]),
        { score, axes } = scoreAudit(rest);
      await c.db.update('quality_audits', q.id, {
        status: 'clos',
        closedAt: new Date().toISOString(),
        closedBy: c.user.id,
        stats: { ...q.stats, scoreInitial: q.score },
        score,
        axes,
      });
      await completeGate(c.db, c.affair.id, 'audit', c.user.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'clore',
          objectType: 'audit',
          objectId: q.id,
          affairId: c.affair.id,
          summary: `Audit ${q.number} clos, score ${score} (${Object.entries(axes)
            .map(([k, v]) => `${AUDIT_AXES[k as keyof typeof AUDIT_AXES].label.toLowerCase()} ${v}`)
            .join(', ')})`,
        },
        c.requestId,
      );
      return { score };
    },
  }),
];
