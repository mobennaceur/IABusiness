/** Ce qu'un modèle écrit doit se retrouver dans ce qu'il a lu. Contrôle des chiffres, des dates et des mots porteurs. Calcul pur. */
import { findDates } from '@shared/dates.ts';
import { WORD_NUM } from './analysis/values.ts';
import { containment, normalize, stems } from './text.ts';

const NUMBER = /(?<![\p{L}\d.,/-])\d{1,3}(?:[  \u00A0\u202F]\d{3})+(?:,\d+)?|(?<![\p{L}\d.,/-])\d+(?:[.,]\d+)?/gu,
  UNIT = /^\s?(%|€|\$|k€|M€|millions?|milliers?|h\b|heures?|min\b|minutes?|jours?|semaines?|mois|ans?\b|années?|points?|pages?|Go\b|To\b)/i;
const valueOf = (s: string): number => +s.replace(/[\s\u00A0\u202F]/g, '').replace(',', '.');
/** Nombres d'un texte, écrits en chiffres ou en lettres. Un prix « 1 250 000 » compte pour un seul nombre. */
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(NUMBER)) {
    const v = valueOf(m[0]);
    if (Number.isFinite(v)) out.add(v);
  }
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) out.add(+m[0]);
  for (const w of normalize(text).split(/[^a-z-]+/)) if (w in WORD_NUM && w !== 'un' && w !== 'une') out.add(WORD_NUM[w]!);
  return out;
}
/**
 * Chiffres et dates d'une réponse absents des lectures sur lesquelles elle s'appuie. Un pourcentage se reconnaît dans un taux (0,32 pour 32 %),
 * un montant en millions dans sa valeur entière. Un petit compte sans unité (« 5 tâches ») est laissé : il se vérifie d'un coup d'œil.
 */
export function unsupported(answer: string, seen: string): string[] {
  const text = answer.replace(/\[\d{1,3}\]/g, ' ').replace(/\b[A-Z]{1,5}-?\d[\w-]*/g, ' '),
    dates = findDates(text),
    out: string[] = [];
  let rest = text;
  for (const d of dates) {
    rest = rest.replace(d.text, ' ');
    if (!seen.includes(d.day) && !findDates(seen).some((x) => x.day === d.day || x.until === d.day)) out.push(d.text);
  }
  const known = [...numbersIn(seen)];
  for (const m of rest.matchAll(NUMBER)) {
    const v = valueOf(m[0]),
      after = rest.slice(m.index + m[0].length).replace(/^[\u00A0\u202F]/, ' '),
      unit = after.match(UNIT)?.[1] ?? '',
      big = /^M€|^millions?/i.test(unit) ? 1e6 : /^k€|^milliers?/i.test(unit) ? 1e3 : 1;
    if ((!unit && v <= 12) || (!unit && v >= 1990 && v <= 2100 && seen.includes(String(v)))) continue;
    const near = (x: number) =>
      Math.abs(x - v * big) <= (big > 1 ? 0.051 * big : 1e-9) ||
      (unit === '%' && Math.abs(x * 100 - v) < 0.51) ||
      (unit !== '%' && !Number.isInteger(x) && Math.abs(Math.round(x * 10) / 10 - v) < 1e-9);
    if (!known.some(near)) out.push(`${m[0]}${unit ? ` ${unit}` : ''}`);
  }
  return [...new Set(out)];
}
/** Une reformulation tient à sa source si tous ses nombres y sont et si une part suffisante de ses mots porteurs s'y retrouve. */
export function faithful(text: string, source: string): boolean {
  const known = numbersIn(source);
  for (const v of numbersIn(text)) if (!known.has(v)) return false;
  const w = stems(text).filter((x) => !/^\d/.test(x));
  return !w.length || containment(w, new Set(stems(source))) >= 0.3;
}
