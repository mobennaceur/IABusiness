/** Moteur de workflow : étape courante, passages conditionnels, entrée et sortie d'étape, délais, validations et actions automatiques. */
import { STAGES, type Stage } from '@shared/domain.ts';
import { addBusinessDays, businessDaysBetween, dayOf, today, type Day } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import {
  flowOf,
  gateId,
  gateSpec,
  linksFrom,
  nextLink,
  pathFrom,
  satisfied,
  standardGraph,
  stepOf,
  targets,
  type Applies,
  type Assignee,
  type Facts,
  type FactKey,
  type StepAction,
  type WorkflowGraph,
  type WorkflowStep,
} from '@shared/workflow.ts';
import type { AffairRow } from '../kernel/access.ts';
import type { Host } from '../kernel/core.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict } from '../kernel/errors.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { postMail } from '../kernel/mail.ts';
import { notify } from '../kernel/notify.ts';
import { EVALUATORS } from './gates.ts';

type Affair = AffairRow & Record<string, any>;
export interface Gate {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
  waivable: boolean;
  tab: string;
  manual?: boolean;
}
export type Actor = { id: string; firstName: string; lastName: string } | typeof SYSTEM;

/* ---------- Quel workflow, quelle version ---------- */
const graphs = new Map<string, WorkflowGraph>(),
  STANDARD = standardGraph();
/** Une version publiée ne change plus : son graphe se garde en mémoire. */
export async function graphOf(db: Db, versionId: string | null | undefined): Promise<WorkflowGraph> {
  if (!versionId) return STANDARD;
  const hit = graphs.get(versionId);
  if (hit) return hit;
  const v = await db.one<{ graph: WorkflowGraph; status: string }>(`select graph, status from workflow_versions where id = $1`, [versionId]);
  if (!v) return STANDARD;
  if (v.status !== 'brouillon') {
    if (graphs.size > 300) graphs.clear();
    graphs.set(versionId, v.graph);
  }
  return v.graph;
}
export const stepKey = (a: { stage: string; step?: string | null }): string => a.step ?? a.stage;
export const phaseStep = (g: WorkflowGraph, phase: Stage): WorkflowStep | undefined => g.steps.find((s) => s.phase === phase);
/** Installe le workflow livré dans une entreprise qui n'en a pas, et y rattache ses affaires. */
export async function ensureWorkflow(db: Db): Promise<string> {
  const live = await db.one<{ id: string }>(
    `select v.id from workflows w join workflow_versions v on v.workflow_id = w.id and v.status = 'publiee' where w.is_default and w.archived_at is null`,
  );
  if (live) return live.id;
  const workflowId = newId('wkf'),
    id = newId('wkv');
  await db.insert('workflows', {
    id: workflowId,
    name: 'Réponse standard',
    description: 'De la qualification à la clôture. Une régie passe par le staffing, une demande d’information n’est pas chiffrée.',
    isDefault: true,
    standard: true,
  });
  await db.insert('workflow_versions', {
    id,
    workflowId,
    number: 1,
    status: 'publiee',
    graph: STANDARD,
    note: 'Version livrée avec l’application',
    publishedAt: new Date().toISOString(),
  });
  await db.q(`update affairs set workflow_version_id = $1, step = coalesce(step, stage) where workflow_version_id is null`, [id]);
  return id;
}
/** Workflow d'une nouvelle affaire : le premier dont les critères correspondent, sinon celui par défaut. */
export async function pickWorkflow(
  db: Db,
  a: { serviceType: string; consultationType: string; divisionId: string | null; estimatedBudget?: number | null },
  chosen?: string | null,
): Promise<{ versionId: string; graph: WorkflowGraph }> {
  const rows = await db.q<{ id: string; workflowId: string; applies: Applies; isDefault: boolean }>(
    `select v.id, w.id as workflow_id, w.applies, w.is_default from workflows w join workflow_versions v on v.workflow_id = w.id and v.status = 'publiee' where w.archived_at is null and w.affair_id is null order by w.is_default, w.position, w.name`,
  );
  if (chosen) {
    const w = rows.find((r) => r.workflowId === chosen);
    if (!w) throw conflict('Ce workflow n’est pas publié.');
    return { versionId: w.id, graph: await graphOf(db, w.id) };
  }
  const w = rows.find((r) => !r.isDefault && targets(r.applies, a)) ?? rows.find((r) => r.isDefault),
    versionId = w?.id ?? (await ensureWorkflow(db));
  return { versionId, graph: await graphOf(db, versionId) };
}

/* ---------- Ce que l'on sait de l'affaire ---------- */
/** Faits calculés par d'autres modules : couverture, chances de succès. */
export const factProviders: Partial<Record<FactKey, (db: Db, affairId: string) => Promise<Facts[FactKey]>>> = {};
/** Faits lisibles sur la seule ligne de l'affaire : ils suffisent pour une liste. */
export const quickFacts = (a: Affair): Facts => ({
  type_offre: a.serviceType,
  type_consultation: a.consultationType,
  priorite: a.priority as string,
  confidentialite: a.confidentiality,
  division: a.divisionId,
  montant: a.estimatedBudget as number | null,
  jours_restants: a.dueAt ? Math.max(businessDaysBetween(today(), dayOf(a.dueAt as string)), 0) : null,
  resultat: a.outcome as string | null,
});
export async function factsOf(db: Db, a: Affair, only?: FactKey[]): Promise<Facts> {
  const want = (k: FactKey) => !only || only.includes(k),
    out = quickFacts(a);
  if (want('montant') || want('risque')) {
    const v = await db.one<any>(
      `select (totals->>'sell')::float8 as sell, factors from estimate_versions where affair_id = $1 order by (status = 'approuve') desc, created_at desc limit 1`,
      [a.id],
    );
    if (v) {
      out.montant = v.sell ?? out.montant;
      const on = ((v.factors ?? []) as { level: number }[]).filter((f) => f.level > 0),
        high = on.filter((f) => f.level >= 3).length;
      out.risque = high >= 3 ? 'eleve' : high >= 1 || on.length >= 5 ? 'moyen' : 'faible';
    }
  }
  if (want('activites'))
    out.activites = (
      await db.q<any>(`select distinct activity_id as id from tasks where affair_id = $1 and activity_id is not null and status <> 'annulee'`, [a.id])
    ).map((x) => x.id);
  if (want('eliminatoires'))
    out.eliminatoires = (await db.one<any>(
      `select count(*)::int as n from findings where affair_id = $1 and category = 'eliminatoire' and status <> 'rejete'`,
      [a.id],
    ))!.n;
  if (want('score_audit'))
    out.score_audit =
      (await db.one<any>(`select score from quality_audits where affair_id = $1 order by number desc limit 1`, [a.id]))?.score ?? null;
  if (want('nouveau_client'))
    out.nouveau_client = !(await db.one(`select 1 from affairs where client_id = $1 and id <> $2 limit 1`, [a.clientId, a.id]));
  for (const k of ['couverture', 'chances'] as const) if (want(k)) out[k] = (await factProviders[k]?.(db, a.id)) ?? null;
  return out;
}
const factsIn = (g: WorkflowGraph): FactKey[] => [...new Set(g.links.flatMap((l) => l.when?.tests.map((t) => t.fact) ?? []))];
export interface StepView {
  key: string;
  label: string;
  phase: Stage;
  description: string;
  approvals: number;
  delay: WorkflowStep['delay'];
}
const view = (s: WorkflowStep): StepView => ({
  key: s.key,
  label: s.label,
  phase: s.phase,
  description: s.description ?? '',
  approvals: s.approvals.length,
  delay: s.delay,
});
/** Parcours affiché dans une liste, sans requête par affaire. */
export const shortFlow = (g: WorkflowGraph, a: Affair): StepView[] => flowOf(g, stepKey(a), [], quickFacts(a)).map((k) => view(stepOf(g, k)!));
export async function routeOf(
  db: Db,
  a: Affair,
): Promise<{ graph: WorkflowGraph; step: WorkflowStep; flow: StepView[]; next: WorkflowStep | null; previous: string[]; facts: Facts }> {
  const graph = await graphOf(db, a.workflowVersionId),
    key = stepKey(a),
    facts = await factsOf(db, a, factsIn(graph)),
    visited = (await db.q<any>(`select coalesce(to_step, to_stage) as key from stage_history where affair_id = $1 order by at, id`, [a.id])).map(
      (x) => x.key as string,
    ),
    keys = flowOf(graph, key, visited, facts),
    at = keys.indexOf(key),
    link = nextLink(graph, key, facts);
  return {
    graph,
    step: stepOf(graph, key) ?? phaseStep(graph, a.stage as Stage) ?? graph.steps[0]!,
    flow: keys.map((k) => view(stepOf(graph, k)!)),
    next: (link && stepOf(graph, link.to)) ?? null,
    previous: at > 0 && a.stage !== 'cloture' ? keys.slice(0, at) : [],
    facts,
  };
}

/* ---------- Conditions ---------- */
/** Conditions à remplir pour quitter l'étape en cours, validations comprises. */
export async function gatesFor(db: Db, a: Affair, given?: WorkflowStep): Promise<Gate[]> {
  const step = given ?? stepOf(await graphOf(db, a.workflowVersionId), stepKey(a)),
    out: Gate[] = [];
  for (const r of step?.gates ?? []) {
    const spec = gateSpec(r.key),
      v = spec && (await EVALUATORS[r.key]?.(db, a, r.param ?? spec.param?.default ?? 0, r.id ?? ''));
    if (v)
      out.push({
        key: gateId(r),
        label: r.label || spec.label,
        ok: v.ok,
        detail: v.detail,
        waivable: !r.required && !spec.hard,
        tab: spec.tab,
        ...(spec.manual ? { manual: true } : {}),
      });
  }
  if (step?.approvals.length) {
    const last = await db.one<any>(
        `select status, finished_at from approvals where object_type = 'etape' and affair_id = $1 and object_id = $2 and status <> 'annule' order by started_at desc limit 1`,
        [a.id, step.key],
      ),
      fresh = last && (!last.finishedAt || new Date(last.finishedAt) > new Date(a.stageSince));
    out.push({
      key: 'validations',
      label: 'Validation de l’étape',
      ok: !!fresh && last.status === 'approuve',
      detail: !fresh
        ? 'À demander'
        : {
            en_cours: 'En attente de décision',
            approuve: 'Obtenue',
            refuse: 'Refusée : à corriger, puis à redemander',
            a_corriger: 'Corrections demandées',
          }[last.status as 'en_cours'],
      waivable: false,
      tab: 'validation',
    });
  }
  return out;
}

/* ---------- Personnes ---------- */
/** Personnes actives derrière une fonction, un rôle ou un nom. */
export async function peopleFor(db: Db, a: Affair, who: Assignee): Promise<string[]> {
  if (who === 'commercial') return [a.ownerId];
  if (who.startsWith('user:')) return (await db.q<any>(`select id from users where id = $1 and active`, [who.slice(5)])).map((x) => x.id);
  if (who === 'directeur_division')
    return (await db.q<any>(`select u.id from divisions d join users u on u.id = d.director_id and u.active where d.id = $1`, [a.divisionId])).map(
      (x) => x.id,
    );
  if (who === 'responsable_activite')
    return (
      await db.q<any>(
        `select distinct u.id from activities x join users u on u.id = x.lead_id and u.active where x.id in (select activity_id from tasks where affair_id = $1 and status <> 'annulee') or (not exists (select 1 from tasks where affair_id = $1 and activity_id is not null) and x.division_id = $2)`,
        [a.id, a.divisionId],
      )
    ).map((x) => x.id);
  return (
    await db.q<any>(
      `select distinct u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and r.key = $1`,
      [who.startsWith('role:') ? who.slice(5) : who],
    )
  ).map((x) => x.id);
}

/** L'étape demande au moteur de repasser après chaque écriture : pour avancer seule, ou pour envoyer ses demandes de validation. */
export const watched = (s: WorkflowStep): boolean => s.auto || s.approvals.length > 0;

/* ---------- Actions automatiques ---------- */
export interface Run {
  host: Host;
  db: Db;
  affair: Affair;
  step: WorkflowStep;
  actor: Actor;
  requestId?: string;
}
/** Rend ce qui a été fait, ou lève une erreur. Les agents et les appels sortants s'enregistrent depuis leur module. */
export type Runner<K extends StepAction['kind']> = (x: Run, action: Extract<StepAction, { kind: K }>) => Promise<string>;
export const runners: { [K in StepAction['kind']]?: Runner<K> } = {
  async tache({ db, affair: a, step, actor, requestId }, t) {
    // Rejouer une étape après un retour en arrière ne double pas ses tâches encore ouvertes.
    if (
      await db.one(
        `select 1 from tasks where affair_id = $1 and title = $2 and origin_ref->>'workflow' = $3 and status not in ('validee', 'annulee')`,
        [a.id, t.title, step.key],
      )
    )
      return `« ${t.title} » existait déjà`;
    const [assigneeId] = t.assignee
        ? await peopleFor(db, a, t.assignee)
        : t.activityId
          ? (await db.q<any>(`select lead_id as id from activities where id = $1`, [t.activityId])).map((x) => x.id)
          : [],
      who = assigneeId ?? a.ownerId;
    const n = (await db.one<any>(
        `select coalesce(max(substring(code from '\\d+')::int), 0) + 1 as n, (select coalesce(max(position), 0) + 1 from tasks where affair_id = $1) as position from tasks where affair_id = $1 and code ~ '^T\\d+$'`,
        [a.id],
      ))!,
      code = `T${String(n.n).padStart(2, '0')}`,
      id = newId('tch'),
      dueOn = clamp(addBusinessDays(today(), t.dueDays), a);
    await db.insert('tasks', {
      id,
      affairId: a.id,
      code,
      title: t.title,
      description: t.description ?? '',
      rationale: `Créée à l’entrée dans l’étape « ${step.label} »`,
      activityId: t.activityId ?? null,
      assigneeId: who,
      priority: t.priority,
      startOn: today(),
      dueOn,
      origin: 'workflow',
      originRef: { workflow: step.key },
      position: n.position,
      createdBy: actor.id,
    });
    await journal(
      db,
      actor,
      {
        action: 'creer',
        objectType: 'tache',
        objectId: id,
        affairId: a.id,
        summary: `Tâche ${code} créée par le workflow, à l’étape « ${step.label} » : ${t.title}`,
      },
      requestId,
    );
    if (t.deliverable) await db.insert('deliverables', { id: newId('liv'), affairId: a.id, taskId: id, title: t.deliverable, position: 0 });
    await notify(
      db,
      [who],
      {
        kind: 'tache',
        title: `Nouvelle tâche ${code} sur ${a.reference}`,
        body: t.title,
        link: `/affaires/${a.id}/taches?tache=${id}`,
        affairId: a.id,
      },
      actor.id ?? undefined,
    );
    return `${code}, ${t.title}`;
  },
  async notification({ host, db, affair: a, actor }, x) {
    const ids = [...new Set((await Promise.all(x.to.map((w) => peopleFor(db, a, w)))).flat())],
      body = x.body ?? `${a.reference}, ${a.name}`,
      link = `/affaires/${a.id}`;
    await notify(db, ids, { kind: 'etape', title: x.title, body, link, affairId: a.id }, actor.id ?? undefined);
    if (x.email)
      for (const u of await db.q<any>(`select id, email from users where id = any($1::text[])`, [ids]))
        await postMail(host, db, { to: u.email, userId: u.id, kind: 'avis', subject: x.title, body, link: `${host.origin}/#${link}` });
    return `${x.title} : ${plural(ids.length, 'destinataire')}`;
  },
};
const clamp = (d: Day, a: Affair): Day => (a.dueAt && dayOf(a.dueAt) >= today() && d > dayOf(a.dueAt) ? dayOf(a.dueAt) : d);
export async function trace(db: Db, affairId: string, step: string, kind: string, label: string, ok = true, detail: unknown = null): Promise<void> {
  await db.insert('workflow_events', { id: newId('wke'), affairId, step, kind, label: label.slice(0, 300), ok, detail });
}
/** Une action qui échoue se voit dans la trace ; elle n'empêche ni les suivantes, ni le passage. */
export async function runActions(x: Run, actions: StepAction[]): Promise<void> {
  for (const action of actions) {
    try {
      const run = runners[action.kind] as Runner<any> | undefined;
      if (!run) throw new Error('Action indisponible sur cette installation');
      await trace(x.db, x.affair.id, x.step.key, action.kind, await run(x, action));
    } catch (e) {
      await trace(x.db, x.affair.id, x.step.key, action.kind, `Échec : ${String((e as Error).message)}`, false, action);
    }
  }
}

/* ---------- Passages ---------- */
export interface Move {
  host: Host;
  db: Db;
  actor: Actor;
  affair: Affair;
  to: WorkflowStep;
  from?: WorkflowStep;
  reason?: string | null;
  waived?: { key: string; label: string; detail: string }[];
  requestId?: string;
  /** Champs écrits en même temps que l'étape. */ values?: Record<string, unknown>;
  /** L'appelant écrit lui-même au journal. */ silent?: boolean;
}
export async function enterStep(m: Move): Promise<Affair> {
  const { db, host, actor, affair: a, to, waived = [] } = m,
    now = new Date().toISOString(),
    key = stepKey(a),
    from = m.from;
  if (from?.onLeave.length) await runActions({ host, db, affair: a, step: from, actor, requestId: m.requestId }, from.onLeave);
  const due = !to.delay
    ? null
    : to.delay.from === 'entree'
      ? clamp(addBusinessDays(today(), to.delay.days), a)
      : a.dueAt
        ? addBusinessDays(dayOf(a.dueAt), -to.delay.days)
        : null;
  const next = {
    ...a,
    stage: to.phase,
    step: to.key,
    stageSince: now,
    stepDueOn: due,
    stepLateAt: null,
    autoStep: watched(to),
    ...m.values,
  } as Affair;
  await db.update('affairs', a.id, {
    stage: to.phase,
    step: to.key,
    stageSince: now,
    updatedAt: now,
    stepDueOn: due,
    stepLateAt: null,
    autoStep: watched(to),
    ...(to.phase === 'cloture' ? { closedAt: now } : {}),
    ...m.values,
  });
  await db.insert('stage_history', {
    id: newId('stg'),
    affairId: a.id,
    fromStage: a.stage,
    toStage: to.phase,
    fromStep: key,
    toStep: to.key,
    stepLabel: to.label,
    reason: m.reason ?? null,
    waived,
    actorId: actor.id,
  });
  const label = from?.label ?? STAGES[a.stage as Stage]?.label ?? a.stage;
  if (!m.silent) {
    await journal(
      db,
      actor,
      {
        action: waived.length ? 'deroger' : 'etape',
        objectType: 'affaire',
        objectId: a.id,
        affairId: a.id,
        summary: `Passage de « ${label} » à « ${to.label} »${waived.length ? `, avec ${plural(waived.length, 'dérogation')}` : ''}`,
        details: { motif: m.reason ?? null, derogations: waived },
      },
      m.requestId,
    );
    await notify(
      db,
      [...new Set([a.ownerId, ...(await peopleFor(db, next, to.owner))])],
      { kind: 'etape', title: `${a.reference} passe à l’étape ${to.label}`, body: a.name, link: `/affaires/${a.id}`, affairId: a.id },
      actor.id ?? undefined,
    );
  }
  await trace(db, a.id, to.key, 'entree', `Entrée dans « ${to.label} »${actor.id ? '' : ', automatique'}`);
  await runActions({ host, db, affair: next, step: to, actor, requestId: m.requestId }, to.onEnter);
  return next;
}
/** Envoi d'une demande de validation d'étape ; branché par le module des affaires, qui connaît les circuits. */
export const onReady: { ask?: (x: { host: Host; db: Db; affair: Affair; step: WorkflowStep; requestId?: string }) => Promise<void> } = {};
/** Tout est rempli sauf l'accord attendu : la demande part, une seule fois par passage dans l'étape. Retirée ou refusée, elle se redemande à la main. */
async function askWhenReady(host: Host, db: Db, a: Affair, step: WorkflowStep, open: Gate[], requestId?: string): Promise<void> {
  if (!step.approvals.length || !onReady.ask || open.length !== 1 || open[0]!.key !== 'validations') return;
  if (
    await db.one(
      `select 1 from approvals where object_type = 'etape' and affair_id = $1 and object_id = $2 and started_at >= $3 union all select 1 from workflow_events where affair_id = $1 and step = $2 and kind = 'validation' and at >= $3 limit 1`,
      [a.id, step.key, a.stageSince],
    )
  )
    return;
  try {
    await db.savepoint(() => onReady.ask!({ host, db, affair: a, step, requestId }));
    await trace(db, a.id, step.key, 'validation', 'Conditions remplies, validation demandée');
  } catch (e) {
    await trace(db, a.id, step.key, 'validation', `La demande de validation n’a pas pu partir : ${String((e as Error).message)}`, false);
  }
}
/** Franchit d'elles-mêmes les étapes automatiques dont tout est rempli, et envoie les demandes de validation. La clôture reste toujours une décision humaine. */
export async function autoAdvance(host: Host, db: Db, affairId: string, requestId?: string): Promise<string[]> {
  const done: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = await db.one<Affair>(`select * from affairs where id = $1`, [affairId]);
    if (!a?.autoStep || a.state !== 'active') break;
    const { step, next, facts, graph } = await routeOf(db, a);
    const open = (await gatesFor(db, a, step)).filter((g) => !g.ok);
    if (open.length) {
      await askWhenReady(host, db, a, step, open, requestId);
      break;
    }
    if (!step.auto || !next || next.phase === 'cloture') break;
    const link = nextLink(graph, step.key, facts);
    await trace(db, a.id, step.key, 'passage', `Conditions remplies, passage automatique vers « ${next.label} »`, true, {
      condition: link?.when ?? null,
    });
    await enterStep({ host, db, actor: SYSTEM, affair: a, from: step, to: next, requestId });
    done.push(next.key);
  }
  return done;
}
/** Étapes dont le délai est dépassé : le responsable est prévenu, et les actions prévues partent une fois. */
export async function chaseLate(host: Host, db: Db): Promise<number> {
  const rows = await db.q<Affair>(
    `select * from affairs where state = 'active' and step_due_on < $1 and step_late_at is null and stage <> 'cloture'`,
    [today()],
  );
  for (const a of rows) {
    const g = await graphOf(db, a.workflowVersionId),
      step = stepOf(g, stepKey(a));
    await db.update('affairs', a.id, { stepLateAt: new Date().toISOString() });
    if (!step) continue;
    await notify(db, [...new Set([a.ownerId, ...(await peopleFor(db, a, step.owner))])], {
      kind: 'alerte',
      title: `Étape « ${step.label} » en retard sur ${a.reference}`,
      body: a.name,
      link: `/affaires/${a.id}`,
      affairId: a.id,
    });
    await trace(db, a.id, step.key, 'retard', `Délai de l’étape dépassé`, false);
    await runActions({ host, db, affair: a, step, actor: SYSTEM }, step.onLate);
  }
  return rows.length;
}
export { linksFrom, pathFrom, satisfied };
