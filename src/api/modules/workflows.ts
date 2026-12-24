/** Bibliothèque de workflows : création, édition en brouillon, contrôle, simulation, publication, choix pour une affaire. */
import { z } from 'zod';
import { PRIORITIES, STAGES, type Priority, type Stage } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import {
  checkGraph,
  FACTS,
  flowOf,
  GATES,
  linksFrom,
  nextLink,
  readCondition,
  standardGraph,
  stepOf,
  targets,
  weakened,
  type FactKey,
  type GateKey,
  type WorkflowGraph,
} from '@shared/workflow.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { patchOf, route, type Ctx, type Route } from '../kernel/route.ts';
import { PERSON } from './common.ts';
import { enterStep, factsOf, gatesFor, graphOf, phaseStep, routeOf, stepKey, watched } from './workflow-engine.ts';

type C = Ctx<any, any>;
const access = { profil: 'admin.workflows' } as const,
  tag = 'Workflows',
  feature = 'workflows' as const;
const assignee = z
  .string()
  .regex(
    /^(commercial|responsable_activite|directeur_division|direction_commerciale|autorite_financiere|role:[a-z0-9_]{2,60}|user:usr_[0-9a-z]+)$/,
    'responsable inconnu',
  );
const priority = z.enum(Object.keys(PRIORITIES) as [Priority]);
const action = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('tache'),
    title: z.string().trim().max(160),
    description: z.string().trim().max(2000).optional(),
    assignee: assignee.nullable(),
    activityId: z.string().nullish(),
    priority: priority.default('P3'),
    dueDays: z.number().int().min(0).max(120),
    deliverable: z.string().trim().max(160).optional(),
  }),
  z.object({ kind: z.literal('agent'), agent: z.string().max(40), instruction: z.string().trim().max(1000).optional() }),
  z.object({
    kind: z.literal('notification'),
    to: z.array(assignee).max(10),
    title: z.string().trim().max(160),
    body: z.string().trim().max(1000).optional(),
    email: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('webhook'),
    event: z
      .string()
      .trim()
      .regex(/^[a-z0-9_.]{3,60}$/, 'nom d’événement : lettres minuscules, chiffres, points'),
    connectionId: z.string().max(60).nullish().describe('Connexion visée ; absente : tous les webhooks sortants'),
  }),
]);
const actions = z.array(action).max(20),
  condition = z.object({
    mode: z.enum(['toutes', 'une']),
    tests: z
      .array(
        z.object({
          fact: z.enum(Object.keys(FACTS) as [FactKey]),
          op: z.enum(['parmi', 'hors', 'min', 'max', 'vrai', 'faux']),
          value: z.union([z.array(z.string().max(80)).max(40), z.number()]).optional(),
        }),
      )
      .max(8),
  });
export const graphSchema = z.object({
  start: z.string(),
  steps: z
    .array(
      z.object({
        key: z.string(),
        phase: z.enum(Object.keys(STAGES) as [Stage]),
        label: z.string().trim().max(60),
        description: z.string().trim().max(400).optional(),
        owner: assignee,
        delay: z.object({ days: z.number().int().min(1).max(250), from: z.enum(['entree', 'remise']) }).nullable(),
        gates: z
          .array(
            z.object({
              key: z.enum(Object.keys(GATES) as [GateKey]),
              required: z.boolean(),
              param: z.number().optional(),
              id: z
                .string()
                .regex(/^[a-z0-9_]{1,40}$/)
                .optional(),
              label: z.string().trim().max(160).optional(),
            }),
          )
          .max(25),
        approvals: z.array(z.object({ label: z.string().trim().min(2).max(80), by: assignee })).max(8),
        auto: z.boolean(),
        onEnter: actions,
        onLeave: actions,
        onLate: actions,
        x: z.number(),
        y: z.number(),
      }),
    )
    .max(40),
  links: z
    .array(
      z.object({
        id: z.string().max(100),
        from: z.string(),
        to: z.string(),
        when: condition.nullable(),
        label: z.string().trim().max(60).optional(),
      }),
    )
    .max(120),
}) as unknown as z.ZodType<WorkflowGraph>;
const applies = z.object({
  serviceTypes: z.array(z.string()).optional(),
  consultationTypes: z.array(z.string()).optional(),
  divisionIds: z.array(z.string()).optional(),
  minAmount: z.number().min(0).nullish(),
});

const LIST = `select w.id, w.name, w.description, w.applies, w.is_default, w.standard, w.affair_id, w.position, w.archived_at, w.updated_at, ${PERSON('u', 'author')},
  (select jsonb_build_object('id', v.id, 'number', v.number, 'publishedAt', v.published_at, 'steps', jsonb_array_length(v.graph->'steps')) from workflow_versions v where v.workflow_id = w.id and v.status = 'publiee') as live,
  (select jsonb_build_object('id', v.id, 'number', v.number, 'updatedAt', v.updated_at) from workflow_versions v where v.workflow_id = w.id and v.status = 'brouillon') as draft,
  (select count(*)::int from affairs a join workflow_versions v on v.id = a.workflow_version_id where v.workflow_id = w.id and a.closed_at is null) as running from workflows w left join users u on u.id = w.created_by`;
const lossOf = (labels: string[]): string =>
  `Ce changement retire, abaisse ou contourne ${labels.length > 1 ? `${labels.length} contrôles` : 'un contrôle'} de l’affaire, ce qui relève d’une direction : ${labels.join(', ').toLowerCase()}.`;
const load = async (c: C): Promise<any> => {
  const w = await c.db.one<any>(`${LIST} where w.id = $1`, [c.params.id]);
  if (!w) throw notFound('Workflow');
  return w;
};
const log = (c: C, act: string, id: string, summary: string, details?: unknown, affairId?: string) =>
  journal(c.db, c.user, { action: act, objectType: 'workflow', objectId: id, affairId, summary, details }, c.requestId);
/** Les personnes, rôles, activités et divisions cités doivent exister dans l'entreprise. */
async function checkNames(db: Db, g: WorkflowGraph): Promise<void> {
  const who = new Set<string>(),
    acts = new Set<string>(),
    divs = new Set<string>(),
    far = new Set<string>();
  for (const s of g.steps) {
    who.add(s.owner);
    for (const a of s.approvals) who.add(a.by);
    for (const x of [...s.onEnter, ...s.onLeave, ...s.onLate]) {
      if (x.kind === 'tache') {
        if (x.assignee) who.add(x.assignee);
        if (x.activityId) acts.add(x.activityId);
      }
      if (x.kind === 'notification') x.to.forEach((t) => who.add(t));
      if (x.kind === 'webhook' && x.connectionId) far.add(x.connectionId);
    }
  }
  for (const l of g.links)
    for (const t of l.when?.tests ?? [])
      if (Array.isArray(t.value) && (t.fact === 'activites' || t.fact === 'division'))
        for (const v of t.value) (t.fact === 'activites' ? acts : divs).add(v);
  const users = [...who].filter((x) => x.startsWith('user:')).map((x) => x.slice(5)),
    roles = [...who].filter((x) => x.startsWith('role:')).map((x) => x.slice(5)),
    miss = async (sql: string, ids: string[], what: string) => {
      if (!ids.length) return;
      const seen = (await db.q<any>(sql, [ids])).map((x) => x.id),
        gone = ids.filter((x) => !seen.includes(x));
      if (gone.length)
        throw invalid(`${what} : ${plural(gone.length, 'élément cité n’existe plus', 'éléments cités n’existent plus')} dans votre entreprise.`);
    };
  await miss(`select id from users where active and id = any($1::text[])`, users, 'Personnes');
  await miss(`select key as id from roles where key = any($1::text[])`, roles, 'Rôles');
  await miss(`select id from activities where id = any($1::text[])`, [...acts], 'Activités');
  await miss(`select id from divisions where id = any($1::text[])`, [...divs], 'Divisions');
  await miss(`select id from connections where kind in ('webhook', 'teams', 'slack') and id = any($1::text[])`, [...far], 'Connexions');
}
async function draftOf(c: C, workflowId: string): Promise<{ id: string; graph: WorkflowGraph; number: number }> {
  const d = await c.db.one<any>(`select id, graph, number from workflow_versions where workflow_id = $1 and status = 'brouillon'`, [workflowId]);
  if (d) return d;
  const last = (await c.db.one<any>(`select graph, number from workflow_versions where workflow_id = $1 order by number desc limit 1`, [
      workflowId,
    ]))!,
    id = newId('wkv');
  await c.db.insert('workflow_versions', { id, workflowId, number: last.number + 1, graph: last.graph, createdBy: c.user.id });
  return { id, graph: last.graph, number: last.number + 1 };
}
async function create(
  c: C,
  w: { name: string; description?: string | null; graph: WorkflowGraph; applies?: object; affairId?: string | null },
  publish = false,
): Promise<{ id: string; versionId: string }> {
  const id = newId('wkf'),
    versionId = newId('wkv');
  await checkNames(c.db, w.graph);
  await c.db.insert('workflows', {
    id,
    name: w.name,
    description: w.description ?? null,
    applies: w.applies ?? {},
    affairId: w.affairId ?? null,
    createdBy: c.user.id,
    position: (await c.db.one<any>(`select coalesce(max(position), 0) + 1 as n from workflows`))!.n,
  });
  await c.db.insert('workflow_versions', {
    id: versionId,
    workflowId: id,
    number: 1,
    graph: w.graph,
    createdBy: c.user.id,
    ...(publish ? { status: 'publiee', publishedBy: c.user.id, publishedAt: new Date().toISOString() } : {}),
  });
  return { id, versionId };
}
const sample = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]));

export const workflowRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/workflows',
    tag,
    summary: 'Lister les workflows de l’entreprise',
    access: 'connecte',
    handler: (c) =>
      c.db.q(`${LIST} where w.affair_id is null and (w.archived_at is null or $1) order by w.is_default desc, w.position, w.name`, [
        c.user.permissions.has('admin.workflows'),
      ]),
  }),
  route({
    method: 'GET',
    path: '/workflows/cibles',
    tag,
    summary: 'Connexions qu’une étape peut appeler',
    access,
    feature,
    handler: (c) => c.db.q(`select id, name, kind, status from connections where kind in ('webhook', 'teams', 'slack') order by name`),
  }),
  route({
    method: 'GET',
    path: '/workflows/:id',
    tag,
    summary: 'Workflow, versions et contrôle',
    access: 'connecte',
    async handler(c) {
      const w = await load(c),
        versions = await c.db.q<any>(
          `select v.id, v.number, v.status, v.graph, v.note, v.created_at, v.updated_at, v.published_at, ${PERSON('u', 'author')}, (select count(*)::int from affairs a where a.workflow_version_id = v.id and a.closed_at is null) as running from workflow_versions v left join users u on u.id = coalesce(v.published_by, v.created_by) where v.workflow_id = $1 order by v.number desc`,
          [w.id],
        );
      return { ...w, versions, issues: checkGraph((versions.find((v) => v.status === 'brouillon') ?? versions[0]).graph) };
    },
  }),
  route({
    method: 'POST',
    path: '/workflows',
    tag,
    summary: 'Créer un workflow, vide, copié ou importé',
    access,
    feature,
    body: z.object({
      name: z.string().trim().min(3).max(80),
      description: z.string().trim().max(400).nullish(),
      from: z.string().optional().describe('Workflow à copier'),
      graph: graphSchema.optional().describe('Graphe importé'),
    }),
    async handler(c) {
      const { name, description, from, graph } = c.body,
        source = from
          ? await c.db.one<any>(`select graph from workflow_versions where workflow_id = $1 order by status = 'publiee' desc, number desc limit 1`, [
              from,
            ])
          : null;
      if (from && !source) throw notFound('Workflow à copier');
      const made = await create(c, { name, description, graph: graph ?? source?.graph ?? standardGraph() });
      await log(c, 'creer', made.id, `Workflow « ${name} » créé${from ? ' par copie' : graph ? ' par import' : ''}`);
      return { id: made.id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/workflows/:id',
    tag,
    summary: 'Renommer, choisir les consultations concernées, archiver',
    access,
    feature,
    body: z
      .object({
        name: z.string().trim().min(3).max(80),
        description: z.string().trim().max(400).nullable(),
        applies,
        isDefault: z.literal(true),
        archived: z.boolean(),
        position: z.number().int().min(0),
      })
      .partial(),
    async handler(c) {
      const w = await load(c),
        { archived, isDefault, ...b } = patchOf(c);
      if (isDefault && !w.live) throw conflict('Publiez ce workflow avant d’en faire celui par défaut.');
      if (archived && w.isDefault) throw conflict('Le workflow par défaut ne s’archive pas. Désignez-en d’abord un autre.');
      if (isDefault) await c.db.q(`update workflows set is_default = false where is_default`);
      await c.db.update('workflows', w.id, {
        ...b,
        ...(isDefault ? { isDefault: true } : {}),
        ...(archived === undefined ? {} : { archivedAt: archived ? new Date().toISOString() : null }),
        updatedAt: new Date().toISOString(),
      });
      await log(
        c,
        archived ? 'archiver' : 'modifier',
        w.id,
        `Workflow « ${b.name ?? w.name} » ${archived ? 'archivé' : isDefault ? 'choisi par défaut' : 'modifié'}`,
        patchOf(c),
      );
    },
  }),
  route({
    method: 'PUT',
    path: '/workflows/:id/brouillon',
    tag,
    summary: 'Enregistrer le graphe en cours d’édition',
    access,
    feature,
    body: z.object({
      graph: graphSchema,
      note: z.string().trim().max(400).nullish(),
      seen: z.string().optional().describe('Horodatage du brouillon ouvert : évite d’écraser le travail d’un collègue'),
    }),
    async handler(c) {
      const w = await load(c),
        now = await c.db.one<any>(`select updated_at from workflow_versions where workflow_id = $1 and status = 'brouillon'`, [w.id]);
      if (now && c.body.seen && new Date(now.updatedAt).getTime() !== new Date(c.body.seen).getTime())
        throw conflict('Ce brouillon a été modifié entre-temps par quelqu’un d’autre. Rechargez-le avant d’enregistrer.');
      await checkNames(c.db, c.body.graph);
      const d = await draftOf(c, w.id),
        at = new Date().toISOString();
      await c.db.update('workflow_versions', d.id, { graph: c.body.graph, note: c.body.note ?? null, updatedAt: at });
      return { versionId: d.id, number: d.number, updatedAt: at, issues: checkGraph(c.body.graph) };
    },
  }),
  route({
    method: 'DELETE',
    path: '/workflows/:id/brouillon',
    tag,
    summary: 'Abandonner le brouillon',
    access,
    feature,
    async handler(c) {
      const w = await load(c);
      if (!w.live) throw conflict('Ce workflow n’a que ce brouillon : archivez-le plutôt.');
      if (!(await c.db.remove('workflow_versions', { workflowId: w.id, status: 'brouillon' }))) throw notFound('Brouillon');
      await log(c, 'abandonner', w.id, `Brouillon du workflow « ${w.name} » abandonné`);
    },
  }),
  route({
    method: 'POST',
    path: '/workflows/:id/publication',
    tag,
    summary: 'Publier le brouillon',
    access,
    feature,
    body: z.object({ note: z.string().trim().max(400).optional() }),
    async handler(c) {
      const w = await load(c),
        d = await c.db.one<any>(`select * from workflow_versions where workflow_id = $1 and status = 'brouillon'`, [w.id]);
      if (!d) throw conflict('Aucune modification n’est en attente de publication.');
      const bad = checkGraph(d.graph).filter((i) => i.level === 'bloquant');
      if (bad.length) throw conflict(`Ce workflow ne peut pas être publié : ${bad[0]!.message}`, bad);
      await checkNames(c.db, d.graph);
      await c.db.q(`update workflow_versions set status = 'remplacee' where workflow_id = $1 and status = 'publiee'`, [w.id]);
      await c.db.update('workflow_versions', d.id, {
        status: 'publiee',
        note: c.body.note || d.note,
        publishedBy: c.user.id,
        publishedAt: new Date().toISOString(),
      });
      await log(c, 'publier', w.id, `Workflow « ${w.name} », version ${d.number} publiée`, { note: c.body.note });
      return { versionId: d.id, number: d.number };
    },
  }),
  route({
    method: 'POST',
    path: '/workflows/simulation',
    tag,
    summary: 'Contrôler un graphe et parcourir une consultation type',
    access,
    feature,
    body: z.object({ graph: graphSchema, facts: sample.default({}) }),
    handler(c) {
      const { graph, facts } = c.body,
        keys = flowOf(graph, graph.start, [], facts as never);
      return {
        issues: checkGraph(graph),
        path: keys.map((k) => {
          const s = stepOf(graph, k)!,
            link = nextLink(graph, k, facts as never);
          return {
            key: k,
            label: s.label,
            phase: s.phase,
            gates: s.gates.map((g) => g.label || GATES[g.key].label),
            approvals: s.approvals.map((a) => a.label),
            actions: s.onEnter.length,
            auto: s.auto,
            next: link ? { to: link.to, why: readCondition(link.when) } : null,
          };
        }),
      };
    },
  }),

  route({
    method: 'GET',
    path: '/affaires/:affairId/workflow',
    tag,
    summary: 'Workflow suivi par l’affaire, avancement et trace',
    access: { affaire: 'lecture' },
    async handler(c) {
      const a = c.affair,
        { graph, step, flow, next } = await routeOf(c.db, a),
        visited = await c.db.q<any>(
          `select coalesce(h.to_step, h.to_stage) as step, h.step_label, h.at, h.reason, h.waived, ${PERSON('u', 'actor')} from stage_history h left join users u on u.id = h.actor_id where h.affair_id = $1 order by h.at, h.id`,
          [a.id],
        );
      return {
        graph,
        current: step.key,
        next: next?.key ?? null,
        planned: flow.map((s) => s.key),
        visited,
        stepDueOn: a.stepDueOn,
        stepLateAt: a.stepLateAt,
        gates: a.state === 'active' ? await gatesFor(c.db, a, step) : [],
        events:
          c.reach === 'contribution'
            ? []
            : await c.db.q(`select id, step, kind, label, ok, at from workflow_events where affair_id = $1 order by at desc limit 80`, [a.id]),
        exits: linksFrom(graph, step.key).map((l) => ({ to: l.to, label: stepOf(graph, l.to)?.label, why: readCondition(l.when) })),
      };
    },
  }),
  route({
    method: 'PUT',
    path: '/affaires/:affairId/workflow',
    tag,
    summary: 'Changer le workflow d’une affaire',
    access: { affaire: 'affaire.modifier' },
    feature,
    body: z.object({ workflowId: z.string(), step: z.string().optional(), reason: z.string().trim().min(5, 'motif attendu').max(600) }),
    async handler(c) {
      const a = c.affair,
        v = await c.db.one<any>(
          `select v.id, v.number, w.name, w.applies from workflow_versions v join workflows w on w.id = v.workflow_id where w.id = $1 and v.status = 'publiee' and w.archived_at is null and (w.affair_id is null or w.affair_id = $2)`,
          [c.body.workflowId, a.id],
        );
      if (!v) throw conflict('Ce workflow n’est pas publié.');
      if (a.closedAt || a.stage === 'cloture') throw conflict('Cette affaire est clôturée.');
      if (v.id === a.workflowVersionId) throw conflict('L’affaire suit déjà ce workflow.');
      const g = await graphOf(c.db, v.id),
        key = stepKey(a),
        to = stepOf(g, c.body.step ?? key) ?? phaseStep(g, a.stage as Stage);
      if (!to)
        throw invalid('Aucune étape de ce workflow ne correspond à l’étape en cours. Choisissez celle où reprendre.', {
          steps: g.steps.map((s) => ({ key: s.key, label: s.label })),
        });
      if (to.phase !== a.stage)
        throw invalid(
          `Reprenez à une étape de la même phase, « ${STAGES[a.stage as Stage].label} » : changer de workflow ne fait ni avancer ni reculer l’affaire.`,
        );
      // Un workflow que l'entreprise destine à ce type d'affaire se choisit librement. Un autre, s'il contrôle moins, demande une direction.
      const { graph: old, facts } = await routeOf(c.db, a),
        dropped = weakened(old, key, g, to.key, facts);
      if (dropped.length && !targets(v.applies ?? {}, a as never)) c.need('affaire.deroger', lossOf(dropped));
      await c.db.update('affairs', a.id, { workflowVersionId: v.id });
      if (to.key !== key)
        await enterStep({
          host: c.host,
          db: c.db,
          actor: c.user,
          affair: { ...a, workflowVersionId: v.id },
          to,
          reason: c.body.reason,
          silent: true,
        });
      else await c.db.update('affairs', a.id, { autoStep: watched(to) });
      await log(
        c,
        'changer',
        c.body.workflowId,
        `Workflow de l’affaire : « ${v.name} », version ${v.number}`,
        { motif: c.body.reason, conditionsRetirees: dropped },
        a.id,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/workflow/personnalisation',
    tag,
    summary: 'Adapter le workflow à cette seule affaire',
    access: { affaire: 'affaire.modifier' },
    feature,
    body: z.object({ graph: graphSchema, reason: z.string().trim().min(5, 'motif attendu').max(600) }),
    async handler(c) {
      const a = c.affair,
        bad = checkGraph(c.body.graph).filter((i) => i.level === 'bloquant'),
        here = stepOf(c.body.graph, stepKey(a));
      if (bad.length) throw conflict(`Ce workflow ne peut pas être appliqué : ${bad[0]!.message}`, bad);
      if (!here || here.phase !== a.stage) throw invalid('L’étape en cours doit rester dans le workflow adapté.');
      // Une affaire en cours ne se débarrasse pas d'un contrôle sans que cela se voie : retiré, abaissé ou contourné, il relève d'une direction et entre au journal.
      const { graph: old, facts } = await routeOf(c.db, a),
        dropped = weakened(old, stepKey(a), c.body.graph, here.key, facts);
      if (dropped.length) c.need('affaire.deroger', lossOf(dropped));
      const made = await create(c, { name: `Parcours de ${a.reference}`, graph: c.body.graph, affairId: a.id }, true);
      await c.db.update('affairs', a.id, { workflowVersionId: made.versionId, autoStep: watched(here) });
      await log(c, 'personnaliser', made.id, 'Workflow adapté à cette affaire', { motif: c.body.reason, conditionsRetirees: dropped }, a.id);
      return { id: made.id };
    },
  }),
];
export { factsOf };
