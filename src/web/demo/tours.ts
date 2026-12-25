/** Parcours guidés de la démonstration. Chaque étape ouvre un écran réel, avec le compte de la personne concernée. */
export interface Step {
  /** Compte à ouvrir ; il reste ouvert jusqu'au changement suivant. */ who?: string;
  /** « @nom de l'affaire/onglet » désigne une affaire par son nom. */ to: string;
  title: string;
  text: string;
  /** Élément mis en évidence. */ spot?: string;
}
export interface Tour {
  key: string;
  title: string;
  intro: string;
  role: string;
  minutes: number;
  steps: Step[];
}
const VAUCLAIR = '@Modernisation de la maintenance terrain';
export const TOURS: Tour[] = [
  {
    key: 'plan',
    title: 'Du dossier au plan de travail',
    intro: 'Une consultation arrive, ses pièces sont lues, les exigences deviennent des tâches datées et attribuées.',
    role: 'Commercial',
    minutes: 5,
    steps: [
      {
        who: 'Roussel',
        to: '/receptions',
        title: 'Trois consultations viennent d’arriver',
        text: 'Un connecteur surveille la boîte de réception, SharePoint ou le CRM et dépose ici ce qu’il trouve. Ces trois consultations sont des exemples livrés avec la démonstration : ouvrez-en une pour créer l’affaire avec ses pièces.',
      },
      {
        to: `${VAUCLAIR}/documents`,
        title: 'Les pièces sont lues page par page',
        text: 'PDF, Word, Excel ou archive : chaque passage garde son document et sa page. C’est ce qui permet plus loin de vérifier d’où vient une exigence.',
      },
      {
        to: `${VAUCLAIR}/analyse`,
        title: 'Les exigences sont relevées et classées',
        text: 'Fonctionnelles, techniques, contractuelles, éliminatoires : chacune cite sa source. Une déduction ou une hypothèse est marquée comme telle, jamais présentée comme une demande du client.',
      },
      {
        to: `${VAUCLAIR}/taches`,
        title: 'Le plan de travail est généré',
        text: 'Chaque tâche a un responsable proposé selon ses compétences et sa charge, une échéance calculée à rebours depuis la remise, des dépendances, des livrables et les exigences qu’elle traite. Tout reste modifiable.',
      },
      {
        to: `${VAUCLAIR}/agents`,
        title: 'Huit agents travaillent sur l’affaire',
        text: 'Ils se partagent leurs constats et préparent des actions : tâche à ajouter, offre à mobiliser, question à poser. Rien ne s’applique sans l’accord d’une personne.',
      },
      {
        to: `${VAUCLAIR}/indicateurs`,
        title: 'Ce qui manque se voit avant la remise',
        text: 'Couverture des exigences, compétences absentes, engagements hors de portée, informations à obtenir : la liste dit quoi traiter, et dans quel ordre.',
      },
    ],
  },
  {
    key: 'decision',
    title: 'Décider sur des chiffres',
    intro: 'Portefeuille, chances de succès expliquées, prix à valider : ce que voit une direction.',
    role: 'Direction commerciale',
    minutes: 4,
    steps: [
      {
        who: 'Vasseur',
        to: '/',
        title: 'L’état du portefeuille',
        text: 'Chaque chiffre s’ouvre sur les affaires qu’il compte. La période et les filtres changent tout le tableau, et l’export PDF ou PowerPoint reprend la vue filtrée.',
      },
      {
        to: `${VAUCLAIR}/indicateurs`,
        title: 'Des chances de succès, et leurs raisons',
        text: 'L’estimation part de l’historique des consultations. Chaque critère dit combien de points il ajoute ou retire, et l’intervalle montre ce que l’on ne sait pas.',
      },
      {
        to: '/validations',
        title: 'Une validation garde sa trace',
        text: 'Prix, marge, écarts avec la version précédente : la demande réunit ce qu’il faut pour décider. Un prix modifié après coup relance la validation.',
      },
      {
        to: '/statistiques',
        title: 'Ce que l’historique apprend',
        text: 'Taux de réussite par type d’offre et par client, délais, dérive entre charge vendue et charge réelle.',
      },
      {
        to: '/echanges',
        title: 'Tout s’exporte',
        text: 'Analyses, plans, tableaux de bord et référentiels sortent en PDF, Word, Excel, CSV ou PowerPoint.',
      },
    ],
  },
  {
    key: 'offres',
    title: 'Un catalogue d’offres utile aux agents',
    intro: 'Un responsable d’activité publie ses offres ; les agents s’en servent pour répondre.',
    role: 'Responsable d’activité',
    minutes: 4,
    steps: [
      {
        who: 'Lacaze',
        to: '/?vue=equipe',
        title: 'Le tableau d’un responsable d’activité',
        text: 'Affaires qui demandent une intervention, charge de l’équipe, compétences demandées et absentes, retards.',
      },
      {
        to: '/offres',
        title: 'Les offres de son périmètre',
        text: 'Une offre se publie avec un PDF de référence : sans lui, la publication est refusée. Chaque version est validée avant d’être utilisée par les agents.',
      },
      {
        to: `${VAUCLAIR}/offres`,
        title: 'Les offres recommandées sur une affaire',
        text: 'L’agent compare les exigences au contenu des offres et de leurs PDF. Il dit ce que chaque offre couvre, ce qu’elle laisse de côté et la page qui le montre.',
      },
      {
        to: '/competences',
        title: 'Qui sait faire quoi',
        text: 'Le référentiel de compétences sert à proposer des responsables et à signaler ce qui manque.',
      },
    ],
  },
  {
    key: 'contribution',
    title: 'Une journée de contributeur',
    intro: 'Ses tâches, ce qui les bloque, un livrable à rédiger et à faire valider.',
    role: 'Contributeur',
    minutes: 3,
    steps: [
      {
        who: 'Leclerc',
        to: '/',
        title: 'Ce qui attend, dans l’ordre',
        text: 'Retards, échéances proches, tâches qui en attendent une autre. Une dépendance en retard se signale avant l’échéance.',
      },
      {
        to: `${VAUCLAIR}/taches`,
        title: 'Une tâche porte tout son contexte',
        text: 'Exigences concernées, extraits du dossier, réponses passées réutilisables, critères d’acceptation. Ouvrez une tâche pour rédiger son livrable.',
      },
      { to: '/calendrier', title: 'Le calendrier', text: 'Remises, questions, soutenances et tâches sur un même mois.' },
    ],
  },
  {
    key: 'workflow',
    title: 'Adapter le workflow',
    intro: 'Étapes, branches, validations, délais et agents se règlent dans un éditeur visuel.',
    role: 'Administrateur',
    minutes: 4,
    steps: [
      {
        who: 'Noël',
        to: '/workflows',
        title: 'Un workflow standard, et les vôtres',
        text: 'Chaque affaire suit le workflow de son choix. Modifier un workflow crée une version : les affaires en cours gardent la leur.',
      },
      {
        to: '/connecteurs',
        title: 'Les outils de l’entreprise',
        text: 'Microsoft 365, Teams, Salesforce, HubSpot, Dynamics, Jira, webhooks : chaque connecteur a sa procédure et un essai qui appelle réellement le service. Dans le navigateur, les secrets ne peuvent pas être gardés : la connexion se fait sur la version serveur.',
      },
      {
        to: '/administration',
        title: 'L’administration de l’entreprise',
        text: 'Comptes, rôles et droits, référentiels, modèles d’IA, journal, sauvegarde.',
      },
    ],
  },
  {
    key: 'plateforme',
    title: 'Exploiter le service',
    intro: 'La console de l’exploitant : entreprises clientes, licences, factures, supervision.',
    role: 'Exploitant de la plateforme',
    minutes: 4,
    steps: [
      {
        who: 'plateforme',
        to: '/plateforme',
        title: 'Une console séparée',
        text: 'L’exploitant voit l’état du service et la facturation, jamais le contenu des dossiers. Les cinq entreprises clientes de cette console sont fictives.',
      },
      {
        to: '/plateforme/organisations',
        title: 'Vingt licences, 300 € hors taxes',
        text: 'Valmorel Ingénierie a vingt licences actives à 15 € : sa facture mensuelle est de 300 € hors taxes. Une licence ajoutée en cours de mois est facturée au prorata des jours restants.',
      },
      {
        to: '/plateforme/factures',
        title: 'Factures, relances, suspension',
        text: 'Le cycle émet les factures, relance à 3, 10 et 20 jours, puis passe l’accès en lecture seule après 30 jours. Un règlement complet rouvre l’accès.',
      },
      { to: '/plateforme/supervision', title: 'Le service sous surveillance', text: 'Erreurs, travaux en attente, usage par entreprise.' },
    ],
  },
];
