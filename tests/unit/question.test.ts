/** Lecture d'une question et contrôle de ce qu'un modèle écrit. */
import { describe, expect, it } from 'vitest';
import { faithful, unsupported } from '../../src/engine/evidence.ts';
import {
  aboutUs,
  answering,
  countAsked,
  dateAsked,
  durationAsked,
  keywords,
  mentions,
  quantifies,
  sameWord,
  saidIn,
} from '../../src/engine/question.ts';

const words = (q: string) => keywords(q).map((k) => k.text);
describe('ce que cherche une question', () => {
  it('garde les mots porteurs, et reconnaît sigles et noms propres', () => {
    expect(words('Le client autorise-t-il la sous-traitance ?')).toEqual(['sous-traitance']);
    expect(words('Où sont hébergées les données ?')).toEqual(['hébergées', 'données']);
    expect(keywords('Avons-nous une référence SAP S/4HANA ?').map((k) => [k.text, k.named])).toEqual([
      ['référence', false],
      ['SAP', true],
      ['S/4HANA', true],
    ]);
  });
  it('rapproche les formes d’un mot, sans confondre deux mots voisins', () => {
    expect(sameWord('hebergees', 'hebergement')).toBe(true);
    expect(sameWord('certifies', 'certification')).toBe(true);
    expect(sameWord('visite', 'visent')).toBe(false);
    expect(sameWord('techniciens', 'technique')).toBe(false);
    const k = keywords('la sous-traitance')[0]!;
    expect(mentions(k, saidIn('Le recours à un sous-traitant est admis.'))).toBe(true);
    expect(mentions(k, saidIn('Avant tout traitement des données.'))).toBe(false);
    expect(mentions(keywords('S/4HANA')[0]!, saidIn('ERP SAP S4 HANA'))).toBe(true);
  });
  it('reconnaît une date, une durée, un compte, et une question sur nous', () => {
    expect(dateAsked('Quand démarre le projet ?')).toBe('demarrage');
    expect(dateAsked('Quelle est la date limite de remise ?')).toBe('remise');
    expect(dateAsked('Quel est le budget ?')).toBeNull();
    expect(durationAsked('Quelle est la durée du marché ?')).toBe(true);
    expect(countAsked('Combien de techniciens utilisent l’application ?')?.norm).toBe('techniciens');
    expect(countAsked('Quel est le budget ?')).toBeNull();
    expect(aboutUs('Sommes-nous certifiés HDS ?')).toBe(true);
    expect(aboutUs('Le client est-il certifié HDS ?')).toBe(false);
    const k = countAsked('Combien de techniciens ?')!;
    expect(quantifies(k, '620 techniciens interviennent sur 5 dépôts.')).toBe(true);
    expect(quantifies(k, 'Le technicien doit joindre des photos.')).toBe(false);
  });
  it('fait passer devant le texte qui porte le mot rare, et nomme les mots absents', () => {
    const { ranked, absent } = answering(keywords('Quelle pénalité pour la supervision et l’astreinte ?'), [
      { item: 'a', text: 'La supervision est continue.' },
      { item: 'b', text: 'Une pénalité de 500 € sanctionne la supervision défaillante.' },
      { item: 'c', text: 'La supervision couvre 40 serveurs.' },
    ]);
    expect(ranked[0]!.item).toBe('b');
    expect(absent.map((k) => k.norm)).toEqual(['astreinte']);
  });
});
describe('ce qu’un modèle écrit doit se retrouver dans ses lectures', () => {
  const seen = JSON.stringify({ remise: '2027-01-19T12:00:00Z', montant: 1284000, probabilite: 0.324, taux: 99.5 });
  it('accepte une date, un taux et un montant dits autrement', () =>
    expect(unsupported('Remise le 19 janvier 2027, 1,28 M€, 32 % de chances, disponibilité de 99,5 %. Restent 5 tâches [2].', seen)).toEqual([]));
  it('relève ce qui n’a été lu nulle part', () =>
    expect(unsupported('Remise le 20 janvier 2027 pour 2 M€, soit 45 % de marge sur 18 mois.', seen)).toEqual([
      '20 janvier 2027',
      '2 M€',
      '45 %',
      '18 mois',
    ]));
  it('refuse une reformulation qui change un nombre ou s’éloigne du texte', () => {
    const source = 'Les données de production sont conservées pendant dix ans dans l’Union européenne.';
    expect(faithful('Conserver les données dix ans', source)).toBe(true);
    expect(faithful('Conserver les données 10 ans', source)).toBe(true);
    expect(faithful('Conserver les données 12 ans', source)).toBe(false);
    expect(faithful('Chiffrement homomorphe des échanges', source)).toBe(false);
  });
});
