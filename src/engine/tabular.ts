/** Lecture d'un tableau, d'où qu'il vienne : classeur, CSV, tableau d'un document Word ou d'une présentation. Reconnaissance des colonnes et contrôle des valeurs. */
import type { Column, ImportDef } from '@shared/imports.ts';
import { all, attr, kids, openZip, readRels, readXml, TREE_DOCUMENT, type XEl } from './documents/ooxml.ts';
import { extension, lighten } from './documents/parse.ts';
import { normalize } from './text.ts';
import { readWorkbook, type CellValue } from './xlsx.ts';

export interface Table {
  name: string;
  rows: CellValue[][];
}
/** Texte d'un CSV : UTF-8, ou l'encodage historique des tableurs français quand l'UTF-8 ne s'y lit pas. */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\ufeff/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
export function parseCsv(text: string): string[][] {
  const first =
      text
        .slice(0, 4000)
        .split(/\r?\n/)
        .find((l) => l.trim()) ?? '',
    sep = [';', '\t', ','].map((c) => ({ c, n: first.split(c).length })).sort((a, b) => b.n - a.n)[0]!.c,
    rows: string[][] = [[]];
  let cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (ch === sep) {
      rows.at(-1)!.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      rows.at(-1)!.push(cell.trim());
      cell = '';
      rows.push([]);
    } else if (ch !== '\r') cell += ch;
  }
  rows.at(-1)!.push(cell.trim());
  if (rows.length > 100_000) throw new Error('Fichier refusé : plus de 100 000 lignes.');
  return rows.filter((r) => r.some((x) => x));
}
const words = (e: XEl, tag: string, para: string): string =>
  all(e, para)
    .map((p) =>
      all(p, tag)
        .map((t) => t.textContent ?? '')
        .join(''),
    )
    .join('\n')
    .trim();
export async function readTables(name: string, bytes: Uint8Array): Promise<Table[]> {
  const ext = extension(name);
  if (ext === 'csv' || ext === 'txt') return [{ name, rows: parseCsv(decodeText(bytes)) }];
  if (ext === 'xlsx') return (await readWorkbook(bytes)).filter((s) => s.rows.length);
  if (ext === 'docx') {
    const zip = await openZip(bytes, TREE_DOCUMENT),
      doc = await readXml(zip, 'word/document.xml', lighten);
    return all(doc, 'w:tbl').map((t, i) => ({
      name: `Tableau ${i + 1}`,
      rows: kids(t, 'w:tr').map((r) => kids(r, 'w:tc').map((c) => words(c, 'w:t', 'w:p'))),
    }));
  }
  if (ext === 'pptx') {
    const zip = await openZip(bytes, TREE_DOCUMENT),
      rels = await readRels(zip, 'ppt/presentation.xml'),
      pres = await readXml(zip, 'ppt/presentation.xml'),
      out: Table[] = [];
    for (const [i, s] of all(pres, 'p:sldId').entries()) {
      const part = rels.get(attr(s, 'r:id') ?? '')?.target,
        doc = part ? await readXml(zip, part) : null;
      for (const t of all(doc, 'a:tbl'))
        out.push({ name: `Diapositive ${i + 1}`, rows: kids(t, 'a:tr').map((r) => kids(r, 'a:tc').map((c) => words(c, 'a:t', 'a:p'))) });
    }
    return out;
  }
  if (ext === 'pdf') throw new Error('Un PDF ne garde pas la structure d’un tableau. Exportez ces données en Excel ou en CSV.');
  throw new Error(`Format .${ext} non pris en charge : Excel, CSV, Word ou PowerPoint attendu.`);
}

/* ---------- Colonnes ---------- */
const key = (s: unknown) =>
  normalize(String(s ?? ''))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
/** Rapproche les en-têtes trouvés des colonnes attendues : intitulé exact, puis alias, puis en-tête qui contient l'alias. */
export function guessMapping(headers: string[], columns: Column[]): Record<string, number> {
  const found = headers.map(key),
    out: Record<string, number> = {},
    taken = new Set<number>();
  const pick = (test: (h: string, c: Column) => boolean) => {
    for (const c of columns) {
      if (out[c.key] !== undefined) continue;
      const i = found.findIndex((h, n) => h && !taken.has(n) && test(h, c));
      if (i >= 0) {
        out[c.key] = i;
        taken.add(i);
      }
    }
  };
  pick((h, c) => h === key(c.label));
  pick((h, c) => c.aliases.some((a) => h === key(a)));
  pick((h, c) => c.aliases.some((a) => key(a).length > 3 && h.includes(key(a))));
  return out;
}
/** Tableau et ligne d'en-têtes qui correspondent le mieux à ce qu'on attend. */
export function locate(tables: Table[], def: ImportDef): { table: Table; at: number; score: number } | null {
  let best: { table: Table; at: number; score: number } | null = null;
  for (const table of tables)
    for (let at = 0; at < Math.min(12, table.rows.length); at++) {
      const score = Object.keys(
        guessMapping(
          table.rows[at]!.map((x) => String(x ?? '')),
          def.columns,
        ),
      ).length;
      if (score > (best?.score ?? 0)) best = { table, at, score };
    }
  return best;
}
const EXCEL_DAY = 86_400_000,
  isBlank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && !v.trim());
export function readDate(v: CellValue): string | null {
  if (typeof v === 'number') return v > 20_000 && v < 80_000 ? new Date(Math.round((v - 25_569) * EXCEL_DAY)).toISOString().slice(0, 10) : null;
  const s = String(v).trim(),
    iso = s.match(/^(\d{4})-(\d\d)-(\d\d)/),
    fr = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d\d)$/),
    d = iso
      ? `${iso[1]}-${iso[2]}-${iso[3]}`
      : fr
        ? `${fr[3]!.length === 2 ? `20${fr[3]}` : fr[3]}-${fr[2]!.padStart(2, '0')}-${fr[1]!.padStart(2, '0')}`
        : null;
  return d && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d ? d : null;
}
export function readNumber(v: CellValue): number | null {
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[\s\u00a0\u202f€$%]|eur(?:os?)?|ht\b/gi, ''),
    k = /^[-+]?[\d.,]+k$/i.test(s) ? 1000 : /^[-+]?[\d.,]+m$/i.test(s) ? 1e6 : 1,
    raw = s.replace(/[km]$/i, '');
  if (!/^[-+]?[\d.,]+$/.test(raw)) return null;
  // Virgule décimale à la française ; un point suivi de trois chiffres est un séparateur de milliers.
  const n = Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, '') : raw);
  return Number.isNaN(n) ? null : n * k;
}
/** Convertit une cellule selon le type attendu. L'erreur dit ce qui était attendu et ce qui a été lu. */
export function convert(v: CellValue, c: Column): { value: unknown; error?: string } {
  if (isBlank(v)) return c.required ? { value: null, error: `${c.label} : valeur absente` } : { value: null };
  const text = String(v).trim(),
    bad = (wanted: string) => ({ value: null, error: `${c.label} : ${wanted} attendu, « ${text.slice(0, 40)} » lu` });
  switch (c.type) {
    case 'nombre': {
      const n = readNumber(v);
      return n === null || (c.min !== undefined && n < c.min) || (c.max !== undefined && n > c.max)
        ? bad(`nombre${c.min !== undefined || c.max !== undefined ? ` entre ${c.min ?? 0} et ${c.max ?? 'plus'}` : ''}`)
        : { value: n };
    }
    case 'date': {
      const d = readDate(v);
      return d ? { value: d } : bad('date JJ/MM/AAAA');
    }
    case 'courriel': {
      const m = text.toLowerCase();
      return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m) ? { value: m } : bad('adresse de courriel');
    }
    case 'liste':
      return {
        value: [
          ...new Set(
            text
              .split(/[;|\n]|,(?!\d)/)
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ].slice(0, 60),
      };
    case 'ouinon': {
      const n = key(text);
      return /^(oui|o|vrai|true|1|x|yes|actif|active)$/.test(n)
        ? { value: true }
        : /^(non|n|faux|false|0|no|inactif)$/.test(n)
          ? { value: false }
          : bad('oui ou non');
    }
    case 'choix': {
      const n = key(text),
        hit = Object.entries(c.options!).find(([k, o]) => key(k) === n || key(o.label) === n || (o.aliases ?? []).some((a) => key(a) === n));
      return hit
        ? { value: hit[0] }
        : bad(
            `${Object.values(c.options!)
              .map((o) => o.label)
              .join(', ')}`,
          );
    }
    default: {
      const max = c.type === 'long' ? 8000 : 300;
      return text.length > max ? { value: null, error: `${c.label} : ${max} caractères au plus, ${text.length} lus` } : { value: text };
    }
  }
}
export const isEmptyRow = (r: CellValue[] | undefined): boolean => !r || r.every(isBlank);
export { key as headerKey };
