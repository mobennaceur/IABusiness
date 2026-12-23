/** Démarrage commun aux deux hôtes : schéma, référentiels, jeu de démonstration si demandé. */
import type { Hono } from 'hono';
import { createApi, createRunner } from '../api/app.ts';
import { databaseBlobs, type BlobStore } from '../api/kernel/blobs.ts';
import { Db, migrate, type RawDriver } from '../api/kernel/db.ts';
import { recoverJobs, enqueue } from '../api/kernel/jobs.ts';
import type { Host } from '../api/kernel/route.ts';
import type { AiGateway } from '../api/modules/ai/gateway.ts';
import { installBase, isInstalled } from '../db/seed/base.ts';
import { installDemo } from '../db/seed/demo.ts';

export const VERSION = '1.0.0';
export interface BootOptions { mode: Host['mode']; demo: boolean; driver: RawDriver; migrations: Record<string, string>; ai: AiGateway; asset: Host['asset']; blobs?: BlobStore; report?(percent: number, step: string): void }
export interface Booted { host: Host; api: Hono; runner: ReturnType<typeof createRunner>; fresh: boolean }
/** Repère posé pendant le chargement de la démonstration et retiré à la fin. S'il est encore là au démarrage, le chargement a été interrompu : la base est vidée et le chargement reprend. Une base réelle ne le porte jamais. */
const LOADING = 'chargement_demonstration';
async function clearHalfLoaded(db: Db): Promise<void> {
  if (!(await db.one(`select 1 from settings where key = $1`, [LOADING]))) return;
  const tables = (await db.q<{ t: string }>(`select tablename as t from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'`)).map((x) => `"${x.t}"`);
  await db.exec(`truncate ${tables.join(', ')} cascade`);
}
export async function boot(o: BootOptions): Promise<Booted> {
  const db = await Db.open(o.driver);
  o.report?.(2, 'Ouverture de la base');
  await migrate(db, o.migrations);
  let host: Host;
  const runner = createRunner(() => host);
  host = { mode: o.mode, demo: o.demo, version: VERSION, db, blobs: o.blobs ?? databaseBlobs, ai: o.ai, kick: runner.kick, asset: o.asset };
  if (o.demo) await clearHalfLoaded(db);
  const api = createApi(host), fresh = !(await isInstalled(db));
  try {
    if (fresh) {
      const template = await o.asset('modeles/bidops-reference.pptx'), base = await db.tx(async (t) => { const ids = await installBase(t, template); if (o.demo) await t.insert('settings', { key: LOADING, value: { depuis: new Date().toISOString() } }); return ids; });
      if (o.demo) { await installDemo({ host, api, idle: runner.idle, base, report: o.report }); await db.remove('settings', { key: LOADING }); }
    }
    await recoverJobs(db);
  } catch (e) { runner.stop(); throw e; }
  runner.kick();
  return { host, api, runner, fresh };
}
/** Une passe d'alertes au plus par heure, même si plusieurs processus partagent la base. */
export async function scheduleAlerts(host: Host): Promise<void> {
  if (!(await host.db.one(`select 1 from jobs where type = 'alertes' and (status in ('en_attente', 'en_cours') or created_at > now() - interval '55 minutes') limit 1`))) await enqueue(host.db, 'alertes', {});
  await host.db.q(`delete from jobs where type = 'alertes' and finished_at < now() - interval '2 days'`);
  host.kick();
}
