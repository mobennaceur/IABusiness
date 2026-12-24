/** Dossiers de consultation fictifs. Organisations, chiffres et noms inventés ; les dates suivent le jour de chargement. */
import { writeDocx, type Block } from '@engine/documents/docx-writer.ts';
import { writeWorkbook } from '@engine/xlsx.ts';
import { formatDay, type Day } from '@shared/dates.ts';

export interface DemoDoc {
  fileName: string;
  name: string;
  kind: string;
  blocks?: Block[];
  sheet?: { name: string; rows: (string | number)[][] };
}
/** Le fichier Word ou Excel tel que le client l'aurait envoyé. */
export const render = (d: DemoDoc, author: string): Promise<Uint8Array> =>
  d.blocks
    ? writeDocx(d.blocks, { title: d.name, author })
    : writeWorkbook([{ name: d.sheet!.name, widths: d.sheet!.rows[0]!.map(() => 24), rows: d.sheet!.rows }], { title: d.name, author });
const L = (d: Day) => formatDay(d, 'long');
const p = (text: string): Block => ({ t: 'p', text });
const h1 = (text: string): Block => ({ t: 'h1', text });
/** Chapitre ouvrant une nouvelle page : la pagination est alors connue et citée par les sources. */
const H1 = (text: string): Block[] => [{ t: 'break' }, h1(text)];
const h2 = (text: string): Block => ({ t: 'h2', text });
const li = (...items: string[]): Block[] => items.map((text) => ({ t: 'li', text }));

export function vauclair(d: { questions: Day; due: Day; defense: Day; start: Day; live: Day }): DemoDoc[] {
  return [
    {
      fileName: 'RTV-014_Cahier_des_charges.docx',
      name: 'Cahier des charges techniques',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Modernisation de la maintenance terrain' },
        { t: 'subtitle', text: 'Régie des Transports de Vauclair. Consultation RTV-2027-014. Cahier des charges techniques' },
        h1('Contexte et objectifs'),
        h2('La Régie'),
        p(
          'La Régie des Transports de Vauclair exploite 4 lignes de tramway et 61 lignes de bus. Son service Maintenance entretient 84 rames, 390 bus et 1 260 équipements de voie. 620 techniciens interviennent de jour comme de nuit, répartis sur 5 dépôts.',
        ),
        p(
          'Les interventions sont aujourd’hui préparées sur papier puis ressaisies le lendemain dans la GMAO Carl Source. Ce double traitement mobilise 11 équivalents temps plein et retarde de 26 heures en moyenne la mise à jour de l’état du parc.',
        ),
        h2('Objectifs du projet'),
        p(
          'Le projet vise à supprimer la ressaisie, à fiabiliser l’historique des équipements et à réduire de 20 % le temps d’immobilisation du matériel roulant dans les 18 mois qui suivent la mise en service.',
        ),
        ...li(
          'Donner au technicien, sur le terrain, toute l’information utile à son intervention.',
          'Mettre à disposition des responsables de dépôt une vision à jour de l’avancement.',
          'Exploiter les données de maintenance pour anticiper les défaillances.',
        ),
        ...H1('Exigences fonctionnelles'),
        h2('Application mobile des techniciens'),
        p('L’application mobile doit permettre au technicien de consulter ses interventions du jour, classées par priorité et par localisation.'),
        p(
          'L’application devra fonctionner sans connexion pendant une vacation complète de 8 heures, puis synchroniser les saisies au retour du réseau sans perte ni doublon.',
        ),
        p('Le technicien doit pouvoir joindre des photos et une note vocale au compte rendu d’intervention.'),
        p('L’application doit guider le technicien par des gammes de maintenance paramétrables, avec points de contrôle obligatoires et signature.'),
        p('La lecture des QR codes et des étiquettes NFC posées sur les équipements est exigée.'),
        p('Il serait apprécié que l’application propose une saisie par commande vocale en environnement bruyant.'),
        h2('Portail des responsables de dépôt'),
        p('Le portail web doit présenter un planning des interventions par équipe, modifiable par glisser-déposer.'),
        p('Les responsables de dépôt doivent être alertés en temps réel lorsqu’une intervention critique prend du retard.'),
        p('Le portail devra permettre l’export des comptes rendus au format PDF et tableur.'),
        h2('Tableaux de bord et analyse prédictive'),
        p('Le prestataire devra fournir des tableaux de bord sur la disponibilité du parc, le respect des gammes et le coût des interventions.'),
        p(
          'Un premier modèle de prédiction des pannes sur les portes de tramway doit être livré, entraîné sur les 6 dernières années d’historique de la GMAO.',
        ),
        ...H1('Exigences techniques'),
        h2('Intégration au système d’information'),
        p(
          'La solution doit échanger avec la GMAO Carl Source, le système d’information géographique ArcGIS et l’ERP SAP S/4HANA pour les pièces détachées.',
        ),
        p('Les échanges devront passer par la plateforme d’API de la Régie. Aucun accès direct aux bases de données ne sera accepté.'),
        p('La reprise de 6 années d’historique d’interventions, soit environ 2,4 millions de comptes rendus, est à la charge du prestataire.'),
        h2('Hébergement et architecture'),
        p(
          'La solution sera hébergée dans un cloud public dont les centres de données sont situés dans l’Union européenne. L’hébergeur doit être certifié ISO 27001.',
        ),
        p('L’architecture doit reposer sur des conteneurs orchestrés par Kubernetes et être décrite en infrastructure as code.'),
        p('Quatre environnements sont attendus : développement, recette, préproduction et production.'),
        p(
          'Le plan de reprise d’activité doit garantir un délai de rétablissement (RTO) de 4 heures et une perte de données maximale (RPO) de 15 minutes.',
        ),
        h2('Sécurité'),
        p(
          'L’authentification doit s’appuyer sur l’annuaire Entra ID de la Régie, avec authentification multifacteur pour tout accès hors réseau interne.',
        ),
        p('Les données stockées sur les terminaux mobiles doivent être chiffrées et effaçables à distance.'),
        p('Un test d’intrusion par un organisme indépendant est obligatoire avant la mise en production.'),
        p('Le traitement des données personnelles des agents doit respecter le RGPD. Une analyse d’impact est à réaliser par le prestataire.'),
        ...H1('Service attendu après mise en production'),
        p('Le taux de disponibilité mensuel de la solution doit être d’au moins 99,5 %, hors maintenance planifiée.'),
        p('Le support doit être assuré de 6h à 22h, 7 jours sur 7. Une incident bloquant doit être pris en charge en moins de 30 minutes.'),
        p('Le prestataire assurera la garantie de la solution pendant 12 mois à compter de la vérification de service régulier.'),
        p('Les anomalies mineures seront corrigées dans les meilleurs délais.'),
        h1('Déroulement du projet'),
        p(
          `Le projet démarre le ${L(d.start)}. Un pilote est attendu dans un dépôt au bout de 5 mois. La mise en service générale doit intervenir au plus tard le ${L(d.live)}.`,
        ),
        p(
          'L’accompagnement au changement des 620 techniciens fait partie de la prestation : formation, supports, présence sur site pendant les deux premières semaines dans chaque dépôt.',
        ),
        h2('Livrables attendus'),
        ...li(
          'Plan d’assurance qualité et plan d’assurance sécurité.',
          'Dossier d’architecture technique.',
          'Dossier de spécifications fonctionnelles détaillées.',
          'Cahier de recette et procès-verbaux de tests.',
          'Dossier d’exploitation et plan de réversibilité.',
          'Supports de formation.',
        ),
        h2('Équipe attendue'),
        p(
          'Le candidat présentera les CV d’un directeur de projet justifiant d’au moins 10 ans d’expérience, d’un architecte cloud certifié et d’un référent sécurité.',
        ),
      ],
    },
    {
      fileName: 'RTV-014_Reglement_de_consultation.docx',
      name: 'Règlement de consultation',
      kind: 'consultation',
      blocks: [
        { t: 'title', text: 'Règlement de la consultation' },
        { t: 'subtitle', text: 'Consultation RTV-2027-014' },
        h1('Objet et calendrier'),
        p(
          'La consultation porte sur la conception, la réalisation, le déploiement et la garantie d’une solution de maintenance terrain. Elle donne lieu à un marché forfaitaire en un seul lot.',
        ),
        p(`Les questions sont à adresser par la plateforme de dématérialisation au plus tard le ${L(d.questions)} à 17h00.`),
        p(`Date limite de remise des offres : ${L(d.due)} à 12h00. Toute offre reçue après cette date sera déclarée irrecevable.`),
        p(`Les candidats retenus seront auditionnés le ${L(d.defense)}. L’audition dure 1h30.`),
        h1('Présentation de l’offre'),
        p('Le mémoire technique ne doit pas dépasser 60 pages, annexes non comprises. Il est rédigé en français.'),
        p('L’absence du cadre de réponse technique complété entraîne l’élimination de l’offre.'),
        p('Le candidat doit fournir au moins trois références de projets comparables réalisés depuis moins de 5 ans, dont une dans le transport.'),
        p('La réponse comporte obligatoirement la décomposition du prix global et forfaitaire (DPGF) selon le modèle joint.'),
        ...H1('Critères de jugement'),
        {
          t: 'table',
          head: ['Critère', 'Pondération', 'Sous-critères'],
          widths: [3, 1, 5],
          rows: [
            [
              'Valeur technique',
              '50 %',
              'Compréhension du besoin (10), architecture et intégration (15), fonctionnement hors connexion (10), sécurité (15)',
            ],
            ['Méthode et organisation', '20 %', 'Équipe proposée, planning, accompagnement au changement'],
            ['Prix', '25 %', 'Montant de la DPGF'],
            ['Performance environnementale', '5 %', 'Sobriété de la solution et de l’hébergement'],
          ],
        },
        p('Une offre dont la note technique est inférieure à 25 sur 50 est éliminée.'),
      ],
    },
    {
      fileName: 'RTV-014_Annexe_3_Niveaux_de_service.docx',
      name: 'Annexe 3, niveaux de service',
      kind: 'sla',
      blocks: [
        { t: 'title', text: 'Annexe 3. Niveaux de service' },
        { t: 'subtitle', text: 'Consultation RTV-2027-014' },
        h1('Indicateurs et pénalités'),
        {
          t: 'table',
          head: ['Indicateur', 'Engagement', 'Pénalité'],
          widths: [4, 3, 3],
          rows: [
            ['Disponibilité mensuelle', '99,9 %', '1 % du montant mensuel par tranche de 0,1 point'],
            ['Prise en charge d’un incident bloquant', '30 minutes', '200 € par heure de retard'],
            ['Rétablissement d’un incident bloquant', '4 heures', '500 € par heure de retard'],
            ['Rétablissement d’un incident majeur', '8 heures ouvrées', '150 € par heure de retard'],
            ['Perte de données maximale (RPO)', '15 minutes', 'Sans objet'],
          ],
        },
        p('Les pénalités sont plafonnées à 10 % du montant annuel des prestations de service.'),
        p('Le délai de rétablissement (RTO) en cas de sinistre majeur du site d’hébergement est fixé à 8 heures.'),
        ...H1('Comitologie'),
        p(
          'Le prestataire organise un comité de pilotage mensuel et un comité opérationnel hebdomadaire. Il remet un rapport d’activité cinq jours ouvrés avant chaque comité de pilotage.',
        ),
      ],
    },
  ];
}

export function brevanne(d: { questions: Day; due: Day; defense: Day; start: Day }): DemoDoc[] {
  return [
    {
      fileName: 'AGB_MCO_Cahier_des_charges.docx',
      name: 'Cahier des charges MCO',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Maintien en condition opérationnelle du système d’information' },
        { t: 'subtitle', text: 'Coopérative Agri-Brévanne. Consultation AGB-MCO-27' },
        h1('Contexte'),
        p(
          'La Coopérative Agri-Brévanne regroupe 2 100 adhérents et emploie 1 450 salariés sur 9 sites de collecte et de transformation. Son système d’information est exploité depuis 2019 par un prestataire dont le contrat prend fin dans huit mois.',
        ),
        p('La direction informatique compte 14 personnes. Elle conserve la maîtrise d’ouvrage, l’architecture et la gestion des fournisseurs.'),
        h1('Périmètre'),
        h2('Applications et infrastructures'),
        p(
          'Le périmètre comprend 38 applications, dont 7 critiques pour la collecte et la paie des adhérents. Les applications critiques sont l’ERP Oracle E-Business Suite, la supervision des silos, la traçabilité des lots, la pesée, la paie, le portail adhérents et l’échange de données informatisé.',
        ),
        p(
          'L’infrastructure comprend 142 serveurs virtuels sous VMware vSphere, 11 bases de données Oracle, 9 bases SQL Server et un réseau de 9 sites.',
        ),
        p('Trois environnements sont maintenus pour les applications critiques : production, recette et développement.'),
        p(
          'Le volume constaté sur les douze derniers mois est de 410 incidents par mois. Le volume des demandes de service n’est pas suivi par l’outil actuel.',
        ),
        h2('Services attendus'),
        ...li(
          'Le prestataire doit assurer la supervision des infrastructures et des applications critiques 24 heures sur 24.',
          'Le prestataire doit traiter les incidents de niveaux 2 et 3. Le niveau 1 reste assuré par le centre de services interne.',
          'Le prestataire doit réaliser les sauvegardes et tester leur restauration chaque trimestre.',
          'Le prestataire doit appliquer les correctifs de sécurité dans un délai de 15 jours après leur publication, 72 heures pour une vulnérabilité critique.',
          'Le prestataire doit administrer les bases de données Oracle et SQL Server.',
          'Le prestataire doit traiter les demandes de changement selon le processus de la coopérative.',
        ),
        ...H1('Niveaux de service'),
        p(
          'La plage de service est de 7h à 20h du lundi au samedi. Une astreinte est exigée en dehors de cette plage pour les 7 applications critiques. Pendant la campagne de collecte, du 15 juin au 30 août, la plage est étendue à 24 heures sur 24, 7 jours sur 7.',
        ),
        {
          t: 'table',
          head: ['Priorité', 'Prise en compte', 'Rétablissement', 'Taux de respect'],
          rows: [
            ['P1, application critique arrêtée', '15 minutes', '4 heures', '95 %'],
            ['P2, fonction majeure dégradée', '30 minutes', '8 heures', '95 %'],
            ['P3, gêne localisée', '4 heures ouvrées', '3 jours ouvrés', '90 %'],
          ],
        },
        p('La disponibilité mensuelle des applications critiques doit être de 99,7 %.'),
        p('Les pénalités sont plafonnées à 12 % de la redevance mensuelle.'),
        ...H1('Prise en charge et réversibilité'),
        p(
          'La période de prise en charge dure trois mois au plus. Elle se déroule en présence du prestataire sortant. La documentation d’exploitation existante est incomplète.',
        ),
        p('Le prestataire doit remettre un plan de réversibilité dans les six mois qui suivent le démarrage du service.'),
        h1('Gouvernance'),
        p('Le prestataire désigne un responsable de service unique, présent sur le site de Brévanne deux jours par semaine.'),
        p(
          'Un comité de pilotage trimestriel et un comité opérationnel mensuel sont exigés. Les indicateurs sont restitués dans l’outil ServiceNow de la coopérative.',
        ),
      ],
    },
    {
      fileName: 'AGB_MCO_Reglement.docx',
      name: 'Règlement de consultation',
      kind: 'consultation',
      blocks: [
        { t: 'title', text: 'Règlement de la consultation' },
        { t: 'subtitle', text: 'Consultation AGB-MCO-27' },
        h1('Calendrier'),
        p(
          `Les questions sont reçues jusqu’au ${L(d.questions)}. Les offres sont à remettre au plus tard le ${L(d.due)} à 16h00 par courriel sécurisé.`,
        ),
        p(`Les soutenances se tiendront le ${L(d.defense)} au siège de la coopérative. Le service démarre le ${L(d.start)}.`),
        p('Le contrat est conclu pour 36 mois, renouvelable une fois 12 mois.'),
        ...H1('Jugement des offres'),
        p(
          'Les offres sont classées selon les critères suivants : qualité du dispositif de service 40 %, prix 35 %, plan de prise en charge 15 %, engagement social et environnemental 10 %.',
        ),
        p('Le prestataire doit être certifié ISO 20000 ou équivalent, sous peine de rejet de l’offre.'),
        p('Le candidat doit chiffrer séparément la prise en charge, la redevance récurrente et les unités d’œuvre à la demande.'),
      ],
    },
    {
      fileName: 'AGB_MCO_Inventaire.xlsx',
      name: 'Inventaire technique',
      kind: 'annexe',
      sheet: {
        name: 'Applications critiques',
        rows: [
          ['Application', 'Technologie', 'Criticité', 'Environnements', 'Utilisateurs', 'Incidents par mois'],
          ['ERP', 'Oracle E-Business Suite 12.2', 'Critique', 3, 640, 96],
          ['Supervision des silos', '.NET, SQL Server', 'Critique', 3, 85, 41],
          ['Traçabilité des lots', 'Java, Oracle', 'Critique', 3, 310, 58],
          ['Pesée', '.NET, SQL Server', 'Critique', 2, 140, 37],
          ['Paie', 'Progiciel, SQL Server', 'Critique', 3, 22, 12],
          ['Portail adhérents', 'PHP, MySQL', 'Critique', 3, 2100, 44],
          ['Échange de données informatisé', 'Progiciel', 'Critique', 2, 15, 19],
        ],
      },
    },
  ];
}

export function solenne(d: { due: Day; start: Day }): DemoDoc[] {
  return [
    {
      fileName: 'SOL_Missions_plateforme_cloud.docx',
      name: 'Expression de besoin, plateforme cloud',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Renfort de l’équipe plateforme cloud' },
        { t: 'subtitle', text: 'Banque Solenne. Demande SOL-AT-118' },
        h1('Contexte'),
        p(
          'La Banque Solenne migre ses applications de distribution vers une plateforme Kubernetes managée sur AWS. L’équipe plateforme compte 9 personnes. Elle doit accueillir 40 applications d’ici douze mois.',
        ),
        h1('Mission 1. Architecte cloud AWS'),
        p('L’architecte définit les modèles d’architecture, accompagne les équipes applicatives et tient le référentiel de décisions techniques.'),
        ...li(
          'Compétences obligatoires : AWS, Kubernetes, Terraform, architecture réseau.',
          'Compétences appréciées : FinOps, sécurité cloud.',
          'Une expérience du secteur bancaire est exigée.',
          'Expérience minimale : 10 ans.',
          'Certification attendue : AWS Solutions Architect Professional.',
          'Anglais courant.',
          `Démarrage le ${L(d.start)} pour 12 mois.`,
          'Lieu : Lyon, trois jours sur site par semaine.',
          'TJM maximum : 900 € HT.',
        ),
        ...H1('Mission 2. Ingénieurs DevOps'),
        p('Deux ingénieurs industrialisent les chaînes de déploiement et automatisent l’exploitation de la plateforme.'),
        ...li(
          'Nombre de profils : 2.',
          'Compétences obligatoires : Kubernetes, GitLab CI, Terraform, Python.',
          'Compétences appréciées : Prometheus, Grafana, ArgoCD.',
          'Expérience minimale : 5 ans.',
          `Démarrage le ${L(d.start)} pour 12 mois.`,
          'Lieu : Lyon, deux jours sur site par semaine.',
          'TJM maximum : 650 € HT.',
        ),
        h1('Modalités'),
        p(`Les candidatures sont à transmettre avant le ${L(d.due)} à 18h00. Deux profils au plus peuvent être présentés par mission et par poste.`),
        p(
          'Les intervenants doivent signer la charte de confidentialité de la banque avant leur arrivée. Toute candidature sans disponibilité confirmée sera écartée.',
        ),
      ],
    },
  ];
}

export function concordance(d: { questions: Day; due: Day }): DemoDoc[] {
  return [
    {
      fileName: 'MCO_RFI_Plateforme_de_donnees.docx',
      name: 'Demande d’information, plateforme de données',
      kind: 'consultation',
      blocks: [
        { t: 'title', text: 'Demande d’information. Plateforme de données de santé' },
        { t: 'subtitle', text: 'Mutuelle Concordance. RFI-DATA-09' },
        h1('Contexte'),
        p(
          'La Mutuelle Concordance protège 780 000 personnes. Ses données de prestations sont réparties entre un infocentre Oracle de 2011, 14 bases métier et des fichiers échangés avec les établissements de santé.',
        ),
        p('La mutuelle souhaite connaître les approches du marché avant d’engager un appel d’offres au second semestre.'),
        ...H1('Attentes'),
        p('La future plateforme doit être hébergée chez un hébergeur certifié HDS, les données de santé ne pouvant quitter le territoire français.'),
        p('Elle doit remplacer l’infocentre Oracle et alimenter les 60 rapports réglementaires existants.'),
        p('Les données doivent être disponibles pour les analystes au plus tard à 7h00 chaque matin.'),
        p('La plateforme devra permettre de détecter les fraudes aux prestations avec un délai adapté.'),
        p('La mutuelle apprécierait une démarche progressive par domaine de données.'),
        h1('Réponse attendue'),
        ...li(
          'Présentation de deux références dans la santé ou l’assurance.',
          'Architecture envisagée et principes de gouvernance des données.',
          'Ordres de grandeur de délai et de charge, sans engagement.',
          'Risques identifiés et prérequis côté mutuelle.',
        ),
        p(
          `Les réponses, limitées à 25 pages, sont attendues pour le ${L(d.due)} à 12h00. Les questions peuvent être posées jusqu’au ${L(d.questions)}.`,
        ),
      ],
    },
  ];
}

export function meridia(d: { questions: Day; due: Day; start: Day; live: Day }): DemoDoc[] {
  return [
    {
      fileName: 'HM_Extranet_locataires_CCTP.docx',
      name: 'Cahier des charges, extranet locataires',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Refonte de l’extranet locataires' },
        { t: 'subtitle', text: 'Habitat Meridia. Consultation HM-EXT-27' },
        h1('Contexte'),
        p(
          'Habitat Meridia gère 18 400 logements répartis dans 7 agences et loge 41 000 personnes. Son extranet date de 2014. 22 % des locataires l’utilisent et le centre de relation reçoit 5 200 appels par mois, dont la moitié porte sur une facture ou une panne déjà signalée.',
        ),
        p(
          'Le projet vise à porter à 55 % la part des locataires connectés dans l’année qui suit l’ouverture et à réduire de 30 % le nombre d’appels.',
        ),
        ...H1('Exigences fonctionnelles'),
        p('Le portail doit permettre au locataire de consulter ses avis d’échéance et de payer en ligne par carte ou prélèvement.'),
        p('Le locataire doit pouvoir déclarer une panne, joindre des photos et suivre l’intervention jusqu’à sa clôture.'),
        p('Le portail doit permettre le dépôt de l’attestation d’assurance et relancer automatiquement les locataires dont l’attestation expire.'),
        p('Le portail devra permettre l’export des quittances au format PDF.'),
        p('Les agences doivent disposer d’un espace d’administration pour publier une information par résidence.'),
        p('Une version en langue simplifiée des principaux écrans serait appréciée.'),
        h1('Exigences techniques'),
        p(
          'La solution doit échanger avec le CRM Salesforce pour les demandes et avec SAP S/4HANA pour les comptes locataires. Un environnement de test des deux systèmes est disponible.',
        ),
        p(
          'La solution sera hébergée dans un cloud public dont les centres de données sont situés dans l’Union européenne. Trois environnements sont attendus : recette, préproduction et production.',
        ),
        p('Le portail doit respecter le référentiel général d’amélioration de l’accessibilité (RGAA) au niveau AA.'),
        p('Le traitement des données personnelles des locataires doit respecter le RGPD. Une analyse d’impact est à réaliser par le prestataire.'),
        p('L’authentification des locataires doit s’appuyer sur un mot de passe et un code à usage unique envoyé par SMS ou courriel.'),
        ...H1('Service et déroulement'),
        p(
          'Le taux de disponibilité mensuel de la solution doit être d’au moins 99,5 %. Un incident bloquant doit être pris en charge en moins d’une heure et rétabli en moins de 8 heures.',
        ),
        p('Le prestataire assurera la garantie de la solution pendant 6 mois.'),
        p(`Le projet démarre le ${L(d.start)}. L’ouverture du portail doit intervenir au plus tard le ${L(d.live)}.`),
        p('La formation des 85 agents des agences fait partie de la prestation.'),
        h2('Livrables attendus'),
        ...li('Dossier d’architecture technique.', 'Dossier de spécifications fonctionnelles.', 'Cahier de recette.', 'Supports de formation.'),
        h1('Modalités de la consultation'),
        p(`Les questions sont reçues jusqu’au ${L(d.questions)}. Les offres sont à remettre au plus tard le ${L(d.due)} à 12h00.`),
        p('Les offres sont classées selon les critères suivants : valeur technique 55 %, prix 35 %, performance sociale et environnementale 10 %.'),
      ],
    },
  ];
}

export function saone(d: { questions: Day; due: Day; start: Day; live: Day }): DemoDoc[] {
  return [
    {
      fileName: 'ESV_Supervision_bornes_CCTP.docx',
      name: 'Cahier des charges, supervision des bornes de recharge',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Supervision des bornes de recharge' },
        { t: 'subtitle', text: 'Énergies de Saône-Vive. Consultation ESV-IRVE-06' },
        h1('Contexte'),
        p(
          'Le syndicat Énergies de Saône-Vive regroupe 312 communes et exploite 640 bornes de recharge. Les pannes sont signalées par les usagers : une borne reste indisponible 41 heures en moyenne avant l’intervention.',
        ),
        p('Le projet vise à détecter une panne en moins de 10 minutes et à ramener la durée moyenne d’indisponibilité sous 12 heures.'),
        ...H1('Exigences'),
        p('La plateforme doit collecter l’état des 640 bornes toutes les 5 minutes, quel que soit le constructeur.'),
        p('Les exploitants doivent être alertés en temps réel lorsqu’une borne tombe en panne.'),
        p('Le portail doit présenter à chaque commune le taux de disponibilité et la consommation de ses bornes.'),
        p('Le portail devra permettre l’export des données de consommation au format tableur.'),
        p('Les données de disponibilité doivent être publiées en données ouvertes, sans donnée personnelle.'),
        p('Le prestataire devra fournir des tableaux de bord sur la disponibilité, la consommation et les recettes.'),
        p('La solution doit échanger avec l’outil ServiceNow du syndicat pour la création et le suivi des interventions.'),
        p('Les échanges devront passer par la plateforme d’API du syndicat. Aucun accès direct aux bases de données ne sera accepté.'),
        p(
          'La solution sera hébergée dans un cloud public dont les centres de données sont situés dans l’Union européenne. L’hébergeur doit être certifié ISO 27001.',
        ),
        p('Trois environnements sont attendus : recette, préproduction et production.'),
        p('Un test d’intrusion par un organisme indépendant est obligatoire avant la mise en production.'),
        p('Le traitement des données personnelles des usagers doit respecter le RGPD.'),
        ...H1('Service'),
        p(
          'Le taux de disponibilité mensuel de la solution doit être d’au moins 99,7 %. Un incident bloquant doit être rétabli en moins de 4 heures.',
        ),
        p('Les pénalités sont plafonnées à 10 % du montant annuel des prestations de service.'),
        p('Le prestataire organise un comité de pilotage mensuel et désigne un interlocuteur unique.'),
        p(`Le projet démarre le ${L(d.start)}. La mise en service doit intervenir au plus tard le ${L(d.live)}.`),
        h1('Modalités de la consultation'),
        p(`Les questions sont reçues jusqu’au ${L(d.questions)}. Les offres sont à remettre au plus tard le ${L(d.due)} à 17h00.`),
        p('Le candidat doit fournir au moins deux références de supervision d’équipements connectés.'),
        p('Les offres sont classées selon les critères suivants : valeur technique 60 %, prix 40 %.'),
      ],
    },
  ];
}

export function portelune(d: { questions: Day; due: Day; start: Day }): DemoDoc[] {
  return [
    {
      fileName: 'PTL_Migration_SI_industriel.docx',
      name: 'Cahier des charges, migration du système industriel',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Migration du système d’information industriel' },
        { t: 'subtitle', text: 'Ateliers Portelune. Consultation PTL-SI-11' },
        h1('Contexte'),
        p(
          'Les Ateliers Portelune produisent des pièces de structure sur 3 sites et emploient 870 salariés. Le système de pilotage de la production fonctionne sur 46 serveurs installés en 2013, dont le support constructeur a pris fin.',
        ),
        ...H1('Exigences'),
        p('Le prestataire doit migrer les 46 serveurs vers une plateforme de virtualisation Proxmox installée dans les locaux du client.'),
        p('Aucun arrêt de production supérieur à 2 heures n’est accepté pendant la bascule.'),
        p(
          'Le plan de reprise d’activité doit garantir un délai de rétablissement (RTO) de 2 heures et une perte de données maximale (RPO) de 5 minutes.',
        ),
        p('Les bases de données Oracle doivent être montées en version avant la bascule.'),
        p('Les flux entre l’atelier et la gestion de production doivent être cloisonnés.'),
        p('La documentation d’exploitation est à reconstituer : l’existante est obsolète.'),
        p('Le prestataire doit être certifié ISO 27001, sous peine de rejet de l’offre.'),
        h1('Modalités'),
        p(
          `Les questions sont reçues jusqu’au ${L(d.questions)}. Les offres sont à remettre au plus tard le ${L(d.due)} à 12h00. La prestation démarre le ${L(d.start)}.`,
        ),
        p('Les offres sont classées selon les critères suivants : méthode de migration 50 %, prix 30 %, équipe 20 %.'),
      ],
    },
  ];
}

/** Consultations arrivées mais pas encore ouvertes : elles remplissent la page des réceptions, connecteurs éteints. */
export interface Arrival {
  client: string;
  title: string;
  sender: string;
  summary: string;
  amount?: number;
  in: number;
  due: number;
  docs: (d: { questions: Day; due: Day; start: Day }) => DemoDoc[];
}
export const ARRIVALS: Arrival[] = [
  {
    client: 'Ville de Tournelles',
    title: 'Support aux agents et gestion des postes de travail',
    sender: 'marches@tournelles.exemple',
    summary:
      'Marché de services de 36 mois pour 1 150 agents répartis sur 62 sites. Le dossier compte un cahier des charges et un règlement de consultation.',
    in: 2,
    due: 31,
    docs: (d) => [
      {
        fileName: 'VT-2027-03_Cahier_des_charges.docx',
        name: 'Cahier des charges',
        kind: 'cahier_charges',
        blocks: [
          { t: 'title', text: 'Support aux agents et gestion des postes de travail' },
          { t: 'subtitle', text: 'Ville de Tournelles. Consultation VT-2027-03. Cahier des charges' },
          h1('Contexte'),
          p(
            'La Ville de Tournelles emploie 1 150 agents sur 62 sites : mairie, écoles, médiathèques, centres techniques. Son parc compte 1 300 postes Windows, 240 tablettes et 180 imprimantes.',
          ),
          p(
            'Le support est assuré par une équipe interne de 5 personnes, qui traite 1 100 demandes par mois. Le délai moyen de résolution atteint 3,4 jours ouvrés.',
          ),
          ...H1('Prestations attendues'),
          h2('Centre de services'),
          p('Le titulaire doit assurer un centre de services joignable par téléphone, courriel et portail, du lundi au vendredi de 7h30 à 18h30.'),
          p('Le centre de services devra résoudre au premier contact au moins 60 % des demandes.'),
          p('Les demandes doivent être tracées dans l’outil GLPI de la Ville, dont la reprise de l’historique est exclue.'),
          h2('Gestion des postes'),
          p('Le titulaire doit préparer, installer et remplacer 320 postes par an avec Microsoft Intune et Autopilot.'),
          p('Les correctifs de sécurité critiques doivent être déployés sur 95 % du parc dans les 7 jours qui suivent leur publication.'),
          p('Un technicien de proximité doit être présent sur site chaque jour ouvré.'),
          h2('Niveaux de service'),
          {
            t: 'table',
            head: ['Priorité', 'Prise en compte', 'Résolution', 'Taux de respect'],
            rows: [
              ['P1, service public arrêté', '15 minutes', '4 heures', '95 %'],
              ['P2, agent bloqué', '30 minutes', '1 jour ouvré', '92 %'],
              ['P3, gêne', '4 heures ouvrées', '3 jours ouvrés', '90 %'],
            ],
          },
          p('Le non-respect d’un engagement mensuel entraîne une pénalité de 3 % de la facture du mois, plafonnée à 12 % par an.'),
          h2('Sécurité'),
          p(
            'Les intervenants signent une charte de confidentialité. L’accès aux comptes administrateur doit passer par une authentification à deux facteurs.',
          ),
          h1('Transition'),
          p(`La prise en charge débute le ${L(d.start)}, après une période de transition de 8 semaines incluse dans l’offre.`),
        ],
      },
      {
        fileName: 'VT-2027-03_Reglement.docx',
        name: 'Règlement de la consultation',
        kind: 'reglement',
        blocks: [
          { t: 'title', text: 'Règlement de la consultation' },
          { t: 'subtitle', text: 'Ville de Tournelles. VT-2027-03' },
          h1('Dates'),
          p(`Les questions sont acceptées jusqu’au ${L(d.questions)} à 12h00.`),
          p(
            `Les offres sont remises au plus tard le ${L(d.due)} à 12h00 sur la plateforme de dématérialisation. Toute offre reçue après cette date sera éliminée.`,
          ),
          h1('Jugement des offres'),
          {
            t: 'table',
            head: ['Critère', 'Pondération'],
            widths: [4, 1],
            rows: [
              ['Valeur technique', '50 %'],
              ['Prix', '40 %'],
              ['Insertion et développement durable', '10 %'],
            ],
          },
          h1('Contenu de l’offre'),
          ...li(
            'Mémoire technique de 40 pages au plus.',
            'Bordereau de prix complété.',
            'Trois références de support pour des collectivités ou des organisations multisites.',
            'Plan de transition détaillé.',
          ),
        ],
      },
    ],
  },
  {
    client: 'Hôpitaux du Val d’Ambre',
    title: 'Audit de sécurité des applications de soins',
    sender: 'p.lemoine@val-ambre.exemple',
    summary: 'Audit de 12 applications, dont le dossier patient, avant la visite de certification. Budget indiqué par l’établissement.',
    amount: 145_000,
    in: 1,
    due: 19,
    docs: (d) => [
      {
        fileName: 'Audit_securite_consultation.docx',
        name: 'Dossier de consultation',
        kind: 'consultation',
        blocks: [
          { t: 'title', text: 'Audit de sécurité des applications de soins' },
          { t: 'subtitle', text: 'Hôpitaux du Val d’Ambre. Dossier de consultation SEC-27-02' },
          h1('Objet'),
          p(
            'Le groupement prépare la visite de certification de l’automne. Il demande un audit de sécurité de 12 applications de soins, dont le dossier patient et la prescription.',
          ),
          ...H1('Prestations'),
          p(
            'Le prestataire doit réaliser des tests d’intrusion externes et internes sur les 12 applications, avec un scénario de compte soignant compromis.',
          ),
          p('Il doit mener une revue de configuration des annuaires Active Directory et des accès à distance.'),
          p('Chaque vulnérabilité doit être notée selon CVSS et accompagnée d’une correction chiffrée en jours.'),
          p('Les auditeurs doivent être certifiés OSCP ou équivalent. La qualification PASSI est exigée pour les tests d’intrusion.'),
          p('Aucune donnée de santé ne peut sortir du réseau du groupement. Les tests sur la production ont lieu entre 20h00 et 5h00.'),
          h1('Livrables'),
          ...li(
            'Note de cadrage et accord de test signé.',
            'Rapport technique par application.',
            'Synthèse pour la direction, en 10 pages.',
            'Restitution devant le comité de sécurité.',
          ),
          h1('Calendrier et budget'),
          p(`Les offres sont attendues le ${L(d.due)} à 17h00. L’audit commence le ${L(d.start)} et dure 9 semaines au plus.`),
          p('Le budget prévu est de 145 000 € hors taxes.'),
        ],
      },
    ],
  },
  {
    client: 'Assurances Norvel',
    title: 'Renfort de deux administrateurs de bases de données',
    sender: 'achats-si@norvel.exemple',
    summary: 'Demande de profils pour 9 mois, à Niort, avec trois jours de présence par semaine.',
    in: 0,
    due: 10,
    docs: (d) => [
      {
        fileName: 'NOR-DBA-27.docx',
        name: 'Demande de prestation',
        kind: 'consultation',
        blocks: [
          { t: 'title', text: 'Renfort de deux administrateurs de bases de données' },
          { t: 'subtitle', text: 'Assurances Norvel. Demande de prestation NOR-DBA-27' },
          h1('Contexte'),
          p(
            'L’équipe Bases de données d’Assurances Norvel gère 210 instances Oracle et 85 instances PostgreSQL. Deux départs l’affaiblissent avant la migration vers Oracle 19c.',
          ),
          h1('Profils recherchés'),
          p('Deux administrateurs de bases de données seniors, avec au moins 8 ans d’expérience sur Oracle Database, dont RMAN et Data Guard.'),
          p('La maîtrise de PostgreSQL et d’Ansible est appréciée. Une expérience dans l’assurance est un plus.'),
          h1('Conditions'),
          ...li(
            'Mission de 9 mois à Niort, trois jours sur site par semaine.',
            `Démarrage le ${L(d.start)}.`,
            'Astreinte une semaine sur quatre.',
            'TJM plafonné à 680 € hors taxes.',
          ),
          p(`Les propositions, avec dossier de compétences et disponibilité confirmée, sont attendues le ${L(d.due)} à 18h00.`),
        ],
      },
    ],
  },
];
