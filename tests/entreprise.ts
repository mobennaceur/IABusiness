/** Une entreprise cliente et son exploitant, sous une horloge que l'essai avance jour après jour. PGlite lit la même horloge que le programme ; un serveur PostgreSQL a la sienne. */
import { vi } from 'vitest';
import { client, type Client } from '../src/api/client.ts';
import type { Host } from '../src/api/kernel/core.ts';
import { hashPassword, newId } from '../src/api/kernel/crypto.ts';
import { openVault } from '../src/api/kernel/vault.ts';
import { runBilling } from '../src/api/modules/platform/billing.ts';
import { hmac } from '../src/api/modules/platform/payments.ts';
import { addDays, type Day } from '../src/shared/dates.ts';
import { bench, type Bench } from './banc.ts';

const PASSWORD = 'Peuplier-au-bord-du-lac-7';
export const clock = (day: Day, utc = '10:00') => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T${utc}:00Z`) });
};
export interface Lab {
  b: Bench;
  desk: Client;
  q<T = any>(sql: string, p?: unknown[]): Promise<T[]>;
  relog(): Promise<void>;
}
export async function lab(o: { net?: typeof fetch; mail?: any; issuer?: boolean } = {}): Promise<Lab> {
  const b = await bench({
    empty: true,
    core: {
      ...(o.net ? { net: o.net } : {}),
      ...(o.mail ? { mail: o.mail } : {}),
      vault: await openVault(btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))),
    },
  });
  await b.root.q(
    `insert into platform_users (id, email, first_name, last_name, role, password_hash) values ('ope_1', 'nadia.roy@editeur.exemple', 'Nadia', 'Roy', 'proprietaire', $1)`,
    [await hashPassword(PASSWORD)],
  );
  const l: Lab = {
    b,
    desk: null as any,
    q: (s, p = []) => b.root.q<any>(s, p),
    async relog() {
      l.desk = client(
        b.api,
        (await b.anonymous.raw('POST', '/plateforme/session', { email: 'nadia.roy@editeur.exemple', password: PASSWORD })).headers
          .get('set-cookie')!
          .match(/adjugo_plateforme=([^;]+)/)![1]!,
      );
    },
  };
  await l.relog();
  // L'entreprise du banc n'a pas à être facturée.
  await b.root.q(`update tenants set kind = 'demonstration' where id = 'org_essai'`);
  if (o.issuer !== false)
    await l.desk.patch('/plateforme/reglages/emetteur', {
      legalName: 'Éditeur Témoin SAS',
      registration: '552100554',
      addressLine1: '1 place du Marché',
      postalCode: '75002',
      city: 'Paris',
      iban: 'FR76 3000 6000 0112 3456 7890 189',
    });
  return l;
}
export interface Firm {
  id: string;
  host: Host;
  boss: Client;
  relog(): Promise<void>;
  seat(n: number): Promise<string[]>;
  sub(): Promise<any>;
  org(): Promise<any>;
  bills(): Promise<any[]>;
  lines(invoice: string): Promise<any[]>;
  letters(): Promise<string[]>;
}
export async function firm(l: Lab, o: { name: string; seats?: number; trialDays?: number; siren?: string | null; order?: boolean }): Promise<Firm> {
  const email = `chef.${newId('x').slice(2, 10)}@client.exemple`,
    r = await l.desk.post<any>('/plateforme/organisations', {
      name: o.name,
      trialDays: o.trialDays,
      admin: { email, firstName: 'Léa', lastName: 'Chef' },
    }),
    id = r.id as string,
    host = await l.b.core.at(id),
    enter = (x: Response) => client(l.b.api, x.headers.get('set-cookie')!.match(/adjugo_session=([^;]+)/)![1]!);
  const f: Firm = {
    id,
    host,
    boss: enter(await l.b.anonymous.raw('POST', `/session/liens/${r.link.split('/').at(-1)}`, { password: PASSWORD })),
    async relog() {
      f.boss = enter(await l.b.anonymous.raw('POST', '/session', { email, password: PASSWORD, tenant: id }));
    },
    async seat(n) {
      const ids: string[] = [];
      for (let i = 0; i < n; i++) {
        ids.push(newId('usr'));
        await host.db.insert('users', { id: ids[i], email: `${newId('p')}@client.exemple`, firstName: 'Compte', lastName: `N${i}` });
      }
      return ids;
    },
    sub: async () => (await l.q(`select * from subscriptions where tenant_id = $1`, [id]))[0],
    org: async () => (await l.q(`select * from tenants where id = $1`, [id]))[0],
    bills: () => l.q(`select * from invoices where tenant_id = $1 order by created_at, id`, [id]),
    lines: (x) => l.q(`select * from invoice_lines where invoice_id = $1 order by position`, [x]),
    letters: async () =>
      (await l.q(`select subject from outbox where tenant_id = $1 and kind = 'facturation' order by created_at, id`, [id])).map((m) => m.subject),
  };
  if (o.siren !== null)
    await f.boss.patch('/abonnement/facturation', {
      legalName: `${o.name} SARL`,
      registration: o.siren ?? '732829320',
      addressLine1: '12 rue des Presses',
      postalCode: '69003',
      city: 'Lyon',
      email: 'compta@client.exemple',
    });
  if (o.seats && o.seats > 1) await f.seat(o.seats - 1);
  if (o.order) await f.boss.post('/abonnement/activation', { accept: true });
  return f;
}
/** Passe quotidienne de `from` à `to` inclus, comme le serveur la fait. */
export async function live(l: Lab, from: Day, to: Day): Promise<string[]> {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    clock(d, '05:00');
    for (const n of (await runBilling(l.b.core)).notes) out.push(`${d} ${n.note}`);
    await l.b.idle();
  }
  return out;
}
/** Double de Stripe : pages de paiement, prélèvements et remboursements, avec les événements signés que le vrai service enverrait. */
export function stripeDouble() {
  const calls: { path: string; body: URLSearchParams; key?: string }[] = [],
    pages = new Map<string, { state: string; amount: number }>(),
    s = { calls, pages, charge: (_p: URLSearchParams): Response => Response.json({ error: { message: 'inattendu' } }, { status: 500 }) };
  const net: typeof fetch = async (url, init) => {
    const path = String(url).replace('https://api.stripe.com/v1', ''),
      body = new URLSearchParams(String(init?.body ?? ''));
    calls.push({ path, body, key: (init?.headers as any)['idempotency-key'] });
    if (path === '/account') return Response.json({ id: 'acct_1' });
    if (path === '/checkout/sessions') {
      const id = `cs_${pages.size + 1}`;
      pages.set(id, { state: 'open', amount: +body.get('line_items[0][price_data][unit_amount]')! });
      return Response.json({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
    }
    const [, page, action] = path.match(/^\/checkout\/sessions\/(cs_\d+)(\/expire)?$/) ?? [];
    if (page) {
      const p = pages.get(page)!;
      if (action) p.state = 'expired';
      return Response.json({
        id: page,
        status: p.state,
        url: p.state === 'open' ? `https://checkout.stripe.com/c/pay/${page}` : null,
        amount_total: p.amount,
      });
    }
    if (path === '/payment_intents') return s.charge(body);
    if (path === '/refunds') return Response.json({ id: 're_1' });
    return Response.json({ error: { message: 'inconnu' } }, { status: 404 });
  };
  return Object.assign(s, { net });
}
export const intent = (invoice: string, id: string, status: string, amount = 36000, more: object = {}) => ({
  id,
  status,
  amount,
  amount_received: status === 'succeeded' ? amount : 0,
  customer: 'cus_1',
  payment_method: 'pm_1',
  payment_method_types: ['card'],
  metadata: { invoice },
  ...more,
});
export async function hook(l: Lab, id: string, type: string, object: object): Promise<string> {
  const event = JSON.stringify({ id, type, data: { object } }),
    t = Math.floor(Date.now() / 1000),
    r = await l.b.api.request('/api/paiement/stripe', {
      method: 'POST',
      body: event,
      headers: { 'stripe-signature': `t=${t},v1=${await hmac('whsec_abc', `${t}.${event}`)}` },
    });
  return ((await r.json()) as any).resultat;
}
