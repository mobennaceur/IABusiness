/** Ordonnancement en jours ouvrés : tri topologique, chemin critique, projection à partir de l'avancement réel. */
import { addBusinessDays, businessDaysBetween, maxDay, nextBusinessDay, type Day } from '@shared/dates.ts';

export interface Edge {
  taskId: string;
  dependsOnId: string;
}

/** Ordre d'exécution. Lève une erreur nommant les tâches si les dépendances forment une boucle. */
export function topological(ids: string[], edges: Edge[]): string[] {
  const known = new Set(ids),
    incoming = new Map(ids.map((i) => [i, 0])),
    next = new Map<string, string[]>();
  for (const e of edges) {
    if (!known.has(e.taskId) || !known.has(e.dependsOnId)) continue;
    incoming.set(e.taskId, incoming.get(e.taskId)! + 1);
    next.set(e.dependsOnId, [...(next.get(e.dependsOnId) ?? []), e.taskId]);
  }
  const queue = ids.filter((i) => !incoming.get(i)),
    out: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    out.push(id);
    for (const n of next.get(id) ?? []) {
      incoming.set(n, incoming.get(n)! - 1);
      if (!incoming.get(n)) queue.push(n);
    }
  }
  if (out.length !== ids.length) throw new CycleError(ids.filter((i) => !out.includes(i)));
  return out;
}
export class CycleError extends Error {
  constructor(readonly ids: string[]) {
    super('Ces dépendances forment une boucle.');
  }
}

export interface PlanItem {
  id: string;
  duration: number;
}
export interface Planned {
  start: Day;
  end: Day;
  slack: number;
  critical: boolean;
}
/**
 * Place les tâches entre deux dates. Si le chemin critique ne tient pas, les durées sont réduites dans la même proportion, sans descendre sous un jour.
 * `feasible` est faux quand même ce resserrement ne suffit pas.
 */
export function schedule(
  items: PlanItem[],
  edges: Edge[],
  start: Day,
  end: Day,
): { tasks: Map<string, Planned>; length: number; window: number; ratio: number; feasible: boolean } {
  const order = topological(
      items.map((i) => i.id),
      edges,
    ),
    by = new Map(items.map((i) => [i.id, i]));
  const preds = Map.groupBy(
    edges.filter((e) => by.has(e.taskId) && by.has(e.dependsOnId)),
    (e) => e.taskId,
  );
  start = nextBusinessDay(start);
  const window = Math.max(1, businessDaysBetween(start, end) + 1);
  const pass = (dur: (id: string) => number) => {
    const es = new Map<string, number>(),
      ef = new Map<string, number>();
    for (const id of order) {
      const s = Math.max(0, ...(preds.get(id) ?? []).map((e) => ef.get(e.dependsOnId)!));
      es.set(id, s);
      ef.set(id, s + dur(id));
    }
    return { es, ef, length: Math.max(0, ...ef.values()) };
  };
  const full = pass((id) => by.get(id)!.duration),
    ratio = full.length > window ? window / full.length : 1;
  const dur = (id: string) => {
    const d = by.get(id)!.duration;
    return d === 0 ? 0 : Math.max(1, Math.floor(d * ratio));
  };
  const f = pass(dur),
    horizon = Math.max(f.length, window);
  const succs = Map.groupBy(
    edges.filter((e) => by.has(e.taskId) && by.has(e.dependsOnId)),
    (e) => e.dependsOnId,
  );
  const ls = new Map<string, number>();
  for (const id of [...order].reverse()) ls.set(id, Math.min(f.length, ...(succs.get(id) ?? []).map((e) => ls.get(e.taskId)!)) - dur(id));
  // Une tâche qui a du jeu est placée au milieu de sa plage : ni urgente sans raison, ni repoussée au dernier jour. Une même part de jeu pour toutes conserve l'ordre des dépendances.
  const spread = f.length < window ? (window - f.length) / Math.max(1, f.length) : 0,
    tasks = new Map<string, Planned>();
  for (const id of order) {
    const d = dur(id),
      slack = ls.get(id)! - f.es.get(id)!,
      s0 = (f.es.get(id)! + slack / 2) * (1 + Math.min(spread, 0.6));
    const s = Math.min(Math.floor(s0 + 1e-9), Math.max(0, horizon - d)),
      at = d === 0 ? Math.max(0, s - 1) : s;
    tasks.set(id, { start: addBusinessDays(start, at), end: addBusinessDays(start, d === 0 ? at : s + d - 1), slack, critical: slack <= 0 });
  }
  return { tasks, length: f.length, window, ratio, feasible: f.length <= window };
}

export interface LiveTask {
  id: string;
  status: string;
  kind: string;
  gate?: string | null;
  startOn: Day | null;
  dueOn: Day | null;
  progress: number;
  effortDays: number | null;
  parentId?: string | null;
}
export interface Projection {
  finish: Day;
  margin: number | null;
  critical: Set<string>;
  late: string[];
  blocking: string[];
  projected: Map<string, { start: Day; end: Day }>;
}
/** Date de fin probable, compte tenu de ce qui reste à faire. Une tâche bloquante est en retard ou bloquée et retient au moins une autre tâche. */
export function project(tasks: LiveTask[], edges: Edge[], now: Day, due: Day | null): Projection {
  const live = tasks.filter((t) => t.status !== 'annulee' && !t.parentId && t.gate !== 'remise'),
    ids = live.map((t) => t.id),
    by = new Map(live.map((t) => [t.id, t]));
  const inner = edges.filter((e) => by.has(e.taskId) && by.has(e.dependsOnId)),
    preds = Map.groupBy(inner, (e) => e.taskId),
    succs = Map.groupBy(inner, (e) => e.dependsOnId);
  let order: string[];
  try {
    order = topological(ids, inner);
  } catch {
    order = ids;
  }
  const today = nextBusinessDay(now),
    projected = new Map<string, { start: Day; end: Day }>(),
    done = (id: string) => by.get(id)!.status === 'validee';
  const remaining = (t: LiveTask): number => {
    if (t.status === 'validee') return 0;
    if (t.status === 'a_valider') return 1;
    const span = t.startOn && t.dueOn ? Math.max(1, businessDaysBetween(t.startOn, t.dueOn) + 1) : Math.max(1, Math.ceil((t.effortDays ?? 1) / 0.6));
    return t.kind === 'jalon' ? 1 : Math.max(1, Math.ceil(span * (1 - t.progress / 100)));
  };
  for (const id of order) {
    const t = by.get(id)!;
    if (done(id)) {
      const d = t.dueOn ?? today;
      projected.set(id, { start: t.startOn ?? d, end: d < today ? d : today });
      continue;
    }
    const before = preds.get(id) ?? [],
      after = before
        .filter((e) => !done(e.dependsOnId))
        .map((e) => projected.get(e.dependsOnId)?.end)
        .filter(Boolean) as Day[];
    // Un jalon planifié le jour où s'achève le travail qui le précède ne coûte pas de jour supplémentaire.
    if (t.kind === 'jalon' && t.dueOn && before.some((e) => by.get(e.dependsOnId)!.dueOn === t.dueOn)) {
      const day = maxDay(after.length ? after.reduce(maxDay) : today, today);
      projected.set(id, { start: day, end: day });
      continue;
    }
    const free = after.length ? addBusinessDays(after.reduce(maxDay), 1) : today,
      planned = t.status === 'a_faire' && t.startOn ? maxDay(free, t.startOn) : free,
      start = maxDay(planned, today);
    projected.set(id, { start, end: addBusinessDays(start, remaining(t) - 1) });
  }
  const open = ids.filter((i) => !done(i)),
    finish = open.length ? open.map((i) => projected.get(i)!.end).reduce(maxDay) : today;
  const critical = new Set<string>(),
    stack = open.filter((i) => projected.get(i)!.end === finish);
  while (stack.length) {
    const id = stack.pop()!;
    if (critical.has(id)) continue;
    critical.add(id);
    const s = projected.get(id)!.start;
    for (const e of preds.get(id) ?? [])
      if (!done(e.dependsOnId) && (addBusinessDays(projected.get(e.dependsOnId)!.end, 1) >= s || projected.get(e.dependsOnId)!.end >= s))
        stack.push(e.dependsOnId);
  }
  const late = open.filter((i) => {
    const t = by.get(i)!;
    return t.dueOn !== null && t.dueOn < now && t.status !== 'a_valider';
  });
  const blocking = open.filter((i) => (late.includes(i) || by.get(i)!.status === 'bloquee') && (succs.get(i) ?? []).some((e) => !done(e.taskId)));
  return { finish, margin: due ? businessDaysBetween(finish, due) : null, critical, late, blocking, projected };
}
