/** Valeurs lues dans un dossier : une durée, un engagement ou un montant mal lu fausse le prix et l'audit. */
import { describe, expect, it } from 'vitest';
import { budgetIn, contractLength, coverage, durations, slaValues, volumesIn, weaker } from '@engine/analysis/values.ts';
import { normalize } from '@engine/text.ts';
import { dayOf, parisToIso, timeOf } from '@shared/dates.ts';

const sla = (s: string) => slaValues(normalize(s)).map((v) => `${v.metric} ${v.scope} ${v.value}${v.unit}`),
  vol = (s: string) => volumesIn(s).map((v) => `${v.driver} ${v.min ? `${v.min}-` : ''}${v.value}`);

describe('engagements de service', () => {
  it.each([
    [
      'Un incident bloquant doit être pris en charge en moins d’une heure et rétabli en moins de 8 heures.',
      ['prise_en_charge bloquant 1h', 'retablissement bloquant 8h'],
    ],
    ['L’incident est rétabli en 4 heures et pris en charge en 30 minutes.', ['retablissement global 4h', 'prise_en_charge global 30min']],
    ['Un incident majeur est rétabli en 8 heures, un incident bloquant en 4 heures.', ['retablissement majeur 8h', 'retablissement bloquant 4h']],
    [
      'Le délai de rétablissement d’un incident bloquant est de 2 heures, celui d’un incident majeur de 8 heures.',
      ['retablissement bloquant 2h', 'retablissement majeur 8h'],
    ],
    [
      'Le rétablissement intervient en 4 heures et la prise en charge en 30 minutes pour un incident bloquant.',
      ['retablissement bloquant 4h', 'prise_en_charge bloquant 30min'],
    ],
    ['Un incident mineur est rétabli en 3 jours ouvrés.', ['retablissement mineur 3jo']],
    ['Bloquante | Prise en charge : 30 minutes | Rétablissement : 4 heures', ['prise_en_charge bloquant 30min', 'retablissement bloquant 4h']],
    [
      'En cas de sinistre, le service est rétabli en 4 heures, avec une perte de données d’une heure au plus.',
      ['rto sinistre 4h', 'rpo sinistre 1h'],
    ],
    ['Le plan de reprise garantit un RTO de quatre (4) heures et un RPO de 15 minutes.', ['rto sinistre 4h', 'rpo sinistre 15min']],
    ['Le taux de disponibilité mensuel de la solution doit être d’au moins 99,5 %.', ['disponibilite global 99.5%']],
    ['La disponibilité visée est de 100 % pendant les heures de consultation.', ['disponibilite global 100%']],
    ['La disponibilité du directeur de projet est de 50 % pendant la conception.', []],
    ['Le support est ouvert de 8 h à 18 h ; un incident bloquant est pris en charge en 1 h 30.', ['prise_en_charge bloquant 1.5h']],
    ['La période de prise en charge du service dure 60 jours.', []],
  ])('%s', (s, out) => {
    expect(sla(s)).toEqual(out);
  });

  it('compare des heures, des heures ouvrées et des jours ouvrés', () => {
    const v = (s: string) => durations(normalize(s))[0]!,
      cmp = (a: string, b: string) => weaker('retablissement', v(a), v(b));
    expect(cmp('8 heures', '8 heures')).toBeNull();
    expect(cmp('8 heures', '6 heures')).toBeNull();
    expect(cmp('4 heures', '12 heures')).toBe('oui');
    expect(cmp('8 heures', '8 heures ouvrées')).toBe('base');
    expect(cmp('24 heures', '3 jours ouvrés')).toBe('oui');
    expect(cmp('8 heures ouvrées', '1 jour ouvré')).toBeNull();
    expect(cmp('2 jours ouvrés', '48 heures')).toBeNull();
    expect(cmp('30 minutes', '1 heure ouvrée')).toBe('oui');
    expect(cmp('4 heures', '30 minutes')).toBeNull();
    expect(weaker('disponibilite', { value: 99.5, unit: '%' }, { value: 99, unit: '%' })).toBe('oui');
    expect(weaker('disponibilite', { value: 99.5, unit: '%' }, { value: 100, unit: '%' })).toBeNull();
  });
  it('mesure la plage de service en heures par semaine', () => {
    const h = (s: string) => coverage(normalize(s))?.hours;
    expect([
      h('Le support est assuré de 8 h à 18 h du lundi au vendredi.'),
      h('Plage de service : 6h-23h du lundi au samedi'),
      h('Le service est rendu 24 h sur 24.'),
      h('de 7 h à 22 h, 7 jours sur 7'),
    ]).toEqual([50, 102, 168, 105]);
  });
});

describe('volumes', () => {
  it.each([
    ['Le périmètre comprend 140 serveurs virtuels et 26 applications.', ['serveurs 140', 'applications 26']],
    ['Le nombre de serveurs est estimé à 140, hors 60 serveurs de développement.', ['serveurs 140']],
    ['Le centre de services traite de 80 à 120 incidents par mois.', ['incidents_mois 80-120']],
    ['Le portail s’adresse à une population comprise entre 200 et 350 agents.', ['utilisateurs 200-350']],
    ['La solution devra supporter 350 utilisateurs simultanés.', ['autre:utilisateurs-simultanes 350']],
    ['Le volume est de 1 800 tickets par an et de 12 incidents par semaine.', ['demandes_mois 150', 'incidents_mois 52']],
    ['La reprise porte sur 2 à 3 millions d’examens.', ['enregistrements 2000000-3000000']],
    ['Applications critiques | 9', ['applications_critiques 9']],
    ['Élément : Incidents par mois | Quantité : 230', ['incidents_mois 230']],
    ['Le titulaire reprendra les données de 5 200 familles.', ['enregistrements 5200']],
    ['La solution couvre 8 sites et 140 serveurs.', ['sites 8', 'serveurs 140']],
    ['Le périmètre comprend 26 applications, dont 5 critiques.', ['applications 26', 'applications_critiques 5']],
    ['Une astreinte est tenue en dehors de cette plage pour les 5 applications critiques.', ['applications_critiques 5']],
    ['Le titulaire reprendra 9 années d’historique, soit environ 16 500 escales.', ['enregistrements 16500']],
  ])('%s', (s, out) => {
    expect(vol(s)).toEqual(out);
  });
});

describe('durée du contrat', () => {
  it.each([
    ['Le marché est conclu pour une durée de 4 ans fermes.', 48, 0],
    ['Le contrat est conclu pour 36 mois, reconductible une fois douze mois.', 36, 12],
    ['Marché d’un an ferme, renouvelable trois fois.', 12, 36],
    ['La durée du marché est de trois (3) ans à compter de la notification.', 36, 0],
    ['Le marché débute le 3 mai 2027 pour une durée de 4 ans.', 48, 0],
    ['Les prestations se déroulent du 3 mai 2027 au 30 avril 2031.', 48, 0],
    ['L’accord-cadre est conclu pour une durée maximale de quatre ans, reconductions comprises.', 48, 0],
    ['Le marché est conclu pour une période de deux ans, tacitement reconductible par périodes d’un an.', 24, 12],
  ])('%s', (s, months, renewal) => {
    expect(contractLength(s)).toEqual({ months, renewal });
  });
  it.each([
    'Le contrat actuel se termine dans 7 mois.',
    'La garantie est de 12 mois à compter de la réception du marché.',
    'Une expérience de 5 ans est exigée pour ce marché.',
    'Les données du contrat sont conservées pendant 10 ans.',
    'La mise en service intervient dans un délai de 6 mois après la signature du contrat.',
  ])('%s', (s) => {
    expect(contractLength(s)).toBeNull();
  });
});

describe('budget', () => {
  it.each([
    ['Le budget maximum est de 1,2 M€ TTC.', { value: 1_000_000, written: 1_200_000, basis: 'ttc', yearly: false }],
    ['Le budget est compris entre 800 k€ et 1 M€ HT.', { value: 1_000_000, written: 1_000_000, basis: 'ht', min: 800_000, yearly: false }],
    ['L’enveloppe se situe entre 800 et 900 k€.', { value: 900_000, written: 900_000, basis: null, min: 800_000, yearly: false }],
    ['Le budget annuel est de 450 000 € HT pour une durée de 4 ans.', { value: 450_000, written: 450_000, basis: 'ht', yearly: true }],
    ['L’enveloppe est de 1,2 million d’euros HT.', { value: 1_200_000, written: 1_200_000, basis: 'ht', yearly: false }],
    [
      'Le budget informatique du groupe est de 38 M€ par an, dont 2 M€ pour ce projet.',
      { value: 2_000_000, written: 2_000_000, basis: null, yearly: false },
    ],
    ['L’enveloppe de 600 000 € HT ne peut être dépassée.', { value: 600_000, written: 600_000, basis: 'ht', yearly: false }],
  ])('%s', (s, out) => {
    expect(budgetIn(normalize(s))).toEqual(out);
  });
  it.each([
    'Le montant maximum des pénalités est de 60 000 €.',
    'Le budget informatique du groupe est de 38 M€ par an.',
    'Le client réalise un chiffre d’affaires de 90 M€.',
  ])('%s', (s) => {
    expect(budgetIn(normalize(s))).toBeNull();
  });
});
it('convertit l’heure de Paris, nuits de changement d’heure comprises', () => {
  // Aucune conversion ne s'écarte de ce que l'horloge affiche, minute par minute, sur les deux nuits de 2027.
  for (const day of ['2027-03-27', '2027-03-28', '2027-03-29', '2027-10-30', '2027-10-31', '2027-11-01'])
    for (let m = 0; m < 1440; m += 5) {
      const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      if (day === '2027-03-28' && m >= 120 && m < 180) continue;
      const iso = parisToIso(day, time);
      expect(`${dayOf(iso)} ${timeOf(iso)}`).toBe(`${day} ${time}`);
    }
  expect(parisToIso('2027-10-31', '02:30')).toBe('2027-10-31T00:30:00.000Z');
  expect(parisToIso('2027-10-31', '03:00')).toBe('2027-10-31T02:00:00.000Z');
  expect(parisToIso('2027-03-28', '02:30')).toBe('2027-03-28T01:30:00.000Z');
  expect(parisToIso('2027-03-28', '01:30')).toBe('2027-03-28T00:30:00.000Z');
});
it('ramène au mois un volume constaté sur une année, sans compter quelques incidents marquants', () => {
  const of = (s: string) => Object.fromEntries(volumesIn(s).map((v) => [v.driver, v.value]));
  expect(of('En 2026, le centre de services a traité 4 320 incidents et 7 800 demandes de service.')).toMatchObject({
    incidents_mois: 360,
    demandes_mois: 650,
  });
  expect(of('Sur les douze derniers mois, 2 400 tickets ont été ouverts.')).toMatchObject({ demandes_mois: 200 });
  expect(of('En 2026, trois incidents majeurs ont été relevés.').incidents_mois).toBeUndefined();
  expect(of('En 2026, 300 incidents par mois ont été traités.')).toMatchObject({ incidents_mois: 300 });
});
