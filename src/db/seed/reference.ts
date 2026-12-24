/** Référentiels livrés avec l'application. Les valeurs chiffrées sont des valeurs de démonstration, à remplacer par celles du cabinet. */
import type { PolicyObject, Resolver } from '@shared/domain.ts';
import type { EffortRef, ServiceItem } from '@engine/pricing/build.ts';

export const DIVISIONS = [
  { key: 'infra', code: 'INF', name: 'Infrastructure et cloud' },
  { key: 'appli', code: 'APP', name: 'Applications et données' },
  { key: 'conseil', code: 'CON', name: 'Conseil' },
] as const;

export const ACTIVITIES = [
  { key: 'architecture', name: 'Architecture', division: 'conseil', color: 1, description: 'Architecture d’entreprise, applicative et technique' },
  { key: 'developpement', name: 'Développement logiciel', division: 'appli', color: 2, description: 'Applications web, services et progiciels' },
  { key: 'mobile', name: 'Mobile', division: 'appli', color: 3, description: 'Applications mobiles et terminaux professionnels' },
  { key: 'data', name: 'Data et IA', division: 'appli', color: 4, description: 'Plateformes de données, décisionnel et modèles' },
  { key: 'cloud', name: 'Cloud et infrastructure', division: 'infra', color: 5, description: 'Hébergement, plateformes, réseau et systèmes' },
  { key: 'cybersecurite', name: 'Cybersécurité', division: 'infra', color: 6, description: 'Sécurité, identités et conformité' },
  { key: 'amoa', name: 'AMOA et conseil', division: 'conseil', color: 7, description: 'Cadrage, conduite du changement et gouvernance' },
  { key: 'qualite', name: 'Testing et qualité', division: 'appli', color: 8, description: 'Stratégie de recette et automatisation des tests' },
  { key: 'exploitation', name: 'Exploitation et MCO', division: 'infra', color: 9, description: 'Infogérance, support et bases de données' },
] as const;

export const PROFILES = [
  ['directeur_projet', 'Directeur de projet', 'amoa'], ['chef_projet', 'Chef de projet', 'amoa'], ['business_analyst', 'Business analyst', 'amoa'], ['formateur', 'Consultant formation', 'amoa'], ['architecte', 'Architecte solution', 'architecture'],
  ['developpeur', 'Développeur', 'developpement'], ['ux', 'Designer d’interfaces', 'developpement'], ['developpeur_mobile', 'Développeur mobile', 'mobile'], ['data_engineer', 'Ingénieur données', 'data'], ['data_scientist', 'Data scientist', 'data'],
  ['ingenieur_cloud', 'Ingénieur cloud', 'cloud'], ['ingenieur_systeme', 'Ingénieur système', 'cloud'], ['expert_securite', 'Expert cybersécurité', 'cybersecurite'], ['testeur', 'Ingénieur test', 'qualite'],
  ['dba', 'Administrateur de bases de données', 'exploitation'], ['technicien_support', 'Technicien support', 'exploitation'], ['service_manager', 'Responsable de service', 'exploitation'],
] as const;

/** Grille fictive : TJM de vente et coût journalier. Aucune valeur ne provient d'un cabinet réel. */
export const DEMO_RATES: Record<string, Partial<Record<'junior' | 'confirme' | 'senior' | 'expert', [number, number]>>> = {
  directeur_projet: { senior: [1040, 655], expert: [1180, 740] }, chef_projet: { confirme: [760, 485], senior: [890, 565] }, business_analyst: { confirme: [690, 440], senior: [810, 515] }, formateur: { confirme: [610, 390] },
  architecte: { confirme: [830, 530], senior: [960, 610], expert: [1120, 705] }, developpeur: { junior: [450, 295], confirme: [560, 362], senior: [680, 435] }, ux: { confirme: [640, 410] }, developpeur_mobile: { confirme: [590, 380], senior: [710, 455] },
  data_engineer: { confirme: [670, 430], senior: [790, 505] }, data_scientist: { confirme: [730, 465], senior: [880, 560] }, ingenieur_cloud: { confirme: [680, 435], senior: [815, 520], expert: [960, 610] }, ingenieur_systeme: { junior: [440, 290], confirme: [570, 368], senior: [690, 445] },
  expert_securite: { confirme: [790, 505], senior: [930, 595] }, testeur: { confirme: [530, 345], senior: [640, 412] }, dba: { confirme: [660, 425], senior: [780, 500] }, technicien_support: { junior: [360, 240], confirme: [430, 285] }, service_manager: { confirme: [740, 475], senior: [860, 548] },
};

const S = 'Abaque de démonstration, à recaler sur l’historique du cabinet';
const e = (key: string, label: string, family: EffortRef['family'], unit: string, low: number, likely: number, high: number, profileKey: string, seniority: EffortRef['seniority'] = 'confirme'): EffortRef => ({ key, label, family, unit, low, likely, high, profileKey, seniority, source: S });
export const EFFORT_REFS: EffortRef[] = [
  e('specification', 'Spécification d’une fonction', 'fonctionnel', 'par fonction', 1, 2, 3.5, 'business_analyst'), e('fonction_simple', 'Fonction web simple', 'fonctionnel', 'par fonction', 3, 5, 8, 'developpeur'), e('fonction_moyenne', 'Fonction web moyenne', 'fonctionnel', 'par fonction', 7, 11, 18, 'developpeur'), e('fonction_complexe', 'Fonction web complexe', 'fonctionnel', 'par fonction', 14, 22, 36, 'developpeur', 'senior'),
  e('mobile_simple', 'Fonction mobile simple', 'fonctionnel', 'par fonction', 4, 7, 11, 'developpeur_mobile'), e('mobile_moyenne', 'Fonction mobile moyenne', 'fonctionnel', 'par fonction', 8, 13, 21, 'developpeur_mobile'), e('mobile_complexe', 'Fonction mobile complexe', 'fonctionnel', 'par fonction', 16, 26, 42, 'developpeur_mobile', 'senior'), e('synchro_hors_ligne', 'Fonctionnement sans connexion et synchronisation', 'fonctionnel', 'par application', 28, 45, 75, 'developpeur_mobile', 'senior'),
  e('accessibilite', 'Accessibilité : conception, contrôles et corrections', 'fonctionnel', 'par application', 8, 14, 22, 'ux'),
  e('interface', 'Interface avec un système tiers', 'integration', 'par système', 12, 20, 34, 'developpeur', 'senior'), e('tableau_de_bord', 'Tableau de bord', 'data', 'par domaine', 7, 12, 19, 'data_engineer'), e('modele_predictif', 'Modèle prédictif, première version', 'data', 'par cas d’usage', 35, 55, 90, 'data_scientist', 'senior'), e('reprise_donnees', 'Reprise de données', 'reprise', 'par source', 20, 35, 65, 'data_engineer', 'senior'),
  e('architecture', 'Architecture de la solution', 'architecture', 'par solution', 14, 22, 34, 'architecte', 'senior'), e('environnement', 'Environnement construit par code', 'infrastructure', 'par environnement', 6, 9, 15, 'ingenieur_cloud'), e('reprise_activite', 'Reprise d’activité', 'infrastructure', 'par plan', 12, 20, 33, 'ingenieur_cloud', 'senior'),
  e('identite', 'Authentification et raccordement à un annuaire', 'securite', 'par dispositif', 5, 8, 13, 'expert_securite'), e('mesure_securite', 'Mesure de sécurité', 'securite', 'par mesure', 3, 6, 10, 'expert_securite'), e('analyse_impact', 'Analyse d’impact', 'securite', 'par traitement', 6, 9, 14, 'expert_securite', 'senior'), e('test_intrusion', 'Assistance au test d’intrusion et corrections', 'securite', 'par campagne', 7, 11, 18, 'expert_securite'),
  e('deploiement_site', 'Déploiement d’un site', 'deploiement', 'par site', 6, 9, 15, 'chef_projet'), e('formation', 'Session de formation', 'deploiement', 'par session', 0.7, 1, 1.5, 'formateur'),
  e('recette_part', 'Recette', 'test', '% de la réalisation', 16, 22, 30, 'testeur'), e('garantie_part', 'Garantie', 'fonctionnel', '% de la réalisation', 3, 5, 8, 'developpeur'), e('pilotage_part', 'Pilotage', 'pilotage', '% de la charge', 10, 13, 17, 'chef_projet', 'senior'),
];

const C = 'Catalogue de démonstration, à recaler sur les contrats du cabinet';
const s = (code: string, name: string, category: string, driver: string, nature: ServiceItem['nature'], low: number, likely: number, high: number, profileKey: string, seniority: ServiceItem['seniority'], description: string): ServiceItem => ({ code, name, category, driver, nature, low, likely, high, profileKey, seniority, description, source: C });
export const SERVICES: ServiceItem[] = [
  s('PEC-01', 'Découverte du périmètre et transfert de connaissances', 'Prise en charge', 'applications', 'transition', 0.7, 1.1, 1.9, 'ingenieur_systeme', 'senior', 'Ateliers avec les équipes en place, relevé des procédures, des accès et des points de fragilité de chaque application.'),
  s('PEC-02', 'Reconstitution de la documentation des applications critiques', 'Prise en charge', 'applications_critiques', 'transition', 2, 3.5, 6, 'ingenieur_systeme', 'confirme', 'Procédures d’exploitation, schémas de dépendances et fiches réflexes, vérifiés en conditions réelles.'),
  s('PEC-03', 'Raccordement à la supervision et à l’outil de gestion des services', 'Prise en charge', 'forfait', 'transition', 10, 16, 26, 'ingenieur_cloud', 'confirme', 'Sondes, seuils, circuits d’alerte et échanges avec l’outil du client.'),
  s('PEC-04', 'Exploitation en double commande avant prise de responsabilité', 'Prise en charge', 'forfait', 'transition', 15, 24, 38, 'ingenieur_systeme', 'confirme', 'Traitement conjoint des incidents et des changements, jusqu’à l’atteinte des critères de passage.'),
  s('EXP-01', 'Exploitation et surveillance des serveurs', 'Exploitation', 'serveurs', 'recurrent', 0.05, 0.08, 0.13, 'ingenieur_systeme', 'confirme', 'Surveillance, traitement des alertes, tenue des capacités et actes d’administration courants.'),
  s('EXP-02', 'Gestion des correctifs de sécurité', 'Exploitation', 'serveurs', 'recurrent', 0.015, 0.025, 0.045, 'ingenieur_systeme', 'confirme', 'Qualification, planification et déploiement des correctifs, avec procédure d’urgence pour les vulnérabilités critiques.'),
  s('EXP-03', 'Sauvegardes et tests de restauration', 'Exploitation', 'forfait', 'recurrent', 1.5, 2.5, 4, 'ingenieur_systeme', 'confirme', 'Contrôle quotidien des sauvegardes et restauration d’essai à la fréquence demandée.'),
  s('EXP-04', 'Tenue des environnements et mises en production', 'Exploitation', 'environnements', 'recurrent', 0.3, 0.5, 0.9, 'ingenieur_systeme', 'confirme', 'Rafraîchissement des données, livraisons, mises en production et contrôle de cohérence entre environnements.'),
  s('BDD-01', 'Administration des bases Oracle', 'Bases de données', 'bases_oracle', 'recurrent', 0.45, 0.7, 1.15, 'dba', 'senior', 'Surveillance, optimisation, sauvegardes, clonages et gestion des versions.'),
  s('BDD-02', 'Administration des bases SQL Server', 'Bases de données', 'bases_sqlserver', 'recurrent', 0.25, 0.4, 0.7, 'dba', 'confirme', 'Surveillance, plans de maintenance, sauvegardes et gestion des droits.'),
  s('APP-01', 'Maintien en condition des applications critiques', 'Applications', 'applications_critiques', 'recurrent', 1.1, 1.8, 2.9, 'developpeur', 'senior', 'Correction, suivi des versions et analyse des causes récurrentes sur les applications critiques.'),
  s('APP-02', 'Maintien en condition des autres applications', 'Applications', 'applications_standard', 'recurrent', 0.2, 0.35, 0.6, 'developpeur', 'confirme', 'Correction et suivi des versions sur les applications courantes.'),
  s('SUP-01', 'Traitement des incidents de niveaux 2 et 3', 'Support', 'incidents_mois', 'recurrent', 0.06, 0.095, 0.15, 'technicien_support', 'confirme', 'Diagnostic, résolution, information des utilisateurs et relances des éditeurs.'),
  s('SUP-02', 'Traitement des demandes de service', 'Support', 'demandes_mois', 'recurrent', 0.05, 0.08, 0.13, 'technicien_support', 'confirme', 'Réalisation des demandes standard du catalogue.'),
  s('SUP-03', 'Astreinte en dehors de la plage de service', 'Support', 'astreinte', 'recurrent', 5, 7, 11, 'ingenieur_systeme', 'senior', 'Rotation d’astreinte et interventions. La charge est exprimée en équivalent jours, primes comprises, à ajuster selon l’accord d’entreprise.'),
  s('SUP-04', 'Présence au-delà de la plage standard', 'Support', 'plage_service', 'recurrent', 0.5, 0.6, 0.8, 'technicien_support', 'confirme', 'Présence d’une personne en dehors de 8 h à 18 h, du lundi au vendredi. Une heure par semaine représente 4,3 heures par mois, soit 0,6 jour.'),
  s('GOV-01', 'Pilotage du service et comités', 'Pilotage', 'forfait', 'recurrent', 4, 6, 9, 'service_manager', 'senior', 'Suivi des engagements, comités, plan de progrès et gestion contractuelle.'),
  s('GOV-02', 'Présence du responsable de service sur site', 'Pilotage', 'presence_site', 'recurrent', 1, 1, 1, 'service_manager', 'senior', 'Présence régulière dans les locaux du client, selon la fréquence exigée.'),
  s('REV-01', 'Plan de réversibilité', 'Réversibilité', 'forfait', 'ponctuel', 5, 8, 13, 'service_manager', 'senior', 'Rédaction initiale puis tenue à jour annuelle du plan de réversibilité.'),
];

export interface PolicySeed { name: string; objectType: PolicyObject; conditions: Record<string, unknown>; steps: { label: string; resolver: Resolver }[] }
/** Les circuits sont lus dans l'ordre : le premier dont les conditions sont remplies s'applique. */
export const POLICIES: PolicySeed[] = [
  { name: 'Chiffrage à enjeu', objectType: 'chiffrage', conditions: { anyOf: { minAmount: 1000000, maxMarginRate: 0.28, riskLevels: ['eleve'] } }, steps: [{ label: 'Validation des responsables d’activité', resolver: 'responsable_activite' }, { label: 'Validation du directeur de division', resolver: 'directeur_division' }, { label: 'Validation commerciale', resolver: 'direction_commerciale' }, { label: 'Validation financière', resolver: 'autorite_financiere' }] },
  { name: 'Chiffrage de régie', objectType: 'chiffrage', conditions: { serviceTypes: ['regie'], maxAmount: 400000 }, steps: [{ label: 'Validation du directeur de division', resolver: 'directeur_division' }] },
  { name: 'Chiffrage standard', objectType: 'chiffrage', conditions: {}, steps: [{ label: 'Validation des responsables d’activité', resolver: 'responsable_activite' }, { label: 'Validation du directeur de division', resolver: 'directeur_division' }, { label: 'Validation commerciale', resolver: 'direction_commerciale' }] },
  { name: 'Présentation de profils', objectType: 'staffing', conditions: {}, steps: [{ label: 'Accord du responsable d’activité', resolver: 'responsable_activite' }, { label: 'Accord du directeur de division', resolver: 'directeur_division' }] },
  { name: 'Proposition à remettre', objectType: 'proposition', conditions: {}, steps: [{ label: 'Accord du directeur de division', resolver: 'directeur_division' }] },
];

export const INTEGRATIONS = [
  { key: 'competences', name: 'Plateforme de dossiers de compétences', description: 'Profils, expériences et disponibilités des consultants. Contrat d’interface décrit dans la documentation, en attente des accès.' },
  { key: 'annuaire', name: 'Annuaire d’entreprise (OpenID Connect)', description: 'Connexion unique et synchronisation des comptes. Nécessite un enregistrement d’application dans l’annuaire.' },
  { key: 'messagerie', name: 'Messagerie', description: 'Envoi des notifications par courriel. Nécessite un compte de service et un serveur d’envoi.' },
  { key: 'crm', name: 'CRM', description: 'Synchronisation des clients et des opportunités.' },
];

export const DEFAULT_SETTINGS = {
  cabinet: { name: 'Cabinet Orvelane', tagline: 'Conseil et ingénierie informatique' },
  seuils: { revalidationPct: 5, minMarginRate: 0.25, alertDays: 5, bufferDays: 2, approvalReminderDays: 2, billableDaysPerMonth: 18 },
  facteurs: { scale: { 1: -5, 2: 0, 3: 6, 4: 12, 5: 20 }, cap: 40 },
  ia: {
    enabled: true, monthlyBudgetUsd: 200,
    models: { analyse: 'claude-opus-5-6', taches: 'claude-opus-5-6', audit: 'claude-opus-5-6', chiffrage: 'claude-opus-5-6', redaction: 'claude-sonnet-5-6', matching: 'claude-sonnet-5-6', connaissance: 'claude-haiku-5-5', agents: 'claude-opus-5-6', assistant: 'claude-sonnet-5-6' },
    prices: { 'claude-fable-5-2': [8, 40], 'claude-opus-5-6': [4, 20], 'claude-sonnet-5-6': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] },
  },
  agents: { off: [], notes: {}, maxSteps: 14, keepDays: 180 },
  prevision: { baseRate: 0.3 },
  offres: { selfPublish: false },
};
