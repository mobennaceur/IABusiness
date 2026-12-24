/** Écriture de fichiers PDF : texte en police incorporée, donc copiable et identique partout, tracés, images, liens, signets. Sans dépendance, dans un navigateur comme sur un serveur. */

export type Weight = 'regular' | 'medium' | 'bold';
export type Fonts = Record<Weight, Uint8Array>;
export const FONT_FILES: Record<Weight, string> = {
  regular: 'polices/Roboto-Regular.ttf',
  medium: 'polices/Roboto-Medium.ttf',
  bold: 'polices/Roboto-Bold.ttf',
};
export const loadFonts = async (asset: (name: string) => Promise<Uint8Array>): Promise<Fonts> => {
  const [regular, medium, bold] = await Promise.all((['regular', 'medium', 'bold'] as const).map((w) => asset(FONT_FILES[w])));
  return { regular: regular!, medium: medium!, bold: bold! };
};

import { facturxXmp, SRGB } from './facturx.ts';

/** Lecture d'une police TrueType : correspondance caractère → dessin, chasses, dimensions. */
class Face {
  readonly glyphs = new Map<number, number>();
  readonly used = new Map<number, number>();
  readonly upm: number;
  readonly ascent: number;
  readonly descent: number;
  readonly box: number[];
  readonly capHeight: number;
  private readonly advances: number[] = [];
  constructor(
    readonly bytes: Uint8Array,
    readonly name: string,
  ) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      tables = new Map<string, number>();
    for (let i = 0, n = v.getUint16(4); i < n; i++) {
      const p = 12 + i * 16;
      tables.set(String.fromCharCode(...bytes.subarray(p, p + 4)), v.getUint32(p + 8));
    }
    const at = (t: string) => {
      const p = tables.get(t);
      if (p === undefined) throw new Error(`Police incomplète : table ${t}`);
      return p;
    };
    const head = at('head'),
      hhea = at('hhea'),
      hmtx = at('hmtx'),
      cmap = at('cmap'),
      os2 = at('OS/2'),
      count = v.getUint16(at('maxp') + 4),
      long = v.getUint16(hhea + 34);
    this.upm = v.getUint16(head + 18);
    this.box = [36, 38, 40, 42].map((o) => v.getInt16(head + o));
    this.ascent = v.getInt16(hhea + 4);
    this.descent = v.getInt16(hhea + 6);
    this.capHeight = v.getInt16(os2 + 88);
    for (let g = 0; g < count; g++) this.advances.push(v.getUint16(hmtx + Math.min(g, long - 1) * 4));
    for (let i = 0, n = v.getUint16(cmap + 2); i < n; i++) {
      const s = cmap + v.getUint32(cmap + 8 + i * 8);
      if (v.getUint16(s) !== 4) continue;
      const seg = v.getUint16(s + 6) / 2;
      for (let k = 0; k < seg; k++) {
        const end = v.getUint16(s + 14 + k * 2),
          start = v.getUint16(s + 16 + seg * 2 + k * 2),
          delta = v.getInt16(s + 16 + seg * 4 + k * 2),
          ro = s + 16 + seg * 6 + k * 2,
          offset = v.getUint16(ro);
        for (let c = start; c <= end && c < 0xffff; c++) {
          let g = offset ? v.getUint16(ro + offset + (c - start) * 2) : c;
          if (g) g = (g + delta) & 0xffff;
          if (g) this.glyphs.set(c, g);
        }
      }
      break;
    }
  }
  /** Dessin d'un caractère. Une lettre absente de la police est rendue sans son accent plutôt que par un carré vide. */
  glyph(cp: number): number {
    return (
      this.glyphs.get(cp) ??
      this.glyphs.get(cp === 0x202f || cp === 0x2009 ? 0xa0 : cp === 0x2011 ? 0x2d : String.fromCodePoint(cp).normalize('NFD').codePointAt(0)!) ??
      0
    );
  }
  advance(g: number): number {
    return this.advances[g] ?? 0;
  }
  width(s: string, size: number): number {
    let w = 0;
    for (const ch of s) w += this.advance(this.glyph(ch.codePointAt(0)!));
    return (w / this.upm) * size;
  }
  encode(s: string): string {
    let out = '';
    for (const ch of s) {
      const cp = ch.codePointAt(0)!,
        g = this.glyph(cp);
      this.used.set(g, cp);
      out += g.toString(16).padStart(4, '0');
    }
    return out;
  }
}

const F = (n: number) => (Math.round(n * 1000) / 1000).toString();
const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const utf16 = (s: string) =>
  `<feff${[...s]
    .map((c) => {
      const p = c.codePointAt(0)!;
      return p > 0xffff ? '' : p.toString(16).padStart(4, '0');
    })
    .join('')}>`;
const rgb = (hex: string) => [1, 3, 5].map((i) => F(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
const pump = async (bytes: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as BlobPart]).stream().pipeThrough(t as unknown as ReadableWritablePair<Uint8Array, Uint8Array>),
    ).arrayBuffer(),
  );

export interface Picture {
  width: number;
  height: number;
  rgb?: Uint8Array;
  alpha?: Uint8Array;
  jpeg?: Uint8Array;
  gray?: boolean;
}
/** Lit une image JPEG ou PNG. Un PNG entrelacé ou à palette de plus de 8 bits est refusé : le document sort alors sans l'image. */
export async function readPicture(bytes: Uint8Array): Promise<Picture | null> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let p = 2; p < bytes.length - 9;) {
      const m = bytes[p + 1]!,
        n = v.getUint16(p + 2);
      if (m >= 0xc0 && m <= 0xc3) return { height: v.getUint16(p + 5), width: v.getUint16(p + 7), gray: bytes[p + 9] === 1, jpeg: bytes };
      p += 2 + n;
    }
    return null;
  }
  if (v.getUint32(0) !== 0x89504e47) return null;
  const width = v.getUint32(16),
    height = v.getUint32(20),
    depth = bytes[24],
    type = bytes[25]!,
    channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (depth !== 8 || bytes[28] || !channels) return null;
  const parts: Uint8Array[] = [];
  let palette = new Uint8Array(),
    clear = new Uint8Array();
  for (let p = 8; p < bytes.length;) {
    const n = v.getUint32(p),
      t = String.fromCharCode(...bytes.subarray(p + 4, p + 8)),
      d = bytes.subarray(p + 8, p + 8 + n);
    if (t === 'IDAT') parts.push(d);
    if (t === 'PLTE') palette = Uint8Array.from(d);
    if (t === 'tRNS') clear = Uint8Array.from(d);
    p += 12 + n;
  }
  const packed = new Uint8Array(parts.reduce((a, x) => a + x.length, 0));
  parts.reduce((o, x) => {
    packed.set(x, o);
    return o + x.length;
  }, 0);
  const raw = await pump(packed, new DecompressionStream('deflate')),
    line = width * channels,
    px = new Uint8Array(line * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (line + 1)]!;
    for (let x = 0; x < line; x++) {
      const a = x >= channels ? px[y * line + x - channels]! : 0,
        b = y ? px[(y - 1) * line + x]! : 0,
        c = x >= channels && y ? px[(y - 1) * line + x - channels]! : 0,
        p = a + b - c,
        pa = Math.abs(p - a),
        pb = Math.abs(p - b),
        pc = Math.abs(p - c);
      px[y * line + x] = raw[y * (line + 1) + 1 + x]! + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]!;
    }
  }
  const out = new Uint8Array(width * height * 3),
    alpha = type === 4 || type === 6 || clear.length ? new Uint8Array(width * height).fill(255) : undefined;
  for (let i = 0; i < width * height; i++) {
    const s = i * channels,
      q = px[s]!;
    if (type === 3) {
      out.set(palette.subarray(q * 3, q * 3 + 3), i * 3);
      if (alpha) alpha[i] = clear[q] ?? 255;
    } else if (channels < 3) {
      out.fill(q, i * 3, i * 3 + 3);
      if (type === 4) alpha![i] = px[s + 1]!;
    } else {
      out.set(px.subarray(s, s + 3), i * 3);
      if (type === 6) alpha![i] = px[s + 3]!;
    }
  }
  return { width, height, rgb: out, alpha };
}

export interface TextStyle {
  size?: number;
  weight?: Weight;
  color?: string;
  align?: 'left' | 'right' | 'center';
  /** Largeur au-delà de laquelle le texte est raccourci. */ max?: number;
}
export interface Box {
  fill?: string;
  stroke?: string;
  width?: number;
  radius?: number;
  dash?: number[];
}
export const A4 = { width: 595.28, height: 841.89 };
/** Document en cours d'écriture. L'origine est en haut à gauche, l'unité est le point. */
export class Pdf {
  private readonly faces: Record<Weight, Face>;
  private readonly pages: { ops: string[]; width: number; height: number; links: string[]; pictures: Set<number> }[] = [];
  private readonly pictures: Picture[] = [];
  private readonly marks: { title: string; page: number; y: number; level: number }[] = [];
  private page = -1;
  constructor(
    fonts: Fonts,
    private readonly meta: { title: string; author: string; subject?: string; lang?: string },
  ) {
    this.faces = {
      regular: new Face(fonts.regular, 'ADJUGA+Roboto-Regular'),
      medium: new Face(fonts.medium, 'ADJUGB+Roboto-Medium'),
      bold: new Face(fonts.bold, 'ADJUGC+Roboto-Bold'),
    };
  }
  get count(): number {
    return this.pages.length;
  }
  get size(): { width: number; height: number } {
    return this.pages[this.page]!;
  }
  addPage(size = A4): void {
    this.pages.push({ ops: [], ...size, links: [], pictures: new Set() });
    this.page = this.pages.length - 1;
  }
  /** Revient sur une page déjà composée : pied de page « 3 sur 12 », connu à la fin seulement. */
  turnTo(i: number): void {
    this.page = i;
  }
  private get p() {
    return this.pages[this.page]!;
  }
  private y(top: number): number {
    return this.p.height - top;
  }
  width(s: string, size = 10, weight: Weight = 'regular'): number {
    return this.faces[weight].width(s, size);
  }
  /** Découpe un texte en lignes qui tiennent dans une largeur. Un mot trop long est coupé, jamais laissé déborder. */
  wrap(s: string, max: number, size = 10, weight: Weight = 'regular'): string[] {
    const out: string[] = [];
    for (const paragraph of s.split('\n')) {
      let line = '';
      for (const w of paragraph.split(/ +/)) {
        const next = line ? `${line} ${w}` : w;
        if (this.width(next, size, weight) <= max) {
          line = next;
          continue;
        }
        if (line) out.push(line);
        line = w;
        while (this.width(line, size, weight) > max && line.length > 1) {
          let n = line.length - 1;
          while (n > 1 && this.width(line.slice(0, n), size, weight) > max) n--;
          out.push(line.slice(0, n));
          line = line.slice(n);
        }
      }
      out.push(line);
    }
    return out;
  }
  /** Écrit une ligne ; `top` est la ligne de base. */
  text(x: number, top: number, s: string, o: TextStyle = {}): void {
    const { size = 10, weight = 'regular', color = '#1c1b2b', align = 'left', max } = o,
      f = this.faces[weight];
    let t = s.replace(/[\t\r\n]+/g, ' ');
    if (max !== undefined && f.width(t, size) > max) {
      while (t.length > 1 && f.width(`${t}…`, size) > max) t = t.slice(0, -1);
      t = `${t.trimEnd()}…`;
    }
    if (!t) return;
    const w = f.width(t, size),
      left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    this.p.ops.push(
      `BT ${rgb(color)} rg /${{ regular: 'R', medium: 'M', bold: 'B' }[weight]} ${F(size)} Tf 1 0 0 1 ${F(left)} ${F(this.y(top))} Tm <${f.encode(t)}> Tj ET`,
    );
  }
  private paint(path: string, o: Box): void {
    if (!o.fill && !o.stroke) return;
    this.p.ops.push(
      `q ${o.fill ? `${rgb(o.fill)} rg ` : ''}${o.stroke ? `${rgb(o.stroke)} RG ${F(o.width ?? 0.75)} w ` : ''}${o.dash ? `[${o.dash.map(F).join(' ')}] 0 d ` : ''}${path} ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`,
    );
  }
  rect(x: number, top: number, w: number, h: number, o: Box): void {
    const r = Math.min(o.radius ?? 0, w / 2, h / 2),
      y = this.y(top + h),
      k = r * 0.5523;
    if (w <= 0 || h <= 0) return;
    this.paint(
      r
        ? `${F(x + r)} ${F(y)} m ${F(x + w - r)} ${F(y)} l ${F(x + w - r + k)} ${F(y)} ${F(x + w)} ${F(y + r - k)} ${F(x + w)} ${F(y + r)} c ${F(x + w)} ${F(y + h - r)} l ${F(x + w)} ${F(y + h - r + k)} ${F(x + w - r + k)} ${F(y + h)} ${F(x + w - r)} ${F(y + h)} c ${F(x + r)} ${F(y + h)} l ${F(x + r - k)} ${F(y + h)} ${F(x)} ${F(y + h - r + k)} ${F(x)} ${F(y + h - r)} c ${F(x)} ${F(y + r)} l ${F(x)} ${F(y + r - k)} ${F(x + r - k)} ${F(y)} ${F(x + r)} ${F(y)} c h`
        : `${F(x)} ${F(y)} ${F(w)} ${F(h)} re`,
      o,
    );
  }
  /** Ligne brisée, ou surface fermée quand un remplissage est demandé. */
  path(points: [number, number][], o: Box): void {
    if (points.length > 1) this.paint(`${points.map(([x, t], i) => `${F(x)} ${F(this.y(t))} ${i ? 'l' : 'm'}`).join(' ')}${o.fill ? ' h' : ''}`, o);
  }
  line(x1: number, t1: number, x2: number, t2: number, color = '#d3dbe8', width = 0.75): void {
    this.path(
      [
        [x1, t1],
        [x2, t2],
      ],
      { stroke: color, width },
    );
  }
  circle(x: number, top: number, r: number, o: Box): void {
    this.rect(x - r, top - r, r * 2, r * 2, { ...o, radius: r });
  }
  /** Portion d'anneau, en fraction de tour depuis midi. */
  ring(x: number, top: number, outer: number, inner: number, from: number, to: number, color: string): void {
    const steps = Math.max(2, Math.ceil((to - from) * 72)),
      at = (r: number, i: number): [number, number] => {
        const a = (from + ((to - from) * i) / steps) * Math.PI * 2;
        return [x + r * Math.sin(a), top - r * Math.cos(a)];
      };
    if (to > from)
      this.path(
        [...Array.from({ length: steps + 1 }, (_, i) => at(outer, i)), ...Array.from({ length: steps + 1 }, (_, i) => at(inner, steps - i))],
        { fill: color },
      );
  }
  picture(p: Picture, x: number, top: number, w: number, h: number): void {
    let i = this.pictures.indexOf(p);
    if (i < 0) i = this.pictures.push(p) - 1;
    this.p.pictures.add(i);
    this.p.ops.push(`q ${F(w)} 0 0 ${F(h)} ${F(x)} ${F(this.y(top + h))} cm /I${i} Do Q`);
  }
  link(x: number, top: number, w: number, h: number, url: string): void {
    if (/^https?:\/\/|^mailto:/.test(url))
      this.p.links.push(
        `<< /Type /Annot /Subtype /Link /Rect [${F(x)} ${F(this.y(top + h))} ${F(x + w)} ${F(this.y(top))}] /Border [0 0 0] /A << /S /URI /URI (${encodeURI(decodeURI(url)).replace(/[()\\]/g, '\\$&')}) >> >>`,
      );
  }
  /** Signet du volet de navigation. */
  mark(title: string, top: number, level = 0): void {
    this.marks.push({ title, page: this.page, y: this.y(top), level });
  }

  /** « invoice » joint une facture structurée et fait du fichier un PDF/A-3, lisible par une personne et par une machine. */
  async save(o: { invoice?: string } = {}): Promise<Uint8Array> {
    const chunks: Uint8Array[] = [],
      offsets: number[] = [];
    let length = 0;
    const push = (b: Uint8Array | string) => {
      const x = typeof b === 'string' ? latin(b) : b;
      chunks.push(x);
      length += x.length;
    };
    let next = 1;
    const alloc = () => next++;
    const put = (id: number, dict: string) => {
      offsets[id] = length;
      push(`${id} 0 obj\n${dict}\nendobj\n`);
    };
    const stream = async (id: number, dict: string, data: Uint8Array, raw = false) => {
      const z = raw ? data : await pump(data, new CompressionStream('deflate'));
      offsets[id] = length;
      push(`${id} 0 obj\n<< ${dict} ${raw ? '' : '/Filter /FlateDecode '}/Length ${z.length} >>\nstream\n`);
      push(z);
      push('\nendstream\nendobj\n');
    };
    push('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n');
    const catalog = alloc(),
      tree = alloc(),
      info = alloc(),
      pageIds = this.pages.map(() => alloc()),
      fonts: string[] = [],
      pictures: number[] = [];
    for (const [key, weight] of [
      ['R', 'regular'],
      ['M', 'medium'],
      ['B', 'bold'],
    ] as const) {
      const f = this.faces[weight];
      if (!f.used.size) continue;
      const font = alloc(),
        cid = alloc(),
        desc = alloc(),
        bin = alloc(),
        uni = alloc(),
        k = 1000 / f.upm,
        used = [...f.used].sort((a, b) => a[0] - b[0]);
      put(font, `<< /Type /Font /Subtype /Type0 /BaseFont /${f.name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${uni} 0 R >>`);
      put(
        cid,
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${f.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /CIDToGIDMap /Identity /DW 500 /W [${used.map(([g]) => `${g} [${F(f.advance(g) * k)}]`).join(' ')}] >>`,
      );
      put(
        desc,
        `<< /Type /FontDescriptor /FontName /${f.name} /Flags 32 /FontBBox [${f.box.map((x) => F(x * k)).join(' ')}] /ItalicAngle 0 /Ascent ${F(f.ascent * k)} /Descent ${F(f.descent * k)} /CapHeight ${F(f.capHeight * k)} /StemV ${weight === 'regular' ? 80 : 120} /FontFile2 ${bin} 0 R >>`,
      );
      await stream(bin, `/Length1 ${f.bytes.length}`, f.bytes);
      const blocks: string[] = [];
      for (let i = 0; i < used.length; i += 100) {
        const b = used.slice(i, i + 100);
        blocks.push(
          `${b.length} beginbfchar\n${b.map(([g, cp]) => `<${g.toString(16).padStart(4, '0')}> <${cp.toString(16).padStart(4, '0')}>`).join('\n')}\nendbfchar`,
        );
      }
      await stream(
        uni,
        '',
        latin(
          `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n${blocks.join('\n')}\nendcmap CMapName currentdict /CMap defineresource pop end end`,
        ),
      );
      fonts.push(`/${key} ${font} 0 R`);
    }
    for (const p of this.pictures) {
      const id = alloc(),
        base = `/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /BitsPerComponent 8`;
      if (p.jpeg) await stream(id, `${base} /ColorSpace /${p.gray ? 'DeviceGray' : 'DeviceRGB'} /Filter /DCTDecode`, p.jpeg, true);
      else {
        const mask = p.alpha ? alloc() : 0;
        if (mask) await stream(mask, `${base} /ColorSpace /DeviceGray`, p.alpha!);
        await stream(id, `${base} /ColorSpace /DeviceRGB${mask ? ` /SMask ${mask} 0 R` : ''}`, p.rgb!);
      }
      pictures.push(id);
    }
    for (const [i, p] of this.pages.entries()) {
      const body = alloc(),
        links = p.links.map((l) => {
          const id = alloc();
          put(id, l);
          return id;
        });
      await stream(body, '', latin(p.ops.join('\n')));
      put(
        pageIds[i]!,
        `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${F(p.width)} ${F(p.height)}] /Contents ${body} 0 R /Resources << /Font << ${fonts.join(' ')} >> ${p.pictures.size ? `/XObject << ${[...p.pictures].map((x) => `/I${x} ${pictures[x]} 0 R`).join(' ')} >> ` : ''}>>${links.length ? ` /Annots [${links.map((x) => `${x} 0 R`).join(' ')}]` : ''} >>`,
      );
    }
    put(tree, `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((x) => `${x} 0 R`).join(' ')}] >>`);
    let outline = 0;
    if (this.marks.length) {
      // Deux niveaux suffisent : les parties, et leurs sections.
      const tops = this.marks.map((m, i) => ({ m, i, id: alloc(), kids: [] as number[] }));
      outline = alloc();
      const roots: number[] = [];
      for (const t of tops)
        if (t.m.level && roots.length) tops[roots.at(-1)!]!.kids.push(t.i);
        else roots.push(t.i);
      const write = (list: number[], parent: number) =>
        list.forEach((x, k) => {
          const t = tops[x]!;
          put(
            t.id,
            `<< /Title ${utf16(t.m.title)} /Parent ${parent} 0 R /Dest [${pageIds[t.m.page]} 0 R /XYZ 0 ${F(t.m.y)} null]${k ? ` /Prev ${tops[list[k - 1]!]!.id} 0 R` : ''}${k < list.length - 1 ? ` /Next ${tops[list[k + 1]!]!.id} 0 R` : ''}${t.kids.length ? ` /First ${tops[t.kids[0]!]!.id} 0 R /Last ${tops[t.kids.at(-1)!]!.id} 0 R /Count -${t.kids.length}` : ''} >>`,
          );
          write(t.kids, t.id);
        });
      write(roots, outline);
      put(outline, `<< /Type /Outlines /First ${tops[roots[0]!]!.id} 0 R /Last ${tops[roots.at(-1)!]!.id} 0 R /Count ${roots.length} >>`);
    }
    const at = `${new Date().toISOString().slice(0, 19)}Z`,
      now = at.replace(/[-:TZ]/g, '');
    let extra = '';
    if (o.invoice) {
      const xml = new TextEncoder().encode(o.invoice),
        file = alloc(),
        spec = alloc(),
        icc = alloc(),
        xmp = alloc();
      await stream(file, `/Type /EmbeddedFile /Subtype /text#2Fxml /Params << /ModDate (D:${now}Z) /Size ${xml.length} >>`, xml);
      put(
        spec,
        `<< /Type /Filespec /F (factur-x.xml) /UF ${utf16('factur-x.xml')} /AFRelationship /Alternative /Desc ${utf16('Facture structurée Factur-X')} /EF << /F ${file} 0 R /UF ${file} 0 R >> >>`,
      );
      await stream(
        icc,
        '/N 3',
        Uint8Array.from(atob(SRGB), (c) => c.charCodeAt(0)),
      );
      await stream(
        xmp,
        '/Type /Metadata /Subtype /XML',
        new TextEncoder().encode(facturxXmp({ title: this.meta.title, author: this.meta.author, subject: this.meta.subject, at, creator: 'Adjugo' })),
        true,
      );
      extra = ` /AF [${spec} 0 R] /Names << /EmbeddedFiles << /Names [(factur-x.xml) ${spec} 0 R] >> >> /Metadata ${xmp} 0 R /OutputIntents [<< /Type /OutputIntent /S /GTS_PDFA1 /OutputConditionIdentifier (sRGB) /Info (sRGB IEC61966-2.1) /DestOutputProfile ${icc} 0 R >>]`;
    }
    put(
      info,
      `<< /Title ${utf16(this.meta.title)} /Author ${utf16(this.meta.author)} ${this.meta.subject ? `/Subject ${utf16(this.meta.subject)} ` : ''}/Creator ${utf16('Adjugo')} /Producer ${utf16('Adjugo')} /CreationDate (D:${now}Z) >>`,
    );
    put(
      catalog,
      `<< /Type /Catalog /Pages ${tree} 0 R /Lang (${this.meta.lang ?? 'fr-FR'}) /ViewerPreferences << /DisplayDocTitle true >>${outline ? ` /Outlines ${outline} 0 R` : ''}${extra} >>`,
    );
    const start = length,
      mark = [...new Uint8Array(await crypto.subtle.digest('SHA-256', latin(`${this.meta.title}${now}${length}`)))]
        .slice(0, 16)
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('');
    push(
      `xref\n0 ${next}\n0000000000 65535 f \n${Array.from({ length: next - 1 }, (_, i) => `${String(offsets[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${next} /Root ${catalog} 0 R /Info ${info} 0 R /ID [<${mark}> <${mark}>] >>\nstartxref\n${start}\n%%EOF\n`,
    );
    const out = new Uint8Array(length);
    chunks.reduce((o, c) => {
      out.set(c, o);
      return o + c.length;
    }, 0);
    return out;
  }
}
