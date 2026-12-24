/** Offres fictives du cabinet de démonstration, et le contenu de leurs PDF de référence. Le PDF en dit plus que la fiche : c'est ce que les agents viennent y chercher. */
import type { OfferContent } from '@shared/offers.ts';
import { INDIGO, Flow, foot, INK, SOFT } from '@engine/report.ts';
import { A4, Pdf, type Fonts } from '@engine/pdf.ts';

export interface OfferSeed extends Omit<OfferContent, 'cases' | 'structure' | 'method' | 'services'> {
  activity: string;
  state: 'publiee' | 'soumise' | 'brouillon';
  structure: [string, string][];
  method: [string, string][];
  services: [string, string][];
  cases: [title: string, context: string, result: string, year: number, citable: boolean][];
  /** Rubriques présentes dans le seul PDF. */ dossier: [title: string, ...text: string[]][];
  engagements?: [string, string][];
}
export const OFFERS: OfferSeed[] = [
  {
    activity: 'architecture',
    state: 'publiee',
    name: 'Cadrage et architecture du système d’information',
    serviceTypes: ['forfait', 'hybride'],
    sectors: [],
    positioning:
      'Nous aidons une direction informatique à décider avant d’investir. En six à dix semaines, l’équipe dresse l’état des lieux du système d’information, compare les scénarios et remet une trajectoire chiffrée. L’offre s’arrête à la décision : la réalisation fait l’objet d’une autre offre.',
    pitch: 'Architecture cible, trois scénarios chiffrés et dossiers prêts pour un comité de décision, sans remplacement complet de l’existant.',
    structure: [
      ['Socle', 'État des lieux, cartographie applicative et technique, dette recensée.'],
      ['Trajectoire', 'Scénarios, coûts sur cinq ans, feuille de route.'],
    ],
    problems: [
      'Plusieurs applications échangent sans référentiel commun',
      'Les coûts d’exploitation augmentent sans explication',
      'Un projet a été arrêté faute de vision d’ensemble',
    ],
    needs: [
      'Dossier d’architecture technique et applicative',
      'Interopérabilité avec les applications existantes',
      'Interfaces et API entre le nouveau système et l’existant',
      'Tenue de la charge et temps de réponse',
      'Documentation de l’architecture cible',
    ],
    method: [
      ['Collecte', 'Entretiens avec les métiers et l’exploitation, relevé des flux et des contrats.'],
      ['Analyse', 'Cartographie, notation de la dette, risques.'],
      ['Scénarios', 'Trois trajectoires comparées sur le coût, le délai et le risque.'],
      ['Décision', 'Restitution en comité et dossier d’architecture.'],
    ],
    services: [
      ['Audit d’architecture', 'Dix à vingt jours selon le nombre d’applications.'],
      ['Dossier d’architecture', 'Vues métier, applicative, données et technique, avec les décisions motivées.'],
      ['Conception des échanges', 'Catalogue d’API, règles de reprise, supervision des flux.'],
    ],
    skills: ['Architecture applicative', 'Architecture technique', 'API', 'Urbanisation', 'TOGAF', 'Intégration'],
    expertises: ['Deux architectes certifiés TOGAF', 'Pratique des bus d’échange et des API REST'],
    deliverables: ['Dossier d’architecture', 'Cartographie des flux', 'Feuille de route chiffrée', 'Registre des décisions'],
    strengths: ['Chaque scénario est chiffré sur cinq ans, exploitation comprise', 'Les livrables sont modifiables par vos équipes'],
    cases: [
      [
        'Refonte du système d’un réseau de transport',
        'Quarante applications, sept partenaires d’échange.',
        'Trajectoire votée en comité, premier lot livré à la date prévue.',
        2025,
        false,
      ],
    ],
    dossier: [
      [
        'Architecture et interfaces',
        'Les échanges entre applications passent par des API documentées au format OpenAPI. Chaque interface décrit ses données, sa fréquence, ses règles de reprise après incident et son responsable.',
        'Les échanges avec un progiciel financier, un outil de gestion des ressources humaines ou un annuaire suivent le même modèle de contrat d’interface.',
      ],
      [
        'Performance et montée en charge',
        'Un modèle de charge est établi dès la conception. Les temps de réponse sont vérifiés par des tirs représentant deux fois l’affluence maximale observée.',
      ],
      [
        'Équipe type',
        'Un directeur de mission, un architecte solution senior et un architecte technique. Un expert sécurité relit le dossier avant sa remise.',
      ],
    ],
  },
  {
    activity: 'developpement',
    state: 'publiee',
    name: 'Applications métier sur mesure',
    serviceTypes: ['forfait', 'hybride', 'mco'],
    sectors: ['Secteur public', 'Habitat social', 'Transport'],
    positioning:
      'Conception, développement et maintenance d’applications web pour des processus que les progiciels couvrent mal. L’équipe livre toutes les deux semaines et reste responsable du résultat jusqu’à la fin de la garantie.',
    pitch: 'Application construite sur les processus du métier, livrée par lots utilisables, puis maintenue par la même équipe.',
    structure: [
      ['Construction', 'Atelier, maquettes, développement par itérations, recette.'],
      ['Vie de l’application', 'Garantie de trois mois, puis maintenance corrective et évolutive.'],
    ],
    problems: [
      'Des agents ressaisissent la même information dans plusieurs outils',
      'L’outil actuel n’est plus maintenu',
      'Les demandes des usagers se perdent entre les services',
    ],
    needs: [
      'Portail web pour les usagers et les agents',
      'Saisie, suivi et validation des demandes en ligne',
      'Notifications par courriel et par SMS',
      'Tableaux de bord de suivi pour les responsables',
      'Accessibilité conforme au RGAA',
      'Reprise des données de l’ancienne application',
      'Gestion des habilitations par profil',
    ],
    method: [
      ['Ateliers', 'Règles de gestion et maquettes validées avec les utilisateurs clés.'],
      ['Itérations', 'Une version démontrée toutes les deux semaines.'],
      ['Recette', 'Scénarios écrits avec les métiers, anomalies suivies jusqu’à leur fermeture.'],
      ['Mise en service', 'Site pilote, puis généralisation.'],
    ],
    services: [
      ['Conception fonctionnelle et ergonomique', 'Parcours, maquettes, règles de gestion.'],
      ['Développement web', 'Java, .NET ou Node côté serveur, React ou Angular côté navigateur.'],
      ['Maintenance applicative', 'Correctifs et évolutions, en unités d’œuvre.'],
    ],
    skills: ['Java', 'Spring Boot', '.NET', 'React', 'Angular', 'PostgreSQL', 'Conception d’interfaces', 'RGAA'],
    expertises: ['Intégration continue sur GitLab', 'Contrôle d’accessibilité à chaque livraison'],
    deliverables: [
      'Application en production',
      'Spécifications fonctionnelles',
      'Code source et tests automatisés',
      'Dossier d’exploitation',
      'Guide utilisateur',
    ],
    strengths: [
      'Le code source vous appartient et vous est livré à chaque itération',
      'Les anomalies de garantie sont corrigées sans frais pendant trois mois',
    ],
    cases: [
      [
        'Portail de demandes d’un bailleur social',
        'Trente mille logements, quatre cents agents.',
        'Délai de traitement divisé par deux en un an.',
        2025,
        false,
      ],
      [
        'Suivi des interventions d’une régie des eaux',
        'Douze équipes de terrain, reprise de dix ans d’historique.',
        'Ancien outil arrêté après six mois.',
        2024,
        false,
      ],
    ],
    dossier: [
      [
        'Fonctions courantes',
        'Dépôt et suivi de dossier, circuit de validation à plusieurs niveaux, pièces jointes, messagerie, recherche, exports vers un tableur et journal des actions.',
        'Les droits se règlent par profil et par site. Chaque action est horodatée et conservée.',
      ],
      [
        'Reprise des données',
        'La migration suit trois répétitions sur une copie des données. Les écarts sont listés et arbitrés avant la bascule. L’historique reste consultable.',
      ],
      [
        'Accessibilité',
        'Les écrans suivent le RGAA 4.1. Un contrôle outillé accompagne chaque livraison ; un audit par un tiers est prévu avant la mise en service.',
      ],
      [
        'Qualité et sécurité du code',
        'Relecture croisée, tests unitaires, analyse des dépendances à chaque version. Les vulnérabilités critiques sont corrigées sous trois jours.',
      ],
    ],
    engagements: [
      ['Correction d’une anomalie bloquante', '1 jour ouvré'],
      ['Démonstration', 'Toutes les 2 semaines'],
      ['Garantie', '3 mois après la recette'],
    ],
  },
  {
    activity: 'mobile',
    state: 'publiee',
    name: 'Applications mobiles de terrain',
    serviceTypes: ['forfait', 'hybride'],
    sectors: ['Transport', 'Énergie', 'Habitat social'],
    positioning:
      'Applications Android et iOS pour des équipes itinérantes. Elles restent utilisables sans réseau et se synchronisent au retour de la connexion.',
    pitch: 'Saisie, photo et signature sur place, y compris sans réseau, avec synchronisation au retour de la connexion.',
    structure: [
      ['Application', 'Une base de code pour Android et iOS.'],
      ['Parc', 'Distribution et gestion des terminaux.'],
    ],
    problems: [
      'Les comptes rendus remontent avec plusieurs jours de retard',
      'Le réseau est absent sur une partie des sites',
      'Les photos d’intervention se perdent',
    ],
    needs: [
      'Application mobile pour les agents de terrain',
      'Fonctionnement hors connexion et synchronisation',
      'Prise de photo, signature et géolocalisation',
      'Lecture de QR code',
      'Notifications sur le téléphone',
      'Déploiement et gestion des terminaux mobiles',
    ],
    method: [
      ['Immersion', 'Deux journées avec les équipes sur le terrain.'],
      ['Prototype', 'Une version testable au bout de quatre semaines.'],
      ['Pilote', 'Un site, trente utilisateurs, un mois.'],
      ['Déploiement', 'Par vagues, avec un relais par site.'],
    ],
    services: [
      ['Développement mobile', 'Flutter ou natif selon l’usage.'],
      ['Synchronisation hors ligne', 'File locale chiffrée, résolution des conflits.'],
      ['Gestion du parc', 'Intégration à un outil de gestion des terminaux.'],
    ],
    skills: ['Flutter', 'Android', 'iOS', 'Kotlin', 'Swift', 'MDM', 'Synchronisation hors ligne'],
    expertises: ['Publication sur les magasins d’applications publics et privés'],
    deliverables: ['Application Android et iOS', 'Guide de prise en main', 'Dossier de déploiement des terminaux'],
    strengths: ['Une journée complète de travail tient sans réseau', 'La même équipe suit le terrain et le développement'],
    cases: [
      [
        'Tournées de maintenance d’un gestionnaire de réseau',
        'Cent quatre-vingts techniciens, zones blanches fréquentes.',
        'Comptes rendus disponibles le jour même.',
        2025,
        false,
      ],
    ],
    dossier: [
      [
        'Fonctionnement sans réseau',
        'Les données de la tournée sont téléchargées le matin. Les saisies, photos et signatures sont conservées sur le terminal, chiffrées, puis envoyées dès que la connexion revient.',
        'En cas de modification simultanée, la règle de priorité est choisie avec vous et le conflit reste visible.',
      ],
      [
        'Sécurité des terminaux',
        'Le stockage local est chiffré. Un terminal perdu s’efface à distance. L’accès suit l’annuaire de votre organisation.',
      ],
      [
        'Accompagnement',
        'Une demi-journée de formation par groupe de douze personnes, un guide illustré et une assistance renforcée pendant les deux premières semaines.',
      ],
    ],
  },
  {
    activity: 'data',
    state: 'publiee',
    name: 'Plateforme de données et décisionnel',
    serviceTypes: ['forfait', 'hybride', 'mco'],
    sectors: [],
    positioning:
      'Mise en place d’une plateforme qui réunit les données de gestion, les fiabilise et les restitue aux directions. L’offre couvre l’ingestion, la modélisation, la restitution et l’exploitation.',
    pitch: 'Une source de données commune aux directions, et les tableaux de bord qui s’appuient dessus.',
    structure: [
      ['Collecte', 'Connexions aux sources, contrôles de qualité.'],
      ['Entrepôt', 'Modèle commun, historique.'],
      ['Restitution', 'Tableaux de bord et exports.'],
    ],
    problems: [
      'Les indicateurs diffèrent selon les services',
      'Les tableaux sont assemblés à la main chaque mois',
      'Les données contiennent des doublons',
    ],
    needs: [
      'Tableaux de bord décisionnels et indicateurs de pilotage',
      'Entrepôt de données ou lakehouse',
      'Alimentation quotidienne depuis les applications de gestion',
      'Qualité des données et suppression des doublons',
      'Reporting mensuel automatisé',
      'Droits d’accès aux données par profil',
    ],
    method: [
      ['Inventaire', 'Sources, propriétaires, règles de calcul.'],
      ['Premier domaine', 'Un domaine complet en huit semaines.'],
      ['Extension', 'Un domaine toutes les six semaines.'],
      ['Transfert', 'Vos équipes ajoutent elles-mêmes un indicateur.'],
    ],
    services: [
      ['Ingénierie de données', 'Databricks, Snowflake ou PostgreSQL selon les volumes.'],
      ['Décisionnel', 'Power BI ou Superset.'],
      ['Gouvernance des données', 'Dictionnaire, règles de qualité, responsables.'],
    ],
    skills: ['SQL', 'Python', 'Databricks', 'Spark', 'dbt', 'Power BI', 'Modélisation de données'],
    expertises: ['Quatre ingénieurs certifiés Databricks'],
    deliverables: ['Entrepôt alimenté', 'Tableaux de bord', 'Dictionnaire de données', 'Procédures d’exploitation'],
    strengths: ['Chaque chiffre affiché renvoie à sa source et à sa règle de calcul'],
    cases: [['Pilotage d’un groupe hospitalier', 'Onze sources, six directions.', 'Clôture mensuelle ramenée de neuf à trois jours.', 2024, false]],
    dossier: [
      [
        'Chaîne d’alimentation',
        'Les données sont chargées chaque nuit, contrôlées puis publiées avant sept heures. Un chargement en échec est signalé et rejoué sans intervention.',
      ],
      ['Qualité', 'Des règles repèrent les valeurs manquantes, les doublons et les écarts entre sources. Un tableau de suivi montre leur évolution.'],
      [
        'Restitution',
        'Les tableaux de bord se filtrent par période, service et territoire. Ils s’exportent vers un tableur et s’ouvrent sur tablette.',
      ],
      [
        'Protection des données',
        'Les données personnelles sont pseudonymisées dans les environnements de développement. Les accès suivent les profils et sont journalisés.',
      ],
    ],
  },
  {
    activity: 'data',
    state: 'publiee',
    name: 'Prévision et intelligence artificielle appliquée',
    serviceTypes: ['forfait'],
    sectors: ['Transport', 'Énergie', 'Distribution'],
    positioning:
      'Modèles de prévision, d’aide à la décision et d’assistance documentaire, mis en service et surveillés dans la durée. Une preuve de valeur précède toujours l’industrialisation.',
    pitch: 'Preuve de valeur en six semaines sur vos données, avec un bilan chiffré avant tout investissement.',
    structure: [
      ['Preuve de valeur', 'Six semaines, sur vos données.'],
      ['Mise en service', 'Intégration, surveillance, réentraînement.'],
    ],
    problems: [
      'Les pannes sont constatées trop tard',
      'La demande est difficile à prévoir',
      'Les agents cherchent longtemps une réponse dans les documents',
    ],
    needs: [
      'Modèle de prédiction des pannes ou des volumes',
      'Maintenance prédictive',
      'Assistant conversationnel sur une base documentaire',
      'Explication des résultats d’un modèle',
      'Surveillance d’un modèle en production',
    ],
    method: [
      ['Cadrage', 'Décision visée, données disponibles, seuil de réussite.'],
      ['Expérimentation', 'Comparaison avec la méthode actuelle.'],
      ['Industrialisation', 'Chaîne d’entraînement, supervision, retour arrière.'],
    ],
    services: [
      ['Étude de faisabilité', 'Vingt jours, avec un critère d’arrêt.'],
      ['Modèles prédictifs', 'Séries temporelles, classification, détection d’anomalies.'],
      ['Assistant documentaire', 'Réponses citées, limitées aux documents autorisés.'],
    ],
    skills: ['Python', 'Machine learning', 'MLflow', 'LLM', 'Statistiques', 'Data science'],
    expertises: ['Trois data scientists', 'Registre des usages au titre du règlement européen sur l’IA'],
    deliverables: ['Rapport de faisabilité', 'Modèle en production', 'Fiche du modèle et de ses limites'],
    strengths: ['Une étude sans résultat utile s’arrête et le dit'],
    cases: [
      [
        'Prévision d’affluence d’un réseau urbain',
        'Cinq ans de validations, météo et événements.',
        'Erreur moyenne réduite d’un tiers.',
        2025,
        false,
      ],
    ],
    dossier: [
      [
        'Conditions de réussite',
        'Deux ans d’historique au moins, un responsable métier disponible une demi-journée par semaine et une mesure de référence acceptée par tous.',
      ],
      ['Surveillance', 'La qualité des prévisions est suivie chaque semaine. En dessous du seuil, le modèle est réentraîné ou suspendu.'],
    ],
  },
  {
    activity: 'cloud',
    state: 'publiee',
    name: 'Migration et exploitation cloud',
    serviceTypes: ['forfait', 'mco', 'hybride'],
    sectors: [],
    positioning:
      'Transfert d’un parc applicatif vers un cloud public ou souverain, puis exploitation avec un suivi des coûts. L’offre s’adresse aux organisations qui quittent une salle informatique ou un hébergeur.',
    pitch: 'Applications déplacées par vagues, sans arrêt en journée, avec le coût de chacune suivi chaque mois.',
    structure: [
      ['Préparer', 'Inventaire, stratégie par application, zone d’accueil.'],
      ['Déplacer', 'Vagues de migration, bascules répétées.'],
      ['Exploiter', 'Supervision, sauvegardes, coûts.'],
    ],
    problems: [
      'Le bail de la salle informatique prend fin',
      'La facture d’hébergement augmente sans maîtrise',
      'Les sauvegardes ne sont jamais testées',
    ],
    needs: [
      'Hébergement cloud en France ou dans l’Union européenne',
      'Migration de serveurs et d’applications',
      'Haute disponibilité et plan de reprise d’activité',
      'Sauvegarde et restauration testées',
      'Suivi et réduction des coûts d’hébergement',
      'Infrastructure décrite en code',
      'Supervision continue de la plateforme',
    ],
    method: [
      ['Inventaire', 'Dépendances, contraintes, données sensibles.'],
      ['Zone d’accueil', 'Réseau, identités, journalisation, budgets.'],
      ['Vagues', 'Répétition à blanc, bascule, retour arrière prêt.'],
      ['Exploitation', 'Comité mensuel, revue des coûts.'],
    ],
    services: [
      ['Zone d’accueil', 'AWS, Azure ou Oracle Cloud, décrite avec Terraform.'],
      ['Migration', 'Reprise à l’identique, adaptation ou remplacement, application par application.'],
      ['Exploitation managée', 'Jour ouvré ou 24 heures sur 24.'],
      ['Optimisation des coûts', 'Revue mensuelle, réservations, arrêt des environnements inutilisés.'],
    ],
    skills: ['AWS', 'Azure', 'Oracle Cloud', 'Terraform', 'Linux', 'Réseau', 'FinOps', 'Supervision'],
    expertises: ['Six ingénieurs certifiés AWS ou Azure', 'Partenaire d’hébergement certifié HDS'],
    deliverables: ['Dossier de la zone d’accueil', 'Plan de migration', 'Rapport mensuel d’exploitation', 'Procédures de reprise testées'],
    strengths: ['Chaque bascule a un retour arrière répété', 'La baisse de coût obtenue est mesurée et publiée chaque mois'],
    cases: [
      ['Sortie de salle d’une collectivité', 'Cent quarante serveurs, neuf vagues.', 'Salle libérée deux mois avant l’échéance.', 2025, false],
      [
        'Hébergement d’un dossier médical',
        'Données de santé, disponibilité continue.',
        'Aucune interruption supérieure à dix minutes en dix-huit mois.',
        2024,
        false,
      ],
    ],
    dossier: [
      [
        'Continuité d’activité',
        'Deux zones de disponibilité et une copie chiffrée des sauvegardes sur un second site. Le plan de reprise est joué deux fois par an, avec un compte rendu.',
        'Le délai de reprise visé est de quatre heures et la perte de données admise d’une heure ; ces valeurs s’ajustent par application.',
      ],
      [
        'Localisation et données sensibles',
        'Les données restent dans l’Union européenne. Les données de santé sont confiées à un hébergeur certifié HDS.',
      ],
      [
        'Maîtrise des coûts',
        'Chaque ressource porte une étiquette d’application et de service. Un rapport mensuel compare la dépense au budget et propose des réductions.',
      ],
      ['Supervision', 'Les alertes sont qualifiées avant de vous solliciter. Les seuils sont revus chaque trimestre.'],
    ],
    engagements: [
      ['Disponibilité mensuelle de la plateforme', '99,9 %'],
      ['Prise en compte d’un incident majeur', '15 minutes, 24 heures sur 24'],
      ['Reprise après sinistre', '4 heures'],
      ['Perte de données admise', '1 heure'],
    ],
  },
  {
    activity: 'cloud',
    state: 'publiee',
    name: 'Plateforme de conteneurs managée',
    serviceTypes: ['forfait', 'mco', 'regie', 'hybride'],
    sectors: [],
    positioning: 'Conception et exploitation de plateformes Kubernetes et OpenShift, avec la chaîne de déploiement qui les alimente.',
    pitch: 'Plateforme tenue à jour par nos équipes, livraisons à l’initiative des vôtres.',
    structure: [
      ['Plateforme', 'Clusters, réseau, stockage, sécurité.'],
      ['Chaîne de livraison', 'Construction, contrôle, déploiement.'],
    ],
    problems: [
      'Les mises en production demandent un week-end',
      'Chaque équipe installe ses propres outils',
      'Les versions de Kubernetes ne sont plus maintenues',
    ],
    needs: [
      'Exploitation de clusters Kubernetes ou OpenShift',
      'Chaîne d’intégration et de déploiement continus',
      'Ingénieurs DevOps confirmés',
      'Mises à jour sans interruption',
      'Observabilité des applications conteneurisées',
    ],
    method: [
      ['Évaluation', 'Applications candidates, prérequis.'],
      ['Socle', 'Clusters et règles de sécurité en six semaines.'],
      ['Accompagnement', 'Une équipe pilote, puis les suivantes.'],
    ],
    services: [
      ['Construction de clusters', 'OpenShift ou Kubernetes, sur site ou dans le cloud.'],
      ['Déploiement continu', 'GitLab CI, Argo CD.'],
      ['Renfort DevOps', 'Profils confirmés, en régie.'],
    ],
    skills: ['Kubernetes', 'OpenShift', 'Docker', 'GitLab CI', 'Argo CD', 'Helm', 'Prometheus', 'Linux'],
    expertises: ['Trois administrateurs OpenShift certifiés'],
    deliverables: ['Plateforme en service', 'Règles de déploiement', 'Tableaux de supervision'],
    strengths: ['Une mise à jour de version par trimestre, incluse'],
    cases: [
      [
        'Plateforme d’un assureur',
        'Quatre clusters, soixante applications.',
        'Deux mises en production par semaine au lieu d’une par mois.',
        2025,
        false,
      ],
    ],
    dossier: [
      ['Tenue à jour', 'Les clusters suivent la version stable précédente. Les correctifs de sécurité critiques sont appliqués sous 72 heures.'],
      ['Profils', 'Les intervenants justifient de cinq ans d’expérience au moins, dont deux sur Kubernetes en production.'],
      ['Observabilité', 'Métriques, journaux et traces sont réunis dans Grafana. Chaque application dispose d’un tableau et de seuils d’alerte.'],
    ],
  },
  {
    activity: 'cybersecurite',
    state: 'publiee',
    name: 'Sécurité opérationnelle et conformité',
    serviceTypes: ['forfait', 'mco', 'hybride'],
    sectors: [],
    positioning:
      'Évaluation, mise en conformité et surveillance de la sécurité d’un système d’information. L’offre couvre les obligations NIS 2, ISO 27001 et RGPD, et les tests techniques qui les accompagnent.',
    pitch: 'Évaluation des vulnérabilités, corrections classées par risque, puis surveillance continue.',
    structure: [
      ['Évaluer', 'Audit, tests d’intrusion, analyse de risques.'],
      ['Corriger', 'Plan de sécurité, identités, durcissement.'],
      ['Surveiller', 'Détection et réponse aux incidents.'],
    ],
    problems: ['Une attaque a visé une organisation voisine', 'Les droits d’accès ne sont jamais revus', 'Une obligation réglementaire approche'],
    needs: [
      'Authentification multifacteur et connexion unique',
      'Gestion des identités et des habilitations',
      'Journalisation et traçabilité des accès',
      'Tests d’intrusion et correction des vulnérabilités',
      'Conformité RGPD et analyse d’impact',
      'Chiffrement des données au repos et en transit',
      'Plan d’assurance sécurité',
      'Conformité ISO 27001 ou NIS 2',
    ],
    method: [
      ['Analyse de risques', 'Méthode EBIOS Risk Manager.'],
      ['Plan de traitement', 'Actions classées par risque et par coût.'],
      ['Mise en œuvre', 'Identités, durcissement, journalisation.'],
      ['Contrôle', 'Tests et revue annuelle.'],
    ],
    services: [
      ['Tests d’intrusion', 'Applications web, mobiles et réseau interne.'],
      ['Identités et accès', 'Fédération avec Entra ID ou Keycloak, SAML et OpenID Connect.'],
      ['Conformité', 'Registre des traitements, analyses d’impact, politique de sécurité.'],
      ['Détection', 'Collecte des journaux, corrélation, astreinte.'],
    ],
    skills: ['Cybersécurité', 'EBIOS', 'ISO 27001', 'IAM', 'Pentest', 'SIEM', 'RGPD'],
    expertises: ['Deux auditeurs ISO 27001', 'Un délégué à la protection des données certifié'],
    deliverables: ['Plan d’assurance sécurité', 'Rapport de tests d’intrusion', 'Registre des traitements', 'Politique d’habilitation'],
    strengths: ['Une contre-vérification suit chaque test d’intrusion, sans frais'],
    cases: [['Mise en conformité d’un établissement de santé', 'Obligations NIS 2 et HDS.', 'Audit externe passé sans écart majeur.', 2025, false]],
    dossier: [
      [
        'Accès et identités',
        'Les utilisateurs s’authentifient avec l’annuaire de l’organisation, en connexion unique. Un second facteur est exigé pour les administrateurs et pour les accès distants.',
        'Les habilitations sont revues deux fois par an et retirées au départ d’un agent.',
      ],
      [
        'Chiffrement et journaux',
        'Les échanges utilisent TLS 1.3. Les données au repos sont chiffrées. Les journaux d’accès sont conservés douze mois et protégés contre la modification.',
      ],
      [
        'Données personnelles',
        'Une analyse d’impact est conduite avant tout traitement à risque. Le registre est tenu avec votre délégué à la protection des données.',
      ],
      [
        'Réponse aux incidents',
        'Un incident de sécurité est qualifié en une heure. Vous recevez un premier rapport sous vingt-quatre heures, dans le format attendu par l’autorité.',
      ],
    ],
    engagements: [
      ['Correction d’une vulnérabilité critique', '72 heures'],
      ['Qualification d’un incident de sécurité', '1 heure'],
      ['Tests d’intrusion', '1 par an au moins'],
    ],
  },
  {
    activity: 'amoa',
    state: 'publiee',
    name: 'Conduite du changement et formation',
    serviceTypes: ['forfait', 'hybride', 'regie'],
    sectors: ['Secteur public', 'Santé', 'Habitat social'],
    positioning:
      'Préparer, former et accompagner les utilisateurs d’un nouvel outil, du premier message au bilan six mois après l’ouverture. L’offre comprend le pilotage du projet et ses instances.',
    pitch: 'Usage mesuré après l’ouverture, et retour sur le terrain là où il reste faible.',
    structure: [
      ['Piloter', 'Instances, planning, risques.'],
      ['Former', 'Parcours par métier.'],
      ['Ancrer', 'Relais, mesure de l’usage.'],
    ],
    problems: ['L’ancien outil continue d’être utilisé en parallèle', 'Les équipes découvrent le projet le jour de l’ouverture'],
    needs: [
      'Plan de formation des utilisateurs et des administrateurs',
      'Supports de formation et guides utilisateurs',
      'Accompagnement au changement',
      'Comité de pilotage et comité de projet',
      'Rapport d’avancement mensuel',
      'Assistance renforcée au démarrage',
      'Déploiement par site pilote puis généralisation',
    ],
    method: [
      ['Diagnostic', 'Métiers touchés, freins, relais.'],
      ['Préparation', 'Messages, supports, calendrier.'],
      ['Formation', 'En salle, à distance, au poste.'],
      ['Suivi', 'Mesure de l’usage à un, trois et six mois.'],
    ],
    services: [
      ['Direction de projet', 'Planning, risques, instances, comptes rendus.'],
      ['Formation', 'Groupes de douze personnes, supports remis.'],
      ['Assistance au démarrage', 'Présence sur site pendant deux semaines.'],
    ],
    skills: ['Conduite du changement', 'Formation', 'Gestion de projet', 'Business analysis', 'Animation d’ateliers'],
    expertises: ['Organisme de formation certifié Qualiopi'],
    deliverables: ['Plan de conduite du changement', 'Plan de formation', 'Guides et tutoriels vidéo', 'Comptes rendus de comité', 'Bilan d’usage'],
    strengths: ['L’usage réel est mesuré et publié six mois après l’ouverture'],
    cases: [
      ['Nouveau portail d’une métropole', 'Onze cents agents, quatorze sites.', 'Neuf agents sur dix actifs au bout de trois mois.', 2025, false],
    ],
    dossier: [
      [
        'Gouvernance',
        'Un comité de pilotage par mois, un comité de projet par semaine. Chaque réunion donne lieu à un compte rendu sous deux jours ouvrés.',
        'Les risques sont tenus dans un registre partagé, avec un responsable et une échéance.',
      ],
      [
        'Formation',
        'Une session dure une demi-journée et réunit douze personnes au plus. Les supports restent votre propriété. Des classes virtuelles complètent la présence sur site.',
        'Les administrateurs suivent deux journées et reçoivent un environnement d’exercice.',
      ],
      ['Assistance au démarrage', 'Deux semaines de présence sur le site pilote, puis une ligne dédiée pendant un mois.'],
    ],
  },
  {
    activity: 'qualite',
    state: 'publiee',
    name: 'Recette et automatisation des tests',
    serviceTypes: ['forfait', 'regie', 'hybride'],
    sectors: [],
    positioning: 'Stratégie de test, recette fonctionnelle et automatisation, au sein du projet ou en équipe indépendante.',
    pitch: 'Recette signée sur preuves : chaque exigence est reliée à un test passé.',
    structure: [
      ['Préparer', 'Stratégie, cahier de tests.'],
      ['Exécuter', 'Campagnes, anomalies.'],
      ['Automatiser', 'Non-régression.'],
    ],
    problems: [
      'Des anomalies déjà corrigées reviennent',
      'La recette repose sur deux personnes',
      'Les performances ne sont vérifiées qu’en production',
    ],
    needs: [
      'Cahier de recette et scénarios de test',
      'Tests de performance et de montée en charge',
      'Tests de non-régression automatisés',
      'Vérification d’aptitude et de service régulier',
      'Suivi des anomalies jusqu’à leur correction',
      'Matrice de couverture des exigences',
    ],
    method: [
      ['Stratégie', 'Risques, périmètre, critères de sortie.'],
      ['Conception', 'Scénarios reliés aux exigences.'],
      ['Campagnes', 'Exécution, tri, contre-vérification.'],
      ['Bilan', 'Procès-verbal et couverture.'],
    ],
    services: [
      ['Recette fonctionnelle', 'Assistance à vos équipes ou prise en charge complète.'],
      ['Tests de charge', 'JMeter ou k6, sur un environnement représentatif.'],
      ['Automatisation', 'Playwright, Cypress ou Robot Framework.'],
    ],
    skills: ['Tests fonctionnels', 'ISTQB', 'JMeter', 'Playwright', 'Selenium', 'Gestion des anomalies'],
    expertises: ['Cinq testeurs certifiés ISTQB'],
    deliverables: ['Stratégie de test', 'Cahier de recette', 'Matrice de couverture', 'Procès-verbal de recette', 'Rapport de performance'],
    strengths: ['Chaque exigence du marché est reliée à au moins un test'],
    cases: [
      [
        'Recette d’un système de billettique',
        'Neuf cents scénarios, trois fournisseurs.',
        'Ouverture au public sans incident bloquant.',
        2024,
        false,
      ],
    ],
    dossier: [
      [
        'Vérification d’aptitude',
        'La recette se déroule en deux temps : vérification d’aptitude au bon fonctionnement, puis vérification de service régulier sur un mois. Le procès-verbal liste les réserves et leur date de levée.',
      ],
      [
        'Performance',
        'Les tirs reproduisent l’affluence attendue, puis le double. Le rapport donne les temps de réponse par écran et les points de saturation.',
      ],
    ],
  },
  {
    activity: 'exploitation',
    state: 'publiee',
    name: 'Centre de services et infogérance applicative',
    serviceTypes: ['mco', 'hybride'],
    sectors: [],
    positioning:
      'Support aux utilisateurs, exploitation et maintien en condition d’applications, avec des engagements mesurés et une réversibilité préparée dès la première année.',
    pitch: 'Point de contact unique, délais mesurés et réversibilité préparée dès la première année.',
    structure: [
      ['Prise en charge', 'Trois mois, avec le prestataire sortant.'],
      ['Service courant', 'Support, exploitation, évolutions.'],
      ['Réversibilité', 'Dossier de sortie tenu à jour.'],
    ],
    problems: [
      'Les incidents se répètent sans analyse de fond',
      'Le prestataire actuel part avec la connaissance',
      'Les délais de réponse ne sont pas mesurés',
    ],
    needs: [
      'Maintien en condition opérationnelle des applications',
      'Support utilisateur de niveaux 1, 2 et 3',
      'Astreinte en dehors des heures ouvrées',
      'Engagements de service assortis de pénalités',
      'Prise en charge auprès du prestataire sortant',
      'Réversibilité et transfert de compétences',
      'Rapport d’activité mensuel',
      'Gestion des incidents, des problèmes et des changements',
    ],
    method: [
      ['Prise en charge', 'Transfert de connaissances, observation, reprise progressive.'],
      ['Stabilisation', 'Résorption du stock, premiers indicateurs.'],
      ['Régime établi', 'Amélioration continue, comité mensuel.'],
      ['Réversibilité', 'Répétée une fois par an.'],
    ],
    services: [
      ['Centre de services', 'Téléphone, portail et courriel, de 8 h à 18 h ou en continu.'],
      ['Maintien en condition', 'Correctifs, surveillance, mises à jour.'],
      ['Évolutions', 'Catalogue d’unités d’œuvre.'],
      ['Astreinte', 'Nuits, week-ends et jours fériés.'],
    ],
    skills: ['ITIL', 'Support applicatif', 'Linux', 'Windows Server', 'Supervision', 'Ordonnancement', 'Gestion des incidents'],
    expertises: ['Processus alignés sur ITIL 4', 'Quatorze ingénieurs d’exploitation'],
    deliverables: [
      'Plan de prise en charge',
      'Plan de réversibilité',
      'Rapport mensuel d’activité',
      'Base de connaissances',
      'Catalogue de services',
    ],
    strengths: ['Les pénalités sont calculées par nous et déduites sans demande', 'Le dossier de réversibilité vous est remis chaque année'],
    cases: [
      [
        'Infogérance d’un opérateur de transport',
        'Soixante-deux applications, service continu.',
        'Engagements tenus trente mois de suite.',
        2025,
        false,
      ],
    ],
    dossier: [
      [
        'Niveaux de service',
        'La gravité est fixée avec l’utilisateur. Un incident bloquant est pris en compte en quinze minutes et résolu ou contourné en quatre heures.',
        'Les indicateurs sont calculés chaque mois et publiés sur un portail ouvert à vos équipes.',
      ],
      [
        'Prise en charge',
        'La transition dure trois mois : inventaire, transfert avec le prestataire sortant, double commande, puis reprise de la responsabilité.',
      ],
      [
        'Réversibilité',
        'Le plan de réversibilité est rédigé dans les six premiers mois. Il comprend la documentation, les données, les comptes et quinze jours d’accompagnement du repreneur.',
      ],
      ['Astreinte', 'Un ingénieur est joignable en dehors des heures ouvrées, tous les jours de l’année. Il est rappelé en trente minutes au plus.'],
    ],
    engagements: [
      ['Prise en compte d’un incident bloquant', '15 minutes'],
      ['Résolution d’un incident bloquant', '4 heures'],
      ['Disponibilité mensuelle', '99,8 %'],
      ['Appels décrochés en moins de 60 secondes', '90 %'],
    ],
  },
  {
    activity: 'exploitation',
    state: 'soumise',
    name: 'Administration de bases de données',
    serviceTypes: ['mco', 'regie'],
    sectors: [],
    positioning:
      'Administration, mise à niveau et optimisation de bases Oracle et PostgreSQL, à distance ou sur site, en service partagé ou avec des administrateurs dédiés.',
    pitch: 'Administrateurs disponibles, revue trimestrielle et restaurations de sauvegarde vérifiées.',
    structure: [
      ['Service partagé', 'Surveillance et interventions.'],
      ['Administrateur dédié', 'Présence dans vos équipes.'],
    ],
    problems: ['Une seule personne connaît les bases', 'Les versions ne sont plus supportées'],
    needs: [
      'Administration de bases Oracle et PostgreSQL',
      'Montée de version de base de données',
      'Haute disponibilité avec Data Guard',
      'Optimisation des performances des requêtes',
    ],
    method: [
      ['État des lieux', 'Versions, sauvegardes, points faibles.'],
      ['Mise à niveau', 'Correctifs et configuration.'],
      ['Suivi', 'Revue trimestrielle.'],
    ],
    services: [
      ['Administration', 'Surveillance, sauvegardes, correctifs.'],
      ['Migration', 'Montées de version, passage à PostgreSQL.'],
    ],
    skills: ['Oracle', 'PostgreSQL', 'Data Guard', 'RMAN', 'Tuning SQL'],
    expertises: ['Quatre administrateurs Oracle'],
    deliverables: ['Rapport d’état des bases', 'Procédures de restauration', 'Compte rendu trimestriel'],
    strengths: ['Une restauration complète est testée chaque trimestre'],
    cases: [['Parc de bases d’un distributeur', 'Quatre-vingt-dix instances.', 'Version supportée partout en neuf mois.', 2024, false]],
    dossier: [
      [
        'Sauvegarde et restauration',
        'Les sauvegardes sont contrôlées chaque jour. Une base tirée au sort est restaurée chaque trimestre sur un environnement séparé.',
      ],
    ],
  },
  {
    activity: 'amoa',
    state: 'brouillon',
    name: 'Assistance à la rédaction de cahiers des charges',
    serviceTypes: ['forfait', 'regie'],
    sectors: ['Secteur public'],
    positioning: 'Aider un acheteur public à formaliser son besoin.',
    pitch: '',
    structure: [],
    problems: ['Le besoin est exprimé différemment selon les services'],
    needs: [],
    method: [],
    services: [],
    skills: ['Business analysis'],
    expertises: [],
    deliverables: [],
    strengths: [],
    cases: [],
    dossier: [],
  },
];

/** Compose le PDF de référence d'une offre. */
export async function offerPdf(o: OfferSeed, firm: string, activity: string, fonts: Fonts): Promise<Uint8Array> {
  const d = new Pdf(fonts, { title: o.name, author: firm, subject: activity });
  d.addPage();
  d.rect(0, 0, A4.width, 250, { fill: INK });
  d.text(50, 58, firm, { size: 12, weight: 'medium', color: '#ffffff' });
  d.text(A4.width - 50, 58, activity, { size: 10, color: '#c9cbe0', align: 'right' });
  d.wrap(o.name, 440, 28, 'bold').forEach((l, i) => d.text(50, 124 + i * 34, l, { size: 28, weight: 'bold', color: '#ffffff' }));
  if (o.pitch) d.wrap(o.pitch, 420, 12).forEach((l, i) => d.text(50, 206 + i * 17, l, { size: 12, color: '#dfe1f2' }));
  const f = new Flow(d, 50, A4.width - 100, () => d.text(50, 44, `${o.name}, ${firm}`, { size: 8.6, color: SOFT }));
  f.y = 262;
  f.title('Ce que nous proposons', 1);
  f.prose(o.positioning);
  f.title('Vous nous sollicitez quand', 2);
  f.list(o.problems);
  f.title('Prestations', 2);
  for (const [t, x] of o.services) f.prose(`**${t}.** ${x}`, { after: 4 });
  f.title('Déroulement', 1);
  f.steps(o.method.map(([title, text]) => ({ title, text })));
  for (const [t, ...x] of o.dossier) {
    f.title(t, 2);
    for (const p of x) f.prose(p);
  }
  if (o.engagements) f.table({ t: 'table', title: 'Engagements', head: ['Engagement', 'Valeur'], rows: o.engagements, widths: [3, 1.4] });
  f.title('Ce que vous recevez', 2);
  f.list(o.deliverables);
  f.title('Compétences réunies', 2);
  f.prose([...o.skills, ...o.expertises].join(', '));
  if (o.cases.length) {
    f.title('Réalisations', 1);
    for (const [t, c, r, y] of o.cases) f.quote(`${c} ${r}`, `${t}, ${y}`);
  }
  if (o.strengths.length) {
    f.title('Ce qui nous distingue', 2);
    f.list(o.strengths);
  }
  d.text(50, A4.height - 58, 'Document commercial du cabinet de démonstration', { size: 8, color: INDIGO });
  foot(d, firm);
  return d.save();
}
