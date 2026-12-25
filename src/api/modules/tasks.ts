import { z } from 'zod';
import { DELIVERABLE_STATUSES, PHASES, SECTIONS, TASK_STATUSES, type Phase, type Section, type TaskStatus } from '@shared/domain.ts';
import { addBusinessDays, dayOf, formatDay, maxDay, today } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import type { Permission } from '@shared/permissions.ts';
import { DRAFT_SYSTEM, draftSchema, REWRITE_SYSTEM, rewriteSchema, TASKS_SYSTEM, tasksSchema, inert, attr, packed } from '@engine/ai/prompts.ts';
import { skillsAsked } from '@engine/capabilities.ts';
import { buildPlan, durationOf, type DraftTask } from '@engine/planning/packages.ts';
import { CycleError, project, schedule, topological } from '@engine/planning/schedule.ts';
import { containment, stems, truncate } from '@engine/text.ts';
import { firmTask, rightsOn, visibleSql } from '../kernel/access.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { enqueue, FatalJobError, type JobHandler } from '../kernel/jobs.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { meter } from '../kernel/tenancy.ts';
import { canMail, postMail } from '../kernel/mail.ts';
import { notify, settle } from '../kernel/notify.ts';
import { patchOf, route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { affairName } from './affairs.ts';
import { orRules } from './ai/gateway.ts';
import { suggestPeople } from './insights.ts';
import { closedFindings, openBrief, fieldNames, loadFindings, loadPlan, PERSON } from './common.ts';
import { retainedLessons } from './knowledge.ts';
import { MODES } from './analysis.ts';
import { search } from './search.ts';

/* ---------- Génération du plan ---------- */

const GATES = new Set(['revue', 'audit', 'chiffrage', 'validation', 'deck', 'proposition', 'remise', 'argumentaire']);
/** Remplace les lots du moteur de règles par ceux de Claude, en gardant les étapes de contrôle posées par l'application. */
function mergeClaude(
  rules: DraftTask[],
  data: ReturnType<typeof tasksSchema.parse>,
  codes: Map<string, string>,
  activities: Set<string>,
  required: { id: string; code: string; title: string; statement: string }[],
): { tasks: DraftTask[]; notes: string[] } {
  const notes: string[] = [],
    keys = new Set(data.taches.map((t) => t.cle)),
    out: DraftTask[] = [];
  for (const t of data.taches) {
    const findingIds = t.constats.map((x) => codes.get(x.trim())).filter((x): x is string => !!x);
    if (!findingIds.length) {
      notes.push(`Tâche écartée, sans exigence rattachée : ${t.titre}`);
      continue;
    }
    out.push({
      key: `c-${t.cle}`,
      kind: 'tache',
      phase: t.phase,
      family: t.famille,
      activity: t.activite && activities.has(t.activite) ? t.activite : null,
      title: t.titre,
      description: t.description,
      rationale: t.justification,
      findingIds,
      deliverables: t.livrables.map((l) => ({ title: l.titre, section: l.rubrique })),
      acceptance: t.criteres,
      after: t.depend_de.filter((k) => keys.has(k) && k !== t.cle).map((k) => `c-${k}`),
      effort: t.charge_jours,
      priority: t.priorite,
    });
  }
  const covered = new Set(out.flatMap((t) => t.findingIds));
  for (const r of required.filter((x) => !covered.has(x.id))) {
    const st = stems(`${r.title} ${r.statement}`),
      home = out.map((t) => ({ t, s: containment(st, new Set(stems(`${t.title} ${t.description}`))) })).sort((a, b) => b.s - a.s)[0];
    if (home) {
      home.t.findingIds.push(r.id);
      notes.push(`${r.code} rattachée à « ${home.t.title} » : absente de la proposition de Claude`);
    }
  }
  const alive = new Set(out.map((t) => t.key));
  for (const t of out) t.after = t.after.filter((k) => alive.has(k));
  try {
    topological(
      [...alive],
      out.flatMap((t) => t.after.map((a) => ({ taskId: t.key, dependsOnId: a }))),
    );
  } catch (e) {
    if (!(e instanceof CycleError)) throw e;
    for (const t of out) if (e.ids.includes(t.key)) t.after = t.after.filter((k) => !e.ids.includes(k));
    notes.push('Dépendances en boucle retirées');
  }
  const work = out.map((t) => t.key),
    design = out.filter((t) => t.phase === 'conception').map((t) => t.key);
  for (const g of rules.filter((t) => GATES.has(t.key)))
    out.push({
      ...g,
      after:
        g.key === 'revue'
          ? design.length
            ? design
            : work
          : g.key === 'argumentaire'
            ? work
            : g.key === 'audit'
              ? [...work, 'argumentaire'].filter((k) => work.includes(k) || rules.some((r) => r.key === k))
              : g.after,
    });
  return { tasks: out, notes };
}

export async function generatePlan(
  host: Host,
  affairId: string,
  o: { engine: string; userId: string | null; mode: 'creer' | 'completer' },
  report: (p: number, s: string) => Promise<void> = async () => {},
): Promise<{ created: number; feasible: boolean }> {
  const db = host.db,
    a = await affairName(db, affairId),
    findings = await loadFindings(db, affairId);
  if (!findings.some((f) => f.obligation === 'obligatoire' || f.category === 'objectif'))
    throw new FatalJobError('Aucune exigence exploitable : lancez l’analyse ou saisissez des exigences.');
  await report(20, 'Regroupement des exigences par expertise');
  const input = {
      findings,
      serviceType: a.serviceType as any,
      consultationType: a.consultationType as any,
      clientName: a.clientName,
      lessons: await retainedLessons(db, affairId),
    },
    rules = buildPlan(input);
  let draft = rules,
    origin = 'regles',
    notes: string[] = [];
  const acts = await db.q<any>(`select id, key, name, lead_id, description from activities where active`),
    byKey = new Map(acts.map((x) => [x.key, x]));
  const deep = await orRules(host, o.engine, 'taches', async () => {
    await report(40, 'Découpage du travail par le modèle');
    const lessons = await db.q<any>(
      `select k.title, k.body from knowledge_uses u join knowledge k on k.id = u.knowledge_id where u.affair_id = $1 and u.decision <> 'ecartee' order by u.score desc limit 8`,
      [affairId],
    );
    const { data } = await host.ai.run(db, {
      purpose: 'taches',
      system: TASKS_SYSTEM,
      schema: tasksSchema,
      effort: 'high',
      affairId,
      userId: o.userId,
      context: `<exigences client="${attr(a.clientName)}">\n${findings.map((f) => `${f.code} [${f.category}, ${f.obligation}, ${f.priority}] ${inert(f.title)} : ${inert(f.statement)}`).join('\n')}\n</exigences>`,
      prompt: `Affaire : ${a.name}. Type d'offre : ${a.serviceType}. Remise : ${a.dueAt ? formatDay(dayOf(a.dueAt), 'long') : 'non fixée'}.\n<activites>${packed(acts.map((x) => ({ cle: x.key, nom: x.name, objet: x.description })))}</activites>\n<enseignements>${packed(lessons)}</enseignements>`,
    });
    const m = mergeClaude(
      rules,
      data,
      new Map(findings.map((f) => [f.code, f.id])),
      new Set(acts.map((x) => x.key)),
      findings.filter((f) => f.obligation === 'obligatoire' && f.category !== 'critere'),
    );
    draft = m.tasks;
    notes = m.notes;
    origin = 'claude';
  });
  if (deep.reason) notes.push(deep.reason);
  await report(75, 'Calage du planning');
  return db.tx(async (t) => {
    const existing = await t.q<any>(
      `select id, code, title, family, gate, status, activity_id, assignee_id, origin_ref from tasks where affair_id = $1`,
      [affairId],
    );
    // Seules les tâches générées, jamais commencées et jamais retouchées sont remplacées : une affectation, une date ou un commentaire posés par quelqu'un restent.
    if (o.mode === 'creer')
      await t.q(
        `delete from tasks where affair_id = $1 and origin in ('regles', 'claude') and status = 'a_faire' and spent_days = 0 and not exists (select 1 from deliverables d where d.task_id = tasks.id and d.current_version > 0)
      and not exists (select 1 from comments k where k.object_id = tasks.id) and not exists (select 1 from task_contributors k where k.task_id = tasks.id) and not exists (select 1 from tasks s where s.parent_id = tasks.id)
      and not exists (select 1 from audit_log j where j.object_type = 'tache' and j.object_id = tasks.id and j.actor_id is not null)`,
        [affairId],
      );
    const kept =
      o.mode === 'creer'
        ? await t.q<any>(`select id, code, title, family, gate, status, activity_id, assignee_id, origin_ref from tasks where affair_id = $1`, [
            affairId,
          ])
        : existing;
    const ids = new Map<string, string>(),
      fresh = draft.filter((d) => {
        const same = kept.find((k) => (d.gate && k.gate === d.gate) || k.originRef?.key === d.key || k.title === d.title);
        if (same) ids.set(d.key, same.id);
        return !same;
      });
    for (const d of fresh) ids.set(d.key, newId('tch'));
    const start = maxDay(today(), a.launchedOn ?? today()),
      due = a.dueAt ? dayOf(a.dueAt) : addBusinessDays(start, 25),
      plan = schedule(
        draft.map((d) => ({ id: d.key, duration: durationOf(d, a.serviceType) })),
        draft.flatMap((d) => d.after.map((x) => ({ taskId: d.key, dependsOnId: x }))),
        start,
        due,
      );
    let n = (await t.one<any>(`select coalesce(max(substring(code from '\\d+')::int), 0) as n from tasks where affair_id = $1 and code ~ '^T\\d+$'`, [
        affairId,
      ]))!.n,
      pos = (await t.one<any>(`select coalesce(max(position), 0) as n from tasks where affair_id = $1`, [affairId]))!.n;
    const order = [...fresh].sort(
      (x, y) => plan.tasks.get(x.key)!.start.localeCompare(plan.tasks.get(y.key)!.start) || draft.indexOf(x) - draft.indexOf(y),
    );
    // Compétences nommées par les exigences de la tâche, puis personnes les mieux placées : le responsable de l'activité garde la main.
    const asked = new Map(findings.map((f) => [f.id, f])),
      skillsOf = (d: DraftTask) =>
        !d.activity
          ? []
          : skillsAsked(d.findingIds.map((x) => asked.get(x)).filter((x): x is NonNullable<typeof x> => !!x))
              .map((x) => x.name)
              .slice(0, 12),
      advice = new Map<string, unknown>();
    for (const d of fresh.filter((x) => x.kind === 'tache' && x.activity))
      advice.set(
        d.key,
        (await suggestPeople(t, { skills: skillsOf(d), activityId: byKey.get(d.activity!)?.id ?? null, dueOn: plan.tasks.get(d.key)!.end }, 3)).map(
          (p) => ({ id: p.userId, name: p.name, score: p.score, reasons: p.reasons }),
        ),
      );
    await t.insert(
      'tasks',
      order.map((d) => {
        const p = plan.tasks.get(d.key)!,
          act = d.activity ? byKey.get(d.activity) : null,
          last = d.gate === 'remise';
        return {
          skills: skillsOf(d),
          review: d.kind === 'tache' ? 'a_revoir' : null,
          id: ids.get(d.key),
          affairId,
          code: `T${String(++n).padStart(2, '0')}`,
          kind: d.kind,
          gate: d.gate ?? null,
          phase: d.phase,
          family: d.family,
          title: d.title,
          description: d.description,
          rationale: d.rationale,
          activityId: act?.id ?? null,
          assigneeId: act?.leadId ?? a.ownerId,
          priority: d.priority,
          startOn: last ? due : p.start,
          dueOn: last ? due : p.end,
          effortDays: d.effort,
          acceptance: d.acceptance.map((text) => ({ text, done: false })),
          origin,
          originRef: { key: d.key, ...(advice.get(d.key) ? { recommended: advice.get(d.key) } : {}) },
          position: ++pos,
        };
      }),
    );
    await t.insert(
      'task_dependencies',
      fresh.flatMap((d) => d.after.filter((x) => ids.has(x)).map((x) => ({ taskId: ids.get(d.key), dependsOnId: ids.get(x) }))),
    );
    await t.insert(
      'task_findings',
      fresh.flatMap((d) => [...new Set(d.findingIds)].map((findingId) => ({ taskId: ids.get(d.key), findingId }))),
    );
    // Une tâche gardée reçoit les exigences apparues depuis, et retrouve ses dépendances vers les tâches recréées, sauf si cela formait une boucle.
    const held = draft.filter((d) => ids.has(d.key) && !fresh.includes(d)),
      edges = await t.q<{ taskId: string; dependsOnId: string }>(
        `select d.task_id, d.depends_on_id from task_dependencies d join tasks k on k.id = d.task_id where k.affair_id = $1`,
        [affairId],
      ),
      all = (await t.q<any>(`select id from tasks where affair_id = $1`, [affairId])).map((x) => x.id as string);
    // Une réponse soumise ou validée a été écrite sans les exigences apparues depuis : elles ouvrent une tâche de complément, elles ne passent pas pour traitées.
    const carried = new Set(
        (
          await t.q<any>(
            `select x.finding_id from task_findings x join tasks k on k.id = x.task_id where k.affair_id = $1 and k.status <> 'annulee'`,
            [affairId],
          )
        ).map((x) => x.findingId as string),
      ),
      closed = new Map(kept.filter((k) => ['a_valider', 'validee'].includes(k.status)).map((k) => [k.id as string, k])),
      more: string[] = [];
    for (const d of held.filter((x) => closed.has(ids.get(x.key)!) && x.kind === 'tache')) {
      const k = closed.get(ids.get(d.key)!)!,
        news = [...new Set(d.findingIds)].filter((f) => asked.has(f) && !carried.has(f)).map((f) => asked.get(f)!);
      if (!news.length) continue;
      const id = newId('tch'),
        p = plan.tasks.get(d.key)!,
        part = d.deliverables[0];
      for (const f of news) carried.add(f.id);
      await t.insert('tasks', {
        id,
        affairId,
        code: `T${String(++n).padStart(2, '0')}`,
        kind: 'tache',
        phase: d.phase,
        family: d.family,
        title: truncate(`Compléter ${k.code} : ${d.title}`, 200),
        description: `La réponse de ${k.code} a été rédigée avant ces exigences. Elle reste en l’état : ce complément s’y ajoute.`,
        rationale: `${news.length > 1 ? 'Exigences relevées' : 'Exigence relevée'} depuis : ${news.map((f) => f.code).join(', ')}.`,
        activityId: k.activityId,
        assigneeId: k.assigneeId ?? a.ownerId,
        priority: d.priority,
        startOn: p.start,
        dueOn: p.end,
        effortDays: Math.max(0.5, Math.round(((d.effort ?? 1) * news.length * 2) / Math.max(d.findingIds.length, 1)) / 2),
        acceptance: news.map((f) => ({ text: truncate(`${f.code} : ${f.title}`, 280), done: false })),
        skills: d.activity
          ? skillsAsked(news)
              .map((x) => x.name)
              .slice(0, 12)
          : [],
        origin,
        originRef: { key: `${d.key}+${news.map((f) => f.code).join('+')}`, suite: k.id },
        review: 'a_revoir',
        position: ++pos,
      });
      await t.insert(
        'task_findings',
        news.map((f) => ({ taskId: id, findingId: f.id })),
      );
      await t.insert('task_dependencies', [{ taskId: id, dependsOnId: k.id }]);
      if (part)
        await t.insert('deliverables', [
          { id: newId('liv'), affairId, taskId: id, title: truncate(`Complément : ${part.title}`, 200), section: part.section, position: 0 },
        ]);
      more.push(`T${String(n).padStart(2, '0')}`);
    }
    for (const d of held) {
      const id = ids.get(d.key)!;
      if (!closed.has(id))
        for (const f of new Set(d.findingIds))
          await t.q(`insert into task_findings (task_id, finding_id) values ($1, $2) on conflict do nothing`, [id, f]);
      for (const x of d.after) {
        const e = { taskId: id, dependsOnId: ids.get(x)! };
        if (!e.dependsOnId || e.dependsOnId === id || edges.some((y) => y.taskId === e.taskId && y.dependsOnId === e.dependsOnId)) continue;
        try {
          topological(all, [...edges, e]);
        } catch (err) {
          if (err instanceof CycleError) continue;
          throw err;
        }
        edges.push(e);
        await t.insert('task_dependencies', [e]);
      }
    }
    await t.insert(
      'deliverables',
      fresh.flatMap((d) =>
        d.deliverables.map((x, position) => ({ id: newId('liv'), affairId, taskId: ids.get(d.key), title: x.title, section: x.section, position })),
      ),
    );
    await meter(t, 'taches', fresh.filter((d) => d.kind === 'tache').length + more.length);
    await journal(t, SYSTEM, {
      action: 'planifier',
      objectType: 'plan',
      affairId,
      summary: `Plan de travail : ${plural(fresh.length, 'tâche créée', 'tâches créées')} (${origin === 'claude' ? 'Claude' : 'moteur de règles'})${held.length ? `, ${plural(held.length, 'tâche déjà engagée ou retouchée, gardée', 'tâches déjà engagées ou retouchées, gardées')} en l’état` : ''}${more.length ? `, ${plural(more.length, 'complément', 'compléments')} pour des exigences apparues après validation (${more.join(', ')})` : ''}${plan.feasible ? '' : ', délai insuffisant'}`,
      details: { notes, longueur: plan.length, fenetre: plan.window },
    });
    // Personne n'est sollicité avant relecture : celui qui porte l'affaire garde, corrige ou retire d'abord.
    const waiting = order.filter((d) => d.kind === 'tache').length + more.length;
    if (waiting)
      await notify(t, [o.userId, a.ownerId], {
        kind: 'tache',
        title: `${plural(waiting, 'tâche générée', 'tâches générées')} à relire sur ${a.reference}`,
        body: `${a.name}, remise le ${formatDay(due)}. Les responsables sont prévenus dès que vous gardez leurs tâches.`,
        link: `/affaires/${affairId}/taches?statut=a_revoir`,
        affairId,
      });
    return { created: fresh.length + more.length, feasible: plan.feasible };
  });
}
export const taskJobs: Record<string, JobHandler> = {
  plan: async (host, job, report) => {
    await generatePlan(host, job.affairId!, { engine: job.payload.engine, userId: job.createdBy, mode: job.payload.mode }, report);
  },
};

/* ---------- Accès aux tâches ---------- */

const taskOf = async (c: Ctx, id: string) => {
  const t = await c.db.one<any>(`select * from tasks where id = $1 and affair_id = $2`, [id, c.affair.id]);
  if (!t) throw notFound('Tâche');
  return t;
};
/** Liste des livrables attendus d'une tâche. Un livrable déjà rédigé ne se retire pas : son texte et ses versions disparaîtraient avec lui. */
async function setDeliverables(c: Ctx, t: any, list: { id?: string; title: string; section?: string | null }[]): Promise<void> {
  const now = await c.db.q<any>(`select id, title, current_version from deliverables where task_id = $1`, [t.id]),
    keep = new Set(list.map((d) => d.id).filter(Boolean)),
    gone = now.filter((d) => !keep.has(d.id)),
    written = gone.filter((d) => d.currentVersion > 0);
  if (list.some((d) => d.id && !now.some((x) => x.id === d.id))) throw invalid('Un des livrables n’appartient pas à cette tâche.');
  if (written.length) throw conflict(`Ce livrable a déjà un contenu et ne peut pas être retiré : ${written.map((d) => d.title).join(', ')}.`);
  if (gone.length) await c.db.q(`delete from deliverables where id = any($1::text[])`, [gone.map((d) => d.id)]);
  for (const [position, d] of list.entries()) {
    const row = { title: d.title, section: d.section && d.section in SECTIONS ? d.section : null, position };
    if (d.id) await c.db.update('deliverables', d.id, row);
    else await c.db.insert('deliverables', { id: newId('liv'), affairId: c.affair.id, taskId: t.id, ...row });
  }
}
/** Prévient les responsables des tâches qui viennent d'être gardées, en un seul avis par personne. */
async function announce(c: Ctx, tasks: any[]): Promise<void> {
  for (const [who, list] of Map.groupBy(
    tasks.filter((t) => t.assigneeId),
    (t) => t.assigneeId as string,
  ))
    await notify(
      c.db,
      [who],
      {
        kind: 'tache',
        title:
          list.length > 1
            ? `${plural(list.length, 'contribution attendue', 'contributions attendues')} sur ${c.affair.reference}`
            : `La tâche ${list[0].code} vous est confiée`,
        body:
          list.length > 1
            ? `${c.affair.name}${c.affair.dueAt ? `, remise le ${formatDay(dayOf(c.affair.dueAt))}` : ''}`
            : `${list[0].title} (${c.affair.reference})`,
        link: `/affaires/${c.affair.id}/taches${list.length > 1 ? '' : `?tache=${list[0].id}`}`,
        affairId: c.affair.id,
      },
      c.user.id,
    );
}
const contributes = async (c: Ctx, t: any): Promise<boolean> =>
  (t.assigneeId === c.user.id && t.review !== 'a_revoir') ||
  !!(await c.db.one(`select 1 from task_contributors where task_id = $1 and user_id = $2`, [t.id, c.user.id]));
const leadsActivity = (c: Ctx, t: any): boolean => !!t.activityId && c.user.leads.includes(t.activityId);
/** Qui peut écrire sur une tâche : celui qui la porte, le responsable de l'activité, celui qui porte l'affaire. */
async function writable(c: Ctx, t: any): Promise<void> {
  if (
    c.can('tache.affecter') ||
    (leadsActivity(c, t) && c.can('tache.affecter.activite')) ||
    (c.can('tache.contribuer') && (await contributes(c, t)))
  )
    return;
  throw forbidden('Cette tâche ne vous est pas confiée.');
}
/** Le responsable d'activité valide dans ses activités seulement ; celui qui pilote l'affaire et en a le droit, partout ; le commercial, ce qui ne relève d'aucune activité. */
const mayValidate = (c: Ctx, t: any): boolean =>
  (leadsActivity(c, t) && c.can('tache.valider')) || (c.can('tache.affecter') && (c.can('tache.valider') || !t.activityId));
/** On ne valide pas son propre travail, sauf si l'on est seul sur l'affaire avec la responsabilité de l'activité. */
function validator(c: Ctx, t: any, author: string | null): void {
  const lead = leadsActivity(c, t) && c.can('tache.valider');
  if (!mayValidate(c, t)) throw forbidden('La validation revient au responsable de l’activité.');
  if (author === c.user.id && !lead && t.activityId) throw forbidden('Vous ne pouvez pas valider votre propre contribution.');
}
const fullNameOf = async (db: Db, id: string): Promise<string> =>
  (await db.one<any>(`select first_name || ' ' || last_name as n from users where id = $1`, [id]))?.n ?? 'une autre personne';
const touch = {
  get updatedAt() {
    return new Date().toISOString();
  },
};
async function audience(db: Db, t: any): Promise<string[]> {
  return [
    t.assigneeId,
    ...(await db.q<any>(`select user_id from task_contributors where task_id = $1`, [t.id])).map((x) => x.userId),
    ...(t.activityId ? [(await db.one<any>(`select lead_id from activities where id = $1`, [t.activityId]))?.leadId] : []),
  ].filter(Boolean);
}

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/),
  taskInput = z.object({
    title: z.string().trim().min(4).max(180),
    description: z.string().trim().max(4000).default(''),
    rationale: z.string().trim().min(10, 'indiquez pourquoi cette tâche est nécessaire').max(1000),
    phase: z.enum(Object.keys(PHASES) as [Phase, ...Phase[]]).default('production'),
    family: z.string().trim().max(80).nullish(),
    activityId: z.string().nullish(),
    assigneeId: z.string().nullish(),
    parentId: z.string().nullish(),
    priority: z.enum(['P1', 'P2', 'P3', 'P4']).default('P3'),
    startOn: day.nullish(),
    dueOn: day.nullish(),
    effortDays: z.number().min(0).max(200).nullish(),
    spentDays: z.number().min(0).max(500).optional(),
    progress: z.number().int().min(0).max(100).optional(),
    acceptance: z
      .array(z.object({ text: z.string().trim().min(2).max(300), done: z.boolean() }))
      .max(20)
      .optional(),
    findingIds: z.array(z.string()).max(200).optional(),
    dependsOn: z.array(z.string()).max(60).optional(),
    contributorIds: z.array(z.string()).max(30).optional(),
    deliverables: z
      .array(z.object({ title: z.string().trim().min(2).max(160), section: z.string().nullish() }))
      .max(10)
      .optional(),
    skills: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  });
/** Tout identifiant reçu est vérifié : un constat vient de la même affaire, une personne est active, une activité existe. */
async function checkLinks(
  c: Ctx,
  b: { findingIds?: string[]; contributorIds?: string[]; assigneeId?: string | null; activityId?: string | null },
): Promise<void> {
  const f = [...new Set(b.findingIds ?? [])],
    who = [...new Set([...(b.contributorIds ?? []), ...(b.assigneeId ? [b.assigneeId] : [])])];
  if (f.length && (await c.db.q(`select 1 from findings where affair_id = $1 and id = any($2::text[])`, [c.affair.id, f])).length !== f.length)
    throw invalid('Une exigence n’appartient pas à cette affaire.');
  if (who.length && (await c.db.q(`select 1 from users where active and id = any($1::text[])`, [who])).length !== who.length)
    throw invalid('Personne inconnue ou inactive.');
  if (b.activityId && !(await c.db.one(`select 1 from activities where id = $1 and active`, [b.activityId]))) throw invalid('Activité inconnue.');
}
async function setDependencies(c: Ctx, taskId: string, dependsOn: string[]): Promise<void> {
  const ids = [...new Set(dependsOn)].filter((x) => x !== taskId),
    all = await c.db.q<any>(`select id from tasks where affair_id = $1`, [c.affair.id]),
    known = new Set(all.map((x) => x.id));
  if (ids.some((x) => !known.has(x))) throw invalid('Une dépendance n’appartient pas à cette affaire.');
  await c.db.remove('task_dependencies', { taskId });
  await c.db.insert(
    'task_dependencies',
    ids.map((dependsOnId) => ({ taskId, dependsOnId })),
  );
  const edges = (await loadPlan(c.db, [c.affair.id])).get(c.affair.id)!.edges;
  try {
    topological(
      all.map((x) => x.id),
      edges,
    );
  } catch (e) {
    if (e instanceof CycleError) {
      const names = await c.db.q<any>(`select code from tasks where id = any($1::text[]) order by code`, [e.ids]);
      throw conflict(`Ces dépendances forment une boucle entre ${names.map((x) => x.code).join(', ')}.`);
    }
    throw e;
  }
}

export const DELIV = `coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'section', d.section, 'status', d.status, 'required', d.required, 'currentVersion', d.current_version, 'validatedVersion', d.validated_version) order by d.position) from deliverables d where d.task_id = t.id), '[]') as deliverables`;
/** Les échanges sur un prix ou une proposition citent des montants : ils suivent le droit de l'objet commenté. */
const DISCUSS: Record<string, Permission[]> = {
  audit: ['audit.lancer', 'audit.decider', 'chiffrage.valider'],
  chiffrage: ['chiffrage.voir'],
  proposition: ['chiffrage.voir'],
};
async function mayDiscuss(c: Ctx<any, any>, type: string, id: string): Promise<void> {
  if (DISCUSS[type] && !DISCUSS[type].some((p) => c.can(p))) throw forbidden();
  if (c.reach !== 'contribution') return;
  // Un contributeur échange sur ses tâches, et sur les constats qu'il peut lire.
  if (type === 'tache' && !(await contributes(c, await taskOf(c, id)))) throw forbidden('Cette tâche ne vous est pas confiée.');
  if (type === 'constat' && (await closedFindings(c.db, c.affair.id, c.user.id)).hidden.has(id)) throw forbidden();
}

export const taskRoutes: Route[] = [
  route({
    method: 'POST',
    path: '/affaires/:affairId/plan',
    tag: 'Tâches',
    summary: 'Générer ou compléter le plan de travail',
    access: { affaire: 'analyse.lancer' },
    body: z.object({ engine: z.enum(MODES).default('auto'), mode: z.enum(['creer', 'completer']).default('creer') }),
    async handler(c) {
      if (c.affair.stage === 'qualification')
        throw conflict('L’affaire est encore en qualification : le plan s’établit une fois prise la décision de répondre.');
      if (await c.db.one(`select 1 from jobs where affair_id = $1 and type = 'plan' and status in ('en_attente', 'en_cours')`, [c.affair.id]))
        throw conflict('Un plan est déjà en cours de génération.');
      return { jobId: await enqueue(c.db, 'plan', c.body, { affairId: c.affair.id, userId: c.user.id }) };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/taches',
    tag: 'Tâches',
    summary: 'Lire le plan de travail',
    access: { affaire: 'lecture' },
    async handler(c) {
      const tasks = await c.db.q<any>(
        `select t.*, ${PERSON('u', 'assignee')}, jsonb_build_object('id', ac.id, 'key', ac.key, 'name', ac.name, 'color', ac.color) as activity, ${DELIV}, coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.code, 'title', f.title, 'priority', f.priority, 'category', f.category, 'status', f.status) order by f.code) from task_findings x join findings f on f.id = x.finding_id where x.task_id = t.id), '[]') as findings, coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'firstName', p.first_name, 'lastName', p.last_name)) from task_contributors x join users p on p.id = x.user_id where x.task_id = t.id), '[]') as contributors, (select count(*)::int from comments k where k.object_type = 'tache' and k.object_id = t.id) as comments
        from tasks t left join users u on u.id = t.assignee_id left join activities ac on ac.id = t.activity_id where t.affair_id = $1 order by t.position`,
        [c.affair.id],
      );
      const { edges, tasks: live } = (await loadPlan(c.db, [c.affair.id])).get(c.affair.id)!,
        due = c.affair.dueAt ? dayOf(c.affair.dueAt) : null,
        p = project(live, edges, today(), due),
        mine = new Set<string>();
      for (const t of tasks)
        if (t.review !== 'a_revoir' && (t.assigneeId === c.user.id || t.contributors.some((x: any) => x.id === c.user.id))) mine.add(t.id);
      // Un contributeur voit ses tâches et, en regard, l'intitulé de celles dont il dépend.
      const near = new Set([
          ...mine,
          ...edges.filter((e) => mine.has(e.taskId)).map((e) => e.dependsOnId),
          ...edges.filter((e) => mine.has(e.dependsOnId)).map((e) => e.taskId),
        ]),
        scoped =
          c.reach === 'contribution'
            ? tasks
                .filter((t) => near.has(t.id))
                .map((t) =>
                  mine.has(t.id)
                    ? t
                    : {
                        ...t,
                        description: '',
                        rationale: '',
                        blockedReason: null,
                        originRef: null,
                        findings: [],
                        deliverables: [],
                        acceptance: [],
                        limited: true,
                      },
                )
            : tasks,
        ids = new Set(scoped.map((t) => t.id));
      return {
        tasks: scoped.map((t) => ({
          ...t,
          activity: t.activity?.id ? t.activity : null,
          mine: mine.has(t.id),
          late: p.late.includes(t.id),
          blocking: p.blocking.includes(t.id),
          critical: p.critical.has(t.id),
          projected: p.projected.get(t.id) ?? null,
          canWrite: c.can('tache.affecter') || leadsActivity(c, t) || mine.has(t.id),
          canValidate: mayValidate(c, t),
        })),
        edges: edges.filter((e) => ids.has(e.taskId) && ids.has(e.dependsOnId)),
        projection: { finish: p.finish, margin: p.margin },
        due,
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/taches',
    tag: 'Tâches',
    summary: 'Créer une tâche ou une sous-tâche',
    access: { affaire: ['tache.creer', 'tache.affecter.activite'] },
    body: taskInput,
    async handler(c) {
      const { findingIds, dependsOn, contributorIds, deliverables, ...b } = c.body,
        id = newId('tch'),
        parent = b.parentId ? await taskOf(c, b.parentId) : null;
      if (parent?.parentId) throw invalid('Une sous-tâche ne peut pas être subdivisée.');
      const n = await c.db.one<any>(
          parent
            ? `select count(*)::int + 1 as n from tasks where parent_id = $1`
            : `select coalesce(max(substring(code from '\\d+')::int), 0) + 1 as n from tasks where affair_id = $1 and code ~ '^T\\d+$'`,
          [parent ? parent.id : c.affair.id],
        ),
        code = parent ? `${parent.code}.${n!.n}` : `T${String(n!.n).padStart(2, '0')}`;
      const activityId = b.activityId ?? parent?.activityId ?? null,
        lead = activityId ? (await c.db.one<any>(`select lead_id from activities where id = $1`, [activityId]))?.leadId : null,
        assigneeId = b.assigneeId ?? lead ?? c.user.id,
        position = (await c.db.one<any>(`select coalesce(max(position), 0) + 1 as n from tasks where affair_id = $1`, [c.affair.id]))!.n;
      if (b.startOn && b.dueOn && b.startOn > b.dueOn) throw invalid('La date de fin précède la date de début.');
      await checkLinks(c, c.body);
      await c.db.insert('tasks', {
        ...b,
        id,
        affairId: c.affair.id,
        code,
        kind: parent ? 'sous_tache' : 'tache',
        activityId,
        assigneeId,
        phase: parent?.phase ?? b.phase,
        position,
        acceptance: b.acceptance ?? [],
        createdBy: c.user.id,
      });
      await c.db.insert(
        'task_findings',
        [...new Set(findingIds ?? [])].map((findingId) => ({ taskId: id, findingId })),
      );
      await c.db.insert(
        'task_contributors',
        [...new Set(contributorIds ?? [])].map((userId) => ({ taskId: id, userId })),
      );
      await c.db.insert(
        'deliverables',
        (deliverables ?? []).map((d, i) => ({
          id: newId('liv'),
          affairId: c.affair.id,
          taskId: id,
          title: d.title,
          section: d.section && d.section in SECTIONS ? d.section : null,
          position: i,
        })),
      );
      if (dependsOn?.length) await setDependencies(c, id, dependsOn);
      await journal(
        c.db,
        c.user,
        { action: 'creer', objectType: 'tache', objectId: id, affairId: c.affair.id, summary: `Tâche ${code} créée : ${b.title}` },
        c.requestId,
      );
      await notify(
        c.db,
        [assigneeId, ...(contributorIds ?? [])],
        {
          kind: 'tache',
          title: `Nouvelle tâche ${code} sur ${c.affair.reference}`,
          body: b.title,
          link: `/affaires/${c.affair.id}/taches?tache=${id}`,
          affairId: c.affair.id,
        },
        c.user.id,
      );
      return { id, code };
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId/taches/:taskId',
    tag: 'Tâches',
    summary: 'Modifier, affecter ou replanifier une tâche',
    access: { affaire: ['tache.affecter', 'tache.affecter.activite', 'tache.contribuer'] },
    body: taskInput.partial(),
    async handler(c) {
      const t = await taskOf(c, c.params.taskId!),
        { findingIds, dependsOn, contributorIds, deliverables, parentId: _p, ...b } = patchOf(c),
        steer = c.can('tache.affecter') || (leadsActivity(c, t) && c.can('tache.affecter.activite'));
      await writable(c, t);
      const free = new Set(['progress', 'spentDays', 'acceptance']);
      if (!steer && (Object.keys(b).some((k) => !free.has(k)) || findingIds || dependsOn || contributorIds || deliverables))
        throw forbidden('Vous pouvez mettre à jour l’avancement, le temps passé et les critères. Le reste revient au responsable.');
      const start = b.startOn ?? t.startOn,
        end = b.dueOn ?? t.dueOn;
      if (start && end && start > end) throw invalid('La date de fin précède la date de début.');
      await checkLinks(c, c.body as any);
      // Une tâche générée que son responsable corrige est, de fait, relue.
      await c.db.update('tasks', t.id, {
        ...b,
        ...touch,
        ...(b.progress > 0 && t.status === 'a_faire' ? { status: 'en_cours' } : {}),
        ...(steer && t.review === 'a_revoir' ? { review: 'revue' } : {}),
      });
      if (findingIds) {
        await c.db.q(`delete from task_findings where task_id = $1 and not (finding_id = any($2::text[]))`, [t.id, findingIds]);
        for (const f of new Set(findingIds as string[]))
          await c.db.q(`insert into task_findings (task_id, finding_id) values ($1, $2) on conflict do nothing`, [t.id, f]);
      }
      if (contributorIds) {
        await c.db.remove('task_contributors', { taskId: t.id });
        await c.db.insert(
          'task_contributors',
          [...new Set(contributorIds as string[])].map((userId) => ({ taskId: t.id, userId })),
        );
        await notify(
          c.db,
          contributorIds,
          {
            kind: 'tache',
            title: `Vous contribuez à ${t.code} sur ${c.affair.reference}`,
            body: t.title,
            link: `/affaires/${c.affair.id}/taches?tache=${t.id}`,
            affairId: c.affair.id,
            dedupe: `contrib-${t.id}`,
          },
          c.user.id,
        );
      }
      if (dependsOn) await setDependencies(c, t.id, dependsOn);
      if (deliverables) await setDeliverables(c, t, deliverables);
      const changed = Object.keys(b)
        .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(t[k]))
        .concat(
          findingIds ? ['exigences'] : [],
          dependsOn ? ['dépendances'] : [],
          contributorIds ? ['contributeurs'] : [],
          deliverables ? ['livrables'] : [],
        );
      if (changed.length)
        await journal(
          c.db,
          c.user,
          {
            action: b.assigneeId && b.assigneeId !== t.assigneeId ? 'affecter' : 'modifier',
            objectType: 'tache',
            objectId: t.id,
            affairId: c.affair.id,
            summary: `Tâche ${t.code} : ${b.assigneeId && b.assigneeId !== t.assigneeId && changed.length === 1 ? `confiée à ${await fullNameOf(c.db, b.assigneeId)}` : fieldNames(changed)}`,
            details: { avant: Object.fromEntries(Object.keys(b).map((k) => [k, t[k]])), apres: b },
          },
          c.requestId,
        );
      if (b.assigneeId && b.assigneeId !== t.assigneeId)
        await notify(
          c.db,
          [b.assigneeId],
          {
            kind: 'tache',
            title: `La tâche ${t.code} vous est confiée`,
            body: `${t.title} (${c.affair.reference})`,
            link: `/affaires/${c.affair.id}/taches?tache=${t.id}`,
            affairId: c.affair.id,
          },
          c.user.id,
        );
      else if (steer && t.review === 'a_revoir') await announce(c, [t]);
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/taches/:taskId/statut',
    tag: 'Tâches',
    summary: 'Changer le statut d’une tâche',
    access: { affaire: ['tache.affecter', 'tache.affecter.activite', 'tache.contribuer', 'tache.valider'] },
    body: z.object({ status: z.enum(Object.keys(TASK_STATUSES) as [TaskStatus, ...TaskStatus[]]), reason: z.string().trim().max(500).optional() }),
    async handler(c) {
      const t = await taskOf(c, c.params.taskId!),
        to = c.body.status,
        now = new Date().toISOString();
      if (t.gate && t.gate !== 'revue') throw conflict('Ce jalon se valide de lui-même quand l’étape correspondante est franchie.');
      if (to === t.status) return;
      if (to === 'validee') {
        validator(c, t, t.assigneeId);
        const open = await c.db.q<any>(
          `select title from deliverables where task_id = $1 and required and status <> 'valide' and section is not null`,
          [t.id],
        );
        if (open.length) throw conflict(`Livrable à valider d’abord : ${open.map((x) => x.title).join(', ')}.`);
        const subs = await c.db.one<any>(`select count(*)::int as n from tasks where parent_id = $1 and status not in ('validee', 'annulee')`, [
          t.id,
        ]);
        if (subs!.n) throw conflict(`${plural(subs!.n, 'sous-tâche encore ouverte', 'sous-tâches encore ouvertes')}.`);
      } else if (to === 'annulee') {
        if (!c.can('tache.affecter') && !leadsActivity(c, t)) throw forbidden();
        if (!c.body.reason) throw invalid('Indiquez pourquoi la tâche est annulée.');
      } else {
        await writable(c, t);
        if (to === 'bloquee' && !c.body.reason) throw invalid('Indiquez ce qui bloque.');
        if (t.status === 'validee' && !c.can('tache.affecter') && !leadsActivity(c, t))
          throw forbidden('Seul le responsable peut rouvrir une tâche validée.');
      }
      await c.db.update('tasks', t.id, {
        status: to,
        ...touch,
        ...(t.review === 'a_revoir' ? { review: 'revue' } : {}),
        blockedReason: to === 'bloquee' ? c.body.reason : null,
        ...(to === 'validee'
          ? { progress: 100, completedAt: now, validatedAt: now, validatedBy: c.user.id }
          : { validatedAt: null, validatedBy: null, completedAt: null }),
        ...(to === 'a_valider' ? { progress: Math.max(t.progress, 90) } : {}),
      });
      await journal(
        c.db,
        c.user,
        {
          action: to === 'validee' ? 'valider' : 'statut',
          objectType: 'tache',
          objectId: t.id,
          affairId: c.affair.id,
          summary: `Tâche ${t.code} : ${TASK_STATUSES[t.status as TaskStatus].toLowerCase()} vers ${TASK_STATUSES[to].toLowerCase()}`,
          details: c.body,
        },
        c.requestId,
      );
      const link = `/affaires/${c.affair.id}/taches?tache=${t.id}`;
      if (t.status === 'a_valider') await settle(c.db, `tache:${t.id}`);
      if (to === 'annulee')
        for (const d of await c.db.q<any>(`select id from deliverables where task_id = $1 and status = 'soumis'`, [t.id]))
          await settle(c.db, `livrable:${d.id}`);
      if (to === 'a_valider')
        await notify(
          c.db,
          t.activityId ? [(await c.db.one<any>(`select lead_id from activities where id = $1`, [t.activityId]))?.leadId] : [c.affair.ownerId],
          {
            kind: 'validation',
            title: `${t.code} à valider sur ${c.affair.reference}`,
            body: t.title,
            link,
            affairId: c.affair.id,
            awaits: `tache:${t.id}`,
          },
          c.user.id,
        );
      if (to === 'bloquee')
        await notify(
          c.db,
          [c.affair.ownerId, ...(await audience(c.db, t))],
          { kind: 'blocage', title: `${t.code} est bloquée`, body: c.body.reason, link, affairId: c.affair.id },
          c.user.id,
        );
      if (to === 'validee')
        for (const n of await c.db.q<any>(
          `select t.id, t.code, t.title, t.assignee_id from task_dependencies d join tasks t on t.id = d.task_id where d.depends_on_id = $1 and t.status = 'a_faire' and not exists (select 1 from task_dependencies x join tasks p on p.id = x.depends_on_id where x.task_id = t.id and p.status not in ('validee', 'annulee'))`,
          [t.id],
        ))
          await notify(
            c.db,
            [n.assigneeId],
            {
              kind: 'tache',
              title: `${n.code} peut démarrer`,
              body: n.title,
              link: `/affaires/${c.affair.id}/taches?tache=${n.id}`,
              affairId: c.affair.id,
              dedupe: `start-${n.id}`,
            },
            c.user.id,
          );
    },
  }),
  route({
    method: 'DELETE',
    path: '/affaires/:affairId/taches/:taskId',
    tag: 'Tâches',
    summary: 'Supprimer une tâche jamais commencée',
    access: { affaire: ['tache.affecter', 'tache.affecter.activite'] },
    async handler(c) {
      const t = await taskOf(c, c.params.taskId!);
      if (!c.can('tache.affecter') && !leadsActivity(c, t)) throw forbidden();
      if (
        t.status !== 'a_faire' ||
        t.spentDays > 0 ||
        (await c.db.one(`select 1 from deliverables where task_id = $1 and current_version > 0`, [t.id]))
      )
        throw conflict('Cette tâche a commencé : annulez-la pour garder son historique.');
      await c.db.remove('tasks', t.id);
      await journal(
        c.db,
        c.user,
        { action: 'supprimer', objectType: 'tache', objectId: t.id, affairId: c.affair.id, summary: `Tâche ${t.code} supprimée : ${t.title}` },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/plan/relecture',
    tag: 'Tâches',
    summary: 'Valider ou supprimer les tâches générées',
    access: { affaire: ['tache.affecter', 'tache.affecter.activite'] },
    body: z.object({ ids: z.array(z.string()).min(1).max(200), decision: z.enum(['garder', 'supprimer']) }),
    async handler(c) {
      const rows = await c.db.q<any>(
          `select t.*, exists (select 1 from deliverables d where d.task_id = t.id and d.current_version > 0) as written from tasks t where t.affair_id = $1 and t.id = any($2::text[]) and t.review = 'a_revoir'`,
          [c.affair.id, c.body.ids],
        ),
        mine = rows.filter((t) => c.can('tache.affecter') || leadsActivity(c, t)),
        free = mine.filter((t) => t.status === 'a_faire' && !t.spentDays && !t.written);
      if (!mine.length) throw conflict('Aucune de ces tâches n’attend votre relecture.');
      if (c.body.decision === 'garder') {
        await c.db.q(`update tasks set review = 'revue', updated_at = now() where id = any($1::text[])`, [mine.map((t) => t.id)]);
        await announce(c, mine);
      } else if (free.length) await c.db.q(`delete from tasks where id = any($1::text[])`, [free.map((t) => t.id)]);
      const done = c.body.decision === 'garder' ? mine : free;
      if (done.length)
        await journal(
          c.db,
          c.user,
          {
            action: c.body.decision === 'garder' ? 'valider' : 'supprimer',
            objectType: 'plan',
            affairId: c.affair.id,
            summary: `${plural(done.length, 'tâche générée', 'tâches générées')} ${c.body.decision === 'garder' ? 'gardée' : 'supprimée'}${done.length > 1 ? 's' : ''} : ${done
              .slice(0, 12)
              .map((t) => t.code)
              .join(', ')}`,
          },
          c.requestId,
        );
      return { done: done.length, kept: mine.length - done.length };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/taches/:taskId/relance',
    tag: 'Tâches',
    summary: 'Relancer la personne qui porte une tâche',
    access: { affaire: ['tache.affecter', 'tache.affecter.activite'] },
    body: z.object({ message: z.string().trim().min(5).max(600), email: z.boolean().default(false).describe('Envoyer aussi un courriel') }),
    async handler(c) {
      const t = await taskOf(c, c.params.taskId!);
      if (!c.can('tache.affecter') && !leadsActivity(c, t)) throw forbidden();
      if (!t.assigneeId) throw conflict('Cette tâche n’a pas de responsable.');
      if (['validee', 'annulee'].includes(t.status)) throw conflict('Cette tâche est terminée.');
      const link = `/affaires/${c.affair.id}/taches?tache=${t.id}`,
        u = (await c.db.one<any>(`select id, email, first_name, last_name from users where id = $1`, [t.assigneeId]))!;
      await notify(c.db, [t.assigneeId], {
        kind: 'relance',
        title: `${c.user.firstName} ${c.user.lastName} vous relance sur ${t.code}`,
        body: c.body.message,
        link,
        affairId: c.affair.id,
      });
      const mail = c.body.email && (await canMail(c.host, c.db));
      if (mail)
        await postMail(c.host, c.db, {
          to: u.email,
          userId: u.id,
          kind: 'alerte',
          subject: `${c.affair.reference}, ${t.code} : ${t.title}`,
          body: c.body.message,
          link: `${c.host.origin}/#${link}`,
        });
      await journal(
        c.db,
        c.user,
        {
          action: 'relancer',
          objectType: 'tache',
          objectId: t.id,
          affairId: c.affair.id,
          summary: `${u.firstName} ${u.lastName} relancé sur ${t.code}`,
          details: { message: c.body.message },
        },
        c.requestId,
      );
      return { sent: mail ? 'application et courriel' : 'application' };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/plan/recaler',
    tag: 'Tâches',
    summary: 'Recaler les tâches restantes sur la date de remise',
    access: { affaire: 'tache.affecter' },
    async handler(c) {
      if (!c.affair.dueAt) throw invalid('La date de remise n’est pas renseignée.');
      const { tasks, edges } = (await loadPlan(c.db, [c.affair.id])).get(c.affair.id)!,
        open = tasks.filter((t) => !t.parentId && !['validee', 'annulee'].includes(t.status) && t.gate !== 'remise'),
        due = dayOf(c.affair.dueAt),
        ids = new Set(open.map((t) => t.id));
      if (due < today()) throw conflict('La date de remise est dépassée.');
      const dur = (t: (typeof open)[number]) =>
          t.kind === 'jalon'
            ? durationOf({ kind: 'jalon', effort: null, gate: t.gate }, c.affair.serviceType)
            : Math.max(1, Math.ceil(durationOf({ kind: 'tache', effort: t.effortDays }) * (1 - t.progress / 100))),
        plan = schedule(
          open.map((t) => ({ id: t.id, duration: dur(t) })),
          edges.filter((e) => ids.has(e.taskId) && ids.has(e.dependsOnId)),
          today(),
          addBusinessDays(due, -1),
        );
      for (const t of open) {
        const p = plan.tasks.get(t.id)!;
        await c.db.update('tasks', t.id, { startOn: t.status === 'a_faire' ? p.start : (t.startOn ?? p.start), dueOn: p.end, ...touch });
      }
      await journal(
        c.db,
        c.user,
        {
          action: 'recaler',
          objectType: 'plan',
          affairId: c.affair.id,
          summary: `Planning recalé sur ${open.length} tâches${plan.feasible ? '' : ', délai insuffisant'}`,
        },
        c.requestId,
      );
      return { feasible: plan.feasible, length: plan.length, window: plan.window };
    },
  }),
  /* ---------- Livrables ---------- */
  route({
    method: 'GET',
    path: '/affaires/:affairId/livrables/:deliverableId',
    tag: 'Livrables',
    summary: 'Lire un livrable et ses versions',
    access: { affaire: 'lecture' },
    async handler(c) {
      const d = await c.db.one<any>(
        `select d.*, t.code as task_code, t.assignee_id, t.activity_id from deliverables d join tasks t on t.id = d.task_id where d.id = $1 and d.affair_id = $2`,
        [c.params.deliverableId, c.affair.id],
      );
      if (!d) throw notFound('Livrable');
      if (c.reach === 'contribution' && !(await contributes(c, { id: d.taskId, assigneeId: d.assigneeId })))
        throw forbidden('Ce livrable relève d’une autre contribution.');
      return {
        ...d,
        versions: await c.db.q(
          `select v.*, ${PERSON('u', 'author')}, ${PERSON('x', 'decider')}, doc.name as document_name from deliverable_versions v left join users u on u.id = v.created_by left join users x on x.id = v.decided_by left join documents doc on doc.id = v.document_id where v.deliverable_id = $1 order by v.version desc`,
          [d.id],
        ),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/livrables/:deliverableId/versions',
    tag: 'Livrables',
    summary: 'Enregistrer une version de livrable',
    access: { affaire: ['tache.contribuer', 'tache.affecter', 'tache.affecter.activite'] },
    body: z.object({
      content: z.string().max(60_000),
      documentId: z.string().nullish(),
      note: z.string().trim().max(500).nullish(),
      submit: z.boolean().default(false),
      origin: z.enum(['humain', 'claude', 'regles']).default('humain'),
      base: z
        .number()
        .int()
        .min(0)
        .nullish()
        .describe('Version que le texte reprend : l’envoi est refusé si une autre personne en a enregistré une plus récente'),
      auto: z.boolean().default(false).describe('Enregistrement au fil de la saisie'),
    }),
    handler: (c) => saveDeliverable(c, c.params.deliverableId!, c.body),
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/livrables/:deliverableId/appuis',
    tag: 'Livrables',
    summary: 'Extraits du dossier et passages déjà écrits, pour rédiger',
    access: { affaire: ['tache.contribuer', 'tache.affecter', 'tache.affecter.activite', 'tache.valider'] },
    async handler(c) {
      const d = await c.db.one<any>(
        `select d.id, d.title, d.task_id, t.title as task_title, t.assignee_id from deliverables d join tasks t on t.id = d.task_id where d.id = $1 and d.affair_id = $2`,
        [c.params.deliverableId, c.affair.id],
      );
      if (!d) throw notFound('Livrable');
      if (c.reach === 'contribution' && !(await contributes(c, { id: d.taskId, assigneeId: d.assigneeId })))
        throw forbidden('Ce livrable relève d’une autre contribution.');
      const closed = c.reach === 'contribution' ? await closedFindings(c.db, c.affair.id, c.user.id) : null,
        findings = (
          await c.db.q<any>(
            `select f.id, f.code, f.category, f.obligation, f.title, f.statement, f.source_excerpt as excerpt, f.source_document as document, f.source_page as page, f.source_section as section from task_findings x join findings f on f.id = x.finding_id where x.task_id = $1 and f.status <> 'rejete' order by f.code`,
            [d.taskId],
          )
        )
          .filter((f) => !closed?.hidden.has(f.id))
          .map((f) => (closed?.stripped.has(f.id) ? { ...f, excerpt: null, document: null, page: null, section: null, reserved: true } : f));
      // Ce que le cabinet a déjà écrit sur le sujet : réponses validées, enseignements et offres que cette personne a le droit de lire, hors de l'affaire.
      const hits = await search(
          c.host,
          c.db,
          truncate([d.title, d.taskTitle, ...findings.map((f) => `${f.title}. ${f.statement}`)].join('. '), 1200),
          { user: c.user, exclude: c.affair.id, kinds: ['reponse', 'connaissance', 'offre'], limit: 8 },
        ),
        names = new Map(
          (
            await c.db.q<any>(`select id, reference, name from affairs where id = any($1::text[])`, [
              hits.flatMap((h) => (h.affairId ? [h.affairId] : [])),
            ])
          ).map((a) => [a.id, a]),
        );
      return {
        findings,
        written: hits.map((h) => ({
          id: h.id,
          kind: h.kind,
          refId: h.refId,
          title: h.title,
          place: h.place,
          text: relisted(truncate(h.text, 1600)),
          affair: h.affairId ? (names.get(h.affairId) ?? null) : null,
        })),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/livrables/:deliverableId/decision',
    tag: 'Livrables',
    summary: 'Valider ou renvoyer un livrable',
    access: { affaire: ['tache.valider', 'tache.affecter'] },
    body: z.object({ accept: z.boolean(), note: z.string().trim().max(1000).optional() }),
    async handler(c) {
      const d = await c.db.one<any>(`select * from deliverables where id = $1 and affair_id = $2`, [c.params.deliverableId, c.affair.id]);
      if (!d) throw notFound('Livrable');
      const t = await taskOf(c, d.taskId),
        v = await c.db.one<any>(`select * from deliverable_versions where deliverable_id = $1 and version = $2`, [d.id, d.currentVersion]);
      validator(c, t, v?.createdBy ?? null);
      if (d.status !== 'soumis') throw conflict('Ce livrable n’est pas soumis à validation.');
      if (!c.body.accept && !c.body.note) throw invalid('Indiquez ce qu’il faut reprendre.');
      const now = new Date().toISOString(),
        status = c.body.accept ? 'valide' : 'rejete';
      await c.db.update('deliverable_versions', v!.id, { status, decidedBy: c.user.id, decidedAt: now, decisionNote: c.body.note ?? null });
      await c.db.update('deliverables', d.id, {
        status,
        ...(c.body.accept ? { validatedVersion: v!.version, validatedBy: c.user.id, validatedAt: now } : {}),
      });
      await c.db.q(`update tasks set status = $2, updated_at = now() where id = $1 and status = 'a_valider' and $2 = 'en_cours'`, [
        t.id,
        c.body.accept ? 'a_valider' : 'en_cours',
      ]);
      await journal(
        c.db,
        c.user,
        {
          action: c.body.accept ? 'valider' : 'renvoyer',
          objectType: 'livrable',
          objectId: d.id,
          affairId: c.affair.id,
          summary: `« ${d.title} », version ${v!.version} : ${DELIVERABLE_STATUSES[status].toLowerCase()}`,
          details: { note: c.body.note },
        },
        c.requestId,
      );
      await settle(c.db, `livrable:${d.id}`);
      await notify(
        c.db,
        [v!.createdBy, t.assigneeId],
        {
          kind: 'validation',
          title: c.body.accept ? `« ${d.title} » est validé` : `« ${d.title} » est à reprendre`,
          body: c.body.note,
          link: `/affaires/${c.affair.id}/taches?tache=${t.id}`,
          affairId: c.affair.id,
        },
        c.user.id,
      );
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/affaires/:affairId/livrables/:deliverableId/redaction',
    tag: 'Livrables',
    summary: 'Obtenir un premier jet rédigé par Claude',
    access: { affaire: ['tache.contribuer', 'tache.affecter', 'tache.affecter.activite'] },
    body: z.object({ instructions: z.string().trim().max(2000).default('') }),
    async handler(c) {
      const d = await c.db.one<any>(
        `select d.*, t.title as task_title, t.description, t.acceptance, t.id as tid, t.assignee_id, t.activity_id from deliverables d join tasks t on t.id = d.task_id where d.id = $1 and d.affair_id = $2`,
        [c.params.deliverableId, c.affair.id],
      );
      if (!d) throw notFound('Livrable');
      await writable(c, { id: d.tid, assigneeId: d.assigneeId, activityId: d.activityId });
      const closed = c.reach === 'contribution' ? await closedFindings(c.db, c.affair.id, c.user.id) : null,
        f = await c.db.q<any>(
          `select f.id, f.code, f.category, f.obligation, f.title, f.statement, f.source_excerpt from task_findings x join findings f on f.id = x.finding_id where x.task_id = $1 and f.status <> 'rejete'`,
          [d.tid],
        ),
        brief = await c.db.one<any>(`select content from briefs where affair_id = $1 order by version desc limit 1`, [c.affair.id]),
        lessons = await c.db.q<any>(
          `select k.title, k.body from knowledge_uses u join knowledge k on k.id = u.knowledge_id where u.affair_id = $1 and u.decision = 'retenue'`,
          [c.affair.id],
        ),
        a = await affairName(c.db, c.affair.id);
      const { data, model } = await c.host.ai.run(c.db, {
        purpose: 'redaction',
        system: DRAFT_SYSTEM,
        schema: draftSchema,
        affairId: c.affair.id,
        userId: c.user.id,
        context: `<synthese>${packed(closed ? openBrief(brief?.content ?? [], closed.hidden) : (brief?.content ?? []))}</synthese>\n<exigences>${packed(f.map(({ id, ...x }: any) => (closed?.stripped.has(id) ? { ...x, sourceExcerpt: null } : x)))}</exigences>\n<enseignements>${packed(lessons)}</enseignements>`,
        prompt: `Client : ${a.clientName}. Affaire : ${a.name}.\nContribution à rédiger : « ${d.title} » (rubrique : ${SECTIONS[d.section as Section] ?? 'aucune'}).\nTâche : ${d.taskTitle}. ${d.description}\nCritères d'acceptation : ${(d.acceptance as any[]).map((x) => x.text).join(' ; ')}\nConsignes de l'auteur : ${c.body.instructions || 'aucune'}`,
      });
      return { content: data.texte, toComplete: data.a_completer, model };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/affaires/:affairId/reformulation',
    tag: 'Livrables',
    summary: 'Reformuler un passage selon une remarque',
    access: { affaire: ['tache.contribuer', 'tache.affecter', 'audit.decider', 'deck.modifier'] },
    body: z.object({
      text: z.string().trim().min(5).max(4000),
      remark: z.string().trim().max(1000).default('Rendre le passage plus concret et spécifique au client.'),
    }),
    async handler(c) {
      const a = await affairName(c.db, c.affair.id),
        closed = c.reach === 'contribution' ? (await closedFindings(c.db, c.affair.id, c.user.id)).hidden : new Set<string>(),
        f = (await loadFindings(c.db, c.affair.id, 'retenus')).filter((x) => !closed.has(x.id)).slice(0, 80);
      const { data, model } = await c.host.ai.run(c.db, {
        purpose: 'redaction',
        system: REWRITE_SYSTEM,
        schema: rewriteSchema,
        effort: 'low',
        maxTokens: 6000,
        affairId: c.affair.id,
        userId: c.user.id,
        prompt: `Client : ${a.clientName}.\n<faits>${f.map((x) => inert(x.statement)).join('\n')}</faits>\n<remarque>${inert(c.body.remark)}</remarque>\n<passage>${inert(c.body.text)}</passage>`,
      });
      return { text: data.texte, model };
    },
  }),
  /* ---------- Échanges et vues transverses ---------- */
  route({
    method: 'GET',
    path: '/affaires/:affairId/commentaires',
    tag: 'Échanges',
    summary: 'Lire les échanges sur un objet',
    access: { affaire: 'lecture' },
    query: z.object({ type: z.enum(['tache', 'chiffrage', 'audit', 'proposition', 'constat']), id: z.string() }),
    async handler(c) {
      await mayDiscuss(c, c.query.type, c.query.id);
      return c.db.q(
        `select k.id, k.body, k.created_at, ${PERSON('u', 'author')} from comments k left join users u on u.id = k.author_id where k.affair_id = $1 and k.object_type = $2 and k.object_id = $3 order by k.created_at`,
        [c.affair.id, c.query.type, c.query.id],
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/commentaires',
    tag: 'Échanges',
    summary: 'Commenter',
    access: { affaire: 'lecture' },
    body: z.object({
      type: z.enum(['tache', 'chiffrage', 'audit', 'proposition', 'constat']),
      id: z.string(),
      body: z.string().trim().min(1).max(3000),
    }),
    async handler(c) {
      await mayDiscuss(c, c.body.type, c.body.id);
      const id = newId('com');
      await c.db.insert('comments', {
        id,
        affairId: c.affair.id,
        objectType: c.body.type,
        objectId: c.body.id,
        body: c.body.body,
        authorId: c.user.id,
      });
      if (c.body.type === 'tache') {
        const t = await taskOf(c, c.body.id);
        await notify(
          c.db,
          [c.affair.ownerId, ...(await audience(c.db, t))],
          {
            kind: 'commentaire',
            title: `${c.user.firstName} ${c.user.lastName} a commenté ${t.code}`,
            body: c.body.body.slice(0, 160),
            link: `/affaires/${c.affair.id}/taches?tache=${t.id}`,
            affairId: c.affair.id,
          },
          c.user.id,
        );
      }
      return { id };
    },
  }),
  route({
    method: 'GET',
    path: '/contributions',
    tag: 'Tâches',
    summary: 'Suivre les contributions de toutes les affaires',
    access: 'connecte',
    query: z.object({ vue: z.enum(['miennes', 'activite', 'suivies', 'toutes']).default('miennes') }),
    async handler(c) {
      // Un paramètre n'est ajouté que s'il est cité : PostgreSQL refuse un paramètre sans emploi, faute d'en connaître le type.
      const p: unknown[] = [],
        $ = (v: unknown) => `$${p.push(v)}`,
        vue = c.query.vue;
      let scope = 'true';
      if (vue === 'miennes') {
        const me = $(c.user.id);
        scope = `${firmTask('t')} and (t.assignee_id = ${me} or exists (select 1 from task_contributors x where x.task_id = t.id and x.user_id = ${me}))`;
      }
      if (vue === 'activite') scope = `t.activity_id = any(${$(c.user.leads)}::text[])`;
      if (vue === 'suivies') {
        const me = $(c.user.id);
        scope = `(a.owner_id = ${me} or exists (select 1 from affair_members m where m.affair_id = a.id and m.user_id = ${me}) or a.division_id = any(${$(c.user.permissions.has('affaire.voir.division') ? c.user.divisions : [])}::text[]))`;
      }
      const rows = await c.db.q<any>(
        `select t.id, t.code, t.title, t.kind, t.status, t.priority, t.start_on, t.due_on, t.effort_days, t.progress, t.blocked_reason, t.phase, t.review, ${firmTask('t')} and (t.assignee_id = ${$(c.user.id)} or exists (select 1 from task_contributors x where x.task_id = t.id and x.user_id = ${$(c.user.id)})) as mine, ${PERSON('u', 'assignee')}, case when ac.id is null then null else jsonb_build_object('id', ac.id, 'key', ac.key, 'name', ac.name, 'color', ac.color) end as activity, jsonb_build_object('id', a.id, 'reference', a.reference, 'name', a.name, 'client', cl.name, 'dueAt', a.due_at, 'stage', a.stage) as affair, (t.due_on < current_date and t.status not in ('validee', 'annulee', 'a_valider')) as late, ${DELIV}
        from tasks t join affairs a on a.id = t.affair_id join clients cl on cl.id = a.client_id left join users u on u.id = t.assignee_id left join activities ac on ac.id = t.activity_id where ${scope} and t.status <> 'annulee' and (t.gate is null or t.gate = 'revue') and a.state = 'active' and a.stage not in ('remise', 'resultat', 'rex', 'cloture') and ${visibleSql(c.user, p)} order by t.due_on nulls last, t.priority`,
        p,
      );
      // Sur une affaire où l'on ne fait que contribuer, le plan de travail des autres ne se lit pas, ici comme dans l'affaire.
      const rights = await rightsOn(c.db, c.user, [...new Set(rows.map((r) => r.affair.id as string))]);
      return rows.filter((r) => r.mine || rights.get(r.affair.id)!.reach !== 'contribution');
    },
  }),
];

/** L'index garde un texte d'un seul tenant : les puces retrouvent leur ligne. */
const relisted = (s: string) => s.replace(/(^|[.;:!?])\s+([-•]|\d{1,2}[.)])\s+(?=\p{Lu})/gu, '$1\n$2 ').trim();

export async function saveDeliverable(
  c: Ctx,
  deliverableId: string,
  b: { content: string; documentId?: string | null; note?: string | null; submit: boolean; origin?: string; base?: number | null; auto?: boolean },
): Promise<{ version: number; savedAt: string }> {
  const d = await c.db.one<any>(`select * from deliverables where id = $1 and affair_id = $2 for update`, [deliverableId, c.affair.id]),
    now = new Date().toISOString();
  if (!d) throw notFound('Livrable');
  const t = await taskOf(c, d.taskId);
  await writable(c, t);
  if (b.submit && b.content.trim().length < 40 && !b.documentId) throw invalid('Le livrable est vide : rédigez-le ou joignez un document.');
  if (b.documentId && !(await c.db.one(`select 1 from documents where id = $1 and affair_id = $2`, [b.documentId, c.affair.id])))
    throw invalid('Document inconnu.');
  const last = await c.db.one<any>(
      `select v.*, u.first_name || ' ' || u.last_name as who from deliverable_versions v left join users u on u.id = v.created_by where v.deliverable_id = $1 order by v.version desc limit 1`,
      [d.id],
    ),
    status = b.submit ? 'soumis' : 'brouillon';
  if (b.base !== null && b.base !== undefined && last && last.version > b.base && last.createdBy !== c.user.id)
    throw conflict(
      `${last.who ?? 'Une autre personne'} a enregistré la version ${last.version} pendant que vous écriviez. Votre texte n’est pas enregistré : relisez cette version, puis enregistrez la vôtre à la suite.`,
    );
  let version: number;
  // Un brouillon de la même personne se met à jour ; une version soumise ou validée reste intacte et ouvre la suivante.
  if (last?.status === 'brouillon' && last.createdBy === c.user.id) {
    version = last.version;
    await c.db.update('deliverable_versions', last.id, {
      createdAt: now,
      content: b.content,
      documentId: b.documentId ?? null,
      note: b.note ?? null,
      status,
      origin: b.origin ?? 'humain',
    });
    if (b.auto && !b.submit) return { version, savedAt: now };
  } else {
    version = (last?.version ?? 0) + 1;
    await c.db.insert('deliverable_versions', {
      id: newId('lvr'),
      deliverableId: d.id,
      version,
      content: b.content,
      documentId: b.documentId ?? null,
      note: b.note ?? null,
      status,
      origin: b.origin ?? 'humain',
      createdBy: c.user.id,
    });
  }
  await c.db.update('deliverables', d.id, { status, currentVersion: version });
  if (['a_faire', 'validee'].includes(t.status) || (b.submit && t.status === 'en_cours')) {
    const pending = await c.db.one<any>(
      `select count(*)::int as n from deliverables where task_id = $1 and required and section is not null and status not in ('soumis', 'valide')`,
      [t.id],
    );
    await c.db.update('tasks', t.id, {
      status: b.submit && !pending!.n ? 'a_valider' : 'en_cours',
      progress:
        b.submit && !pending!.n
          ? Math.max(90, t.progress === 100 ? 90 : t.progress)
          : Math.min(80, Math.max(t.progress === 100 ? 60 : t.progress, 30)),
      validatedAt: null,
      validatedBy: null,
      completedAt: null,
    });
  }
  await journal(
    c.db,
    c.user,
    {
      action: b.submit ? 'soumettre' : 'enregistrer',
      objectType: 'livrable',
      objectId: d.id,
      affairId: c.affair.id,
      summary: `« ${d.title} », version ${version}${b.submit ? ' soumise à validation' : ' enregistrée'}`,
    },
    c.requestId,
  );
  if (d.status === 'soumis') await settle(c.db, `livrable:${d.id}`);
  if (b.submit)
    await notify(
      c.db,
      t.activityId ? [(await c.db.one<any>(`select lead_id from activities where id = $1`, [t.activityId]))?.leadId] : [c.affair.ownerId],
      {
        kind: 'validation',
        title: `« ${d.title} » à valider`,
        body: `${t.code}, ${c.affair.reference}`,
        link: `/affaires/${c.affair.id}/taches?tache=${t.id}`,
        affairId: c.affair.id,
        awaits: `livrable:${d.id}`,
      },
      c.user.id,
    );
  return { version, savedAt: now };
}
