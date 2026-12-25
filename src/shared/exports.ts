/** Documents que l'application produit à partir des données, et formats proposés pour chacun. */
import type { Permission } from './permissions.ts';

export const FORMATS = {
  pdf: { label: 'PDF', mime: 'application/pdf' },
  docx: { label: 'Word', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  xlsx: { label: 'Excel', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  pptx: { label: 'PowerPoint', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  csv: { label: 'CSV', mime: 'text/csv; charset=utf-8' },
} as const;
export type Format = keyof typeof FORMATS;
export type ExportKey =
  | 'analyse'
  | 'conformite'
  | 'plan'
  | 'dossier'
  | 'direction'
  | 'commercial'
  | 'equipe'
  | 'travail'
  | 'portefeuille'
  | 'offres'
  | 'competences'
  | 'consultants'
  | 'clients'
  | 'connaissances'
  | 'historique';
export interface ExportDef {
  label: string;
  help: string;
  formats: Format[];
  /** Droit demandé hors d'une affaire. */ permission?: Permission[];
  /** Document d'une affaire : les droits de l'affaire s'appliquent. */ affair?: Permission[] | 'lecture';
  /** Ne contient que ce qui regarde la personne : le droit d'exporter n'est pas demandé. */ own?: true;
}
/** Tout export demande ce droit, en plus de celui de voir les données. */
export const EXPORT_RIGHT: Permission = 'donnees.exporter';
export const EXPORTS: Record<ExportKey, ExportDef> = {
  analyse: {
    label: 'Analyse de la consultation',
    help: 'Synthèse, exigences sourcées, couverture, compétences, écarts, points à lever et chances',
    formats: ['pdf', 'docx', 'xlsx', 'pptx'],
    affair: ['analyse.revoir', 'affaire.modifier'],
  },
  conformite: {
    label: 'Matrice de conformité',
    help: 'Chaque exigence, sa source, ce qui y répond et l’état de la réponse',
    formats: ['xlsx', 'csv', 'pdf', 'docx'],
    affair: ['analyse.revoir', 'affaire.modifier'],
  },
  plan: {
    label: 'Plan de travail',
    help: 'Tâches, responsables, échéances, dépendances et livrables',
    formats: ['xlsx', 'csv', 'pdf', 'docx', 'pptx'],
    affair: 'lecture',
  },
  dossier: {
    label: 'Point d’avancement de l’affaire',
    help: 'Avancement, alertes, échéances et décisions à prendre, pour un comité',
    formats: ['pptx', 'pdf', 'docx'],
    affair: ['affaire.modifier', 'analyse.revoir'],
  },
  direction: {
    label: 'Tableau de bord de direction',
    help: 'Activité, statuts, taux de réussite, montants et prévisions',
    formats: ['pdf', 'pptx', 'docx', 'xlsx'],
    permission: ['pilotage.global', 'pilotage.division'],
  },
  commercial: {
    label: 'Tableau de bord commercial',
    help: 'Mes affaires : statuts, résultats, montants, prévisions et remises à surveiller',
    formats: ['pdf', 'pptx', 'docx', 'xlsx'],
    permission: ['affaire.creer'],
  },
  equipe: {
    label: 'Tableau de bord d’activité',
    help: 'Affaires à traiter, charge des équipes, compétences, offres et retards',
    formats: ['pdf', 'pptx', 'docx', 'xlsx'],
    permission: ['pilotage.activite', 'pilotage.division', 'pilotage.global'],
  },
  travail: {
    label: 'Mes tâches',
    help: 'Tâches, échéances, dépendances et alertes',
    formats: ['pdf', 'xlsx', 'csv', 'docx'],
    permission: ['pilotage.personnel'],
    own: true,
  },
  portefeuille: {
    label: 'Portefeuille d’affaires',
    help: 'Toutes les affaires visibles, avec étape, échéance et résultat',
    formats: ['xlsx', 'csv', 'pdf', 'docx'],
    permission: ['donnees.exporter'],
  },
  offres: {
    label: 'Catalogue d’offres',
    help: 'Offres publiées, avec leur description et leur document de référence',
    formats: ['pdf', 'docx', 'xlsx', 'csv', 'pptx'],
    permission: ['offre.voir'],
  },
  competences: {
    label: 'Compétences des équipes',
    help: 'Référentiel et niveau de chaque collaborateur',
    formats: ['xlsx', 'csv', 'pdf'],
    permission: ['donnees.exporter'],
  },
  consultants: {
    label: 'Vivier de consultants',
    help: 'Profils, compétences et disponibilités ; le tarif suit la permission',
    formats: ['xlsx', 'csv', 'pdf'],
    permission: ['staffing.voir'],
  },
  clients: { label: 'Clients', help: 'Fiches clients et résultats obtenus', formats: ['xlsx', 'csv', 'docx'], permission: ['client.voir'] },
  connaissances: {
    label: 'Base de connaissance',
    help: 'Enseignements publiés, avec leur source',
    formats: ['docx', 'xlsx', 'csv', 'pdf'],
    permission: ['connaissance.voir'],
  },
  historique: {
    label: 'Consultations passées',
    help: 'Historique qui sert à la prévision',
    formats: ['xlsx', 'csv'],
    permission: ['donnees.exporter'],
  },
};
export const EXPORT_KEYS = Object.keys(EXPORTS) as ExportKey[];
