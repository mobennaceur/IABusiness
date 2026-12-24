/** Encaissement en ligne. Stripe est branché par son API publique ; un autre prestataire s'ajoute en implémentant la même interface. Sans prestataire réglé, l'application le dit et le règlement se fait par virement. */
import type { PaymentMethod } from '@shared/saas.ts';
import type { Core } from '../../kernel/core.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError, conflict, notFound } from '../../kernel/errors.ts';
import { platformJournal, SYSTEM } from '../../kernel/journal.ts';
import { cents } from '@shared/format.ts';
import { advance } from './billing.ts';
import { balance, chargeRefused, recordPayment } from './invoices.ts';

export interface PaymentConfig {
  provider: 'stripe' | null;
  secret?: string;
  webhook?: string;
  updatedAt?: string;
}
export interface Event {
  id: string;
  type: string;
  invoiceId: string | null;
  status: 'recu' | 'en_cours' | 'refuse' | 'rembourse' | null;
  amountCents: number;
  /** Total rendu au client sur ce règlement. */ refundedCents?: number;
  reference: string;
  method: PaymentMethod;
  customer?: string | null;
  savedMethod?: string | null;
  /** Prélèvement lancé par l'application, sans personne devant l'écran. */ automatic?: boolean;
  note?: string | null;
  payload: unknown;
}
interface Payable {
  id: string;
  tenantId: string;
  number: string;
  amountCents: number;
  currency: string;
  customer: string | null;
  savedMethod: string | null;
  email: string | null;
  name: string;
}
export interface PaymentProvider {
  key: string;
  /** Contrôle les identifiants auprès du prestataire. */
  check(): Promise<{ account: string; live: boolean }>;
  /** Page de paiement hébergée par le prestataire : aucune carte ne passe par l'application. */
  checkout(p: Payable, back: string): Promise<{ url: string; reference: string }>;
  /** État d'une page de paiement déjà ouverte. */
  page(reference: string): Promise<{ state: 'ouverte' | 'terminee' | 'fermee'; url: string | null; amountCents: number }>;
  /** Ferme une page devenue fausse, pour qu'elle ne serve pas. */
  close(reference: string): Promise<void>;
  /** Prélève avec le moyen de paiement enregistré. */
  charge(p: Payable, attempt: number): Promise<Event>;
  refund(reference: string, amountCents: number): Promise<string>;
  /** Vérifie la signature d'un appel entrant, puis le traduit. */
  read(raw: string, signature: string): Promise<Event | null>;
}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
export const hmac = async (secret: string, text: string): Promise<string> =>
  hex(
    await crypto.subtle.sign(
      'HMAC',
      await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
      new TextEncoder().encode(text),
    ),
  );
/** Comparaison à durée constante : le temps de réponse ne renseigne pas sur la signature attendue. */
export const same = (a: string, b: string): boolean => {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
};

/** Raison d'un refus, dans les mots du client. Une raison inconnue ne se traduit pas : le message s'en passe. */
const REFUSALS: Record<string, string> = {
  insufficient_funds: 'provision insuffisante',
  expired_card: 'carte expirée',
  card_declined: 'carte refusée',
  do_not_honor: 'carte refusée',
  generic_decline: 'carte refusée',
  authentication_required: 'la banque demande une authentification',
  lost_card: 'carte déclarée perdue',
  stolen_card: 'carte déclarée volée',
  incorrect_cvc: 'code de sécurité incorrect',
  processing_error: 'incident chez la banque',
  debit_not_authorized: 'prélèvement non autorisé',
  bank_account_closed: 'compte bancaire fermé',
};
const refusal = (e: any): string | null => REFUSALS[e?.decline_code] ?? REFUSALS[e?.code] ?? null;
const form = (o: object, prefix = ''): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}[${k}]` : k;
    return v === undefined || v === null ? [] : typeof v === 'object' ? form(v, key) : [[key, String(v)] as [string, string]];
  });
export function stripe(net: typeof fetch, secret: string, webhook: string): PaymentProvider {
  const call = async (method: 'GET' | 'POST', path: string, body?: object, once?: string): Promise<any> => {
    const r = await net(`https://api.stripe.com/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${secret}`,
          'stripe-version': '2024-06-20',
          ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
          ...(once ? { 'idempotency-key': once } : {}),
        },
        body: body && new URLSearchParams(form(body)).toString(),
        signal: AbortSignal.timeout(30_000),
      }).catch((e) => {
        throw new AppError(502, 'paiement', `Stripe ne répond pas : ${String(e?.message ?? e).slice(0, 120)}`);
      }),
      j: any = await r.json().catch(() => ({}));
    if (!r.ok)
      throw new AppError(
        r.status === 401 ? 409 : 502,
        'paiement',
        r.status === 401
          ? 'Stripe refuse la clé secrète enregistrée.'
          : `Stripe a refusé l’opération : ${String(j.error?.message ?? r.status).slice(0, 200)}`,
        { why: refusal(j.error), reference: j.error?.payment_intent?.id },
      );
    return j;
  };
  const method = (x: any): PaymentMethod =>
    JSON.stringify(x?.payment_method_types ?? x?.payment_method_details ?? '').includes('sepa') ? 'prelevement' : 'carte';
  const fromIntent = (i: any, id: string, type: string, status: Event['status'], note?: string | null): Event => ({
    id,
    type,
    invoiceId: i.metadata?.invoice ?? null,
    status,
    amountCents: i.amount_received || i.amount || 0,
    reference: i.id,
    method: method(i),
    customer: typeof i.customer === 'string' ? i.customer : (i.customer?.id ?? null),
    savedMethod: typeof i.payment_method === 'string' ? i.payment_method : (i.payment_method?.id ?? null),
    automatic: i.metadata?.origine === 'automatique',
    note: note ?? null,
    payload: { id: i.id, status: i.status, amount: i.amount },
  });
  return {
    key: 'stripe',
    async check() {
      const a = await call('GET', '/account');
      return {
        account: a.settings?.dashboard?.display_name || a.business_profile?.name || a.id,
        live: secret.startsWith('sk_live') || secret.startsWith('rk_live'),
      };
    },
    async checkout(p, back) {
      const s = await call('POST', '/checkout/sessions', {
        mode: 'payment',
        client_reference_id: p.id,
        success_url: `${back}?paiement=recu`,
        cancel_url: `${back}?paiement=abandonne`,
        locale: 'fr',
        ...(p.customer ? { customer: p.customer } : { customer_creation: 'always', customer_email: p.email }),
        metadata: { invoice: p.id },
        payment_intent_data: { setup_future_usage: 'off_session', description: `Facture ${p.number}`, metadata: { invoice: p.id } },
        line_items: {
          0: {
            quantity: 1,
            price_data: { currency: p.currency.toLowerCase(), unit_amount: p.amountCents, product_data: { name: `Facture ${p.number}` } },
          },
        },
      });
      return { url: s.url, reference: s.id };
    },
    async page(reference) {
      const s = await call('GET', `/checkout/sessions/${encodeURIComponent(reference)}`);
      return {
        state: s.status === 'open' ? 'ouverte' : s.status === 'complete' ? 'terminee' : 'fermee',
        url: s.url ?? null,
        amountCents: s.amount_total ?? 0,
      };
    },
    async close(reference) {
      await call('POST', `/checkout/sessions/${encodeURIComponent(reference)}/expire`, {});
    },
    async charge(p, attempt) {
      try {
        const i = await call(
          'POST',
          '/payment_intents',
          {
            amount: p.amountCents,
            currency: p.currency.toLowerCase(),
            customer: p.customer,
            payment_method: p.savedMethod,
            off_session: true,
            confirm: true,
            description: `Facture ${p.number}`,
            metadata: { invoice: p.id, origine: 'automatique' },
          },
          `adjugo-${p.id}-${attempt}`,
        );
        return fromIntent(
          i,
          i.id,
          'charge',
          i.status === 'succeeded' ? 'recu' : i.status === 'processing' ? 'en_cours' : 'refuse',
          refusal(i.last_payment_error),
        );
      } catch (e) {
        const ref = (e as AppError).details as any;
        if (ref?.reference)
          return {
            id: ref.reference,
            type: 'charge',
            invoiceId: p.id,
            status: 'refuse',
            amountCents: p.amountCents,
            reference: ref.reference,
            method: 'carte',
            automatic: true,
            note: ref.why,
            payload: {},
          };
        throw e;
      }
    },
    async refund(reference, amountCents) {
      return (await call('POST', '/refunds', { payment_intent: reference, amount: amountCents })).id;
    },
    async read(raw, signature) {
      const parts = signature.split(',').map((x) => x.split('=') as [string, string]),
        t = parts.find(([k]) => k === 't')?.[1] ?? '',
        given = parts.filter(([k]) => k === 'v1').map(([, v]) => v),
        wanted = await hmac(webhook, `${t}.${raw}`);
      if (!given.some((g) => same(g, wanted)) || Math.abs(Date.now() / 1000 - +t) > 300) throw new AppError(400, 'signature', 'Signature refusée.');
      const e = JSON.parse(raw),
        o = e.data?.object ?? {};
      if (e.type === 'payment_intent.succeeded') return fromIntent(o, e.id, e.type, 'recu');
      if (e.type === 'payment_intent.processing') return fromIntent(o, e.id, e.type, 'en_cours');
      if (e.type === 'payment_intent.payment_failed') return fromIntent(o, e.id, e.type, 'refuse', refusal(o.last_payment_error));
      if (e.type === 'charge.refunded')
        return {
          id: e.id,
          type: e.type,
          invoiceId: o.metadata?.invoice ?? null,
          status: 'rembourse',
          amountCents: o.amount_captured ?? o.amount,
          refundedCents: o.amount_refunded,
          reference: typeof o.payment_intent === 'string' ? o.payment_intent : o.payment_intent?.id,
          method: method(o),
          payload: { id: o.id, amount: o.amount_refunded },
        };
      return { id: e.id, type: e.type, invoiceId: null, status: null, amountCents: 0, reference: '', method: 'carte', payload: {} };
    },
  };
}
export async function openProvider(core: Core): Promise<PaymentProvider | null> {
  const c = (await core.platform.one<{ value: PaymentConfig }>(`select value from platform_settings where key = 'paiement'`))?.value;
  if (!c?.provider || !c.secret || !c.webhook || !core.vault.ready) return null;
  return stripe(core.net, await core.vault.open(c.secret), await core.vault.open(c.webhook));
}
const payable = async (db: Db, id: string, tenant?: string): Promise<Payable> => {
  const i = await db.one<any>(
    `select i.*, b.provider_customer, b.provider_method, b.email, coalesce(b.legal_name, t.name) as name from invoices i join tenants t on t.id = i.tenant_id join billing_profiles b on b.tenant_id = i.tenant_id where i.id = $1 and ($2::text is null or i.tenant_id = $2)`,
    [id, tenant ?? null],
  );
  if (!i?.number || i.kind !== 'facture') throw notFound('Facture');
  if (balance(i) <= 0) throw conflict('Cette facture est soldée.');
  return {
    id: i.id,
    tenantId: i.tenantId,
    number: i.number,
    amountCents: balance(i),
    currency: i.currency,
    customer: i.providerCustomer,
    savedMethod: i.providerMethod,
    email: i.email,
    name: i.name,
  };
};
/** Un règlement encore en route : en lancer un second ferait payer deux fois. */
const underway = async (db: Db, invoice: string): Promise<boolean> =>
  !!(await db.one(`select 1 from payments where invoice_id = $1 and status = 'en_cours'`, [invoice]));
export async function payOnline(core: Core, tenant: string, invoice: string): Promise<{ url: string }> {
  const provider = await openProvider(core),
    db = core.platform,
    p = await payable(db, invoice, tenant);
  if (!provider) throw conflict('Le paiement en ligne n’est pas activé. Réglez par virement, avec le numéro de facture en référence.');
  if (await underway(db, invoice)) throw conflict('Un règlement est déjà en cours de traitement pour cette facture. Il peut prendre quelques jours.');
  // Une seule page de paiement à la fois : la même se rouvre, une page au mauvais montant se ferme avant d'en ouvrir une autre.
  const before = (await db.one<any>(`select provider, provider_ref from invoices where id = $1`, [invoice]))!;
  if (before.provider === provider.key && before.providerRef) {
    const page = await provider.page(before.providerRef).catch(() => null);
    if (page?.state === 'terminee')
      throw conflict('Cette facture vient d’être réglée en ligne. Elle passera à « Réglée » dès la confirmation du prestataire.');
    if (page?.state === 'ouverte' && page.url && page.amountCents === p.amountCents) return { url: page.url };
    if (page?.state === 'ouverte') await provider.close(before.providerRef).catch(() => {});
  }
  const { url, reference } = await provider.checkout(p, `${core.origin}/#/abonnement`);
  await db.update('invoices', invoice, { paymentLink: url, provider: provider.key, providerRef: reference });
  return { url };
}
/** Prélèvement avec le moyen de paiement enregistré. Une tentative restée sans réponse se rejoue avec la même clé : le prestataire ne prélève qu'une fois. */
export async function chargeInvoice(core: Core, invoice: string): Promise<void> {
  const provider = await openProvider(core),
    db = core.platform,
    i = await db.one<any>(
      `select i.status, i.charge_attempts, b.payment_method from invoices i join billing_profiles b on b.tenant_id = i.tenant_id where i.id = $1`,
      [invoice],
    );
  if (!provider || i?.status !== 'emise' || i.paymentMethod === 'virement' || (await underway(db, invoice))) return;
  const p = await payable(db, invoice);
  if (p.customer && p.savedMethod) await applyEvent(core, provider.key, await provider.charge(p, i.chargeAttempts + 1));
}
const OUTCOMES = { recu: 'Règlement reçu', en_cours: 'Règlement en cours', refuse: 'Règlement refusé', rembourse: 'Règlement remboursé' };
/** Traite un événement du prestataire, une seule fois même s'il arrive en double. Une annonce tardive ne défait pas un règlement reçu. */
export async function applyEvent(core: Core, provider: string, e: Event): Promise<string> {
  const db = core.platform,
    inv = e.invoiceId ? await db.one<any>(`select id, tenant_id, number from invoices where id = $1`, [e.invoiceId]) : null,
    tenant: string | null = inv?.tenantId ?? null;
  const fresh = await db.one(
    `insert into provider_events (id, provider, type, tenant_ref, payload) values ($1, $2, $3, $4, $5) on conflict (id) do update set received_at = now() where provider_events.handled_at is null returning id`,
    [e.id, provider, e.type, tenant, e.payload],
  );
  if (!fresh) return 'Déjà traité';
  let outcome = 'Sans effet';
  if (tenant && e.status) {
    await db.tx(async (t) => {
      const r = await recordPayment(t, {
        invoiceId: inv!.id,
        amountCents: e.amountCents,
        refundedCents: e.refundedCents,
        method: e.method,
        provider,
        providerRef: e.reference,
        reference: e.reference,
        status: e.status!,
        note: e.note ?? null,
      });
      if (e.status === 'recu' && e.customer)
        await t.q(
          `update billing_profiles set provider = $2, provider_customer = $3, provider_method = coalesce($4, provider_method), updated_at = now() where tenant_id = $1`,
          [tenant, provider, e.customer, e.savedMethod ?? null],
        );
      if (!r.changed) {
        outcome = 'Déjà enregistré';
        return;
      }
      outcome = OUTCOMES[e.status!];
      if (e.status === 'refuse' && e.automatic) await chargeRefused(core, t, inv!.id, e.note ?? null);
      const amount = e.status === 'rembourse' ? (e.refundedCents ?? e.amountCents) : e.amountCents;
      await platformJournal(t, SYSTEM, {
        action: 'encaisser',
        objectType: 'facture',
        objectId: inv!.id,
        tenant,
        summary: `${outcome} par ${provider === 'stripe' ? 'Stripe' : provider} : ${cents(amount)} sur la facture ${inv!.number}${r.overCents && e.status === 'recu' ? `. Trop-perçu de ${cents(r.overCents)}, à reporter ou à rembourser` : ''}`,
        details: { reference: e.reference, amountCents: amount },
      });
    });
    if (['recu', 'rembourse'].includes(e.status)) await advance(core, tenant);
    else core.kick();
  }
  await db.q(`update provider_events set handled_at = now(), outcome = $2 where id = $1`, [e.id, outcome]);
  return outcome;
}
/** Enregistre les clés après les avoir essayées. Elles entrent chiffrées en base et ne ressortent jamais. */
export async function configurePayments(core: Core, secret: string, webhook: string): Promise<{ account: string; live: boolean }> {
  const seen = await stripe(core.net, secret, webhook).check(),
    value: PaymentConfig = {
      provider: 'stripe',
      secret: await core.vault.seal(secret),
      webhook: await core.vault.seal(webhook),
      updatedAt: new Date().toISOString(),
    };
  await core.platform.q(
    `insert into platform_settings (key, value) values ('paiement', $1) on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [value],
  );
  return seen;
}
export const paymentState = async (
  core: Core,
): Promise<{ provider: string | null; ready: boolean; vault: boolean; updatedAt: string | null; hook: string }> => {
  const c = (await core.platform.one<{ value: PaymentConfig }>(`select value from platform_settings where key = 'paiement'`))?.value;
  return {
    provider: c?.provider ?? null,
    ready: !!(c?.provider && c.secret && core.vault.ready),
    vault: core.vault.ready,
    updatedAt: c?.updatedAt ?? null,
    hook: `${core.origin}/api/paiement/stripe`,
  };
};
