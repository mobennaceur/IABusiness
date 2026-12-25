/** Lecture des valeurs écrites dans un dossier : durées, engagements de service, volumes, montants, durée du contrat. Sans modèle de langage : la même phrase donne toujours la même valeur. */
import { diffDays, findDates } from '@shared/dates.ts';
import { capitalize } from '@shared/format.ts';
import { normalize } from '../text.ts';
import { VOLUME_NOUNS } from './lexicon.ts';
import type { FindingValue } from './types.ts';

export const NUM = String.raw`(?:\d{1,3}(?:[ .\u00A0]\d{3})+(?!\d)|\d+(?:[.,]\d+)?)`;
export const WORD_NUM: Record<string, number> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
  treize: 13,
  quatorze: 14,
  quinze: 15,
  seize: 16,
  'dix-huit': 18,
  vingt: 20,
  'vingt-quatre': 24,
  trente: 30,
  'trente-six': 36,
  quarante: 40,
  'quarante-huit': 48,
  cinquante: 50,
  soixante: 60,
  'soixante-douze': 72,
  cent: 100,
};
const WORDS = Object.keys(WORD_NUM)
    .sort((a, b) => b.length - a.length)
    .join('|'),
  COUNT = `(${NUM}|${WORDS})`,
  AGAIN = String.raw`(?:\s*\(\s*\d+\s*\))?`;
export const toNumber = (s: string): number =>
  s in WORD_NUM
    ? WORD_NUM[s]!
    : +s
        .replace(/[ \u00A0]/g, '')
        .replace(/\.(?=\d{3}\b)/g, '')
        .replace(',', '.');
const blank = (s: string, re: RegExp): string => s.replace(re, (m) => ' '.repeat(m.length));

/* ---------- Durées ---------- */
export type SpanUnit = 'min' | 'h' | 'ho' | 'jo' | 'j';
export interface Span {
  value: number;
  unit: SpanUnit;
  at: number;
}
export const UNIT_LABEL: Record<string, string> = { '%': ' %', min: ' min', h: ' h', ho: ' h ouvrées', jo: ' j ouvrés', j: ' j' };
/** Une heure de la journée n'est pas une durée : « de 8 h à 18 h », « 24 h sur 24 », « 7 jours sur 7 », « avant 12 h ». */
const CLOCK =
  /\b(?:de |entre |des )?\d{1,2} ?h(?:eures?)?(?: ?\d{2})? ?(?:a|et|-|–|jusqu'a) ?\d{1,2} ?h(?:eures?)?(?: ?\d{2})?\b|\b24 ?(?:h|heures)? ?(?:sur|\/|x) ?24(?: ?h(?:eures)?)?\b|\b\d ?(?:j|jours?) ?(?:sur|\/|x) ?7\b|\b(?:avant|apres|a partir de|jusqu'a) \d{1,2} ?h(?:eures?)?(?: ?\d{2})?\b/g;
/** Durées dans l'ordre du texte : « 30 minutes », « une heure », « quatre (4) heures ouvrées », « 1 h 30 », « J+1 », « le jour ouvré suivant ». */
export function durations(source: string): Span[] {
  const norm = blank(source, CLOCK),
    out: Span[] = [];
  for (const m of norm.matchAll(
    new RegExp(
      String.raw`(?<![\d.,/-])\b${COUNT}${AGAIN}\s*(minutes?|mn|min|heures?|h|jours?|j|journees?|semaines?)\b(?: ?(\d{2})\b(?! ?%| [a-z]))?(?:\s*(ouvrees?|ouvres?))?`,
      'g',
    ),
  )) {
    const u = m[2]!,
      open = !!m[4],
      n = toNumber(m[1]!);
    if (u.startsWith('sem')) out.push({ value: n * 7, unit: 'j', at: m.index });
    else
      out.push({
        value: u.startsWith('h') && m[3] ? n + +m[3] / 60 : n,
        unit: u.startsWith('m') ? 'min' : u.startsWith('h') ? (open ? 'ho' : 'h') : open ? 'jo' : 'j',
        at: m.index,
      });
  }
  for (const m of norm.matchAll(/\bdemi-(heure|journee)\b/g))
    out.push(m[1] === 'heure' ? { value: 30, unit: 'min', at: m.index } : { value: 4, unit: 'ho', at: m.index });
  for (const m of norm.matchAll(/\bj ?\+ ?(\d+)\b/g)) out.push({ value: +m[1]!, unit: 'jo', at: m.index });
  for (const m of norm.matchAll(/\bjour ouvre suivant\b|\bdans la journee\b/g)) out.push({ value: 1, unit: 'jo', at: m.index });
  return out.filter((x) => x.value > 0).sort((a, b) => a.at - b.at);
}
const worked = (u: string) => u === 'ho' || u === 'jo';
/** Minutes au plus court : huit heures ouvrées peuvent tenir dans la journée, trois jours ouvrés jamais dans les 24 heures. */
const soonest = (v: { value: number; unit: string }): number =>
  v.unit === 'min'
    ? v.value
    : v.unit === 'h'
      ? v.value * 60
      : v.unit === 'j'
        ? v.value * 1440
        : v.unit === 'jo'
          ? (v.value - 1) * 1440 + 480
          : (Math.ceil(v.value / 8) - 1) * 1440 + (v.value - (Math.ceil(v.value / 8) - 1) * 8) * 60;
const plain = (v: { value: number; unit: string }): number => v.value * ({ min: 1, h: 60, ho: 60, jo: 480, j: 1440 }[v.unit] ?? 1);
/** L'engagement proposé est-il plus faible que la demande ? « base » : l'un compte en heures ouvrées et l'autre non, l'écart dépend du moment de l'incident. */
export function weaker(metric: string, asked: { value: number; unit: string }, given: { value: number; unit: string }): 'oui' | 'base' | null {
  if (metric === 'disponibilite') return given.value < asked.value - 1e-6 ? 'oui' : null;
  const neutral = asked.unit === 'min' || given.unit === 'min',
    same = worked(asked.unit) === worked(given.unit);
  if (same || (neutral && !worked(given.unit))) return plain(given) > plain(asked) + 1e-6 ? 'oui' : null;
  if (worked(given.unit)) return soonest(given) > plain(asked) + 1e-6 ? 'oui' : 'base';
  return plain(given) > (asked.unit === 'jo' ? asked.value * 1440 : asked.value <= 8 ? asked.value * 60 : (asked.value / 8) * 1440) + 1e-6
    ? 'oui'
    : null;
}

/* ---------- Engagements de service ---------- */
export type SlaValue = Extract<FindingValue, { kind: 'sla' }>;
const METRICS: [SlaValue['metric'], RegExp][] = [
  ['rto', /\brto\b|reprise d'activite|delai de reprise|reprise apres (?:un )?sinistre/g],
  ['rpo', /\brpo\b|pertes? (?:maximale |maximum |admissible |acceptable )*de donnees/g],
  [
    'prise_en_charge',
    /(?<!(?:periode|phase|plan) de )\bpris(?:e|es)? en (?:charge|compte)\b(?! du (?:service|perimetre))|\bgti\b|(?:temps|delai) d'intervention|\brepond(?:re|ra)?\b(?= (?:a |aux? )[^.;]{0,50}(?:incident|anomalie|demande|appel|ticket|sollicitation))|\b(?:temps|delai) de (?:reponse|reaction)\b(?= (?:a |aux? |sur |d'une? |des |en cas )[^.;]{0,40}(?:incident|anomalie|appel|ticket|demande|panne))/g,
  ],
  [
    'retablissement',
    /\bretabli\w*|\bresolu\w*|\bresolution\b|\bgtr\b|\brestaures?\b|\brestauree?s?\b|\bcorrigee?s?\b(?= (?:sous|en|dans))|\btraitee?s?\b(?= (?:sous|en|dans (?:un delai|les)))/g,
  ],
];
const SCOPES: [string, RegExp][] = [
  [
    'bloquant',
    /\bp1\b|\b(?:priorite|gravite|severite|criticite) 1\b|\bbloquant\w*|(?<!\b(?:applications?|applicatifs?|serveurs?|services?|composants?|systemes?|sites?|bases?|environnements?|donnees|correctifs?|securite|failles?|vulnerabilites?|perimetre|fonctions?|flux|interfaces?) )\bcritiques?\b/g,
  ],
  ['majeur', /\bp2\b|\b(?:priorite|gravite|severite|criticite) 2\b|\bmajeure?s?\b/g],
  ['mineur', /\bp3\b|\b(?:priorite|gravite|severite|criticite) 3\b|\bmineure?s?\b|\blocalisees?\b/g],
  [
    'demande',
    /\bdemandes? (?:de service|standards?|courantes?|d'evolution|de changement|de travaux)\b|\b(?:toute|chaque|les|une|des) demandes?\b(?! (?:bloquante|critique))/g,
  ],
];
/** « Dans les deux jours qui suivent le rétablissement » : l'événement sert de repère, il n'est pas mesuré. */
const AFTER_EVENT = /\b(?:suiv\w+|apres|depuis|a compter d[ue]|a partir d[ue]|des|avant)\s+(?:de )?(?:le |la |l'|son |sa |leur |tout )?$/;
/** « Prise en charge des 26 applications » : un transfert de service, pas la réaction à un incident. */
const HANDLED =
  /^pris(?:e|es)? en charge (?:complete|totale|effective|operationnelle|definitive|progressive)|^pris(?:e|es)? en (?:charge|compte) (?:de |des |du |de la |de l'|d'(?:une? )?|par )\s?(?!(?:\S+ ){0,2}?(?:incidents?|anomalies?|demandes?|tickets?|appels?|alertes?|sollicitations?|dysfonctionnements?|pannes?|p\d|bloquante?s?|majeure?s?|mineure?s?|critiques?|titulaire|prestataire|equipe|technicien|support|centre)\b)/;
/** Ce qui est remis ou réuni dans un délai n'est pas un rétablissement. */
const DELIVERED =
  /\b(?:comptes?[- ]rendus?|rapports?|bilans?|correctifs?|analyses?|fiches?|comites?|reunions?|courriels?|informations?|notifications?|livr\w+|transmis\w*|envoy\w+|remis\w*|reuni\w*|publi\w+)\b/;
/** Une durée placée avant l'engagement ne le mesure que si rien d'autre ne les sépare : « 4 heures pour le rétablissement », « sous 4 heures, l'incident est résolu ». */
const FORWARD =
  /^\s*(?:ouvrees?|ouvres?)?\s*(?:,|:|\()?\s*(?:maximum |au plus |au maximum )?(?:pour (?:le |la |l'|une? |leur |tout |toute )?(?:delai de )?|de |d')?$|^[^.;]{0,20}?,? ?(?:l'|les |tout |toute |chaque |un |une )?(?:incidents?|anomalies?|pannes?|demandes?|tickets?)\b[^.;,]{0,40}?(?:est|sont|sera|seront)\s*$/;
const spots = <T extends string>(list: [T, RegExp][], norm: string): { key: T; at: number }[] =>
  list.flatMap(([key, re]) => [...norm.matchAll(re)].map((m) => ({ key, at: m.index }))).sort((a, b) => a.at - b.at);
/** « La disponibilité du directeur de projet est de 50 % » parle d'une personne, pas d'un service. */
const PERSONAL =
  /disponibilites? (?:du |de la |de l'|des |d'une? |de )(?:[a-z'-]+ )?(?:directeurs?|chefs?|consultants?|architectes?|equipes?|intervenants?|profils?|responsables?|collaborateurs?|experts?|ingenieurs?|candidats?|personnes?|interlocuteurs?|developpeurs?|administrateurs?|managers?)/;
/** Chaque durée est rattachée à l'engagement nommé juste avant elle, et au type d'incident cité au plus près. */
export function slaValues(norm: string): SlaValue[] {
  const out: SlaValue[] = [],
    pc =
      !PERSONAL.test(norm) &&
      norm.match(/disponib(?:ilites?|les?(?=[^%]*\bdu temps\b|[^%]*%[^.]*\bdu temps\b))[^%]*?(?<![\d.,])(\d{2,3}(?:[.,]\d+)?)\s*%/),
    rate = pc ? toNumber(pc[1]!) : 0;
  if (rate >= 80 && rate <= 100) out.push({ kind: 'sla', metric: 'disponibilite', scope: 'global', value: rate, unit: '%' });
  const metrics = METRICS.flatMap(([key, re]) => [...norm.matchAll(re)].map((m) => ({ key, at: m.index, end: m.index + m[0].length })))
      .filter((x) => !AFTER_EVENT.test(norm.slice(0, x.at)) && !(x.key === 'prise_en_charge' && HANDLED.test(norm.slice(x.at))))
      .sort((a, b) => a.at - b.at),
    scopes = spots(SCOPES, norm),
    disaster = /sinistre|reprise d'activite|\brto\b/.test(norm);
  if (!metrics.length) return out;
  for (const d of durations(norm)) {
    const before = metrics.filter((x) => x.at < d.at).at(-1),
      from = norm.slice(d.at).match(/^\S+(?:\s*\(\s*\d+\s*\))?\s*(?:minutes?|mn|min|heures?|h|jours?|j|journees?|semaines?)\b/)?.[0].length ?? 0;
    const m =
      before && !DELIVERED.test(norm.slice(before.end, d.at))
        ? before
        : before
          ? null
          : metrics.find(
              (x) =>
                x.at > d.at &&
                x.at - d.at < 90 &&
                FORWARD.test(norm.slice(d.at + from, x.at)) &&
                !DELIVERED.test(norm.slice(Math.max(0, d.at - 60), d.at)),
            );
    // Une prise en charge en semaines est celle d'un service, pas celle d'un incident.
    if (!m || (m.key === 'prise_en_charge' && /^\S+\s*(?:\(\s*\d+\s*\)\s*)?semaines?\b/.test(norm.slice(d.at)))) continue;
    const metric = m.key === 'retablissement' && disaster ? 'rto' : m.key,
      scope =
        metric === 'rto' || metric === 'rpo'
          ? 'sinistre'
          : ((scopes.filter((x) => x.at < d.at).at(-1) ?? scopes.find((x) => x.at > d.at))?.key ?? 'global');
    if (!out.some((x) => x.metric === metric && x.scope === scope))
      out.push({ kind: 'sla', metric, scope, value: Math.round(d.value * 100) / 100, unit: d.unit });
  }
  return out;
}
/** Horaires d'un guichet, d'un magasin ou d'une usine : ils décrivent le client, pas la présence demandée au prestataire. */
const PREMISES =
    /\b(?:guichets?|magasins?|agences?|bureaux|boutiques?|mairies?|public|usagers|clientele|ecoles?|ateliers?|usines?|lignes? de production|entrepots?|restaurants?|bibliotheques?|piscines?|accueils?|etablissements?|salaries|agents)\b/,
  SERVED =
    /\b(?:supports?|assistance|astreinte|supervis\w+|surveill\w+|plages? de service|plages? horaires?|centres? de services?|service desk|helpdesk|hotline|incidents?|interven\w+|prestataire|titulaire|maintenance|exploitation|infogerance|couverture|prise en charge|joignable|disponib\w+|accessible|portail|applications?|solution|plateforme|systeme)\b/;
export const clientHours = (norm: string): boolean => PREMISES.test(norm) && !SERVED.test(norm);
const DAYS =
    /\bdu lundi au (?:vendredi|samedi|dimanche)\b|\b(?:7 ?jours?|7 ?j) ?(?:sur|\/) ?7\b|\b(?:le |les )(?:samedis?|dimanches?)\b(?! et)|\b(?:le |les )week-ends?\b|\bjours ouvres\b/g,
  clock = (h: string, m: string | undefined) => `${+h} h${m && m !== '00' ? ` ${m}` : ''}`;
/** Plage de service, avec le nombre d'heures couvertes par semaine : c'est lui qui change la charge. */
export function coverage(norm: string): Extract<FindingValue, { kind: 'plage' }> | null {
  if (clientHours(norm)) return null;
  if (/24 ?(h|heures)? ?(sur|\/|x) ?24|24\/7|24x7/.test(norm)) return { kind: 'plage', label: '24 h sur 24', full: true, hours: 168 };
  if (!/(jours? sur 7|lundi|semaine|plage|support|ouvre|couverture|7j)/.test(norm)) return null;
  // « Du lundi au vendredi de 7 h 30 à 19 h et le samedi de 8 h à 12 h » : chaque créneau prend les jours nommés avant lui, à défaut ceux qui le suivent.
  const slots = [
    ...norm.matchAll(/\b(\d{1,2}) ?(?:h(?:eures)?|:) ?(\d{2})?(?! ?(?:sur|\/) ?\d) ?(?:a|-|–|et|jusqu'a) ?(\d{1,2}) ?(?:h(?:eures)?|:) ?(\d{2})?\b/g),
  ]
    .map((m) => ({
      at: m.index,
      from: +m[1]! + +(m[2] ?? 0) / 60,
      to: +m[3]! + +(m[4] ?? 0) / 60,
      text: `${clock(m[1]!, m[2])} à ${clock(m[3]!, m[4])}`,
    }))
    .filter((x) => x.to > x.from && x.to <= 24);
  if (!slots.length) return null;
  const marks = [...norm.matchAll(DAYS)].map((m) => ({
    at: m.index,
    text: /7/.test(m[0]) ? '7 jours sur 7' : m[0].replace('ouvres', 'ouvrés'),
    days: /7/.test(m[0]) || /au dimanche/.test(m[0]) ? 7 : /au samedi/.test(m[0]) ? 6 : /week-end/.test(m[0]) ? 2 : /^l[ea]s? /.test(m[0]) ? 1 : 5,
  }));
  const read = slots.map((x) => ({ ...x, mark: marks.filter((d) => d.at < x.at).at(-1) ?? marks[0] })),
    hours = Math.round(read.reduce((n, x) => n + (x.to - x.from) * (x.mark?.days ?? 5), 0) * 10) / 10;
  // Une journée coupée en deux garde ses jours une seule fois : « 9 h à 12 h et 14 h à 18 h, du lundi au vendredi ».
  const groups = [...Map.groupBy(read, (x) => x.mark?.text ?? '')].map(
    ([days, l]) => `${l.map((x) => x.text).join(' et ')}${days ? `, ${days}` : ''}`,
  );
  return { kind: 'plage', label: groups.join(' ; '), full: false, hours };
}

/* ---------- Volumes ---------- */
/** Ce que mesure une valeur, sans la valeur : deux lectures de la même mesure se comparent, deux mesures d'une même phrase restent deux constats. */
export const measureOf = (v: FindingValue | null | undefined): string | null =>
  !v
    ? null
    : v.kind === 'date'
      ? v.role === 'jalon'
        ? null
        : `date:${v.role}`
      : v.kind === 'sla'
        ? `sla:${v.metric}:${v.scope}`
        : v.kind === 'volume'
          ? `volume:${v.driver}`
          : v.kind;

export interface Volume {
  driver: string;
  label: string;
  value: number;
  /** Borne basse quand le dossier donne une fourchette : la valeur retenue est la borne haute. */ min?: number;
  /** Unité écrite : « To », « par an ». */ unit?: string;
  /** Quantité telle que le dossier l'écrit, quand la valeur en est tirée : « 368 par an » donne 30,7 par mois. */ said?: string;
  /** Nom de la ligne ou de la mesure dans le dossier. */ as?: string;
}
const SCALE = (s: string | undefined) => (s?.startsWith('million') ? 1e6 : s?.startsWith('millier') ? 1e3 : 1);
/** Un volume annuel ou hebdomadaire est ramené au mois, l'unité du catalogue de services. */
const paceOf = (noun: string) =>
  /^[a-z ]{4,22}?(?:(?:par|\/) an\b|annuel)/.test(noun) ? 1 / 12 : /^[a-z ]{4,22}?(?:par|\/) semaine\b/.test(noun) ? 52 / 12 : 1;
const nounAt = (rest: string) => VOLUME_NOUNS.find(([re]) => re.test(rest));
export function volumesIn(text: string): Volume[] {
  const norm = normalize(text),
    staff = HEADCOUNT.test(norm) && !SERVES.test(norm),
    out: Volume[] = [],
    put = (known: (typeof VOLUME_NOUNS)[number], exact: number, low?: number, noun = '', told?: { said: string; as: string }) => {
      const hit = known[1] !== 'utilisateurs' || !staff ? known : sizeOf(noun);
      const value = Math.round(exact * 10) / 10,
        min = low === undefined ? undefined : Math.round(low * 10) / 10;
      if (value > 0 && !out.some((o) => o.driver === hit[1]))
        out.push({ driver: hit[1], label: hit[2], value, ...(min !== undefined && min < value ? { min } : {}), ...(told ?? {}) });
    };
  // Ce qui suit « hors » ou « sauf » ne compte pas dans le périmètre.
  const aside = (at: number) =>
    /\b(?:hors|sauf|excepte|a l'exclusion|a l'exception|en dehors)(?: (?:de|des|du|d'|les?|la|ces|environ))*\s*$/.test(
      norm.slice(Math.max(0, at - 60), at),
    );
  const count = `(${NUM}|${WORDS.split('|')
    .filter((w) => !['un', 'une'].includes(w))
    .join('|')})`;
  for (const m of norm.matchAll(
    new RegExp(
      String.raw`(?<![\d.,/-])(?:(?:entre |de )?${count}\s*(?:millions? |milliers? )?(?:a|et|-|–)\s*)?${count}\s+(millions? |milliers? )?(?:de |d')?([a-z][a-z' ]+)`,
      'g',
    ),
  )) {
    const noun = m[4]!.replace(/^(de |d')/, ''),
      hit = nounAt(noun),
      k = SCALE(m[3]) * paceOf(noun);
    if (!hit || aside(m.index)) continue;
    // « Une équipe de 18 personnes » mène le projet, elle ne se sert pas de l'outil. « Les trois applications signalées par un astérisque » renvoient à une liste, elles n'en donnent pas la taille.
    if (
      /\bequipes?(?: [a-z']+){0,3} (?:de|d'environ)\s*$/.test(norm.slice(Math.max(0, m.index - 50), m.index)) ||
      /^\S+ (?:signale|marque|cite|mentionne|designe|vise|ci-dessus|precite)/.test(noun)
    )
      continue;
    // « 8 sites et 140 serveurs » n'est pas une fourchette : il faut « entre … et », « de … à » ou « 80 à 120 ».
    const range = (m[1] && /^(?:entre |de )/.test(m[0])) || (m[1] && /^\S+ ?(?:a|-|–) ?/.test(m[0].replace(/^(?:entre |de )/, '')));
    put(hit, toNumber(m[2]!) * k, range ? toNumber(m[1]!) * k : undefined, noun);
  }
  // « 180 incidents et 240 demandes par mois », « 2 160 tickets sont ouverts chaque année », « le volume annuel est de 2 160 incidents ».
  const flow = (word: string) => VOLUME_NOUNS.find(([, driver]) => driver === (word.startsWith('incident') ? 'incidents_mois' : 'demandes_mois'))!,
    rate = (w: string | undefined) => (/^(?:an|annee|annuel)/.test(w ?? '') ? 1 / 12 : /^(?:semaine|hebdo)/.test(w ?? '') ? 52 / 12 : 1),
    // Une cadence ramenée au mois garde le chiffre du dossier : « Tickets : 2 350 par an, soit 195,8 par mois ».
    told = (word: string, n: string, w: string | undefined) =>
      rate(w) === 1
        ? undefined
        : {
            said: `${new Intl.NumberFormat('fr-FR').format(toNumber(n))} par ${rate(w) < 1 ? 'an' : 'semaine'}`,
            as: capitalize(word.replace(/\s+de service$/, ' de service')),
          },
    FLOW = "(incidents?|demandes?(?: de service)?|tickets?)(?! d(?:e|es|u)\\b| d')";
  for (const m of norm.matchAll(
    new RegExp(
      String.raw`${count} ${FLOW}(?: [a-z]+){0,3} et (?:de )?${count} ${FLOW}(?: [a-z]+){0,3}? (?:(?:par|\/|chaque) (mois|an|annee|semaine)|(mensuel|annuel|hebdo)\w*)`,
      'g',
    ),
  )) {
    const w = m[5] ?? m[6],
      k = rate(w);
    put(flow(m[2]!), toNumber(m[1]!) * k, undefined, '', told(m[2]!, m[1]!, w));
    put(flow(m[4]!), toNumber(m[3]!) * k, undefined, '', told(m[4]!, m[3]!, w));
  }
  for (const m of norm.matchAll(new RegExp(String.raw`${count} ${FLOW}(?: [a-z]+){0,4} (?:chaque|par) (mois|an|annee|semaine)\b`, 'g')))
    put(flow(m[2]!), toNumber(m[1]!) * rate(m[3]), undefined, '', told(m[2]!, m[1]!, m[3]));
  for (const m of norm.matchAll(
    new RegExp(String.raw`volume (mensuel|annuel|hebdomadaire)[a-z ]{0,25}? (?:est|s'eleve|atteint)[^.;\d]{0,20}?${count} ${FLOW}`, 'g'),
  ))
    put(flow(m[3]!), toNumber(m[2]!) * rate(m[1]), undefined, '', told(m[3]!, m[2]!, m[1]));
  for (const m of norm.matchAll(
    new RegExp(
      String.raw`nombre (?:total |moyen |mensuel |annuel )?(?:de |d')${FLOW}(?: [a-z]+){0,3}? (?:est|s'eleve|atteint)[^.;\d]{0,20}?${count} (?:par|chaque) (mois|an|annee|semaine)`,
      'g',
    ),
  ))
    put(flow(m[1]!), toNumber(m[2]!) * rate(m[3]), undefined, '', told(m[1]!, m[2]!, m[3]));
  // « En 2026, le centre de services a traité 4 320 incidents » : un constat sur une année entière. Quelques incidents marquants n'en sont pas un.
  if (
    /\b(?:en|sur|pour|durant|pendant|au cours de|au titre de)\s(?:l'(?:annee|exercice) )?20\d\d\b|\b(?:douze|12) derniers mois\b|\bl'(?:an|annee) (?:dernier|derniere|passe|passee|ecoulee)\b/.test(
      norm,
    ) &&
    !/\b(?:mensuel|par mois|chaque mois|hebdo|par semaine|par jour)/.test(norm)
  )
    for (const m of norm.matchAll(new RegExp(String.raw`${count} ${FLOW}`, 'g')))
      if (toNumber(m[1]!) >= 60) put(flow(m[2]!), toNumber(m[1]!) / 12, undefined, '', told(m[2]!, m[1]!, 'an'));
  // « 26 applications, dont 5 critiques ».
  const key = norm.match(new RegExp(String.raw`applications?[^.;\d]{0,25}?\bdont ${count} (?:sont |dites? |jugees? )?critiques?`));
  if (key && !out.some((o) => o.driver === 'applications_critiques'))
    out.push({ driver: 'applications_critiques', label: 'Applications critiques', value: toNumber(key[1]!) });
  // « Le nombre de serveurs est estimé à 140 ».
  for (const m of norm.matchAll(
    new RegExp(
      String.raw`nombre (?:total |moyen |mensuel )?(?:de |d')([a-z][a-z' ]{3,50}?)\s*(?:est|sont|s'eleve\w*|atteint|:|=|\(|\|)[^.;\d]{0,40}?${count}(?![\d.,]*\d)(?!\s*(?:%|mois|ans?\b|jours?|heures?))`,
      'g',
    ),
  )) {
    const hit = nounAt(m[1]!);
    if (hit && !aside(m.index)) put(hit, toNumber(m[2]!));
  }
  // Ligne de tableau : « Applications critiques | 9 », « Élément : incidents par mois | Quantité : 230 ».
  if (norm.includes(' | ')) {
    const cells = cellsOf(norm),
      hit = nounAt(cells[0]!.value.replace(/^(?:nombre|nb|volume)\.? (?:total |moyen |mensuel )?(?:de |d'|des )?/, '')),
      n = quantityOf(cells.filter((c) => new RegExp(`^${NUM}$`).test(c.value)));
    // « Volume des archives | Go | 815 » : une unité de mesure ne compte pas des archives.
    if (hit && n && !paceIn(cells) && !UNITS[normalize(unitIn(cells))]) put(hit, toNumber(n.value));
  }
  // « Reprendra les données de 5 200 familles » : ce qui est compté est ce qui se reprend, quel que soit son nom.
  const taken = norm.match(
    new RegExp(String.raw`(?:repren\w+|reprise|migr\w+)[^.]{0,40}?(?:donnees|dossiers|historique|fiches|comptes)\b[^.;\d]{0,25}?(${NUM}) [a-z]{3,}`),
  );
  if (taken && toNumber(taken[1]!) >= 100 && !out.some((o) => o.driver === 'enregistrements'))
    out.push({ driver: 'enregistrements', label: 'Enregistrements à reprendre', value: toNumber(taken[1]!) });
  // « Sont à reprendre les fiches des machines, trois années d'interventions, soit environ 280 000 fiches ».
  const sum = /\brepren\w+|\breprise\b|\bmigr\w+/.test(norm)
    ? norm.match(
        new RegExp(
          String.raw`\bsoit (?:environ |pres de |plus de |quelque )?(${NUM}) (?:fiches?|dossiers?|enregistrements?|documents?|lignes?|comptes?|contrats?|factures?|articles?|pieces?)\b`,
        ),
      )
    : null;
  if (sum && toNumber(sum[1]!) >= 100 && !out.some((o) => o.driver === 'enregistrements'))
    out.push({ driver: 'enregistrements', label: 'Enregistrements à reprendre', value: toNumber(sum[1]!) });
  // « La reprise porte sur 2 à 3 millions d'examens ».
  const moved = norm.match(
    new RegExp(
      String.raw`(?:reprise|migration) (?:porte sur|concerne|couvre)[^.;\d]{0,30}?(?:(${NUM})\s*(?:a|et|-)\s*)?(${NUM})\s+(millions? |milliers? )?(?:de |d')?[a-z]{4,}`,
    ),
  );
  if (moved && !out.some((o) => o.driver === 'enregistrements')) {
    const k = SCALE(moved[3]);
    out.push({
      driver: 'enregistrements',
      label: 'Enregistrements à reprendre',
      value: toNumber(moved[2]!) * k,
      ...(moved[1] ? { min: toNumber(moved[1]) * k } : {}),
    });
  }
  for (const v of measuresIn(text)) if (!out.some((o) => o.driver === v.driver)) out.push(v);
  // Former des agents compte des personnes à former, déjà portées par l'exigence d'accompagnement.
  return /\bform(er|era|eront|ation)\b/.test(norm) ? out.filter((o) => o.driver !== 'utilisateurs') : out;
}

/* ---------- Tableaux de volumétrie ---------- */
interface Cell {
  head: string;
  value: string;
}
/** « Donnée : Interfaces | Unité : flux | 2024 : 44 | 2025 : 46 » : une valeur et son en-tête par colonne. */
export const cellsOf = (row: string): Cell[] =>
  row.split(' | ').map((c) => {
    const m = c.match(/^([^:|]{1,70}?) ?: (.*)$/s);
    return m ? { head: normalize(m[1]!), value: m[2]!.trim() } : { head: '', value: c.trim() };
  });
const YEAR = /^(?:annee |exercice |en |realise |constate )?(20\d\d)\b/;
/** Parmi les colonnes chiffrées, celle à retenir : l'année la plus récente, sinon la colonne qui dit porter une quantité, sinon la première. */
const quantityOf = (cells: Cell[]): Cell | undefined => {
  const years = cells.filter((c) => YEAR.test(c.head)).sort((a, b) => +b.head.match(YEAR)![1]! - +a.head.match(YEAR)![1]!);
  return years[0] ?? cells.find((c) => QUANTITY.test(c.head)) ?? cells[0];
};
/** Unité écrite dans sa propre colonne : « tickets par an », « Go », « personnes ». */
const unitIn = (cells: Cell[]): string =>
  cells.find((c) => /^unites?(?: de (?:mesure|compte))?$/.test(c.head) && !/\d/.test(c.value))?.value.trim() ?? '';
/** Cadence donnée par la colonne d'unité, pour un flux compté par an ou par semaine. */
const paceIn = (cells: Cell[]): string | undefined => normalize(unitIn(cells)).match(/(?:par|\/) ?(an|annee|mois|jour|semaine)\b/)?.[1];

/* ---------- Durée du contrat ---------- */
/** « L'établissement emploie 380 agents » donne la taille du client, pas le nombre de personnes qui se serviront de la solution. */
const HEADCOUNT =
    /\b(?:emploie(?:nt)?|employant|effectifs?|c'est|compte(?:nt)?|regroupe(?:nt)?|rassemble(?:nt)?|reuni(?:t|ssent))\b[^.;]{0,70}?\d[\d ]* (?:salaries|employes|collaborateurs|agents|personnes)\b/,
  SERVES = /\b(?:utilis\w+|acced\w+|connect\w+|form\w+|equip\w+|solution|application|logiciel|portail|poste de travail|postes de travail)\b/;
/** « 2 100 adhérents et 1 450 salariés » : les salariés font l'effectif, les adhérents gardent leur nom. */
const sizeOf = (noun: string): [RegExp, string, string] => {
  const w = noun.match(/^[a-z]+/)?.[0] ?? '';
  return !w || /^(?:salaries|employes?|collaborateurs?|agents?|personnes)$/.test(w)
    ? [/^$/, 'autre:effectif', 'Effectif du client']
    : [/^$/, `autre:${w}`, capitalize(w.replace(/^adherents?$/, 'adhérents'))];
};
const slug = (s: string) =>
  `autre:${normalize(s)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;
/** Colonne qui porte une quantité, et premier mot d'une ligne qui la nomme. */
const QUANTITY = /^(?:quantites?|qtes?|volumes?|volumetries?|nombres?|nb|effectifs?|total|parc|valeurs?|unites?)\b/,
  UNIT_CELL = new RegExp(
    String.raw`^(?:environ |pres de |plus de |~ ?)?(${NUM})\s*(to|tb|go|gb|po|mo|(?:par|\/) ?(?:an|mois|jour|semaine|heure))?(?:\s*(?:au total|environ|unites?|utiles?|bruts?|nets?|occupes?|alloues?))?$`,
  ),
  UNITS: Record<string, string> = { to: 'To', tb: 'To', go: 'Go', gb: 'Go', po: 'Po', mo: 'Mo' };
/** Ce qui se compte par an ou par jour sans mesurer une activité : réunions, jours de présence, euros. */
const NOT_ACTIVITY =
  /^(?:fois|jours?|heures?|h|minutes?|mn|min|mois|semaines?|ans?|annees?|euros?|eur|k|m|points?|pages?|personnes?|comites?|reunions?|ateliers?|sessions?|seances?|visites?|audits?|tests?|exercices?|revues?|pour cent|incidents?|demandes?|tickets?|conges?|astreintes?|venues?|passages?|to|go|sur|a|au|et|ou)\b/;
/** « 2 visites par an » est une présence demandée ; « 2 900 visites par an » est l'activité d'un service. */
const OFTEN = /^(?:visites?|sessions?|seances?|passages?|venues?|tests?|audits?|revues?)\b/;
/** Une année entière d'activité : « En 2026, le service a traité 9 200 inscriptions ». */
const PAST_YEAR =
  /\b(?:en|sur|pour|durant|pendant|au cours de|au titre de)\s(?:l['’](?:année|exercice)\s)?20\d\d\b|\bl['’](?:an|année)\s(?:derni[eè]re?|passée?|écoulée)\b|\b(?:douze|12)\sderniers\smois\b/i;
/** Lieux du client, comptés tels que le dossier les nomme. */
const PLACES =
  /(?<![\d.,/-])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)\s((?:centres?|magasins?|jardineries|cliniques|écoles|collèges|lycées|usines|entrepôts|boutiques|points de vente|casernes|communes|bibliothèques|médiathèques|crèches|piscines|gymnases|hôtels|restaurants|stations|gares|chantiers|guichets|pharmacies|résidences|déchèteries|gymnases)(?:\sde\s(?:vente|santé|soins|loisirs|formation|tri|secours)|\sd['’]\p{L}+(?:\set\sde\s\p{L}+)?)?)(?![\p{L}-])/giu;
/** Quantités que le chiffrage n'emploie pas, relevées telles que le dossier les écrit : lignes de volumétrie, activité par an ou par jour, capacité de stockage. */
export function measuresIn(text: string): Volume[] {
  const out: Volume[] = [],
    add = (label: string, value: number, unit?: string) => {
      const l = capitalize(label.replace(/\s+/g, ' ').trim()),
        driver = slug(l);
      if (value > 0 && l.length > 2 && l.length < 70 && !out.some((o) => o.driver === driver))
        out.push({ driver, label: l, value, ...(unit ? { unit } : {}) });
    };
  if (text.includes(' | ')) {
    const cells = cellsOf(text),
      own = unitIn(cells),
      hit = quantityOf(cells.slice(1).filter((c) => (QUANTITY.test(c.head) || YEAR.test(c.head)) && UNIT_CELL.test(normalize(c.value))));
    const name = cells[0]!.value,
      m = hit && normalize(hit.value).match(UNIT_CELL)!;
    if (!m || /\d{3}/.test(name) || !/\p{L}{3}/u.test(name)) return out;
    const what = normalize(name).replace(/^(?:nombre|nb|volume)\.? (?:total |moyen |mensuel )?(?:de |d'|des )?/, ''),
      pace = (m[2]?.match(/(an|mois|semaine)$/)?.[1] ?? paceIn(cells))?.replace('annee', 'an'),
      flow =
        pace &&
        pace !== 'jour' &&
        what.match(/^(incidents?|anomalies?|demandes?|tickets?)\b(?! (?:de (?!service)|d'(?!assistance|intervention)|du |des ))/)?.[1];
    if (flow) {
      const known = VOLUME_NOUNS.find(([, d]) => d === (/^(?:incident|anomalie)/.test(flow) ? 'incidents_mois' : 'demandes_mois'))!,
        n = toNumber(m[1]!);
      return [
        {
          driver: known[1],
          label: known[2],
          value: Math.round(n * (pace === 'an' ? 1 / 12 : pace === 'semaine' ? 52 / 12 : 1) * 10) / 10,
          ...(pace === 'mois' ? {} : { said: `${new Intl.NumberFormat('fr-FR').format(n)} par ${pace}`, as: capitalize(name) }),
        },
      ];
    }
    // L'unité a sa propre colonne : elle suit la valeur, sans répéter le nom de la ligne.
    if (own) {
      const unit = UNITS[normalize(own)];
      if (nounAt(what) && !pace && !unit) return out;
      const words = normalize(own).split(/\s+/),
        kept = words[0] && what.includes(words[0].replace(/s$/, '')) ? own.split(/\s+/).slice(1).join(' ') : own;
      add(name, toNumber(m[1]!), unit ?? (kept || undefined));
      return out;
    }
    // « Documents numérisés : 1,2 To » : l'unité change ce qui est mesuré, le nom reste celui du dossier.
    if (nounAt(what) && !m[2]) return out;
    // « Escales par an : 1 850 » : la cadence écrite dans l'intitulé vaut unité.
    const paced = !m[2] && name.match(/^(.{3,50}?)\s(par\s(?:an|mois|jour|semaine))$/i);
    if (paced) {
      add(paced[1]!, toNumber(m[1]!), paced[2]!.toLowerCase());
      return out;
    }
    add(
      name.replace(/^(?:nombre|volume)\s(?:total\s|moyen\s)?(?:de\s|d['’]|des\s)/i, ''),
      toNumber(m[1]!),
      m[2] ? (UNITS[m[2]] ?? m[2].replace(/^\/ ?/, 'par ')) : undefined,
    );
    return out;
  }
  const flat = text.replace(/[\u00a0\u202f]/g, ' ');
  for (const m of flat.matchAll(
    new RegExp(
      String.raw`(?<![\d.,/-])(\d{1,3}(?: \d{3})+|\d+(?:[.,]\d+)?)\s+(?:(millions?|milliers?) d(?:e |['’]))?((?:\p{L}[\p{L}’'-]*)(?:\s(?:de |d['’]|du |des )?\p{L}[\p{L}’'-]*){0,2}?)\s(?:par|chaque)\s(an|année|mois|jour|semaine|heure)\b`,
      'giu',
    ),
  )) {
    const what = normalize(m[3]!);
    if ((NOT_ACTIVITY.test(what) && !(OFTEN.test(what) && toNumber(m[1]!) >= 100)) || /^utilisateurs?\b|\bse\b/.test(what)) continue;
    add(m[3]!, toNumber(m[1]!) * SCALE(m[2]?.toLowerCase()), `par ${m[4] === 'année' ? 'an' : m[4]}`);
  }
  for (const m of flat.matchAll(
    /(?<![\d.,/-])(\d{1,3}(?: \d{3})+|\d+(?:[.,]\d+)?)\s?(To|Po)\b(?:\s(?:de |d['’])(données|stockage|documents|fichiers|archives|sauvegardes?))?/g,
  ))
    add(m[3] && !/^stockage$/i.test(m[3]) ? `Volume de ${m[3]}` : 'Stockage', toNumber(m[1]!), m[2]);
  for (const m of flat.matchAll(
    /(?<![\d.,/-])(\d{1,3}(?: \d{3})+|\d+(?:[.,]\d+)?)\s?Go\s(?:de |d['’])(données|documents|fichiers|archives|sauvegardes?|pièces jointes|images|photos|plans)\b/g,
  ))
    if (toNumber(m[1]!) >= 5) add(`Volume de ${m[2]}`, toNumber(m[1]!), 'Go');
  // « Qui réalisent chaque année près de 96 000 interventions » : la cadence vient avant le nombre.
  for (const m of flat.matchAll(
    /\b(?:chaque|par)\s(an|année|mois|jour|semaine)\s(?:environ\s|près de\s|plus de\s|quelque\s|en moyenne\s|jusqu['’]à\s)?(\d{1,3}(?: \d{3})+|\d{3,})\s((?:\p{L}[\p{L}’'-]*)(?:\s(?:de |d['’]|du |des )\p{L}{3,})?)/giu,
  ))
    if (!NOT_ACTIVITY.test(normalize(m[3]!))) add(m[3]!, toNumber(m[2]!), `par ${m[1] === 'année' ? 'an' : m[1]}`);
  // « Le volume estimé est de 180 jours par an » : une charge annoncée, en jours ou en unités d'œuvre.
  const load =
    normalize(flat).match(
      new RegExp(
        String.raw`\b(?:volume|charge|enveloppe|quantite|forfait)\b[^.;\d]{0,60}?(${NUM}) (jours?|j\/h|jh|jours[- ]hommes?|unites? d'oeuvre|uo)\b[^.;]{0,14}?(par an\b|annuel\w*|chaque annee)`,
      ),
    ) ??
    normalize(flat).match(
      new RegExp(
        String.raw`\b(?:volume|charge|enveloppe|quantite|forfait) annuel\w*\b[^.;\d]{0,50}?(${NUM}) (jours?|j\/h|jh|jours[- ]hommes?|unites? d'oeuvre|uo)\b`,
      ),
    );
  if (load) add('Charge annoncée', toNumber(load[1]!), /^(?:u|unite)/.test(load[2]!) ? 'unités d’œuvre par an' : 'jours par an');
  // « Une croissance moyenne du stockage de 11 % par an » : elle dimensionne la plateforme sur la durée du contrat.
  const grown = flat.match(
    /\b(croissance|augmentation|progression|hausse)\b([^.;%\d]{0,70}?)\s(?:de\s|d['’]environ\s|estimée?\sà\s|évaluée?\sà\s|:\s)?(\d{1,2}(?:[.,]\d+)?)\s?%([^.;]{0,24})/i,
  );
  if (grown && /annuel|par an|chaque année|\/ ?an\b/i.test(`${grown[2]} ${grown[4]}`)) {
    const of = grown[2]!.match(/\s(?:du|de la|de l['’]|des)\s?\p{L}+(?:\s(?:de |d['’]|du |des )\p{L}+)?/u)?.[0]?.trim();
    add(`${capitalize(grown[1]!.toLowerCase())} annuelle${of ? ` ${of}` : ''}`, toNumber(grown[3]!), '%');
  }
  if (PAST_YEAR.test(flat))
    for (const m of flat.matchAll(
      /(?<!\p{L})(?:a|ont|avons)\s(?:été\s)?(?:traité|reçu|enregistré|géré|accueilli|instruit|délivré|réalisé|édité|émis|produit|comptabilisé|recensé|organisé|facturé|expédié|livré)e?s?\s(?:environ\s|près de\s|plus de\s|quelque\s)?(\d{1,3}(?: \d{3})+|\d+)\s(\p{L}{4,}(?:\s(?:de |d['’]|du |des )\p{L}{3,})?)/giu,
    ))
      if (toNumber(m[1]!) >= 60 && !/^(?:incidents?|demandes?|tickets?|euros?|heures?|jours?)\b/.test(normalize(m[2]!)))
        add(m[2]!, toNumber(m[1]!), 'par an');
  for (const m of flat.matchAll(PLACES))
    if (toNumber(m[1]!) >= 5) add(m[2]!.replace(/\sd['’](?:articles?|objets?|habillement|occasion)$/i, ''), toNumber(m[1]!));
  for (const m of flat.matchAll(
    /(?<![\d.,/-])(\d{1,3}(?: \d{3})+|\d+)\s(traitements?|jobs?|batchs?)\s(?:de nuit|nocturnes?|planifiés?|ordonnancés?|batch|quotidiens?)/gi,
  ))
    add('Traitements planifiés', toNumber(m[1]!));
  return out;
}
export interface Length {
  months: number;
  /** Mois de reconduction possibles, en plus de la durée ferme. */ renewal: number;
  /** « Renouvelable », sans dire combien de fois ni pour combien de temps. */ open?: boolean;
}
const TERM = String.raw`${COUNT}${AGAIN}\s*(ans?|annees?|mois)\b`,
  inMonths = (n: string, u: string) => Math.round(toNumber(n) * (u.startsWith('mois') ? 1 : 12));
const CONTRACT =
    /\b(?:marche|contrat|accord-cadre|convention(?! collective)|engagement (?:contractuel|ferme|initial|minimal|minimum|de (?=\d|un|deux|trois|quatre|cinq))|conclu\w*|duree|periode (?:ferme|initiale|contractuelle)|retenue? pour|confiee?s? au (?:titulaire|prestataire))\b/,
  OTHER =
    /\b(?:garantie|experience|anciennete|conserv\w*|archiv\w*|preavis|delai|depuis|transition|prise en charge|reversibilite|pilote|phase|historique|retention|moins de|validite|transfert|accompagnement|recouvrement|tuilage|formation|periode d'essai|derniere?s?|bout de|existe|expirer?a?|termine\w*|prend fin|prendra fin|echeance|actuel|dans)\b(?![^.;]*\b(?:marche|contrat|accord-cadre|mission) (?:(?:est |sera )?(?:conclu|passe|attribue|signe)|court|porte|dure))[^.;]{0,45}$/;
/** « La durée de vie des équipements », « la durée d'utilité administrative » : autre chose que la durée du marché. */
const OF_CONTRACT =
    'marche|contrat|accord|convention|engagement|mission|prestations?|execution|exploitation|infogerance|externalisation|maintenance|supports?|services?|hebergement|tma|mco|periode|lot|tranche',
  FOREIGN = new RegExp(
    `^(?: (?:moyenne|maximale|minimale|totale|globale|initiale|previsionnelle|ferme|estimee))? (?:de la |de l'|du |des |de (?!la |l')|d')\\s?(?!(?:(?:present|presente|futur|future|premiere?) )?(?:${OF_CONTRACT})\\b)[a-z]`,
  );
/** Le contrat que le client a déjà : sa durée n'est pas celle du marché à venir. */
const CURRENT =
  /(?:\b(?:marche|contrat|convention|accord-cadre|infogerance)s? (?:actuel\w*|en cours|precedent\w*|sortant\w*|existant\w*|en vigueur|en place|anterieur\w*)|\ba (?:deja )?ete (?:conclu|signe|passe|attribue|notifie)\w*|\bavait ete\b)(?![^.;]*\b(?:nouveau|nouvelle|present|presente|futur|prochain|marche|contrat|accord-cadre)\b)[^.;]*$/;
/** « Les baux des agences ont une durée de 9 ans » : la durée est celle de son sujet, pas du marché. */
const OWNED_TERM =
  /^(?!.*\b(?:marche|contrat|accord-cadre|convention|mission|prestations?|titulaire|prestataire|infogerance|service|consultation|engagement)\b).*\b(?:a|ont|ayant|avec|d') ?une duree\b/;
/** « À la fin du contrat, le prestataire accompagne la reprise pendant quatre mois » : la durée est celle de la sortie. */
const CLOSING =
  /\b(?:fin|terme|issue|echeance|expiration|cessation|sortie) (?:du |de la |de l'|de ce |de cette |d'un |de )\s?(?:present |presente )?(?:marche|contrat|mission|accord-cadre|convention|periode|prestation)\b(?![^.;]*\b(?:duree|conclu\w*|nouveau|nouvelle|futur)\b)[^.;]*$/;
const alien = (before: string): boolean =>
  CURRENT.test(before) ||
  CLOSING.test(before) ||
  OWNED_TERM.test(before) ||
  FOREIGN.test(before.slice(before.lastIndexOf('duree') < 0 ? before.length : before.lastIndexOf('duree') + 5));
/** « Conclu pour 4 ans fermes », « trois ans, reconductible une fois un an », « du 3 mai 2027 au 30 avril 2031 ». */
export function contractLength(text: string): Length | null {
  // « 3 + 1 ans », « 2 ans + 1 an + 1 an » : la première période est ferme, les suivantes sont des reconductions.
  const parts = normalize(text).match(/\b(\d+) ?(ans?|mois)? ?((?:\+ ?\d+ ?(?:ans?|mois)? ?)+)/);
  if (parts && CONTRACT.test(normalize(text)) && /ans?\b|mois/.test(parts[0]) && !alien(normalize(text).slice(0, parts.index))) {
    const unit = /mois/.test(parts[0]) && !/\ban/.test(parts[0]) ? 1 : 12,
      more = [...parts[3]!.matchAll(/\+ ?(\d+)/g)].reduce((n, m) => n + +m[1]! * unit, 0),
      firm = +parts[1]! * unit;
    if (firm > 0 && firm <= 240) return { months: firm, renewal: more };
  }
  const norm = normalize(text),
    again = norm.search(
      /\b(?:recondu[ci]\w*|renouvel\w*|prorog\w*|prolong\w*|suivi(?:e|s|es)? (?:de|d'une?) (?:\S+ )?(?:options?|periodes?|tranches?|annees? optionnelles?))/,
    ),
    firm = again < 0 ? norm : norm.slice(0, again);
  if (!CONTRACT.test(norm) && !/prestations? se deroul|\bmission\b/.test(norm)) return null;
  const terms = [...firm.matchAll(new RegExp(TERM, 'g'))].filter(
      (m) => !OTHER.test(firm.slice(0, m.index)) && !alien(firm.slice(0, m.index)) && CONTRACT.test(firm.slice(Math.max(0, m.index - 130), m.index)),
    ),
    best = terms.find((m) => /^\s*fermes?\b/.test(firm.slice(m.index + m[0].length))) ?? terms[0];
  let months = best ? inMonths(best[1]!, best[2]!) : 0,
    renewal = 0,
    open = false;
  if (!months && !CURRENT.test(firm)) {
    const d = findDates(text),
      link = d.length === 2 ? norm.slice(d[0]!.index + d[0]!.text.length, d[1]!.index) : '';
    if (
      d.length === 2 &&
      ((/\bdu\s*$/.test(norm.slice(0, d[0]!.index)) && /^[^.;]{0,12}\bau\b/.test(link)) ||
        (/\b(?:prend effet|debute|commence|demarre|court)\b/.test(norm.slice(0, d[0]!.index)) &&
          /\b(?:s'acheve|prend fin|se termine|expire|jusqu'au)\b/.test(link)))
    )
      months = Math.round(diffDays(d[0]!.day, d[1]!.day) / 30.44);
  }
  if (again >= 0) {
    const tail = norm.slice(again),
      times = tail.match(new RegExp(String.raw`\b${COUNT}${AGAIN}\s+(?:fois|periodes?|options?|reconductions?|tranches?)`)),
      step = tail.replace(times?.[0] ?? '\u0000', '').match(new RegExp(TERM)),
      per = step ? inMonths(step[1]!, step[2]!) : months;
    // « Quatre ans, reconductions comprises » : la durée donnée est déjà un maximum.
    if (!/^reconductions? (?:comprises?|incluses?)/.test(tail)) {
      if (times || step) renewal = per * (times ? toNumber(times[1]!) : 1);
      else open = /tacite|reconductible|renouvelable|prolongeable/.test(tail) && !/\b(?:non|pas) $/.test(norm.slice(0, again));
    }
  }
  return months > 0 && months <= 240 ? { months, renewal, ...(open ? { open } : {}) } : null;
}

/** « Une garantie de 12 mois », « garantie d'un an » : la durée qui suit un mot donné, en mois. */
export function monthsAfter(norm: string, word: RegExp): number | null {
  const at = norm.search(word),
    m = at < 0 ? null : norm.slice(at, at + 90).match(new RegExp(TERM));
  return m ? inMonths(m[1]!, m[2]!) : null;
}

/* ---------- Montants ---------- */
export interface Money {
  value: number;
  /** Montant tel qu'écrit, avant passage hors taxes. */ written: number;
  basis: 'ht' | 'ttc' | null;
  min?: number;
  yearly: boolean;
}
const AMOUNT = String.raw`(${NUM})\s*(k ?€|m ?€|keur|meur|m eur|millions?(?: d'euros| €)?|milliers?(?: d'euros| €)?|€|euros?|eur\b)`;
const euro = (n: string, u: string) => toNumber(n) * (/^k|^millier/.test(u) ? 1e3 : /^m(?!illier)/.test(u) ? 1e6 : 1);
/** Montants en euros cités dans un texte. */
export const amountsIn = (norm: string): number[] => [...norm.matchAll(new RegExp(AMOUNT, 'g'))].map((m) => Math.round(euro(m[1]!, m[2]!)));
/** Taux normal français, appliqué aux prestations informatiques : un budget toutes taxes n'est pas comparable à un prix hors taxes. */
export const VAT = 1.2;
/** Budget du projet. Le plafond des pénalités, le chiffre d'affaires ou le budget général du client n'en sont pas un. */
export function budgetIn(norm: string): Money | null {
  const key = norm.search(
    /\b(?:budget|enveloppe|montant (?:maximum|maximal|estime|previsionnel|global|total)|estimation (?:financiere|du marche)|plafond de depenses?)/,
  );
  if (key < 0 || /penalit|cautionnement|assurance|chiffre d'affaires|par bulletin/.test(norm)) return null;
  const all = [...norm.matchAll(new RegExp(AMOUNT, 'g'))].map((m) => ({ at: m.index, end: m.index + m[0].length, v: euro(m[1]!, m[2]!) })),
    own = norm.search(/pour (?:ce|cette|le present|la presente|le) (?:projet|marche|consultation|lot|prestation|mission)/);
  if (!all.length) return null;
  const wide =
      /budget (?:informatique|general|annuel|global|numerique|d'investissement)?\s?(?:du groupe|de la dsi|de l'entreprise|de la direction|de la ville|de la banque|de l'etablissement|de la region|informatique (?:est|s'eleve))/.test(
        norm,
      ),
    after = all.filter((x) => x.at > key),
    mine = own >= 0 ? all.filter((x) => x.at < own).at(-1) : wide ? undefined : (after[0] ?? all[0]);
  if (!mine) return null;
  const i = all.indexOf(mine),
    next = all[i + 1],
    between = next ? norm.slice(mine.end, next.at) : '',
    range = next && /^\s*(?:et|a|-|–)\s*$/.test(between) && /\b(?:entre|de|compris\w*)\b[^.;]{0,20}$/.test(norm.slice(0, mine.at)),
    top = range ? next : mine;
  // « Entre 800 et 900 k€ » : la première borne partage l'unité de la seconde.
  const shared = !range ? norm.slice(0, mine.at).match(new RegExp(String.raw`(?:entre|de)\s+(${NUM})\s*(?:et|a)\s*$`)) : null,
    unit = norm.slice(mine.at, mine.end).match(new RegExp(AMOUNT))![2]!;
  const basis = /\bttc\b|toutes taxes/.test(norm.slice(mine.at)) ? 'ttc' : /\bht\b|hors taxes?/.test(norm.slice(mine.at)) ? 'ht' : null,
    k = basis === 'ttc' ? VAT : 1,
    low = range ? mine.v : shared ? euro(shared[1]!, unit) : undefined;
  return {
    value: Math.round(top.v / k),
    written: top.v,
    basis,
    ...(low !== undefined && low < top.v ? { min: Math.round(low / k) } : {}),
    yearly: /budget annuel|par an\b|\/ ?an\b|annuelle?ment/.test(norm.slice(Math.max(0, key - 5), top.end + 25)) && own < 0,
  };
}

/** « 620 € HT par jour au maximum », « entre 480 et 520 € / jour », « budget : 550 € maxi » dans une demande de profils : la borne haute fait le plafond. */
export function dailyIn(norm: string): { value: number; min?: number; ht: boolean; top: boolean } | null {
  const N3 = String.raw`(\d[\d ]{1,6}\d)`,
    m =
      norm.match(
        new RegExp(
          String.raw`(?:${N3}\s*(?:€|euros?)?\s*(?:ht\s*)?(?:et|a|-|–)\s*)?${N3}\s*(?:€|euros?)\s*(?:ht|hors taxes?)?\s*(?:\/ ?j(?:our)?\b|par jour)`,
        ),
      ) ??
      (/^(?:budget|tarif|tjm|taux journalier|prix)\b[^.;\d]{0,24}/.test(norm)
        ? norm.match(new RegExp(String.raw`(?:${N3}\s*(?:€|euros?)?\s*(?:et|a|-|–)\s*)?${N3}\s*(?:€|euros?)(?!\s*(?:k|m)\b)`))
        : null);
  const value = m ? toNumber(m[2]!) : 0,
    min = m?.[1] ? toNumber(m[1]) : 0;
  if (value < 100 || value > 3000 || /\bpar semaine\b/.test(norm.slice(m!.index!, m!.index! + m![0].length + 14))) return null;
  return {
    value,
    ...(min >= 100 && min < value ? { min } : {}),
    ht: /\bht\b|hors taxes?/.test(norm),
    top: /\bmax\w*|\bplafon\w+|\bau plus\b|au-dessus|pas plus/.test(norm),
  };
}
