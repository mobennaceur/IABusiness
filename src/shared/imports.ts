/** Données qu'un fichier peut apporter : colonnes attendues, types, droits. L'écran d'import, les modèles à télécharger et les contrôles suivent cette description. */
import { CONSULTATION_TYPES, KNOWLEDGE_KINDS, SENIORITIES, SERVICE_TYPES } from './domain.ts';
import type { Permission } from './permissions.ts';

export interface Choice {
  label: string;
  aliases?: string[];
}
export interface Column {
  key: string;
  label: string;
  aliases: string[];
  required?: boolean;
  type: 'texte' | 'long' | 'nombre' | 'date' | 'courriel' | 'liste' | 'ouinon' | 'choix';
  options?: Record<string, Choice>;
  min?: number;
  max?: number;
  help?: string;
  example: string;
}
export type ImportKind =
  'competences' | 'evaluations' | 'collaborateurs' | 'consultants' | 'offres' | 'clients' | 'historique' | 'connaissances' | 'plan';
export interface ImportDef {
  label: string;
  help: string;
  permission: Permission;
  columns: Column[];
  /** Ce qui rend une ligne unique, en clair. */ identity: string;
  /** Import rattaché à une affaire. */ affair?: boolean;
  /** Fichiers qui peuvent accompagner le tableau. */ attachments?: string;
  feature?: 'offres' | 'staffing';
}
const labelled = (o: Record<string, string>, aliases: Record<string, string[]> = {}): Record<string, Choice> =>
  Object.fromEntries(Object.entries(o).map(([k, label]) => [k, { label, aliases: aliases[k] }]));
const text = (key: string, label: string, aliases: string[], example: string, o: Partial<Column> = {}): Column => ({
  key,
  label,
  aliases,
  type: 'texte',
  example,
  ...o,
});

export const IMPORTS: Record<ImportKind, ImportDef> = {
  competences: {
    label: 'Référentiel de compétences',
    help: 'Compétences de l’entreprise, par famille et par activité',
    permission: 'admin.referentiels',
    identity: 'même intitulé',
    feature: 'staffing',
    columns: [
      text('name', 'Compétence', ['nom', 'intitulé', 'skill', 'technologie'], 'Kubernetes', { required: true }),
      text('category', 'Famille', ['catégorie', 'domaine', 'famille de compétences'], 'Cloud'),
      text('activity', 'Activité', ['pôle', 'practice', 'expertise'], 'Cloud', { help: 'Nom d’une activité existante' }),
      text('description', 'Description', ['définition', 'commentaire'], 'Orchestration de conteneurs', { type: 'long' }),
    ],
  },
  evaluations: {
    label: 'Compétences des collaborateurs',
    help: 'Niveau de chaque personne sur chaque compétence',
    permission: 'admin.referentiels',
    identity: 'même personne et même compétence',
    feature: 'staffing',
    columns: [
      text('email', 'Courriel', ['email', 'e-mail', 'mail', 'adresse', 'collaborateur'], 'camille.roussel@exemple.fr', {
        type: 'courriel',
        required: true,
      }),
      text('skill', 'Compétence', ['skill', 'technologie'], 'Kubernetes', { required: true, help: 'Créée si elle manque au référentiel' }),
      text('level', 'Niveau', ['maîtrise', 'niveau de maîtrise', 'score'], 'Confirmé', {
        type: 'choix',
        required: true,
        options: {
          1: { label: 'Notions', aliases: ['débutant', 'junior'] },
          2: { label: 'Autonome', aliases: ['intermédiaire'] },
          3: { label: 'Confirmé', aliases: ['avancé', 'senior'] },
          4: { label: 'Référent', aliases: ['expert'] },
        },
      }),
    ],
  },
  collaborateurs: {
    label: 'Collaborateurs',
    help: 'Comptes à ouvrir, avec leur rôle et leur rattachement',
    permission: 'admin.utilisateurs',
    identity: 'même adresse de courriel',
    columns: [
      text('firstName', 'Prénom', ['prenom', 'first name', 'given name'], 'Camille', { required: true }),
      text('lastName', 'Nom', ['nom de famille', 'last name', 'surname'], 'Roussel', { required: true }),
      text('email', 'Courriel', ['email', 'e-mail', 'mail', 'adresse mail'], 'camille.roussel@exemple.fr', { type: 'courriel', required: true }),
      text('jobTitle', 'Fonction', ['poste', 'intitulé de poste', 'job title', 'titre'], 'Ingénieure commerciale', { required: true }),
      text('role', 'Rôle', ['profil', 'droits'], 'Commercial', { required: true, help: 'Nom d’un rôle existant' }),
      text('division', 'Division', ['direction', 'entité'], 'Applications et données'),
      text('activity', 'Activité', ['pôle', 'practice'], 'Développement'),
      text('licensed', 'Licence', ['licence active', 'sous licence'], 'non', {
        type: 'ouinon',
        help: 'Une licence active est facturée. Vide : sans licence.',
      }),
    ],
  },
  consultants: {
    label: 'Vivier de consultants',
    help: 'Profils mobilisables sur les missions',
    permission: 'staffing.disponibilite',
    identity: 'même référence, sinon même nom et prénom',
    feature: 'staffing',
    columns: [
      text('ref', 'Référence', ['matricule', 'identifiant', 'id'], 'C-0142'),
      text('lastName', 'Nom', ['nom de famille'], 'Lemoine', { required: true }),
      text('firstName', 'Prénom', ['prenom'], 'Claire', { required: true }),
      text('title', 'Intitulé', ['fonction', 'poste', 'titre', 'métier'], 'Ingénieure DevOps', { required: true }),
      text('seniority', 'Séniorité', ['niveau', 'grade'], 'Senior', { type: 'choix', options: labelled(SENIORITIES) }),
      text('years', 'Années d’expérience', ['années', 'expérience', 'ancienneté'], '9', { type: 'nombre', min: 0, max: 60 }),
      text('city', 'Ville', ['localisation', 'lieu', 'site'], 'Lyon'),
      text('dailyRate', 'TJM', ['tarif', 'taux journalier', 'tarif journalier', 'prix de vente'], '720', {
        type: 'nombre',
        min: 50,
        max: 5000,
        help: 'Un tarif absent reste absent : il n’est jamais estimé',
      }),
      text('skills', 'Compétences', ['skills', 'technologies', 'expertises'], 'Kubernetes ; Terraform ; AWS', { type: 'liste' }),
      text('certifications', 'Certifications', ['certificats'], 'CKA', { type: 'liste' }),
      text('languages', 'Langues', ['langue'], 'Anglais courant', { type: 'liste' }),
      text('availableFrom', 'Disponible le', ['disponibilité', 'date de disponibilité', 'libre le'], '04/01/2027', {
        type: 'date',
        help: 'Reçue comme supposée, à confirmer par une personne',
      }),
    ],
  },
  offres: {
    label: 'Catalogue d’offres',
    help: 'Offres des responsables d’activité, créées en brouillon jusqu’au dépôt de leur PDF',
    permission: 'offre.gerer',
    identity: 'même nom dans la même activité',
    feature: 'offres',
    attachments: 'PDF de référence des offres, nommés dans la colonne « PDF »',
    columns: [
      text('name', 'Nom', ['offre', 'intitulé', 'titre'], 'Infogérance de plateformes Kubernetes', { required: true }),
      text('activity', 'Activité', ['pôle', 'practice', 'domaine'], 'Cloud', { required: true, help: 'Nom d’une activité existante' }),
      text(
        'positioning',
        'Description et positionnement',
        ['description', 'positionnement', 'présentation'],
        'Exploitation de clusters en production, 24 h sur 24',
        { type: 'long' },
      ),
      text('pitch', 'Présentation commerciale', ['argumentaire', 'pitch', 'valeur client'], 'Une plateforme tenue à jour et supervisée', {
        type: 'long',
      }),
      text('problems', 'Problématiques traitées', ['problématiques', 'enjeux'], 'Clusters non maintenus ; Coûts non maîtrisés', { type: 'liste' }),
      text('needs', 'Besoins couverts', ['besoins', 'réponses aux besoins'], 'Astreinte ; Mise à jour des versions', { type: 'liste' }),
      text('skills', 'Compétences mobilisées', ['compétences', 'technologies'], 'Kubernetes ; Terraform', { type: 'liste' }),
      text('expertises', 'Expertises associées', ['expertises'], 'Conteneurisation', { type: 'liste' }),
      text('deliverables', 'Livrables', ['livrables types'], 'Dossier d’exploitation ; Rapport mensuel', { type: 'liste' }),
      text('strengths', 'Éléments différenciants', ['différenciateurs', 'points forts', 'atouts'], 'Astreinte assurée par des ingénieurs certifiés', {
        type: 'liste',
      }),
      text('serviceTypes', 'Types de prestation', ['prestation', 'mode'], 'MCO', { type: 'liste' }),
      text('sectors', 'Secteurs', ['secteur'], 'Industrie ; Santé', { type: 'liste' }),
      text('pdf', 'PDF', ['fichier', 'pièce jointe', 'plaquette'], 'infogerance-kubernetes.pdf', {
        help: 'Nom d’un fichier déposé en même temps que le tableau',
      }),
    ],
  },
  clients: {
    label: 'Clients',
    help: 'Fiches clients et contact principal',
    permission: 'client.gerer',
    identity: 'même nom',
    columns: [
      text('name', 'Nom', ['client', 'compte', 'raison sociale', 'entreprise', 'société'], 'Coopérative Agri-Brévanne', { required: true }),
      text('sector', 'Secteur', ['industrie', 'activité'], 'Agroalimentaire'),
      text('sizeLabel', 'Taille', ['effectif', 'effectifs'], '1 200 personnes'),
      text('city', 'Ville', ['localisation', 'siège'], 'Rennes'),
      text('website', 'Site web', ['site', 'url', 'site internet'], 'https://exemple.fr'),
      text('contactName', 'Contact', ['nom du contact', 'interlocuteur'], 'Loïc Menard'),
      text('contactRole', 'Fonction du contact', ['rôle du contact'], 'Responsable informatique'),
      text('contactEmail', 'Courriel du contact', ['email', 'courriel', 'mail'], 'l.menard@exemple.fr', { type: 'courriel' }),
      text('contactPhone', 'Téléphone du contact', ['téléphone', 'tel'], '02 00 00 00 00'),
    ],
  },
  historique: {
    label: 'Consultations passées',
    help: 'Réponses déjà jouées, gagnées ou perdues : elles servent à estimer les chances des affaires en cours',
    permission: 'donnees.importer',
    identity: 'même intitulé, même client, même date de décision',
    columns: [
      text('label', 'Intitulé', ['affaire', 'consultation', 'nom', 'objet', 'opportunité'], 'Infogérance des serveurs', { required: true }),
      text('clientName', 'Client', ['compte', 'entreprise', 'société'], 'Mutuelle Concordance', { required: true }),
      text('outcome', 'Résultat', ['issue', 'statut', 'gagné perdu', 'etape'], 'Gagnée', {
        type: 'choix',
        required: true,
        options: {
          gagnee: { label: 'Gagnée', aliases: ['gagné', 'won', 'closed won', 'signé', 'oui'] },
          perdue: { label: 'Perdue', aliases: ['perdu', 'lost', 'closed lost', 'non'] },
        },
      }),
      text('sector', 'Secteur', ['industrie'], 'Assurance'),
      text('serviceType', 'Prestation', ['type de prestation', 'mode'], 'MCO', {
        type: 'choix',
        options: labelled(SERVICE_TYPES, { regie: ['régie', 'assistance technique'], mco: ['infogérance', 'tma', 'run'] }),
      }),
      text('consultationType', 'Type', ['type de consultation', 'procédure'], 'RFP', {
        type: 'choix',
        options: labelled(CONSULTATION_TYPES, { RFI: ['rfi'], RFP: ['rfp', 'ao', 'appel d’offres'], RFQ: ['rfq', 'demande de prix'] }),
      }),
      text('amount', 'Montant', ['prix', 'montant proposé', 'chiffre d’affaires', 'ca'], '420000', { type: 'nombre', min: 0 }),
      text('budget', 'Budget du client', ['budget'], '450000', { type: 'nombre', min: 0 }),
      text('receivedOn', 'Reçue le', ['date de réception', 'réception'], '12/01/2026', { type: 'date' }),
      text('submittedOn', 'Remise le', ['date de remise', 'remise'], '20/02/2026', { type: 'date' }),
      text('decidedOn', 'Décidée le', ['date de décision', 'décision', 'date de clôture'], '15/03/2026', { type: 'date' }),
      text('note', 'Commentaire', ['note', 'motif', 'raison'], 'Prix supérieur de 8 % au retenu', { type: 'long' }),
    ],
  },
  connaissances: {
    label: 'Base de connaissance',
    help: 'Enseignements, références et réponses types',
    permission: 'connaissance.gerer',
    identity: 'même titre',
    columns: [
      text('title', 'Titre', ['intitulé', 'sujet', 'question'], 'Réversibilité : ce que les acheteurs demandent', { required: true }),
      text('body', 'Contenu', ['texte', 'réponse', 'description', 'corps'], 'Plan de réversibilité chiffré, durée et livrables', {
        type: 'long',
        required: true,
      }),
      text('kind', 'Nature', ['type', 'catégorie'], Object.values(KNOWLEDGE_KINDS)[0]!, { type: 'choix', options: labelled(KNOWLEDGE_KINDS) }),
      text('tags', 'Étiquettes', ['tags', 'mots clés', 'thèmes'], 'réversibilité ; MCO', { type: 'liste' }),
    ],
  },
  plan: {
    label: 'Plan de travail',
    help: 'Tâches d’une affaire, préparées dans un tableur ou exportées d’un outil de projet',
    permission: 'tache.creer',
    identity: 'même intitulé dans l’affaire',
    affair: true,
    columns: [
      text('title', 'Tâche', ['titre', 'intitulé', 'nom', 'activité à mener'], 'Rédiger le mémoire technique', { required: true }),
      text('description', 'Description', ['détail', 'commentaire'], 'Reprendre la structure du CCTP', { type: 'long' }),
      text('email', 'Responsable', ['courriel', 'assigné à', 'porteur', 'qui'], 'sarah.leclerc@exemple.fr', {
        type: 'courriel',
        help: 'Adresse d’un compte de l’entreprise',
      }),
      text('activity', 'Activité', ['pôle', 'expertise'], 'Architecture'),
      text('priority', 'Priorité', ['importance'], 'Haute', {
        type: 'choix',
        options: {
          P1: { label: 'Critique', aliases: ['p1', 'urgente'] },
          P2: { label: 'Haute', aliases: ['p2', 'élevée'] },
          P3: { label: 'Normale', aliases: ['p3', 'moyenne'] },
          P4: { label: 'Basse', aliases: ['p4', 'faible'] },
        },
      }),
      text('startOn', 'Début', ['date de début'], '05/01/2027', { type: 'date' }),
      text('dueOn', 'Échéance', ['fin', 'date de fin', 'pour le', 'date limite'], '12/01/2027', { type: 'date' }),
      text('effortDays', 'Charge', ['charge en jours', 'jours', 'effort'], '2', { type: 'nombre', min: 0, max: 400 }),
      text('deliverable', 'Livrable', ['document attendu', 'production'], 'Mémoire technique'),
    ],
  },
};
export const IMPORT_KINDS = Object.keys(IMPORTS) as ImportKind[];
export const DUPLICATE_MODES = {
  ignorer: 'Laisser la fiche existante',
  completer: 'Compléter les champs vides',
  remplacer: 'Remplacer par le fichier',
} as const;
export type DuplicateMode = keyof typeof DUPLICATE_MODES;
export const LINE_STATES = { nouvelle: 'Nouvelle', existante: 'Déjà présente', doublon: 'En double dans le fichier', erreur: 'À corriger' } as const;
export type LineState = keyof typeof LINE_STATES;
export interface LineReport {
  line: number;
  state: LineState;
  label: string;
  messages: string[];
}
