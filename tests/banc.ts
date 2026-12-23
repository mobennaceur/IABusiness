/** Banc d'essai : la même API que les hôtes, sur une copie de la base de démonstration. */
import { readFile } from 'node:fs/promises';
import type { Hono } from 'hono';
import { createApi, createRunner } from '../src/api/app.ts';
import { client, type Client } from '../src/api/client.ts';
import { databaseBlobs } from '../src/api/kernel/blobs.ts';
import { Db, migrate } from '../src/api/kernel/db.ts';
import { openPglite, openPostgres } from '../src/api/kernel/drivers.ts';
import type { Host } from '../src/api/kernel/route.ts';
import { AiGateway } from '../src/api/modules/ai/gateway.ts';
import { installBase } from '../src/db/seed/base.ts';
import { asset, IMAGE, migrations, PG, TEMPLATE } from './socle.ts';

export interface Bench { db: Db; host: Host; api: Hono; people: any[]; as(lastName: string): Promise<Client>; anonymous: Client; affair(end: string): Promise<any>; idle(): Promise<void>; close(): Promise<void> }
export async function bench(o: { ai?: AiGateway; mode?: Host['mode']; demo?: boolean; empty?: boolean } = {}): Promise<Bench> {
  const name = `bidops_t_${process.pid}_${Math.random().toString(36).slice(2, 8)}`, root = PG ? await openPostgres(PG) : null;
  if (root) await root.exec(`create database ${name}${o.empty ? '' : ` template ${TEMPLATE}`}`);
  const driver = PG ? await openPostgres(PG.replace(/\/[^/]*$/, `/${name}`)) : o.empty ? await openPglite() : await openPglite(undefined, { loadDataDir: new Blob([await readFile(IMAGE)]) } as any);
  const db = await Db.open(driver);
  if (o.empty) { await migrate(db, await migrations()); await installBase(db, await asset('modeles/bidops-reference.pptx')); } else await db.loadCatalog();
  let host: Host;
  const runner = createRunner(() => host);
  host = { mode: o.mode ?? 'serveur', demo: o.demo ?? !o.empty, version: 'test', db, blobs: databaseBlobs, ai: o.ai ?? new AiGateway(null, false), kick: runner.kick, asset };
  const api = createApi(host), tokens = new Map<string, Client>(), anonymous = client(api);
  const people = await db.q<any>(`select u.id, u.first_name, u.last_name, u.email, coalesce((select array_agg(r.key) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '{}') as roles from users u`);
  const as = async (lastName: string) => {
    if (!tokens.has(lastName)) {
      const u = people.find((p) => p.lastName === lastName);
      if (!u) throw new Error(`Compte de démonstration inconnu : ${lastName}`);
      const r = await api.request('http://bidops.local/api/session/demonstration', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: u.id }) });
      const token = r.headers.get('set-cookie')?.match(/bidops_session=([^;]+)/)?.[1] ?? ((await r.json()) as any).token;
      tokens.set(lastName, client(api, token));
    }
    return tokens.get(lastName)!;
  };
  return {
    db, host, api, people, as, anonymous,
    async affair(end) { const a = await db.one<any>(`select * from affairs where reference like '%2026-' || $1`, [end]); if (!a) throw new Error(`Affaire ${end} absente`); return a; },
    async idle() { runner.kick(); await runner.idle(); },
    async close() { runner.stop(); await runner.idle(); await db.close(); if (root) { await root.exec(`drop database if exists ${name} with (force)`); await root.close(); } },
  };
}
/** Statut et code d'erreur d'un appel qui doit échouer. */
export const refusal = (p: Promise<unknown>): Promise<{ status: number; code: string; message: string }> => p.then(() => { throw new Error('L’appel aurait dû être refusé'); }, (e) => ({ status: e.status, code: e.code, message: e.message }));
