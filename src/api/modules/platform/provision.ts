/** Ouverture d'une entreprise cliente : sa fiche, son abonnement, ses référentiels, son premier administrateur. */
import { addDays, today } from '@shared/dates.ts';
import { DEFAULT_QUOTAS, FEATURES, LICENCE_CENTS, TRIAL_DAYS, VAT_RATE, type TenantKind, type TenantStatus } from '@shared/saas.ts';
import { installBase, type BaseIds } from '../../../db/seed/base.ts';
import type { Core, Host } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import { conflict } from '../../kernel/errors.ts';

/** Réglages de la plateforme posés au premier démarrage. L'émetteur des factures reste vide : son identité légale se saisit, elle ne se devine pas. */
export async function installPlatform(core: Core): Promise<void> {
  const db = core.platform;
  if (await db.one(`select 1 from platform_settings limit 1`)) return;
  await db.tx(async (t) => {
    await t.insert('platform_settings', [
      { key: 'fonctions', value: Object.fromEntries(Object.keys(FEATURES).map((f) => [f, true])) },
      { key: 'quotas', value: DEFAULT_QUOTAS },
      { key: 'emetteur', value: { legalName: '', legalForm: '', capital: '', registration: '', registry: '', vatNumber: '', addressLine1: '', postalCode: '', city: '', country: 'FR', email: '', iban: '', bic: '' } },
      { key: 'facturation', value: { vatRate: VAT_RATE, paymentDays: 30, lateRate: null, numberPrefix: 'F', reminderDays: [3, 10, 20], suspendAfterDays: 30, retentionDays: 90, trialDays: TRIAL_DAYS } },
      { key: 'inscription', value: { open: false } },
    ]);
    await t.insert('plans', { id: newId('pln'), key: 'licence', name: 'Licence Adjugo', description: 'Toutes les fonctions, par utilisateur actif sous licence.', unitAmountCents: LICENCE_CENTS, trialDays: TRIAL_DAYS });
  });
}

export interface NewTenant { id?: string; name: string; slug: string; kind?: TenantKind; status?: TenantStatus; sector?: string | null; sizeLabel?: string | null; country?: string; trialDays?: number; createdBy?: string | null }
export const slugOf = (name: string): string => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'entreprise';

/** Crée l'entreprise et pose ses référentiels. Rien n'est partagé avec une autre : chacune reçoit ses propres lignes. */
export async function provisionTenant(core: Core, n: NewTenant): Promise<{ host: Host; base: BaseIds }> {
  const id = n.id ?? newId('org'), status = n.status ?? 'essai', db = core.platform, now = today();
  if (await db.one(`select 1 from tenants where slug = $1`, [n.slug])) throw conflict(`L’identifiant « ${n.slug} » est déjà pris par une autre entreprise.`);
  const plan = (await db.one<{ id: string; unitAmountCents: number; trialDays: number }>(`select id, unit_amount_cents, trial_days from plans where active order by position limit 1`))!, trialEndsOn = status === 'essai' ? addDays(now, n.trialDays ?? plan.trialDays) : null;
  await db.tx(async (t) => {
    await t.insert('tenants', { id, slug: n.slug, name: n.name, kind: n.kind ?? 'client', status, sector: n.sector ?? null, sizeLabel: n.sizeLabel ?? null, country: n.country ?? 'FR', trialEndsOn, createdBy: n.createdBy ?? null });
    await t.insert('billing_profiles', { tenantId: id, legalName: n.name, country: n.country ?? 'FR' });
    await t.insert('subscriptions', { id: newId('abo'), tenantId: id, planId: plan.id, status: status === 'essai' ? 'essai' : 'active', unitAmountCents: plan.unitAmountCents, startedOn: now, periodStart: now, periodEnd: trialEndsOn ?? addDays(now, 30) });
  });
  const host = await core.at(id), base = await installBase(host.db, await core.asset('modeles/adjugo-reference.pptx'), n.name);
  return { host, base };
}
