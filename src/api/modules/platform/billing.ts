/** Facturation des licences : périodes, proratas, factures, avoirs, règlements, relances, suspension, reprise et fin d'abonnement. Montants en centimes, tout en portée d'exploitation. */
import { addDays, addMonths, dayOf, diffDays, formatDay, maxDay, monthsBetween, today, type Day } from '@shared/dates.ts';
import { cents, listFr, plural } from '@shared/format.ts';
import type { BillingRules, Issuer, PaymentMethod } from '@shared/saas.ts';
import type { Core } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { conflict, invalid, notFound } from '../../kernel/errors.ts';
import { recordError } from '../../kernel/incidents.ts';
import { platformJournal, SYSTEM } from '../../kernel/journal.ts';
import { postMail, type Letter } from '../../kernel/mail.ts';
import { notify } from '../../kernel/notify.ts';
import { emptyTenant } from '../../kernel/tables.ts';
import { chargeInvoice } from './payments.ts';

export const setting = async <T>(db: Db, key: string): Promise<T> => (await db.one<{ value: T }>(`select value from platform_settings where key = $1`, [key]))!.value;
export const UNPAID = 'Facture impayée';
/** Numéro de TVA intracommunautaire d'une entreprise française, déduit de son SIREN. */
export const frenchVat = (siren: string): string => { const n = siren.replace(/\D/g, '').slice(0, 9); return n.length === 9 ? `FR${String((12 + 3 * (Number(n) % 97)) % 97).padStart(2, '0')}${n}` : ''; };
/** Union européenne : au sein de l'Union, un client professionnel identifié à la TVA la règle lui-même dans son pays. */
const EU = new Set('AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '));
export function vatFor(seller: string, buyer: string, vatNumber: string | null, rate: number): { rate: number; note: string | null } {
  if (buyer === seller) return { rate, note: rate ? null : 'TVA non applicable, article 293 B du Code général des impôts.' };
  if (!EU.has(buyer)) return { rate: 0, note: 'TVA non applicable, article 259-1 du Code général des impôts.' };
  return vatNumber ? { rate: 0, note: 'Autoliquidation de la TVA par le preneur, article 283-2 du Code général des impôts.' } : { rate, note: null };
}

/* ---------- Périodes ---------- */
/** Période mensuelle qui commence un jour donné, calée sur le quantième du premier jour payé. */
export function periodFrom(anchor: Day, start: Day): { start: Day; end: Day } { return { start, end: addDays(addMonths(anchor, monthsBetween(anchor, start) + 1), -1) }; }
const seatsOf = async (db: Db, tenant: string): Promise<number> => (await db.one<{ n: number }>(`select count(*)::int as n from users where tenant_id = $1 and active and licensed`, [tenant]))!.n;

export interface Line { label: string; detail?: string | null; quantity: number; unitCents: number }
/** Places ajoutées en cours de période et pas encore facturées, regroupées par jour. */
async function prorataLines(db: Db, tenant: string): Promise<{ lines: Line[]; ids: string[] }> {
  const rows = await db.q<any>(`select on_day, billable_days, period_days, unit_amount_cents, count(*)::int as n, array_agg(id) as ids from seat_events where tenant_id = $1 and billable_days > 0 and invoiced_id is null group by 1, 2, 3, 4 order by 1`, [tenant]);
  return { ids: rows.flatMap((r) => r.ids), lines: rows.map((r) => ({ label: `Licences ajoutées le ${formatDay(r.onDay, 'plein')}`, detail: `Prorata de ${plural(r.billableDays, 'jour')} sur ${r.periodDays}`, quantity: r.n, unitCents: Math.round((r.unitAmountCents * r.billableDays) / r.periodDays) })) };
}
const licenceLine = (seats: number, unit: number, p: { start: Day; end: Day }): Line => ({ label: 'Licences Adjugo', detail: `Du ${formatDay(p.start, 'plein')} au ${formatDay(p.end, 'plein')}`, quantity: seats, unitCents: unit });

/* ---------- Factures ---------- */
export async function draftInvoice(db: Db, o: { tenant: string; lines: Line[]; period?: { start: Day; end: Day }; kind?: 'facture' | 'avoir'; corrects?: string; reason?: string }): Promise<string | null> {
  const lines = o.lines.filter((l) => l.quantity > 0 && l.unitCents !== 0), net = lines.reduce((a, l) => a + Math.round(l.quantity * l.unitCents), 0);
  if (!lines.length) return null;
  const id = newId('fac'), rules = await setting<BillingRules>(db, 'facturation'), issuer = await setting<Issuer>(db, 'emetteur'), buyer = (await db.one<any>(`select country, vat_number from billing_profiles where tenant_id = $1`, [o.tenant]))!, vat = vatFor(issuer.country || 'FR', buyer.country, buyer.vatNumber, rules.vatRate), vatCents = Math.round((net * vat.rate) / 100);
  await db.insert('invoices', { id, tenantId: o.tenant, kind: o.kind ?? 'facture', correctsId: o.corrects ?? null, reason: o.reason ?? null, periodStart: o.period?.start ?? null, periodEnd: o.period?.end ?? null, netCents: net, vatRate: vat.rate, vatCents, totalCents: net + vatCents, vatNote: vat.note });
  await db.insert('invoice_lines', lines.map((l, position) => ({ id: newId('fln'), invoiceId: id, tenantId: o.tenant, position, label: l.label, detail: l.detail ?? null, quantity: l.quantity, unitCents: l.unitCents, netCents: Math.round(l.quantity * l.unitCents) })));
  return id;
}
/** Mentions sans lesquelles une facture ne peut pas partir. */
export const missingIssuer = (s: Issuer): string[] => ([['legalName', 'la raison sociale'], ['registration', 'le SIREN'], ['addressLine1', 'l’adresse'], ['postalCode', 'le code postal'], ['city', 'la ville']] as const).filter(([k]) => !s[k]?.trim()).map(([, l]) => l);
export const missingBuyer = (b: any): string[] => ([['legalName', 'la raison sociale'], ...(b.country === 'FR' ? [['registration', 'le SIREN']] : []), ['addressLine1', 'l’adresse'], ['postalCode', 'le code postal'], ['city', 'la ville']] as [string, string][]).filter(([k]) => !b[k]?.trim()).map(([, l]) => l);
/** Émet une facture : numéro suivant de la suite, mentions figées, échéance. Elle ne se modifie plus ensuite. */
export async function issueInvoice(db: Db, id: string, day: Day = today()): Promise<{ number: string }> {
  const inv = await db.one<any>(`select * from invoices where id = $1 for update`, [id]);
  if (!inv) throw notFound('Facture');
  if (inv.number) throw conflict('Cette facture est déjà émise.');
  const issuer = await setting<Issuer>(db, 'emetteur'), rules = await setting<BillingRules>(db, 'facturation'), buyer = await db.one<any>(`select b.*, t.name from billing_profiles b join tenants t on t.id = b.tenant_id where b.tenant_id = $1`, [inv.tenantId]), a = missingIssuer(issuer), b = missingBuyer(buyer);
  if (a.length) throw conflict(`Facture non émise : l’identité de l’émetteur est incomplète. Il manque ${listFr(a)}.`);
  if (b.length) throw conflict(`Facture non émise : l’identité de facturation du client est incomplète. Il manque ${listFr(b)}.`);
  // Une suite sans trou : le numéro n'est attribué qu'à l'émission, une facture à la fois.
  await db.q(`select pg_advisory_xact_lock(712028)`);
  const series = `${inv.kind === 'avoir' ? 'A' : rules.numberPrefix || 'F'}${day.slice(0, 4)}-`, last = (await db.one<{ n: number | null }>(`select max(substring(number from '[0-9]+$')::int) as n from invoices where number like $1`, [`${series}%`]))!.n ?? 0, number = `${series}${String(last + 1).padStart(5, '0')}`;
  const { tenantId: _t, provider: _p, providerCustomer: _c, providerMethod: _m, updatedAt: _u, ...who } = buyer;
  await db.update('invoices', id, { number, status: inv.kind === 'avoir' || Number(inv.totalCents) === 0 ? 'payee' : 'emise', issuedOn: day, dueOn: inv.kind === 'avoir' ? day : addDays(day, rules.paymentDays), seller: { ...issuer, vatNumber: issuer.vatNumber?.trim() || (Number(inv.vatRate) > 0 && issuer.country === 'FR' ? frenchVat(issuer.registration) : ''), lateRate: rules.lateRate, paymentDays: rules.paymentDays }, buyer: who });
  return { number };
}
export const balance = (i: any): number => Number(i.totalCents) - Number(i.paidCents) - Number(i.creditedCents);
/** Après un règlement ou un avoir : la facture se solde d'elle-même quand il ne reste rien à payer. */
async function settle(db: Db, id: string): Promise<void> {
  const i = (await db.one<any>(`select * from invoices where id = $1`, [id]))!;
  if (balance(i) <= 0 && i.status === 'emise') await db.update('invoices', id, { status: Number(i.paidCents) > 0 ? 'payee' : 'annulee', paidAt: new Date().toISOString() });
  else if (balance(i) > 0 && i.status === 'payee') await db.update('invoices', id, { status: 'emise', paidAt: null });
}
export interface Receipt { invoiceId: string; amountCents: number; method: PaymentMethod; reference?: string | null; receivedOn?: Day; note?: string | null; provider?: string; providerRef?: string; status?: 'recu' | 'en_cours' | 'refuse' | 'rembourse'; by?: string | null }
export async function recordPayment(db: Db, r: Receipt): Promise<{ id: string; settled: boolean }> {
  const inv = await db.one<any>(`select * from invoices where id = $1 for update`, [r.invoiceId]), status = r.status ?? 'recu';
  if (!inv?.number || inv.kind !== 'facture') throw notFound('Facture émise');
  // Un prestataire annonce parfois deux fois le même règlement : la référence le reconnaît.
  const known = r.providerRef ? await db.one<any>(`select id, status, amount_cents from payments where provider = $1 and provider_ref = $2`, [r.provider, r.providerRef]) : undefined;
  if (known?.status === status) return { id: known.id, settled: balance(inv) <= 0 };
  if (!r.provider && r.amountCents > balance(inv)) throw invalid(`Le règlement dépasse le reste dû, ${cents(balance(inv))}.`);
  const id = known?.id ?? newId('reg');
  if (known) await db.update('payments', id, { status, note: r.note ?? null }); else await db.insert('payments', { id, tenantId: inv.tenantId, invoiceId: inv.id, receivedOn: r.receivedOn ?? today(), amountCents: r.amountCents, method: r.method, reference: r.reference ?? null, provider: r.provider ?? null, providerRef: r.providerRef ?? null, status, note: r.note ?? null, createdBy: r.by ?? null });
  await db.q(`update invoices set paid_cents = (select coalesce(sum(case status when 'recu' then amount_cents else 0 end), 0) from payments where invoice_id = $1) where id = $1`, [inv.id]);
  await settle(db, inv.id);
  const after = (await db.one<any>(`select * from invoices where id = $1`, [inv.id]))!;
  return { id, settled: balance(after) <= 0 };
}
/** Avoir total ou partiel, émis aussitôt. C'est la seule façon de corriger une facture émise. */
export async function creditInvoice(db: Db, id: string, reason: string, netCents?: number): Promise<{ id: string; number: string }> {
  const inv = await db.one<any>(`select * from invoices where id = $1 for update`, [id]);
  if (!inv?.number || inv.kind !== 'facture') throw notFound('Facture émise');
  const done = (await db.one<{ n: number }>(`select coalesce(sum(-net_cents), 0)::float8 as n from invoices where corrects_id = $1 and number is not null`, [id]))!.n, left = Number(inv.netCents) - done, amount = netCents ?? left;
  if (left <= 0) throw conflict('Cette facture a déjà été reprise en totalité.');
  if (amount <= 0 || amount > left) throw invalid(`L’avoir doit être compris entre 0,01 € et ${cents(left)} hors taxes.`);
  const credit = newId('fac'), vatCents = Math.round((amount * inv.vatRate) / 100);
  await db.insert('invoices', { id: credit, tenantId: inv.tenantId, kind: 'avoir', correctsId: id, reason, periodStart: inv.periodStart, periodEnd: inv.periodEnd, netCents: -amount, vatRate: inv.vatRate, vatCents: -vatCents, totalCents: -(amount + vatCents), vatNote: inv.vatNote });
  await db.insert('invoice_lines', { id: newId('fln'), invoiceId: credit, tenantId: inv.tenantId, position: 0, label: `Reprise sur la facture ${inv.number}`, detail: reason, quantity: 1, unitCents: -amount, netCents: -amount });
  const { number } = await issueInvoice(db, credit);
  await db.q(`update invoices set credited_cents = credited_cents + $2 where id = $1`, [id, amount + vatCents]);
  await settle(db, id);
  return { id: credit, number };
}

/* ---------- Vie de l'abonnement ---------- */
interface Outcome { notes: string[]; letters: Omit<Letter, 'to'>[]; charge: string[]; status?: string }
/** Fait avancer l'abonnement d'une entreprise jusqu'au jour donné. Rejouée le même jour, l'opération ne change plus rien. */
export async function advance(core: Core, tenant: string, day: Day = today()): Promise<string[]> {
  const db = core.platform, link = `${core.origin}/#/abonnement`, out: Outcome = { notes: [], letters: [], charge: [] };
  await db.tx(async (t) => {
    const sub = await t.one<any>(`select * from subscriptions where tenant_id = $1 for update`, [tenant]), org = await t.one<any>(`select * from tenants where id = $1`, [tenant]), rules = await setting<BillingRules>(t, 'facturation');
    if (!sub || !org || sub.status === 'resiliee') return;
    const set = async (values: Record<string, unknown>) => { Object.assign(sub, values); await t.update('subscriptions', sub.id, { ...values, updatedAt: new Date().toISOString() }); };
    const state = async (status: string, reason: string | null = null, more: Record<string, unknown> = {}) => { if (org.status === status && org.statusReason === reason) return; Object.assign(org, { status, statusReason: reason }); await t.update('tenants', tenant, { status, statusReason: reason, statusSince: new Date().toISOString(), ...more }); };
    const invoice = async (lines: Line[], period?: { start: Day; end: Day }, events: string[] = []) => { const id = await draftInvoice(t, { tenant, lines, period }); if (!id) return; if (events.length) await t.q(`update seat_events set invoiced_id = $1 where id = any($2::text[])`, [id, events]); };

    // Fin de l'essai : l'abonnement commence si l'entreprise l'a commandé. Sinon l'accès passe en lecture, sans facture.
    if (sub.status === 'essai' && sub.activatedAt && (!org.trialEndsOn || org.trialEndsOn < day)) {
      const start = org.trialEndsOn ? maxDay(addDays(org.trialEndsOn, 1), dayOf(sub.activatedAt)) : dayOf(sub.activatedAt), period = periodFrom(start, start), seats = await seatsOf(t, tenant);
      await set({ status: 'active', startedOn: start, periodStart: period.start, periodEnd: period.end, paidSeats: seats });
      await state('active');
      await invoice([licenceLine(seats, sub.unitAmountCents, period)], period);
      out.notes.push(`Abonnement ouvert le ${formatDay(start)} pour ${plural(seats, 'licence')}`);
    }
    // Échéances passées : une par une, même après un arrêt prolongé du service. Rien n'est facturé pendant une suspension.
    while (['active', 'impayee'].includes(sub.status) && sub.periodEnd < day) {
      const added = await prorataLines(t, tenant);
      if (sub.cancelAtPeriodEnd) {
        await invoice(added.lines, undefined, added.ids);
        await set({ status: 'resiliee', endedOn: sub.periodEnd });
        await state('resiliee', sub.cancelReason ?? 'Résiliation demandée par l’entreprise', { purgeOn: addDays(sub.periodEnd, rules.retentionDays) });
        out.notes.push(`Abonnement terminé le ${formatDay(sub.endedOn)}`);
        out.letters.push({ kind: 'facturation', subject: 'Votre abonnement Adjugo est terminé', body: `Bonjour,\n\nL’abonnement de ${org.name} a pris fin le ${formatDay(sub.endedOn, 'plein')}.\n\nVos administrateurs gardent un accès pour télécharger les données jusqu’au ${formatDay(addDays(sub.periodEnd, rules.retentionDays), 'plein')}. Elles seront supprimées ensuite.`, link });
        break;
      }
      const period = periodFrom(sub.startedOn, addDays(sub.periodEnd, 1)), seats = await seatsOf(t, tenant);
      await invoice([licenceLine(seats, sub.unitAmountCents, period), ...added.lines], period, added.ids);
      await set({ periodStart: period.start, periodEnd: period.end, paidSeats: seats });
      out.notes.push(`Période du ${formatDay(period.start)} au ${formatDay(period.end)} facturée pour ${plural(seats, 'licence')}`);
    }
    // Émission. Une facture dont une mention manque attend, et la console le signale.
    const issuer = await setting<Issuer>(t, 'emetteur'), buyer = (await t.one<any>(`select * from billing_profiles where tenant_id = $1`, [tenant]))!;
    if (!missingIssuer(issuer).length && !missingBuyer(buyer).length) for (const { id } of await t.q<{ id: string }>(`select id from invoices where tenant_id = $1 and status = 'brouillon' order by created_at, id`, [tenant])) {
      const { number } = await issueInvoice(t, id, day), i = (await t.one<any>(`select total_cents, due_on, net_cents from invoices where id = $1`, [id]))!;
      out.notes.push(`Facture ${number} émise : ${cents(i.netCents)} hors taxes`);
      out.letters.push({ kind: 'facturation', subject: `Facture ${number}`, body: `Bonjour,\n\nLa facture ${number} de ${org.name} est disponible : ${cents(i.totalCents)} toutes taxes comprises, à régler avant le ${formatDay(i.dueOn, 'plein')}.`, link });
      if (buyer.paymentMethod !== 'virement' && buyer.providerMethod) out.charge.push(id);
    }
    // Retards : trois relances, puis suspension. Tout règlement complet rouvre l'accès.
    const late = await t.q<any>(`select * from invoices where tenant_id = $1 and status = 'emise' and kind = 'facture' and due_on < $2 order by due_on`, [tenant, day]);
    for (const i of late) {
      const days = diffDays(i.dueOn, day), level = rules.reminderDays.filter((d) => days >= d).length;
      if (level <= i.reminderLevel) continue;
      await t.update('invoices', i.id, { reminderLevel: level, lastReminderOn: day });
      out.notes.push(`Relance ${level} pour la facture ${i.number}`);
      out.letters.push({ kind: 'facturation', subject: `Facture ${i.number} en attente de règlement`, body: `Bonjour,\n\nLa facture ${i.number}, échue le ${formatDay(i.dueOn, 'plein')}, reste due pour ${cents(balance(i))}.${level >= rules.reminderDays.length ? `\n\nSans règlement avant le ${formatDay(addDays(i.dueOn, rules.suspendAfterDays), 'plein')}, l’accès passera en lecture seule. Vos données resteront consultables et exportables.` : ''}\n\nSi le règlement vient de partir, ce message est sans objet.`, link });
    }
    const worst = late.length ? diffDays(late[0].dueOn, day) : 0;
    if (worst > rules.suspendAfterDays && ['active', 'impayee'].includes(sub.status)) {
      await set({ status: 'suspendue' }); await state('suspendue', UNPAID);
      out.notes.push(`Accès suspendu : facture ${late[0].number} impayée depuis ${plural(worst, 'jour')}`);
      out.letters.push({ kind: 'facturation', subject: 'Accès Adjugo passé en lecture seule', body: `Bonjour,\n\nLa facture ${late[0].number} reste impayée. L’accès de ${org.name} est en lecture seule depuis aujourd’hui.\n\nIl se rouvre dès le règlement reçu.`, link });
    } else if (late.length && sub.status === 'active') await set({ status: 'impayee' });
    else if (!late.length && sub.status === 'impayee') await set({ status: 'active' });
    else if (!late.length && sub.status === 'suspendue' && org.statusReason === UNPAID) { await reopen(t, tenant, day); out.notes.push('Accès rouvert après règlement'); }
  });
  core.forget(tenant);
  if (out.notes.length) await platformJournal(db, SYSTEM, { action: 'facturer', objectType: 'abonnement', tenant, summary: out.notes.join('. ') });
  await tell(core, tenant, out.letters);
  for (const id of out.charge) await chargeInvoice(core, id).catch((e) => recordError(core, { source: 'facturation', place: 'Prélèvement automatique', error: e, tenant }));
  return out.notes;
}
/** Rouvre un accès suspendu. Si la période payée est passée, une nouvelle commence ce jour-là. */
export async function reopen(t: Db, tenant: string, day: Day = today()): Promise<void> {
  const sub = (await t.one<any>(`select * from subscriptions where tenant_id = $1 for update`, [tenant]))!;
  if (sub.periodEnd < day) {
    const period = periodFrom(day, day), seats = await seatsOf(t, tenant);
    await t.update('subscriptions', sub.id, { status: 'active', startedOn: day, periodStart: period.start, periodEnd: period.end, paidSeats: seats, updatedAt: new Date().toISOString() });
    await draftInvoice(t, { tenant, lines: [licenceLine(seats, sub.unitAmountCents, period)], period });
  } else await t.update('subscriptions', sub.id, { status: 'active', updatedAt: new Date().toISOString() });
  await t.update('tenants', tenant, { status: 'active', statusReason: null, statusSince: new Date().toISOString(), purgeOn: null });
}
/** Prévient l'adresse de facturation et les administrateurs de l'abonnement, dans l'espace de leur entreprise. */
async function tell(core: Core, tenant: string, letters: Omit<Letter, 'to'>[]): Promise<void> {
  if (!letters.length) return;
  const host = await core.at(tenant), { email } = (await core.platform.one<any>(`select email from billing_profiles where tenant_id = $1`, [tenant]))!;
  const admins = await host.db.q<{ id: string; email: string }>(`select distinct u.id, u.email from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'admin.abonnement' = any(r.permissions)`);
  await host.db.tx(async (t) => {
    for (const l of letters) {
      for (const to of new Set([email, ...(email ? [] : admins.map((a) => a.email))].filter(Boolean) as string[])) await postMail(core, t, { ...l, to });
      await notify(t, admins.map((a) => a.id), { kind: 'facturation', title: l.subject, body: l.body.split('\n\n')[1], link: '/abonnement' });
    }
  });
}
/** Passe quotidienne : toutes les entreprises clientes, puis les suppressions arrivées à échéance. Une erreur sur l'une n'arrête pas les autres. */
export async function runBilling(core: Core, o: { day?: Day; demo?: boolean } = {}): Promise<{ tenants: number; notes: { tenant: string; name: string; note: string }[] }> {
  const day = o.day ?? today(), rows = await core.platform.q<any>(`select t.id, t.name from tenants t join subscriptions s on s.tenant_id = t.id where s.status <> 'resiliee' and (t.kind = 'client' or $1) order by t.created_at`, [!!o.demo]), notes: { tenant: string; name: string; note: string }[] = [];
  for (const t of rows) try { for (const note of await advance(core, t.id, day)) notes.push({ tenant: t.id, name: t.name, note }); } catch (e) { await recordError(core, { source: 'facturation', place: 'Cycle de facturation', error: e, tenant: t.id }); notes.push({ tenant: t.id, name: t.name, note: `Échec : ${String((e as Error).message).slice(0, 200)}` }); }
  for (const t of await core.platform.q<any>(`select id, name from tenants where status = 'resiliee' and purged_at is null and purge_on < $1`, [day])) { const n = await purge(core, t.id); notes.push({ tenant: t.id, name: t.name, note: `Données supprimées : ${plural(n, 'ligne')}` }); }
  await core.platform.q(`insert into platform_settings (key, value) values ('cycle', $1) on conflict (key) do update set value = excluded.value, updated_at = now()`, [{ day, at: new Date().toISOString(), tenants: rows.length, notes: notes.length }]);
  return { tenants: rows.length, notes };
}
/** Supprime le contenu d'une entreprise partie. Ses factures restent : la loi demande de les garder dix ans. */
export async function purge(core: Core, tenant: string): Promise<number> {
  const host = await core.at(tenant);
  await host.blobs.clear(host.db);
  const n = await emptyTenant(core.root, tenant);
  await core.platform.update('tenants', tenant, { purgedAt: new Date().toISOString() });
  await platformJournal(core.platform, SYSTEM, { action: 'supprimer', objectType: 'entreprise', objectId: tenant, tenant, summary: `Contenu supprimé au terme du délai de conservation : ${plural(n, 'ligne')}` });
  core.forget(tenant);
  return n;
}
/** Ce que l'entreprise paiera, tel qu'elle est aujourd'hui. */
export async function forecast(db: Db, tenant: string, extra = 0): Promise<{ seats: number; unitCents: number; monthlyCents: number; paidSeats: number; nextOn: Day; next: { lines: Line[]; netCents: number }; add: { days: number; periodDays: number; netCents: number } | null }> {
  const sub = (await db.one<any>(`select * from subscriptions where tenant_id = $1`, [tenant]))!, org = (await db.one<any>(`select trial_ends_on from tenants where id = $1`, [tenant]))!, seats = await seatsOf(db, tenant), trial = sub.status === 'essai', nextOn = trial ? addDays(org.trialEndsOn ?? today(), 1) : addDays(sub.periodEnd, 1), period = periodFrom(trial ? nextOn : sub.startedOn, nextOn), added = await prorataLines(db, tenant), lines = [licenceLine(seats, sub.unitAmountCents, period), ...added.lines].filter((l) => l.quantity > 0);
  const days = Math.max(diffDays(today(), sub.periodEnd) + 1, 0), periodDays = diffDays(sub.periodStart, sub.periodEnd) + 1, over = Math.max(seats + extra - Math.max(sub.paidSeats, seats), 0);
  return { seats, unitCents: sub.unitAmountCents, monthlyCents: seats * sub.unitAmountCents, paidSeats: sub.paidSeats, nextOn, next: { lines, netCents: lines.reduce((a, l) => a + Math.round(l.quantity * l.unitCents), 0) }, add: extra ? { days: trial ? 0 : days, periodDays, netCents: trial ? 0 : over * Math.round((sub.unitAmountCents * days) / periodDays) } : null };
}
