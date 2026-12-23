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
export async function boot(o: BootOptions): Promise<Booted> {
  const db = await Db.open(o.driver);
  o.report?.(2, 'Ouverture de la base');
  await migrate(db, o.migrations);
  let host: Host;
  const runner = createRunner(() => host);
  host = { mode: o.mode, demo: o.demo, version: VERSION, db, blobs: o.blobs ?? databaseBlobs, ai: o.ai, kick: runner.kick, asset: o.asset };
  const api = createApi(host), fresh = !(await isInstalled(db));
  if (fresh) {
    const base = await installBase(db, await o.asset('modeles/bidops-reference.pptx'));
    if (o.demo) await installDemo({ host, api, idle: runner.idle, base, report: o.report });
  }
  await recoverJobs(db);
  runner.kick();
  return { host, api, runner, fresh };
}
/** Une passe d'alertes au plus par heure, même si plusieurs processus partagent la base. */
export async function scheduleAlerts(host: Host): Promise<void> {
  if (!(await host.db.one(`select 1 from jobs where type = 'alertes' and (status in ('en_attente', 'en_cours') or created_at > now() - interval '55 minutes') limit 1`))) await enqueue(host.db, 'alertes', {});
  await host.db.q(`delete from jobs where type = 'alertes' and finished_at < now() - interval '2 days'`);
  host.kick();
}
