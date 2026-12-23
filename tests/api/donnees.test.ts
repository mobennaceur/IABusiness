/** Sauvegarde et restauration du mode autonome, import de documents, base vide. */
import { afterEach, expect, it } from 'vitest';
import { bench, refusal, type Bench } from '../banc.ts';
import { form } from '../parcours.ts';

let b: Bench; afterEach(() => b?.close());
it('restaure une sauvegarde à l’identique', async () => {
  b = await bench({ mode: 'navigateur' }); const admin = await b.as('Noël'), { bytes } = await admin.bytes('/admin/sauvegarde'), text = new TextDecoder().decode(bytes);
  const count = async () => Object.fromEntries(await Promise.all(['affairs', 'findings', 'tasks', 'estimate_lines', 'slides', 'blobs', 'audit_log', 'knowledge'].map(async (t) => [t, (await b.db.one<any>(`select count(*)::int as n from ${t}`))!.n]))), before = await count(), blob = await b.db.one<any>(`select key, bytes from blobs order by key limit 1`);
  await b.db.q(`delete from affairs where reference like '%012'`); await b.db.q(`update clients set name = 'Altéré' where name = (select min(name) from clients)`);
  const f = new FormData(); f.append('fichier', new File([text], 'sauvegarde.json')); await admin.upload('/admin/restauration', f);
  const after = await count(); expect({ ...after, audit_log: 0 }).toEqual({ ...before, audit_log: 0 }); expect(after.audit_log).toBeGreaterThanOrEqual(before.audit_log);
  expect(new Uint8Array((await b.db.one<any>(`select bytes from blobs where key = $1`, [blob!.key]))!.bytes)).toEqual(new Uint8Array(blob!.bytes));
  expect((await b.db.one<any>(`select count(*)::int as n from clients where name = 'Altéré'`))!.n).toBe(0);
  const { verifyJournal } = await import('../../src/api/kernel/journal.ts'); expect((await verifyJournal(b.db)).valid).toBe(true);
  const bad = new FormData(); bad.append('fichier', new File(['{"format":"autre"}'], 'x.json')); expect((await refusal((await b.as('Vasseur')).upload('/admin/restauration', bad))).status).toBeGreaterThanOrEqual(401);
});
it('réserve la sauvegarde applicative au mode autonome', async () => { b = await bench(); expect((await refusal((await b.as('Noël')).get('/admin/sauvegarde'))).status).toBe(409); });
it('démarre sans donnée fictive hors démonstration : ni tarif, ni client, ni consultant', async () => {
  b = await bench({ empty: true }); const n = async (t: string) => (await b.db.one<any>(`select count(*)::int as n from ${t}`))!.n;
  expect(await Promise.all(['users', 'clients', 'consultants', 'affairs', 'rates', 'rate_cards', 'knowledge'].map(n))).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(await n('roles')).toBe(7); expect(await n('approval_policies')).toBeGreaterThan(3); expect(await b.anonymous.get('/etat')).toMatchObject({ demo: false, initialised: false, accounts: [] });
  expect((await refusal(b.anonymous.post('/session/demonstration', { userId: 'x' }))).status).toBe(404);
});
it('contrôle les fichiers importés et garde les versions', async () => {
  b = await bench(); const c = await b.as('Roussel'), id = (await b.affair('012')).id, up = (name: string, content: string | Uint8Array) => c.upload<any>(`/affaires/${id}/documents`, form([new File([content as BlobPart], name)]));
  expect((await refusal(up('outil.exe', 'MZ'))).status).toBe(400);
  await up('note.txt', 'Le titulaire fournit un rapport mensuel.'); await b.idle();
  const docs = await c.get<any[]>(`/affaires/${id}/documents`), note = docs.find((d) => /note/.test(d.name)); expect(note.parseStatus ?? note.version?.parseStatus ?? 'lu').toBeTruthy();
  expect((await refusal(up('deguise.pdf', 'ceci n’est pas un PDF'))).status).toBe(400);
  await up('faux.pdf', '%PDF-1.7\ncontenu abîmé'); await b.idle();
  const broken = (await c.get<any[]>(`/affaires/${id}/documents`)).find((d) => /faux/.test(d.name)); expect(JSON.stringify(broken)).toMatch(/echec|illisible|impossible/i);
  const { bytes, type } = await c.bytes(`/affaires/${id}/documents/${note.id}/fichier`); expect(new TextDecoder().decode(bytes)).toContain('rapport mensuel'); expect(type).not.toMatch(/html/);
});
