import { z } from 'zod';
import { AFFAIR_STATES, OUTCOMES } from '@shared/domain.ts';
import { flowOf, PHASE_ORDER, stepOf, weakened, type WorkflowStep } from '@shared/workflow.ts';
import { PERMISSIONS, type Permission } from '@shared/permissions.ts';
import { dayOf, formatDay, timeOf, today, type Day } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import { canInAffair, firmTask, rightsOn, visibleSql, type AffairRow } from '../kernel/access.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { journal, SYSTEM, type Actor } from '../kernel/journal.ts';
import { meter } from '../kernel/tenancy.ts';
import { alphabetical } from '../kernel/order.ts';
import { readable, redact, seesOf } from '../kernel/redact.ts';
import { notify } from '../kernel/notify.ts';
import { patchOf, route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { closedFindings, fieldNames, healthOf, loadPlan, pendingApprovals, peopleNames, PERSON, thresholds } from './common.ts';
import { startApproval, effects, type Asking } from './approvals.ts';
import { completeGate, reopenGate } from './lifecycle.ts';
import {
  autoAdvance,
  enterStep,
  factsOf,
  gatesFor,
  graphOf,
  phaseStep,
  pickWorkflow,
  routeOf,
  onReady,
  runActions,
  shortFlow,
  stepKey,
  trace,
  watched,
} from './workflow-engine.ts';

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/, 'date attendue au format AAAA-MM-JJ'),
  instant = z.string().datetime({ offset: true, message: 'date et heure attendues' });
export const affairInput = z.object({
  name: z.string().trim().min(3, 'trois caractères au moins').max(160),
  clientId: z.string().min(1, 'client à choisir'),
  consultationRef: z.string().trim().max(80).nullish(),
  consultationType: z.enum(['RFI', 'RFP', 'RFQ']),
  serviceType: z.enum(['forfait', 'regie', 'mco', 'hybride']),
  ownerId: z.string().optional(),
  divisionId: z.string().nullish(),
  estimatedBudget: z.number().positive().max(1e10).nullish(),
  publishedOn: day.nullish(),
  receivedOn: day.nullish(),
  questionsDueOn: day.nullish(),
  dueAt: instant.nullish(),
  defenseOn: day.nullish(),
  priority: z.enum(['P1', 'P2', 'P3', 'P4']).default('P3'),
  confidentiality: z.enum(['standard', 'restreinte']).default('standard'),
  summary: z.string().trim().max(4000).nullish(),
});
/** Une phase vient-elle avant une autre dans une réponse ? Vaut pour tous les workflows. */
const earlier = (a: string, b: string) => PHASE_ORDER.indexOf(a as never) < PHASE_ORDER.indexOf(b as never),
  upTo = (a: string, b: string) => !earlier(b, a);

/** Numéro suivant dans l'année de réception : un dossier reçu fin décembre et saisi en janvier garde l'année de son arrivée. */
export async function nextReference(db: Db, receivedOn: Day): Promise<string> {
  await db.q(`select pg_advisory_xact_lock(712027)`);
  const year = receivedOn.slice(0, 4),
    last = await db.one<{ n: number }>(`select coalesce(max(substring(reference from '\\d+$')::int), 0) as n from affairs where reference like $1`, [
      `AFF-${year}-%`,
    ]);
  return `AFF-${year}-${String((last?.n ?? 0) + 1).padStart(3, '0')}`;
}
/** Ce qu'une réception apporte à l'affaire qu'elle ouvre ; branché par le module des connecteurs. */
export const onOpened: { reception?: (c: Ctx<any, any>, receptionId: string, affairId: string) => Promise<void> } = {};
type AffairInput = Omit<z.output<typeof affairInput>, 'ownerId'> & { ownerId: string };
/** Ouvre une affaire dans son workflow. Sert à la saisie comme à une arrivée par connecteur. */
export async function openAffair(
  host: Host,
  db: Db,
  actor: Actor,
  b: AffairInput,
  workflowId?: string | null,
  requestId?: string,
): Promise<{ id: string; reference: string }> {
  checkDates(b);
  await checkRefs(db, b);
  const id = newId('aff'),
    reference = await nextReference(db, b.receivedOn ?? today()),
    divisionId = b.divisionId ?? (await db.one<any>(`select division_id from users where id = $1`, [b.ownerId]))?.divisionId ?? null;
  const { versionId, graph } = await pickWorkflow(db, { ...b, divisionId }, workflowId),
    first = stepOf(graph, graph.start)!;
  await db.insert('affairs', {
    ...b,
    id,
    reference,
    divisionId,
    receivedOn: b.receivedOn ?? today(),
    launchedOn: today(),
    createdBy: actor.id,
    workflowVersionId: versionId,
    step: first.key,
    stage: first.phase,
    autoStep: watched(first),
  });
  await db.insert('stage_history', {
    id: newId('stg'),
    affairId: id,
    toStage: first.phase,
    toStep: first.key,
    stepLabel: first.label,
    actorId: actor.id,
  });
  await meter(db, 'affaires');
  await journal(
    db,
    actor,
    { action: 'creer', objectType: 'affaire', objectId: id, affairId: id, summary: `Affaire ${reference} créée : ${b.name}` },
    requestId,
  );
  await notify(
    db,
    [b.ownerId],
    { kind: 'affaire', title: `Affaire ${reference} confiée`, body: b.name, link: `/affaires/${id}`, affairId: id },
    actor.id ?? undefined,
  );
  if (first.onEnter.length)
    await runActions(
      { host, db, affair: (await db.one<any>(`select * from affairs where id = $1`, [id]))!, step: first, actor, requestId },
      first.onEnter,
    );
  return { id, reference };
}
const HEAD = `a.*, jsonb_build_object('id', c.id, 'name', c.name, 'sector', c.sector, 'logoStatus', c.logo_status, 'logoDocumentId', c.logo_document_id) as client, ${PERSON('o', 'owner')}, case when d.id is null then null else jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name) end as division`;
const FROM = `from affairs a join clients c on c.id = a.client_id join users o on o.id = a.owner_id left join divisions d on d.id = a.division_id`;

/** Ajoute santé, avancement et montant aux affaires listées. Prix et budget suivent les droits de la personne sur chaque affaire, pas seulement ceux de son profil. */
export async function decorate(c: Ctx<any, any>, rows: any[]): Promise<any[]> {
  const ids = rows.map((r) => r.id),
    [plans, pend, names, t] = [await loadPlan(c.db, ids), await pendingApprovals(c.db, ids), await peopleNames(c.db), await thresholds(c.db)];
  const amounts = ids.length
    ? new Map(
        (
          await c.db.q<any>(
            `select distinct on (affair_id) affair_id, (totals->>'sell')::float8 as sell, status from estimate_versions where affair_id = any($1::text[]) order by affair_id, (status = 'approuve') desc, created_at desc`,
            [ids],
          )
        ).map((x) => [x.affairId, x]),
      )
    : new Map();
  const rights = await rightsOn(c.db, c.user, ids),
    graphs = new Map(
      await Promise.all([...new Set(rows.map((r) => r.workflowVersionId as string | null))].map(async (v) => [v, await graphOf(c.db, v)] as const)),
    );
  return rows.map((r) => {
    const { projection, ...health } = healthOf(r, plans.get(r.id)!, t, pend.get(r.id) ?? [], names),
      amount = amounts.get(r.id),
      mine = rights.get(r.id)!,
      seePrice = mine.can('chiffrage.voir'),
      outside = mine.reach === 'contribution';
    const graph = graphs.get(r.workflowVersionId)!;
    return {
      ...r,
      health,
      step: stepKey(r),
      stepLabel: stepOf(graph, stepKey(r))?.label ?? r.stage,
      flow: shortFlow(graph, r),
      seePrice,
      amount: seePrice && amount ? { sell: amount.sell, status: amount.status } : null,
      awardedAmount: seePrice ? r.awardedAmount : null,
      estimatedBudget: mine.can('affaire.modifier') || !outside ? r.estimatedBudget : null,
      // Le contexte concurrentiel, le motif de décision et le commentaire du résultat restent à ceux qui portent l'affaire.
      ...(outside ? { signals: {}, goReason: null, outcomeNote: null } : {}),
      criticalCount: projection.critical.size,
    };
  });
}
export const listAffairs = async (c: Ctx<any, any>, where = 'true', params: unknown[] = [], order = 'a.due_at nulls last') => {
  const p = [...params],
    visible = visibleSql(c.user, p);
  return decorate(c, await c.db.q(`select ${HEAD} ${FROM} where ${visible} and (${where}) order by ${order}`, p));
};

export interface DateGap {
  field: 'dueAt' | 'questionsDueOn' | 'defenseOn';
  label: string;
  affair: string | null;
  day: string;
  time: string | null;
  code: string;
  document: string | null;
}
const STEPS = [
  ['remise', 'dueAt', 'la remise des offres'],
  ['questions', 'questionsDueOn', 'la limite des questions'],
  ['soutenance', 'defenseOn', 'la soutenance'],
] as const;
/**
 * Dates lues dans le dossier, quand l'affaire en indique une autre. Le rectificatif d'un client avance ou recule la remise :
 * l'échéance de l'affaire ne bouge pas toute seule, mais l'écart ne passe pas inaperçu.
 */
export async function dateGaps(
  db: Db,
  a: { id: string; state?: string; submittedAt?: string | null; dueAt: string | null; questionsDueOn?: string | null; defenseOn?: string | null },
): Promise<DateGap[]> {
  if (a.submittedAt || (a.state && a.state !== 'active')) return [];
  const read = await db.q<any>(
    `select code, value, source_document, superseded is not null as changed from findings where affair_id = $1 and value->>'kind' = 'date' and value->>'role' in ('remise', 'questions', 'soutenance') and status <> 'rejete' order by superseded is not null desc, code`,
    [a.id],
  );
  return STEPS.flatMap(([role, field, label]) => {
    const said = read.filter((f) => f.value.role === role),
      iso = a[field] ?? null,
      day = iso ? dayOf(iso) : null,
      hour = field === 'dueAt' && iso ? timeOf(iso) : null;
    // Deux dates dans le dossier dont l'une est celle de l'affaire : la contradiction est déjà signalée par l'analyse.
    if (!said.length || said.some((f) => f.value.day === day && (!f.value.time || !hour || f.value.time === hour))) return [];
    const f = said[0]!;
    return [
      {
        field,
        label,
        affair: iso,
        day: f.value.day as string,
        time: (f.value.time as string | undefined) ?? null,
        code: f.code as string,
        document: f.sourceDocument as string | null,
      },
    ];
  });
}

/** Garde les dates du dossier d'affaire cohérentes entre elles. */
function checkDates(a: Partial<Record<string, any>>): void {
  const due = a.dueAt ? dayOf(a.dueAt) : null;
  if (a.receivedOn && a.receivedOn > today()) throw invalid('La date de réception est dans le futur.');
  if (a.publishedOn && a.receivedOn && a.publishedOn > a.receivedOn) throw invalid('La date de réception précède la date de publication.');
  if (due && a.receivedOn && a.receivedOn > due) throw invalid('La date limite de remise précède la date de réception.');
  if (due && a.defenseOn && a.defenseOn < due) throw invalid('La soutenance ne peut pas précéder la remise.');
  if (due && a.questionsDueOn && a.questionsDueOn > due) throw invalid('La limite des questions dépasse la date de remise.');
}
async function checkRefs(db: Db, b: { clientId?: string; ownerId?: string; divisionId?: string | null }): Promise<void> {
  if (b.clientId && !(await db.one(`select 1 from clients where id = $1`, [b.clientId]))) throw invalid('Client inconnu.');
  if (b.ownerId && !(await db.one(`select 1 from users where id = $1 and active`, [b.ownerId]))) throw invalid('Commercial inconnu ou inactif.');
  if (b.divisionId && !(await db.one(`select 1 from divisions where id = $1 and active`, [b.divisionId]))) throw invalid('Division inconnue.');
}

/** Demande l'accord prévu par une étape à ses valideurs. */
async function askStep(c: Asking, a: AffairRow, step: WorkflowStep, note?: string, by?: Actor): Promise<string> {
  const activityIds = (
    await c.db.q<any>(`select distinct activity_id as id from tasks where affair_id = $1 and activity_id is not null and status <> 'annulee'`, [a.id])
  ).map((x) => x.id as string);
  return startApproval(
    c,
    {
      type: 'etape',
      objectId: step.key,
      summary: note || `Étape « ${step.label} »`,
      context: { serviceType: a.serviceType, divisionId: a.divisionId, activityIds, ownerId: a.ownerId, regles: step.approvals, etape: step.label },
    },
    by,
  );
}
// Partie d'elle-même, la demande est faite au nom de qui porte l'affaire : il ne peut pas l'approuver, et peut la retirer.
onReady.ask = async ({ db, affair, step, requestId }) => {
  const a = affair as AffairRow,
    user = (await db.one<any>(`select id, first_name, last_name from users where id = $1`, [a.ownerId]))!;
  await askStep({ db, affair: a, user, requestId }, a, step, undefined, SYSTEM);
  await notify(db, [a.ownerId], {
    kind: 'validation',
    title: `Validation demandée pour « ${step.label} » sur ${a.reference}`,
    body: 'Les conditions de l’étape sont remplies.',
    link: `/affaires/${a.id}/synthese`,
    affairId: a.id,
  });
};

export const affairRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/affaires',
    tag: 'Affaires',
    summary: 'Lister les affaires visibles',
    access: 'connecte',
    query: z.object({
      portee: z.enum(['miennes', 'toutes']).default('toutes'),
      etat: z.enum(['en_cours', 'terminees', 'toutes']).default('toutes'),
      q: z.string().optional(),
      client: z.string().optional(),
    }),
    handler: (c) => {
      const p: unknown[] = [],
        w: string[] = ['true'],
        $ = (v: unknown) => `$${p.push(v)}`;
      if (c.query.portee === 'miennes') {
        const me = $(c.user.id);
        w.push(
          `(a.owner_id = ${me} or exists (select 1 from affair_members m where m.affair_id = a.id and m.user_id = ${me}) or exists (select 1 from tasks t where t.affair_id = a.id and ${firmTask('t')} and (t.assignee_id = ${me} or exists (select 1 from task_contributors x where x.task_id = t.id and x.user_id = ${me}))))`,
        );
      }
      if (c.query.etat === 'en_cours') w.push(`a.closed_at is null and a.stage <> 'cloture'`);
      if (c.query.etat === 'terminees') w.push(`a.stage = 'cloture'`);
      if (c.query.client) w.push(`a.client_id = ${$(c.query.client)}`);
      if (c.query.q) {
        const q = $(`%${c.query.q}%`);
        w.push(`(a.name ilike ${q} or a.reference ilike ${q} or a.consultation_ref ilike ${q} or c.name ilike ${q})`);
      }
      // En cours : la remise la plus proche d'abord. Terminées : la décision la plus récente d'abord.
      return listAffairs(
        c,
        w.join(' and '),
        p,
        c.query.etat === 'terminees'
          ? `coalesce(a.outcome_on, a.closed_at::date) desc nulls last, a.created_at desc`
          : `(a.stage in ('resultat', 'rex', 'cloture'))::int, a.due_at nulls last, a.created_at desc`,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires',
    tag: 'Affaires',
    summary: 'Créer une affaire',
    access: { profil: 'affaire.creer' },
    body: affairInput.extend({
      workflowId: z.string().nullish().describe('Workflow à suivre ; choisi d’après la consultation s’il n’est pas donné'),
      receptionId: z.string().nullish().describe('Réception d’où vient la consultation : ses pièces et son lien suivent'),
    }),
    async handler(c) {
      const { workflowId, receptionId, ...b } = c.body,
        ownerId = b.ownerId ?? c.user.id;
      if (ownerId !== c.user.id && !c.user.permissions.has('affaire.modifier.toutes'))
        throw forbidden('Vous ne pouvez créer une affaire qu’à votre nom.');
      const made = await openAffair(c.host, c.db, c.user, { ...b, ownerId }, workflowId, c.requestId);
      if (receptionId) await onOpened.reception?.(c, receptionId, made.id);
      return made;
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId',
    tag: 'Affaires',
    summary: 'Consulter une affaire',
    access: { affaire: 'lecture' },
    async handler(c) {
      const row = (await c.db.q<any>(`select ${HEAD} ${FROM} where a.id = $1`, [c.affair.id]))[0],
        [full] = await decorate(c, [row]);
      const members = alphabetical(
        await c.db.q(
          `select u.id, u.first_name, u.last_name, u.job_title, 'membre' as via from affair_members m join users u on u.id = m.user_id where m.affair_id = $1`,
          [c.affair.id],
        ),
        'lastName',
        'firstName',
      );
      const contributors = await c.db.q(
        `select u.id, u.first_name, u.last_name, u.job_title, count(*)::int as tasks, count(*) filter (where t.status = 'validee')::int as done, max(ac.name) as activity from tasks t join users u on u.id = t.assignee_id left join activities ac on ac.id = t.activity_id where t.affair_id = $1 and t.status <> 'annulee' and ${firmTask('t')} group by u.id order by count(*) desc`,
        [c.affair.id],
      );
      const history = await c.db.q(
        `select h.id, h.from_stage, h.to_stage, h.from_step, h.to_step, h.step_label, h.reason, h.waived, h.at, ${PERSON('u', 'actor')} from stage_history h left join users u on u.id = h.actor_id where h.affair_id = $1 order by h.at`,
        [c.affair.id],
      );
      const way = await routeOf(c.db, c.affair),
        { flow, previous } = way,
        next = way.next?.key ?? null,
        closed = c.reach === 'contribution' ? [...(await closedFindings(c.db, c.affair.id, c.user.id)).hidden] : [],
        counts = await c.db.one(
          `select (select count(*)::int from documents where affair_id = $1 and deleted_at is null and ($2 or (confidentiality = 'standard' and kind not in ('chiffrage', 'proposition')))) as documents, (select count(*)::int from findings where affair_id = $1 and status = 'propose' and $3) as to_review, (select count(*)::int from client_questions where affair_id = $1 and status = 'a_poser' and coalesce(finding_id, '') <> all($4::text[])) as questions`,
          [c.affair.id, c.reach !== 'contribution', c.can('analyse.revoir'), closed],
        );
      return {
        ...full,
        members,
        contributors,
        history: c.reach === 'contribution' ? history.map((h: any) => ({ ...h, reason: null })) : history,
        next,
        previous,
        flow,
        stepDoing: way.step.description ?? '',
        stepApprovals: way.step.approvals,
        stepAuto: way.step.auto,
        workflow: await c.db.one(
          `select w.id, w.name, w.standard, w.affair_id is not null as own, v.number, v.id as version_id, exists (select 1 from workflow_versions n where n.workflow_id = w.id and n.status = 'publiee' and n.id <> v.id) as outdated from workflow_versions v join workflows w on w.id = v.workflow_id where v.id = $1`,
          [c.affair.workflowVersionId],
        ),
        counts,
        reach: c.reach,
        relation: c.relation,
        gates: c.affair.state === 'active' ? await gatesFor(c.db, c.affair) : [],
        dateGaps: c.reach === 'contribution' ? [] : await dateGaps(c.db, c.affair as any),
        can: (Object.keys(PERMISSIONS) as Permission[]).filter((p) => canInAffair(c.user, c.relation, p)),
      };
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId',
    tag: 'Affaires',
    summary: 'Modifier une affaire',
    access: { affaire: 'affaire.modifier' },
    body: affairInput.partial(),
    async handler(c) {
      if (c.affair.stage === 'cloture') throw conflict('Cette affaire est clôturée : elle n’est plus modifiable.');
      const b = patchOf(c);
      if (b.ownerId && b.ownerId !== c.affair.ownerId && !c.user.permissions.has('affaire.modifier.toutes'))
        throw forbidden('Seule une direction peut changer le commercial responsable.');
      checkDates({ ...c.affair, ...b });
      await checkRefs(c.db, b);
      if ((b.serviceType && b.serviceType !== c.affair.serviceType) || (b.consultationType && b.consultationType !== c.affair.consultationType)) {
        const graph = await graphOf(c.db, c.affair.workflowVersionId as string),
          next = { ...c.affair, ...b } as any,
          key = stepKey(next);
        if (!flowOf(graph, graph.start, [], await factsOf(c.db, next)).includes(key))
          throw conflict(`Le parcours demandé ne comporte pas l’étape en cours (${stepOf(graph, key)?.label ?? key}). Revenez d’abord à l’analyse.`);
        // Une fois la réponse engagée, requalifier la consultation ne doit pas servir à sauter l'accord sur le prix.
        if (!['qualification', 'analyse'].includes(c.affair.stage)) {
          const lost = weakened(graph, key, graph, key, await factsOf(c.db, c.affair), await factsOf(c.db, next));
          if (lost.length)
            c.need(
              'affaire.deroger',
              `Ce changement de type ferait sortir l’affaire de contrôles prévus, ce qui relève d’une direction : ${lost.join(', ').toLowerCase()}.`,
            );
        }
      }
      await c.db.update('affairs', c.affair.id, { ...b, updatedAt: new Date().toISOString() });
      const changed = Object.keys(b).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(c.affair[k]));
      if (changed.length)
        await journal(
          c.db,
          c.user,
          {
            action: 'modifier',
            objectType: 'affaire',
            objectId: c.affair.id,
            affairId: c.affair.id,
            summary: `Affaire modifiée : ${fieldNames(changed)}`,
            details: {
              avant: Object.fromEntries(changed.map((k) => [k, c.affair[k] ?? null])),
              apres: Object.fromEntries(changed.map((k) => [k, b[k]])),
            },
          },
          c.requestId,
        );
      if (b.ownerId)
        await notify(
          c.db,
          [b.ownerId],
          {
            kind: 'affaire',
            title: `Affaire ${c.affair.reference} confiée`,
            body: c.affair.name,
            link: `/affaires/${c.affair.id}`,
            affairId: c.affair.id,
          },
          c.user.id,
        );
    },
  }),
  route({
    method: 'PUT',
    path: '/affaires/:affairId/membres',
    tag: 'Affaires',
    summary: 'Définir les membres de l’affaire',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ userIds: z.array(z.string()).max(60) }),
    async handler(c) {
      const before = (await c.db.q<any>(`select user_id from affair_members where affair_id = $1`, [c.affair.id])).map((x) => x.userId),
        ids = [...new Set(c.body.userIds)].filter((x) => x !== c.affair.ownerId);
      await c.db.remove('affair_members', { affairId: c.affair.id });
      await c.db.insert(
        'affair_members',
        ids.map((userId) => ({ affairId: c.affair.id, userId })),
      );
      await journal(
        c.db,
        c.user,
        {
          action: 'membres',
          objectType: 'affaire',
          objectId: c.affair.id,
          affairId: c.affair.id,
          summary: `Équipe de l’affaire : ${plural(ids.length, 'membre')}`,
          details: { avant: before, apres: ids },
        },
        c.requestId,
      );
      await notify(
        c.db,
        ids.filter((x) => !before.includes(x)),
        {
          kind: 'affaire',
          title: `Vous rejoignez l’affaire ${c.affair.reference}`,
          body: c.affair.name,
          link: `/affaires/${c.affair.id}`,
          affairId: c.affair.id,
        },
        c.user.id,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/decision',
    tag: 'Cycle de vie',
    summary: 'Décider de répondre ou non',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ decision: z.enum(['go', 'no_go']), reason: z.string().trim().min(5, 'motif attendu').max(1000) }),
    async handler(c) {
      if (c.affair.stage !== 'qualification') throw conflict('La décision se prend pendant la qualification.');
      const no = c.body.decision === 'no_go';
      await c.db.update('affairs', c.affair.id, {
        goDecision: c.body.decision,
        goReason: c.body.reason,
        goBy: c.user.id,
        goAt: new Date().toISOString(),
      });
      if (no) await stop(c, c.body.reason);
      await journal(
        c.db,
        c.user,
        {
          action: 'decision',
          objectType: 'affaire',
          objectId: c.affair.id,
          affairId: c.affair.id,
          summary: no ? 'Décision de ne pas répondre' : 'Décision de répondre',
          details: c.body,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/etape',
    tag: 'Cycle de vie',
    summary: 'Changer d’étape',
    access: { affaire: ['affaire.modifier', 'affaire.deroger'] },
    body: z.object({
      to: z.string().min(1).max(60).describe('Clé de l’étape visée'),
      reason: z.string().trim().max(1000).optional(),
      waive: z.array(z.string()).max(20).default([]),
    }),
    async handler(c) {
      const a = c.affair,
        { graph, step, next, previous } = await routeOf(c.db, a),
        to = stepOf(graph, c.body.to);
      if (a.state === 'suspendue') throw conflict('L’affaire est suspendue. Réactivez-la d’abord.');
      const go = { host: c.host, db: c.db, actor: c.user, affair: a, from: step, requestId: c.requestId };
      if (to && previous.includes(to.key)) {
        if (!c.body.reason || c.body.reason.length < 5) throw invalid('Un retour en arrière demande un motif.');
        if (a.submittedAt && earlier(to.phase, 'remise'))
          throw conflict('L’offre est déjà remise : le dossier ne peut plus revenir en construction.');
        await reopenGate(
          c.db,
          a.id,
          (['audit', 'validation', 'proposition'] as const).filter((p) => upTo(to.phase, p)),
        );
        await enterStep({ ...go, from: undefined, to, reason: c.body.reason });
        return { stage: to.phase, step: to.key };
      }
      if (!to || to.key !== next?.key) throw invalid(`L’étape suivante est « ${next?.label ?? 'aucune'} ».`);
      if (to.phase === 'cloture') c.need('affaire.cloturer');
      const gates = await gatesFor(c.db, a, step),
        missing = gates.filter((g) => !g.ok),
        refused = missing.filter((g) => !c.body.waive.includes(g.key) || !g.waivable);
      if (refused.length) throw conflict(`Conditions non remplies : ${refused.map((g) => g.label.toLowerCase()).join(', ')}.`, refused);
      if (missing.length) {
        c.need('affaire.deroger', 'Une dérogation relève d’une direction.');
        if (!c.body.reason || c.body.reason.length < 10) throw invalid('Une dérogation demande un motif précis.');
      }
      await enterStep({ ...go, to, reason: c.body.reason ?? null, waived: missing.map((g) => ({ key: g.key, label: g.label, detail: g.detail })) });
      return { stage: to.phase, step: to.key };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/points',
    tag: 'Cycle de vie',
    summary: 'Cocher ou décocher un point de contrôle de l’étape',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ key: z.string().max(80), done: z.boolean() }),
    async handler(c) {
      const { step } = await routeOf(c.db, c.affair),
        rule = step.gates.find((g) => g.key === 'manuel' && g.id === c.body.key),
        at = `${step.key}/${c.body.key}`;
      if (!rule) throw notFound('Point de contrôle de l’étape en cours');
      const { [at]: _gone, ...rest } = (c.affair.stepChecks ?? {}) as Record<string, unknown>;
      await c.db.update('affairs', c.affair.id, {
        stepChecks: c.body.done
          ? { ...rest, [at]: { by: `${c.user.firstName} ${c.user.lastName}`, userId: c.user.id, at: new Date().toISOString() } }
          : rest,
      });
      await journal(
        c.db,
        c.user,
        {
          action: c.body.done ? 'cocher' : 'decocher',
          objectType: 'affaire',
          objectId: c.affair.id,
          affairId: c.affair.id,
          summary: `${rule.label} : ${c.body.done ? 'fait' : 'à refaire'}`,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/etape/validation',
    tag: 'Cycle de vie',
    summary: 'Demander la validation de l’étape en cours',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ note: z.string().trim().max(600).optional() }),
    async handler(c) {
      const a = c.affair,
        { step } = await routeOf(c.db, a);
      if (!step.approvals.length) throw conflict('Cette étape ne demande pas de validation.');
      if (
        await c.db.one(`select 1 from approvals where object_type = 'etape' and affair_id = $1 and object_id = $2 and status = 'en_cours'`, [
          a.id,
          step.key,
        ])
      )
        throw conflict('Une demande est déjà en attente de décision.');
      return { id: await askStep(c, a, step, c.body.note) };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/etat',
    tag: 'Cycle de vie',
    summary: 'Suspendre, reprendre ou abandonner',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ state: z.enum(['active', 'suspendue', 'abandonnee']), reason: z.string().trim().min(5, 'motif attendu').max(1000) }),
    async handler(c) {
      const a = c.affair,
        to = c.body.state;
      if (a.stage === 'cloture' || a.state === 'abandonnee') throw conflict('Cette affaire est terminée.');
      if (to === 'abandonnee') {
        if (a.submittedAt) throw conflict('L’offre est remise : renseignez le résultat de la consultation.');
        await stop(c, c.body.reason);
      } else await c.db.update('affairs', a.id, { state: to, updatedAt: new Date().toISOString() });
      await journal(
        c.db,
        c.user,
        {
          action: 'etat',
          objectType: 'affaire',
          objectId: a.id,
          affairId: a.id,
          summary: `Affaire ${AFFAIR_STATES[to].toLowerCase()}`,
          details: c.body,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/remise',
    tag: 'Cycle de vie',
    summary: 'Enregistrer la remise de l’offre',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ at: instant, channel: z.string().trim().min(3, 'canal attendu').max(160) }),
    async handler(c) {
      if (c.affair.stage !== 'remise') throw conflict('L’affaire n’est pas à l’étape de remise.');
      if (new Date(c.body.at).getTime() > Date.now() + 60_000) throw invalid('La date de remise est dans le futur.');
      await c.db.update('affairs', c.affair.id, { submittedAt: c.body.at, submissionChannel: c.body.channel });
      await completeGate(c.db, c.affair.id, 'remise', c.user.id);
      const late = c.affair.dueAt && c.body.at > c.affair.dueAt;
      await journal(
        c.db,
        c.user,
        {
          action: 'remettre',
          objectType: 'affaire',
          objectId: c.affair.id,
          affairId: c.affair.id,
          summary: `Offre remise${late ? ' après la date limite' : ' dans les délais'} (${c.body.channel})`,
          details: c.body,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/resultat',
    tag: 'Cycle de vie',
    summary: 'Enregistrer le résultat de la consultation',
    access: { affaire: 'affaire.modifier' },
    body: z.object({
      outcome: z.enum(['gagnee', 'perdue', 'sans_suite']),
      on: day,
      note: z.string().trim().max(2000).optional(),
      awardedAmount: z.number().positive().nullish(),
    }),
    async handler(c) {
      if (c.affair.stage !== 'resultat') throw conflict('L’affaire n’attend pas de résultat à cette étape.');
      if (c.body.on > today()) throw invalid('La date de la décision est dans le futur.');
      if (c.affair.submittedAt && c.body.on < dayOf(c.affair.submittedAt))
        throw invalid(`La décision ne peut pas précéder la remise de l’offre, le ${formatDay(dayOf(c.affair.submittedAt))}.`);
      await c.db.update('affairs', c.affair.id, {
        outcome: c.body.outcome,
        outcomeOn: c.body.on,
        outcomeNote: c.body.note ?? null,
        awardedAmount: c.body.awardedAmount ?? null,
      });
      await journal(
        c.db,
        c.user,
        {
          action: 'resultat',
          objectType: 'affaire',
          objectId: c.affair.id,
          affairId: c.affair.id,
          summary: `Résultat : ${OUTCOMES[c.body.outcome].toLowerCase()} le ${formatDay(c.body.on)}`,
          details: c.body,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/journal',
    tag: 'Affaires',
    summary: 'Consulter le journal de l’affaire',
    access: { affaire: 'lecture' },
    // Une écriture garde ce qui a changé, prix et coûts compris : chacun n'en lit que ce que ses droits sur l'affaire lui ouvrent.
    async handler(c) {
      if (c.reach === 'contribution') throw forbidden();
      const see = seesOf(c.can);
      return (
        await c.db.q<any>(
          `select seq, at, actor_label, action, object_type, object_id, summary, details from audit_log where affair_id = $1 order by seq desc limit 300`,
          [c.affair.id],
        )
      )
        .filter((r) => readable(r.objectType, c.can))
        .map((r) => ({ ...r, summary: redact(r.summary, see), details: redact(r.details, see) }));
    },
  }),
];

/** Réponse arrêtée : l'affaire passe au retour d'expérience, seule étape qui lui reste. */
async function stop(c: Ctx<any, any>, reason: string): Promise<void> {
  const graph = await graphOf(c.db, c.affair.workflowVersionId as string);
  await enterStep({
    host: c.host,
    db: c.db,
    actor: c.user,
    affair: c.affair,
    to: phaseStep(graph, 'rex')!,
    reason,
    silent: true,
    values: { state: 'abandonnee', outcome: 'abandonnee', outcomeOn: today(), outcomeNote: reason },
  });
}
effects.etape = async (c, a, outcome) => {
  await trace(
    c.db,
    a.affairId,
    a.objectId,
    'validation',
    `Validation ${{ approuve: 'obtenue', refuse: 'refusée', a_corriger: 'à reprendre' }[outcome]}`,
    outcome === 'approuve',
  );
  await autoAdvance(c.host, c.db, a.affairId, c.requestId);
};
export async function affairName(
  db: Db,
  id: string,
): Promise<{
  reference: string;
  name: string;
  clientName: string;
  ownerId: string;
  divisionId: string | null;
  serviceType: string;
  consultationType: string;
  dueAt: string | null;
  consultationRef: string | null;
  launchedOn: string | null;
  receivedOn: string | null;
  clientId: string;
}> {
  const a = await db.one<any>(
    `select a.reference, a.name, a.owner_id, a.division_id, a.service_type, a.consultation_type, a.due_at, a.consultation_ref, a.launched_on, a.received_on, a.client_id, c.name as client_name from affairs a join clients c on c.id = a.client_id where a.id = $1`,
    [id],
  );
  if (!a) throw notFound('Affaire');
  return a;
}
