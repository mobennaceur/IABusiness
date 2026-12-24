/** Licences, périodes, factures, avoirs, relances, suspension, reprise, fin d'abonnement et encaissement en ligne. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addDays, addMonths, today } from '../../src/shared/dates.ts';
import { client } from '../../src/api/client.ts';
import type { Host } from '../../src/api/kernel/core.ts';
import { hashPassword, newId } from '../../src/api/kernel/crypto.ts';
import { openVault } from '../../src/api/kernel/vault.ts';
import { advance, periodFrom, runBilling } from '../../src/api/modules/platform/billing.ts';
import { frenchVat, vatFor } from '../../src/api/modules/platform/invoices.ts';
import { hmac } from '../../src/api/modules/platform/payments.ts';
import { validSiren } from '../../src/api/modules/subscription.ts';
import { totpAt } from '../../src/api/kernel/totp.ts';
import { backupOf } from '../archive.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, host: Host, id: string, boss: ReturnType<typeof client>, desk: ReturnType<typeof client>;
const PASSWORD = 'Peuplier-au-bord-du-lac-7',
  q = <T = any>(sql: string, p: unknown[] = []) => b.core.platform.q<any>(sql, p) as Promise<T[]>;
const sub = async () => (await q(`select * from subscriptions where tenant_id = $1`, [id]))[0],
  bills = () => q(`select * from invoices where tenant_id = $1 order by created_at, id`, [id]);
const seat = async (n: number) => {
  for (let i = 0; i < n; i++)
    await host.db.insert('users', { id: newId('usr'), email: `${newId('p')}@ferrand.exemple`, firstName: 'Compte', lastName: `N${i}` });
};
const calls: { url: string; body: string }[] = [];
const net: typeof fetch = async (url, init) => {
  calls.push({ url: String(url), body: String(init?.body ?? '') });
  const path = String(url).replace('https://api.stripe.com/v1', '');
  if ((init?.headers as any).authorization !== 'Bearer sk_test_bonne')
    return Response.json({ error: { message: 'Invalid API Key' } }, { status: 401 });
  if (path === '/account') return Response.json({ id: 'acct_1', settings: { dashboard: { display_name: 'Compte d’essai' } } });
  if (path === '/checkout/sessions') return Response.json({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
  if (path === '/payment_intents') {
    const p = new URLSearchParams(String(init!.body));
    return Response.json({
      id: 'pi_auto',
      status: 'succeeded',
      amount: +p.get('amount')!,
      amount_received: +p.get('amount')!,
      customer: p.get('customer'),
      payment_method: p.get('payment_method'),
      metadata: { invoice: p.get('metadata[invoice]') },
    });
  }
  if (path === '/refunds') return Response.json({ id: 're_1' });
  return Response.json({ error: { message: 'inconnu' } }, { status: 404 });
};
beforeAll(async () => {
  b = await bench({ core: { net, vault: await openVault(btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))) } });
  await q(
    `insert into platform_users (id, email, first_name, last_name, role, password_hash) values ('ope_1', 'nadia.roy@editeur.exemple', 'Nadia', 'Roy', 'proprietaire', $1)`,
    [await hashPassword(PASSWORD)],
  );
  const token = (await b.anonymous.raw('POST', '/plateforme/session', { email: 'nadia.roy@editeur.exemple', password: PASSWORD })).headers
    .get('set-cookie')!
    .match(/adjugo_plateforme=([^;]+)/)![1]!;
  desk = client(b.api, token);
});
afterAll(() => b?.close());

it('calcule des périodes au quantième, fins de mois comprises', () => {
  expect(periodFrom('2027-01-15', '2027-01-15')).toEqual({ start: '2027-01-15', end: '2027-02-14' });
  expect(periodFrom('2027-01-31', '2027-01-31')).toEqual({ start: '2027-01-31', end: '2027-02-27' });
  expect(periodFrom('2027-01-31', '2027-02-28')).toEqual({ start: '2027-02-28', end: '2027-03-30' });
  expect(periodFrom('2027-01-31', '2027-03-31')).toEqual({ start: '2027-03-31', end: '2027-04-29' });
  expect(addMonths('2027-12-31', 2)).toBe('2028-02-29');
});
it('applique la TVA selon le pays et l’identification du client', () => {
  expect(vatFor('FR', 'FR', null, 20)).toEqual({ rate: 20, note: null });
  expect(vatFor('FR', 'FR', null, 0).note).toContain('293 B');
  expect(frenchVat('732829320')).toBe('FR44732829320');
  expect(vatFor('FR', 'DE', 'DE123456789', 20)).toMatchObject({ rate: 0, note: expect.stringContaining('Autoliquidation') });
  expect(vatFor('FR', 'DE', null, 20).rate).toBe(20);
  expect(vatFor('FR', 'CH', null, 20)).toMatchObject({ rate: 0, note: expect.stringContaining('259-1') });
});
it('reconnaît un SIREN bien formé', () => {
  expect(validSiren('732829320')).toBe(true);
  expect(validSiren('732829321')).toBe(false);
  expect(validSiren('73282932')).toBe(false);
});

it('ouvre une entreprise en essai, avec un administrateur invité', async () => {
  const r = await desk.post<any>('/plateforme/organisations', {
    name: 'Imprimerie Ferrand',
    sector: 'Imprimerie',
    trialDays: 30,
    admin: { email: 'Lea.Ferrand@ferrand.exemple', firstName: 'Léa', lastName: 'Ferrand' },
  });
  id = r.id;
  host = await b.core.at(id);
  expect(r.slug).toBe('imprimerie-ferrand');
  expect(r.sent).toBe(false);
  const token = r.link.split('/').at(-1),
    link = await b.anonymous.get<any>(`/session/liens/${token}`);
  expect(link).toMatchObject({ kind: 'invitation', tenant: 'Imprimerie Ferrand' });
  const set = await b.anonymous.raw('POST', `/session/liens/${token}`, { password: PASSWORD });
  boss = client(b.api, set.headers.get('set-cookie')!.match(/adjugo_session=([^;]+)/)![1]!);
  expect((await boss.get<any>('/abonnement')).subscription).toMatchObject({ status: 'essai', access: 'essai' });
  expect(await sub()).toMatchObject({ status: 'essai', unitAmountCents: 1500 });
});
it('ne commence pas l’abonnement sans commande, ni la commande sans coordonnées complètes', async () => {
  await advance(b.core, id, addDays(today(), 45));
  expect((await sub()).status).toBe('essai');
  expect(await bills()).toHaveLength(0);
  expect((await refusal(boss.post('/abonnement/activation', { accept: true }))).message).toContain('le SIREN');
  expect((await refusal(boss.patch('/abonnement/facturation', { registration: '732829321' }))).message).toContain('clé de contrôle');
  await boss.patch('/abonnement/facturation', {
    legalName: 'Imprimerie Ferrand SARL',
    registration: '732 829 320',
    addressLine1: '12 rue des Presses',
    postalCode: '69003',
    city: 'Lyon',
    email: 'compta@ferrand.exemple',
  });
  expect((await refusal(boss.patch('/abonnement/facturation', { paymentMethod: 'carte' }))).message).toContain('seul le virement');
  const r = await boss.post<any>('/abonnement/activation', { accept: true });
  expect(r).toEqual({ status: 'essai', startsOn: addDays(today(), 31) });
});
it('facture 300 € hors taxes à une entreprise de 20 licences, à la fin de l’essai', async () => {
  await seat(19);
  const start = addDays(today(), 31);
  await advance(b.core, id, start);
  expect(await sub()).toMatchObject({ status: 'active', periodStart: start, periodEnd: addDays(addMonths(start, 1), -1), paidSeats: 20 });
  // L'émetteur n'a pas encore saisi son identité : la facture attend, elle ne part pas incomplète.
  let [f] = await bills();
  expect(f).toMatchObject({ status: 'brouillon', number: null, netCents: 30000 });
  expect((await desk.get<any>('/plateforme/synthese')).issuerMissing).toContain('la raison sociale');
  await desk.patch('/plateforme/reglages/emetteur', {
    legalName: 'Éditeur Témoin SAS',
    registration: '552100554',
    addressLine1: '1 place du Marché',
    postalCode: '75002',
    city: 'Paris',
    iban: 'FR76 3000 6000 0112 3456 7890 189',
  });
  await advance(b.core, id, start);
  [f] = await bills();
  expect(f).toMatchObject({
    status: 'emise',
    number: `F${start.slice(0, 4)}-00001`,
    netCents: 30000,
    vatCents: 6000,
    totalCents: 36000,
    dueOn: addDays(start, 30),
    buyer: expect.objectContaining({ registration: '732829320' }),
  });
  await advance(b.core, id, start);
  expect(await bills()).toHaveLength(1);
});
it('ne laisse ni modifier ni supprimer une facture émise', async () => {
  const [f] = await bills();
  await expect(q(`update invoices set net_cents = 1 where id = $1`, [f.id])).rejects.toThrow(/avoir/);
  await expect(q(`delete from invoices where id = $1`, [f.id])).rejects.toThrow(/avoir/);
});
it('produit une facture PDF lisible, avec ses mentions', async () => {
  const [f] = await bills(),
    { bytes } = await boss.bytes(`/abonnement/factures/${f.id}/pdf`),
    { readDocument } = await import('../../src/engine/documents/parse.ts').then((m: any) => ({ readDocument: m.parseDocument ?? m.readDocument }));
  expect(new TextDecoder('latin1').decode(bytes.slice(0, 8))).toBe('%PDF-1.7');
  const text = JSON.stringify(await readDocument('facture.pdf', bytes));
  for (const x of [
    f.number,
    'Éditeur Témoin SAS',
    '732829320',
    '300,00',
    '360,00',
    'indemnité forfaitaire de 40',
    'Prestation de services',
    'FR76 3000',
  ])
    expect(text.replace(/[\u00a0\u202f]/g, ' '), x).toContain(x);
});
it('joint au PDF les données Factur-X de la facture, relues par une autre bibliothèque', async () => {
  const [f] = await bills(),
    { bytes } = await boss.bytes(`/abonnement/factures/${f.id}/pdf`),
    { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'),
    doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise,
    [key, one] = [...(await doc.getAttachments())!][0]!,
    got = (await doc.getAttachmentContent(key)) as any,
    xml = new TextDecoder().decode(got.content ?? got);
  expect(one.filename).toBe('factur-x.xml');
  for (const x of [
    `<ram:ID>${f.number}</ram:ID>`,
    '<ram:TypeCode>380</ram:TypeCode>',
    'urn:cen.eu:en16931:2017',
    '<ram:BilledQuantity unitCode="C62">20</ram:BilledQuantity>',
    '<ram:LineTotalAmount>300.00</ram:LineTotalAmount>',
    '<ram:TaxTotalAmount currencyID="EUR">60.00</ram:TaxTotalAmount>',
    '<ram:GrandTotalAmount>360.00</ram:GrandTotalAmount>',
    '<ram:SubjectCode>PMD</ram:SubjectCode>',
  ])
    expect(xml, x).toContain(x);
  const meta = (await doc.getMetadata()).metadata,
    raw = new TextDecoder('latin1').decode(bytes);
  expect(meta!.get('pdfaid:part')).toBe('3');
  expect(raw).toContain('/GTS_PDFA1');
  expect(raw).toContain('/AFRelationship /Alternative');
});
it('facture au prorata une licence ajoutée en cours de mois, et réutilise sans frais une place libérée', async () => {
  // La base date les licences du jour réel : la période est ramenée autour d'aujourd'hui.
  await q(`update subscriptions set started_on = $2, period_start = $2, period_end = $3 where tenant_id = $1`, [
    id,
    addDays(today(), -10),
    addDays(addMonths(addDays(today(), -10), 1), -1),
  ]);
  const s = await sub(),
    length = Math.round((Date.parse(s.periodEnd) - Date.parse(s.periodStart)) / 864e5) + 1,
    left = length - 10;
  const quote = await boss.get<any>('/abonnement/estimation?licences=2');
  expect(quote.add).toEqual({ days: left, periodDays: length, netCents: 2 * Math.round((1500 * left) / length) });
  await seat(2);
  expect((await sub()).paidSeats).toBe(22);
  const [one] = await host.db.q<any>(`select id from users where last_name = 'N0' limit 1`);
  await host.db.update('users', one.id, { active: false });
  await seat(1);
  const events = await q(`select delta, seats_after, billable_days from seat_events where tenant_id = $1 order by at desc limit 2`, [id]);
  expect(events).toEqual([
    { delta: 1, seatsAfter: 22, billableDays: 0 },
    { delta: -1, seatsAfter: 21, billableDays: 0 },
  ]);
  await advance(b.core, id, addDays(s.periodEnd, 1));
  const f = (await bills()).at(-1),
    lines = await q(`select * from invoice_lines where invoice_id = $1 order by position`, [f.id]);
  expect(lines.map((l) => [l.quantity, l.unitCents, l.netCents])).toEqual([
    [22, 1500, 33000],
    [2, Math.round((1500 * left) / length), 2 * Math.round((1500 * left) / length)],
  ]);
  expect(f.number.endsWith('00002')).toBe(true);
});
it('facture chaque licence d’une création groupée', async () => {
  const before = await sub(),
    left = Math.round((Date.parse(before.periodEnd) - Date.parse(today())) / 864e5) + 1;
  await host.db.q(
    `insert into users (id, email, first_name, last_name) select 'grp_' || n, 'groupe' || n || '@ferrand.exemple', 'Groupe', 'G' || n from generate_series(1, 3) n`,
  );
  const events = await q(`select billable_days from seat_events where tenant_id = $1 and user_id like 'grp_%' order by user_id`, [id]),
    used = (await q(`select count(*)::int as n from users where tenant_id = $1 and active and licensed`, [id]))[0].n;
  // Les places déjà payées et libres servent d'abord ; chaque licence au-delà porte son propre prorata.
  expect(events.filter((e) => e.billableDays === left)).toHaveLength(used - before.paidSeats);
  expect((await sub()).paidSeats).toBe(used);
  await host.db.q(`delete from users where id like 'grp_%'`);
  await q(`delete from seat_events where user_id like 'grp_%'`);
  await q(`update subscriptions set paid_seats = $2 where tenant_id = $1`, [id, before.paidSeats]);
});
it('tient le plafond de licences dans la base elle-même', async () => {
  await boss.patch('/abonnement/plafond', { seatLimit: 22 });
  const roleIds = [(await boss.get<any[]>('/admin/roles')).find((r) => r.key === 'contributeur').id];
  expect(
    await refusal(boss.post('/admin/utilisateurs', { email: 'trop@ferrand.exemple', firstName: 'De', lastName: 'Trop', roleIds })),
  ).toMatchObject({ status: 402, code: 'quota' });
  await boss.post('/admin/utilisateurs', { email: 'sans@ferrand.exemple', firstName: 'Sans', lastName: 'Licence', roleIds, licensed: false });
  expect((await refusal(boss.patch('/abonnement/plafond', { seatLimit: 3 }))).message).toContain('22');
  await boss.patch('/abonnement/plafond', { seatLimit: null });
});
it('relance, suspend, puis rouvre l’accès au règlement', async () => {
  const [f] = await bills(),
    due = f.dueOn,
    notes = async (n: number) => (await advance(b.core, id, addDays(due, n))).join(' ');
  // Une seule facture en jeu : la seconde est réglée.
  const second = (await bills()).at(-1);
  await desk.post(`/plateforme/factures/${second.id}/reglements`, { amountCents: Number(second.totalCents), method: 'virement' });
  await q(`update subscriptions set period_end = $2 where tenant_id = $1`, [id, addDays(due, 60)]);
  expect(await notes(4)).toContain('Relance 1');
  expect(await notes(4)).toBe('');
  expect((await sub()).status).toBe('impayee');
  expect(await notes(21)).toContain('Relance 3');
  expect(await notes(31)).toContain('Accès suspendu');
  expect(await refusal(boss.post('/clients', { name: 'Refusé' }))).toMatchObject({ status: 402 });
  expect((await boss.get<any>('/abonnement')).subscription).toMatchObject({ status: 'suspendue', access: 'suspendue' });
  const mails = await host.db.q<any>(`select recipient, subject from outbox where kind = 'facturation'`);
  expect(new Set(mails.filter((m) => !/essai/.test(m.subject)).map((m) => m.recipient))).toEqual(new Set(['compta@ferrand.exemple']));
  expect(mails.some((m) => /lecture seule/.test(m.subject))).toBe(true);
  expect((await refusal(desk.post(`/plateforme/factures/${f.id}/reglements`, { amountCents: 99999999, method: 'virement' }))).message).toContain(
    'dépasse',
  );
  await desk.post(`/plateforme/factures/${f.id}/reglements`, { amountCents: 10000, method: 'virement', reference: 'VIR 1' });
  expect((await bills())[0]).toMatchObject({ status: 'emise', paidCents: 10000 });
  await desk.post(`/plateforme/factures/${f.id}/reglements`, { amountCents: 26000, method: 'cheque' });
  expect((await bills())[0]).toMatchObject({ status: 'payee', paidCents: 36000 });
  await advance(b.core, id, addDays(due, 31));
  b.core.forget(id);
  expect((await sub()).status).toBe('active');
  expect((await boss.post<any>('/clients', { name: 'Accepté' })).id).toBeTruthy();
});
it('corrige une facture par un avoir, sans dépasser son montant', async () => {
  const f = (await bills())[1];
  const a = await desk.post<any>(`/plateforme/factures/${f.id}/avoir`, { reason: 'Geste commercial', netCents: 3000 });
  expect(a.number).toMatch(/^A\d{4}-00001$/);
  expect(await q(`select net_cents, vat_cents, total_cents, status from invoices where id = $1`, [a.id])).toEqual([
    { netCents: -3000, vatCents: -600, totalCents: -3600, status: 'payee' },
  ]);
  expect((await refusal(desk.post(`/plateforme/factures/${f.id}/avoir`, { reason: 'Trop', netCents: Number(f.netCents) }))).status).toBe(400);
  await desk.post(`/plateforme/factures/${f.id}/avoir`, { reason: 'Reprise totale' });
  expect((await refusal(desk.post(`/plateforme/factures/${f.id}/avoir`, { reason: 'Encore une' }))).message).toContain('totalité');
});
it('encaisse en ligne : clé vérifiée, page de paiement, événement signé et compté une seule fois', async () => {
  expect((await refusal(desk.put('/plateforme/paiement/stripe', { secret: 'sk_test_mauvaise', webhook: 'whsec_abc' }))).message).toContain(
    'refuse la clé',
  );
  expect(await desk.put<any>('/plateforme/paiement/stripe', { secret: 'sk_test_bonne', webhook: 'whsec_abc' })).toEqual({
    account: 'Compte d’essai',
    live: false,
  });
  const stored = JSON.stringify(await q(`select value from platform_settings where key = 'paiement'`));
  expect(stored).not.toContain('sk_test_bonne');
  expect(JSON.stringify(await desk.get('/plateforme/reglages'))).not.toMatch(/sk_test|whsec|v1:/);
  await desk.post(`/plateforme/organisations/${id}/factures`, { lines: [{ label: 'Accompagnement au démarrage', quantity: 1, unitCents: 50000 }] });
  await desk.post(`/plateforme/factures/${(await bills()).at(-1).id}/emission`);
  const f = (await bills()).at(-1),
    due = Number(f.totalCents) - Number(f.paidCents);
  expect(f.status).toBe('emise');
  expect((await boss.post<any>(`/abonnement/factures/${f.id}/paiement`)).url).toContain('checkout.stripe.com');
  expect(new URLSearchParams(calls.at(-1)!.body).get('line_items[0][price_data][unit_amount]')).toBe(String(due));
  expect(due, 'l’avoir sur une facture déjà réglée vient en déduction').toBeLessThan(60000);
  const event = JSON.stringify({
      id: 'evt_1',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_1',
          status: 'succeeded',
          amount: due,
          amount_received: due,
          customer: 'cus_1',
          payment_method: 'pm_1',
          metadata: { invoice: f.id },
        },
      },
    }),
    t = Math.floor(Date.now() / 1000),
    post = (sig: string) => b.api.request('/api/paiement/stripe', { method: 'POST', body: event, headers: { 'stripe-signature': sig } });
  expect((await post(`t=${t},v1=${await hmac('whsec_autre', `${t}.${event}`)}`)).status).toBe(400);
  expect((await post(`t=${t - 4000},v1=${await hmac('whsec_abc', `${t - 4000}.${event}`)}`)).status).toBe(400);
  const good = `t=${t},v1=${await hmac('whsec_abc', `${t}.${event}`)}`;
  expect(await (await post(good)).json()).toMatchObject({ resultat: 'Règlement reçu' });
  expect(await (await post(good)).json()).toMatchObject({ resultat: 'Déjà traité' });
  expect((await bills()).find((x) => x.id === f.id)).toMatchObject({ status: 'payee', paidCents: 60000 });
  expect(await q(`select count(*)::int as n from payments where invoice_id = $1 and provider = 'stripe'`, [f.id])).toEqual([{ n: 1 }]);
});
it('prélève ensuite avec le moyen de paiement enregistré', async () => {
  await boss.patch('/abonnement/facturation', { paymentMethod: 'carte' });
  await desk.post(`/plateforme/organisations/${id}/factures`, { lines: [{ label: 'Formation', quantity: 2, unitCents: 10000 }] });
  await desk.post(`/plateforme/factures/${(await bills()).at(-1).id}/emission`);
  await b.idle();
  const f = (await bills()).at(-1);
  expect(f).toMatchObject({ status: 'payee', totalCents: 24000, paidCents: 24000 });
  const sent = new URLSearchParams(calls.at(-1)!.body);
  expect([sent.get('customer'), sent.get('payment_method'), sent.get('off_session')]).toEqual(['cus_1', 'pm_1', 'true']);
});
it('résilie à l’échéance, garde les factures et supprime les données au terme du délai', async () => {
  const end = (await sub()).periodEnd;
  expect(await boss.post<any>('/abonnement/resiliation', { reason: 'Changement d’outil' })).toEqual({ endsOn: end });
  await boss.del('/abonnement/resiliation');
  await boss.post('/abonnement/resiliation', {});
  await runBilling(b.core, { day: end });
  expect((await sub()).status).toBe('active');
  await runBilling(b.core, { day: addDays(end, 1) });
  expect(await sub()).toMatchObject({ status: 'resiliee', endedOn: end });
  expect((await backupOf(b, boss)).length).toBeGreaterThan(500);
  const count = (await bills()).length;
  await runBilling(b.core, { day: addDays(end, 90) });
  expect((await q(`select purged_at from tenants where id = $1`, [id]))[0].purgedAt).toBeNull();
  await runBilling(b.core, { day: addDays(end, 91) });
  expect((await b.root.one<any>(`select count(*)::int as n from users where tenant_id = $1`, [id]))!.n).toBe(0);
  expect(await bills()).toHaveLength(count);
  expect((await refusal(desk.post(`/plateforme/organisations/${id}/statut`, { status: 'active', reason: 'Retour' }))).message).toContain(
    'supprimées',
  );
});
it('borne chaque profil de l’exploitation à ses droits', async () => {
  const made = await desk.post<any>('/plateforme/equipe', {
      email: 'sam.petit@editeur.exemple',
      firstName: 'Sam',
      lastName: 'Petit',
      role: 'support',
    }),
    r = await b.anonymous.raw('POST', '/plateforme/session', { email: 'sam.petit@editeur.exemple', password: made.password }),
    sam = client(b.api, r.headers.get('set-cookie')!.match(/adjugo_plateforme=([^;]+)/)![1]!);
  expect((await refusal(sam.get('/plateforme/organisations'))).code).toBe('mot_de_passe_a_changer');
  await sam.post('/plateforme/moi/mot-de-passe', { current: made.password, next: 'Barque-verte-du-canal-9' });
  expect((await sam.get<any[]>('/plateforme/organisations')).length).toBeGreaterThan(1);
  for (const p of ['/plateforme/factures', '/plateforme/equipe', '/plateforme/journal']) expect((await refusal(sam.get(p))).status, p).toBe(403);
  expect(
    (await refusal(sam.post('/plateforme/organisations', { name: 'Non', admin: { email: 'a@b.fr', firstName: 'A', lastName: 'B' } }))).status,
  ).toBe(403);
  expect((await refusal(desk.patch('/plateforme/equipe/ope_1', { role: 'support' }))).message).toContain('propriétaire');
  const crossed = await b.as('Noël');
  expect((await refusal(crossed.get('/plateforme/organisations'))).status).toBe(401);
});
it('arme le second facteur d’un exploitant avec son mot de passe, et ne le désarme pas depuis une session ouverte', async () => {
  const made = await desk.post<any>('/plateforme/equipe', {
      email: 'ines.robin@editeur.exemple',
      firstName: 'Inès',
      lastName: 'Robin',
      role: 'exploitation',
    }),
    PASS = 'Passerelle-du-moulin-12',
    enter = async (password: string, code?: string) => {
      const r = await b.anonymous.raw('POST', '/plateforme/session', { email: 'ines.robin@editeur.exemple', password, ...(code ? { code } : {}) });
      return {
        status: r.status,
        body: (await r.json()) as any,
        c: client(b.api, r.headers.get('set-cookie')?.match(/adjugo_plateforme=([^;]+)/)?.[1] ?? ''),
      };
    },
    step = () => Math.floor(Date.now() / 30_000);
  const { c } = await enter(made.password),
    at = '/plateforme/moi/double-authentification';
  await c.post('/plateforme/moi/mot-de-passe', { current: made.password, next: PASS });
  expect((await refusal(c.post(at, { password: 'faux' }))).message).toContain('incorrect');
  const { secret } = await c.post<any>(at, { password: PASS }),
    { codes } = await c.post<any>(`${at}/confirmation`, { code: await totpAt(secret, step()) });
  expect(codes).toHaveLength(10);
  expect((await enter(PASS)).body).toEqual({ secondFactor: true });
  expect((await enter(PASS, codes[0])).status).toBe(200);
  expect((await enter(PASS, codes[0])).status).toBe(401);
  // Une session détournée ne suffit ni à remplacer la clé, ni à la retirer.
  expect((await refusal(c.post(at, { password: PASS }))).status).toBe(409);
  expect((await refusal(c.del(at, { password: PASS, code: '000000' }))).message).toContain('Code refusé');
  expect((await enter(PASS)).body).toEqual({ secondFactor: true });
  await c.del(at, { password: PASS, code: codes[1] });
  expect((await enter(PASS)).status).toBe(200);
  // Un compte verrouillé répond comme une adresse inconnue ; le propriétaire peut rendre l'accès, et tout se lit au journal.
  for (let i = 0; i < 5; i++) await enter('faux');
  const shut = await enter(PASS),
    none = await (await b.anonymous.raw('POST', '/plateforme/session', { email: 'personne@editeur.exemple', password: 'x' })).json();
  expect(shut.status).toBe(401);
  expect(shut.body.message).toBe((none as any).message);
  const again = await desk.post<any>(`/plateforme/equipe/${made.id}/mot-de-passe`);
  expect((await enter(again.password)).status).toBe(200);
  expect((await desk.get<any[]>('/plateforme/journal')).map((l) => l.summary)).toEqual(
    expect.arrayContaining([
      'Double authentification activée',
      'Double authentification retirée',
      expect.stringContaining('Accès de ines.robin@editeur.exemple réinitialisé'),
    ]),
  );
});
