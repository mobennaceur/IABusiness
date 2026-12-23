/** Lecture d'un fichier en passages localisés : page, section, nature. Tout constat de l'analyse renvoie à l'un de ces passages. */
import { readWorkbook } from '../xlsx.ts';
import { normalize } from '../text.ts';
import { all, attr, dig, kid, kids, openZip, readRels, readXml, type XEl } from './ooxml.ts';

export type PassageKind = 'titre' | 'texte' | 'liste' | 'tableau';
export interface Passage { page: number | null; section: string | null; kind: PassageKind; text: string }
export interface ParsedDocument { passages: Passage[]; pages: number | null; warnings: string[] }
type Bytes = Uint8Array;

export const ACCEPTED = '.pdf,.docx,.xlsx,.pptx,.txt,.md,.csv';
const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', webp: 'image/webp',
};
export const extension = (name: string): string => name.toLowerCase().split('.').pop() ?? '';
export const mimeOf = (name: string): string => EXT_MIME[extension(name)] ?? 'application/octet-stream';
/** Le contenu doit correspondre à l'extension : on ne se fie pas au nom du fichier. */
export function checkSignature(name: string, b: Bytes): void {
  const ext = extension(name), head = String.fromCharCode(...b.slice(0, 5));
  if (ext === 'pdf' && !String.fromCharCode(...b.slice(0, 1024)).includes('%PDF')) throw new Error('Ce fichier porte l’extension .pdf mais n’est pas un PDF.');
  if (['docx', 'xlsx', 'pptx'].includes(ext) && !head.startsWith('PK')) throw new Error(`Ce fichier porte l’extension .${ext} mais n’est pas un document Office récent. Enregistrez-le au format .${ext}, sans mot de passe.`);
  if (!(ext in EXT_MIME)) throw new Error(`Format .${ext} non pris en charge. Formats acceptés : PDF, DOCX, XLSX, PPTX, TXT, MD, CSV.`);
}

export async function parseDocument(name: string, bytes: Bytes): Promise<ParsedDocument> {
  checkSignature(name, bytes);
  const ext = extension(name);
  const out = ext === 'pdf' ? await parsePdf(bytes) : ext === 'docx' ? await parseDocx(bytes) : ext === 'xlsx' ? await parseXlsx(bytes) : ext === 'pptx' ? await parsePptx(bytes) : parseText(new TextDecoder().decode(bytes), ext);
  out.passages = out.passages.map((p) => ({ ...p, text: p.text.replace(/[ \t\u00A0\u202F]+/g, ' ').trim() })).filter((p) => p.text.length > 1);
  return out;
}

const NUMBERED = /^((?:\d+\.)*\d+|[A-Z]\.\d+(?:\.\d+)*|[IVX]+)[.)]?\s+(\S.*)$/;
const ARTICLE = /^(article|chapitre|section|annexe|partie|lot)\s+[\dA-Z][\d.A-Z]*\b/i;
const BULLET = /^\s*(?:[-–•▪●◦○*✓➢►→·o])\s+/;
const looksLikeHeading = (t: string): boolean => {
  if (t.length > 130 || /[;:,]$/.test(t)) return false;
  if (ARTICLE.test(t)) return !/[.!?]$/.test(t) || t.length < 70;
  const m = t.match(NUMBERED);
  return !!m && /^[A-ZÀÂÉÈÊÎÔÛÇ«]/.test(m[2]!) && !/[.!?]$/.test(t) && m[2]!.split(' ').length <= 16 && !/^\d{1,2}\s+(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/i.test(t);
};

export function parseText(text: string, ext: string): ParsedDocument {
  const passages: Passage[] = [];
  let section: string | null = null, buffer: string[] = [];
  const flush = () => { if (buffer.length) passages.push({ page: null, section, kind: 'texte', text: buffer.join(' ') }); buffer = []; };
  if (ext === 'csv') {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const sep = [';', '\t', ','].sort((a, b) => (lines[0] ?? '').split(b).length - (lines[0] ?? '').split(a).length)[0]!;
    return { passages: rowsToPassages(lines.map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim())), null), pages: null, warnings: [] };
  }
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim(), md = t.match(/^#{1,6}\s+(.*)$/);
    if (!t) { flush(); continue; }
    if (md || looksLikeHeading(t)) { flush(); section = (md ? md[1]! : t).trim(); passages.push({ page: null, section, kind: 'titre', text: section }); continue; }
    if (BULLET.test(line)) { flush(); passages.push({ page: null, section, kind: 'liste', text: t.replace(BULLET, '') }); continue; }
    if (/^\|.*\|$/.test(t)) { flush(); if (!/^\|[\s:|-]+\|$/.test(t)) passages.push({ page: null, section, kind: 'tableau', text: t.slice(1, -1).split('|').map((c) => c.trim()).join(' | ') }); continue; }
    buffer.push(t);
  }
  flush();
  return { passages, pages: null, warnings: [] };
}

/** Une ligne de tableau devient « En-tête : valeur | En-tête : valeur », lisible hors de son tableau. */
function rowsToPassages(rows: (string | number | boolean | null)[][], section: string | null, page: number | null = null): Passage[] {
  const clean = rows.map((r) => r.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim())).filter((r) => r.some(Boolean));
  if (!clean.length) return [];
  const width = Math.max(...clean.map((r) => r.filter(Boolean).length));
  const at = clean.findIndex((r) => r.filter(Boolean).length >= Math.max(2, width * 0.6));
  const head = at >= 0 && clean.length > at + 1 && clean[at]!.every((c) => c.length < 60 && !/^\d+([.,]\d+)?\s*%?$/.test(c)) ? clean[at]! : null;
  return clean.flatMap((r, i): Passage[] => {
    const text = head && i > at ? r.map((c, j) => (c ? (head[j] ? `${head[j]} : ${c}` : c) : '')).filter(Boolean).join(' | ') : r.filter(Boolean).join(' | ');
    return text ? [{ page, section, kind: 'tableau', text }] : [];
  });
}

async function parseXlsx(bytes: Bytes): Promise<ParsedDocument> {
  return { passages: (await readWorkbook(bytes)).flatMap((s) => rowsToPassages(s.rows, s.name)), pages: null, warnings: [] };
}

async function parsePptx(bytes: Bytes): Promise<ParsedDocument> {
  const zip = await openZip(bytes), pres = await readXml(zip, 'ppt/presentation.xml'), rels = await readRels(zip, 'ppt/presentation.xml');
  const passages: Passage[] = [];
  let page = 0;
  for (const id of all(pres, 'p:sldId')) {
    page++;
    const doc = await readXml(zip, rels.get(attr(id, 'r:id') ?? '')?.target ?? '');
    let title: string | null = null;
    const body: Passage[] = [];
    for (const sp of all(doc, 'p:sp')) {
      const type = attr(dig(sp, 'p:nvSpPr', 'p:nvPr', 'p:ph'), 'type'), paras = all(sp, 'a:p').map((p) => all(p, 'a:t').map((t) => t.textContent ?? '').join('').trim()).filter(Boolean);
      if (type === 'title' || type === 'ctrTitle') title = paras.join(' ');
      else if (type !== 'sldNum' && type !== 'ftr' && type !== 'dt') body.push(...paras.map((text): Passage => ({ page, section: null, kind: 'texte', text })));
    }
    for (const t of all(doc, 'a:tbl')) body.push(...rowsToPassages(all(t, 'a:tr').map((r) => kids(r, 'a:tc').map((c) => all(c, 'a:t').map((x) => x.textContent ?? '').join(''))), null, page));
    if (title) passages.push({ page, section: title, kind: 'titre', text: title });
    passages.push(...body.map((b) => ({ ...b, section: title })));
  }
  return { passages, pages: page, warnings: [] };
}

async function parseDocx(bytes: Bytes): Promise<ParsedDocument> {
  const zip = await openZip(bytes), doc = await readXml(zip, 'word/document.xml');
  if (!doc) throw new Error('Ce fichier n’est pas un document Word (.docx).');
  const styles = new Map(all(await readXml(zip, 'word/styles.xml'), 'w:style').map((s) => {
    const name = normalize(attr(kid(s, 'w:name'), 'w:val') ?? ''), ppr = kid(s, 'w:pPr'), outline = attr(kid(ppr, 'w:outlineLvl'), 'w:val'), m = name.match(/^(?:heading|titre|title) ?(\d)$/);
    return [attr(s, 'w:styleId')!, { level: m ? +m[1]! : outline !== null && +outline < 6 ? +outline + 1 : 0, numbered: !!kid(ppr, 'w:numPr'), list: /list|puce|enumeration/.test(name), toc: /^(toc|tm|table des mat)/.test(name) }];
  }));
  const passages: Passage[] = [], counters = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let page = 1, section: string | null = null, breaks = 0;

  const textOf = (p: XEl): string => {
    let s = '';
    const walk = (n: XEl) => {
      for (const c of kids(n)) {
        const k = c.nodeName;
        if (k === 'w:t') s += c.textContent ?? '';
        else if (k === 'w:tab') s += ' ';
        else if (k === 'w:br') { if (attr(c, 'w:type') === 'page') { page++; breaks++; } else s += '\n'; }
        else if (k === 'w:lastRenderedPageBreak') { page++; breaks++; }
        else if (k === 'w:noBreakHyphen') s += '-';
        else if (k !== 'w:del' && k !== 'w:pPr' && k !== 'w:rPr' && k !== 'mc:Fallback' && k !== 'w:instrText') walk(c);
      }
    };
    walk(p);
    return s.trim();
  };
  const block = (el: XEl) => {
    for (const n of kids(el)) {
      if (n.nodeName === 'w:sdt') { const c = kid(n, 'w:sdtContent'); if (c) block(c); continue; }
      if (n.nodeName === 'w:tbl') {
        const at = page;
        const rows = kids(n, 'w:tr').map((r) => kids(r, 'w:tc').map((c) => all(c, 'w:p').map(textOf).filter(Boolean).join(' ; ')));
        passages.push(...rowsToPassages(rows, section, at));
        continue;
      }
      if (n.nodeName !== 'w:p') continue;
      const ppr = kid(n, 'w:pPr'), style = styles.get(attr(kid(ppr, 'w:pStyle'), 'w:val') ?? ''), at = page, text = textOf(n);
      if (!text || style?.toc) continue;
      const numbered = !!kid(ppr, 'w:numPr') || !!style?.numbered;
      if (style?.level) {
        const l = style.level - 1;
        counters[l]!++;
        counters.fill(0, l + 1);
        const label = numbered && !NUMBERED.test(text) ? `${counters.slice(0, l + 1).map((c) => c || 1).join('.')} ${text}` : text;
        section = label;
        passages.push({ page: at, section, kind: 'titre', text: label });
      } else if (!numbered && looksLikeHeading(text)) {
        section = text;
        passages.push({ page: at, section, kind: 'titre', text });
      } else for (const line of text.split('\n').filter((l) => l.trim())) {
        const list = numbered || style?.list || BULLET.test(line);
        passages.push({ page: at, section, kind: list ? 'liste' : 'texte', text: line.replace(BULLET, '') });
      }
    }
  };
  const body = kid(doc.documentElement, 'w:body');
  if (body) block(body);
  // Word ne stocke pas la pagination : sans repère de saut, le numéro de page n'est pas affiché plutôt qu'inventé.
  if (!breaks) for (const p of passages) p.page = null;
  return { passages, pages: breaks ? page : null, warnings: breaks ? [] : ['Pagination absente du fichier Word : les sources citent la section, sans numéro de page.'] };
}

/* ---------- PDF ---------- */

let pdfReady: Promise<typeof import('pdfjs-dist')> | null = null;
/** pdf.js tourne sans son propre worker : l'API s'exécute déjà hors du fil d'affichage. */
async function pdfjs() {
  pdfReady ??= (async () => {
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as typeof import('pdfjs-dist');
    // @ts-expect-error module sans déclaration de types
    (globalThis as any).pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    return lib;
  })();
  return pdfReady;
}
const isMargin = (y: number, view: number[]) => y < view[1]! + (view[3]! - view[1]!) * 0.07 || y > view[3]! - (view[3]! - view[1]!) * 0.06;
interface Line { text: string; y: number; x: number; size: number; bold: boolean; page: number }

async function parsePdf(bytes: Bytes): Promise<ParsedDocument> {
  const lib = await pdfjs();
  const pdf = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 } as any).promise.catch((e: any) => {
    throw new Error(e?.name === 'PasswordException' ? 'PDF protégé par mot de passe : déposez une version déverrouillée.' : 'PDF illisible ou endommagé.');
  });
  const pages: Line[][] = [], warnings: string[] = [];
  let empty = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i), content = await page.getTextContent();
    const items = (content.items as any[]).filter((t) => 'str' in t && t.str).map((t) => ({ s: t.str as string, x: t.transform[4] as number, y: t.transform[5] as number, w: t.width as number, h: Math.hypot(t.transform[2], t.transform[3]) || t.height || 10, font: t.fontName as string }));
    if (items.reduce((n, t) => n + t.s.trim().length, 0) < 25) empty++;
    const groups: (typeof items)[] = [];
    for (const it of items) {
      const g = groups.at(-1);
      if (g && Math.abs(g[0]!.y - it.y) < Math.max(2, it.h * 0.45)) g.push(it);
      else {
        const same = groups.find((x) => Math.abs(x[0]!.y - it.y) < Math.max(1.5, it.h * 0.25));
        same ? same.push(it) : groups.push([it]);
      }
    }
    pages.push(groups.map((g): Line => {
      g.sort((a, b) => a.x - b.x);
      let text = '', end = g[0]!.x;
      for (const it of g) {
        const gap = it.x - end;
        if (text && ((gap > it.h * 2.2 && it.s.trim()) || (!it.s.trim() && it.w > it.h * 2.2))) text = `${text.replace(/[\s|]+$/, '')} | `;
        else if (text && gap > it.h * 0.18 && !text.endsWith(' ') && !it.s.startsWith(' ')) text += ' ';
        text += text.endsWith('| ') ? it.s.trimStart() : it.s;
        end = it.x + it.w;
      }
      const main = g.reduce((a, b) => (b.s.length > a.s.length ? b : a));
      return { text: text.replace(/\s+/g, ' ').replace(/^[\s|]+|[\s|]+$/g, ''), y: main.y, x: g[0]!.x, size: main.h, bold: /bold|black|semib/i.test((page.commonObjs.has(main.font) ? (page.commonObjs.get(main.font) as any)?.name : '') ?? ''), page: i };
    }).filter((l) => l.text && !(isMargin(l.y, page.view) && new RegExp(`(^|\\D)${i}(\\s*(/|sur)\\s*\\d+)?$`).test(l.text))).sort((a, b) => b.y - a.y));
    page.cleanup();
  }
  await pdf.loadingTask.destroy();
  if (empty === pdf.numPages) throw new Error('Ce PDF ne contient pas de texte : il s’agit d’une numérisation. Déposez une version avec texte (reconnaissance de caractères).');
  if (empty) warnings.push(`${empty} page(s) sans texte exploitable, probablement numérisées ou composées d’images.`);

  // En-têtes et pieds de page : lignes répétées à la même hauteur sur la plupart des pages.
  const seen = new Map<string, number>(), key = (l: Line) => `${l.text.replace(/\d+/g, '#').toLowerCase()}@${Math.round(l.y / 6)}`;
  for (const p of pages) for (const k of new Set(p.map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
  const lines = pages.flatMap((p) => p.filter((l) => !(pages.length > 2 && seen.get(key(l))! > pages.length * 0.5) && !/^(page\s*)?\d+(\s*(\/|sur)\s*\d+)?$/i.test(l.text)));
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b), median = sizes[sizes.length >> 1] ?? 10;

  // Un mot coupé en fin de ligne est recollé ; un mot composé garde son trait d'union.
  const vocabulary = new Set(lines.flatMap((l) => l.text.toLowerCase().split(/[^a-zà-ÿ]+/)));
  const join = (s: string, next: string): string => {
    const left = s.match(/([a-zà-ÿ]+)-$/i)?.[1]?.toLowerCase(), right = next.match(/^[a-zà-ÿ]+/)?.[0];
    if (!left || !right) return `${s} ${next}`;
    return vocabulary.has(left + right) || !(vocabulary.has(left) || left.length > 5) ? s.slice(0, -1) + next : s + next;
  };
  const passages: Passage[] = [];
  let section: string | null = null, cur: { lines: Line[]; kind: PassageKind } | null = null;
  const flush = () => {
    if (!cur) return;
    const text = cur.lines.reduce((s, l) => (s ? join(s, l.text) : l.text), '');
    passages.push({ page: cur.lines[0]!.page, section, kind: cur.kind, text: cur.kind === 'liste' ? text.replace(BULLET, '') : text });
    cur = null;
  };
  let prev: Line | null = null;
  for (const l of lines) {
    if (/\.{4,}\s*\|?\s*\d+$|(?:\s\.){4,}/.test(l.text)) { prev = l; continue; } // sommaire
    const big = l.size > median * 1.14 && l.text.length < 110, heading = looksLikeHeading(l.text) || (big && !/[.;,]$/.test(l.text)) || (l.bold && l.text.length < 80 && !/[.;:,|]$/.test(l.text) && /^[A-ZÀÂÉÈÊÎÔÛÇ]/.test(l.text) && !l.text.includes('|'));
    const gap = prev && prev.page === l.page ? prev.y - l.y : 0, broken = !prev || gap > l.size * 1.9 || gap < 0;
    if (heading) { flush(); section = l.text; passages.push({ page: l.page, section, kind: 'titre', text: l.text }); }
    else if (l.text.includes(' | ')) { flush(); passages.push({ page: l.page, section, kind: 'tableau', text: l.text }); }
    else if (BULLET.test(l.text)) { flush(); cur = { lines: [l], kind: 'liste' }; }
    else if (cur && !(broken && prev?.page === l.page) && !(prev?.page !== l.page && /[.!?:]$/.test(prev!.text))) cur.lines.push(l);
    else { flush(); cur = { lines: [l], kind: 'texte' }; }
    prev = l;
  }
  flush();
  return { passages, pages: pdf.numPages, warnings };
}
