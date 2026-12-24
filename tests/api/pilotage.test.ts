/** Scénario 9 : les indicateurs viennent des affaires réelles et s'arrêtent aux droits de chacun. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { OPEN_STAGES } from '../../src/shared/domain.ts';
import { inPlay, sumStakes } from '../../src/shared/stake.ts';
import { readWorkbook } from '../../src/engine/xlsx.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());
const one = async (sql: string, p: unknown[] = []) => (await b.db.one<any>(sql, p))!;
const sum = (l: any[], k: string) => l.reduce((n, x) => n + (x[k] ?? 0), 0);

it('donne à la direction les mêmes totaux que la base', async () => {
  const d = await (await b.as('Vasseur')).get<any>('/pilotage?vue=global'),
    k = d.kpis,
    open = await one(
      `select count(*)::int as n, sum(estimated_budget)::float8 as budget, count(estimated_budget)::int as known from affairs where state = 'active' and stage = any($1::text[])`,
      [OPEN_STAGES],
    );
  expect(k.open).toBe(open.n);
  expect(k.budget).toBeCloseTo(open.budget, 0);
  expect(k.budgetKnown).toBe(open.known);
  const year = await one(
    `select count(*) filter (where outcome = 'gagnee')::int as won, count(*) filter (where outcome = 'perdue')::int as lost from affairs where outcome_on between $1 and $2`,
    [d.from, d.to],
  );
  expect([k.won, k.lost]).toEqual([year.won, year.lost]);
  expect(k.rate).toBeCloseTo(year.won / (year.won + year.lost), 6);
  const priced = await one(
    `select sum(x.sell)::float8 as n from (select distinct on (v.affair_id) (v.totals->>'sell')::float8 as sell from estimate_versions v join affairs a on a.id = v.affair_id where a.state = 'active' and a.stage = any($1::text[]) order by v.affair_id, (v.status = 'approuve') desc, v.created_at desc) x`,
    [OPEN_STAGES],
  );
  expect(k.pipeline).toBeCloseTo(priced.n, 0);
  for (const axis of ['byType', 'byConsultation', 'byDivision', 'byOwner', 'byClient'])
    expect([sum(d[axis], 'open'), sum(d[axis], 'won'), sum(d[axis], 'lost')], axis).toEqual([k.open, k.won, k.lost]);
  const total = (rows: any[]) => rows.reduce((n, r) => n + r.days.reduce((x: number, y: number) => x + y, 0), 0);
  expect(Math.abs(total(d.load.rows) - total(d.load.divisions)), 'même charge, par activité ou par division').toBeLessThan(1);
});
it('annonce le même montant en jeu au portefeuille, au tableau de bord et aux statistiques', async () => {
  const c = await b.as('Vasseur'),
    rows = (await c.get<any[]>('/affaires')).filter(inPlay),
    s = sumStakes(rows),
    d = await c.get<any>('/pilotage/direction'),
    k = (await c.get<any>('/pilotage?vue=global')).kpis;
  expect(s.value).toBeGreaterThan(0);
  expect([k.stake, k.stakeKnown]).toEqual([s.value, s.known]);
  expect([d.forecast.worth, d.forecast.priced]).toEqual([s.value, s.known]);
});
it('n’étend jamais la vue au-delà des droits', async () => {
  const c = await b.as('Roussel'),
    mine = await c.get<any>('/pilotage'),
    visible = (await c.get<any[]>('/affaires')).map((a) => a.id);
  expect(mine.affairs.length).toBeGreaterThan(0);
  expect(mine.affairs.every((a: any) => visible.includes(a.id))).toBe(true);
  expect(mine.costs).toBe(false);
  expect(mine.kpis.marginRate).toBeNull();
  for (const vue of ['global', 'division', 'activite']) expect((await refusal(c.get(`/pilotage?vue=${vue}`))).status, vue).toBe(403);
  const writer = await (await b.as('Fontaine')).get<any>('/pilotage');
  expect(writer.kpis.pipeline).toBeNull();
  expect(writer.kpis.amountWon).toBeNull();
  expect(writer.affairs.every((a: any) => a.amount === null)).toBe(true);
});
it('applique les filtres à tous les indicateurs', async () => {
  const c = await b.as('Vasseur'),
    all = await c.get<any>('/pilotage?vue=global'),
    regie = await c.get<any>('/pilotage?vue=global&type=regie');
  expect(regie.byType.map((x: any) => x.label)).toEqual(['Régie']);
  expect(regie.kpis.open).toBeLessThan(all.kpis.open);
  const none = await c.get<any>('/pilotage?vue=global&du=2020-01-01&au=2020-12-31');
  expect(none.kpis.rate).toBeNull();
  expect(none.kpis.sent).toBe(0);
  expect((await refusal(c.get('/pilotage?vue=global&du=2026-12-31&au=2026-01-01'))).status).toBe(400);
});
it('compte une affaire abandonnée et l’écart entre charge prévue et passée', async () => {
  const c = await b.as('Vasseur'),
    before = (await c.get<any>('/pilotage?vue=global')).kpis,
    past = await one(
      `select sum(r.actual_days)::float8 / sum(r.estimated_days)::float8 - 1 as d, count(*)::int as n from retrospectives r where r.actual_days > 0 and r.estimated_days > 0`,
    );
  expect(before.drift).toBeCloseTo(past.d, 6);
  expect(before.driftOn).toBe(past.n);
  const { id } = await b.affair('015');
  await (await b.as('Roussel')).post(`/affaires/${id}/etat`, { state: 'abandonnee', reason: 'Le client retire sa consultation.' });
  const after = (await c.get<any>('/pilotage?vue=global')).kpis;
  expect(after.dropped).toBe(before.dropped + 1);
  expect(after.open).toBe(before.open - 1);
});
it('exporte les indicateurs dans un classeur lisible', async () => {
  const { bytes, name } = await (await b.as('Vasseur')).bytes('/pilotage/export?vue=global');
  expect(name).toMatch(/\.xlsx$/);
  const sheets = await readWorkbook(bytes);
  expect(sheets.map((s) => s.name)).toEqual(['Indicateurs', 'Affaires', 'Répartition', 'Activités', 'Résultats']);
  expect(sheets.find((s) => s.name === 'Répartition')!.rows.length).toBeGreaterThan(8);
});
