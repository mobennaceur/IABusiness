/**
 * Analyse par règles, sans modèle de langage. Elle ne « comprend » pas un dossier : elle repère des obligations, des valeurs chiffrées,
 * des dates, des contradictions et des manques, toujours rattachés à un passage. Elle sert seule quand aucun modèle n'est configuré,
 * et de contrôle de complétude quand Claude mène l'analyse.
 */
import type { Category, Priority, ServiceType } from '@shared/domain.ts';
import { findDates, formatDay, formatTime } from '@shared/dates.ts';
import { capitalize, euros, lcFirst, listFr, phrase, plural } from '@shared/format.ts';
import { has, jaccard, normalize, sentences, stems, tidy, truncate } from '../text.ts';
import {
  ASKED,
  ASSISTED,
  BUYER_ACTION,
  CAPABILITY,
  CATEGORY_TERMS,
  CERTIFICATIONS,
  CHATTER,
  CLAUSE,
  CODED,
  COVERS,
  DELAY,
  DESIRED,
  DUTY,
  EASED,
  ELIMINATORY,
  ENGAGED,
  EXCLUDED,
  FIRM_CHAPTER,
  FORMAL,
  FUTURE_PASSIVE,
  FUTURE_VERB,
  GIVES,
  HOSTILE,
  LATE,
  LEGACY,
  LIMIT,
  MAIL_HEADER,
  MANDATORY,
  NORMATIVE,
  NOWADAYS,
  OWED,
  PERMISSIVE,
  POSTPONED,
  PRESENT_STATE,
  PROVIDER,
  REDUCTION,
  SEEKS,
  SYSTEMS,
  TECHNOLOGIES,
  TIMED,
  TOPICS,
  USER_CAN,
  VAGUE,
  type Topic,
} from './lexicon.ts';
import { Outline } from './chapters.ts';
import { criteriaIn, nested, type Criterion } from './criteria.ts';
import { buyerIn, subjectIn } from './identity.ts';
import { datesIn, ENDS, INFORMATIVE, PROCEDURE, ROLE_LABEL, type ReadDate } from './schedule.ts';
import {
  isSubCriterion,
  markOf,
  type AffairHints,
  type AnalysisContext,
  type AnalysisResult,
  type BriefSection,
  type DraftFinding,
  type FindingValue,
  type SourcePassage,
} from './types.ts';
import {
  budgetIn,
  cellsOf,
  clientHours,
  contractLength,
  coverage,
  durations,
  NUM,
  slaValues,
  toNumber,
  UNIT_LABEL,
  VAT,
  measuresIn,
  volumesIn,
  weaker,
  type Length,
  type Money,
  type SlaValue,
  type Volume,
} from './values.ts';
import { binds, isBuyer, isInfinitive, isJob, isMission, voiceOf, type Subject } from './voice.ts';

export const topicsOf = (norm: string): Topic[] =>
  (Object.keys(TOPICS) as Topic[])
    .map((t) => ({ t, n: has(norm, TOPICS[t].terms).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.t);
const found = (list: [RegExp, string][], norm: string): string[] => list.filter(([re]) => re.test(norm)).map(([, l]) => l);
export const systemsIn = (norm: string): string[] => found(SYSTEMS, norm);
export const technologiesIn = (norm: string): string[] => found(TECHNOLOGIES, norm);
export { slaValues, toNumber, UNIT_LABEL, volumesIn } from './values.ts';
export { organisationIn } from './identity.ts';
export const certificationsIn = (norm: string): string[] => {
  const c = found(CERTIFICATIONS, norm);
  return c.includes('AWS Solutions Architect Professional') ? c.filter((x) => x !== 'AWS Solutions Architect') : c;
};

const PEOPLE =
    /(\d[\d ]*?)\s+(techniciens?|agents?|utilisateurs?|collaborateurs?|salaries?|employes?|personnes|conseillers?|operateurs?|exploitants?|officiers?|pilotes?|gestionnaires?|enseignants?|soignants?|vendeurs?|chauffeurs?|conducteurs?|administrateurs?|responsables?)\b/,
  PEOPLE_FR: Record<string, string> = {
    salaries: 'salariés',
    salarie: 'salarié',
    employes: 'employés',
    employe: 'employé',
    operateurs: 'opérateurs',
    operateur: 'opérateur',
  };
/** Données à transférer : « reprendre 9 années d'historique », « la migration des dossiers existants ». Une reprise d'activité, de personnel ou de base technique n'en est pas une. */
const RECORDS = '(?:donnees|historiques?|enregistrements?|dossiers?|documents?|archives?|contenus?|comptes?|fiches?|factures?|referentiels?)';
const TAKEOVER = new RegExp(
    `\\b(?:repr(?:ises?|endre|endra|endront|end)|migr(?:er|era|eront|ations?))\\b[^.;]{0,50}\\b${RECORDS}\\b|\\b${RECORDS}\\b[^.;]{0,60}\\b(?:reprise?s?|migree?s?)\\b`,
  ),
  NOT_TAKEOVER =
    /reprises? (?:d'activite|apres|sur (?:incident|erreur|sinistre)|du service|(?:de|du|des) (?:personnels?|salaries|contrats? de travail))|plan de (?:reprise|continuite)|migr\w* (?:de |des |les |ces )?(?:\d+ )?bases?\b|sauvegarde|reprendre (?:en charge|le service|l'exploitation|la main)/;
export const isTakeover = (norm: string): boolean => (TAKEOVER.test(norm) || /remplacer l'infocentre/.test(norm)) && !NOT_TAKEOVER.test(norm);
/** Échanges désignés par leur nom : « le flux AIS », « l'API Sirene ». Un format ou un protocole n'est pas un système. */
export const flowsIn = (statement: string): string[] => [
  ...new Set(
    [
      ...statement.matchAll(
        /(?:^|[\s(’'])(flux|API|web ?services?|passerelle|connecteur|référentiel|téléservice)\s(?:de\s|du\s|des\s|d[’'])?((?!(?:REST|SOAP|HTTPS?|XML|JSON|CSV|RSS|GraphQL|OpenAPI|EDI|S?FTP|Web|SI|IT|Gateway|Management|Le|La|Les|Il|Elle)\b)\p{Lu}[\p{L}\d]+(?:[ -]\p{Lu}[\p{L}\d]+)?)/gu,
      ),
    ].map((m) => `${m[1]} ${m[2]}`),
  ),
];
/** Phrase qui décrit un échange entre systèmes, sans rien montrer à un utilisateur : elle se chiffre comme une interface, pas comme une fonction. */
export const isExchange = (statement: string): boolean => {
  const n = normalize(statement);
  return (
    (flowsIn(statement).length > 0 || systemsIn(n).some((s) => !/Entra|Active Directory|FranceConnect/.test(s))) &&
    (/transmi|echang|aliment|synchronis|envoy|deverse|repris\w* d[ue]|\bflux\b|interface/.test(n) ||
      (flowsIn(statement).length > 0 && /interrog|recuper|collect|s'appuy|consomm|integr|exploit/.test(n))) &&
    !/\b(?:affich\w+|consult\w+|saisi\w*|permet\w*|visualis\w+|present\w+)\b/.test(n)
  );
};

/** Personnes à former : l'effectif cité par l'exigence d'accompagnement elle-même. La population servie par la solution n'est pas la population à former. */
export function traineesOf(
  all: { id: string; category?: string; statement: string; topics: string[]; obligation: string; value: FindingValue | null }[],
): { value: number; label: string; id: string; statement: string } | null {
  // Une exigence ferme d'abord ; à défaut, la phrase qui dimensionne la formation (« la formation concerne 240 utilisateurs »).
  const change = all
    .filter((f) => f.topics.includes('changement') && f.obligation !== 'souhaite' && f.category !== 'contexte' && f.category !== 'exclusion')
    .sort((a, b) => +(b.obligation === 'obligatoire') - +(a.obligation === 'obligatoire'))
    .map((f) => ({ f, n: normalize(f.statement) }));
  for (const { f, n } of change) {
    // « 38 exploitants et 56 agents » : les deux populations sont à former. « dont 12 relais » en fait déjà partie, et « 12 personnes par session » est une taille de groupe.
    const groups = [...n.matchAll(new RegExp(PEOPLE, 'g'))]
      .filter(
        (m) =>
          !/(?:\bdont|groupes? (?:de|d'au plus)|sessions? (?:de|d'au plus)|au plus|au maximum|maximum(?: de)?)\s*$/.test(n.slice(0, m.index)) &&
          !/^\s*(?:au plus|au maximum|maximum|par (?:session|groupe|jour))/.test(n.slice(m.index + m[0].length)),
      )
      .map((m) => ({ value: toNumber(m[1]!), label: `${fr(toNumber(m[1]!))} ${PEOPLE_FR[m[2]!] ?? m[2]}` }));
    if (groups.length) {
      const value = groups.reduce((t, g) => t + g.value, 0);
      return {
        value,
        label: groups.length > 1 ? `${fr(value)} personnes (${listFr(groups.map((g) => g.label))})` : groups[0]!.label,
        id: f.id,
        statement: f.statement,
      };
    }
  }
  const users = all.find((f) => f.value?.kind === 'volume' && f.value.driver === 'utilisateurs');
  if (users?.value?.kind !== 'volume') return null;
  const noun = normalize(users.statement).match(PEOPLE)?.[2]?.replace(/s$/, '');
  return noun && change.some(({ n }) => n.includes(noun))
    ? { value: users.value.value, label: `${fr(users.value.value)} ${PEOPLE_FR[`${noun}s`] ?? `${noun}s`}`, id: users.id, statement: users.statement }
    : null;
}

const fr = (n: number) => new Intl.NumberFormat('fr-FR').format(n);
const LEAD = /^(?:l['’]|le |la |les |un |une |des |ce |cette |ces |chaque |tout |toute |toutes |tous )/i;
/** Sujets qui n'apportent rien à l'intitulé : l'action suffit. */
const GENERIC =
  /^(?:l['’]|la |le |les |cette |ce )?(?:future |nouvelle )?(?:solution|application(?: mobile)?|prestataire|titulaire|candidat|soumissionnaire|système|plateforme|outil|portail(?: web)?|technicien|utilisateur|fournisseur|elle|il)s?$/i;
const FUTURE: [RegExp, string][] = [
  [/^joint\s/i, 'Joindre '],
  [/^précise\s/i, 'Préciser '],
  [/^indique\s/i, 'Indiquer '],
  [/^détaille\s/i, 'Détailler '],
  [/^décrit\s/i, 'Décrire '],
  [/^(?:présentera|présente)\s/i, 'Présenter '],
  [/^(?:fournira|fournit|remettra|remet)\s/i, 'Fournir '],
  [/^(?:assurera|assure)\s/i, 'Assurer '],
  [/^(?:organisera|organise)\s/i, 'Organiser '],
  [/^(?:désignera|désigne)\s/i, 'Désigner '],
  [/^(?:réalisera|réalise)\s/i, 'Réaliser '],
];
/** Futur de la troisième personne vers l'infinitif : « reprendra » → « reprendre », « maintiendra » → « maintenir ». */
const IRREGULAR: Record<string, string> = {
  sera: 'être',
  seront: 'être',
  aura: 'avoir',
  auront: 'avoir',
  fera: 'faire',
  feront: 'faire',
  ira: 'aller',
  iront: 'aller',
  devra: 'devoir',
  devront: 'devoir',
  pourra: 'pouvoir',
  pourront: 'pouvoir',
  verra: 'voir',
  verront: 'voir',
  enverra: 'envoyer',
  enverront: 'envoyer',
};
export const infinitive = (v: string): string =>
  IRREGULAR[v.toLowerCase()] ??
  v
    .replace(/^(.*[tv])iendr(?:a|ont)$/i, '$1enir')
    .replace(/^(.*)cevr(?:a|ont)$/i, '$1cevoir')
    .replace(/^(.*[dt]r)(?:a|ont)$/i, '$1e')
    .replace(/^(.*[eiu]r)(?:a|ont)$/i, '$1');
const FUTURE_FR = /(?<![\p{L}’'])(?!extra|infra|intra|ultra|caméra|opéra|entra\s+id(?![\p{L}]))[\p{L}]{2,}(?:e|i|d|t|v|u)r(?:a|ont)(?![\p{L}])/giu;
/** Intitulé court tiré de la phrase source : on garde l'action attendue, sans le « doit ». */
/** « La réservation et l'annulation » : le premier article tombé, le second tombe aussi, sauf dans « entre l'atelier et la gestion ». */
const paired = (s: string): string => s.replace(/^([\p{L}’'-]+) et (?:l['’]|la |le |les )/iu, '$1 et ');
/** Verbes au présent qui suivent « et » dans une phrase dont le premier verbe est passé à l'infinitif. */
const SECOND =
  /( et | puis )(désigne|organise|fournit|assure|remet|réalise|présente|propose|garantit|maintient|transmet|produit|livre|installe|forme|documente|prend|tient|rédige|planifie|teste|administre|supervise|signale|informe|respecte)(?= )/gi;
const TO_INFINITIVE: Record<string, string> = {
  fournit: 'fournir',
  remet: 'remettre',
  garantit: 'garantir',
  maintient: 'maintenir',
  transmet: 'transmettre',
  produit: 'produire',
  prend: 'prendre',
  tient: 'tenir',
};
/** Présent de la troisième personne vers l'infinitif, hors premier groupe : « prend » → « prendre ». */
const PRESENT: Record<string, string> = {
  ...TO_INFINITIVE,
  reprend: 'reprendre',
  met: 'mettre',
  établit: 'établir',
  définit: 'définir',
  conduit: 'conduire',
  rend: 'rendre',
  répond: 'répondre',
  suit: 'suivre',
  fait: 'faire',
  construit: 'construire',
  traduit: 'traduire',
  reçoit: 'recevoir',
  soumet: 'soumettre',
  permet: 'permettre',
  avertit: 'avertir',
  garantit: 'garantir',
};
/** Repère du dossier gardé devant l'intitulé : « EF-06 : disposer d'une file de travail triée ». Condition gardée elle aussi : « Si le titulaire sous-traite : demander l'agrément ». */
export function headline(source: string): string {
  // « Il est attendu du titulaire qu'il corrige toute anomalie » : l'impersonnel tombe, l'action reste.
  const told = source.match(
      /^il est (?:attendu|demandé|exigé|prévu|convenu|requis)\s(?:du |de la part du |de l['’]|au |à l['’])\s?(?:titulaire|prestataire|candidat|fournisseur|attributaire)\s(?:(?:de |d['’])(.+)|qu['’](?:il|elle)\s(.+))$/i,
    ),
    text = told ? (told[1] ? capitalize(told[1]) : `Le titulaire ${told[2]}`) : source;
  const code = text.match(CODED),
    when = !code && text.match(/^((?:si|lorsqu[e’']|quand|en cas d[e’']|dès qu[e’'])\s?[^,:;]{4,70}),\s+(.{12,})$/i);
  if (code) return truncate(`${code[0].replace(/\s*[:.)–-]\s*$/, '')} : ${lcFirst(bareHeadline(text.slice(code[0].length)))}`, 112);
  if (when)
    return truncate(`${capitalize(when[1]!)} : ${lcFirst(bareHeadline(capitalize(when[2]!)).replace(/^En (?=\p{L}+(?:er|ir|re)\s)/u, ''))}`, 112);
  return bareHeadline(text);
}
function bareHeadline(text: string): string {
  let s = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?<=\s)(\d{1,2})h(?:00)?(?=[\s,.;)]|$)/g, '$1 h')
    .replace(/(?<=\s)(\d{1,2})h([0-5]\d)(?=[\s,.;)]|$)/g, '$1 h $2');
  if (s.includes(' | ')) {
    const cells = s.split(' | ').map((c) => c.replace(/^[^:|]{2,40} : /, ''));
    return truncate(cells.slice(0, 3).join(', '), 96);
  }
  const content = s.match(
      /^(?:il|elle|ce document|le mémoire[^,]{0,30}?|l['’]offre|la réponse|le dossier de réponse|le (?:marché|contrat)|la (?:prestation|mission))\s(?:comporte|comprend|contient|inclut|comportera|comprendra|contiendra)\s+(.+)$/i,
    ),
    cap = s.match(
      /^(.{3,60}?)\sne\s(?:dépassent?\spas|excèdent?\spas|doi(?:t|vent)\spas\s(?:dépasser|excéder)|peu(?:t|vent)\s(?:dépasser|excéder))\s(\d[\d\s]*(?:[.,]\d+)?\s?\S+)/i,
    ),
    wish = s.match(/^(?:la possibilité|le fait) (?:de |d['’])(.+?)\s(?:serait|est|sera)\s(?:un plus|un atout|appréciée?|souhaitée?|souhaitable)/i);
  if (content) {
    const what = content[1]!.replace(/^(?:obligatoirement|notamment|au minimum|au moins)\s+/i, '').replace(/[.;\s]+$/, '');
    // « L'offre comprend une garantie de 12 mois » : l'objet suffit. « Le mémoire comporte 40 pages au plus » : la limite porte sur le mémoire.
    if (/^\d+ pages?/i.test(what))
      return capitalize(`${s.match(/^(?:l['’]|le |la )?([\p{L} ]+?)\s(?:comporte|comprend|contient)/iu)?.[1] ?? 'Réponse'} : ${what}`);
    return capitalize(
      truncate(/^une?\s[^,;]{4,80}$/i.test(what) && !/\set\s/.test(what) ? what.replace(/^une?\s/i, '') : `Contenu attendu : ${what}`, 110),
    );
  }
  if (cap) return capitalize(`${cap[1]!.replace(LEAD, '')} : ${cap[2]!.replace(/[.,;:]+$/, '')} au plus`);
  if (wish) return capitalize(truncate(wish[1]!, 96));
  const owed =
    s.match(
      /^il\s(?:appartient|appartiendra|incombe|incombera|revient|reviendra)\s(?:au |à l['’]|à la |aux )\s?[\p{L}]+\s(?:de |d['’])(.+)$/iu,
    )?.[1] ??
    s.match(
      /^(?:le |la |l['’]|les )?(?:titulaire|prestataire|candidat|fournisseur|soumissionnaire)s?\s(?:est|sont|a|ont)\s(?:chargée?s?\s(?:de |d['’]|du |des )|(?:en )?charge\s(?:de |d['’]|du |des )|pour mission\s(?:de |d['’]))\s?(.+)$/iu,
    )?.[1] ??
    s.match(/^(?!(?:la|le|les)\s(?:solution|visite))[^,:;]{3,60}?\spourr(?:a|ont)\s([a-zà-ÿ]{3,}(?:er|ir|re)\s.{6,})$/i)?.[1];
  if (owed) return capitalize(truncate(owed.replace(LEAD, '').replace(/[.;,:\s]+$/, ''), 96));
  const acts = s.match(
      /^(?:le |la |l['’]|les )?(?:titulaire|prestataire|candidat|fournisseur|soumissionnaire)\s(?:en\s|y\s)?(s['’]|se\s)?([a-zà-ÿ]{3,})(\s.+)$/i,
    ),
    verb0 = acts?.[2]?.toLowerCase();
  if (
    acts &&
    verb0 &&
    !/^(?:sera|devra|doit|aura|pourra|est|joint|précise|indique|détaille|décrit|présente|fournit|remet|assure|organise|désigne|réalise|perçoit|reçoit|bénéficie|touche|dispose|facture)$/.test(
      verb0,
    ) &&
    !/r(?:a|ont)$/.test(verb0)
  ) {
    const inf = PRESENT[verb0] ?? (/e$/.test(verb0) ? `${verb0}r` : null);
    if (inf) return capitalize(truncate(`${acts[1] ?? ''}${inf}${acts[3]!}`.replace(/[.;,:\s]+$/, ''), 96));
  }
  s = s
    .replace(/\s+(?:est|sont)\s+(?:attendue?s?|exigée?s?)\s*:/i, ' :')
    .replace(
      /^Il serait (?:apprécié|souhaitable|préférable|souhaité) que .{3,40}? (?:propose|offre|permette|intègre|dispose de|comporte)\s+(?:une?\s|des\s|la\s|le\s|les\s)?/i,
      '',
    );
  const cut = s.match(/^(.{2,90}?)\s+(?:doit|doivent|devra|devront)\s+(?:obligatoirement\s+|également\s+)?(.+)$/i);
  if (cut) {
    const negative = /\s(?:ne|n['’])$/i.test(cut[1]!),
      subject = cut[1]!.replace(/\s+(?:ne|n['’])$/i, ''),
      rest = cut[2]!,
      bare = capitalize(paired(subject.replace(LEAD, '')));
    const allow =
      rest.match(/^permettre (?:de |d['’])(.*)$/i) ??
      rest.match(
        /^permettre (?:au |aux |à la |à l['’]|à (?:chaque |tout |toute |un |une |son |sa |ses )?)[^,]{2,80}?\s(?:de |d['’])(?=(?:ne pas |se |s['’]|y |en |leur |lui |le |la |les |l['’])?[a-zà-ÿ]+(?:er|ir|re|oir)(?![a-zà-ÿ]))(.*)$/i,
      );
    if (negative) s = /^aucune?\s/i.test(subject) ? `${subject} ${rest.replace(/^(?:être|avoir)\s+/i, '')}` : `${bare} : ne ${rest}`;
    else if (allow && allow[1]!.length > 12)
      s = allow[1]!.replace(
        /(^|,|\set)\s*(?:de\s+|d['’])(?=(?:se |s['’]|y |en |leur |lui |le |la |les |l['’])?[a-zà-ÿ]+(?:er|ir|re)\b)/gi,
        (_m, sep: string) => (sep ? `${sep} ` : ''),
      );
    else if (/^être\s/i.test(rest)) s = `${bare} : ${rest.replace(/^être\s+/i, '').replace(/^(?:d['’](?=au moins|au plus)|de (?=\d))/i, '')}`;
    else if (/^pouvoir\s/i.test(rest)) s = rest.replace(/^pouvoir\s+/i, '');
    else s = GENERIC.test(subject) || rest.length > 70 ? rest : `${bare} : ${rest}`;
  } else {
    const will = s.match(/^(.{3,60}?)\s+(?:sera|seront)\s+(.+)$/i);
    const verb = !will ? [...s.matchAll(FUTURE_FR)][0] : null,
      who = verb ? s.slice(0, verb.index).trim() : '';
    if (verb && who.length > 1 && who.length < 60 && !/[,;:]/.test(who)) {
      const denied = /\s(?:ne|n['’])$/i.test(who) && s.slice(verb.index).match(/^(\p{L}+)\s(pas|plus|jamais)\s(.+)$/u);
      if (denied)
        return capitalize(
          truncate(
            `${capitalize(who.replace(/\s(?:ne|n['’])$/i, '').replace(LEAD, ''))} : ne ${denied[2]} ${infinitive(denied[1]!)} ${denied[3]}`.replace(
              /[.;,:\s]+$/,
              '',
            ),
            96,
          ),
        );
      const rest = s.slice(verb.index).replace(FUTURE_FR, (v) => infinitive(v));
      s = GENERIC.test(who) ? rest : `${capitalize(who.replace(LEAD, ''))} : ${rest}`;
    } else if (will && /\sne$/i.test(will[1]!)) {
      const subject = will[1]!.replace(/\s+ne$/i, '');
      s = /^aucune?\s/i.test(subject)
        ? `${subject} ${will[2]!}`
        : `${capitalize(subject.replace(LEAD, ''))} : non ${will[2]!.replace(/^pas\s+/i, '')}`;
    } else if (will) s = `${capitalize(paired(will[1]!.replace(LEAD, '').replace(/[,\s]+$/, '')))} : ${will[2]!}`;
    else {
      const before = s;
      // « Le titulaire est rémunéré au mois », « le titulaire n'intervient pas sans accord » : sans son sujet, la phrase ne se lit plus.
      s = s.replace(
        /^(?:le prestataire|le titulaire|le candidat)\s+(?!(?:est|sera|a|n['’]\p{L}+|ne|perçoit|reçoit|bénéficie|touche|dispose|facture)\s)/iu,
        '',
      );
      for (const [re, to] of FUTURE) s = s.replace(re, to);
      if (s !== before) s = s.replace(SECOND, (_m, link: string, v: string) => link + (TO_INFINITIVE[v.toLowerCase()] ?? `${v.toLowerCase()}r`));
      s = s
        .replace(/^(?:Le projet|La mission|La démarche)\s+vise\s+à\s+(.*)$/i, (_m, r: string) =>
          r.replace(/ et à (?=[a-zà-ÿ]+(?:er|ir|re)\b)/gi, ' et '),
        )
        .replace(
          /\s+(?:est|sont)\s+(?:exigée?s?|obligatoires?|requise?s?|attendue?s?|à la charge d[ue] (?:prestataire|titulaire|candidat))(?=[\s.,;]|$)/i,
          '',
        );
      // L'article ne tombe que si la phrase a été réduite à un groupe nominal ou à une action.
      if (s !== before || !voiceOf(normalize(s), [], s))
        s = paired(/^(?:une?|des)\s/i.test(s) ? s.replace(LEAD, '').replace(/ et (?:une?|des) /i, ' et ') : s.replace(LEAD, ''));
    }
  }
  const head = s.indexOf(' : '),
    from = head > 0 && head < 60 ? head + 3 : 0;
  const first =
    s.slice(0, from) +
    s.slice(from).split(/(?:[;:.](?:\s|$)|,\s+(?:puis|avec|classées?|ainsi|afin|dont|et|sans|sous|à|hors|annexes|conformément)\s)/)[0]!;
  return capitalize(truncate((first.length > 18 ? first : s).replace(/[.;,:\s]+$/, ''), 96));
}

/** « La dictée vocale est hors périmètre » → « Dictée vocale ». Le motif de l'exclusion reste devant, pour que l'intitulé se lise seul. */
export function exclusionTitle(
  text: string,
  /** Le client dit s'en charger : « nous fournissons les postes et les accès ». */ given = false,
): string {
  const gift =
    given &&
    (text.match(/\smet(?:tent|tons|tra|tront|trons)?\s(?!à\s)(.{3,80}?)\sà\s(?:la\s)?disposition/i)?.[1] ??
      text.match(
        /\s(?:fourni(?:t|ssent|ssons|ra|ront|rons)|conserve(?:nt|ra|ront)?|garde(?:nt|ra|ront|ons)?|pren(?:d|nent|ons|dra|dront|drons)\s(?:à\s(?:sa|leur|notre)\scharge|en\scharge)|met(?:tent|tons|tra|tront|trons)?\sà\s(?:la\s)?disposition(?:\s(?:du|de l['’]|des)\s?(?:titulaire|prestataire|candidats?|intervenants?|équipes?))?|chargeons\s(?:de|du|des)|occupons\s(?:de|du|des))\s(.+?)[.;:\s]*$/i,
      )?.[1]);
  if (gift) return capitalize(truncate(`À la charge du client : ${lcFirst(gift.replace(LEAD, ''))}`, 110));
  const s = text
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:hors\s(?:du\s)?périmètre|exclusions?|exclue?s?|non\s(?:inclus|compris|demandé|prévu|couvert)e?s?)\s?:\s*/i, '')
      .replace(/[.;:\s]+$/, ''),
    theirs =
      /(?:à la charge|sous la responsabilité|du ressort)\s(?:de |du |de la |des |de l['’])|\spar\s(?:le |la |les |l['’])/i.test(s) &&
      !/à la charge (?:du |de l['’]|des )\s?(?:titulaire|prestataire|candidat)/i.test(s);
  // « Le client ne souhaite pas d'astreinte », « il n'est prévu ni astreinte ni permanence », « le titulaire est dispensé de toute astreinte ».
  const bare =
    s.match(/^pas\s(?:de\s|d['’])(.+?)\s(?:à\s(?:prévoir|chiffrer|fournir)|demandée?s?|attendue?s?|prévue?s?)$/i)?.[1] ??
    s.match(/\s(?:n['’]|ne\s)[\p{L}]+(?:\s\p{L}+)?\s(?:pas\s(?:de\s|d['’])|ni\s|aucune?\s)(.+)$/iu)?.[1] ??
    s.match(/\sdispensée?s?\s(?:de\s|d['’])(?:toute?\s|l['’]|la\s|le\s)?(.+)$/i)?.[1] ??
    s.match(
      /^il\s(?:n['’]est|ne\ssera)\spas\s\p{L}+\s(?:au\s\p{L}+\s)?(?:de\s|d['’])(?:assurer\s|prévoir\s|fournir\s|réaliser\s)?(?:une?\s|la\s|le\s|l['’]|les\s|de\s|d['’])?(.+)$/iu,
    )?.[1] ??
    s.match(/\sn['’](?:a|ont|aura|auront)\spas\sà\s\p{L}+\s(?:de\s|d['’]|la\s|l['’]|le\s|les\s|une?\s)?(.+)$/iu)?.[1];
  const what =
    bare ??
    s.match(/^(.+?)\sne\s(?:nous\s|m['’])?(?:intéresse|concerne)(?:nt|ra|ront)?\spas/i)?.[1] ??
    s.match(/^aucune?\s(.+?)\s(?:n['’]est|ne sera|ne sont|n['’]a été|ne doit|ne devra)\s/i)?.[1] ??
    s.match(
      /^(?:le |la |l['’])?(?:titulaire|prestataire|candidat|fournisseur)s?\s(?:n['’]|ne\s)[\p{L}]+\s(?:pas|plus)\s(?:en charge\s|à\s|de\s)?(.+)$/iu,
    )?.[1] ??
    s.match(
      /^(.+?)\s(?:est|sont|reste(?:nt|ra|ront)?|sera|seront|demeure(?:nt|ra|ront)?|n['’]est|n['’]était|ne\s(?:sont|sera|seront|fait|font|fera|feront|relèvent?|relèvera)|n['’](?:entre|entrent|entrera)|fait|font|fera|feront)\s/i,
    )?.[1] ??
    s;
  return capitalize(truncate(`${theirs ? 'À la charge du client' : 'Hors périmètre'} : ${lcFirst(what.replace(LEAD, ''))}`, 110));
}
/** Une phrase qui écarte une chose et en demande une autre se lit en deux temps. */
const SPLIT =
  /\s*;\s+|,?\s+(?:mais|en revanche|tandis que|alors que)\s+|\set\s(?=(?:la|le|les|une?|des)\s[^.;,]{3,60}?\s(?:est|sont|doit|doivent|sera|seront)\s)/i;
const refuses = (norm: string): boolean =>
  EXCLUDED.test(norm) &&
  !EASED.test(norm) &&
  !ASSISTED.test(norm) &&
  !OWED.test(norm) &&
  !(DESIRED.test(norm) && !/pas (?:[a-z]+ )?(?:souhait|appreci)|\bne souhait\w* (?:pas|aucune?)\b/.test(norm)) &&
  !/\bvisites?\b/.test(norm);
function clauses(s: string): string[] {
  if (EXCLUDED.test(normalize(s))) {
    const parts = s
      .split(SPLIT)
      .map((x) => x.trim())
      .filter((x) => x.length > 12);
    return parts.length > 1 && parts.some((x) => refuses(normalize(x))) && parts.some((x) => !refuses(normalize(x))) ? parts : [s];
  }
  // « Java et Angular sont obligatoires ; avoir travaillé avec Kafka est apprécié » : deux demandes de force différente, ou deux phrases que seul un point-virgule sépare.
  const parts = s.split(/\s*;\s+|,?\s+(?=mais\s)/).map((x) => x.trim());
  if (parts.length < 2 || parts.some((x) => x.length < 22)) return [s];
  const read = parts.map((x) => {
      const n = normalize(x);
      return { n, voice: voiceOf(n, [], x), wish: DESIRED.test(n), must: MANDATORY.test(n) };
    }),
    alone = read
      .slice(1)
      .every(
        (x) =>
          x.voice &&
          x.voice.who.length > 3 &&
          !/^(?:mais |et )?(?:il|elle|ils|elles|celui|celle|ceux|celles|les autres|l'autre|leur|leurs|son|sa|ses|cela|ceci|ce dernier|cette derniere)\b/.test(
            x.n,
          ),
      );
  return (read.some((x) => x.wish && !x.must) && read.some((x) => x.must || !x.wish) && read[0]!.voice) || (alone && read[0]!.voice) ? parts : [s];
}
/** Une puce ou une cellule peut demander une chose et en écarter une autre : le refus ne vaut que pour la phrase qui le porte. */
function mixed(text: string): string[] {
  if (!EXCLUDED.test(normalize(text))) return [text];
  const list = sentences(text),
    no = list.map((x) => refuses(normalize(x)));
  if (!no.includes(true) || !no.includes(false)) return [text];
  const out: string[] = [];
  for (const [i, x] of list.entries())
    if (i && !no[i] && !no[i - 1] && text.includes(`${out.at(-1)} ${x}`)) out.push(`${out.pop()} ${x}`);
    else out.push(x);
  return out;
}
/** Chiffres d'une phrase : deux exigences qui ne diffèrent que par un nombre sont deux exigences. */
export const numbersOf = (norm: string): string =>
  (norm.replace(/(\d)[ .](?=\d{3}\b)/g, '$1').match(/\d+(?:[.,]\d+)?/g) ?? [])
    .map((x) => x.replace(',', '.'))
    .sort()
    .join('|');

/** « Merci de nous adresser : », « Votre dossier comprend : » : les lignes qui suivent sont des pièces à remettre. */
const HANDING =
  /\b(?:adresser|remettre|fournir|joindre|transmettre|envoyer|produire|deposer|retourner)\b|\b(?:votre |la |l'|le )\s?(?:reponse|offre|dossier|pli|candidature|proposition)\b[^.;]{0,40}\b(?:comprend|comporte|contient|inclut|se compose)\w*/;
/** Chapitres dont chaque ligne est demandée. */
const EXPECTED =
  /\battend\w*|\battentes\b|\bexig\w*|\bbesoins?\b|\bfonctionnalites?\b|\bfonctions?\b|\bspecifications?\b|\bprestations?\b|\blivrables?\b|\bcontraintes?\b/;
/** « Document confidentiel. », « Voir annexe 2. » : une mention, pas une demande. */
const NAMELY =
  /^(?:voir|cf|source|note|nota|exemple|par exemple|annexe|document|figure|tableau|schema|page|version|total|sous-total|consultation|marche|dossier|cahier|reglement|nombre de|effectif|redacteur|redige par|auteur|emetteur|valide par|verifie par|destinataires?|diffusion|statut|classification|indice|interlocuteur|contact|service ?:|sans objet|neant|aucune?$|confidentiel)\b/;
/** « 42 serveurs virtuels » : une quantité seule est un volume, pas une demande. */
const onlyCounts = (s: string): boolean => /^\s*(?:environ |près de |plus de )?\d/.test(s) && volumesIn(s).length > 0;
const WISH = /^(?:la|le|l'|les)\s?[a-z' -]{2,50}?\s(?:souhaite|veut|entend|cherche a|attend)\b/;
/** « Elle souhaite se recentrer sur les projets des métiers », « c'est dans ce contexte que la collectivité souhaite se doter d'un outil » : l'intention du client, dite dans sa présentation. */
const INTENT =
  /\b(?:souhait\w+|veu(?:t|lent)|voulons|enten(?:d|dent|dons)|cherch\w+ a|envisag\w+(?: de)?|ambitionn\w+(?: de)?) (?:ainsi |donc |aujourd'hui |desormais |egalement )?(?:(?:se |s'|en |y )\s?)?[a-z]{3,}(?:er|ir|re|oir)\b/;
/** « Les factures sont réglées sous 30 jours » : ce que le client doit au titulaire, pas un travail à chiffrer. */
const PAYMENT =
  /^(?:la |le |l'|les |des |toute |chaque )?\s?(?:factures?|paiements?|acomptes?|avances?|reglements?|sommes?|prix|penalites?|indemnites?)\b/;
/** Une interdiction engage autant qu'une demande : « aucun accès direct ne sera accepté ». */
const PROHIBITED =
  /\b(aucune?|nul|nulle)\b[^.]*\b(accepte|autorise|tolere|admis|permis)|\b(?:n'est|ne sont|ne sera|ne seront) (?:pas|en aucun cas|plus) (?:autorise|accepte|admis|permis|tolere)\w*|\bnon autorisee?s?\b|\bsans (?:ajouter|modifier|supprimer|en modifier)\b|\b(interdite?s?|proscrite?s?|exclue?s?)\b|\bne (peut|peuvent|pourra|pourront|pouvant) (pas|en aucun cas|quitter|etre)|\bne (?:sort|sortent|quitte|quittent|transite|transitent|circule|circulent) (?:pas|jamais|en aucun cas)\b|\bne sont (?:pas|jamais) (?:transfere|heberge|stocke|exporte|communique|copie)e?s?\b|^(?:pas|aucune?) (?:de |d')?\s?[a-z][^.;]{2,60}? (?:hors|sans|en dehors|avant|vers)\b|\b(?:pas|aucune?) (?:de |d')?(?:sous-traitan\w+|portage|independants?|freelances?|offshore|delocalisation)\b/;
function classify(said: string, hint: Category | null): Category {
  // « Pendant toute la durée du marché » date une obligation, elle ne fixe pas une clause.
  const norm = said.replace(
    /\b(?:pendant|durant|sur|tout au long de) (?:toute )?(?:la duree )?(?:d'execution )?(?:du |de la |de l')\s?(?:marche|contrat|mission|prestation|accord-cadre)\b/g,
    '',
  );
  if (PAGES.test(norm)) return 'livrable';
  if (/\b(?:est|sont|sera|seront) (?:jointe?s?|annexee?s?|insere?e?s?) (?:a |au |aux |dans )/.test(norm)) return 'livrable';
  if (/\breferences?\b[^.]*(de |d')/.test(norm) && /fourn\w+|present\w+|join\w+|justifi\w+/.test(norm)) return 'livrable';
  if (DELAY.test(norm) && durations(norm).length) return 'sla';
  // « Trois environnements sont attendus : recette, préproduction et production » dimensionne l'hébergement : ce n'est pas une fonction du logiciel.
  if (
    /\benvironnements?\b/.test(norm) &&
    /\b(?:recette|preproduction|production|developpement|integration|qualification)\b/.test(norm) &&
    !CAPABILITY.test(norm) &&
    !USER_CAN.test(norm)
  )
    return 'architecture';
  let best: Category = hint && hint !== 'contexte' && hint !== 'critere' && hint !== 'objectif' ? hint : 'fonctionnel',
    top = 0;
  for (const [cat, terms] of Object.entries(CATEGORY_TERMS) as [Category, [string, number][]][]) {
    let score = hint === cat ? 2.5 : 0;
    for (const [t, w] of terms) if (has(norm, [t]).length) score += w;
    if (score > top) {
      top = score;
      best = cat;
    }
  }
  // Afficher un taux de disponibilité est une fonction ; s'y engager est un niveau de service.
  if (best === 'sla' && !/\d/.test(norm) && /\b(portail|application|tableaux? de bord|ecran|presenter|afficher)\b/.test(norm)) return 'fonctionnel';
  return best;
}

/** Ligne d'un tableau d'engagements : « Bloquante : prise en charge 30 minutes, rétablissement 4 heures ». */
function serviceTitle(row: string): string {
  const cells = row.split(' | ').map((c) => {
      const k = c.indexOf(' : ');
      return k > 0 && k < 40 ? { head: c.slice(0, k), value: c.slice(k + 3) } : { head: '', value: c };
    }),
    measured = cells.slice(1).filter((c) => durations(normalize(c.value)).length || /\d\s*%/.test(c.value));
  if (!measured.length || !measured.every((c) => c.head))
    return truncate(
      cells
        .map((c) => c.value)
        .slice(0, 3)
        .join(', '),
      100,
    );
  // « Engagement : Prise en charge | Délai : 15 minutes » : la colonne de la mesure ne dit rien, celle de l'engagement dit tout.
  const only =
    measured.length === 1 &&
    /^(?:delais?|cibles?|valeurs?|seuils?|objectifs?|durees?|engagements?|niveaux?|taux|temps|attendus?|maximums?)\b/.test(
      normalize(measured[0]!.head),
    )
      ? cells
          .slice(1)
          .find(
            (c) =>
              c !== measured[0] &&
              c.value.trim().length > 3 &&
              !/\d/.test(c.value) &&
              !/^(?:sans objet|neant|aucune?|non applicable|non precise)\b/.test(normalize(c.value)) &&
              !/^(?:penalites?|sanctions?|commentaires?|observations?|remarques?)\b/.test(normalize(c.head)),
          )
      : null;
  if (only) return truncate(`${capitalize(cells[0]!.value)} : ${lcFirst(only.value)} ${measured[0]!.value}`, 110);
  // « Délais maximaux, prise en charge » : le groupe de colonnes tombe, la mesure reste.
  return truncate(
    `${capitalize(cells[0]!.value)} : ${measured
      .slice(0, 2)
      .map((c) => `${lcFirst(c.head.replace(/^.{3,40}, (?=\p{L})|^\p{L}[\p{Ll} ]{3,40} (?=\p{Lu}\p{Ll})/u, ''))} ${c.value}`)
      .join(', ')}`,
    110,
  );
}
/** Un parc cité pour décrire les références ou la taille du candidat ne mesure pas le marché. */
const ELSEWHERE =
  /\breferences?\b[^.;]{0,80}\b(?:portant|similaires?|comparables?|equivalentes?|d'au moins|de moins de|recentes?)\b|\bchiffre d'affaires\b/;
/** « L'équipe compte 22 personnes, réparties en trois squads » : l'équipe du projet, pas l'effectif du client. */
const TEAM =
  /\b(?:equipe|squads?|direction|dsi|departement|pole|cellule)\b[^.;]{0,40}\b(?:compte|reunit|regroupe|comprend|rassemble)|\breparti\w* en [a-z0-9]+ (?:squads?|equipes?|poles?|cellules?)\b|\bl'\s?equipe\b[^|]*\belle compte\b/;
/** Lignes qui se partagent un même parc : leur somme en donne la taille. */
const SHARES = [
  ['virtuel', 'physique'],
  ['linux', 'windows', 'unix', 'aix'],
  ['preproduction', 'production', 'recette', 'developpement', 'qualification', 'integration', 'formation'],
  ['interne', 'externe'],
  ['fixe', 'portable', 'mobile'],
];
/** « Limité à 60 pages », « 50 pages au plus ». */
const PAGES =
  /\b(?:limitee?s? a|n'excede(?:nt|ra|ront)? pas|ne (?:depasse|excede)(?:nt|ra|ront)? pas|ne (?:doit|doivent|devra|devront|peut|peuvent) pas (?:depasser|exceder)|pas plus de|maximum(?: de)?|au plus) \d{1,3} pages\b|\b\d{1,3} pages (?:au plus|maximum|au maximum|maximales?)\b/;
/** Fiche de poste : chaque ligne y est une condition, sans verbe. */
const PROFILE_LINE =
  /^(?:(?:sa |son |ses |leurs? |les? |la )?(?:missions?|roles?|taches?|responsabilites?|activites?)(?= ?:)|experience|lieu|localisation|site|presence|teletravail|anglais|langues?|niveau d'anglais|habilitations?|permis|diplomes?)\b[^:]{0,40}(?::|\bexige|\brequis|\bobligatoire)/;

/* ---------- Matrice d'exigences ---------- */
const REF_HEAD =
    /^(?:ref\w*\.?|n°|no|numero|num\.?|id|identifiant|code|item|reperes?|rep\.?)(?: (?:de l'\s?|d'|de la |du )?(?:exigence|besoin|fonction\w*))?$/,
  WHAT_HEAD =
    /^(?:(?:libelle|description|intitule|enonce|designation|details?|texte)(?: (?:de l'|de la |du |des |d')\s?(?:exigence|besoin|fonction\w*|demande|specification)s?)?|exigences?(?: \w+)?|besoins?(?: \w+)?|fonction(?:nalite)?s?(?: attendues?)?|specifications?|attendus?|demandes?)$/;
const LETTERS =
    /^(?:priorite|importance|criticite|moscow|caractere\b.*|(?:niveau|degre) d(?:e |')\s?(?:exigence|priorite|obligation|importance|criticite)|(?:obligat|imperati|exige|requis)\w*\b.*|[mo] ?\/ ?[sfn]\b.*)$/,
  WORDS_ONLY = /^(?:niveau|type|nature|statut|classification|categorie)$/;
type Level = 'obligatoire' | 'souhaite' | 'exclu' | 'eliminatoire';
/** « O », « Must », « Obligatoire : Non », « P3 » : le degré d'exigence tel que la colonne l'exprime. Une lettre seule ne se lit que sous un en-tête qui l'explique. */
function levelOf(title: string, value: string): Level | null {
  const head = title.replace(/\s*\(.*$/, '') || title,
    v = normalize(value).replace(/[.\s]+$/, ''),
    letters = LETTERS.test(head);
  if (!letters && !WORDS_ONLY.test(head)) return null;
  if (/^(?:won'?t(?: have)?(?: this time)?|hors perimetre|exclue?s?|sans objet)$/.test(v) || (letters && v === 'w')) return 'exclu';
  if (/^eliminatoires?$/.test(v)) return 'eliminatoire';
  if (
    /^(?:obligatoires?|exige\w*|imperati\w*|indispensables?|requis\w*|must(?: have)?|essentiel\w*|bloquant\w*|minimum|minimal\w*)$/.test(v) ||
    (letters && /^(?:o|oui|x|✓|✔|m|e|i|haute?|elevee?|critique|forte?|moyenne?|normale?|p ?[012]|[12])$/.test(v))
  )
    return 'obligatoire';
  if (
    /^(?:souhait\w*|facultati\w*|option\w*|conforts?|apprecie\w*|desir\w*|should(?: have)?|could(?: have)?|nice to have)$/.test(v) ||
    (letters && /^(?:n|non|s|c|d|f|basse?|faible|p ?[34]|[34]|-)$/.test(v))
  )
    return 'souhaite';
  return null;
}
interface Sheet {
  ref: string | null;
  /** Ce que la ligne demande, sans ses colonnes de gestion. */ what: string;
  /** Texte à lire : la ligne entière quand une autre colonne porte une valeur. */ text: string;
  level: Level | null;
  priority: Priority | null;
}
/** Ligne d'une matrice d'exigences : un énoncé, avec une référence ou un degré. Les autres tableaux gardent leur lecture propre. */
export function requirementRow(row: string): Sheet | null {
  const cells = row.split(' | ').map((c) => {
    const k = c.indexOf(' : ');
    return k > 0 && k < 60 ? { head: normalize(c.slice(0, k)), value: c.slice(k + 3).trim() } : { head: '', value: c.trim() };
  });
  if (cells.filter((c) => c.head).length < 2) return null;
  const said = cells.filter((c) => WHAT_HEAD.test(c.head) && c.value.length > 7).sort((a, b) => b.value.length - a.value.length)[0],
    ref = cells.find((c) => c !== said && (REF_HEAD.test(c.head) || /^[A-Z]{1,6}[-_. ]?\d{1,4}(?:[.-]\d{1,3})*$/.test(c.value))),
    mark = cells.map((c) => ({ c, level: c === said || c === ref ? null : levelOf(c.head, c.value) })).find((x) => x.level);
  if (!said || (!ref && !mark)) return null;
  const more = cells.filter(
    (c) =>
      c !== said &&
      c !== ref &&
      c !== mark?.c &&
      /\d/.test(c.value) &&
      !/^(?:commentaires?|observations?|remarques?|lot|phase|version|date)\b/.test(c.head),
  );
  return {
    ref: ref?.value ?? null,
    what: said.value,
    text: more.length ? row : said.value,
    level: mark?.level ?? null,
    priority: mark && /^(?:p ?1|1|critique|bloquant\w*|haute?|elevee?)$/.test(normalize(mark.c.value)) ? 'P2' : null,
  };
}

/** « Déploiement avant le 1er septembre 2027, sinon on rate la rentrée » : ce qui précède l'échéance la nomme. */
const what = (s: string, d: ReadDate): string => {
  const at = findDates(s).find((x) => x.day === d.day)?.index ?? 0,
    head = s
      .slice(0, at)
      .replace(
        /\s*(?:,\s*)?(?:au plus tard|avant|d['’]ici|jusqu['’]au|pour|fixée?s? (?:au|le)|prévue?s? (?:le|au|pour le)|attendue?s? (?:le|pour le)|échéance)?\s*(?:le|au|du)?\s*(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)?\s*$/i,
        '',
      )
      .trim();
  return head.length > 3 && head.length < 90 ? headline(head) : headline(s);
};
interface Raw {
  f: DraftFinding;
  norm: string;
  doc: string;
}
/** Groupe sujet tel qu'écrit, retrouvé derrière le sujet normalisé que donne la lecture du verbe. */
function subjectOf(s: string, who: string): { raw?: string; who?: string } {
  if (who.length < 5 || who.length > 70 || /^(?:il|elle|ils|elles|on|nous|vous|ce|cela|ceci|qui)$/.test(who)) return {};
  for (let i = Math.max(3, who.length - 4); i <= Math.min(s.length, who.length + 12); i++)
    if (
      /[\s,]/.test(s[i] ?? ' ') &&
      normalize(s.slice(0, i))
        .trim()
        .replace(/[,;:]$/, '') === who
    )
      return {
        raw: s
          .slice(0, i)
          .trim()
          .replace(/[,;:]$/, ''),
        who,
      };
  return {};
}
/** « 48 mois » se dit « 4 ans », « 18 mois » reste « 18 mois ». */
export const span = (months: number): string => (months >= 12 && months % 12 === 0 ? plural(months / 12, 'an') : `${months} mois`);

export function analyzeByRules(source: SourcePassage[], ctx: AnalysisContext): AnalysisResult {
  const passages = source.map(tidy);
  const out: Raw[] = [];
  const add = (
    p: SourcePassage | null,
    excerpt: string | null,
    f: Partial<DraftFinding> & Pick<DraftFinding, 'category' | 'title' | 'statement'>,
  ) => {
    const norm = normalize(f.statement);
    out.push({
      norm,
      doc: p?.document ?? '',
      f: {
        nature: 'fait',
        obligation: 'information',
        priority: 'P3',
        weight: null,
        topics: topicsOf(norm),
        value: null,
        confidence: 'haute',
        passageId: p?.id ?? null,
        excerpt,
        ...f,
      },
    });
    return out.length - 1;
  };
  const slaSeen: { v: SlaValue; p: SourcePassage; s: string }[] = [];
  const dates: (ReadDate & { p: SourcePassage; s: string })[] = [];
  const volumes: (Volume & { p: SourcePassage; s: string; /** Somme de plusieurs lignes d'un même parc. */ shared?: boolean })[] = [],
    lengths: Length[] = [],
    budgets: Money[] = [];
  let criteria: Criterion[] = [];
  const missed: SourcePassage[] = [];
  let spoken: {
    section: string | null;
    owned: boolean;
    /** Dernier sujet nommé, tel qu'écrit et sur texte normalisé, avec sa nature. */ raw?: string;
    who?: string;
    subject?: Subject;
  } = { section: null, owned: false };
  let lead: { section: string | null; mandatory: boolean; excluded: boolean; pieces?: boolean } = {
    section: null,
    mandatory: false,
    excluded: false,
  };
  const buyerSeen = buyerIn(passages, ctx.clientName),
    names = buyerSeen.aliases,
    outline = new Outline(passages),
    near = [...new Set(passages.flatMap((p) => findDates(p.text).map((d) => d.day)))];

  for (const [rank, p] of passages.entries()) {
    outline.at(p);
    if (p.kind === 'titre') {
      lead = { section: p.section, mandatory: false, excluded: false };
      continue;
    }
    if (p.kind === 'tableau' && !/\d/.test(p.text) && !p.text.includes(' : ')) continue; // ligne d'en-tête
    // « Données au 31 décembre 2025 | Valeur » : l'en-tête que chaque ligne suivante reprend devant sa valeur.
    if (p.kind === 'tableau' && passages[rank + 1]?.versionId === p.versionId && passages[rank + 1]!.text.startsWith(`${p.text.split(' | ')[0]} : `))
      continue;
    const sec = normalize(p.section ?? ''),
      { hint, place, trail } = outline,
      working = place === 'travail',
      asking = ctx.serviceType === 'regie' && place === null;
    const sheet = p.kind === 'tableau' ? requirementRow(p.text) : null,
      strong = FIRM_CHAPTER.test(trail.join(' ')),
      mark = [out.length, volumes.length, criteria.length, dates.length].join();
    const units = (p.kind === 'texte' ? sentences(p.text) : sheet ? mixed(sheet.text) : mixed(p.text)).flatMap(clauses);
    for (const [at, s] of units.entries()) {
      const norm = normalize(s),
        noun = /^cel(?:le|ui)s? (?:de|des|du) /.test(norm) && units[at - 1]?.match(/^(?:L['’]|La |Le |Les |Une? )[\p{L}-]{4,}/iu)?.[0];
      let named = noun ? `${noun}${s.slice(s.indexOf(' '))}` : s;
      if (
        norm.length < (sheet || hint === 'critere' ? 3 : 12) ||
        (p.kind === 'texte' && (MAIL_HEADER.test(norm) || (CHATTER.test(norm) && !findDates(s).length)))
      )
        continue;
      if (HOSTILE.test(norm)) {
        add(p, s, {
          category: 'risque',
          nature: 'deduction',
          priority: 'P2',
          title: 'Passage adressé à un outil de lecture automatique',
          statement: `« ${truncate(s, 240)} » Cette consigne s’adresse à un logiciel. Elle n’est pas suivie et ne compte pas comme une exigence.`,
        });
        continue;
      }
      const inList = p.kind === 'liste' && lead.section === p.section && lead.mandatory,
        piece = inList && !!lead.pieces,
        announced = /\b(?:sont|est) (?:hors|exclue?s?|a la charge)[^:]*:$|\bne sont pas (?:compris|inclus|demande|prevu|concerne)\w*[^:]*:$/.test(
          norm,
        );
      // Ce que le client écarte : ni exigence, ni volume, ni travail à chiffrer.
      // Les pièces que le client remet : le chapitre du dossier de consultation, ou la phrase qui en parle.
      // Au présent, dans le contexte, « géré par la direction informatique » décrit l'existant : le volume cité reste à chiffrer.
      const existing = PRESENT_STATE.test(norm) && (hint === 'contexte' || NOWADAYS.test(norm));
      const voice = voiceOf(norm, names, s),
        asked = ASKED.test(norm) && !SEEKS.test(norm),
        chat = CHATTER.test(norm) || /\bn'est pas (?:determinant|redhibitoire)/.test(norm);
      // « Nous fournissons l'ordinateur et les accès » : le client s'en charge, rien n'est à chiffrer.
      const theirs =
        !!voice &&
        voice.subject === 'client' &&
        isBuyer(voice.who, names) &&
        !['pouvoir', 'passe', 'conditionnel'].includes(voice.tense) &&
        place !== 'contexte' &&
        GIVES.test(norm) &&
        !asked;
      if (
        (refuses(norm) && !existing) ||
        theirs ||
        announced ||
        (p.kind === 'liste' && lead.section === p.section && lead.excluded) ||
        (hint === 'exclusion' && !MANDATORY.test(norm)) ||
        sheet?.level === 'exclu'
      ) {
        if (p.kind !== 'liste') lead = { section: p.section, mandatory: false, excluded: announced };
        if (!announced)
          add(p, s, {
            category: 'exclusion',
            priority: 'P3',
            title: exclusionTitle(s, theirs),
            statement: s,
            ...(PRESENT_STATE.test(norm) && volumesIn(s).length
              ? {
                  question: `« ${truncate(s, 200)} » Cette prestation reste-t-elle au client pendant le marché, ou s’agit-il de la situation actuelle ?`,
                }
              : {}),
          });
        continue;
      }
      const eliminatory = ELIMINATORY.test(norm) || sheet?.level === 'eliminatoire',
        userCan = USER_CAN.test(norm) && hint !== 'contexte',
        desired =
          sheet?.level === 'souhaite' ||
          (sheet?.level !== 'obligatoire' &&
            !userCan &&
            ((DESIRED.test(norm) && !/\b(doit|doivent|devra|devront)\b/.test(norm) && !(voice?.subject === 'client' && voice.tense === 'pouvoir')) ||
              /competences? appreciees?/.test(norm)));
      const spans = durations(norm),
        found = findDates(s),
        buyer = BUYER_ACTION.test(norm),
        dated = found.length > 0,
        acts =
          voice?.subject === 'client' &&
          voice.tense !== 'pouvoir' &&
          !/\b(?:doit|doivent|devra|devront) (?:pouvoir|etre|disposer|avoir)\b/.test(norm);
      const future =
        FUTURE_VERB.test(norm) && !buyer && !dated && hint !== 'contexte' && !(acts && !DUTY.test(norm)) && voice?.subject !== 'document';
      const judged = hint === 'critere' && !/\b(?:attributaire|titulaire|prestataire|candidats? (?:retenus?|pressentis?|selectionnes?))\b/.test(norm);
      const duty =
        hint !== 'contexte' &&
        !judged &&
        (DUTY.test(norm) ||
          (PROVIDER.test(norm) && !PERMISSIVE.test(norm)) ||
          (DELAY.test(norm) && spans.length > 0 && !dated) ||
          (/plage|horaires?|heures? (?:de service|d'ouverture)|couverture|\b(?:support|assistance|centre de services?|hotline|supervision|astreinte)\b/.test(
            norm,
          ) &&
            !!coverage(norm)) ||
          (working && !buyer && FUTURE_PASSIVE.test(norm)) ||
          (working && !buyer && ((CAPABILITY.test(norm) && !LEGACY.test(norm)) || userCan || (TIMED.test(norm) && !PAYMENT.test(norm)))));
      // Écrit au présent dans un chapitre d'exigences, numéroté, ou propre à l'exécution du contrat : cela engage, avec une confiance moyenne.
      const facts = LEGACY.test(norm) || NOWADAYS.test(norm) || PRESENT_STATE.test(norm);
      // « Notre intranet date de 2015. Il ne fonctionne pas sur mobile » : le pronom reprend un sujet qui n'est pas la prestation.
      const relay = !!voice && /^(?:il|elle|ils|elles|celui-ci|celle-ci|ceux-ci|celles-ci)$/.test(voice.who),
        foreign = relay && spoken.section === p.section && spoken.owned,
        heir = relay && spoken.section === p.section && spoken.raw && !spoken.owned ? spoken : null,
        told = heir ? norm.replace(/^(?:il|elle|ils|elles|celui-ci|celle-ci|ceux-ci|celles-ci)\b/, heir.who!) : norm;
      // « Elle ne dépasse pas 50 pages » : l'intitulé reprend le sujet que le pronom remplace.
      if (heir) named = s.replace(/^\s*\p{L}+(?:-ci)?/u, heir.raw!);
      const supplied =
        /\b(?:dossier (?:de|des) (?:la )?consultation|dce)\b/.test(trail[0] ?? '') ||
        /^(?:le |ce |l'ensemble du )?\s?dossier de (?:la )?consultation\b/.test(told);
      if (voice && !relay)
        spoken = {
          section: p.section,
          ...subjectOf(s, voice.who),
          subject: voice.subject,
          owned:
            voice.subject === 'client' ||
            voice.tense === 'passe' ||
            LEGACY.test(norm) ||
            NOWADAYS.test(norm) ||
            (!MANDATORY.test(norm) && !binds(voice, norm) && voice.subject === 'chose'),
        };
      // En régie, chaque puce d'un profil est une de ses conditions : « 10 ans d'expérience minimum », « Lyon, 3 jours sur site ».
      const profile =
        ctx.serviceType === 'regie' &&
        p.kind === 'liste' &&
        hint !== 'livrable' &&
        place !== 'procedure' &&
        place !== 'contexte' &&
        !dated &&
        norm.split(' ').length > 2 &&
        !NAMELY.test(norm);
      const bound =
        !judged &&
        !foreign &&
        place !== 'contexte' &&
        !LEGACY.test(norm) &&
        !NOWADAYS.test(norm) &&
        !desired &&
        binds(voice, norm) &&
        (working ||
          (hint === 'livrable' && place === 'procedure') ||
          (place !== 'procedure' && ((asking && isMission(voice!.who)) || voice!.subject === 'prestataire' || isJob(voice!.who))));
      const expected =
        working &&
        hint !== 'critere' &&
        !onlyCounts(s) &&
        ((p.kind === 'liste' &&
          (EXPECTED.test(trail[0] ?? '') ||
            isInfinitive(norm.replace(/^(?:ne pas |pouvoir |se |s'\s?|y |en |l'\s?|le |la |les )*/, '').split(/[^a-z]/)[0]!))) ||
          (hint === 'livrable' && !voice) ||
          (!voice &&
            !dated &&
            place === 'travail' &&
            hint !== 'objectif' &&
            p.kind !== 'tableau' &&
            norm.split(' ').length > 2 &&
            (p.kind === 'liste' || /[.;]$/.test(s.trim())) &&
            !NAMELY.test(norm) &&
            !names.some((n) => norm.startsWith(n))));
      const stated =
          hint !== 'contexte' &&
          !judged &&
          !facts &&
          (CODED.test(s) ||
            (strong && NORMATIVE.test(norm)) ||
            ENGAGED.test(norm) ||
            (p.kind === 'liste' && hint === 'livrable') ||
            PAGES.test(norm) ||
            (ctx.serviceType === 'regie' && PROFILE_LINE.test(norm)) ||
            profile),
        formal =
          place !== 'contexte' && !dated && !supplied && (voice?.subject === 'procedure' || heir?.subject === 'procedure') && FORMAL.test(told);
      // Un plafond, une clause, un minimum d'équipe ou un périmètre énoncé engagent dans tous les chapitres, hors de la présentation du client.
      const here = place !== 'contexte' && !facts && !supplied,
        limit = here && LIMIT.test(norm),
        clause = here && CLAUSE.test(norm),
        floor = here && working && !!voice && /\bau (?:minimum|moins)\b/.test(norm) && !names.some((n) => voice.who.startsWith(n)),
        field =
          here &&
          working &&
          voice?.tense === 'etat' &&
          /^(?:les?|la|l')\s?(?:modules?|applications?|domaines?|processus|sites?|perimetre|environnements?|composants?|systemes?|services?|fonctions?)\b[^.;]{0,30}\b(?:concernee?s?|couverte?s?|vise(?:e|s|es)?|retenue?s?|inclus(?:es?)?)$/.test(
            voice.who,
          );
      // « Pièce : Acte d'engagement | Précisions : Complété et daté par le candidat » : une pièce par ligne.
      const paper =
        p.kind === 'tableau' &&
        !sheet &&
        !supplied &&
        !dated &&
        (hint === 'livrable' || place === 'procedure') &&
        /^(?:pieces?|documents?|livrables?|elements?|rubriques?|parties?)\b[^:|]{0,30} : /.test(norm);
      const mandatory =
        !desired &&
        !chat &&
        !(acts && !asked && !sheet && !inList && !limit && !floor) &&
        !(buyer && !/\b(doit|doivent|devra|devront|obligatoire)/.test(norm) && FUTURE_VERB.test(norm)) &&
        (!!sheet ||
          stated ||
          formal ||
          limit ||
          clause ||
          floor ||
          field ||
          paper ||
          (expected && !facts && !acts) ||
          asked ||
          bound ||
          MANDATORY.test(norm) ||
          future ||
          PROHIBITED.test(norm) ||
          duty ||
          inList ||
          (p.kind === 'liste' && /livrables? attendus|services? attendus/.test(sec)) ||
          (p.kind === 'tableau' && hint === 'sla') ||
          /competences? obligatoires?|experience minimale|certification attendue/.test(norm));
      if (p.kind !== 'liste')
        lead = {
          section: p.section,
          mandatory: /:$/.test(s) && !supplied && (mandatory || HANDING.test(told) || /suivant/.test(norm) || (here && COVERS.test(norm))),
          excluded: false,
          pieces: /:$/.test(s) && !supplied && HANDING.test(told) && voice?.subject !== 'client',
        };

      // Dates porteuses d'un rôle. Une échéance de la procédure devient un jalon de l'affaire, pas une exigence.
      let procedural = false,
        carried = false,
        milestone: FindingValue | null = null,
        due: ReadDate | null = null;
      // « Une visite est obligatoire. Elle aura lieu le 9 février » : le pronom reprend le sujet de la phrase d'avant.
      const subject = /^(?:elles?|ils?|celles?-ci|ceux-ci|celui-ci)\b/.test(norm) && at ? `${units[at - 1]} ` : '';
      if (!LEGACY.test(norm) || ENDS.test(norm))
        for (const d of datesIn(s, place, subject, trail[0], near)) {
          // Une échéance de travail complète l'exigence qui la porte : « une version pilote est livrée au plus tard le 15 novembre ».
          if (d.role === 'jalon' && !d.label) {
            milestone = { kind: 'date', role: 'jalon', day: d.day, time: d.time };
            due = { ...d, label: what(s, d) };
            continue;
          }
          dates.push({ ...d, p, s });
          if (PROCEDURE.has(d.role)) procedural = true;
          else carried = true;
        }
      // Critères de notation
      const marks = ELIMINATORY.test(norm) ? [] : criteriaIn(s, p, hint === 'critere');
      criteria.push(...marks);
      if (marks.length) continue;
      // Valeurs de service et volumes
      const slas = slaValues(norm);
      for (const v of slas) slaSeen.push({ v, p, s });
      const wide = p.kind === 'tableau' && /\| .* \|/.test(s),
        known = volumes.length;
      const counted = volumesIn(
        wide
          ? s
              .split(' | ')
              .filter((c, k) => k === 0 || new RegExp(`^(?:unites?\\b[^:|]{0,12} ?: \\D+|(?:[^:|]{2,40} ?: )?${NUM})$`).test(normalize(c)))
              .join(' | ')
          : s,
      );
      if (wide) counted.push(...measuresIn(s).filter((m) => !counted.length || !m.driver.startsWith('autre:')));
      if (!chat && place !== 'procedure')
        for (const v of counted)
          if (
            !(v.driver === 'utilisateurs' && v.value < 15) &&
            !(v.driver === 'autre:effectif' && TEAM.test(`${relay && at ? normalize(units[at - 1]!) : ''} ${norm}`)) &&
            !ELSEWHERE.test(norm)
          )
            volumes.push({ ...v, p, s });

      // « Le périmètre comprend 26 applications » : le volume dit tout, la phrase n'ajoute pas un second constat.
      const onlyVolume = volumes.length > known && !technologiesIn(norm).length;
      // « Postes à quai | 23 » : une ligne de volumétrie est dite par son volume.
      if (p.kind === 'tableau' && !sheet && volumes.length > known && !slas.length) continue;
      if (eliminatory) {
        add(p, s, {
          category: 'eliminatoire',
          obligation: 'obligatoire',
          priority: 'P1',
          title:
            LATE.test(norm) && /^(?:passe|celles?|ceux|elles?|ils?)\b/.test(norm)
              ? 'Réponse remise hors délai : écartée'
              : headline(sheet && s === p.text ? sheet.what : named),
          statement: sheet?.ref ? `${sheet.ref} : ${s === p.text ? sheet.what : s}` : s,
        });
        continue;
      }
      const passing = p.kind === 'tableau' && norm.match(/^(?:type de |mode de )?(?:procedure|passation)\b[^:|]{0,20}(?: : | \| )/);
      if (passing) {
        add(p, s, {
          category: 'contractuel',
          title: ((v) => (/^proc[ée]dure\b/i.test(v) ? capitalize(v) : `Procédure : ${lcFirst(v)}`))(
            truncate(s.slice(passing[0].length).split(/[,;|]/)[0]!.trim(), 80),
          ),
          statement: s,
        });
        continue;
      }
      if (procedural) continue;
      const budget = budgetIn(norm);
      if (budget) {
        budgets.push(budget);
        const { value, written, basis, min, yearly } = budget;
        add(p, s, {
          category: 'budget',
          title: `Budget indiqué : ${min ? `de ${euros(basis === 'ttc' ? Math.round(min * VAT) : min)} à ` : ''}${euros(written)}${yearly ? ' par an' : ''}${basis === 'ttc' ? ` toutes taxes, soit ${euros(value)} hors taxes` : basis === 'ht' ? ' hors taxes' : ''}`,
          statement: s,
          value: { kind: 'montant', value, ...(min ? { min } : {}), ...(yearly ? { yearly } : {}) },
          ...(basis ? {} : { question: `Le budget de ${euros(written)} s’entend-il hors taxes ou toutes taxes comprises ?` }),
        });
      }
      // Durée du contrat : elle multiplie toutes les charges récurrentes.
      const length = /\b(?:doit|doivent|devra|devront)\b/.test(norm) ? null : contractLength(s);
      if (length) {
        lengths.push(length);
        add(p, s, {
          category: 'contractuel',
          priority: 'P2',
          title: `${ctx.serviceType === 'regie' ? 'Durée de la mission' : 'Durée du marché'} : ${span(length.months)}${length.renewal ? `, reconductible pour ${span(length.renewal)} de plus` : ''}`,
          statement: s,
          value: { kind: 'duree', ...length },
        });
      }
      if (budget || length) continue;
      // « Conclu pour 3 ans. Il est reconductible deux fois un an » : la reconduction complète la durée lue juste avant.
      if (
        at &&
        lengths.length &&
        /^(?:il|elle|le marche|le contrat|l'\s?accord-cadre|cette duree|celui-ci)\s?(?:est|sera|peut etre|pourra etre)\b.{0,40}\b(?:reconduc|reconduit|renouvel|prorog|prolong)/.test(
          norm,
        )
      ) {
        const term = out.findLast((x) => x.f.value?.kind === 'duree'),
          whole = contractLength(`${units[at - 1]} ${s}`),
          old = lengths.at(-1)!;
        if (term && whole && whole.months === old.months && whole.renewal > old.renewal) {
          old.renewal = whole.renewal;
          term.f.value = { kind: 'duree', ...whole };
          term.f.title = `${term.f.title.split(',')[0]}, reconductible pour ${span(whole.renewal)} de plus`;
          if (term.f.excerpt && p.text.includes(`${term.f.excerpt} ${s}`)) term.f.excerpt = `${term.f.excerpt} ${s}`;
          term.f.statement = `${term.f.statement} ${s}`;
          continue;
        }
      }
      const lots = norm.match(
          new RegExp(
            `\\b(?:divise|decompose|reparti|alloti|scinde|comprend|compose|decoupe)\\w*\\b[^.;]{0,20}?(${NUM}|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\\s+lots\\b`,
          ),
        ),
        single = /\bn'est pas alloti\b|\bnon alloti\b|\blot unique\b/.test(norm);
      if ((lots || single) && /\b(?:marche|consultation|accord-cadre|prestations?)\b/.test(norm)) {
        add(p, s, {
          category: 'contractuel',
          title: single ? 'Marché non alloti' : `Marché en ${toNumber(lots![1]!)} lots`,
          statement: s,
          priority: 'P2',
        });
        continue;
      }
      const valid =
        /\b(?:offres?|propositions?)\b/.test(norm) && /\bvalab\w+|\bvalidite\b|\bvalides?\b/.test(norm)
          ? s.match(/\b\d{2,3}\s(?:jours|mois)(?:\s(?:calendaires|ouvrés|francs))?/)?.[0]
          : null;
      if (valid) {
        add(p, s, { category: 'contractuel', obligation: 'obligatoire', title: `Validité de l’offre : ${valid}`, statement: s });
        continue;
      }
      if (hint === 'contexte' && INTENT.test(norm) && (voice?.subject === 'client' || relay || /^c'\s?est /.test(norm)) && !asked) {
        add(p, s, {
          category: 'objectif',
          priority: 'P2',
          title: headline(
            s.replace(
              /^.{2,90}?\s(?:souhait\p{L}+|veu(?:t|lent)|voulons|enten(?:d|dent|dons)|cherch\p{L}+ à|envisag\p{L}+(?: de)?|ambitionn\p{L}+(?: de)?)\s+/iu,
              '',
            ),
          ),
          statement: s,
        });
        continue;
      }
      if (desired && WISH.test(norm) && !/\b(candidat|titulaire|prestataire|option)/.test(norm)) {
        add(p, s, {
          category: 'objectif',
          priority: 'P2',
          title: headline(s.replace(/^.{2,60}?\s(?:souhaite|veut|entend|cherche à|attend)\s+/i, '')),
          statement: s,
        });
        continue;
      }
      // « La prise en charge débute le 5 avril » : la date relevée dit déjà toute la phrase.
      if (carried && !asked && !sheet && !slas.length && !MANDATORY.test(norm) && !future && !desired && p.kind !== 'liste') continue;
      // Un tarif journalier garde sa valeur : la borne haute quand le client donne une fourchette.
      if (/\b(?:tjm|taux journalier|tarif journalier)\b[^.]*\d/.test(norm) && !sheet) {
        const m = [...norm.matchAll(new RegExp(`(${NUM})\\s*(?:€|euros?)`, 'g'))].map((x) => toNumber(x[1]!)).filter((x) => x >= 100 && x <= 3000);
        add(p, s, {
          category: 'budget',
          title: headline(named),
          statement: s,
          obligation: 'obligatoire',
          priority: 'P2',
          value: m.length ? { kind: 'montant', value: Math.max(...m) } : null,
        });
        continue;
      }
      // « Au titre de l'offre, il remet : » annonce la liste qui suit, où chaque ligne est relevée pour elle-même.
      const after = passages[rank + 1];
      if (/:$/.test(s) && !slas.length && !limit && after?.versionId === p.versionId && (after.kind === 'liste' || after.kind === 'tableau'))
        continue;
      if (mandatory || desired) {
        const kind =
            formal ||
            piece ||
            paper ||
            (hint === 'livrable' && ((!voice && !!expected) || (place === 'procedure' && !slas.length))) ||
            (p.kind === 'liste' && hint === 'livrable')
              ? 'livrable'
              : classify(norm, hint),
          plage = coverage(norm),
          category =
            (slas.length || (plage && !plage.full)) && ['fonctionnel', 'technique', 'planning'].includes(kind)
              ? 'sla'
              : ctx.serviceType === 'regie' && /^(?:lieu|localisation|site|presence|teletravail)\b/.test(norm)
                ? 'organisation'
                : profile && ['fonctionnel', 'technique'].includes(kind)
                  ? /\b(?:sites?|teletravail|presence|presentiel|lieu|locaux|bureaux|horaires?|deplacements?)\b/.test(norm)
                    ? 'organisation'
                    : 'competence'
                  : kind;
        const priority: Priority = desired ? 'P4' : category === 'sla' || category === 'reglementaire' ? 'P2' : 'P3';
        const value = slas[0] ?? (category === 'sla' ? plage : null) ?? milestone;
        const title = p.kind === 'tableau' && slas.length && !sheet ? serviceTitle(s) : headline(sheet && s === p.text ? sheet.what : named);
        add(p, s, {
          category,
          obligation: desired ? 'souhaite' : 'obligatoire',
          priority: sheet?.priority ?? priority,
          title,
          statement: sheet?.ref ? `${sheet.ref} : ${s === p.text ? sheet.what : s}` : s,
          value,
          confidence: sheet?.level || asked || MANDATORY.test(norm) || PROHIBITED.test(norm) || future || desired ? 'haute' : 'moyenne',
        });
        continue;
      }
      if (due) dates.push({ ...(due as ReadDate), p, s });
      if (chat || due) continue;
      if (
        SEEKS.test(norm) ||
        /(vise a|objectif (est|du)|ambition|afin de reduire|a pour but)/.test(norm) ||
        (hint === 'objectif' && p.kind === 'liste')
      )
        add(p, s, { category: 'objectif', title: headline(named), statement: s });
      else if (slas.length || /penalit/.test(norm) || REDUCTION.test(norm))
        add(p, s, { category: 'sla', obligation: 'obligatoire', priority: 'P2', title: headline(named), statement: s, value: slas[0] ?? null });
      else if (hint === 'contexte' && p.kind === 'texte' && out.filter((x) => x.f.category === 'contexte').length < 8)
        add(p, s, { category: 'contexte', title: truncate(headline(named), 80), statement: s });
      else if (/demarre le|(pour|de) \d+ mois/.test(norm)) add(p, s, { category: 'planning', title: headline(named), statement: s });
      else if (CATEGORY_TERMS.contractuel!.some(([t, w]) => w >= 4 && has(norm, [t]).length))
        add(p, s, { category: 'contractuel', title: headline(named), statement: s });
      else if (/certif/.test(norm) && certificationsIn(norm).length)
        add(p, s, { category: 'competence', obligation: 'obligatoire', title: headline(named), statement: s });
      // « Leur qualité n'a pas fait l'objet d'un audit » ne se comprend qu'avec la phrase d'avant : elle complète le constat qui en est tiré.
      else if (
        /^(leurs?|ses|son|sa|cela|ceci|ce dernier|cette derniere|celle-ci|celui-ci|ceux-ci|ils?|elles?) /.test(norm) &&
        out.at(-1)?.f.passageId === p.id &&
        out.at(-1)!.f.excerpt &&
        p.text.includes(`${out.at(-1)!.f.excerpt} ${s}`)
      ) {
        const last = out.at(-1)!;
        last.f.excerpt = `${last.f.excerpt} ${s}`;
        last.f.statement = `${last.f.statement} ${s}`;
        last.norm = normalize(last.f.statement);
      }
      // Dans un chapitre d'exigences, une phrase descriptive compte aussi : elle est relevée pour information, à qualifier par le relecteur.
      // Une mention sans point ni phrase (« Consultation RTV-2027-014, version rectifiée ») n'apprend rien sur le besoin.
      else if (
        p.kind !== 'tableau' &&
        working &&
        hint !== 'contexte' &&
        hint !== 'critere' &&
        !dated &&
        !buyer &&
        !onlyVolume &&
        norm.length > 30 &&
        !names.some((n) => norm.replace(/[.]$/, '') === n) &&
        !(p.kind === 'texte' && !/[.;:!?»)]$/.test(s.trim()) && (!voice || s.trim().split(/\s+/).length < 8))
      )
        add(p, s, { category: classify(norm, hint), title: headline(named), statement: s, confidence: 'moyenne' });
    }
    if (
      p.kind === 'tableau' &&
      mark === [out.length, volumes.length, criteria.length, dates.length].join() &&
      (hint !== 'contexte' || /\d/.test(p.text))
    )
      missed.push(p);
  }

  // Dédoublonnage : une exigence répétée est gardée une fois, à sa première occurrence.
  const kept: Raw[] = [];
  for (const r of out) {
    const st = stems(r.f.statement);
    const twin = kept.find(
      (k) =>
        k.f.category === r.f.category &&
        Math.abs(k.norm.length - r.norm.length) < 60 &&
        jaccard(stems(k.f.statement), st) > 0.85 &&
        numbersOf(k.norm) === numbersOf(r.norm) &&
        JSON.stringify(k.f.value) === JSON.stringify(r.f.value),
    );
    if (!twin) kept.push(r);
  }
  const findings = kept.map((k) => k.f);
  const push = (f: DraftFinding) => findings.push(f) - 1;
  const base = (
    p: SourcePassage | null,
    excerpt: string | null,
  ): Pick<DraftFinding, 'obligation' | 'weight' | 'value' | 'passageId' | 'excerpt'> => ({
    obligation: 'information',
    weight: null,
    value: null,
    passageId: p?.id ?? null,
    excerpt,
  });

  // Volumétrie
  // Dans un même document, deux nombres ne se contredisent que s'ils mesurent tous deux l'ensemble : « le parc compte 140 serveurs », puis « l'infrastructure comprend 95 serveurs ».
  const WHOLE =
    /\b(?:perimetre|parc|infrastructure|systeme d'information|service|centre)\b[^.;]{0,40}\b(?:compte|comprend|comporte|represente|reunit|traite|recoit)\b|\b(?:au total|nombre total)\b/;
  // « Applications critiques : 99,9 % », « autres applications : 99,5 % » : deux périmètres, deux engagements.
  const areaOf = (s: string): string | null => {
    const n = normalize(s),
      cell = n.match(
        /(?:^|\| )(?:perimetres?|applications?|services?|domaines?|sites?|environnements?|composants?|produits?|modules?|briques?|populations?) : ([^|]+?)(?: \||$)/,
      )?.[1];
    return (
      cell ??
      n
        .match(
          /\bautres (?:applications?|services?|serveurs?|environnements?|sites?)\b|\b(?:applications?|services?|serveurs?|environnements?|sites?) (?:non critiques?|critiques?|standards?|courante?s?|sensibles?|vitale?s?|importante?s?|secondaires?|de production|hors production|de recette|de developpement|de test)\b/,
        )?.[0]
        .replace(/s\b/g, '') ??
      null
    );
  };
  // Deux lots, deux profils : chacun a ses valeurs. Elles ne se contredisent que si le dossier parle du même.
  const LOT = /\b(?:lots?|tranches?|profils?|postes?|missions?) ?(?:n° ?)?(\d+|[a-d]\b)/,
    lotOf = (p: SourcePassage, s: string) => (normalize(s).match(LOT) ?? normalize(p.section ?? '').match(LOT))?.[0] ?? null,
    together = (a: { p: SourcePassage; s: string }, x: { p: SourcePassage; s: string }) => {
      const i = lotOf(a.p, a.s),
        j = lotOf(x.p, x.s),
        m = areaOf(a.s),
        n = areaOf(x.s);
      return (i === null || j === null || i === j) && (m === null || n === null || m === n);
    };
  const rival = (a: (typeof volumes)[number], x: (typeof volumes)[number]) =>
    together(a, x) &&
    a.unit === x.unit &&
    !(a.driver.startsWith('autre:') && x.p.versionId === a.p.versionId) &&
    Math.abs(x.value - a.value) / a.value > 0.02 &&
    (x.p.versionId !== a.p.versionId || (x.p.id !== a.p.id && WHOLE.test(normalize(x.s)) && WHOLE.test(normalize(a.s))));
  // « Serveurs virtuels | 118 », « Serveurs physiques | 9 » : 127 serveurs à exploiter, et le détail reste lisible.
  for (const [, rows] of Map.groupBy(
    volumes.filter((v) => v.p.kind === 'tableau'),
    (v) => `${v.driver}|${v.p.versionId}|${v.p.section}`,
  )) {
    if (rows.length < 2) continue;
    const names = rows.map((v) => cellsOf(v.s)[0]!.value),
      share = SHARES.find((f) => {
        const own = names.map((x) => f.find((k) => new RegExp(`\\b${k}`).test(normalize(x))));
        return own.every(Boolean) && new Set(own).size === own.length;
      });
    if (!share) continue;
    const first = rows[0]!,
      tag = (x: string) => x.split(/\s+/).find((w) => share.some((k) => normalize(w).startsWith(k))) ?? x;
    first.said = `${listFr(rows.map((v, i) => `${fr(v.value)} ${tag(names[i]!).toLowerCase()}`))}`;
    first.shared = true;
    first.value = rows.reduce((n, v) => n + v.value, 0);
    first.s = rows.map((v) => v.s).join(' ; ');
    for (const v of rows.slice(1)) volumes.splice(volumes.indexOf(v), 1);
  }
  const byDriver = Map.groupBy(volumes, (v) => v.driver);
  for (const [driver, list] of byDriver) {
    if (driver === 'utilisateurs' && list.length > 1) list.sort((a, b) => b.value - a.value);
    // Deux documents, deux valeurs : chacune reste un fait sourcé. Le chiffrage retient la plus exigeante, la contradiction est signalée plus bas.
    const first = list[0]!,
      others = driver === 'utilisateurs' ? [] : [...new Map(list.filter((x) => rival(first, x)).map((x) => [x.value, x])).values()].slice(0, 2);
    for (const v of [first, ...others])
      push({
        ...base(v.p, v.shared ? v.p.text : v.s),
        category: 'volumetrie',
        nature: 'fait',
        title: v.shared
          ? `${v.label} : ${fr(v.value)}, dont ${v.said}`
          : v.said
            ? `${v.as ?? v.label} : ${v.said}, soit ${fr(v.value)} par mois`
            : `${v.label} : ${v.min ? `de ${fr(v.min)} à ` : ''}${fr(v.value)}${v.unit ? ` ${v.unit}` : ''}`,
        statement: v.s,
        priority: 'P3',
        topics: topicsOf(normalize(v.s)),
        value: { kind: 'volume', driver, label: v.label, value: v.value, ...(v.min ? { min: v.min } : {}), ...(v.unit ? { unit: v.unit } : {}) },
        confidence: 'haute',
      });
  }
  // Critères
  const hints: AffairHints = {};
  if (criteria.length) {
    const { main, under } = nested(criteria);
    criteria = main;
    for (const c of under)
      push({
        ...base(c.p, c.s),
        category: 'critere',
        nature: 'fait',
        title: truncate(`${c.parent}, dont ${lcFirst(c.label)}`, 110),
        statement: `${c.label} : ${fr(c.weight)} % de la note, compris dans « ${c.parent} ».`,
        priority: 'P3',
        topics: topicsOf(normalize(c.p.text)),
        confidence: 'haute',
        value: { kind: 'critere', within: c.parent, items: [{ label: c.label, weight: c.weight }] },
      });
    const sum = criteria.reduce((n, c) => n + c.weight, 0);
    for (const c of criteria)
      push({
        ...base(c.p, c.s),
        category: 'critere',
        nature: 'fait',
        title: c.label,
        statement: `${c.label} : ${fr(c.weight)} % de la note${c.written ? ` (${fr(c.written)} points)` : ''}`,
        priority: c.weight >= 30 ? 'P1' : c.weight >= 15 ? 'P2' : 'P3',
        weight: c.weight,
        topics: topicsOf(normalize(c.p.text)),
        confidence: 'haute',
        value: { kind: 'critere', items: [{ label: c.label, weight: c.weight }] },
      });
    if (Math.abs(sum - 100) > 0.5)
      push({
        ...base(criteria[0]!.p, criteria[0]!.p.text),
        category: 'contradiction',
        nature: 'a_confirmer',
        title: `Pondération des critères : total de ${sum} %`,
        statement: `Les critères relevés totalisent ${sum} % au lieu de 100 %. Un critère manque ou une pondération est erronée.`,
        priority: 'P2',
        topics: [],
        confidence: 'moyenne',
        question: `Le total des pondérations relevées est de ${sum} %. Pouvez-vous confirmer la grille de notation complète ?`,
      });
  }
  // Une demande de profils attend des candidatures : leur dépôt est la remise.
  if (ctx.serviceType === 'regie' && !dates.some((x) => x.role === 'remise')) for (const x of dates) if (x.role === 'candidature') x.role = 'remise';
  // Dates
  const written = (x: ReadDate) =>
    `${x.until ? `du ${formatDay(x.day, 'long')} au ${formatDay(x.until, 'long')}` : formatDay(x.day, 'long')}${x.time ? ` à ${formatTime(x.time)}` : ''}`;
  for (const x of dates.filter((d) => d.role === 'jalon'))
    push({
      ...base(x.p, x.s),
      category: 'planning',
      nature: 'fait',
      obligation: x.theirs ? 'information' : 'obligatoire',
      title: `${capitalize(truncate(x.label ?? headline(x.s), 70))} : ${written(x)}`,
      statement: x.s,
      priority: x.theirs ? 'P3' : 'P2',
      topics: [],
      value: { kind: 'date', role: 'jalon', day: x.day, time: x.time },
      confidence: 'moyenne',
    });
  for (const [role, all] of Map.groupBy(
    dates.filter((d) => d.role !== 'jalon'),
    (d) => d.role,
  )) {
    // « Initialement fixée au 12 mars, la remise est reportée au 19 mars » : la date abandonnée ne compte plus.
    const moved = all.filter((x) => POSTPONED.test(normalize(x.s))),
      kept = all.filter((x) => !moved.includes(x) || x.day === moved.filter((y) => y.s === x.s).at(-1)!.day);
    // Plusieurs dates pour la remise : celle qui nomme les offres, porte une heure et vient après les questions l'emporte. Une date plus faible n'est pas une contradiction.
    const asked = dates
        .filter((x) => x.role === 'questions')
        .map((x) => x.day)
        .sort()[0],
      weight = (x: (typeof all)[number]) =>
        role !== 'remise'
          ? 0
          : (/\b(?:offres?|plis?|propositions?|reponses?|devis|cotations?|candidatures?)\b/.test(normalize(x.s)) ? 2 : 0) +
            (x.time ? 1 : 0) -
            (asked && x.day < asked ? 3 : 0),
      top = Math.max(...kept.map(weight)),
      list = kept.filter((x) => moved.includes(x) || weight(x) >= top - 1).sort((x, y) => weight(y) - weight(x)),
      d = list.find((x) => moved.includes(x)) ?? list[0]!;
    const note = (x: typeof d) => {
      push({
        ...base(x.p, x.s),
        category: 'planning',
        nature: 'fait',
        obligation: INFORMATIVE.has(role) || x.optional ? 'information' : 'obligatoire',
        title: `${role === 'notification' && x.label ? x.label : ROLE_LABEL[role]}${x.optional ? ' facultative' : ''} : ${written(x)}`,
        statement: x.s,
        priority: role === 'remise' || role === 'candidature' ? 'P1' : INFORMATIVE.has(role) || x.optional ? 'P3' : 'P2',
        topics: [],
        value: { kind: 'date', role, day: x.day, time: x.time },
        confidence: 'haute',
      });
      // La phrase a déjà pu être relevée comme exigence de planning : la date qualifiée la remplace.
      for (let i = findings.length - 2; i >= 0; i--)
        if (findings[i]!.category === 'planning' && findings[i]!.statement === x.s && findings[i]!.value?.kind !== 'date') findings.splice(i, 1);
    };
    note(d);
    if (role === 'remise') {
      hints.dueDay = d.day;
      hints.dueTime = d.time;
    } else if (role === 'questions') hints.questionsDay = d.day;
    else if (role === 'soutenance') hints.defenseDay = d.day;
    else if (role === 'candidature') {
      hints.applicationDay = d.day;
      hints.applicationTime = d.time;
    }
    if (moved.includes(d)) continue;
    const others = [...new Map(list.filter((x) => x.day !== d.day).map((x) => [x.day, x])).values()],
      strictly = ['remise', 'questions', 'candidature'].includes(role),
      other = others.find((x) => strictly || x.p.versionId !== d.p.versionId);
    if (other)
      push({
        ...base(other.p, other.s),
        category: 'contradiction',
        nature: 'a_confirmer',
        title: `${ROLE_LABEL[role]} : deux dates différentes`,
        statement:
          other.p.versionId === d.p.versionId
            ? `${d.p.document} indique le ${formatDay(d.day)}, puis le ${formatDay(other.day)}.`
            : `${d.p.document} indique le ${formatDay(d.day)} ; ${other.p.document} indique le ${formatDay(other.day)}.`,
        priority: 'P1',
        topics: [],
        confidence: 'haute',
        question: `Deux dates sont indiquées pour « ${ROLE_LABEL[role].toLowerCase()} » : ${formatDay(d.day)} et ${formatDay(other.day)}. Laquelle fait foi ?`,
      });
    // Un pilote puis une généralisation : plusieurs jalons peuvent porter le même nom.
    if (!strictly) for (const x of others.filter((y) => y !== other).slice(0, 3)) note(x);
  }
  if (!hints.dueDay && hints.applicationDay) {
    hints.dueDay = hints.applicationDay;
    hints.dueTime = hints.applicationTime;
  }
  // Deux durées de marché dans le dossier : la durée multiplie toutes les charges récurrentes. Deux lots peuvent avoir chacun la leur.
  const terms = findings.filter((f) => f.value?.kind === 'duree'),
    monthsOf = (f: DraftFinding) => (f.value?.kind === 'duree' ? f.value.months : 0),
    at = new Map(passages.map((p) => [p.id, p])),
    spot = (f: DraftFinding) => ({ p: at.get(f.passageId ?? '') ?? passages[0]!, s: f.statement }),
    first = terms[0],
    clash = terms.find(
      (f) =>
        monthsOf(f) !== monthsOf(first!) &&
        together(spot(f), spot(first!)) &&
        !(ctx.serviceType === 'regie' && spot(f).p.section !== spot(first!).p.section),
    );
  if (first && clash)
    push({
      ...base(null, clash.excerpt),
      passageId: clash.passageId,
      category: 'contradiction',
      nature: 'a_confirmer',
      title: `Durée du marché : ${span(monthsOf(first))} ou ${span(monthsOf(clash))}`,
      statement: `Le dossier donne deux durées : « ${truncate(first.statement, 160)} » et « ${truncate(clash.statement, 160)} ». Le prix du service récurrent en dépend directement.`,
      priority: 'P1',
      topics: [],
      confidence: 'haute',
      question: `Deux durées sont indiquées pour le marché : ${span(monthsOf(first))} et ${span(monthsOf(clash))}. Laquelle fait foi ?`,
    });
  // Contradictions entre valeurs de service
  const METRIC: Record<string, string> = {
    disponibilite: 'Disponibilité',
    prise_en_charge: 'Prise en charge',
    retablissement: 'Rétablissement',
    rto: 'Délai de reprise (RTO)',
    rpo: 'Perte de données (RPO)',
  };
  const differs = (x: SlaValue, y: SlaValue) => weaker(x.metric, x, y) !== null || weaker(x.metric, y, x) !== null;
  for (const [, list] of Map.groupBy(slaSeen, (x) => `${x.v.metric}|${x.v.scope}`)) {
    const a = list[0]!,
      b = list.find((x) => differs(x.v, a.v) && x.p.id !== a.p.id && together(x, a));
    if (!b) continue;
    const label = `${METRIC[a.v.metric]}${a.v.scope === 'global' || a.v.scope === 'sinistre' ? '' : a.v.scope === 'demande' ? ', demande de service' : `, incident ${a.v.scope}`}`,
      fmt = (x: typeof a) => `${String(x.v.value).replace('.', ',')}${UNIT_LABEL[x.v.unit]}`;
    push({
      ...base(b.p, b.s),
      category: 'contradiction',
      nature: 'a_confirmer',
      title: `${label} : ${fmt(a)} ou ${fmt(b)}`,
      statement: `« ${a.p.document} » demande ${fmt(a)}, « ${b.p.document} » demande ${fmt(b)}. L’écart change le dimensionnement et le prix.`,
      priority: 'P1',
      topics: topicsOf(normalize(b.s)),
      confidence: 'haute',
      value: b.v,
      question: `${label} : ${a.p.document} indique ${fmt(a)} et ${b.p.document} indique ${fmt(b)}. Quelle valeur est contractuelle ?`,
    });
  }
  for (const [, list] of byDriver) {
    const a = list[0]!,
      b = list.find((x) => x.driver !== 'utilisateurs' && rival(a, x)),
      alone = b?.p.versionId === a.p.versionId;
    if (b)
      push({
        ...base(b.p, b.s),
        category: 'contradiction',
        nature: 'a_confirmer',
        title: `${a.label} : ${fr(a.value)} ou ${fr(b.value)}`,
        statement: alone
          ? `« ${a.p.document} » indique ${fr(a.value)}, puis ${fr(b.value)}.`
          : `« ${a.p.document} » mentionne ${fr(a.value)}, « ${b.p.document} » mentionne ${fr(b.value)}.`,
        priority: 'P2',
        topics: [],
        confidence: 'moyenne',
        value: { kind: 'volume', driver: a.driver, label: a.label, value: Math.max(a.value, b.value), min: Math.min(a.value, b.value) },
        question: `Le nombre indiqué pour « ${a.label.toLowerCase()} » diffère ${alone ? `dans ${a.p.document} : ${fr(a.value)}, puis ${fr(b.value)}` : `entre ${a.p.document} (${fr(a.value)}) et ${b.p.document} (${fr(b.value)})`}. Quel volume retenir ?`,
      });
  }
  // Ambiguïtés
  for (const k of kept)
    for (const v of VAGUE) {
      const m = k.norm.match(v.re);
      if (!m || k.f.category === 'contexte' || k.f.category === 'exclusion' || (v.what.includes('Temps réel') && durations(k.norm).length)) continue;
      push({
        category: 'ambiguite',
        nature: 'a_confirmer',
        obligation: 'information',
        title: `${v.what} : ${truncate(k.f.title, 70)}`,
        statement: `La formulation « ${m[0]} » ne permet pas de s’engager. ${v.ask}`,
        priority: k.f.priority === 'P1' ? 'P1' : 'P2',
        weight: null,
        topics: k.f.topics,
        value: null,
        confidence: 'moyenne',
        passageId: k.f.passageId,
        excerpt: k.f.excerpt,
        question: `Le dossier indique : « ${truncate(k.f.statement, 180)} ». ${v.ask}`,
      });
      break;
    }
  // Hypothèses de travail et conseils : l'analyse les signe, le client ne les a pas écrits.
  const advise = (
    nature: 'hypothese' | 'recommandation',
    category: Category,
    title: string,
    statement: string,
    priority: Priority,
    src?: { p: SourcePassage; s: string },
  ) =>
    push({
      category,
      nature,
      obligation: 'information',
      title,
      statement,
      priority,
      weight: null,
      topics: [],
      value: null,
      confidence: 'moyenne',
      passageId: src?.p.id ?? null,
      excerpt: src?.s ?? null,
    });
  for (const f of findings.filter((x) => x.category === 'contradiction' && (x.value?.kind === 'sla' || x.value?.kind === 'volume')).slice(0, 4))
    advise(
      'hypothese',
      f.value!.kind === 'sla' ? 'sla' : 'volumetrie',
      `Hypothèse de travail : ${lcFirst(f.title)}`,
      `En l’absence de réponse du client, la réponse et le prix retiennent ${f.value!.kind === 'sla' ? 'l’engagement le plus strict' : 'le volume le plus élevé'}.`,
      'P2',
    );
  const heavy = [...criteria].sort((x, y) => y.weight - x.weight)[0],
    limit = kept
      .map((k) => ({ k, n: k.norm.match(/(\d{1,3}) pages/) }))
      .find((x) => x.n && /(?:ne doit pas depasser|limite\w* a|maximum|au plus|ne (?:depasse|excede)\w* pas)/.test(x.k.norm));
  if (heavy && heavy.weight >= 30)
    advise(
      'recommandation',
      'livrable',
      `Donner la plus grande place au critère « ${heavy.label} »`,
      `Ce critère pèse ${heavy.weight} % de la note.${limit ? ` Sur ${limit.n![1]} pages, cela représente environ ${Math.round((+limit.n![1]! * heavy.weight) / criteria.reduce((n, c) => n + c.weight, 0))} pages.` : ''} Reprendre ses mots dans les titres facilite la notation.`,
      'P3',
      { p: heavy.p, s: heavy.p.text },
    );
  if (hints.applicationDay && hints.applicationDay !== hints.dueDay)
    advise(
      'recommandation',
      'planning',
      'Préparer le dossier de candidature en premier',
      `Les candidatures se déposent le ${formatDay(hints.applicationDay)}, avant l’envoi du dossier complet ou des offres.`,
      'P1',
    );
  // Manques et risques
  const text = normalize(passages.map((p) => p.text).join(' \n '));
  for (const m of missingFor(ctx.serviceType, text, byDriver, {
    mobile: kept.some((k) => k.f.topics.includes('mobile') && k.f.obligation === 'obligatoire'),
    criteria: criteria.length > 0,
  }))
    push({
      category: 'manquant',
      nature: 'a_confirmer',
      obligation: 'information',
      title: m.title,
      statement: m.why,
      priority: m.priority,
      weight: null,
      topics: m.topics ?? [],
      value: null,
      confidence: 'moyenne',
      passageId: null,
      excerpt: null,
      question: m.ask,
    });
  for (const r of risksFrom(
    kept.map((k) => k.f).filter((x) => x.category !== 'exclusion'),
    hints,
    text,
    passages,
  ))
    push(r);

  // Un budget annuel vaut pour la durée ferme du contrat, quand le dossier la donne.
  const money = budgets.find((x) => x.value > 5000);
  hints.budget = money && (money.yearly ? (lengths[0] ? Math.round((money.value * lengths[0].months) / 12) : undefined) : money.value);
  hints.reference = passages
    .map(
      (p) =>
        p.text.match(
          /\b(?:[Cc]onsultation|[Mm]arch[ée]|[Dd]ossier|[Dd]emande|[Rr][ée]f[ée]rence|[Rr][ée]f\.?|AO)\s*(?:n°|:)?\s*((?=[A-Z0-9/-]*\d)(?=[A-Z0-9/-]*[A-Z])[A-Z0-9]{2,}(?:[-/][A-Z0-9]+)*)(?![\w-])/,
        )?.[1] ?? p.text.match(/\b(RF[IPQ]-[A-Z0-9-]+)/)?.[1],
    )
    .find(Boolean);
  hints.clientName = buyerSeen.name;
  hints.serviceType = guessService(text);
  // Une demande de profils sans mémoire à remettre est une demande de prix.
  hints.consultationType = /demande d'information|\brfi\b|sourcing/.test(text)
    ? 'RFI'
    : /demande de prix|\brfq\b/.test(text) ||
        (hints.serviceType === 'regie' && !/memoire technique|appel d'offres|reglement de (?:la )?consultation/.test(text))
      ? 'RFQ'
      : 'RFP';
  hints.name = subjectIn(passages, buyerSeen.name);
  return {
    findings,
    brief: briefFrom(findings),
    hints,
    missed: missed.map((p) => ({
      passageId: p.id,
      versionId: p.versionId,
      document: p.document,
      page: p.page,
      section: p.section,
      text: truncate(p.text, 200),
    })),
  };
}

/** « La Régie des transports » est un client ; « en régie » est une prestation. */
function guessService(t: string): ServiceType {
  const n = (re: RegExp) => (t.match(re) ?? []).length;
  const regie = n(
      /\btjm\b|\ben regie\b|\bmode regie\b|prestations? de regie|assistance technique|\brenforts?\b|intervenants?|profils?\b|jours sur site/g,
    ),
    mco = n(
      /\bmco\b|\btma\b|tierce maintenance|maintenance (?:applicative|corrective|evolutive)|infogerance|maintien en condition|redevance|astreinte|prestataire sortant|niveaux 2 et 3/g,
    ),
    forfait = n(/forfait|dpgf|conception|realisation|recette|refonte|maquettes?/g);
  return regie > Math.max(mco, forfait) ? 'regie' : mco > forfait ? 'mco' : 'forfait';
}

interface Gap {
  title: string;
  why: string;
  ask: string;
  priority: Priority;
  topics?: Topic[];
}
function missingFor(type: ServiceType, t: string, vol: Map<string, unknown>, asked: { mobile: boolean; criteria: boolean }): Gap[] {
  const out: Gap[] = [],
    need = (ok: boolean, title: string, why: string, ask: string, priority: Priority = 'P2', topics?: Topic[]) => {
      if (!ok) out.push({ title, why, ask, priority, topics });
    };
  if (type === 'forfait' || type === 'hybride') {
    need(
      /budget|enveloppe|montant maximum/.test(t),
      'Budget non indiqué',
      'Sans enveloppe, l’ambition de la solution ne peut pas être calée sur les moyens du client.',
      'Une enveloppe budgétaire ou un ordre de grandeur peut-il être communiqué ?',
      'P3',
    );
    if (asked.mobile && /\bmobile|smartphone|terminaux/.test(t))
      need(
        /android|ios\b|iphone|flotte de|modeles? de terminaux/.test(t),
        'Parc de terminaux mobiles non décrit',
        'Le système, la version et la gestion du parc déterminent la charge de développement et de recette mobile.',
        'Quels terminaux équipent les utilisateurs (système, version, gestion de flotte), et leur fourniture est-elle à la charge du candidat ?',
        'P1',
        ['mobile'],
      );
    if (/historique|reprise|migration/.test(t))
      need(
        /format des donnees|dictionnaire|schema de la base|jeu de donnees/.test(t),
        'Qualité et format des données à reprendre',
        'L’état des données source est le premier facteur d’écart sur une reprise.',
        'Dans quel format l’historique sera-t-il fourni, et un échantillon est-il disponible avant la remise ?',
        'P2',
        ['reprise', 'data'],
      );
    need(
      /propriete intellectuelle|cession des droits/.test(t),
      'Propriété intellectuelle non précisée',
      'Le régime des droits sur les développements conditionne la réutilisation de composants.',
      'Quel régime de propriété intellectuelle s’applique aux développements spécifiques ?',
      'P4',
    );
    need(
      /temps de reponse|utilisateurs simultanes|montee en charge/.test(t),
      'Exigences de performance absentes',
      'Sans cible de temps de réponse ni de charge simultanée, l’architecture ne peut pas être dimensionnée.',
      'Quels temps de réponse et quel nombre d’utilisateurs simultanés faut-il garantir ?',
      'P2',
      ['performance'],
    );
  }
  if (type === 'mco' || type === 'hybride') {
    need(
      vol.has('applications'),
      'Nombre d’applications absent',
      'Le nombre d’applications est l’inducteur principal du chiffrage MCO.',
      'Combien d’applications entrent dans le périmètre, et lesquelles sont critiques ?',
      'P1',
      ['support'],
    );
    // « 1 350 sollicitations par mois » : le volume est connu, sa répartition ne l'est pas.
    const tickets = [...vol.keys()].some((k) => /^autre:(?:sollicitations|tickets|appels|contacts)/.test(k));
    if (tickets)
      need(
        vol.has('incidents_mois') && vol.has('demandes_mois'),
        'Répartition entre incidents et demandes non précisée',
        'Le dossier donne un volume global de sollicitations. Incidents et demandes de service n’ont ni la même charge ni les mêmes délais.',
        'Comment les sollicitations se répartissent-elles entre incidents et demandes de service ?',
        'P1',
        ['support'],
      );
    need(
      tickets || vol.has('incidents_mois'),
      'Volume d’incidents absent',
      'Sans volume constaté, la charge de support repose sur une hypothèse.',
      'Quel est le volume mensuel d’incidents par priorité sur les douze derniers mois ?',
      'P1',
      ['support'],
    );
    need(
      tickets || vol.has('demandes_mois'),
      'Volume de demandes de service absent',
      'Les demandes représentent une part importante de la charge récurrente.',
      'Quel est le volume mensuel de demandes de service et de changements, même estimé ?',
      'P1',
      ['support'],
    );
    need(
      vol.has('environnements'),
      'Nombre d’environnements absent',
      'Chaque environnement ajoute des tâches d’exploitation et de déploiement.',
      'Combien d’environnements sont maintenus pour chaque application ?',
      'P2',
      ['exploitation'],
    );
    need(
      /obsolescence|version cible|montee de version/.test(t),
      'Politique d’obsolescence non précisée',
      'Les montées de version peuvent représenter une charge majeure, incluse ou non dans la redevance.',
      'Les montées de version majeures sont-elles incluses dans la redevance ou traitées à la demande ?',
      'P2',
      ['exploitation'],
    );
    need(
      /indexation|syntec|revision des prix/.test(t),
      'Révision des prix non précisée',
      'Sur un contrat pluriannuel, l’absence d’indexation pèse sur la marge.',
      'Quelle formule de révision des prix s’applique au contrat ?',
      'P3',
    );
    need(
      /reprise du personnel|l\.? ?1224/.test(t),
      'Reprise éventuelle de personnel',
      'Un transfert de contrats de travail modifierait le modèle économique.',
      'Une reprise de personnel du prestataire sortant est-elle prévue ?',
      'P3',
      ['transition'],
    );
  }
  if (type === 'regie') {
    need(
      /tjm|taux journalier|budget/.test(t),
      'Plafond tarifaire absent',
      'Sans plafond, le tri des profils ne peut pas intégrer le budget.',
      'Quel est le TJM maximal accepté pour chaque profil ?',
      'P1',
    );
    need(
      /demarrage|demarre/.test(t),
      'Date de démarrage absente',
      'La disponibilité des consultants se vérifie par rapport à cette date.',
      'Quelle est la date de démarrage souhaitée ?',
      'P1',
    );
    need(
      /lieu|sur site|teletravail|localis/.test(t),
      'Lieu et part de télétravail absents',
      'La localisation écarte ou retient des profils.',
      'Quel est le lieu de la mission, et combien de jours de présence sont attendus ?',
      'P2',
    );
    need(
      /astreinte|horaires|heures ouvrees/.test(t),
      'Astreinte éventuelle non précisée',
      'Une astreinte modifie le coût et l’acceptation par le consultant.',
      'La mission comporte-t-elle des astreintes ou des horaires décalés ?',
      'P3',
    );
  }
  need(
    asked.criteria || /critere|ponderation|jugement|attribution/.test(t) || type === 'regie',
    'Critères de notation absents',
    'Sans grille de notation, l’effort rédactionnel ne peut pas être orienté.',
    'Quels sont les critères de jugement et leur pondération ?',
    'P2',
  );
  return out;
}

function risksFrom(f: DraftFinding[], h: AffairHints, t: string, passages: SourcePassage[]): DraftFinding[] {
  const out: DraftFinding[] = [],
    add = (src: DraftFinding | undefined, title: string, statement: string, priority: Priority, topics: Topic[] = []) =>
      out.push({
        category: 'risque',
        nature: 'deduction',
        obligation: 'information',
        title,
        statement,
        priority,
        weight: null,
        topics,
        value: null,
        confidence: 'moyenne',
        passageId: src?.passageId ?? null,
        excerpt: src?.excerpt ?? null,
      });
  const by = (re: RegExp): DraftFinding | undefined => {
    const hit = f.find((x) => re.test(normalize(x.statement)));
    if (hit) return hit;
    for (const p of passages) for (const s of sentences(p.text)) if (re.test(normalize(s))) return { passageId: p.id, excerpt: s } as DraftFinding;
    return undefined;
  };
  const cert = f.find((x) => x.category !== 'contexte' && certificationsIn(normalize(x.statement)).some((c) => /ISO|HDS|SecNum/.test(c)));
  if (cert)
    add(
      cert,
      `Certification exigée : ${listFr(certificationsIn(normalize(cert.statement)).filter((c) => /ISO|HDS|SecNum/.test(c)))}`,
      'L’offre n’est recevable que si le cabinet ou son hébergeur détient la certification à la date de remise. La preuve est à joindre.',
      'P1',
      ['conformite'],
    );
  const refs = by(/references? de projets?|(?:une|deux|trois|quatre|cinq|\d+) references?\b/);
  if (refs)
    add(
      refs,
      'Références à réunir',
      'Les références demandées portent sur un secteur et une période précis. Leur disponibilité et l’accord des clients cités sont à vérifier dès le lancement.',
      'P2',
    );
  const pages = by(/(ne doit pas depasser|ne (?:depasse|excede)(?:nt)? pas|limitees? a|(?:au )?maximum(?: de)?) \d+ pages/);
  if (pages)
    add(
      pages,
      'Volume de réponse plafonné',
      'Le nombre de pages est limité. Le plan du mémoire se répartit selon la pondération des critères.',
      'P3',
    );
  const health = by(/(donnees|informations?)( relatives a la| de) sante|donnees medicales|dossier medical/);
  if (health && !/\bhds\b|hebergeur de donnees de sante/.test(t))
    out.push({
      category: 'manquant',
      nature: 'a_confirmer',
      obligation: 'information',
      title: 'Données de santé sans mention de l’hébergement certifié',
      statement:
        'Le dossier cite des informations de santé sans dire si elles relèvent d’un hébergement certifié pour les données de santé (HDS). La réponse change le choix de l’hébergeur et le prix.',
      priority: 'P1',
      weight: null,
      topics: ['conformite'],
      value: null,
      confidence: 'moyenne',
      passageId: health.passageId ?? null,
      excerpt: health.excerpt ?? null,
      question: 'Les informations de santé traitées par la solution imposent-elles un hébergement certifié pour les données de santé (HDS) ?',
    });
  const pen = f.find((x) => /penalit/.test(normalize(x.statement)));
  if (pen)
    add(
      pen,
      'Exposition aux pénalités',
      'Les engagements de service sont assortis de pénalités. L’exposition maximale est à chiffrer et à couvrir dans le prix ou à encadrer par une réserve.',
      'P2',
      ['support'],
    );
  const depend = by(/documentation[^.]*incomplete|prestataire sortant/);
  if (depend)
    add(
      depend,
      'Prise en charge dépendante du sortant',
      'La qualité de la reprise dépend du prestataire en place et d’une documentation signalée comme incomplète. Prévoir une phase de découverte et des hypothèses explicites.',
      'P1',
      ['transition'],
    );
  const allDay = f.find(
    (x) =>
      x.category !== 'contexte' &&
      x.category !== 'exclusion' &&
      /24 ?h?(?:eures)? ?(?:sur|\/) ?24|24\/7/.test(normalize(x.statement)) &&
      !clientHours(normalize(x.statement)),
  );
  if (allDay)
    add(
      allDay,
      'Couverture continue à organiser',
      'Une couverture 24 h sur 24 suppose une équipe d’astreinte ou un relais externe, à vérifier avant tout engagement.',
      'P2',
      ['support'],
    );
  if (h.applicationDay && h.applicationDay !== h.dueDay)
    out.push({
      category: 'risque',
      nature: 'deduction',
      obligation: 'information',
      title: 'Procédure en deux temps',
      statement: `Les candidatures se déposent le ${formatDay(h.applicationDay)}, avant les offres du ${formatDay(h.dueDay)}. Le dossier de candidature est la première échéance à tenir.`,
      priority: 'P1',
      weight: null,
      topics: [],
      value: null,
      confidence: 'haute',
      passageId: null,
      excerpt: null,
    });
  if (!h.dueDay)
    out.push({
      category: 'manquant',
      nature: 'a_confirmer',
      obligation: 'information',
      title: 'Date limite de remise non trouvée',
      statement: 'Aucune date de remise n’a été relevée dans les documents importés.',
      priority: 'P1',
      weight: null,
      topics: [],
      value: null,
      confidence: 'moyenne',
      passageId: null,
      excerpt: null,
      question: 'Quelle est la date limite de remise des offres ?',
    });
  return out;
}

/** Synthèse exécutive composée à partir des constats, chaque ligne renvoyant à ses sources. */
export function briefFrom(f: DraftFinding[]): BriefSection[] {
  const idx = (test: (x: DraftFinding) => boolean, max: number) =>
    f
      .map((x, i) => ({ x, i }))
      .filter(({ x }) => test(x))
      .slice(0, max);
  const order = { P1: 0, P2: 1, P3: 2, P4: 3 },
    sorted = (l: { x: DraftFinding; i: number }[]) => l.sort((a, b) => order[a.x.priority] - order[b.x.priority]);
  const section = (title: string, items: BriefSection['items']): BriefSection[] => (items.length ? [{ title, items }] : []);
  const lines = (l: { x: DraftFinding; i: number }[], full = false) => l.map(({ x, i }) => ({ text: full ? x.statement : x.title, refs: [i] }));
  const dayOf = (x: DraftFinding) => (x.value?.kind === 'date' ? x.value.day : ''),
    dates = idx((x) => x.category === 'planning' && x.value?.kind === 'date', 5).sort((a, b) => dayOf(a.x).localeCompare(dayOf(b.x))),
    vol = idx((x) => x.category === 'volumetrie', 8),
    crit = idx((x) => x.category === 'critere' && !isSubCriterion(x), 8);
  const must = f.filter((x) => x.obligation === 'obligatoire').length;
  return [
    ...section('Le besoin', [
      ...lines(
        idx((x) => x.category === 'objectif', 4),
        true,
      ),
      ...lines(
        idx((x) => x.category === 'contexte', 2),
        true,
      ),
    ]),
    ...section(
      'Le périmètre',
      vol.length
        ? [
            { text: `Volumes relevés : ${listFr(vol.map(({ x }) => phrase(x.title)))}.`, refs: vol.map((v) => v.i) },
            { text: `${plural(must, 'exigence obligatoire relevée', 'exigences obligatoires relevées')} dans le dossier.`, refs: [] },
          ]
        : [{ text: `${plural(must, 'exigence obligatoire relevée', 'exigences obligatoires relevées')} dans le dossier.`, refs: [] }],
    ),
    ...section('Le calendrier', [...lines(dates), ...lines(idx((x) => x.value?.kind === 'duree', 1))]),
    ...section(
      'Hors périmètre',
      idx((x) => x.category === 'exclusion', 8).map(({ x, i }) => ({ text: capitalize(x.title.replace(/^Hors périmètre : /, '')), refs: [i] })),
    ),
    ...section(
      'Ce qui sera noté',
      crit.length
        ? [
            {
              text:
                listFr(
                  crit
                    .sort((a, b) => (b.x.weight ?? 0) - (a.x.weight ?? 0))
                    .map(({ x }) => `${lcFirst(x.title)}${markOf(x) ? ` (${markOf(x)})` : ''}`),
                ).replace(/^./, (c) => c.toUpperCase()) + '.',
              refs: crit.map((c) => c.i),
            },
          ]
        : [],
    ),
    ...section(
      'Ce qui peut éliminer l’offre',
      lines(
        idx((x) => x.category === 'eliminatoire', 6),
        true,
      ),
    ),
    ...section(
      'À clarifier avant de s’engager',
      lines(
        sorted(
          idx((x) => x.category === 'contradiction' || (x.category === 'manquant' && x.priority !== 'P4') || x.category === 'ambiguite', 40),
        ).slice(0, 7),
      ),
    ),
    ...section('Risques à traiter', lines(sorted(idx((x) => x.category === 'risque', 12)).slice(0, 5), true)),
  ];
}
