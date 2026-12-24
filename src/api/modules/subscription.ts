/** Abonnement vu par l'entreprise cliente : licences, coût, coordonnées de facturation, factures, règlement, résiliation. Et l'ouverture d'un compte en ligne. */
import { z } from 'zod';
import { BRAND } from '@shared/brand.ts';
import { addDays, formatDay, today } from '@shared/dates.ts';
import { cents, listFr, plural } from '@shared/format.ts';
import type { BillingRules } from '@shared/saas.ts';
import type { Core } from '../kernel/core.ts';
import { hashPassword, newId, newToken, sha256 } from '../kernel/crypto.ts';
import { PLATEFORME, type Db } from '../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal, platformJournal, SYSTEM } from '../kernel/journal.ts';
import { letterHtml } from '../kernel/mail.ts';
import { file, patchOf, route, type Ctx, type Route } from '../kernel/route.ts';
import { usedThisMonth } from '../kernel/tenancy.ts';
import { advance, forecast } from './platform/billing.ts';
import { invoicePdf, missingBuyer, setting } from './platform/invoices.ts';
import { openProvider, payOnline } from './platform/payments.ts';
import { discardTenant, provisionTenant } from './platform/provision.ts';
import { freeSlug, invoicesOf } from './platform/routes.ts';
import { signIn, weakness } from './session.ts';

type C = Ctx<any, any>;
const access = { profil: 'admin.abonnement' } as const,
  tag = 'Abonnement';
/** L'abonnement appartient à l'exploitation : l'entreprise le lit par sa propre portée et le modifie par celle-ci, dans la même transaction. */
const onPlatform = <T>(c: C, fn: (p: Db) => Promise<T>): Promise<T> => c.db.under(PLATEFORME, fn);
/** Trace dans les deux journaux : l'entreprise voit qui a décidé, l'exploitant voit que cela s'est produit. */
const both = async (c: C, action: string, summary: string) => {
  await journal(c.db, c.user, { action, objectType: 'abonnement', summary }, c.requestId);
  await onPlatform(c, (p) =>
    platformJournal(p, { id: null, label: c.host.tenant.name }, { action, objectType: 'abonnement', tenant: c.host.tenant.id, summary }, c.requestId),
  );
};
const profile = z
  .object({
    legalName: z.string().trim().max(160).nullable(),
    registration: z
      .string()
      .trim()
      .transform((s) => s.replace(/\s/g, ''))
      .pipe(z.string().max(20))
      .nullable(),
    vatNumber: z
      .string()
      .trim()
      .toUpperCase()
      .transform((s) => s.replace(/\s/g, ''))
      .pipe(z.string().regex(/^$|^[A-Z]{2}[0-9A-Z]{2,13}$/, 'un numéro de TVA commence par deux lettres de pays'))
      .nullable(),
    addressLine1: z.string().trim().max(200).nullable(),
    addressLine2: z.string().trim().max(200).nullable(),
    postalCode: z.string().trim().max(12).nullable(),
    city: z.string().trim().max(80).nullable(),
    country: z.string().length(2).toUpperCase(),
    email: z.union([z.literal(''), z.email()]).nullable(),
    purchaseOrder: z.string().trim().max(80).nullable(),
    paymentMethod: z.enum(['virement', 'carte', 'prelevement']),
  })
  .partial();
/** Un SIREN porte une clé de contrôle : une faute de frappe se voit avant la facture. */
export const validSiren = (s: string): boolean =>
  /^\d{9}$/.test(s) &&
  [...s].reverse().reduce((a, d, i) => {
    const n = +d * (i % 2 ? 2 : 1);
    return a + (n > 9 ? n - 9 : n);
  }, 0) %
    10 ===
    0;

export const subscriptionRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/abonnement',
    tag,
    summary: 'Abonnement, licences et factures de l’entreprise',
    access,
    async handler(c) {
      const p = c.core.platform,
        id = c.host.tenant.id,
        [sub, billing, invoices, events, rules, storage] = await Promise.all([
          p.one<any>(
            `select s.status, s.started_on, s.period_start, s.period_end, s.paid_seats, s.seat_limit, s.unit_amount_cents, s.activated_at, s.cancel_at_period_end, s.cancel_reason, s.ended_on, t.status as access, t.status_reason, t.trial_ends_on, t.purge_on from subscriptions s join tenants t on t.id = s.tenant_id where s.tenant_id = $1`,
            [id],
          ),
          p.one<any>(
            `select legal_name, registration, vat_number, address_line1, address_line2, postal_code, city, country, email, purchase_order, payment_method, provider_method is not null as method_saved from billing_profiles where tenant_id = $1`,
            [id],
          ),
          invoicesOf(p, id),
          p.q<any>(
            `select id, at, user_label, delta, seats_after, billable_days, period_days, unit_amount_cents, reason from seat_events where tenant_id = $1 order by at desc limit 30`,
            [id],
          ),
          setting<BillingRules>(p, 'facturation'),
          c.db.one<{ n: number }>(`select coalesce(sum(size), 0)::float8 as n from document_versions`),
        ]);
      return {
        subscription: sub,
        billing,
        billingMissing: missingBuyer(billing),
        invoices: invoices.filter((i) => i.number),
        events,
        forecast: sub!.status === 'resiliee' ? null : await forecast(p, id),
        rules: { paymentDays: rules.paymentDays, retentionDays: rules.retentionDays, vatRate: rules.vatRate },
        online: !!(await openProvider(c.core)),
        usage: { storageBytes: storage!.n, documents: await usedThisMonth(c.db, 'documents') },
        quotas: c.host.tenant.quotas,
        showcase: c.host.demo,
      };
    },
  }),
  route({
    method: 'GET',
    path: '/abonnement/estimation',
    tag,
    summary: 'Coût d’une ou plusieurs licences de plus',
    access: { profil: ['admin.abonnement', 'admin.utilisateurs'] },
    query: z.object({ licences: z.coerce.number().int().min(1).max(500).default(1) }),
    handler: (c) => forecast(c.core.platform, c.host.tenant.id, c.query.licences),
  }),
  route({
    method: 'PATCH',
    path: '/abonnement/facturation',
    tag,
    summary: 'Modifier les coordonnées de facturation',
    access,
    always: true,
    external: true,
    body: profile,
    async handler(c) {
      const b = patchOf(c),
        id = c.host.tenant.id,
        now = (await c.core.platform.one<any>(
          `select b.*, s.activated_at from billing_profiles b join subscriptions s on s.tenant_id = b.tenant_id where b.tenant_id = $1`,
          [id],
        ))!,
        next = { ...now, ...b },
        french = next.country === 'FR',
        number = (next.registration ?? '').replace(/\s/g, '');
      if (french && number && (!/^\d{9}(\d{5})?$/.test(number) || !validSiren(number.slice(0, 9))))
        throw invalid('Le SIREN saisi est incorrect : neuf chiffres, dont le dernier est une clé de contrôle. Un SIRET en compte quatorze.');
      if (french && next.vatNumber && !(/^FR[0-9A-Z]{2}\d{9}$/.test(next.vatNumber) && next.vatNumber.endsWith(number.slice(0, 9))))
        throw invalid('Le numéro de TVA ne correspond pas au SIREN saisi : FR, une clé de deux caractères, puis le SIREN.');
      // Une entreprise abonnée doit rester facturable : une mention obligatoire se remplace, elle ne s'efface pas.
      const lost = missingBuyer(next).filter((m) => !missingBuyer(now).includes(m));
      if (now.activatedAt && lost.length)
        throw invalid(
          `Votre abonnement est en cours : ces coordonnées figurent sur vos factures et ne peuvent pas rester vides. Il manquerait ${listFr(lost)}.`,
        );
      if (b.paymentMethod && b.paymentMethod !== 'virement' && !(await openProvider(c.core)))
        throw conflict('Le paiement en ligne n’est pas activé : seul le virement est possible.');
      await c.db.tx(async (t) => {
        await t.under(PLATEFORME, (p) => p.update('billing_profiles', { tenantId: id }, { ...b, updatedAt: new Date().toISOString() }));
        await both({ ...c, db: t }, 'modifier', 'Coordonnées de facturation modifiées');
      });
      // Une facture qui attendait ces coordonnées part maintenant.
      if (now.activatedAt) await advance(c.core, id);
    },
  }),
  route({
    method: 'PATCH',
    path: '/abonnement/plafond',
    tag,
    summary: 'Fixer un plafond de licences',
    access,
    always: true,
    body: z.object({ seatLimit: z.number().int().min(1).nullable() }),
    async handler(c) {
      const { seats } = await onPlatform(c, (p) => forecast(p, c.host.tenant.id));
      if (c.body.seatLimit !== null && c.body.seatLimit < seats)
        throw invalid(`Vous utilisez ${plural(seats, 'licence')}. Retirez-en avant de baisser le plafond.`);
      await onPlatform(c, (p) =>
        p.q(`update subscriptions set seat_limit = $2, updated_at = now() where tenant_id = $1`, [c.host.tenant.id, c.body.seatLimit]),
      );
      await both(c, 'modifier', c.body.seatLimit === null ? 'Plafond de licences retiré' : `Plafond fixé à ${plural(c.body.seatLimit, 'licence')}`);
    },
  }),
  route({
    method: 'POST',
    path: '/abonnement/activation',
    tag,
    summary: 'Commander l’abonnement',
    access,
    always: true,
    external: true,
    body: z.object({ accept: z.literal(true, { error: 'confirmez la commande' }) }),
    async handler(c) {
      const p = c.core.platform,
        id = c.host.tenant.id,
        sub = (await p.one<any>(`select * from subscriptions where tenant_id = $1`, [id]))!,
        missing = missingBuyer(await p.one(`select * from billing_profiles where tenant_id = $1`, [id])),
        f = await forecast(p, id);
      if (sub.status !== 'essai' || sub.activatedAt) throw conflict('L’abonnement est déjà commandé.');
      if (missing.length) throw invalid(`Complétez d’abord vos coordonnées de facturation : ${missing.join(', ')}.`);
      await p.q(`update subscriptions set activated_at = now(), updated_at = now() where tenant_id = $1`, [id]);
      await c.db.tx((t) =>
        both({ ...c, db: t }, 'commander', `Abonnement commandé : ${plural(f.seats, 'licence')} à ${cents(f.unitCents)} hors taxes par mois`),
      );
      await advance(c.core, id);
      c.core.forget(id);
      const after = (await p.one<any>(
        `select s.status, s.period_start, t.trial_ends_on from subscriptions s join tenants t on t.id = s.tenant_id where s.tenant_id = $1`,
        [id],
      ))!;
      return { status: after.status, startsOn: after.status === 'essai' ? addDays(after.trialEndsOn, 1) : after.periodStart };
    },
  }),
  route({
    method: 'POST',
    path: '/abonnement/resiliation',
    tag,
    summary: 'Demander la résiliation à l’échéance',
    access,
    always: true,
    body: z.object({ reason: z.string().trim().max(500).nullish() }),
    async handler(c) {
      const id = c.host.tenant.id,
        sub = (await onPlatform(c, (p) => p.one<any>(`select * from subscriptions where tenant_id = $1`, [id])))!;
      if (sub.status === 'resiliee') throw conflict('L’abonnement est déjà résilié.');
      if (sub.status === 'essai') {
        if (!sub.activatedAt) throw conflict('Aucun abonnement n’est commandé : l’essai s’arrête de lui-même, sans facture.');
        // La commande n'a pas encore pris effet : l'annuler ne coûte rien.
        await onPlatform(c, (p) => p.q(`update subscriptions set activated_at = null, updated_at = now() where tenant_id = $1`, [id]));
        await both(c, 'annuler', 'Commande de l’abonnement annulée avant la fin de l’essai');
        return { endsOn: c.host.tenant.trialEndsOn, cancelled: true };
      }
      await onPlatform(c, (p) =>
        p.q(
          `update subscriptions set cancel_at_period_end = true, cancel_requested_at = now(), cancel_reason = $2, updated_at = now() where tenant_id = $1`,
          [id, c.body.reason || null],
        ),
      );
      await both(c, 'resilier', `Résiliation demandée, effective le ${formatDay(sub.periodEnd, 'plein')}`);
      return { endsOn: sub.periodEnd };
    },
  }),
  route({
    method: 'DELETE',
    path: '/abonnement/resiliation',
    tag,
    summary: 'Revenir sur la résiliation',
    access,
    always: true,
    async handler(c) {
      const done = await onPlatform(c, (p) =>
        p.q(
          `update subscriptions set cancel_at_period_end = false, cancel_requested_at = null, cancel_reason = null, updated_at = now() where tenant_id = $1 and cancel_at_period_end and status <> 'resiliee' returning id`,
          [c.host.tenant.id],
        ),
      );
      if (!done.length) throw conflict('Aucune résiliation n’est en attente.');
      await both(c, 'maintenir', 'Demande de résiliation annulée');
    },
  }),
  route({
    method: 'GET',
    path: '/abonnement/factures/:id/pdf',
    tag,
    summary: 'Télécharger une facture',
    access,
    async handler(c) {
      const f = await invoicePdf(c.core, c.params.id!, c.host.tenant.id);
      return file(f.bytes, f.name, 'application/pdf', true);
    },
  }),
  route({
    method: 'POST',
    path: '/abonnement/factures/:id/paiement',
    tag,
    summary: 'Payer une facture en ligne',
    access,
    always: true,
    external: true,
    handler: (c) => payOnline(c.core, c.host.tenant.id, c.params.id!),
  }),
  route({
    method: 'POST',
    path: '/inscription',
    tag: 'Session',
    summary: 'Demander un essai en ligne',
    access: 'public',
    external: true,
    body: z.object({
      company: z.string().trim().min(2).max(120),
      sector: z.string().trim().max(120).nullish(),
      sizeLabel: z.string().trim().max(60).nullish(),
      firstName: z.string().trim().min(1).max(60),
      lastName: z.string().trim().min(1).max(60),
      email: z.email().trim().toLowerCase(),
      accept: z.literal(true, { error: 'acceptez les conditions' }),
    }),
    async handler(c) {
      const db = c.core.platform,
        { accept: _accept, ...b } = c.body,
        token = newToken();
      if (!(await setting<{ open: boolean }>(db, 'inscription')).open || !c.core.mail.ready) throw notFound('Inscription en ligne');
      await db.q(`delete from signups where expires_at < now() - interval '7 days'`);
      // Le formulaire est public : une adresse reçoit au plus un message toutes les dix minutes, et la réponse ne dit rien d'elle.
      if (await db.one(`select 1 from signups where email = $1 and created_at > now() - interval '10 minutes'`, [b.email])) return { ok: true };
      await db.insert('signups', {
        id: await sha256(token),
        email: b.email,
        request: b,
        expiresAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
      });
      // Rien de ce qui a été saisi n'entre dans le message : il part vers une adresse que personne n'a encore prouvée.
      const subject = `Confirmez votre essai ${BRAND.name}`,
        body = `Bonjour,\n\nUn essai de ${BRAND.name} a été demandé avec cette adresse. Le lien ci-dessous la confirme et ouvre votre espace. Il est valable vingt-quatre heures.\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message : rien n’est ouvert.`,
        link = `${c.core.origin}/#/inscription/${token}`;
      await c.core.mail.send({ to: b.email, subject, text: `${body}\n\n${link}`, html: letterHtml(subject, body, link, BRAND.name) }).catch((e) => {
        console.error('[inscription]', e);
        throw new AppError(502, 'courriel', 'Le message de confirmation n’est pas parti. Réessayez dans un moment.');
      });
      return { ok: true };
    },
  }),
  route({
    method: 'GET',
    path: '/inscription/:jeton',
    tag: 'Session',
    summary: 'Lire une demande d’essai confirmée',
    access: 'public',
    external: true,
    async handler(c) {
      const s = await signupOf(c.core, c.params.jeton!);
      return { company: s.request.company, firstName: s.request.firstName, email: s.email };
    },
  }),
  route({
    method: 'POST',
    path: '/inscription/:jeton',
    tag: 'Session',
    summary: 'Choisir son mot de passe et ouvrir son espace',
    access: 'public',
    external: true,
    body: z.object({ password: z.string().max(400) }),
    async handler(c) {
      const s = await signupOf(c.core, c.params.jeton!),
        b = s.request,
        weak = weakness(c.body.password, s.email),
        db = c.core.platform;
      if (weak) throw invalid(weak);
      if (!(await db.one(`update signups set used_at = now() where id = $1 and used_at is null returning id`, [s.id])))
        throw new AppError(410, 'lien', 'Ce lien a déjà servi.');
      let made: string | null = null;
      try {
        const { host, base } = await provisionTenant(c.core, {
            name: b.company,
            slug: await freeSlug(db, b.company),
            sector: b.sector,
            sizeLabel: b.sizeLabel,
          }),
          user = { id: newId('usr'), email: s.email, firstName: b.firstName, lastName: b.lastName },
          passwordHash = await hashPassword(c.body.password);
        made = host.tenant.id;
        const entry = await host.db.tx(async (t) => {
          await t.insert('users', { ...user, jobTitle: 'Administrateur', passwordHash });
          await t.insert('user_roles', { userId: user.id, roleId: base.roles.administrateur });
          return signIn(host, t, c.request, user, 'Première connexion, espace d’essai ouvert', 'invitation');
        });
        await platformJournal(db, SYSTEM, {
          action: 'inscrire',
          objectType: 'entreprise',
          objectId: made,
          tenant: made,
          summary: `Essai ouvert en ligne par ${b.company}, jusqu’au ${formatDay(host.tenant.trialEndsOn ?? today())}`,
        });
        return entry;
      } catch (e) {
        if (made) await discardTenant(c.core, made);
        await db.q(`update signups set used_at = null where id = $1`, [s.id]);
        throw e;
      }
    },
  }),
];
/** Demande encore valable. Le jeton reçu par courriel prouve l'adresse. */
async function signupOf(core: Core, token: string): Promise<{ id: string; email: string; request: any }> {
  const s = await core.platform.one<any>(`select id, email, request from signups where id = $1 and used_at is null and expires_at > now()`, [
    await sha256(token),
  ]);
  if (!s) throw new AppError(410, 'lien', 'Ce lien a expiré ou a déjà servi. Refaites une demande d’essai.');
  return s;
}
