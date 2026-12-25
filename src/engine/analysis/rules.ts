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
  CANDIDATE,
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
  HANDS,
  HOSTILE,
  LATE,
  LEGACY,
  LIMIT,
  MAIL_HEADER,
  MANDATORY,
  NORMATIVE,
  NOT_REQUIRED,
  NOWADAYS,
  OWED,
  PERMISSIVE,
  POINTER,
  POSTPONED,
  PRESENT_STATE,
  PROCEDURES,
  PROVIDER,
  REDUCTION,
  SEEKS,
  SYSTEMS,
  TECHNOLOGIES,
  TELLS,
  TERMS_OF_CONTRACT,
  TIMED,
  TOPICS,
  USER_CAN,
  VAGUE,
  WISHED,
  type Topic,
} from './lexicon.ts';
import { Outline } from './chapters.ts';
import { criteriaIn, nested, type Criterion } from './criteria.ts';
import { buyerIn, contactsIn, subjectIn } from './identity.ts';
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
  dailyIn,
  durations,
  type Length,
  measuresIn,
  type Money,
  NUM,
  type SlaValue,
  slaValues,
  toNumber,
  UNIT_LABEL,
  VAT,
  type Volume,
  volumesIn,
  weaker,
} from './values.ts';
import { isJobHead, jobName } from './jobs.ts';
import {
  chapterName,
  exclusionTitle,
  headline,
  infinitiveOf,
  listed,
  nested as nestedTitle,
  rowTitle,
  serviceTitle,
  standalone,
  toAction,
} from './titles.ts';
import { binds, core, IMPERSONAL, isBuyer, isInfinitive, isJob, isMission, voiceOf, type Subject } from './voice.ts';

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
export { headline } from './titles.ts';
/** Les examens de Microsoft se citent par leur code : « AZ-104 », « SC-300 ». */
const EXAM = /\b(?:az|sc|dp|pl|ms|ai|mb)-(?!305)\d{3}\b/g;
export const certificationsIn = (norm: string): string[] => {
  const c = [...found(CERTIFICATIONS, norm), ...new Set([...norm.matchAll(EXAM)].map((m) => m[0].toUpperCase()))];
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
/** Une phrase qui écarte une chose et en demande une autre se lit en deux temps. */
const SPLIT =
  /\s*;\s+|,?\s+(?:mais|en revanche|tandis que|alors que)\s+|,\s+étant\s(?:précisé|entendu|rappelé|noté)\s(?:ici\s)?qu(?:e\s|['’])|\set\s(?=(?:la|le|les|une?|des)\s[^.;,]{3,60}?\s(?:est|sont|doit|doivent|sera|seront)\s)/i;
/** Le client sous son nom, « notre charge » : les règles qui parlent du client les reconnaissent. */
const asClient = (norm: string, names: readonly string[]): string =>
  names
    .reduce(
      (t, n) =>
        n.length > 2 && t.includes(n)
          ? t.replace(
              new RegExp(
                `\\b(du |de la |de l'\\s?|des |de |d'|par (?:le |la |l'\\s?|les )?)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9-])`,
                'g',
              ),
              (_m, lead: string) => (lead.startsWith('par') ? 'par le client' : 'du client'),
            )
          : t,
      norm,
    )
    .replace(/\ba (?:notre|nos) charge\b/g, 'a la charge du client');
const refuses = (norm: string): boolean =>
  EXCLUDED.test(norm) &&
  !/\bpas (?:de |d')(?:renouvellement|reconduction|prolongation)\b/.test(norm) &&
  !EASED.test(norm) &&
  !ASSISTED.test(norm) &&
  !OWED.test(norm) &&
  !(DESIRED.test(norm) && !/pas (?:[a-z]+ )?(?:souhait|appreci)|\bne souhait\w* (?:pas|aucune?)\b/.test(norm)) &&
  !/\bvisites?\b/.test(norm);
/** « …, et le soumissionnaire joint à son offre la convention qui les lie » : une pièce demandée au bout d'une phrase qui parle d'autre chose. */
const AND_GIVES =
  /,?\s+et\s+(?=(?:le\s|la\s|l['’]|chaque\s)?(?:soumissionnaire|candidat)s?\s(?:joint|remet|fournit|produit|présente|transmet|annexe|justifie|précise|indique)\b)/i;
/** « …, sauf pour les trois applications signalées, dont le prestataire assure aussi l'administration » : l'exception porte son propre travail. */
const EXCEPT = /,\s+(?=sauf\s(?:pour|en ce qui concerne)\s[^.;]{5,140}?,\sdont\s(?:le\s|la\s|l['’])\s?(?:prestataire|titulaire)\s)/i;
/** « Il y aura en plus un test technique d'une heure » : une épreuve que la personne proposée devra passer. */
const SELECTION_TEST = /\btests? (?:techniques?|pratiques?|de connaissances?)\b|\bmises? en situation\b|\bepreuves? (?:techniques?|pratiques?)\b/;
/** Ce que le candidat remet, comme sujet de la phrase : « les documents remis sont rédigés en français ». */
const PAPERS =
  /^(?:les |la |le |l'\s?|l'\s?ensemble des |tous les |toutes les |chaque |tout |toute |votre |vos |une? |ces? |cette )?\s?(?:documents?|pieces?|fichiers?|memoires?|lettres?|notes?|offres?|reponses?|propositions?|dossiers?|cv|curriculum|formulaires?|attestations?|sous-traitants?|cotraitants?|references?|supports?)\b/;
/** « …; elle est facultative », « …; cette pièce n'est pas exigée » : la fin dit la force du début, elle ne demande rien d'autre. */
const WEAKENED =
  /[;,]\s+(?:mais\s)?(?:elles?|ils?|(?:cette|ces|ce|cet)\s(?:pièces?|documents?|éléments?|supports?)|celle-ci|celui-ci)\s(?:est|sont|n['’]est|ne sont|reste|demeure)\s[^;.]{3,60}\.?$/i;
/** Une pièce que le candidat est libre d'ajouter : « une vidéo peut être jointe », « le candidat peut joindre un exemple de rapport ». */
const FREE_PIECE =
  /\b(?:peut|peuvent|pourra|pourront) (?:egalement |aussi |utilement |librement |s'il le souhaite )?(?:etre (?:jointe?s?|fournie?s?|ajoutee?s?|annexee?s?|remise?s?|presentee?s?)|joindre|fournir|ajouter|annexer|remettre|produire)\b/;
const freePiece = (s: string): string => {
  const passive = s.match(/^(.{4,90}?)\s(?:peut|peuvent|pourra|pourront)\s(?:également\s|aussi\s|utilement\s)?être\s/i)?.[1],
    object = s.match(/\s(?:joindre|fournir|ajouter|annexer|remettre|produire)\s([^;,.]{4,90})/i)?.[1],
    what = (passive ?? object ?? s).replace(
      /^(?:à (?:son|leur|votre) (?:offre|réponse|dossier)\s)?(?:l['’]|le |la |les |une? |des |tout |toute )/i,
      '',
    );
  return `${capitalize(truncate(what, 84))} : pièce facultative`;
};
/** « Même chose pour un candidat présenté par deux sociétés » : la sanction de la phrase d'avant. */
const LIKEWISE = /^(?:et )?(?:meme (?:chose|sanction|regle)|idem|(?:il en (?:va|est|sera) )?de meme)\b[^,;:]{0,12}\bpour (.+)$/;
function clauses(s: string, names: readonly string[]): string[] {
  if (WEAKENED.test(s) && NOT_REQUIRED.test(normalize(s))) return [s];
  // « Un guide d'administration et, si possible, de courtes vidéos » : une demande ferme, puis un souhait.
  const extra = s.split(/,?\s+et,?\s+(?=(?:si possible|idéalement|de préférence|éventuellement)\s?,)/i).map((x) => x.trim());
  if (extra.length === 2 && extra[0]!.length > 30 && extra[1]!.length > 24) return [...clauses(extra[0]!, names), extra[1]!];
  const read0 = (x: string) => asClient(normalize(x), names),
    gives = s.split(AND_GIVES).map((x) => x.trim());
  if (gives.length > 1 && gives.every((x) => x.length > 20)) return gives.flatMap((x) => clauses(x, names));
  if (EXCLUDED.test(read0(s))) {
    const except = s.split(EXCEPT);
    if (except.length > 1) return except.map((x) => x.trim());
    const parts = s
      .split(SPLIT)
      .map((x) => x.trim())
      .filter((x) => x.length > 12);
    // « N'est pas demandée à ce stade, mais elle sera regardée favorablement » : un seul souhait, dit en deux temps.
    if (parts.length === 2 && /^(?:il|elle|ils|elles)\b/.test(normalize(parts[1]!)) && DESIRED.test(normalize(parts[1]!))) return [s];
    return parts.length > 1 && parts.some((x) => refuses(read0(x))) && parts.some((x) => !refuses(read0(x))) ? parts : [s];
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
function mixed(text: string, names: readonly string[]): string[] {
  // « Réponse avant le 20 janvier. Au-delà, elle ne sera pas étudiée » : la sanction se relève à part de la demande.
  const parts = sentences(text),
    harsh = parts.map((x) => ELIMINATORY.test(normalize(x)));
  if (parts.length > 1 && harsh.includes(true) && harsh.includes(false)) return parts.flatMap((x, i) => (harsh[i] ? [x] : mixed(x, names)));
  const read = (x: string) => asClient(normalize(x), names);
  if (!EXCLUDED.test(read(text))) {
    // Une puce de plusieurs phrases, chacune avec son sujet ou son impératif : « Précisez si la personne est salariée chez vous. Nous acceptons un seul niveau de sous-traitance. »
    const alone = (x: string) => {
      const n = normalize(x),
        v = voiceOf(n, names, x);
      return (
        x.length > 24 &&
        (/^(?:merci de|veuillez|[a-z]{4,}ez) /.test(n) ||
          (!!v && !SAID_BEFORE.test(v.who) && !/^(?:cela|ceci|ce|cette|ces|celle|celui|ceux|celles)\b/.test(v.who)))
      );
    };
    return parts.length > 1 && !text.includes(' | ') && !CODED.test(text) && parts.every(alone) ? parts : [text];
  }
  const list = parts,
    no = list.map((x) => refuses(read(x)));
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
  /\b(?:titulaire|prestataire|candidat|attributaire|groupement|soumissionnaire)s? ne (?:peut|peuvent|pourra|pourront) (?!etre (?:tenu|mis en cause|rendu))[a-z']+|\b(aucune?|nul|nulle)\b[^.]*\b(accepte|autorise|tolere|admis|permis)|\b(?:n'est|ne sont|ne sera|ne seront) (?:pas|en aucun cas|plus) (?:autorise|accepte|admis|permis|tolere)\w*|\bnon autorisee?s?\b|\bsans (?:ajouter|modifier|supprimer|en modifier)\b|\b(interdite?s?|proscrite?s?|exclue?s?)\b|\bne (peut|peuvent|pourra|pourront|pouvant) (pas|en aucun cas|quitter|etre)|\bne (?:sort|sortent|quitte|quittent|transite|transitent|circule|circulent) (?:pas|jamais|en aucun cas)\b|\bne sont (?:pas|jamais) (?:transfere|heberge|stocke|exporte|communique|copie)e?s?\b|^(?:pas|aucune?) (?:de |d')?\s?[a-z][^.;]{2,60}? (?:hors|sans|en dehors|avant|vers)\b|\b(?:pas|aucune?) (?:de |d')?(?:sous-traitan\w+|portage|independants?|freelances?|offshore|delocalisation)\b/;
function classify(said: string, hint: Category | null): Category {
  if (TERMS_OF_CONTRACT.test(said)) return 'contractuel';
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

/** Un parc cité pour décrire les références ou la taille du candidat ne mesure pas le marché. */
const ELSEWHERE =
  /\breferences?\b[^.;]{0,80}\b(?:portant|similaires?|comparables?|equivalentes?|d'au moins|de moins de|de plus de|superieure?s?|recentes?)\b|\b(?:au moins|minimum) (?:une?|deux|trois|quatre|cinq|\d) references?\b|\bchiffre d'affaires\b/;
/** « L'équipe compte 22 personnes, réparties en trois squads » : l'équipe du projet, pas l'effectif du client. */
/** « Une DSI de 260 personnes » mesure le service informatique, pas les utilisateurs. */
const TEAM_SIZE =
  /(?<!\p{L})(?:une|notre|la|leur|sa|l['’])\s?(?:DSI|équipe|direction|cellule|squad|pôle|service)(?:\s\p{Ll}+){0,3}?\s(?:de|d['’]environ|composée de)\s\d{1,3}\s(?:personnes|agents|collaborateurs|développeurs|techniciens)/giu;
const TEAM =
  /\b(?:une|notre|la|leur|sa) (?:dsi|equipe|direction|cellule|squad|pole|service informatique)\b(?: [a-z]+){0,2} (?:de|d'environ) \d+ (?:personnes|agents|collaborateurs)\b|\b(?:equipe|squads?|direction|dsi|departement|pole|cellule)\b[^.;]{0,40}\b(?:compte|reunit|regroupe|comprend|rassemble)|\breparti\w* en [a-z0-9]+ (?:squads?|equipes?|poles?|cellules?)\b|\bl'\s?equipe\b[^|]*\belle compte\b/;
/** « Application : Sage X3 | Sens des échanges : … | Fréquence : … » : un échange à réaliser, même au chapitre de l'existant. */
const FLOW_ROW =
  /^(?:applications?|systemes?|logiciels?|interfaces?|partenaires?|outils?|sources?|flux) : .*\| (?:sens|direction|flux|protocole|mode d'echange|frequence|periodicite)\b[^|]* : /;
/** « Le démarrage se fait en deux temps » annonce la suite, qui dit le travail. */
const STAGED = /\bse (?:fait|font|fera|feront|deroule\w*|passe\w*) en (?:deux|trois|quatre|plusieurs) (?:temps|etapes|phases|vagues)\b[^,:]*$/;
const HEAD_PAIR =
  /^(?:manquements?|engagements?|indicateurs?|objets?|elements?|donnees?|criteres?|livrables?|etapes?|themes?|rubriques?|designations?|natures?|motifs?|cas|faits? generateurs?|retards?|situations?) : (?:penalites?|valeurs?|montants?|seuils?|delais?|poids|ponderations?|echeances?|dates?|quantites?|cibles?|sanctions?|taux|consequences?)(?: [a-z]+)?$/;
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
  /^(?:(?:sa |son |ses |leurs? |les? |la )?(?:missions?|roles?|taches?|responsabilites?|activites?|stack|technos?|technologies|outils|environnement)(?= ?:)|(?:demarrage|debut|imperatif|temps partiel|astreintes?)\b|experience|lieu|localisation|site|presence|teletravail|anglais|langues?|niveau d'anglais|habilitations?|permis|diplomes?)\b[^:]{0,40}(?::|\bexige|\brequis|\bobligatoire)/;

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
function levelOf(title: string, value: string, legend?: Legend): Level | null {
  const head = title.replace(/\s*\(.*$/, '') || title,
    v = normalize(value).replace(/[.\s]+$/, ''),
    letters = LETTERS.test(head);
  if (!letters && !WORDS_ONLY.test(head)) return null;
  const said = legend?.get(v);
  if (said) return said;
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
/** « I pour impérative, S pour souhaitée » : ce que le dossier dit lui-même de ses lettres. Il l'emporte sur l'usage. */
type Legend = ReadonlyMap<string, Level>;
export function legendIn(texts: readonly string[]): Legend {
  const out = new Map<string, Level>();
  for (const t of texts) {
    const got = [
      ...t.matchAll(
        /(?<![\p{L}\d])([A-Z]{1,2}\d?|\d)\s?(?:pour|=|:|\(|signifie|désigne|correspond\sà|–|-)\s?(?:«\s?)?(?:une?\s|les?\s|la\s|l['’])?(?:exigences?\s|demandes?\s|fonctions?\s|besoins?\s|critères?\s)?(\p{L}{4,})/gu,
      ),
    ].flatMap((m) => {
      const l = levelOf('priorite', m[2]!);
      return l ? [[normalize(m[1]!), l] as const] : [];
    });
    if (new Set(got.map(([, l]) => l)).size > 1) for (const [k, l] of got) if (!out.has(k)) out.set(k, l);
  }
  return out;
}
interface Sheet {
  ref: string | null;
  /** Ce que la ligne demande, sans ses colonnes de gestion. */ what: string;
  /** Texte à lire : la ligne entière quand une autre colonne porte une valeur. */ text: string;
  level: Level | null;
  priority: Priority | null;
}
/** Ligne d'une matrice d'exigences : un énoncé, avec une référence ou un degré. Les autres tableaux gardent leur lecture propre. */
export function requirementRow(row: string, legend?: Legend): Sheet | null {
  const cells = row.split(' | ').map((c) => {
    const k = c.indexOf(' : ');
    return k > 0 && k < 60 ? { head: normalize(c.slice(0, k)), value: c.slice(k + 3).trim() } : { head: '', value: c.trim() };
  });
  if (cells.filter((c) => c.head).length < 2) return null;
  const said = cells.filter((c) => WHAT_HEAD.test(c.head) && c.value.length > 7).sort((a, b) => b.value.length - a.value.length)[0],
    ref = cells.find((c) => c !== said && (REF_HEAD.test(c.head) || /^[A-Z]{1,6}[-_. ]?\d{1,4}(?:[.-]\d{1,3})*$/.test(c.value))),
    mark = cells.map((c) => ({ c, level: c === said || c === ref ? null : levelOf(c.head, c.value, legend) })).find((x) => x.level);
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
/** Un sujet nommé dans le chapitre : le pronom qui suit le reprend, s'il en a le nombre et le genre. */
interface Named {
  raw: string;
  who: string;
  subject: Subject;
  owned: boolean;
}
const MANY = /^(?:les|des|ces|ses|leurs|nos|vos|tous|toutes|plusieurs|deux|trois|quatre|cinq|\d+)\b| et (?:le|la|les|l'|un|une|des|son|sa|ses)\b/,
  SAID_BEFORE = /^(?:ils?|elles?|celui-ci|celle-ci|ceux-ci|celles-ci)$/;
const fits = (pronoun: string, x: Named | undefined): x is Named =>
  !!x &&
  !(/^(?:elle|celle-ci)$/.test(pronoun) && /^(?:le|un|ce|cet)\b/.test(x.who)) &&
  !(/^(?:il|celui-ci)$/.test(pronoun) && /^(?:la|une|cette|sa)\b/.test(x.who));
/** Puce qui en annonce d'autres : « Correctifs de sécurité : », « Merci de joindre : ». */
interface Heading {
  section: string | null;
  text: string;
  pieces: boolean;
  upper: boolean;
  /** La puce suivante lui appartient, quelle que soit sa casse. */ next: boolean;
}
/** « Un inventaire contradictoire » repris plus loin : « l'inventaire contradictoire ». */
const definite = (raw: string): string => {
  const m = raw.match(/^(un|une)\s(.+)$/i);
  return !m ? lcFirst(raw) : /^[aeiouyhàâéèêîôû]/i.test(m[2]!) ? `l’${m[2]}` : `${m[1]!.toLowerCase() === 'un' ? 'le' : 'la'} ${m[2]}`;
};
/** « …affecte au projet un chef de projet justifiant de cinq ans. S'il doit être remplacé » : quand le sujet était le titulaire, le pronom reprend l'objet. */
const objectOf = (before: string, pronoun: string): string | null => {
  const m = before.match(
    new RegExp(
      `\\b${/^elle/.test(pronoun) ? 'une' : 'un'}\\s(\\p{L}[\\p{L}'’ -]{3,50}?)(?=\\s(?:justifiant|qui|dont|ayant|disposant|chargée?|pour|avec|affectée?)\\b|[,.;:])`,
      'u',
    ),
  );
  return m ? definite(`${/^elle/.test(pronoun) ? 'une' : 'un'} ${m[1]}`) : null;
};
/** « Valables six mois », « cent vingt jours » : la durée telle que le dossier l'écrit. */
const TERM_SAID =
  /(?<![\p{L}\d])((?:\d{1,3}|(?:(?:cent|quatre-vingt(?:s|-dix)?|soixante(?:-dix|-quinze)?|cinquante|quarante|trente|vingt|quinze|douze|dix(?:-huit)?|neuf|huit|sept|six|cinq|quatre|trois|deux)[ -]?){1,3}?)\s?(?:jours|mois)(?:\s(?:calendaires|ouvrés|francs))?)(?!\p{L})/iu;
/** « Le soumissionnaire joint à son offre la convention » → « Joindre à son offre la convention ». */
function handed(s: string, verb: string, who: string): string | null {
  for (const m of s.matchAll(/\p{L}+/gu))
    if (m.index >= who.length - 6 && normalize(m[0]) === verb) {
      const inf =
        infinitiveOf(m[0]) ??
        (/^(?:joignent|remettent|fournissent|produisent|transmettent)$/.test(verb) ? null : infinitiveOf(m[0].replace(/nt$/, '')));
      return inf ? headline(`${capitalize(inf)}${s.slice(m.index + m[0].length).replace(/^,\s[^,]{3,90},\s/, ' ')}`) : null;
    }
  return null;
}
/** Mots courants en tête d'une ligne de fiche : ils perdent leur majuscule derrière le nom du profil. Kubernetes, Azure ou une ville gardent la leur. */
const COMMON =
  /^(?:imperatif|attention|cote|temps|stack|technos?|outils|environnement|ils?|elles?|on|nous|vous|la|les?|l|une?|des?|cette|ces?|du|aux?|en|a|avec|sans|pour|par|sur|pas|avoir|etre|notre|votre|lieu|duree|presence|experience|langues?|tarif|indispensables?|apprecies?|demarrage|debut|astreintes?|competences?|contexte|missions?|profil|seniorite|niveau|site|scripts?|deux|trois|quatre|entre|teletravail|permis|habilitations?|diplomes?|date|chez|si|expertise|pratique|connaissances?|maitrise|certifications?|responsable|poste|entrepot|siege|habitues?)$/;
/** « Développeur Java : maîtriser SQL », « Chef de projet, lieu : siège de Vauclarens ». */
const forJob = (job: string, title: string, source: string): string => {
  const w = normalize(title.match(/^[\p{L}-]+/u)?.[0] ?? ''),
    soft = COMMON.test(w) || isInfinitive(w) || /^\s*\p{Ll}/u.test(source);
  return truncate(`${job}${title.slice(0, 48).includes(' : ') ? ', ' : ' : '}${soft ? lcFirst(title) : title}`, 118);
};
/** Un verbe qui livre, réalise ou installe : les lignes du tableau annoncé sont autant de choses à faire. */
const PRODUCES =
  /\b(?:realis|livr|fourni|produi|develop|construi|remet|met(?:tra)? en (?:place|oeuvre)|redige|etabli|configur|integr|raccord|install|deploi|interfac|migr|repren|organis)/;
/** Consigne écrite dans une cellule : « À remplacer par les outils du prestataire ». */
const CELL_ORDER =
  /^a (?:remplacer|migrer|moderniser|decommissionner|arreter|reecrire|refondre|fusionner|externaliser|transferer|integrer|supprimer|conserver|reprendre|renouveler)\b/;
/** Groupe sujet tel qu'écrit, retrouvé derrière le sujet normalisé que donne la lecture du verbe. */
function subjectOf(s: string, who: string): { raw?: string; who?: string } {
  if (who.length < 5 || who.length > 90 || /^(?:il|elle|ils|elles|on|nous|vous|ce|cela|ceci|qui)$/.test(who)) return {};
  // Le groupe lu par le moteur a perdu sa ponctuation : « (VABF) » y est « vabf ».
  const plain = (x: string) =>
    normalize(x)
      .replace(/[^a-z0-9' -]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  for (let i = Math.max(3, who.length - 4); i <= Math.min(s.length, who.length + 14); i++)
    if (/[\s,]/.test(s[i] ?? ' ') && plain(s.slice(0, i)) === plain(who))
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
/** « 3 ans, reconductible pour 1 an de plus », « 1 an, renouvelable » : la durée telle que le dossier la dit, sans inventer un nombre de reconductions. */
const lasting = (l: Length): string =>
  `${span(l.months)}${l.renewal ? `, reconductible pour ${span(l.renewal)} de plus` : l.open ? ', renouvelable' : ''}`;
const RENEWALS = 'Le contrat est dit renouvelable sans autre précision. Combien de fois peut-il l’être, et pour quelle durée à chaque fois ?';
/** Chapitres qui parlent d'une phase du marché : la durée qu'on y lit est la leur. */
const PHASE =
  /\bprise en charge\b|\btransition\b|\breprise (?:de|des|du) (?:connaissances?|service)\b|\binitialisation\b|\breversibilite\b|\btransfert\b|\bgaranties?\b|\bpilote\b|\bexperimentation\b|\brecette\b|\bverification\b|\bformations?\b|\btuilage\b|\brecouvrement\b|\bperiode d'essai\b|\bpreavis\b|\bmise en (?:place|oeuvre|service)\b|\bdeploiement\b/;

export function analyzeByRules(source: SourcePassage[], ctx: AnalysisContext): AnalysisResult {
  const passages = source.map(tidy);
  const out: Raw[] = [];
  /** Où l'on se trouve : le chapitre qui complète un intitulé elliptique, et le profil dont parle ce passage quand la demande en compte plusieurs. */
  const around = { chapter: '', job: '' };
  const add = (
    p: SourcePassage | null,
    excerpt: string | null,
    f: Partial<DraftFinding> & Pick<DraftFinding, 'category' | 'title' | 'statement'>,
  ) => {
    const norm = normalize(f.statement);
    f.title = around.job ? forJob(around.job, f.title, excerpt ?? '') : standalone(f.title, around.chapter);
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
  const dates: (ReadDate & { p: SourcePassage; s: string; /** Profil concerné, quand la demande en compte plusieurs. */ job?: string })[] = [];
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
  let lead: {
    section: string | null;
    mandatory: boolean;
    excluded: boolean;
    pieces?: boolean;
    /** « Compétences appréciées » : la liste qui suit est souhaitée. */ wish?: boolean;
    /** « Le titulaire réalise les interfaces suivantes : » : chaque ligne du tableau est demandée, sous ce nom. */ rows?: string;
    /** « L'agent : » attend ses verbes. */ agent?: boolean;
    /** « Sous peine d'élimination, le candidat justifie : » : chaque ligne qui suit l'est, et reprend ce verbe. */ knock?: string;
    /** Un tableau a déjà suivi l'annonce. */ spent?: boolean;
  } = { section: null, mandatory: false, excluded: false };
  let seen: { section: string | null; one?: Named; many?: Named } = { section: null };
  let parent = null as Heading | null;
  const legend = legendIn(passages.filter((p) => p.kind !== 'tableau').map((p) => p.text)),
    jobs = new Set(ctx.serviceType === 'regie' ? passages.filter((p) => p.kind === 'titre' && isJobHead(p.text)).map((p) => p.text) : []);
  const buyerSeen = buyerIn(passages, ctx.clientName),
    names = buyerSeen.aliases,
    outline = new Outline(passages),
    near = [...new Set(passages.flatMap((p) => findDates(p.text).map((d) => d.day)))];

  for (const [rank, p] of passages.entries()) {
    outline.at(p);
    if (p.kind === 'titre') {
      lead = { section: p.section, mandatory: false, excluded: false };
      parent = null;
      continue;
    }
    around.chapter = outline.titles.map(chapterName).find(Boolean) ?? '';
    around.job = jobs.size > 1 ? jobName(outline.titles.find((t) => jobs.has(t)) ?? '') : '';
    // Un tableau a répondu à l'annonce : la liste qui viendrait ensuite n'en dépend plus.
    if (p.kind === 'tableau') lead.spent = true;
    else if (p.kind === 'liste' && lead.spent) lead = { section: p.section, mandatory: false, excluded: false };
    // « dépose une demande : », puis « d'inscription à un stage, » : les puces suivantes se lisent avec celle qui les annonce, jusqu'au point-virgule ou au point qui la ferme.
    const line = p.text.trim(),
      after = passages[rank + 1],
      follows = after?.versionId === p.versionId && after.section === p.section ? after.kind : null,
      child: Heading | null =
        p.kind === 'liste' && parent && parent.section === p.section && (parent.next || (parent.upper && /^\p{Ll}/u.test(line))) ? parent : null;
    parent =
      p.kind !== 'liste'
        ? null
        : /:$/.test(line) && follows === 'liste'
          ? { section: p.section, text: line.replace(/\s*:$/, ''), pieces: HANDING.test(normalize(line)), upper: /^\p{Lu}/u.test(line), next: true }
          : !child
            ? null
            : /,$/.test(line)
              ? { ...child, next: true }
              : child.upper && !/\.$/.test(line)
                ? { ...child, next: false }
                : null;
    if (p.kind === 'tableau' && !/\d/.test(p.text) && !p.text.includes(' : ')) continue; // ligne d'en-tête
    if (p.kind === 'tableau' && HEAD_PAIR.test(normalize(p.text))) continue; // « Manquement : Pénalité », en tête d'un tableau à deux colonnes
    // « Données au 31 décembre 2025 | Valeur » : l'en-tête que chaque ligne suivante reprend devant sa valeur.
    if (p.kind === 'tableau' && passages[rank + 1]?.versionId === p.versionId && passages[rank + 1]!.text.startsWith(`${p.text.split(' | ')[0]} : `))
      continue;
    const sec = normalize(p.section ?? ''),
      { hint, place, trail } = outline,
      working = place === 'travail',
      asking = ctx.serviceType === 'regie' && place === null;
    // « Version : 1.1 | Date : 18 décembre 2026 | Objet : Relecture » : l'historique du document, pas un calendrier.
    if (
      p.kind === 'tableau' &&
      /^(?:version|indice|revision|edition|ind\.?|rev\.?) : [a-z]?\d?[\d.a-z]{0,5} \| /.test(normalize(p.text)) &&
      findDates(p.text).length
    )
      continue;
    const sheet = p.kind === 'tableau' ? requirementRow(p.text, legend) : null,
      strong = FIRM_CHAPTER.test(trail.join(' ')),
      mark = [out.length, volumes.length, criteria.length, dates.length].join();
    const units = (p.kind === 'texte' ? sentences(p.text) : mixed(sheet ? sheet.text : p.text, names)).flatMap((x) => clauses(x, names));
    for (const [at, s] of units.entries()) {
      const norm = normalize(s),
        noun = /^cel(?:le|ui)s? (?:de|des|du) /.test(norm) && units[at - 1]?.match(/^(?:L['’]|La |Le |Les |Une? )[\p{L}-]{4,}/iu)?.[0];
      let named = noun ? `${noun}${s.slice(s.indexOf(' '))}` : s;
      // « 12 mois », « 6 mois fermes + option de 6 mois », seul sur sa ligne dans la fiche d'un profil : la durée de la mission.
      const term =
        around.job && /^(?:duree ?: ?)?(?:\d{1,2}|six|neuf|douze|dix-huit|vingt-quatre) mois\b/.test(norm) && norm.length < 60
          ? (contractLength(
              `Mission de ${norm
                .replace(/^duree ?: ?/, '')
                .replace(/\bfermes?\b ?/, '')
                .replace(/\+ (?:une )?options? (?:de |d')/, '+ ')}`,
            ) ?? contractLength(`durée du contrat : ${norm.replace(/^duree ?: ?/, '')}`))
          : null;
      if (term) {
        add(p, s, {
          category: 'contractuel',
          priority: 'P2',
          title: `Durée de la mission : ${lasting(term)}`,
          statement: s,
          value: { kind: 'duree', ...term },
          ...(term.open ? { question: RENEWALS } : {}),
        });
        continue;
      }
      // « Côté tarif : 580 € HT max pour le senior, 480 € HT max pour les confirmés » : dans une fiche, un tarif plafonné est celui de la journée.
      const caps =
        around.job && !sheet && /\btarifs?\b/.test(norm) && /\bmax\w*\b|\bplafond/.test(norm)
          ? [...norm.matchAll(/(\d{3,4}) ?(?:€|euros?)/g)].map((m) => +m[1]!).filter((v) => v >= 200 && v <= 2500)
          : [];
      if (caps.length) {
        add(p, s, {
          category: 'budget',
          obligation: 'obligatoire',
          priority: 'P2',
          title:
            caps.length > 1
              ? truncate(capitalize(s.replace(/[.;\s]+$/, '')), 100)
              : `Tarif journalier : ${euros(caps[0]!)}${/\bht\b|hors taxe/.test(norm) ? ' hors taxes' : ''} au plus`,
          statement: s,
          value: { kind: 'montant', value: Math.max(...caps), ...(caps.length > 1 ? { min: Math.min(...caps) } : {}) },
        });
        continue;
      }
      const daily = ctx.serviceType === 'regie' && !sheet ? dailyIn(norm) : null;
      if (daily) {
        add(p, s, {
          category: 'budget',
          obligation: 'obligatoire',
          priority: 'P2',
          title: `Tarif journalier : ${daily.min ? `de ${fr(daily.min)} à ` : ''}${euros(daily.value)}${daily.ht ? ' hors taxes' : ''}${daily.top && !daily.min ? ' au plus' : ''}`,
          statement: s,
          value: { kind: 'montant', value: daily.value, ...(daily.min ? { min: daily.min } : {}) },
        });
        continue;
      }
      if (p.kind === 'texte' && follows === 'liste' && WISHED.test(norm)) {
        lead = { section: p.section, mandatory: false, excluded: false, wish: true };
        continue;
      }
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
      const mine = asClient(norm, names),
        told0 = lead.section === p.section,
        flows = p.kind === 'tableau' && !sheet && place !== 'procedure' && FLOW_ROW.test(norm),
        row = (p.kind === 'tableau' && !sheet && told0 && lead.rows !== undefined) || flows;
      // « Depuis son espace, l'abonné : » puis « consulte ses factures » : ce que l'application lui permet est demandé.
      const inList =
          (p.kind === 'liste' && told0 && (lead.mandatory || (lead.agent && place !== 'contexte' && toAction(s) !== s))) ||
          row ||
          !!child?.pieces ||
          (!!child && told0 && !!lead.agent),
        piece = !!child?.pieces || (p.kind === 'liste' && told0 && lead.mandatory && !!lead.pieces),
        announced =
          /\b(?:sont|est) (?:hors|exclue?s?|a la charge)[^:]*:$|\bne sont pas (?:compris|inclus|demande|prevu|concerne)\w*[^:]*:$/.test(mine) ||
          (/:$/.test(norm) && !!follows && refuses(mine));
      // « Le tableau 1 donne la répartition », « la classe renvoie au paragraphe 3.6 », légende posée au-dessus d'un tableau : un repère de lecture, rien à faire.
      if (
        p.kind === 'texte' &&
        (legendIn([s]).size > 1 || (follows && /(?:ci-dessous|ci-apres|suivante?s?)[.: ]*$/.test(norm) && !/:\s*$/.test(s) && !/\d/.test(norm)))
      ) {
        lead = { section: p.section, mandatory: false, excluded: false };
        continue;
      }
      if (
        p.kind === 'texte' &&
        !volumesIn(s).length &&
        !durations(norm).length &&
        (POINTER.test(norm) ||
          (follows === 'tableau' && !/[.:;!?]$/.test(s.trim()) && s.length < 150 && !voiceOf(norm.replace(/\([^)]*\)/g, ' '), names, s)))
      ) {
        const about = s.match(/\s((?:les|la|le|l['’])\s?[\p{L}’' -]{4,60}?)(?=[.,;:(]|$)/u)?.[1];
        if (about && POINTER.test(norm)) {
          const x: Named = { raw: about.trim(), who: normalize(about), subject: 'chose', owned: false };
          seen = { ...(seen.section === p.section ? seen : { section: p.section }), ...(MANY.test(x.who) ? { many: x } : { one: x }) };
        }
        continue;
      }
      // Ce que le client écarte : ni exigence, ni volume, ni travail à chiffrer.
      // Les pièces que le client remet : le chapitre du dossier de consultation, ou la phrase qui en parle.
      // Au présent, dans le contexte, « géré par la direction informatique » décrit l'existant : le volume cité reste à chiffrer.
      const existing = PRESENT_STATE.test(norm) && (hint === 'contexte' || NOWADAYS.test(norm));
      if ((place === 'procedure' || hint === 'livrable') && FREE_PIECE.test(norm) && !ELIMINATORY.test(norm)) {
        add(p, s, { category: 'livrable', obligation: 'souhaite', priority: 'P4', title: freePiece(s), statement: s });
        continue;
      }
      // « Application : Paie | Criticité : Critique » : dans un tableau, seule une cellule qui forme une phrase a un verbe.
      const spoke =
          p.kind === 'tableau' && !sheet && s.includes(' | ')
            ? cellsOf(s)
                .map((c) => c.value)
                .filter((c) => c.split(' ').length > 5)
                .sort((a, b) => b.length - a.length)[0]
            : s,
        voice = spoke ? voiceOf(spoke === s ? norm : normalize(spoke), names, spoke) : null,
        bare = core(norm),
        asked = (ASKED.test(norm) || ASKED.test(bare)) && !SEEKS.test(bare),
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
      // « Vous formez 12 formateurs internes. Ces derniers se chargeront de former les techniciens » : la suite revient aux équipes du client.
      const handed0 =
        at > 0 &&
        /^(?:ces derniers|ces dernieres|ceux-ci|celles-ci) (?:se chargeront|seront charge\w*|assureront|prendront|formeront|s'\s?occuperont|poursuivront)/.test(
          norm,
        ) &&
        /\b(?:internes?|nos [a-z]+|agents?|responsables? d|referents?|formateurs?|utilisateurs?|salaries|equipes? (?:de la|du client))\b/.test(
          normalize(units[at - 1]!),
        );
      if (handed0) {
        add(p, s, {
          category: 'exclusion',
          priority: 'P3',
          title: capitalize(
            truncate(
              `À la charge du client : ${lcFirst(s.replace(/^\S+(?:\sderni[eè]re?s)?\s(?:se chargeront|seront chargée?s|s['’]occuperont)\s(?:ensuite\s|eux-mêmes\s|alors\s)?(?:de\s|d['’])/i, '').replace(/[.;\s]+$/, ''))}`,
              110,
            ),
          ),
          statement: s,
        });
        continue;
      }
      if (
        (refuses(mine) && !existing) ||
        theirs ||
        announced ||
        (p.kind !== 'texte' && told0 && lead.excluded) ||
        (hint === 'exclusion' && !MANDATORY.test(norm)) ||
        sheet?.level === 'exclu'
      ) {
        if (p.kind === 'texte') lead = { section: p.section, mandatory: false, excluded: announced };
        // « La Régie fournit un accès VPN. Elle désigne un correspondant » : le pronom parle encore du client.
        if (theirs && voice && !SAID_BEFORE.test(voice.who))
          spoken = { section: p.section, ...subjectOf(s, voice.who), subject: 'client', owned: true };
        // « Pas d'astreinte », dans la fiche d'un profil, vaut pour ce profil et non pour toute la demande.
        if (!announced)
          add(p, s, {
            category: 'exclusion',
            priority: 'P3',
            title: around.job ? headline(s) : exclusionTitle(s, theirs),
            statement: s,
            ...(PRESENT_STATE.test(norm) && volumesIn(s).length
              ? {
                  question: `« ${truncate(s, 200)} » Cette prestation reste-t-elle au client pendant le marché, ou s’agit-il de la situation actuelle ?`,
                }
              : {}),
          });
        continue;
      }
      const same = out.at(-1)?.f.category === 'eliminatoire' && out.at(-1)!.f.passageId === p.id ? norm.match(LIKEWISE) : null,
        knocked = p.kind === 'liste' && told0 ? lead.knock : undefined,
        eliminatory = ELIMINATORY.test(norm) || sheet?.level === 'eliminatoire' || !!same || knocked !== undefined,
        userCan = USER_CAN.test(norm) && hint !== 'contexte',
        desired =
          sheet?.level === 'souhaite' ||
          (p.kind === 'liste' && ((told0 && !!lead.wish) || WISHED.test(trail[0] ?? ''))) ||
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
          !(place === 'procedure' && CANDIDATE.test(voice.who)) &&
          voice.tense !== 'pouvoir' &&
          !binds(voice, norm) &&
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
      const relay = !!voice && SAID_BEFORE.test(voice.who) && !IMPERSONAL.test(bare),
        pronoun = relay ? voice.who : (norm.match(/^(?:si |s'\s?|lorsqu'\s?|quand |des qu'\s?)(ils?|elles?)\b/)?.[1] ?? ''),
        kin = pronoun && seen.section === p.section ? (/s$|^ceux/.test(pronoun) ? seen.many : seen.one) : undefined,
        ref = fits(pronoun, kin) ? kin : undefined;
      const foreign = relay && (ref ? ref.owned : spoken.section === p.section && spoken.owned),
        heir = relay && ref && !ref.owned ? ref : null,
        told = heir ? norm.replace(/^(?:il|elle|ils|elles|celui-ci|celle-ci|ceux-ci|celles-ci)\b/, heir.who) : norm,
        said = heir && voice ? { ...voice, subject: heir.subject, who: heir.who } : voice;
      // « Elle ne dépasse pas 50 pages », « s'il doit être remplacé » : l'intitulé reprend le nom que le pronom remplace.
      if (relay && ref && SAID_BEFORE.test(norm.split(/[^a-z-]/)[0]!)) named = s.replace(/^\s*\p{L}+(?:-ci)?/u, ref.raw);
      else if (!relay && pronoun) {
        const noun = ref && ref.subject !== 'prestataire' ? definite(ref.raw) : at ? objectOf(units[at - 1]!, pronoun) : null;
        if (noun)
          named = s.replace(
            /^(s['’]\s?|si\s|lorsqu['’]\s?|quand\s|dès\squ['’]\s?)(?:ils?|elles?)(?![\p{L}])/iu,
            (_m, c: string) => `${/^s/i.test(c) ? 'Si ' : /^lorsqu/i.test(c) ? 'Lorsque ' : /^dès/i.test(c) ? 'Dès que ' : 'Quand '}${noun}`,
          );
      }
      if (
        at &&
        !relay &&
        !pronoun &&
        seen.section === p.section &&
        seen.one?.subject === 'chose' &&
        /^(?:vous|le (?:titulaire|prestataire)|le chef de projet) (?:en|y) [a-z]+/.test(norm)
      )
        named = `${capitalize(seen.one.raw.replace(/^(?:l['’]|la |le |les |une? |des )/i, ''))} : ${lcFirst(s)}`;
      const supplied =
        /\b(?:dossier (?:de|des) (?:la )?consultation|dce)\b/.test(trail[0] ?? '') ||
        /^(?:le |ce |l'ensemble du )?\s?dossier de (?:la )?consultation\b/.test(told);
      if (voice && !relay) {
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
        if (spoken.raw && spoken.who) {
          const x: Named = { raw: spoken.raw, who: spoken.who, subject: voice.subject, owned: spoken.owned };
          seen = { ...(seen.section === p.section ? seen : { section: p.section }), ...(MANY.test(x.who) ? { many: x } : { one: x }) };
        } else if (voice.subject === 'prestataire' && voice.who)
          seen = {
            ...(seen.section === p.section ? seen : { section: p.section }),
            one: { raw: 'Le titulaire', who: 'le titulaire', subject: 'prestataire', owned: false },
          };
      }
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
      // « La visite est facultative », « les candidats sont invités à » : le dossier dit lui-même que rien n'y oblige. « Le soumissionnaire joint à son offre la convention » : une pièce, où que la phrase se trouve.
      const loose = !sheet?.level && NOT_REQUIRED.test(norm) && !/\b(?:doit|doivent|devra|devront)\b/.test(norm),
        hands = !!said && said.tense === 'present' && CANDIDATE.test(said.who) && !supplied && (HANDS.test(said.verb) || TELLS.test(said.verb));
      const bound =
        !judged &&
        !foreign &&
        place !== 'contexte' &&
        !LEGACY.test(norm) &&
        !NOWADAYS.test(norm) &&
        !desired &&
        !loose &&
        binds(said, norm) &&
        (working ||
          (hint === 'livrable' && place === 'procedure') ||
          (place === 'procedure' && isJob(said!.who) && said!.tense === 'present') ||
          (place !== 'procedure' && ((asking && isMission(said!.who)) || said!.subject === 'prestataire' || isJob(said!.who))));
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
          place !== 'contexte' &&
          !dated &&
          !supplied &&
          (voice?.subject === 'procedure' ||
            heir?.subject === 'procedure' ||
            ((place === 'procedure' || hint === 'livrable') && PAPERS.test(bare))) &&
          FORMAL.test(told);
      if (supplied && !asked && !hands && /\b(?:comprend|comporte|contient|se compose|est (?:compose|constitue)|inclut)\b/.test(told)) continue; // ce que le client remet au candidat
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
        !STAGED.test(norm) &&
        !desired &&
        !chat &&
        !loose &&
        !(acts && !asked && !sheet && !inList && !limit && !floor && !ENGAGED.test(norm)) &&
        !(buyer && !/\b(doit|doivent|devra|devront|obligatoire)/.test(norm) && FUTURE_VERB.test(norm)) &&
        (!!sheet ||
          hands ||
          stated ||
          formal ||
          limit ||
          clause ||
          floor ||
          field ||
          paper ||
          (place === 'procedure' && SELECTION_TEST.test(norm)) ||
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
      if (p.kind === 'texte')
        lead = {
          section: p.section,
          ...(s.length < 70 && WISHED.test(norm) ? { wish: true } : {}),
          ...(/:$/.test(s) && eliminatory ? { knock: s.match(/(\p{L}+)\s*:$/u)?.[1] ?? '' } : {}),
          ...(/:$/.test(s) && !voice && /(?:^|, )(?:l'\s?|le |la |chaque |tout |un |une )[a-z' -]{3,40} ?:$/.test(norm) ? { agent: true } : {}),
          ...(/:$/.test(s) && said?.subject === 'prestataire' && mandatory && PRODUCES.test(norm)
            ? { rows: s.match(/(?<![\p{L}])(?:les|des|aux)\s([\p{L}-]{4,}s)\s(?:[\p{L}-]+\s){0,2}suivante?s(?![\p{L}])/u)?.[1] ?? '' }
            : {}),
          mandatory: /:$/.test(s) && !supplied && (mandatory || HANDING.test(told) || /suivant/.test(norm) || (here && COVERS.test(norm))),
          excluded: false,
          pieces: /:$/.test(s) && !supplied && HANDING.test(told) && voice?.subject !== 'client',
        };

      /** Intitulé de ce constat, selon la forme du passage : puce imbriquée, ligne de tableau, verbe laissé à un sujet en suspens, ou phrase. */
      const label = (): string =>
        child && !child.pieces
          ? nestedTitle(child.text, s)
          : row
            ? rowTitle(s, flows ? 'interfaces' : lead.rows)
            : told0 && lead.agent && p.kind === 'liste'
              ? headline(toAction(named))
              : ((hands && !/\b(?:qui|dont|que)\b/.test(said!.who) ? handed(s, said!.verb, voice!.who) : null) ?? headline(named));
      // « La consultation est passée selon la procédure de l'appel d'offres ouvert » : le mode de passation, dit une fois.
      const passed =
        p.kind === 'texte' &&
        /\b(?:consultation|marche|accord-cadre|mise en concurrence|procedure)\b[^.;]{0,50}\b(?:pass|lanc|organis|soumis|engag|conduit|retenu|appliqu|est (?:un|une|l'))/.test(
          norm,
        )
          ? PROCEDURES.find(([re]) => re.test(norm))?.[1]
          : undefined;
      if (passed && !dated && !out.some((x) => x.f.title.startsWith('Procédure : '))) {
        add(p, s, { category: 'contractuel', title: `Procédure : ${passed}`, statement: s });
        continue;
      }
      const about =
        p.kind === 'texte' && !volumesIn(s).length
          ? s.match(
              /^(?:la |le |l['’]|cette |ce )?\s?(?:présente?\s)?(?:consultation|marché|accord-cadre|appel d['’]offres|contrat)\s(?:a pour objet|concerne|porte sur|vise)\s(.{12,})$/i,
            )?.[1]
          : null;
      if (about && !out.some((x) => x.f.title.startsWith('Objet : '))) {
        add(p, s, {
          category: 'objectif',
          priority: 'P2',
          title: truncate(`Objet : ${lcFirst(listed(about).replace(/[.;\s]+$/, ''))}`, 112),
          statement: s,
        });
        continue;
      }

      // Dates porteuses d'un rôle. Une échéance de la procédure devient un jalon de l'affaire, pas une exigence.
      let procedural = false,
        carried = false,
        milestone: FindingValue | null = null,
        due: ReadDate | null = null;
      // « Une visite est obligatoire. Elle aura lieu le 9 février » : le pronom reprend le sujet de la phrase d'avant.
      const subject = /^(?:elles?|ils?|celles?-ci|ceux-ci|celui-ci|ces|cette|cet|ce)\b/.test(norm) && at ? `${units[at - 1]} ` : '';
      if (!LEGACY.test(norm) || ENDS.test(norm))
        for (const d of datesIn(
          s,
          place,
          subject,
          trail[0],
          near,
          at && /\ble (?:[a-z]+di )?\d{1,2}(?:er)?\b/.test(norm)
            ? units
                .slice(0, at)
                .flatMap((u) => findDates(u, near))
                .at(-1)?.day
            : undefined,
        )) {
          // Une échéance de travail complète l'exigence qui la porte : « une version pilote est livrée au plus tard le 15 novembre ».
          if (d.role === 'jalon' && !d.label) {
            milestone = { kind: 'date', role: 'jalon', day: d.day, time: d.time };
            due = { ...d, label: what(s, d) };
            continue;
          }
          dates.push({ ...d, p, s, ...(around.job ? { job: around.job } : {}) });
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
          : s.replace(TEAM_SIZE, ' '),
      );
      if (wide) counted.push(...measuresIn(s).filter((m) => !counted.length || !m.driver.startsWith('autre:')));
      if (!chat && place !== 'procedure')
        for (const v of counted)
          if (
            !(v.driver === 'utilisateurs' && v.value < 15) &&
            !(v.driver === 'utilisateurs' && /\bequipes?\b[^.;|]*\d+ personnes\b/.test(norm)) &&
            !(v.driver === 'autre:effectif' && TEAM.test(`${relay && at ? normalize(units[at - 1]!) : ''} ${norm}`)) &&
            !ELSEWHERE.test(norm)
          )
            volumes.push({ ...v, p, s });

      // « Le périmètre comprend 26 applications » : le volume dit tout, la phrase n'ajoute pas un second constat.
      const onlyVolume = volumes.length > known && !technologiesIn(norm).length;
      // « Postes à quai | 23 » : une ligne de volumétrie est dite par son volume.
      if (p.kind === 'tableau' && !sheet && volumes.length > known && !slas.length) continue;
      if (eliminatory && /:$/.test(s) && follows === 'liste') continue; // l'annonce : chaque ligne qui suit est relevée
      if (same || (knocked !== undefined && !ELIMINATORY.test(norm))) {
        const inf = knocked ? infinitiveOf(knocked) : null,
          who = same
            ? s
                .slice(s.length - same[1]!.length)
                .split(/[,;]/)[0]!
                .replace(/[.\s]+$/, '')
            : '';
        add(p, s, {
          category: 'eliminatoire',
          obligation: 'obligatoire',
          priority: 'P1',
          title: same
            ? `${capitalize(truncate(who, 90))} : même sanction`
            : headline(inf && /^(?:de |d['’]|du |des )/i.test(s) ? `${capitalize(inf)} ${s}` : named),
          statement: s,
        });
        continue;
      }
      if (eliminatory) {
        add(p, s, {
          category: 'eliminatoire',
          obligation: 'obligatoire',
          priority: 'P1',
          title:
            (LATE.test(norm) || /^au-dela\b/.test(norm)) &&
            /^(?:au-dela,? (?:elles?|ils?|aucune?)|passe|celles?|ceux|elles?|ils?|(?:tout )?ce qui)\b/.test(norm)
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
      // En assistance technique, « budget de 1,4 M€ » est celui du projet à mener, et « budget : 550 € » un tarif journalier.
      const money = budgetIn(norm),
        budget = money && !(around.job && money.written > 3000) && !(asking && /^contexte\b/.test(norm)) ? money : null;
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
      // « Durée : trois mois au plus », sous « Prise en charge » : la durée de cette phase, pas celle du marché.
      const phase =
        /^(?:(?:la |sa |cette )?duree\b|(?:elle|il|cette (?:phase|periode|etape)) (?:dure|s'etend|est d'une duree)\b)/.test(norm) &&
        /\b(?:heures?|jours?|semaines?|mois|ans?)\b/.test(norm) &&
        trail[0] &&
        PHASE.test(trail[0]) &&
        !/\b(?:duree|marche|contrat|accord-cadre|mission)\b/.test(trail[0])
          ? around.chapter
          : '';
      if (phase) {
        add(p, s, {
          category: 'planning',
          obligation: 'obligatoire',
          priority: 'P3',
          title: truncate(
            `${phase} : ${lcFirst(s.replace(/^(?:[^:]{0,60}?\b(?:est|sera)\s(?:de\s|d['’])(?:une durée de\s)?|[^:]{0,60}?\b(?:dure(?:ra)?|s['’]étend(?:ra)? sur)\s|[^:]{0,20}\s?:\s?)/i, '').replace(/[.;\s]+$/, ''))}`,
            110,
          ),
          statement: s,
        });
        continue;
      }
      const length = /\b(?:doit|doivent|devra|devront)\b/.test(norm) ? null : contractLength(s);
      if (length) {
        lengths.push(length);
        add(p, s, {
          category: 'contractuel',
          priority: 'P2',
          title: `${ctx.serviceType === 'regie' ? 'Durée de la mission' : 'Durée du marché'} : ${lasting(length)}`,
          statement: s,
          value: { kind: 'duree', ...length },
          ...(length.open ? { question: RENEWALS } : {}),
        });
      }
      if (budget || length) continue;
      // « Croissance attendue : environ 10 % par an » : le volume relevé dit toute la phrase.
      if (
        volumes.length > known &&
        !voice &&
        /^(?:croissance|augmentation|progression|hausse|baisse|volumes? (?:estimati|annuel|previsionnel))/.test(norm)
      )
        continue;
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
        if (term && whole && whole.months === old.months && (whole.renewal > old.renewal || (whole.open && !old.renewal))) {
          old.renewal = whole.renewal;
          term.f.value = { kind: 'duree', ...whole };
          term.f.title = `${term.f.title.split(' : ')[0]} : ${lasting(whole)}`;
          if (whole.open) term.f.question = RENEWALS;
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
      const valid = /\b(?:offres?|propositions?)\b/.test(norm) && /\bvalab\w+|\bvalidite\b|\bvalides?\b/.test(norm) ? s.match(TERM_SAID)?.[1] : null;
      if (valid) {
        add(p, s, { category: 'contractuel', obligation: 'obligatoire', title: `Validité de l’offre : ${valid.toLowerCase()}`, statement: s });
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
      if (carried && !asked && !sheet && !slas.length && !MANDATORY.test(norm) && !future && (!desired || norm.length < 60) && p.kind !== 'liste')
        continue;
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
        // « Ce tiers est certifié », dans le chapitre de la réponse : une condition sur la prestation, pas une pièce à remettre.
        const thing =
          hint === 'livrable' &&
          voice?.subject === 'chose' &&
          !relay &&
          !FORMAL.test(told) &&
          !PAPERS.test(bare) &&
          !hands &&
          p.kind === 'texte' &&
          !isJob(voice.who);
        const kind =
            formal ||
            piece ||
            paper ||
            (hands && HANDS.test(said!.verb) && !TERMS_OF_CONTRACT.test(norm)) ||
            (hint === 'livrable' && ((!voice && !!expected) || (place === 'procedure' && !slas.length && !thing))) ||
            (p.kind === 'liste' && hint === 'livrable')
              ? 'livrable'
              : classify(child ? normalize(`${child.text} ${s}`) : norm, thing ? null : hint),
          plage = coverage(norm),
          category =
            /\bpenalites?\b/.test(trail[0] ?? '') && /€|\beuros?\b/.test(norm)
              ? 'sla'
              : (slas.length || (plage && !plage.full)) && ['fonctionnel', 'technique', 'planning'].includes(kind)
                ? 'sla'
                : ctx.serviceType === 'regie' && /^(?:lieu|localisation|site|presence|teletravail)\b/.test(norm)
                  ? 'organisation'
                  : (profile || around.job) && ['fonctionnel', 'technique', 'organisation', 'architecture', 'securite'].includes(kind)
                    ? /\b(?:sites?(?! (?:web|marchand|internet))|teletravail|presence|presentiel|lieu|locaux|bureaux|horaires?|deplacements?)\b/.test(
                        norm,
                      )
                      ? 'organisation'
                      : 'competence'
                    : kind;
        const priority: Priority = desired ? 'P4' : category === 'sla' || category === 'reglementaire' ? 'P2' : 'P3';
        const value = slas[0] ?? (category === 'sla' ? plage : null) ?? milestone;
        const title = p.kind === 'tableau' && slas.length && !sheet ? serviceTitle(s) : sheet && s === p.text ? headline(sheet.what) : label();
        add(p, s, {
          category,
          obligation: desired ? 'souhaite' : 'obligatoire',
          priority: sheet?.priority ?? priority,
          title,
          statement: sheet?.ref ? `${sheet.ref} : ${s === p.text ? sheet.what : s}` : child && !child.pieces ? `${child.text} : ${s}` : s,
          value,
          confidence: sheet?.level || asked || MANDATORY.test(norm) || PROHIBITED.test(norm) || future || desired ? 'haute' : 'moyenne',
        });
        continue;
      }
      // « Outils : à remplacer par les outils du prestataire », dans la colonne d'observations d'un inventaire : une ligne du parc qui porte sa propre consigne.
      const order =
        p.kind === 'tableau' && !sheet
          ? cellsOf(s)
              .slice(1)
              .find((c) => CELL_ORDER.test(normalize(c.value)) && c.value.length < 90)
          : undefined;
      if (order) {
        add(p, s, {
          category: 'technique',
          obligation: 'obligatoire',
          title: `${capitalize(cellsOf(s)[0]!.value)} : ${lcFirst(order.value.replace(/[.\s]+$/, ''))}`,
          statement: s,
          confidence: 'moyenne',
        });
        continue;
      }
      if (due) dates.push({ ...(due as ReadDate), p, s, ...(around.job ? { job: around.job } : {}) });
      if (chat || due) continue;
      if (
        SEEKS.test(norm) ||
        /(vise a|objectif (est|du)|ambition|afin de reduire|a pour but)/.test(norm) ||
        (hint === 'objectif' && p.kind === 'liste')
      )
        add(p, s, { category: 'objectif', title: label(), statement: s });
      else if (slas.length || /penalit/.test(norm) || REDUCTION.test(norm))
        add(p, s, {
          category: 'sla',
          obligation: 'obligatoire',
          priority: 'P2',
          title: p.kind === 'tableau' && !sheet ? serviceTitle(s) : label(),
          statement: s,
          value: slas[0] ?? null,
        });
      else if (hint === 'contexte' && p.kind === 'texte' && out.filter((x) => x.f.category === 'contexte').length < 8)
        add(p, s, { category: 'contexte', title: truncate(label(), 80), statement: s });
      else if (/demarre le|(pour|de) \d+ mois/.test(norm)) add(p, s, { category: 'planning', title: label(), statement: s });
      else if (CATEGORY_TERMS.contractuel!.some(([t, w]) => w >= 4 && has(norm, [t]).length))
        add(p, s, { category: 'contractuel', title: label(), statement: s });
      else if (/certif/.test(norm) && certificationsIn(norm).length)
        add(p, s, { category: 'competence', obligation: 'obligatoire', title: label(), statement: s });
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
        add(p, s, { category: classify(norm, hint), title: label(), statement: s, confidence: 'moyenne' });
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
        /(?:^|\| )(?:perimetres?|applications?|services?|domaines?|sites?|environnements?|composants?|produits?|modules?|briques?|populations?|classes?(?: de service)?|niveaux?(?: de service)?|paliers?|categories?|criticites?|zones?|formules?) : ([^|]+?)(?: \||$)/,
      )?.[1],
      tier = cell?.match(/^[a-z0-9]{1,2}$/) ? `classe ${cell}` : (cell ?? n.match(/\bclasses? [a-z0-9]\b/)?.[0].replace('classes', 'classe'));
    return (
      tier ??
      n
        .match(
          /\b(?:applications?|services?|serveurs?|incidents?|classes?|niveaux?|criticites?|priorites?) (?:de niveau |de classe |de priorite |de criticite )?[a-z]\d\b/,
        )?.[0]
        .replace(/s\b/g, '') ??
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
    // « 9 000 utilisateurs du portail » et « 380 techniciens » : la plus nombreuse dimensionne la solution, les autres gardent leur nom.
    if (driver === 'utilisateurs') {
      const said = (v: (typeof volumes)[number]) => normalize(v.s).match(new RegExp(`${fr(v.value).replace(/\s/g, '\\s?')} ([a-z]+(?: [a-z]+)?)`)),
        seenAs = new Set([said(first)?.[1]?.split(' ')[0]]);
      for (const v of list.slice(1)) {
        const at = v.s
            .replace(/[\u202f\u00a0]/g, ' ')
            .match(new RegExp(`${fr(v.value).replace(/\s/g, ' ').replace(/ /g, '\\s?')}\\s(\\p{L}+(?:\\s(?:de |du |des )?\\p{L}+)?)`, 'u'))?.[1],
          head = at && normalize(at).split(' ')[0];
        if (!at || !head || seenAs.has(head) || seenAs.size > 5) continue;
        seenAs.add(head);
        const label = capitalize(
          at.replace(
            /(?:\s(?:et|ou|de|du|des|qui|sur|dans|en|au|aux|par|pour|avec|est|sont|se|a|ont|y|le|la|les|dont|doivent|devront|peuvent|pourront|seront|utilisent|ce|cette|nos|notre|son|sa|ses|leurs?|un|une))+$/i,
            '',
          ),
        );
        push({
          ...base(v.p, v.s),
          category: 'volumetrie',
          nature: 'fait',
          title: `${label} : ${fr(v.value)}`,
          statement: v.s,
          priority: 'P3',
          topics: topicsOf(normalize(v.s)),
          value: { kind: 'volume', driver: `autre:${normalize(label).replace(/[^a-z0-9]+/g, '-')}`, label, value: v.value },
          confidence: 'haute',
        });
      }
    }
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
  // Le dossier ne dit pas combien d'applications il confie, mais son tableau les liste : elles se comptent. Un tableau d'interfaces cite celles des autres.
  const counted = new Map<string, unknown>(byDriver),
    inventory = byDriver.has('applications')
      ? undefined
      : [
          ...Map.groupBy(
            passages.filter(
              (p) =>
                p.kind === 'tableau' &&
                /^applications? : /.test(normalize(p.text)) &&
                !/\| (?:sens|flux|protocole|frequence|echange)s? : /.test(normalize(p.text)) &&
                !/\b(?:interfaces?|echanges?|flux)\b/.test(normalize(p.section ?? '')),
            ),
            (p) => `${p.versionId}|${p.section}`,
          ).values(),
        ]
          .map((rows) => ({
            p: rows[0]!,
            names: [...new Set(rows.map((p) => cellsOf(p.text)[0]!.value.replace(/\s?\*+$/, '')))],
            rows: rows.map((p) => rowTitle(p.text).replace(/^Application /, '')),
          }))
          .sort((a, b) => b.names.length - a.names.length)[0];
  if (inventory && inventory.names.length > 2) {
    const n = inventory.names.length;
    counted.set('applications', n);
    push({
      ...base(inventory.p, inventory.p.text),
      category: 'volumetrie',
      nature: 'deduction',
      title: `Applications : ${fr(n)} recensées dans le dossier`,
      statement: `Le dossier ne donne pas de total. Son tableau${inventory.p.section ? ` « ${truncate(inventory.p.section, 60)} »` : ''} liste ${fr(n)} applications : ${truncate(inventory.rows.some((r) => /\d/.test(r)) ? inventory.rows.join(' ; ') : listFr(inventory.names), 700)}.`,
      priority: 'P3',
      topics: [],
      value: { kind: 'volume', driver: 'applications', label: 'Applications', value: n },
      confidence: 'moyenne',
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
      title: `${x.job ? `${x.job} : ${lcFirst(truncate(x.label ?? headline(x.s), 60))}` : capitalize(truncate(x.label ?? headline(x.s), 70))} : ${written(x)}`,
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
        title: `${x.job ? `${x.job} : ${lcFirst(ROLE_LABEL[role])}` : (role === 'notification' || role === 'demarrage' || role === 'mise_en_service' || role === 'soutenance') && x.label ? x.label : ROLE_LABEL[role]}${x.optional ? ' facultative' : ''} : ${written(x)}`,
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
    if (!strictly) for (const x of others.filter((y) => y !== other).slice(0, others.some((y) => y.job) ? 12 : 3)) note(x);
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
  for (const m of missingFor(ctx.serviceType, text, counted, {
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
  for (const c of contactsIn(source))
    push({
      ...base(passages.find((p) => p.id === c.p.id) ?? null, c.s),
      category: 'contexte',
      nature: 'fait',
      title: truncate(`Interlocuteur : ${c.name}${c.role ? `, ${lcFirst(c.role)}` : ''}`, 110),
      statement: `${c.name}${c.role ? `, ${lcFirst(c.role)}` : ''}${c.email ? `. Courriel : ${c.email}` : ''}`,
      priority: 'P3',
      topics: [],
      confidence: 'haute',
    });
  hints.serviceType = guessService(text);
  // Une demande de profils sans mémoire à remettre est une demande de prix.
  // « Demande d'information » dans un tableau de délais est un type de ticket : seule la couverture ou la phrase d'ouverture dit la nature de la consultation.
  const front = normalize(
    [...new Set(passages.map((p) => p.versionId))]
      .flatMap((v) =>
        passages
          .filter((p) => p.versionId === v && p.kind !== 'tableau')
          .slice(0, 14)
          .map((p) => p.text),
      )
      .join(' \n '),
  );
  hints.consultationType =
    /demande d'informations?|\brfi\b|sourcing|sourçage|appel a manifestation d'interet/.test(front) ||
    /\b(?:presente|cette) (?:demande d'informations?|rfi)\b/.test(text)
      ? 'RFI'
      : /demande de prix|\brfq\b/.test(text) ||
          (hints.serviceType === 'regie' && !/memoire technique|appel d'offres|reglement de (?:la )?consultation/.test(text))
        ? 'RFQ'
        : 'RFP';
  hints.name = subjectIn(passages, buyerSeen.name, names);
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
