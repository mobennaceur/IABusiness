/** Séparation des entreprises clientes : dans la base, dans l'API, et vis-à-vis de l'exploitant. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkIsolation, crossedReferences } from '../../src/api/kernel/db.ts';
import { hashPassword, newId } from '../../src/api/kernel/crypto.ts';
import { enqueue } from '../../src/api/kernel/jobs.ts';
import { tenantTables } from '../../src/api/kernel/tables.ts';
import { client } from '../../src/api/client.ts';
import type { Host } from '../../src/api/kernel/core.ts';
import { provisionTenant } from '../../src/api/modules/platform/provision.ts';
import { backupOf, rewrite } from '../archive.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, other: Host, boss: { id: string; email: string }, clientId: string;
const PASSWORD = 'Peuplier-au-bord-du-lac-7';
beforeAll(async () => {
  b = await bench();
  const made = await provisionTenant(b.core, { id: 'org_valmont', name: 'Atelier Valmont', slug: 'valmont', status: 'active' });
  other = made.host;
  boss = { id: newId('usr'), email: 'claire.valmont@valmont.exemple' };
  clientId = newId('cli');
  await other.db.tx(async (t) => {
    await t.insert('users', { id: boss.id, email: boss.email, firstName: 'Claire', lastName: 'Valmont', passwordHash: await hashPassword(PASSWORD) });
    await t.insert(
      'user_roles',
      ['direction_commerciale', 'administrateur'].map((r) => ({ userId: boss.id, roleId: made.base.roles[r] })),
    );
    await t.insert('clients', { id: clientId, name: 'Client de Valmont' });
  });
});
afterAll(() => b?.close());
const enter = async (email = boss.email, tenant?: string) => {
  const r = await b.anonymous.raw('POST', '/session', { email, password: PASSWORD, tenant }),
    token = r.headers.get('set-cookie')?.match(/adjugo_session=([^;]+)/)?.[1];
  return { r, c: token ? client(b.api, token) : null };
};

it('ne montre à une entreprise aucune ligne d’une autre, table par table', async () => {
  const tables = await tenantTables(b.root),
    filled = await Promise.all(
      tables.map(
        async (t) =>
          [t.name, (await b.root.one<any>(`select count(*)::int as n from ${t.name} where tenant_id = $1`, [b.host.tenant.id]))!.n] as const,
      ),
    );
  // Le jeu de démonstration remplit presque toutes les tables : un contrôle sur des tables vides ne prouverait rien.
  expect(filled.filter(([, n]) => n > 0).length).toBeGreaterThan(40);
  for (const { name } of tables) {
    expect((await other.db.one<any>(`select count(*)::int as n from ${name} where tenant_id <> 'org_valmont'`))!.n, name).toBe(0);
    expect(
      (await other.db
        .one<any>(`with x as (delete from ${name} where tenant_id = $1 returning 1) select count(*)::int as n from x`, [b.host.tenant.id])
        .catch(() => ({ n: 0 })))!.n,
      `${name}, suppression`,
    ).toBe(0);
  }
});
it('refuse d’écrire chez une autre entreprise ou de désigner une de ses lignes', async () => {
  const affair = await b.affair('010');
  await expect(other.db.q(`insert into clients (id, tenant_id, name) values ('cli_intrus', $1, 'Intrus')`, [b.host.tenant.id])).rejects.toThrow(
    /row-level security/,
  );
  await expect(other.db.insert('tasks', { id: newId('tch'), affairId: affair.id, code: 'T99', title: 'Tâche posée chez un autre' })).rejects.toThrow(
    /foreign key/,
  );
  await expect(other.db.insert('affair_members', { affairId: affair.id, userId: boss.id })).rejects.toThrow(/foreign key/);
  expect(await other.db.update('affairs', affair.id, { name: 'Détournée' })).toBe(0);
  expect(await crossedReferences(b.root)).toEqual([]);
});
it('répond « introuvable » par l’API à qui connaît un identifiant d’une autre entreprise', async () => {
  const { c } = await enter(),
    affair = await b.affair('010'),
    doc = await b.db.one<any>(`select id from documents where affair_id = $1 limit 1`, [affair.id]),
    task = await b.db.one<any>(`select id from tasks where affair_id = $1 limit 1`, [affair.id]);
  for (const p of [
    `/affaires/${affair.id}`,
    `/affaires/${affair.id}/documents`,
    `/affaires/${affair.id}/constats`,
    `/affaires/${affair.id}/taches`,
    `/affaires/${affair.id}/chiffrages`,
    `/affaires/${affair.id}/journal`,
    `/clients/${affair.clientId}`,
  ])
    expect((await refusal(c!.get(p))).status, p).toBe(404);
  expect((await refusal(c!.get(`/affaires/${affair.id}/documents/${doc!.id}/fichier`))).status).toBe(404);
  expect((await refusal(c!.patch(`/affaires/${affair.id}/taches/${task!.id}`, { title: 'Autre' }))).status).toBe(404);
  const refs = await c!.get<any>('/referentiels');
  expect(refs.people.map((p: any) => p.lastName)).toEqual(['Valmont']);
  expect(refs.firm.name).toBe('Atelier Valmont');
  expect((await c!.get<any[]>('/clients')).map((x) => x.name)).toEqual(['Client de Valmont']);
  expect((await c!.get<any[]>('/affaires')).length).toBe(0);
  expect(
    (await refusal(c!.post('/affaires', { name: 'Essai', clientId: affair.clientId, consultationType: 'RFP', serviceType: 'forfait' }))).status,
  ).toBeGreaterThanOrEqual(400);
});
it('ne laisse pas l’exploitant lire le contenu des dossiers', async () => {
  const p = b.core.platform;
  // Trois tables se lisent en entier, parce que l'identification passe par elles : sessions, clés (empreintes) et attributions de rôles.
  for (const { name } of await tenantTables(b.root))
    if (!['sessions', 'user_roles', 'api_keys'].includes(name))
      await expect(p.q(`select * from ${name} limit 1`), name).rejects.toThrow(/permission denied/);
  for (const [t, col] of [
    ['affairs', 'name'],
    ['findings', 'statement'],
    ['users', 'password_hash'],
    ['jobs', 'payload'],
    ['ai_calls', 'error'],
  ] as const)
    await expect(p.q(`select ${col} from ${t} limit 1`), `${t}.${col}`).rejects.toThrow(/permission denied/);
  expect((await p.one<any>(`select count(*)::int as n from users where active and licensed`))!.n).toBeGreaterThan(10);
});
it('fait choisir l’entreprise quand la même adresse existe dans deux', async () => {
  const twin = newId('usr');
  await b.db.insert('users', { id: twin, email: boss.email, firstName: 'Claire', lastName: 'Jumelle', passwordHash: await hashPassword(PASSWORD) });
  const both = await (await enter()).r.json();
  expect(both.choose.map((x: any) => x.name).sort()).toEqual(['Atelier Valmont', 'Cabinet Orvelane']);
  const { c } = await enter(boss.email, 'valmont');
  expect((await c!.get<any>('/moi')).tenant.name).toBe('Atelier Valmont');
  await b.db.remove('users', twin);
});
it('sert chaque travail dans son entreprise', async () => {
  await enqueue(other.db, 'inconnu', {}, { userId: boss.id, maxAttempts: 1 });
  await b.idle();
  expect(await other.db.one<any>(`select status from jobs where type = 'inconnu'`)).toEqual({ status: 'echec' });
  expect((await other.db.q<any>(`select title from notifications where user_id = $1`, [boss.id])).length).toBe(1);
  expect(await b.db.one(`select 1 from jobs where type = 'inconnu'`)).toBeUndefined();
});
it('réduit une entreprise suspendue à la lecture, et une entreprise résiliée à ses administrateurs', async () => {
  const { c } = await enter(),
    state = async (status: string) => {
      await b.core.platform.q(`update tenants set status = $1 where id = 'org_valmont'`, [status]);
      b.core.forget('org_valmont');
    };
  await state('suspendue');
  expect((await c!.get<any[]>('/clients')).length).toBe(1);
  expect(await refusal(c!.post('/clients', { name: 'Nouveau' }))).toMatchObject({ status: 402, code: 'abonnement' });
  await state('resiliee');
  expect((await backupOf(b, c!)).length).toBeGreaterThan(1000);
  expect((await refusal(c!.post('/clients', { name: 'Nouveau' }))).status).toBe(402);
  await state('active');
  expect((await c!.post<any>('/clients', { name: 'Nouveau' })).id).toBeTruthy();
});
it('sauvegarde une entreprise sans rien emporter des autres', async () => {
  const { c } = await enter(),
    affair = await b.affair('010');
  let text = '';
  await rewrite(await backupOf(b, c!), (t) => {
    text = JSON.stringify(t);
  });
  expect(text).toContain('Client de Valmont');
  expect(text).not.toContain(affair.id);
  expect(text).not.toContain('Habitat Meridia');
  expect(text).not.toContain('tenant_id');
});
it('refuse de démarrer si une table échappe au cloisonnement', async () => {
  await checkIsolation(b.root);
  await b.root.exec(`create table fuite (id text primary key, tenant_id text)`);
  await expect(checkIsolation(b.root)).rejects.toThrow(/fuite/);
  await b.root.exec(`drop table fuite`);
});
