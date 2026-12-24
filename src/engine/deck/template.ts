/** Lecture d'un modèle PowerPoint : thème, dispositions, zones de texte, décor. Sert à la génération et à l'aperçu. */
import { toBase64 } from '@shared/bytes.ts';
import type JSZip from 'jszip';
import { all, attr, dig, kid, kids, openZip, readPart, readRels, readXml, type XEl } from '../documents/ooxml.ts';
import { normalize } from '../text.ts';
import type { Frame } from './layout.ts';
import type { LayoutRole, Palette, SchemeColor } from './model.ts';

const PT = 12700;
export interface Zone {
  type: string;
  idx: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface TitleStyle {
  size: number;
  bold: boolean;
  color: string;
  align: 'l' | 'ctr' | 'r';
  anchor: 't' | 'ctr' | 'b';
  font: string;
}
export type Decor =
  | { t: 'image'; x: number; y: number; w: number; h: number; part: string }
  | { t: 'path'; x: number; y: number; w: number; h: number; d: string; vw: number; vh: number; fill: string }
  | { t: 'rect' | 'ellipse'; x: number; y: number; w: number; h: number; fill: string };
export interface LayoutInfo {
  path: string;
  name: string;
  type: string | null;
  zones: Zone[];
  background: { color?: string; image?: string };
  decor: Decor[];
  title: TitleStyle | null;
  subtitle: TitleStyle | null;
}
export interface TemplateAnalysis {
  width: number;
  height: number;
  themeName: string;
  colors: Record<string, string>;
  fonts: { major: string; minor: string };
  layouts: LayoutInfo[];
  roles: Record<LayoutRole, string>;
  frame: Frame;
  palette: Palette;
  slides: number;
  warnings: string[];
}

export function shade(hex: string, tint: number): string {
  let [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  let h = 0,
    l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  l = Math.min(1, l * (1 - tint) + tint);
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs((h % 2) - 1)),
    m = l - c / 2;
  [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return [r, g, b]
    .map((v) =>
      Math.round((v + m) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase();
}

function colorOf(fill: XEl | undefined, colors: Record<string, string>): string | undefined {
  const srgb = kid(fill, 'a:srgbClr'),
    scheme = kid(fill, 'a:schemeClr'),
    sys = kid(fill, 'a:sysClr'),
    base = attr(srgb, 'val') ?? (scheme ? colors[attr(scheme, 'val')!] : undefined) ?? attr(sys, 'lastClr') ?? undefined,
    node = srgb ?? scheme;
  if (!base || !node) return base;
  const mod = attr(kid(node, 'a:lumMod'), 'val'),
    off = attr(kid(node, 'a:lumOff'), 'val');
  if (off) return shade(base, +off / 100000);
  if (mod)
    return [0, 2, 4]
      .map((i) =>
        Math.round(parseInt(base.slice(i, i + 2), 16) * (+mod / 100000))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase();
  return base;
}
interface Frame4 {
  x: number;
  y: number;
  w: number;
  h: number;
}
const xfrm = (sp: XEl | undefined): Frame4 | null => {
  const x = dig(sp, 'a:xfrm') ?? kid(sp, 'p:xfrm'),
    off = kid(x, 'a:off'),
    ext = kid(x, 'a:ext');
  return off && ext ? { x: +attr(off, 'x')! / PT, y: +attr(off, 'y')! / PT, w: +attr(ext, 'cx')! / PT, h: +attr(ext, 'cy')! / PT } : null;
};

export async function analyzeTemplate(bytes: Uint8Array): Promise<TemplateAnalysis> {
  const zip = await openZip(bytes),
    pres = await readXml(zip, 'ppt/presentation.xml');
  if (!pres) throw new Error('Ce fichier n’est pas une présentation PowerPoint (.pptx).');
  const rels = await readRels(zip, 'ppt/presentation.xml'),
    size = all(pres, 'p:sldSz')[0],
    width = +(attr(size, 'cx') ?? 12192000) / PT,
    height = +(attr(size, 'cy') ?? 6858000) / PT,
    warnings: string[] = [],
    layouts: LayoutInfo[] = [];
  let colors: Record<string, string> = {},
    fonts = { major: 'Open Sans', minor: 'Open Sans' },
    themeName = '';
  for (const mid of all(pres, 'p:sldMasterId')) {
    const mpath = rels.get(attr(mid, 'r:id')!)!.target,
      master = await readXml(zip, mpath),
      mrels = await readRels(zip, mpath),
      theme = await readXml(zip, [...mrels.values()].find((r) => r.type === 'theme')?.target ?? '');
    const palette: Record<string, string> = {};
    for (const c of kids(all(theme, 'a:clrScheme')[0]))
      palette[c.nodeName.slice(2)] = attr(kid(c, 'a:srgbClr'), 'val') ?? attr(kid(c, 'a:sysClr'), 'lastClr') ?? '000000';
    const map = all(master, 'p:clrMap')[0],
      mine: Record<string, string> = { ...palette };
    for (const k of ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'])
      mine[k] = palette[attr(map, k) ?? k] ?? palette[{ bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }[k] ?? k] ?? '000000';
    const font = (n: string) => attr(dig(all(theme, 'a:fontScheme')[0], n, 'a:latin'), 'typeface') || 'Calibri';
    if (!layouts.length) {
      colors = mine;
      fonts = { major: font('a:majorFont'), minor: font('a:minorFont') };
      themeName = attr(theme?.documentElement ?? undefined, 'name') ?? '';
    }
    const mTree = dig(master?.documentElement, 'p:cSld', 'p:spTree'),
      mZones = new Map<string, Frame4>();
    for (const sp of kids(mTree, 'p:sp')) {
      const ph = dig(sp, 'p:nvSpPr', 'p:nvPr', 'p:ph'),
        f = xfrm(kid(sp, 'p:spPr'));
      if (ph && f) mZones.set(attr(ph, 'type') ?? 'body', f);
    }
    const styles = all(master, 'p:txStyles')[0],
      base = (n: string): TitleStyle => {
        const l = dig(styles, n, 'a:lvl1pPr'),
          r = kid(l, 'a:defRPr');
        return {
          size: +(attr(r, 'sz') ?? 2800) / 100,
          bold: attr(r, 'b') === '1',
          color: colorOf(kid(r, 'a:solidFill'), mine) ?? mine.tx1!,
          align: (attr(l, 'algn') as 'l') ?? 'l',
          anchor: 'ctr',
          font: n === 'p:titleStyle' ? font('a:majorFont') : font('a:minorFont'),
        };
      };
    const mBack = await background(zip, master!.documentElement!, mrels, mine),
      mDecor = await decor(mTree, mrels, mine);
    for (const lid of all(master, 'p:sldLayoutId')) {
      const path = mrels.get(attr(lid, 'r:id')!)?.target,
        doc = path ? await readXml(zip, path) : null;
      if (!path || !doc) continue;
      const lrels = await readRels(zip, path),
        tree = dig(doc.documentElement, 'p:cSld', 'p:spTree'),
        zones: Zone[] = [];
      let title: TitleStyle | null = null,
        subtitle: TitleStyle | null = null;
      for (const sp of kids(tree, 'p:sp').concat(kids(tree, 'p:pic'))) {
        const ph = dig(sp, sp.nodeName === 'p:pic' ? 'p:nvPicPr' : 'p:nvSpPr', 'p:nvPr', 'p:ph');
        if (!ph) continue;
        const type = attr(ph, 'type') ?? 'body',
          kind = type === 'ctrTitle' ? 'title' : type === 'subTitle' ? 'body' : type,
          f = xfrm(kid(sp, 'p:spPr')) ?? mZones.get(type) ?? mZones.get(kind);
        if (f) zones.push({ type, idx: attr(ph, 'idx'), ...f });
        if (kind === 'title' || type === 'subTitle' || (type === 'body' && !subtitle)) {
          const s = base(kind === 'title' ? 'p:titleStyle' : 'p:bodyStyle'),
            l = dig(sp, 'p:txBody', 'a:lstStyle', 'a:lvl1pPr'),
            r = kid(l, 'a:defRPr'),
            body = dig(sp, 'p:txBody', 'a:bodyPr');
          const style: TitleStyle = {
            ...s,
            size: attr(r, 'sz') ? +attr(r, 'sz')! / 100 : s.size,
            bold: attr(r, 'b') ? attr(r, 'b') === '1' : s.bold,
            color: colorOf(kid(r, 'a:solidFill'), mine) ?? s.color,
            align: (attr(l, 'algn') as 'l') ?? s.align,
            anchor: (attr(body, 'anchor') as 't') ?? (kind === 'title' ? s.anchor : 't'),
          };
          if (kind === 'title') title = style;
          else subtitle = style;
        }
      }
      const own = await background(zip, doc.documentElement!, lrels, mine);
      layouts.push({
        path,
        name: attr(dig(doc.documentElement, 'p:cSld'), 'name') ?? path,
        type: attr(doc.documentElement ?? undefined, 'type'),
        zones,
        background: own.color || own.image ? own : mBack,
        decor: [...(attr(doc.documentElement ?? undefined, 'showMasterSp') === '0' ? [] : mDecor), ...(await decor(tree, lrels, mine))],
        title,
        subtitle,
      });
    }
  }
  if (!layouts.length) throw new Error('Ce modèle ne contient aucune disposition exploitable.');
  const roles = guessRoles(layouts, width, height),
    content = layouts.find((l) => l.path === roles.contenu)!;
  if (!layouts.find((l) => l.path === roles.contenu)?.zones.some((z) => z.type === 'title'))
    warnings.push('La disposition de contenu n’a pas de zone de titre : le titre sera posé en zone de texte.');
  return {
    width,
    height,
    themeName,
    colors,
    fonts,
    layouts,
    roles,
    ...working(content, width, height, colors, fonts.minor),
    slides: all(pres, 'p:sldId').length,
    warnings,
  };
}

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const luminance = (hex: string): number => {
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};
const hsl = (hex: string) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number],
    max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min,
    l = (max + min) / 2;
  return {
    h: !d ? 0 : 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4),
    s: !d ? 0 : d / (1 - Math.abs(2 * l - 1)),
    l,
  };
};
const hueGap = (a: string, b: string) => {
  const d = Math.abs(hsl(a).h - hsl(b).h);
  return Math.min(d, 360 - d);
};

/** Fond réel de la zone de contenu : une grande forme posée sur le fond l'emporte sur la couleur du fond. */
export function paperOf(l: LayoutInfo, width: number, height: number, colors: Record<string, string>): string {
  const cover = l.decor.filter((d) => d.t !== 'image' && d.w > width * 0.7 && d.h > height * 0.6).at(-1);
  return (
    (cover && 'fill' in cover ? cover.fill : l.background.color) ?? (l.title && luminance(l.title.color) > 0.6 ? '20303F' : (colors.bg1 ?? 'FFFFFF'))
  );
}
/** Zone de travail et palette d'une disposition de contenu. */
export function working(
  l: LayoutInfo,
  width: number,
  height: number,
  colors: Record<string, string>,
  font: string,
): { frame: Frame; palette: Palette } {
  return { frame: frameOf(l, width, height, font), palette: paletteFor(colors, paperOf(l, width, height, colors)) };
}
export function paletteFor(colors: Record<string, string>, paper: string): Palette {
  const names: SchemeColor[] = ['tx1', 'tx2', 'bg1', 'bg2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'],
    all = names.filter((n) => colors[n]).map((n) => ({ scheme: n, hex: colors[n]!, k: contrast(colors[n]!, paper), ...hsl(colors[n]!) })),
    dark = luminance(paper) < 0.35,
    accents = all.filter((c) => c.scheme.startsWith('accent') || c.scheme === 'tx2');
  const pick = (c: { hex: string; scheme: SchemeColor } | undefined, hex: string) => (c ? { hex: c.hex, scheme: c.scheme } : { hex });
  const ink = all
    .filter((c) => c.k >= 8 && (c.s < 0.45 || c.l < 0.15 || c.l > 0.9))
    .sort((a, b) => +(b.scheme === 'tx1') - +(a.scheme === 'tx1') || b.k - a.k)[0];
  const strong = accents.filter((c) => c.k >= 6 && c.s >= 0.25).sort((a, b) => +(b.scheme === 'tx2') - +(a.scheme === 'tx2') || b.k - a.k)[0],
    S = strong ? { hex: strong.hex, scheme: strong.scheme } : pick(ink, dark ? 'FFFFFF' : '1B2B3D');
  const near =
    accents.filter((c) => c.k >= 4.5 && c.s >= 0.3 && c.scheme !== S.scheme && (!strong || hueGap(c.hex, S.hex) < 60)).sort((a, b) => a.k - b.k)[0] ??
    accents.find((c) => c.k >= 4.5 && c.s >= 0.3 && c.scheme !== S.scheme);
  const soft = all.find((c) => c.k >= 1.7 && c.k <= 3.4 && c.s < 0.6 && hueGap(c.hex, S.hex) < 45),
    pale = all.find((c) => c.k > 1.02 && c.k < 1.18 && hueGap(c.hex, S.hex) < 50),
    flag = accents.find((c) => c.k >= 2.6 && c.s > 0.4 && hueGap(c.hex, S.hex) > 60);
  const same = all.find((c) => c.hex.toUpperCase() === paper.toUpperCase());
  return {
    ink: pick(ink, dark ? 'FFFFFF' : '1B2B3D'),
    strong: S,
    accent: near ? pick(near, near.hex) : S,
    soft: soft ? pick(soft, soft.hex) : { ...S, tint: 0.55 },
    pale: pale ? pick(pale, pale.hex) : { ...S, tint: dark ? 0.12 : 0.93 },
    paper: pick(same, paper),
    flag: flag ? pick(flag, flag.hex) : near ? pick(near, near.hex) : S,
    onStrong: luminance(S.hex) < 0.4 ? { hex: 'FFFFFF' } : { hex: '10202F' },
  };
}

export function guessRoles(layouts: LayoutInfo[], width: number, height: number): Record<LayoutRole, string> {
  const n = (l: LayoutInfo) => normalize(l.name),
    title = (l: LayoutInfo) => l.zones.find((z) => z.type === 'title' || z.type === 'ctrTitle'),
    best = (score: (l: LayoutInfo) => number) => layouts.map((l) => ({ l, s: score(l) })).sort((a, b) => b.s - a.s)[0]!.l;
  const bodies = (l: LayoutInfo) => l.zones.filter((z) => ['body', 'obj', 'subTitle'].includes(z.type)),
    clutter = (l: LayoutInfo) => {
      const f = frameOf(l, width, height, ''),
        k = width / 960;
      return l.decor.filter((d) => {
        const ox = Math.min(d.x + d.w, (f.x + f.w) * k) - Math.max(d.x, f.x * k),
          oy = Math.min(d.y + d.h, (f.y + f.h) * k) - Math.max(d.y, f.y * k),
          part = ox > 0 && oy > 0 ? (ox * oy) / (width * height) : 0;
        return part > 0.003 && !(d.w > width * 0.7 && d.h > height * 0.6);
      }).length;
    };
  const light = (l: LayoutInfo) => luminance(paperOf(l, width, height, {})) > 0.75;
  const contenu = best((l) => {
    const t = title(l),
      b = bodies(l),
      big = b.filter((z) => z.w > width * 0.6 && z.h > height * 0.4);
    return (
      (l.type === 'titleOnly' ? 7 : l.type === 'obj' ? 5 : 0) +
      (t && t.y + t.h < height * 0.32 ? 6 : -8) +
      (t && t.w > width * 0.55 ? 2 : 0) +
      (big.length === 1 ? 2 : 0) -
      Math.max(0, b.length - big.length) * 1.5 -
      l.zones.filter((z) => z.type === 'pic').length * 3 -
      clutter(l) * 2.5 +
      (light(l) ? 3 : 0) +
      (/simple|contenu|content|titre seul|title only/.test(n(l)) ? 1 : 0)
    );
  });
  const couverture = best((l) => {
    const t = title(l);
    return (
      (l.type === 'title' ? 12 : 0) +
      (t && t.y > height * 0.2 && t.y < height * 0.7 && t.h > height * 0.1 ? 5 : -4) +
      (/couverture|cover|titre|title|garde/.test(n(l)) ? 3 : 0) +
      (bodies(l).length === 1 ? 2 : 0) -
      l.zones.filter((z) => z.type === 'pic').length * 2 -
      Math.max(0, bodies(l).length - 2) * 2
    );
  });
  const intercalaire = best(
      (l) => (l.type === 'secHead' ? 12 : 0) + (/intercalaire|section|separateur|chapitre|divider/.test(n(l)) ? 8 : 0) + (l === couverture ? 3 : 0),
    ),
    cloture = best((l) => (/cloture|\bfin\b|merci|closing|thank/.test(n(l)) ? 8 : 0) + (l === couverture ? 3 : 0));
  return { contenu: contenu.path, couverture: couverture.path, intercalaire: intercalaire.path, cloture: cloture.path };
}
/** Zone de travail sous le titre et au-dessus du pied de page, ramenée à une largeur de 960 points. */
export function frameOf(l: LayoutInfo, width: number, height: number, font: string): Frame {
  const k = width / 960,
    title = l.zones.find((z) => z.type === 'title' || z.type === 'ctrTitle'),
    body = l.zones.find((z) => (z.type === 'body' || z.type === 'obj') && z.w > width * 0.6 && z.h > height * 0.4),
    foot = l.zones.filter((z) => ['ftr', 'sldNum', 'dt'].includes(z.type) && z.y > height * 0.8).map((z) => z.y),
    sheet = l.decor.filter((d) => d.t !== 'image' && d.w > width * 0.7 && d.h > height * 0.6 && d.h < height * 0.98).map((d) => d.y + d.h);
  const bottom = Math.min(
    height * 0.93,
    ...(foot.length ? [Math.min(...foot) - 6 * k] : []),
    ...(sheet.length ? [Math.min(...sheet) - 14 * k] : []),
    ...(body ? [body.y + body.h] : []),
  );
  const x = body?.x ?? (title ? Math.max(title.x, width * 0.03) : width * 0.05),
    top = title && title.y + title.h < height * 0.4 ? title.y + title.h + 12 * k : (body?.y ?? height * 0.2),
    w = body ? Math.min(body.w, width - x - width * 0.03) : width - x * 2 > width * 0.5 ? width - x * 2 : width * 0.9;
  return {
    width: 960,
    height: height / k,
    x: x / k,
    y: Math.max(top, height * 0.15) / k,
    w: w / k,
    h: (bottom - Math.max(top, height * 0.15)) / k,
    font,
  };
}

async function background(
  _zip: JSZip,
  root: XEl,
  rels: Map<string, { target: string }>,
  colors: Record<string, string>,
): Promise<{ color?: string; image?: string }> {
  const bg = dig(root, 'p:cSld', 'p:bg'),
    pr = kid(bg, 'p:bgPr'),
    ref = kid(bg, 'p:bgRef');
  if (!bg) return {};
  const blip = dig(pr, 'a:blipFill', 'a:blip'),
    grad = dig(pr, 'a:gradFill', 'a:gsLst');
  if (blip) return { image: rels.get(attr(blip, 'r:embed') ?? '')?.target };
  return { color: colorOf(kid(pr, 'a:solidFill'), colors) ?? (grad ? colorOf(kids(grad)[0], colors) : undefined) ?? colorOf(ref, colors) };
}
async function decor(
  tree: XEl | undefined,
  rels: Map<string, { target: string }>,
  colors: Record<string, string>,
  map = (f: Frame4): Frame4 => f,
): Promise<Decor[]> {
  const out: Decor[] = [];
  for (const n of kids(tree)) {
    if (n.nodeName === 'p:grpSp') {
      const x = dig(n, 'p:grpSpPr', 'a:xfrm'),
        f = xfrm(kid(n, 'p:grpSpPr')),
        co = kid(x, 'a:chOff'),
        ce = kid(x, 'a:chExt');
      if (f && co && ce) {
        const cx = +attr(co, 'x')! / PT,
          cy = +attr(co, 'y')! / PT,
          sx = f.w / (+attr(ce, 'cx')! / PT || 1),
          sy = f.h / (+attr(ce, 'cy')! / PT || 1);
        out.push(...(await decor(n, rels, colors, (g) => map({ x: f.x + (g.x - cx) * sx, y: f.y + (g.y - cy) * sy, w: g.w * sx, h: g.h * sy }))));
      }
      continue;
    }
    if (n.nodeName === 'p:pic') {
      if (dig(n, 'p:nvPicPr', 'p:nvPr', 'p:ph')) continue;
      const f = xfrm(kid(n, 'p:spPr')),
        part = rels.get(attr(dig(n, 'p:blipFill', 'a:blip'), 'r:embed') ?? '')?.target;
      if (f && part) out.push({ t: 'image', ...map(f), part });
      continue;
    }
    if (n.nodeName !== 'p:sp' || dig(n, 'p:nvSpPr', 'p:nvPr', 'p:ph')) continue;
    const pr = kid(n, 'p:spPr'),
      f = xfrm(pr),
      fill = colorOf(kid(pr, 'a:solidFill'), colors);
    if (!f || !fill) continue;
    const path = dig(pr, 'a:custGeom', 'a:pathLst', 'a:path');
    if (path) {
      const pt = (e: XEl) =>
          kids(e, 'a:pt')
            .map((q) => `${attr(q, 'x')} ${attr(q, 'y')}`)
            .join(' '),
        d = kids(path)
          .map(
            (c) =>
              ({ 'a:moveTo': `M${pt(c)}`, 'a:lnTo': `L${pt(c)}`, 'a:cubicBezTo': `C${pt(c)}`, 'a:quadBezTo': `Q${pt(c)}`, 'a:close': 'Z' })[
                c.nodeName
              ] ?? '',
          )
          .join('');
      out.push({ t: 'path', ...map(f), d, vw: +(attr(path, 'w') ?? 1), vh: +(attr(path, 'h') ?? 1), fill });
    } else out.push({ t: attr(kid(pr, 'a:prstGeom'), 'prst') === 'ellipse' ? 'ellipse' : 'rect', ...map(f), fill });
  }
  return out;
}
/** Image du modèle en URL de données, pour l'aperçu. Les formats que le navigateur n'affiche pas sont ignorés. */
export async function templateImage(bytes: Uint8Array, part: string): Promise<string | null> {
  const ext = part.split('.').pop()!.toLowerCase(),
    mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml' }[ext];
  const b = mime && (await readPart(await openZip(bytes), part));
  return b ? `data:${mime};base64,${toBase64(b)}` : null;
}
