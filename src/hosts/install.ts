/** Démarrage commun aux deux hôtes : schéma, contrôle du cloisonnement, réglages de la plateforme, espace de démonstration si demandé. */
import type { Hono } from 'hono';
import { createApi, createRunner } from '../api/app.ts';
import { databaseBlobs } from '../api/kernel/blobs.ts';
import { createCore, type Core, type CoreOptions } from '../api/kernel/core.ts';
import { checkIsolation, Db, migrate, type RawDriver } from '../api/kernel/db.ts';
import { enqueue } from '../api/kernel/jobs.ts';
import { dropShowcase } from '../api/kernel/tables.ts';
import { ensureWorkflow } from '../api/modules/workflow-engine.ts';
import { runBilling } from '../api/modules/platform/billing.ts';
import { adoptTenants, installPlatform, provisionTenant } from '../api/modules/platform/provision.ts';
import { installDemo } from '../db/seed/demo.ts';
import { installPlatformDemo } from '../db/seed/platform.ts';
import { today } from '@shared/dates.ts';
import { aged, type Showing } from '@shared/showcase.ts';

export const VERSION = '2.1.2';
export interface BootOptions
  extends
    Pick<CoreOptions, 'mode' | 'ai' | 'asset'>,
    Partial<Pick<CoreOptions, 'blobs' | 'vault' | 'mail' | 'read' | 'net' | 'origin' | 'showcase'>> {
  driver: RawDriver;
  migrations: Record<string, string>;
  /** Travaux traités de front. */ loops?: number;
  /** Plusieurs processus peuvent partager la base. */ shared?: boolean;
  report?(percent: number, step: string): void;
}
export interface Booted {
  core: Core;
  api: Hono;
  runner: ReturnType<typeof createRunner>;
  /** Espace de démonstration construit à ce démarrage. */ fresh: boolean;
  /** Une personne va enregistrer quelque chose : la démonstration de ce navigateur ne sera plus remplacée sans son accord. */ touch(): Promise<void>;
}
/** Repère posé pendant le chargement de la démonstration et retiré à la fin. S'il est encore là au démarrage, le chargement a été interrompu : l'espace est supprimé et le chargement reprend. */
const LOADING = 'chargement_demonstration';
export const SHOWCASE = 'org_demonstration';

export async function boot(o: BootOptions): Promise<Booted> {
  const root = await Db.open(o.driver);
  o.report?.(2, 'Ouverture de la base');
  await migrate(root, o.migrations);
  await checkIsolation(root);
  let core: Core;
  const runner = createRunner(() => core, o.loops);
  core = createCore({
    mode: o.mode,
    version: VERSION,
    root,
    blobs: o.blobs ?? databaseBlobs,
    ai: o.ai,
    vault: o.vault,
    mail: o.mail,
    read: o.read,
    net: o.net,
    origin: o.origin,
    showcase: o.showcase,
    asset: o.asset,
    kick: runner.kick,
  });
  const api = createApi(core);
  let fresh = false;
  try {
    await installPlatform(core);
    await adoptTenants(core);
    if (o.showcase) {
      const half = await root.one(`select 1 from settings where tenant_id = $1 and key = $2`, [SHOWCASE, LOADING]);
      if (half) await unload(root, o.mode);
      if (half || !(await root.one(`select 1 from tenants where id = $1`, [SHOWCASE]))) {
        fresh = true;
        const { host, base } = await provisionTenant(core, {
          id: SHOWCASE,
          name: 'Cabinet Orvelane',
          slug: 'orvelane',
          kind: 'demonstration',
          status: 'active',
          sector: 'Conseil et ingénierie informatique',
          sizeLabel: '250 personnes',
        });
        await host.db.insert('settings', { key: LOADING, value: { depuis: new Date().toISOString() } });
        await installDemo({ core, host, api, idle: runner.idle, base, report: o.report });
        // Les entreprises clientes fictives n'existent que dans le navigateur : la console d'un vrai service ne montre que de vrais clients.
        if (o.mode === 'navigateur') await installPlatformDemo(core, host, (p, t) => o.report?.(p, t));
        await host.db.remove('settings', { key: LOADING });
        if (o.mode === 'navigateur')
          await core.platform.q(
            `insert into platform_settings (key, value) values ('demonstration', $1::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`,
            [{ version: VERSION, on: today(), touched: false } satisfies Showing],
          );
        o.report?.(100, 'Prêt');
      }
    }
    // Entreprises ouvertes avant l'arrivée des workflows : elles reçoivent le workflow livré, et leurs affaires y sont rattachées.
    for (const t of await root.q<{ id: string }>(
      `select id from tenants t where purged_at is null and not exists (select 1 from workflows w where w.tenant_id = t.id)`,
    ))
      await (await core.at(t.id)).db.tx(ensureWorkflow);
    await runner.recover(!o.shared);
    if (o.shared)
      (
        setInterval(() => {
          runner
            .recover(false)
            .then(runner.kick)
            .catch((e) => console.error('[travaux]', e));
        }, 60_000) as { unref?(): void }
      ).unref?.();
  } catch (e) {
    runner.stop();
    throw e;
  }
  runner.kick();
  let touched = o.mode !== 'navigateur';
  const touch = async () => {
    if (touched) return;
    await core.platform.q(`update platform_settings set value = value || '{"touched": true}'::jsonb, updated_at = now() where key = 'demonstration'`);
    touched = true;
  };
  return { core, api, runner, fresh, touch };
}
/** Démonstration périmée où personne n'a rien enregistré : elle peut être reconstruite sans rien demander. */
export async function disposable(driver: RawDriver, version = VERSION): Promise<boolean> {
  if (!(await driver.query(`select to_regclass('public.platform_settings') is not null as ok`)).rows[0]?.ok) return false;
  const s = (await driver.query(`select value from platform_settings where key = 'demonstration'`)).rows[0]?.value as Showing | undefined;
  return !!s && !s.touched && aged(s, version);
}
/** Reprend un chargement interrompu : dans le navigateur, tout ce que porte la base vient de la démonstration. */
async function unload(root: Db, mode: BootOptions['mode']): Promise<void> {
  if (mode === 'navigateur') {
    await root.q(`update tenants set kind = 'demonstration'`);
    await root.q(`delete from platform_users where email like '%.exemple'`);
    await root.q(`delete from error_events where fingerprint like 'demo-%'`);
  }
  for (const t of await root.q<{ id: string }>(mode === 'navigateur' ? `select id from tenants` : `select id from tenants where id = '${SHOWCASE}'`))
    await dropShowcase(root, t.id);
}
/**
 * Une passe d'alertes au plus par heure et par entreprise, même si plusieurs processus partagent la base.
 * Le ménage passe aussi chez les entreprises suspendues ou parties : leurs traces et leurs archives échues doivent s'effacer comme ailleurs.
 */
export async function scheduleAlerts(core: Core): Promise<void> {
  for (const [type, where, wait] of [
    ['alertes', `t.status in ('essai', 'active')`, '55 minutes'],
    ['menage', 't.purged_at is null', '5 hours 55 minutes'],
  ] as const) {
    const due = await core.platform.q<{ id: string }>(
      `select t.id from tenants t where ${where} and not exists (select 1 from jobs j where j.tenant_id = t.id and j.type = $1 and (j.status in ('en_attente', 'en_cours') or j.created_at > now() - $2::interval))`,
      [type, wait],
    );
    for (const t of due) await enqueue((await core.at(t.id)).db, type, {});
  }
  core.kick();
}
/**
 * Cycle de facturation, une fois par jour. Les comptes de démonstration n'y passent pas d'eux-mêmes : leur histoire reste telle qu'on la présente.
 * Le repère du jour distingue un cycle commencé d'un cycle fini : celui qu'un arrêt a coupé reprend, au démarrage suivant ou après dix minutes de silence.
 */
export async function scheduleBilling(
  core: Core,
  o: { /** Aucun autre processus ne travaille sur cette base. */ alone?: boolean; stopping?(): boolean } = {},
): Promise<void> {
  const day = today(),
    mine = await core.platform.one(
      `insert into platform_settings (key, value) values ('cycle', $1) on conflict (key) do update set value = excluded.value, updated_at = now()
    where platform_settings.value->>'day' is distinct from $2 or (platform_settings.value->>'finishedAt' is null and (platform_settings.updated_at < now() - interval '10 minutes' or $3)) returning key`,
      [{ day, startedAt: new Date().toISOString(), finishedAt: null, tenants: 0, notes: 0 }, day, !!o.alone],
    );
  if (mine) await runBilling(core, { stopping: o.stopping });
}
