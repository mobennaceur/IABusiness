/** Dates d'un dossier : à quoi chacune sert. Une même phrase peut en porter deux, et une ligne de calendrier dit le rôle de la sienne avant les deux-points. */
import { findDates } from '@shared/dates.ts';
import { capitalize } from '@shared/format.ts';
import { normalize } from '../text.ts';
import { voiceOf } from './voice.ts';
import type { Place } from './chapters.ts';
import type { FindingValue } from './types.ts';

export type Role = Extract<FindingValue, { kind: 'date' }>['role'];
export const ROLE_LABEL: Record<Role, string> = {
  candidature: 'Dépôt des candidatures',
  intention: 'Confirmation de l’intention de répondre',
  remise: 'Remise des offres',
  questions: 'Limite des questions',
  reponses: 'Réponses du client aux questions',
  visite: 'Visite',
  soutenance: 'Soutenance',
  notification: 'Choix du titulaire',
  demarrage: 'Démarrage',
  mise_en_service: 'Mise en service',
  jalon: 'Jalon',
};
/** Échéances de la consultation : elles deviennent des jalons de l'affaire, jamais des exigences sur la prestation. */
export const PROCEDURE = new Set<Role>(['candidature', 'intention', 'remise', 'questions', 'reponses', 'visite', 'soutenance', 'notification']);
/** Ce que le client fera de son côté, ou ce que le candidat peut décliner. */
export const INFORMATIVE = new Set<Role>(['reponses', 'notification']);
export const OPTIONAL =
  /\bfacultati(?:f|ve)s?\b|\boptionnel(?:le)?s?\b|\bnon obligatoires?\b|\bpas obligatoires?\b|\bsans obligation\b|\bsur demande\b|\b(?:peut|peuvent|pourra|pourront) (?:etre organisee?s?|visiter|demander)\b/;

/** Le rôle se lit au mot clé qui précède la date de plus près. */
const ROLES: [Role, RegExp][] = [
  [
    'intention',
    /intention de (?:repondre|soumissionner|candidater|participer)|confirm\w* (?:de |leur |votre |la |sa )*(?:participation|intention)|\b(?:me |nous )?confirmer(?= (?:d'ici|avant|au plus tard|pour le|sous|des le)\b)/g,
  ],
  [
    'reponses',
    /reponses? (?:aux questions|de l'acheteur|du client|du pouvoir adjudicateur)|recoivent une reponse|(?:transmettra|apportera|publiera|repondra)(?: a? ?(?:ses|les|aux) (?:reponses?|questions?))?(?: aux questions)?|reponses? (?:sont|seront|est|sera) (?:publie|apporte|communique|diffuse|transmise|donne|mise|adresse|envoye)e?s?|(?:adresse|envoie|envoi|publie|transmet|diffuse|communique|apporte|donne)\w* (?:ses|leurs?|nos|les|toutes les) reponses?|\b(?:les|nos|ses) reponses? (?:partent|partiront|arrivent|arriveront|vous parviennent|vous parviendront|seront visibles|vous seront)/g,
  ],
  ['questions', /questions?|demandes? de (?:renseignements?|precisions?)/g],
  ['candidature', /candidatures?|manifestations? d'interet/g],
  ['visite', /visites?\b/g],
  [
    'remise',
    /remise des (?:offres|plis|propositions|reponses)|remis\w* au plus tard|(?:offres?|plis?|propositions?|dossiers?) (?:sont |est |seront |sera |doivent etre |doit etre )?(?:remis\w*|attendu\w*|recu\w*|depos\w*|transmis\w*)|remettre|parven\w*|parvien\w*|remis(?:es?)?\b|recues?|transmettre|envoyer|retourner|renvoyer|adresser(?= (?:le|la|les|l'|votre|vos|leurs?|une?)\b)|(?:merci|priere|bien vouloir)\b[^.;:]{0,25}\badresser|transmis(?:es?)?\b|attendue?s? (?:pour|le|avant)|retours? (?:attendus?|souhaites?)|(?:depot|reception|envoi|cloture) des (?:offres|plis|propositions|reponses|dossiers)|limites? de (?:reception|depot|remise|reponse)|cloture (?:de la consultation|du depot|des depots)|\bdlro\b|echeance de (?:reponse|remise|depot)|depos\w*|reponses?|date limite/g,
  ],
  [
    'soutenance',
    /auditionn\w*|soutenance|audition|presentations? orales?|\bpresentations?(?= (?:se tien|ont lieu|auront lieu|sont |seront ))|invitee?s? a presenter (?:leur|sa|votre) (?:solution|offre|proposition|reponse)|entretiens?(?= (?:se |sont |ont |auront |avec (?:les candidats|vous|chaque)|en visio\w*|par (?:telephone|visio\w*)|sur place|dans nos locaux|individuels?|techniques?|les? \d|du \d|au \d|entre |semaine ))|(?:candidats?|societes?|prestataires?|consultants?|profils?|finalistes?|vous)\b[^.;:]{0,45}\b(?:recus|recues|rencontree?s|convoquee?s|entendue?s)\b|demonstrations? (?:de (?:la|leur|votre|sa) |orale)/g,
  ],
  [
    'notification',
    /notification|notifie\w*|(?:un |notre )?retour (?:de notre part|vous (?:est|sera))|vous (?:aurez|recevrez) (?:un |une |notre )?(?:retour|reponse)|(?:notre|sa|la|leur) decision|decision (?:sera|est) (?:rendue|communiquee|prise)|\bdecision(?= (?:le |au |avant |pour |prevue|attendue|vers |finale|d'ici|courant|sous ))|choix (?:du|de la|de notre) (?:prestataire|titulaire|candidat|societe)|attribution (?:du|de la|des)|attribue\w*/g,
  ],
  [
    'demarrage',
    /demarre\w*|demarrage|debut(?:e|era|ent)?\b|commence\w*|prestations? se deroul\w* du|prise (?:de (?:poste|fonctions?)|d'effet)|prend(?:ra)? effet/g,
  ],
  [
    'mise_en_service',
    /(?:mise|bascule|passage) en (?:service|production|ligne|exploitation)|prise de service|\bdeploiement(?! continu)|\bdeploye\w*|ouverture(?! des (?:plis|offres|candidatures|enveloppes))|generalisation|lancement(?! de la (?:consultation|procedure))/g,
  ],
];
/** « Remettre » vaut pour des offres comme pour des échantillons : c'est ce qui est remis qui fixe le rôle. */
const HANDED: [Role | null, RegExp][] = [
  ['questions', /questions?|demandes? de (?:renseignements?|precisions?)/g],
  ['candidature', /candidatures?|manifestations? d'interet/g],
  [null, /echantillons?|maquettes?|prototypes?|demonstrateurs?/g],
  [
    'remise',
    /offres?|plis?\b|propositions?|memoires?|reponses?|devis|cotations?|pieces\b|le tout\b|dossiers? (?:complets?|de (?:reponse|consultation))|dossier(?= (?:est|doit|sera))/g,
  ],
];
const ends = <T>(list: [T, RegExp][], text: string) =>
  list
    .flatMap(([role, re]) => [...text.matchAll(re)].map((m) => ({ role, at: m.index, end: m.index + m[0].length, said: m[0] })))
    .sort((a, b) => b.end - a.end || a.at - b.at);
export function roleOf(before: string, after: string): Role | null {
  const near = ends(ROLES, before)[0];
  // « Du 3 mai 2027 au 30 avril 2031 » : la seconde date ferme la période, elle n'ouvre rien.
  if (/\bdu \d[^.;]*\bau $/.test(before.slice(-60))) return null;
  if (near && before.length - near.end < 150) {
    if (near.role !== 'remise' || /offres?|plis?\b|propositions?|dossiers?/.test(near.said)) return near.role;
    // « Attendue le » ne dit pas quoi : l'objet cité dans la phrase le dit.
    const thing = [
      ...ends(HANDED, before),
      ...ends(
        ROLES.filter(([r]) => r !== 'remise' && r !== 'questions' && r !== 'candidature'),
        before,
      ),
    ].sort((a, b) => b.end - a.end)[0];
    if (thing) return thing.role;
    // « Le rapport annuel est remis le 31 janvier 2028 », « date limite de validité des certificats » : une autre échéance que celle des offres.
    const clause = before.slice(0, near.at).split(/[.;:]/).at(-1)!,
      rest = before.slice(near.end);
    return /^attendue?s?/.test(near.said) ||
      /^\s?(?:de|du|des|d')\s?[a-z]{3,}/.test(rest) ||
      (near.said !== 'date limite' && /(?:^|\s)(?:le|la|les|l'|une?|des|ce|cette|ces|chaque|tout|toute)\s?[a-z'-]{3,}/.test(clause))
      ? null
      : 'remise';
  }
  return (
    ROLES.flatMap(([role, re]) => {
      const at = after.search(new RegExp(re.source));
      return at < 0 ? [] : [{ role, at }];
    }).sort((a, b) => a.at - b.at)[0]?.role ?? null
  );
}

/** Intitulé d'une ligne de calendrier. L'ordre compte : « réponses aux questions » avant « questions », « choix du prestataire » avant « remise ». */
const LABELS: [Role, RegExp][] = [
  // Ce que le client envoie ou publie ouvre la consultation. Ce n'est pas ce que le candidat remet.
  [
    'jalon',
    /^(?!.*\b(?:limite|butoir|au plus tard)\b)(?:date (?:de |d'))?(?:l'|la )?(?:envoi|diffusion|publication|transmission|mise (?:a disposition|en ligne)|lancement|emission|parution|retrait|reception)\b[^:|]{0,16}\b(?:dossiers?(?: de (?:la )?consultation)?(?= aux | a la disposition|$| par | complet$)|consultation|avis|cahiers?(?: des charges)?|appel(?: d'offres| a (?:propositions|concurrence|projets))?|dce|aapc|dossiers? de consultation|demande)\b/,
  ],
  [
    'intention',
    /intention de (?:repondre|soumissionner|candidater|participer)|confirmation (?:de |d')(?:votre |leur |la |sa )?(?:participation|interet|candidature|intention)/,
  ],
  ['reponses', /(?:reponses?|publication|diffusion|retour)[^:|]{0,30}\bquestions?\b|reponses? (?:de l'acheteur|du client|du pouvoir)/],
  ['questions', /\bquestions?\b|demandes? (?:de (?:renseignements?|precisions?|complements?)|d'informations?)/],
  ['visite', /\bvisites?\b/],
  ['soutenance', /soutenances?|auditions?|presentations? orales?|demonstrations?|entretiens?|\boraux\b/],
  ['notification', /notification|\bchoix\b|\bdecision\b|\battribution\b|selection (?:du|de la|finale)|\bresultats?\b|signature d(?:u|e la) /],
  ['candidature', /\bcandidatures?\b|manifestations? d'interet/],
  [
    'remise',
    /\bdlr[op]?\b|(?:remise|depot|reception|envoi|retour|limite|cloture|reponse|echeance)\b[^:|]{0,40}\b(?:offres?|plis?|propositions?|reponses?|dossiers?|devis|consultation)\b|dates?(?: et heures?)? limites?(?! de (?:validite|paiement|publication|retrait))|(?:offres?|reponses?|propositions?) (?:attendues?|a remettre)/,
  ],
  ['mise_en_service', /mise en (?:service|production|ligne)|generalisation|ouverture (?:du|de la|au|aux) (?:service|public|usagers)/],
  ['demarrage', /demarrage|\bdebut\b|lancement|prise (?:de poste|de fonctions?|d'effet)|kick/],
];
export interface ReadDate {
  role: Role;
  day: string;
  until?: string;
  time?: string;
  /** Intitulé écrit dans le dossier, pour un jalon du projet. */ label?: string;
  optional?: boolean;
  /** Étape que le client mène de son côté : « publication », « ouverture des plis ». */ theirs?: boolean;
}
/** « Le contrat en cours arrive à échéance le 30 juin 2027 » : la date qui commande la reprise du service. */
export const ENDS =
  /\b(?:contrat|marche|infogerance|maintenance|convention|accord-cadre)\b[^.;]{0,80}\b(?:arriv\w+ a (?:echeance|(?:son )?terme)|prend(?:ra)? fin|s'acheve(?:ra)?|se termine(?:ra)?|expire(?:ra)?|echoit)\b/;
const RUNNING = /\b(?:en cours|actuel\w*|sortant\w*|aujourd'hui|en place|existant\w*|en vigueur|dont le contrat)\b/;
/** « A validé le lancement », « a été notifié » : un fait passé, sans effet sur le calendrier à venir. */
const TOLD =
  /(?<!\p{L})(?:a|ont|avons|avait|avaient)\s(?:été\s|déjà\s|ainsi\s)*(?!(?:lieu|pour|besoin|droit|trait|fin|but|cours)\s)\p{L}{2,}(?:é|ée|és|ées|i|is|ie|ies|u|us|ue|ues|t|ts|te|tes)(?!\p{L})[^.;]{0,60}\s(?:le|du|au|en)\s(?:lundi\s|mardi\s|mercredi\s|jeudi\s|vendredi\s|samedi\s|dimanche\s)?$/iu;
/** « Chaque année, avant le 31 janvier » : une cadence, pas une date. */
const EVERY = /\b(?:chaque|tous les|toutes les|annuel\w*|anniversaire)\b/;
/** Ce qui précède une date quand elle ferme une échéance de travail : « au plus tard le », « fixée au », « avant le ». */
const DEADLINE =
  /(?:(?:a|ont|aura|auront) lieu\b[^.;]{0,70}?(?:,? (?:du|le|les|entre le|a partir du))|(?:se deroule\w*|s'effectue\w*|intervien\w*)\b[^.;]{0,50}? (?:du|le|les|entre le)|au plus tard|avant|d'ici|jusqu'au|pour|fixee?s? (?:au|le)|prevue?s? (?:le|au|pour le)|attendue?s? (?:le|pour le)|livree?s? le|achevee?s? (?:le|au)|terminee?s? (?:le|au)|remise? le|echeance (?:du|au|le))(?: (?:le|au|du))?(?: (?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche))?\s*$/;
/** Dates d'une phrase, avec leur rôle. `subject` : la phrase d'avant, quand celle-ci commence par un pronom. */
export function datesIn(
  s: string,
  place: Place | null,
  subject = '',
  /** Titre du chapitre : il parle quand la ligne ne dit que « date limite ». */ chapter = '',
  /** Dates complètes du dossier, pour lire « d'ici vendredi 8 janvier ». */ near: readonly string[] = [],
  /** Date lue juste avant dans le même passage : « les réponses partiront le 19 » lui emprunte son mois. */ last?: string,
): ReadDate[] {
  // « Données au 31 décembre 2025 : Médiathèques | Valeur : 7 » : la date de l'en-tête ne date pas la ligne.
  const heads: [number, number][] = [];
  if (s.includes(' | ')) {
    let from = 0;
    for (const c of s.split(' | ')) {
      const k = c.indexOf(' : ');
      if (k > 0 && k < 70) heads.push([from, from + k]);
      from += c.length + 3;
    }
  }
  const full = findDates(s),
    whole = full.length || !near.length || EVERY.test(normalize(s)) ? full : findDates(s, near),
    found = whole.filter((d) => !heads.some(([a, b]) => d.index >= a && d.index < b)),
    out: ReadDate[] = [];
  if (!found.length && last) {
    const n = normalize(s),
      m = n.match(
        /\ble (?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) )?(\d{1,2})(?:er)?(?=\s*(?:[.;,)]|$|au (?:soir|matin|plus tard)\b))/,
      ),
      role = m ? roleOf(`${n.slice(0, m.index! + m[0].length - m[1]!.length)}`, '') : null;
    if (m && role && PROCEDURE.has(role) && +m[1]! > 0 && +m[1]! < 29) {
      const same = `${last.slice(0, 8)}${m[1]!.padStart(2, '0')}`,
        [y, mo] = [+last.slice(0, 4), +last.slice(5, 7)];
      out.push({ role, day: same >= last ? same : `${mo === 12 ? y + 1 : y}-${String((mo % 12) + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}` });
    }
  }
  if (!found.length) return out;
  const guessed = !full.length;
  // « Soutenances : 17 et 18 février 2027 », « Étape : Remise des offres | Date : 12 février 2027 ».
  const row = s.includes(' | '),
    cells = row
      ? s.split(' | ').map((c) => {
          const k = c.indexOf(' : ');
          return k > 0 && k < 45 ? c.slice(k + 3) : c;
        })
      : [], // « 18 janvier 2027 : date limite de réception des questions » : la date vient en premier, son rôle derrière elle.
    ahead =
      !row && /^\s*(?:(?:le|du|les|au)\s)?(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)?\s*$/i.test(s.slice(0, found[0]!.index))
        ? s
            .slice(
              (found[1] && found[0]!.until === found[1].day ? found[1] : found[0]!).index +
                (found[1] && found[0]!.until === found[1].day ? found[1] : found[0]!).text.length,
            )
            .match(/^\s*[:–—-]\s*(\p{L}.{4,140}?)[.;\s]*$/u)?.[1]
        : undefined,
    head = row
      ? cells.find((c) => !findDates(c).length && /\p{L}{4}/u.test(c))
      : (ahead ?? s.slice(0, found[0]!.index).match(/^\s*([^:]{4,90}?)\s?:/)?.[1]);
  // « Notification » et « choix du titulaire » se suivent sans se confondre.
  // « Début du pilote », « début de l'exploitation courante » : ce qui démarre se lit dans l'intitulé.
  const begun = (t: string): string | undefined => {
    const n = normalize(t);
    return n.length < 70 &&
      /\b(?:pilote|exploitation|generalisation|deploiement|recette|formations?|reprise|maintenance|garantie|tranche|lot|phase|sites?|vague|prise en charge|transition|reversibilite|conception|developpements?|travaux|projet|tma|portail|application|service (?:regulier|courant))\b/.test(
        n,
      )
      ? capitalize(t.trim())
      : undefined;
  };
  const decided = (t: string) =>
    /signature d/.test(t) ? 'Signature du contrat' : /notifi/.test(t) ? 'Notification du marché' : 'Choix du titulaire';
  const label = head && normalize(head),
    bare =
      !!label &&
      /^(?:(?:deux|trois|quatre|cinq|plusieurs|\d) (?:dates?|creneaux|sessions?|seances?)\b|(?:le |la |les )?(?:dates?|heures?|echeances?|limites?|delais?|dates? et heures?)(?: (?:limites?|butoirs?|previsionnelles?|prevues?|au plus tard))?$)/.test(
        label,
      ),
    many = bare && /^(?:deux|trois|quatre|cinq|plusieurs|\d) /.test(label!),
    read = label ? LABELS.find(([, re]) => re.test(bare && chapter ? chapter : label))?.[0] : undefined,
    // « Fin de la généralisation » : l'étape s'achève, elle ne se met pas en service.
    said: Role | undefined =
      label &&
      /^(?:date (?:de |d'))?(?:la )?(?:fin|cloture|achevement|terme) (?:de|du|des|d')/.test(label) &&
      (read === 'mise_en_service' || read === 'demarrage' || !read)
        ? 'jalon'
        : read,
    optional = OPTIONAL.test(normalize(subject + s));
  for (const [i, d] of found.entries()) {
    if (found[i - 1]?.until === d.day) continue;
    const before = normalize(subject + s.slice(0, d.index)),
      after = normalize(s.slice(d.index + d.text.length, d.index + d.text.length + 60)),
      first = i === 0 || (row && !out.length);
    // Une ligne de planning donne un début et une fin : la seconde date ferme la première.
    if (
      row &&
      out.length === 1 &&
      !out[0]!.until &&
      d.day > out[0]!.day &&
      /(?:^|\| )(?:date de )?(?:fin|terme|echeance|jusqu\w*|au)\b[^|]* ?: ?$/.test(before)
    ) {
      out[0]!.until = d.day;
      continue;
    }
    if (ENDS.test(before)) {
      out.push({
        role: 'jalon',
        day: d.day,
        label: place === 'contexte' || RUNNING.test(before) ? 'Fin du contrat en cours' : 'Fin du marché',
        theirs: true,
      });
      continue;
    }
    // « Une réunion d'information est organisée le 11 février » : le client la tient, on peut y venir.
    const meeting =
      !said &&
      s
        .slice(0, d.index)
        .match(
          /\b(?:réunions?|séances?|sessions?|webinaires?|ateliers?)\s(?:d['’]information|d['’]échanges?|publique|de présentation|de questions)|\bwebinaires?\b/i,
        )?.[0];
    if (meeting && place !== 'travail') {
      out.push({
        role: 'jalon',
        day: d.day,
        until: d.until,
        time: d.time,
        label: `${meeting.charAt(0).toUpperCase()}${meeting.slice(1)}${optional ? ' (facultative)' : ''}`,
        theirs: true,
      });
      continue;
    }
    // « Le conseil a validé le lancement du projet le 3 novembre 2026 » raconte ; seule une échéance de la réponse se lit au passé composé.
    if (!said && TOLD.test(s.slice(0, d.index))) continue;
    const role =
      (first || (many && said) ? said : undefined) ??
      (label && first && row ? 'jalon' : roleOf(`${before} `, after)) ??
      ((place === 'travail' && DEADLINE.test(before)) ||
      (place !== 'procedure' && place !== 'contexte' && /^,? ?(?:au plus tard|dernier delai|au maximum)\b/.test(after))
        ? 'jalon'
        : label && first && s.trim().length < 140 && place !== 'contexte'
          ? 'jalon'
          : null);
    // « Tri des CV du 25 au 27 janvier » : une étape de la sélection, dite sans verbe.
    if (!role && !row && place === 'procedure' && i === 0) {
      const step = s
        .slice(0, d.index)
        .replace(/\s*(?:,\s*)?(?:du|le|les|au|à partir du|entre le|dès le|:)\s*(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s*)?$/i, '')
        .trim();
      if (
        step.length > 3 &&
        step.length < 50 &&
        /^\p{Lu}/u.test(step) &&
        !/[,;:]/.test(step) &&
        !voiceOf(normalize(step), [], step) &&
        !/\b(?:article|decret|loi|arrete|version|code)\b/.test(normalize(step))
      ) {
        out.push({ role: 'jalon', day: d.day, until: d.until, time: d.time, label: step, theirs: true });
        continue;
      }
    }
    // Une année déduite ne sert qu'aux échéances de la consultation, toutes proches les unes des autres.
    if (
      !role ||
      (guessed && !PROCEDURE.has(role) && !(role === 'demarrage' && /^(?:date de )?(?:demarrage|debut|prise de poste|arrivee)\b/.test(normalize(s))))
    )
      continue;
    out.push({
      role,
      day: d.day,
      until: d.until,
      time: d.time,
      ...(role === 'jalon' && place === 'procedure' ? { theirs: true } : {}),
      ...(role === 'jalon' && head
        ? { label: head.trim() }
        : role === 'notification'
          ? { label: decided(label && said === role ? label : before.slice(-70)) }
          : (role === 'demarrage' || role === 'mise_en_service') && head && said === role && begun(head)
            ? { label: begun(head) }
            : role === 'soutenance' && /\bentretiens?\b/.test(normalize(s))
              ? { label: 'Entretiens' }
              : {}),
      ...(optional && role === 'visite' ? { optional } : {}),
    });
  }
  return out;
}
