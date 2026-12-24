/** Contributions fictives, écrites par les équipes du cabinet de démonstration. Clé : intitulé du livrable. */
import { formatDay, type Day } from '@shared/dates.ts';

export interface Text {
  content: string;
  /** Rédigée mais pas encore validée. */ state?: 'valide' | 'soumis' | 'brouillon';
  origin?: 'humain' | 'claude';
  /** Remarque du relecteur sur une première version, à laquelle manquait la dernière ligne. */ rework?: string;
}
const L = (d: Day) => formatDay(d, 'long').replace(/^\S+ /, '');

export const brevanneTexts = (d: { start: Day; due: Day }): Record<string, Text> => ({
  'Questions au client et hypothèses retenues': {
    content: `Le volume mensuel des demandes de service n’est pas suivi par l’outil actuel. La redevance retient 260 demandes par mois, avec une révision au réel après le troisième mois.

- Volume des demandes : 260 par mois retenues, bande de tolérance de plus ou moins 15 %, régularisation trimestrielle au-delà.
- Disponibilité de 99,7 % : mesurée hors fenêtres de maintenance planifiées et hors arrêts demandés par la coopérative.
- Licences : Oracle, VMware et progiciels restent au nom de la coopérative.
- Reprise du sortant : le prestataire en place assure le transfert pendant les trois mois prévus à son contrat.`,
    rework: 'Le contrat du prestataire en place se termine dans huit mois : préciser qui assure le transfert, et pendant combien de temps.',
  },
  'Compréhension du contexte et des enjeux': {
    content: `La coopérative Agri-Brévanne dépend de 7 applications critiques pour la collecte et la paie de ses 2 100 adhérents. Entre le 15 juin et le 30 août, un arrêt de la pesée ou de la supervision des silos immobilise les livraisons en quelques minutes.

Les 14 personnes de la direction informatique gardent la maîtrise d’ouvrage, l’architecture et la gestion des fournisseurs. Elles attendent du prestataire qu’il exploite, pas qu’il décide à leur place.

La documentation d’exploitation est incomplète et le contrat en cours prend fin dans huit mois. La prise en charge concentre donc l’essentiel du risque.`,
  },
  'Objectifs et indicateurs de résultat': {
    content: `- Continuité en campagne : aucune interruption de plus de 4 heures sur les 7 applications critiques entre le 15 juin et le 30 août.
- Baisse des incidents : de 410 à 330 par mois à la fin de la première année, par traitement des causes récurrentes.
- Documentation : 100 % des procédures des applications critiques reconstituées et testées avant la fin de la prise en charge.
- Suivi : quatre indicateurs restitués chaque mois dans ServiceNow et commentés en comité opérationnel.`,
    rework: 'Les cibles sont claires. Il manque la façon dont elles sont suivies : outil, fréquence, instance.',
  },
  'Périmètre et hypothèses de volumétrie': {
    content: `## Périmètre pris en charge
| Composant | Volume | Source |
|---|---|---|
| Applications | 38, dont 7 critiques | Cahier des charges |
| Serveurs virtuels | 142 sous VMware vSphere | Cahier des charges |
| Bases Oracle | 11 | Cahier des charges |
| Bases SQL Server | 9 | Cahier des charges |
| Incidents | 410 par mois | Relevé sur douze mois |

## Règles de révision
- Serveurs et bases : ajustement de la redevance au-delà de 10 % d’écart constaté pendant deux mois consécutifs.
- Demandes de service : hypothèse de 260 par mois, confirmée ou corrigée après trois mois de mesure.`,
  },
  'Dispositif de service': {
    content: `## Organisation du support
- Niveau 1 : conservé par le centre de services de la coopérative, qui qualifie et transmet dans ServiceNow.
- Niveau 2 : quatre techniciens traitent les incidents et les demandes de 7 h à 20 h, du lundi au samedi.
- Niveau 3 : ingénieurs système, administrateurs de bases et référents applicatifs interviennent sur escalade.
- Supervision : sondes sur les 142 serveurs et les 7 applications critiques, relevées 24 heures sur 24.

## Traitement d’un incident critique
1. Détection (0 à 5 minutes) : alerte de supervision ou appel du centre de services
2. Prise en compte (15 minutes) : diagnostic initial et information du responsable informatique
3. Rétablissement (4 heures au plus) : contournement ou restauration, point de situation toutes les 30 minutes
4. Retour d’expérience (5 jours ouvrés) : cause, correction durable et mise à jour de la procédure`,
  },
  'Organisation de la couverture et de l’astreinte': {
    content: `## Couverture selon la période
- Plage de service : 7 h à 20 h du lundi au samedi, assurée par deux équipes qui se relaient à 13 h 30.
- Astreinte hors plage : huit ingénieurs en rotation hebdomadaire, repos quotidien de 11 heures respecté par un binôme de relève.
- Campagne du 15 juin au 30 août : présence 24 heures sur 24, en trois postes de deux personnes, planifiée avant le 30 avril.
- Intervention à distance : connexion en moins de 15 minutes par un accès sécurisé et tracé.`,
  },
  'Engagements de service': {
    content: `## Niveaux de service
| Priorité | Prise en compte | Rétablissement | Taux de respect |
|---|---|---|---|
| P1, application critique arrêtée | 15 minutes | 4 heures | 95 % |
| P2, fonction majeure dégradée | 30 minutes | 8 heures | 95 % |
| P3, gêne localisée | 4 heures ouvrées | 3 jours ouvrés | 90 % |

## Mesure et pénalités
- Disponibilité : 99,7 % par mois sur les applications critiques, mesurée par une sonde externe toutes les minutes.
- Horodatage : les délais sont lus dans ServiceNow, sans ressaisie.
- Pénalités : plafonnées à 12 % de la redevance mensuelle, calculées chaque mois et présentées en comité opérationnel.`,
  },
  'Administration des bases de données': {
    content: `- Surveillance : espaces, verrous, sauvegardes et temps de réponse contrôlés chaque jour sur les 11 bases Oracle et les 9 bases SQL Server.
- Sauvegardes : contrôle quotidien, restauration d’essai chaque trimestre avec procès-verbal.
- Correctifs : application trimestrielle sur la recette, puis sur la production après deux semaines d’observation.
- Versions : plan annuel de montée de version, chiffré séparément et soumis à la coopérative en octobre.`,
  },
  'Sécurité opérationnelle': {
    content: `- Correctifs courants : appliqués dans les 15 jours qui suivent leur publication, par lots, après essai en recette.
- Vulnérabilité critique : appliquée en 72 heures, avec réunion d’évaluation le jour de la publication.
- Accès d’administration : passage par un bastion, authentification à deux facteurs et enregistrement des sessions pendant 12 mois.
- Revue des droits : chaque trimestre, avec le responsable informatique de la coopérative.`,
  },
  'Plan de prise en charge': {
    content: `## Déroulement sur trois mois
1. Découverte (semaines 1 à 4) : ateliers avec le sortant sur les 38 applications, relevé des accès et des points de fragilité
2. Reconstitution (semaines 3 à 9) : procédures et schémas des 7 applications critiques, vérifiés en conditions réelles
3. Double commande (semaines 8 à 11) : traitement conjoint des incidents avec le sortant
4. Passage en responsabilité (semaine 12) : revue des critères et procès-verbal signé par les trois parties

## Critères de passage
- Documentation : procédures des 7 applications critiques complètes et testées.
- Autonomie : 90 % des incidents traités sans le sortant pendant deux semaines.
- Accès : comptes, clés et contrats transférés et contrôlés.
- Charge de la coopérative : deux jours par semaine pour un référent, pendant les six premières semaines.`,
  },
  'Plan de réversibilité': {
    content: `- Remise : plan initial dans les six mois qui suivent le démarrage du service, puis mise à jour annuelle.
- Contenu : inventaire, procédures, comptes, contrats et historique des incidents dans un format exploitable par un tiers.
- Compris dans la redevance : la tenue à jour du plan et dix jours d’assistance en fin de contrat.
- Facturé à l’unité d’œuvre : toute assistance au-delà de dix jours.`,
  },
  'Organisation et gouvernance': {
    content: `## Instances
- Comité de pilotage : trimestriel. Arbitrages, engagements, plan de progrès et budget.
- Comité opérationnel : mensuel. Indicateurs, incidents majeurs, changements à venir.
- Point de campagne : hebdomadaire du 15 juin au 30 août. État des 7 applications critiques et des effectifs.
- Côté coopérative : responsable informatique, responsable des applications, acheteur
- Côté cabinet : responsable de service, directeur de compte, référent sécurité`,
  },
  'Présentation de l’équipe et CV': {
    content: `## Équipe proposée
- Responsable de service : présent deux jours par semaine à Brévanne, 13 ans d’exploitation de systèmes industriels.
- Référent bases de données : certifié Oracle, administre 40 bases pour trois clients.
- Référent applicatif : huit ans sur Oracle E-Business Suite, dont deux montées de version.
- Référent sécurité : pilote les correctifs et la revue des droits.
- Coordinateur de campagne : planifie la présence 24 heures sur 24 et tient le journal de campagne.`,
  },
  'Analyse des risques': {
    content: `- Documentation incomplète : reconstitution prioritaire des 7 applications critiques, contrôle en semaine 9, porteur responsable de service.
- Sortant peu disponible : calendrier d’ateliers signé avant le démarrage, alerte à la coopérative au premier atelier manqué, porteur directeur de compte.
- Volume de demandes inconnu : mesure pendant trois mois puis régularisation, porteur responsable de service.
- Pic de campagne : effectifs planifiés avant le 30 avril et exercice de bascule en mai, porteur coordinateur de campagne.`,
  },
  'Engagement environnemental': {
    content: `- Déplacements : responsable de service basé à 40 km de Brévanne, autres interventions à distance.
- Serveurs : relevé semestriel des machines sous-utilisées, proposition d’arrêt ou de regroupement.
- Insertion : 5 % des heures de support de niveau 2 confiées à un parcours d’alternance, suivi en comité de pilotage.`,
  },
  'Contrôle de recevabilité': {
    content: `Certificat ISO 20000 en cours de validité joint au dossier. Prise en charge, redevance récurrente et unités d’œuvre chiffrées dans trois tableaux distincts. Remise prévue par courriel sécurisé avant le ${L(d.due)} à 16 h, avec un essai d’envoi la veille.`,
  },
  'Synthèse exécutive': {
    content: `- Campagne de collecte : la coopérative Agri-Brévanne est couverte 24 heures sur 24 du 15 juin au 30 août, avec des effectifs planifiés avant le 30 avril.
- Prise en charge : trois mois, avec les 7 applications critiques documentées et testées avant tout transfert de responsabilité.
- Résultat mesuré : de 410 à 330 incidents par mois en un an, engagement suivi dans ServiceNow.
- Prix lisible : transition, redevance et unités d’œuvre séparées, volumes révisables selon une règle écrite.`,
  },
});

export const vauclairTexts = (): Record<string, Text> => ({
  'Questions au client et hypothèses retenues': {
    content: `Deux contradictions entre le cahier des charges et l’annexe 3 appellent une réponse de la Régie.

- Délai de rétablissement : 4 heures au chapitre 3, 8 heures dans l’annexe 3. Nous retenons 4 heures tant que la Régie n’a pas tranché.
- Disponibilité : 99,5 % au chapitre 4, 99,9 % dans l’annexe 3. Nous retenons 99,9 %.
- Volume d’incidents : absent du dossier. Le support est chiffré sur une hypothèse à confirmer.
- Correction des anomalies mineures : « meilleurs délais » n’est pas mesurable. Nous proposons 20 jours ouvrés.`,
  },
  'Compréhension du contexte et des enjeux': {
    content: `La Régie des Transports de Vauclair entretient 84 rames, 390 bus et 1 260 équipements de voie avec 620 techniciens répartis sur 5 dépôts. Chaque intervention est préparée sur papier puis ressaisie le lendemain dans Carl Source.

Cette ressaisie mobilise 11 équivalents temps plein. Elle retarde surtout de 26 heures l’état du parc : les responsables de dépôt affectent leurs équipes à partir d’une situation de la veille.

Les travaux de nuit en tunnel, sans réseau, imposent un fonctionnement autonome du terminal pendant toute la vacation.`,
  },
  'Objectifs et indicateurs de résultat': {
    content: `- Suppression de la ressaisie : compte rendu disponible dans Carl Source moins de 15 minutes après la synchronisation.
- Immobilisation du matériel roulant : baisse de 20 % dans les 18 mois, mesurée par rapport aux six mois qui précèdent le pilote.
- Fiabilité de l’historique : moins de 1 % de comptes rendus rejetés par la GMAO.`,
  },
  'Conception de l’application mobile': {
    content: `## Parcours du technicien
1. Prise de poste (au dépôt) : chargement des interventions, des gammes et des plans de la vacation
2. Intervention (jusqu’à 8 heures sans réseau) : lecture du QR code ou de l’étiquette NFC, gamme guidée, photos et note vocale
3. Clôture (sur place) : points de contrôle obligatoires et signature
4. Synchronisation (au retour du réseau) : envoi par lots, reprise automatique après coupure

## Règles de synchronisation
- Conflits : arbitrés champ par champ selon l’horodatage du terminal, avec file d’attente pour les cas ambigus.
- Doublons : évités par un identifiant généré sur le terminal à l’ouverture de l’intervention.
- Perte du terminal : base locale chiffrée, effacement à distance depuis la console de gestion de flotte.
- Choix technique : développement avec Flutter, une seule base de code pour les deux systèmes mobiles du parc.`,
    rework: 'La technologie retenue n’apparaît pas, alors qu’elle conditionne la charge et les compétences à réunir.',
  },
  'Réponse fonctionnelle': {
    content: `## Portail des responsables de dépôt
- Planning par équipe : modifiable par glisser-déposer, avec contrôle des habilitations et des temps de repos.
- Alertes : notification en moins d’une minute lorsqu’une intervention critique dépasse sa durée prévue.
- Exports : comptes rendus en PDF et en tableur, par intervention, par équipement ou par période.
- Gammes : modification par la Régie sans développement, avec validation et historique des versions.`,
    state: 'soumis',
  },
  'Architecture de données et restitutions': {
    content: `Dans un contexte où la donnée est au cœur de la transformation des entreprises, notre approche robuste permet de valoriser l’ensemble des informations disponibles.

Notre solution clé en main fournit des tableaux de bord performants et une vision à 360 degrés du parc. Les indicateurs seront garantis à 100 % à jour.`,
    state: 'soumis',
    origin: 'claude',
  },
  'Matrice des flux et principes d’intégration': {
    content: `## Vue des flux
- Terminaux et portail : application mobile, portail de dépôt
- Services d’échange : contrôle des messages, file d’attente, reprise sur erreur
- Plateforme d’API de la Régie : point de passage unique
- Systèmes de la Régie (externe) : GMAO Carl Source, SIG ArcGIS, SAP S/4HANA

## Règles d’échange
- Carl Source : interventions et comptes rendus, dans les deux sens, toutes les 5 minutes.
- ArcGIS : localisation des équipements, en lecture, une fois par nuit.
- SAP S/4HANA : disponibilité et réservation des pièces, à la demande.
- Indisponibilité d’un système : messages conservés 72 heures et rejoués dans l’ordre.`,
    state: 'soumis',
  },
  'Fiches de référence': {
    content: `Trois références proposées, sous réserve de l’accord écrit des clients. [à compléter : référence dans le transport de moins de 5 ans]`,
    state: 'brouillon',
  },
  'Organisation et gouvernance': {
    content: `## Instances
- Comité de pilotage : mensuel. Arbitrages, budget, risques majeurs.
- Comité opérationnel : hebdomadaire. Avancement des lots et points bloquants.`,
    state: 'brouillon',
  },
});

export const meridiaTexts = (d: { start: Day; live: Day }): Record<string, Text> => ({
  'Questions au client et hypothèses retenues': {
    content: `- Paiement en ligne : le contrat avec l’établissement de paiement est souscrit par Habitat Meridia.
- Envoi des SMS : coût refacturé au réel, estimé sur 41 000 locataires et deux envois par mois.
- Version simplifiée : proposée en option, hors du prix forfaitaire.`,
  },
  'Compréhension du contexte et des enjeux': {
    content: `Habitat Meridia loge 41 000 personnes dans 18 400 logements. L’extranet de 2014 n’est utilisé que par 22 % des locataires. Le centre de relation traite 5 200 appels par mois, dont la moitié concerne une facture ou une panne déjà signalée.

Ces appels viennent d’un manque d’information : le locataire ne sait pas où en est sa demande. Le suivi de l’intervention est donc la fonction qui pèse le plus sur l’objectif de baisse de 30 %.`,
  },
  'Objectifs et indicateurs de résultat': {
    content: `- Usage : 55 % de locataires connectés un an après l’ouverture, mesurés chaque mois par agence.
- Appels : baisse de 30 %, soit 1 560 appels de moins par mois, suivie par motif dans Salesforce.
- Délai d’information : statut d’une panne mis à jour moins de 10 minutes après son évolution dans Salesforce.`,
  },
  'Réponse fonctionnelle': {
    content: `## Fonctions du portail
- Factures et paiement : avis d’échéance, historique sur 24 mois, paiement par carte ou prélèvement.
- Pannes : déclaration guidée avec photos, suivi en quatre étapes jusqu’à la clôture, possibilité de contester la clôture.
- Attestation d’assurance : dépôt, contrôle de la date et relances à 30, 15 et 5 jours.
- Quittances : export PDF, à l’unité ou par année.
- Espace des agences : publication d’une information par résidence, avec date de fin d’affichage.
- Accessibilité : contrôle RGAA niveau AA à la fin de chaque itération et audit externe avant l’ouverture.`,
  },
  'Matrice des flux et principes d’intégration': {
    content: `## Vue d’ensemble de l’architecture
- Usages : portail locataire, espace des agences
- Services : authentification, demandes, paiement, notifications
- Échanges : connecteurs, file d’attente, reprise sur erreur
- Systèmes du client (externe) : Salesforce, SAP S/4HANA

## Règles d’échange
- Salesforce : demandes et statuts, dans les deux sens, à chaque évènement.
- SAP S/4HANA : comptes et échéances, en lecture toutes les heures ; paiements transmis à la confirmation.
- Panne d’un système : les demandes sont conservées 48 heures et rejouées dans l’ordre.`,
    rework: 'Le comportement en cas de panne d’un système tiers fait partie des critères de la tâche et n’est pas décrit.',
  },
  'Dossier d’architecture de la réponse': {
    content: `- Hébergement : AWS, région de Paris, trois environnements séparés par compte.
- Application : conteneurs managés, montée en charge automatique autour du 5 de chaque mois, date d’échéance des loyers.
- Données : PostgreSQL managé, réplication dans une seconde zone, sauvegarde quotidienne conservée 35 jours.
- Alternative écartée : hébergement sur serveurs virtuels, moins coûteux de 8 % mais sans montée en charge automatique.`,
    rework: 'Aucune alternative n’est comparée. Indiquer ce qui a été écarté, à quel coût et pour quelle raison.',
  },
  'Plateforme d’hébergement et reprise d’activité': {
    content: `- Environnements : recette, préproduction et production, construits par le même code.
- Reprise : bascule dans la seconde zone en moins d’une heure, exercice semestriel.
- Coût d’exploitation : estimé à 1 900 € par mois pour 23 000 comptes actifs, relevé chaque mois.`,
  },
  'Dispositif de sécurité et de conformité': {
    content: `- Connexion : mot de passe et code à usage unique par SMS ou courriel, blocage après cinq essais.
- Données personnelles : analyse d’impact menée dans les six premières semaines, avec le délégué à la protection des données.
- Durées de conservation : photos de pannes supprimées 12 mois après la clôture.
- Contrôles : analyse automatique du code à chaque livraison, correction des failles critiques en 72 heures.`,
  },
  'Stratégie de recette': {
    content: `1. Tests automatisés (à chaque livraison) : règles de gestion et échanges
2. Recette par itération (toutes les trois semaines) : deux référents d’agence, une demi-journée
3. Recette générale (trois semaines) : 40 locataires volontaires et les 7 agences
4. Ouverture (après accord) : aucune anomalie bloquante, moins de cinq anomalies majeures`,
  },
  'Plan de déploiement et d’accompagnement': {
    content: `- Agence pilote : une agence de 2 600 logements ouvre six semaines avant les autres.
- Formation : 85 agents en huit sessions d’une demi-journée, avec un support par fonction.
- Locataires : campagne par courrier, affichage en hall et aide à la première connexion en agence.`,
  },
  'Engagements de service et dispositif de support': {
    content: `- Disponibilité : 99,5 % par mois, mesurée par une sonde externe.
- Incident bloquant : prise en charge en moins d’une heure, rétablissement en moins de 8 heures.
- Garantie : 6 mois, anomalies majeures corrigées en 5 jours ouvrés.`,
  },
  'Organisation et gouvernance': {
    content: `## Instances
- Comité de pilotage : mensuel. Avancement, budget, décisions de périmètre.
- Revue d’itération : toutes les trois semaines. Démonstration et recette des fonctions livrées.
- Côté client : direction de la relation locataires, direction informatique, deux référents d’agence
- Côté cabinet : chef de projet, architecte, référent accessibilité`,
  },
  'Présentation de l’équipe et CV': {
    content: `## Équipe proposée
- Chef de projet : neuf ans de portails clients, présent chaque semaine au siège.
- Architecte : responsable des échanges avec Salesforce et SAP.
- Référent accessibilité : contrôle RGAA et formation des développeurs.`,
  },
  'Méthode de réalisation': {
    content: `1. Cadrage (4 semaines) : parcours, maquettes et contrats d’échange validés
2. Réalisation (16 semaines) : cinq itérations de trois semaines, chacune livrée en recette
3. Pilote (6 semaines) : une agence, mesure de l’usage et corrections
4. Généralisation (2 semaines) : ouverture aux six autres agences`,
  },
  'Planning détaillé': {
    content: `Ouverture prévue avant le ${L(d.live)}, avec deux semaines de marge après la généralisation. Le démarrage du ${L(d.start)} suppose une notification quinze jours plus tôt.`,
  },
  'Analyse des risques': {
    content: `- Qualité des comptes dans SAP : contrôle sur un échantillon de 500 comptes pendant le cadrage, porteur chef de projet.
- Faible adhésion des locataires : aide à la première connexion en agence, seuil d’alerte à 35 % après trois mois, porteur direction de la relation locataires.`,
  },
  'Engagement environnemental': {
    content: `- Sobriété : poids de page inférieur à 500 ko, contrôlé à chaque livraison.
- Hébergement : arrêt des environnements de recette la nuit et le week-end.`,
  },
  'Contrôle de recevabilité': {
    content: `Toutes les pièces demandées sont réunies : mémoire technique, décomposition du prix, attestations et références. Dépôt prévu la veille de la date limite.`,
  },
  'Synthèse exécutive': {
    content: `- Suivi des pannes : la moitié des appels reçus par Habitat Meridia porte sur une demande déjà signalée. Le portail affiche chaque changement de statut en moins de 10 minutes.
- Agence pilote : six semaines d’usage réel avant la généralisation.
- Accessibilité contrôlée : RGAA niveau AA vérifié à chaque itération et confirmé par un audit externe.`,
  },
});

export const solenneTexts = (): Record<string, Text> => ({
  'Questions au client et hypothèses retenues': {
    content: `- Astreinte : non mentionnée dans la demande. Nous retenons une mission sans astreinte.
- Présence à Lyon : trois jours par semaine pour l’architecte, deux jours pour les ingénieurs.`,
  },
  'Fiche de mission validée': {
    content: `La Banque Solenne accueille 40 applications sur sa plateforme Kubernetes en douze mois, avec une équipe de 9 personnes.

- Architecte : AWS et Kubernetes indispensables, expérience bancaire exigée. La capacité à accompagner les équipes applicatives départage les candidats.
- Ingénieurs DevOps : GitLab CI et Terraform indispensables. ArgoCD est un avantage réel, la banque l’utilise déjà.
- Plafonds confirmés par téléphone : 900 € et 650 € par jour.`,
  },
  'Contrôle de recevabilité': {
    content: `Deux profils au plus par poste, charte de confidentialité signée avant l’arrivée, disponibilité confirmée par écrit pour chaque candidature.`,
  },
});

/** Dossier volontairement fragile : il sert à montrer ce que relève l'audit. */
export const saoneTexts = (): Record<string, Text> => ({
  'Questions au client et hypothèses retenues': {
    content: `- Constructeurs : le nombre de modèles de bornes n’est pas précisé. Nous retenons trois constructeurs.
- Volume d’incidents : absent du dossier, à confirmer par le syndicat.`,
  },
  'Compréhension du contexte et des enjeux': {
    content: `Dans un monde en constante évolution, la mobilité électrique constitue un véritable levier pour les territoires. Fort de notre expérience reconnue, nous sommes le partenaire de confiance des collectivités.

Énergies de Saône-Vive exploite 460 bornes de recharge et souhaite améliorer la satisfaction de ses usagers.`,
  },
  'Objectifs et indicateurs de résultat': {
    content: `- Détection : panne signalée en moins de 10 minutes.
- Indisponibilité moyenne : ramenée de 41 à 12 heures.`,
  },
  'Réponse fonctionnelle': {
    content: `- Collecte : état des 640 bornes relevé toutes les 5 minutes.
- Alertes : l’exploitant reçoit une notification dès qu’une borne ne répond plus à deux relevés successifs.
- Portail des communes : disponibilité et consommation par borne, export au format tableur.
- Données ouvertes : publication quotidienne, sans donnée personnelle.`,
  },
  'Architecture de données et restitutions': {
    content: `Les tableaux de bord sur la disponibilité, la consommation et les recettes sont alimentés toutes les 5 minutes. Les relevés sont conservés 24 mois en détail, puis agrégés par jour. Les données sont stockées dans une base MongoDB hébergée sur Azure.`,
  },
  'Matrice des flux et principes d’intégration': {
    content: `- ServiceNow : création et suivi des interventions. Pour les historiques, une lecture directe dans la base ServiceNow est prévue chaque nuit.
- Bornes : protocole OCPP, un canal par borne.`,
  },
  'Dossier d’architecture de la réponse': {
    content: `- Hébergement : AWS, région de Paris, certifié ISO 27001.
- Base applicative : PostgreSQL managé, répliqué dans une seconde zone.
- Collecte : file d’attente absorbant 640 messages toutes les 5 minutes.`,
  },
  'Plateforme d’hébergement et reprise d’activité': {
    content: `La plateforme est hautement disponible et garantit une continuité totale du service, sans aucune interruption.`,
  },
  'Dispositif de sécurité et de conformité': {
    content: `- Test d’intrusion : confié à un organisme indépendant, six semaines avant la mise en production.
- Données personnelles : identifiants de badge pseudonymisés, durée de conservation de 13 mois.`,
  },
  'Engagements de service et dispositif de support': {
    content: `La disponibilité proposée est de 99,5 % par mois. Un incident bloquant est rétabli en moins de 6 heures.`,
  },
  'Organisation et gouvernance': {
    content: `Une équipe passionnée et hautement qualifiée accompagne le syndicat avec un suivi personnalisé et de manière proactive.`,
  },
  'Méthode de réalisation': {
    content: `1. Cadrage (3 semaines) : raccordement de dix bornes de chaque constructeur
2. Réalisation (12 semaines) : quatre itérations
3. Déploiement (5 semaines) : raccordement par lots de 130 bornes`,
  },
});
