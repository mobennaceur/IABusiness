/** Formes d'écriture rencontrées dans des dossiers qui n'ont pas servi à régler la lecture : dates sans année ou placées avant leur libellé, tableaux à colonnes d'années, profils au métier inconnu, client nommé sans mot de tête. Les phrases sont inventées. */
import { describe, expect, it } from 'vitest';
import { buyerIn, subjectIn } from '../../src/engine/analysis/identity.ts';
import { analyzeByRules } from '../../src/engine/analysis/rules.ts';
import type { SourcePassage } from '../../src/engine/analysis/types.ts';
import { parseDocument, parseText } from '../../src/engine/documents/parse.ts';
import { extractMissions } from '../../src/engine/missions.ts';
import { writeWorkbook } from '../../src/engine/xlsx.ts';

type Row = string | [kind: SourcePassage['kind'], text: string];
const doc = (rows: Row[]): SourcePassage[] => {
  let section: string | null = null;
  return rows.map((r, i) => {
    const [kind, text] = typeof r === 'string' ? (['texte', r] as const) : r;
    if (kind === 'titre') section = text;
    return { id: `p${i}`, versionId: 'v1', document: 'Dossier', page: 1, section, kind, text };
  });
};
const read = (rows: Row[], serviceType = 'mco') =>
  analyzeByRules(doc(rows), { serviceType, consultationType: 'RFP', clientName: '', affairName: '' } as any);
const facts = (rows: Row[], serviceType?: string) => read(rows, serviceType).findings.filter((f) => f.nature === 'fait');
const dates = (rows: Row[]) => facts(rows).flatMap((f) => (f.value?.kind === 'date' ? [`${f.value.role} ${f.value.day}`] : []));
const volumes = (rows: Row[]) => facts(rows).flatMap((f) => (f.value?.kind === 'volume' ? [f.title.replace(/[\u202f\u00a0]/g, ' ')] : []));
const kinds = (rows: Row[], text: string) =>
  facts(rows)
    .filter((f) => f.excerpt?.includes(text))
    .map((f) => `${f.category}/${f.obligation}`);

describe('échéances écrites autrement', () => {
  it('date placée avant son libellé', () =>
    expect(
      dates([
        ['titre', 'Calendrier'],
        ['liste', '18 mars 2027 : remise des propositions'],
        ['liste', '6 avril 2027 : soutenances'],
      ]),
    ).toEqual(expect.arrayContaining(['remise 2027-03-18', 'soutenance 2027-04-06'])));
  it('année absente, déduite des dates voisines', () =>
    expect(
      dates([
        ['titre', 'Modalités de réponse'],
        'Les offres sont attendues le 11 février 2027 à midi. Les questions sont à poser avant le vendredi 29 janvier.',
      ]),
    ).toEqual(expect.arrayContaining(['remise 2027-02-11', 'questions 2027-01-29'])));
  it('l’envoi du dossier par le client n’est pas une remise d’offre', () =>
    expect(
      dates([
        ['titre', 'Calendrier'],
        ['tableau', 'Envoi du dossier aux candidats : 4 janvier 2027'],
        ['tableau', 'Remise des offres : 2 février 2027'],
      ]).filter((x) => x.startsWith('remise')),
    ).toEqual(['remise 2027-02-02']));
  it('la fin du contrat en place n’est pas une échéance de réponse', () =>
    expect(
      dates([
        ['titre', '1. Contexte'],
        'Le contrat en cours prend fin le 31 août 2027.',
        ['titre', 'Réponse'],
        'Votre offre est à remettre avant le 5 mars 2027.',
      ]).filter((x) => x.startsWith('remise')),
    ).toEqual(['remise 2027-03-05']));
});

describe('engagements écrits autrement', () => {
  const work: Row = ['titre', '3. Conditions d’exécution'];
  it('ordre inversé d’une exclusion', () =>
    expect(
      kinds([['titre', '2. Périmètre'], 'Sont exclues la téléphonie et la bureautique.'], 'téléphonie').every((k) => k.startsWith('exclusion')),
    ).toBe(true));
  it('interdiction et plafond', () => {
    expect(kinds([work, 'La sous-traitance du support n’est pas admise.'], 'sous-traitance')[0]).toMatch(/obligatoire$/);
    expect(kinds([['titre', 'Votre réponse'], 'La réponse est limitée à 30 pages, annexes comprises.'], '30 pages')[0]).toMatch(/obligatoire$/);
  });
  it('pli hors délai écarté', () =>
    expect(kinds([['titre', 'Remise des offres'], 'Les offres arrivées après cette date ne seront pas examinées.'], 'examinées')).toEqual([
      'eliminatoire/obligatoire',
    ]));
  it('souhait du client', () =>
    expect(kinds([['titre', 'Profil'], 'Une expérience du secteur portuaire constitue un plus.'], 'portuaire')[0]).toMatch(/souhaite$/));
  it('un pronom reprend le dernier sujet nommé', () =>
    expect(
      facts([['titre', '4. Prise en charge'], 'La période d’observation dure deux mois. Elle se termine par un bilan écrit.'])
        .map((f) => f.title)
        .join(' '),
    ).not.toMatch(/(?:^| )Elle se termine/));
});

describe('tableaux de volumétrie', () => {
  const sheet = (...rows: string[]): Row[] => [['titre', 'Volumétrie'], ...rows.map((r): Row => ['tableau', r])];
  it('retient l’année la plus récente, avec l’unité de sa colonne', () =>
    expect(
      volumes(
        sheet(
          'Donnée : Contrats gérés | Unité : contrats | 2024 : 1 210 | 2025 : 1 340',
          'Donnée : Volume des archives | Unité : Go | 2024 : 720 | 2025 : 815',
        ),
      ),
    ).toEqual(['Contrats gérés : 1 340', 'Volume des archives : 815 Go']));
  it('ramène un flux annuel au mois en gardant le chiffre du dossier', () =>
    expect(volumes(sheet('Donnée : Anomalies signalées | Unité : tickets par an | 2025 : 540'))).toEqual([
      'Anomalies signalées : 540 par an, soit 45 par mois',
    ]));
  it('additionne deux lignes qui se partagent un parc, et montre le détail', () =>
    expect(volumes(sheet('Composant : Serveurs virtuels | Quantité : 84', 'Composant : Serveurs physiques | Quantité : 6'))).toEqual([
      'Serveurs : 90, dont 84 virtuels et 6 physiques',
    ]));
  it('l’équipe du projet n’est pas l’effectif du client', () =>
    expect(volumes([['titre', 'Contexte'], 'Notre équipe compte 14 personnes, réparties en deux squads.'])).toEqual([]));
});

describe('profils demandés', () => {
  const ask = (rows: Row[]) => extractMissions(doc(rows));
  it('un titre de même série est un profil, même si son métier est inconnu', () => {
    const got = ask([
      ['titre', '1) Développeur PHP'],
      'Démarrage : 1er mars 2027',
      'Durée : 6 mois',
      ['titre', '2) Administrateur systèmes'],
      'Démarrage : 1er mars 2027',
      'Durée : 6 mois',
      ['titre', '3) Haruspice numérique'],
      'Démarrage : 15 mars 2027',
      'Durée : 3 mois',
      ['titre', 'Conditions communes'],
      'Le télétravail est possible deux jours par semaine.',
    ]);
    expect(got.map((m) => m.title)).toEqual(['Développeur PHP', 'Administrateur systèmes', 'Haruspice numérique']);
  });
  it('trois jours sur site ne font pas un temps partiel, et une langue inutile n’est pas exigée', () => {
    const [m] = ask([
      ['titre', 'Ingénieur réseau'],
      'Lieu : Lyon, présence sur site trois jours par semaine',
      'L’anglais n’est pas nécessaire.',
      'Durée : 12 mois',
    ]);
    expect(m).toMatchObject({ languages: [] });
    expect(m!.constraints.join(' ')).not.toMatch(/par semaine|partiel/i);
  });
});

describe('qui consulte', () => {
  it('nom seul en tête, puis sujet des phrases', () => {
    const p = doc([
      'Tarvenne Emballages',
      'Cahier des charges',
      'Refonte du portail fournisseurs',
      'Tarvenne Emballages fabrique des boîtes en carton dans trois usines du nord de la France.',
      'Les commandes de Tarvenne Emballages passent aujourd’hui par un portail développé en interne.',
      'Le prestataire remet chaque mois un rapport à Tarvenne Emballages.',
    ]);
    expect(buyerIn(p).name).toBe('Tarvenne Emballages');
    expect(subjectIn(p, 'Tarvenne Emballages')).toBe('Refonte du portail fournisseurs');
  });
  it('un intitulé de projet répété n’est pas un client', () =>
    expect(
      buyerIn(doc(['Horizon Atlas', 'Cahier des charges', 'Horizon Atlas', 'Le projet Horizon Atlas', 'Les livrables sont remis en français.'])).name,
    ).toBeUndefined());
});

describe('mise en page', () => {
  it('« ==== » sous une ligne en fait un titre', () =>
    expect(
      parseText('PÉRIMÈTRE\n=========\nLe support couvre deux sites.\n\nDélais\n------\nHuit semaines.', 'txt').passages.map((p) => [p.kind, p.text]),
    ).toEqual([
      ['titre', 'PÉRIMÈTRE'],
      ['texte', 'Le support couvre deux sites.'],
      ['titre', 'Délais'],
      ['texte', 'Huit semaines.'],
    ]));
  it('dans un classeur, une phrase seule est une consigne et une année est un en-tête', async () => {
    const bytes = await writeWorkbook(
      [
        {
          name: 'Volumes',
          widths: [30, 20, 10, 10],
          rows: [
            ['Le candidat ne modifie aucune ligne de ce tableau.'],
            ['Donnée', 'Unité', 2024, 2025],
            ['Factures', 'factures par an', 9000, 9600],
          ],
        },
      ],
      { title: 'Volumes', author: 'Test' },
    );
    const got = (await parseDocument('volumes.xlsx', bytes)).passages.map((p) => [p.kind, p.text]);
    expect(got[0]).toEqual(['texte', 'Le candidat ne modifie aucune ligne de ce tableau.']);
    expect(got.at(-1)![1]).toBe('Donnée : Factures | Unité : factures par an | 2024 : 9000 | 2025 : 9600');
  });
});

describe('critères', () => {
  it('« nous retiendrons les réponses sur »', () =>
    expect(
      facts([['titre', 'Choix'], 'Nous retiendrons les réponses sur la compréhension du besoin (70 %) et sur le prix (30 %).'])
        .flatMap((f) => (f.value?.kind === 'critere' ? f.value.items.map((x) => x.weight) : []))
        .sort(),
    ).toEqual([30, 70]));
});
