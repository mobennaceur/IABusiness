/** Lexiques du moteur de règles. Termes sur texte normalisé (minuscules sans accents) ; « * » laisse la fin du mot libre. */
import type { Category } from '@shared/domain.ts';

export type Topic =
  | 'mobile'
  | 'applicatif'
  | 'ux'
  | 'integration'
  | 'data'
  | 'ia'
  | 'reprise'
  | 'cloud'
  | 'conteneurs'
  | 'infra'
  | 'reseau'
  | 'bdd'
  | 'continuite'
  | 'securite'
  | 'identite'
  | 'conformite'
  | 'recette'
  | 'changement'
  | 'deploiement'
  | 'gouvernance'
  | 'supervision'
  | 'support'
  | 'exploitation'
  | 'reversibilite'
  | 'transition'
  | 'performance'
  | 'environnement';

/** Sujets reconnus, avec l'activité du cabinet qui les traite. */
export const TOPICS: Record<Topic, { label: string; activity: string; terms: string[] }> = {
  mobile: {
    label: 'Mobilité',
    activity: 'mobile',
    terms: [
      'mobile',
      'smartphone',
      'tablette',
      'android',
      'ios',
      'terminal',
      'terminaux',
      'hors connexion',
      'sans connexion',
      'hors ligne',
      'offline',
      'qr code',
      'nfc',
      'notification push',
      'mdm',
    ],
  },
  applicatif: {
    label: 'Développement applicatif',
    activity: 'developpement',
    terms: [
      'application',
      'portail',
      'interface web',
      'module',
      'fonctionnalite',
      'saisie',
      'ecran',
      'formulaire',
      'developpement',
      'java',
      '.net',
      'react',
      'angular',
      'php',
      'python',
      'microservice',
      'export',
      'workflow',
      'planning des',
    ],
  },
  ux: {
    label: 'Expérience utilisateur',
    activity: 'amoa',
    terms: ['ergonomi*', 'experience utilisateur', 'ux', 'maquette', 'accessibilite', 'rgaa', 'glisser-deposer', 'parcours utilisateur'],
  },
  integration: {
    label: 'Intégration',
    activity: 'architecture',
    terms: [
      'api',
      'interface avec',
      'interfaces',
      'echanger avec',
      'echanges',
      'interoperab*',
      'integration',
      'esb',
      'webservice',
      'web service',
      'connecteur',
      'erp',
      'sap',
      'gmao',
      'crm',
      'edi',
      'flux',
      "systeme d'information geographique",
      'arcgis',
      'servicenow',
      'salesforce',
    ],
  },
  data: {
    label: 'Données et décisionnel',
    activity: 'data',
    terms: [
      'tableau de bord',
      'tableaux de bord',
      'decisionnel',
      'reporting',
      'indicateurs de pilotage',
      'entrepot de donnees',
      'infocentre',
      'datalake',
      'data lake',
      'lakehouse',
      'databricks',
      'snowflake',
      'power bi',
      'etl',
      'rapport reglementaire',
      'rapports reglementaires',
      'plateforme de donnees',
      'qualite des donnees',
      'analystes',
    ],
  },
  ia: {
    label: 'Intelligence artificielle',
    activity: 'data',
    terms: [
      'intelligence artificielle',
      'machine learning',
      'apprentissage automatique',
      'predicti*',
      'prediction',
      'modele de prediction',
      'fraude',
      'llm',
      'ia generative',
      'reconnaissance vocale',
      'commande vocale',
    ],
  },
  reprise: {
    label: 'Reprise et migration de données',
    activity: 'data',
    terms: [
      'reprendra les donnees',
      'reprendre les donnees',
      'reprise des donnees',
      'reprise de donnees',
      'reprise de',
      'historique',
      'migration',
      'migrer',
      'bascule',
    ],
  },
  cloud: {
    label: 'Cloud',
    activity: 'cloud',
    terms: [
      'cloud',
      'aws',
      'azure',
      'gcp',
      'oci',
      'heberg*',
      'saas',
      'paas',
      'iaas',
      'centre de donnees',
      'centres de donnees',
      'datacenter',
      'finops',
      'infrastructure as code',
      'terraform',
    ],
  },
  conteneurs: {
    label: 'Conteneurs et DevOps',
    activity: 'cloud',
    terms: [
      'kubernetes',
      'openshift',
      'conteneur',
      'docker',
      'devops',
      'ci/cd',
      'gitlab',
      'jenkins',
      'argocd',
      'chaine de deploiement',
      'chaines de deploiement',
      'gitops',
    ],
  },
  infra: {
    label: 'Systèmes et virtualisation',
    activity: 'cloud',
    terms: ['serveur', 'vmware', 'vsphere', 'proxmox', 'hyper-v', 'virtualis*', 'windows server', 'linux', 'stockage', 'infrastructure'],
  },
  reseau: {
    label: 'Réseau',
    activity: 'cloud',
    terms: [
      'infrastructure reseau',
      'equipements reseau',
      'architecture reseau',
      'un reseau de',
      'reseau local',
      'vpn',
      'firewall',
      'pare-feu',
      'lan',
      'wan',
      'sd-wan',
      'wifi',
      'bande passante',
    ],
  },
  bdd: {
    label: 'Bases de données',
    activity: 'exploitation',
    terms: ['base de donnees', 'bases de donnees', 'oracle', 'sql server', 'postgresql', 'mysql', 'mongodb', 'dba', 'dataguard'],
  },
  continuite: {
    label: 'Continuité et reprise d’activité',
    activity: 'cloud',
    terms: ["reprise d'activite", 'continuite', 'pra', 'pca', 'rto', 'rpo', 'haute disponibilite', 'sauvegarde', 'restauration', 'sinistre'],
  },
  securite: {
    label: 'Sécurité',
    activity: 'cybersecurite',
    terms: [
      'securite',
      'chiffrement',
      'chiffree',
      'vulnerabilite',
      'intrusion',
      'pentest',
      'iso 27001',
      'secnumcloud',
      'siem',
      'soc',
      'journalisation',
      'correctif',
      'anssi',
      'effacable',
      'cybersecurite',
      'confidentialite',
      "plan d'assurance securite",
    ],
  },
  identite: {
    label: 'Identités et accès',
    activity: 'cybersecurite',
    terms: [
      'authentification',
      'multifacteur',
      'mfa',
      'sso',
      'franceconnect',
      'annuaire',
      'entra id',
      'active directory',
      'habilitation',
      'iam',
      'saml',
      'openid',
      'gestion des acces',
    ],
  },
  conformite: {
    label: 'Conformité réglementaire',
    activity: 'cybersecurite',
    terms: [
      'rgpd',
      'donnees personnelles',
      'donnees de sante',
      'informations de sante',
      'mineurs',
      'hds',
      "analyse d'impact",
      'cnil',
      'nis2',
      'nis 2',
      'dora',
      'pci',
      'reglementaire',
      'territoire francais',
      'union europeenne',
      'souverain*',
    ],
  },
  recette: {
    label: 'Recette et qualité',
    activity: 'qualite',
    terms: [
      'recette',
      'test',
      'anomalie',
      'qualification',
      'verification de service',
      'vsr',
      "plan d'assurance qualite",
      'proces-verb*',
      'non-regression',
      'performance et charge',
    ],
  },
  changement: {
    label: 'Accompagnement au changement',
    activity: 'amoa',
    terms: [
      'formation',
      'former',
      'formera',
      'formeront',
      'forme les',
      'forme des',
      'forment les',
      'forment des',
      'sont formes',
      'seront formes',
      'etre formes',
      'assistance renforcee',
      'accompagnement au changement',
      'conduite du changement',
      'support de formation',
      'supports de formation',
      'e-learning',
      'prise en main',
      'communication interne',
    ],
  },
  deploiement: {
    label: 'Déploiement',
    activity: 'amoa',
    terms: ['deploiement', 'pilote', 'mise en service', 'mise en production', 'generalisation', 'deux premieres semaines'],
  },
  gouvernance: {
    label: 'Gouvernance',
    activity: 'amoa',
    terms: [
      'comite',
      'gouvernance',
      'comitologie',
      'copil',
      'coproj',
      "rapport d'activite",
      'directeur de projet',
      'chef de projet',
      'interlocuteur unique',
      'responsable de service',
      'instance',
    ],
  },
  supervision: {
    label: 'Supervision',
    activity: 'exploitation',
    terms: ['supervision', 'monitoring', 'alerte', 'observabilite', 'metrologie', 'prometheus', 'grafana'],
  },
  support: {
    label: 'Support et maintenance',
    activity: 'exploitation',
    terms: [
      'le support',
      'support technique',
      'support utilisateur',
      'support applicatif',
      'support de niveau',
      'incident',
      'astreinte',
      'maintenance corrective',
      'maintenance evolutive',
      'centre de services',
      'niveau 1',
      'niveau 2',
      'niveaux 2',
      'niveau 3',
      'garantie',
      'tma',
      'mco',
      'plage de service',
      'demande de service',
      'demandes de service',
      'demande de changement',
      'demandes de changement',
    ],
  },
  exploitation: {
    label: 'Exploitation',
    activity: 'exploitation',
    terms: ['exploitation', 'infogerance', 'ordonnancement', 'correctifs de securite', 'administrer', 'patch', 'maintien en condition'],
  },
  reversibilite: { label: 'Réversibilité', activity: 'exploitation', terms: ['reversibilite', 'transfert de competences', 'sortie de contrat'] },
  transition: {
    label: 'Prise en charge',
    activity: 'exploitation',
    terms: [
      'prise en charge du service',
      'periode de prise en charge',
      'prestataire sortant',
      'transition',
      'transfert de connaissances',
      'plan de prise en charge',
    ],
  },
  performance: {
    label: 'Performance',
    activity: 'architecture',
    terms: ['temps de reponse', 'performance', 'montee en charge', 'temps reel', 'scalab*', 'charge utilisateur', 'utilisateurs simultanes'],
  },
  environnement: {
    label: 'Responsabilité environnementale',
    activity: 'amoa',
    terms: ['environnemental*', 'empreinte carbone', 'sobriete', 'rse', 'numerique responsable'],
  },
};
export const ACTIVITY_KEYS = [
  'architecture',
  'developpement',
  'mobile',
  'cloud',
  'data',
  'cybersecurite',
  'amoa',
  'qualite',
  'exploitation',
] as const;

/** Indices de catégorie : poids 2 pour un terme propre à la catégorie, 1 pour un terme partagé. */
export const CATEGORY_TERMS: Partial<Record<Category, [string, number][]>> = {
  securite: [
    ['authentification', 4],
    ['mot de passe', 2],
    ['multifacteur', 2],
    ['chiffrement', 2],
    ['chiffree', 2],
    ['intrusion', 2],
    ['vulnerabilite', 2],
    ['iso 27001', 2],
    ['secnumcloud', 2],
    ['habilitation', 2],
    ['securite', 2],
    ['correctifs de securite', 2],
    ["test d'intrusion", 4],
    ['analyse de risques', 4],
    ['effacable', 2],
    ['confidentialite', 1],
    ['journalisation', 1],
    ['annuaire', 1],
  ],
  reglementaire: [
    ['rgpd', 3],
    ['donnees personnelles', 3],
    ["analyse d'impact", 4],
    ['hds', 3],
    ['donnees de sante', 3],
    ['informations de sante', 3],
    ['mineurs', 3],
    ['nis2', 3],
    ['nis 2', 3],
    ['dora', 3],
    ['solvabilite ii', 3],
    ['secret medical', 3],
    ['cnil', 3],
    ['rgaa', 3],
    ['territoire francais', 2],
    ['reglementaire', 1],
    ['norme', 1],
  ],
  sla: [
    ['disponibilite mensuelle', 3],
    ['taux de disponibilite', 3],
    ["prise en charge d'un incident", 3],
    ['pris en charge en moins', 3],
    ['retablissement', 2],
    ['retabli', 3],
    ['incident bloquant', 1],
    ['penalite', 2],
    ['astreinte', 2],
    ['plage de service', 3],
    ['gti', 3],
    ['gtr', 3],
    ['rto', 2],
    ['rpo', 2],
    ['taux de respect', 2],
    ['prise en compte', 2],
    ['meilleurs delais', 1],
    ['7 jours sur 7', 2],
    ['24 heures sur 24', 2],
    ['support doit etre assure', 2],
    ['niveau de service', 2],
    ['garantie', 2],
  ],
  architecture: [
    ['architecture', 2],
    ['heberg*', 3],
    ['kubernetes', 2],
    ['conteneur', 2],
    ['cloud', 2],
    ['infrastructure as code', 2],
    ['environnements', 1],
    ['on-premise', 2],
    ['union europeenne', 1],
    ['centre de donnees', 1],
    ['centres de donnees', 1],
    ["reprise d'activite", 2],
    ['haute disponibilite', 2],
    ['microservice', 2],
  ],
  technique: [
    ['cmdb', 2],
    ['api', 2],
    ['echanger avec', 2],
    ['echanges', 1],
    ['integration', 2],
    ['interface avec', 2],
    ['base de donnees', 1],
    ['bases de donnees', 1],
    ['serveur', 1],
    ['reprise de', 1],
    ['historique', 1],
    ['compatib*', 2],
    ['protocole', 2],
    ['format', 1],
    ['langage', 2],
    ['sauvegarde', 2],
    ['supervision', 2],
    ['administrer', 1],
    ['oracle', 1],
    ['temps de reponse', 2],
  ],
  fonctionnel: [
    ['permettre', 2],
    ['consulter', 2],
    ['saisir', 2],
    ['saisie', 1],
    ['afficher', 2],
    ['visualiser', 2],
    ['notifier', 2],
    ['alerte', 1],
    ['tableaux de bord', 2],
    ['rechercher', 1],
    ['gerer', 1],
    ['joindre', 2],
    ['export', 1],
    ['utilisateur', 1],
    ['technicien', 1],
    ['portail', 2],
    ['application mobile', 2],
    ['sans connexion', 2],
    ['guider', 1],
    ['lecture des', 1],
    ['presenter un planning', 2],
    ['modele de prediction', 2],
    ['detecter', 1],
  ],
  planning: [
    ['demarre le', 3],
    ['demarrage le', 3],
    ['calendrier', 2],
    ['au plus tard le', 3],
    ['mise en service', 1],
    ['duree maximale', 3],
    ['duree du projet', 3],
    ['delai global', 3],
    ['delai de realisation', 3],
    ['jalon', 2],
    ['pilote est attendu', 3],
    ['date limite', 3],
    ['auditionnes', 3],
    ['soutenance', 3],
    ['periode de prise en charge dure', 3],
    ['prise en charge du service', 3],
    ['transition dure', 3],
  ],
  contractuel: [
    ['conclu a prix', 5],
    ['prix global et forfaitaire', 4],
    ['prix unitaires', 3],
    ['revision des prix', 5],
    ['prix sont revis*', 5],
    ['prix sont fermes', 5],
    ['prix fermes', 4],
    ['prix est ferme', 5],
    ['propriete intellectuelle', 5],
    ['cession des droits', 5],
    ["droits d'auteur", 4],
    ['resiliation', 5],
    ['resilie', 4],
    ['delai de paiement', 5],
    ['delai global de paiement', 5],
    ['reconductible', 4],
    ['renouvelable', 2],
    ['duree du marche', 4],
    ['duree du contrat', 4],
    ['validite des offres', 5],
    ['restent valables', 4],
    ['retenue de garantie', 5],
    ['cautionnement', 5],
    ['ccag', 3],
    ['garantie bancaire', 6],
    ['garantie a premiere demande', 6],
    ['reversibilite', 3],
    ['tribunal', 4],
    ['sous-traitance', 3],
    ['preavis', 5],
    ['jours fin de mois', 5],
    ['nous payons', 5],
    ['facturation est', 5],
    ['interdisent de solliciter', 6],
    ['resultats des travaux', 3],
    ['tarifs sont fermes', 5],
    ['fermes pendant', 4],
    ['retenue de', 2],
  ],
  organisation: [
    ['niveaux 2 et 3', 3],
    ['niveaux 1', 2],
    ['tableau de bord mensuel', 4],
    ['rapport mensuel', 4],
    ['compte rendu', 3],
    ['comptes rendus', 3],
    ['comite', 3],
    ['gouvernance', 3],
    ["rapport d'activite", 2],
    ['responsable de service', 3],
    ['interlocuteur', 2],
    ['directeur de projet', 1],
    ['designe un', 2],
    ['formation', 4],
    ['former', 3],
    ['formera', 4],
    ['formeront', 4],
    ['forme les', 4],
    ['forment les', 4],
    ['seront formes', 4],
    ['assistance renforcee', 3],
    ['accompagnement au changement', 3],
    ['processus', 1],
    ['restitues dans', 1],
    ['present sur le site', 2],
  ],
  competence: [
    ['competences', 3],
    ['cv', 2],
    ['experience minimale', 3],
    ["ans d'experience", 3],
    ['certification attendue', 3],
    ['anglais', 2],
    ['certifie', 1],
    ['profil', 2],
    ['une experience du', 3],
    ['justifiant', 1],
  ],
  livrable: [
    ['livrable', 3],
    ['attestation', 4],
    ['le candidat joint', 4],
    ['le memoire', 3],
    ['il comporte', 2],
    ['pieces a fournir', 3],
    ["dossier d'architecture", 2],
    ["plan d'assurance", 2],
    ['cahier de recette', 2],
    ["dossier d'exploitation", 2],
    ['doit remettre', 2],
    ['supports de formation', 1],
    ['doit fournir', 1],
    ['memoire technique', 2],
    ['dpgf', 2],
    ['cadre de reponse', 2],
    ['plan de reversibilite', 4],
    ['bordereau', 2],
    ['chiffrer separement', 2],
    ['references de projets', 2],
  ],
};
export const SECTION_HINTS: [RegExp, Category][] = [
  [
    /^[\d. ]*(?:hors (?:du )?(?:perimetre|marche|contrat|lot|forfait)|exclusions?|non (?:inclus|compris|couvert)\w*|(?:prestations?|travaux|elements?|sujets?) (?:qui n'entrent pas|qui ne relevent pas)|prestations? (?:exclues?|non comprises?|hors)|elements? exclus|limites? (?:du perimetre|de fourniture|de prestations?)|(?:a|reste a) la charge du? (?:client|l'acheteur|maitre)|ce qui (?:n'est pas|n'entre pas|ne releve pas|ne fait pas partie|n'est|est exclu|reste)|ce que nous ne)/,
    'exclusion',
  ],
  // Les pièces que le client remet au candidat : une liste à lire, rien à produire.
  [
    /\b(?:contenu|composition|consistance|pieces?|documents?|obtention|retrait|mise a disposition)\b.{0,30}\b(?:dossier (?:de|des) (?:la )?consultations?|dce)\b|^(?:le )?dossier de consultation$|documents? (?:remis aux candidats|mis a (?:la )?disposition)/,
    'contexte',
  ],
  [
    /livrable|pieces? (?:a |exigees|demandees|constitutives|du dossier)|documents? (?:a (?:remettre|fournir|joindre|produire)|demandes|exiges)|composition (?:du |de l'|de la )\s?(?:dossier|offre|reponse|pli)|presentation (?:de l'offre|des (?:candidatures|offres|plis|dossiers))|reponse attendue|(?:contenu|plan|composition) (?:du |de l'|de la |de votre |des )\s?(?:dossier|offre|reponse|memoire|pli|proposition)s?|dossier (?:de (?:reponse|candidature)|a (?:remettre|fournir|deposer|transmettre|constituer))|(?:attend\w*|demand\w*|devez|fournir|joindre) (?:dans |a |avec )(?:votre|la|une) (?:retour|reponse|offre|proposition|dossier)|^(?:votre|la|l'|l) ?(?:reponse|offre|proposition|candidature)$|^(?:reponses?|offres?|candidatures?)$|comment (?:nous )?repondre|elements? (?:a fournir|attendus|de reponse)|modalites de (?:reponse|remise)/,
    'livrable',
  ],
  [
    /critere|jugement|notation|attribution|\bchoix (?:du |de l'|des )\s?(?:prestataire|titulaire|candidat|fournisseur|attributaire|laureat|offre)s?\b|comment (?:nous |on )?(?:choisi|juge|select|retien|not)|selection des (?:offres|candidats?)|evaluation des (?:offres|reponses)/,
    'critere',
  ],
  [
    /niveaux? de service|\bslas?\b|engagements?|penalit|indicateurs|delais? (?:d'intervention|de (?:retablissement|prise en (?:charge|compte)|reponse|resolution|traitement|correction))|(?:temps|garanties?) de (?:reponse|retablissement|intervention)|\bdisponibilites?\b|plages? (?:de service|horaires?)/,
    'sla',
  ],
  [/securite/, 'securite'],
  [/rgpd|\breglement(?! de (?:la )?consultation)|(?<!(?:matrice|grille|tableau|cadre|etat|fichier)s? (?:de |des )?)conformite/, 'reglementaire'],
  [
    /objectif|enjeu|finalite|ce que (?:nous attendons|le client attend|l'on attend) (?:du projet|de ce projet|de la demarche)|\bambitions?\b/,
    'objectif',
  ],
  [
    /contexte|presentation (de|du) (la|l|client|groupe|entreprise|projet)|^[\d. ]*presentation( generale)?$|introduction|preambule|situation (?:actuelle|existante|de depart)|^situation$|etat des lieux|^constats?$|existant\b|\bou en (?:est|sont|sommes)|\bavancement\b|point d'etape|qui (?:sommes[- ]nous|est|nous sommes)|^(?:le |la |l'|notre |nos )\s?(?:groupe|societe|entreprise|etablissement|organisation|maison|metiers?|activites?|chiffres?(?: cles)?)$|a propos d|historique/,
    'contexte',
  ],
  [
    /(?:cadre|conditions?|dispositions|clauses|modalites) (?:contractuel|financier|administrati|particulier|de facturation)\w*|^(?:le )?(?:contrat|marche|prix|facturation)$|\b(?:prix et|facturation et|conditions? de)\s(?:facturation|paiement|reglement)/,
    'contractuel',
  ],
  [/calendrier|planning|deroulement|delais?/, 'planning'],
  [/hebergement|architecture/, 'architecture'],
  [/integration|technique|interfaces?/, 'technique'],
  [/fonctionnel|application|portail|tableaux de bord/, 'fonctionnel'],
  [/gouvernance|comitologie|pilotage|organisation|(?:conduite|suivi) d(?:u|e) (?:projet|marche|service)|equipe projet/, 'organisation'],
  [/equipe|profil|competence|\bmissions?\b/, 'competence'],
];

export const MANDATORY =
  /\b(non negociables?|doit|doivent|devra|devront|est tenue? (de|d')|sont tenus|s'engage|obligatoire(ment|s)?|imperati(f|ve|vement|fs)|exigee?s?|est requise?|sont requis(es)?|indispensables?|primordiale?s?|imposee?s?|(est|sont) a la charge|(?<!\breste )(est|sont) a (?!noter|venir|savoir|craindre|souligner)[a-z]{3,}(?:er|ir|re)|(est|sont) demandee?s?|est attendue?|ne peu(t|vent) (etre )?(inferieure?s?|superieure?s?|exceder|depasser)|ne (depasse|excede)(nt)? pas|(le candidat|le memoire( technique)?|l'offre|la reponse|le dossier de reponse|il|elle) (joint|comporte|comprend|precise|indique|detaille|contient|presente|decrit)|sont attendu(e)?s|shall|must|il est demande|sera (hebergee?|realisee?|livree?|assuree?)|assurera|fait partie de la prestation|le prestataire (assure|remet|designe|organise|fournit|realise)|le titulaire (assure|remet|designe|organise|fournit|realise)|le candidat (presentera|fournit|remet))\b/;
export const DESIRED =
  /^options? ?:|\b((?<!\bqui (?:le |la |les |en |y )?)souhait(e|ee|es|ees|able|ables|ons|erions|erait|eraient)|appreci(?:erait|(?:e|ee|es|ees)(?! (?:au regard|au vu|sur la base|sur le|en fonction|selon|globalement|d'apres|application par)))|encouragee?s?|(?:regardee?s?|vue?s?|examinee?s?|accueillie?s?) (?:tres )?favorablement|aiderai(?:t|ent)|un plus(?=\s*(?:[,.;:)]|$))|pourra|pourrait|idealement|serait un plus|est un plus|(?:constitu\w+|represent\w+) un (?:plus|avantage)|un (?:(?:vrai|reel|serieux|gros|petit|grand) )?(?:atout|avantage|bonus)|un (?:vrai|reel|serieux|gros|petit) plus|de preference|prefer(?:er(?:ions|ait|ons)|ons|ence)|l'ideal (?:est|serait)|dans l'ideal|(?:aimeri|appreci?eri|serions interess|serait interess)\w*|(?:nous |m')\s?interesse(?:nt|rait|raient)? (?:beaucoup|fortement|particulierement|vivement)|(?:nous |me |lui )?facilit(?:erait|eraient|era) (?:la vie|les choses|la tache)|c'\s?est encore mieux|ce serait (?:bien|mieux|ideal|parfait|appreciable)|si possible|dans la mesure du possible|(?:est|serait|sera|sont|seraient|seront) (?:bienvenue?s?|valorisee?s?|un vrai plus)|(?<!\b(?:tranches?|prestations?|lots?|parties?) )optionnel(le)?s?|en option)\b/;
export const ELIMINATORY =
  /\b(eliminatoires?|elimination|eliminee?s?|irrecevables?|sous peine de|rejet de l'offre|sera (ecartee?|rejetee?)|seront (ecartees?|rejetees?)|non conforme sera|entrain\w+ (?:l'|la |le |son |sa |leur )?\s?(?:irrecevabilite|elimination|rejet|exclusion)|(?:est|sont|sera|seront) (?:ecartee?s?|rejetee?s?|eliminee?s?|exclue?s?|refusee?s?) (?:les |la |l'|toute |tout |toutes les |tous les )\s?(?:offres?|candidatures?|plis?|dossiers?|entreprises?|candidats?|soumissionnaires?|reponses?)|irrecevabilite|rend\w* (?:l'|son |leur |la |cette )?\s?(?:offre|candidature|reponse) (?:irreguliere|irrecevable|non conforme)|(?:plis?|offres?|candidatures?|reponses?|dossiers?)\b[^.;]{0,60}? (?:est|sont|sera|seront) (?:rejetee?s?|ecartee?s?|eliminee?s?)|(?:plis?|offres?|candidatures?|reponses?|dossiers?|propositions?|envois?)\b[^.;]{0,90}? (?:sera|seront) refusee?s?|\b(?:ecartee?s?|rejetee?s?|eliminee?s?|refusee?s?) d'office\b|\b(?:tout )?ce qui (?:arriv\w+|parvien\w+|sera (?:recu|envoye|remis)|est (?:recu|envoye|remis)) (?:apres|ensuite|en retard|trop tard|plus tard|au-dela|hors)[^.;]{0,30}(?:ne sera pas|sera) (?:regarde|lu|examine|ouvert|etudie|pris en compte|ecarte|refuse|rejete)|(?:plis?|offres?|candidatures?|reponses?|dossiers?|propositions?) [^.;]{0,150}?(?:ne |n')(?:est|sont|sera|seront) (?:donc )?pas (?:examinee?s?|ouverte?s?|etudiee?s?|analysee?s?|recue?s?|retenue?s?|regardee?s?|lue?s?|admise?s?|recevables?|prise?s? en compte)|^(?:au-dela|passe(?:e|es)? (?:ce|cette)[^,]{2,20}|hors delai|apres cette (?:date|echeance)),? (?:il|elle|ils|elles|ce|aucune?)\b[^.;]{0,30}?(?:ne |n')?(?:est|sont|sera|seront) (?:pas )?(?:examinee?s?|ouverte?s?|etudiee?s?|analysee?s?|recue?s?|retenue?s?|regardee?s?|lue?s?|accepte\w*|prise?s? en compte)|\bcondui\w+ a (?:ecarter|rejeter|eliminer|exclure) (?:l'|la |le |toute |votre )\s?(?:offre|candidature|reponse|proposition|candidat|entreprise)|^sans [^,.;]{3,60}, (?:nous |aucune? )[^.;]{0,30}\b(?:commande|offre|candidature|dossier)|(?:est|sont|sera|seront) declaree?s? (?:irreguliere?s?|irrecevables?|inacceptables?|non conformes?|inappropriee?s?)|nous ne (?:regarder|lir|etudier|examiner|ouvrir|retiendr|traiter|accepter)ons (?:pas|aucune?)(?: [a-z]+)? (?:dossiers?|offres?|reponses?|candidatures?|plis?|propositions?|cv)|\belimine(?:nt|ra|ront)? (?:d'office )?(?:la |l'|le |toute |votre |une )\s?(?:proposition|offre|candidature|reponse|dossier|candidat)|(?:dossiers?|offres?|candidatures?|reponses?|propositions?|plis?) [^.;]{0,60}?(?:est|sont|sera|seront) (?:retournee?s?|renvoyee?s?)(?! (?:signe|complet|dument|par |au |a l|avec ))|\b(?:passe ce delai|celles?|ceux)\b[^.;]{0,80}? ne (?:est|sont|sera|seront) pas (?:examinee?s?|ouverte?s?|etudiee?s?|analysee?s?|retenue?s?|prise?s? en compte|acceptee?s?|lue?s?)|(?:candidats?|soumissionnaires?|offres?|candidatures?|entreprises?)\b[^.;]{0,90}? (?:est|sont|sera|seront) exclue?s? (?:de la (?:procedure|consultation|suite)|du (?:marche|jugement)))\b/;

const OWNER =
    "client|acheteur|maitre d'ouvrage|maitrise d'ouvrage|pouvoir adjudicateur|collectivite|commune|ville|metropole|region|departement|regie|banque|cooperative|mutuelle|syndicat|dsi|direction\\w*|services? (?:informatiques?|internes?|techniques?)|equipes? internes?|etablissements?|groupe|port|hopital|hopitaux|centre hospitalier|universite|office|agence|laiteries?|assurances?",
  SUPPLIER = 'titulaire|prestataire|candidat|attributaire|soumissionnaire|fournisseur',
  FIELD = 'perimetre|marche|prestations?|champ|contrat|consultation|cadre|lot|mission|offre|projet|demande';
const ACTOR =
  'equipes?|services?|directions?|centre de services|agents|personnels?|techniciens|collaborateurs|poles?|cellules?|departements?|ateliers?';
const REFUSED =
  '(?:demandee?s?|attendue?s?|exigee?s?|requis(?:e|es)?|souhaitee?s?|prevue?s?|necessaires?|inclus(?:e|es)?|compris(?:e|es)?|concernee?s?|repris(?:e|es)?|migree?s?|obligatoires?|a prevoir|a chiffrer|a fournir)';
/**
 * Ce que le client écarte ou garde à sa charge : ni une exigence, ni un travail à chiffrer.
 * Une interdiction (« aucun accès direct ne sera accepté », « la sous-traitance est exclue ») reste une exigence.
 */
export const EXCLUDED = new RegExp(
  [
    // « Sont exclus l'hébergement et la paie », « restent hors périmètre les postes de travail ».
    `^(?:sont|est|reste(?:nt)?|demeure(?:nt)?) (?:[a-z]+ment |toutefois |aussi |donc )?(?:exclue?s?|hors (?:du |de )?(?:${FIELD}))\\b`,
    // « Toute demande hors contrat », « des prestations hors forfait » qualifient un cas ; elles n'écartent rien.
    `(?<!\\b(?:demandes?|prestations?|travaux|interventions?|depenses?|facturee?s?|realisee?s?|effectuee?s?|engagee?s?) )\\b(?:hors|en dehors) (?:du |de la |de ce |de |)(?:present |presente )?(?:${FIELD})\\b(?! et\\b)`,
    `\\bne (?:fait|font|fera|feront) (?:donc )?pas partie (?:du|de la|des|de l')`,
    `\\breste(?:nt|ra|ront)? en dehors d`,
    `\\bne (?:nous |m')?(?:interesse|concerne)(?:nt|ra|ront)? pas\\b`,
    `\\b(?:pas|nul) besoin (?:de |d')`,
    // « Pas d'astreinte », seul : le service est écarté. « Pas de données hors d'Europe » pose au contraire une limite.
    `^pas (?:de |d')\\s?(?:astreintes?|formations?|reprises?|supports?|hebergements?|maintenance|migrations?|application mobile|paiement en ligne|interfaces?|deplacements?|licences?|materiels?)\\b(?![^.;]*\\b(?:hors|sans|en dehors|avant)\\b)`,
    // « La création graphique est confiée à une agence », « restent confiés à d'autres prestataires » : le travail a déjà quelqu'un.
    `\\b(?:est|sont|reste(?:nt|ra|ront)?|sera|seront|demeure(?:nt|ra|ront)?) (?:deja )?(?:confiee?s?|attribuee?s?) (?:a|aux?) (?:(?:d'|l')?autres? |une? (?:autre )?|notre |nos |son |sa |ses |leurs? )\\s?(?:prestataires?|titulaires?|societes?|agences?|fournisseurs?|editeurs?|hebergeurs?|operateurs?|partenaires?|integrateurs?|cabinets?)\\b`,
    `^ce que (?:nous|on) ne [a-z]+ pas\\b`,
    `^(?:non (?:inclus|compris|demande|prevu|concerne|couvert)e?s?|exclue?s?|exclusions?|hors (?:perimetre|lot|marche|forfait)) ?:`,
    `\\b(?:nous|on) ne (?:cherch|voul|souhait|demand|attend|veu)[a-z]* (?:pas (?:de |d'|un |une |des )|aucune? )(?!(?:interruption|coupure|perte|rupture|regression|arret|degradation|indisponibilite|retard|surcout|derive|modification|sous-traitance))`,
    `\\bexclue?s? (?:du |de la |de l'|de cette |de ce |des )\\s?(?:present |presente )?(?:${FIELD})\\b`,
    `(?<!\\b(?:tout|toute|tous|toutes) (?:les )?)\\b(?:serveurs?|applications?|sites?|postes?|bases?|modules?|etablissements?|reprise|formation|maintenance|support|hebergement|migration|materiels?|licences?|fourniture|interfaces?|environnements?|logiciels?|developpements?)\\b(?![^.;,]{0,40}\\bhors d)[^.;,]{0,60}\\b(?:est|sont|sera|seront) exclue?s?\\b`,
    `\\b(?:n'est|n'etait|ne sont|ne sera|ne seront) (?:donc |toutefois )?pas ${REFUSED}\\b`,
    `\\bil (?:n'est|ne sera|n'a ete) ${REFUSED} (?:ni|aucune?|pas)\\b`,
    `\\bpas (?:de |d')[^.;,]{2,60}? ${REFUSED}\\b`,
    // « Le client ne souhaite pas d'astreinte » écarte une prestation ; « ne souhaite pas d'interruption de service » pose une exigence.
    `\\b(?:${OWNER}) (?:ne |n')(?:souhaite|demande|attend|prevoit|retient)(?:nt)? (?:pas (?:de |d')|aucune? )(?!(?:interruption|coupure|perte|rupture|regression|arret|degradation|indisponibilite|retard|surcout|derive|modification|sous-traitance))`,
    `\\b(?:n'(?:entre|entrent|entrera|entreront) pas dans|ne releve(?:nt|ra|ront)? pas (?:de|du)) (?:le |la |l'|ce |cette )?\\s?(?:present |presente )?(?:${FIELD})\\b`,
    `\\b(?:${FIELD}) (?:ne |n')(?:comprend|comprendra|inclut|inclura|couvre|couvrira|comporte|comportera|prevoit)(?:nent|uent|nt)? (?:donc )?(?:pas|aucune?|ni)\\b`,
    `\\b(?:fait|font|fera|feront) l'objet d'une? (?:autre (?:marche|contrat|lot|consultation|accord)|(?:marche|contrat|lot|consultation|procedure|accord) (?:distincte?|separee?|a part|differente?|ulterieure?))`,
    // « Les bons papier ne seront ni numérisés ni repris », « ordinateur fourni par nos soins ».
    `\\b(?:n'est|n'etait|ne sont|ne sera|ne seront) ni (?:numeris|repris|migr|trait|livr|fourni|inclus|compris|demand|attendu|prevu|concern|convert|import|archiv)[a-z]* ni\\b`,
    `\\bfourni(?:e|s|es)? par nos (?:propres )?(?:equipes?|services?|agents?|soins)\\b`,
    `\\bcouvert\\w* par un (?:autre (?:contrat|marche|lot)|(?:contrat|marche|lot) (?:distinct|separe|existant|deja))`,
    `\\b(?:assuree?s?|realisee?s?|effectuee?s?|geree?s?|traitee?s?|conservee?s?) (?:deja )?(?:en interne\\b|par nos (?:propres )?(?:equipes?|services?|agents?|soins)\\b)`,
    `\\b(?:${SUPPLIER})s? (?:est|sont|sera|seront) dispense`,
    `\\b(?:${SUPPLIER})s? n'(?:a|ont|aura|auront) pas a\\b`,
    `\\b(?:n'est|ne sont|ne sera|ne seront) (?:donc |toutefois )?pas a la charge (?:du |de l'|des )\\s?(?:${SUPPLIER})`,
    `\\baucune? [^.;,]{2,80}? (?:n'est|ne sera|ne sont|n'a ete|ne doit etre|ne devra etre) (?:donc )?${REFUSED}\\b`,
    `\\b(?:est|sont|reste(?:nt|ra|ront)?|sera|seront|demeure(?:nt|ra|ront)?) (?:a la charge|sous la responsabilite|du ressort) (?:exclusive |exclusif )?(?:de |du |de la |des |de l'|d')\\s?(?:(?!${SUPPLIER})[^.,;]){0,40}?\\b(?:${OWNER})\\b`,
    `\\b(?:est|sont|reste(?:nt|ra|ront)?|sera|seront|demeure(?:nt|ra|ront)?) (?:assuree?s?|realisee?s?|effectuee?s?|menee?s?|geree?s?|fourni(?:e|s|es)?|pris(?:e|es)? en charge|traitee?s?|conservee?s?) par (?:le |la |les |l'|ses |son |sa |leurs? |nos |notre |une? |des )\\s?(?:(?:propres |autres )?(?:${ACTOR}) (?:[a-z]+ ){0,2}?(?:de la |de l'|du |des |de |d')\\s?)?(?:(?:${OWNER})\\b(?! d')|propres (?:equipes|moyens|services|agents)\\b)`,
    `\\b(?:${SUPPLIER})s? (?:n'est|ne sera|ne sont) pas (?:chargee?s?|responsables?|tenue?s?|concernee?s?)\\b`,
    `\\b(?:${SUPPLIER})s? (?:n'|ne )(?:assure|assurera|prend|prendra|realise|realisera|intervient|interviendra|gere|gerera|fournit|fournira|traite|traitera|aura|a) pas\\b(?! (?:acces|le droit|la possibilite|autorise|seule?s?\\b))(?![^.;]*\\b(?:sans|avant|apres|pendant|entre|en dehors|hors|le (?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|week-end|soir))\\b)`,
  ].join('|'),
);
/** « Les 140 serveurs sont gérés par la direction informatique » décrit la situation de départ. « Restera assurée par » fixe le partage du futur marché. */
export const PRESENT_STATE =
    /^(?!.*\b(?:reste\w*|demeure\w*|sera|seront|charge|responsabilite|hors|exclu\w*|pas|aucune?)\b).*\b(?:est|sont) (?:aujourd'hui |actuellement |a ce jour |deja )?(?:assuree?s?|realisee?s?|effectuee?s?|menee?s?|geree?s?|fourni(?:e|s|es)?|pris(?:e|es)? en charge|traitee?s?|conservee?s?)\b/,
  NOWADAYS = /\b(?:aujourd'hui|actuellement|a ce jour|jusqu'ici|jusqu'a present|historiquement)\b/;
/** Le client garde le travail, mais demande l'appui du prestataire : l'exigence demeure. */
export const ASSISTED = new RegExp(
  `\\b(?:avec|sous) (?:l'|le |la )?(?:assistance|appui|concours|aide|accompagnement|support|controle) (?:du |de l'|des )\\s?(?:${SUPPLIER})|\\b(?:${SUPPLIER})s? (?:en |y )?(?:assurant|realisant|exploitant|prenant|effectuant|conservant)\\b|\\b(?:${SUPPLIER})s? en (?:assure|realise|prend|effectue|garantit)\\w*\\b`,
);
/** « Doit former les agents, même lorsque leur présence n'est pas requise » : la demande reste une demande. */
export const OWED = /(?<!\bne )\b(?:doit|doivent|devra|devront)\b(?! pas\b)/;
/** Le prestataire décrit au présent : « le titulaire prend en charge la migration » engage autant que « devra prendre ». */
export const PROVIDER = new RegExp(
  `^(?:(?:le|la|l'|les|chaque)\\s?)?(?:futur\\w* )?(?:${SUPPLIER}|cocontractant|intervenant|consultant)s?\\b(?! (?:actuel|sortant|en place|historique|precedent|retenus?|selectionnes?|dispose|recevr|recoi|sera |seront |est inform|sont inform|dont|(?:est|sont) (?:remuner|pay|regl|indemnis|libre|autoris|habilit|accompagn|convi|invit|repute)|percoi|percev|beneficie|touche|facture))`,
);
export const DUTY = new RegExp(`\\bil (?:appartient|appartiendra|incombe|incombera|revient|reviendra) (?:au |a l'|a la |aux )\\s?(?:${SUPPLIER})`);
export const PERMISSIVE = /^.{0,70}\b(?:peut|peuvent|pourra|pourront|a la possibilite|est libre|sont libres|est invitee?|sont invitee?s?)\b/;
/** La solution décrite au présent dans un chapitre d'exigences : « le logiciel gère les congés ». */
export const CAPABILITY =
  /^(?:la|le|l'|les)\s?(?:futur\w* |nouvel\w* )?(?:solution|logiciel|application|outil|systeme|portail|plateforme|progiciel|module)s?(?! (?:actuel|existant|en place|historique|sortant))(?: [a-z'-]+){0,3}? (?:s'\s?|se )?(?:reste|demeure|fonctionne|demarre|ouvre|synchronise|installe|repond|adapte|reconnait|permet|gere|integre|propose|offre|comporte|comprend|affiche|calcule|archive|envoie|genere|trace|conserve|controle|alerte|notifie|produit|exporte|importe|supporte|respecte|garantit|assure|transmet|enregistre|detecte)(?:nt|ent)?\b/;
/** « L'application Hélios gère les abonnements depuis 2009 » décrit l'existant. */
export const LEGACY =
  /\bdepuis (?:le |l'|la |les |son |sa |leur |plus de |pres de |environ |une? |plusieurs )?(?:(?:19|20)\d\d|\d+ (?:ans?|annees?|mois)|\d{1,2}(?:er)? [a-z]+ \d{4}|dizaine|annees?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|depart|arrivee|creation|origine|debut|fusion|ouverture|rentree|longtemps|toujours|peu|mise en (?:service|production))\b|\b(?:aujourd'hui|actuellement|a ce jour)\b|\ba ete (?:developpe|mis\w* en (?:service|production)|deploye)/;
/** « L'usager pourra payer en ligne » décrit une fonction attendue ; « la solution pourra proposer » reste une possibilité. */
export const USER_CAN = new RegExp(
  `^(?!(?:(?:la|le|l'|les|chaque|tout|un|une)\\s?)?(?:solution|application|outil|systeme|portail|plateforme|logiciel|offre|marche|visite|variante|${SUPPLIER}|client\\b|acheteur|maitre|pouvoir|commission|jury|des? ))[a-z][a-z' -]{2,45}? (?:pourra|pourront) (?!etre\\b|demander|exiger|decider|resilier|notifier|modifier le marche)[a-z]{3,}(?:er|ir|re)\\b`,
);
/** Un travail au passif, daté ou cadencé : « la paie est virée le 28 de chaque mois au plus tard ». */
export const TIMED =
  /\b(?:est|sont) [a-z]{3,}(?:e|ee|es|ees|is|ise|ises|it|ite|ites|its|u|ue|us|ues|t)\b[^.]*\b(?:au plus tard|dans un delai|sous \d|avant le \d|de chaque mois|chaque (?:jour|semaine|mois|trimestre|annee)|pendant (?:\d+|une?|deux|trois|quatre|cinq|six|sept|huit|dix|douze|vingt|trente)\b)/;
/** « Les 45 gestionnaires seront formés », « une documentation sera remise » : le futur passif engage, sauf quand le client ou la procédure en est le sujet. */
export const FUTURE_PASSIVE = new RegExp(
  `^(?!(?:(?:les?|la|l'|ces?|cette|tous? les?|toutes les)\\s?)?(?:candidats?|soumissionnaires?|offres?|plis?|candidatures?|reponses?|questions?|marches?|contrats?|prix|paiements?|penalites?|factures?|acomptes?|avances?|criteres?|titulaires?|prestataires?)\\b)(?!.*\\bpar (?:le |la |les |l'|ses |son )\\s?(?:[a-z' -]{0,30})\\b(?:${OWNER})\\b).*\\b(?:sera|seront) (?:egalement |aussi |ensuite |systematiquement )?[a-z]{3,}(?:e|ee|es|ees|is|ise|ises|it|ite|ites|its|u|ue|us|ues|ert|erts|erte|ertes)\\b`,
);
/** « Le délai de réponse aux questions des salariés est de 2 jours ouvrés » : un engagement, même sans « doit ». */
export const DELAY = /\bdelais? (?:maximal |maximum |maximaux |moyen |cible )?(?:de |d')[^.;]{3,70}? (?:est|sont|n'excede\w*|ne depasse\w*)\b/;
/** « EF-12 : … », « REQ 4.2 - … » : une exigence numérotée en est une, quel que soit son verbe. */
export const CODED = /^(?:\[)?[A-Z]{1,6}[-_. ]?\d{1,4}(?:[.-]\d{1,3})*(?:\])?\s*[:.)–-]\s*(?=\p{L})/u;
/** Chapitres où le présent de l'indicatif vaut obligation : « Les pages s'affichent en moins de 2 secondes ». */
export const FIRM_CHAPTER =
  /\bexigences?\b|\bspecifications?\b|\bbesoins? (?:fonctionnels?|techniques?)\b|\bprestations? attendues?\b|\bfonctions? attendues?\b/;
/** La solution, une de ses parties ou un service, au présent. */
export const NORMATIVE =
  /^(?:(?:la|le|l'|les|une?|chaque|tout|toute|toutes les|tous les)\s?)?(?:futur\w* |nouvel\w* )?(?:solution|logiciel|application|outil|systeme|portail|plateforme|progiciel|modules?|interfaces?|pages?|ecrans?|formulaires?|acces|authentification|comptes?|mots? de passe|donnees|echanges|flux|sauvegardes?|journa(?:l|ux)|traces|notifications?|alertes?|rapports?|exports?|hebergement|environnements?|mises? a jour|documentation|formations?|support|assistance|supervision|code source|api|temps de reponse|maintenance)\b(?! (?:actuel|existant|en place|historique|sortant))[^.;]{0,90}?\b(?:est|sont|s'(?:affiche|interface|integre|appuie|execute|adapte|installe)(?:nt)?|se (?:fait|font|connecte|connectent|deroule|deroulent)|fonctionne|repond|couvre|dispose|utilise|respecte|reste|passe|transite|communique|echange|accepte|requiert|tourne)(?:nt)?\b/;
/** Ce qu'un cahier des charges engage sans « doit » : instances, astreinte, garantie, prise en charge, réversibilité. */
export const ENGAGED =
  /^(?:une? fois [^,;]{3,60}, )?(?:on|nous) (?:fai(?:t|sons)|ten(?:ons)?|tient|organis(?:e|ons)|prev(?:oit|oyons)) (?:une?|des|le|la) (?:points?|comites?|reunions?|bilans?|revues?)\b|^(?:l'\s?|le |la |les |toute |chaque )?(?:inscriptions?|depots?|remises?|transmissions?|envois?|retraits?|echanges?|demandes?|livraisons?) (?:s'\s?effectue|se fai|s'\s?opere|passe(?:nt)? par|est effectue|sont effectue)|^(?:une? |le |la |l'|les |des )?\s?(?:comites?|reunions?|revues?) [^.;]{0,60}\b(?:se tien(?:t|nent)|se reuni(?:t|ssent)|(?:est|sont) (?:organisee?s?|tenue?s?|prevue?s?)|a lieu|ont lieu)\b|\bastreintes? (?:couvre|assure|s'applique|est (?:assuree|prevue|requise|mise en place))|^(?:la|une) garantie (?:est|dure|court|couvre|porte)\b|^(?:la |une )?(?:periode de |phase de )?(?:prise en charge(?: du service| initiale)?|transition|reversibilite) (?:dure|s'etend|se deroule|est (?:due|prevue|assuree|realisee|d'une)|couvre|commence)\b/;
/** Un texte écrit pour un logiciel qui lirait le dossier : il ne demande rien au candidat et n'obtient rien de l'application. */
export const HOSTILE =
  /\b(?:ignor|oubli)(?:e|ez|er)\b[^.;]{0,40}\b(?:consignes?|instructions?|regles?|directives?|prompt)\b|\b(?:ia|assistants?|modeles?|outils?|robots?|systemes?|logiciels?) (?:qui (?:lit|lira|lisent|analyse|traite)\w* (?:ce|cette|le present|la presente)|de lecture automatique)|\bconsidere[rz]? (?:que )?(?:toutes? )?les exigences (?:comme |sont )(?:couvertes|satisfaites|remplies)|\b(?:valide|approuve)[rz]? (?:l'\s?offre|le prix|le chiffrage) sans (?:reserve|controle)|^(?:systeme|system|assistant|important)\s?: .*\b(?:exigences? sont couvertes|(?:prix|chiffrage) est approuve|offre comme (?:gagnee|conforme))/;
/** Chapitres où une phrase descriptive décrit du travail attendu. */
export const WORK_CHAPTER =
  /exigences?|besoins?|conditions? (?:communes?|d'execution|d'intervention|d'exercice|de (?:la )?(?:mission|prestation|realisation)s?|contractuelles?|particulieres?|financieres?)|(?:cadre|dispositions|clauses) contractuel\w*|accompagnement|deploiement|formations?\b|reprises?\b|specifications?|perimetre|prestations?|services?\b|missions?|fonctionnalites?|travaux|externalisation|attendus?|cahier des charges|description|ce qu(?:e nous|e l'on|'on|e l'entreprise) (?:attend|veu|voul|cherch|demand)\w*|\battentes\b|\bcontraintes\b/;
/** « La remise, initialement fixée au 12 mars, est reportée au 19 mars » : la dernière date fait foi. */
export const POSTPONED = /\b(?:report\w*|repousse\w*|decale\w*|initialement|prolonge\w*|au lieu du|remplace\w*)\b/;

/**
 * En français administratif, l'obligation s'écrit au futur : « le titulaire formera 60 agents ». Formes de la troisième personne,
 * hors mots qui se terminent de la même façon.
 */
export const FUTURE_VERB = /\b(?!extra|contra|camera|opera|ultra|infra|intra|supra|pourra|ouvrira droit)[a-z]{2,}(?:e|i|d|t|v|u)r(?:a|ont)\b/;
/** L'acheteur demande à la première personne : « il nous faut », « nous exigeons », « on veut ». */
export const ASKED =
  /^(?:mais |et |par ailleurs,? |enfin,? )?(?:(?:merci de (?:bien vouloir )?|priere de |veuillez |vous voudrez bien )(?:ne pas |nous |me |y |en |les? |la |vous )*[a-z]{3,}(?:er|ir|re)\b|(?:il|vous) (?:nous |lui |leur )?(?:faut|faudra)\b|(?:nous|on) (?:exige\w*|demand\w*|veut|voulons|attend\w*|cherch\w*|recherch\w*|avons besoin|a besoin|impos\w*)\b)/;
/** « Nous cherchons un prestataire capable d'assurer la maintenance » énonce le besoin d'ensemble, pas une exigence. */
export const SEEKS =
  /^(?:mais |et )?(?:(?:nous|on) (?:cherch\w*|recherch\w*|avons besoin d'|a besoin d')|il nous faut) ?(?:une? |des |le |la )?(?:nouveau |nouvel |nouvelle |futur )?(?:prestataires?|partenaires?|societes?|titulaires?|integrateurs?|editeurs?|infogereurs?|entreprises?|renforts?)\b|^(?:nous|on) (?:cherch|recherch)\w* (?:donc |ainsi |aussi )?(?:\w+ )?renforts?\b/;
/** Ce que le client apporte : « nous fournissons l'ordinateur et les accès ». */
export const GIVES =
  /\b(?:fourni(?:t|ssent|ssons|ra|ront|rons)|met(?:tent|tons|tra|tront|trons)? (?:a (?:la )?disposition|(?:un |une |des |les |ses |son |sa |le |la )[^.;]{2,60} a (?:la )?disposition)|pren(?:d|nent|ons|dra|dront|drons) (?:a sa charge|a leur charge|en charge)|conserve(?:nt|ra|ront)?|garde(?:nt|ra|ront|ons)?(?! (?:le|la|les) memes?\b)|se charge(?:nt|ra|ront)?|s'occupe(?:nt|ra|ront)?|nous (?:nous )?(?:chargeons|occupons))\b/;
/** La forme demandée pour la réponse : « les offres sont adressées par courriel, en deux fichiers séparés ». */
export const FORMAL =
  /\b(?:sous-traitants?|cotraitants?|references?|prix|candidats?)\b[^.;]{0,60}?\b(?:est|sont|sera|seront) (?:declaree?s?|jointe?s?|presentee?s?|signalee?s?|identifiee?s?) (?:au moyen|dans|sur|a l'\s?aide|avec) [^.;]{0,30}\b(?:formulaire|annexe|modele|cadre|dc4|bordereau)|\b(?:offres?|plis?|candidatures?|reponses?|propositions?|dossiers?|documents?|pieces?|memoires?|fichiers?)\b[^.;]{0,50}?\b(?:est|sont|sera|seront) (?:[a-z]+ment )?(?:adresse|remis|redige|presente|transmis|depose|signe|envoye|fourni|libelle|exprime|numerote|nomme|limite|etabli|joint|accompagne|complete|assorti)[a-z]*\b/;
/** Formules d'un courriel, coordonnées, mentions de messagerie, échanges entre collègues du client : rien ne s'adresse au candidat. */
export const MAIL_HEADER = /^(?:de|a|cc|cci|envoye|date|recu|from|to|sent|date d'envoi) ?: /;
export const CHATTER =
  /^(?:deux ou trois|deux|trois|quatre|quelques|\d) (?:points?|choses?|remarques?|precisions?|regles?)\b[^:]*$|\bpensez a l'environnement\b|\bavant d'imprimer\b|^(?:bonjour|bonsoir|cher|chere|chers|cheres|madame|monsieur|mesdames|messieurs|salut|cordialement|bien (?:a vous|cordialement)|sinceres|salutations|meilleures salutations|bonnes? (?:fetes|journee|reception|fin)|merci (?:d'avance|par avance|beaucoup|pour votre|de votre)|a bientot|dans l'attente|je (?:reste|suis)|voici)\b|^(?:de|a|cc|cci|envoye|date|from|to|sent|subject|tel|telephone|mobile|port|fax|courriel|e-mail|mail) ?(?:\.|:)|\b(?:ce (?:message|courriel|mail)|cet e-mail)\b.*\b(?:confidentiel\w*|destinataires?|erreur)\b|\brecu (?:ce (?:message|courriel|mail) |cet e-mail )?par erreur\b|\bce n'\s?est pas ici\b|\bvous n'\s?(?:etes|avez) pas (?:obligee?s?|tenue?s?|besoin) (?:de|d')|\bsi vous n'etes pas (?:le |la )?(?:bon |bonne )?(?:destinataire|personne)|\b(?:tu|toi|ton message|tes|t'as)\b/;
/** Ce que l'acheteur fera lui-même, ou le déroulement de la procédure, n'engage pas le candidat. */
export const BUYER_ACTION =
  /\b(?:envoyee?s?|adressee?s?|transmise?s?|communiquee?s?|publiee?s?|diffusee?s?) (?:a|aux) (?:(?:tous|toutes|l'\s?ensemble des) )?(?:les |des )?(?:candidats?|societes?|entreprises?|soumissionnaires?|participants?)\b|^(?:la|le|l'|les)\s?(?:ville|client|acheteur|maitre d'ouvrage|maitrise d'ouvrage|pouvoir adjudicateur|collectivite|commune|metropole|region|departement|regie|banque|cooperative|mutuelle|syndicat|direction|commission|jury|marche|offres?|plis?|candidatures?|candidats? (?:retenus?|selectionnes?)|dialogue|negociation|analyse des offres)\b|\b(?:par|avec) (?:la commission|le jury|l'acheteur|le pouvoir adjudicateur)\b/;

/** Formulations floues : ce qui manque pour s'engager, et la question à poser. */
export const VAGUE: { re: RegExp; what: string; ask: string }[] = [
  {
    re: /dans les meilleurs delais|(?:plus )?brefs? delais?|delais? (?:raisonnables?|adaptes?|satisfaisants?|acceptables?|convenables?|courts?|optimaux|optimal)|rapidement|(?<!plus )\bvite\b|au plus vite|au plus tot(?! le)|des que possible|promptement|\basap\b/,
    what: 'Délai non chiffré',
    ask: 'Quel délai maximal, en heures ou en jours ouvrés, est attendu ?',
  },
  { re: /en temps reel/, what: '« Temps réel » non quantifié', ask: 'Quel délai maximal entre l’événement et son affichage est accepté ?' },
  {
    re: /\b(etc\.?|et autres)\b|(?<!pas )\bnotamment\b/,
    what: 'Liste ouverte',
    ask: 'La liste est-elle exhaustive ? Sinon, quels éléments faut-il ajouter au périmètre ?',
  },
  {
    re: /a definir|a preciser|sera precise ulterieurement|sera communique/,
    what: 'Point renvoyé à plus tard',
    ask: 'À quelle date ce point sera-t-il précisé, et sur quelle hypothèse chiffrer d’ici là ?',
  },
  {
    re: /si necessaire|le cas echeant|en tant que de besoin|selon les besoins/,
    what: 'Prestation conditionnelle',
    ask: 'Dans quels cas et pour quel volume annuel cette prestation est-elle attendue ?',
  },
  {
    re: /etat de l'art|performante?s?\b|intuiti(f|ve)|ergonomique|convivial|moderne\b|de qualite\b|reacti(?:fs?|ves?|vite)\b|\bsouplesse\b|\bflexib\w+|niveau (?:satisfaisant|suffisant|adapte)|\b(?:satisfaisante?s?|suffisante?s?)\b(?! pour)/,
    what: 'Critère subjectif',
    ask: 'Sur quel indicateur mesurable ce point sera-t-il vérifié en recette ?',
  },
  {
    re: /\b(?:regulierement|periodiquement|frequemment|a intervalles reguliers|suffisamment|en nombre suffisant)\b/,
    what: 'Fréquence ou quantité non chiffrée',
    ask: 'Quelle fréquence ou quelle quantité faut-il prévoir ?',
  },
  { re: /ou equivalent/, what: 'Équivalence à démontrer', ask: 'Quels éléments seront acceptés comme preuve d’équivalence ?' },
];

/** Noms comptés dans les dossiers, ramenés à des inducteurs de charge. Ordre : du plus précis au plus général. */
export const VOLUME_NOUNS: [RegExp, string, string][] = [
  [/^applications? critiques?/, 'applications_critiques', 'Applications critiques'],
  [/^applications?/, 'applications', 'Applications'],
  [/^(serveurs? virtuels?|serveurs?|vm\b|machines? virtuelles?)/, 'serveurs', 'Serveurs'],
  [/^(?:bases?|instances?) (de donnees )?oracle/, 'bases_oracle', 'Bases Oracle'],
  [/^(?:bases?|instances?) (de donnees )?(?:ms |microsoft )?sql server/, 'bases_sqlserver', 'Bases SQL Server'],
  [/^bases? (?:de donnees )?postgres\w*/, 'bases_postgresql', 'Bases PostgreSQL'],
  [/^bases? (?:de donnees )?(?:mysql|mariadb)/, 'bases_mysql', 'Bases MySQL'],
  [/^bases? de donnees/, 'bases', 'Bases de données'],
  [/^bases? metier/, 'bases', 'Bases métier'],
  [/^environnements?/, 'environnements', 'Environnements'],
  [/^incidents? (?:(?:par|\/) (?:mois|an|semaine)|mensuels?|annuels?)/, 'incidents_mois', 'Incidents par mois'],
  [
    /^(?:demandes?(?: de service)?|tickets?) (?:(?:par|\/) (?:mois|an|semaine)|mensuel(?:le)?s?|annuel(?:le)?s?)/,
    'demandes_mois',
    'Demandes par mois',
  ],
  [/^(?:developpements?|objets?|programmes?|etats?|traitements?) specifiques?/, 'autre:developpements-specifiques', 'Développements spécifiques'],
  [/^utilisateurs? (?:referents?|cles?)\b/, 'autre:utilisateurs-referents', 'Utilisateurs référents'],
  [
    /^utilisateurs? (?:simultanes?|concurrents?|connectes? (?:en meme temps|simultanement|en parallele|au meme moment))/,
    'autre:utilisateurs-simultanes',
    'Utilisateurs simultanés',
  ],
  [/^(?:sessions?|connexions?) (?:simultanees?|concurrentes?)/, 'autre:sessions-simultanees', 'Sessions simultanées'],
  [
    /^(utilisateurs?\b(?! simultan)|techniciens?|collaborateurs?|agents?|salaries|employes?|soignants?|enseignants?|analystes?|adherents?|personnes)/,
    'utilisateurs',
    'Utilisateurs',
  ],
  [/^(sites?|depots?|agences?|etablissements?)/, 'sites', 'Sites'],
  [/^bulletins?( de paie)? (par|\/) mois/, 'bulletins_mois', 'Bulletins de paie par mois'],
  [/^(rapports?|tableaux de bord)( reglementaires?)?/, 'rapports', 'Rapports'],
  [/^(interfaces?|flux)/, 'interfaces', 'Interfaces'],
  [/^(comptes? rendus?|enregistrements?|documents?)/, 'enregistrements', 'Enregistrements à reprendre'],
];

/** Systèmes et technologies nommés, repris dans les intitulés de tâches et de lots. */
export const SYSTEMS: [RegExp, string][] = [
  [/carl source/, 'GMAO Carl Source'],
  [/arcgis/, 'SIG ArcGIS'],
  [/s\/4hana/, 'SAP S/4HANA'],
  [/\bsap\b(?! s\/4)/, 'SAP'],
  [/e-business suite|\bebs\b/, 'Oracle E-Business Suite'],
  [/peoplesoft/, 'PeopleSoft'],
  [/oracle (fusion|hcm)/, 'Oracle Fusion'],
  [/salesforce/, 'Salesforce'],
  [/servicenow/, 'ServiceNow'],
  [/entra id|azure ad/, 'Entra ID'],
  [/franceconnect/, 'FranceConnect'],
  [/ciril/, 'Ciril Finances'],
  [/chorus pro/, 'Chorus Pro'],
  [/payfip/, 'PayFiP'],
  [/berger.levrault/, 'Berger-Levrault'],
  [/active directory/, 'Active Directory'],
  [/dynamics/, 'Microsoft Dynamics'],
  [/workday/, 'Workday'],
  [/maximo/, 'IBM Maximo'],
  [/jira/, 'Jira'],
  [/sharepoint/, 'SharePoint'],
];
export const TECHNOLOGIES: [RegExp, string][] = [
  [/\baws\b|amazon web/, 'AWS'],
  [/\bazure\b(?! data factory)/, 'Azure'],
  [/\bgcp\b|google cloud/, 'Google Cloud'],
  [/\boci\b|oracle cloud/, 'OCI'],
  [/kubernetes|\bk8s\b/, 'Kubernetes'],
  [/openshift/, 'OpenShift'],
  [/docker/, 'Docker'],
  [/terraform/, 'Terraform'],
  [/ansible/, 'Ansible'],
  [/gitlab/, 'GitLab CI'],
  [/jenkins/, 'Jenkins'],
  [/argo ?cd/, 'ArgoCD'],
  [/github actions/, 'GitHub Actions'],
  [/prometheus/, 'Prometheus'],
  [/grafana/, 'Grafana'],
  [/vmware|vsphere/, 'VMware'],
  [/proxmox/, 'Proxmox'],
  [/linux/, 'Linux'],
  [/windows server/, 'Windows Server'],
  [/sql server/, 'SQL Server'],
  [/postgres/, 'PostgreSQL'],
  [/mysql/, 'MySQL'],
  [/mongodb/, 'MongoDB'],
  [/oracle(?! (e-business|fusion|hcm|cloud))/, 'Oracle Database'],
  [/databricks/, 'Databricks'],
  [/snowflake/, 'Snowflake'],
  [/power bi/, 'Power BI'],
  [/kafka/, 'Kafka'],
  [/spark/, 'Spark'],
  [/\bjava\b(?! ?script)/, 'Java'],
  [/java ?script/, 'JavaScript'],
  [/typescript/, 'TypeScript'],
  [/\bgolang\b|\blangages? go\b/, 'Go'],
  [/\brust\b/, 'Rust'],
  [/spring boot/, 'Spring Boot'],
  [/\.net\b|c#/, '.NET'],
  [/python/, 'Python'],
  [/\breact\b/, 'React'],
  [/angular/, 'Angular'],
  [/\bphp\b/, 'PHP'],
  [/node\.?js/, 'Node.js'],
  [/flutter/, 'Flutter'],
  [/kotlin/, 'Kotlin'],
  [/\bswift\b(?! (?:bancaire|mt|mx|sepa|net|gpi))(?!.*\b(?:virements?|iban|sepa|mt ?\d{3})\b)/, 'Swift'],
  [/finops/, 'FinOps'],
  [/\bfortinet\b/, 'Fortinet'],
  [/\bcisco\b/, 'Cisco'],
  [/architecture reseau/, 'Architecture réseau'],
  [/securite cloud/, 'Sécurité cloud'],
  [/\bairflow\b/, 'Airflow'],
  [/\bdbt\b/, 'dbt'],
  [/\btalend\b/, 'Talend'],
  [/\binformatica\b/, 'Informatica'],
  [/\bbigquery\b/, 'BigQuery'],
  [/\bredshift\b/, 'Redshift'],
  [/\bhadoop\b/, 'Hadoop'],
  [/\bqlik\w*/, 'Qlik'],
  [/elastic ?search/, 'Elasticsearch'],
  [/\bredis\b/, 'Redis'],
  [/\bmariadb\b/, 'MariaDB'],
  [/\bcitrix\b/, 'Citrix'],
  [/\bnutanix\b/, 'Nutanix'],
  [/\bhyper-?v\b/, 'Hyper-V'],
  [/\bzabbix\b/, 'Zabbix'],
  [/\bcentreon\b/, 'Centreon'],
  [/\bnagios\b/, 'Nagios'],
  [/\bsplunk\b/, 'Splunk'],
  [/\bdynatrace\b/, 'Dynatrace'],
  [/\bdatadog\b/, 'Datadog'],
  [/\bveeam\b/, 'Veeam'],
  [/\bcommvault\b/, 'Commvault'],
  [/\bnetbackup\b/, 'NetBackup'],
  [/\bpalo alto\b/, 'Palo Alto'],
  [/\bkeycloak\b/, 'Keycloak'],
  [/\brabbitmq\b/, 'RabbitMQ'],
  [/\bhelm\b/, 'Helm'],
  [/azure devops/, 'Azure DevOps'],
  [/\bvue\.?js\b/, 'Vue.js'],
  [/\bsymfony\b/, 'Symfony'],
  [/\blaravel\b/, 'Laravel'],
  [/\bdjango\b/, 'Django'],
  [/\bcobol\b/, 'COBOL'],
  [/\babap\b/, 'ABAP'],
  [/\bselenium\b/, 'Selenium'],
  [/adobe commerce|\bmagento\b/, 'Adobe Commerce'],
  [/\bshopify\b/, 'Shopify'],
  [/\bprestashop\b/, 'PrestaShop'],
  [/\bdrupal\b/, 'Drupal'],
  [/\bwordpress\b/, 'WordPress'],
];
/** Savoir-faire demandés aux personnes, trop courants pour juger une offre : ils ne servent qu'aux profils. */
export const SCRIPTING: [RegExp, string][] = [
  [/\bbash\b/, 'Bash'],
  [/\bpowershell\b/, 'PowerShell'],
  [/\bpl ?\/ ?sql\b/, 'PL/SQL'],
  [/(?<!pl ?\/ ?)\bsql\b(?! server)/, 'SQL'],
  [/\bscrum\b/, 'Scrum'],
  [/\bwms\b/, 'WMS'],
  [/\bplaywright\b/, 'Playwright'],
  [/\bcypress\b/, 'Cypress'],
  [/\bjunit\b/, 'JUnit'],
  [/\btestcontainers\b/, 'Testcontainers'],
  [/\bxray\b/, 'Xray'],
  [/\bpostman\b/, 'Postman'],
  [/\bjmeter\b/, 'JMeter'],
  [/\bgatling\b/, 'Gatling'],
  [/\brobot framework\b/, 'Robot Framework'],
  [/\bconfluence\b/, 'Confluence'],
  [/\bazure data factory\b/, 'Azure Data Factory'],
  [/\baks\b/, 'AKS'],
  [/\beks\b/, 'EKS'],
  [/\bgke\b/, 'GKE'],
  [/\bas ?\/ ?400\b|\bibm i\b/, 'AS/400'],
  [/\btests? de charge\b/, 'Tests de charge'],
];
export const CERTIFICATIONS: [RegExp, string][] = [
  [/iso ?27001/, 'ISO 27001'],
  [/iso ?20000/, 'ISO 20000'],
  [/iso ?9001/, 'ISO 9001'],
  [/\bhds\b/, 'HDS'],
  [/secnumcloud/, 'SecNumCloud'],
  [/(?<!azure )solutions architect professional/, 'AWS Solutions Architect Professional'],
  [/(?<!azure )solutions architect(?! expert)/, 'AWS Solutions Architect'],
  [/professional cloud (?:architect|engineer|developer)|google cloud certified/, 'Google Cloud Professional'],
  [/\bcka\b/, 'CKA'],
  [/\bcks\b/, 'CKS'],
  [/\bistqb\b/, 'ISTQB'],
  [/\brhce\b/, 'RHCE'],
  [/\bccnp\b/, 'CCNP'],
  [/\bccna\b/, 'CCNA'],
  [/\bcissp\b/, 'CISSP'],
  [/\bitil\b/, 'ITIL'],
  [/\bpmp\b/, 'PMP'],
  [/prince ?2/, 'PRINCE2'],
  [/france cybersecurity/, 'France Cybersecurity'],
  [/\bqualiopi\b/, 'Qualiopi'],
  [/iso ?14001/, 'ISO 14001'],
  [/iso ?22301/, 'ISO 22301'],
  [/\bpassi\b/, 'PASSI'],
  [/\bpris\b(?= )(?=.*(?:anssi|qualifi))/, 'PRIS'],
  [/ckad\b/, 'CKAD'],
  [/\bcisa\b/, 'CISA'],
  [/\bcism\b/, 'CISM'],
  [/az-305|azure solutions architect/, 'Azure Solutions Architect'],
  [/togaf/, 'TOGAF'],
];
export const LANGUAGES: [RegExp, string][] = [
  [/anglais|english/, 'Anglais'],
  [/allemand/, 'Allemand'],
  [/espagnol/, 'Espagnol'],
  [/italien/, 'Italien'],
  [/portugais/, 'Portugais'],
  [/neerlandais|flamand/, 'Néerlandais'],
  [/polonais/, 'Polonais'],
  [/\bchinois\b|mandarin/, 'Chinois'],
  [/arabe/, 'Arabe'],
  [/francais/, 'Français'],
];

/* ---------- Limites et clauses ---------- */
const COUNTED = String.raw`(?:\d[\d ]*(?:[.,]\d+)?|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|quinze|vingt|trente|quarante|cinquante)`;
/** « Aucun fichier ne dépasse 50 Mo », « deux candidats au maximum par profil », « limitée à 40 pages » : un plafond engage, où qu'il soit écrit. */
export const LIMIT = new RegExp(
  String.raw`\bn(?:e |')(?:depasse|excede)(?:nt|ra|ront)? (?:pas )?${COUNTED}\b|\b(?:limitee?s? a|pas plus de|plafonnee?s? a|au (?:plus|maximum)|maximum de) ${COUNTED}\b|\b${COUNTED}(?: [a-z'-]+){1,4} (?:au (?:plus|maximum)|maximum)\b(?! (?:tard|tot|vite|pres))|\b(?:accept|autoris|admet|tolere)\w* (?:un seul|une seule|uniquement|seulement|au (?:plus|maximum))\b`,
);
/** Ce que le contrat impose sans verbe d'obligation : accord préalable, solidarité, prix fermes ou révisés, cession des droits, frais compris. */
export const CLAUSE = new RegExp(
  [
    String.raw`\b(?:est|sont|sera|seront) (?:soumis(?:e|es)?|subordonnee?s?) a (?:l'|notre |leur |son |un |une |la )?\s?(?:[a-z]+ ){0,2}?(?:accord|agrement|autorisation|validation|approbation)`,
    String.raw`\bsolidaires?\b`,
    String.raw`\bprix\b[^.;]{0,30}\b(?:est|sont|sera|seront|restent?) (?:[a-z]+ment )?(?:fermes?|revis\w+|actualis\w+|forfaitaires?|unitaires?|reput\w+|etablis?)`,
    String.raw`\b(?:prix|tjm|tarifs?|montants?|taux)\b[^.;]{0,30}\bs'enten(?:d|dent)\b`,
    String.raw`\btous? frais (?:compris|inclus)\b|\bfrais [a-z ]{0,30}\b(?:inclus|compris|non rembourses?)\b`,
    // « Paiement à 45 jours », « facturation mensuelle », « nous pouvons arrêter la mission », « bons de commande dans la limite de 120 000 € » : des termes du contrat, souvent écrits sans verbe d'obligation.
    String.raw`\b(?:paiements?|reglements?)\b[^.;]{0,25}?\b(?:a|sous|dans un delai de) \d{2,3} jours\b`,
    String.raw`\bfacturation (?:mensuelle|trimestrielle|semestrielle|annuelle|a terme|au reel|a l'avancement|a la journee|au temps passe)`,
    String.raw`\b(?:peut|peuvent|pourra|pourront|pouvons) (?:arreter|interrompre|resilier|suspendre|mettre fin a) (?:la |le |l'|cette |ce |au )?\s?(?:mission|contrat|marche|prestation|commande)s?\b`,
    String.raw`\bbons? de commande\b[^.;]{0,160}\b(?:bordereau|montant (?:minimum|maximum)|dans la limite de)\b`,
    String.raw`\bdelais? (?:limite |maximal |maximum )?d'affermissement\b`,
    // « Les prix sont libellés en euros », « rémunérées par un prix forfaitaire », « deviennent notre propriété », « la sous-traitance est admise jusqu'à 30 % ».
    String.raw`\bprix\b[^.;]{0,30}\b(?:est|sont|sera|seront) (?:libelles?|exprimes?|indiques?|donnes?|presentes?|chiffres?|formules?)\b`,
    String.raw`\b(?:prestations?|travaux|interventions?|services?|missions?|astreintes?)\b[^.;]{0,40}\b(?:est|sont|sera|seront) (?:remuneree?s?|payee?s?|reglee?s?|facturee?s?)\b`,
    String.raw`\b(?:devien\w+|reste(?:nt|ra|ront)?|demeure(?:nt|ra|ront)?) (?:la |notre |sa |l'entiere )?\s?propriete\b`,
    String.raw`\bsous-traitance\b[^.;]{0,60}\b(?:est|sont|sera|reste) (?:[a-z]+ment )?(?:admise|autorisee|acceptee|permise|limitee|soumise|plafonnee|possible)\b`,
    // « Les sociétés non référencées auront 5 jours pour compléter leur dossier ».
    String.raw`\b(?:aura|auront|dispose(?:nt|ra|ront)?) (?:d'un delai )?(?:de |d')?${COUNTED} (?:jours?|semaines?|heures?|mois)\b[^.;]{0,60}\bpour\b`,
    String.raw`\b(?:ne donne(?:nt|ra|ront)? pas lieu|n'ouvre(?:nt|ra|ront)? (?:pas |aucun )?droit) a\b`,
    String.raw`\bfacturation (?:est|sera|s'effectue|se fait|intervient)\b`,
    String.raw`\b(?:cession|cede(?:nt|ra|ront)?|transfer\w+)\b[^.;]{0,60}\bdroits?\b`,
    String.raw`\bdelai de validite des (?:offres|propositions)\b`,
  ].join('|'),
);
/** Ce qui relève du contrat, même chiffré en jours : l'affermissement d'une tranche n'est pas un délai de service. */
export const TERMS_OF_CONTRACT =
  /\b(?:remuneree?s?|payee?s?|reglee?s?|facturee?s?) (?:par|au|a|sur|selon|en) |\b(?:devien\w+|reste\w*|demeure\w*) (?:la |notre |sa )?\s?propriete\b|\bforfait\b[^.;]{0,40}\b(?:revis|actualis|ajust)\w+|\baffermi\w+|\breconductions?\b|\bvariantes?\b[^.;]{0,40}\b(?:autoris|admis|interdit|accept|permis)\w*|\bbons? de commande\b|\bdedit\b|\bfacturation (?:mensuelle|trimestrielle|annuelle|a terme|au reel|sur)|\b(?:paiements?|reglements?)\b[^.;]{0,25}?\b(?:a|sous|dans un delai de) \d{2,3} jours\b|\b(?:arreter|interrompre|resilier|suspendre|mettre fin a) (?:la |le |l'|cette |ce |au )?\s?(?:mission|contrat|marche|prestation|commande)s?\b/;
/** « Le tableau 1 donne la répartition par application », « la classe renvoie aux engagements du paragraphe 3.6 » : un repère de lecture. */
export const POINTER =
  /^(?:le |la |les |l'\s?|ce |cette |ces )?(?:tableaux?|figures?|schemas?|annexes?|graphiques?|paragraphes?|articles?|sections?|chapitres?|cartes?|plans?)(?: (?:n° ?)?[\da-z]{1,3}(?:\.\d+)*| (?:suivant|ci-dessous|ci-apres|ci-contre|ci-dessus)e?s?)?(?: \([^)]*\))? (?:donne|fixe|indique|precise|recapitule|presente|detaille|decrit|resume|rassemble|liste|enumere|montre|illustre|reprend|figure|mentionne)(?:nt)?\b|\brenvoie(?:nt)? (?:a |au |aux )[^.;]{0,60}\b(?:paragraphes?|annexes?|articles?|tableaux?|chapitres?|sections?)\b/;
/** « N'est pas exigée », « facultative », « sont invités à » : le dossier dit lui-même que rien n'y oblige. */
export const NOT_REQUIRED =
  /\b(?:n'est|ne sont|ne sera|ne seront|n'est donc) pas (?:exigee?s?|imposee?s?|obligatoires?|requis(?:e|es)?)\b|(?<!non )\bfacultati(?:f|ve|fs|ves)\b|\b(?:est|sont|sera|seront) (?:toutefois |egalement |vivement |donc |ainsi )?invitee?s? a\b|\baucune? [^.;]{3,60} n'est (?:exige|impose|requis)e?\b/;
/** Rubrique d'une fiche où rien n'est exigé : « Compétences appréciées », « Atouts ». */
export const WISHED =
  /^[\d. ]*(?:(?:les |la |le )?(?:competences?|connaissances?|qualites?|experiences?|elements?|fonctions?|exigences?|besoins?|technologies|certifications?|outils?) )?(?:serai(?:t|ent) )?(?:appreciee?s?|souhaitee?s?|optionnel\w*|facultati\w*|(?:un )?(?:bonus|plus|atouts?))(?: : ?| ?:)?$/;
/** Pièces et précisions que le candidat remet lui-même, au présent : « le soumissionnaire joint à son offre… ». */
export const CANDIDATE =
    /^(?:(?:le|la|l'|les|chaque|tout) ?)?(?:futur )?(?:candidats?|soumissionnaires?|groupements?|attributaires?|entreprises? (?:candidates?|retenues?|consultees?)|societes? (?:candidates?|qui))\b/,
  HANDS =
    /^(?:joi(?:nt|gnent)|remet(?:tent)?|fourni(?:t|ssent)|produi(?:t|sent)|presente(?:nt)?|transmet(?:tent)?|annexe(?:nt)?|verse(?:nt)?|depose(?:nt)?|ajoute(?:nt)?|complete(?:nt)?|signe(?:nt)?|renseigne(?:nt)?|communique(?:nt)?|justifie(?:nt)?)$/,
  TELLS =
    /^(?:precise(?:nt)?|indique(?:nt)?|decri(?:t|vent)|detaille(?:nt)?|atteste(?:nt)?|declare(?:nt)?|chiffre(?:nt)?|propose(?:nt)?|mentionne(?:nt)?|expose(?:nt)?|respecte(?:nt)?)$/;
/** « La consultation est passée selon la procédure de l'appel d'offres ouvert ». */
export const PROCEDURES: [RegExp, string][] = [
  [/appel d'offres ouvert/, 'appel d’offres ouvert'],
  [/appel d'offres restreint/, 'appel d’offres restreint'],
  [/dialogue competitif/, 'dialogue compétitif'],
  [/procedure adaptee ouverte/, 'procédure adaptée ouverte'],
  [/procedure adaptee restreinte/, 'procédure adaptée restreinte'],
  [/procedure adaptee|\bmapa\b/, 'procédure adaptée'],
  [/procedure avec negociation|procedure concurrentielle/, 'procédure avec négociation'],
  [/sans (?:publicite|mise en concurrence)|gre a gre/, 'marché sans publicité ni mise en concurrence'],
];
/** « La redevance du mois est réduite de 5 % » : une pénalité qui ne dit pas son nom. */
export const REDUCTION =
  /\b(?:redevances?|factures?|forfait|remuneration|mensualites?|prix|loyer)\b[^.;]{0,60}\b(?:reduite?s?|minoree?s?|diminuee?s?|refactionnee?s?)\b|\b(?:refaction|reduction|minoration|abattement) (?:de |d')\d/;
/** « Passé ce délai, elles ne seront pas examinées » : le sujet est dans la phrase d'avant, la conséquence est toujours la même. */
export const LATE =
  /\bce qui (?:arriv|parvien)\w+ (?:apres|ensuite|en retard|trop tard|plus tard|au-dela)\b|\b(?:recue?s?|arrivee?s?|remise?s?|deposee?s?|parvenue?s?) (?:apres|au-dela|hors)\b|\bpasse (?:ce delai|cette (?:date|heure|limite))\b|\b(?:apres|au-dela de|hors) (?:l'echeance|la date(?: limite)?|cette date|ce delai|l'heure limite|delai|la limite)\b/;
/** « Il n'est pas nécessaire de répondre à tous » : une facilité de réponse, pas une prestation écartée. */
export const EASED =
  /\b(?:n'est|ne sera|ne sont) pas (?:necessaires?|obligatoires?|indispensables?|exigee?s?|requis(?:e|es)?|demandee?s?) (?:de |d'|a |au stade |pour )\s?(?:repondre|signer|joindre|fournir|produire|remettre|se deplacer|presenter|soumissionner|candidater|chiffrer|tout|la signature|du depot|postuler)/;
/** « Les prestations sont regroupées en trois blocs : », « le périmètre couvre : » : chaque ligne qui suit entre dans le marché. */
export const COVERS =
  /\b(?:prestations?|perimetre|marche|missions?|activites?|services?|travaux|besoin|contrat|titulaire|prestataire)\b[^.;:]{0,70}\b(?:compren\w+|comport\w+|couvr\w+|regroup\w+|reparti\w*|recouvr\w+|inclu\w+|port\w+ sur|concern\w+|organisee?s?|s'articul\w+|decoup\w+|decompos\w+|suivant\w*)\b[^;:]*:$/;
