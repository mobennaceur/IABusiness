/** Vocabulaire métier partagé par l'API et l'interface. Les libellés affichés vivent ici et nulle part ailleurs. */

export type ConsultationType = 'RFI' | 'RFP' | 'RFQ';
export const CONSULTATION_TYPES: Record<ConsultationType, string> = {
  RFI: 'RFI, demande d’information',
  RFP: 'RFP, demande de proposition',
  RFQ: 'RFQ, demande de prix',
};

export type ServiceType = 'forfait' | 'regie' | 'mco' | 'hybride';
export const SERVICE_TYPES: Record<ServiceType, string> = { forfait: 'Forfait', regie: 'Régie', mco: 'MCO', hybride: 'Hybride' };

export type Priority = 'P1' | 'P2' | 'P3' | 'P4';
export const PRIORITIES: Record<Priority, string> = { P1: 'Critique', P2: 'Haute', P3: 'Normale', P4: 'Basse' };

export type Confidentiality = 'standard' | 'restreinte';
export const CONFIDENTIALITIES: Record<Confidentiality, string> = { standard: 'Standard', restreinte: 'Restreinte aux membres' };

/* ---------- Cycle de vie d'une affaire ---------- */

export type Stage =
  | 'qualification'
  | 'analyse'
  | 'contribution'
  | 'staffing'
  | 'audit'
  | 'chiffrage'
  | 'validation'
  | 'proposition'
  | 'remise'
  | 'resultat'
  | 'rex'
  | 'cloture';

export const STAGES: Record<Stage, { label: string; /** Avec son article, pour les phrases. */ name: string; doing: string }> = {
  qualification: { label: 'Qualification', name: 'la qualification', doing: 'Décider de répondre ou non' },
  analyse: { label: 'Analyse', name: 'l’analyse', doing: 'Établir et revoir les exigences' },
  contribution: { label: 'Contributions', name: 'les contributions', doing: 'Produire les réponses par expertise' },
  staffing: { label: 'Staffing', name: 'le staffing', doing: 'Identifier et retenir les profils' },
  audit: { label: 'Audit', name: 'l’audit', doing: 'Contrôler la cohérence du dossier' },
  chiffrage: { label: 'Chiffrage', name: 'le chiffrage', doing: 'Construire et justifier le prix' },
  validation: { label: 'Validation', name: 'la validation', doing: 'Faire approuver le chiffrage' },
  proposition: { label: 'Proposition', name: 'la proposition', doing: 'Composer et valider la présentation' },
  remise: { label: 'Remise', name: 'la remise', doing: 'Déposer l’offre chez le client' },
  resultat: { label: 'Résultat', name: 'le résultat', doing: 'Soutenir et attendre la décision' },
  rex: { label: 'REX', name: 'le REX', doing: 'Tirer les enseignements' },
  cloture: { label: 'Clôturée', name: 'la clôture', doing: 'Affaire archivée' },
};

/** « Passer à l'audit », « Passer au chiffrage », « Passer aux contributions ». */
export const stepTo = (s: Stage): string =>
  s === 'cloture'
    ? 'Clôturer l’affaire'
    : `Passer ${STAGES[s].name
        .replace(/^les /, 'aux ')
        .replace(/^le /, 'au ')
        .replace(/^(?=la |l’)/, 'à ')}`;

/** Le parcours dépend de la nature de l'offre : une régie passe par le staffing, une RFI n'est pas chiffrée. */
export function stageFlow(serviceType: ServiceType, consultationType: ConsultationType): Stage[] {
  const build: Stage[] = serviceType === 'regie' ? ['staffing'] : ['contribution'];
  const price: Stage[] = consultationType === 'RFI' ? [] : ['chiffrage', 'validation'];
  return ['qualification', 'analyse', ...build, 'audit', ...price, 'proposition', 'remise', 'resultat', 'rex', 'cloture'];
}
/** Étapes où l'offre reste à remettre. À l'étape « Remise », elle l'est jusqu'à l'enregistrement du dépôt (`submittedAt`). */
export const OPEN_STAGES: Stage[] = [
  'qualification',
  'analyse',
  'contribution',
  'staffing',
  'audit',
  'chiffrage',
  'validation',
  'proposition',
  'remise',
];

export type AffairState = 'active' | 'suspendue' | 'abandonnee';
export const AFFAIR_STATES: Record<AffairState, string> = { active: 'Active', suspendue: 'Suspendue', abandonnee: 'Abandonnée' };

export type Outcome = 'gagnee' | 'perdue' | 'abandonnee' | 'sans_suite';
export const OUTCOMES: Record<Outcome, string> = { gagnee: 'Gagnée', perdue: 'Perdue', abandonnee: 'Abandonnée', sans_suite: 'Sans suite' };

/* ---------- Analyse ---------- */

export type Nature = 'fait' | 'deduction' | 'hypothese' | 'recommandation' | 'a_confirmer';
export const NATURES: Record<Nature, { label: string; help: string }> = {
  fait: { label: 'Fait', help: 'Écrit dans le dossier, extrait retrouvé dans la source' },
  deduction: { label: 'Déduction', help: 'Conclusion tirée d’éléments du dossier' },
  hypothese: { label: 'Hypothèse', help: 'Supposition nécessaire pour avancer, non écrite par le client' },
  recommandation: { label: 'Recommandation', help: 'Conseil pour la réponse, sans valeur d’exigence' },
  a_confirmer: { label: 'À confirmer', help: 'Information absente ou incertaine, à vérifier auprès du client' },
};

export type Category =
  | 'contexte'
  | 'objectif'
  | 'fonctionnel'
  | 'technique'
  | 'architecture'
  | 'securite'
  | 'reglementaire'
  | 'sla'
  | 'planning'
  | 'organisation'
  | 'competence'
  | 'livrable'
  | 'critere'
  | 'eliminatoire'
  | 'volumetrie'
  | 'budget'
  | 'exclusion'
  | 'contractuel'
  | 'ambiguite'
  | 'contradiction'
  | 'manquant'
  | 'risque';
export const CATEGORIES: Record<Category, { label: string; group: 'cadre' | 'exigence' | 'reponse' | 'vigilance' }> = {
  contexte: { label: 'Contexte', group: 'cadre' },
  objectif: { label: 'Objectif', group: 'cadre' },
  volumetrie: { label: 'Volumétrie', group: 'cadre' },
  budget: { label: 'Budget', group: 'cadre' },
  planning: { label: 'Planning', group: 'cadre' },
  contractuel: { label: 'Cadre contractuel', group: 'cadre' },
  exclusion: { label: 'Hors périmètre', group: 'cadre' },
  fonctionnel: { label: 'Exigence fonctionnelle', group: 'exigence' },
  technique: { label: 'Exigence technique', group: 'exigence' },
  architecture: { label: 'Contrainte d’architecture', group: 'exigence' },
  securite: { label: 'Sécurité', group: 'exigence' },
  reglementaire: { label: 'Réglementaire', group: 'exigence' },
  sla: { label: 'Niveau de service', group: 'exigence' },
  organisation: { label: 'Organisation et gouvernance', group: 'exigence' },
  competence: { label: 'Compétence attendue', group: 'exigence' },
  livrable: { label: 'Livrable attendu', group: 'reponse' },
  critere: { label: 'Critère de notation', group: 'reponse' },
  eliminatoire: { label: 'Condition éliminatoire', group: 'reponse' },
  ambiguite: { label: 'Ambiguïté', group: 'vigilance' },
  contradiction: { label: 'Contradiction', group: 'vigilance' },
  manquant: { label: 'Information manquante', group: 'vigilance' },
  risque: { label: 'Risque de non-conformité', group: 'vigilance' },
};
export const CATEGORY_GROUPS = {
  cadre: 'Cadre du dossier',
  exigence: 'Exigences',
  reponse: 'Forme de la réponse',
  vigilance: 'Points de vigilance',
} as const;
export const REQUIREMENT_CATEGORIES: Category[] = [
  'fonctionnel',
  'technique',
  'architecture',
  'securite',
  'reglementaire',
  'sla',
  'organisation',
  'competence',
  'livrable',
  'eliminatoire',
];

export type Obligation = 'obligatoire' | 'souhaite' | 'information';
export const OBLIGATIONS: Record<Obligation, string> = { obligatoire: 'Obligatoire', souhaite: 'Souhaité', information: 'Information' };

export type ReviewStatus = 'propose' | 'accepte' | 'corrige' | 'rejete';
export const REVIEW_STATUSES: Record<ReviewStatus, string> = { propose: 'À revoir', accepte: 'Retenu', corrige: 'Corrigé', rejete: 'Écarté' };

/** Qui a produit la donnée. Affiché partout où un contenu n'a pas été saisi par une personne. */
export type Origin = 'claude' | 'regles' | 'humain' | 'import' | 'rex' | 'agent';
export const ORIGINS: Record<Origin, { label: string; help: string }> = {
  claude: { label: 'Claude', help: 'Produit par un modèle Claude, à relire' },
  regles: { label: 'Règles', help: 'Produit par le moteur de règles, sans modèle de langage' },
  humain: { label: 'Saisi', help: 'Saisi ou réécrit par une personne' },
  import: { label: 'Importé', help: 'Repris d’un fichier importé' },
  rex: { label: 'REX', help: 'Issu d’un retour d’expérience' },
  agent: { label: 'Agent', help: 'Proposé par un agent IA, accepté par une personne' },
};

/* ---------- Tâches ---------- */

export type TaskStatus = 'a_faire' | 'en_cours' | 'bloquee' | 'a_valider' | 'validee' | 'annulee';
export const TASK_STATUSES: Record<TaskStatus, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  bloquee: 'Bloquée',
  a_valider: 'À valider',
  validee: 'Validée',
  annulee: 'Annulée',
};
export type TaskKind = 'tache' | 'sous_tache' | 'jalon';
export type Phase = 'cadrage' | 'conception' | 'production' | 'consolidation' | 'remise';
export const PHASES: Record<Phase, string> = {
  cadrage: 'Cadrage',
  conception: 'Conception',
  production: 'Production',
  consolidation: 'Consolidation',
  remise: 'Remise',
};
export type DeliverableStatus = 'attendu' | 'brouillon' | 'soumis' | 'valide' | 'rejete';
export const DELIVERABLE_STATUSES: Record<DeliverableStatus, string> = {
  attendu: 'Attendu',
  brouillon: 'Brouillon',
  soumis: 'Soumis',
  valide: 'Validé',
  rejete: 'À reprendre',
};

/** Rubriques de la proposition. Un livrable alimente une rubrique du deck. */
export const SECTIONS = {
  synthese: 'Synthèse exécutive',
  contexte: 'Compréhension du contexte',
  enjeux: 'Enjeux et objectifs',
  solution: 'Réponse proposée',
  architecture: 'Architecture et solution technique',
  data: 'Données et intégration',
  securite: 'Sécurité et conformité',
  methode: 'Méthode de réalisation',
  organisation: 'Organisation et équipe',
  gouvernance: 'Gouvernance',
  planning: 'Planning',
  transition: 'Transition et déploiement',
  support: 'Support et maintenance',
  engagements: 'Engagements de service',
  livrables: 'Livrables',
  risques: 'Risques et mesures',
  references: 'Références',
  hypotheses: 'Hypothèses',
  chiffrage: 'Chiffrage',
} as const;
export type Section = keyof typeof SECTIONS;

/* ---------- Audit qualité ---------- */

export type AuditAxis = 'metier' | 'technique' | 'operationnel' | 'conformite' | 'redaction';
export const AUDIT_AXES: Record<AuditAxis, { label: string; weight: number }> = {
  metier: { label: 'Cohérence métier', weight: 20 },
  technique: { label: 'Cohérence technique', weight: 20 },
  operationnel: { label: 'Cohérence opérationnelle', weight: 20 },
  conformite: { label: 'Conformité', weight: 25 },
  redaction: { label: 'Rédaction et différenciation', weight: 15 },
};
export type Severity = 'bloquante' | 'majeure' | 'mineure';
export const SEVERITIES: Record<Severity, string> = { bloquante: 'Bloquante', majeure: 'Majeure', mineure: 'Mineure' };
export type RecoStatus = 'ouverte' | 'acceptee' | 'modifiee' | 'refusee' | 'traitee';
export const RECO_STATUSES: Record<RecoStatus, string> = {
  ouverte: 'À décider',
  acceptee: 'Acceptée',
  modifiee: 'Acceptée avec modification',
  refusee: 'Refusée',
  traitee: 'Traitée',
};

/* ---------- Chiffrage ---------- */

export type Seniority = 'junior' | 'confirme' | 'senior' | 'expert';
export const SENIORITIES: Record<Seniority, string> = { junior: 'Junior', confirme: 'Confirmé', senior: 'Senior', expert: 'Expert' };
export type LineNature = 'ponctuel' | 'recurrent' | 'transition';
export const LINE_NATURES: Record<LineNature, string> = { ponctuel: 'Ponctuel', recurrent: 'Récurrent', transition: 'Transition' };
export type EstimateStatus = 'brouillon' | 'soumis' | 'approuve' | 'refuse' | 'a_corriger' | 'remplace';
export const ESTIMATE_STATUSES: Record<EstimateStatus, string> = {
  brouillon: 'Brouillon',
  soumis: 'En validation',
  approuve: 'Approuvé',
  refuse: 'Refusé',
  a_corriger: 'À corriger',
  remplace: 'Remplacé',
};
export type Confidence = 'haute' | 'moyenne' | 'basse';
export const CONFIDENCES: Record<Confidence, string> = { haute: 'Haute', moyenne: 'Moyenne', basse: 'Basse' };

export type FactorKey =
  | 'fonctionnelle'
  | 'technique'
  | 'integration'
  | 'existant'
  | 'securite'
  | 'dependances'
  | 'incertitude'
  | 'realisation'
  | 'planning'
  | 'criticite'
  | 'contrat'
  | 'competences';
export const FACTORS: Record<FactorKey, { label: string; question: string; families: string[] }> = {
  fonctionnelle: {
    label: 'Complexité fonctionnelle',
    question: 'Les règles de gestion et les parcours sont-ils nombreux ou imbriqués ?',
    families: ['fonctionnel'],
  },
  technique: {
    label: 'Complexité technique',
    question: 'Les contraintes techniques sortent-elles des pratiques courantes ?',
    families: ['fonctionnel', 'architecture', 'infrastructure'],
  },
  integration: { label: 'Complexité d’intégration', question: 'Combien de systèmes tiers et quels modes d’échange ?', families: ['integration'] },
  existant: { label: 'Maturité de l’existant', question: 'L’existant est-il documenté, supporté et maîtrisé ?', families: ['reprise', 'transition'] },
  securite: {
    label: 'Contraintes de sécurité',
    question: 'Quel niveau d’exigence et quels référentiels ?',
    families: ['securite', 'infrastructure'],
  },
  dependances: {
    label: 'Dépendances externes',
    question: 'La réalisation dépend-elle du client ou de tiers ?',
    families: ['integration', 'deploiement'],
  },
  incertitude: {
    label: 'Niveau d’incertitude',
    question: 'Quelle part du périmètre reste à préciser ?',
    families: ['fonctionnel', 'integration', 'reprise'],
  },
  realisation: {
    label: 'Risque de réalisation',
    question: 'Le dispositif a-t-il déjà été réalisé dans des conditions proches ?',
    families: ['fonctionnel', 'architecture'],
  },
  planning: {
    label: 'Contraintes de planning',
    question: 'Le délai impose-t-il des travaux en parallèle ou des renforts ?',
    families: ['pilotage', 'fonctionnel'],
  },
  criticite: { label: 'Criticité du service', question: 'Quel est l’impact d’une interruption pour le client ?', families: ['service', 'test'] },
  contrat: {
    label: 'Engagements contractuels',
    question: 'Les pénalités et engagements de résultat sont-ils contraignants ?',
    families: ['service', 'pilotage'],
  },
  competences: {
    label: 'Disponibilité des compétences',
    question: 'Les profils nécessaires sont-ils présents et disponibles ?',
    families: ['fonctionnel', 'infrastructure', 'service'],
  },
};
/** Famille de travaux d'une ligne de chiffrage : elle détermine les facteurs qui s'y appliquent. */
export const WORK_FAMILIES = {
  fonctionnel: 'Conception et développement',
  architecture: 'Architecture',
  integration: 'Intégration',
  data: 'Données et restitution',
  infrastructure: 'Infrastructure',
  securite: 'Sécurité',
  reprise: 'Reprise et migration',
  test: 'Recette et qualité',
  deploiement: 'Déploiement et accompagnement',
  pilotage: 'Pilotage',
  service: 'Service récurrent',
  transition: 'Transition',
  mission: 'Mission en régie',
} as const;
export type WorkFamily = keyof typeof WORK_FAMILIES;

/* ---------- Validation ---------- */

/** Objets dont le circuit se règle en administration. */
export type PolicyObject = 'chiffrage' | 'staffing' | 'proposition';
export const POLICY_OBJECTS: Record<PolicyObject, string> = { chiffrage: 'Chiffrage', staffing: 'Staffing', proposition: 'Proposition' };
/** Une étape de workflow porte ses propres valideurs. */
export type ApprovalObject = PolicyObject | 'etape';
export const APPROVAL_OBJECTS: Record<ApprovalObject, string> = { ...POLICY_OBJECTS, etape: 'Étape' };
export type ApprovalStatus = 'en_cours' | 'approuve' | 'refuse' | 'a_corriger' | 'annule';
export const APPROVAL_STATUSES: Record<ApprovalStatus, string> = {
  en_cours: 'En cours',
  approuve: 'Approuvé',
  refuse: 'Refusé',
  a_corriger: 'Correction demandée',
  annule: 'Annulé',
};
export type Resolver = 'responsable_activite' | 'directeur_division' | 'direction_commerciale' | 'autorite_financiere' | 'commercial';
export const RESOLVERS: Record<Resolver, string> = {
  responsable_activite: 'Responsables des activités chiffrées',
  directeur_division: 'Directeur de la division de l’affaire',
  direction_commerciale: 'Direction commerciale',
  autorite_financiere: 'Autorité financière',
  commercial: 'Commercial responsable',
};

/* ---------- Staffing ---------- */

export type Availability = 'confirmee' | 'declaree' | 'inconnue';
export const AVAILABILITIES: Record<Availability, { label: string; help: string }> = {
  confirmee: { label: 'Confirmée', help: 'Vérifiée auprès du consultant ou de son manager' },
  declaree: { label: 'Supposée', help: 'Issue du planning ou d’un import, non vérifiée' },
  inconnue: { label: 'Inconnue', help: 'Aucune information exploitable' },
};
export type CandidacyStatus = 'evalue' | 'shortlist' | 'en_validation' | 'valide' | 'refuse';
export const CANDIDACY_STATUSES: Record<CandidacyStatus, string> = {
  evalue: 'Évalué',
  shortlist: 'Shortlist',
  en_validation: 'En validation',
  valide: 'Validé',
  refuse: 'Écarté',
};
export type MatchCriterion =
  'competences' | 'experiences' | 'seniorite' | 'disponibilite' | 'demarrage' | 'tjm' | 'localisation' | 'certifications' | 'langues';
export const MATCH_CRITERIA: Record<MatchCriterion, { label: string; weight: number }> = {
  competences: { label: 'Compétences', weight: 28 },
  experiences: { label: 'Expériences', weight: 14 },
  seniorite: { label: 'Séniorité', weight: 8 },
  disponibilite: { label: 'Disponibilité', weight: 12 },
  demarrage: { label: 'Date de démarrage', weight: 8 },
  tjm: { label: 'TJM et budget', weight: 18 },
  localisation: { label: 'Localisation', weight: 5 },
  certifications: { label: 'Certifications', weight: 4 },
  langues: { label: 'Langues', weight: 3 },
};

/* ---------- Connaissance ---------- */

export type KnowledgeKind =
  'bonne_pratique' | 'erreur' | 'risque' | 'hypothese' | 'estimation' | 'methode' | 'coordination' | 'reference' | 'facteur_succes';
export const KNOWLEDGE_KINDS: Record<KnowledgeKind, string> = {
  bonne_pratique: 'Bonne pratique',
  erreur: 'Erreur à éviter',
  risque: 'Risque rencontré',
  hypothese: 'Hypothèse réutilisable',
  estimation: 'Repère de charge',
  methode: 'Méthode',
  coordination: 'Coordination',
  reference: 'Référence',
  facteur_succes: 'Facteur de succès',
};

/* ---------- Documents ---------- */

export type DocKind =
  | 'consultation'
  | 'cahier_charges'
  | 'annexe'
  | 'bordereau_prix'
  | 'sla'
  | 'technique'
  | 'echange'
  | 'livrable'
  | 'proposition'
  | 'chiffrage'
  | 'autre';
export const DOC_KINDS: Record<DocKind, string> = {
  consultation: 'Règlement de consultation',
  cahier_charges: 'Cahier des charges',
  annexe: 'Annexe',
  bordereau_prix: 'Bordereau de prix',
  sla: 'Niveaux de service',
  technique: 'Document technique',
  echange: 'Échange avec le client',
  livrable: 'Livrable interne',
  proposition: 'Proposition',
  chiffrage: 'Chiffrage archivé',
  autre: 'Autre',
};

export type HealthLevel = 'maitrisee' | 'vigilance' | 'risque' | 'terminee';
export const HEALTH_LEVELS: Record<HealthLevel, string> = {
  maitrisee: 'Sous contrôle',
  vigilance: 'À surveiller',
  risque: 'Remise menacée',
  terminee: 'Remise effectuée',
};
