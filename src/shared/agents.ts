/** Agents spécialisés : ce que chacun lit, produit et propose. Aucun n'écrit dans une affaire sans décision humaine, sauf le plan de travail, dont chaque tâche attend une relecture. */
export type AgentKey = 'analyse' | 'exigences' | 'competences' | 'offres' | 'plan' | 'redaction' | 'conformite' | 'suivi';
export interface AgentSpec {
  name: string;
  job: string;
  /** Ce qu'il lit. */ reads: string;
  /** Ce qu'il rend. */ gives: string;
  after: AgentKey[];
  proposes: ProposalKind[];
  icon: string;
}
export type ProposalKind =
  'fiche' | 'question' | 'exigence' | 'risque' | 'offre' | 'enseignement' | 'tache' | 'affectation' | 'echeance' | 'relance' | 'contenu';
/** Une proposition est un appel à l'API, gardé en attente. L'accepter l'exécute avec les droits de la personne qui accepte. */
export const PROPOSAL_KINDS: Record<ProposalKind, { label: string; verb: string }> = {
  fiche: { label: 'Mise à jour du dossier', verb: 'Mettre à jour' },
  question: { label: 'Question au client', verb: 'Ajouter la question' },
  exigence: { label: 'Qualification d’exigence', verb: 'Appliquer' },
  risque: { label: 'Risque à suivre', verb: 'Ajouter le risque' },
  offre: { label: 'Offre à mobiliser', verb: 'Retenir l’offre' },
  enseignement: { label: 'Enseignement à reprendre', verb: 'Retenir' },
  tache: { label: 'Tâche à créer', verb: 'Créer la tâche' },
  affectation: { label: 'Affectation', verb: 'Affecter' },
  echeance: { label: 'Nouvelle échéance', verb: 'Replanifier' },
  relance: { label: 'Relance', verb: 'Relancer' },
  contenu: { label: 'Texte à relire', verb: 'Enregistrer en brouillon' },
};
export const AGENTS: Record<AgentKey, AgentSpec> = {
  analyse: {
    name: 'Analyste du dossier',
    job: 'Lit le dossier de consultation, en extrait les faits et contrôle les dates.',
    reads: 'Documents du client',
    gives: 'Exigences, note de synthèse, questions au client',
    after: [],
    proposes: ['fiche', 'question'],
    icon: 'FileSearch',
  },
  exigences: {
    name: 'Qualificateur d’exigences',
    job: 'Repère les doublons, les exigences mal classées et celles qui en cachent plusieurs.',
    reads: 'Exigences et passages d’origine',
    gives: 'Corrections de qualification',
    after: ['analyse'],
    proposes: ['exigence', 'question'],
    icon: 'ListChecks',
  },
  competences: {
    name: 'Expert compétences',
    job: 'Compare les compétences demandées à celles de l’équipe et du vivier.',
    reads: 'Exigences, collaborateurs, vivier, charge',
    gives: 'Compétences manquantes, personnes à mobiliser',
    after: ['exigences', 'plan'],
    proposes: ['affectation', 'risque', 'tache'],
    icon: 'Users',
  },
  offres: {
    name: 'Chercheur de références',
    job: 'Rapproche les exigences du catalogue d’offres et des réponses passées.',
    reads: 'Offres publiées, PDF, enseignements, réponses validées',
    gives: 'Offres à mobiliser, preuves, écarts',
    after: ['exigences'],
    proposes: ['offre', 'enseignement'],
    icon: 'BookOpenCheck',
  },
  plan: {
    name: 'Planificateur',
    job: 'Transforme les exigences en tâches, avec responsable, compétences, échéance et dépendances.',
    reads: 'Exigences, activités, date de remise',
    gives: 'Plan de travail à relire',
    after: ['exigences', 'offres'],
    proposes: ['tache'],
    icon: 'GanttChart',
  },
  redaction: {
    name: 'Rédacteur',
    job: 'Prépare un premier texte pour les livrables vides, à partir des offres et des réponses passées.',
    reads: 'Exigences de la tâche, offres retenues, réponses validées',
    gives: 'Textes sourcés à relire',
    after: ['plan', 'offres'],
    proposes: ['contenu'],
    icon: 'PenLine',
  },
  conformite: {
    name: 'Contrôleur',
    job: 'Cherche les écarts, les engagements intenables et ce qui manque avant de valider.',
    reads: 'Tout le dossier',
    gives: 'Risques, incohérences, informations manquantes',
    after: ['redaction', 'competences'],
    proposes: ['risque', 'question', 'tache'],
    icon: 'ShieldCheck',
  },
  suivi: {
    name: 'Veilleur',
    job: 'Surveille les échéances, les blocages et la charge.',
    reads: 'Planning, statuts, charge',
    gives: 'Relances et replanifications',
    after: ['conformite'],
    proposes: ['relance', 'echeance', 'affectation'],
    icon: 'BellRing',
  },
};
export const AGENT_KEYS = Object.keys(AGENTS) as AgentKey[];
export type RunStatus = 'en_attente' | 'en_cours' | 'terminee' | 'echec' | 'annulee';
export const RUN_STATUSES: Record<RunStatus, string> = {
  en_attente: 'En attente',
  en_cours: 'En cours',
  terminee: 'Terminée',
  echec: 'En échec',
  annulee: 'Arrêtée',
};
export type ProposalStatus = 'proposee' | 'acceptee' | 'refusee' | 'perimee';
export const PROPOSAL_STATUSES: Record<ProposalStatus, string> = {
  proposee: 'À décider',
  acceptee: 'Acceptée',
  refusee: 'Refusée',
  perimee: 'Dépassée',
};
export interface Source {
  kind: 'exigence' | 'document' | 'offre' | 'reponse' | 'connaissance' | 'tache' | 'consultant' | 'personne' | 'calcul';
  id?: string | null;
  label: string;
  place?: string | null;
  page?: number | null;
  excerpt?: string | null;
  affairId?: string | null;
}
