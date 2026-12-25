/** Rédaction d'un livrable : saisie enregistrée au fil de l'eau, texte de deux personnes, appuis pour écrire. */
import { afterEach, expect, it } from 'vitest';
import { bench, refusal, type Bench } from '../banc.ts';

let b!: Bench;
afterEach(async () => {
  await b?.close();
});
const TEXT = 'L’équipe assure la supervision du lundi au vendredi, avec une astreinte la nuit.';
/** Un livrable encore vierge, son responsable et un autre membre de l'affaire qui peut écrire. */
async function blank(): Promise<{ url: string; author: string; owner: string; id: string; taskId: string }> {
  const d = (await b.db.one<any>(
    `select d.id, d.task_id, d.affair_id, u.last_name as author, o.last_name as owner from deliverables d join tasks t on t.id = d.task_id join affairs a on a.id = d.affair_id join users u on u.id = t.assignee_id join users o on o.id = a.owner_id where a.name = 'Modernisation de la maintenance terrain' and d.current_version = 0 and t.status in ('a_faire', 'en_cours') and t.review <> 'a_revoir' and u.id <> o.id and exists (select 1 from task_findings f where f.task_id = t.id) order by t.code limit 1`,
  ))!;
  return { ...d, url: `/affaires/${d.affairId}/livrables/${d.id}` };
}
const journal = async (id: string) => (await b.db.one<any>(`select count(*)::int as n from audit_log where object_id = $1`, [id]))!.n as number;

it('enregistre la saisie au fil de l’eau sans multiplier les versions ni les lignes de journal', async () => {
  b = await bench();
  const d = await blank(),
    c = await b.as(d.author);
  const one = await c.post<any>(`${d.url}/versions`, { content: TEXT, auto: true, base: 0 }),
    log = await journal(d.id);
  expect(one).toMatchObject({ version: 1, savedAt: expect.any(String) });
  expect(log).toBe(1);
  for (const x of [' Suite.', ' Suite et fin.'])
    expect((await c.post<any>(`${d.url}/versions`, { content: TEXT + x, auto: true, base: 1 })).version).toBe(1);
  const v = await c.get<any>(d.url);
  expect(v).toMatchObject({ status: 'brouillon', currentVersion: 1 });
  expect(v.versions).toHaveLength(1);
  expect(v.versions[0].content).toBe(`${TEXT} Suite et fin.`);
  expect(await journal(d.id)).toBe(log);
  await c.post(`${d.url}/versions`, { content: `${TEXT} Relu.`, submit: true, base: 1 });
  expect((await c.get<any>(d.url)).status).toBe('soumis');
  expect(await journal(d.id)).toBe(log + 1);
});

it('ne recouvre pas en silence la version qu’une autre personne vient d’enregistrer', async () => {
  b = await bench();
  const d = await blank(),
    c = await b.as(d.author),
    o = await b.as(d.owner);
  await c.post(`${d.url}/versions`, { content: TEXT, base: 0 });
  const late = await refusal(o.post(`${d.url}/versions`, { content: 'Texte écrit de mon côté.', base: 0 }));
  expect(late).toMatchObject({ status: 409 });
  expect(late.message).toContain(`${d.author} a enregistré la version 1`);
  expect((await c.get<any>(d.url)).versions).toHaveLength(1);
  // Une fois la version lue, la sienne s'enregistre à la suite, et l'autre reste dans l'historique.
  expect((await o.post<any>(`${d.url}/versions`, { content: 'Texte écrit de mon côté.', base: 1 })).version).toBe(2);
  expect((await c.get<any>(d.url)).versions.map((x: any) => x.content)).toEqual(['Texte écrit de mon côté.', TEXT]);
});

it('garde les deux textes envoyés au même instant', async () => {
  b = await bench();
  const d = await blank(),
    [c, o] = [await b.as(d.author), await b.as(d.owner)],
    r = await Promise.allSettled([c.post(`${d.url}/versions`, { content: TEXT }), o.post(`${d.url}/versions`, { content: `${TEXT} Autre plume.` })]);
  expect(r.map((x) => x.status)).toEqual(['fulfilled', 'fulfilled']);
  expect((await c.get<any>(d.url)).versions.map((x: any) => x.version)).toEqual([2, 1]);
});

it('met sous les yeux le dossier et ce que le cabinet a déjà écrit, dans la limite des droits', async () => {
  b = await bench();
  const d = await blank(),
    c = await b.as(d.author),
    s = await c.get<any>(`${d.url}/appuis`);
  expect(s.findings.length).toBeGreaterThan(0);
  expect(s.findings[0]).toMatchObject({ code: expect.any(String), statement: expect.any(String) });
  expect(s.written.length).toBeGreaterThan(0);
  const affair = (await b.db.one<any>(`select affair_id as id from deliverables where id = $1`, [d.id]))!.id;
  expect(s.written.every((h: any) => ['reponse', 'connaissance', 'offre'].includes(h.kind) && h.affair?.id !== affair)).toBe(true);
  // Une réponse d'une affaire que cette personne ne voit pas ne lui est pas proposée.
  const seen = new Set((await c.get<any[]>('/affaires?etat=toutes')).map((a) => a.id));
  expect(s.written.filter((h: any) => h.kind === 'reponse' && !seen.has(h.affair?.id))).toEqual([]);
  const stranger = await b.db.one<any>(
    `select u.last_name from users u where u.active and not exists (select 1 from affair_members m where m.affair_id = $1 and m.user_id = u.id) and not exists (select 1 from tasks t where t.affair_id = $1 and (t.assignee_id = u.id or exists (select 1 from task_contributors x where x.task_id = t.id and x.user_id = u.id))) and u.id <> (select owner_id from affairs where id = $1) and exists (select 1 from user_roles r join roles k on k.id = r.role_id where r.user_id = u.id and k.key = 'contributeur') limit 1`,
    [affair],
  );
  if (stranger) expect([403, 404]).toContain((await refusal((await b.as(stranger.lastName)).get(`${d.url}/appuis`))).status);
});
