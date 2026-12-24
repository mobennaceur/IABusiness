/** Vocabulaire de la plateforme : entreprises clientes, licences, facturation, exploitation. Partagé par l'API et l'interface. */

export type TenantStatus = 'essai' | 'active' | 'suspendue' | 'resiliee';
export const TENANT_STATUSES: Record<TenantStatus, { label: string; help: string }> = {
  essai: { label: 'Essai', help: 'Toutes les fonctions sont ouvertes jusqu’à la fin de la période d’essai' },
  active: { label: 'Active', help: 'Abonnement en cours' },
  suspendue: { label: 'Suspendue', help: 'Lecture et export seulement, jusqu’à la régularisation' },
  resiliee: { label: 'Résiliée', help: 'Accès réservé aux administrateurs, pour récupérer les données avant leur suppression' },
};
export type TenantKind = 'client' | 'demonstration';

/** Fonctions que l'exploitant ouvre ou coupe, pour tous ou entreprise par entreprise. */
export const FEATURES = {
  agents: { label: 'Agents IA', help: 'Missions d’agents, assistant et propositions à valider' },
  predictif: { label: 'Analyse prédictive', help: 'Chances de succès et facteurs explicatifs' },
  offres: { label: 'Catalogue d’offres', help: 'Offres des responsables d’activité et recommandations' },
  workflows: { label: 'Workflows personnalisés', help: 'Éditeur de workflow et versions propres à l’entreprise' },
  staffing: { label: 'Compétences et staffing', help: 'Vivier, missions et rapprochement' },
  connecteurs: { label: 'Connecteurs', help: 'Microsoft 365, CRM, gestion de projet, webhooks' },
  api: { label: 'API', help: 'Clés d’API et appels par des applications tierces' },
  sso: { label: 'Connexion unique', help: 'Authentification par l’annuaire de l’entreprise' },
} as const;
export type Feature = keyof typeof FEATURES;

export interface Quotas {
  /** Licences qu'une entreprise peut ouvrir ; vide : sans limite. */ licences: number | null;
  stockageGo: number | null;
  documentsMois: number | null;
  iaUsdMois: number | null;
  appelsApiMinute: number | null;
}
export const QUOTAS: Record<keyof Quotas, { label: string; unit: string }> = {
  licences: { label: 'Licences', unit: 'licences' },
  stockageGo: { label: 'Stockage', unit: 'Go' },
  documentsMois: { label: 'Documents lus par mois', unit: 'documents' },
  iaUsdMois: { label: 'Dépense d’IA par mois', unit: '$' },
  appelsApiMinute: { label: 'Appels d’API par minute', unit: 'appels' },
};
export const DEFAULT_QUOTAS: Quotas = { licences: null, stockageGo: 50, documentsMois: 5000, iaUsdMois: 300, appelsApiMinute: 600 };

/** Prix public : 15 € hors taxes par utilisateur actif sous licence et par mois. */
export const LICENCE_CENTS = 1500,
  TRIAL_DAYS = 30,
  VAT_RATE = 20;

export type SubscriptionStatus = 'essai' | 'active' | 'impayee' | 'suspendue' | 'resiliee';
export const SUBSCRIPTION_STATUSES: Record<SubscriptionStatus, string> = {
  essai: 'Période d’essai',
  active: 'En cours',
  impayee: 'Facture en retard',
  suspendue: 'Suspendu',
  resiliee: 'Résilié',
};
export type InvoiceStatus = 'brouillon' | 'emise' | 'payee' | 'annulee';
export const INVOICE_STATUSES: Record<InvoiceStatus, string> = {
  brouillon: 'Brouillon',
  emise: 'À régler',
  payee: 'Réglée',
  annulee: 'Annulée par avoir',
};
export type PaymentMethod = 'virement' | 'carte' | 'prelevement' | 'cheque' | 'autre' | 'report';
export const PAYMENT_METHODS: Record<PaymentMethod, string> = {
  virement: 'Virement',
  carte: 'Carte',
  prelevement: 'Prélèvement SEPA',
  cheque: 'Chèque',
  autre: 'Autre',
  report: 'Report de trop-perçu',
};
/** Moyens qu'une personne peut saisir : un report se calcule. */
export const ENTERED_METHODS = ['virement', 'carte', 'prelevement', 'cheque', 'autre'] as const;
/** Identité de l'émetteur des factures, saisie par l'exploitant. */
export interface Issuer {
  legalName: string;
  legalForm: string;
  capital: string;
  registration: string;
  registry: string;
  vatNumber: string;
  addressLine1: string;
  postalCode: string;
  city: string;
  country: string;
  email: string;
  iban: string;
  bic: string;
}
/** Règles de facturation, réglables par l'exploitant. */
export interface BillingRules {
  vatRate: number;
  paymentDays: number;
  lateRate: number | null;
  numberPrefix: string;
  reminderDays: number[];
  suspendAfterDays: number;
  retentionDays: number;
  trialDays: number;
}
export interface BillingProfile {
  legalName: string | null;
  registration: string | null;
  vatNumber: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  country: string;
  email: string | null;
  purchaseOrder: string | null;
  paymentMethod: 'virement' | 'carte' | 'prelevement';
}
export const PAYMENT_STATUSES = { recu: 'Reçu', en_cours: 'En cours', refuse: 'Refusé', rembourse: 'Remboursé' } as const;

/* ---------- Exploitation de la plateforme ---------- */
export const PLATFORM_PERMISSIONS = {
  'organisations.voir': 'Consulter les entreprises clientes',
  'organisations.gerer': 'Créer, suspendre et configurer une entreprise',
  'facturation.voir': 'Consulter abonnements et factures',
  'facturation.gerer': 'Émettre factures et avoirs, enregistrer des règlements',
  'supervision.voir': 'Suivre l’usage, les intégrations, les travaux et les erreurs',
  'supervision.agir': 'Relancer un travail, clore une erreur',
  'reglages.gerer': 'Modifier les réglages généraux, les fonctions et les quotas',
  'equipe.gerer': 'Gérer les administrateurs de la plateforme',
  'journal.voir': 'Consulter le journal de la plateforme',
} as const;
export type PlatformPermission = keyof typeof PLATFORM_PERMISSIONS;
export type PlatformRole = 'proprietaire' | 'exploitation' | 'facturation' | 'support';
export const PLATFORM_ROLES: Record<PlatformRole, { name: string; description: string; permissions: PlatformPermission[] }> = {
  proprietaire: {
    name: 'Propriétaire',
    description: 'Tous les droits, y compris sur les autres administrateurs',
    permissions: Object.keys(PLATFORM_PERMISSIONS) as PlatformPermission[],
  },
  exploitation: {
    name: 'Exploitation',
    description: 'Ouvre et configure les entreprises, supervise le service',
    permissions: [
      'organisations.voir',
      'organisations.gerer',
      'facturation.voir',
      'supervision.voir',
      'supervision.agir',
      'reglages.gerer',
      'journal.voir',
    ],
  },
  facturation: {
    name: 'Facturation',
    description: 'Suit abonnements, factures et règlements',
    permissions: ['organisations.voir', 'facturation.voir', 'facturation.gerer', 'journal.voir'],
  },
  support: {
    name: 'Support',
    description: 'Consulte l’état des entreprises et des travaux',
    permissions: ['organisations.voir', 'supervision.voir'],
  },
};

/** Compteurs tenus au fil des actions. */
export const METRICS = {
  connexions: 'Connexions',
  affaires: 'Affaires créées',
  documents: 'Documents lus',
  octets: 'Volume déposé',
  analyses: 'Analyses',
  taches: 'Tâches générées',
  missions_agents: 'Missions d’agents',
  questions: 'Questions à l’assistant',
  recherches: 'Recherches',
  exports: 'Exports',
  imports: 'Imports',
  appels_api: 'Appels par clé d’API',
  synchronisations: 'Synchronisations',
  messages: 'Messages envoyés',
} as const;
export type Metric = keyof typeof METRICS;
export type PresenceStatus = 'disponible' | 'occupe' | 'absent';
export const PRESENCES: Record<PresenceStatus, string> = { disponible: 'Disponible', occupe: 'Occupé', absent: 'Absent' };
