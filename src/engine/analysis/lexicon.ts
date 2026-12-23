/** Lexiques du moteur de règles. Termes sur texte normalisé (minuscules sans accents) ; « * » laisse la fin du mot libre. */
import type { Category } from '@shared/domain.ts';

export type Topic =
  | 'mobile' | 'applicatif' | 'ux' | 'integration' | 'data' | 'ia' | 'reprise' | 'cloud' | 'conteneurs' | 'infra' | 'reseau' | 'bdd' | 'continuite'
  | 'securite' | 'identite' | 'conformite' | 'recette' | 'changement' | 'deploiement' | 'gouvernance' | 'supervision' | 'support' | 'exploitation'
  | 'reversibilite' | 'transition' | 'performance' | 'environnement';

/** Sujets reconnus, avec l'activité du cabinet qui les traite. */
export const TOPICS: Record<Topic, { label: string; activity: string; terms: string[] }> = {
  mobile: { label: 'Mobilité', activity: 'mobile', terms: ['mobile', 'smartphone', 'tablette', 'android', 'ios', 'terminal', 'terminaux', 'hors connexion', 'sans connexion', 'hors ligne', 'offline', 'qr code', 'nfc', 'notification push', 'mdm'] },
  applicatif: { label: 'Développement applicatif', activity: 'developpement', terms: ['application', 'portail', 'interface web', 'module', 'fonctionnalite', 'saisie', 'ecran', 'formulaire', 'developpement', 'java', '.net', 'react', 'angular', 'php', 'python', 'microservice', 'export', 'workflow', 'planning des'] },
  ux: { label: 'Expérience utilisateur', activity: 'amoa', terms: ['ergonomi*', 'experience utilisateur', 'ux', 'maquette', 'accessibilite', 'rgaa', 'glisser-deposer', 'parcours utilisateur'] },
  integration: { label: 'Intégration', activity: 'architecture', terms: ['api', 'interface avec', 'interfaces', 'echanger avec', 'echanges', 'interoperab*', 'integration', 'esb', 'webservice', 'web service', 'connecteur', 'erp', 'sap', 'gmao', 'crm', 'edi', 'flux', 'systeme d\'information geographique', 'arcgis', 'servicenow', 'salesforce'] },
  data: { label: 'Données et décisionnel', activity: 'data', terms: ['tableau de bord', 'tableaux de bord', 'decisionnel', 'reporting', 'indicateurs de pilotage', 'entrepot de donnees', 'infocentre', 'datalake', 'data lake', 'lakehouse', 'databricks', 'snowflake', 'power bi', 'etl', 'rapport reglementaire', 'rapports reglementaires', 'plateforme de donnees', 'qualite des donnees', 'analystes'] },
  ia: { label: 'Intelligence artificielle', activity: 'data', terms: ['intelligence artificielle', 'machine learning', 'apprentissage automatique', 'predicti*', 'prediction', 'modele de prediction', 'fraude', 'llm', 'ia generative', 'reconnaissance vocale', 'commande vocale'] },
  reprise: { label: 'Reprise et migration de données', activity: 'data', terms: ['reprendra les donnees', 'reprendre les donnees', 'reprise des donnees', 'reprise de donnees', 'reprise de', 'historique', 'migration', 'migrer', 'bascule'] },
  cloud: { label: 'Cloud', activity: 'cloud', terms: ['cloud', 'aws', 'azure', 'gcp', 'oci', 'heberg*', 'saas', 'paas', 'iaas', 'centre de donnees', 'centres de donnees', 'datacenter', 'finops', 'infrastructure as code', 'terraform'] },
  conteneurs: { label: 'Conteneurs et DevOps', activity: 'cloud', terms: ['kubernetes', 'openshift', 'conteneur', 'docker', 'devops', 'ci/cd', 'gitlab', 'jenkins', 'argocd', 'chaine de deploiement', 'chaines de deploiement', 'gitops'] },
  infra: { label: 'Systèmes et virtualisation', activity: 'cloud', terms: ['serveur', 'vmware', 'vsphere', 'proxmox', 'hyper-v', 'virtualis*', 'windows server', 'linux', 'stockage', 'infrastructure'] },
  reseau: { label: 'Réseau', activity: 'cloud', terms: ['infrastructure reseau', 'equipements reseau', 'architecture reseau', 'un reseau de', 'reseau local', 'vpn', 'firewall', 'pare-feu', 'lan', 'wan', 'sd-wan', 'wifi', 'bande passante'] },
  bdd: { label: 'Bases de données', activity: 'exploitation', terms: ['base de donnees', 'bases de donnees', 'oracle', 'sql server', 'postgresql', 'mysql', 'mongodb', 'dba', 'dataguard'] },
  continuite: { label: 'Continuité et reprise d’activité', activity: 'cloud', terms: ['reprise d\'activite', 'continuite', 'pra', 'pca', 'rto', 'rpo', 'haute disponibilite', 'sauvegarde', 'restauration', 'sinistre'] },
  securite: { label: 'Sécurité', activity: 'cybersecurite', terms: ['securite', 'chiffrement', 'chiffree', 'vulnerabilite', 'intrusion', 'pentest', 'iso 27001', 'secnumcloud', 'siem', 'soc', 'journalisation', 'correctif', 'anssi', 'effacable', 'cybersecurite', 'confidentialite', 'plan d\'assurance securite'] },
  identite: { label: 'Identités et accès', activity: 'cybersecurite', terms: ['authentification', 'multifacteur', 'mfa', 'sso', 'franceconnect', 'annuaire', 'entra id', 'active directory', 'habilitation', 'iam', 'saml', 'openid', 'gestion des acces'] },
  conformite: { label: 'Conformité réglementaire', activity: 'cybersecurite', terms: ['rgpd', 'donnees personnelles', 'donnees de sante', 'informations de sante', 'mineurs', 'hds', 'analyse d\'impact', 'cnil', 'nis2', 'nis 2', 'dora', 'pci', 'reglementaire', 'territoire francais', 'union europeenne', 'souverain*'] },
  recette: { label: 'Recette et qualité', activity: 'qualite', terms: ['recette', 'test', 'anomalie', 'qualification', 'verification de service', 'vsr', 'plan d\'assurance qualite', 'proces-verb*', 'non-regression', 'performance et charge'] },
  changement: { label: 'Accompagnement au changement', activity: 'amoa', terms: ['formation', 'former', 'formera', 'formeront', 'forme les', 'forme des', 'forment les', 'forment des', 'sont formes', 'seront formes', 'etre formes', 'assistance renforcee', 'accompagnement au changement', 'conduite du changement', 'support de formation', 'supports de formation', 'e-learning', 'prise en main', 'communication interne'] },
  deploiement: { label: 'Déploiement', activity: 'amoa', terms: ['deploiement', 'pilote', 'mise en service', 'mise en production', 'generalisation', 'deux premieres semaines'] },
  gouvernance: { label: 'Gouvernance', activity: 'amoa', terms: ['comite', 'gouvernance', 'comitologie', 'copil', 'coproj', 'rapport d\'activite', 'directeur de projet', 'chef de projet', 'interlocuteur unique', 'responsable de service', 'instance'] },
  supervision: { label: 'Supervision', activity: 'exploitation', terms: ['supervision', 'monitoring', 'alerte', 'observabilite', 'metrologie', 'prometheus', 'grafana'] },
  support: { label: 'Support et maintenance', activity: 'exploitation', terms: ['le support', 'support technique', 'support utilisateur', 'support applicatif', 'support de niveau', 'incident', 'astreinte', 'maintenance corrective', 'maintenance evolutive', 'centre de services', 'niveau 1', 'niveau 2', 'niveaux 2', 'niveau 3', 'garantie', 'tma', 'mco', 'plage de service', 'demande de service', 'demandes de service', 'demande de changement', 'demandes de changement'] },
  exploitation: { label: 'Exploitation', activity: 'exploitation', terms: ['exploitation', 'infogerance', 'ordonnancement', 'correctifs de securite', 'administrer', 'patch', 'maintien en condition'] },
  reversibilite: { label: 'Réversibilité', activity: 'exploitation', terms: ['reversibilite', 'transfert de competences', 'sortie de contrat'] },
  transition: { label: 'Prise en charge', activity: 'exploitation', terms: ['prise en charge du service', 'periode de prise en charge', 'prestataire sortant', 'transition', 'transfert de connaissances', 'plan de prise en charge'] },
  performance: { label: 'Performance', activity: 'architecture', terms: ['temps de reponse', 'performance', 'montee en charge', 'temps reel', 'scalab*', 'charge utilisateur', 'utilisateurs simultanes'] },
  environnement: { label: 'Responsabilité environnementale', activity: 'amoa', terms: ['environnemental*', 'empreinte carbone', 'sobriete', 'rse', 'numerique responsable'] },
};
export const ACTIVITY_KEYS = ['architecture', 'developpement', 'mobile', 'cloud', 'data', 'cybersecurite', 'amoa', 'qualite', 'exploitation'] as const;

/** Indices de catégorie : poids 2 pour un terme propre à la catégorie, 1 pour un terme partagé. */
export const CATEGORY_TERMS: Partial<Record<Category, [string, number][]>> = {
  securite: [['authentification', 4], ['mot de passe', 2], ['multifacteur', 2], ['chiffrement', 2], ['chiffree', 2], ['intrusion', 2], ['vulnerabilite', 2], ['iso 27001', 2], ['secnumcloud', 2], ['habilitation', 2], ['securite', 2], ['correctifs de securite', 2], ['test d\'intrusion', 4], ['analyse de risques', 4], ['effacable', 2], ['confidentialite', 1], ['journalisation', 1], ['annuaire', 1]],
  reglementaire: [['rgpd', 3], ['donnees personnelles', 3], ['analyse d\'impact', 4], ['hds', 3], ['donnees de sante', 3], ['informations de sante', 3], ['mineurs', 3], ['nis2', 3], ['nis 2', 3], ['dora', 3], ['solvabilite ii', 3], ['secret medical', 3], ['cnil', 3], ['rgaa', 3], ['territoire francais', 2], ['reglementaire', 1], ['norme', 1]],
  sla: [['disponibilite mensuelle', 3], ['taux de disponibilite', 3], ['prise en charge d\'un incident', 3], ['pris en charge en moins', 3], ['retablissement', 2], ['retabli', 3], ['incident bloquant', 1], ['penalite', 2], ['astreinte', 2], ['plage de service', 3], ['gti', 3], ['gtr', 3], ['rto', 2], ['rpo', 2], ['taux de respect', 2], ['prise en compte', 2], ['meilleurs delais', 1], ['7 jours sur 7', 2], ['24 heures sur 24', 2], ['support doit etre assure', 2], ['niveau de service', 2], ['garantie', 2]],
  architecture: [['architecture', 2], ['heberg*', 3], ['kubernetes', 2], ['conteneur', 2], ['cloud', 2], ['infrastructure as code', 2], ['environnements', 1], ['on-premise', 2], ['union europeenne', 1], ['centre de donnees', 1], ['centres de donnees', 1], ['reprise d\'activite', 2], ['haute disponibilite', 2], ['microservice', 2]],
  technique: [['api', 2], ['echanger avec', 2], ['echanges', 1], ['integration', 2], ['interface avec', 2], ['base de donnees', 1], ['bases de donnees', 1], ['serveur', 1], ['reprise de', 1], ['historique', 1], ['compatib*', 2], ['protocole', 2], ['format', 1], ['langage', 2], ['sauvegarde', 2], ['supervision', 2], ['administrer', 1], ['oracle', 1], ['temps de reponse', 2]],
  fonctionnel: [['permettre', 2], ['consulter', 2], ['saisir', 2], ['saisie', 1], ['afficher', 2], ['visualiser', 2], ['notifier', 2], ['alerte', 1], ['tableaux de bord', 2], ['rechercher', 1], ['gerer', 1], ['joindre', 2], ['export', 1], ['utilisateur', 1], ['technicien', 1], ['portail', 2], ['application mobile', 2], ['sans connexion', 2], ['guider', 1], ['lecture des', 1], ['presenter un planning', 2], ['modele de prediction', 2], ['detecter', 1]],
  planning: [['demarre le', 3], ['demarrage le', 3], ['calendrier', 2], ['au plus tard le', 3], ['mise en service', 1], ['jalon', 2], ['pilote est attendu', 3], ['date limite', 3], ['auditionnes', 3], ['soutenance', 3], ['periode de prise en charge dure', 3]],
  contractuel: [['conclu a prix', 5], ['prix global et forfaitaire', 4], ['prix unitaires', 3], ['revision des prix', 5], ['prix sont revis*', 5], ['prix sont fermes', 5], ['prix fermes', 4], ['propriete intellectuelle', 5], ['cession des droits', 5], ['droits d\'auteur', 4], ['resiliation', 5], ['resilie', 4], ['delai de paiement', 5], ['delai global de paiement', 5], ['reconductible', 4], ['renouvelable', 2], ['duree du marche', 4], ['duree du contrat', 4], ['validite des offres', 5], ['restent valables', 4], ['retenue de garantie', 5], ['cautionnement', 5], ['ccag', 3], ['garantie bancaire', 6], ['garantie a premiere demande', 6], ['tribunal', 4], ['sous-traitance', 3]],
  organisation: [['comite', 3], ['gouvernance', 3], ['rapport d\'activite', 2], ['responsable de service', 3], ['interlocuteur', 2], ['directeur de projet', 1], ['designe un', 2], ['formation', 4], ['former', 3], ['formera', 4], ['formeront', 4], ['forme les', 4], ['forment les', 4], ['seront formes', 4], ['assistance renforcee', 3], ['accompagnement au changement', 3], ['processus', 1], ['restitues dans', 1], ['present sur le site', 2]],
  competence: [['competences', 3], ['cv', 2], ['experience minimale', 3], ['ans d\'experience', 3], ['certification attendue', 3], ['anglais', 2], ['certifie', 1], ['profil', 2], ['une experience du', 3], ['justifiant', 1]],
  livrable: [['livrable', 3], ['attestation', 4], ['pages', 2], ['le candidat joint', 4], ['le memoire', 3], ['il comporte', 2], ['pieces a fournir', 3], ['dossier d\'architecture', 2], ['plan d\'assurance', 2], ['cahier de recette', 2], ['dossier d\'exploitation', 2], ['doit remettre', 2], ['supports de formation', 1], ['doit fournir', 1], ['memoire technique', 2], ['dpgf', 2], ['cadre de reponse', 2], ['plan de reversibilite', 2], ['bordereau', 2], ['chiffrer separement', 2], ['references de projets', 2]],
};
export const SECTION_HINTS: [RegExp, Category][] = [
  [/^[\d. ]*(?:hors perimetre|exclusions?|prestations? (?:exclues?|non comprises?)|elements? exclus|limites? (?:du perimetre|de fourniture))/, 'exclusion'],
  [/livrable|documents? a remettre|presentation de l'offre|reponse attendue|contenu de (l'offre|la reponse)/, 'livrable'], [/critere|jugement|notation|attribution/, 'critere'], [/niveaux? de service|sla|engagements?|penalit|indicateurs/, 'sla'],
  [/securite/, 'securite'], [/rgpd|reglement|conformite/, 'reglementaire'], [/objectif|enjeu|finalite/, 'objectif'], [/contexte|presentation (de|du) (la|l|client|groupe|entreprise|projet)|^[\d. ]*presentation( generale)?$|introduction|preambule|situation actuelle|existant\b/, 'contexte'],
  [/calendrier|planning|deroulement|delais?/, 'planning'], [/hebergement|architecture/, 'architecture'], [/integration|technique|interfaces?/, 'technique'], [/fonctionnel|application|portail|tableaux de bord/, 'fonctionnel'],
  [/gouvernance|comitologie|pilotage|organisation/, 'organisation'], [/equipe|profil|competence|mission/, 'competence'],
];

export const MANDATORY = /\b(doit|doivent|devra|devront|est tenue? (de|d')|sont tenus|s'engage|obligatoire(ment|s)?|imperati(f|ve|vement|fs)|exigee?s?|est requise?|sont requis(es)?|(est|sont) a la charge|(est|sont) a (?!noter|venir|savoir|craindre|souligner)[a-z]{3,}(?:er|ir|re)|(est|sont) demandee?s?|est attendue?|ne peu(t|vent) (etre )?(inferieure?s?|superieure?s?|exceder|depasser)|ne (depasse|excede)(nt)? pas|(le candidat|le memoire( technique)?|l'offre|la reponse|le dossier de reponse|il|elle) (joint|comporte|comprend|precise|indique|detaille|contient|presente|decrit)|sont attendu(e)?s|shall|must|il est demande|sera (hebergee?|realisee?|livree?|assuree?)|assurera|fait partie de la prestation|le prestataire (assure|remet|designe|organise|fournit|realise)|le titulaire (assure|remet|designe|organise|fournit|realise)|le candidat (presentera|fournit|remet))\b/;
export const DESIRED = /\b(souhait(e|ee|es|able)|appreci(e|ee|es|erait|ees)|pourra|pourrait|idealement|serait un plus|un atout|de preference|optionnel(le)?s?|en option)\b/;
export const ELIMINATORY = /\b(eliminatoires?|elimination|eliminee?s?|irrecevables?|sous peine de|rejet de l'offre|sera (ecartee?|rejetee?)|seront (ecartees?|rejetees?)|non conforme sera|entraine l'elimination)\b/;

const OWNER = "client|acheteur|maitre d'ouvrage|maitrise d'ouvrage|pouvoir adjudicateur|collectivite|commune|ville|metropole|region|departement|regie|banque|cooperative|mutuelle|syndicat|dsi|direction\\w*|services? (?:informatiques?|internes?|techniques?)|equipes? internes?|etablissements?|groupe|port|hopital|hopitaux|centre hospitalier|universite|office|agence|laiteries?|assurances?", SUPPLIER = 'titulaire|prestataire|candidat|attributaire|soumissionnaire|fournisseur', FIELD = 'perimetre|marche|prestations?|champ|contrat|consultation|cadre|lot|mission|offre|projet';
const ACTOR = "equipes?|services?|directions?|centre de services|agents|personnels?|techniciens|collaborateurs|poles?|cellules?|departements?|ateliers?";
const REFUSED = '(?:demandee?s?|attendue?s?|exigee?s?|requis(?:e|es)?|souhaitee?s?|prevue?s?|necessaires?|inclus(?:e|es)?|compris(?:e|es)?|concernee?s?|obligatoires?|a prevoir|a chiffrer|a fournir)';
/**
 * Ce que le client écarte ou garde à sa charge : ni une exigence, ni un travail à chiffrer.
 * Une interdiction (« aucun accès direct ne sera accepté », « la sous-traitance est exclue ») reste une exigence.
 */
export const EXCLUDED = new RegExp([
  // « Toute demande hors contrat », « des prestations hors forfait » qualifient un cas ; elles n'écartent rien.
  `(?<!\\b(?:demandes?|prestations?|travaux|interventions?|depenses?|facturee?s?|realisee?s?|effectuee?s?|engagee?s?) )\\b(?:hors|en dehors) (?:du |de la |de ce |de |)(?:present |presente )?(?:${FIELD})\\b(?! et\\b)`,
  `\\bne (?:fait|font|fera|feront) (?:donc )?pas partie (?:du|de la|des|de l')`,
  `\\bexclue?s? (?:du |de la |de l'|de cette |de ce |des )\\s?(?:present |presente )?(?:${FIELD})\\b`,
  `(?<!\\b(?:tout|toute|tous|toutes) (?:les )?)\\b(?:serveurs?|applications?|sites?|postes?|bases?|modules?|etablissements?|reprise|formation|maintenance|support|hebergement|migration|materiels?|licences?|fourniture|interfaces?|environnements?|logiciels?|developpements?)\\b(?![^.;,]{0,40}\\bhors d)[^.;,]{0,60}\\b(?:est|sont|sera|seront) exclue?s?\\b`,
  `\\b(?:n'est|n'etait|ne sont|ne sera|ne seront) (?:donc |toutefois )?pas ${REFUSED}\\b`,
  `\\bil (?:n'est|ne sera|n'a ete) ${REFUSED} (?:ni|aucune?|pas)\\b`, `\\bpas (?:de |d')[^.;,]{2,60}? ${REFUSED}\\b`,
  // « Le client ne souhaite pas d'astreinte » écarte une prestation ; « ne souhaite pas d'interruption de service » pose une exigence.
  `\\b(?:${OWNER}) (?:ne |n')(?:souhaite|demande|attend|prevoit|retient)(?:nt)? (?:pas (?:de |d')|aucune? )(?!(?:interruption|coupure|perte|rupture|regression|arret|degradation|indisponibilite|retard|surcout|derive|modification|sous-traitance))`,
  `\\b(?:n'(?:entre|entrent|entrera|entreront) pas dans|ne releve(?:nt|ra|ront)? pas (?:de|du)) (?:le |la |l'|ce |cette )?\\s?(?:present |presente )?(?:${FIELD})\\b`,
  `\\b(?:${FIELD}) (?:ne |n')(?:comprend|comprendra|inclut|inclura|couvre|couvrira|comporte|comportera|prevoit)(?:nent|uent|nt)? (?:donc )?(?:pas|aucune?|ni)\\b`,
  `\\b(?:fait|font|fera|feront) l'objet d'une? (?:autre (?:marche|contrat|lot|consultation|accord)|(?:marche|contrat|lot|consultation|procedure|accord) (?:distincte?|separee?|a part|differente?|ulterieure?))`,
  `\\bcouvert\\w* par un (?:autre (?:contrat|marche|lot)|(?:contrat|marche|lot) (?:distinct|separe|existant|deja))`,
  `\\b(?:assuree?s?|realisee?s?|effectuee?s?|geree?s?|traitee?s?|conservee?s?) (?:deja )?(?:en interne\\b|par nos (?:propres )?(?:equipes?|services?|agents?|soins)\\b)`,
  `\\b(?:${SUPPLIER})s? (?:est|sont|sera|seront) dispense`, `\\b(?:${SUPPLIER})s? n'(?:a|ont|aura|auront) pas a\\b`,
  `\\b(?:n'est|ne sont|ne sera|ne seront) (?:donc |toutefois )?pas a la charge (?:du |de l'|des )\\s?(?:${SUPPLIER})`,
  `\\baucune? [^.;,]{2,80}? (?:n'est|ne sera|ne sont|n'a ete|ne doit etre|ne devra etre) (?:donc )?${REFUSED}\\b`,
  `\\b(?:est|sont|reste(?:nt|ra|ront)?|sera|seront|demeure(?:nt|ra|ront)?) (?:a la charge|sous la responsabilite|du ressort) (?:exclusive |exclusif )?(?:de |du |de la |des |de l'|d')\\s?(?:(?!${SUPPLIER})[^.,;]){0,40}?\\b(?:${OWNER})\\b`,
  `\\b(?:est|sont|reste(?:nt|ra|ront)?|sera|seront|demeure(?:nt|ra|ront)?) (?:assuree?s?|realisee?s?|effectuee?s?|menee?s?|geree?s?|fourni(?:e|s|es)?|pris(?:e|es)? en charge|traitee?s?|conservee?s?) par (?:le |la |les |l'|ses |son |sa |leurs? |nos |notre |une? |des )\\s?(?:(?:propres |autres )?(?:${ACTOR}) (?:[a-z]+ ){0,2}?(?:de la |de l'|du |des |de |d')\\s?)?(?:(?:${OWNER})\\b(?! d')|propres (?:equipes|moyens|services|agents)\\b)`,
  `\\b(?:${SUPPLIER})s? (?:n'est|ne sera|ne sont) pas (?:chargee?s?|responsables?|tenue?s?|concernee?s?)\\b`,
  `\\b(?:${SUPPLIER})s? (?:n'|ne )(?:assure|assurera|prend|prendra|realise|realisera|intervient|interviendra|gere|gerera|fournit|fournira|traite|traitera|aura|a) pas\\b(?! (?:acces|le droit|la possibilite|autorise|seule?s?\\b))(?![^.;]*\\b(?:sans|avant|apres|pendant|entre|en dehors|hors|le (?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|week-end|soir))\\b)`,
].join('|'));
/** « Les 140 serveurs sont gérés par la direction informatique » décrit la situation de départ. « Restera assurée par » fixe le partage du futur marché. */
export const PRESENT_STATE = /^(?!.*\b(?:reste\w*|demeure\w*|sera|seront|charge|responsabilite|hors|exclu\w*|pas|aucune?)\b).*\b(?:est|sont) (?:aujourd'hui |actuellement |a ce jour |deja )?(?:assuree?s?|realisee?s?|effectuee?s?|menee?s?|geree?s?|fourni(?:e|s|es)?|pris(?:e|es)? en charge|traitee?s?|conservee?s?)\b/, NOWADAYS = /\b(?:aujourd'hui|actuellement|a ce jour|jusqu'ici|jusqu'a present|historiquement)\b/;
/** Le client garde le travail, mais demande l'appui du prestataire : l'exigence demeure. */
export const ASSISTED = new RegExp(`\\b(?:avec|sous) (?:l'|le |la )?(?:assistance|appui|concours|aide|accompagnement|support|controle) (?:du |de l'|des )\\s?(?:${SUPPLIER})|\\b(?:${SUPPLIER})s? (?:en |y )?(?:assurant|realisant|exploitant|prenant|effectuant|conservant)\\b|\\b(?:${SUPPLIER})s? en (?:assure|realise|prend|effectue|garantit)\\w*\\b`);
/** « Doit former les agents, même lorsque leur présence n'est pas requise » : la demande reste une demande. */
export const OWED = /(?<!\bne )\b(?:doit|doivent|devra|devront)\b(?! pas\b)/;
/** Le prestataire décrit au présent : « le titulaire prend en charge la migration » engage autant que « devra prendre ». */
export const PROVIDER = new RegExp(`^(?:(?:le|la|l'|les|chaque)\\s?)?(?:futur\\w* )?(?:${SUPPLIER}|cocontractant|intervenant|consultant)s?\\b(?! (?:actuel|sortant|en place|historique|precedent|retenus?|selectionnes?|dispose|recevr|recoi|sera |seront |est inform|sont inform|dont|(?:est|sont) (?:remuner|pay|regl|indemnis|libre|autoris|habilit|accompagn|convi|invit|repute)|percoi|percev|beneficie|touche|facture))`);
export const DUTY = new RegExp(`\\bil (?:appartient|appartiendra|incombe|incombera|revient|reviendra) (?:au |a l'|a la |aux )\\s?(?:${SUPPLIER})`);
export const PERMISSIVE = /^.{0,70}\b(?:peut|peuvent|pourra|pourront|a la possibilite|est libre|sont libres|est invitee?|sont invitee?s?)\b/;
/** La solution décrite au présent dans un chapitre d'exigences : « le logiciel gère les congés ». */
export const CAPABILITY = /^(?:la|le|l'|les)\s?(?:futur\w* |nouvel\w* )?(?:solution|logiciel|application|outil|systeme|portail|plateforme|progiciel|module)s?(?! (?:actuel|existant|en place|historique|sortant))(?: [a-z'-]+){0,3}? (?:permet|gere|integre|propose|offre|comporte|comprend|affiche|calcule|archive|envoie|genere|trace|conserve|controle|alerte|notifie|produit|exporte|importe|supporte|respecte|garantit|assure|transmet|enregistre|detecte)(?:nt|ent)?\b/;
/** « L'application Hélios gère les abonnements depuis 2009 » décrit l'existant. */
export const LEGACY = /\bdepuis (?:le |l'|la |les |plus de |pres de |environ |une? |plusieurs )?(?:(?:19|20)\d\d|\d+ (?:ans?|annees?|mois)|dizaine|annees?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\b|\b(?:aujourd'hui|actuellement|a ce jour)\b|\ba ete (?:developpe|mis\w* en (?:service|production)|deploye)/;
/** « L'usager pourra payer en ligne » décrit une fonction attendue ; « la solution pourra proposer » reste une possibilité. */
export const USER_CAN = new RegExp(`^(?!(?:(?:la|le|l'|les|chaque|tout|un|une)\\s?)?(?:solution|application|outil|systeme|portail|plateforme|logiciel|offre|marche|visite|variante|${SUPPLIER}|client\\b|acheteur|maitre|pouvoir|commission|jury|des? ))[a-z][a-z' -]{2,45}? (?:pourra|pourront) (?!etre\\b|demander|exiger|decider|resilier|notifier|modifier le marche)[a-z]{3,}(?:er|ir|re)\\b`);
/** Un travail au passif, daté ou cadencé : « la paie est virée le 28 de chaque mois au plus tard ». */
export const TIMED = /\b(?:est|sont) [a-z]{3,}(?:e|ee|es|ees|is|ise|ises|it|ite|ites|its|u|ue|us|ues|t)\b[^.]*\b(?:au plus tard|dans un delai|sous \d|avant le \d|de chaque mois|chaque (?:jour|semaine|mois|trimestre|annee)|pendant (?:\d+|une?|deux|trois|quatre|cinq|six|sept|huit|dix|douze|vingt|trente)\b)/;
/** « Les 45 gestionnaires seront formés », « une documentation sera remise » : le futur passif engage, sauf quand le client ou la procédure en est le sujet. */
export const FUTURE_PASSIVE = new RegExp(`^(?!(?:(?:les?|la|l'|ces?|cette|tous? les?|toutes les)\\s?)?(?:candidats?|soumissionnaires?|offres?|plis?|candidatures?|reponses?|questions?|marches?|contrats?|prix|paiements?|penalites?|factures?|acomptes?|avances?|criteres?|titulaires?|prestataires?)\\b)(?!.*\\bpar (?:le |la |les |l'|ses |son )\\s?(?:[a-z' -]{0,30})\\b(?:${OWNER})\\b).*\\b(?:sera|seront) (?:egalement |aussi |ensuite |systematiquement )?[a-z]{3,}(?:e|ee|es|ees|is|ise|ises|it|ite|ites|its|u|ue|us|ues|ert|erts|erte|ertes)\\b`);
/** « Le délai de réponse aux questions des salariés est de 2 jours ouvrés » : un engagement, même sans « doit ». */
export const DELAY = /\bdelais? (?:maximal |maximum |maximaux |moyen |cible )?(?:de |d')[^.;]{3,70}? (?:est|sont|n'excede\w*|ne depasse\w*)\b/;
/** Chapitres où une phrase descriptive décrit du travail attendu. */
export const WORK_CHAPTER = /exigences?|besoins?|accompagnement|deploiement|formations?\b|reprises?\b|specifications?|perimetre|prestations?|services?\b|missions?|fonctionnalites?|travaux|externalisation|attendus?|cahier des charges|description/;
/** « La remise, initialement fixée au 12 mars, est reportée au 19 mars » : la dernière date fait foi. */
export const POSTPONED = /\b(?:report\w*|repousse\w*|decale\w*|initialement|prolonge\w*|au lieu du|remplace\w*)\b/;

/**
 * En français administratif, l'obligation s'écrit au futur : « le titulaire formera 60 agents ». Formes de la troisième personne,
 * hors mots qui se terminent de la même façon.
 */
export const FUTURE_VERB = /\b(?!extra|contra|camera|opera|ultra|infra|intra|supra|pourra|ouvrira droit)[a-z]{2,}(?:e|i|d|t|v|u)r(?:a|ont)\b/;
/** Ce que l'acheteur fera lui-même, ou le déroulement de la procédure, n'engage pas le candidat. */
export const BUYER_ACTION = /^(?:la|le|l'|les)\s?(?:ville|client|acheteur|maitre d'ouvrage|maitrise d'ouvrage|pouvoir adjudicateur|collectivite|commune|metropole|region|departement|regie|banque|cooperative|mutuelle|syndicat|direction|commission|jury|marche|offres?|plis?|candidatures?|candidats? (?:retenus?|selectionnes?)|dialogue|negociation|analyse des offres)\b|\b(?:par|avec) (?:la commission|le jury|l'acheteur|le pouvoir adjudicateur)\b/;

/** Formulations floues : ce qui manque pour s'engager, et la question à poser. */
export const VAGUE: { re: RegExp; what: string; ask: string }[] = [
  { re: /dans les meilleurs delais|dans un delai raisonnable|delai adapte|rapidement/, what: 'Délai non chiffré', ask: 'Quel délai maximal, en heures ou en jours ouvrés, est attendu ?' },
  { re: /en temps reel/, what: '« Temps réel » non quantifié', ask: 'Quel délai maximal entre l’événement et son affichage est accepté ?' },
  { re: /\b(etc\.?|et autres)\b|(?<!pas )\bnotamment\b/, what: 'Liste ouverte', ask: 'La liste est-elle exhaustive ? Sinon, quels éléments faut-il ajouter au périmètre ?' },
  { re: /a definir|a preciser|sera precise ulterieurement|sera communique/, what: 'Point renvoyé à plus tard', ask: 'À quelle date ce point sera-t-il précisé, et sur quelle hypothèse chiffrer d’ici là ?' },
  { re: /si necessaire|le cas echeant|en tant que de besoin|selon les besoins/, what: 'Prestation conditionnelle', ask: 'Dans quels cas et pour quel volume annuel cette prestation est-elle attendue ?' },
  { re: /etat de l'art|performante?s?\b|intuiti(f|ve)|ergonomique|convivial|moderne\b|de qualite\b/, what: 'Critère subjectif', ask: 'Sur quel indicateur mesurable ce point sera-t-il vérifié en recette ?' },
  { re: /ou equivalent/, what: 'Équivalence à démontrer', ask: 'Quels éléments seront acceptés comme preuve d’équivalence ?' },
];

/** Noms comptés dans les dossiers, ramenés à des inducteurs de charge. Ordre : du plus précis au plus général. */
export const VOLUME_NOUNS: [RegExp, string, string][] = [
  [/^applications? critiques?/, 'applications_critiques', 'Applications critiques'], [/^applications?/, 'applications', 'Applications'],
  [/^(serveurs? virtuels?|serveurs?|vm\b|machines? virtuelles?)/, 'serveurs', 'Serveurs'], [/^bases? (de donnees )?oracle/, 'bases_oracle', 'Bases Oracle'], [/^bases? (de donnees )?sql server/, 'bases_sqlserver', 'Bases SQL Server'],
  [/^bases? (?:de donnees )?postgres\w*/, 'bases_postgresql', 'Bases PostgreSQL'], [/^bases? (?:de donnees )?(?:mysql|mariadb)/, 'bases_mysql', 'Bases MySQL'], [/^bases? de donnees/, 'bases', 'Bases de données'], [/^bases? metier/, 'bases', 'Bases métier'], [/^environnements?/, 'environnements', 'Environnements'],
  [/^incidents? (?:(?:par|\/) (?:mois|an|semaine)|mensuels?|annuels?)/, 'incidents_mois', 'Incidents par mois'], [/^(?:demandes?(?: de service)?|tickets?) (?:(?:par|\/) (?:mois|an|semaine)|mensuel(?:le)?s?|annuel(?:le)?s?)/, 'demandes_mois', 'Demandes par mois'],
  [/^(utilisateurs?\b(?! simultan)|techniciens?|collaborateurs?|agents?|salaries|employes?|soignants?|enseignants?|analystes?|adherents?|personnes)/, 'utilisateurs', 'Utilisateurs'], [/^(sites?|depots?|agences?|etablissements?)/, 'sites', 'Sites'],
  [/^bulletins?( de paie)? (par|\/) mois/, 'bulletins_mois', 'Bulletins de paie par mois'], [/^(rapports?|tableaux de bord)( reglementaires?)?/, 'rapports', 'Rapports'], [/^(interfaces?|flux)/, 'interfaces', 'Interfaces'], [/^(comptes? rendus?|enregistrements?|documents?)/, 'enregistrements', 'Enregistrements à reprendre'],
];

/** Systèmes et technologies nommés, repris dans les intitulés de tâches et de lots. */
export const SYSTEMS: [RegExp, string][] = [
  [/carl source/, 'GMAO Carl Source'], [/arcgis/, 'SIG ArcGIS'], [/s\/4hana/, 'SAP S/4HANA'], [/\bsap\b(?! s\/4)/, 'SAP'], [/e-business suite|\bebs\b/, 'Oracle E-Business Suite'], [/peoplesoft/, 'PeopleSoft'], [/oracle (fusion|hcm)/, 'Oracle Fusion'],
  [/salesforce/, 'Salesforce'], [/servicenow/, 'ServiceNow'], [/entra id|azure ad/, 'Entra ID'], [/franceconnect/, 'FranceConnect'], [/ciril/, 'Ciril Finances'], [/chorus pro/, 'Chorus Pro'], [/payfip/, 'PayFiP'], [/berger.levrault/, 'Berger-Levrault'], [/active directory/, 'Active Directory'], [/dynamics/, 'Microsoft Dynamics'], [/workday/, 'Workday'], [/maximo/, 'IBM Maximo'], [/jira/, 'Jira'], [/sharepoint/, 'SharePoint'],
];
export const TECHNOLOGIES: [RegExp, string][] = [
  [/\baws\b|amazon web/, 'AWS'], [/\bazure\b/, 'Azure'], [/\bgcp\b|google cloud/, 'Google Cloud'], [/\boci\b|oracle cloud/, 'OCI'], [/kubernetes|\bk8s\b/, 'Kubernetes'], [/openshift/, 'OpenShift'], [/docker/, 'Docker'], [/terraform/, 'Terraform'], [/ansible/, 'Ansible'],
  [/gitlab/, 'GitLab CI'], [/jenkins/, 'Jenkins'], [/argo ?cd/, 'ArgoCD'], [/github actions/, 'GitHub Actions'], [/prometheus/, 'Prometheus'], [/grafana/, 'Grafana'], [/vmware|vsphere/, 'VMware'], [/proxmox/, 'Proxmox'], [/linux/, 'Linux'], [/windows server/, 'Windows Server'],
  [/sql server/, 'SQL Server'], [/postgres/, 'PostgreSQL'], [/mysql/, 'MySQL'], [/mongodb/, 'MongoDB'], [/oracle(?! (e-business|fusion|hcm|cloud))/, 'Oracle Database'], [/databricks/, 'Databricks'], [/snowflake/, 'Snowflake'], [/power bi/, 'Power BI'], [/kafka/, 'Kafka'], [/spark/, 'Spark'],
  [/\bjava\b/, 'Java'], [/\.net\b|c#/, '.NET'], [/python/, 'Python'], [/\breact\b/, 'React'], [/angular/, 'Angular'], [/\bphp\b/, 'PHP'], [/node\.?js/, 'Node.js'], [/flutter/, 'Flutter'], [/kotlin/, 'Kotlin'], [/swift\b/, 'Swift'], [/finops/, 'FinOps'], [/\bfortinet\b/, 'Fortinet'], [/\bcisco\b/, 'Cisco'],
  [/architecture reseau/, 'Architecture réseau'], [/securite cloud/, 'Sécurité cloud'],
];
export const CERTIFICATIONS: [RegExp, string][] = [
  [/iso ?27001/, 'ISO 27001'], [/iso ?20000/, 'ISO 20000'], [/iso ?9001/, 'ISO 9001'], [/\bhds\b/, 'HDS'], [/secnumcloud/, 'SecNumCloud'], [/solutions architect professional/, 'AWS Solutions Architect Professional'], [/solutions architect/, 'AWS Solutions Architect'],
  [/\bcka\b/, 'CKA'], [/\bcissp\b/, 'CISSP'], [/\bitil\b/, 'ITIL'], [/\bpmp\b/, 'PMP'], [/prince ?2/, 'PRINCE2'], [/az-305|azure solutions architect/, 'Azure Solutions Architect'], [/togaf/, 'TOGAF'],
];
export const LANGUAGES: [RegExp, string][] = [[/anglais|english/, 'Anglais'], [/allemand/, 'Allemand'], [/espagnol/, 'Espagnol'], [/italien/, 'Italien'], [/portugais/, 'Portugais'], [/arabe/, 'Arabe'], [/francais/, 'Français']];
