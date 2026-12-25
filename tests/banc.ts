/** Banc d'essai : la même API que les hôtes, sur une copie de la base de démonstration. */
import { readFile } from 'node:fs/promises';
import type { Hono } from 'hono';
import { createApi, createRunner } from '../src/api/app.ts';
import { client, type Client } from '../src/api/client.ts';
import { databaseBlobs } from '../src/api/kernel/blobs.ts';
import { Db, migrate } from '../src/api/kernel/db.ts';
import { openPglite, openPostgres } from '../src/api/kernel/drivers.ts';
import { createCore, type Core, type Host } from '../src/api/kernel/core.ts';
import { installPlatform, provisionTenant } from '../src/api/modules/platform/provision.ts';
import { SHOWCASE } from '../src/hosts/install.ts';
import { AiGateway } from '../src/api/modules/ai/gateway.ts';
import { openVault } from '../src/api/kernel/vault.ts';
import { asset, IMAGE, migrations, PG, TEMPLATE } from './socle.ts';

/** Clé de coffre des tests, sans valeur ailleurs. */
const TEST_KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
/** Le ménage automatique de PostgreSQL peut tenir la base un instant, sans qu'un compte ordinaire ait le droit de l'interrompre. */
async function dropBase(root: Awaited<ReturnType<typeof openPostgres>>, name: string): Promise<void> {
  for (let i = 0; ; i++)
    try {
      await root.exec(`drop database if exists ${name} with (force)`);
      return;
    } catch (e) {
      if (i > 20) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
}
/** Affaires de la démonstration, sous un repère fixe : leur numéro, lui, suit l'année de réception et change avec le jour où les essais tournent. */
export const AFFAIRS: Record<string, string> = {
  '009': 'Maintien en condition opérationnelle du système d’information',
  '010': 'Refonte de l’extranet locataires',
  '011': 'Supervision des bornes de recharge',
  '012': 'Modernisation de la maintenance terrain',
  '013': 'Renfort de l’équipe plateforme cloud',
  '014': 'Migration du système d’information industriel',
  '015': 'Plateforme de données de santé',
};
export interface Bench {
  core: Core;
  root: Db;
  db: Db;
  host: Host;
  api: Hono;
  people: any[];
  as(lastName: string): Promise<Client>;
  anonymous: Client;
  affair(end: string): Promise<any>;
  idle(): Promise<void>;
  close(): Promise<void>;
}
export async function bench(
  o: { ai?: AiGateway; mode?: Host['mode']; empty?: boolean; core?: Partial<Pick<Core, 'mail' | 'vault' | 'net' | 'origin'>> } = {},
): Promise<Bench> {
  const name = `adjugo_t_${process.pid}_${Math.random().toString(36).slice(2, 8)}`,
    root = PG ? await openPostgres(PG) : null;
  if (root) await root.exec(`create database ${name}${o.empty ? '' : ` template ${TEMPLATE}`}`);
  const driver = PG
    ? await openPostgres(PG.replace(/\/[^/]*$/, `/${name}`))
    : o.empty
      ? await openPglite()
      : await openPglite(undefined, { loadDataDir: new Blob([await readFile(IMAGE)]) } as any);
  const all = await Db.open(driver);
  let core: Core;
  const runner = createRunner(() => core);
  core = createCore({
    mode: o.mode ?? 'serveur',
    version: 'test',
    root: all,
    blobs: databaseBlobs,
    ai: o.ai ?? new AiGateway(null, false),
    kick: runner.kick,
    asset,
    showcase: !o.empty,
    ...(o.mode === 'navigateur' ? {} : { vault: await openVault(TEST_KEY) }),
    ...o.core,
  });
  if (o.empty) {
    await migrate(all, await migrations());
    await installPlatform(core);
    await provisionTenant(core, { id: 'org_essai', name: 'Cabinet d’essai', slug: 'essai', status: 'active' });
  } else await all.loadCatalog();
  const host = await core.at(o.empty ? 'org_essai' : SHOWCASE),
    db = host.db;
  const api = createApi(core),
    tokens = new Map<string, Client>(),
    anonymous = client(api);
  const people = await db.q<any>(
    `select u.id, u.first_name, u.last_name, u.email, coalesce((select array_agg(r.key) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '{}') as roles from users u`,
  );
  const as = async (lastName: string) => {
    if (!tokens.has(lastName)) {
      const u = people.find((p) => p.lastName === lastName);
      if (!u) throw new Error(`Compte de démonstration inconnu : ${lastName}`);
      const r = await api.request('http://adjugo.local/api/session/demonstration', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: u.id }),
      });
      const token = r.headers.get('set-cookie')?.match(/adjugo_session=([^;]+)/)?.[1] ?? ((await r.json()) as any).token;
      tokens.set(lastName, client(api, token));
    }
    return tokens.get(lastName)!;
  };
  return {
    core,
    root: all,
    db,
    host,
    api,
    people,
    as,
    anonymous,
    async affair(end) {
      const a = await db.one<any>(`select * from affairs where name = $1`, [AFFAIRS[end]]);
      if (!a) throw new Error(`Affaire ${end} absente`);
      return a;
    },
    async idle() {
      runner.kick();
      await runner.idle();
    },
    async close() {
      runner.stop();
      await runner.idle();
      await all.close();
      if (root) {
        await dropBase(root, name);
        await root.close();
      }
    },
  };
}
/** Statut et code d'erreur d'un appel qui doit échouer. */
export const refusal = (p: Promise<unknown>): Promise<{ status: number; code: string; message: string }> =>
  p.then(
    () => {
      throw new Error('L’appel aurait dû être refusé');
    },
    (e) => ({ status: e.status, code: e.code, message: e.message }),
  );
