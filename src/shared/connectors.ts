/**
 * Connecteurs disponibles : ce qu'ils savent faire, ce qu'ils demandent, et comment ouvrir les accès chez l'éditeur.
 * L'écran de configuration, les contrôles de saisie et la documentation se construisent tous à partir de cette description.
 */
export type ConnectorKind =
  'microsoft365' | 'teams' | 'slack' | 'salesforce' | 'hubspot' | 'dynamics' | 'jira' | 'competences' | 'webhook' | 'entree';
export type Use =
  | 'fichiers'
  | 'agenda'
  | 'courriel'
  | 'reception'
  | 'taches'
  | 'annuaire'
  | 'opportunites'
  | 'comptes'
  | 'retour'
  | 'consultants'
  | 'evenements'
  | 'entree';
export type Family = 'microsoft' | 'crm' | 'projet' | 'equipe' | 'ouvert';
export const FAMILIES: Record<Family, { label: string; help: string }> = {
  microsoft: { label: 'Microsoft 365', help: 'SharePoint, OneDrive, Outlook, Planner et annuaire Entra' },
  crm: { label: 'CRM', help: 'Opportunités, comptes et retour des résultats' },
  projet: { label: 'Gestion de projet', help: 'Plan de travail partagé avec l’outil des équipes' },
  equipe: { label: 'Messageries d’équipe', help: 'Annonces dans un canal' },
  ouvert: { label: 'Interfaces ouvertes', help: 'Tout autre système, par des appels signés' },
};
export interface Field {
  key: string;
  label: string;
  type: 'texte' | 'adresse' | 'courriel' | 'secret' | 'choix' | 'liste' | 'correspondance';
  /** Usages qui rendent le champ nécessaire ; vrai : toujours. */
  required?: true | Use[];
  /** Usage auquel le champ se rapporte ; absent : la connexion elle-même. */
  use?: Use;
  help?: string;
  example?: string;
  initial?: string;
  options?: Record<string, string>;
  pattern?: string;
}
export interface UseDef {
  key: Use;
  label: string;
  help: string;
  /** Droit à accorder chez l'éditeur. */ grant?: string;
  /** Rythme proposé, en minutes ; absent : pas de synchronisation. */ every?: number;
  /** Peut se lancer à la main. */ runs?: boolean;
}
export interface ConnectorDef {
  name: string;
  family: Family;
  summary: string;
  uses: UseDef[];
  fields: Field[];
  steps: { title: string; detail: string }[];
  doc?: { label: string; url: string };
  /** Plusieurs connexions de ce type ont un sens. */ many?: boolean;
}

/** Phases et issues d'une affaire, à faire correspondre aux étapes du CRM. */
export const CRM_MOMENTS = {
  qualification: 'Qualification',
  reponse: 'Réponse en préparation',
  remise: 'Offre remise',
  gagnee: 'Gagnée',
  perdue: 'Perdue',
  sans_suite: 'Sans suite ou abandonnée',
} as const;
export type CrmMoment = keyof typeof CRM_MOMENTS;

const CRM_USES: UseDef[] = [
  {
    key: 'opportunites',
    label: 'Opportunités',
    help: 'Une opportunité ouverte dans le CRM arrive dans les réceptions, ou devient une affaire',
    grant: 'Lecture des opportunités',
    every: 30,
    runs: true,
  },
  {
    key: 'comptes',
    label: 'Comptes',
    help: 'Les comptes du CRM complètent les fiches clients, sans remplacer ce qui est déjà saisi',
    grant: 'Lecture des comptes',
    every: 720,
    runs: true,
  },
  {
    key: 'retour',
    label: 'Retour vers le CRM',
    help: 'Étape, montant et résultat de l’affaire mettent à jour l’opportunité d’origine',
    grant: 'Écriture sur les opportunités',
    every: 30,
    runs: true,
  },
];
const CRM_FIELDS: Field[] = [
  {
    key: 'etapes',
    label: 'Étapes à reprendre',
    type: 'liste',
    use: 'opportunites',
    help: 'Noms des étapes du CRM, séparés par une virgule. Vide : toutes les opportunités ouvertes.',
  },
  {
    key: 'arrivee',
    label: 'À l’arrivée',
    type: 'choix',
    use: 'opportunites',
    initial: 'reception',
    options: { reception: 'Placer en réception, une personne décide', affaire: 'Ouvrir l’affaire directement' },
    help: 'Une affaire ouverte d’office est confiée à la personne qui suit l’opportunité, si elle a un compte ici.',
  },
  {
    key: 'consultation',
    label: 'Type de consultation des affaires ouvertes d’office',
    type: 'choix',
    use: 'opportunites',
    initial: 'RFP',
    options: { RFI: 'Demande d’information (RFI)', RFP: 'Demande de proposition (RFP)', RFQ: 'Demande de prix (RFQ)' },
  },
  {
    key: 'prestation',
    label: 'Prestation des affaires ouvertes d’office',
    type: 'choix',
    use: 'opportunites',
    initial: 'forfait',
    options: { forfait: 'Forfait', regie: 'Régie', mco: 'MCO', hybride: 'Hybride' },
  },
  {
    key: 'creerClients',
    label: 'Comptes sans fiche client',
    type: 'choix',
    use: 'comptes',
    initial: 'non',
    options: { non: 'Les ignorer', oui: 'Créer la fiche' },
  },
  {
    key: 'correspondance',
    label: 'Étapes à écrire dans le CRM',
    type: 'correspondance',
    use: 'retour',
    help: 'Nom exact de l’étape du CRM pour chaque moment. Une ligne vide n’écrit rien. Salesforce et HubSpot closent une opportunité par son étape : « Gagnée » et « Perdue » y sont nécessaires.',
  },
];
const EVENTS_USE: UseDef = { key: 'evenements', label: 'Annonces', help: 'Les événements choisis partent au moment où ils se produisent' };
const CONFIDENTIAL: Field = {
  key: 'restreintes',
  label: 'Affaires restreintes',
  type: 'choix',
  initial: 'non',
  options: { non: 'Ne jamais les transmettre', oui: 'Les transmettre comme les autres' },
};

export const CONNECTORS: Record<ConnectorKind, ConnectorDef> = {
  microsoft365: {
    name: 'Microsoft 365',
    family: 'microsoft',
    summary: 'Un seul enregistrement d’application ouvre SharePoint, OneDrive, Outlook, Planner et l’annuaire. Chaque usage s’active séparément.',
    uses: [
      {
        key: 'fichiers',
        label: 'SharePoint et OneDrive',
        help: 'Un dossier par affaire : pièces du client reprises, réponses et exports déposés. Au choix, un dossier d’arrivée d’où viennent les nouvelles consultations',
        grant: 'Sites.Selected, avec un droit d’écriture sur le site choisi. À défaut : Sites.ReadWrite.All. Pour OneDrive : Files.ReadWrite.All',
        every: 15,
        runs: true,
      },
      {
        key: 'agenda',
        label: 'Calendrier Outlook',
        help: 'Remises, questions, soutenances et, au choix, tâches dans l’agenda des personnes concernées',
        grant: 'Calendars.ReadWrite',
        every: 30,
        runs: true,
      },
      { key: 'courriel', label: 'Envoi par Outlook', help: 'Invitations, avis et relances partent de votre boîte', grant: 'Mail.Send' },
      {
        key: 'reception',
        label: 'Boîte des consultations',
        help: 'Chaque message d’une boîte dédiée devient une réception, pièces jointes comprises',
        grant: 'Mail.Read',
        every: 15,
        runs: true,
      },
      {
        key: 'taches',
        label: 'Planner',
        help: 'Les tâches des affaires apparaissent dans un plan ; leur avancement revient ici',
        grant: 'Tasks.ReadWrite.All et User.ReadBasic.All',
        every: 30,
        runs: true,
      },
      {
        key: 'annuaire',
        label: 'Annuaire Entra',
        help: 'Comptes à créer choisis dans l’annuaire, fonctions et photos tenues à jour, départs signalés',
        grant: 'User.Read.All, et GroupMember.Read.All pour se limiter à un groupe',
        every: 1440,
        runs: true,
      },
    ],
    fields: [
      {
        key: 'annuaire',
        label: 'Identifiant de l’annuaire (locataire)',
        type: 'texte',
        required: true,
        example: '00000000-0000-0000-0000-000000000000',
        pattern: '^[0-9a-zA-Z.-]{8,80}$',
        help: 'Page Vue d’ensemble de l’application, dans le centre d’administration Entra.',
      },
      {
        key: 'application',
        label: 'Identifiant de l’application (client)',
        type: 'texte',
        required: true,
        example: '00000000-0000-0000-0000-000000000000',
        pattern: '^[0-9a-fA-F-]{36}$',
      },
      {
        key: 'secret',
        label: 'Secret client',
        type: 'secret',
        required: true,
        help: 'La valeur du secret, affichée une seule fois à sa création. Son identifiant ne convient pas.',
      },
      {
        key: 'depot',
        label: 'Emplacement des dossiers',
        type: 'choix',
        use: 'fichiers',
        initial: 'sharepoint',
        options: { sharepoint: 'Bibliothèque d’un site SharePoint', onedrive: 'OneDrive d’une personne' },
      },
      {
        key: 'site',
        label: 'Adresse du site SharePoint',
        type: 'adresse',
        use: 'fichiers',
        example: 'https://votre-entreprise.sharepoint.com/sites/avant-vente',
      },
      {
        key: 'bibliotheque',
        label: 'Bibliothèque',
        type: 'texte',
        use: 'fichiers',
        help: 'Vide : la bibliothèque par défaut du site.',
        example: 'Documents',
      },
      { key: 'personne', label: 'Personne dont le OneDrive sert de dépôt', type: 'courriel', use: 'fichiers' },
      {
        key: 'dossier',
        label: 'Dossier racine',
        type: 'texte',
        use: 'fichiers',
        initial: 'Appels d’offres',
        required: ['fichiers'],
        help: 'Créé s’il n’existe pas. Chaque affaire y reçoit son sous-dossier.',
      },
      {
        key: 'reprise',
        label: 'Pièces déposées dans le dossier d’une affaire',
        type: 'choix',
        use: 'fichiers',
        initial: 'oui',
        options: { oui: 'Les importer automatiquement', non: 'Attendre qu’une personne les choisisse' },
      },
      {
        key: 'arrivees',
        label: 'Dossier des nouvelles consultations',
        type: 'texte',
        use: 'fichiers',
        example: 'Consultations reçues',
        help: 'Facultatif. Chaque sous-dossier, et chaque fichier déposé seul, devient une réception à trier. Rien n’y est modifié.',
      },
      {
        key: 'agendaTaches',
        label: 'Échéances des tâches',
        type: 'choix',
        use: 'agenda',
        initial: 'non',
        options: { non: 'Seulement les dates de l’affaire', oui: 'Ajouter les échéances des tâches' },
      },
      {
        key: 'boiteEnvoi',
        label: 'Boîte d’envoi',
        type: 'courriel',
        use: 'courriel',
        required: ['courriel'],
        example: 'appels-offres@votre-entreprise.fr',
      },
      {
        key: 'boiteReception',
        label: 'Boîte à relever',
        type: 'courriel',
        use: 'reception',
        required: ['reception'],
        example: 'consultations@votre-entreprise.fr',
        help: 'Une boîte réservée aux consultations. Les messages y restent, sans être marqués comme lus.',
      },
      {
        key: 'plan',
        label: 'Identifiant du plan',
        type: 'texte',
        use: 'taches',
        required: ['taches'],
        help: 'Dernière partie de l’adresse du plan ouvert dans Planner.',
      },
      { key: 'compartiment', label: 'Identifiant du compartiment', type: 'texte', use: 'taches', help: 'Vide : premier compartiment du plan.' },
      { key: 'groupe', label: 'Identifiant du groupe', type: 'texte', use: 'annuaire', help: 'Vide : tous les membres actifs de l’annuaire.' },
      {
        key: 'departs',
        label: 'Compte désactivé dans l’annuaire',
        type: 'choix',
        use: 'annuaire',
        initial: 'signaler',
        options: { signaler: 'Prévenir les administrateurs', fermer: 'Fermer aussi le compte ici et libérer sa licence' },
      },
      CONFIDENTIAL,
    ],
    steps: [
      {
        title: 'Enregistrer une application',
        detail:
          'Centre d’administration Microsoft Entra, Inscriptions d’applications, Nouvelle inscription. Choisissez « Comptes dans cet annuaire uniquement ». Aucune adresse de redirection n’est nécessaire.',
      },
      {
        title: 'Accorder les droits',
        detail:
          'API autorisées, Microsoft Graph, Autorisations d’application : ajoutez le droit indiqué sous chaque usage voulu, et seulement ceux-là. Terminez par « Accorder un consentement d’administrateur ».',
      },
      {
        title: 'Borner les accès',
        detail:
          'Sites.Selected n’ouvre que les sites désignés : l’administrateur SharePoint donne à l’application un droit d’écriture sur le site. Pour les boîtes et les agendas, Exchange Online limite l’application aux boîtes voulues avec les rôles d’application (RBAC for Applications).',
      },
      {
        title: 'Créer un secret',
        detail: 'Certificats et secrets, Nouveau secret client. Copiez sa valeur aussitôt et notez son échéance : la connexion s’arrête ce jour-là.',
      },
      {
        title: 'Reporter les valeurs ici, puis essayer',
        detail: 'L’essai appelle Microsoft pour chaque usage activé et dit lequel manque d’un droit.',
      },
    ],
    doc: { label: 'Autorisations de Microsoft Graph', url: 'https://learn.microsoft.com/fr-fr/graph/permissions-reference' },
  },
  teams: {
    name: 'Microsoft Teams',
    family: 'equipe',
    summary: 'Annonces dans un canal, par un flux Workflows. Les anciens connecteurs Office 365 ont été retirés de Teams en mai 2026.',
    many: true,
    uses: [EVENTS_USE],
    fields: [
      {
        key: 'adresse',
        label: 'Adresse du flux',
        type: 'secret',
        required: true,
        help: 'L’adresse contient sa propre signature : elle est gardée comme un secret.',
      },
      CONFIDENTIAL,
    ],
    steps: [
      { title: 'Ouvrir le canal', detail: 'Dans Teams, menu du canal, Workflows.' },
      {
        title: 'Choisir le modèle',
        detail: 'Modèle de publication dans un canal à la réception d’une requête webhook. Indiquez l’équipe et le canal.',
      },
      {
        title: 'Autoriser l’appel',
        detail:
          'Le déclencheur du flux doit accepter les appels de toute personne disposant de l’adresse : l’application ne se connecte pas à votre annuaire pour publier.',
      },
      { title: 'Copier l’adresse ici', detail: 'L’essai publie un message dans le canal.' },
    ],
    doc: {
      label: 'Webhooks Workflows dans Teams',
      url: 'https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook',
    },
  },
  slack: {
    name: 'Slack',
    family: 'equipe',
    summary: 'Annonces dans un canal, par un webhook entrant.',
    many: true,
    uses: [EVENTS_USE],
    fields: [
      { key: 'adresse', label: 'Adresse du webhook', type: 'secret', required: true, help: 'Commence par https://hooks.slack.com/services/' },
      CONFIDENTIAL,
    ],
    steps: [
      {
        title: 'Créer une application Slack',
        detail: 'Dans l’administration des applications de votre espace, créez une application et activez « Incoming Webhooks ».',
      },
      { title: 'Ajouter un webhook', detail: 'Choisissez le canal, puis copiez l’adresse obtenue.' },
      { title: 'Copier l’adresse ici', detail: 'L’essai publie un message dans le canal.' },
    ],
  },
  salesforce: {
    name: 'Salesforce',
    family: 'crm',
    summary: 'Opportunités et comptes, avec retour de l’étape, du montant et du résultat.',
    uses: CRM_USES,
    fields: [
      {
        key: 'domaine',
        label: 'Adresse My Domain',
        type: 'adresse',
        required: true,
        example: 'https://votre-entreprise.my.salesforce.com',
        help: 'login.salesforce.com ne convient pas à cette connexion.',
      },
      { key: 'application', label: 'Clé du client (consumer key)', type: 'texte', required: true },
      { key: 'secret', label: 'Secret du client (consumer secret)', type: 'secret', required: true },
      { key: 'version', label: 'Version de l’API', type: 'texte', required: true, initial: 'v64.0', pattern: '^v\\d{2,3}\\.0$' },
      ...CRM_FIELDS,
      CONFIDENTIAL,
    ],
    steps: [
      {
        title: 'Créer une application cliente externe',
        detail: 'Setup, External Client App Manager, New External Client App. Activez OAuth avec le périmètre « Manage user data via APIs (api) ».',
      },
      {
        title: 'Ouvrir le flux « Client Credentials »',
        detail:
          'Dans les réglages OAuth, activez le flux, puis désignez l’utilisateur d’intégration sous lequel l’application travaille. Donnez à cet utilisateur la lecture des opportunités et des comptes, et l’écriture des opportunités si le retour est activé.',
      },
      { title: 'Relever la clé et le secret', detail: 'Ils se trouvent dans les réglages OAuth de l’application.' },
      { title: 'Reporter les valeurs ici, puis essayer', detail: 'L’essai obtient un jeton et lit une opportunité.' },
    ],
    doc: {
      label: 'Flux Client Credentials',
      url: 'https://help.salesforce.com/s/articleView?language=en_US&id=xcloud.remoteaccess_oauth_client_credentials_flow.htm&type=5',
    },
  },
  hubspot: {
    name: 'HubSpot',
    family: 'crm',
    summary: 'Transactions et entreprises, avec retour de l’étape, du montant et du résultat.',
    uses: CRM_USES,
    fields: [
      {
        key: 'secret',
        label: 'Jeton d’accès',
        type: 'secret',
        required: true,
        help: 'Jeton d’une application du portail développeur à authentification statique, ou d’une application privée créée avant le 26 octobre 2026.',
      },
      {
        key: 'version',
        label: 'Version de l’API',
        type: 'texte',
        required: true,
        initial: '2026-09',
        pattern: '^\\d{4}-\\d{2}$',
        help: 'HubSpot publie une version datée en mars et en septembre.',
      },
      { key: 'pipeline', label: 'Identifiant du pipeline', type: 'texte', help: 'Vide : tous les pipelines de transactions.' },
      ...CRM_FIELDS,
      CONFIDENTIAL,
    ],
    steps: [
      {
        title: 'Créer une application',
        detail:
          'Dans la plateforme développeur HubSpot, créez une application à authentification statique et installez-la sur votre compte. Une application privée existante convient aussi.',
      },
      {
        title: 'Choisir les périmètres',
        detail: 'crm.objects.deals.read, crm.objects.companies.read, crm.objects.owners.read, et crm.objects.deals.write si le retour est activé.',
      },
      { title: 'Copier le jeton ici, puis essayer', detail: 'L’essai lit les pipelines de transactions.' },
    ],
    doc: { label: 'Versions de l’API HubSpot', url: 'https://developers.hubspot.com/docs/developer-tooling/platform/versioning' },
  },
  dynamics: {
    name: 'Dynamics 365 Sales',
    family: 'crm',
    summary: 'Opportunités et comptes de Dataverse, avec retour du montant et du résultat.',
    uses: CRM_USES,
    fields: [
      {
        key: 'organisation',
        label: 'Adresse de l’environnement',
        type: 'adresse',
        required: true,
        example: 'https://votre-entreprise.crm12.dynamics.com',
      },
      { key: 'annuaire', label: 'Identifiant de l’annuaire (locataire)', type: 'texte', required: true, pattern: '^[0-9a-zA-Z.-]{8,80}$' },
      { key: 'application', label: 'Identifiant de l’application (client)', type: 'texte', required: true, pattern: '^[0-9a-fA-F-]{36}$' },
      { key: 'secret', label: 'Secret client', type: 'secret', required: true },
      ...CRM_FIELDS,
      CONFIDENTIAL,
    ],
    steps: [
      {
        title: 'Enregistrer une application',
        detail: 'Centre d’administration Microsoft Entra, Inscriptions d’applications, puis un secret client.',
      },
      {
        title: 'Créer l’utilisateur d’application',
        detail:
          'Centre d’administration Power Platform, votre environnement, Paramètres, Utilisateurs d’application. Associez l’application et donnez-lui un rôle de sécurité limité aux opportunités et aux comptes.',
      },
      { title: 'Reporter les valeurs ici, puis essayer', detail: 'L’essai demande à Dataverse qui l’application représente et lit une opportunité.' },
    ],
  },
  jira: {
    name: 'Jira',
    family: 'projet',
    summary: 'Les tâches des affaires deviennent des tickets ; leur avancement revient ici.',
    uses: [
      {
        key: 'taches',
        label: 'Tickets',
        help: 'Création, échéance, responsable et avancement',
        grant: 'Parcourir le projet, créer, modifier et faire avancer les tickets',
        every: 15,
        runs: true,
      },
    ],
    fields: [
      { key: 'site', label: 'Adresse du site', type: 'adresse', required: true, example: 'https://votre-entreprise.atlassian.net' },
      { key: 'compte', label: 'Adresse du compte de service', type: 'courriel', required: true },
      { key: 'secret', label: 'Jeton d’API', type: 'secret', required: true },
      { key: 'projet', label: 'Clé du projet', type: 'texte', required: true, example: 'AO', pattern: '^[A-Z][A-Z0-9_]{1,19}$' },
      {
        key: 'type',
        label: 'Type de ticket',
        type: 'texte',
        required: true,
        initial: 'Task',
        help: 'Nom exact dans votre projet, par exemple « Tâche » sur un site en français.',
      },
      CONFIDENTIAL,
    ],
    steps: [
      { title: 'Choisir un compte de service', detail: 'Un compte Atlassian qui a accès au projet et à lui seul.' },
      {
        title: 'Créer un jeton d’API',
        detail: 'Sécurité du compte Atlassian, Jetons d’API. Le jeton remplace le mot de passe ; il se révoque à tout moment.',
      },
      {
        title: 'Vérifier l’écran de création',
        detail: 'Les champs Échéance, Responsable, Description et Étiquettes doivent figurer sur l’écran de création du type de ticket.',
      },
      { title: 'Reporter les valeurs ici, puis essayer', detail: 'L’essai vérifie le compte, le projet et le type de ticket.' },
    ],
  },
  competences: {
    name: 'Dossiers de compétences',
    family: 'ouvert',
    summary: 'Vivier de consultants tenu dans une autre application, selon le contrat d’interface documenté.',
    uses: [
      {
        key: 'consultants',
        label: 'Consultants',
        help: 'Profils, expériences et disponibilités. Une disponibilité reçue reste « supposée » jusqu’à ce qu’une personne la confirme.',
        every: 720,
        runs: true,
      },
    ],
    fields: [
      { key: 'adresse', label: 'Adresse de l’API', type: 'adresse', required: true },
      {
        key: 'enTete',
        label: 'En-tête d’authentification',
        type: 'texte',
        required: true,
        initial: 'Authorization',
        pattern: '^[A-Za-z0-9-]{3,60}$',
      },
      { key: 'secret', label: 'Jeton', type: 'secret' },
    ],
    steps: [
      { title: 'Exposer le contrat', detail: 'L’application source répond à /v1/etat et /v1/profils selon docs/contrats/competences.openapi.yaml.' },
      { title: 'Reporter l’adresse et le jeton, puis essayer', detail: 'L’essai lit l’état et la version de l’API.' },
    ],
  },
  webhook: {
    name: 'Webhook sortant',
    family: 'ouvert',
    summary: 'Un appel signé vers l’adresse de votre choix à chaque événement retenu, ou depuis une étape de workflow.',
    many: true,
    uses: [EVENTS_USE],
    fields: [
      { key: 'adresse', label: 'Adresse appelée', type: 'adresse', required: true },
      {
        key: 'signature',
        label: 'Clé de signature',
        type: 'secret',
        required: true,
        help: 'Tirée au hasard à la création et affichée une fois. Elle sert à vérifier que l’appel vient bien d’ici.',
      },
      CONFIDENTIAL,
    ],
    steps: [
      {
        title: 'Préparer le point d’entrée',
        detail:
          'Il reçoit une requête POST en JSON et répond par un code 2xx en moins de 15 secondes. Sans réponse, l’envoi est repris jusqu’à six fois.',
      },
      {
        title: 'Vérifier la signature',
        detail:
          'L’en-tête X-Adjugo-Signature contient t (horodatage) et v1 : HMAC-SHA256, en hexadécimal, de « t.corps » avec la clé de signature. Refusez un horodatage vieux de plus de cinq minutes.',
      },
      { title: 'Éviter les doublons', detail: 'X-Adjugo-Livraison porte le même identifiant à chaque reprise d’un même envoi.' },
    ],
  },
  entree: {
    name: 'Webhook entrant',
    family: 'ouvert',
    summary: 'Une adresse où un autre système dépose une consultation : portail de veille, formulaire, automate.',
    many: true,
    uses: [{ key: 'entree', label: 'Consultations reçues', help: 'Chaque appel crée une réception, à qualifier par une personne' }],
    fields: [
      { key: 'signature', label: 'Clé de signature', type: 'secret', help: 'Facultative. Quand elle est définie, tout appel non signé est refusé.' },
    ],
    steps: [
      { title: 'Créer l’adresse', detail: 'L’enregistrement tire une adresse au hasard, affichée une fois. Elle vaut un mot de passe.' },
      {
        title: 'Envoyer une consultation',
        detail:
          'POST en JSON : reference et titre obligatoires ; client, resume, echeance, montant, contact, lien et fichiers (nom, contenu en base64, 20 Mo au total) facultatifs.',
      },
      { title: 'Rejouer sans risque', detail: 'Deux appels avec la même reference mettent à jour la même réception.' },
    ],
  },
};
export const CONNECTOR_KINDS = Object.keys(CONNECTORS) as ConnectorKind[];
export const CONNECTION_STATUSES = {
  a_configurer: 'À configurer',
  a_verifier: 'À essayer',
  operationnelle: 'Opérationnelle',
  en_erreur: 'En erreur',
  suspendue: 'Suspendue',
} as const;
export type ConnectionStatus = keyof typeof CONNECTION_STATUSES;
export const RUN_OUTCOMES = { en_cours: 'En cours', terminee: 'Terminée', partielle: 'Terminée avec des écarts', echec: 'Échec' } as const;
export const INTAKE_STATUSES = { a_traiter: 'À traiter', convertie: 'Affaire ouverte', ecartee: 'Écartée' } as const;
export interface Check {
  /** Usage contrôlé ; absent : la connexion elle-même. */ use?: Use;
  label: string;
  ok: boolean;
  message: string;
}

/** Champs nécessaires et vides, pour les usages retenus. */
export function missingFields(kind: ConnectorKind, uses: Use[], has: (key: string) => boolean, value: (key: string) => string): Field[] {
  const def = CONNECTORS[kind],
    out = def.fields.filter((f) => (f.required === true || (Array.isArray(f.required) && f.required.some((u) => uses.includes(u)))) && !has(f.key));
  // SharePoint demande un site ; OneDrive, une personne.
  if (kind === 'microsoft365' && uses.includes('fichiers')) {
    const wanted = (value('depot') || 'sharepoint') === 'onedrive' ? 'personne' : 'site';
    if (!has(wanted)) out.push(def.fields.find((f) => f.key === wanted)!);
  }
  return out;
}
