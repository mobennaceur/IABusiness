/** Console d'exploitation : entreprises clientes, licences, facturation, supervision, réglages, équipe et journal. L'exploitant voit l'état du service, jamais le contenu des dossiers. */
import { z } from 'zod';
import { addDays, formatDay, today } from '@shared/dates.ts';
import { cents, ofName, plural } from '@shared/format.ts';
import { ENTERED_METHODS, FEATURES, METRICS, PLATFORM_ROLES, QUOTAS, type Issuer, type PlatformRole, type Quotas } from '@shared/saas.ts';
import { openPlatformSession, PLATFORM_COOKIE, SESSION_HOURS } from '../../kernel/auth.ts';
import { hashPassword, newId, sha256, verifyPassword } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../../kernel/errors.ts';
import { journal, platformJournal } from '../../kernel/journal.ts';
import { file, patchOf, route, type Ctx, type Route } from '../../kernel/route.ts';
import { openFeatures } from '../../kernel/tenancy.ts';
import { checkFactor, matchTotp, newRecoveryCodes, newTotpSecret, totpUri } from '../../kernel/totp.ts';
import { keep, reveal } from '../../kernel/vault.ts';
import { cookie, inviteLink, LOCK_MINUTES, MAX_FAILURES, weakness } from '../session.ts';
import { advance, decide, forecast, runBilling, UNPAID } from './billing.ts';
import {
  carryOver,
  creditInvoice,
  draftInvoice,
  dropDraft,
  invoicePdf,
  missingBuyer,
  missingIssuer,
  recordPayment,
  rewriteDraft,
  sendInvoice,
  setting,
} from './invoices.ts';
import { applyEvent, configurePayments, openProvider, paymentState } from './payments.ts';
import { discardTenant, provisionTenant, slugOf } from './provision.ts';
import { BRAND } from '@shared/brand.ts';

type C = Ctx<any, any>;
const log = (
  c: C,
  action: string,
  objectType: string,
  objectId: string | null,
  summary: string,
  tenant?: string | null,
  details?: unknown,
  db: Db = c.db,
) => platformJournal(db, c.operator, { action, objectType, objectId, tenant: tenant ?? null, summary, details }, c.requestId);
const org = async (c: C, id = c.params.id!): Promise<any> => {
  const t = await c.db.one<any>(`select * from tenants where id = $1`, [id]);
  if (!t) throw notFound('Entreprise');
  return t;
};
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/),
  quotas = z
    .object(Object.fromEntries(Object.keys(QUOTAS).map((k) => [k, z.number().min(0).nullable()])) as Record<keyof Quotas, z.ZodNullable<z.ZodNumber>>)
    .partial(),
  features = z.partialRecord(z.enum(Object.keys(FEATURES) as [keyof typeof FEATURES]), z.boolean());
const SEATS = `(select count(*)::int from users u where u.tenant_id = t.id and u.active and u.licensed)`,
  DUE = `(i.total_cents - i.paid_cents - i.credited_cents)`;
const INVOICE = `select i.id, i.tenant_id, i.number, i.kind, i.status, i.reason, i.corrects_id, i.issued_on, i.due_on, i.period_start, i.period_end, i.net_cents::float8, i.vat_cents::float8, i.total_cents::float8, i.paid_cents::float8, i.credited_cents::float8, greatest(${DUE}, 0)::float8 as due_cents, case when i.kind = 'facture' and i.number is not null then greatest(-${DUE}, 0) else 0 end::float8 as over_cents, i.manual, i.charge_attempts, i.next_charge_on, i.reminder_level, i.created_at, i.payment_link, t.name as tenant_name, i.status = 'emise' and i.due_on < current_date as late from invoices i join tenants t on t.id = i.tenant_id`;
/** Trop-perçu d'une facture émise. */
const OVER = `i.kind = 'facture' and i.number is not null and ${DUE} < 0`;
export const invoicesOf = (db: Db, tenant: string) =>
  db.q<any>(`${INVOICE} where i.tenant_id = $1 order by i.issued_on desc nulls first, i.number desc nulls first`, [tenant]);

/** Mot de passe provisoire d'un exploitant, à changer dès l'entrée. */
const handed = async (): Promise<string> => (await sha256(newId('x') + newId('y'))).slice(0, 16).replace(/(.{4})(?=.)/g, '$1-');
/* ---------- Session d'exploitation ---------- */
const me = (c: C) => ({
  id: c.operator.id,
  email: c.operator.email,
  firstName: c.operator.firstName,
  lastName: c.operator.lastName,
  role: c.operator.role,
  roleName: PLATFORM_ROLES[c.operator.role].name,
  permissions: [...c.operator.permissions],
  mustChangePassword: c.operator.mustChangePassword,
});
const sessionRoutes: Route[] = [
  route({
    method: 'POST',
    path: '/plateforme/session',
    tag: 'Exploitation',
    summary: 'Ouvrir une session d’exploitation',
    access: 'public',
    external: true,
    body: z.object({ email: z.string().trim(), password: z.string().max(200), code: z.string().trim().max(20).optional() }),
    async handler(c) {
      const u = await c.db.one<any>(`select *, locked_until > now() as locked from platform_users where lower(email) = lower($1) and active`, [
          c.body.email,
        ]),
        ok = await verifyPassword(c.body.password, u?.passwordHash ?? null);
      const miss = () =>
        c.db.q(
          `update platform_users set failed_logins = failed_logins + 1, locked_until = case when failed_logins + 1 >= $2 then now() + make_interval(mins => $3) else locked_until end where id = $1`,
          [u.id, MAX_FAILURES, LOCK_MINUTES],
        );
      // Une seule réponse, que le compte existe ou non, qu'il soit verrouillé ou non : elle n'apprend rien à qui essaie des adresses.
      if (!u || !ok || u.locked) {
        if (u && !u.locked) await miss();
        throw new AppError(
          401,
          'identifiants',
          `Adresse ou mot de passe incorrect. Après ${MAX_FAILURES} échecs, un compte se verrouille ${LOCK_MINUTES} minutes.`,
        );
      }
      if (u.totpConfirmedAt && !c.body.code) return Response.json({ secondFactor: true });
      if (u.totpConfirmedAt && !(await checkFactor(c.core, c.db, 'platform_users', u, c.body.code!))) {
        await miss();
        throw new AppError(401, 'second_facteur', 'Code refusé.');
      }
      const { token, expiresAt } = await c.db.tx(async (t) => {
        const s = await openPlatformSession(t, u.id, c.request, c.request.headers.get('x-client-ip') ?? undefined);
        await platformJournal(
          t,
          { id: u.id, firstName: u.firstName, lastName: u.lastName },
          { action: 'connexion', objectType: 'session', summary: 'Session d’exploitation ouverte' },
        );
        return s;
      });
      return Response.json(c.core.mode === 'navigateur' ? { token, expiresAt } : { expiresAt }, {
        headers: {
          'cache-control': 'no-store',
          ...(c.core.mode === 'serveur' ? { 'set-cookie': cookie(c.request, PLATFORM_COOKIE, token, SESSION_HOURS * 3600) } : {}),
        },
      });
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/session/demonstration',
    tag: 'Exploitation',
    summary: 'Entrer dans la console de démonstration',
    access: 'public',
    async handler(c) {
      const u =
        c.core.showcase && c.core.mode === 'navigateur'
          ? await c.db.one<any>(
              `select id, first_name, last_name from platform_users where active and email like '%.exemple' order by created_at limit 1`,
            )
          : null;
      if (!u) throw notFound('Console de démonstration');
      const { token, expiresAt } = await openPlatformSession(c.db, u.id, c.request);
      return { token, expiresAt };
    },
  }),
  route({
    method: 'DELETE',
    path: '/plateforme/session',
    tag: 'Exploitation',
    summary: 'Fermer la session d’exploitation',
    access: { plateforme: 'connecte' },
    async handler(c) {
      await c.db.q(`update platform_sessions set revoked_at = now() where id = $1`, [c.sessionId]);
      return new Response(null, {
        status: 204,
        headers: c.core.mode === 'serveur' ? { 'set-cookie': cookie(c.request, PLATFORM_COOKIE, '', 0) } : {},
      });
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/moi',
    tag: 'Exploitation',
    summary: 'Compte connecté',
    access: { plateforme: 'connecte' },
    async handler(c) {
      const u = (await c.db.one<any>(`select totp_confirmed_at is not null as second_factor from platform_users where id = $1`, [c.operator.id]))!;
      return { ...me(c), secondFactor: u.secondFactor };
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/moi/mot-de-passe',
    tag: 'Exploitation',
    summary: 'Changer son mot de passe',
    access: { plateforme: 'connecte' },
    body: z.object({ current: z.string(), next: z.string().max(200) }),
    async handler(c) {
      const u = (await c.db.one<any>(`select password_hash from platform_users where id = $1`, [c.operator.id]))!,
        weak = weakness(c.body.next, c.operator.email);
      if (!(await verifyPassword(c.body.current, u.passwordHash))) throw invalid('Le mot de passe actuel est incorrect.');
      if (weak) throw invalid(weak);
      if (c.body.next === c.body.current) throw invalid('Le nouveau mot de passe doit être différent.');
      await c.db.update('platform_users', c.operator.id, { passwordHash: await hashPassword(c.body.next), mustChangePassword: false });
      await c.db.q(`update platform_sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null`, [
        c.operator.id,
        c.sessionId,
      ]);
      await log(c, 'modifier', 'compte', c.operator.id, 'Mot de passe changé');
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/moi/double-authentification',
    tag: 'Exploitation',
    summary: 'Préparer la double authentification',
    access: { plateforme: 'connecte' },
    body: z.object({ password: z.string().max(200) }),
    async handler(c) {
      const u = (await c.db.one<any>(`select password_hash, totp_confirmed_at from platform_users where id = $1`, [c.operator.id]))!,
        secret = newTotpSecret();
      if (u.totpConfirmedAt) throw conflict('La double authentification est déjà active. Retirez-la d’abord pour changer de téléphone.');
      if (!(await verifyPassword(c.body.password, u.passwordHash))) throw invalid('Le mot de passe est incorrect.');
      await c.db.update('platform_users', c.operator.id, { totpSecret: await keep(c.core, secret) });
      return { secret, uri: totpUri(`${BRAND.name} exploitation`, c.operator.email, secret) };
    },
  }),
  route({
    method: 'DELETE',
    path: '/plateforme/moi/double-authentification',
    tag: 'Exploitation',
    summary: 'Retirer la double authentification',
    access: { plateforme: 'connecte' },
    body: z.object({ password: z.string().max(200), code: z.string().trim().max(40) }),
    async handler(c) {
      // Une session laissée ouverte ne suffit pas à désarmer le compte : il faut le mot de passe et le téléphone, ou un code de secours.
      const u = (await c.db.one<any>(
        `select id, password_hash, totp_secret, totp_confirmed_at, totp_step, recovery_codes from platform_users where id = $1`,
        [c.operator.id],
      ))!;
      if (!u.totpConfirmedAt) throw conflict('La double authentification n’est pas active.');
      if (!(await verifyPassword(c.body.password, u.passwordHash))) throw invalid('Le mot de passe est incorrect.');
      if (!(await checkFactor(c.core, c.db, 'platform_users', u, c.body.code))) throw invalid('Code refusé.');
      await c.db.update('platform_users', u.id, { totpSecret: null, totpConfirmedAt: null, recoveryCodes: [] });
      await log(c, 'modifier', 'compte', u.id, 'Double authentification retirée');
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/moi/double-authentification/confirmation',
    tag: 'Exploitation',
    summary: 'Confirmer la double authentification',
    access: { plateforme: 'connecte' },
    body: z.object({ code: z.string() }),
    async handler(c) {
      const u = (await c.db.one<any>(`select totp_secret, totp_confirmed_at from platform_users where id = $1`, [c.operator.id]))!;
      if (!u.totpSecret || u.totpConfirmedAt) throw conflict('Aucune activation en cours.');
      const key = await reveal(c.core, u.totpSecret),
        step = key && (await matchTotp(key, c.body.code));
      if (!step) throw invalid('Code refusé. Vérifiez l’heure de votre téléphone.');
      const { codes, hashes } = await newRecoveryCodes();
      await c.db.update('platform_users', c.operator.id, { totpConfirmedAt: new Date().toISOString(), totpStep: step, recoveryCodes: hashes });
      await log(c, 'modifier', 'compte', c.operator.id, 'Double authentification activée');
      return { codes };
    },
  }),
];

/* ---------- Entreprises ---------- */
const orgInput = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'lettres minuscules, chiffres et tirets')
    .max(40)
    .optional(),
  sector: z.string().trim().max(120).nullish(),
  sizeLabel: z.string().trim().max(60).nullish(),
  country: z.string().length(2).default('FR'),
  trialDays: z
    .number()
    .int()
    .min(0)
    .max(180)
    .optional()
    .describe('Durée réglée pour la plateforme si elle est absente ; zéro ouvre l’abonnement aussitôt'),
  admin: z.object({ email: z.email().trim().toLowerCase(), firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60) }),
});
/** Premier administrateur d'une entreprise : compte sans mot de passe, ouvert par un lien d'invitation. */
export async function addAdministrator(
  c: C,
  tenantId: string,
  p: { email: string; firstName: string; lastName: string },
): Promise<{ link: string; sent: boolean }> {
  const host = await c.core.at(tenantId);
  return host.db.tx(async (t) => {
    if (await t.one(`select 1 from users where lower(email) = lower($1)`, [p.email]))
      throw conflict('Un compte utilise déjà cette adresse dans cette entreprise.');
    const id = newId('usr'),
      role = (await t.one<{ id: string }>(`select id from roles where key = 'administrateur'`))!;
    await t.insert('users', { id, email: p.email, firstName: p.firstName, lastName: p.lastName, jobTitle: 'Administrateur' });
    await t.insert('user_roles', { userId: id, roleId: role.id });
    await journal(
      t,
      { id: null, label: `${BRAND.name}, exploitation` },
      {
        action: 'creer',
        objectType: 'utilisateur',
        objectId: id,
        summary: `Compte administrateur ${ofName(`${p.firstName} ${p.lastName}`)} créé par l’exploitant`,
      },
    );
    return inviteLink(host, t, { id, ...p }, null);
  });
}
const organisationRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/plateforme/synthese',
    tag: 'Exploitation',
    summary: 'État général du service',
    access: { plateforme: 'organisations.voir' },
    async handler(c) {
      const [head, trend, late, errors, jobs, cycle] = await Promise.all([
        c.db.one<any>(
          `select count(*)::int as tenants, count(*) filter (where t.status = 'active')::int as active, count(*) filter (where t.status = 'essai')::int as trial, count(*) filter (where t.status = 'suspendue')::int as suspended, count(*) filter (where t.status = 'resiliee')::int as ended, coalesce(sum(${SEATS}) filter (where t.status in ('active', 'essai')), 0)::int as seats, coalesce(sum(${SEATS} * s.unit_amount_cents) filter (where s.status in ('active', 'impayee')), 0)::float8 as mrr_cents, count(*) filter (where t.status = 'essai' and t.trial_ends_on <= current_date + 7)::int as trials_ending from tenants t join subscriptions s on s.tenant_id = t.id`,
        ),
        c.db.q<any>(
          `with m as (select generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month')::date as month) select to_char(m.month, 'YYYY-MM') as month, coalesce((select sum(net_cents) from invoices i where i.number is not null and date_trunc('month', i.issued_on)::date = m.month), 0)::float8 as net_cents, (select count(*)::int from tenants t where t.created_at < m.month + interval '1 month') as tenants, coalesce((select sum(value) from usage_counters u where u.metric = 'connexions' and date_trunc('month', u.day)::date = m.month), 0)::int as logins from m order by m.month`,
        ),
        c.db.one<any>(
          `select count(*)::int as n, coalesce(sum(${DUE}), 0)::float8 as cents, (select count(*)::int from invoices where status = 'brouillon' and manual) as drafts, (select count(*)::int from invoices where status = 'brouillon' and not manual) as waiting, (select count(*)::int from invoices i where ${OVER}) as over, (select coalesce(sum(-${DUE}), 0)::float8 from invoices i where ${OVER}) as over_cents, (select count(*)::int from invoices i where i.status = 'emise' and i.charge_attempts > 0) as refused from invoices i where i.status = 'emise' and i.due_on < current_date`,
        ),
        c.db.one<any>(
          `select count(*)::int as open, coalesce(sum(occurrences) filter (where last_at > now() - interval '1 day'), 0)::int as today from error_events where resolved_at is null`,
        ),
        c.db.one<any>(
          `select count(*) filter (where status = 'en_attente')::int as waiting, count(*) filter (where status = 'en_cours')::int as running, count(*) filter (where status = 'echec' and finished_at > now() - interval '7 days')::int as failed, coalesce(extract(epoch from now() - min(run_after) filter (where status = 'en_attente' and run_after < now())), 0)::int as oldest_seconds from jobs`,
        ),
        c.db.one<any>(`select value from platform_settings where key = 'cycle'`),
      ]);
      return {
        ...head,
        trend,
        late,
        errors,
        jobs,
        cycle: cycle?.value ?? null,
        issuerMissing: missingIssuer(await setting<Issuer>(c.db, 'emetteur')),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/organisations',
    tag: 'Entreprises clientes',
    summary: 'Lister les entreprises',
    access: { plateforme: 'organisations.voir' },
    handler: (c) =>
      c.db.q(
        `select t.id, t.slug, t.name, t.kind, t.status, t.status_reason, t.status_since, t.trial_ends_on, t.sector, t.size_label, t.country, t.created_at, t.purge_on, t.purged_at, s.status as subscription, s.unit_amount_cents, s.period_end, s.cancel_at_period_end, ${SEATS} as seats, (select max(last_login_at) from users u where u.tenant_id = t.id) as last_login_at, coalesce((select sum(${DUE}) from invoices i where i.tenant_id = t.id and i.status = 'emise'), 0)::float8 as due_cents, coalesce((select sum(value) from usage_counters u where u.tenant_id = t.id and u.metric = 'affaires' and u.day > current_date - 30), 0)::int as affairs30 from tenants t left join subscriptions s on s.tenant_id = t.id order by t.name`,
      ),
  }),
  route({
    method: 'POST',
    path: '/plateforme/organisations',
    tag: 'Entreprises clientes',
    summary: 'Créer une entreprise et son premier administrateur',
    access: { plateforme: 'organisations.gerer' },
    body: orgInput,
    external: true,
    async handler(c) {
      const { admin, trialDays, ...b } = c.body,
        slug = b.slug ?? (await freeSlug(c.db, b.name)),
        { host } = await provisionTenant(c.core, { ...b, slug, status: trialDays === 0 ? 'active' : 'essai', trialDays, createdBy: c.operator.id });
      // Sans administrateur, l'entreprise ne servirait à personne et garderait son identifiant : elle disparaît avec lui.
      const { link, sent } = await addAdministrator(c, host.tenant.id, admin).catch(async (e) => {
        await discardTenant(c.core, host.tenant.id);
        throw e;
      });
      await log(c, 'creer', 'entreprise', host.tenant.id, `Entreprise « ${b.name} » créée, administrateur ${admin.email}`, host.tenant.id);
      return { id: host.tenant.id, slug, link, sent };
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/organisations/:id',
    tag: 'Entreprises clientes',
    summary: 'Fiche d’une entreprise',
    access: { plateforme: 'organisations.voir' },
    async handler(c) {
      const t = await org(c),
        [subscription, billing, users, invoices, usage, errors, events, general, ai] = await Promise.all([
          c.db.one<any>(`select s.*, p.name as plan_name from subscriptions s join plans p on p.id = s.plan_id where s.tenant_id = $1`, [t.id]),
          c.db.one<any>(`select * from billing_profiles where tenant_id = $1`, [t.id]),
          c.db.q<any>(
            `select u.id, u.email, u.first_name, u.last_name, u.job_title, u.active, u.licensed, u.last_login_at, u.sso_subject is not null as sso, coalesce((select array_agg(r.name order by r.name) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '{}') as roles, exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'administrateur') as administrator from users u where u.tenant_id = $1 order by administrator desc, u.last_name`,
            [t.id],
          ),
          invoicesOf(c.db, t.id),
          c.db.q<any>(
            `select metric, sum(value)::float8 as total, coalesce(sum(value) filter (where day >= date_trunc('month', current_date)), 0)::float8 as month from usage_counters where tenant_id = $1 and day > current_date - 365 group by metric`,
            [t.id],
          ),
          c.db.q<any>(
            `select id, source, place, message, occurrences, last_at from error_events where tenant_ref = $1 and resolved_at is null order by last_at desc limit 10`,
            [t.id],
          ),
          c.db.q<any>(
            `select id, at, user_label, delta, seats_after, billable_days, period_days, unit_amount_cents, invoiced_id is not null as invoiced, reason from seat_events where tenant_id = $1 order by at desc limit 50`,
            [t.id],
          ),
          setting<Record<string, boolean>>(c.db, 'fonctions'),
          c.db.one<any>(
            `select coalesce(sum(cost_usd), 0)::float8 as month_usd, count(*)::int as calls from ai_calls where tenant_id = $1 and at >= date_trunc('month', current_date)`,
            [t.id],
          ),
        ]);
      return {
        ...t,
        subscription,
        billing,
        billingMissing: missingBuyer(billing),
        users,
        invoices,
        usage,
        errors,
        events,
        ai,
        openFeatures: [...openFeatures(general, t.features)],
        generalQuotas: await setting(c.db, 'quotas'),
        forecast: subscription.status === 'resiliee' ? null : await forecast(c.db, t.id),
      };
    },
  }),
  route({
    method: 'PATCH',
    path: '/plateforme/organisations/:id',
    tag: 'Entreprises clientes',
    summary: 'Modifier une entreprise, ses fonctions et ses limites',
    access: { plateforme: 'organisations.gerer' },
    body: z.object({
      name: z.string().trim().min(2).max(120).optional(),
      sector: z.string().trim().max(120).nullish(),
      sizeLabel: z.string().trim().max(60).nullish(),
      notes: z.string().trim().max(2000).nullish(),
      trialEndsOn: day.nullish(),
      quotas: quotas.optional(),
      features: features.optional(),
      unitAmountCents: z.number().int().min(0).max(1_000_000).optional(),
    }),
    async handler(c) {
      const t = await org(c),
        { unitAmountCents, ...b } = patchOf(c);
      if (b.trialEndsOn && t.status !== 'essai') throw conflict('La période d’essai de cette entreprise est terminée.');
      if (Object.keys(b).length) await c.db.update('tenants', t.id, b);
      if (b.trialEndsOn)
        await c.db.q(
          `update subscriptions set notice_level = 0, period_end = greatest($2::date, period_start), updated_at = now() where tenant_id = $1`,
          [t.id, b.trialEndsOn],
        );
      if (unitAmountCents !== undefined)
        await c.db.q(`update subscriptions set unit_amount_cents = $2, updated_at = now() where tenant_id = $1`, [t.id, unitAmountCents]);
      c.core.forget(t.id);
      await log(
        c,
        'modifier',
        'entreprise',
        t.id,
        `Entreprise « ${t.name} » modifiée${unitAmountCents !== undefined ? ` : licence à ${cents(unitAmountCents)} hors taxes` : ''}`,
        t.id,
        patchOf(c),
      );
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/organisations/:id/statut',
    tag: 'Entreprises clientes',
    summary: 'Suspendre, rouvrir ou résilier',
    access: { plateforme: 'organisations.gerer' },
    body: z.object({
      status: z
        .enum(['active', 'suspendue', 'resiliee'])
        .describe('« active » enregistre la commande d’une entreprise en essai, ou rouvre un accès fermé'),
      reason: z.string().trim().min(3, 'précisez le motif').max(300),
    }),
    async handler(c) {
      const t = await org(c),
        sub = (await c.db.one<any>(`select status, activated_at from subscriptions where tenant_id = $1`, [t.id]))!,
        { status, reason } = c.body as { status: 'active' | 'suspendue' | 'resiliee'; reason: string };
      if (t.status === status) throw conflict('L’entreprise est déjà dans cet état.');
      if (t.purgedAt) throw conflict('Les données de cette entreprise ont été supprimées : elle ne peut plus être rouverte.');
      if (status === 'active' && t.status === 'essai' && sub.activatedAt)
        throw conflict(`L’abonnement est déjà commandé : il commence le ${formatDay(addDays(t.trialEndsOn, 1), 'plein')}.`);
      if (
        status === 'active' &&
        t.statusReason === UNPAID &&
        (await c.db.one(`select 1 from invoices i where tenant_id = $1 and status = 'emise' and due_on < current_date`, [t.id]))
      )
        throw conflict('Une facture échue reste impayée. Enregistrez son règlement, ou un avoir, pour rouvrir l’accès.');
      const notes = await decide(c.core, c.db, t.id, status, reason),
        after = (await org(c)).status,
        order = status === 'active' && t.status === 'essai';
      c.core.forget(t.id);
      await log(
        c,
        order ? 'commander' : { active: 'rouvrir', suspendue: 'suspendre', resiliee: 'resilier' }[status],
        'entreprise',
        t.id,
        `Entreprise « ${t.name} » : ${order ? 'commande enregistrée' : { active: after === 'essai' ? 'essai rouvert' : after === 'resiliee' ? 'résiliation appliquée' : 'accès rouvert', suspendue: 'accès suspendu', resiliee: 'abonnement résilié' }[status]}. Motif : ${reason}${notes.length ? `. ${notes.join('. ')}` : ''}`,
        t.id,
      );
      return { status: after };
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/organisations/:id/administrateurs',
    tag: 'Entreprises clientes',
    summary: 'Inviter un administrateur pour une entreprise',
    access: { plateforme: 'organisations.gerer' },
    body: orgInput.shape.admin,
    external: true,
    async handler(c) {
      const t = await org(c);
      if (t.purgedAt) throw conflict('Les données de cette entreprise ont été supprimées.');
      const made = await addAdministrator(c, t.id, c.body);
      await log(c, 'inviter', 'compte', null, `Administrateur ${c.body.email} invité`, t.id);
      return made;
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/organisations/:id/comptes/:user/invitation',
    tag: 'Entreprises clientes',
    summary: 'Renvoyer un lien d’accès à un administrateur',
    access: { plateforme: 'organisations.gerer' },
    external: true,
    async handler(c) {
      const t = await org(c),
        host = await c.core.at(t.id),
        u = await host.db.one<any>(
          `select id, email, first_name, last_name from users u where id = $1 and active and exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'administrateur')`,
          [c.params.user],
        );
      if (!u) throw notFound('Compte administrateur');
      const made = await host.db.tx((x) => inviteLink(host, x, u, null));
      await log(c, 'inviter', 'compte', u.id, `Lien d’accès renvoyé à ${u.email}`, t.id);
      return made;
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/organisations/:id/deconnexion',
    tag: 'Entreprises clientes',
    summary: 'Fermer toutes les sessions d’une entreprise',
    access: { plateforme: 'organisations.gerer' },
    async handler(c) {
      const t = await org(c),
        n = (await c.db.q(`update sessions set revoked_at = now() where tenant_id = $1 and revoked_at is null returning id`, [t.id])).length;
      await log(c, 'deconnecter', 'entreprise', t.id, `${plural(n, 'session fermée', 'sessions fermées')}`, t.id);
      return { closed: n };
    },
  }),
];
export async function freeSlug(db: Db, name: string): Promise<string> {
  const base = slugOf(name);
  for (let i = 1; ; i++) {
    const s = i === 1 ? base : `${base}-${i}`;
    if (!(await db.one(`select 1 from tenants where slug = $1`, [s]))) return s;
  }
}

/* ---------- Facturation ---------- */
const freeInvoice = z.object({
  lines: z
    .array(
      z.object({
        label: z.string().trim().min(3).max(160),
        detail: z.string().trim().max(300).nullish(),
        quantity: z
          .number()
          .positive()
          .max(1_000_000)
          .refine((n) => Math.abs(n * 1e4 - Math.round(n * 1e4)) < 1e-6, 'quatre décimales au plus'),
        unitCents: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(30),
});
const billingRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/plateforme/factures',
    tag: 'Facturation',
    summary: 'Lister factures et avoirs',
    access: { plateforme: 'facturation.voir' },
    query: z.object({
      statut: z.enum(['brouillon', 'emise', 'payee', 'annulee', 'retard', 'trop_percu', 'refus']).optional(),
      entreprise: z.string().optional(),
    }),
    handler: (c) =>
      c.db.q(
        `${INVOICE} where ($1::text is null or case $1 when 'retard' then i.status = 'emise' and i.due_on < current_date when 'trop_percu' then ${OVER} when 'refus' then i.status = 'emise' and i.charge_attempts > 0 else i.status = $1 end) and ($2::text is null or i.tenant_id = $2) order by i.issued_on desc nulls first, i.number desc nulls first limit 500`,
        [c.query.statut ?? null, c.query.entreprise ?? null],
      ),
  }),
  route({
    method: 'GET',
    path: '/plateforme/factures/:id',
    tag: 'Facturation',
    summary: 'Détail d’une facture',
    access: { plateforme: 'facturation.voir' },
    async handler(c) {
      const i = await c.db.one<any>(`${INVOICE} where i.id = $1`, [c.params.id]);
      if (!i) throw notFound('Facture');
      return {
        ...i,
        lines: await c.db.q(
          `select label, detail, quantity, unit_cents::float8, net_cents::float8 from invoice_lines where invoice_id = $1 order by position`,
          [i.id],
        ),
        payments: await c.db.q(
          `select id, received_on, amount_cents::float8, refunded_cents::float8, method, reference, provider, status, note from payments where invoice_id = $1 order by created_at`,
          [i.id],
        ),
        credits: await c.db.q(`select id, number, net_cents::float8, issued_on, reason from invoices where corrects_id = $1 order by number`, [i.id]),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/factures/:id/pdf',
    tag: 'Facturation',
    summary: 'Télécharger une facture',
    access: { plateforme: 'facturation.voir' },
    async handler(c) {
      const f = await invoicePdf(c.core, c.params.id!);
      return file(f.bytes, f.name, 'application/pdf', true);
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/factures/:id/emission',
    tag: 'Facturation',
    summary: 'Émettre une facture en attente et l’envoyer au client',
    access: { plateforme: 'facturation.gerer' },
    async handler(c) {
      const { number } = await sendInvoice(c.core, c.db, c.params.id!),
        i = (await c.db.one<any>(`select tenant_id from invoices where id = $1`, [c.params.id]))!;
      await log(c, 'emettre', 'facture', c.params.id!, `Facture ${number} émise et envoyée`, i.tenantId);
      return { number };
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/factures/:id/avoir',
    tag: 'Facturation',
    summary: 'Émettre un avoir',
    access: { plateforme: 'facturation.gerer' },
    body: z.object({ reason: z.string().trim().min(5, 'précisez le motif').max(300), netCents: z.number().int().positive().optional() }),
    async handler(c) {
      const a = await creditInvoice(c.core, c.db, c.params.id!, c.body.reason, c.body.netCents),
        i = (await c.db.one<any>(`select tenant_id, number from invoices where id = $1`, [c.params.id]))!;
      await log(c, 'crediter', 'facture', c.params.id!, `Avoir ${a.number} sur la facture ${i.number} : ${c.body.reason}`, i.tenantId);
      await carryOver(c.db, i.tenantId, today());
      return a;
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/factures/:id/reglements',
    tag: 'Facturation',
    summary: 'Enregistrer un règlement',
    access: { plateforme: 'facturation.gerer' },
    external: true,
    body: z.object({
      amountCents: z.number().int().positive(),
      method: z.enum(ENTERED_METHODS),
      reference: z.string().trim().max(120).nullish(),
      receivedOn: day.optional(),
      note: z.string().trim().max(300).nullish(),
    }),
    async handler(c) {
      const { settled, tenantId } = await c.db.tx(async (t) => {
        const r = await recordPayment(t, { invoiceId: c.params.id!, ...c.body, by: c.operator.id }),
          i = (await t.one<any>(`select tenant_id, number from invoices where id = $1`, [c.params.id]))!;
        await log(
          c,
          'encaisser',
          'facture',
          c.params.id!,
          `Règlement de ${cents(c.body.amountCents)} sur la facture ${i.number}${r.settled ? ', soldée' : ''}`,
          i.tenantId,
          undefined,
          t,
        );
        return { settled: r.settled, tenantId: i.tenantId as string };
      });
      // Un accès suspendu pour impayé se rouvre aussitôt la dernière facture soldée.
      if (settled) await advance(c.core, tenantId);
      return { settled };
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/factures/:id/remboursement',
    tag: 'Facturation',
    summary: 'Rembourser, en tout ou partie, un règlement encaissé en ligne',
    access: { plateforme: 'facturation.gerer' },
    external: true,
    body: z.object({ paymentId: z.string(), amountCents: z.number().int().positive().optional() }),
    async handler(c) {
      const p = await c.db.one<any>(
          `select p.*, i.number from payments p join invoices i on i.id = p.invoice_id where p.id = $1 and p.invoice_id = $2 and p.status = 'recu'`,
          [c.body.paymentId, c.params.id],
        ),
        provider = await openProvider(c.core);
      if (!p?.providerRef) throw notFound('Règlement en ligne');
      if (!provider) throw conflict('Le prestataire de paiement n’est pas configuré.');
      const before = Number(p.refundedCents),
        left = Number(p.amountCents) - before,
        amount = c.body.amountCents ?? left;
      if (amount > left) throw invalid(`Il reste ${cents(left)} à rembourser sur ce règlement.`);
      const ref = await provider.refund(p.providerRef, amount);
      await c.db.tx(async (t) => {
        await recordPayment(t, {
          invoiceId: p.invoiceId,
          amountCents: Number(p.amountCents),
          refundedCents: before + amount,
          method: p.method,
          provider: p.provider,
          providerRef: p.providerRef,
          status: 'rembourse',
          note: `Remboursement ${ref}`,
        });
        await log(c, 'rembourser', 'facture', p.invoiceId, `${cents(amount)} remboursés sur la facture ${p.number}`, p.tenantId, undefined, t);
      });
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/organisations/:id/factures',
    tag: 'Facturation',
    summary: 'Préparer une facture libre',
    access: { plateforme: 'facturation.gerer' },
    body: freeInvoice,
    async handler(c) {
      const t = await org(c),
        id = await draftInvoice(c.db, { tenant: t.id, lines: c.body.lines, manual: true });
      await log(c, 'preparer', 'facture', id, 'Facture libre préparée', t.id);
      return { id };
    },
  }),
  route({
    method: 'PUT',
    path: '/plateforme/factures/:id',
    tag: 'Facturation',
    summary: 'Modifier une facture libre avant son émission',
    access: { plateforme: 'facturation.gerer' },
    body: freeInvoice,
    async handler(c) {
      const i = await rewriteDraft(c.db, c.params.id!, c.body.lines);
      await log(c, 'modifier', 'facture', c.params.id!, 'Facture libre modifiée', i.tenantId);
    },
  }),
  route({
    method: 'DELETE',
    path: '/plateforme/factures/:id',
    tag: 'Facturation',
    summary: 'Supprimer une facture libre avant son émission',
    access: { plateforme: 'facturation.gerer' },
    async handler(c) {
      const i = await dropDraft(c.db, c.params.id!);
      await log(c, 'supprimer', 'facture', c.params.id!, 'Facture libre supprimée avant émission', i.tenantId);
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/facturation/cycle',
    tag: 'Facturation',
    summary: 'Lancer le cycle de facturation',
    access: { plateforme: 'facturation.gerer' },
    external: true,
    async handler(c) {
      const r = await runBilling(c.core, { demo: c.core.showcase });
      await log(
        c,
        'facturer',
        'cycle',
        null,
        `Cycle lancé à la main : ${plural(r.notes.length, 'opération')} sur ${plural(r.tenants, 'entreprise')}`,
      );
      return r;
    },
  }),
];
/* ---------- Supervision ---------- */
const supervisionRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/plateforme/usage',
    tag: 'Supervision',
    summary: 'Usage par entreprise et par jour',
    access: { plateforme: 'supervision.voir' },
    query: z.object({ jours: z.coerce.number().int().min(7).max(365).default(30), entreprise: z.string().optional() }),
    async handler(c) {
      const p = [c.query.jours, c.query.entreprise ?? null];
      return {
        showcase: c.core.showcase,
        metrics: METRICS,
        days: await c.db.q(
          `select day, metric, sum(value)::float8 as value from usage_counters where day > current_date - $1::int and ($2::text is null or tenant_id = $2) group by day, metric order by day`,
          p,
        ),
        tenants: await c.db.q(
          `select t.id, t.name, t.status, u.metric, sum(u.value)::float8 as value from usage_counters u join tenants t on t.id = u.tenant_id where u.day > current_date - $1::int and ($2::text is null or t.id = $2) group by t.id, t.name, t.status, u.metric order by t.name`,
          p,
        ),
        ai: await c.db.q(
          `select t.id, t.name, count(*)::int as calls, count(*) filter (where a.status <> 'ok')::int as failures, sum(a.input_tokens)::float8 as input_tokens, sum(a.output_tokens)::float8 as output_tokens, sum(a.cost_usd)::float8 as cost_usd, avg(a.duration_ms)::int as avg_ms from ai_calls a join tenants t on t.id = a.tenant_id where a.at > now() - make_interval(days => $1::int) and ($2::text is null or t.id = $2) group by t.id, t.name order by cost_usd desc`,
          p,
        ),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/integrations',
    tag: 'Supervision',
    summary: 'État des connecteurs de chaque entreprise, sans leur contenu',
    access: { plateforme: 'supervision.voir' },
    async handler(c) {
      const week = `now() - interval '7 days'`;
      return {
        rows: await c.db.q(
          `select c.id, c.tenant_id, t.name as tenant_name, c.kind, c.status, c.checked_at, c.last_error, c.created_at, (select count(*)::int from connection_runs r where r.connection_id = c.id and r.started_at > ${week}) as runs, (select count(*)::int from connection_runs r where r.connection_id = c.id and r.started_at > ${week} and r.status = 'echec') as failed, (select count(*)::int from connection_runs r where r.connection_id = c.id and r.started_at > ${week} and r.status = 'partielle') as partial, (select jsonb_build_object('task', r.task, 'status', r.status, 'at', r.started_at, 'message', r.message) from connection_runs r where r.connection_id = c.id order by r.started_at desc limit 1) as last_run, (select min(s.next_run_at) from connection_syncs s where s.connection_id = c.id and s.every_minutes is not null) as next_run_at, (select count(*)::int from deliveries d where d.connection_id = c.id and d.created_at > ${week} and d.delivered_at is null and d.attempts > 0) as undelivered from connections c join tenants t on t.id = c.tenant_id order by (c.status = 'en_erreur') desc, t.name, c.kind`,
        ),
        waiting: {
          events: (await c.db.one<any>(`select count(*)::int as n from event_queue`))!.n,
          index: (await c.db.one<any>(`select count(*)::int as n from index_queue`))!.n,
        },
      };
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/travaux',
    tag: 'Supervision',
    summary: 'File des travaux, toutes entreprises',
    access: { plateforme: 'supervision.voir' },
    query: z.object({ statut: z.enum(['en_attente', 'en_cours', 'termine', 'echec']).optional() }),
    async handler(c) {
      return {
        types: await c.db.q(
          `select type, status, count(*)::int as n, avg(extract(epoch from finished_at - started_at))::float8 as seconds from jobs where created_at > now() - interval '7 days' group by type, status order by type`,
        ),
        rows: await c.db.q(
          `select j.id, j.type, j.status, j.attempts, j.max_attempts, j.progress, j.error, j.created_at, j.started_at, j.finished_at, j.run_after, t.name as tenant_name, t.id as tenant_id from jobs j join tenants t on t.id = j.tenant_id where ($1::text is null or j.status = $1) order by j.created_at desc limit 100`,
          [c.query.statut ?? null],
        ),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/travaux/:id/relance',
    tag: 'Supervision',
    summary: 'Relancer un travail en échec',
    access: { plateforme: 'supervision.agir' },
    async handler(c) {
      const j = await c.db.one<any>(
        `update jobs set status = 'en_attente', attempts = 0, run_after = now(), error = null, finished_at = null where id = $1 and status = 'echec' returning id, type, tenant_id`,
        [c.params.id],
      );
      if (!j) throw conflict('Seul un travail en échec se relance.');
      await log(c, 'relancer', 'travail', j.id, `Travail « ${j.type} » relancé`, j.tenantId);
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/erreurs',
    tag: 'Supervision',
    summary: 'Erreurs relevées',
    access: { plateforme: 'supervision.voir' },
    query: z.object({ closes: z.enum(['oui', 'non']).default('non') }),
    handler: (c) =>
      c.db.q(
        `select e.*, t.name as tenant_name from error_events e left join tenants t on t.id = e.tenant_ref where (e.resolved_at is not null) = ($1 = 'oui') order by e.last_at desc limit 200`,
        [c.query.closes],
      ),
  }),
  route({
    method: 'POST',
    path: '/plateforme/erreurs/:id/resolution',
    tag: 'Supervision',
    summary: 'Clore une erreur',
    access: { plateforme: 'supervision.agir' },
    async handler(c) {
      const e = await c.db.one<any>(
        `update error_events set resolved_at = now(), resolved_by = $2 where id = $1 and resolved_at is null returning place, tenant_ref`,
        [c.params.id, c.operator.id],
      );
      if (!e) throw notFound('Erreur ouverte');
      await log(c, 'clore', 'erreur', c.params.id!, `Erreur close : ${e.place}`, e.tenantRef);
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/journal',
    tag: 'Supervision',
    summary: 'Journal de l’exploitation',
    access: { plateforme: 'journal.voir' },
    query: z.object({ entreprise: z.string().optional(), avant: z.coerce.number().optional() }),
    handler: (c) =>
      c.db.q(
        `select l.seq::float8, l.at, l.actor_label, l.action, l.object_type, l.object_id, l.tenant_ref, l.summary, l.details, left(l.hash, 12) as hash, t.name as tenant_name from platform_log l left join tenants t on t.id = l.tenant_ref where ($1::text is null or l.tenant_ref = $1) and ($2::float8 is null or l.seq < $2) order by l.seq desc limit 200`,
        [c.query.entreprise ?? null, c.query.avant ?? null],
      ),
  }),
];

/* ---------- Réglages et équipe ---------- */
const issuerSchema = z
  .object({
    legalName: z.string().trim().max(160),
    legalForm: z.string().trim().max(60),
    capital: z.string().trim().max(60),
    registration: z.string().trim().max(20),
    registry: z.string().trim().max(80),
    vatNumber: z.string().trim().max(20),
    addressLine1: z.string().trim().max(200),
    postalCode: z.string().trim().max(12),
    city: z.string().trim().max(80),
    country: z.string().length(2),
    email: z.string().trim().max(160),
    iban: z.string().trim().max(42),
    bic: z.string().trim().max(14),
  })
  .partial();
const SETTINGS = {
  emetteur: { label: 'Identité de l’émetteur', schema: issuerSchema, need: 'facturation.gerer' },
  facturation: {
    label: 'Règles de facturation',
    need: 'facturation.gerer',
    schema: z
      .object({
        vatRate: z.number().min(0).max(30),
        paymentDays: z.number().int().min(0).max(60),
        lateRate: z.number().min(0).max(50).nullable(),
        numberPrefix: z.string().regex(/^[A-Z]{1,4}$/, 'une à quatre majuscules'),
        reminderDays: z.array(z.number().int().min(1).max(90)).min(1).max(5),
        suspendAfterDays: z.number().int().min(5).max(180),
        retentionDays: z.number().int().min(30).max(365),
        trialDays: z.number().int().min(0).max(180),
      })
      .partial(),
  },
  fonctions: { label: 'Fonctions ouvertes', schema: features, need: 'reglages.gerer' },
  quotas: { label: 'Limites par défaut', schema: quotas, need: 'reglages.gerer' },
  inscription: { label: 'Inscription en ligne', schema: z.object({ open: z.boolean() }), need: 'reglages.gerer' },
} as const;
const settingRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/plateforme/reglages',
    tag: 'Réglages généraux',
    summary: 'Réglages de la plateforme',
    access: { plateforme: ['reglages.gerer', 'facturation.voir'] },
    async handler(c) {
      const rows = await c.db.q<any>(`select key, value, updated_at from platform_settings where key = any($1::text[])`, [Object.keys(SETTINGS)]);
      return {
        ...Object.fromEntries(rows.map((r) => [r.key, r.value])),
        plans: await c.db.q(`select * from plans order by position`),
        paiement: await paymentState(c.core),
        courriel: { ready: c.core.mail.ready, from: c.core.mail.from },
        coffre: c.core.vault.ready,
        origin: c.core.origin,
        local: c.core.mode === 'navigateur',
      };
    },
  }),
  route({
    method: 'PATCH',
    path: '/plateforme/reglages/:key',
    tag: 'Réglages généraux',
    summary: 'Modifier un réglage',
    access: { plateforme: ['reglages.gerer', 'facturation.gerer'] },
    body: z.record(z.string(), z.unknown()),
    async handler(c) {
      const s = SETTINGS[c.params.key as keyof typeof SETTINGS];
      if (!s) throw notFound('Réglage');
      if (!c.operator.permissions.has(s.need)) throw new AppError(403, 'interdit', 'Votre profil n’autorise pas cette action.');
      const r = (s.schema as z.ZodType<Record<string, unknown>>).safeParse(c.body);
      if (!r.success) throw invalid(`${s.label} : ${r.error.issues[0]!.path.join('.')} ${r.error.issues[0]!.message}`);
      if (c.params.key === 'inscription' && r.data.open && !c.core.mail.ready)
        throw conflict('L’inscription en ligne vérifie l’adresse par courriel : configurez d’abord l’envoi de courriels sur le serveur.');
      await c.db.q(`update platform_settings set value = value || $2::jsonb, updated_at = now(), updated_by = $3 where key = $1`, [
        c.params.key,
        r.data,
        c.operator.id,
      ]);
      c.core.forget();
      await log(c, 'modifier', 'reglage', c.params.key!, `${s.label} : réglage modifié`, null, r.data);
    },
  }),
  route({
    method: 'PATCH',
    path: '/plateforme/offres/:id',
    tag: 'Réglages généraux',
    summary: 'Modifier le prix public d’une licence',
    access: { plateforme: 'facturation.gerer' },
    body: z.object({
      unitAmountCents: z.number().int().min(1).max(1_000_000),
      apply: z.boolean().default(false).describe('Appliquer aussi aux abonnements en cours, à leur prochaine échéance'),
    }),
    async handler(c) {
      const p = await c.db.one<any>(`select * from plans where id = $1`, [c.params.id]);
      if (!p) throw notFound('Formule');
      await c.db.update('plans', p.id, { unitAmountCents: c.body.unitAmountCents });
      if (c.body.apply)
        await c.db.q(`update subscriptions set unit_amount_cents = $2, updated_at = now() where plan_id = $1 and status <> 'resiliee'`, [
          p.id,
          c.body.unitAmountCents,
        ]);
      await log(
        c,
        'modifier',
        'formule',
        p.id,
        `Licence : ${cents(p.unitAmountCents)} puis ${cents(c.body.unitAmountCents)} hors taxes${c.body.apply ? ', abonnements en cours compris' : ', nouveaux abonnements seulement'}`,
      );
    },
  }),
  route({
    method: 'PUT',
    path: '/plateforme/paiement/stripe',
    tag: 'Réglages généraux',
    summary: 'Brancher Stripe',
    access: { plateforme: 'facturation.gerer' },
    external: true,
    body: z.object({
      secret: z
        .string()
        .trim()
        .regex(/^(sk|rk)_(test|live)_\w+$/, 'une clé secrète Stripe commence par sk_ ou rk_'),
      webhook: z
        .string()
        .trim()
        .regex(/^whsec_\w+$/, 'un secret de signature commence par whsec_'),
    }),
    async handler(c) {
      const r = await configurePayments(c.core, c.body.secret, c.body.webhook);
      await log(c, 'configurer', 'paiement', 'stripe', `Stripe branché sur le compte « ${r.account} »${r.live ? '' : ', en mode test'}`);
      return r;
    },
  }),
  route({
    method: 'DELETE',
    path: '/plateforme/paiement/stripe',
    tag: 'Réglages généraux',
    summary: 'Débrancher Stripe',
    access: { plateforme: 'facturation.gerer' },
    async handler(c) {
      await c.db.q(`delete from platform_settings where key = 'paiement'`);
      await log(c, 'retirer', 'paiement', 'stripe', 'Stripe débranché');
    },
  }),
  route({
    method: 'GET',
    path: '/plateforme/equipe',
    tag: 'Équipe d’exploitation',
    summary: 'Administrateurs de la plateforme',
    access: { plateforme: 'equipe.gerer' },
    handler: (c) =>
      c.db.q(
        `select id, email, first_name, last_name, role, active, last_login_at, totp_confirmed_at is not null as second_factor, must_change_password, created_at from platform_users order by active desc, last_name`,
      ),
  }),
  route({
    method: 'POST',
    path: '/plateforme/equipe',
    tag: 'Équipe d’exploitation',
    summary: 'Ajouter un administrateur de la plateforme',
    access: { plateforme: 'equipe.gerer' },
    body: z.object({
      email: z.email().trim().toLowerCase(),
      firstName: z.string().trim().min(1),
      lastName: z.string().trim().min(1),
      role: z.enum(Object.keys(PLATFORM_ROLES) as [PlatformRole]),
    }),
    async handler(c) {
      if (await c.db.one(`select 1 from platform_users where lower(email) = $1`, [c.body.email]))
        throw conflict('Un compte d’exploitation utilise déjà cette adresse.');
      const id = newId('ope'),
        password = await handed();
      await c.db.insert('platform_users', { id, ...c.body, passwordHash: await hashPassword(password), mustChangePassword: true });
      await log(c, 'creer', 'compte', id, `Compte d’exploitation ${c.body.email}, ${PLATFORM_ROLES[c.body.role as PlatformRole].name.toLowerCase()}`);
      return { id, password };
    },
  }),
  route({
    method: 'POST',
    path: '/plateforme/equipe/:id/mot-de-passe',
    tag: 'Équipe d’exploitation',
    summary: 'Rendre l’accès à un administrateur : mot de passe provisoire, second facteur retiré',
    access: { plateforme: 'equipe.gerer' },
    async handler(c) {
      const u = await c.db.one<any>(`select id, email from platform_users where id = $1 and active`, [c.params.id]),
        password = await handed();
      if (!u) throw notFound('Compte');
      if (u.id === c.operator.id) throw conflict('Votre propre accès se règle dans « Sécurité du compte ».');
      await c.db.update('platform_users', u.id, {
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
        failedLogins: 0,
        lockedUntil: null,
        totpSecret: null,
        totpConfirmedAt: null,
        recoveryCodes: [],
      });
      await c.db.q(`update platform_sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [u.id]);
      await log(c, 'reinitialiser', 'compte', u.id, `Accès de ${u.email} réinitialisé, second facteur retiré`);
      return { password };
    },
  }),
  route({
    method: 'PATCH',
    path: '/plateforme/equipe/:id',
    tag: 'Équipe d’exploitation',
    summary: 'Modifier un administrateur de la plateforme',
    access: { plateforme: 'equipe.gerer' },
    body: z.object({ role: z.enum(Object.keys(PLATFORM_ROLES) as [PlatformRole]).optional(), active: z.boolean().optional() }),
    async handler(c) {
      const u = await c.db.one<any>(`select * from platform_users where id = $1`, [c.params.id]);
      if (!u) throw notFound('Compte');
      await c.db.update('platform_users', u.id, patchOf(c));
      if (!(await c.db.one(`select 1 from platform_users where active and role = 'proprietaire'`)))
        throw conflict('Il doit rester un propriétaire actif.');
      if (c.body.active === false) await c.db.q(`update platform_sessions set revoked_at = now() where user_id = $1`, [u.id]);
      await log(c, 'modifier', 'compte', u.id, `Compte ${u.email} modifié`, null, patchOf(c));
    },
  }),
  route({
    method: 'POST',
    path: '/paiement/stripe',
    tag: 'Facturation',
    summary: 'Réception des événements Stripe',
    access: 'public',
    external: true,
    async handler(c) {
      const provider = await openProvider(c.core);
      if (!provider) throw notFound('Prestataire');
      const e = await provider.read(await c.request.text(), c.request.headers.get('stripe-signature') ?? '');
      return { recu: true, resultat: e ? await applyEvent(c.core, 'stripe', e) : 'Ignoré' };
    },
  }),
];
export const platformRoutes: Route[] = [...sessionRoutes, ...organisationRoutes, ...billingRoutes, ...supervisionRoutes, ...settingRoutes];
