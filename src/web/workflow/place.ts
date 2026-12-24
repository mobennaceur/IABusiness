/** Placement des étapes d'un workflow et tracé de ses passages, de haut en bas. Fonctions pures : l'éditeur, la simulation et le suivi d'une affaire s'en servent. */
import { linksFrom, type WorkflowGraph } from '@shared/workflow.ts';

export const STEP = { w: 232, h: 84, dx: 272, dy: 140 };
export interface Point {
  x: number;
  y: number;
}
export type Path = Point[];

/** Rang de chaque étape : le plus long chemin depuis le départ. */
function ranksOf(g: WorkflowGraph): Map<string, number> {
  const rank = new Map<string, number>(),
    busy = new Set<string>(),
    into = Map.groupBy(g.links, (l) => l.to),
    known = new Set(g.steps.map((s) => s.key));
  const at = (k: string): number => {
    const r = rank.get(k);
    if (r !== undefined) return r;
    if (busy.has(k)) return 0;
    busy.add(k);
    const v = Math.max(-1, ...(into.get(k) ?? []).filter((l) => known.has(l.from) && l.from !== k).map((l) => at(l.from))) + 1;
    busy.delete(k);
    rank.set(k, v);
    return v;
  };
  for (const s of g.steps) at(s.key);
  return rank;
}
/** Range les étapes en lignes. Un passage qui en saute une réserve sa colonne, pour ne pas traverser une étape. */
export function arrange(g: WorkflowGraph): Map<string, Point> {
  const rank = ranksOf(g),
    rows: string[][] = [],
    add = (r: number, k: string) => {
      (rows[r] ??= []).push(k);
    },
    near = new Map<string, string[]>(),
    tie = (a: string, b: string) => {
      near.set(a, [...(near.get(a) ?? []), b]);
      near.set(b, [...(near.get(b) ?? []), a]);
    };
  // Parcours en profondeur depuis le départ : l'ordre d'apparition suit les passages, le passage par défaut d'abord.
  const seen = new Set<string>(),
    walk = (k: string) => {
      if (seen.has(k) || !rank.has(k)) return;
      seen.add(k);
      add(rank.get(k)!, k);
      const l = linksFrom(g, k);
      for (const x of [...l.filter((y) => !y.when?.tests.length), ...l.filter((y) => y.when?.tests.length)]) walk(x.to);
    };
  walk(g.start);
  for (const s of g.steps) walk(s.key);
  for (const l of g.links) {
    const a = rank.get(l.from),
      b = rank.get(l.to);
    if (a === undefined || b === undefined || b <= a) continue;
    let prev = l.from;
    for (let r = a + 1; r < b; r++) {
      const ghost = `${l.id}@${r}`;
      add(r, ghost);
      tie(prev, ghost);
      prev = ghost;
    }
    tie(prev, l.to);
  }
  const all = Array.from(rows, (c) => c ?? []),
    place = new Map<string, number>(),
    spread = (c: string[]) => c.forEach((k, i) => place.set(k, i - (c.length - 1) / 2));
  all.forEach(spread);
  // Chaque ligne se trie sur la position moyenne de ses voisines, dans un sens puis dans l'autre.
  for (let pass = 0; pass < 6; pass++) {
    const order = pass % 2 ? [...all].reverse() : all;
    for (const c of order) {
      const mean = new Map(
        c.map((k, i) => {
          const n = (near.get(k) ?? []).map((x) => place.get(x) ?? 0);
          return [k, n.length ? n.reduce((a, b) => a + b, 0) / n.length : (place.get(k) ?? i)];
        }),
      );
      c.sort((a, b) => mean.get(a)! - mean.get(b)!);
      spread(c);
    }
  }
  const out = new Map<string, Point>();
  all.forEach((c, r) => {
    for (const k of c) if (rank.has(k)) out.set(k, { x: place.get(k)! * STEP.dx, y: r * STEP.dy });
  });
  const left = Math.min(0, ...[...out.values()].map((p) => p.x));
  for (const p of out.values()) p.x -= left;
  return out;
}
const PAD = 20;
interface Box {
  x: number;
  y: number;
  key: string;
}
const crosses = (a: Point, b: Point, o: Box): boolean => {
  const l = Math.min(a.x, b.x),
    r = Math.max(a.x, b.x),
    t = Math.min(a.y, b.y),
    d = Math.max(a.y, b.y);
  return r > o.x - 6 && l < o.x + STEP.w + 6 && d > o.y - 6 && t < o.y + STEP.h + 6;
};
/** Tracé à angles droits d'un passage : le plus court qui contourne les autres étapes. */
export function route(from: Box, to: Box, others: Box[]): Path {
  const s = { x: from.x + STEP.w / 2, y: from.y + STEP.h },
    t = { x: to.x + STEP.w / 2, y: to.y },
    tries: Point[][] = [],
    a = s.y + PAD,
    b = t.y - PAD;
  if (b >= a - 2) {
    if (Math.abs(s.x - t.x) < 2) tries.push([s, t]);
    else for (const y of new Set([a, b, (a + b) / 2])) tries.push([s, { x: s.x, y }, { x: t.x, y }, t]);
  }
  for (const x of new Set([...others, from, to].flatMap((o) => [o.x - PAD, o.x + STEP.w + PAD])))
    tries.push([s, { x: s.x, y: a }, { x, y: a }, { x, y: b }, { x: t.x, y: b }, t]);
  let best = tries[0]!,
    low = Infinity;
  for (const p of tries) {
    let cost = p.length * 26;
    for (let i = 1; i < p.length; i++) {
      const u = p[i - 1]!,
        v = p[i]!;
      cost += Math.abs(u.x - v.x) + Math.abs(u.y - v.y);
      for (const o of others) if (crosses(u, v, o)) cost += 4000;
      if (i > 1 && i < p.length - 1) for (const o of [from, to]) if (crosses(u, v, o)) cost += 4000;
    }
    if (cost < low) {
      low = cost;
      best = p;
    }
  }
  return best;
}
/** Où poser un libellé de cette largeur : sur le tronçon propre au passage, à l'écart des étapes et des libellés déjà posés. */
export function labelAt(p: Path, width: number, steps: Point[], placed: { x: number; y: number; w: number }[]): Point {
  let best = p[0]!,
    low = Infinity;
  for (let i = 1; i < p.length; i++) {
    const u = p[i - 1]!,
      v = p[i]!,
      long = Math.hypot(v.x - u.x, v.y - u.y);
    if (long < 14) continue;
    for (let k = 1; k < 12; k++) {
      const x = u.x + ((v.x - u.x) * k) / 12,
        y = u.y + ((v.y - u.y) * k) / 12,
        l = x - width / 2,
        r = x + width / 2;
      // Le premier tronçon se partage souvent avec un autre passage : un libellé y serait ambigu.
      let cost = Math.abs(k - 6) * 3 + (p.length > 2 && i === 1 ? 160 : 0) + (p.length > 2 && i === p.length - 1 ? 30 : 0);
      for (const s of steps) {
        const w = Math.min(r, s.x + STEP.w) - Math.max(l, s.x),
          h = Math.min(y + 11, s.y + STEP.h) - Math.max(y - 11, s.y);
        if (w > 0 && h > 0) cost += 200 + w * h;
      }
      for (const o of placed) if (Math.abs(o.x - x) < (o.w + width) / 2 + 6 && Math.abs(o.y - y) < 22) cost += 900;
      if (cost < low) {
        low = cost;
        best = { x, y };
      }
    }
  }
  return best;
}
/** Angles arrondis, comme les autres tracés de l'application. */
export function svgPath(points: Point[], r = 8): string {
  let d = `M${points[0]!.x},${points[0]!.y}`;
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!,
      n = points[i + 1];
    if (!n) {
      d += `L${p.x},${p.y}`;
      break;
    }
    const q = points[i - 1]!,
      k = Math.min(r, Math.hypot(p.x - q.x, p.y - q.y) / 2, Math.hypot(n.x - p.x, n.y - p.y) / 2),
      to = (o: Point) => {
        const l = Math.hypot(o.x - p.x, o.y - p.y) || 1;
        return `${p.x + ((o.x - p.x) / l) * k},${p.y + ((o.y - p.y) / l) * k}`;
      };
    d += `L${to(q)}Q${p.x},${p.y} ${to(n)}`;
  }
  return d;
}
/** Première vue : la largeur entière, le départ en haut, un texte qui reste lisible. */
export function firstView(steps: Point[], box: { w: number; h: number }, focus?: Point): { x: number; y: number; zoom: number } {
  if (!steps.length || !box.w) return { x: 0, y: 0, zoom: 1 };
  const l = Math.min(...steps.map((s) => s.x)),
    r = Math.max(...steps.map((s) => s.x + STEP.w)),
    t = Math.min(...steps.map((s) => s.y)),
    b = Math.max(...steps.map((s) => s.y + STEP.h)),
    zoom = Math.max(0.55, Math.min(1, (box.w - 72) / (r - l))),
    wide = (r - l) * zoom,
    x = wide <= box.w - 24 ? (box.w - wide) / 2 - l * zoom : focus ? box.w / 2 - (focus.x + STEP.w / 2) * zoom : 32 - l * zoom;
  // Centrée sur l'étape visée, sans laisser de vide au-dessus du départ ni sous la clôture.
  const top = 64 - t * zoom,
    low = box.h - 64 - b * zoom;
  return { x, y: focus && low < top ? Math.min(top, Math.max(low, box.h * 0.42 - (focus.y + STEP.h / 2) * zoom)) : top, zoom };
}
