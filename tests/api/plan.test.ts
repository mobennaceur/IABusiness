/** Plan généré : relecture avant annonce, droits ouverts par une tâche, exigences apparues après validation. */
import { afterEach, expect, it } from 'vitest';
import { bench, refusal, type Bench } from '../banc.ts';
import { analyse, contribute, openText, RULES } from '../parcours.ts';

let b!: Bench;
afterEach(async () => {
  await b?.close();
});
const notices = async (id: string, affair: string) =>
  (await b.db.q<any>(`select title from notifications where user_id = $1 and affair_id = $2 order by created_at`, [id, affair])).map(
    (x) => x.title as string,
  );

it('n’ouvre une affaire restreinte à un responsable supposé qu’une fois sa tâche relue', async () => {
  b = await bench();
  const a = await b.affair('014'),
    c = await b.as('Kessler'),
    at = `/affaires/${a.id}`;
  expect(a.confidentiality).toBe('restreinte');
  await b.db.q(`delete from notifications`);
  await c.post(`${at}/agents/plan`, {});
  await b.idle();
  const { tasks } = await c.get<any>(`${at}/taches`),
    raw = tasks.filter((t: any) => t.review === 'a_revoir'),
    t = raw.find((x: any) => x.assignee.lastName !== 'Kessler')!,
    lead = await b.as(t.assignee.lastName);
  expect((await refusal(lead.get(at))).status).toBe(404);
  expect((await lead.get<any[]>('/affaires?etat=toutes')).some((x) => x.id === a.id)).toBe(false);
  expect(await notices(t.assignee.id, a.id)).toEqual([]);
  expect((await notices(a.ownerId, a.id)).some((x) => /tâches générées à relire/.test(x))).toBe(true);
  // Ni sa charge, ni son compteur, ni ses contributions n'en tiennent compte.
  const tasksOf = async () => (await lead.get<any>('/moi')).counters.tasks as number,
    before = await tasksOf();
  expect((await lead.get<any[]>('/contributions')).some((x) => x.affair.id === a.id)).toBe(false);
  const mine = raw.filter((x: any) => x.assignee.id === t.assignee.id);
  expect((await c.post<any>(`${at}/plan/relecture`, { ids: mine.map((x: any) => x.id), decision: 'garder' })).done).toBe(mine.length);
  expect(await notices(t.assignee.id, a.id)).toHaveLength(1);
  expect(await tasksOf()).toBe(before + mine.length);
  expect((await lead.get<any[]>('/contributions')).filter((x) => x.affair.id === a.id)).toHaveLength(mine.length);
  const seen = (await lead.get<any>(`${at}/taches`)).tasks;
  expect(
    seen
      .filter((x: any) => x.mine)
      .map((x: any) => x.id)
      .sort(),
  ).toEqual(mine.map((x: any) => x.id).sort());
  // Un contributeur désigné sur une tâche que personne n'a relue ne la voit pas ; il la voit une fois gardée, sans le reste du plan.
  const other = raw.find((x: any) => !mine.includes(x) && x.activity)!,
    helper = (await b.db.one<any>(
      `select u.id, u.last_name from users u join user_roles r on r.user_id = u.id join roles k on k.id = r.role_id and k.key = 'contributeur' where u.active limit 1`,
    ))!,
    h = await b.as(helper.lastName);
  await b.db.q(`update tasks set assignee_id = $2 where id = $1`, [other.id, helper.id]);
  expect((await refusal(h.get(`${at}/taches`))).status).toBe(404);
  await c.post(`${at}/plan/relecture`, { ids: [other.id], decision: 'garder' });
  expect((await h.get<any>(`${at}/taches`)).tasks.filter((x: any) => !x.limited).map((x: any) => x.id)).toEqual([other.id]);
});

it('ouvre un complément quand une exigence apparaît après la validation', async () => {
  b = await bench();
  const { id, c } = await openText(b, 'Roussel', {
      name: 'Portail',
      client: 'Ville de Montclair',
      service: 'forfait',
      division: 'APP',
      text: `# Portail des démarches\n\n## 1. Exigences\nLe portail doit permettre à l'usager de déposer une demande en ligne.\nLe portail doit être accessible depuis un téléphone.\nLe titulaire doit assurer la reprise de 120 000 dossiers depuis l'application actuelle.\nLes données doivent être hébergées en France.\n`,
    }),
    at = `/affaires/${id}`;
  await analyse(b, c, id);
  const { work } = await contribute(
    b,
    c,
    id,
    (d, t) => `Réponse à « ${d.title} » : ${t.title}. Notre équipe s’en charge avec un responsable nommé et un calendrier daté.`,
  );
  const before = (await c.get<any>(`${at}/taches`)).tasks as any[],
    done = before.filter((t) => t.status === 'validee' && t.findings.some((f: any) => /téléphone|demande en ligne/i.test(f.title)));
  expect(work.length).toBeGreaterThan(2);
  expect(done.length).toBeGreaterThan(0);
  const model = done[0].findings[0],
    { id: fresh } = await c.post<any>(`${at}/constats`, {
      category: model.category,
      nature: 'fait',
      obligation: 'obligatoire',
      title: 'Signer la demande en ligne',
      statement: 'Le portail doit permettre à l’usager de signer sa demande en ligne.',
      priority: 'P1',
      reviewNote: 'Demandé par le client lors de l’échange du 4 janvier',
    });
  await c.post(`${at}/constats/revue`, { ids: [fresh], status: 'accepte' });
  await c.post(`${at}/plan`, { ...RULES, mode: 'completer' });
  await b.idle();
  const after = (await c.get<any>(`${at}/taches`)).tasks as any[];
  for (const t of done)
    expect(after.find((x) => x.id === t.id)).toMatchObject({
      status: 'validee',
      findings: t.findings.map((f: any) => expect.objectContaining({ id: f.id })),
    });
  const extra = after.filter((t) => t.findings.some((f: any) => f.id === fresh));
  expect(extra).toHaveLength(1);
  expect(extra[0]).toMatchObject({ review: 'a_revoir', status: 'a_faire' });
  expect(extra[0].title).toMatch(/^Compléter T\d+/);
  expect(extra[0].rationale).toContain('relevée depuis');
  const row = (await c.get<any>(`${at}/indicateurs`)).coverage.rows.find((r: any) => r.id === fresh);
  expect(row.response).toBe('prevue');
  // Relancer ne double pas le complément.
  await c.post(`${at}/plan/relecture`, { ids: [extra[0].id], decision: 'garder' });
  await c.post(`${at}/plan`, { ...RULES, mode: 'completer' });
  await b.idle();
  expect(((await c.get<any>(`${at}/taches`)).tasks as any[]).filter((t) => t.findings.some((f: any) => f.id === fresh))).toHaveLength(1);
});

it('ne compte pas une réponse écrite avant l’exigence', async () => {
  b = await bench();
  const a = await b.affair('012'),
    c = await b.as('Roussel'),
    at = `/affaires/${a.id}`,
    { tasks } = await c.get<any>(`${at}/taches`),
    t = tasks.find((x: any) => x.status === 'en_cours' || (x.status === 'a_valider' && x.deliverables.some((d: any) => d.currentVersion))),
    cover = async (f: string) => (await c.get<any>(`${at}/indicateurs`)).coverage.rows.find((r: any) => r.id === f);
  const { id: fresh } = await c.post<any>(`${at}/constats`, {
    category: 'fonctionnel',
    nature: 'fait',
    obligation: 'obligatoire',
    title: 'Exigence ajoutée après coup',
    statement: 'Une exigence que la réponse en cours ne traite pas encore.',
    priority: 'P1',
    reviewNote: 'Rectificatif reçu par courriel',
  });
  await c.post(`${at}/constats/revue`, { ids: [fresh], status: 'accepte' });
  const old = t.findings.map((f: any) => f.id),
    was = await cover(old[0]);
  await c.patch(`${at}/taches/${t.id}`, { findingIds: [...old, fresh] });
  expect((await cover(fresh)).response).toBe('prevue');
  expect((await cover(old[0])).response).toBe(was.response);
});
