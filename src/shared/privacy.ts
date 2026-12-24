/** Données personnelles : durées de conservation et modèle de registre. Les bases légales sont des propositions, à valider par le délégué à la protection des données de l'entreprise. */
export interface Retention {
  /** Notifications et courriels, en jours. */ avisJours: number;
  /** Échanges des connecteurs, imports, travaux et sessions fermées, en jours. */ tracesJours: number;
  /** Affaires closes, en mois : au-delà, leur suppression est proposée. */ affairesMois: number;
  /** Profils du vivier sans mise à jour, en mois : au-delà, leur effacement est proposé. */ vivierMois: number;
}
export const RETENTION: Record<keyof Retention, { label: string; unit: string; help: string; auto: boolean }> = {
  avisJours: { label: 'Notifications et courriels', unit: 'jours', help: 'Effacés chaque jour, sans action de votre part', auto: true },
  tracesJours: {
    label: 'Traces techniques',
    unit: 'jours',
    help: 'Sessions fermées, échanges des connecteurs, contenu des fichiers importés, travaux terminés',
    auto: true,
  },
  affairesMois: {
    label: 'Affaires closes',
    unit: 'mois',
    help: 'Au-delà, l’affaire est proposée à la suppression : une personne décide',
    auto: false,
  },
  vivierMois: {
    label: 'Profils du vivier sans mise à jour',
    unit: 'mois',
    help: 'Au-delà, le profil est proposé à l’effacement : une personne décide',
    auto: false,
  },
};
export const DEFAULT_RETENTION: Retention = { avisJours: 180, tracesJours: 365, affairesMois: 60, vivierMois: 24 };

export interface Processing {
  key: string;
  name: string;
  purpose: string;
  basis: string;
  people: string;
  data: string;
  keep(r: Retention): string;
}
export const REGISTER: Processing[] = [
  {
    key: 'comptes',
    name: 'Comptes et habilitations',
    purpose: 'Authentifier les utilisateurs et appliquer leurs droits',
    basis: 'Intérêt légitime de l’employeur',
    people: 'Collaborateurs',
    data: 'Nom, prénom, adresse professionnelle, fonction, rattachement, photo facultative, présence, dates de connexion',
    keep: () => 'Durée du compte, puis anonymisation à la demande',
  },
  {
    key: 'reponses',
    name: 'Préparation des réponses',
    purpose: 'Répartir le travail, produire et valider les contributions',
    basis: 'Intérêt légitime',
    people: 'Collaborateurs, interlocuteurs cités dans les dossiers de consultation',
    data: 'Tâches, contributions, commentaires, décisions, documents reçus des clients',
    keep: (r) => `${r.affairesMois} mois après la clôture de l’affaire`,
  },
  {
    key: 'vivier',
    name: 'Vivier de consultants',
    purpose: 'Proposer des profils sur les missions',
    basis: 'Mesures précontractuelles, ou consentement de la personne',
    people: 'Collaborateurs et consultants externes',
    data: 'Identité, compétences, expériences, certifications, disponibilité, tarif',
    keep: (r) => `${r.vivierMois} mois après la dernière mise à jour`,
  },
  {
    key: 'contacts',
    name: 'Contacts des clients',
    purpose: 'Suivre la relation commerciale',
    basis: 'Intérêt légitime',
    people: 'Interlocuteurs des clients',
    data: 'Nom, fonction, adresse et téléphone professionnels',
    keep: () => 'Durée de la relation, puis retrait à la main',
  },
  {
    key: 'journal',
    name: 'Journal et sécurité',
    purpose: 'Prouver qui a fait quoi, détecter un usage anormal',
    basis: 'Intérêt légitime, obligation de sécurité (article 32 du RGPD)',
    people: 'Collaborateurs',
    data: 'Auteur, action, date, objet concerné, adresse IP des sessions',
    keep: (r) => `Journal : durée du service, non modifiable. Sessions : ${r.tracesJours} jours`,
  },
  {
    key: 'ia',
    name: 'Assistance par un modèle d’IA',
    purpose: 'Analyser les dossiers, préparer tâches et textes',
    basis: 'Intérêt légitime',
    people: 'Toute personne citée dans les documents transmis',
    data: 'Extraits des dossiers, exigences, noms et compétences utiles à la demande',
    keep: () => 'Selon le contrat passé avec le fournisseur du modèle',
  },
];
