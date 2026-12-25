/** Dates métier. Les jours sont des chaînes AAAA-MM-JJ, sans fuseau ; les horodatages sont en ISO 8601 UTC. */

export type Day = string;
const DAY_MS = 86_400_000;

/** Les échéances d'un dossier s'entendent à l'heure de Paris, où que se trouvent la personne et la machine : une offre remise depuis Abidjan ou Alger suit la même horloge. */
const PARIS = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour12: false, ...o });
const P_DAY = PARIS({ year: 'numeric', month: '2-digit', day: '2-digit' }),
  P_TIME = PARIS({ hour: '2-digit', minute: '2-digit' });
export const toDay = (d: Date): Day => P_DAY.format(d).split('/').reverse().join('-');
export const today = (): Day => toDay(new Date());
export const dayOf = (iso: string): Day => (iso.length === 10 ? iso : toDay(new Date(iso)));
const utc = (d: Day) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fromUtc = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

export const addDays = (d: Day, n: number): Day => fromUtc(utc(d) + n * DAY_MS);
export const diffDays = (a: Day, b: Day): number => Math.round((utc(b) - utc(a)) / DAY_MS);
/** Même quantième, `n` mois plus tard ; ramené à la fin du mois quand il n'existe pas. */
export function addMonths(d: Day, n: number): Day {
  const [y, m, j] = d.split('-').map(Number) as [number, number, number],
    total = y * 12 + m - 1 + n,
    year = Math.floor(total / 12),
    month = total - year * 12,
    last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(j, last)).padStart(2, '0')}`;
}
export const monthsBetween = (a: Day, b: Day): number =>
  (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
export const minDay = (a: Day, b: Day): Day => (a < b ? a : b);
export const maxDay = (a: Day, b: Day): Day => (a > b ? a : b);

/** Dimanche de Pâques (algorithme de Meeus). */
function easter(year: number): Day {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100,
    d = Math.floor(b / 4),
    e = b % 4;
  const f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31),
    day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
const holidayCache = new Map<number, Set<Day>>();
/** Jours fériés légaux en France métropolitaine. */
export function holidays(year: number): Set<Day> {
  let set = holidayCache.get(year);
  if (!set) {
    const e = easter(year);
    set = new Set([
      `${year}-01-01`,
      addDays(e, 1),
      `${year}-05-01`,
      `${year}-05-08`,
      addDays(e, 39),
      addDays(e, 50),
      `${year}-07-14`,
      `${year}-08-15`,
      `${year}-11-01`,
      `${year}-11-11`,
      `${year}-12-25`,
    ]);
    holidayCache.set(year, set);
  }
  return set;
}
export function isBusinessDay(d: Day): boolean {
  const w = new Date(utc(d)).getUTCDay();
  return w !== 0 && w !== 6 && !holidays(+d.slice(0, 4)).has(d);
}
export function nextBusinessDay(d: Day): Day {
  while (!isBusinessDay(d)) d = addDays(d, 1);
  return d;
}
export function previousBusinessDay(d: Day): Day {
  while (!isBusinessDay(d)) d = addDays(d, -1);
  return d;
}
/** Ajoute n jours ouvrés (n peut être négatif). */
export function addBusinessDays(d: Day, n: number): Day {
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(Math.round(n));
  d = step > 0 ? nextBusinessDay(d) : previousBusinessDay(d);
  while (left > 0) {
    d = addDays(d, step);
    if (isBusinessDay(d)) left--;
  }
  return d;
}
/** Jours ouvrés entre a (exclu) et b (inclus) ; négatif si b précède a. */
export function businessDaysBetween(a: Day, b: Day): number {
  if (a === b) return 0;
  if (b < a) return -businessDaysBetween(b, a);
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (isBusinessDay(d)) n++;
  return n;
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...o });
const F_SHORT = fmt({ day: 'numeric', month: 'short' }),
  F_DM = fmt({ day: '2-digit', month: '2-digit' }),
  F_MONTH = fmt({ month: 'short' }),
  F_MONTH_YEAR = fmt({ month: 'long', year: 'numeric' });
/** « déc. », ou « décembre 2026 » en entier, pour un mois écrit AAAA-MM. */
export const monthLabel = (month: string, long = false): string =>
  (long ? F_MONTH_YEAR : F_MONTH).format(new Date(`${month.slice(0, 7)}-01T00:00:00Z`));
const F_MEDIUM = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const F_LONG = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const F_FULL = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
const F_NUM = fmt({ day: '2-digit', month: '2-digit', year: 'numeric' });
export function formatDay(d: Day | null | undefined, style: 'court' | 'moyen' | 'plein' | 'long' | 'num' | 'jm' = 'moyen'): string {
  if (!d) return '';
  const day = dayOf(d),
    text = (
      style === 'jm'
        ? F_DM
        : style === 'court'
          ? F_SHORT
          : style === 'long'
            ? F_LONG
            : style === 'plein'
              ? F_FULL
              : style === 'num'
                ? F_NUM
                : F_MEDIUM
    ).format(new Date(utc(day)));
  return !['num', 'jm'].includes(style) && day.endsWith('-01') ? text.replace(/(^|\s)1(?=\s)/, '$11er') : text;
}
/** « 17:00 » → « 17 h », « 09:30 » → « 9 h 30 », en espaces insécables. */
export const formatTime = (t: string): string => {
  const [h, m] = t.split(':');
  return `${+h!}\u00a0h${m && m !== '00' ? `\u00a0${m}` : ''}`;
};
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  if (iso.length === 10) return formatDay(iso);
  return `${formatDay(toDay(new Date(iso)))} à ${formatTime(timeOf(iso))}`;
}
/** Vrai quand l'horloge de la personne n'affiche pas l'heure de Paris à cet instant : l'écran le précise alors. */
export const awayFromParis = (iso: string): boolean => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` !== timeOf(iso);
};
/** Compte à rebours lisible : « J-12 », « Aujourd'hui », « Dépassée de 3 j ». */
export function countdown(due: string | null | undefined, from: Day = today()): string {
  if (!due) return 'Sans échéance';
  const n = diffDays(from, dayOf(due));
  return n > 0 ? `J-${n}` : n === 0 ? 'Aujourd’hui' : `Dépassée de ${-n} j`;
}

const MONTHS: Record<string, number> = {
  janvier: 1,
  fevrier: 2,
  mars: 3,
  avril: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
};
const strip = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
export interface FoundDate {
  day: Day;
  time?: string;
  index: number;
  text: string;
  /** « Du 10 au 12 février » : dernier jour de la période que cette date ouvre. */ until?: Day;
}
const WEEK = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
/** « D'ici vendredi 8 janvier » : l'année se déduit d'une date voisine du même dossier, à quatre mois au plus. Le jour de la semaine, s'il est écrit, doit tomber juste. */
function nearestYear(month: number, date: number, week: string | undefined, near: readonly Day[]): number | null {
  const years = new Set(near.flatMap((d) => [+d.slice(0, 4) - 1, +d.slice(0, 4), +d.slice(0, 4) + 1]));
  let best: number | null = null,
    gap = 120;
  for (const y of years) {
    const at = utc(`${y}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`);
    if (Number.isNaN(at) || (week && WEEK[new Date(at).getUTCDay()] !== week)) continue;
    const away = Math.min(...near.map((d) => Math.abs(utc(d) - at) / 86_400_000));
    if (away < gap) {
      gap = away;
      best = y;
    }
  }
  return best;
}
/** Dates écrites en français dans un texte : « vendredi 22 janvier 2027 à 12h00 », « 22/01/2027 ». Avec des dates voisines, une date sans année est lue aussi. */
export function findDates(text: string, near: readonly Day[] = []): FoundDate[] {
  const s = strip(text),
    out: FoundDate[] = [],
    opened: number[] = [];
  const time = String.raw`(?:\s*(?:,|-|–)?\s*(?:a|avant|jusqu'a|jusqu’a)?\s*(\d{1,2}|midi|minuit)(?:(?<=midi|minuit)|\s*(?:h|:)\s*(\d{2})?))?`;
  const push = (y: number, m: number, d: number, h: string | undefined, mn: string | undefined, index: number, len: number) => {
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return;
    const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (fromUtc(utc(day)) !== day) return;
    // Minuit ferme la journée annoncée : « le 15 janvier à minuit » laisse encore tout le 15.
    if (h === 'midi' || h === 'minuit') {
      out.push({ day, time: h === 'midi' ? '12:00' : '23:59', index, text: text.slice(index, index + len).trim() });
      return;
    }
    out.push({
      day,
      time: h !== undefined && +h < 24 ? `${h.padStart(2, '0')}:${mn ?? '00'}` : undefined,
      index,
      text: text.slice(index, index + len).trim(),
    });
  };
  for (const m of s.matchAll(new RegExp(String.raw`(\d{1,2})(?:er)?\s+(${Object.keys(MONTHS).join('|')})\s+(\d{4})` + time, 'g')))
    push(+m[3]!, MONTHS[m[2]!]!, +m[1]!, m[4], m[5], m.index!, m[0].length);
  // « Du 10 au 12 février 2027 », « entre le 28 février et le 3 mars 2027 » : le premier jour emprunte à la seconde date ce qu'il ne dit pas.
  const names = Object.keys(MONTHS).join('|'),
    week = '(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+)?';
  for (const m of s.matchAll(
    new RegExp(
      String.raw`\b(?:du|entre le)\s+${week}(\d{1,2})(?:er)?(?:\s+(${names}))?\s+(?:au|et le)\s+${week}\d{1,2}(?:er)?\s+(${names})\s+(\d{4})`,
      'g',
    ),
  )) {
    const to = MONTHS[m[3]!]!,
      from = m[2] ? MONTHS[m[2]]! : to;
    push(
      +m[4]! - (from > to ? 1 : 0),
      from,
      +m[1]!,
      undefined,
      undefined,
      m.index! + m[0].search(/\d/),
      m[2] ? m[0].indexOf(m[2]) + m[2].length - m[0].search(/\d/) : m[1]!.length,
    );
    opened.push(m.index! + m[0].length);
  }
  // « Soutenances : 17 et 18 février 2027 », « les 3, 4 et 5 mars 2027 » : le premier jour emprunte aussi à la date qui ferme la suite.
  for (const m of s.matchAll(
    new RegExp(
      String.raw`(?<![\d/,.]|page |p\. |lot |lots |article )(\d{1,2})(?:er)?((?:\s*,\s*\d{1,2}(?:er)?)*)\s*(?:et|ou|-|–)\s*(\d{1,2})(?:er)?\s+(${names})\s+(\d{4})`,
      'g',
    ),
  )) {
    if (+m[1]! >= +m[3]!) continue;
    push(+m[5]!, MONTHS[m[4]!]!, +m[1]!, undefined, undefined, m.index!, m[1]!.length);
    if (!/\bou\b/.test(m[0])) opened.push(m.index! + m[0].length);
  }
  for (const m of s.matchAll(new RegExp(String.raw`\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b` + time, 'g')))
    push(+m[3]!, +m[2]!, +m[1]!, m[4], m[5], m.index!, m[0].length);
  // « 12/03/27 » : une année sur deux chiffres, admise seulement avec des barres obliques.
  for (const m of s.matchAll(new RegExp(String.raw`(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{2})(?![\d/])` + time, 'g')))
    push(2000 + +m[3]!, +m[2]!, +m[1]!, m[4], m[5], m.index!, m[0].length);
  // Forme ISO, celle des exports : « 2027-03-12 ».
  for (const m of s.matchAll(new RegExp(String.raw`(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])` + time, 'g')))
    push(+m[1]!, +m[2]!, +m[3]!, m[4], m[5], m.index!, m[0].length);
  if (near.length)
    for (const m of s.matchAll(
      new RegExp(String.raw`(?<![\d/.,-])(?:(${WEEK.join('|')})\s+)?(\d{1,2})(?:er)?\s+(${names})(?![a-z]|\s+\d{4})` + time, 'g'),
    )) {
      const at = m.index! + m[0].search(/\d/),
        y = out.some((x) => at >= x.index && at < x.index + Math.max(2, x.text.length)) ? null : nearestYear(MONTHS[m[3]!]!, +m[2]!, m[1], near);
      if (y) push(y, MONTHS[m[3]!]!, +m[2]!, m[4], m[5], at, m[0].length - (at - m.index!));
    }
  // « Les 28 et 29 janvier », sans année : le premier jour emprunte le mois du second et l'année des dates voisines.
  if (near.length)
    for (const m of s.matchAll(
      new RegExp(
        String.raw`(?<![\d/,.]|page |p\. |lot |lots |article )(\d{1,2})(?:er)?\s*(?:et|ou|-|–)\s*(\d{1,2})(?:er)?\s+(${names})(?![a-z]|\s+\d{4})`,
        'g',
      ),
    )) {
      const y = +m[1]! < +m[2]! ? nearestYear(MONTHS[m[3]!]!, +m[2]!, undefined, near) : null;
      if (y && !out.some((x) => x.index === m.index)) {
        push(y, MONTHS[m[3]!]!, +m[1]!, undefined, undefined, m.index!, m[1]!.length);
        if (!/\bou\b/.test(m[0])) opened.push(m.index! + m[0].length);
      }
    }
  // « Du 25 au 29 janvier », sans année : la période entière emprunte celle des dates voisines.
  if (near.length)
    for (const m of s.matchAll(
      new RegExp(
        String.raw`\b(?:du|entre le)\s+${week}(\d{1,2})(?:er)?(?:\s+(${names}))?\s+(?:au|et le)\s+${week}(\d{1,2})(?:er)?\s+(${names})(?![a-z]|\s+\d{4})`,
        'g',
      ),
    )) {
      const to = MONTHS[m[4]!]!,
        from = m[2] ? MONTHS[m[2]]! : to,
        y = nearestYear(to, +m[3]!, undefined, near),
        at = m.index! + m[0].search(/\d/);
      if (y && !out.some((x) => x.index === at)) {
        push(y - (from > to ? 1 : 0), from, +m[1]!, undefined, undefined, at, m[1]!.length);
        opened.push(m.index! + m[0].length);
      }
    }
  out.sort((a, b) => a.index - b.index);
  // « Semaine du 5 avril 2027 » : cinq jours ouvrés, et non le seul lundi.
  for (const d of out)
    if (!d.until && /\bsemaines? (?:du|de) (?:lundi )?$/.test(s.slice(0, d.index)) && !/^\s*(?:au|et)\s/.test(s.slice(d.index + d.text.length)))
      d.until = addDays(d.day, new Date(`${d.day}T12:00:00Z`).getUTCDay() === 1 ? 4 : 6);
  for (const [i, d] of out.entries()) {
    const next = out[i + 1];
    if (next && !/\d{4}|\d\/\d/.test(d.text) && opened.some((end) => end > next.index && end <= next.index + next.text.length + 1))
      d.until = next.day;
  }
  return out;
}
/** Heure locale de Paris vers ISO UTC. L'heure qui existe deux fois, à l'automne, est prise la première fois ; celle qui n'existe pas, au printemps, passe à l'heure suivante. */
export function parisToIso(day: Day, time = '12:00'): string {
  const at = Date.parse(`${day}T${time}:00Z`),
    hit = [120, 60].map((m) => new Date(at - m * 60_000)).find((d) => toDay(d) === day && P_TIME.format(d) === time);
  return (hit ?? new Date(at - 3_600_000)).toISOString();
}
/** Heure de Paris d'un instant, sous la forme « 12:00 ». */
export const timeOf = (iso: string): string => P_TIME.format(new Date(iso));
