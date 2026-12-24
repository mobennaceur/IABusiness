/** Travaux de fond : [intitulé dans une liste, sujet d'une phrase]. Le serveur, l'écran des travaux et la console d'exploitation s'en servent. */
export const JOB_WORDS: Record<string, [string, string]> = {
  'document.lire': ['Lecture d’un document', 'La lecture d’un document'],
  analyse: ['Analyse du dossier', 'L’analyse du dossier'],
  plan: ['Plan de travail', 'La génération du plan'],
  audit: ['Audit qualité', 'L’audit qualité'],
  chiffrage: ['Chiffrage', 'Le chiffrage'],
  proposition: ['Composition de la proposition', 'La composition de la proposition'],
  agent: ['Mission d’agent', 'La mission d’un agent'],
  offres: ['Recherche d’offres', 'La recherche d’offres'],
  synchronisation: ['Synchronisation', 'La synchronisation d’un connecteur'],
  livraison: ['Envoi d’un événement', 'L’envoi d’un événement'],
  courriel: ['Courriel', 'L’envoi d’un courriel'],
  alertes: ['Alertes et rappels', 'L’envoi des alertes'],
  menage: ['Ménage', 'Le ménage des données échues'],
  sauvegarde: ['Sauvegarde', 'La préparation d’une sauvegarde'],
  restauration: ['Restauration', 'La restauration des données'],
  prelevement: ['Prélèvement', 'Le prélèvement d’une facture'],
};
export const JOB_LABELS: Record<string, string> = Object.fromEntries(Object.entries(JOB_WORDS).map(([k, [label]]) => [k, label]));
