/**
 * Dossier de consultation fictif, absent du jeu de démonstration : il sert à éprouver l'application sur un texte qu'elle n'a jamais vu.
 * La ville, les personnes et les chiffres sont inventés.
 */
import type { Block } from '@engine/documents/docx-writer.ts';
import { formatDay, type Day } from '@shared/dates.ts';

const L = (d: Day) => formatDay(d, 'long'), p = (text: string): Block => ({ t: 'p', text }), h1 = (text: string): Block => ({ t: 'h1', text }), h2 = (text: string): Block => ({ t: 'h2', text }), li = (...items: string[]): Block[] => items.map((text) => ({ t: 'li', text }));
export interface TenderDates { questions: Day; due: Day; defense: Day; start: Day; live: Day }
export function saintAubrac(d: TenderDates): { fileName: string; title: string; blocks: Block[] }[] {
  return [
    { fileName: 'CCTP_Portail_famille.docx', title: 'Portail famille, cahier des clauses techniques', blocks: [
      { t: 'title', text: 'Refonte du portail famille' }, { t: 'subtitle', text: 'Ville de Saint-Aubrac. Marché 2027-DSI-08. Cahier des clauses techniques particulières' },
      h1('Présentation'),
      p('La Ville de Saint-Aubrac compte 48 000 habitants. Sa direction de l’éducation gère 23 écoles, 14 centres de loisirs et 9 crèches, fréquentés par 6 800 enfants.'),
      p('Le portail actuel, mis en ligne en 2014, n’est plus maintenu par son éditeur depuis l’été dernier. Les familles y accèdent mal depuis un téléphone et 38 % des inscriptions sont encore traitées au guichet.'),
      p('La Ville souhaite un portail unique qui couvre l’inscription, la réservation, la facturation et le paiement des activités périscolaires.'),
      { t: 'break' }, h1('Besoins fonctionnels'), h2('Espace des familles'),
      ...li(
        'Les familles doivent pouvoir inscrire leurs enfants aux activités et déposer les pièces justificatives en ligne.',
        'La réservation et l’annulation d’un repas doivent être possibles jusqu’à la veille à 10 heures.',
        'Le portail doit proposer le paiement en ligne par carte bancaire et par prélèvement, conformément aux règles de la comptabilité publique.',
        'Une notification devra être adressée aux parents lorsqu’un dossier est incomplet.',
        'Les parents séparés disposeront chacun d’un accès distinct au dossier de l’enfant.',
      ),
      h2('Espace des agents'),
      ...li(
        'Les agents doivent disposer d’un tableau de bord des dossiers à instruire, avec relance automatique des familles.',
        'Le logiciel doit calculer le tarif selon le quotient familial et éditer la facture mensuelle.',
        'Un export comptable vers Ciril Finances est attendu chaque mois.',
        'La possibilité de dématérialiser le pointage en crèche sur tablette serait appréciée.',
      ),
      { t: 'break' }, h1('Exigences techniques'),
      p('La solution sera hébergée en France, dans un centre de données certifié ISO 27001. L’hébergement et l’exploitation sont à la charge du titulaire pendant toute la durée du marché.'),
      p('L’authentification des usagers doit s’appuyer sur FranceConnect. Celle des agents repose sur l’annuaire Active Directory de la Ville.'),
      p('Le portail doit respecter le RGAA, niveau AA, et rester utilisable sur téléphone.'),
      p('Trois environnements sont demandés : intégration, préproduction et production.'),
      p('Le titulaire reprendra les données de 5 200 familles issues du logiciel actuel. Leur qualité n’a pas fait l’objet d’un audit.'),
      p('Les traitements portent sur des données relatives à des mineurs, dont des informations de santé (allergies, régimes). Une analyse d’impact est à remettre avant la mise en production.'),
      h1('Niveaux de service'),
      { t: 'table', head: ['Priorité', 'Définition', 'Prise en charge', 'Rétablissement'], rows: [['Bloquante', 'Portail ou paiement indisponible', '30 minutes', '4 heures'], ['Majeure', 'Fonction essentielle dégradée', '2 heures', '1 jour ouvré'], ['Mineure', 'Gêne sans incidence sur l’usage', '1 jour ouvré', '10 jours ouvrés']] },
      p('La disponibilité mensuelle du portail ne peut être inférieure à 99,5 %. En cas de manquement, une pénalité de 2 % du montant mensuel s’applique par tranche de 0,1 point.'),
      h1('Déploiement'),
      p(`Le démarrage est prévu le ${L(d.start)} et l’ouverture aux familles le ${L(d.live)}, avant la campagne d’inscription.`),
      p('Le titulaire formera 60 agents et assurera une assistance renforcée pendant les trois premières semaines.'),
    ] },
    { fileName: 'Reglement_de_consultation.docx', title: 'Règlement de la consultation', blocks: [
      { t: 'title', text: 'Règlement de la consultation' }, { t: 'subtitle', text: 'Ville de Saint-Aubrac. Marché 2027-DSI-08' },
      h1('Conditions de participation'),
      p(`Les questions sont à déposer sur la plateforme avant le ${L(d.questions)} à 17h00.`),
      p(`Les offres sont remises au plus tard le ${L(d.due)} à 12h00. Tout pli arrivé hors délai est éliminé.`),
      p(`Les candidats retenus seront auditionnés le ${L(d.defense)}.`),
      p('Le candidat joint au moins deux références de portail famille en service dans une collectivité de plus de 20 000 habitants. L’absence de référence conforme entraîne le rejet de l’offre.'),
      h1('Jugement des offres'),
      { t: 'table', head: ['Critère', 'Pondération'], rows: [['Prix des prestations', '40 %'], ['Valeur technique', '45 %'], ['Délai et organisation', '15 %']] },
      p('Le mémoire technique ne dépasse pas 40 pages, annexes comprises. Il comporte un planning détaillé, la composition de l’équipe et un plan de reprise des données.'),
      p('Le marché est conclu pour une durée de 48 mois. Son montant maximum est fixé à 420 000 € HT.'),
    ] },
  ];
}
