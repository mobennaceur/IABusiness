/** Scénario 5 : contributions en retard, tâche bloquée, alertes et relances. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sendAlerts } from '../../src/api/alerts.ts';
import type { Client } from '../../src/api/client.ts';
import { addDays, today } from '../../src/shared/dates.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, c: Client, id: string;
beforeAll(async () => {
  b = await bench();
  c = await b.as('Roussel');
  id = (await b.affair('012')).id;
});
afterAll(() => b.close());

it('signale le retard, le blocage et leur effet sur la remise', async () => {
  const a = await c.get<any>(`/affaires/${id}`),
    kinds = a.health.alerts.map((x: any) => x.kind);
  expect(a.health.level).toBe('risque');
  expect(kinds.length).toBeGreaterThanOrEqual(3);
  expect(a.health.alerts.some((x: any) => /retarde|bloqu/i.test(`${x.title} ${x.detail}`))).toBe(true);
});
it('prévient la personne concernée et le commercial, une seule fois par jour', async () => {
  const count = async () => (await b.db.one<any>(`select count(*)::int as n from notifications where kind = 'alerte'`))!.n as number,
    start = await count();
  await sendAlerts(b.db);
  const first = await count();
  await sendAlerts(b.db);
  expect(first).toBeGreaterThan(start);
  expect(await count()).toBe(first);
  const late = await b.db.one<any>(
    `select t.id, u.last_name from tasks t join users u on u.id = t.assignee_id where t.affair_id = $1 and t.status in ('a_faire', 'en_cours') and t.kind = 'tache' and t.due_on < $2 order by t.due_on limit 1`,
    [id, today()],
  );
  expect((await (await b.as(late!.lastName)).get<any[]>('/notifications')).some((n) => n.kind === 'alerte')).toBe(true);
});
it('demande un motif pour bloquer une tâche et une autorisation pour reporter celle d’un autre', async () => {
  const { tasks } = await c.get<any>(`/affaires/${id}/taches`),
    t = tasks.find((x: any) => x.status === 'a_faire' && x.kind === 'tache'),
    url = `/affaires/${id}/taches/${t.id}`;
  expect((await refusal(c.post(`${url}/statut`, { status: 'bloquee' }))).status).toBe(400);
  await c.post(`${url}/statut`, { status: 'bloquee', reason: 'Réponse attendue du client sur les volumes.' });
  const other = b.people.find((p) => p.roles.includes('contributeur') && !tasks.some((x: any) => (x.assignee?.id ?? x.assigneeId) === p.id));
  if (other) expect((await refusal((await b.as(other.lastName)).patch(url, { dueOn: addDays(today(), 20) }))).status).toBe(404);
});
it('recale les tâches ouvertes sans toucher à celles qui sont validées', async () => {
  const before = (await c.get<any>(`/affaires/${id}/taches`)).tasks as any[];
  await c.post(`/affaires/${id}/plan/recaler`, {});
  const after = new Map(((await c.get<any>(`/affaires/${id}/taches`)).tasks as any[]).map((t) => [t.id, t]));
  for (const t of before.filter((x) => x.status === 'validee'))
    expect([after.get(t.id).startOn, after.get(t.id).dueOn]).toEqual([t.startOn, t.dueOn]);
  for (const t of after.values())
    if (t.kind === 'tache' && ['a_faire', 'en_cours'].includes(t.status) && t.startOn) expect(t.dueOn >= today(), t.title).toBe(true);
});
