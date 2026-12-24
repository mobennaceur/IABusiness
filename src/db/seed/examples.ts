/** Dossiers d'essai du mode démonstration : trois consultations fictives que l'équipe n'a pas encore traitées. Les dates suivent le jour où l'on ouvre le dossier. */
import type { Block } from '@engine/documents/docx-writer.ts';
import { addDays, formatDay, nextBusinessDay, type Day } from '@shared/dates.ts';
import type { DemoDoc } from './consultations.ts';

export interface Example {
  key: string;
  title: string;
  detail: string;
  docs(now: Day): DemoDoc[];
}
const L = (d: Day) => formatDay(d, 'long');
const p = (text: string): Block => ({ t: 'p', text });
const h1 = (text: string): Block => ({ t: 'h1', text });
const H1 = (text: string): Block[] => [{ t: 'break' }, h1(text)];
const h2 = (text: string): Block => ({ t: 'h2', text });
const li = (...items: string[]): Block[] => items.map((text) => ({ t: 'li', text }));
const at = (now: Day, days: number) => nextBusinessDay(addDays(now, days));

function escales(now: Day): DemoDoc[] {
  return [
    {
      fileName: 'PL-2027-03 Cahier des clauses techniques.docx',
      name: 'Cahier des clauses techniques',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Gestion des escales et application des agents de quai' },
        { t: 'subtitle', text: 'Port de Lanvézac. Consultation PL-2027-03. Cahier des clauses techniques' },
        h1('Présentation'),
        h2('Le port'),
        p(
          'Le Port de Lanvézac accueille 1 850 escales par an. Les demandes des 74 agents maritimes arrivent par courriel et par téléphone, puis la capitainerie les saisit dans un tableur partagé.',
        ),
        p('En un an, 212 conflits d’affectation de poste à quai ont été relevés. Chacun retarde le navire de 3 heures en moyenne.'),
        h2('Objectifs'),
        p(
          'Le projet vise à supprimer la double saisie, à réduire de moitié les conflits d’affectation dès la première année et à donner aux agents maritimes une visibilité sur leurs demandes.',
        ),
        ...H1('Besoins fonctionnels'),
        h2('Portail des agents maritimes'),
        p('Le portail doit permettre à un agent maritime de déposer une demande d’escale, de joindre ses documents et de suivre son instruction.'),
        p(
          'La capitainerie doit pouvoir affecter un poste à quai en tenant compte du tirant d’eau, de la longueur du navire et des créneaux de remorquage.',
        ),
        p('Le portail doit être disponible en français et en anglais.'),
        p('Une proposition automatique de poste à quai serait appréciée, sans être exigée.'),
        h2('Application des agents de quai'),
        p(
          'Les agents de quai doivent pointer l’arrivée et le départ des navires depuis une application mobile Android, y compris dans les zones du port sans couverture réseau.',
        ),
        p('L’application doit permettre de photographier une avarie et de la rattacher à l’escale.'),
        h2('Données et facturation'),
        p('Les escales réalisées doivent être transmises chaque nuit à la facturation, tenue sous SAP S/4HANA, pour le calcul des droits de port.'),
        p('La position des navires doit être reprise du flux AIS et actualisée rapidement.'),
        p('Le prestataire doit reprendre 9 années d’historique, soit environ 16 500 escales.'),
        p('Un tableau de bord doit présenter l’occupation des quais et le respect des horaires.'),
        p('Le remplacement de l’outil de facturation est hors périmètre.'),
        ...H1('Exigences techniques'),
        p('La solution doit être hébergée en France, chez un hébergeur certifié ISO 27001.'),
        p('L’authentification des agents du port doit s’appuyer sur l’annuaire Microsoft Entra ID de l’établissement.'),
        p(
          'Le port entre dans le champ de la directive NIS 2. Le prestataire doit remettre une analyse de risques et faire réaliser un test d’intrusion avant la mise en service.',
        ),
        p('La disponibilité mensuelle du portail doit être de 99,5 %. La perte de données ne doit pas dépasser une heure.'),
        h1('Déploiement et service'),
        p('Le prestataire forme les 38 agents de la capitainerie et les 56 agents de quai.'),
        p('Le support est attendu de 6h à 22h, 7 jours sur 7.'),
        p(
          `Le projet démarre le ${L(at(now, 75))}. La mise en service doit intervenir au plus tard le ${L(at(now, 345))}, avant l’ouverture de la saison des croisières.`,
        ),
        h2('Livrables attendus'),
        ...li(
          'Dossier d’architecture technique.',
          'Dossier de sécurité et analyse de risques.',
          'Cahier de recette et procès-verbaux.',
          'Dossier d’exploitation.',
          'Supports de formation.',
        ),
      ],
    },
    {
      fileName: 'PL-2027-03 Règlement de consultation.docx',
      name: 'Règlement de consultation',
      kind: 'consultation',
      blocks: [
        { t: 'title', text: 'Règlement de la consultation' },
        { t: 'subtitle', text: 'Consultation PL-2027-03' },
        h1('Objet et calendrier'),
        p('Le marché est conclu à prix global et forfaitaire, en un seul lot. Il comprend une garantie de 12 mois.'),
        p('Le budget prévisionnel est de 780 000 € HT.'),
        p(`Les questions sont à poser sur la plateforme d’achat au plus tard le ${L(at(now, 14))} à 12h00.`),
        p(`Date limite de remise des offres : ${L(at(now, 33))} à 16h00. Toute offre remise après cette date est rejetée.`),
        p(`Les candidats retenus seront auditionnés le ${L(at(now, 47))}.`),
        h1('Composition de l’offre'),
        p('Le mémoire technique comporte 40 pages au plus.'),
        p('L’attestation de visite du site est obligatoire. Toute offre remise sans cette attestation sera éliminée.'),
        p('Le candidat doit présenter deux références de moins de quatre ans dans le secteur portuaire ou logistique.'),
        ...H1('Jugement des offres'),
        {
          t: 'table',
          head: ['Critère', 'Pondération', 'Éléments examinés'],
          widths: [3, 1, 5],
          rows: [
            ['Valeur technique', '45 %', 'Compréhension du besoin, architecture, fonctionnement sans réseau, sécurité'],
            ['Prix', '30 %', 'Montant global et forfaitaire'],
            ['Méthode et délais', '20 %', 'Équipe, planning, formation'],
            ['Démarche environnementale', '5 %', 'Sobriété de l’hébergement'],
          ],
        },
        h1('Niveaux de service'),
        p('La disponibilité mensuelle du portail doit être de 99,8 %, hors maintenance planifiée.'),
        p('Un incident bloquant doit être rétabli en 4 heures. Les pénalités sont plafonnées à 8 % du montant du marché.'),
      ],
    },
    {
      fileName: 'PL-2027-03 Annexe volumes.xlsx',
      name: 'Annexe, volumes',
      kind: 'annexe',
      sheet: {
        name: 'Volumes',
        rows: [
          ['Donnée', 'Volume constaté', 'Précision'],
          ['Escales par an', 1850, 'En hausse de 4 % par an'],
          ['Agents maritimes', 74, 'Comptes à créer'],
          ['Agents de quai', 56, 'Trois équipes'],
          ['Postes à quai', 23, 'Dont 4 à fort tirant d’eau'],
          ['Factures de droits de port', 1790, 'Par an'],
        ],
      },
    },
  ];
}

function donnees(now: Day): DemoDoc[] {
  return [
    {
      fileName: 'NOR-AT-61 Renfort équipe données.docx',
      name: 'Expression de besoin, équipe données',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Renfort de l’équipe données' },
        { t: 'subtitle', text: 'Assurances Norvel. Demande NOR-AT-61' },
        h1('Contexte'),
        p(
          'Assurances Norvel remplace son infocentre des sinistres. Les données de 12 applications alimentent la nouvelle plateforme, et 30 rapports restent à reprendre avant la fin de l’exercice. L’équipe compte 6 personnes.',
        ),
        h1('Mission 1. Ingénieur données'),
        p('L’ingénieur construit les chaînes d’alimentation des données de sinistres et contrôle leur qualité.'),
        ...li(
          'Compétences obligatoires : Python, Spark, SQL, Airflow.',
          'Compétences appréciées : Databricks.',
          'Expérience minimale : 4 ans.',
          'Anglais courant.',
          `Démarrage le ${L(at(now, 40))} pour 9 mois.`,
          'Lieu : Paris, deux jours sur site par semaine.',
          'TJM maximum : 680 € HT.',
        ),
        ...H1('Mission 2. Administrateur de bases Oracle'),
        p('L’administrateur maintient les 14 bases Oracle de l’infocentre jusqu’à leur arrêt et prépare l’extraction de l’historique.'),
        ...li(
          'Compétences obligatoires : Oracle Database, Data Guard, RMAN.',
          'Compétences appréciées : PostgreSQL.',
          'Expérience minimale : 8 ans.',
          `Démarrage le ${L(at(now, 40))} pour 6 mois.`,
          'Lieu : Niort, un jour sur site par semaine.',
          'TJM maximum : 700 € HT.',
        ),
        h1('Modalités'),
        p(`Les candidatures sont à transmettre avant le ${L(at(now, 12))} à 18h00. Un seul profil est présenté par mission.`),
        p(
          'Toute candidature dont la disponibilité n’est pas confirmée sera écartée. Les intervenants signent la charte informatique avant leur arrivée.',
        ),
      ],
    },
  ];
}

function usines(now: Day): DemoDoc[] {
  return [
    {
      fileName: 'LK-INF-12 Cahier des charges.docx',
      name: 'Cahier des charges, exploitation des usines',
      kind: 'cahier_charges',
      blocks: [
        { t: 'title', text: 'Exploitation et maintien en condition opérationnelle des usines' },
        { t: 'subtitle', text: 'Laiteries Kerval. Consultation LK-INF-12' },
        h1('Contexte'),
        p(
          'Les Laiteries Kerval transforment le lait de 1 100 exploitations dans 6 usines. Un arrêt du système de pesée immobilise les camions-citernes en moins d’une heure.',
        ),
        p(
          'Le contrat d’infogérance actuel se termine dans sept mois. La direction informatique, 9 personnes, garde l’architecture et la relation avec les éditeurs.',
        ),
        ...H1('Périmètre'),
        p('Le périmètre comprend 26 applications, dont 5 critiques : la pesée, la traçabilité, le pilotage des lignes, les expéditions et la paie.'),
        p('L’infrastructure comprend 88 serveurs virtuels sous VMware vSphere, 6 bases de données Oracle et 7 bases SQL Server.'),
        p('Le volume constaté est de 230 incidents par mois et de 145 demandes de service par mois.'),
        h2('Services attendus'),
        ...li(
          'Le prestataire doit superviser les infrastructures et les applications critiques 24 heures sur 24.',
          'Le prestataire doit traiter les incidents de niveaux 2 et 3.',
          'Le prestataire doit administrer les bases de données et tester une restauration chaque trimestre.',
          'Le prestataire doit appliquer les correctifs de sécurité critiques en 72 heures.',
          'Le centre de services de niveau 1 est hors périmètre.',
        ),
        ...H1('Niveaux de service'),
        p(
          'La plage de service est de 6h à 21h du lundi au samedi. Une astreinte est exigée en dehors de cette plage pour les 5 applications critiques.',
        ),
        {
          t: 'table',
          head: ['Priorité', 'Prise en compte', 'Rétablissement'],
          rows: [
            ['P1, application critique arrêtée', '15 minutes', '2 heures'],
            ['P2, fonction majeure dégradée', '30 minutes', '6 heures'],
            ['P3, gêne localisée', '4 heures ouvrées', '3 jours ouvrés'],
          ],
        },
        p('La disponibilité mensuelle des applications critiques doit être de 99,8 %.'),
        p('Les pénalités sont plafonnées à 10 % de la redevance mensuelle.'),
        ...H1('Prise en charge et gouvernance'),
        p('La prise en charge dure deux mois et se déroule avec le prestataire sortant.'),
        p('Un comité opérationnel mensuel et un comité de pilotage trimestriel sont exigés.'),
        p('Le prestataire remet un plan de réversibilité dans les six mois qui suivent le démarrage.'),
      ],
    },
    {
      fileName: 'LK-INF-12 Règlement.docx',
      name: 'Règlement de consultation',
      kind: 'consultation',
      blocks: [
        { t: 'title', text: 'Règlement de la consultation' },
        { t: 'subtitle', text: 'Consultation LK-INF-12' },
        h1('Calendrier et contrat'),
        p(`Les questions sont reçues jusqu’au ${L(at(now, 13))}. Les offres sont à remettre au plus tard le ${L(at(now, 34))} à 12h00.`),
        p(`Le service démarre le ${L(at(now, 130))}. Le contrat est conclu pour 36 mois.`),
        h1('Jugement des offres'),
        p('Les offres sont classées selon les critères suivants : dispositif de service 45 %, prix 35 %, plan de prise en charge 20 %.'),
        p('Le prestataire doit être certifié ISO 27001, sous peine de rejet de l’offre.'),
        p('Le candidat doit chiffrer séparément la prise en charge, la redevance mensuelle et les unités d’œuvre.'),
      ],
    },
  ];
}

export const EXAMPLES: Example[] = [
  {
    key: 'escales',
    title: 'Portail des escales, Port de Lanvézac',
    detail: 'Forfait. Web, mobile sans réseau, SAP, reprise de données, NIS 2. Le dossier se contredit sur la disponibilité.',
    docs: escales,
  },
  {
    key: 'usines',
    title: 'Exploitation de six usines, Laiteries Kerval',
    detail: 'MCO sur 36 mois. Le nombre d’environnements manque : l’application le demande au lieu de le supposer.',
    docs: usines,
  },
  {
    key: 'donnees',
    title: 'Renfort de l’équipe données, Assurances Norvel',
    detail: 'Régie. Deux missions, un plafond de TJM pour chacune, disponibilités à confirmer.',
    docs: donnees,
  },
];
