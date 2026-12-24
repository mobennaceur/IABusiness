/** Ouverture d'une entreprise cliente : sa fiche, son abonnement, ses référentiels, son premier administrateur. */
import { addDays, today } from '@shared/dates.ts';
import { DEFAULT_ROLES, type Permission, type RoleKey } from '@shared/permissions.ts';
import {
  DEFAULT_QUOTAS,
  FEATURES,
  LICENCE_CENTS,
  TRIAL_DAYS,
  VAT_RATE,
  type BillingRules,
  type TenantKind,
  type TenantStatus,
} from '@shared/saas.ts';
import { installBase, type BaseIds } from '../../../db/seed/base.ts';
import type { Core, Host } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import { conflict } from '../../kernel/errors.ts';
import { platformJournal, SYSTEM } from '../../kernel/journal.ts';
import { emptyTenant } from '../../kernel/tables.ts';
import { periodFrom } from './billing.ts';
import { setting } from './invoices.ts';

/** Réglages de la plateforme posés au premier démarrage. L'émetteur des factures reste vide : son identité légale se saisit, elle ne se devine pas. */
export async function installPlatform(core: Core): Promise<void> {
  const db = core.platform;
  if (await db.one(`select 1 from platform_settings limit 1`)) return;
  await db.tx(async (t) => {
    await t.insert('platform_settings', [
      { key: 'fonctions', value: Object.fromEntries(Object.keys(FEATURES).map((f) => [f, true])) },
      { key: 'quotas', value: DEFAULT_QUOTAS },
      {
        key: 'emetteur',
        value: {
          legalName: '',
          legalForm: '',
          capital: '',
          registration: '',
          registry: '',
          vatNumber: '',
          addressLine1: '',
          postalCode: '',
          city: '',
          country: 'FR',
          email: '',
          iban: '',
          bic: '',
        },
      },
      {
        key: 'facturation',
        value: {
          vatRate: VAT_RATE,
          paymentDays: 30,
          lateRate: null,
          numberPrefix: 'F',
          reminderDays: [3, 10, 20],
          suspendAfterDays: 30,
          retentionDays: 90,
          trialDays: TRIAL_DAYS,
        },
      },
      { key: 'inscription', value: { open: false } },
    ]);
    await t.insert('plans', {
      id: newId('pln'),
      key: 'licence',
      name: 'Licence Adjugo',
      description: 'Toutes les fonctions, par utilisateur actif sous licence.',
      unitAmountCents: LICENCE_CENTS,
      trialDays: TRIAL_DAYS,
    });
  });
}

/** Permissions apparues avec la version 2 : agents, offres, échanges, authentification, abonnement. */
const SINCE_2: Permission[] = [
  'offre.voir',
  'offre.gerer',
  'offre.gerer.toutes',
  'offre.valider',
  'agent.utiliser',
  'agent.valider',
  'agent.superviser',
  'donnees.importer',
  'donnees.exporter',
  'admin.securite',
  'admin.abonnement',
];
/**
 * Entreprise venue de la version 1.0, d'avant les abonnements : elle en reçoit un, au prix public, à partir d'aujourd'hui. La période en cours n'est pas facturée.
 * Ses rôles livrés gagnent les permissions des nouvelles fonctions ; ce qu'un administrateur avait retiré ne revient pas, et ses rôles sur mesure ne bougent pas.
 */
export async function adoptTenants(core: Core): Promise<number> {
  const db = core.platform,
    now = today(),
    rows = await db.q<{ id: string; name: string; country: string; seats: number }>(
      `select t.id, t.name, t.country, (select count(*)::int from users u where u.tenant_id = t.id and u.active and u.licensed) as seats from tenants t where t.purged_at is null and not exists (select 1 from subscriptions s where s.tenant_id = t.id)`,
    );
  if (!rows.length) return 0;
  const plan = (await db.one<{ id: string; unitAmountCents: number }>(
    `select id, unit_amount_cents from plans where active order by position limit 1`,
  ))!;
  for (const t of rows)
    await db
      .tx(async (x) => {
        await x.q(`insert into billing_profiles (tenant_id, legal_name, country) values ($1, $2, $3) on conflict (tenant_id) do nothing`, [
          t.id,
          t.name,
          t.country,
        ]);
        await x.insert('subscriptions', {
          id: newId('abo'),
          tenantId: t.id,
          planId: plan.id,
          status: 'active',
          unitAmountCents: plan.unitAmountCents,
          startedOn: now,
          periodStart: now,
          periodEnd: periodFrom(now, now).end,
          periodAmountCents: plan.unitAmountCents,
          billedUntil: periodFrom(now, now).end,
          activatedAt: new Date().toISOString(),
          paidSeats: t.seats,
        });
        await platformJournal(x, SYSTEM, {
          action: 'reprendre',
          objectType: 'entreprise',
          objectId: t.id,
          tenant: t.id,
          summary: `Abonnement ouvert pour « ${t.name} », reprise de la version précédente`,
        });
      })
      .then(async () => {
        const { db: own } = await core.at(t.id);
        for (const [key, r] of Object.entries(DEFAULT_ROLES) as [RoleKey, { permissions: Permission[] }][])
          await own.q(
            `update roles set permissions = array(select distinct p from unnest(permissions || $2::text[]) p order by p) where key = $1 and system`,
            [key, r.permissions.filter((p) => SINCE_2.includes(p))],
          );
      });
  return rows.length;
}

export interface NewTenant {
  id?: string;
  name: string;
  slug: string;
  kind?: TenantKind;
  status?: TenantStatus;
  sector?: string | null;
  sizeLabel?: string | null;
  country?: string;
  trialDays?: number;
  createdBy?: string | null;
}
export const slugOf = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '') || 'entreprise';

/** Crée l'entreprise et pose ses référentiels. Rien n'est partagé avec une autre : chacune reçoit ses propres lignes. */
export async function provisionTenant(core: Core, n: NewTenant): Promise<{ host: Host; base: BaseIds }> {
  const id = n.id ?? newId('org'),
    status = n.status ?? 'essai',
    db = core.platform,
    now = today();
  if (await db.one(`select 1 from tenants where slug = $1`, [n.slug]))
    throw conflict(`L’identifiant « ${n.slug} » est déjà pris par une autre entreprise.`);
  const plan = (await db.one<{ id: string; unitAmountCents: number }>(
      `select id, unit_amount_cents from plans where active order by position limit 1`,
    ))!,
    trialEndsOn = status === 'essai' ? addDays(now, n.trialDays ?? (await setting<BillingRules>(db, 'facturation')).trialDays) : null,
    template = await core.asset('modeles/adjugo-reference.pptx');
  // Une seule transaction : une ouverture qui échoue ne laisse pas une entreprise sans rôles, dont l'identifiant resterait pris.
  const base = await db.tx(async (t) => {
    await t.insert('tenants', {
      id,
      slug: n.slug,
      name: n.name,
      kind: n.kind ?? 'client',
      status,
      sector: n.sector ?? null,
      sizeLabel: n.sizeLabel ?? null,
      country: n.country ?? 'FR',
      trialEndsOn,
      createdBy: n.createdBy ?? null,
    });
    await t.insert('billing_profiles', { tenantId: id, legalName: n.name, country: n.country ?? 'FR' });
    await t.insert('subscriptions', {
      id: newId('abo'),
      tenantId: id,
      planId: plan.id,
      status: status === 'essai' ? 'essai' : 'active',
      unitAmountCents: plan.unitAmountCents,
      periodAmountCents: plan.unitAmountCents,
      startedOn: now,
      periodStart: now,
      periodEnd: trialEndsOn ?? periodFrom(now, now).end,
      activatedAt: status === 'essai' ? null : new Date().toISOString(),
    });
    return t.under({ kind: 'entreprise', tenant: id }, (own) => installBase(own, template, n.name));
  });
  return { host: await core.at(id), base };
}
/** Efface une entreprise dont l'ouverture n'a pas abouti. Réservé à ce cas : elle n'a encore ni facture ni contenu. */
export async function discardTenant(core: Core, id: string): Promise<void> {
  await emptyTenant(core.root, id);
  await core.platform.q(`delete from tenants where id = $1 and not exists (select 1 from invoices where tenant_id = $1)`, [id]);
  core.forget(id);
}
