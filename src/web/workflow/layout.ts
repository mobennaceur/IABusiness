/** Placement des nœuds du workflow : flux par expertise, ou carte autour de l'affaire. Fonctions pures, sans dépendance à l'affichage. */

export interface TaskNode {
  id: string;
  activityId: string | null;
  gate: string | null;
  start?: string | null;
}
export interface Edge {
  from: string;
  to: string;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const FLOW = { w: 236, h: 104, colGap: 54, rowGap: 14, lanePad: 16, gate: 136, label: 158 };

/** Rang de chaque tâche : plus long chemin depuis une tâche sans prédécesseur. */
export function ranks(ids: string[], edges: Edge[]): Map<string, number> {
  const before = new Map<string, string[]>(ids.map((i) => [i, []])),
    out = new Map<string, number>(),
    seen = new Set<string>();
  for (const e of edges) if (before.has(e.to) && before.has(e.from)) before.get(e.to)!.push(e.from);
  const visit = (id: string): number => {
    const known = out.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    seen.add(id);
    const r = Math.max(-1, ...before.get(id)!.map(visit)) + 1;
    out.set(id, r);
    return r;
  };
  ids.forEach(visit);
  return out;
}
/**
 * Une tâche sans prédécesseur tombe au premier rang même si elle commence bien plus tard. Elle avance vers la colonne
 * qui correspond à sa date de début, sans jamais dépasser ce qui dépend d'elle : le flux se lit alors comme un calendrier.
 */
export function slide(tasks: TaskNode[], edges: Edge[], rank: Map<string, number>): Map<string, number> {
  const out = new Map(rank),
    max = Math.max(0, ...rank.values()),
    by = new Map(tasks.map((t) => [t.id, t])),
    after = new Map<string, string[]>(),
    has = new Set(edges.map((e) => e.to)),
    dates: string[] = [];
  for (const e of edges) after.set(e.from, [...(after.get(e.from) ?? []), e.to]);
  for (let r = 0; r <= max; r++) {
    const d = tasks
      .filter((t) => rank.get(t.id) === r && (r > 0 || after.has(t.id)) && !t.gate && t.start)
      .map((t) => t.start!)
      .sort();
    dates[r] = d[0] ?? dates[r - 1] ?? '';
  }
  for (const t of [...tasks].sort((a, b) => rank.get(b.id)! - rank.get(a.id)!)) {
    if (t.gate || !t.start || has.has(t.id)) continue;
    const next = (after.get(t.id) ?? []).map((i) => out.get(i)! - (by.get(i)?.gate ? 0 : 1)),
      last = Math.max(rank.get(t.id)!, Math.min(max, ...next));
    let r = rank.get(t.id)!;
    for (let k = r + 1; k <= last; k++) if (dates[k] && dates[k]! <= t.start) r = k;
    out.set(t.id, r);
  }
  return out;
}
/** Retire les liens déjà impliqués par un chemin plus long : le graphe garde le même sens avec moins de traits. */
export function reduce(ids: string[], edges: Edge[]): Edge[] {
  const next = new Map<string, Set<string>>(ids.map((i) => [i, new Set()]));
  for (const e of edges) if (next.has(e.from) && next.has(e.to)) next.get(e.from)!.add(e.to);
  const memo = new Map<string, Set<string>>(),
    reach = (id: string): Set<string> => {
      const m = memo.get(id);
      if (m) return m;
      const s = new Set<string>();
      memo.set(id, s);
      for (const n of next.get(id)!) {
        s.add(n);
        for (const x of reach(n)) s.add(x);
      }
      return s;
    };
  return edges.filter((e) => next.has(e.from) && next.has(e.to) && ![...next.get(e.from)!].some((n) => n !== e.to && reach(n).has(e.to)));
}
export interface FlowLayout {
  boxes: Map<string, Box>;
  lanes: { id: string | null; y: number; h: number }[];
  width: number;
  height: number;
  col: Map<string, number>;
}
export function flowLayout(tasks: TaskNode[], edges: Edge[], laneOrder: (string | null)[]): FlowLayout {
  const ids = tasks.map((t) => t.id),
    rank = slide(tasks, edges, ranks(ids, edges)),
    max = Math.max(0, ...rank.values()),
    cols: { gate: boolean; ids: string[] }[] = [];
  for (let r = 0; r <= max; r++) {
    const here = tasks.filter((t) => rank.get(t.id) === r),
      g = here.filter((t) => t.gate),
      n = here.filter((t) => !t.gate);
    if (n.length) cols.push({ gate: false, ids: n.map((t) => t.id) });
    if (g.length) cols.push({ gate: true, ids: g.map((t) => t.id) });
  }
  const by = new Map(tasks.map((t) => [t.id, t])),
    lanes = laneOrder.filter((l) => tasks.some((t) => !t.gate && t.activityId === l)),
    boxes = new Map<string, Box>(),
    col = new Map<string, number>(),
    rows = lanes.map((l) => Math.max(1, ...cols.map((c) => c.ids.filter((i) => !by.get(i)!.gate && by.get(i)!.activityId === l).length)));
  let y = 0;
  const placed = lanes.map((id, i) => {
      const h = rows[i]! * FLOW.h + (rows[i]! - 1) * FLOW.rowGap + FLOW.lanePad * 2,
        lane = { id, y, h };
      y += h;
      return lane;
    }),
    height = Math.max(y, 160);
  let x = FLOW.label + FLOW.colGap / 2;
  cols.forEach((c, k) => {
    const w = c.gate ? FLOW.gate : FLOW.w;
    if (c.gate)
      c.ids.forEach((id, i) => {
        boxes.set(id, { x: x + i * (w + 24), y: 0, w, h: height });
        col.set(id, k);
      });
    else
      for (const l of placed) {
        const here = c.ids.filter((i) => by.get(i)!.activityId === l.id),
          total = here.length * FLOW.h + (here.length - 1) * FLOW.rowGap;
        here.forEach((id, i) => {
          boxes.set(id, { x, y: l.y + (l.h - total) / 2 + i * (FLOW.h + FLOW.rowGap), w, h: FLOW.h });
          col.set(id, k);
        });
      }
    x += (c.gate ? c.ids.length * (w + 24) - 24 : w) + FLOW.colGap;
  });
  return { boxes, lanes: placed, width: x, height, col };
}
/** Tracé orthogonal arrondi passant par une suite de points. */
export function rounded(points: [number, number][], r = 8): string {
  let d = `M${points[0]![0]} ${points[0]![1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1]!,
      [x, y] = points[i]!,
      [nx, ny] = points[i + 1]!,
      a = Math.min(r, Math.hypot(x - px, y - py) / 2),
      b = Math.min(r, Math.hypot(nx - x, ny - y) / 2),
      ux = Math.sign(x - px),
      uy = Math.sign(y - py),
      vx = Math.sign(nx - x),
      vy = Math.sign(ny - y);
    d += `L${x - ux * a} ${y - uy * a}Q${x} ${y} ${x + vx * b} ${y + vy * b}`;
  }
  return `${d}L${points.at(-1)![0]} ${points.at(-1)![1]}`;
}
/** Chemin d'un lien du flux. Un jalon est un trait : les liens s'arrêtent dessus. Un lien qui saute des colonnes emprunte l'intervalle entre deux couloirs pour ne traverser aucune tâche. */
export function flowPath(l: FlowLayout, e: Edge, gates: Set<string>, n: number): { d: string; end: [number, number] } {
  const a = l.boxes.get(e.from)!,
    b = l.boxes.get(e.to)!,
    ga = gates.has(e.from),
    gb = gates.has(e.to),
    sx = a.x + (ga ? a.w / 2 : a.w),
    tx = b.x + (gb ? b.w / 2 : 0),
    far = l.col.get(e.to)! - l.col.get(e.from)! > 1,
    spread = 9 + (n % 5) * 6;
  let sy = ga ? (gb ? l.height / 2 : b.y + b.h / 2) : a.y + a.h / 2,
    ty = gb ? (ga ? l.height / 2 : a.y + a.h / 2) : b.y + b.h / 2;
  if (far && !ga && !gb && blocked(l, sx, tx, sy, e)) {
    const lane = l.lanes.find((x) => sy >= x.y && sy < x.y + x.h)!,
      y = ty > sy ? lane.y + lane.h : lane.y;
    return {
      d: rounded([
        [sx, sy],
        [sx + spread, sy],
        [sx + spread, y],
        [tx - spread, y],
        [tx - spread, ty],
        [tx, ty],
      ]),
      end: [tx, ty],
    };
  }
  if (far && (ga || gb) && blocked(l, sx, tx, ga ? ty : sy, e)) {
    const at = ga ? ty : sy,
      lane = l.lanes.find((x) => at >= x.y && at < x.y + x.h)!,
      y = lane.y + lane.h - 5 - (n % 3) * 2;
    return ga
      ? {
          d: rounded([
            [sx, y],
            [tx - spread, y],
            [tx - spread, ty],
            [tx, ty],
          ]),
          end: [tx, ty],
        }
      : {
          d: rounded([
            [sx, sy],
            [sx + spread, sy],
            [sx + spread, y],
            [tx, y],
          ]),
          end: [tx, y],
        };
  }
  if (Math.abs(sy - ty) < 1) return { d: `M${sx} ${sy}L${tx} ${ty}`, end: [tx, ty] };
  const mid = far ? tx - spread : sx + (tx - sx) / 2 + ((n % 5) - 2) * 5;
  return {
    d: rounded([
      [sx, sy],
      [mid, sy],
      [mid, ty],
      [tx, ty],
    ]),
    end: [tx, ty],
  };
}
const blocked = (l: FlowLayout, x0: number, x1: number, y: number, e: Edge) =>
  [...l.boxes].some(([id, b]) => id !== e.from && id !== e.to && b.x > x0 && b.x + b.w < x1 && y > b.y - 4 && y < b.y + b.h + 4);

/* ---------- Carte ---------- */
export const MAP = { hub: 148, branch: { w: 168, h: 62 }, leaf: { w: 290, h: 44 }, gap: 6, group: 26, x1: 132, x2: 352 };
export interface Leaf {
  id: string;
  branch: string;
  size: number;
}
export interface MapLayout {
  hub: Box;
  branches: Map<string, Box & { side: 1 | -1 }>;
  leaves: Map<string, Box & { side: 1 | -1 }>;
}
export function mapLayout(branches: string[], leaves: Leaf[], closed: Set<string>): MapLayout {
  const height = (b: string) => {
      const l = closed.has(b) ? [] : leaves.filter((x) => x.branch === b);
      return Math.max(MAP.branch.h, l.reduce((s, x) => s + x.size, 0) + Math.max(0, l.length - 1) * MAP.gap);
    },
    sides: [string[], string[]] = [[], []],
    load = [0, 0];
  for (const b of [...branches].sort((x, y) => height(y) - height(x))) {
    const s = load[0]! <= load[1]! ? 0 : 1;
    sides[s]!.push(b);
    load[s]! += height(b) + MAP.group;
  }
  const out: MapLayout = { hub: { x: -MAP.hub / 2, y: -MAP.hub / 2, w: MAP.hub, h: MAP.hub }, branches: new Map(), leaves: new Map() };
  sides.forEach((list, s) => {
    list.sort((x, y) => branches.indexOf(x) - branches.indexOf(y));
    const side = s === 0 ? 1 : -1;
    let y = -(list.reduce((h, b) => h + height(b), 0) + Math.max(0, list.length - 1) * MAP.group) / 2;
    for (const b of list) {
      const h = height(b);
      out.branches.set(b, {
        side: side as 1,
        x: side === 1 ? MAP.x1 : -MAP.x1 - MAP.branch.w,
        y: y + (h - MAP.branch.h) / 2,
        w: MAP.branch.w,
        h: MAP.branch.h,
      });
      let ly = y;
      if (!closed.has(b)) {
        const mine = leaves.filter((x) => x.branch === b),
          total = mine.reduce((n, x) => n + x.size, 0) + (mine.length - 1) * MAP.gap;
        ly = y + (h - total) / 2;
        for (const l of mine) {
          out.leaves.set(l.id, { side: side as 1, x: side === 1 ? MAP.x2 : -MAP.x2 - MAP.leaf.w, y: ly, w: MAP.leaf.w, h: l.size });
          ly += l.size + MAP.gap;
        }
      }
      y += h + MAP.group;
    }
  });
  return out;
}
