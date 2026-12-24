/** Lectures partagées par plusieurs modules. */
import { truncate } from '@engine/text.ts';
import type { PlanFinding } from '@engine/planning/packages.ts';
import { project, type Edge, type LiveTask, type Projection } from '@engine/planning/schedule.ts';
import type { HealthLevel, Stage } from '@shared/domain.ts';
import { STAGES } from '@shared/domain.ts';
import { businessDaysBetween, dayOf, diffDays, formatDay, formatTime, timeOf, today } from '@shared/dates.ts';
import { FIELDS } from '@shared/fields.ts';
import { plural } from '@shared/format.ts';
import type { AffairRow } from '../kernel/access.ts';
import type { Db } from '../kernel/db.ts';

export interface Thresholds {
  revalidationPct: number;
  minMarginRate: number;
  alertDays: number;
  bufferDays: number;
  approvalReminderDays: number;
  billableDaysPerMonth: number;
}
export const setting = async <T>(db: Db, key: string): Promise<T> =>
  (await db.one<{ value: T }>(`select value from settings where key = $1`, [key]))!.value;
export const thresholds = (db: Db) => setting<Thresholds>(db, 'seuils');
export const firm = (db: Db) => setting<{ name: string; tagline: string }>(db, 'cabinet');

export const PERSON = (alias: string, as: string) =>
  `case when ${alias}.id is null then null else jsonb_build_object('id', ${alias}.id, 'firstName', ${alias}.first_name, 'lastName', ${alias}.last_name, 'jobTitle', ${alias}.job_title) end as ${as}`;

export async function loadFindings(
  db: Db,
  affairId: string,
  scope: 'retenus' | 'utiles' | 'tous' = 'utiles',
): Promise<(PlanFinding & { status: string })[]> {
  const cond = scope === 'retenus' ? `and status in ('accepte', 'corrige')` : scope === 'utiles' ? `and status <> 'rejete'` : '';
  return db.q(
    `select id, code, category, nature, obligation, priority, title, statement, topics, value, weight, status from findings where affair_id = $1 ${cond} order by code`,
    [affairId],
  );
}
/**
 * Ce qu'un contributeur ne lit pas de l'analyse : le budget du client, et ce qui vient d'un document à diffusion restreinte.
 * Une exigence qui fonde sa propre tâche lui reste ouverte, sans l'extrait ni sa place dans le document. Les codes servent à la synthèse, qui cite les constats par leur code.
 */
export async function closedFindings(db: Db, affairId: string, userId: string): Promise<{ hidden: Set<string>; stripped: Set<string> }> {
  const rows = await db.q<{ id: string; code: string; own: boolean }>(
    `select f.id, f.code, f.category <> 'budget' and exists (select 1 from task_findings x join tasks t on t.id = x.task_id where x.finding_id = f.id and (t.assignee_id = $2 or exists (select 1 from task_contributors k where k.task_id = t.id and k.user_id = $2))) as own from findings f
    where f.affair_id = $1 and (f.category = 'budget' or exists (select 1 from documents d where d.affair_id = f.affair_id and d.confidentiality = 'restreinte' and (position(d.name in f.statement) > 0 or exists (select 1 from document_versions v where v.document_id = d.id and v.id = f.source_version_id))))`,
    [affairId, userId],
  );
  return {
    hidden: new Set(rows.filter((r) => !r.own).flatMap((r) => [r.id, r.code])),
    stripped: new Set(rows.filter((r) => r.own).map((r) => r.id)),
  };
}
export type BriefContent = { title: string; items: { text: string; refs?: string[] }[] }[];
export const openBrief = (content: BriefContent, hidden: Set<string>): BriefContent =>
  content.map((s) => ({ ...s, items: s.items.filter((i) => !(i.refs ?? []).some((r) => hidden.has(r))) })).filter((s) => s.items.length);
export type TaskRow = LiveTask & {
  affairId: string;
  code: string;
  title: string;
  phase: string;
  family: string | null;
  activityId: string | null;
  assigneeId: string | null;
  priority: string;
  validatedAt: string | null;
  review: 'a_revoir' | 'revue' | null;
};
export async function loadPlan(db: Db, affairIds: string[]): Promise<Map<string, { tasks: TaskRow[]; edges: Edge[] }>> {
  const out = new Map(affairIds.map((id) => [id, { tasks: [] as TaskRow[], edges: [] as Edge[] }]));
  if (!affairIds.length) return out;
  for (const t of await db.q<TaskRow>(
    `select id, affair_id, code, parent_id, title, kind, gate, phase, family, activity_id, assignee_id, status, priority, start_on, due_on, effort_days, progress, validated_at, review from tasks where affair_id = any($1::text[]) order by position`,
    [affairIds],
  ))
    out.get(t.affairId)!.tasks.push(t);
  for (const e of await db.q<Edge & { affairId: string }>(
    `select t.affair_id, d.task_id, d.depends_on_id from task_dependencies d join tasks t on t.id = d.task_id where t.affair_id = any($1::text[])`,
    [affairIds],
  ))
    out.get(e.affairId)!.edges.push(e);
  return out;
}

/** Noms de champs lisibles, pour le journal et les notifications. */
export const fieldNames = (keys: string[]): string => keys.map((k) => FIELDS[k] ?? k).join(', ');

export interface Alert {
  kind: 'echeance' | 'retard' | 'blocage' | 'validation' | 'delai' | 'question';
  level: 'risque' | 'vigilance';
  title: string;
  detail: string;
  tab: string;
  objectId?: string;
}
export interface Health {
  level: HealthLevel;
  summary: string;
  daysLeft: number | null;
  workdaysLeft: number | null;
  margin: number | null;
  finish: string | null;
  progress: number;
  done: number;
  total: number;
  alerts: Alert[];
}

const PAST: Stage[] = ['resultat', 'rex', 'cloture'];
/** Santé d'une affaire : lue dans ses tâches et ses dates, jamais saisie à la main. */
export function healthOf(
  a: AffairRow,
  plan: { tasks: TaskRow[]; edges: Edge[] },
  t: Thresholds,
  pending: { label: string; openedAt: string | null; id: string }[] = [],
  people: Map<string, string> = new Map(),
): Health & { projection: Projection } {
  const now = today(),
    due = a.dueAt ? dayOf(a.dueAt) : null,
    work = plan.tasks.filter((x) => x.status !== 'annulee' && !x.parentId),
    real = work.filter((x) => x.kind !== 'jalon'),
    done = real.filter((x) => x.status === 'validee').length,
    weight = (x: TaskRow) => (x.kind === 'jalon' ? 0.5 : Math.max(0.5, x.effortDays ?? 1)),
    total = work.reduce((n, x) => n + weight(x), 0);
  const progress = total
      ? Math.round(work.reduce((n, x) => n + weight(x) * (x.status === 'validee' ? 100 : x.status === 'a_valider' ? 90 : x.progress), 0) / total)
      : 0,
    p = project(plan.tasks, plan.edges, now, due),
    alerts: Alert[] = [];
  const base = {
    daysLeft: due ? diffDays(now, due) : null,
    workdaysLeft: due ? businessDaysBetween(now, due) : null,
    progress,
    done,
    total: real.length,
    projection: p,
  };
  if (a.submittedAt || PAST.includes(a.stage as Stage) || a.state === 'abandonnee')
    return {
      ...base,
      level: 'terminee',
      summary:
        a.state === 'abandonnee'
          ? 'Réponse abandonnée'
          : a.submittedAt
            ? `Offre remise le ${formatDay(dayOf(a.submittedAt))}`
            : STAGES[a.stage as Stage].label,
      margin: null,
      finish: null,
      alerts,
    };
  // L'offre est prête mais pas déposée : seule la date limite compte encore, et elle alerte jusqu'au dépôt.
  const ready = a.stage === 'remise',
    slack = ready || !work.length ? null : p.margin;
  const who = (x: TaskRow) => (x.assigneeId && people.get(x.assigneeId)) || 'personne';
  const hour = a.dueAt ? formatTime(timeOf(a.dueAt)) : '',
    left =
      base.daysLeft === 0
        ? `aujourd’hui avant ${hour}`
        : base.daysLeft === 1
          ? `demain avant ${hour}`
          : `dans ${plural(Math.max(1, base.workdaysLeft ?? 0), 'jour ouvré', 'jours ouvrés')}`;
  if (due && Date.parse(a.dueAt!) < Date.now())
    alerts.push({
      kind: 'echeance',
      level: 'risque',
      title: due < now ? `Date de remise dépassée depuis le ${formatDay(due)}` : `Heure limite de remise dépassée : ${hour}`,
      detail: 'L’offre n’est pas enregistrée comme remise.',
      tab: 'synthese',
    });
  else if (due && base.workdaysLeft! <= t.alertDays)
    alerts.push({
      kind: 'echeance',
      level: base.workdaysLeft! <= 2 ? 'risque' : 'vigilance',
      title: `Remise ${left}`,
      detail: `${ready ? 'Offre prête, dépôt à faire et à enregistrer. ' : ''}Date limite : ${formatDay(due, 'long')}.`,
      tab: 'timeline',
    });
  if (slack !== null && slack < 0)
    alerts.push({
      kind: 'delai',
      level: 'risque',
      title: 'Remise dans les délais compromise',
      detail: `Au rythme actuel, le dossier serait prêt le ${formatDay(p.finish)}, ${plural(-slack, 'jour ouvré', 'jours ouvrés')} après la date limite.`,
      tab: 'timeline',
    });
  else if (slack !== null && slack < t.bufferDays)
    alerts.push({
      kind: 'delai',
      level: 'vigilance',
      title: slack ? `Marge réduite à ${plural(slack, 'jour ouvré', 'jours ouvrés')}` : 'Plus aucune marge avant la remise',
      detail: `Fin prévue le ${formatDay(p.finish)}.`,
      tab: 'timeline',
    });
  for (const id of p.blocking) {
    const x = plan.tasks.find((y) => y.id === id)!;
    alerts.push({
      kind: 'blocage',
      level: 'risque',
      title: `« ${truncate(x.title, 46)} » retarde la suite`,
      detail: `${x.assigneeId ? `Confiée à ${who(x)}, elle` : 'Sans responsable, elle'} ${x.status === 'bloquee' ? 'est bloquée' : `devait être terminée le ${formatDay(x.dueOn)}`}. D’autres tâches l’attendent.`,
      tab: 'taches',
      objectId: id,
    });
  }
  for (const id of p.late.filter((i) => !p.blocking.includes(i))) {
    const x = plan.tasks.find((y) => y.id === id)!;
    alerts.push({
      kind: 'retard',
      level: 'vigilance',
      title: `« ${truncate(x.title, 46)} » a ${plural(businessDaysBetween(x.dueOn!, now), 'jour ouvré', 'jours ouvrés')} de retard`,
      detail: `${x.code}, confiée à ${who(x)}.`,
      tab: 'taches',
      objectId: id,
    });
  }
  for (const s of pending) {
    const wait = s.openedAt ? businessDaysBetween(dayOf(s.openedAt), now) : 0;
    if (wait >= t.approvalReminderDays)
      alerts.push({
        kind: 'validation',
        level: 'vigilance',
        title: `Validation en attente depuis ${plural(wait, 'jour ouvré', 'jours ouvrés')}`,
        detail: s.label,
        tab: 'validation',
        objectId: s.id,
      });
  }
  if (a.questionsDueOn && a.questionsDueOn >= now && businessDaysBetween(now, a.questionsDueOn) <= 3)
    alerts.push({
      kind: 'question',
      level: 'vigilance',
      title: `Questions au client à envoyer avant le ${formatDay(a.questionsDueOn)}`,
      detail: 'Passé ce délai, les points ouverts deviennent des hypothèses.',
      tab: 'analyse',
    });
  const level: HealthLevel = alerts.some((x) => x.level === 'risque') ? 'risque' : alerts.length ? 'vigilance' : 'maitrisee';
  return {
    ...base,
    level,
    margin: slack,
    finish: ready || !work.length ? null : p.finish,
    alerts: alerts.sort((x, y) => +(y.level === 'risque') - +(x.level === 'risque')),
    summary:
      level === 'maitrisee'
        ? ready
          ? `Offre prête${due ? `, à déposer avant le ${formatDay(due)}` : ', à déposer'}`
          : slack !== null
            ? `Fin prévue le ${formatDay(p.finish)}, ${plural(slack, 'jour ouvré', 'jours ouvrés')} de marge`
            : 'Aucune alerte'
        : alerts[0]!.title,
  };
}
export async function pendingApprovals(db: Db, affairIds: string[]): Promise<Map<string, { id: string; label: string; openedAt: string | null }[]>> {
  const rows = affairIds.length
    ? await db.q<any>(
        `select a.affair_id, a.id, s.label, s.opened_at from approvals a join approval_steps s on s.approval_id = a.id where a.affair_id = any($1::text[]) and a.status = 'en_cours' and s.status = 'a_decider'`,
        [affairIds],
      )
    : [];
  return Map.groupBy(rows, (r) => r.affairId as string);
}
export const peopleNames = async (db: Db): Promise<Map<string, string>> =>
  new Map((await db.q<any>(`select id, first_name || ' ' || last_name as name from users`)).map((u) => [u.id, u.name]));
