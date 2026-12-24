/** Entreprise courante : son état, ses fonctions ouvertes, ses limites, et la mesure de ce qu'elle consomme. */
import { today } from '@shared/dates.ts';
import { DEFAULT_QUOTAS, FEATURES, QUOTAS, type Feature, type Metric, type Quotas, type TenantKind, type TenantStatus } from '@shared/saas.ts';
import { num } from '@shared/format.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  kind: TenantKind;
  status: TenantStatus;
  trialEndsOn: string | null;
  /** Opération qui suspend les écritures. */ maintenance: string | null;
  features: Set<Feature>;
  quotas: Quotas;
}

/** Une fonction est ouverte si le réglage général l'ouvre et si rien ne la coupe pour l'entreprise, ou si elle y est ouverte par exception. */
export const openFeatures = (general: Record<string, boolean>, own: Record<string, boolean>): Set<Feature> =>
  new Set((Object.keys(FEATURES) as Feature[]).filter((f) => own[f] ?? general[f] ?? true));

export async function loadTenant(platform: Db, id: string): Promise<Tenant | undefined> {
  const t = await platform.one<any>(
    `select t.id, t.slug, t.name, t.kind, t.status, t.trial_ends_on, t.maintenance, t.quotas, t.features, coalesce((select value from platform_settings where key = 'fonctions'), '{}') as general, coalesce((select value from platform_settings where key = 'quotas'), '{}') as defaults from tenants t where t.id = $1`,
    [id],
  );
  return (
    t && {
      id: t.id,
      slug: t.slug,
      name: t.name,
      kind: t.kind,
      status: t.status,
      trialEndsOn: t.trialEndsOn,
      maintenance: t.maintenance,
      features: openFeatures(t.general, t.features),
      quotas: { ...DEFAULT_QUOTAS, ...t.defaults, ...t.quotas },
    }
  );
}

/** Compte une action. L'écriture suit la transaction en cours : une action annulée n'est pas comptée. */
export async function meter(db: Db, metric: Metric, n = 1): Promise<void> {
  if (n)
    await db.q(
      `insert into usage_counters (tenant_id, day, metric, value) values ($1, $2, $3, $4) on conflict (tenant_id, day, metric) do update set value = usage_counters.value + excluded.value`,
      [db.tenant, today(), metric, n],
    );
}
export const usedThisMonth = async (db: Db, metric: Metric): Promise<number> =>
  (await db.one<{ n: number }>(
    `select coalesce(sum(value), 0)::float8 as n from usage_counters where metric = $1 and day >= date_trunc('month', current_date)::date`,
    [metric],
  ))!.n;

/** Refuse une action qui ferait dépasser une limite, en nommant la limite et qui peut la relever. */
export function withinQuota(t: Tenant, key: keyof Quotas, wanted: number): void {
  const max = t.quotas[key];
  if (max !== null && wanted > max)
    throw new AppError(
      402,
      'quota',
      `Limite atteinte : ${num(max)} ${QUOTAS[key].unit}. L’administrateur de votre entreprise peut demander à la relever.`,
      { quota: key, max, wanted },
    );
}
