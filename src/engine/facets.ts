/**
 * Ce qu'une exigence demande, part par part. Un passage proche par le sens ne la couvre que s'il traite chacune de ces parts :
 * un comité mensuel ne répond qu'à moitié à « un comité mensuel et un comité hebdomadaire ». Calcul pur, sans modèle d'IA.
 */
import { durations } from './analysis/values.ts';
import { normalize, stem, stems } from './text.ts';

/** Mots qui en remplacent un autre d'un rédacteur à l'autre. Plus étroit que le thésaurus de recherche : il ne suffit pas de parler du même sujet. */
const SAME = `rapport*, bilan* d'activite, bilan* mensuel*, bilan* annuel*, reporting
compte* rendu*, proces-verbal, proces-verbaux
tableau* de bord, indicateur*, statistique*, kpi
export*, extraction*, extraire, telecharg*
formation*, former, formes, formees, e-learning, classe* virtuelle*
support* de formation, guide*, manuel*, mode* d'emploi, tutoriel*, supports
sauvegard*, backup*
restaur*, remise en etat
conserv*, garde*, retention*, archiv*
diffus*, envoy*, envoi*, transm*, publi*
import*, alimentation*, chargement*
calcul*, mesur*, comptag*, evalu*, enquete*, sondage*
demontr*, demonstr*
tradui*, traduct*
redui*, reduct*, diminu*
inscri*
corrig*, correct*, resol*
suppr*, effac*, destruct*, detrui*
valid*, approuv*, approbation*
modif*, mise* a jour, mettre a jour, actualis*
achat*, acheter, acquisition*, acquerir
comite*, copil, coproj, instance*, reunion*
interlocuteur*, referent, referents, responsable* de compte, responsable* de service, responsable* operationnel*, point* de contact, chef* de projet, directeur* de mission, directeur* de projet
incident*, panne*, anomalie*, dysfonctionn*, defaillance*, bug*
hors connexion, sans connexion, hors ligne, sans reseau, zone* blanche*, hors reseau, deconnecte*, sans couverture
mobile*, smartphone*, tablette*, telephone* portable*, android, ios
alert*, notif*, prevenir, prevenu*, avert*
courriel*, email*, e-mail*, mail*, messagerie*
planning*, planifi*, calendrier*, agenda*
authentifi*, sso, connexion unique, mot* de passe, saml, openid, federation d'identite*
double facteur, second facteur, deux facteurs, mfa, double authentification, authentification forte
annuaire*, entra, active directory, ldap, azure ad
tracab*, trace*, journal*, journaux, piste d'audit, historique des actions, historis*, horodat*
tests de charge, test de charge, montee* en charge, tenue en charge, performance*, temps de reponse
test*, essai*, verif*, controle*, audit*, revue*, revoir, revu, revus, exercice*
disponib*
documentation*, dossier* d'exploitation, dossier* technique*, guide* d'exploitation
maintenance, maintien en condition*, mco, tma
supervis*, monitoring, surveill*, metrolog*
heberg*, cloud, datacenter*, centre* de donnees
migr*, bascul*
reprise des donnees, reprise de donnees, reprendre les donnees, reprise* de l'historique, donnees historiques, transfert des donnees
reversib*, fin de contrat, fin de marche, repreneur*, sortie de contrat
transfert* de competence*, transfert* de connaissance*, passation, montee en competence*
prise en charge, transition
intrusion*, pentest*
accessib*, rgaa, wcag
astreinte*, hors heures ouvrees, heures non ouvrees, dehors des heures ouvrees, nuit, nuits, week-end*, weekend*, jours feries
centre* de services, centre* d'assistance, service desk, hotline, helpdesk, assistance telephonique, assistance aux utilisateurs
accompagn*, assistance, conduite du changement
demande*, ticket*, requete*
donnees de test, jeux de donnees, jeu de donnees, jeux d'essai, jeux de test, jeu d'essai
rgpd, donnees personnelles, donnees a caractere personnel, protection des donnees, vie privee
anonymis*, pseudonymis*
signature*, signer, parapheur*
paiement*, payer, paye*, prelevement*, carte bancaire
interfac*, connecteur*, interconnexion*, integration*, api, echange*, webservice*, raccord*, flux
cartograph*, carte, cartes, geolocalis*, gps
stock*, inventaire*
absence*, conge*
recherch*, cherch*
continuite, reprise d'activite, plan* de reprise, pra, pca, secours
mise* en production, mise* en service, ouverture, deploi*, deploy*, installation*, installer, generalis*
maquette*, prototype*
piece*, justificatif*, attestation*
union europeenne, ue, europe
risque*, ebios`
  .split('\n')
  .map(
    (l) =>
      new RegExp(
        `(?<![a-z0-9])(?:${l
          .split(/,\s*/)
          .map((t) => t.replace(/[.+?^${}()|[\]\\/]/g, '\\$&').replace(/\*/g, '[a-z]*'))
          .join('|')})(?![a-z0-9])`,
        'g',
      ),
  );

/** Mots qui ne demandent rien par eux-mêmes : verbes d'appui, personnes, unités de temps. */
const GENERIC = new Set(
  stems(`titulaire prestataire client candidat soumissionnaire société entreprise acheteur organisme fournisseurs solution service services projet projets marché contrat prestation prestations besoin besoins cadre ensemble niveau niveaux mise mettre place disposition œuvre
 assurer assure fournir fournit permettre permet maintenir disposer proposer organiser organisation désigner réaliser effectuer conduire faire fait partie comprendre inclure compris prévoir gérer gestion remettre remis livrer livré livraison produire établir rédiger rédigé présenter respecter appliquer afficher consulter guider traiter traitement gérer suivre suivi rester fonctionner accueillir utiliser utilisable exploiter exploitable définir décrire indiquer appuyer passer tenir porter donner doter intégrer concevoir créer élaborer construire développer préparer constituer situer situé situés justifier justifiant dérouler déroule suivent suivant suivante présence période démarrage
 utilisateur utilisateurs agent agents technicien techniciens personne personnes collaborateur collaborateurs salarié salariés équipe équipes usager usagers responsable responsables ingénieur ingénieurs consultant profil métier métiers interne internes maître maîtrise ouvrage
 jour jours heure heures semaine mois année années trimestre semestre minute délai délais nuit moins plus après avant dès lors pendant dernier derniers dernières premier premiers chaque chacun afin fin cours temps réel
 nouveau nouvelle complet complète détaillé détaillée adapté propre unique principal total général générale fonctionnel fonctionnelle fonctionnelles technique techniques meilleur meilleurs conforme conformément nécessaire existant existante actuel actuelle majeur majeurs mineur mineurs mineures obligatoire obligatoires données donnée information informations référentiel amélioration activité activités distance site sur lien format fichier fichiers part prendre pris prise charge
 an ans fois quotidien quotidienne hebdomadaire mensuel mensuelle trimestriel trimestrielle semestriel semestrielle annuel annuelle dix onze douze quinze vingt trente quarante cinquante soixante cent quatre cinq six sept huit neuf trois`),
);
/** Contenants : « dossier », « plan », « application » ne disent rien sans ce qu'ils portent. */
const WEAK = new Set(
  stems(
    'dossier document documents plan procédure application applications logiciel outil outils plateforme système systèmes module fonction fonctions analyse liste modèle clause engagement engagements dispositif démarche politique charte note fiche',
  ),
);
const FORMATS: [RegExp, string][] = [
  [/(?<![a-z])pdf(?![a-z])/, 'PDF'],
  [/(?<![a-z])(?:tableurs?|excel|xlsx?|csv|ods)(?![a-z])/, 'tableur'],
  [/(?<![a-z])(?:word|docx?|odt)(?![a-z])/, 'Word'],
  [/(?<![a-z])xml(?![a-z])/, 'XML'],
  [/(?<![a-z])json(?![a-z])/, 'JSON'],
];
const RHYTHM: [RegExp, string, number][] = [
  [/(?<![a-z])(?:quotidien\w*|journalier\w*|(?:chaque|par|tous les) (?:jours?|nuits?)|toutes les nuits|nocturnes?)(?![a-z])/, 'chaque jour', 365],
  [/(?<![a-z])(?:hebdo\w*|(?:chaque|par|une fois par) semaine|toutes les semaines)(?![a-z])/, 'chaque semaine', 52],
  [/(?<![a-z])(?:mensuel\w*|(?:chaque|par|tous les) mois)(?![a-z])/, 'chaque mois', 12],
  [/(?<![a-z])(?:trimestriel\w*|(?:chaque|par|tous les) trimestres?|quatre fois par an)(?![a-z])/, 'chaque trimestre', 4],
  [/(?<![a-z])(?:semestriel\w*|(?:chaque|par|tous les) semestres?|deux fois par an)(?![a-z])/, 'chaque semestre', 2],
  [/(?<![a-z])(?:annuel\w*|(?:chaque|par) an(?:nee)?|une fois (?:par|l') ?an(?:nee)?|tous les ans)(?![a-z])/, 'chaque année', 1],
];
/** Le rythme d'une réunion ou d'un contrôle se demande ; celui d'un montant ou d'un taux sert à le calculer. */
const MEASURE =
  /(?<![a-z])(?:montants?|redevances?|factur\w*|penalites?|taux|disponibilites?|couts?|prix|volumes?|budgets?|plafonds?|forfaits?|loyers?|consommations?|chiffre d'affaires)(?![a-z])[^,;.]{0,30}$/;

interface Term {
  label: string;
  same: RegExp | null;
  stem: string;
  weak: boolean;
  /** Nom propre ou sigle : rien ne le remplace. */ named?: true;
  /** Verbe qui ouvre la demande : l'objet compte d'abord. */ act?: true;
  /** Début du mot, pour un verbe d'action : « numériser » se retrouve dans « numérisation ». */ root?: RegExp;
}
interface Part {
  label: string;
  terms: Term[];
  rhythm: (typeof RHYTHM)[number] | null;
}
export interface Facets {
  parts: Part[];
  /** Mots porteurs communs à toutes les parts. */ common: Term[];
  formats: string[];
  /** Délai ou durée, dans les mots du dossier. */ time: string | null;
}
export interface Said {
  norm: string;
  stems: Set<string>;
}
const test = (re: RegExp, s: string) => {
  re.lastIndex = 0;
  return re.test(s);
};
/** Complément de temps : « dans les six mois qui suivent le démarrage », « cinq jours ouvrés avant chaque comité ». Il fixe un délai, pas un contenu. */
const COUNT = String.raw`(?:\d+|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|quinze|vingt|trente|quarante|soixante|quatre-vingt-dix)`,
  SPAN = String.raw`${COUNT}(?:\s*\(\d+\))?\s+(?:minutes?|heures?|jours?|semaines?|mois|ans|années?)(?:\s+(?:ouvrée?s?|calendaires?))?`;
const TIME = new RegExp(
  String.raw`(?:\s(?:dans|sous|pendant|avant|après|dès|en moins de|en|au plus tard|à compter de)(?:\s+(?:les?|un\s+délai\s+(?:maximal\s+)?de|une\s+durée\s+de))?)?\s+${SPAN}(?:\s+(?:qui\s+suivent|suivant|après|avant|à\s+compter\s+de|à\s+partir\s+de|au\s+plus)(?:\s+[^,;.]{0,60})?)?`,
  'iu',
);
/** Infinitif qui ouvre une demande. « Cahier », « courrier » ou « registre » n'en sont pas. */
const NOUN =
  /^(?:cahier|courrier|fichier|calendrier|dossier|metier|papier|chantier|atelier|premier|dernier|entier|particulier|centre|cadre|registre|lettre|offre|chiffre|titre|nombre|filtre|semestre|trimestre|ordre|membre|parametre|perimetre|document|loisir|avenir|danger|infrastructure|procedure|architecture|mesure|structure|facture|ouverture|fourniture|signature|lecture|culture|voiture|heure|demeure)s?$/;
const infinitive = (norm: string) => {
  const w = norm.match(/^(?:(?:les?|la|l'|en|y|se|s')\s*)?([a-z]{3,}(?:er|ir|re))(?![a-z])/)?.[1];
  return w && !NOUN.test(w) ? w : undefined;
};
/** « l'annuaire de la Régie » : l'acheteur qui se nomme lui-même n'est pas une demande. */
const BUYER =
  /^(?:regie|syndicat|ville|mairie|commune|metropole|agglomeration|communaute|departement|region|ministere|office|agence|groupe|societe|banque|mutuelle|cooperative|hopital|hopitaux|universite|chambre|federation|etablissement|entreprise|client)$/;
function termsOf(source: string, opens: boolean, buyer: Set<string>): Term[] {
  const segment = normalize(source),
    same = segment.length === source.length,
    said = (at: number, n: number) => (same ? source : segment).slice(at, at + n),
    named = (at: number, n: number) => same && (at > 0 || !opens) && /\p{Lu}/u.test(source.slice(at, at + n));
  // Les expressions de plusieurs mots d'abord : « compte rendu » ne se lit pas « compte », puis « rendu ».
  let rest = RHYTHM.reduce((s, [re]) => s.replace(new RegExp(re.source, 'g'), (m) => ' '.repeat(m.length)), segment);
  const out: (Term & { at: number })[] = [],
    verb = infinitive(segment);
  const add = (t: Term & { at: number }) => {
    if (t.named || !out.some((x) => (x.same && x.same === t.same) || (x.stem && x.stem === t.stem))) out.push(t);
  };
  for (const re of SAME)
    for (const m of segment.matchAll(re))
      if (m[0].includes(' ') && rest.slice(m.index, m.index + m[0].length) === m[0]) {
        add({
          label: said(m.index, m[0].length),
          same: re,
          stem: '',
          weak: false,
          at: m.index,
          ...(named(m.index, m[0].length) ? { named: true as const } : {}),
        });
        rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
      }
  for (const m of rest.matchAll(/[a-z][a-z0-9-]{2,}/g)) {
    const s = stem(m[0]),
      group = SAME.find((re) => test(re, m[0])) ?? null,
      proper = named(m.index, m[0].length);
    if (
      !stems(m[0]).length ||
      buyer.has(s) ||
      (proper && BUYER.test(m[0])) ||
      (GENERIC.has(s) && !group && !proper) ||
      /^garanti(?:r|s|t|ssent)?$/.test(m[0])
    )
      continue;
    add({
      label: said(m.index, m[0].length),
      same: group,
      stem: s,
      weak: WEAK.has(s) && !group && !proper,
      at: m.index,
      ...(proper ? { named: true as const } : {}),
      ...(m[0] === verb ? { act: true as const, ...(group ? {} : { root: new RegExp(`(?<![a-z])${m[0].replace(/(?:er|ir|re)$/, '')}`) }) } : {}),
    });
  }
  return out.sort((a, b) => a.at - b.at).map(({ at: _, ...t }) => t);
}
/** Le texte d'origine d'un segment, sans son verbe d'appui ni sa ponctuation. */
function nameOf(s: string): string {
  const after = s.match(/^[^:]{2,60}\s:\s(.{8,})$/u)?.[1] ?? s,
    t = after.replace(/^(?:prendre en charge|mettre (?:à disposition|en place|en œuvre))\s+/iu, ''),
    verb = t.match(/^(\p{L}+(?:er|ir|re))\s+/iu),
    bare = (verb && GENERIC.has(stem(normalize(verb[1]!))) ? t.slice(verb[0].length) : t)
      .replace(/^(?:(?!au (?:moins|plus) )(?:les?|la|une?|des?|du|aux?|par|en|à|sur|avec)\s+|l['’]|d['’])*/iu, '')
      .replace(/\s*(?:…|[.:,;]+)\s*$/u, '')
      .replace(/(?:\s+(?:de|des|du|et|à|au|aux|en|la|les?|pour|par|sur|avec|dont|qui|que))+$/iu, '')
      .trim();
  return /^\p{Lu}\p{Ll}/u.test(bare) ? bare[0]!.toLowerCase() + bare.slice(1) : bare;
}
/** Découpe un intitulé d'exigence en parts : ce qui est coordonné, les formats, le rythme, le délai. `buyer` : le nom du client, qui n'est pas une demande. */
export function facetsOf(title: string, buyer = ''): Facets {
  const names = new Set(stems(buyer));
  const time = title.match(TIME)?.[0].match(new RegExp(SPAN, 'iu'))?.[0] ?? null,
    body = title.replace(TIME, ' '),
    norm = normalize(body),
    formats = FORMATS.filter(([re]) => re.test(norm)).map(([, l]) => l);
  // « Hébergeur : certifié » : ce qui suit les deux-points est la demande, ce qui précède dit de quoi l'on parle.
  const bare = body
      .replace(/\(([^)]*)\)/g, ' $1 ')
      .replace(
        /\s*(?:au|aux|en|sous)\s+formats?\s+(?:PDF|tableur|Excel|CSV|Word|XML|JSON|XLSX|DOCX)(?![\p{L}-])(?:\s*(?:,|et|ou)\s+(?:PDF|tableur|Excel|CSV|Word|XML|JSON|XLSX|DOCX))*/giu,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim(),
    pieces = bare
      .split(/(?<!\bentre\s[^,;]{0,60})\s+et\s+(?!\/)|\s+ainsi que\s+|\s*;\s*|,\s+(?=(?:les?|la|l['’]|une?|des?|\p{L}+er)\s)/iu)
      .map((s) => s.trim())
      .filter(Boolean);
  const raw = pieces
    .map((p, i) => {
      const n = normalize(p);
      return {
        label: nameOf(p),
        terms: termsOf(p, i === 0, names).filter((t) => !formats.includes(t.label)),
        rhythm:
          RHYTHM.find(([re]) => {
            const m = n.match(re);
            return m && !MEASURE.test(n.slice(0, m.index));
          }) ?? null,
      };
    })
    .filter((p) => p.terms.length || p.rhythm);
  // Un mot commun à toutes les parts ne les départage pas : « plan d'assurance qualité et plan d'assurance sécurité ». Il reste exigé une fois pour toutes.
  const first = (t: Term) => stem(normalize(t.label).split(/[^a-z]/)[0]!),
    alike = (t: Term, p: Part) => p.terms.some((x) => (t.same && x.same === t.same) || first(x) === first(t)),
    common = raw.length > 1 ? raw[0]!.terms.filter((t) => !t.weak && raw.every((q) => alike(t, q))) : [];
  const parts =
    raw.length > 1
      ? raw.map((p) => {
          const own = p.terms.filter((t) => !raw.every((q) => alike(t, q)));
          return own.length || p.rhythm ? { ...p, terms: own } : p;
        })
      : raw;
  return { parts, common, formats, time };
}
/** « téléphone » et « téléphonique », « archives » et « archivage » : la racine courante laisse des finales. */
const base = (s: string) => (s.length > 6 ? s.replace(/(?:iqu|ag|ion|iv)$/, '') : s);
const literal = (t: Term, p: Said) =>
  (!!t.named && p.norm.includes(normalize(t.label))) ||
  (!!t.root && t.root.test(p.norm)) ||
  (!!t.stem && (p.stems.has(t.stem) || [...p.stems].some((s) => base(s) === base(t.stem))));
const hit = (t: Term, p: Said) => (t.named && t.stem ? literal(t, p) : (!!t.same && test(t.same, p.norm)) || literal(t, p));
export interface Reading {
  /** Au moins une part est traitée. */ touched: boolean;
  missing: string[];
  /** Part de ce qui est demandé et se lit dans le passage, de 0 à 1. */ share: number;
  /** Mots de la demande retrouvés. */ found: number;
}
/** Confronte un passage aux parts d'une exigence, et nomme celles dont il ne dit rien. */
export function readAgainst(f: Facets, proof: Said): Reading {
  // Ligne d'un tableau d'engagements : « Engagement : Garantie | Valeur : 3 mois après la recette » parle de garantie, pas de recette.
  const row = proof.norm.match(/^engagement : ([^|]+)\|/),
    p = row ? { norm: row[1]!, stems: new Set(stems(row[1]!)) } : proof,
    given = RHYTHM.filter(([re]) => re.test(proof.norm)),
    several = new Set(f.parts.filter((x) => x.rhythm).map((x) => x.rhythm![1])).size > 1;
  // Une demande trop générale (« respecter les règles du projet ») ne se vérifie pas mot à mot : la proximité seule en juge.
  if (!f.common.length && !f.parts.some((x) => x.terms.some((t) => !t.weak))) return { touched: true, missing: [], share: 0.5, found: 0 };
  const missing: string[] = [];
  let found = f.common.filter((t) => hit(t, p)).length,
    solid = found,
    wanted = f.common.length,
    led = found > 0,
    done = 0,
    own = 0;
  for (const x of f.parts) {
    const strong = x.terms.filter((t) => !t.weak),
      terms = strong.length ? strong : x.terms,
      ok = terms.filter((t) => hit(t, p)),
      lead = terms.find((t) => !t.act || t.same) ?? terms[0],
      head = !lead || ok.includes(lead),
      idle = terms.length > 1 && terms.some((t) => t.act && !ok.includes(t)),
      lost = terms.filter((t) => t.named && !ok.includes(t));
    // Un seul rythme demandé : plus souvent convient. Plusieurs : chacun doit se lire.
    const paced = !x.rhythm || given.some(([, l, n]) => l === x.rhythm![1] || (!several && n > x.rhythm![2])),
      size = terms.length + (x.rhythm ? 1 : 0),
      got = ok.length + (x.rhythm && paced ? 1 : 0);
    const full =
      paced && !idle && !lost.length && got * 2 >= size && (head || !!(x.rhythm && several) || (ok.length > 1 && ok.length * 3 >= terms.length * 2));
    found += x.terms.filter((t) => hit(t, p)).length;
    wanted += terms.length;
    if (strong.length) solid += ok.length;
    own += got;
    if (head && ok.length && strong.length) led = true;
    if (full) done++;
    else
      missing.push(
        !ok.length || !head
          ? x.label
          : !paced
            ? x.rhythm![1]
            : lost.length > 1
              ? x.label
              : (lost.length ? lost : terms.filter((t) => !ok.includes(t)))
                  .slice(0, 3)
                  .map((t) => (t.act ? t.label.toLowerCase() : t.label))
                  .join(', '),
      );
  }
  // Sans son objet, ni la moitié de ses mots, le passage parle d'autre chose. Sans le mot commun à toutes les parts non plus.
  const touched = solid > 0 && !(f.common.length && !(own && f.common.some((t) => hit(t, p)))) && (led || solid * 3 >= wanted);
  const lacking = f.formats.filter((l) => !FORMATS.find(([, k]) => k === l)![0].test(proof.norm));
  missing.push(...lacking);
  if (f.time && !durations(proof.norm).length && !/(?<![a-z])(?:mois|ans)(?![a-z])/.test(proof.norm)) missing.push(f.time);
  const total = f.parts.length + f.formats.length;
  return { touched, missing, share: total ? (done + f.formats.length - lacking.length) / total : 1, found };
}
