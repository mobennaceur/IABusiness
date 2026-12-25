/** Prévision des chances de succès et comparaison des engagements : calculs contrôlés sur des cas dont la réponse est connue. */
import { expect, it } from 'vitest';
import { compareCommitments, commitmentsIn, coverSkills, measured, skillsAsked, type Holder } from '../../src/engine/capabilities.ts';
import { basisOf, featuresOf, measure, predict, train, type Deal } from '../../src/engine/forecast.ts';

const deal = (i: number, o: Partial<Deal>): Deal => ({
  id: `d${i}`,
  clientKey: `client${i}`,
  sector: 'banque',
  serviceType: 'forfait',
  amount: 500_000,
  budget: 500_000,
  on: `2025-${String((i % 12) + 1).padStart(2, '0')}-10`,
  won: null,
  workdays: 20,
  ...o,
});
it('part du taux de départ quand rien n’est connu, avec un intervalle large', () => {
  const f = predict(train([], 0.3), {});
  expect(f.probability).toBeGreaterThan(0.28);
  expect(f.probability).toBeLessThan(0.36);
  expect(f.high - f.low).toBeGreaterThan(0.25);
  expect(f).toMatchObject({ sample: 0, reliability: 'faible', contributions: [] });
  expect(f.missing.map((m) => m.key)).toEqual(expect.arrayContaining(['couverture', 'prix', 'sortant']));
});
it('va dans le sens attendu pour chaque critère', () => {
  const m = train([], 0.3),
    p = (x: object) => predict(m, x).probability,
    base = p({});
  for (const up of [{ couverture: 1.5 }, { client: 1 }, { sortant: 1 }, { relation: 2 }, { references: 1 }])
    expect(p(up), JSON.stringify(up)).toBeGreaterThan(base);
  for (const down of [{ eliminatoires: 2 }, { prix: 2 }, { concurrence: 2 }, { sortant: -0.8 }, { taille: 2 }])
    expect(p(down), JSON.stringify(down)).toBeLessThan(base);
});
it('apprend de l’historique et resserre l’intervalle', () => {
  // Une entreprise qui gagne quand elle est sous le budget, et perd au-dessus.
  const rows = Array.from({ length: 60 }, (_, i) => {
      const cheap = i % 2 === 0;
      return { x: { prix: cheap ? -1 : 1.2 }, won: cheap ? i % 10 !== 0 : i % 10 === 1 };
    }),
    before = train([], 0.3),
    after = train(rows, 0.3),
    gap = (m: typeof after) => predict(m, { prix: -1 }).probability - predict(m, { prix: 1.2 }).probability;
  expect(gap(after)).toBeGreaterThan(gap(before) + 0.25);
  const a = predict(after, { prix: -1 }),
    b = predict(before, { prix: -1 });
  expect(a.high - a.low).toBeLessThan(b.high - b.low);
  expect(a.contributions[0]).toMatchObject({ key: 'prix', learned: true });
  expect(a.contributions[0]!.points).toBeGreaterThan(10);
  const q = measure(rows, 0.3)!;
  expect(q.brier).toBeLessThan(q.reference);
  expect(q.hits).toBeGreaterThanOrEqual(0.8);
});
it('ne regarde jamais l’avenir pour expliquer une affaire passée', () => {
  const past = [deal(1, { clientKey: 'a', on: '2024-01-10', won: true }), deal(2, { clientKey: 'a', on: '2025-06-10', won: false })],
    x = featuresOf(deal(3, { clientKey: 'a', on: '2024-06-01', won: true }), past, 0.3),
    y = featuresOf(deal(4, { clientKey: 'a', on: '9999-12-31' }), past, 0.3);
  expect(x.client).toBe(1);
  expect(x.historique_client!).toBeGreaterThan(y.historique_client!);
  expect(featuresOf(deal(5, { clientKey: 'a', on: '2023-01-01' }), past, 0.3).client).toBe(0);
});
it('laisse absente une donnée absente', () => {
  const x = featuresOf(deal(1, { sector: null, budget: null, amount: null, workdays: null, on: '2026-01-01' }), [], 0.3);
  expect(Object.keys(x).sort()).toEqual(['client', 'historique_client', 'type_offre']);
});

const from = (offerId: string) => ({ offerId, offer: `Offre ${offerId}`, place: 'PDF', page: 2 });
it('compare les engagements demandés à ceux des offres, sans les arranger', () => {
  const ours = [
      ...commitmentsIn('Engagement : Perte de données admise | Valeur : 1 heure', from('a')),
      ...commitmentsIn('Engagement : Reprise après sinistre | Valeur : 4 heures', from('a')),
      ...commitmentsIn('La disponibilité mensuelle garantie est de 99,5 %.', from('b')),
      ...commitmentsIn('La disponibilité mensuelle garantie est de 99,9 %.', from('c')),
    ],
    ask = (metric: string, scope: string, value: number, unit: string) => ({
      id: metric,
      code: 'C1',
      title: metric,
      obligation: 'obligatoire',
      value: { kind: 'sla', metric, scope, value, unit },
    });
  const by = new Map(
    compareCommitments(
      [
        ask('rpo', 'sinistre', 15, 'min'),
        ask('rto', 'sinistre', 4, 'h'),
        ask('disponibilite', 'global', 99.8, '%'),
        ask('prise_en_charge', 'bloquant', 30, 'min'),
      ],
      ours,
    ).map((x) => [x.metric, x]),
  );
  expect(by.get('rpo')).toMatchObject({ verdict: 'insuffisant', asked: '15 min', best: { text: '1 h' } });
  expect(by.get('rto')!.verdict).toBe('tenu');
  expect(by.get('disponibilite')).toMatchObject({ verdict: 'tenu', best: { offerId: 'c', text: '99,9 %' } });
  expect(by.get('prise_en_charge')).toMatchObject({ verdict: 'non_documente', best: null });
});
it('ne compare pas la correction d’une vulnérabilité au rétablissement après un incident', () => {
  const ours = commitmentsIn('Les vulnérabilités critiques sont corrigées sous trois jours.', from('a')),
    statement = (text: string, value: any) => ({ id: 'x', code: 'C1', title: text, statement: text, obligation: 'obligatoire', value });
  expect(ours).toMatchObject([{ metric: 'retablissement', scope: 'vulnerabilite', value: 3 }]);
  expect(
    compareCommitments(
      [
        statement('Rétablissement d’un incident majeur : engagement 8 heures ouvrées', {
          kind: 'sla',
          metric: 'retablissement',
          scope: 'majeur',
          value: 8,
          unit: 'ho',
        }),
      ],
      ours,
    ),
  ).toMatchObject([{ verdict: 'non_documente', best: null }]);
  expect(
    compareCommitments(
      [
        statement('Une vulnérabilité critique est corrigée en deux jours.', {
          kind: 'sla',
          metric: 'retablissement',
          scope: 'global',
          value: 2,
          unit: 'j',
        }),
      ],
      ours,
    ),
  ).toMatchObject([{ scope: 'vulnerabilite', verdict: 'insuffisant', best: { offerId: 'a' } }]);
  expect([
    measured({ metric: 'rpo', scope: 'sinistre' }),
    measured({ metric: 'retablissement', scope: 'majeur' }),
    measured({ metric: 'disponibilite', scope: 'global' }),
  ]).toEqual(['Perte de données admise (RPO)', 'Rétablissement, incident majeur', 'Disponibilité']);
});
it('distingue compétence couverte, à confirmer, approchée et absente', () => {
  const f = (code: string, statement: string, obligation = 'obligatoire') => ({
      code,
      category: 'technique',
      obligation,
      title: statement,
      statement,
    }),
    people: Holder[] = [
      { id: '1', name: 'Interne', kind: 'collaborateur', skills: ['Kubernetes'], certifications: [], availability: 'interne', availableFrom: null },
      {
        id: '2',
        name: 'Vivier',
        kind: 'consultant',
        skills: ['Terraform', 'PostgreSQL'],
        certifications: [],
        availability: 'declaree',
        availableFrom: null,
      },
    ];
  const s = new Map(
    coverSkills(
      skillsAsked([
        f('C1', 'La solution repose sur Kubernetes.'),
        f('C2', 'Les environnements sont décrits avec Terraform.'),
        f('C3', 'La base SQL Server est conservée.'),
        f('C4', 'Les flux passent par MuleSoft et ServiceNow.', 'souhaite'),
      ]),
      people,
      null,
    ).map((x) => [x.name, x]),
  );
  expect(s.get('Kubernetes')).toMatchObject({ state: 'couverte', required: true, codes: ['C1'] });
  expect(s.get('Terraform')!.state).toBe('a_confirmer');
  expect(s.get('SQL Server')!.state).toBe('approchee');
  expect(s.get('ServiceNow')).toMatchObject({ state: 'manquante', required: false });
});
it('répartit tout l’écart entre le point de départ et l’estimation', () => {
  for (const x of [{ couverture: 1.5, prix: 1, sortant: -0.8 }, { relation: 2, client: 1 }, { eliminatoires: 3, couverture: -2 }, {}]) {
    const f = predict(train([], 0.3), x);
    expect(Math.round(f.start * 100) + f.contributions.reduce((n, c) => n + c.points, 0)).toBe(Math.round(f.probability * 100));
  }
});
it('ne compte pas comme un atout un client chez qui tout a été perdu, et dit sur combien d’affaires repose un taux', () => {
  const lost = [deal(1, { clientKey: 'a', on: '2025-01-10', won: false }), deal(2, { clientKey: 'b', on: '2025-02-10', won: true })],
    now = deal(9, { clientKey: 'a', on: '2026-01-01' });
  expect(featuresOf(now, lost, 0.3).client).toBe(0);
  expect(featuresOf({ ...now, clientKey: 'b' }, lost, 0.3).client).toBe(1);
  expect(basisOf(now, lost)).toMatchObject({ client: 1, historique_client: 1, secteur: 2 });
});
