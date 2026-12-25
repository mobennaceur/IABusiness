/** Une preuve se lit part par part : cent soixante-dix couples exigence et passage, étiquetés à la main avant d'être joués. */
import { describe, expect, it } from 'vitest';
import { facetsOf, readAgainst } from '../../src/engine/facets.ts';
import { normalize, stems } from '../../src/engine/text.ts';

const read = (title: string, text: string, buyer = '') => readAgainst(facetsOf(title, buyer), { norm: normalize(text), stems: new Set(stems(text)) });
/** O : le passage répond à tout ; P : à une part ; N : à rien. Deux lettres quand un relecteur pourrait hésiter. */
const PAIRS: Record<string, string[]> = {
  'Sauvegarder les bases chaque nuit et conserver les copies trente jours': [
    'O Sauvegarde quotidienne des bases, copies gardées 30 jours sur un second site.',
    'P Sauvegardes et supervision.',
  ],
  'Remettre un compte rendu sous trois jours après chaque réunion': [
    'O Chaque réunion donne lieu à un compte rendu sous deux jours ouvrés.',
    'NP Un comité de pilotage se réunit tous les mois.',
  ],
  'Former les administrateurs et fournir un guide d’exploitation': [
    'P Les administrateurs suivent deux journées de formation.',
    'O Deux journées de formation pour les administrateurs, avec un guide d’exploitation à jour.',
  ],
  'Fournir une application mobile utilisable hors connexion': [
    'O Saisie sur tablette, y compris sans réseau, synchronisée au retour.',
    'NP Applications web et portails métier.',
  ],
  'Notifier les usagers par courriel et par SMS': [
    'P Envoi automatique de courriels aux usagers à chaque étape.',
    'O Alertes par courriel ou SMS selon le choix de l’usager.',
  ],
  'Reprendre les données des dix dernières années': [
    'OP Reprise des données historiques, avec contrôle par échantillon.',
    'N Nos équipes travaillent en France.',
  ],
  'Désigner un responsable de compte et un suppléant': ['P Un chef de projet unique suit le contrat du début à la fin.'],
  'Assurer un support de niveaux 1 et 2': [
    'O Centre de services joignable par téléphone, support de niveaux 1 et 2.',
    'N Développement par itérations de trois semaines.',
  ],
  'Livrer le code source et la documentation technique': [
    'P Le code source est livré à chaque version.',
    'O Code source, documentation technique et scripts de déploiement remis en fin de projet.',
  ],
  'Réaliser un test de restauration chaque semestre': [
    'O La restauration est testée deux fois par an.',
    'P Une restauration est jouée chaque année.',
  ],
  'Proposer un plan de formation adapté à chaque profil': ['O Plan de formation par profil d’utilisateur, avec supports.'],
  'Assurer la traçabilité des accès et des modifications': [
    'O Journal des accès et des modifications, conservé un an.',
    'PN Accès par authentification unique.',
  ],
  'Respecter le RGAA et fournir un audit d’accessibilité': ['OP Interfaces conformes au RGAA, contrôlées à chaque livraison.'],
  'Permettre la signature électronique des contrats': [
    'O Circuit de validation et signature électronique.',
    'N Circuit de validation à plusieurs niveaux.',
  ],
  'Fournir des tableaux de bord exportables en PDF': [
    'O Tableaux de bord mis à jour chaque nuit, exports PDF et Excel.',
    'P Tableaux de bord mis à jour chaque nuit.',
  ],
  'Mettre en place une supervision 24 heures sur 24': ['OP Supervision continue, de jour comme de nuit.'],
  'Proposer une réversibilité en fin de marché': ['O Un plan de réversibilité est tenu à jour dès la première année.'],
  'Réaliser des tests de charge et des tests de sécurité': ['P Tests de charge avant chaque mise en production.'],
  'Héberger la solution en France': ['OP Nos centres de données sont situés à Lyon et à Lille.'],
  'Interfacer la solution avec l’annuaire et la messagerie': ['P Connecteurs d’annuaire LDAP et Entra ID.'],
  'Accompagner les utilisateurs pendant un mois après la mise en service': ['O Assistance renforcée pendant un mois après l’ouverture.'],
  'Planifier les interventions et gérer les absences': [
    'O Planning des interventions par équipe, gestion des congés et absences.',
    'P Planning des interventions par équipe.',
  ],
  'Produire un rapport mensuel d’activité': ['O Rapport d’activité remis tous les mois.', 'NP Indicateurs suivis en comité.'],
  'Prévoir une garantie et une maintenance corrective': ['P Maintenance corrective et évolutive.'],
  'Gérer les stocks et les commandes fournisseurs': [
    'P Gestion des stocks en temps réel, inventaire tournant.',
    'N Référence : portail d’une mutuelle.',
  ],
  'Rédiger les spécifications détaillées': ['O Spécifications fonctionnelles détaillées, relues avec vos métiers.'],
  'Déployer la solution sur les 12 sites': ['O Déploiement site par site, avec un référent local.'],
  'Traiter les demandes de service en moins de deux jours': ['P Les demandes de service sont prises en charge par le centre de services.'],
  'Mettre à disposition un environnement de recette': [
    'O Un environnement de recette est fourni dès le premier mois.',
    'P Recette conduite avec vos utilisateurs.',
  ],
  'Conduire une analyse de risques et proposer un plan de traitement': ['P Analyse de risques selon EBIOS.'],
  'Migrer les serveurs Windows 2012': ['O Migration de serveurs Windows et Linux vers le cloud.'],
  'Proposer des évolutions fonctionnelles': ['O Veille et propositions d’évolution chaque trimestre.'],
  'Assurer une astreinte la nuit et le week-end': ['OP Un ingénieur d’astreinte est joignable en dehors des heures ouvrées.'],
  'Numériser les dossiers papier et les indexer': ['P Numérisation des dossiers, contrôle qualité des images.'],
  'Authentifier les utilisateurs par double facteur': ['O Connexion unique avec second facteur.', 'NP Journalisation des connexions.'],
  'Fournir un outil de gestion des tickets': ['O Vos demandes sont suivies dans un outil de tickets ouvert à vos équipes.'],
  'Maintenir la documentation à jour': ['O La documentation d’exploitation est mise à jour à chaque changement.'],
  'Anonymiser les données de test': ['O Jeux de données anonymisés pour la recette.', 'NP Jeux d’essai fournis par vos équipes.'],
  'Proposer un plan de continuité d’activité': ['OP Plan de reprise testé une fois par an.'],
  'Assurer le transfert de compétences vers les équipes internes': ['O Transfert de compétences par binômes pendant le dernier trimestre.'],
  'Afficher la position des véhicules sur une carte': ['NPO Cartographie interactive des équipements.'],
  'Chiffrer les données au repos et en transit': ['P Les données sont chiffrées au repos.'],
  'Archiver les factures pendant dix ans': ['OP Archivage à valeur probante, conservation dix ans.', 'P Factures émises au format électronique.'],
  'Prendre en charge les demandes des utilisateurs par téléphone': [
    'OP Assistance téléphonique du lundi au vendredi.',
    'N Architecture en microservices, code versionné.',
  ],
  'Calculer la consommation par bâtiment et par énergie': [
    'O Consommations calculées par bâtiment, par énergie et par mois.',
    'NP Relevés de compteurs automatiques.',
  ],
  'Proposer un hébergement dans l’Union européenne': ['O Données hébergées en Europe, chez un partenaire certifié.'],
  'Présenter un planning et un budget détaillés': ['P Planning type d’un projet de six mois.'],
  'Tester la reprise après sinistre une fois par an': [
    'O Exercice annuel de reprise après sinistre, compte rendu remis.',
    'P Reprise après sinistre décrite dans un plan.',
  ],
  'Désigner un délégué à la protection des données': ['O Un délégué à la protection des données suit chaque projet.'],
  'Fournir les manuels utilisateur et administrateur en anglais': ['P Manuels remis à la livraison.'],
  'Suivre l’avancement par lots et par jalons': ['O Avancement présenté par lots, jalons compris.'],
  'Contrôler les droits d’accès chaque trimestre': [
    'P Revue annuelle des droits d’accès.',
    'O Revue trimestrielle des droits d’accès, écarts traités sous huit jours.',
    'O Droits d’accès revus chaque mois.',
  ],
  'Peindre les locaux techniques': ['N Déploiement continu et supervision.'],
  'Importer les fichiers des partenaires chaque nuit': ['O Import nocturne des fichiers partenaires.', 'NP Contrôle des fichiers à l’entrée.'],
  'Consolider les comptes de douze filiales': ['O Consolidation des comptes multi-filiales.'],
  'Assurer la maintenance corrective et évolutive': [
    'P Maintenance corrective pendant la garantie.',
    'O Maintenance corrective et évolutive, demandes suivies dans un outil partagé.',
    'N Formation des formateurs.',
  ],
  'Proposer un accompagnement au changement et une communication interne': ['P Conduite du changement avec un réseau de référents.'],
  'Prévoir une clause de confidentialité': ['O Chaque intervenant signe un engagement de confidentialité.'],
  'Remplacer les postes de travail et recycler les anciens': ['P Remplacement des postes de travail par vagues.'],
  'Garantir la disponibilité du portail pendant les pics d’inscription': [
    'O Tenue en charge vérifiée avant chaque pic d’inscription, portail disponible sur deux sites.',
  ],
  'Diffuser une newsletter mensuelle': ['O Newsletter envoyée tous les mois.'],
  'Réserver des salles et du matériel': ['P Réservation de salles en ligne.'],
  'Équiper les véhicules de boîtiers GPS': ['O Pose de boîtiers GPS dans les véhicules, reprise des anciens.'],
  'Rendre compte au comité de direction chaque mois': ['NP Un point trimestriel est fait avec la direction.'],
  'Traduire le site en anglais et en espagnol': ['O Site traduit en anglais, espagnol et allemand.', 'P Site traduit en anglais.'],
  'Auditer le code avant la mise en production': ['O Audit de code systématique avant mise en production.'],
  'Fournir un plan d’assurance qualité et un registre des risques': ['P Plan d’assurance qualité remis au lancement.'],
  'Assister le maître d’ouvrage pendant la recette': ['O Assistance à la recette, scénarios préparés avec vous.', 'N Tarifs révisés chaque année.'],
  'Classer les courriers et les envoyer aux services concernés': ['P Classement automatique des courriers.'],
  'Mettre à jour les correctifs de sécurité chaque mois': [
    'O Correctifs de sécurité appliqués chaque mois.',
    'P Correctifs de sécurité appliqués après essai.',
  ],
  'Fournir un extranet sécurisé pour les partenaires': [
    'O Extranet partenaires, accès sécurisé par double facteur.',
    'P Accès sécurisé par double facteur.',
  ],
  'Alerter les équipes en cas de dépassement de seuil': [
    'O Alertes sur seuil, par courriel et par SMS.',
    'N Référentiel de données commun à toutes les directions.',
  ],
  'Assurer l’exploitation de l’infrastructure réseau et télécom': ['P Exploitation des réseaux d’entreprise.'],
  'Produire la facturation électronique au format Factur-X': [
    'O Factures électroniques émises au format Factur-X.',
    'P Factures envoyées par courriel.',
  ],
  'Tenir un registre des risques': ['O Registre des risques partagé, revu à chaque comité.'],
  'Proposer une assistance en français de 8 h à 18 h': ['O Assistance en français, du lundi au vendredi, de 8 h à 19 h.'],
  'Organiser une réunion de lancement et une réunion de clôture': [
    'P Réunion de lancement sous dix jours.',
    'O Réunions de lancement et de clôture, comptes rendus sous deux jours.',
  ],
  'Concevoir des maquettes et les tester avec des utilisateurs': [
    'P Maquettes navigables présentées en atelier.',
    'O Maquettes testées avec cinq utilisateurs avant développement.',
  ],
  'Paramétrer les droits par rôle': [
    'O Droits paramétrables par rôle et par entité.',
    'P Rôles définis avec vos équipes.',
    'N Hébergement en France, sauvegardes chaque nuit.',
  ],
  'Suivre les consommations d’énergie de chaque bâtiment': ['O Consommations d’énergie suivies bâtiment par bâtiment.'],
  'Renouveler le parc de 300 imprimantes et reprendre les anciennes': ['P Renouvellement de parcs d’imprimantes.'],
  'Rechercher un dossier par nom, par date ou par référence': [
    'O Recherche par nom, date et référence dans tous les dossiers.',
    'P Recherche en texte libre.',
  ],
  'Superviser les liens internet des 14 sites': ['O Supervision des liens internet, alerte en cinq minutes.'],
  'Vérifier la qualité des données et supprimer les doublons': [
    'P Contrôle de la qualité des données à chaque chargement.',
    'O Qualité des données vérifiée, doublons supprimés après accord.',
  ],
  'Conserver les journaux pendant six mois': ['O Journaux conservés six mois, consultables à la demande.', 'P Journalisation des accès.'],
  'Former cinquante référents': ['O Formation des référents en groupes de dix.', 'N Tableaux de supervision.'],
  'Fournir les sources et la documentation à la fin du contrat': ['O Sources et documentation remises en fin de contrat.'],
  'Réserver un véhicule depuis un téléphone': ['O Réservation de véhicules sur mobile.', 'P Suivi des véhicules de service.'],
  'Garantir un hébergement certifié SecNumCloud': [
    'O Hébergement chez un partenaire qualifié SecNumCloud.',
    'P Hébergement en France dans deux centres de données.',
  ],
  'Démontrer la solution lors de la soutenance': ['O Démonstration de la solution pendant la soutenance.'],
  'Intégrer les flux bancaires et comptables': ['P Flux comptables échangés chaque nuit.'],
  'Rédiger un plan de tests': ['O Plan de tests validé avec vous avant la recette.'],
  'Mesurer la satisfaction des usagers deux fois par an': [
    'P Enquête de satisfaction en fin de projet.',
    'O Enquête de satisfaction semestrielle auprès des usagers.',
  ],
  'Prévenir les agents avant chaque interruption et proposer une solution de repli': ['P Agents prévenus trois jours avant une interruption.'],
  'Installer les postes dans les agences': ['O Installation des postes en agence, un technicien sur place.'],
  'Assurer une veille réglementaire mensuelle': ['P Veille technologique.'],
  'Prévoir un numéro unique pour les urgences': [
    'O Numéro unique d’urgence, joignable en permanence.',
    'P Assistance joignable aux heures de bureau.',
  ],
  'Installer des bornes d’accueil dans les mairies annexes': ['O Bornes d’accueil installées en mairie annexe, posées en une journée.'],
  'Gérer les badges et les accès des visiteurs': [
    'P Contrôle d’accès par badge.',
    'O Badges visiteurs remis à l’accueil, accès ouverts pour la journée.',
    'N Tests de charge sur un environnement représentatif.',
  ],
  'Remplacer le matériel défectueux sous quatre heures': [
    'O Matériel défectueux remplacé sous quatre heures ouvrées.',
    'P Remplacement du matériel défectueux.',
  ],
  'Raccorder l’application au portail régional': ['O Raccordement au portail régional par connecteur standard.'],
  'Fournir des statistiques de fréquentation par site': [
    'O Statistiques de fréquentation par site et par tranche horaire.',
    'P Rapports d’activité mensuels.',
  ],
  'Publier les avis de marché en ligne': ['O Avis de marché publiés sur le portail en un clic.'],
  'Contrôler les factures et rapprocher les commandes': [
    'P Contrôle automatique des factures.',
    'O Factures contrôlées, rapprochées des commandes et des réceptions.',
  ],
  'Créer un compte sans mot de passe': ['O Création de compte par lien envoyé au courriel, sans mot de passe.'],
  'Animer un réseau de correspondants': ['O Réseau de correspondants animé chaque mois.', 'P Correspondants formés au lancement.'],
  'Étiqueter les équipements et tenir l’inventaire à jour': [
    'O Équipements étiquetés, inventaire tenu à jour.',
    'P Inventaire initial réalisé en deux semaines.',
  ],
  'Permettre le paiement en plusieurs fois': ['O Paiement par carte, en une ou plusieurs fois.', 'P Paiement par carte.'],
  'Traiter les réclamations sous dix jours': [
    'O Réclamations traitées sous cinq jours ouvrés.',
    'P Réclamations enregistrées dans l’outil de suivi.',
  ],
  'Assurer la sécurité des échanges avec les banques': ['O Échanges bancaires chiffrés et signés.'],
  'Proposer une interface en français et en breton': [
    'O Interface disponible en français, breton et anglais.',
    'P Interface disponible en français.',
  ],
  'Décrire l’organisation du projet': ['O Organisation du projet : un directeur, un chef de projet, trois référents.'],
  'Évacuer et recycler les anciens équipements': [
    'O Anciens équipements évacués et recyclés, certificat remis.',
    'P Anciens équipements repris en fin de chantier.',
  ],
  'Transmettre les alertes au centre de supervision': ['O Alertes transmises au centre de supervision en temps réel.'],
};
const all = Object.entries(PAIRS).flatMap(([title, l]) =>
  l.map((x) => {
    const at = x.indexOf(' '),
      want = x.slice(0, at),
      text = x.slice(at + 1),
      r = read(title, text);
    return { title, text, want, got: !r.touched ? 'N' : r.missing.length ? 'P' : 'O' };
  }),
);
describe('lecture d’une preuve, part par part', () => {
  it('s’accorde avec le relecteur dans plus de neuf cas sur dix', () => {
    const off = all.filter((x) => !x.want.includes(x.got));
    expect(off.length / all.length, off.map((x) => `${x.want}→${x.got} ${x.title} | ${x.text}`).join('\n')).toBeLessThan(0.06);
  });
  it('ne dit presque jamais « couverte » à tort', () => {
    const said = all.filter((x) => x.got === 'O'),
      wrong = said.filter((x) => !x.want.includes('O'));
    expect(said.length).toBeGreaterThan(70);
    expect(wrong.length / said.length, wrong.map((x) => `${x.title} | ${x.text}`).join('\n')).toBeLessThan(0.05);
  });
  it('nomme ce qui manque avec les mots du dossier', () => {
    const left = (t: string, p: string, b?: string) => read(t, p, b).missing;
    expect(left('Organiser un comité de pilotage mensuel et désigner un interlocuteur unique', 'Comité mensuel, revue des coûts.')).toEqual([
      'interlocuteur unique',
    ]);
    expect(left('Permettre l’export des quittances au format PDF', 'Exports vers un tableur et journal des actions.')).toEqual(['PDF']);
    expect(
      left('Plan d’assurance qualité et plan d’assurance sécurité', 'Engagement : Plan d’assurance sécurité | Valeur : remis au lancement'),
    ).toEqual(['plan d’assurance qualité']);
    expect(left('Appliquer les correctifs dans un délai de 15 jours après leur publication', 'Correctifs et mises à jour.')).toEqual(['15 jours']);
    expect(left('Interfacer la solution avec ServiceNow', 'Interfaces avec les outils de gestion des demandes.')).toEqual(['ServiceNow']);
  });
  it('n’attend pas du passage qu’il cite le nom du client', () => {
    expect(
      read('S’appuyer sur l’annuaire de la Régie des Eaux d’Orval', 'Connexion par annuaire d’entreprise.', 'Régie des Eaux d’Orval').missing,
    ).toEqual([]);
  });
  it('ne prend pas une ligne d’engagement pour ce que sa valeur mentionne', () => {
    expect(read('Cahier de recette', 'Engagement : Garantie | Valeur : 3 mois après la recette').touched).toBe(false);
  });
  it('laisse juger par la proximité une demande trop générale pour être vérifiée mot à mot', () => {
    expect(read('Respecter les niveaux de service du projet', 'Texte sans rapport.')).toMatchObject({ touched: true, missing: [], share: 0.5 });
  });
});
