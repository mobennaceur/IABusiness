/** Traitement de texte français, sans dépendance : normalisation, phrases, racines, similarité. */

export const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
/** Espaces resserrés avant toute lecture par expressions : une ligne de mille espaces ferait sinon calculer pendant des minutes. */
export const tidy = <T extends { text: string }>(p: T): T =>
  /\s{2,}/.test(p.text) ? { ...p, text: p.text.replace(/[ \t\u00a0\u202f]{2,}/g, ' ').replace(/\s*\n\s*/g, '\n') } : p;
export const squash = (s: string): string =>
  normalize(s)
    .replace(/[^a-z0-9%€]+/g, ' ')
    .trim();

const STOP = new Set(
  'a afin ainsi alors apres au aucun aussi autre autres aux avant avec avoir bien c ca car ce cela ces cet cette ceux chacun chaque chez ci comme comment d dans de des du depuis deux doit doivent donc dont elle elles en encore entre est et etc etre eu fait faire fois il ils j je jusqu l la le les leur leurs lors lorsque lui m ma mais meme mes moins n ne ni nos notre nous on ont ou par pas pendant peu peut peuvent plus pour pourra pourquoi quand que quel quelle quelles quels qui quoi s sa sans se sera seront ses si soit son sont sous sur t ta tel telle telles tels tes toujours tous tout toute toutes tres un une vers via votre vos y the of and to in for is be shall must with or an as by at from this that are it'.split(
    ' ',
  ),
);
/** Racine approchée : suffit pour rapprocher « migration », « migrer » et « migrés ». */
export function stem(w: string): string {
  if (w.length < 5 || /\d/.test(w)) return w.replace(/(s|x)$/, '');
  return w
    .replace(/(issements?|issantes?|issants?)$/, '')
    .replace(
      /(ations?|ateurs?|atrices?|itions?|ements?|ments?|ances?|ences?|ables?|ibles?|ismes?|istes?|ites?|ives?|ifs?|euses?|eurs?|eux|elles?|els?|ales?|aux|ees?|es|er|ez|ent|ant|ants|ante|antes|ir|is|it|e|s|x)$/,
      '',
    );
}
export const words = (s: string): string[] =>
  normalize(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
export const stems = (s: string): string[] =>
  words(s)
    .map(stem)
    .filter((w) => w.length > 1);

const ABBR = /\b(?:M|MM|Mme|Dr|art|cf|ex|env|réf|ref|n°|p|pp|tél|min|max|approx|St|Ste|Sté|vs|al)\.$/i;
/** Découpe un passage en phrases, en respectant les abréviations et les numéros de section. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  const re = /[.!?;](?=\s+[A-ZÀÂÉÈÊÎÔÛÇ«"'\d-])|\n+/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m[0].startsWith('\n') ? m.index : m.index + 1;
    const chunk = text.slice(start, end).trim();
    // « Articles L. 2124-1, R. 2124-3 et R. 2161-21 » : la lettre d'un code ne ferme pas la phrase.
    if (
      !m[0].startsWith('\n') &&
      (ABBR.test(chunk) || /^\d+(\.\d+)*\.$/.test(chunk) || (/(?:^|[\s(])[LRDA]\.$/.test(chunk) && /^\s+\d/.test(text.slice(end, end + 4))))
    )
      continue;
    if (chunk) out.push(chunk);
    start = m.index + m[0].length;
  }
  const last = text.slice(start).trim();
  if (last) out.push(last);
  return out;
}
export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const A = new Set(a),
    B = new Set(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
}
/** Part des racines de `needle` présentes dans `hay`. */
export function containment(needle: string[], hay: Set<string>): number {
  const N = new Set(needle);
  if (!N.size) return 0;
  let n = 0;
  for (const x of N) if (hay.has(x)) n++;
  return n / N.size;
}
/** Vérifie qu'un extrait cité figure bien dans un texte, à la ponctuation et aux espaces près. */
export function quoteFound(excerpt: string, text: string): boolean {
  const q = squash(excerpt),
    t = squash(text);
  if (q.length < 8) return false;
  if (t.includes(q)) return true;
  const parts = excerpt
    .split(/\s*(?:\[\.\.\.\]|…|\.\.\.)\s*/)
    .map(squash)
    .filter((p) => p.length > 12);
  return parts.length > 1 && parts.every((p) => t.includes(p));
}
export function truncate(s: string, max: number): string {
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1),
    at = cut.lastIndexOf(' '),
    end = at > max * 0.6 ? at : max - 1,
    comma = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf(' ; '));
  // Un reste de proposition entamée (« , 72… ») n'apporte rien : on coupe avant.
  return `${cut.slice(0, comma > max * 0.55 && end - comma < 18 ? comma : end).replace(/[\s,;:.('«-]+$/, '')}…`;
}
export const has = (norm: string, terms: readonly string[]): string[] => terms.filter((t) => matcher(t).test(norm));
const cache = new Map<string, RegExp>();
/** Expression sur texte normalisé : début de mot exigé, fin libre si le terme se termine par « * ». */
export function matcher(term: string): RegExp {
  let re = cache.get(term);
  if (!re) {
    const open = term.endsWith('*'),
      body = (open ? term.slice(0, -1) : term).replace(/[.+?^${}()|[\]\\/]/g, '\\$&');
    re = new RegExp(`(?<![a-z0-9])${body}${open ? '' : '(?:s|x)?(?![a-z0-9])'}`);
    cache.set(term, re);
  }
  return re;
}

/** Texte lisible d'un contenu en Markdown : ni dièses, ni barres de tableau, ni lignes de séparation. */
export const plainText = (md: string): string =>
  md
    .replace(/\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?/g, ' ')
    .replace(/(^|\s)#{1,6}\s+/g, '$1')
    .replace(/\s*\|\s*\|\s*/g, '. ')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/(^|\s)[-*]\s+/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/^[,.\s]+|[,\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
