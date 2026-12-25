/** Tableaux de bord par niveau : chaque chiffre se recompte depuis sa liste, et le périmètre de chacun est tenu. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bench, refusal, type Bench } from '../banc.ts';
import { dayOf, today } from '../../src/shared/dates.ts';

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());

describe('direction générale', () => {
  it('donne derrière chaque chiffre les affaires qu’il compte', async () => {
    const d = await (await b.as('Vasseur')).get<any>('/pilotage/direction'),
      ids = new Set(d.affairs.map((a: any) => a.id));
    for (const s of d.status) {
      expect(s.count, s.key).toBe(s.ids.length);
      for (const id of s.ids) expect(ids.has(id), s.key).toBe(true);
    }
    expect(d.status.find((s: any) => s.key === 'gagnee').count).toBe(
      Number(
        (await b.db.one<any>(`select count(*)::int as n from affairs where outcome = 'gagnee' and outcome_on between $1 and $2`, [d.from, d.to]))!.n,
      ),
    );
  });
  it('compte chaque jour les réponses en cours et les offres en attente, comme un calcul direct sur la base', async () => {
    const d = await (await b.as('Vasseur')).get<any>('/pilotage/direction');
    expect(d.stock[0].day).toBe(d.from);
    expect(d.stock.at(-1).day).toBe(d.to);
    const at = async (day: string) =>
      (await b.db.one<any>(
        `select count(*) filter (where sent is null or sent > $1)::int as open, count(*) filter (where sent <= $1)::int as waiting from (select (submitted_at at time zone 'Europe/Paris')::date as sent from affairs where (state = 'active' or outcome_on is not null) and received_on <= $1 and not (outcome_on is not null and outcome_on <= $1)) x`,
        [day],
      ))!;
    for (const i of [0, Math.floor(d.stock.length / 2), d.stock.length - 1]) {
      const s = d.stock[i],
        n = await at(s.day);
      expect({ open: s.open, waiting: s.waiting }, s.day).toEqual({ open: Number(n.open), waiting: Number(n.waiting) });
    }
  });
  it('pondère les montants par les chances estimées, et dit ce qui n’est pas chiffré', async () => {
    const { forecast: f } = await (await b.as('Vasseur')).get<any>('/pilotage/direction'),
      known = f.rows.filter((r: any) => r.worth !== null),
      priced = known.filter((r: any) => r.weighted !== null);
    expect(f.priced).toBe(known.length);
    expect(f.weightedOn).toBe(priced.length);
    expect(f.worth).toBe(known.reduce((n: number, r: any) => n + r.worth, 0));
    expect(f.weighted).toBe(priced.reduce((n: number, r: any) => n + Math.round(r.worth * r.probability), 0));
    expect(f.worth).toBeGreaterThan(f.weighted);
    for (const r of f.rows)
      if (r.worth !== null) expect(r.basis).toMatch(/^(prix approuvé|prix en validation|chiffrage en cours|chiffrage à revoir|budget du client)$/);
  });
  it('filtre par activité, commercial et période', async () => {
    const boss = await b.as('Vasseur'),
      all = await boss.get<any>('/pilotage/direction'),
      who = all.affairs[0].ownerId,
      mine = await boss.get<any>(`/pilotage/direction?commercial=${who}`);
    expect(mine.affairs.length).toBeGreaterThan(0);
    expect(mine.affairs.length).toBeLessThan(all.affairs.length);
    expect(mine.affairs.every((a: any) => a.ownerId === who)).toBe(true);
    expect((await refusal(boss.get('/pilotage/direction?du=2026-12-31&au=2026-01-01'))).status).toBe(400);
  });
  it('se limite à la division d’un directeur, et se ferme aux autres', async () => {
    const d = await (await b.as('Marchetti')).get<any>('/pilotage/direction'),
      mine = await b.db.one<any>(`select id from divisions where director_id = (select id from users where last_name = 'Marchetti')`),
      all = await (await b.as('Vasseur')).get<any>('/pilotage/direction');
    expect(d.affairs.length).toBeGreaterThan(0);
    expect(d.affairs.length).toBeLessThan(all.affairs.length);
    for (const a of d.affairs) expect(a.divisionId, a.name).toBe(mine!.id);
    expect((await refusal((await b.as('Leclerc')).get('/pilotage/direction'))).status).toBe(403);
    expect((await refusal((await b.as('Lacaze')).get('/pilotage/direction'))).status).toBe(403);
  });
});
describe('commercial', () => {
  it('ne réunit que les affaires qu’il porte, même s’il demande celles d’un autre', async () => {
    const c = await b.as('Roussel'),
      me = (await b.db.one<any>(`select id from users where last_name = 'Roussel'`))!.id,
      other = (await b.db.one<any>(`select owner_id as id from affairs where owner_id <> $1 limit 1`, [me]))!.id,
      d = await c.get<any>('/pilotage/commercial');
    expect(d.affairs.length).toBeGreaterThan(0);
    for (const a of d.affairs) expect(a.ownerId, a.name).toBe(me);
    const forced = await c.get<any>(`/pilotage/commercial?commercial=${other}`);
    expect(forced.affairs.map((a: any) => a.id).sort()).toEqual(d.affairs.map((a: any) => a.id).sort());
  });
  it('compte comme la direction filtrée sur lui, et chaque chiffre se recompte dans sa liste', async () => {
    const d = await (await b.as('Roussel')).get<any>('/pilotage/commercial'),
      me = (await b.db.one<any>(`select id from users where last_name = 'Roussel'`))!.id,
      boss = await (await b.as('Vasseur')).get<any>(`/pilotage/direction?commercial=${me}`);
    expect(d.status.map((x: any) => [x.key, x.count])).toEqual(boss.status.map((x: any) => [x.key, x.count]));
    expect(d.kpis.tasksOpen).toBe(d.taskList.length);
    expect(d.kpis.tasksLate).toBe(d.taskList.filter((t: any) => t.late).length);
    const mine = new Set(d.affairs.map((a: any) => a.id));
    for (const t of d.taskList) expect(mine.has(t.affairId), t.title).toBe(true);
    const [one] = d.sets.open,
      was = (await b.db.one<any>(`select stage from affairs where id = $1`, [one]))!.stage;
    expect(d.sets.deposit).toEqual([]);
    await b.db.update('affairs', one, { stage: 'remise' });
    expect((await (await b.as('Roussel')).get<any>('/pilotage/commercial')).sets.deposit).toEqual([one]);
    await b.db.update('affairs', one, { stage: was });
    const held = await b.db.q<any>(
      `select distinct a.affair_id as id from approvals a join affairs f on f.id = a.affair_id where a.status = 'en_cours' and f.owner_id = $1 and f.state = 'active' and f.submitted_at is null and f.outcome is null`,
      [me],
    );
    expect([...d.sets.approval].sort()).toEqual(held.map((x) => x.id).sort());
  });
  it('se ferme à qui ne peut pas ouvrir d’affaire, écran et document compris', async () => {
    const c = await b.as('Leclerc');
    expect((await refusal(c.get('/pilotage/commercial'))).status).toBe(403);
    expect((await refusal(c.bytes('/exports/commercial?format=pdf'))).status).toBe(403);
    const made = await (await b.as('Roussel')).bytes('/exports/commercial?format=xlsx');
    expect(made.name).toMatch(/^Portefeuille de Camille Roussel .*\.xlsx$/);
    expect(made.bytes.length).toBeGreaterThan(5000);
  });
});
describe('responsables d’activité', () => {
  it('ne montre que les contributions de l’activité, avec la charge et les compétences', async () => {
    const lead = await b.as('Lacaze'),
      d = await lead.get<any>('/pilotage/equipe'),
      mine = d.activities.map((a: any) => a.id);
    expect(mine).toHaveLength(1);
    for (const t of d.tasks) expect(t.activityId).toBe(mine[0]);
    expect(d.counts.open).toBe(d.tasks.filter((t: any) => t.status !== 'validee').length);
    expect(d.counts.late).toBe(d.affairs.reduce((n: number, a: any) => n + a.late, 0));
    for (const p of d.people) expect(p.open).toBe(p.tasks.length);
    expect(d.offers.length).toBeGreaterThan(0);
    const other = await b.db.one<any>(`select id from activities where id <> $1 limit 1`, [mine[0]]);
    expect((await refusal(lead.get(`/pilotage/equipe?activite=${other!.id}`))).status).toBe(400);
  });
  it('laisse la direction choisir une activité', async () => {
    const boss = await b.as('Vasseur'),
      all = await boss.get<any>('/pilotage/equipe');
    expect(all.activities.length).toBeGreaterThan(3);
    const one = await boss.get<any>(`/pilotage/equipe?activite=${all.activities[0].id}`);
    expect(one.scope).toEqual([all.activities[0].id]);
  });
});
describe('chefs de projet et contributeurs', () => {
  it('rassemble tâches, dépendances et alertes de la personne', async () => {
    const d = await (await b.as('Leclerc')).get<any>('/pilotage/travail');
    expect(d.counts.open + d.counts.done).toBe(d.tasks.length);
    expect(d.counts.late).toBe(d.tasks.filter((t: any) => t.late).length);
    expect(d.alerts.filter((a: any) => a.kind === 'retard')).toHaveLength(d.counts.late);
    expect(d.spread).toHaveLength(15);
    expect(d.spread[0].day).toBe(today());
  });
  it('n’expose aucune affaire restreinte à qui n’y participe pas', async () => {
    const d = await (await b.as('Roussel')).get<any>('/pilotage/travail'),
      hidden = (
        await b.db.q<any>(
          `select id from affairs where confidentiality = 'restreinte' and owner_id <> (select id from users where last_name = 'Roussel')`,
        )
      ).map((x: any) => x.id);
    for (const a of d.affairs) expect(hidden).not.toContain(a.id);
  });
  it('date les échéances à l’heure de Paris', async () => {
    const d = await (await b.as('Roussel')).get<any>('/pilotage/travail');
    for (const a of d.affairs) if (a.dueAt) expect(dayOf(a.dueAt)).toMatch(/^\d{4}-\d\d-\d\d$/);
  });
});
