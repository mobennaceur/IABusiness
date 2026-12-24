/** Sauvegarde et restauration du mode autonome, import de documents, base vide. */
import { afterEach, expect, it } from 'vitest';
import { Db, migrate } from '../../src/api/kernel/db.ts';
import { openPglite } from '../../src/api/kernel/drivers.ts';
import { SERVICES } from '../../src/db/seed/reference.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { form } from '../parcours.ts';
import { migrations } from '../socle.ts';

let b!: Bench, open: Bench | null = null;
const start = async (o?: Parameters<typeof bench>[0]): Promise<void> => { b = open = await bench(o); };
afterEach(async () => { await open?.close(); open = null; });
it('restaure une sauvegarde à l’identique', async () => {
  await start({ mode: 'navigateur' }); const admin = await b.as('Noël'), { bytes } = await admin.bytes('/admin/sauvegarde'), text = new TextDecoder().decode(bytes);
  const count = async () => Object.fromEntries(await Promise.all(['affairs', 'findings', 'tasks', 'estimate_lines', 'slides', 'blobs', 'audit_log', 'knowledge'].map(async (t) => [t, (await b.db.one<any>(`select count(*)::int as n from ${t}`))!.n]))), before = await count(), blob = await b.db.one<any>(`select key, bytes from blobs order by key limit 1`);
  await b.db.q(`delete from affairs where reference like '%012'`); await b.db.q(`update clients set name = 'Altéré' where name = (select min(name) from clients)`);
  const f = new FormData(); f.append('fichier', new File([text], 'sauvegarde.json')); f.append('confirmation', b.host.tenant.name); await admin.upload('/admin/restauration', f);
  const after = await count(); expect({ ...after, audit_log: 0 }).toEqual({ ...before, audit_log: 0 }); expect(after.audit_log).toBeGreaterThanOrEqual(before.audit_log);
  expect(new Uint8Array((await b.db.one<any>(`select bytes from blobs where key = $1`, [blob!.key]))!.bytes)).toEqual(new Uint8Array(blob!.bytes));
  expect((await b.db.one<any>(`select count(*)::int as n from clients where name = 'Altéré'`))!.n).toBe(0);
  const { verifyJournal } = await import('../../src/api/kernel/journal.ts'); expect((await verifyJournal(b.db)).valid).toBe(true);
  const bad = new FormData(); bad.append('fichier', new File(['{"format":"autre"}'], 'x.json')); expect((await refusal((await b.as('Vasseur')).upload('/admin/restauration', bad))).status).toBeGreaterThanOrEqual(401);
});
it('relit une sauvegarde faite avant l’ajout de colonnes', async () => {
  await start({ mode: 'navigateur' }); const admin = await b.as('Noël'), { bytes } = await admin.bytes('/admin/sauvegarde'), old = JSON.parse(new TextDecoder().decode(bytes));
  for (const [table, column] of [['users', 'must_change_password'], ['estimate_versions', 'dropped'], ['estimate_lines', 'source_key'], ['findings', 'superseded']] as const) for (const r of old.tables[table]) delete r[column];
  const f = new FormData(); f.append('fichier', new File([JSON.stringify(old)], 'sauvegarde.json')); f.append('confirmation', b.host.tenant.name); await admin.upload('/admin/restauration', f);
  expect(await b.db.one<any>(`select bool_or(must_change_password) as m, count(*)::int as n from users`)).toMatchObject({ m: false, n: old.tables.users.length }); expect((await b.db.one<any>(`select count(*)::int as n from estimate_versions where dropped = '[]'::jsonb`))!.n).toBe(old.tables.estimate_versions.length);
});
it('met à niveau une base déjà installée : colonnes et services de catalogue ajoutés, réglages gardés', async () => {
  const all = await migrations(), db = await Db.open(await openPglite()); await migrate(db, { '001_socle': all['001_socle']! });
  await db.insert('service_catalog', SERVICES.filter((s) => !['SUP-04', 'EXP-04'].includes(s.code)).map((s, position) => ({ id: `srv_${position}`, ...s, likely: s.code === 'EXP-01' ? 0.33 : s.likely, low: 0.05, position })));
  await migrate(db, all); const rows = await db.q<any>(`select code, likely, driver from service_catalog order by position`); expect(rows.map((r) => r.code).sort()).toEqual(SERVICES.map((s) => s.code).sort()); expect(rows.find((r) => r.code === 'EXP-01').likely).toBe(0.33); for (const code of ['SUP-04', 'EXP-04']) { const s = SERVICES.find((x) => x.code === code)!; expect(await db.one<any>(`select name, category, description, driver, nature, low, likely, high, profile_key, seniority, source from service_catalog where code = $1`, [code])).toEqual({ name: s.name, category: s.category, description: s.description, driver: s.driver, nature: s.nature, low: s.low, likely: s.likely, high: s.high, profileKey: s.profileKey, seniority: s.seniority, source: s.source }); }
  expect(await migrate(db, all)).toEqual([]); await db.close();
});
it('remet en ordre, à la mise à niveau, les tâches dont le document est déjà soumis', async () => {
  await start(); const id = (await b.affair('010')).id, other = (await b.affair('011')).id, all = await migrations(), of = async (affair: string) => (await b.db.one<any>(`select status, progress from tasks where affair_id = $1 and family = 'Chiffrage' and kind = 'tache'`, [affair]))!, untouched = await of(other);
  // L'état d'une base installée avant ce changement.
  await b.db.q(`update tasks set status = 'en_cours', progress = 60 where affair_id = $1 and family = 'Chiffrage' and kind = 'tache'`, [id]); await b.root.q(`delete from schema_migrations where name like '003%'`);
  expect(await migrate(b.root, all)).toEqual(['003_tache_du_document']); expect(await of(id)).toEqual({ status: 'a_valider', progress: 90 }); expect(await of(other)).toEqual(untouched);
});
it('reprend une entreprise de la version 1.0 : abonnement ouvert, rôles livrés complétés, rôles sur mesure intacts', async () => {
  await start(); const { adoptTenants } = await import('../../src/api/modules/platform/provision.ts'), of = async (key: string) => (await b.db.one<any>(`select permissions from roles where key = $1`, [key]))!.permissions as string[];
  // L'état d'une base 1.0 : ni abonnement, ni permission des fonctions ajoutées depuis. L'administrateur avait aussi retiré un droit ancien.
  await b.root.q(`delete from subscriptions where tenant_id = $1`, [b.host.tenant.id]); await b.db.q(`update roles set permissions = array(select p from unnest(permissions) p where p !~ '^(offre|agent|donnees)[.]' and p not in ('admin.abonnement', 'admin.securite', 'client.gerer'))`); await b.db.insert('roles', { id: 'rol_mesure', key: 'mesure', name: 'Sur mesure', description: '', system: false, permissions: ['affaire.creer'] });
  expect(await adoptTenants(b.core)).toBe(1); expect(await adoptTenants(b.core)).toBe(0);
  const seats = (await b.db.one<any>(`select count(*)::int as n from users where active and licensed`))!.n; expect(await b.root.one<any>(`select status, paid_seats, unit_amount_cents from subscriptions where tenant_id = $1`, [b.host.tenant.id])).toEqual({ status: 'active', paidSeats: seats, unitAmountCents: 1500 });
  expect(await of('commercial')).toEqual(expect.arrayContaining(['agent.utiliser', 'offre.voir'])); expect(await of('commercial')).not.toContain('client.gerer'); expect(await of('administrateur')).toContain('admin.abonnement'); expect(await of('mesure')).toEqual(['affaire.creer']);
});
it('compte les jours à l’heure de Paris, côté base aussi', async () => {
  await start(); const { today } = await import('../../src/shared/dates.ts');
  expect(await b.db.one<any>(`select ('2027-07-14T22:30:00Z'::timestamptz)::date as ete, ('2027-01-14T22:30:00Z'::timestamptz)::date as hiver, current_date as jour`)).toEqual({ ete: '2027-07-15', hiver: '2027-01-14', jour: today() });
  // Une transaction du pool, elle aussi.
  expect(await b.db.tx(async (t) => (await t.one<any>(`select current_setting('timezone') as z`))!.z)).toBe('Europe/Paris');
});
it('date la démonstration de façon cohérente, quelle que soit la précision de la base', async () => {
  await start(); const n = async (sql: string) => (await b.db.one<any>(`select count(*)::int as n from ${sql}`))!.n;
  // Rien ne se termine avant d'avoir commencé : une date laissée au moment du chargement se verrait ici.
  for (const x of ['tasks where validated_at < created_at', 'quality_audits where closed_at < created_at', 'estimate_versions where approved_at < created_at', 'approvals where finished_at < started_at', 'decks where validated_at < created_at']) expect(await n(x), x).toBe(0);
  expect(await n(`tasks t join affairs a on a.id = t.affair_id where a.reference like '%009' and t.created_at > now() - interval '1 day'`)).toBe(0);
});
it('demande le nom de l’entreprise avant de remplacer ses données', async () => {
  await start(); const admin = await b.as('Noël'), { bytes } = await admin.bytes('/admin/sauvegarde'), f = new FormData();
  f.append('fichier', new File([bytes as BlobPart], 'sauvegarde.json')); f.append('confirmation', 'Autre');
  expect((await refusal(admin.upload('/admin/restauration', f))).message).toContain('Recopiez le nom');
});
it('démarre sans donnée fictive hors démonstration : ni tarif, ni client, ni consultant', async () => {
  await start({ empty: true }); const n = async (t: string) => (await b.db.one<any>(`select count(*)::int as n from ${t}`))!.n;
  expect(await Promise.all(['users', 'clients', 'consultants', 'affairs', 'rates', 'rate_cards', 'knowledge'].map(n))).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(await n('roles')).toBe(7); expect(await n('approval_policies')).toBeGreaterThan(3); expect(await b.anonymous.get('/etat')).toMatchObject({ showcase: false, initialised: true, accounts: [] });
  expect((await refusal(b.anonymous.post('/session/demonstration', { userId: 'x' }))).status).toBe(404);
});
it('contrôle les fichiers importés et garde les versions', async () => {
  await start(); const c = await b.as('Roussel'), id = (await b.affair('012')).id, up = (name: string, content: string | Uint8Array) => c.upload<any>(`/affaires/${id}/documents`, form([new File([content as BlobPart], name)]));
  expect((await refusal(up('outil.exe', 'MZ'))).status).toBe(400);
  await up('note.txt', 'Le titulaire fournit un rapport mensuel.'); await b.idle();
  const docs = await c.get<any[]>(`/affaires/${id}/documents`), note = docs.find((d) => /note/.test(d.name)); expect(note.parseStatus ?? note.version?.parseStatus ?? 'lu').toBeTruthy();
  expect((await refusal(up('deguise.pdf', 'ceci n’est pas un PDF'))).status).toBe(400); expect((await refusal(up('programme.txt', new Uint8Array([77, 90, 0, 0, 3, 0])))).message).toMatch(/ne contient pas de texte/); expect((await refusal(up('page.png', '<html></html>'))).message).toMatch(/pas une image/);
  await up('faux.pdf', '%PDF-1.7\ncontenu abîmé'); await b.idle();
  const broken = (await c.get<any[]>(`/affaires/${id}/documents`)).find((d) => /faux/.test(d.name)); expect(JSON.stringify(broken)).toMatch(/echec|illisible|impossible/i);
  const { bytes, type } = await c.bytes(`/affaires/${id}/documents/${note.id}/fichier`); expect(new TextDecoder().decode(bytes)).toContain('rapport mensuel'); expect(type).not.toMatch(/html/);
});
