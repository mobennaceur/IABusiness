/**
 * Voix d'une phrase de cahier des charges : qui agit, à quel temps, et si cela engage le candidat.
 * En français administratif, le présent de l'indicatif vaut obligation : « Les jeux de sauvegarde sont conservés 35 jours ». Le même présent
 * décrit aussi l'existant : « Le groupe emploie 1 480 salariés ». La différence tient au sujet, au verbe et au chapitre, pas au seul mot « doit ».
 * Tout se lit sur un texte normalisé (minuscules sans accents). Une forme inconnue ne donne rien plutôt qu'une supposition.
 */
import { normalize } from '../text.ts';

export type Tense = 'devoir' | 'pouvoir' | 'futur' | 'present' | 'passif' | 'etat' | 'passe' | 'conditionnel';
export type Subject = 'prestataire' | 'client' | 'procedure' | 'document' | 'chose';
export interface Voice {
  subject: Subject;
  tense: Tense;
  verb: string;
  /** Groupe sujet, sans le complément qui ouvre la phrase. */ who: string;
}

/* ---------- Verbes ---------- */
/** Verbes du premier groupe employés dans les dossiers. Leurs formes au présent se déduisent du radical. */
const FIRST =
  `abaisser aborder abriter absorber acceder accelerer accentuer accepter accompagner accorder accuser acheminer acheter achever acquitter activer actualiser adapter additionner administrer adopter adresser affecter afficher affiner affirmer agencer aggraver agreger aider ajouter ajuster alerter aligner alimenter alleger allonger allouer amener amorcer amplifier analyser ancrer animer annoncer annuler anticiper appairer appareiller appeler appliquer apporter approcher approuver appuyer arbitrer archiver arguer arreter arriver articuler assembler assister associer assumer assurer attacher atteler attenuer attester attirer attribuer auditer auditionner augmenter authentifier autofinancer automatiser autoriser avaliser avancer aviser avoisiner axer baisser balayer baliser banaliser basculer baser beneficier bloquer bonifier borner boucler bouger brancher cadencer cadrer calculer caler calibrer canaliser capitaliser capter caracteriser cartographier cataloguer ceder centraliser centrer certifier cesser chainer changer charger chercher chiffrer chronometrer cibler circuler citer clarifier classer classifier cloisonner cloner cloturer coder coexister cogerer collaborer collationner collecter coller combiner combler commander commanditer commencer commenter commercialiser communiquer compacter comparer compenser compiler completer comporter comptabiliser compter concentrer concerner concerter concretiser condenser conditionner confier configurer confirmer conforter confronter connecter consacrer conseiller conserver consigner consister consolider consommer constater constituer consulter contacter contextualiser continuer contourner contracter contraster contrebalancer contribuer controler converger convoquer coopter coordonner copier correler corriger coter cotiser couper coupler couter creer croiser culminer cumuler dater debarquer debloquer deborder debrancher debuter decaler deceler decentraliser decharger dechiffrer decider declarer declencher decliner decloisonner decommissionner decomposer deconnecter decorreler decouper decrypter dedier dedouaner dedoubler degager deleguer delivrer demander demanteler demarquer demarrer demater dematerialiser demenager demontrer demultiplier denombrer denommer denoncer depanner depasser depister deplacer deployer deposer depouiller deriver deroger derouler desactiver desengager designer desinstaller dessiner detacher detailler detecter determiner devancer developper devier diagnostiquer dialoguer dicter differer diffuser digitaliser diligenter dimensionner diminuer diriger dispenser disposer dissocier distinguer distribuer diviser documenter donner doter doubler dupliquer durer echanger echapper echelonner eclairer economiser ecouler ecraser editer effacer effectuer egaler egrener elaborer eliminer emaner emarger emballer embarquer embaucher emmagasiner empecher empiler employer emporter emprunter encadrer encaisser encapsuler encastrer enchainer enclencher encoder encourager endosser energiser engager englober engranger enlever enoncer enregistrer enseigner ensemencer entamer entourer entrainer entraver entreposer entrer enumerer envisager envoyer epargner epauler epingler eprouver equilibrer equiper eroder escalader escompter espacer esperer essaimer essayer estampiller estimer etaler etalonner etayer etiqueter evacuer evaluer evincer eviter evoluer evoquer exacerber examiner exceder excuser executer exercer exiger exister exonerer expedier experimenter expirer expliquer exploiter explorer exporter exposer exprimer exproprier extrapoler fabriquer faciliter facturer falsifier favoriser federer fermer fiabiliser figer figurer filtrer finaliser financer fixer focaliser fonctionner forcer formaliser former formuler fractionner franchiser freiner fructifier fusionner gager garder generaliser generer geolocaliser gerer gouverner grouper guider habiliter habiter harmoniser heberger hierarchiser historiser homologuer honorer horodater hospitaliser hydrater idealiser identifier ignorer illustrer imaginer immobiliser immuniser impacter implanter implementer impliquer importer imposer imprimer improviser imputer inciter incomber incorporer inculquer indemniser indexer indiquer individualiser industrialiser infecter inferer infliger influencer influer informer inhiber initier injecter innover insister inspecter inspirer installer instancier instituer integrer intercaler intercepter interesser interfacer interpeller interpreter interroger intituler invalider inventorier inverser inviter invoquer irriguer isoler iterer jalonner jauger jeter jouer journaliser juger jumeler justifier labelliser laisser lancer lever liberer licencier limiter liquider lister livrer localiser loger longer louer mailler maitriser majorer manager mandater manifester manipuler manoeuvrer manquer manufacturer marquer masquer matcher materialiser maximiser memoriser menacer menager mener mentionner meriter mesurer migrer minimiser mitiger mobiliser modeliser moderer moderniser modifier moduler monitorer monnayer monopoliser monter montrer motiver multiplier muter mutualiser naviguer necessiter negliger negocier nettoyer neutraliser niveler nommer normaliser notariser noter notifier nuancer numeriser numeroter objecter objectiver obliger observer obtemperer occasionner occuper octroyer oeuvrer officialiser operer opposer opter optimiser orchestrer ordonnancer ordonner organiser orienter osciller oublier outiller pallier panacher parachever parafer paralleliser parametrer parler parrainer partager participer particulariser passer patcher payer penaliser penser perdurer perenniser peser phaser piloter pister placer plafonner planifier plier pointer ponctuer ponderer porter poser positionner posseder poster postuler pousser pratiquer preceder precipiter preciser preconfigurer preconiser predeterminer preempter prefacturer preferer prefixer prelever preparer presenter preserver presider presumer prioriser privatiser privilegier proceder processer proclamer procurer professionnaliser profiter programmer progresser prohiber projeter prolonger prononcer propager proportionner proposer proroger prospecter proteger prouver provisionner provoquer publier puiser purger quadriller qualifier quantifier questionner raccompagner raccorder racheter raconter rallier ramasser ramener ranger rapatrier rappeler rapporter rapprocher rassembler rationaliser rattacher rattraper rayer realigner realiser reamenager reapprovisionner reassurer rebasculer rebuter recapituler receler recenser receptionner recharger rechercher reclamer reclasser recoller recolter recommander recommencer recompenser reconcilier reconfigurer reconstituer recouper recreer recruter rectifier recuperer recycler redemarrer redeployer rediger redimensionner rediriger redistribuer redonner redresser reediter reemployer reengager reequilibrer reevaluer reexaminer refacturer referencer refleter reformer reformuler refuser refuter regarder regenerer reglementer regler regrouper regulariser reguler rehausser reindexer reinitialiser reinstaller reintegrer reinterroger reinventer reiterer rejeter rejouer relancer relater relayer relever relier relocaliser remanier rembourser remedier remercier remonter remplacer remunerer renforcer renommer renoncer renouveler renover renseigner rentabiliser rentrer renvoyer reparametrer reparer repasser repatrier repercuter reperer repertorier repeter replacer repliquer reporter repositionner repousser representer reprogrammer reprographier requalifier requeter reserver resider resilier resister respecter responsabiliser resserrer ressourcer restaurer rester restituer restructurer resulter resumer retenter reticuler retirer retoucher retourner retracer retraiter retribuer retrouver reunifier reutiliser revaloriser reverser reviser revisiter revoquer roder rouler router rythmer sanctionner saturer sauvegarder sceller scinder scolariser seconder sectoriser securiser segmenter selectionner sembler semer sensibiliser separer sequencer sequestrer serialiser seriner serrer sieger signaler signaliser signer signifier simuler situer soigner solder solidariser solliciter sonder souhaiter soulager soulever souligner soumissionner sous-traiter spatialiser specialiser specifier stabiliser stagner standardiser stationner statuer stimuler stipuler stocker structurer subdiviser subordonner substituer subventionner succeder suggerer superposer superviser suppleer supporter supposer supprimer surcharger surclasser surfacturer surmonter surveiller susciter symboliser synchroniser systematiser taguer tailler tarder tarifer taxer telecharger teleoperer telephoner teletravailler temoigner temporiser tenter terminer tester tirer titrer tolerer tomber totaliser tourner tracer traiter trancher transborder transferer transfigurer transformer transiter transitionner transmuer transpirer transporter transposer travailler traverser trier tripler tronquer trouver tutorer typer unifier uniformiser urbaniser usiner utiliser valider valoriser varier vectoriser vehiculer veiller ventiler verbaliser verifier verrouiller verser versionner viabiliser vider virer viser visionner visiter visser visualiser vivifier voter vouer voyager vulgariser`.split(
    ' ',
  );
/** Présent, troisième personne, des verbes qui ne suivent pas ce modèle. */
const OTHER =
  `prend prennent reprend reprennent comprend comprennent apprend entreprend met mettent remet remettent transmet transmettent permet permettent soumet soumettent admet admettent promet commet emet emettent fait font satisfait satisfont refait defait suit suivent poursuit poursuivent tient tiennent maintient maintiennent contient contiennent obtient obtiennent detient detiennent soutient soutiennent entretient vient viennent intervient interviennent convient conviennent devient deviennent parvient provient previent survient revient reviennent produit produisent reproduit conduit conduisent construit construisent reconstruit traduit traduisent reduit reduisent introduit introduisent deduit fournit fournissent definit definissent etablit etablissent garantit garantissent finit finissent reunit reunissent remplit remplissent avertit avertissent saisit saisissent choisit choisissent subit subissent aboutit aboutissent agit agissent elargit enrichit approfondit investit investissent unit fixe convertit convertissent restreint adjoint joint joignent rejoint rejoignent recoit recoivent percoit percoivent concoit concoivent apercoit doit voit voient prevoit prevoient revoit pourvoit decrit decrivent inscrit inscrivent souscrit souscrivent relit relisent prescrit prescrivent transcrit ecrit ecrivent lit lisent elit dit disent interdit interdisent contredit rend rendent repond repondent correspond correspondent attend attendent entend entendent etend etendent vend vendent depend dependent pretend tend tendent defend defendent confond repand ouvre ouvrent couvre couvrent recouvre decouvre offre offrent souffre sert servent dessert desservent part partent repart repartit sort sortent court courent recourt recourent concourt parcourt va vont sait savent vaut valent equivaut prevaut requiert requierent acquiert acquierent resout resolvent dissout exclut excluent inclut incluent conclut concluent s'acheve achevent achete achetent appelle appellent rappelle rappellent renouvelle renouvellent projette rejette rejettent jette etiquette cree creent supplee agree agreent emploie emploient deploie deploient envoie envoient renvoie paie paient essaie nettoie appuie appuient lance lancent plait nait connait connaissent reconnait parait apparait apparaissent disparait figure accomplit accomplissent amortit assortit assouplit franchit franchissent munit nourrit raccourcit ralentit regit regissent retablit retablissent reussit surgit accueille accueillent recueille recueillent suffit suffisent subvient preserve instruit instruisent interagit interagissent reconduit reconduisent detruit detruisent cede cedent convainc paraissent suspend suspendent perd perdent`.split(
    /\s+/,
  );
const PRESENT = new Set<string>([
  ...OTHER,
  ...FIRST.flatMap((v) => {
    const r = v.slice(0, -2);
    return [`${r}e`, `${r}ent`];
  }),
]);
/** Infinitifs hors du premier groupe. « Nombre », « procédure » ou « dossier » finissent comme eux sans en être. */
const INFINITIVES = new Set([
  ...FIRST,
  ...`finir choisir definir redefinir etablir retablir fournir garantir saisir ressaisir reunir unir agir reagir avertir convertir remplir enrichir elargir approfondir investir nourrir repartir accomplir franchir ralentir reussir subir assortir permettre mettre remettre transmettre soumettre emettre admettre promettre prendre reprendre comprendre apprendre entreprendre repondre correspondre rendre vendre etendre attendre entendre tendre suspendre descendre defendre suivre poursuivre vivre lire relire elire ecrire decrire inscrire souscrire transcrire prescrire dire interdire predire produire reproduire conduire reconduire construire reconstruire reduire introduire traduire deduire instruire cuire faire refaire satisfaire extraire distraire voir revoir prevoir pourvoir recevoir percevoir concevoir pouvoir devoir savoir vouloir avoir etre obtenir tenir maintenir contenir detenir retenir soutenir entretenir intervenir prevenir parvenir convenir revenir devenir venir partir sortir servir desservir ouvrir couvrir decouvrir offrir souffrir accueillir recueillir courir recourir parcourir concourir inclure exclure conclure resoudre joindre rejoindre atteindre restreindre contraindre craindre eteindre peindre battre debattre combattre croire boire plaire taire nuire valoir falloir`.split(
    ' ',
  ),
]);
export const isInfinitive = (word: string): boolean => INFINITIVES.has(word);
export const isPresent = (word: string): boolean => PRESENT.has(word);
/** « Il est interdit de », « il serait apprécié que », « il s'agit de » : ce « il » ne reprend personne. */
export const IMPERSONAL =
  /^il (?:ne |n')?(?:(?:est|sera|serait|a ete) (?:pas |donc |egalement |toutefois |en outre |vivement )?(?:interdit|possible|impossible|demande|prevu|precise|rappele|entendu|attendu|necessaire|obligatoire|souhaitable|souhaite|apprecie|conseille|recommande|envisage|convenu|exige|requis|fait|procede|tenu compte|loisible|permis|admis|autorise|donne|mis (?:fin|a (?:la )?disposition de)|propose|utile|indispensable|imperatif|accorde|laisse)\b|y a|y aura|s'agit|s'agira|convient|conviendra|faut|faudra|faudrait|appartient|incombe|revient|importe|suffit|existe|en (?:va|est|sera)\b)/;
/** La phrase sans la liaison ni le complément qui l'ouvrent : « En cas de départ, nous attendons un remplaçant » → « nous attendons un remplaçant ». */
export const core = (norm: string): string => {
  let s = norm.replace(LINK, '');
  for (let i = 0; i < 2; i++) s = s.replace(OPENING, '');
  return s;
};
/** Noms courants qui sont aussi des verbes au présent : « Région Azure France Centre imposée ». Ils ne valent verbe que suivis de ce qui suit un verbe. */
const HOMOGRAPH =
  /^(?:centre|guide|liste|note|offre|compte|marque|demande|commande|charge|recherche|controle|base|cadre|programme|lutte|place|visite|forme|sauvegarde|mesure|source|adresse|figure|masse|trace|reste|montre|groupe|date|copie|facture|reserve|garde|borne|cible|code|cote|echange|interface|cause|cache|poste|porte|type|filtre|titre|test|teste|site|classe|cloture|collecte|relance|livre|conseil|entree|envoi|ferme|finance|fiche|image|implante|installe|libre|maitrise|manque|maquette|marche|modele|pilote|plage|point|pointe|prime|projet|propre|publique|rapide|regle|relie|risque|route|signale|simule|somme|structure|suite|support|supporte|taxe|telephone|terme|traite|transfert|transporte|unique|usage|valide|veille|vente|zone)$/;
/** Formes homographes d'un nom courant : elles ne valent verbe que derrière un sujet, jamais derrière un article ou une préposition. */
const DETERMINER =
  /^(?:le|la|les|l|un|une|des|du|de|d|ce|cet|cette|ces|son|sa|ses|leur|leurs|notre|nos|votre|vos|mon|ma|mes|au|aux|en|sur|sous|par|pour|avec|sans|chaque|toute|tout|toutes|tous|aucun|aucune|quelque|quelques|plusieurs|entre|vers|dans|chez|et|ou|deux|trois|quatre|cinq|premier|premiere|seul|seule|meme|bon|bonne|grande?|nouvelle?|autre|autres)$/;
const PARTICIPLE =
  /^(?:[a-z]{2,}(?:ee?s?|ies?|is|ise|ises|it|ite|ites|its|ue?s?|ert|erte|erts|ertes|aint|einte?s?|ointe?s?)|mis|mise|mises|pris|prise|prises|du|due|dus|dues|clos|close|closes)$/;
const ADVERB =
  /^(?:pas|plus|jamais|aussi|egalement|ensuite|toujours|deja|donc|ainsi|alors|systematiquement|automatiquement|notamment|directement|integralement|entierement|regulierement|immediatement|obligatoirement|imperativement|exclusivement|uniquement|seulement|strictement|bien|mensuellement|annuellement|quotidiennement|totalement|completement|prealablement|necessairement|expressement|egalement|encore|tous|toutes|tout|toute|a|en|au|aux|y|tres|peu|mieux|largement|clairement|formellement|principalement|environ)$/;
/** Adjectifs qui se terminent comme un participe. */
const ADJECTIVE =
  /^(?:[a-z]+(?:able|ible)s?|petite?s?|gratuite?s?|parfaite?s?|explicites?|implicites?|absolue?s?|connue?s?|continue?s?|superflue?s?|bleue?s?|elevee?s?|privee?s?|situee?s?|basee?s?)$/;
const PRONOUN_BEFORE = /^(?:il|elle|ils|elles|qui|on|nous|vous|ne|n|se|s|y|lui|et|le|la|les|l)$/;

/* ---------- Sujets ---------- */
const PROVIDER_HEAD =
  /^(?:(?:le|la|l'|les|chaque|tout|tous les|un|une|son|ses|leurs?|votre|vos)\s?)?(?:futur\w* |meme )?(?:titulaires?|prestataires?|attributaires?|fournisseurs?|cocontractants?|mainteneurs?|infogereurs?|hebergeurs?|integrateurs?|editeur retenu|intervenants?|consultants?|equipe (?:projet|proposee|dediee|du (?:titulaire|prestataire)|d'intervention|de (?:realisation|maintenance|support))|personnel (?:du (?:titulaire|prestataire)|affecte)|societe retenue|vous)\b(?! (?:actuel|sortant|en place|precedent|historique))|^(?:votre|vos) (?:equipes?|chefs?|consultants?|intervenants?|developpeurs?|interlocuteurs?|personnels?|techniciens?|solution|support|hebergeur|agences?|outils?|prix|tarifs?)\b/;
/** Métiers demandés en régie : ce qu'une phrase leur prête est la mission elle-même. */
const JOB =
  /^(?:(?:le|la|l'|les|chaque|cette|ce|un|une|notre|nos|l'un d\w+)\s?)?(?:futur\w* )?(?:responsables? (?:de (?:service|compte|projet|mission|contrat)|du (?:projet|service|contrat)|techniques?|operationnels?)|directeurs? de (?:projet|programme|compte)|developpeurs?|ingenieurs?|architectes?|chefs? de projets?|product owners?|scrum masters?|administrateurs?|techniciens?|testeurs?|recetteurs?|coordinateurs?|superviseurs?|charges? de (?:recette|projets?|deploiement|support)|gestionnaires? (?:applicati|d'application|de (?:configuration|changement|incident|parc))|analystes?|experts?|devops|dba|tech leads?|data (?:engineers?|scientists?|analysts?)|profils?|candidat retenu|personne|ressources?)\b/;
const CLIENT_HEAD =
  /^(?:(?:notre|nos) [a-z]|(?:(?:le|la|l'|les|ses|son|sa|chaque)\s?)?(?:(?:deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|\d+) )?(?:present )?(?:clients?|acheteurs?|maitre d'ouvrage|maitrise d'ouvrage|moa\b|pouvoir adjudicateur|entite adjudicatrice|administration|collectivite|communaute|agglomeration|intercommunalite|conseil (?:departemental|regional|municipal)|commune|ville|mairie|metropole|region|departement|regie|banque|cooperative|mutuelle|syndicat|dsi\b|direction\w*|etablissements?|groupe|societe|entreprise|port|hopital|hopitaux|centre hospitalier|universite|office|agence|caisse|chambre|ministere|service (?:informatique|achats|juridique|marches)|services (?:informatiques|internes|techniques)|equipes? (?:internes?|informatiques?|metiers?|en place|actuelles?)|equipe\b(?! (?:projet|proposee|dediee|du (?:titulaire|prestataire)|d'intervention|de (?:realisation|maintenance|support)))|usines?|magasins?|agences?|salaries|collaborateurs|nous|on|je|j')\b)/;
const PROCEDURE_HEAD =
  /^(?:(?:le|la|l'|les|chaque|toute?|tous les|toutes les|un|une|aucune?|cette|ce|ces)\s?)?(?:present\w* )?(?:offres?|plis?|candidatures?|candidats?|soumissionnaires?|consultation(?! (?:d'une? |des |de (?:ses|leurs?) ))|procedure|appel d'offres|dossiers? (?:de (?:consultation|candidature|reponse)|est (?:telechargeable|disponible|remis))|variantes?|negociations?|jury|commission|groupements?|marche|contrat|accord-cadre|lots(?! \w+ (?:livres|testes))|entretiens?|auditions?|attribution|analyse des offres|notation|criteres?|prix|tarifs|factur\w+|paiements?|reglements?|interets?|avances?|acomptes?|retenue de garantie|delai (?:global )?de paiement)\b/;
const DOCUMENT_HEAD =
  /^(?:(?:le|la|l'|les|ce|cette|ces|cet)\s?)?(?:present\w* )?(?:(?:projet|demarche|operation|programme|initiative|besoin|objectifs?|enjeux?|ambition|contexte|chantier)\b(?! (?:est (?:pilote|conduit|decoupe)|comprend))|documents?\b(?! (?:techniques?|sont remis|d'exploitation))|cahier\b|tableaux? (?:suivant|ci-)|annexes?|travaux de (?!(?:developpement|integration|maintenance|migration|reprise|mise|parametrage|recette))[a-z]+|articles?|chapitres?|sections?|paragraphes?|chiffres?|volumes?|volumetries?|estimations?|elements? (?:suivants|ci-)|liste (?:suivante|ci-)|schema|figure|glossaire|sommaire|message|courriel)\b/;
/** Complément placé en tête de phrase : « À l'échéance, », « Avant leur arrivée, », « En cas de perte d'une salle, ». */
const OPENING =
  /^(?:l'an dernier|l'annee derniere|cette annee|cet ete|aujourd'hui|actuellement|a|au|aux|avant|apres|pendant|durant|des|lors|en|dans|pour|sur|sous|si|lorsqu\w*|quand|(?:chaque|tous les|toutes les) (?:jours?|semaines?|mois|trimestres?|semestres?|annees?|ans|nuits?|matins?|soirs?|lundis?|vendredis?|fois|deux|trois|six)|depuis|entre|hors|sauf|outre|selon|conformement|dans|par|afin|sans|jusqu\w*|concernant|s'agissant|suite|faute|sitot|une fois)\b[^,;:]{2,110}, (?=\S)/;
const LINK =
  /^(?:par ailleurs|en outre|toutefois|cependant|enfin|de plus|a ce titre|a cet effet|ainsi|en particulier|en consequence|de meme|neanmoins|notamment|et|mais|puis|pour situer|comme \S+ [^,]{0,60})\s*[,:]? /;

const words = (s: string): string[] =>
  s
    .replace(/([a-z])'(?=[a-z])/g, "$1' ")
    .split(/[^a-z0-9'-]+/)
    .filter(Boolean)
    .map((w) => w.replace(/^'+|'+$/g, ''));
/** « Sainte-Barbe », « LCV » : le nom du client, sous toutes les formes que le dossier emploie. */
const named = (who: string, names: readonly string[]): boolean => {
  const bare = who.replace(/^(?:le |la |l'\s?|les )/, '');
  return names.some((n) => n.length > 1 && (bare === n || bare.startsWith(`${n} `) || bare.startsWith(`${n},`)));
};

/** Premier verbe conjugué de la proposition principale, avec son sujet. Rien si la phrase n'en a pas (puce, intitulé) ou si aucune forme n'est reconnue. */
export function voiceOf(
  source: string,
  names: readonly string[] = [],
  /** Phrase d'origine : l'accent y sépare « détaille » de « détaillé ». */ raw = '',
): Voice | null {
  const past = new Set(
    [...raw.matchAll(/\p{L}+é(?:e|s|es)?(?!\p{L})/gu)].map((m) => normalize(m[0])).filter((w) => !/^(?:re)?cree$|^agree$|^supplee$/.test(w)),
  );
  let norm = source.replace(/^\s*[a-z]{1,6}[-_. ]?\d{1,4}(?:[.-]\d{1,3})*\s*[:.)–-]\s*/, '').trim();
  // « Soumise à redevance » : sans accent, la préposition se confond avec l'auxiliaire. La phrase d'origine tranche.
  const auxiliary = !raw || /(?<!\p{L})a(?!\p{L})/iu.test(raw);
  norm = norm.replace(LINK, '');
  for (let i = 0; i < 2; i++) norm = norm.replace(OPENING, '');
  const t = words(norm);
  let skip = 0;
  // « Maquettes, guide utilisateur, formations » : derrière une seule virgule, un mot n'est pas le verbe de ce qui la précède. Une incise en compte deux.
  const commas: number[] = [];
  {
    let from = 0,
      n = 0;
    for (const w of t) {
      const at = norm.indexOf(w, from);
      if (at >= 0) {
        n += (norm.slice(from, at).match(/,/g) ?? []).length;
        from = at + w.length;
      }
      commas.push(n);
    }
  }
  const cut = (i: number) => i > 0 && commas[i]! > commas[i - 1]! && commas[i]! % 2 === 1;
  const say = (at: number, tense: Tense, verb: string): Voice => {
    const who = t
      .slice(0, at)
      .join(' ')
      .replace(/\b(l|d|s|n|qu|j|c) (?=[a-z])/g, "$1'")
      .replace(/ (?:ne|n'?|se|s'?|y|en|le|la|les|l'?|lui|leur)$/, '')
      .trim();
    return { tense, verb, who, subject: subjectOf(who, names) };
  };
  for (let i = 0; i < Math.min(t.length, 60); i++) {
    const w = t[i]!,
      prev = t[i - 1] ?? '',
      next = t.slice(i + 1).find((x) => !ADVERB.test(x)) ?? '';
    if (/^(?:qui|que|qu|dont|auquel|auxquels|auxquelles|laquelle|lequel|lesquels|lesquelles|duquel|desquels|desquelles)$/.test(w) && i > 0) {
      skip++;
      continue;
    }
    let tense: Tense | null = null;
    if (/^(?:doit|doivent|devra|devront|faut|faudra)$/.test(w)) tense = 'devoir';
    else if (/^(?:peut|peuvent|pourra|pourront|pouvez|pouvons)$/.test(w)) tense = 'pouvoir';
    else if (/^(?:devrait|devraient|pourrait|pourraient|serait|seraient|aurait|auraient)$/.test(w) || /^[a-z]{3,}r(?:ait|aient|ions|iez)$/.test(w))
      tense = /^(?:extrait|trait|portrait|attrait|retrait|contrait|abstrait|distrait)$/.test(w) ? null : 'conditionnel';
    else if (/^(?:est|sont)$/.test(w)) {
      // « A été », « est resté » : l'état présent se lit sur le participe ou l'adjectif qui suit.
      tense = PARTICIPLE.test(next) && !ADJECTIVE.test(next) ? 'passif' : 'etat';
    } else if (
      /^(?:a|ont)$/.test(w) &&
      (w === 'ont' || auxiliary) &&
      i > 0 &&
      !/^(?:jusqu'?|quant|grace|face|suite|conformement|par rapport)$/.test(prev)
    ) {
      if (/^(?:lieu|pour|acces|vocation|la|le|une?|des|les|trait)$/.test(t[i + 1] ?? '') && w === 'ont') tense = 'present';
      else if (
        i < 8 &&
        !/^(?:h|\d+)$/.test(prev) &&
        /^(?:\d+|deux|trois|quatre|cinq|six|sept|huit|neuf|dix(?:-[a-z]+)?|onze|douze|quinze|vingt|trente|quarante|cinquante)$/.test(
          t[i + 1] ?? '',
        ) &&
        /^(?:ans?|annees?|mois)$/.test(t[i + 2] ?? '')
      )
        tense = 'etat';
      else if (
        /^(?:lieu|vocation|acces|trait)$/.test(t[i + 1] ?? '') ||
        (t[i + 1] === 'pour' && /^(?:objet|objectif|mission|but|role|vocation)$/.test(t[i + 2] ?? ''))
      )
        tense = 'present';
      else if (
        w === 'ont' || /^(?:il|elle|qui|on)$/.test(prev)
          ? PARTICIPLE.test(next)
          : PARTICIPLE.test(next) && !/^(?:due?s?)$/.test(next) && !DETERMINER.test(t[i + 1] ?? '')
      )
        tense = 'passe';
    } else if (/^(?:etait|etaient|avait|avaient|fut|furent|eut|eurent|avons|avez|ai|etions)$/.test(w) || /^[a-z]{3,}aient$/.test(w)) tense = 'passe';
    else if (/^(?!extra|contra|camera|opera|ultra|infra|intra|supra|pourra)[a-z]{2,}(?:e|i|d|t|v|u)r(?:a|ont)$/.test(w) && !DETERMINER.test(prev))
      tense = 'futur';
    else if (/^[a-z]{3,}ez$/.test(w) && (prev === 'vous' || t[i - 2] === 'vous' || t.slice(0, i).includes('vous'))) tense = 'present';
    else if (/^[a-z]{3,}ons$/.test(w) && (prev === 'nous' || t[i - 2] === 'nous')) tense = 'present';
    else if (
      PRESENT.has(w) &&
      !past.has(w) &&
      i > 0 &&
      !cut(i) &&
      (!HOMOGRAPH.test(w) ||
        DETERMINER.test(t[i + 1] ?? '') ||
        ADVERB.test(t[i + 1] ?? '') ||
        /^(?:\d|que$|qu$|l$|d$|jusqu|chaque|son|sa|ses|par$|lors$|dans$|leur)/.test(t[i + 1] ?? '') ||
        (w === 'reste' &&
          /^(?:disponible|accessible|ouvert|valable|inchange|applicable|acti[fv]|joignable|operationnel|au$|sous$|proprietaire|libre|responsable|tenue?$|due?$|acquis)/.test(
            next,
          ))) &&
      (!DETERMINER.test(prev) || (/^(?:le|la|les|l|en|et)$/.test(prev) && PRONOUN_BEFORE.test(t[i - 2] ?? '') && i > 1))
    )
      tense = 'present';
    if (!tense) continue;
    if (skip > 0) {
      skip--;
      if (tense === 'passif' || tense === 'passe') i++;
      continue;
    }
    // « Il est demandé », « il est attendu que » : l'impersonnel n'a pas de sujet réel, il demande.
    return say(i, tense, w === 'est' || w === 'sont' ? `${w} ${next}` : w);
  }
  return null;
}
function subjectOf(who: string, names: readonly string[]): Subject {
  if (named(who, names)) return 'client';
  if (PROVIDER_HEAD.test(who) || /\bet (?:le|la|l')\s?(?:nouve\w+ )?(?:titulaire|prestataire|attributaire)\b/.test(who)) return 'prestataire';
  if (CLIENT_HEAD.test(who)) return 'client';
  if (PROCEDURE_HEAD.test(who)) return 'procedure';
  if (DOCUMENT_HEAD.test(who)) return 'document';
  return 'chose';
}
export const isJob = (who: string): boolean => JOB.test(who);
/** Ce dont parle une demande de profils : la mission, son rythme, son lieu, ce qui s'y produit. */
const MISSION =
  /^(?:(?:le|la|l'|les|ce|cette|ces|un|une|son|sa|ses|chaque)\s?)?(?:postes?|missions?|horaires?|conges?|teletravail|presence|interventions?|prestations?|deplacements?|astreintes?|journees?|code|tests?|livraisons?|documentation|comptes? rendus?|rythme|demarrage)\b/;
export const isMission = (who: string): boolean => JOB.test(who) || MISSION.test(who);
/** Le client lui-même, sous son nom ou sa fonction : ses services et ses agents utilisateurs n'en sont pas, une phrase peut leur prêter une fonction de la solution. */
export const isBuyer = (who: string, names: readonly string[] = []): boolean =>
  named(who, names) ||
  /^(?:(?:le|la|l'|notre|nos)\s?)?(?:present )?(?:client|acheteur|maitre d'ouvrage|maitrise d'ouvrage|moa|pouvoir adjudicateur|entite adjudicatrice|administration|collectivite|communaute|agglomeration|commune|ville|metropole|region|departement|regie|banque|cooperative|mutuelle|syndicat|dsi|direction (?:informatique|des systemes|du numerique|generale)|etablissement|groupe|societe|entreprise|hopital|centre hospitalier|universite|office|agence|caisse|chambre|ministere|service informatique|equipe (?:interne|informatique)|nous|on|je|j')(?: (?!qui|dont)[a-z'-]+){0,4}$/.test(
    who,
  );

/* ---------- Ce qui engage ---------- */
/** Un compte, un effectif, une population : la phrase mesure l'existant, elle ne demande rien. */
const MEASURE =
  /^(?:(?:on|nous|il y a|l'activite|le volume|le nombre|le parc|le perimetre|le patrimoine|les flux)\b.*)?.*\b(?:compte(?:nt)?|compris|represente(?:nt)?|s'eleve(?:nt)?|atteint|atteignent|regroupe(?:nt)?|emploie(?:nt)?|totalise(?:nt)?|recense(?:nt)?|denombre(?:nt)?|enregistr\w+ (?:environ|pres de|plus de|en moyenne))\b[^.;]{0,60}\d/;
/** La solution elle-même : un nombre derrière elle est une capacité demandée, pas un constat. */
const SOLUTION =
    /^(?:(?:le|la|l'|les|chaque|cette|ce)\s?)?(?:futur\w* |nouvel\w* )?(?:solution|plateforme|portail|application|logiciel|outil|progiciel|systeme(?! d'information)|modules?|interfaces?|moteur|api|base|infrastructure cible|architecture)\b/,
  FLOW =
    /\b(?:recoi(?:t|vent)|traite(?:nt)?|gere(?:nt)?|transporte(?:nt)?|delivre(?:nt)?|produi(?:t|sent)|transforme(?:nt)?|accueille(?:nt)?|distribue(?:nt)?|instrui(?:t|sent)|edite(?:nt)?|sui(?:t|vent)) (?:chaque [a-z]+ |environ |pres de |plus de |en moyenne |quelque )*\d/;
/** « Le service de santé réalise environ 2 900 visites par an ». */
const YEARLY =
  /\b(?:environ|pres de|plus de|en moyenne|quelque) \d[\d ]*(?:[.,]\d+)? [a-z][^.;]{2,50}\b(?:par|chaque) (?:an|annee|mois|semaine|jour)\b/;
/** « Le parc comprend 164 serveurs » mesure ; « la solution comprend trois modules » demande. */
const ESTATE =
  /^(?:le |la |l'|les |notre |nos |son |sa |ses )?(?:parc|infrastructure|systeme d'information|perimetre|patrimoine|reseau|environnement|portefeuille|flotte|activite|territoire|magasins?|sites?|usines?)\b/;
/** Le présent vaut-il obligation ? Seulement hors du contexte et de la procédure, pour une chose attendue ou pour le prestataire. */
export function binds(v: Voice | null, norm: string): boolean {
  if (!v || v.tense === 'passe' || v.tense === 'conditionnel' || v.tense === 'pouvoir') return false;
  // « Chaque établissement est raccordé par deux liaisons » : le client subit l'action, le prestataire la mène.
  if (
    v.subject === 'client' &&
    v.tense === 'passif' &&
    /^(?:est|sont) (?:raccord|equip|reli|connect|form|accompagn|supervis|desserv|migr|alert|averti|prevenu)[a-z]*$/.test(v.verb) &&
    !/\b(?:aujourd'hui|actuellement|deja|depuis|par (?:nos|notre|ses|son|leurs?) )/.test(norm)
  )
    return true;
  if (v.subject === 'client' || v.subject === 'document' || v.subject === 'procedure') return false;
  // « Ce module remplace les classeurs », « les référents forment leurs collègues » : ce qui change chez le client, sans travail demandé.
  if (
    /^(?:remplace(?:nt)?|constitue(?:nt)?|correspond(?:ent)?|vise(?:nt)?|represente(?:nt)?)$/.test(v.verb) ||
    (/^(?:forment|accompagnent|aident|assistent|encadrent|animent)$/.test(v.verb) &&
      !JOB.test(v.who) &&
      /\bleurs? (?:collegues|equipes?|pairs)\b/.test(norm))
  )
    return false;
  if (v.subject === 'prestataire')
    return (
      !/^(?:est|sont) (?:informee?s?|avertie?s?|remuneree?s?|payee?s?|reglee?s?|indemnisee?s?|libres?|autorisee?s?|convoquee?s?|invitee?s?|dispensee?s?|accompagnee?s?)$/.test(
        v.verb,
      ) && !/^(?:recoit|recoivent|percoit|percoivent|beneficie|beneficient|facture|facturent)$/.test(v.verb)
    );
  if (/^(?:il|cela|ceci|c)$/.test(v.who) && v.tense === 'etat') return false;
  // « Les applications critiques sont l'ERP, la paie et le portail » dit ce qu'elles sont, sans rien demander.
  if (v.tense === 'etat' && /^(?:est|sont) (?:le|la|les|l|un|une|des|celles?|ceux|celui)$/.test(v.verb)) return false;
  if (/\b(?:actuel\w*|existante?s?|en place|sortante?s?|precedente?s?|anciens?|anciennes?|historiques?)\b/.test(v.who)) return false;
  // « L'outil est utilisé par 900 personnes » compte ses utilisateurs.
  if (/^(?:est|sont) (?:utilise|employe|consulte|frequente|visite)/.test(v.verb) && /\bpar (?:environ |pres de |plus de |quelque )?\d/.test(norm))
    return false;
  if (/telechargeable|(?:est|sont) disponibles? (?:sur|aupres)/.test(norm) && /\b(?:dossier|documents?|pieces?)\b/.test(v.who)) return false;
  if ((MEASURE.test(norm) || FLOW.test(norm) || (v.tense === 'present' && YEARLY.test(norm))) && !SOLUTION.test(v.who)) return false;
  // « Environ 1 900 utilisateurs se connectent chaque jour » : un sujet compté décrit une activité.
  if (v.tense === 'present' && /^(?:environ|pres de|plus de|quelque|\d)/.test(v.who)) return false;
  if (
    ESTATE.test(v.who) &&
    /\d|\b(?:deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|quinze|vingt)\b/.test(norm) &&
    !/^(?:est|sont) /.test(v.verb)
  )
    return false;
  return true;
}
