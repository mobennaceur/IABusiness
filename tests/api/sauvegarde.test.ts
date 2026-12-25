/** Sauvegarde et restauration d'une entreprise : contenu, pièces, secrets, licences, journal, archives refusées. */
import { afterEach, expect, it } from 'vitest';
import { client } from '../../src/api/client.ts';
import type { Host } from '../../src/api/kernel/core.ts';
import { FILE_KEYS } from '../../src/api/kernel/blobs.ts';
import { hashPassword, newId } from '../../src/api/kernel/crypto.ts';
import { verifyJournal } from '../../src/api/kernel/journal.ts';
import { sweepTransfers } from '../../src/api/modules/backup.ts';
import { provisionTenant } from '../../src/api/modules/platform/provision.ts';
import { backupOf, restoreFrom, rewrite, sendArchive } from '../archive.ts';
import { AFFAIRS, bench, refusal, type Bench } from '../banc.ts';

let b!: Bench;
const PASSWORD = 'Peuplier-au-bord-du-lac-7';
afterEach(async () => {
  await b?.close();
});
const n = async (sql: string, h: Host = b.host) => (await h.db.one<any>(`select count(*)::int as n from ${sql}`))!.n as number;
const TABLES = [
    'affairs',
    'findings',
    'tasks',
    'estimate_lines',
    'slides',
    'knowledge',
    'offer_versions',
    'workflow_versions',
    'agent_runs',
    'search_index',
  ],
  counts = async (h?: Host) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await n(t, h)])));
/** Empreinte de chaque fichier cité par les données. */
const CITED = `select key, md5(bytes) as sum from blobs where key in (${FILE_KEYS}) order by key`;
const state = async (id: string, h: Host = b.host) => (await h.db.one<any>(`select status, error, stats from transfers where id = $1`, [id]))!;

it('restaure le contenu à l’identique, sans effacer ce que le journal a noté depuis', async () => {
  b = await bench();
  const admin = await b.as('Noël'),
    other = await b.as('Roussel'),
    before = await counts(),
    bytes = await backupOf(b, admin),
    files = await b.db.q<any>(CITED),
    log = await n('audit_log');
  await b.db.q(`delete from affairs where name = $1`, [AFFAIRS['012']]);
  await b.db.q(`update clients set name = 'Altéré' where name = (select min(name) from clients)`);
  await b.db.q(`delete from blobs where key = (select blob_key from document_versions limit 1)`);
  await admin.post('/clients', { name: 'Ajouté depuis' });
  const id = await sendArchive(admin, bytes);
  expect(await admin.get<any>(`/admin/restaurations/${id}/controle`)).toMatchObject({
    same: true,
    firm: b.host.tenant.name,
    affairs: before.affairs,
    keepsMe: true,
    blocked: null,
    admins: expect.arrayContaining([expect.objectContaining({ name: expect.stringContaining('Noël') })]),
  });
  expect((await refusal(admin.post(`/admin/restaurations/${id}/lancement`, { confirmation: 'Autre' }))).message).toContain('Recopiez le nom');
  await admin.post(`/admin/restaurations/${id}/lancement`, { confirmation: b.host.tenant.name });
  await b.idle();
  expect(await state(id)).toMatchObject({ status: 'termine', stats: { fichiers: expect.any(Number) } });
  expect(await counts()).toEqual(before);
  expect(await n(`clients where name in ('Altéré', 'Ajouté depuis')`)).toBe(0);
  expect(files.length).toBeGreaterThan(20);
  expect(await b.db.q(CITED)).toEqual(files);
  // La personne qui restaure reste connectée ; les autres se reconnectent.
  expect((await admin.get<any>('/moi')).user?.lastName ?? 'Noël').toBe('Noël');
  expect((await refusal(other.get('/moi'))).status).toBe(401);
  const entries = await b.db.q<any>(`select summary from audit_log order by seq`);
  expect(entries.length).toBeGreaterThan(log);
  expect(entries.at(-1).summary).toMatch(/^Sauvegarde du .* restaurée : \d/);
  expect(entries.some((e) => e.summary.includes('Ajouté depuis'))).toBe(true);
  expect((await verifyJournal(b.db)).valid).toBe(true);
  expect((await b.core.platform.one<any>(`select summary from platform_log where action = 'restaurer'`))!.summary).toContain(
    'restaurée par l’entreprise',
  );
  // Rien ne traîne : ni morceaux, ni fichiers sans propriétaire.
  expect(await n(`transfers where jsonb_array_length(parts) > 0 and kind = 'restauration'`)).toBe(0);
});
it('garde les accès et les secrets en vigueur dans la même entreprise', async () => {
  b = await bench();
  const admin = await b.as('Noël'),
    seal = (s: string) => b.core.vault.seal(s),
    roy = (await b.db.one<any>(`select id from users where last_name = 'Roy'`))!.id;
  await b.db.insert('connections', { id: 'cnx_1', kind: 'jira', name: 'Jira', secrets: { jeton: await seal('abc') }, status: 'operationnelle' });
  await b.db.insert('ai_providers', { id: 'fia_1', name: 'Modèle', kind: 'openai', secret: await seal('cle'), active: true });
  await b.db.q(`insert into settings (key, value) values ('connexion_unique', $1)`, [
    JSON.stringify({
      active: true,
      required: false,
      issuer: 'https://annuaire.exemple',
      clientId: 'x',
      secret: await seal('sso'),
      domains: [],
      create: false,
      roleId: null,
      licensed: false,
    }),
  ]);
  await b.db.q(`update users set totp_secret = $2, totp_confirmed_at = now(), recovery_codes = '["h1"]' where id = $1`, [roy, await seal('CLE')]);
  const bytes = await backupOf(b, admin),
    text = new TextDecoder('latin1').decode(bytes);
  expect(text).not.toMatch(/v1:[0-9a-f]{8}:/);
  await rewrite(bytes, (t) => {
    expect(JSON.stringify(t)).not.toMatch(/v1:[0-9a-f]{8}:/);
  });
  await b.db.q(`update users set password_hash = $2 where id = $1`, [roy, await hashPassword(PASSWORD)]);
  await restoreFrom(b, admin, bytes);
  expect(await b.db.one<any>(`select secrets->>'jeton' like 'v1:%' as k, status from connections where id = 'cnx_1'`)).toEqual({
    k: true,
    status: 'operationnelle',
  });
  expect(await b.db.one<any>(`select secret is not null as k, active from ai_providers where id = 'fia_1'`)).toEqual({ k: true, active: true });
  expect((await b.db.one<any>(`select value from settings where key = 'connexion_unique'`))!.value).toMatchObject({
    active: true,
    secret: expect.stringContaining('v1:'),
  });
  expect(
    await b.db.one<any>(`select totp_confirmed_at is not null as on, totp_secret is not null as k, recovery_codes from users where id = $1`, [roy]),
  ).toEqual({ on: true, k: true, recoveryCodes: ['h1'] });
  expect(
    (
      await b.anonymous.raw('POST', '/session', {
        email: (await b.db.one<any>(`select email from users where id = $1`, [roy]))!.email,
        password: PASSWORD,
      })
    ).status,
  ).toBe(200);
});
it('reprend la sauvegarde d’une autre installation : pièces, comptes, licences, et ce qui reste à reconfigurer', async () => {
  b = await bench();
  const admin = await b.as('Noël');
  await b.db.insert('connections', {
    id: 'cnx_1',
    kind: 'jira',
    name: 'Jira',
    secrets: { jeton: await b.core.vault.seal('abc') },
    status: 'operationnelle',
  });
  await b.db.insert('connections', { id: 'cnx_2', kind: 'webhook', name: 'Sans secret', status: 'operationnelle' });
  await b.db.q(`update users set totp_secret = 'X', totp_confirmed_at = now() where last_name = 'Roy'`);
  const bytes = await backupOf(b, admin),
    before = await counts(),
    seats = await n('users where active and licensed');
  const from = b.host.tenant.name,
    files = (await b.db.q<any>(CITED)).map((x) => x.sum).sort();
  // Une autre entreprise du même service ne peut pas la reprendre : les identifiants y sont pris.
  const twin = await provisionTenant(b.core, { id: 'org_jumelle', name: 'Jumelle', slug: 'jumelle', status: 'active' }),
    chief = async (host: Host, roleId: string) => {
      await host.db.insert('users', {
        id: `usr_${host.tenant.slug}`,
        email: 'chef@nouvelle.exemple',
        firstName: 'Lou',
        lastName: 'Chef',
        passwordHash: await hashPassword(PASSWORD),
      });
      await host.db.insert('user_roles', { userId: `usr_${host.tenant.slug}`, roleId });
    },
    enter = async (x: Bench, tenant: string) =>
      client(
        x.api,
        (await x.anonymous.raw('POST', '/session', { email: 'chef@nouvelle.exemple', password: PASSWORD, tenant })).headers
          .get('set-cookie')!
          .match(/adjugo_session=([^;]+)/)![1]!,
      );
  await chief(twin.host, twin.base.roles.administrateur);
  const near = await enter(b, 'org_jumelle'),
    refused = await sendArchive(near, bytes);
  expect((await near.get<any>(`/admin/restaurations/${refused}/controle`)).blocked).toContain('encore ouverte sur ce service');
  await near.post(`/admin/restaurations/${refused}/lancement`, { confirmation: 'Jumelle' });
  await b.idle();
  expect(await state(refused, twin.host)).toMatchObject({ status: 'echec', error: expect.stringContaining('existent déjà') });
  expect(await n('users', twin.host)).toBe(1);
  await b.close();
  b = await bench({ empty: true });
  const { host } = b;
  await chief(host, (await host.db.one<any>(`select id from roles where key = 'administrateur'`))!.id);
  await b.core.platform.q(`update subscriptions set billed_until = period_end, period_start = current_date - 5, paid_seats = 1`);
  const boss = await enter(b, 'org_essai'),
    id = await sendArchive(boss, bytes);
  expect(await boss.get<any>(`/admin/restaurations/${id}/controle`)).toMatchObject({
    same: false,
    keepsMe: false,
    seats,
    seatsNow: 1,
    firm: from,
    blocked: null,
  });
  await boss.post(`/admin/restaurations/${id}/lancement`, { confirmation: host.tenant.name });
  await b.idle();
  expect(await state(id)).toMatchObject({ status: 'termine', stats: { aReconfigurer: { connecteurs: ['Jira'], modeles: [], annuaire: false } } });
  expect(await counts()).toEqual(before);
  expect(await host.db.one<any>(`select status from connections where id = 'cnx_2'`)).toEqual({ status: 'operationnelle' });
  expect(await n('users where totp_confirmed_at is not null')).toBe(0);
  expect((await b.db.q<any>(CITED)).map((x) => x.sum).sort()).toEqual(files);
  expect((await refusal(boss.get('/moi'))).status, 'son compte n’était pas dans la sauvegarde').toBe(401);
  const events = await b.core.platform.q<any>(`select delta, billable_days > 0 as billed from seat_events where reason = 'Sauvegarde restaurée'`);
  expect(events).toHaveLength(seats - 1);
  expect(events.every((e) => e.billed && e.delta === 1)).toBe(true);
  expect((await b.core.platform.one<any>(`select paid_seats from subscriptions`))!.paidSeats).toBe(seats);
  expect((await verifyJournal(host.db)).valid).toBe(true);
  expect(await host.db.one<any>(`select details->'origine'->>'entreprise' as o from audit_log where details ? 'origine' limit 1`)).toEqual({
    o: from,
  });
});
it('refuse une archive qui dépasse le plafond de licences, et rend tout comme avant', async () => {
  b = await bench();
  const admin = await b.as('Noël'),
    bytes = await backupOf(b, admin),
    seats = await n('users where active and licensed'),
    before = await counts(),
    more = await rewrite(bytes, (t) => {
      const u = t.users!.find((x) => x.active)!;
      for (let i = 0; i < 5; i++) t.users!.push({ ...u, id: newId('usr'), email: `ajout${i}@orvelane.exemple` });
    });
  await b.core.platform.q(`update subscriptions set seat_limit = $2 where tenant_id = $1`, [b.host.tenant.id, seats + 2]);
  const id = await sendArchive(admin, more);
  expect((await admin.get<any>(`/admin/restaurations/${id}/controle`)).blocked).toContain(
    `${seats + 5} licences actives, pour un plafond de ${seats + 2}`,
  );
  await admin.post(`/admin/restaurations/${id}/lancement`, { confirmation: b.host.tenant.name });
  await b.idle();
  expect(await state(id)).toMatchObject({ status: 'echec', error: expect.stringContaining('pour un plafond de') });
  expect(await counts()).toEqual(before);
  expect(await n('users where active and licensed')).toBe(seats);
  expect((await admin.post<any>('/clients', { name: 'Les écritures ont repris' })).id).toBeTruthy();
  expect((await b.db.one<any>(`select title from notifications where kind = 'echec' order by created_at desc limit 1`))!.title).toBe(
    'La restauration des données a échoué',
  );
});
it('refuse une archive coupée, étrangère ou sans administrateur, sans rien toucher', async () => {
  b = await bench();
  const admin = await b.as('Noël'),
    bytes = await backupOf(b, admin),
    before = await counts(),
    why = async (x: Uint8Array) => {
      const id = await sendArchive(admin, x),
        seen = await refusal(admin.get(`/admin/restaurations/${id}/controle`)).catch(() => null);
      await admin.post(`/admin/restaurations/${id}/lancement`, { confirmation: b.host.tenant.name });
      await b.idle();
      return `${seen?.message ?? ''} | ${(await state(id)).error}`;
    };
  expect(await why(bytes.slice(0, bytes.length - 5000))).toMatch(/lisible.*\|.*lisible/);
  expect(
    await why(
      await rewrite(bytes, (_t, m) => {
        m.format = 'autre';
      }),
    ),
  ).toContain('n’est pas une sauvegarde Adjugo');
  expect(
    await why(
      await rewrite(bytes, (t) => {
        t.sessions = [{ id: 'x', user_id: 'y' }];
      }),
    ),
  ).toContain('Contenu inattendu');
  expect(
    await why(
      await rewrite(bytes, (t) => {
        t.user_roles = [];
      }),
    ),
  ).toContain('aucun administrateur actif');
  // Une ligne retirée à la main ne passe pas : la fin de l'archive porte le compte attendu.
  const { default: JSZip } = await import('jszip'),
    zip = await JSZip.loadAsync(bytes);
  zip.file('donnees/knowledge.jsonl', (await zip.file('donnees/knowledge.jsonl')!.async('string')).split('\n').slice(1).join('\n'));
  expect(await why(await zip.generateAsync({ type: 'uint8array' }))).toContain('Sauvegarde incomplète');
  expect(await counts()).toEqual(before);
  expect((await refusal((await b.as('Vasseur')).post('/admin/restaurations', { name: 'x.zip', size: 1000 }))).status).toBe(403);
});
it('reçoit les morceaux dans l’ordre, reprend après une coupure, et borne le poids', async () => {
  b = await bench();
  const admin = await b.as('Noël'),
    { id, part } = await admin.post<any>('/admin/restaurations', { name: 'x.zip', size: 6 * 1024 * 1024 }),
    put = (i: number, size: number) => {
      const f = new FormData();
      f.append('morceau', new File([new Uint8Array(size)], 'm'));
      return admin.upload<any>(`/admin/restaurations/${id}/morceaux/${i}`, f, 'PUT');
    };
  expect(part).toBe(4 * 1024 * 1024);
  expect((await refusal(put(1, 100))).message).toContain('morceau 0');
  expect((await refusal(put(0, 100))).message).toContain('taille attendue');
  expect((await put(0, part)).received).toBe(part);
  expect((await put(0, part)).received, 'renvoyé après une coupure').toBe(part);
  expect((await refusal(admin.get(`/admin/restaurations/${id}/controle`))).message).toContain('pas encore reçue');
  expect((await refusal(admin.post(`/admin/restaurations/${id}/lancement`, { confirmation: b.host.tenant.name }))).message).toContain(
    'pas reçue en entier',
  );
  expect((await put(1, 2 * 1024 * 1024)).received).toBe(6 * 1024 * 1024);
  expect((await refusal(admin.post('/admin/restaurations', { name: 'x.zip', size: 90 * 1024 ** 3 }))).message).toContain('au-delà des 76 Go');
  await b.core.platform.q(`update tenants set maintenance = 'Une restauration des données est en cours' where id = $1`, [b.host.tenant.id]);
  b.core.forget();
  expect(await refusal(admin.post('/clients', { name: 'Trop tôt' }))).toMatchObject({ status: 423 });
  expect((await admin.get<any[]>('/clients')).length).toBeGreaterThan(0);
});
it('relit une sauvegarde faite avant l’ajout de colonnes', async () => {
  b = await bench();
  const admin = await b.as('Noël'),
    all = await b.db.one<any>(`select count(*)::int as n from users`),
    old = await rewrite(await backupOf(b, admin), (t) => {
      for (const [table, column] of [
        ['users', 'presence'],
        ['estimate_versions', 'dropped'],
        ['estimate_lines', 'source_key'],
        ['findings', 'superseded'],
      ] as const)
        for (const r of t[table]!) delete r[column];
    }),
    id = await restoreFrom(b, admin, old);
  expect((await state(id)).status).toBe('termine');
  expect(await b.db.one<any>(`select bool_and(presence = 'disponible') as m, count(*)::int as n from users`)).toMatchObject({ m: true, n: all!.n });
  expect(await n(`estimate_versions where dropped <> '[]'::jsonb`)).toBe(0);
});
it('efface les archives échues et les fichiers que plus rien ne cite', async () => {
  b = await bench();
  const admin = await b.as('Noël');
  await backupOf(b, admin);
  const lost = await b.core.blobs.put(b.db, new Uint8Array(10)),
    recent = await b.core.blobs.put(b.db, new Uint8Array(10)),
    cited = await n('blobs');
  await b.db.q(`update blobs set created_at = now() - interval '3 days' where key <> $1`, [recent]);
  await sweepTransfers(b.host);
  expect(await b.db.one(`select 1 from blobs where key = $1`, [lost])).toBeUndefined();
  expect(await b.db.one(`select 1 from blobs where key = $1`, [recent])).toBeTruthy();
  expect(await n('blobs')).toBe(cited - 1);
  await b.db.q(`update transfers set expires_at = now() - interval '1 hour'`);
  await sweepTransfers(b.host);
  expect(await n('transfers')).toBe(0);
  expect(await n('blobs')).toBeLessThan(cited - 1);
  expect(await n('document_versions v where not exists (select 1 from blobs k where k.key = v.blob_key)')).toBe(0);
});
