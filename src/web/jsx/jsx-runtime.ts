/**
 * Typographie française au rendu : espaces insécables devant « : ; ? ! % € » et à l'intérieur des guillemets.
 * Appliquée ici plutôt que dans chaque texte, y compris ceux que saisissent les utilisateurs ; les données ne changent pas.
 */
import { Fragment, jsx as create, jsxs as createMany } from 'react/jsx-runtime';

const RAW = new Set<unknown>(['style', 'script', 'code', 'pre', 'textarea']);
/** L'espace fine des milliers disparaît presque dans Roboto : l'espace insécable garde les nombres lisibles. */
const wide = (s: string): string => (s.includes('\u202f') ? s.replace(/\u202f/g, '\u00a0') : s);
export const typo = (raw: string): string => {
  const s = wide(raw);
  return s.includes(' ')
    ? s
        .replace(/« (?=\S)/g, '«\u00a0')
        .replace(/ (?=[»:;?!%€](?:[\s.,;:)»…]|$))/g, '\u00a0')
        .replace(/(\d) (?=(?:j|h|mois|ans?|pt)\b)/g, '$1\u00a0')
        .replace(
          /(\d|1er) (janv\.|févr\.|mars|avr\.|avril|mai|juin|juil\.|juillet|août|sept\.|oct\.|nov\.|déc\.|janvier|février|septembre|octobre|novembre|décembre)(?: (?=\d{4}))?/g,
          (m) => m.replace(/ /g, '\u00a0'),
        )
    : s;
};
const tidy = (type: unknown, props: any): any => {
  const c = props?.children;
  if (c === undefined || RAW.has(type)) return props;
  if (typeof c === 'string') {
    const t = typo(c);
    return t === c ? props : { ...props, children: t };
  }
  if (Array.isArray(c) && c.some((x) => typeof x === 'string' && /[ \u202f]/.test(x)))
    return { ...props, children: c.map((x) => (typeof x === 'string' ? typo(x) : x)) };
  return props;
};
export const jsx: typeof create = (type, props, key) => create(type, tidy(type, props), key);
export const jsxs: typeof createMany = (type, props, key) => createMany(type, tidy(type, props), key);
export { Fragment };
export type { JSX } from 'react/jsx-runtime';
