const EUR0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const NUM = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const COMPACT = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
export const euros = (n: number | null | undefined): string => (n === null || n === undefined || Number.isNaN(n) ? '' : EUR0.format(Math.round(n)));
/** Montant exact, en centimes : « 1 234,56 € ». */
export const cents = (n: number | null | undefined): string =>
  n === null || n === undefined ? '' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(n) / 100);
export const eurosCompact = (n: number | null | undefined): string => (n === null || n === undefined ? '' : `${COMPACT.format(n)} €`);
export const num = (n: number | null | undefined, digits = 1): string =>
  n === null || n === undefined ? '' : digits === 1 ? NUM.format(n) : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(n);
export const days = (n: number | null | undefined): string => (n === null || n === undefined ? '' : `${NUM.format(n)} j`);
export const pct = (ratio: number | null | undefined, digits = 0): string =>
  ratio === null || ratio === undefined || Number.isNaN(ratio)
    ? ''
    : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(ratio * 100)} %`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${NUM.format(n)} ${Math.abs(n) < 2 ? one : many}`;
/** Volume chiffré, en clair : 5 et « par fonction » donnent « 5 fonctions » ; 171 et « % de la réalisation » donnent « sur 171 j de réalisation ». */
export function workload(quantity: number, driver: string): string {
  // « 11 bases Oracle » : un nom de produit garde sa casse, quelle que soit celle du catalogue.
  const d = driver
    .replace(/\s*\(.*\)$/, '')
    .trim()
    .replace(/\boracle\b/i, 'Oracle')
    .replace(/\bsql server\b/i, 'SQL Server')
    .replace(/\bpostgres(?:ql)?\b/i, 'PostgreSQL')
    .replace(/\bmysql\b/i, 'MySQL');
  if (d.startsWith('%')) return `sur ${NUM.format(quantity)} j de ${d.replace(/^%\s*(de la |du |de l’|d’|de )?/, '')}`;
  const [first = '', ...rest] = d
      .replace(/^par\s+/, '')
      .replace(/ et par /g, ' par ')
      .split(' '),
    many = quantity >= 2 && !/[sxz]$/.test(first);
  return first === 'forfait' ? 'forfait' : [NUM.format(quantity), many ? `${first}s` : first, ...rest].join(' ');
}
export const fileSize = (n: number): string =>
  n < 1024 ? `${n} o` : n < 1_048_576 ? `${NUM.format(n / 1024)} Ko` : `${NUM.format(n / 1_048_576)} Mo`;
export const round = (n: number, d = 2): number => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
/** Montant d'une ligne de chiffrage, à l'euro. Le montant du mois est arrondi avant d'être multiplié par la durée : les montants affichés s'additionnent alors jusqu'au total. */
export const lineAmount = (l: { days: number; dailyRate: number | null; nature: string }, months: number): number =>
  Math.round(Number((l.days * (l.dailyRate ?? 0)).toFixed(4))) * (l.nature === 'recurrent' ? months : 1);
export const fullName = (u: { firstName: string; lastName: string } | null | undefined): string => (u ? `${u.firstName} ${u.lastName}` : '');
/** « d'Élodie Bastide », « de Marc Delattre » : à écrire devant le nom d'une personne. */
export const ofName = (name: string): string => {
  const s = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /^(?:[aeiouh]|y(?![aeiou]))/.test(s) ? `d’${name}` : `de ${name}`;
};
export const listFr = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items.at(-1)}`);
/** « la Régie », « de l’Agence », « aux Ateliers » : article déduit du premier mot d'un nom d'organisation. */
export function withArticle(name: string, form: 'le' | 'de' | 'a' = 'le'): string {
  const first =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/[\s-]/)[0] ?? '';
  if (
    /^(regie|cooperative|banque|mutuelle|caisse|ville|region|societe|compagnie|chambre|direction|fondation|federation|metropole|communaute|centrale|maison|clinique)$/.test(
      first,
    )
  )
    return { le: `la ${name}`, de: `de la ${name}`, a: `à la ${name}` }[form];
  if (/^(agence|assemblee|association|academie|universite|office|ordre|hopital|institut|union)$/.test(first))
    return { le: `l’${name}`, de: `de l’${name}`, a: `à l’${name}` }[form];
  if (/^(hopitaux|laiteries|ateliers|assurances|energies|transports|archives|editions|magasins|chantiers|etablissements|autoroutes)$/.test(first))
    return { le: `les ${name}`, de: `des ${name}`, a: `aux ${name}` }[form];
  if (/^(port|groupe|syndicat|conseil|centre|ministere|departement|musee|cabinet|reseau|tribunal|rectorat)$/.test(first))
    return { le: `le ${name}`, de: `du ${name}`, a: `au ${name}` }[form];
  return { le: name, de: /^[aeiouyh]/.test(first) ? `d’${name}` : `de ${name}`, a: `à ${name}` }[form];
}
export const capitalize = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** Minuscule initiale, sauf devant un sigle ou un nom composé de capitales. */
export const lcFirst = (s: string): string =>
  s.length > 1 && s[1] === s[1]!.toLowerCase() && /[a-zà-ÿ'’ ]/.test(s[1]!) ? s[0]!.toLowerCase() + s.slice(1) : s;

/** Intitulé d'un constat repris dans une phrase : « Sites : 5 » devient « 5 sites », « Hébergeur : certifié ISO 27001 » devient « hébergeur certifié ISO 27001 ». */
export function phrase(title: string): string {
  const v = title.match(/^(.+?) : ([\d\s\u00a0\u202f.,]+)$/);
  if (v) return `${v[2]!.trim()} ${lcFirst(v[1]!)}`;
  return lcFirst(title)
    .replace(/^(.{2,48}?) : (?=\p{Ll})/u, '$1 ')
    .replace(/…$/, '');
}
