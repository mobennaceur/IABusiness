/** Dates d'un dossier : à quoi chacune sert. Une même phrase peut en porter deux, et une ligne de calendrier dit le rôle de la sienne avant les deux-points. */
import { findDates } from '@shared/dates.ts';
import { normalize } from '../text.ts';
import type { Place } from './chapters.ts';
import type { FindingValue } from './types.ts';

export type Role = Extract<FindingValue, { kind: 'date' }>['role'];
export const ROLE_LABEL: Record<Role, string> = {
  candidature: 'Dépôt des candidatures', intention: 'Confirmation de l’intention de répondre', remise: 'Remise des offres', questions: 'Limite des questions', reponses: 'Réponses du client aux questions', visite: 'Visite',
  soutenance: 'Soutenance', notification: 'Choix du titulaire', demarrage: 'Démarrage', mise_en_service: 'Mise en service', jalon: 'Jalon',
};
/** Échéances de la consultation : elles deviennent des jalons de l'affaire, jamais des exigences sur la prestation. */
export const PROCEDURE = new Set<Role>(['candidature', 'intention', 'remise', 'questions', 'reponses', 'visite', 'soutenance', 'notification']);
/** Ce que le client fera de son côté, ou ce que le candidat peut décliner. */
export const INFORMATIVE = new Set<Role>(['reponses', 'notification']);
export const OPTIONAL = /\bfacultati(?:f|ve)s?\b|\boptionnel(?:le)?s?\b|\bnon obligatoires?\b|\bpas obligatoires?\b|\bsans obligation\b|\bsur demande\b|\b(?:peut|peuvent|pourra|pourront) (?:etre organisee?s?|visiter|demander)\b/;

/** Le rôle se lit au mot clé qui précède la date de plus près. */
const ROLES: [Role, RegExp][] = [
  ['intention', /intention de (?:repondre|soumissionner|candidater|participer)|confirm\w* (?:de |leur |votre |la |sa )*(?:participation|intention)/g],
  ['reponses', /reponses? (?:aux questions|de l'acheteur|du client|du pouvoir adjudicateur)|recoivent une reponse|(?:transmettra|apportera|publiera|repondra)(?: a? ?(?:ses|les|aux) (?:reponses?|questions?))?(?: aux questions)?|reponses? (?:sont|seront|est|sera) (?:publie|apporte|communique|diffuse|transmise|donne|mise|adresse|envoye)e?s?/g],
  ['questions', /questions?|demandes? de (?:renseignements?|precisions?)/g], ['candidature', /candidatures?|manifestations? d'interet/g], ['visite', /visites?\b/g],
  ['remise', /remise des (?:offres|plis|propositions|reponses)|remis\w* au plus tard|(?:offres?|plis?|propositions?|dossiers?) (?:sont |est |seront |sera |doivent etre |doit etre )?(?:remis\w*|attendu\w*|recu\w*|depos\w*|transmis\w*)|remettre|parvenir|parviendr\w*|remis(?:es?)?\b|recues?|transmettre|envoyer|retourner|renvoyer|adresser(?= (?:le|la|les|l'|votre|vos|leurs?|une?)\b)|(?:merci|priere|bien vouloir)\b[^.;:]{0,25}\badresser|transmis(?:es?)?\b|attendue?s? (?:pour|le|avant)|retours? (?:attendus?|souhaites?)|(?:depot|reception|envoi|cloture) des (?:offres|plis|propositions|reponses|dossiers)|limites? de (?:reception|depot|remise|reponse)|cloture (?:de la consultation|du depot|des depots)|\bdlro\b|echeance de (?:reponse|remise|depot)|depos\w*|reponses?|date limite/g],
  ['soutenance', /auditionn\w*|soutenance|audition|presentations? orales?|entretiens?(?= (?:se |sont |ont |auront |avec les candidats))/g],
  ['notification', /notification|notifie\w*|(?:notre|sa|la|leur) decision|decision (?:sera|est) (?:rendue|communiquee|prise)|choix (?:du|de la|de notre) (?:prestataire|titulaire|candidat|societe)|attribution (?:du|de la|des)|attribue\w*/g],
  ['demarrage', /demarre\w*|demarrage|debut(?:e|era|ent)?\b|commence\w*|prestations? se deroul\w* du|prise (?:de (?:poste|fonctions?)|d'effet)|prend(?:ra)? effet/g],
  ['mise_en_service', /(?:mise|bascule|passage) en (?:service|production|ligne|exploitation)|prise de service|\bdeploiement(?! continu)|\bdeploye\w*|ouverture(?! des (?:plis|offres|candidatures|enveloppes))|generalisation|lancement(?! de la (?:consultation|procedure))/g],
];
/** « Remettre » vaut pour des offres comme pour des échantillons : c'est ce qui est remis qui fixe le rôle. */
const HANDED: [Role | null, RegExp][] = [['questions', /questions?|demandes? de (?:renseignements?|precisions?)/g], ['candidature', /candidatures?|manifestations? d'interet/g], [null, /echantillons?|maquettes?|prototypes?|demonstrateurs?/g], ['remise', /offres?|plis?\b|propositions?|memoires?|reponses?|devis|cotations?|pieces\b|le tout\b|dossiers? (?:complets?|de (?:reponse|consultation))|dossier(?= (?:est|doit|sera))/g]];
const ends = <T>(list: [T, RegExp][], text: string) => list.flatMap(([role, re]) => [...text.matchAll(re)].map((m) => ({ role, at: m.index, end: m.index + m[0].length, said: m[0] }))).sort((a, b) => b.end - a.end || a.at - b.at);
export function roleOf(before: string, after: string): Role | null {
  const near = ends(ROLES, before)[0];
  // « Du 3 mai 2027 au 30 avril 2031 » : la seconde date ferme la période, elle n'ouvre rien.
  if (/\bdu \d[^.;]*\bau $/.test(before.slice(-60))) return null;
  if (near && before.length - near.end < 150) {
    if (near.role !== 'remise' || /offres?|plis?\b|propositions?|dossiers?/.test(near.said)) return near.role;
    // « Attendue le » ne dit pas quoi : l'objet cité dans la phrase le dit.
    const thing = [...ends(HANDED, before), ...ends(ROLES.filter(([r]) => r !== 'remise' && r !== 'questions' && r !== 'candidature'), before)].sort((a, b) => b.end - a.end)[0];
    if (thing) return thing.role;
    // « Le rapport annuel est remis le 31 janvier 2028 », « date limite de validité des certificats » : une autre échéance que celle des offres.
    const clause = before.slice(0, near.at).split(/[.;:]/).at(-1)!, rest = before.slice(near.end);
    return /^attendue?s?/.test(near.said) || /^\s?(?:de|du|des|d')\s?[a-z]{3,}/.test(rest) || (near.said !== 'date limite' && /(?:^|\s)(?:le|la|les|l'|une?|des|ce|cette|ces|chaque|tout|toute)\s?[a-z'-]{3,}/.test(clause)) ? null : 'remise';
  }
  return ROLES.flatMap(([role, re]) => { const at = after.search(new RegExp(re.source)); return at < 0 ? [] : [{ role, at }]; }).sort((a, b) => a.at - b.at)[0]?.role ?? null;
}

/** Intitulé d'une ligne de calendrier. L'ordre compte : « réponses aux questions » avant « questions », « choix du prestataire » avant « remise ». */
const LABELS: [Role, RegExp][] = [
  ['intention', /intention de (?:repondre|soumissionner|candidater|participer)|confirmation (?:de |d')(?:participation|interet|candidature)/],
  ['reponses', /(?:reponses?|publication|diffusion|retour)[^:|]{0,30}\bquestions?\b|reponses? (?:de l'acheteur|du client|du pouvoir)/], ['questions', /\bquestions?\b|demandes? (?:de (?:renseignements?|precisions?|complements?)|d'informations?)/],
  ['visite', /\bvisites?\b/], ['soutenance', /soutenances?|auditions?|presentations? orales?|entretiens?|\boraux\b/], ['notification', /notification|\bchoix\b|\bdecision\b|\battribution\b|selection (?:du|de la|finale)|\bresultats?\b|signature d(?:u|e la) /],
  ['candidature', /\bcandidatures?\b|manifestations? d'interet/], ['remise', /\bdlr[op]?\b|(?:remise|depot|reception|envoi|retour|limite|cloture|reponse|echeance)\b[^:|]{0,40}\b(?:offres?|plis?|propositions?|reponses?|dossiers?|devis|consultation)\b|dates?(?: et heures?)? limites?(?! de (?:validite|paiement|publication|retrait))|(?:offres?|reponses?|propositions?) (?:attendues?|a remettre)/],
  ['mise_en_service', /mise en (?:service|production|ligne)|generalisation|ouverture (?:du|de la|au|aux) (?:service|public|usagers)/], ['demarrage', /demarrage|\bdebut\b|lancement|prise (?:de poste|de fonctions?|d'effet)|kick/],
];
export interface ReadDate { role: Role; day: string; until?: string; time?: string; /** Intitulé écrit dans le dossier, pour un jalon du projet. */ label?: string; optional?: boolean; /** Étape que le client mène de son côté : « publication », « ouverture des plis ». */ theirs?: boolean }
/** Ce qui précède une date quand elle ferme une échéance de travail : « au plus tard le », « fixée au », « avant le ». */
const DEADLINE = /(?:au plus tard|avant|d'ici|jusqu'au|pour|fixee?s? (?:au|le)|prevue?s? (?:le|au|pour le)|attendue?s? (?:le|pour le)|livree?s? le|achevee?s? (?:le|au)|terminee?s? (?:le|au)|remise? le|echeance (?:du|au|le))(?: (?:le|au|du))?(?: (?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche))?\s*$/;
/** Dates d'une phrase, avec leur rôle. `subject` : la phrase d'avant, quand celle-ci commence par un pronom. */
export function datesIn(s: string, place: Place | null, subject = '', /** Titre du chapitre : il parle quand la ligne ne dit que « date limite ». */ chapter = ''): ReadDate[] {
  const found = findDates(s), out: ReadDate[] = []; if (!found.length) return out;
  // « Soutenances : 17 et 18 février 2027 », « Étape : Remise des offres | Date : 12 février 2027 ».
  const row = s.includes(' | '), cells = row ? s.split(' | ').map((c) => { const k = c.indexOf(' : '); return k > 0 && k < 45 ? c.slice(k + 3) : c; }) : [], head = row ? cells.find((c) => !findDates(c).length && /\p{L}{4}/u.test(c)) : s.slice(0, found[0]!.index).match(/^\s*([^:]{4,90}?)\s?:/)?.[1];
  // « Notification » et « choix du titulaire » se suivent sans se confondre.
  const decided = (t: string) => (/notifi/.test(t) ? 'Notification du marché' : 'Choix du titulaire');
  const label = head && normalize(head), bare = !!label && /^(?:le |la |les )?(?:dates?|heures?|echeances?|limites?|delais?|dates? et heures?)(?: (?:limites?|butoirs?|previsionnelles?|prevues?|au plus tard))?$/.test(label), said = label ? LABELS.find(([, re]) => re.test(bare && chapter ? chapter : label))?.[0] : undefined, optional = OPTIONAL.test(normalize(subject + s));
  for (const [i, d] of found.entries()) {
    if (found[i - 1]?.until === d.day) continue;
    const before = normalize(subject + s.slice(0, d.index)), after = normalize(s.slice(d.index + d.text.length, d.index + d.text.length + 60)), first = i === 0 || (row && !out.length);
    // Une ligne de planning donne un début et une fin : la seconde date ferme la première.
    if (row && out.length === 1 && !out[0]!.until && d.day > out[0]!.day && /(?:^|\| )(?:date de )?(?:fin|terme|echeance|jusqu\w*|au)\b[^|]* ?: ?$/.test(before)) { out[0]!.until = d.day; continue; }
    const role = (first ? said : undefined) ?? (label && first && row ? 'jalon' : roleOf(`${before} `, after)) ?? (place === 'travail' && DEADLINE.test(before) ? 'jalon' : label && first && s.trim().length < 140 && place !== 'contexte' ? 'jalon' : null);
    if (!role) continue;
    out.push({ role, day: d.day, until: d.until, time: d.time, ...(role === 'jalon' && place === 'procedure' ? { theirs: true } : {}), ...(role === 'jalon' && head ? { label: head.trim() } : role === 'notification' ? { label: decided(label && said === role ? label : before.slice(-70)) } : {}), ...(optional && role === 'visite' ? { optional } : {}) });
  }
  return out;
}
