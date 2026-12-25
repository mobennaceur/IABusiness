/** Lecture d'un fichier en passages localisés : page, section, nature. Tout constat de l'analyse renvoie à l'un de ces passages. */
import { readWorkbook } from '../xlsx.ts';
import { normalize } from '../text.ts';
import { all, attr, dig, kid, kids, openZip, readRels, readXml, TREE_DOCUMENT, type XEl } from './ooxml.ts';

export type PassageKind = 'titre' | 'texte' | 'liste' | 'tableau';
export interface Passage {
  page: number | null;
  section: string | null;
  kind: PassageKind;
  text: string;
}
export interface ParsedDocument {
  passages: Passage[];
  pages: number | null;
  warnings: string[];
}
type Bytes = Uint8Array;

/** Ce qu'un dossier de consultation peut contenir, archive comprise. */
export const ACCEPTED = '.pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg,.zip';
const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};
export const extension = (name: string): string => name.toLowerCase().split('.').pop() ?? '';
/** Pourquoi un format n'est pas pris en charge, et quoi faire ; rien s'il l'est. */
export function unread(name: string): string | null {
  const ext = extension(name),
    recent = ({ doc: 'docx', xls: 'xlsx', ppt: 'pptx' } as Record<string, string>)[ext];
  if (ext in EXT_MIME) return null;
  return recent
    ? `Ancien format .${ext} : enregistrez-le au format .${recent}, puis déposez-le.`
    : ['rar', '7z', 'tar', 'gz'].includes(ext)
      ? `Archive .${ext} non prise en charge : décompressez-la, ou déposez une archive ZIP.`
      : `Format .${ext} non pris en charge. Formats acceptés : PDF, DOCX, XLSX, PPTX, TXT, MD, CSV, images, et ZIP pour un dossier entier.`;
}
export const mimeOf = (name: string): string => EXT_MIME[extension(name)] ?? 'application/octet-stream';
/** Le contenu doit correspondre à l'extension : on ne se fie pas au nom du fichier. */
export function checkSignature(name: string, b: Bytes): void {
  const ext = extension(name),
    head = String.fromCharCode(...b.slice(0, 5));
  if (ext === 'pdf' && !String.fromCharCode(...b.slice(0, 1024)).includes('%PDF'))
    throw new Error('Ce fichier porte l’extension .pdf mais n’est pas un PDF.');
  if (['docx', 'xlsx', 'pptx'].includes(ext) && !head.startsWith('PK'))
    throw new Error(
      `Ce fichier porte l’extension .${ext} mais n’est pas un document Office récent. Enregistrez-le au format .${ext}, sans mot de passe.`,
    );
  // Un texte ne contient pas d'octet nul ; une image commence par sa signature. Un exécutable renommé ou une page web déguisée ne passe pas.
  if (['txt', 'md', 'csv'].includes(ext) && b.subarray(0, 65_536).includes(0))
    throw new Error(`Ce fichier porte l’extension .${ext} mais ne contient pas de texte. Enregistrez-le en UTF-8.`);
  if (
    (ext === 'png' && !(b[0] === 0x89 && head.slice(1, 4) === 'PNG')) ||
    (['jpg', 'jpeg'].includes(ext) && !(b[0] === 0xff && b[1] === 0xd8)) ||
    (ext === 'webp' && !String.fromCharCode(...b.slice(8, 12)).startsWith('WEBP'))
  )
    throw new Error(`Ce fichier porte l’extension .${ext} mais n’est pas une image de ce format.`);
  const why = unread(name);
  if (why) throw new Error(why);
}

export async function parseDocument(name: string, bytes: Bytes): Promise<ParsedDocument> {
  checkSignature(name, bytes);
  const ext = extension(name);
  const out =
    ext === 'pdf'
      ? await parsePdf(bytes)
      : ext === 'docx'
        ? await parseDocx(bytes)
        : ext === 'xlsx'
          ? await parseXlsx(bytes)
          : ext === 'pptx'
            ? await parsePptx(bytes)
            : parseText(new TextDecoder().decode(bytes), ext);
  out.passages = out.passages
    .map((p) => ({ ...p, text: p.text.replace(/[ \t\u00A0\u202F]+/g, ' ').trim() }))
    .filter((p) => p.text.length > 1)
    .flatMap(portions);
  let n = 0;
  const end = out.passages.findIndex((p) => (n += p.text.length) > MAX_TEXT);
  if (end >= 0) {
    out.passages.length = end;
    out.warnings.push(`Lecture arrêtée à ${MAX_TEXT / 1_000_000} millions de caractères : la suite n’est pas analysée. Scindez ce document.`);
  }
  return out;
}
/** Au-delà, un fichier n'est plus un dossier de consultation : trois mille pages environ. */
const MAX_TEXT = 8_000_000,
  MAX_PASSAGE = 6000;
/** Un paragraphe démesuré se coupe à la fin d'une phrase, à défaut entre deux mots : il doit rester cherchable et affichable. */
function portions(p: Passage): Passage[] {
  if (p.text.length <= MAX_PASSAGE) return [p];
  const out: Passage[] = [];
  for (let rest = p.text; rest;) {
    const part = rest.slice(0, MAX_PASSAGE),
      dot = part.lastIndexOf('. '),
      space = part.lastIndexOf(' '),
      at = rest.length <= MAX_PASSAGE ? rest.length : dot > MAX_PASSAGE / 2 ? dot + 1 : space > MAX_PASSAGE / 2 ? space : MAX_PASSAGE;
    out.push({ ...p, text: rest.slice(0, at).trim() });
    rest = rest.slice(at).trim();
  }
  return out;
}

const NUMBERED = /^((?:\d+\.)*\d+|[A-Z]\.\d+(?:\.\d+)*|[IVXLC]+(?:\.\d+)+|[IVX]+)[.)]?\s+(\S.*)$/;
const ARTICLE = /^(article|chapitre|section|annexe|partie|lot)\s+[\dA-Z][\d.A-Z]*\b/i;
/** Puces, y compris celles des polices de symboles de Word, que l'export PDF range dans la zone à usage privé d'Unicode. */
const BULLET = /^\s*(?:[-–—•▪■□●◦○◆❖*✓✔➢➔►▶→·‣⁃o]\s+|[\uE000-\uF8FF]\s*)/;
/** « 1. une présentation de la société ; », « b) le devis » : une ligne numérotée est une ligne de liste quand elle commence en minuscule, quand une virgule ou un point-virgule la ferme, ou quand ses voisines la suivent ou la précèdent sans rien entre elles. */
const ORDERED = /^\s*\(?(\d{1,2}|[a-z])\s?[.)]\s+(?=\S)/;
const orderOf = (t: string | undefined): number | null => {
  const m = t?.match(ORDERED)?.[1];
  return m === undefined ? null : /\d/.test(m) ? +m : m.charCodeAt(0);
};
/** Une ligne numérotée peut être séparée de la précédente par ses propres puces : « 2. Qualité technique : », deux puces, « 3. Développement durable ». */
const aheadOf = (rows: readonly string[], i: number, step: 1 | -1): string | undefined => {
  let k = i + step;
  while (rows[k]?.trim() && BULLET.test(rows[k]!)) k += step;
  return rows[k];
};
function inOrder(t: string, before: string | undefined, after: string | undefined): boolean {
  const n = orderOf(t);
  if (n === null) return false;
  const said = t.replace(ORDERED, '');
  return /^[a-zà-ÿ]/.test(said) || /[;,]$/.test(t.trim()) || orderOf(after) === n + 1 || orderOf(before) === n - 1;
}
/** Lignes d'en-tête d'un message électronique. */
const MAIL = /^(?:De|À|A|Cc|Cci|Envoyé(?: le)?|Date|Objet|From|To|Sent|Subject) ?: ?\S/;
const looksLikeHeading = (t: string): boolean => {
  if (t.length > 130 || /[;:,]$/.test(t)) return false;
  // « 118 To de sauvegardes. Nous avons constaté » : une phrase qui commence par un nombre, pas un titre numéroté. Une phrase finie au milieu de la ligne trahit un texte courant.
  if (
    /^\d+\s(?:[KMGTP]o|[km]?€|%|k?Wh?|h|j|Mbit\/s|Gbit\/s)(?![\p{L}])/u.test(t) ||
    /[\p{Ll}\d)»]{2}\.\s+\p{Lu}\p{Ll}/u.test(t.replace(/^(?:article|chapitre|section|annexe|partie|lot)\s+[\dA-Z][\d.A-Z]*\.?\s/i, ''))
  )
    return false;
  if (ARTICLE.test(t)) return !/[.!?]$/.test(t) || t.length < 70;
  const m = t.match(NUMBERED);
  return (
    !!m &&
    /^[A-ZÀÂÉÈÊÎÔÛÇ«]/.test(m[2]!) &&
    !/[.!?]$/.test(t) &&
    m[2]!.split(' ').length <= 16 &&
    !/^\d{1,2}\s+(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/i.test(t)
  );
};

export function parseText(text: string, ext: string): ParsedDocument {
  const passages: Passage[] = [];
  let section: string | null = null,
    buffer: string[] = [],
    sheet: string[][] = [],
    ruled = false;
  const flush = () => {
    if (buffer.length) passages.push({ page: null, section, kind: 'texte', text: buffer.join(' ') });
    buffer = [];
    if (sheet.length) passages.push(...rowsToPassages(sheet, section, null, ruled));
    sheet = [];
    ruled = false;
  };
  if (ext === 'csv') {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const sep = [';', '\t', ','].sort((a, b) => (lines[0] ?? '').split(b).length - (lines[0] ?? '').split(a).length)[0]!;
    return {
      passages: rowsToPassages(
        lines.map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim())),
        null,
      ),
      pages: null,
      warnings: [],
    };
  }
  const rows = text.split(/\r?\n/),
    plain = ext !== 'md';
  let item = false;
  // Un fichier texte garde le sens de ses retours à la ligne : une ligne nettement plus courte que les autres ferme sa phrase, là où Markdown joint les siennes.
  const sizes = rows
      .map((l) => l.trim().length)
      .filter(Boolean)
      .sort((a, b) => a - b),
    full = sizes[Math.floor(sizes.length * 0.9)] ?? 0,
    closes = (a: string, b: string | undefined): boolean =>
      plain && !!b?.trim() && (full > 110 || a.trim().length < full * 0.72) && /^[A-ZÀ-Ý«"\d]/.test(b.trim());
  const bars = (l: string | undefined): number => (l && !l.trim().startsWith('|') ? l.split(/\s\|\s|\t/).length : 0);
  /** Une ligne courte, isolée au-dessus de son texte : « Contraintes », « Ce qu'on attend ». */
  const lone = (t: string, i: number): boolean => {
    const next = rows[i + 1]?.trim() ?? '';
    return (
      plain &&
      !rows.slice(Math.max(0, i - 4), i).some((l) => /cordialement|salutations|bien à (?:vous|toi)/i.test(l)) &&
      t.length > 3 &&
      t.length < 70 &&
      /^[A-ZÀ-Ý]/.test(t) &&
      !/[.,;:]$| : /.test(t) &&
      !rows[i - 1]?.trim() &&
      !!next &&
      !/^(?:bonjour|bonsoir|cordialement|bien |salutations|merci)/i.test(t) &&
      (BULLET.test(rows[i + 1]!) || orderOf(rows[i + 1]) !== null || next.length > t.length)
    );
  };
  /** Un titre en capitales, seul entre deux lignes vides : « RÈGLES COMMUNES À TOUS LES BESOINS ». */
  const shouted = (line: string, i: number): boolean => {
    const t = line.replace(/\s*\([^()]{1,70}\)$/, '');
    return (
      plain &&
      t.length > 11 &&
      t.length < 90 &&
      t === t.toUpperCase() &&
      /\p{Lu}{2,}[^\p{L}]+\p{Lu}/u.test(t) &&
      !/[.,;:!?@]$|\d{4,}/.test(t) &&
      !rows[i - 1]?.trim() &&
      !rows.slice(Math.max(0, i - 4), i).some((l) => /cordialement|salutations|bien à (?:vous|toi)/i.test(l))
    );
  };
  for (const [i, line] of rows.entries()) {
    // « ===== » sous une ligne en fait un titre ; seul, ce trait ne dit rien.
    if (/^\s*([=_*~-])\1{3,}\s*$/.test(line)) {
      flush();
      continue;
    }
    const under = plain && /^\s*([=-])\1{3,}\s*$/.test(rows[i + 1] ?? '') && line.trim().length < 120 && /\p{L}{3}/u.test(line);
    const t = line.trim(),
      md = t.match(/^#{1,6}\s+(.*)$/),
      follows = item;
    item = false;
    if (!t) {
      flush();
      continue;
    }
    if (under) {
      flush();
      section = t;
      passages.push({ page: null, section, kind: 'titre', text: section });
      continue;
    }
    if (!md && inOrder(line, aheadOf(rows, i, -1), aheadOf(rows, i, 1))) {
      flush();
      passages.push({ page: null, section, kind: 'liste', text: t.replace(ORDERED, '') });
      item = true;
      continue;
    }
    // La suite d'une puce, en retrait ou en minuscule, lui appartient.
    if (follows && !md && !BULLET.test(line) && !t.startsWith('|') && (/^\s{2,}\S/.test(line) || /^[a-zà-ÿ(]/.test(t))) {
      const last = passages.at(-1)!;
      last.text = `${last.text} ${t}`;
      item = true;
      continue;
    }
    // Colonnes séparées par des barres ou des tabulations, sans cadre : au moins deux lignes de même forme.
    if (!md && bars(line) > 1 && (bars(rows[i + 1]) === bars(line) || bars(rows[i - 1]) === bars(line))) {
      if (buffer.length) flush();
      sheet.push(line.split(/\s\|\s|\t/).map((c) => c.trim()));
      continue;
    }
    if (md || looksLikeHeading(t) || lone(t, i) || shouted(t, i)) {
      flush();
      section = (md ? md[1]! : t).trim();
      passages.push({ page: null, section, kind: 'titre', text: section });
      continue;
    }
    if (BULLET.test(line)) {
      flush();
      passages.push({ page: null, section, kind: 'liste', text: t.replace(BULLET, '') });
      item = true;
      continue;
    }
    if (/^\|.*\|$/.test(t)) {
      if (buffer.length) flush();
      if (/^\|[\s:|-]+\|$/.test(t)) ruled ||= sheet.length === 1;
      else
        sheet.push(
          t
            .slice(1, -1)
            .split('|')
            .map((c) => c.trim()),
        );
      continue;
    }
    if (sheet.length) flush();
    buffer.push(t);
    if (closes(line, rows[i + 1])) flush();
  }
  flush();
  return { passages, pages: null, warnings: [] };
}

const HEADER =
  /^(perimetres?|themes?|rubriques?|criteres?|ponderation|poids|coefficient|note|indicateurs?|engagements?|valeur|cible|seuil|priorite|definition|niveau|delai|gravite|postes?|quantite|unite|prix|montant|designation|description|intitule|libelle|nom|role|fonction|date|echeance|jalon|etape|phase|livrables?|documents?|pieces?|type|nature|lot|profil|nombre|volume|applications?|serveurs?|sites?|version|environnements?|exigences?|reference|ref|repere|id|n°|code|obligatoire|caractere|importance|criticite|besoins?|activite|responsable|action|frequence|duree|periode|commentaires?|observations?|competences?|experience|categorie|domaine|elements?|precisions?|details?|remarques?|informations?|contenu|sens|usage|situation|objet|classe|attendus?|statut|mode|format|acteur|montant|taux|part|frequence)\b/;
/** Une ligne de tableau devient « En-tête : valeur | En-tête : valeur », lisible hors de son tableau. */
function rowsToPassages(
  rows: (string | number | boolean | null)[][],
  section: string | null,
  page: number | null = null,
  /** Le document déclare sa première ligne comme en-tête. */ headed = false,
  /** Feuille de classeur : une phrase seule sur sa ligne est une consigne, pas une donnée. */ free = false,
): Passage[] {
  const clean = rows
    .map((r) =>
      r.map((c) =>
        String(c ?? '')
          .replace(/\s+/g, ' ')
          .trim(),
      ),
    )
    .filter((r) => r.some(Boolean));
  if (!clean.length) return [];
  const width = Math.max(...clean.map((r) => r.filter(Boolean).length));
  // Deux colonnes sans vraie ligne d'en-tête : « Date limite | 22 janvier » est un couple intitulé et valeur.
  if (
    width === 2 &&
    !headed &&
    !clean
      .find((r) => r.filter(Boolean).length === 2)!
      .filter(Boolean)
      .every((c) => HEADER.test(normalize(c)))
  )
    return clean.map((r) => ({ page, section, kind: 'tableau' as const, text: r.filter(Boolean).join(' : ') }));
  const at = clean.findIndex((r) => r.filter(Boolean).length >= Math.max(2, width * 0.6));
  // « Donnée | Unité | 2024 | 2025 » : une année est un en-tête comme un autre, derrière des intitulés.
  const head =
    at >= 0 &&
    clean.length > at + 1 &&
    clean[at]!.every((c) => c.length < 60 && (!/^\d+([.,]\d+)?\s*%?$/.test(c) || /^20\d\d$/.test(c))) &&
    /\p{L}/u.test(clean[at]!.find(Boolean) ?? '')
      ? clean[at]!
      : null;
  return clean.flatMap((r, i): Passage[] => {
    const alone = free && r.filter(Boolean).length === 1 ? r.find(Boolean)! : '';
    if (alone.split(' ').length > 3) return [{ page, section, kind: 'texte', text: alone }];
    const text =
      head && i > at
        ? r
            .map((c, j) => (c ? (head[j] ? `${head[j]} : ${c}` : c) : ''))
            .filter(Boolean)
            .join(' | ')
        : r.filter(Boolean).join(' | ');
    return text ? [{ page, section, kind: 'tableau', text }] : [];
  });
}

async function parseXlsx(bytes: Bytes): Promise<ParsedDocument> {
  return { passages: (await readWorkbook(bytes, true)).flatMap((s) => rowsToPassages(s.rows, s.name, null, false, true)), pages: null, warnings: [] };
}

async function parsePptx(bytes: Bytes): Promise<ParsedDocument> {
  const zip = await openZip(bytes, TREE_DOCUMENT),
    pres = await readXml(zip, 'ppt/presentation.xml'),
    rels = await readRels(zip, 'ppt/presentation.xml');
  const passages: Passage[] = [];
  let page = 0;
  for (const id of all(pres, 'p:sldId')) {
    page++;
    const doc = await readXml(zip, rels.get(attr(id, 'r:id') ?? '')?.target ?? '');
    let title: string | null = null;
    const body: Passage[] = [];
    for (const sp of all(doc, 'p:sp')) {
      const type = attr(dig(sp, 'p:nvSpPr', 'p:nvPr', 'p:ph'), 'type'),
        paras = all(sp, 'a:p')
          .map((p) =>
            all(p, 'a:t')
              .map((t) => t.textContent ?? '')
              .join('')
              .trim(),
          )
          .filter(Boolean);
      if (type === 'title' || type === 'ctrTitle') title = paras.join(' ');
      else if (type !== 'sldNum' && type !== 'ftr' && type !== 'dt')
        body.push(...paras.map((text): Passage => ({ page, section: null, kind: 'texte', text })));
    }
    for (const t of all(doc, 'a:tbl'))
      body.push(
        ...rowsToPassages(
          all(t, 'a:tr').map((r) =>
            kids(r, 'a:tc').map((c) =>
              all(c, 'a:t')
                .map((x) => x.textContent ?? '')
                .join(''),
            ),
          ),
          null,
          page,
        ),
      );
    if (title) passages.push({ page, section: title, kind: 'titre', text: title });
    passages.push(...body.map((b) => ({ ...b, section: title })));
  }
  return { passages, pages: page, warnings: [] };
}

/**
 * Tableau Word remis à plat. Une cellule fusionnée vaut pour chaque ligne qu'elle couvre ; un en-tête sur deux niveaux se lit en un seul,
 * « Délais maximaux, prise en charge ».
 */
function gridOf(table: XEl, textOf: (cell: XEl) => string): string[][] {
  const rows: string[][] = [];
  let wide = false,
    under = false;
  for (const [n, r] of kids(table, 'w:tr').entries()) {
    const row: string[] = [],
      above = rows.at(-1),
      before = Math.min(Number(attr(kid(kid(r, 'w:trPr'), 'w:gridBefore'), 'w:val') ?? 0) || 0, 60);
    for (let i = 0; i < before; i++) row.push('');
    for (const c of kids(r, 'w:tc')) {
      const pr = kid(c, 'w:tcPr'),
        span = Math.min(Math.max(Number(attr(kid(pr, 'w:gridSpan'), 'w:val') ?? 1) || 1, 1), 60),
        merge = kid(pr, 'w:vMerge'),
        goes = !!merge && attr(merge, 'w:val') !== 'restart',
        text = goes ? (above?.[row.length] ?? '') : textOf(c);
      if (n === 0 && span > 1) wide = true;
      if (n === 1 && goes) under = true;
      for (let i = 0; i < span; i++) row.push(i === 0 || n === 0 ? text : '');
    }
    rows.push(row);
  }
  if (wide && under && rows.length > 2) {
    const [top, low] = rows;
    rows.splice(
      0,
      2,
      low!.map((c, i) => (!top![i] || top![i] === c ? c : c ? `${top![i]}, ${c.charAt(0).toLowerCase()}${c.slice(1)}` : top![i]!)),
    );
  }
  return rows;
}
/** Mise en forme des caractères, repères de relecture et identifiants de révision : la moitié d'un document Word, sans effet sur sa lecture. */
export const lighten = (xml: string): string =>
  xml
    .replace(/ (?:w:rsid\w*|w14:(?:paraId|textId))="[^"]*"/g, '')
    .replace(/<w:(?:proofErr|bookmarkStart|bookmarkEnd|lang)\b[^>]*\/>/g, '')
    .replace(/<w:rPr>(?:<w:[^<>]*\/>)*<\/w:rPr>/g, '');
async function parseDocx(bytes: Bytes): Promise<ParsedDocument> {
  const zip = await openZip(bytes, TREE_DOCUMENT),
    doc = await readXml(zip, 'word/document.xml', lighten);
  if (!doc) throw new Error('Ce fichier n’est pas un document Word (.docx).');
  const styles = new Map(
    all(await readXml(zip, 'word/styles.xml'), 'w:style').map((s) => {
      const name = normalize(attr(kid(s, 'w:name'), 'w:val') ?? ''),
        ppr = kid(s, 'w:pPr'),
        outline = attr(kid(ppr, 'w:outlineLvl'), 'w:val'),
        m = name.match(/^(?:heading|titre|title) ?(\d)$/);
      return [
        attr(s, 'w:styleId')!,
        {
          level: m ? +m[1]! : outline !== null && +outline < 6 ? +outline + 1 : 0,
          numbered: !!kid(ppr, 'w:numPr'),
          list: /list|puce|enumeration/.test(name),
          toc: /^(toc|tm|table des mat)/.test(name),
        },
      ];
    }),
  );
  const passages: Passage[] = [],
    counters = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let page = 1,
    section: string | null = null,
    breaks = 0,
    turned = false;

  const textOf = (p: XEl): string => {
    let s = '';
    const walk = (n: XEl) => {
      for (const c of kids(n)) {
        const k = c.nodeName;
        if (k === 'w:t') {
          s += c.textContent ?? '';
          if (c.textContent?.trim()) turned = false;
        } else if (k === 'w:tab') s += ' ';
        else if (k === 'w:br') {
          if (attr(c, 'w:type') === 'page') {
            page++;
            breaks++;
            turned = true;
          } else s += '\n';
        }
        // Word pose ce repère là où la page a tourné, y compris juste après un saut voulu : la même page ne compte pas deux fois.
        else if (k === 'w:lastRenderedPageBreak') {
          if (!turned) {
            page++;
            breaks++;
          }
          turned = false;
        } else if (k === 'w:noBreakHyphen') s += '-';
        else if (k !== 'w:del' && k !== 'w:pPr' && k !== 'w:rPr' && k !== 'mc:Fallback' && k !== 'w:instrText') walk(c);
      }
    };
    walk(p);
    return s.trim();
  };
  const block = (el: XEl) => {
    for (const n of kids(el)) {
      if (n.nodeName === 'w:sdt') {
        const c = kid(n, 'w:sdtContent');
        if (c) block(c);
        continue;
      }
      if (n.nodeName === 'w:tbl') {
        const at = page;
        passages.push(
          ...rowsToPassages(
            gridOf(n, (c) => all(c, 'w:p').map(textOf).filter(Boolean).join(' ; ')),
            section,
            at,
            !!dig(kid(n, 'w:tr'), 'w:trPr', 'w:tblHeader'),
          ),
        );
        continue;
      }
      if (n.nodeName !== 'w:p') continue;
      const ppr = kid(n, 'w:pPr'),
        style = styles.get(attr(kid(ppr, 'w:pStyle'), 'w:val') ?? ''),
        at = page,
        text = textOf(n);
      if (!text || style?.toc) continue;
      const numbered = !!kid(ppr, 'w:numPr') || !!style?.numbered;
      if (style?.level) {
        const l = style.level - 1;
        counters[l]!++;
        counters.fill(0, l + 1);
        const label =
          numbered && !NUMBERED.test(text)
            ? `${counters
                .slice(0, l + 1)
                .map((c) => c || 1)
                .join('.')} ${text}`
            : text;
        section = label;
        passages.push({ page: at, section, kind: 'titre', text: label });
      } else if (!numbered && looksLikeHeading(text)) {
        section = text;
        passages.push({ page: at, section, kind: 'titre', text });
      } else
        for (const line of text.split('\n').filter((l) => l.trim())) {
          const list = numbered || style?.list || BULLET.test(line);
          passages.push({ page: at, section, kind: list ? 'liste' : 'texte', text: line.replace(BULLET, '') });
        }
    }
  };
  const body = kid(doc.documentElement, 'w:body');
  if (body) block(body);
  // Word ne stocke pas la pagination : sans repère de saut, le numéro de page n'est pas affiché plutôt qu'inventé.
  if (!breaks) for (const p of passages) p.page = null;
  return {
    passages,
    pages: breaks ? page : null,
    warnings: breaks ? [] : ['Pagination absente du fichier Word : les sources citent la section, sans numéro de page.'],
  };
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
/** Une ligne numérotée dont la dernière colonne porte une valeur est une ligne de tableau : « 2. Prix des prestations | 35 % ». */
const titled = (l: Line): boolean =>
  looksLikeHeading(l.text) &&
  !(l.cells.length > 1 && /\|\s*(?:[<>≥≤]\s*)?\d[\d\s.,]*(?:%|€|k€|points?|pts|jours?|heures?|h|mois|ans)?$/.test(l.text));
const isMargin = (y: number, view: number[]) => y < view[1]! + (view[3]! - view[1]!) * 0.07 || y > view[3]! - (view[3]! - view[1]!) * 0.06;
interface Bit {
  s: string;
  x: number;
  end: number;
}
interface Line {
  text: string;
  y: number;
  x: number;
  size: number;
  /** Police de la ligne quand elle n'en a qu'une. */ font: string | null;
  page: number;
  bits: Bit[];
  cells: number[];
}

/**
 * Tableau d'un PDF : les colonnes viennent de la ligne la plus complète, chaque fragment rejoint la sienne selon sa position,
 * et une cellule écrite sur plusieurs lignes est recollée. Sans cela, « Portail ou paiement / indisponible » deviendrait deux passages.
 */
function tableAt(
  lines: Line[],
  i: number,
  /** Colonnes du tableau que le bas de la page précédente a coupé. */ cut?: number[],
): { rows: string[][]; next: number; ref: number[]; goes: boolean } | null {
  const first = lines[i]!,
    near = lines.slice(i, i + 4).filter((l) => l.page === first.page && l.cells.length > 1),
    fits = (l: Line) => !!cut && l.cells.every((x) => cut.some((c) => Math.abs(c - x) < Math.max(6, l.size * 0.6))),
    goes = !!cut && first.cells.length > 1 && fits(first);
  if (first.cells.length < 2 || (near.length < 2 && !goes)) return null;
  // Une colonne alignée à droite touche presque la suivante : « 9,4 To Oracle 19c ». Un début de fragment repris au même endroit par trois lignes au moins est celui d'une colonne.
  const wide = near.reduce((a, b) => (b.cells.length > a.cells.length ? b : a)).cells,
    block = lines.slice(i, i + 16).filter((l) => l.page === first.page && l.cells.length > 1),
    starts = block.flatMap((l) =>
      l.bits
        .slice(1)
        .filter((b, k) => b.x - l.bits[k]!.end > l.size * 0.3)
        .map((b) => b.x),
    ),
    extra: number[] = [];
  for (const x of starts)
    if (![...wide, ...extra].some((c) => Math.abs(c - x) < 10) && starts.filter((y) => Math.abs(y - x) < 0.8).length >= 3) extra.push(x);
  const ref = goes ? cut! : extra.length ? [...wide, ...extra].sort((a, b) => a - b) : wide,
    body: Line[] = [];
  const columnOf = (x: number) => {
    let c = 0;
    for (let k = 1; k < ref.length; k++) if (x >= ref[k]! - Math.min(14, (ref[k]! - ref[k - 1]!) * 0.2)) c = k;
    return c;
  };
  /** La plus longue valeur d'une colonne touche presque la suivante : le début exact de la colonne fait foi. */
  const aligned = (l: Line) =>
    l.bits.some((b, k) => k > 0 && b.x - l.bits[k - 1]!.end > l.size * 0.8 && ref.slice(1).some((x) => Math.abs(b.x - x) < 1.5));
  let j = i;
  for (; j < lines.length; j++) {
    const l = lines[j]!,
      before = lines[j - 1],
      after = lines[j + 1];
    // Un intitulé seul, suivi d'un nouvel en-tête : un autre tableau commence.
    if (
      j > i + 1 &&
      l.cells.length < 2 &&
      after?.page === l.page &&
      after.cells.length > 1 &&
      HEADER.test(normalize(after.text)) &&
      !/\d/.test(after.text)
    )
      break;
    if (l.page !== first.page || (j > i && (before!.y - l.y > l.size * 4.5 || titled(l) || BULLET.test(l.text)))) break;
    // Une ligne d'un seul tenant qui déborde sur la colonne voisine est du texte courant : le tableau est fini.
    if (l.cells.length < 2 && !aligned(l)) {
      const c = columnOf(l.x),
        edge = ref[c + 1];
      if ((edge !== undefined && l.bits.at(-1)!.end > edge + l.size) || Math.abs(l.x - ref[c]!) > l.size * 3 || (edge === undefined && c === 0))
        break;
    }
    body.push(l);
  }
  const gaps = body.slice(1).map((l, k) => body[k]!.y - l.y),
    airy = gaps.some((g, k) => g > body[k + 1]!.size * 1.55),
    rows: string[][] = [];
  body.forEach((l, k) => {
    const row = ref.map(() => '');
    let end = -Infinity;
    for (const b of l.bits) {
      let c = columnOf(b.x);
      if (row[c] && b.x - end > l.size * 0.9 && c + 1 < row.length && !row[c + 1]) c++;
      row[c] = row[c] ? `${row[c]}${b.x - end > l.size * 0.15 && !row[c]!.endsWith(' ') ? ' ' : ''}${b.s}` : b.s.trimStart();
      end = b.end;
    }
    // Toutes les colonnes remplies, chacune commençant comme une nouvelle valeur : c'est une autre ligne, même serrée. Sa première case vide reprend celle du dessus, fusionnée sur plusieurs lignes.
    const told = row.filter((c, n) => n > 0 && c.trim()),
      fresh =
        k > 0 &&
        told.length > 0 &&
        told.length === row.length - 1 &&
        (row[0]!.trim() ? row.length > 1 && /^[A-ZÀ-Ý0-9]/.test(row[0]!.trim()) : told.length > 1) &&
        (told.every((c) => /^[A-ZÀ-Ý0-9<>≥≤]/.test(c.trim())) ||
          (/^[A-ZÀ-Ý]/.test(row[0]!.trim()) && told.some((c) => /^[\d ]+(?:[.,]\d+)?(?:\s?(?:%|€|[KMGT]o|j|h))?$/.test(c.trim())))) &&
        (rows.at(-1) ?? []).slice(1).every((c) => c.trim() && !/[,(]$/.test(c.trim()));
    if (fresh && !row[0]!.trim()) row[0] = rows.at(-1)![0]!;
    const same = k > 0 && !fresh && (airy ? gaps[k - 1]! <= l.size * 1.55 : !row[0]!.trim());
    if (same)
      row.forEach((c, n) => {
        if (c.trim()) rows.at(-1)![n] = `${rows.at(-1)![n]!.trim()} ${c.trim()}`.trim();
      });
    else rows.push(row.map((c) => c.trim()));
  });
  return rows.length > 1 || goes ? { rows, next: j, ref, goes } : null;
}

interface Cut {
  ref: number[];
  head: string[];
  page: number;
}
/** Le tableau ouvert au bas de la page précédente, si cette ligne ouvre la suivante. */
const resume = (open: Cut | null, prev: Line | null, l: Line): Cut | null =>
  open && prev?.page === open.page && l.page === open.page + 1 ? open : null;

async function parsePdf(bytes: Bytes): Promise<ParsedDocument> {
  const lib = await pdfjs();
  const pdf = await lib
    .getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 } as any)
    .promise.catch((e: any) => {
      throw new Error(
        e?.name === 'PasswordException' ? 'PDF protégé par mot de passe : déposez une version déverrouillée.' : 'PDF illisible ou endommagé.',
      );
    });
  const pages: Line[][] = [],
    warnings: string[] = [];
  let empty = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i),
      content = await page.getTextContent();
    const items = (content.items as any[])
      .filter((t) => 'str' in t && t.str)
      .map((t) => ({
        s: t.str as string,
        x: t.transform[4] as number,
        y: t.transform[5] as number,
        w: t.width as number,
        h: Math.hypot(t.transform[2], t.transform[3]) || t.height || 10,
        font: t.fontName as string,
      }));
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
    pages.push(
      groups
        .map((g): Line => {
          g.sort((a, b) => a.x - b.x);
          let text = '',
            end = g[0]!.x;
          const cells = [g.find((it) => it.s.trim())?.x ?? g[0]!.x],
            bits = g.filter((it) => it.s.trim()).map((it): Bit => ({ s: it.s, x: it.x, end: it.x + it.w }));
          for (const it of g) {
            const gap = it.x - end;
            if ((text && gap > it.h * 2.2 && it.s.trim()) || (text.endsWith('| ') && it.s.trim() && it.x > cells.at(-1)! + it.h)) cells.push(it.x);
            if (text && ((gap > it.h * 2.2 && it.s.trim()) || (!it.s.trim() && it.w > it.h * 2.2))) text = `${text.replace(/[\s|]+$/, '')} | `;
            else if (text && gap > it.h * 0.18 && !text.endsWith(' ') && !it.s.startsWith(' ')) text += ' ';
            text += text.endsWith('| ') ? it.s.trimStart() : it.s;
            end = it.x + it.w;
          }
          const main = g.reduce((a, b) => (b.s.length > a.s.length ? b : a));
          return {
            text: text.replace(/\s+/g, ' ').replace(/^[\s|]+|[\s|]+$/g, ''),
            y: main.y,
            x: g[0]!.x,
            size: main.h,
            font: g.every((it) => !it.s.trim() || it.font === main.font) ? main.font : null,
            page: i,
            bits,
            cells,
          };
        })
        .filter((l) => l.text && !(isMargin(l.y, page.view) && new RegExp(`(^|\\D)${i}(\\s*(/|sur)\\s*\\d+)?$`).test(l.text)))
        .sort((a, b) => b.y - a.y),
    );
    page.cleanup();
  }
  await pdf.loadingTask.destroy();
  if (empty === pdf.numPages)
    throw new Error('Ce PDF ne contient pas de texte : il s’agit d’une numérisation. Déposez une version avec texte (reconnaissance de caractères).');
  if (empty)
    warnings.push(
      empty > 1
        ? `${empty} pages sans texte exploitable, probablement numérisées ou composées d’images.`
        : 'Une page sans texte exploitable, probablement numérisée ou composée d’images.',
    );

  // En-têtes et pieds de page : lignes répétées à la même hauteur sur la plupart des pages.
  const seen = new Map<string, number>(),
    key = (l: Line) => `${l.text.replace(/\d+/g, '#').toLowerCase()}@${Math.round(l.y / 6)}`;
  for (const p of pages) for (const k of new Set(p.map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
  const lines = pages.flatMap((p) =>
    p.filter((l) => !(pages.length > 2 && seen.get(key(l))! > pages.length * 0.5) && !/^(page\s*)?\d+(\s*(\/|sur)\s*\d+)?$/i.test(l.text)),
  );
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b),
    median = sizes[sizes.length >> 1] ?? 10;
  // La police du corps est celle qui porte le plus de texte. Un intertitre en gras en emploie une autre, sur toute sa ligne.
  const weight = new Map<string | null, number>();
  for (const l of lines) weight.set(l.font, (weight.get(l.font) ?? 0) + l.text.length);
  weight.delete(null);
  const bodyFont = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  // Une ligne qui s'arrête loin de la marge, sans ponctuation, suivie d'une majuscule : un retour voulu (adresse, signature, page de garde), pas une phrase coupée.
  const ends = lines.map((l) => l.bits.at(-1)?.end ?? l.x).sort((a, b) => a - b),
    right = ends[Math.floor(ends.length * 0.9)] ?? 0,
    left = Math.min(...lines.map((l) => l.x)),
    stops = (l: Line, next: Line): boolean =>
      (l.bits.at(-1)?.end ?? right) < right - (right - left) * 0.28 && !/[.!?;:,(«-]$/.test(l.text) && /^[A-ZÀ-Ý]/.test(next.text);

  // Un mot coupé en fin de ligne est recollé ; un mot composé garde son trait d'union.
  const vocabulary = new Set(lines.flatMap((l) => l.text.toLowerCase().split(/[^a-zà-ÿ]+/)));
  const join = (s: string, next: string): string => {
    const left = s.match(/([a-zà-ÿ]+)-$/i)?.[1]?.toLowerCase(),
      right = next.match(/^[a-zà-ÿ]+/)?.[0];
    if (!left || !right) return `${s} ${next}`;
    return vocabulary.has(left + right) || !(vocabulary.has(left) || left.length > 5) ? s.slice(0, -1) + next : s + next;
  };
  const passages: Passage[] = [];
  let section: string | null = null,
    cur: { lines: Line[]; kind: PassageKind } | null = null;
  const flush = () => {
    if (!cur) return;
    const text = cur.lines.reduce((s, l) => (s ? join(s, l.text) : l.text), '');
    passages.push({
      page: cur.lines[0]!.page,
      section,
      kind: cur.kind,
      text: cur.kind === 'liste' ? text.replace(BULLET, '').replace(ORDERED, '') : text,
    });
    cur = null;
  };
  /** Une ligne revenue à la marge, qui commence une phrase après une phrase finie, n'appartient plus à la puce. */
  const leaves = (l: Line, before: Line): boolean => {
    const head = cur!.lines[0]!,
      text = head.bits[1]?.x ?? head.x;
    return (
      l.x < head.x - head.size * 0.5 ||
      (l.x < text - head.size * 0.5 && l.page === before.page && /[.!?;:]$/.test(before.text) && /^[A-ZÀ-Ý«"]/.test(l.text))
    );
  };
  let prev: Line | null = null,
    open: Cut | null = null;
  for (let at = 0; at < lines.length; at++) {
    const l = lines[at]!,
      follows = resume(open, prev, l),
      table = l.text.includes(' | ') && !titled(l) ? tableAt(lines, at, follows?.ref) : null;
    if (table) {
      // Un tableau coupé par la fin de page garde son en-tête, que la page suivante le répète ou non.
      const again = table.goes && normalize(table.rows[0]!.join('|')) === normalize(follows!.head.join('|')),
        head = table.goes ? follows!.head : table.rows[0]!,
        titled = head.every((c) => c.length < 60 && !/^\d+([.,]\d+)?\s*%?$/.test(c)) && head.filter(Boolean).length > 1;
      flush();
      passages.push(
        ...(table.goes && titled
          ? rowsToPassages(again ? table.rows : [head, ...table.rows], section, l.page, true).slice(1)
          : rowsToPassages(table.rows, section, l.page)),
      );
      prev = lines[table.next - 1]!;
      at = table.next - 1;
      open = lines[table.next]?.page === prev.page ? null : { ref: table.ref, head, page: prev.page };
      continue;
    }
    open = null;
    if (/\.{4,}\s*\|?\s*\d+$|(?:\s\.){4,}/.test(l.text)) {
      prev = l;
      continue;
    } // sommaire
    const gap = prev && prev.page === l.page ? prev.y - l.y : 0,
      broken = !prev || gap > l.size * 1.9 || gap < 0 || (cur?.kind === 'texte' && stops(prev, l)),
      after = lines[at + 1],
      below = after?.page === l.page ? l.y - after.y : Infinity;
    const short =
        l.text.length < 90 && !/[.;:,|!?]$/.test(l.text) && /^[A-ZÀ-Ý]/.test(l.text) && !l.text.includes('|') && l.text.split(' ').length > 1,
      apart =
        !!l.font &&
        l.font !== bodyFont &&
        !!after &&
        after.font !== l.font &&
        !/^\d+ ?€|^\(/.test(l.text) &&
        (gap === 0 || gap > l.size * 1.75 || below > l.size * 1.75);
    const near = (x: Line | null | undefined, ok: number) => (x && x.page === l.page && Math.abs(x.y - l.y) < l.size * ok ? x.text : undefined),
      listed = !l.text.includes(' | ') && inOrder(l.text, near(prev, 1.9), near(after, 1.9));
    // « RÈGLEMENT DE LA CONSULTATION », seul sur sa ligne et détaché du texte : un titre, même dans la police du corps.
    const loud =
      l.text.length > 11 &&
      l.text.length < 90 &&
      l.text === l.text.toUpperCase() &&
      /\p{Lu}{3,}[^\p{L}]+\p{Lu}/u.test(l.text) &&
      !/[.;:,!?@|]|\d{4,}/.test(l.text) &&
      (gap <= 0 || gap > l.size * 1.7) &&
      below > l.size * 1.7;
    const big = l.size > median * 1.14 && l.text.length < 110,
      heading = (!listed && titled(l)) || (big && !/[.;,]$/.test(l.text)) || (short && apart) || loud,
      title = passages.at(-1);
    // Un titre écrit sur deux lignes n'en fait qu'un.
    if (
      heading &&
      big &&
      title?.kind === 'titre' &&
      !cur &&
      prev?.page === l.page &&
      Math.abs(prev.size - l.size) < 0.5 &&
      gap < l.size * 1.7 &&
      /^[a-zà-ÿ(]/.test(l.text)
    ) {
      title.text = `${title.text} ${l.text}`;
      title.section = section = title.text;
    } else if (heading) {
      flush();
      section = l.text;
      passages.push({ page: l.page, section, kind: 'titre', text: l.text });
    } else if (l.text.includes(' | ')) {
      flush();
      passages.push({ page: l.page, section, kind: 'tableau', text: l.text });
    } else if (listed || BULLET.test(l.text)) {
      flush();
      cur = { lines: [l], kind: 'liste' };
    }
    // En-tête d'un message : expéditeur, date et objet restent séparés, au lieu de former une phrase.
    else if (MAIL.test(l.text) && [prev, after].some((x) => x?.page === l.page && MAIL.test(x.text))) {
      flush();
      cur = { lines: [l], kind: 'texte' };
      flush();
    } else if (
      cur &&
      !(cur.kind === 'liste' && leaves(l, prev!)) &&
      !(broken && prev?.page === l.page) &&
      !(prev?.page !== l.page && /[.!?:]$/.test(prev!.text))
    )
      cur.lines.push(l);
    else {
      flush();
      cur = { lines: [l], kind: 'texte' };
    }
    prev = l;
  }
  flush();
  return { passages, pages: pdf.numPages, warnings };
}
