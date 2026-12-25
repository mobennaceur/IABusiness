/** Avis : une demande tranchée s'éteint chez tous ceux qui l'avaient reçue ; ce qui attend une décision reste signalé. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { bench, type Bench } from '../banc.ts';

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());
const nameOf = (id: string) => b.people.find((p) => p.id === id)!.lastName as string;
/** Personnes chez qui un avis de ce genre reste à lire. */
const unread = async (title: string, link: string) =>
  (await b.db.q<any>(`select distinct user_id from notifications where read_at is null and title like $1 and link = $2`, [title, link]))
    .map((x) => nameOf(x.userId))
    .sort();

it('éteint la demande de validation d’un prix à chaque étape, puis prévient la suivante', async () => {
  const { id } = await b.affair('010'),
    ask = (await b.db.one<any>(`select id from approvals where affair_id = $1 and status = 'en_cours'`, [id]))!,
    link = `/validations?demande=${ask.id}`,
    open = () =>
      b.db.one<any>(`select id, approver_ids from approval_steps where approval_id = $1 and status = 'a_decider' order by position limit 1`, [
        ask.id,
      ]);
  const first = (await open())!,
    judge = nameOf(first.approverIds[0]);
  expect(await unread('%à valider%', link)).toContain(judge);
  await (await b.as(judge)).post(`/validations/${first.id}/decision`, { decision: 'approuve' });
  const second = (await open())!,
    next = second.approverIds.map(nameOf).sort();
  expect(await unread('%à valider%', link)).toEqual(next);
  expect(next).not.toContain(judge);
  await (await b.as(next[0])).post(`/validations/${second.id}/decision`, { decision: 'a_corriger', comment: 'Revoir la charge de recette.' });
  expect(await unread('%', link)).toEqual([]);
  expect(await unread('%', `/affaires/${id}/validation`)).toContain('Roussel');
});
it('éteint la demande chez les autres valideurs quand l’un d’eux publie l’offre, ou quand son auteur la reprend', async () => {
  const o = (await b.db.one<any>(
      `select o.id, u.last_name as author from offers o join offer_versions v on v.offer_id = o.id join users u on u.id = v.submitted_by where v.status = 'soumise'`,
    ))!,
    link = `/offres/${o.id}`,
    ask = 'Offre à valider%',
    lead = await b.as(o.author);
  const judges = await unread(ask, link);
  expect(judges.length).toBeGreaterThan(1);
  await lead.post(`${link}/retrait`, {});
  expect(await unread(ask, link)).toEqual([]);
  await lead.post(`${link}/soumission`, { note: 'Reprise' });
  expect(await unread(ask, link)).toEqual(judges);
  await (await b.as(judges[0]!)).post(`${link}/decision`, { decision: 'publier' });
  expect(await unread(ask, link)).toEqual([]);
  expect(await unread('Offre publiée%', link)).toEqual([o.author]);
});
it('éteint la demande de relecture d’un livrable une fois décidée, et garde celle du livrable voisin', async () => {
  const [one, two] = await b.db.q<any>(
    `select d.id, d.task_id, d.affair_id, a.lead_id, t.assignee_id from deliverables d join tasks t on t.id = d.task_id join activities a on a.id = t.activity_id join affairs f on f.id = d.affair_id where f.name = 'Modernisation de la maintenance terrain' and d.current_version = 0 and t.status in ('a_faire', 'en_cours') and t.review <> 'a_revoir' and a.lead_id <> t.assignee_id and not exists (select 1 from task_dependencies x join tasks p on p.id = x.depends_on_id where x.task_id = t.id and p.status not in ('validee', 'annulee')) order by (select count(*) from deliverables e where e.task_id = d.task_id) desc, d.task_id, d.position limit 2`,
  );
  const send = async (d: any) =>
      (await b.as(nameOf(d.assigneeId))).post(`/affaires/${d.affairId}/livrables/${d.id}/versions`, {
        content: 'L’équipe assure la supervision du lundi au vendredi, avec une astreinte la nuit.',
        submit: true,
        base: 0,
      }),
    waiting = async (d: any) =>
      (await b.db.q<any>(`select n.user_id from notifications n where n.read_at is null and n.dedupe like $1`, [`attente:livrable:${d.id}:%`])).map(
        (x) => x.userId as string,
      );
  await send(one);
  await send(two);
  expect(await waiting(one)).toEqual([one.leadId]);
  expect(await waiting(two)).toEqual([two.leadId]);
  await (
    await b.as(nameOf(one.leadId))
  ).post(`/affaires/${one.affairId}/livrables/${one.id}/decision`, { accept: false, note: 'Précisez les horaires.' });
  expect(await waiting(one)).toEqual([]);
  expect(await waiting(two)).toEqual([two.leadId]);
});
it('éteint l’annonce d’une consultation reçue dès qu’une personne l’a écartée', async () => {
  const r = (await b.db.one<any>(`select id from intake where status = 'a_traiter' limit 1`))!,
    link = `/receptions?reception=${r.id}`,
    told = await unread('Nouvelle consultation%', link);
  expect(told.length).toBeGreaterThan(1);
  await (await b.as('Vasseur')).post(`/receptions/${r.id}/ecarter`, { note: 'Hors de nos métiers' });
  expect(await unread('Nouvelle consultation%', link)).toEqual([]);
});
it('livre une démonstration dont les avis anciens sont lus et les demandes en attente encore signalées', async () => {
  const c = await b.as('Garnier'),
    late = await b.db.one<any>(`select count(*)::int as n from notifications where read_at is null and created_at < now() - interval '15 days'`);
  expect(late!.n).toBe(0);
  expect((await c.get<any[]>('/notifications')).every((n) => Date.parse(n.createdAt) <= Date.now())).toBe(true);
});
