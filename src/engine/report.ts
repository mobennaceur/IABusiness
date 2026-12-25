/** Rapports : un même contenu, écrit une fois, rendu en PDF, en Word ou en classeur. Les graphiques sont tracés, pas photographiés. */
import { formatDay, type Day } from '@shared/dates.ts';
import { num, plural } from '@shared/format.ts';
import { compose, type PlacedSlide } from './deck/layout.ts';
import type { SlideContent } from './deck/model.ts';
import { writeDeck } from './deck/pptx.ts';
import type { TemplateAnalysis } from './deck/template.ts';
import { writeDocx, type Block as DocxBlock } from './documents/docx-writer.ts';
import { A4, Pdf, type Fonts, type Picture, type Weight } from './pdf.ts';
import { writeWorkbook, type Cell as SheetCell, type Sheet } from './xlsx.ts';

export type Cell = string | number | null;
export type Block =
  | { t: 'h1' | 'h2' | 'h3' | 'p' | 'note'; text: string }
  | { t: 'list'; items: string[]; ordered?: boolean }
  | { t: 'facts'; items: { label: string; value: string; hint?: string }[] }
  | {
      t: 'table';
      title?: string;
      head: string[];
      rows: Cell[][];
      widths?: number[];
      right?: number[];
      /** Colonnes gardées dans une présentation, six au plus. */ slide?: number[];
      /** Ce qu'une présentation retient du tableau : son titre et ses lignes. Sans ligne, le tableau reste au rapport. */ pick?: {
        title: string;
        rows: Cell[][];
      };
      /** Dernière ligne en total. */ total?: boolean;
      /** Format des nombres d'une colonne. */ formats?: Record<number, 'euro' | 'pct' | 'jours'>;
    }
  | {
      t: 'bars';
      title?: string;
      items: { label: string; value: number; text?: string; color?: string; /** Série à laquelle la barre appartient. */ group?: string }[];
      max?: number;
    }
  | { t: 'columns' | 'lines'; title?: string; labels: string[]; series: { name: string; color: string; values: (number | null)[] }[]; unit?: string }
  | { t: 'ring'; title?: string; items: { label: string; value: number; color: string }[]; center?: string }
  | { t: 'steps'; items: { title: string; text: string }[] }
  | { t: 'quote'; text: string; source: string }
  | { t: 'break' };
export interface Report {
  title: string;
  subtitle?: string;
  firm: string;
  author: string;
  date: Day;
  confidentiality?: string;
  blocks: Block[];
  logo?: Picture | null;
}

export const INK = '#1c1b2b',
  SOFT = '#5f5e70',
  RULE = '#d5ddea',
  PALE = '#eef3fb',
  INDIGO = '#3423c2',
  CRIMSON = '#f30253',
  BLUE = '#2f7df6',
  ORANGE = '#ff8a1e',
  GREEN = '#1e9960',
  SLATE = '#bdc9d5';
export const SERIES = [INDIGO, BLUE, ORANGE, GREEN, CRIMSON, SLATE];
const show = (c: Cell, f?: 'euro' | 'pct' | 'jours'): string =>
  c === null
    ? ''
    : typeof c === 'string'
      ? c
      : f === 'euro'
        ? `${num(Math.round(c))} €`
        : f === 'pct'
          ? `${num(Math.round(c * 10) / 10)} %`
          : f === 'jours'
            ? `${num(c)} j`
            : num(c);

/* ---------- PDF ---------- */
const LEFT = 50,
  WIDE = A4.width - 100,
  TOP = 70,
  BOTTOM = A4.height - 62;
/** Compose des blocs les uns sous les autres et passe à la page suivante quand il le faut. */
export class Flow {
  y = TOP;
  constructor(
    readonly d: Pdf,
    readonly x = LEFT,
    readonly w = WIDE,
    private readonly head?: () => void,
  ) {}
  page(): void {
    this.d.addPage();
    this.y = TOP;
    this.head?.();
  }
  /** Réserve une hauteur : un titre ne reste jamais seul en bas de page. */
  need(h: number): void {
    if (this.y + h > BOTTOM) this.page();
  }
  /** Texte courant, avec des passages en gras entre deux étoiles doublées. */
  prose(text: string, o: { size?: number; color?: string; weight?: Weight; lead?: number; x?: number; w?: number; after?: number } = {}): void {
    const { size = 10, color = INK, weight = 'regular', lead = 1.5, x = this.x, w = this.w - (x - this.x), after = 8 } = o;
    for (const paragraph of text.split(/\n+/).filter((p) => p.trim())) {
      const words = paragraph
          .split(/(\*\*[^*]+\*\*)/)
          .filter(Boolean)
          .flatMap((p) => {
            const bold = /^\*\*.*\*\*$/.test(p);
            return (bold ? p.slice(2, -2) : p).split(/(?<= )/).map((t) => ({ t, bold }));
          }),
        rows: { t: string; bold: boolean }[][] = [[]];
      let used = 0;
      for (const k of words) {
        const n = this.d.width(k.t.trimEnd(), size, k.bold ? 'bold' : weight),
          full = this.d.width(k.t, size, k.bold ? 'bold' : weight);
        if (used + n > w && rows.at(-1)!.length) {
          rows.push([]);
          used = 0;
        }
        if (n > w) {
          for (const part of this.d.wrap(k.t, w, size, k.bold ? 'bold' : weight)) {
            if (rows.at(-1)!.length) rows.push([]);
            rows.at(-1)!.push({ t: part, bold: k.bold });
            used = this.d.width(part, size, k.bold ? 'bold' : weight);
          }
          continue;
        }
        rows.at(-1)!.push(k);
        used += full;
      }
      for (const row of rows) {
        this.need(size * lead);
        this.y += size * lead;
        let cx = x;
        for (const k of row) {
          this.d.text(cx, this.y, k.t, { size, color, weight: k.bold ? 'bold' : weight });
          cx += this.d.width(k.t, size, k.bold ? 'bold' : weight);
        }
      }
      this.y += after;
    }
  }
  title(text: string, level: 1 | 2 | 3): void {
    const size = [17, 13, 11][level - 1]!,
      lines = this.d.wrap(text, this.w, size, 'bold');
    this.need(size * 1.3 * lines.length + [120, 84, 56][level - 1]!);
    this.y += [22, 14, 8][level - 1]!;
    if (level < 3) this.d.mark(text, this.y - 4, level - 1);
    for (const l of lines) {
      this.y += size * 1.25;
      this.d.text(this.x, this.y, l, { size, weight: 'bold', color: level === 1 ? INDIGO : INK });
    }
    this.y += [9, 6, 4][level - 1]!;
  }
  /** Aucune colonne n'est plus étroite que son plus long mot : une date ou un montant ne se coupe pas. L'espace manquant se prend sur les colonnes larges. */
  private columns(want: number[], b: Extract<Block, { t: 'table' }>, size: number, pad: number): number[] {
    const token = (t: string, weight: Weight) => Math.max(0, ...t.split(/[ \n]+/).map((x) => this.d.width(x, size, weight))),
      least = b.head.map((h, i) =>
        Math.min(
          this.w * 0.4,
          Math.max(token(h, 'medium'), ...b.rows.slice(0, 300).map((r) => token(show(r[i] ?? null, b.formats?.[i]), 'regular'))) + pad * 2 + 1,
        ),
      ),
      floor = least.reduce((a, x) => a + x, 0);
    if (floor >= this.w) return least.map((x) => (x / floor) * this.w);
    const w = want.map((x, i) => Math.max(x, least[i]!)),
      over = w.reduce((a, x) => a + x, 0) - this.w,
      slack = w.reduce((a, x, i) => a + x - least[i]!, 0);
    return over > 0 ? w.map((x, i) => x - ((x - least[i]!) / slack) * over) : w.map((x) => x - over / w.length);
  }
  table(b: Extract<Block, { t: 'table' }>): void {
    const { d } = this,
      size = 8.6,
      pad = 6,
      total = (b.widths ?? b.head.map(() => 1)).reduce((a, x) => a + x, 0),
      w = this.columns(
        (b.widths ?? b.head.map(() => 1)).map((x) => (x / total) * this.w),
        b,
        size,
        pad,
      ),
      right = new Set(
        b.right ?? b.head.flatMap((_, i) => (b.rows.length && b.rows.every((r) => r[i] === null || typeof r[i] === 'number') ? [i] : [])),
      );
    if (b.title) {
      this.need(60);
      this.y += 15;
      d.text(this.x, this.y, b.title, { size: 10.5, weight: 'bold' });
      this.y += 5;
    }
    const row = (cells: Cell[], o: { head?: boolean; strong?: boolean } = {}) => {
      const text = cells.map((c, i) => d.wrap(show(c, b.formats?.[i]), w[i]! - pad * 2, size, o.head || o.strong ? 'medium' : 'regular')),
        h = Math.max(...text.map((t) => t.length)) * size * 1.38 + pad * 1.5;
      if (this.y + h > BOTTOM) {
        this.page();
        if (!o.head) row(b.head, { head: true });
      }
      if (o.head) d.rect(this.x, this.y, this.w, h, { fill: PALE });
      let x = this.x;
      for (const [i, t] of text.entries()) {
        t.forEach((l, k) =>
          d.text(right.has(i) ? x + w[i]! - pad : x + pad, this.y + pad + size * (0.72 + k * 1.38), l, {
            size,
            align: right.has(i) ? 'right' : 'left',
            weight: o.head || o.strong ? 'medium' : 'regular',
            color: o.head ? SOFT : INK,
          }),
        );
        x += w[i]!;
      }
      this.y += h;
      d.line(this.x, this.y, this.x + this.w, this.y, o.head ? SLATE : RULE, 0.5);
    };
    this.need(48);
    this.y += 5;
    row(b.head, { head: true });
    b.rows.forEach((r, i) => row(r, { strong: b.total && i === b.rows.length - 1 }));
    if (!b.rows.length) {
      this.y += 16;
      d.text(this.x + pad, this.y, 'Aucune ligne.', { size, color: SOFT });
      this.y += 6;
    }
    this.y += 14;
  }
  facts(items: { label: string; value: string; hint?: string }[]): void {
    const per = Math.min(items.length, 4) || 1,
      w = this.w / per;
    for (let i = 0; i < items.length; i += per) {
      this.need(62);
      this.y += 10;
      items.slice(i, i + per).forEach((f, k) => {
        const x = this.x + k * w;
        this.d.text(x, this.y + 8, f.label, { size: 8.6, color: SOFT, max: w - 10 });
        this.d.text(x, this.y + 28, f.value, { size: 17, weight: 'bold', max: w - 10 });
        if (f.hint) this.d.text(x, this.y + 42, f.hint, { size: 8.2, color: SOFT, max: w - 10 });
      });
      this.y += 54;
    }
  }
  bars(b: Extract<Block, { t: 'bars' }>): void {
    if (b.title) {
      this.need(50);
      this.y += 15;
      this.d.text(this.x, this.y, b.title, { size: 10.5, weight: 'bold' });
      this.y += 8;
    }
    const max = b.max ?? Math.max(...b.items.map((i) => i.value), 1),
      lw = Math.min(190, this.w * 0.42),
      bw = this.w - lw - 70;
    for (const i of b.items) {
      this.need(20);
      this.y += 17;
      this.d.text(this.x, this.y, i.label, { size: 9, max: lw - 10 });
      this.d.rect(this.x + lw, this.y - 7, bw, 7, { fill: PALE, radius: 3.5 });
      this.d.rect(this.x + lw, this.y - 7, Math.max((i.value / max) * bw, i.value > 0 ? 4 : 0), 7, { fill: i.color ?? INDIGO, radius: 3.5 });
      this.d.text(this.x + this.w, this.y, i.text ?? num(i.value), { size: 9, weight: 'medium', align: 'right' });
    }
    this.y += 14;
  }
  chart(b: Extract<Block, { t: 'columns' | 'lines' }>): void {
    const { d } = this,
      h = 130,
      x0 = this.x + 34,
      w = this.w - 40;
    this.need(h + 60);
    if (b.title) {
      this.y += 15;
      d.text(this.x, this.y, b.title, { size: 10.5, weight: 'bold' });
    }
    this.y += 14;
    let lx = this.x;
    if (b.series.length > 1) {
      for (const s of b.series) {
        d.circle(lx + 3, this.y - 3, 3, { fill: s.color });
        d.text(lx + 10, this.y, s.name, { size: 8.4, color: SOFT });
        lx += 22 + d.width(s.name, 8.4);
      }
      this.y += 10;
    }
    const top = Math.max(...b.series.flatMap((s) => s.values.map((v) => v ?? 0)), 1),
      unit = 10 ** Math.floor(Math.log10(top)),
      whole = b.series.every((s) => s.values.every((v) => v === null || Number.isInteger(v))),
      max = (whole && top <= 10 ? [1, 2, 4, 5, 8, 10] : [1, 2, 2.5, 5, 10].map((k) => k * unit)).find((k) => k >= top)!,
      ticks = whole && max <= 10 ? (max > 5 ? max / 2 : max) : 4,
      at = (v: number) => this.y + h - (v / max) * h,
      step = w / b.labels.length;
    for (let i = 0; i <= ticks; i++) {
      const v = (max / ticks) * i;
      d.line(x0, at(v), x0 + w, at(v), i ? RULE : SLATE, 0.5);
      d.text(x0 - 5, at(v) + 3, num(Math.round(v * 10) / 10), { size: 7.6, color: SOFT, align: 'right' });
    }
    if (b.t === 'columns') {
      const n = b.series.length,
        bw = Math.min((step * 0.62) / n, 22);
      b.series.forEach((s, k) =>
        s.values.forEach((v, i) => {
          if (v) d.rect(x0 + step * i + (step - bw * n) / 2 + k * bw, at(v), bw - 1.5, this.y + h - at(v), { fill: s.color, radius: 2 });
        }),
      );
    } else
      for (const s of b.series) {
        let run: [number, number][] = [];
        const flush = () => {
          if (run.length > 1) d.path(run, { stroke: s.color, width: 1.8 });
          else if (run.length) d.circle(run[0]![0], run[0]![1], 2, { fill: s.color });
          run = [];
        };
        s.values.forEach((v, i) => {
          if (v === null) flush();
          else run.push([x0 + step * (i + 0.5), at(v)]);
        });
        flush();
      }
    const skip = Math.ceil(b.labels.length / 14);
    b.labels.forEach((l, i) => {
      if (i % skip === 0) d.text(x0 + step * (i + 0.5), this.y + h + 12, l, { size: 7.6, color: SOFT, align: 'center', max: step * skip });
    });
    this.y += h + 26;
  }
  ring(b: Extract<Block, { t: 'ring' }>): void {
    const { d } = this,
      total = b.items.reduce((n, i) => n + i.value, 0) || 1,
      h = Math.max(112, b.items.length * 17 + 20);
    this.need(h + 34);
    if (b.title) {
      this.y += 15;
      d.text(this.x, this.y, b.title, { size: 10.5, weight: 'bold' });
      this.y += 6;
    }
    const cx = this.x + 56,
      cy = this.y + h / 2;
    let from = 0;
    d.ring(cx, cy, 46, 33, 0, 1, PALE);
    for (const i of b.items) {
      const share = i.value / total;
      d.ring(cx, cy, 46, 33, from, from + share, i.color);
      from += share;
    }
    if (b.center) d.text(cx, cy + 6, b.center, { size: 17, weight: 'bold', align: 'center' });
    b.items.forEach((i, k) => {
      const y = this.y + h / 2 - (b.items.length - 1) * 8.5 + k * 17;
      d.circle(this.x + 134, y - 3, 3.5, { fill: i.color });
      d.text(this.x + 144, y, i.label, { size: 9.2, max: this.w - 240 });
      d.text(this.x + this.w, y, `${num(i.value)} (${num(Math.round((i.value / total) * 100))} %)`, { size: 9.2, weight: 'medium', align: 'right' });
    });
    this.y += h + 12;
  }
  steps(items: { title: string; text: string }[]): void {
    items.forEach((s, i) => {
      this.need(46);
      const top = this.y;
      this.d.circle(this.x + 10, top + 14, 10, { fill: INDIGO });
      this.d.text(this.x + 10, top + 17.5, String(i + 1), { size: 9.5, weight: 'bold', color: '#ffffff', align: 'center' });
      this.y = top + 4;
      this.prose(s.title, { weight: 'bold', x: this.x + 30, size: 10.5, after: 0 });
      if (s.text) this.prose(s.text, { x: this.x + 30, size: 9.6, after: 6 });
      else this.y += 6;
    });
  }
  list(items: string[], ordered = false): void {
    items.forEach((t, i) => {
      this.need(16);
      const y = this.y;
      if (ordered) this.d.text(this.x + 12, y + 15, `${i + 1}.`, { size: 10, weight: 'medium', align: 'right', color: INDIGO });
      else this.d.circle(this.x + 8, y + 11.6, 1.7, { fill: INDIGO });
      this.prose(t, { x: this.x + 19, after: 2.5 });
    });
    this.y += 6;
  }
  quote(text: string, source: string): void {
    const lines = this.d.wrap(text, this.w - 28, 9.6),
      h = lines.length * 14 + 32;
    this.need(h + 8);
    this.d.rect(this.x, this.y + 4, this.w, h, { fill: PALE, radius: 4 });
    lines.forEach((l, i) => this.d.text(this.x + 14, this.y + 21 + i * 14, l, { size: 9.6 }));
    this.d.text(this.x + 14, this.y + 21 + lines.length * 14, source, { size: 8.4, color: SOFT, max: this.w - 28 });
    this.y += h + 12;
  }
  add(b: Block): void {
    if (b.t === 'h1' || b.t === 'h2' || b.t === 'h3') this.title(b.text, +b.t[1]! as 1 | 2 | 3);
    else if (b.t === 'p') this.prose(b.text);
    else if (b.t === 'note') this.prose(b.text, { size: 8.8, color: SOFT });
    else if (b.t === 'list') this.list(b.items, b.ordered);
    else if (b.t === 'facts') this.facts(b.items);
    else if (b.t === 'table') this.table(b);
    else if (b.t === 'bars') this.bars(b);
    else if (b.t === 'columns' || b.t === 'lines') this.chart(b);
    else if (b.t === 'ring') this.ring(b);
    else if (b.t === 'steps') this.steps(b.items);
    else if (b.t === 'quote') this.quote(b.text, b.source);
    else this.page();
  }
}
/** Pieds de page, une fois le nombre de pages connu. */
export function foot(d: Pdf, left: string): void {
  for (let i = 0; i < d.count; i++) {
    d.turnTo(i);
    d.line(LEFT, A4.height - 44, A4.width - LEFT, A4.height - 44, RULE, 0.5);
    d.text(LEFT, A4.height - 30, left, { size: 8, color: SOFT, max: WIDE - 80 });
    d.text(A4.width - LEFT, A4.height - 30, `Page ${i + 1} sur ${d.count}`, { size: 8, color: SOFT, align: 'right' });
  }
}
export async function reportPdf(r: Report, fonts: Fonts): Promise<Uint8Array> {
  const d = new Pdf(fonts, { title: r.title, author: r.author, subject: r.subtitle });
  d.addPage();
  d.rect(0, 0, A4.width, 128, { fill: INK });
  if (r.logo) {
    const h = 26,
      w = Math.min((r.logo.width / r.logo.height) * h, 130);
    d.picture(r.logo, LEFT, 26, w, h);
  } else d.text(LEFT, 42, r.firm, { size: 10, weight: 'medium', color: '#c9cbe0' });
  d.wrap(r.title, WIDE, 21, 'bold')
    .slice(0, 2)
    .forEach((l, i) => d.text(LEFT, 78 + i * 25, l, { size: 21, weight: 'bold', color: '#ffffff' }));
  d.text(A4.width - LEFT, 42, formatDay(r.date, 'plein'), { size: 9.5, color: '#c9cbe0', align: 'right' });
  const f = new Flow(d, LEFT, WIDE, () => {
    d.text(LEFT, 44, r.title, { size: 8.6, color: SOFT, max: WIDE - 120 });
    d.text(A4.width - LEFT, 44, r.firm, { size: 8.6, color: SOFT, align: 'right' });
  });
  f.y = 142;
  if (r.subtitle) f.prose(r.subtitle, { size: 11, color: SOFT, after: 4 });
  for (const b of r.blocks) f.add(b);
  foot(d, [r.firm, r.confidentiality].filter(Boolean).join(', '));
  return d.save();
}

/* ---------- Word ---------- */
export function reportDocx(r: Report): Promise<Uint8Array> {
  const out: DocxBlock[] = [
      { t: 'title', text: r.title },
      { t: 'subtitle', text: [r.subtitle, `${r.firm}, ${formatDay(r.date, 'plein')}`].filter(Boolean).join('. ') },
    ],
    table = (head: string[], rows: Cell[][], widths?: number[], formats: Record<number, 'euro' | 'pct' | 'jours'> = {}): DocxBlock => ({
      t: 'table',
      head,
      widths,
      rows: rows.map((x) => x.map((c, i) => show(c, formats[i]))),
    });
  for (const b of r.blocks) {
    if (b.t === 'list') out.push(...b.items.map((text): DocxBlock => ({ t: 'li', text })));
    else if (b.t === 'facts')
      out.push(
        table(
          b.items.map((i) => i.label),
          [b.items.map((i) => `**${i.value}**${i.hint ? ` ${i.hint}` : ''}`)],
        ),
        { t: 'p', text: '' },
      );
    else if (b.t === 'table')
      out.push(...(b.title ? [{ t: 'h3', text: b.title } as DocxBlock] : []), table(b.head, b.rows, b.widths, b.formats), { t: 'p', text: '' });
    else if (b.t === 'bars')
      out.push(
        ...(b.title ? [{ t: 'h3', text: b.title } as DocxBlock] : []),
        table(
          ['Élément', 'Valeur'],
          b.items.map((i) => [i.label, i.text ?? num(i.value)]),
          [3, 1],
        ),
        { t: 'p', text: '' },
      );
    else if (b.t === 'columns' || b.t === 'lines')
      out.push(
        ...(b.title ? [{ t: 'h3', text: b.title } as DocxBlock] : []),
        table(
          ['Période', ...b.series.map((s) => s.name)],
          b.labels.map((l, i) => [l, ...b.series.map((s) => s.values[i] ?? null)]),
        ),
        { t: 'p', text: '' },
      );
    else if (b.t === 'ring') {
      const total = b.items.reduce((n, i) => n + i.value, 0) || 1;
      out.push(
        ...(b.title ? [{ t: 'h3', text: b.title } as DocxBlock] : []),
        table(
          ['Élément', 'Nombre', 'Part'],
          b.items.map((i) => [i.label, i.value, `${Math.round((i.value / total) * 100)} %`]),
          [3, 1, 1],
        ),
        { t: 'p', text: '' },
      );
    } else if (b.t === 'steps') out.push(...b.items.map((s): DocxBlock => ({ t: 'li', text: `**${s.title}** ${s.text}` })));
    else if (b.t === 'quote') out.push({ t: 'note', text: `${b.text} (${b.source})` });
    else if (b.t === 'break') out.push({ t: 'break' });
    else if ('text' in b) out.push({ t: b.t, text: b.text });
  }
  return writeDocx(out, { title: r.title, author: r.author, footer: [r.firm, r.title].join(', ') });
}

/* ---------- Classeur ---------- */
export type { Sheet, SheetCell };
/** Chaque tableau du rapport devient une feuille ; les nombres restent des nombres. */
export function reportXlsx(r: Report): Promise<Uint8Array> {
  const sheets: Sheet[] = [];
  let section = r.title;
  const used = new Set<string>(),
    name = (s: string) => {
      let n =
        s
          .replace(/[[\]:*?/\\]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 28) || 'Feuille';
      for (let i = 2; used.has(n.toLowerCase()); i++) n = `${n.slice(0, 25)} ${i}`;
      used.add(n.toLowerCase());
      return n;
    };
  const put = (title: string, head: string[], rows: Cell[][], widths?: number[], total = false) =>
    sheets.push({
      name: name(title),
      widths: head.map((h, i) =>
        widths ? Math.max(10, Math.round((widths[i]! / widths.reduce((a, x) => a + x, 0)) * 130)) : Math.max(12, h.length + 4),
      ),
      freeze: 1,
      rows: [
        head.map((h): SheetCell => ({ v: h, s: { bold: true, fill: '0D2A4A', color: 'FFFFFF' } })),
        ...rows.map((x, i) => x.map((v): SheetCell => ({ v, s: total && i === rows.length - 1 ? { bold: true } : undefined }))),
      ],
    });
  for (const b of r.blocks) {
    if (b.t === 'h1' || b.t === 'h2') section = b.text;
    else if (b.t === 'table') put(b.title ?? section, b.head, b.rows, b.widths, b.total);
    else if (b.t === 'facts')
      put(
        `${section}, chiffres`,
        ['Indicateur', 'Valeur', 'Précision'],
        b.items.map((i) => [i.label, i.value, i.hint ?? null]),
        [2, 1, 2],
      );
    else if (b.t === 'bars')
      put(
        b.title ?? section,
        ['Élément', 'Valeur'],
        b.items.map((i) => [i.label, i.value]),
        [3, 1],
      );
    else if (b.t === 'ring')
      put(
        b.title ?? section,
        ['Élément', 'Nombre'],
        b.items.map((i) => [i.label, i.value]),
        [3, 1],
      );
    else if (b.t === 'columns' || b.t === 'lines')
      put(
        b.title ?? section,
        ['Période', ...b.series.map((s) => s.name)],
        b.labels.map((l, i) => [l, ...b.series.map((s) => s.values[i] ?? null)]),
      );
  }
  if (!sheets.length)
    put(
      r.title,
      ['Contenu'],
      r.blocks.flatMap((b) => ('text' in b ? [[b.text]] : [])),
      [1],
    );
  return writeWorkbook(sheets, { title: r.title, author: r.author });
}

/* ---------- CSV ---------- */
const csvCell = (c: Cell): string => {
  const s = c === null ? '' : typeof c === 'number' ? String(c).replace('.', ',') : /^[=+\-@\t]/.test(c) ? `'${c}` : c;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Séparateur point-virgule et marque d'encodage : le fichier s'ouvre tel quel dans un tableur français. Une cellule qui commence comme une formule est neutralisée. */
export const csvOf = (rows: Cell[][]): Uint8Array => new TextEncoder().encode(`\ufeff${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`);
/** Le plus grand tableau du rapport : c'est lui qu'on ouvre en CSV. */
export function reportCsv(r: Report): Uint8Array {
  const tables = r.blocks.filter((b): b is Extract<Block, { t: 'table' }> => b.t === 'table').sort((a, b) => b.rows.length - a.rows.length),
    t = tables[0];
  return csvOf(t ? [t.head, ...t.rows] : [[r.title]]);
}

/* ---------- Présentation ---------- */
const CODE = String.raw`(?:C\d{3}|T\d{2,3}|AFF-\d{4}-\d{3,})`,
  ONLY_CODES = new RegExp(`^${CODE}(?:, ${CODE})*$`),
  LED_BY_CODES = new RegExp(`(^|[;.] )${CODE}(?:, ${CODE})*(?: et \\d+ autres?)?(?:, | : )(\\p{Ll}?)`, 'gu'),
  CITED = new RegExp(` ?\\((?:${CODE}(?:, )?)+\\)|(?:\\. Référence|,) AFF-\\d{4}-\\d{3,}`, 'g');
/** Devant un auditoire, un numéro interne n'apprend rien : « C024, Plan de reprise » devient « Plan de reprise », et « C021, C086 » devient « 2 exigences ». Les documents écrits le gardent, pour remonter au dossier. */
export function uncoded(s: string): string {
  if (ONLY_CODES.test(s)) {
    const n = s.split(', ').length;
    return s[0] === 'C' ? plural(n, 'exigence') : s[0] === 'T' ? plural(n, 'tâche') : plural(n, 'affaire');
  }
  return s.replace(CITED, '').replace(LED_BY_CODES, (_, before: string, first: string) => before + (before === '; ' ? first : first.toUpperCase()));
}
/** Un intitulé abrégé par la lecture (« … de 4 heures et une… ») s'arrête, à l'écran, à son dernier mot plein. Le texte complet reste dans les documents écrits. */
const LOOSE_END =
  /(?:[\s,;:(]+(?:et|ou|de|du|des|d’|la|le|les|l’|un|une|à|au|aux|en|dans|sur|sous|pour|par|avec|sans|que|qui|dont|où|ce|cette|ces|son|sa|ses|leur|leurs|lorsqu[e’](?:une?|il|elle)?|selon|entre|vers|chez|si|ne|se|est|sont|soit|afin|ainsi|chaque|tout|toute|tous|toutes))+$/i;
export const whole = (s: string): string =>
  /…$/.test(s)
    ? s
        .replace(/\s*…$/, '')
        .replace(LOOSE_END, '')
        .replace(/[\s,;:(]+$/, '')
    : s;
/** Les mêmes données en diapositives : un message par diapositive, chiffres, graphiques et tableaux ; les paragraphes restent au rapport. */
export async function reportPptx(r: Report, o: { template: Uint8Array; analysis: TemplateAnalysis }): Promise<Uint8Array> {
  const slides: PlacedSlide[] = [
      {
        section: null,
        title: r.title,
        content: { kind: 'couverture', subtitle: uncoded(r.subtitle ?? r.firm).slice(0, 200), date: formatDay(r.date, 'plein') },
      },
    ],
    cut = (raw: string, n: number) => {
      const t = whole(uncoded(raw));
      return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
    };
  let section = 'Synthèse',
    title = 'Synthèse',
    prose: string[] = [],
    filled = true;
  const add = (t: string, content: SlideContent) => {
      slides.push({ section, title: cut(t, 60), content });
      filled = true;
    },
    flush = () => {
      if (!filled && prose.length) add(title, { kind: 'points', items: prose.slice(0, 8).map((x) => ({ text: cut(x.replace(/\*\*/g, ''), 400) })) });
      prose = [];
    };
  for (const b of r.blocks) {
    if (b.t === 'h1' || b.t === 'h2' || b.t === 'h3') {
      flush();
      if (b.t === 'h1') section = cut(b.text, 60);
      title = b.text;
      filled = false;
    } else if (b.t === 'p') prose.push(b.text);
    else if (b.t === 'list') add(title, { kind: 'points', items: b.items.slice(0, 24).map((x) => ({ text: cut(x.replace(/\*\*/g, ''), 400) })) });
    else if (b.t === 'facts')
      for (let i = 0; i < b.items.length; i += 6)
        add(title, {
          kind: 'chiffres',
          items: b.items.slice(i, i + 6).map((x) => ({ value: cut(x.value, 24), label: cut([x.label, x.hint].filter(Boolean).join(', '), 160) })),
        });
    else if (b.t === 'table' && (b.pick?.rows ?? b.rows).length) {
      const keep = (b.slide ?? b.head.map((_, i) => i)).slice(0, 6);
      add(b.pick?.title ?? b.title ?? title, {
        kind: 'tableau',
        columns: keep.map((i) => cut(b.head[i]!, 60)),
        rows: (b.pick?.rows ?? b.rows).slice(0, 60).map((x) => keep.map((i) => cut(show(x[i] ?? null, b.formats?.[i]), 400))),
        total: b.total,
      });
    } else if ((b.t === 'bars' || b.t === 'ring') && b.items.length) {
      const items = b.items.slice(0, 24) as { label: string; value: number; text?: string; group?: string }[],
        groups = [...new Set(items.map((i) => i.group ?? b.title ?? title))].slice(0, 3);
      add(b.title ?? title, {
        kind: 'graphique',
        form: 'barres',
        labels: items.map((i) => cut(i.label, 80)),
        series: groups.map((g) => ({ name: cut(g, 60), values: items.map((i) => ((i.group ?? b.title ?? title) === g ? i.value : null)) })),
        ...(items.some((i) => i.text) ? { texts: items.map((i) => cut(i.text ?? num(i.value), 24)) } : {}),
      });
    } else if ((b.t === 'columns' || b.t === 'lines') && b.labels.length)
      add(b.title ?? title, {
        kind: 'graphique',
        form: 'colonnes',
        labels: b.labels.slice(-24),
        series: b.series.slice(0, 3).map((x) => ({ name: cut(x.name, 60), values: x.values.slice(-24) })),
        unit: b.unit,
      });
    else if (b.t === 'steps' && b.items.length > 1 && b.items.length <= 4)
      add(title, {
        kind: 'colonnes',
        columns: b.items.map((x) => ({
          title: cut(x.title, 80),
          items: x.text
            .split(', ')
            .slice(0, 12)
            .map((y) => cut(y, 260)),
        })),
      });
    else if (b.t === 'steps' && b.items.length > 4)
      add(title, { kind: 'etapes', steps: b.items.slice(0, 8).map((x) => ({ title: cut(x.title, 80), items: [cut(x.text, 200)] })) });
  }
  flush();
  if (new Set(slides.map((x) => x.section).filter(Boolean)).size > 2)
    slides.splice(1, 0, { section: null, title: 'Sommaire', content: { kind: 'sommaire' } });
  return writeDeck({
    template: o.template,
    analysis: o.analysis,
    scenes: compose(slides, o.analysis.frame, {}),
    images: {},
    meta: { title: r.title, author: r.author, footer: [r.firm, r.confidentiality].filter(Boolean).join(', ') },
  });
}
