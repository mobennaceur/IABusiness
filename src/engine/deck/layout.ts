/** Mise en page. Chaque texte est mesuré avant d'être posé : on répartit sur plusieurs diapositives plutôt que de réduire sous le plancher de lisibilité. */
import { addDays, diffDays, formatDay } from '@shared/dates.ts';
import { euros, num } from '@shared/format.ts';
import { fontScale, textWidth, wrap } from './metrics.ts';
import type { Color, Element, Para, Scene, SlideContent } from './model.ts';

export interface Frame {
  width: number;
  height: number;
  x: number;
  y: number;
  w: number;
  h: number;
  font: string;
}
const INK: Color = { c: 'ink' },
  NAVY: Color = { c: 'strong' },
  A1: Color = { c: 'accent' },
  WHITE: Color = { c: 'paper' },
  PALE: Color = { c: 'pale' },
  MUTED: Color = { c: 'ink', tint: 0.28 },
  EDGE: Color = { c: 'soft' },
  ON: Color = { c: 'onStrong' };
const MIN = 14,
  LINE = 1.22;
export const p = (text: string, size: number, o: Partial<Para> & { bold?: boolean; color?: Color } = {}): Para => ({
  runs: [{ text, bold: o.bold, color: o.color ?? INK }],
  size,
  align: o.align,
  bullet: o.bullet,
  before: o.before,
  line: o.line,
});

export class Measure {
  private scale: number;
  /** Marge de 3 % : le moteur de rendu de PowerPoint coupe parfois un peu plus tôt. */
  constructor(scale: number) {
    this.scale = scale * 1.03;
  }
  width = (t: string, size: number, bold = false) => textWidth(t, size, bold, this.scale);
  height(paras: Para[], w: number): number {
    return paras.reduce((h, q, i) => {
      const inner = w - (q.bullet ? q.size * 1.1 : 0),
        text = q.runs.map((r) => r.text).join(''),
        bold = q.runs.some((r) => r.bold);
      return h + wrap(text, inner, q.size, bold, this.scale).length * q.size * (q.line ?? LINE) + (i ? (q.before ?? 0) : 0);
    }, 0);
  }
  /** Plus grande taille qui tient, parmi des tailles décroissantes. */
  fit(make: (size: number) => Para[], w: number, h: number, sizes: number[]): { paras: Para[]; size: number; h: number; ok: boolean } {
    for (const size of sizes) {
      const paras = make(size),
        at = this.height(paras, w);
      if (at <= h) return { paras, size, h: at, ok: true };
    }
    const size = sizes.at(-1)!,
      paras = make(size);
    return { paras, size, h: this.height(paras, w), ok: false };
  }
}
const text = (name: string, x: number, y: number, w: number, h: number, paras: Para[], anchor: 't' | 'ctr' | 'b' = 't'): Element => ({
  t: 'text',
  name,
  x,
  y,
  w,
  h,
  paras,
  anchor,
});
const block = (
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  o: {
    fill?: Color;
    stroke?: Color;
    sw?: number;
    paras?: Para[];
    anchor?: 't' | 'ctr' | 'b';
    pad?: number;
    shape?: 'rect' | 'roundRect' | 'ellipse' | 'diamond';
  } = {},
): Element => ({
  t: 'shape',
  shape: o.shape ?? 'roundRect',
  name,
  x,
  y,
  w,
  h,
  fill: o.fill,
  stroke: o.stroke,
  sw: o.sw ?? 1,
  paras: o.paras,
  anchor: o.anchor ?? 'ctr',
  pad: o.pad ?? 8,
});
const line = (points: [number, number][], arrow = false, color: Color = A1, sw = 1.75): Element => ({
  t: 'line',
  name: 'Liaison',
  points,
  color,
  sw,
  arrow,
});

type Page = { elements: Element[]; dense: boolean };
/** Un groupe moins haut que la zone descend légèrement, pour ne pas laisser toute la moitié basse vide. */
function settle(els: Element[], height: number, f: Frame): Element[] {
  const dy = Math.max(0, Math.min(64, (f.h - height) * 0.32));
  return dy < 6
    ? els
    : els.map((e) => (e.t === 'line' ? { ...e, points: e.points.map(([x, y]) => [x, y + dy] as [number, number]) } : { ...e, y: e.y + dy }));
}
const chunk = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/** Coupe une liste en autant de pages que nécessaire, chaque page tenant dans la zone. */
function paginate<T>(items: T[], tall: (it: T[]) => boolean): T[][] {
  const pages: T[][] = [];
  let cur: T[] = [];
  for (const it of items) {
    if (cur.length && !tall([...cur, it])) {
      pages.push(cur);
      cur = [];
    }
    cur.push(it);
  }
  if (cur.length) pages.push(cur);
  // Une dernière page presque vide est rééquilibrée avec la précédente.
  if (pages.length > 1 && pages.at(-1)!.length === 1 && pages.at(-2)!.length > 2) pages.at(-1)!.unshift(pages.at(-2)!.pop()!);
  return pages;
}

function points(c: Extract<SlideContent, { kind: 'points' }>, f: Frame, m: Measure): Page[] {
  const detailed = c.items.some((i) => i.detail),
    gap = 14;
  if (!detailed) {
    const w = f.w * 0.9,
      make =
        (its: typeof c.items, air = 0.75) =>
        (size: number) =>
          its.map((i, k) => p(i.text, size, { bullet: true, before: k ? size * air : 0 }));
    return paginate(c.items, (its) => m.fit(make(its), w, f.h, [18, 17, 16]).ok).map((its) => {
      const size = [24, 22, 21, 20, 19, 18, 17].find((z) => m.height(make(its)(z), w) <= f.h * 0.72) ?? m.fit(make(its), w, f.h, [17, 16]).size,
        free = f.h - m.height(make(its)(size), w),
        air = 0.75 + (its.length > 1 ? Math.min(1.1, (free * 0.55) / ((its.length - 1) * size)) : 0),
        paras = make(its, air)(size),
        h = m.height(paras, w);
      return { dense: h > f.h, elements: [text('Points', f.x, f.y, w, Math.min(f.h, h + 6), paras)] };
    });
  }
  const lw = Math.round(f.w * 0.31),
    dx = lw + 28,
    dw = f.w - dx;
  const row = (i: (typeof c.items)[number], size: number) => {
    const a = [p(i.text, size + 1, { bold: true, color: NAVY })],
      b = [p(i.detail ?? '', size)];
    return { a, b, h: Math.max(m.height(a, lw), m.height(b, dw)) };
  };
  const total = (its: typeof c.items, size: number) => its.reduce((h, i) => h + row(i, size).h + gap, -gap);
  return paginate(c.items, (its) => total(its, 15) <= f.h).map((its) => {
    // Le corps grandit quand la place le permet, puis l'espace restant est réparti entre les lignes.
    const size = [21, 20, 19, 18].find((z) => total(its, z) <= f.h * 0.8) ?? [17, 16, 15].find((z) => total(its, z) <= f.h) ?? 15,
      free = f.h - total(its, size),
      g = gap + Math.min(38, (free * 0.8) / Math.max(1, its.length)),
      els: Element[] = [];
    let y = f.y;
    for (const [k, i] of its.entries()) {
      const r = row(i, size);
      els.push(text(`Intitulé ${k + 1}`, f.x, y, lw, r.h + 2, r.a), text(`Détail ${k + 1}`, f.x + dx, y, dw, r.h + 2, r.b));
      y += r.h + g;
    }
    return { elements: els, dense: total(its, size) > f.h };
  });
}

function columns(c: Extract<SlideContent, { kind: 'colonnes' }>, f: Frame, m: Measure): Page[] {
  const n = c.columns.length,
    g = 20,
    w = (f.w - g * (n - 1)) / n,
    pad = 16;
  const head = Math.max(...c.columns.map((x) => m.height([p(x.title, 18, { bold: true })], w - pad * 2)));
  const make = (its: string[]) => (size: number) => its.map((i, k) => p(i, size, { bullet: true, before: k ? size * 0.5 : 0 }));
  const room = f.h - head - pad * 2 - 12,
    size =
      [20, 19, 18, 17, 16, 15, 14].find((z) => c.columns.every((x) => m.height(make(x.items)(z), w - pad * 2) <= (z > 17 ? room * 0.8 : room))) ??
      MIN;
  const tallest = Math.max(...c.columns.map((x) => m.height(make(x.items)(size), w - pad * 2)));
  if (tallest > room && c.columns.some((x) => x.items.length > 1)) {
    const cut = c.columns.map((x) => {
      const k = Math.ceil(x.items.length / 2);
      return [x.items.slice(0, k), x.items.slice(k)] as const;
    });
    return [0, 1].flatMap((side) =>
      columns({ kind: 'colonnes', columns: c.columns.map((x, i) => ({ title: x.title, items: cut[i]![side]! })) }, f, m),
    );
  }
  const h = Math.min(f.h, head + tallest + pad * 2 + 16);
  return [
    {
      dense: tallest > room,
      elements: c.columns.flatMap((x, i) => {
        const at = f.x + i * (w + g);
        return [
          block(`Colonne ${i + 1}`, at, f.y, w, h, { fill: PALE, stroke: EDGE }),
          text(`Titre ${i + 1}`, at + pad, f.y + pad, w - pad * 2, head + 2, [p(x.title, 18, { bold: true, color: NAVY })]),
          text(`Contenu ${i + 1}`, at + pad, f.y + pad + head + 10, w - pad * 2, h - pad * 2 - head - 8, make(x.items)(size)),
        ];
      }),
    },
  ];
}

function figures(c: Extract<SlideContent, { kind: 'chiffres' }>, f: Frame, m: Measure): Page[] {
  const n = c.items.length,
    per = n <= 4 ? n : 3,
    rows = Math.ceil(n / per),
    g = 28,
    w = (f.w - g * (per - 1)) / per,
    extra = c.points?.length ? 1 : 0,
    cap = extra ? 46 : 58,
    big = Math.min(
      cap,
      ...c.items.map((i) => {
        let z = cap;
        while (z > 26 && m.width(i.value, z, true) > w) z -= 2;
        return z;
      }),
    ),
    ls = extra ? 16 : 19,
    els: Element[] = [];
  const lab = Math.max(...c.items.map((i) => m.height([p(i.label, ls)], w))),
    rh = big * 1.25 + lab + 8;
  c.items.forEach((i, k) => {
    const x = f.x + (k % per) * (w + g),
      y = f.y + 6 + Math.floor(k / per) * (rh + 26);
    els.push(
      text(`Valeur ${k + 1}`, x, y, w, big * 1.25, [p(i.value, big, { bold: true, color: A1 })], 'b'),
      text(`Libellé ${k + 1}`, x, y + big * 1.25 + 4, w, lab + 4, [p(i.label, ls)]),
    );
  });
  if (!extra) return [{ elements: settle(els, rows * (rh + 26) - 26, f), dense: false }];
  const top = f.y + 6 + rows * (rh + 26) + 8,
    r = points({ kind: 'points', items: c.points! }, { ...f, y: top, h: f.y + f.h - top }, m);
  return r.map((pg, i) => ({
    elements: i ? pg.elements.map((e) => ('y' in e ? { ...e, y: e.y - top + f.y } : e)) : [...els, ...pg.elements],
    dense: pg.dense,
  }));
}

function layers(c: Extract<SlideContent, { kind: 'couches' }>, f: Frame, m: Measure): Page[] {
  const inner = c.layers.filter((l) => !l.external),
    ext = c.layers.filter((l) => l.external),
    side = ext.length ? 214 : 0,
    w = f.w - (side ? side + 44 : 0),
    els: Element[] = [],
    lw = Math.min(170, 30 + Math.max(...inner.flatMap((l) => l.name.split(' ')).map((x) => m.width(x, 16, true)))),
    pad = 12,
    cg = 10,
    area = w - lw - pad * 2;
  const plan = (l: (typeof inner)[number], size: number) => {
    let per = l.items.length;
    const word = Math.max(...l.items.flatMap((x) => x.split(/[ -]/)).map((x) => m.width(x, size)));
    while (per > 1 && (area - cg * (per - 1)) / per < word + 14) per--;
    const cw = (area - cg * (per - 1)) / per,
      rows = Math.ceil(l.items.length / per),
      ch = Math.max(30, ...l.items.map((x) => m.height([p(x, size)], cw - 12) + 10));
    return { per, cw, rows, ch, h: rows * ch + (rows - 1) * cg + pad * 2 };
  };
  const size = [16, 15, 14].find((z) => inner.reduce((h, l) => h + plan(l, z).h + 20, -20) <= f.h) ?? 14,
    ps = inner.map((l) => plan(l, size)),
    need = ps.reduce((h, x) => h + x.h, 0),
    g = Math.max(12, Math.min(30, (f.h - need) / Math.max(1, inner.length - 1))),
    tops: number[] = [];
  let y = f.y;
  inner.forEach((l, i) => {
    const q = ps[i]!;
    tops.push(y);
    els.push(
      block(`Couche ${l.name}`, f.x, y, w, q.h, { fill: PALE, stroke: EDGE }),
      text(`Nom ${l.name}`, f.x + pad, y, lw - pad, q.h, [p(l.name, 16, { bold: true, color: NAVY })], 'ctr'),
    );
    l.items.forEach((it, k) =>
      els.push(
        block(it, f.x + lw + pad + (k % q.per) * (q.cw + cg), y + pad + Math.floor(k / q.per) * (q.ch + cg), q.cw, q.ch, {
          fill: WHITE,
          stroke: A1,
          paras: [p(it, size, { align: 'ctr' })],
          pad: 5,
        }),
      ),
    );
    if (i < inner.length - 1)
      els.push(
        line(
          [
            [f.x + lw + pad + area / 2, y + q.h],
            [f.x + lw + pad + area / 2, y + q.h + g],
          ],
          true,
        ),
      );
    y += q.h + g;
  });
  const H = y - g - f.y,
    X = f.x + w + 44,
    flat = (x: string) =>
      x
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
  if (ext.length) {
    const hub =
        [/integr|echange|\bapi\b/, /service|metier/, /donnee/].map((re) => inner.findIndex((l) => re.test(flat(l.name)))).find((i) => i >= 0) ?? 0,
      ty = tops[hub]! + ps[hub]!.h / 2;
    const boxes = ext.map((l) => {
        const head = m.height([p(l.name, 16, { bold: true })], side - 24),
          ih = l.items.map((x) => Math.max(30, m.height([p(x, 14)], side - 36) + 10));
        return { l, head, ih, h: head + 24 + ih.reduce((a, b) => a + b + 8, 0) };
      }),
      all = boxes.reduce((h, b) => h + b.h + 14, -14);
    let ey = Math.max(f.y, Math.min(f.y + H - all, ty - all / 2));
    for (const b of boxes) {
      els.push(
        block(`Externe ${b.l.name}`, X, ey, side, b.h, { fill: WHITE, stroke: { c: 'soft' }, sw: 1.5 }),
        text(`Nom ${b.l.name}`, X + 12, ey + 10, side - 24, b.head + 2, [p(b.l.name, 16, { bold: true, color: NAVY })]),
      );
      let iy = ey + b.head + 18;
      b.l.items.forEach((it, k) => {
        els.push(block(it, X + 12, iy, side - 24, b.ih[k]!, { fill: PALE, stroke: { c: 'soft' }, paras: [p(it, 14, { align: 'ctr' })], pad: 4 }));
        iy += b.ih[k]! + 8;
      });
      const sy = Math.max(ey + 14, Math.min(ey + b.h - 14, ty));
      els.push(
        line(
          Math.abs(sy - ty) < 1
            ? [
                [X, ty],
                [f.x + w, ty],
              ]
            : [
                [X, sy],
                [X - 22, sy],
                [X - 22, ty],
                [f.x + w, ty],
              ],
          true,
        ),
      );
      ey += b.h + 14;
    }
  }
  return [{ elements: els, dense: need + 12 * (inner.length - 1) > f.h + 1 }];
}

function steps(c: Extract<SlideContent, { kind: 'etapes' }>, f: Frame, m: Measure): Page[] {
  if (c.steps.length > 6 || (c.steps.length > 4 && c.steps.some((s) => s.items.length > 3)))
    return chunk(c.steps, Math.ceil(c.steps.length / 2))
      .filter((x) => x.length > 1)
      .flatMap((x) => steps({ kind: 'etapes', steps: x }, f, m));
  const n = c.steps.length,
    per = n > 4 ? Math.ceil(n / 2) : n,
    rows = Math.ceil(n / per),
    g = 34,
    rg = 34,
    w = (f.w - g * (per - 1)) / per,
    h0 = (f.h - rg * (rows - 1)) / rows,
    pad = 13;
  const body = (s: (typeof c.steps)[number], z: number): Para[] => [
    p(s.title, z + 1, { bold: true, color: NAVY }),
    ...(s.when ? [p(s.when, Math.max(14, z - 1), { color: A1, bold: true, before: 3 })] : []),
    ...s.items.map((i, k) => p(i, z, { bullet: true, before: k ? z * 0.4 : 9 })),
  ];
  const words = (z: number) =>
      c.steps.every(
        (s) =>
          s.title.split(/\s/).every((x) => m.width(x, z + 1, true) <= w - pad * 2) &&
          s.items.every((i) => i.split(/\s/).every((x) => m.width(x, z) <= w - pad * 2 - z * 1.1)),
      ),
    size =
      [20, 19, 18, 17, 16, 15, 14].find(
        (z) => words(z) && c.steps.every((s) => m.height(body(s, z), w - pad * 2) <= (z > 18 ? h0 * 0.8 : h0) - pad * 2),
      ) ?? 14,
    need = Math.max(...c.steps.map((s) => m.height(body(s, size), w - pad * 2))) + pad * 2 + 4,
    h = Math.min(h0, need),
    els: Element[] = [];
  c.steps.forEach((s, i) => {
    const r = Math.floor(i / per),
      x = f.x + (i % per) * (w + g),
      y = f.y + r * (h + rg);
    els.push(block(`Étape ${s.title}`, x, y, w, h, { fill: PALE, stroke: A1, sw: 1.25, paras: body(s, size), anchor: 't', pad }));
    if (i % per)
      els.push(
        line(
          [
            [x - g, y + 26],
            [x, y + 26],
          ],
          true,
        ),
      );
    if (r && i % per === 0) {
      const px = f.x + (per - 1) * (w + g) + w / 2,
        py = y - rg;
      els.push(
        line(
          [
            [px, py],
            [px, py + rg / 2],
            [x + w / 2, py + rg / 2],
            [x + w / 2, y],
          ],
          true,
        ),
      );
    }
  });
  return [{ elements: settle(els, h * rows + rg * (rows - 1), f), dense: need > h0 }];
}

function gantt(c: Extract<SlideContent, { kind: 'calendrier' }>, f: Frame, m: Measure): Page[] {
  if (c.phases.length > 11)
    return chunk(c.phases, Math.ceil(c.phases.length / Math.ceil(c.phases.length / 11))).flatMap((x) => gantt({ ...c, phases: x }, f, m));
  const days = [...c.phases.flatMap((x) => [x.start, x.end]), ...c.milestones.map((x) => x.day)].filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort();
  if (!days.length) return [{ elements: [], dense: false }];
  const from = `${days[0]!.slice(0, 7)}-01`,
    last = days.at(-1)!,
    to = addDays(`${last.slice(0, 7)}-28`, 10).slice(0, 7) + '-01',
    span = Math.max(1, diffDays(from, to)),
    lw = Math.round(f.w * 0.29),
    X = f.x + lw + 14,
    W = f.w - lw - 14,
    at = (d: string) => X + (Math.max(0, Math.min(span, diffDays(from, d))) / span) * W,
    els: Element[] = [];
  const months: string[] = [];
  for (let d = from; d < to; d = `${addDays(`${d.slice(0, 7)}-28`, 10).slice(0, 7)}-01`) months.push(d);
  const every = Math.ceil(months.length / 9),
    top = 30,
    mh = c.milestones.length ? 62 : 0,
    rh = Math.min(38, (f.h - top - mh) / c.phases.length),
    size = rh > 30 ? 15 : 14,
    groups = [...new Set(c.phases.map((x) => x.group ?? ''))],
    fills: Color[] = [{ c: 'strong' }, { c: 'accent' }, { c: 'soft' }, { c: 'flag' }, { c: 'accent', tint: 0.45 }];
  months.forEach((d, i) => {
    if (i % every === 0)
      els.push(
        text(`Mois ${d}`, at(d), f.y, (W / months.length) * every, 22, [p(formatDay(d, 'moyen').replace(/^1(er)? /, ''), 14, { color: MUTED })]),
      );
    els.push({
      t: 'line',
      name: 'Repère',
      points: [
        [at(d), f.y + 24],
        [at(d), f.y + top + rh * c.phases.length],
      ],
      color: { c: 'soft', tint: 0.6 },
      sw: 0.75,
    });
  });
  c.phases.forEach((x, i) => {
    const y = f.y + top + i * rh,
      bh = Math.min(20, rh - 10),
      bx = at(x.start),
      bw = Math.max(5, at(addDays(x.end, 1)) - bx),
      z = m.width(x.label, size) > lw ? 14 : size;
    els.push(
      text(`Phase ${x.label}`, f.x, y, lw, rh, [p(m.width(x.label, z) > lw ? shorten(x.label, lw, z, m) : x.label, z)], 'ctr'),
      block(`Barre ${x.label}`, bx, y + (rh - bh) / 2, bw, bh, { fill: fills[groups.indexOf(x.group ?? '') % fills.length]! }),
    );
  });
  const my = f.y + top + rh * c.phases.length + 8;
  c.milestones.slice(0, 7).forEach((x, i, all) => {
    const cx = at(x.day),
      lwid = Math.min(170, W / Math.min(all.length, 4));
    els.push(
      block(`Jalon ${x.label}`, cx - 6, my, 12, 12, { shape: 'diamond', fill: { c: 'flag' } }),
      text(`Libellé ${x.label}`, Math.max(X - 10, Math.min(X + W - lwid, cx - lwid / 2)), my + 13 + (i % 2) * 17, lwid, 18, [
        p(`${shorten(x.label, lwid - 52, 14, m)}, ${formatDay(x.day, 'court')}`, 14, { align: 'ctr' }),
      ]),
    );
  });
  return [{ elements: els, dense: rh < 24 }];
}
const shorten = (t: string, w: number, z: number, m: Measure): string => {
  if (m.width(t, z) <= w) return t;
  let s = t;
  while (s.length > 6 && m.width(`${s}…`, z) > w) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
};

function governance(c: Extract<SlideContent, { kind: 'gouvernance' }>, f: Frame, m: Measure): Page[] {
  const sw = Math.round(f.w * 0.25),
    mw = f.w - sw * 2 - 96,
    mx = f.x + sw + 48,
    n = c.bodies.length,
    g = 16,
    els: Element[] = [],
    pad = 12;
  const content = (b: (typeof c.bodies)[number], z: number): Para[] => [
    p(b.name, z + 1, { bold: true, color: NAVY }),
    p(b.frequency, z, { color: A1, bold: true, before: 2 }),
    p(b.purpose, z, { before: 4 }),
  ];
  const size = [16, 15, 14].find((z) => c.bodies.reduce((h, b) => h + m.height(content(b, z), mw - pad * 2) + pad * 2 + g, -g) <= f.h) ?? 14,
    hs = c.bodies.map((b) => m.height(content(b, size), mw - pad * 2) + pad * 2 + 2),
    total = hs.reduce((a, b) => a + b, 0) + g * (n - 1),
    slack = Math.max(0, Math.min(14, (f.h - total) / Math.max(1, n - 1))),
    H = total + slack * (n - 1),
    roles = (o: typeof c.client): Para[] => [
      p(o.name, 17, { bold: true, color: NAVY }),
      ...o.roles.map((r, k) => p(r, 15, { bullet: true, before: k ? 7 : 12 })),
    ];
  els.push(
    block('Client', f.x, f.y, sw, H, { fill: WHITE, stroke: { c: 'soft' }, sw: 1.5, paras: roles(c.client), anchor: 't', pad: 14 }),
    block('Cabinet', f.x + f.w - sw, f.y, sw, H, { fill: WHITE, stroke: A1, sw: 1.5, paras: roles(c.firm), anchor: 't', pad: 14 }),
  );
  let y = f.y;
  c.bodies.forEach((b, i) => {
    const h = hs[i]!,
      cy = y + h / 2;
    els.push(
      line(
        [
          [f.x + sw, cy],
          [mx, cy],
        ],
        true,
        { c: 'soft' },
      ),
      line(
        [
          [f.x + f.w - sw, cy],
          [mx + mw, cy],
        ],
        true,
      ),
      block(`Instance ${b.name}`, mx, y, mw, h, { fill: PALE, stroke: A1, paras: content(b, size), anchor: 't', pad }),
    );
    y += h + g + slack;
  });
  return [{ elements: els, dense: total > f.h }];
}

function team(c: Extract<SlideContent, { kind: 'equipe' }>, f: Frame, m: Measure): Page[] {
  if (c.members.length > 6) return chunk(c.members, c.members.length > 8 ? 6 : 4).flatMap((x) => team({ kind: 'equipe', members: x }, f, m));
  const count = c.members.length,
    per = count <= 3 ? count : count === 4 ? 2 : 3,
    rows = Math.ceil(count / per),
    g = 18,
    w = (f.w - g * (per - 1)) / per,
    h0 = (f.h - g * (rows - 1)) / rows,
    pad = 14;
  const body = (x: (typeof c.members)[number], z: number): Para[] => [
    p(x.role, z + 1, { bold: true, color: NAVY }),
    ...(x.name ? [p(x.name, z, { color: A1, bold: true, before: 2 })] : []),
    p(x.profile, z, { before: 7 }),
  ];
  const size =
      [20, 19, 18, 17, 16, 15, 14].find((z) => c.members.every((x) => m.height(body(x, z), w - pad * 2) <= (z > 18 ? h0 * 0.85 : h0) - pad * 2)) ??
      14,
    h = Math.min(h0, Math.max(...c.members.map((x) => m.height(body(x, size), w - pad * 2))) + pad * 2 + 6);
  return [
    {
      dense: c.members.some((x) => m.height(body(x, size), w - pad * 2) > h0 - pad * 2),
      elements: settle(
        c.members.map((x, i) =>
          block(x.role, f.x + (i % per) * (w + g), f.y + Math.floor(i / per) * (h + g), w, h, {
            fill: PALE,
            stroke: EDGE,
            paras: body(x, size),
            anchor: 't',
            pad,
          }),
        ),
        h * rows + g * (rows - 1),
        f,
      ),
    },
  ];
}

function table(c: Extract<SlideContent, { kind: 'tableau' }>, f: Frame, m: Measure): Page[] {
  const pad = 8,
    numeric = c.columns.map(
      (_, j) => c.rows.length > 0 && c.rows.every((r) => !r[j] || /^[\d\s\u00A0\u202F.,]+\s*(€|%|j|h|k€|mois)?$/.test(r[j]!.trim())),
    );
  const build = (size: number, air: number) => {
    const want = c.columns.map((h, j) => {
      const cells = [h, ...c.rows.map((r) => r[j] ?? '')],
        longest = Math.max(...cells.map((x) => m.width(x, size, x === h))),
        word = Math.max(...cells.flatMap((x) => x.split(/\s+/)).map((x) => m.width(x, size, true)));
      return { min: word + pad * 2 + 2, ideal: Math.min(longest + pad * 2 + 6, f.w * 0.62) };
    });
    const minSum = want.reduce((a, b) => a + b.min, 0),
      idealSum = want.reduce((a, b) => a + b.ideal, 0),
      k = idealSum > f.w ? Math.max(0, (f.w - minSum) / Math.max(1, idealSum - minSum)) : 1,
      cols = want.map((x) => (idealSum > f.w ? x.min + (Math.max(x.ideal, x.min) - x.min) * k : x.ideal)),
      sum = cols.reduce((a, b) => a + b, 0),
      widths = cols.map((x) => (x / sum) * f.w);
    const rowOf = (r: string[], head = false, total = false) => {
      const cells = widths.map((w, j) => ({
        paras: [p(r[j] ?? '', size, { bold: head || total, color: head ? ON : total ? NAVY : INK, align: numeric[j] ? 'r' : 'l', line: 1.15 })],
        w,
      }));
      return {
        h: Math.max(...cells.map((x) => m.height(x.paras, x.w - pad * 2))) + air,
        cells: cells.map((x) => ({ paras: x.paras, fill: head ? NAVY : total ? ({ c: 'soft', tint: 0.65 } as Color) : undefined })),
      };
    };
    const head = rowOf(c.columns, true),
      rows = c.rows.map((r, i) => rowOf(r, false, !!c.total && i === c.rows.length - 1));
    return { widths, head, rows, fits: minSum <= f.w, h: rows.reduce((h, r) => h + r.h, head.h) };
  };
  const best =
      [
        [20, 32, 0.78],
        [19, 28, 0.85],
        [18, 24, 1],
        [17, 20, 1],
        [16, 18, 1],
        [16, 13, 1],
        [15, 13, 1],
        [14, 13, 1],
      ]
        .map(([z, air, part]) => ({ ...build(z!, air!), part: part! }))
        .find((b) => b.fits && b.h <= f.h * b.part) ?? build(14, 13),
    { widths, head, rows } = best,
    W = f.w,
    pages = paginate(rows, (rs) => rs.reduce((h, r) => h + r.h, head.h) <= f.h);
  return (pages.length ? pages : [[]]).map((rs) => {
    const body = rs.map((r, i) => ({ ...r, cells: r.cells.map((x) => ({ ...x, fill: x.fill ?? (i % 2 ? PALE : WHITE) })) })),
      h = [head, ...body].reduce((a, r) => a + r.h, 0);
    return { dense: h > f.h, elements: [{ t: 'table', name: 'Tableau', x: f.x, y: f.y, w: W, h, cols: widths, rows: [head, ...body] } as Element] };
  });
}

function price(c: Extract<SlideContent, { kind: 'prix' }>, f: Frame, m: Measure): Page[] {
  const w = c.notes.length ? f.w * 0.6 : f.w,
    rows = [...c.lines.map((l) => [l.detail ? `${l.label}, ${l.detail}` : l.label, euros(l.amount)]), [c.totalLabel, euros(c.total)]],
    t = table({ kind: 'tableau', columns: ['Prestation', 'Montant HT'], rows, total: true }, { ...f, w }, m);
  if (!c.notes.length) return t;
  const X = f.x + w + 32,
    nw = f.w - w - 32,
    make = (z: number) => [
      p('Conditions du prix', z + 2, { bold: true, color: NAVY }),
      ...c.notes.map((n, i) => p(n, z, { bullet: true, before: i ? z * 0.5 : 10 })),
    ],
    r = m.fit(make, nw, f.h, [16, 15, 14]);
  return t.map((pg, i) => ({
    dense: pg.dense || (i === 0 && !r.ok),
    elements: i ? pg.elements : [...pg.elements, text('Conditions', X, f.y, nw, Math.min(f.h, r.h + 6), r.paras)],
  }));
}

const FILLS: Color[] = [{ c: 'accent' }, { c: 'strong' }, { c: 'soft', tint: 0.1 }];
/** Graphique en formes natives : chaque barre se sélectionne et se modifie dans PowerPoint. Les valeurs sont écrites, l'axe devient inutile. */
function chart(c: Extract<SlideContent, { kind: 'graphique' }>, f: Frame, m: Measure): Page[] {
  const values = c.series.flatMap((s) => s.values.map((v) => Math.abs(v ?? 0))),
    top = Math.max(...values, 0) || 1,
    say = (v: number | null) => (v === null ? '' : `${num(Math.round(v * 10) / 10)}${c.unit ? ` ${c.unit}` : ''}`),
    legend = c.series.length > 1,
    head = legend ? 34 : 0;
  const names = (): Element[] =>
    legend
      ? c.series.flatMap((s, i) => {
          const x = f.x + c.series.slice(0, i).reduce((a, q) => a + m.width(q.name, 14) + 46, 0);
          return [
            block(`Repère ${s.name}`, x, f.y + 5, 14, 14, { fill: FILLS[i], shape: 'rect' }),
            text(`Série ${s.name}`, x + 20, f.y, m.width(s.name, 14) + 12, 24, [p(s.name, 14)], 'ctr'),
          ];
        })
      : [];
  if (c.form === 'barres') {
    const per = Math.floor((f.h - head) / 34),
      lw = Math.min(f.w * 0.36, Math.max(...c.labels.map((l) => m.width(l, 15))) + 16),
      row = (i: number) => {
        const j = Math.max(
            0,
            c.series.findIndex((q) => q.values[i] !== null && q.values[i] !== undefined),
          ),
          v = c.series[j]!.values[i] ?? null;
        return { j, v, said: c.texts?.[i] ?? say(v) };
      },
      room = f.w - lw - Math.max(...c.labels.map((_, i) => m.width(row(i).said, 15, true))) - 24;
    return chunk(
      c.labels.map((label, i) => ({ label, ...row(i) })),
      per,
    ).map((rows) => {
      const rh = Math.min(50, (f.h - head) / rows.length),
        els = [
          ...names(),
          ...rows.flatMap((r, i) => {
            const y = f.y + head + i * rh,
              w = Math.max(2, ((r.v ?? 0) / top) * room);
            return [
              text(`Libellé ${r.label}`, f.x, y, lw, rh, [p(r.label, m.width(r.label, 15) > lw - 8 ? 14 : 15)], 'ctr'),
              block(`Barre ${r.label}`, f.x + lw, y + rh * 0.24, w, rh * 0.52, { fill: FILLS[r.j], shape: 'rect' }),
              text(`Valeur ${r.label}`, f.x + lw + w + 8, y, f.w - lw - w - 8, rh, [p(r.said, 15, { bold: true, color: NAVY })], 'ctr'),
            ];
          }),
        ];
      return { elements: settle(els, head + rows.length * rh, f), dense: false };
    });
  }
  const per = Math.max(4, Math.min(c.labels.length, Math.floor(f.w / (c.series.length * 26 + 30)))),
    base = f.y + f.h - 34,
    tall = f.h - head - 34 - 26;
  return chunk(
    c.labels.map((label, i) => ({ label, v: c.series.map((s) => s.values[i] ?? null) })),
    per,
  ).map((cols) => {
    const cw = f.w / cols.length,
      bw = Math.min(46, (cw * 0.68) / c.series.length);
    return {
      dense: false,
      elements: [
        ...names(),
        {
          t: 'line',
          name: 'Base',
          points: [
            [f.x, base],
            [f.x + f.w, base],
          ],
          color: EDGE,
          sw: 1,
        } as Element,
        ...cols.flatMap((k, i) => {
          const cx = f.x + i * cw + cw / 2,
            left = cx - (bw * c.series.length) / 2;
          return [
            ...k.v.flatMap((v, j) => {
              const h = Math.max(v ? 2 : 0, (Math.abs(v ?? 0) / top) * tall),
                x = left + j * bw;
              return v === null
                ? []
                : [
                    block(`Colonne ${k.label}, ${c.series[j]!.name}`, x + 1.5, base - h, bw - 3, h, { fill: FILLS[j], shape: 'rect' }),
                    ...(!v && c.series.length > 1
                      ? []
                      : [
                          text(
                            `Valeur ${k.label}, ${c.series[j]!.name}`,
                            x - 14,
                            base - h - 24,
                            bw + 28,
                            22,
                            [p(num(Math.round(v * 10) / 10), 14, { bold: true, align: 'ctr', color: NAVY })],
                            'b',
                          ),
                        ]),
                  ];
            }),
            text(`Libellé ${k.label}`, cx - cw / 2, base + 6, cw, 26, [p(k.label, 14, { align: 'ctr' })]),
          ];
        }),
      ],
    };
  });
}

export interface PlacedSlide {
  id?: string;
  section: string | null;
  title: string;
  content: SlideContent;
  /** Titre choisi par une personne : il remplace le nom de la rubrique quand la diapositive y est seule. */ own?: boolean;
}
/** Compose le deck : numérotation des titres, sommaire cohérent, répartition des contenus denses. */
export function compose(slides: PlacedSlide[], f: Frame, sections: Record<string, string>): Scene[] {
  const m = new Measure(fontScale(f.font)),
    order: string[] = [],
    out: Scene[] = [];
  for (const s of slides)
    if (s.section && !['couverture', 'sommaire', 'cloture'].includes(s.content.kind) && !order.includes(s.section)) order.push(s.section);
  const count = new Map<string, number>(),
    within = (k: string) => slides.filter((s) => s.section === k && s.content.kind !== 'intercalaire'),
    size = new Map(order.map((k) => [k, within(k).length]));
  // Le sommaire et le titre de la diapositive portent toujours le même intitulé.
  const label = (k: string) => {
    const only = within(k);
    return only.length === 1 && only[0]!.own ? only[0]!.title : (sections[k] ?? k);
  };
  for (const s of slides) {
    const c = s.content,
      n = s.section ? order.indexOf(s.section) + 1 : 0,
      base = { section: s.section, slideId: s.id };
    if (c.kind === 'couverture') {
      out.push({
        ...base,
        role: 'couverture',
        title: s.title,
        subtitle: [c.subtitle, [c.reference, c.date].filter(Boolean).join(', ')].filter(Boolean).join('\n'),
        elements: [],
        dense: false,
      });
      continue;
    }
    if (c.kind === 'cloture') {
      out.push({ ...base, role: 'cloture', title: s.title, subtitle: c.subtitle, elements: [], dense: false });
      continue;
    }
    if (c.kind === 'intercalaire') {
      out.push({ ...base, role: 'intercalaire', title: `${n} ${label(s.section ?? s.title)}`, subtitle: c.subtitle, elements: [], dense: false });
      continue;
    }
    if (c.kind === 'sommaire') {
      const two = order.length > 6,
        per = two ? Math.ceil(order.length / 2) : order.length,
        rh = Math.min(58, f.h / per),
        cw = two ? (f.w - 40) / 2 : f.w * 0.75;
      out.push({
        ...base,
        role: 'contenu',
        title: s.title,
        dense: false,
        elements: order.flatMap((k, i) => {
          const x = f.x + Math.floor(i / per) * (cw + 40),
            y = f.y + 6 + (i % per) * rh;
          return [
            text(`Numéro ${i + 1}`, x, y, 46, rh, [p(String(i + 1), 26, { bold: true, color: { c: 'accent' } })], 'ctr'),
            text(`Section ${i + 1}`, x + 52, y, cw - 52, rh, [p(label(k), 19, { color: NAVY })], 'ctr'),
          ];
        }),
      });
      continue;
    }
    const pages =
      c.kind === 'points'
        ? points(c, f, m)
        : c.kind === 'colonnes'
          ? columns(c, f, m)
          : c.kind === 'chiffres'
            ? figures(c, f, m)
            : c.kind === 'couches'
              ? layers(c, f, m)
              : c.kind === 'etapes'
                ? steps(c, f, m)
                : c.kind === 'calendrier'
                  ? gantt(c, f, m)
                  : c.kind === 'gouvernance'
                    ? governance(c, f, m)
                    : c.kind === 'equipe'
                      ? team(c, f, m)
                      : c.kind === 'tableau'
                        ? table(c, f, m)
                        : c.kind === 'graphique'
                          ? chart(c, f, m)
                          : price(c, f, m);
    const k = (count.get(s.section ?? '') ?? 0) + 1;
    if (s.section) count.set(s.section, k);
    const alone = (size.get(s.section ?? '') ?? 1) < 2,
      heading = !n ? s.title : alone ? `${n} ${label(s.section!)}` : `${n}.${k} ${s.title}`;
    pages.forEach((pg, i) =>
      out.push({
        ...base,
        role: 'contenu',
        title: `${heading}${pages.length > 1 ? ` (${i + 1}/${pages.length})` : ''}`,
        elements: pg.elements,
        dense: pg.dense,
      }),
    );
  }
  return out;
}
