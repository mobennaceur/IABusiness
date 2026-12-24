/** Factures, avoirs et règlements : préparation, émission, document figé, encaissements, remboursements, report d'un trop-perçu. Montants en centimes, tout en portée d'exploitation. */
import { addDays, formatDay, today, type Day } from '@shared/dates.ts';
import { cents, listFr } from '@shared/format.ts';
import type { BillingRules, Issuer, PaymentMethod } from '@shared/saas.ts';
import type { Core } from '../../kernel/core.ts';
import { newId, sha256 } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { conflict, invalid, notFound } from '../../kernel/errors.ts';
import { enqueue } from '../../kernel/jobs.ts';
import { platformJournal, SYSTEM } from '../../kernel/journal.ts';
import { postMail, type Letter } from '../../kernel/mail.ts';
import { notify } from '../../kernel/notify.ts';
import { drawInvoice } from './invoice-pdf.ts';

export const setting = async <T>(db: Db, key: string): Promise<T> =>
  (await db.one<{ value: T }>(`select value from platform_settings where key = $1`, [key]))!.value;
/** Numéro de TVA intracommunautaire d'une entreprise française, déduit de son SIREN. */
export const frenchVat = (siren: string): string => {
  const n = siren.replace(/\D/g, '').slice(0, 9);
  return n.length === 9 ? `FR${String((12 + 3 * (Number(n) % 97)) % 97).padStart(2, '0')}${n}` : '';
};
/** Union européenne : au sein de l'Union, un client professionnel identifié à la TVA la règle lui-même dans son pays. */
const EU = new Set('AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '));
export const FRANCHISE = 'TVA non applicable, article 293 B du Code général des impôts.';
export function vatFor(seller: string, buyer: string, vatNumber: string | null, rate: number): { rate: number; note: string | null } {
  if (buyer === seller) return { rate, note: rate ? null : FRANCHISE };
  if (!EU.has(buyer)) return { rate: 0, note: 'TVA non applicable, article 259-1 du Code général des impôts.' };
  return vatNumber ? { rate: 0, note: 'Autoliquidation de la TVA par le preneur, article 283-2 du Code général des impôts.' } : { rate, note: null };
}

/* ---------- Préparation et émission ---------- */
export interface Line {
  label: string;
  detail?: string | null;
  quantity: number;
  unitCents: number;
}
/** Régime et montant de TVA, selon l'émetteur et le client tels qu'ils sont à cet instant. */
async function taxed(db: Db, tenant: string, net: number) {
  const rules = await setting<BillingRules>(db, 'facturation'),
    issuer = await setting<Issuer>(db, 'emetteur'),
    buyer = (await db.one<any>(`select country, vat_number from billing_profiles where tenant_id = $1`, [tenant]))!,
    v = vatFor(issuer.country || 'FR', buyer.country, buyer.vatNumber, rules.vatRate),
    vatCents = Math.round((net * v.rate) / 100);
  return { netCents: net, vatRate: v.rate, vatCents, totalCents: net + vatCents, vatNote: v.note };
}
export async function draftInvoice(
  db: Db,
  o: {
    tenant: string;
    lines: Line[];
    period?: { start: Day; end: Day };
    day?: Day;
    /** Préparée par l'exploitant : elle attend qu'il l'émette. */ manual?: boolean;
  },
): Promise<string | null> {
  const lines = o.lines.filter((l) => l.quantity > 0 && l.unitCents !== 0),
    net = lines.reduce((a, l) => a + Math.round(l.quantity * l.unitCents), 0);
  if (!lines.length) return null;
  const id = newId('fac');
  await db.insert('invoices', {
    id,
    tenantId: o.tenant,
    periodStart: o.period?.start ?? null,
    periodEnd: o.period?.end ?? null,
    ...(await taxed(db, o.tenant, net)),
    manual: !!o.manual,
    draftedOn: o.day ?? today(),
  });
  await writeLines(db, id, o.tenant, lines);
  return id;
}
const writeLines = (db: Db, invoiceId: string, tenantId: string, lines: Line[]) =>
  db.insert(
    'invoice_lines',
    lines.map((l, position) => ({
      id: newId('fln'),
      invoiceId,
      tenantId,
      position,
      label: l.label,
      detail: l.detail ?? null,
      quantity: l.quantity,
      unitCents: l.unitCents,
      netCents: Math.round(l.quantity * l.unitCents),
    })),
  );
/** Remplace les lignes d'une facture libre tant qu'elle n'est pas émise. */
export async function rewriteDraft(db: Db, id: string, lines: Line[]): Promise<{ tenantId: string }> {
  const inv = await manualDraft(db, id);
  await db.q(`delete from invoice_lines where invoice_id = $1`, [id]);
  await writeLines(db, id, inv.tenantId, lines);
  await db.update(
    'invoices',
    id,
    await taxed(
      db,
      inv.tenantId,
      lines.reduce((a, l) => a + Math.round(l.quantity * l.unitCents), 0),
    ),
  );
  return inv;
}
export async function dropDraft(db: Db, id: string): Promise<{ tenantId: string }> {
  const inv = await manualDraft(db, id);
  await db.q(`delete from invoices where id = $1`, [id]);
  return inv;
}
async function manualDraft(db: Db, id: string): Promise<{ tenantId: string }> {
  const inv = await db.one<any>(`select tenant_id, number, manual from invoices where id = $1 for update`, [id]);
  if (!inv) throw notFound('Facture');
  if (inv.number) throw conflict('Cette facture est émise : elle se corrige par un avoir.');
  if (!inv.manual) throw conflict('Cette facture vient de l’abonnement : elle suit les licences et partira d’elle-même.');
  return inv;
}
/** Mentions sans lesquelles une facture ne peut pas partir. */
export const missingIssuer = (s: Issuer): string[] =>
  (
    [
      ['legalName', 'la raison sociale'],
      ['registration', 'le SIREN'],
      ['addressLine1', 'l’adresse'],
      ['postalCode', 'le code postal'],
      ['city', 'la ville'],
    ] as const
  )
    .filter(([k]) => !s[k]?.trim())
    .map(([, l]) => l);
export const missingBuyer = (b: any): string[] =>
  (
    [
      ['legalName', 'la raison sociale'],
      ...(b.country === 'FR' ? [['registration', 'le SIREN']] : []),
      ['addressLine1', 'l’adresse'],
      ['postalCode', 'le code postal'],
      ['city', 'la ville'],
    ] as [string, string][]
  )
    .filter(([k]) => !b[k]?.trim())
    .map(([, l]) => l);
/** Émet une facture : numéro suivant de la suite, TVA et mentions du jour, échéance, document. Elle ne se modifie plus ensuite. */
export async function issueInvoice(core: Core, db: Db, id: string, day: Day = today()): Promise<{ number: string }> {
  const inv = await db.one<any>(`select * from invoices where id = $1 for update`, [id]);
  if (!inv) throw notFound('Facture');
  if (inv.number) throw conflict('Cette facture est déjà émise.');
  const issuer = await setting<Issuer>(db, 'emetteur'),
    rules = await setting<BillingRules>(db, 'facturation'),
    buyer = await db.one<any>(`select b.*, t.name from billing_profiles b join tenants t on t.id = b.tenant_id where b.tenant_id = $1`, [
      inv.tenantId,
    ]),
    a = missingIssuer(issuer),
    b = missingBuyer(buyer);
  if (a.length) throw conflict(`Facture non émise : l’identité de l’émetteur est incomplète. Il manque ${listFr(a)}.`);
  if (b.length) throw conflict(`Facture non émise : l’identité de facturation du client est incomplète. Il manque ${listFr(b)}.`);
  // Entre la préparation et l'émission, le pays, le numéro de TVA ou le régime ont pu changer. Un avoir reprend la TVA de la facture qu'il corrige.
  if (inv.kind === 'facture') Object.assign(inv, await taxed(db, inv.tenantId, Number(inv.netCents)));
  // Une suite sans trou : le numéro n'est attribué qu'à l'émission, une facture à la fois.
  await db.q(`select pg_advisory_xact_lock(712028)`);
  const series = `${inv.kind === 'avoir' ? 'A' : rules.numberPrefix || 'F'}${day.slice(0, 4)}-`,
    last =
      (await db.one<{ n: number | null }>(`select max(substring(number from '[0-9]+$')::int) as n from invoices where number like $1`, [
        `${series}%`,
      ]))!.n ?? 0,
    number = `${series}${String(last + 1).padStart(5, '0')}`;
  const { tenantId: _t, provider: _p, providerCustomer: _c, providerMethod: _m, updatedAt: _u, ...who } = buyer;
  await db.update('invoices', id, {
    number,
    status: inv.kind === 'avoir' || Number(inv.totalCents) === 0 ? 'payee' : 'emise',
    issuedOn: day,
    dueOn: inv.kind === 'avoir' ? day : addDays(day, rules.paymentDays),
    vatRate: inv.vatRate,
    vatCents: inv.vatCents,
    totalCents: inv.totalCents,
    vatNote: inv.vatNote,
    reminderLevel: 0,
    lastReminderOn: null,
    // Le numéro de TVA de l'émetteur figure dès qu'il existe. En franchise, il ne se déduit pas : l'entreprise peut ne pas en avoir.
    seller: {
      ...issuer,
      vatNumber: issuer.vatNumber?.trim() || (issuer.country === 'FR' && inv.vatNote !== FRANCHISE ? frenchVat(issuer.registration) : ''),
      lateRate: rules.lateRate,
      paymentDays: rules.paymentDays,
    },
    buyer: who,
  });
  // Un trop-perçu antérieur vient d'abord en déduction : le document porte alors le reste à payer.
  if (inv.kind === 'facture') await carryOver(db, inv.tenantId, day);
  // Dans le navigateur, tout est démonstration : le document se dessine au premier téléchargement.
  if (core.mode === 'serveur') await keepFile(core, db, id);
  return { number };
}

/* ---------- Document ---------- */
/** Dessine le document une fois et le garde avec son empreinte. */
async function keepFile(core: Core, db: Db, id: string): Promise<{ name: string; bytes: Uint8Array }> {
  const i = (await db.one<any>(
      `select i.*, c.number as corrects_number, c.issued_on as corrects_on, t.kind as tenant_kind, (select coalesce(sum(amount_cents), 0) from payments p where p.invoice_id = i.id and p.method = 'report' and p.received_on = i.issued_on and p.amount_cents > 0) as prepaid_cents from invoices i join tenants t on t.id = i.tenant_id left join invoices c on c.id = i.corrects_id where i.id = $1`,
      [id],
    ))!,
    lines = await db.q<any>(`select * from invoice_lines where invoice_id = $1 order by position`, [id]),
    f = await drawInvoice(core, i, lines);
  await db.q(
    `insert into invoice_files (invoice_id, tenant_id, name, sha256, bytes) values ($1, $2, $3, $4, $5) on conflict (invoice_id) do nothing`,
    [id, i.tenantId, f.name, await sha256(f.bytes), f.bytes],
  );
  return f;
}
/** Le document tel qu'il a été remis. Une facture du jeu de démonstration reçoit le sien au premier téléchargement. */
export async function invoicePdf(core: Core, id: string, tenant?: string): Promise<{ name: string; bytes: Uint8Array }> {
  return core.platform.tx(async (t) => {
    if (!(await t.one(`select 1 from invoices where id = $1 and number is not null and ($2::text is null or tenant_id = $2)`, [id, tenant ?? null])))
      throw notFound('Facture');
    const kept = await t.one<{ name: string; bytes: Uint8Array }>(`select name, bytes from invoice_files where invoice_id = $1`, [id]);
    return kept ? { name: kept.name, bytes: new Uint8Array(kept.bytes) } : keepFile(core, t, id);
  });
}

/* ---------- Règlements et avoirs ---------- */
export const balance = (i: any): number => Number(i.totalCents) - Number(i.paidCents) - Number(i.creditedCents);
/** Après un règlement ou un avoir : la facture se solde d'elle-même quand il ne reste rien à payer. */
async function settle(db: Db, id: string): Promise<number> {
  await db.q(
    `update invoices set paid_cents = (select coalesce(sum(amount_cents - refunded_cents), 0) from payments where invoice_id = $1 and status in ('recu', 'rembourse')) where id = $1`,
    [id],
  );
  const i = (await db.one<any>(`select * from invoices where id = $1`, [id]))!,
    left = balance(i);
  if (left <= 0 && i.status === 'emise')
    await db.update('invoices', id, { status: Number(i.paidCents) > 0 ? 'payee' : 'annulee', paidAt: new Date().toISOString(), nextChargeOn: null });
  else if (left > 0 && i.status === 'payee') await db.update('invoices', id, { status: 'emise', paidAt: null });
  return left;
}
export interface Receipt {
  invoiceId: string;
  amountCents: number;
  method: PaymentMethod;
  reference?: string | null;
  receivedOn?: Day;
  note?: string | null;
  provider?: string;
  providerRef?: string;
  status?: 'recu' | 'en_cours' | 'refuse' | 'rembourse';
  /** Total rendu au client sur ce règlement. */ refundedCents?: number;
  by?: string | null;
}
export async function recordPayment(
  db: Db,
  r: Receipt,
): Promise<{
  id: string;
  settled: boolean;
  /** Faux quand l'annonce n'apprend rien. */ changed: boolean;
  /** Reçu au-delà de ce qui était dû. */ overCents: number;
}> {
  const inv = await db.one<any>(`select * from invoices where id = $1 for update`, [r.invoiceId]),
    status = r.status ?? 'recu';
  if (!inv?.number || inv.kind !== 'facture') throw notFound('Facture émise');
  const known = r.providerRef
      ? await db.one<any>(`select id, status, amount_cents, refunded_cents from payments where provider = $1 and provider_ref = $2`, [
          r.provider,
          r.providerRef,
        ])
      : undefined,
    same = { id: known?.id, settled: balance(inv) <= 0, changed: false, overCents: 0 };
  let id = known?.id ?? newId('reg');
  const row = {
    id,
    tenantId: inv.tenantId,
    invoiceId: inv.id,
    receivedOn: r.receivedOn ?? today(),
    amountCents: r.amountCents,
    method: r.method,
    reference: r.reference ?? null,
    provider: r.provider ?? null,
    providerRef: r.providerRef ?? null,
    note: r.note ?? null,
    createdBy: r.by ?? null,
  };
  if (status === 'rembourse') {
    // Un remboursement ne retire que son montant. Il peut arriver avant l'annonce du règlement qu'il concerne.
    const amount = Number(known?.amountCents ?? r.amountCents),
      back = Math.min(r.refundedCents ?? r.amountCents, amount),
      before = Number(known?.refundedCents ?? 0);
    if (known && back <= before) return same;
    const next = { status: back >= amount ? 'rembourse' : 'recu', refundedCents: back, ...(r.note ? { note: r.note } : {}) };
    if (known) await db.update('payments', id, next);
    else await db.insert('payments', { ...row, ...next });
  } else {
    // Le prestataire annonce parfois deux fois le même règlement, ou dans le désordre : ce qui est reçu ne redevient ni « en cours » ni « refusé ».
    if (known && (known.status === status || ['recu', 'rembourse'].includes(known.status))) return same;
    if (!r.provider && r.amountCents > balance(inv)) throw invalid(`Le règlement dépasse le reste dû, ${cents(balance(inv))}.`);
    if (known) await db.update('payments', id, { status, amountCents: r.amountCents, receivedOn: row.receivedOn, note: row.note });
    else await db.insert('payments', { ...row, status });
  }
  const left = await settle(db, inv.id);
  return { id, settled: left <= 0, changed: true, overCents: Math.max(-left, 0) };
}
/** Passe un trop-perçu sur les factures encore dues, de la plus ancienne à la plus récente. Les deux écritures se répondent : la somme encaissée ne change pas. */
export async function carryOver(db: Db, tenant: string, day: Day): Promise<number> {
  const all = await db.q<any>(
      `select id, number, total_cents, paid_cents, credited_cents from invoices where tenant_id = $1 and kind = 'facture' and number is not null and total_cents <> paid_cents + credited_cents order by due_on, number for update`,
      [tenant],
    ),
    over = all.filter((i) => balance(i) < 0).map((i) => ({ ...i, left: -balance(i) }));
  let moved = 0;
  for (const to of all.filter((i) => balance(i) > 0)) {
    let need = balance(to);
    for (const from of over) {
      const part = Math.min(from.left, need);
      if (part <= 0) continue;
      const line = (invoiceId: string, amountCents: number, reference: string) => ({
        id: newId('reg'),
        tenantId: tenant,
        invoiceId,
        receivedOn: day,
        amountCents,
        method: 'report',
        reference,
        status: 'recu',
      });
      await db.insert('payments', [
        line(from.id, -part, `Trop-perçu reporté sur la facture ${to.number}`),
        line(to.id, part, `Trop-perçu de la facture ${from.number}`),
      ]);
      from.left -= part;
      need -= part;
      moved += part;
      await settle(db, from.id);
    }
    if (need < balance(to)) await settle(db, to.id);
  }
  return moved;
}
/** Avoir total ou partiel, émis aussitôt. C'est la seule façon de corriger une facture émise. */
export async function creditInvoice(core: Core, db: Db, id: string, reason: string, netCents?: number): Promise<{ id: string; number: string }> {
  const inv = await db.one<any>(`select * from invoices where id = $1 for update`, [id]);
  if (!inv?.number || inv.kind !== 'facture') throw notFound('Facture émise');
  const done = (await db.one<{ net: number; vat: number }>(
      `select coalesce(sum(-net_cents), 0)::float8 as net, coalesce(sum(-vat_cents), 0)::float8 as vat from invoices where corrects_id = $1 and number is not null`,
      [id],
    ))!,
    left = Number(inv.netCents) - done.net,
    amount = netCents ?? left,
    vatLeft = Number(inv.vatCents) - done.vat;
  if (left <= 0) throw conflict('Cette facture a déjà été reprise en totalité.');
  if (amount <= 0 || amount > left) throw invalid(`L’avoir doit être compris entre 0,01 € et ${cents(left)} hors taxes.`);
  // Le dernier avoir reprend la TVA qui reste : recalculée à part, elle pourrait laisser un centime dû.
  const credit = newId('fac'),
    vatCents = amount === left ? vatLeft : Math.min(Math.round((amount * inv.vatRate) / 100), vatLeft);
  await db.insert('invoices', {
    id: credit,
    tenantId: inv.tenantId,
    kind: 'avoir',
    correctsId: id,
    reason,
    periodStart: inv.periodStart,
    periodEnd: inv.periodEnd,
    netCents: -amount,
    vatRate: inv.vatRate,
    vatCents: -vatCents,
    totalCents: -(amount + vatCents),
    vatNote: inv.vatNote,
  });
  await db.insert('invoice_lines', {
    id: newId('fln'),
    invoiceId: credit,
    tenantId: inv.tenantId,
    position: 0,
    label: `Reprise sur la facture ${inv.number}`,
    detail: reason,
    quantity: 1,
    unitCents: -amount,
    netCents: -amount,
  });
  const { number } = await issueInvoice(core, db, credit);
  await db.q(`update invoices set credited_cents = credited_cents + $2 where id = $1`, [id, amount + vatCents]);
  await settle(db, id);
  return { id: credit, number };
}

/* ---------- Ce que le client reçoit ---------- */
export type Message = Omit<Letter, 'to'>;
/** Prévient l'adresse de facturation et les administrateurs de l'abonnement, dans l'espace de leur entreprise et dans la transaction en cours : une facture émise a toujours son message. */
export async function announce(core: Core, db: Db, tenant: string, letters: Message[]): Promise<void> {
  if (!letters.length) return;
  const { email } = (await db.one<any>(`select email from billing_profiles where tenant_id = $1`, [tenant]))!;
  await db.under({ kind: 'entreprise', tenant }, async (t) => {
    const admins = await t.q<{ id: string; email: string }>(
      `select distinct u.id, u.email from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'admin.abonnement' = any(r.permissions)`,
    );
    for (const l of letters) {
      for (const to of email ? [email] : new Set(admins.map((a) => a.email))) await postMail(core, t, { ...l, to });
      await notify(
        t,
        admins.map((a) => a.id),
        { kind: 'facturation', title: l.subject, body: l.body.split('\n\n')[1], link: '/abonnement' },
      );
    }
  });
}
/** Émet, prévient le client et programme le prélèvement : le même chemin pour le cycle et pour la console. */
export async function sendInvoice(core: Core, db: Db, id: string, day: Day = today()): Promise<{ number: string; summary: string }> {
  const { number } = await issueInvoice(core, db, id, day),
    i = (await db.one<any>(
      `select i.*, t.name as firm, b.payment_method, b.provider_method from invoices i join tenants t on t.id = i.tenant_id join billing_profiles b on b.tenant_id = i.tenant_id where i.id = $1`,
      [id],
    ))!,
    due = Math.max(balance(i), 0),
    carried = Number(i.paidCents),
    direct = due > 0 && i.paymentMethod !== 'virement' && !!i.providerMethod;
  const how = !due
    ? 'Un trop-perçu antérieur la règle en entier : rien n’est à payer.'
    : `${carried ? `Un trop-perçu de ${cents(carried)} vient en déduction. Il reste ${cents(due)}` : `${cents(due)} toutes taxes comprises`}, ${direct ? 'prélevés avec le moyen de paiement enregistré' : `à régler avant le ${formatDay(i.dueOn, 'plein')}`}.`;
  await announce(core, db, i.tenantId, [
    {
      kind: 'facturation',
      subject: `Facture ${number}`,
      body: `Bonjour,\n\nLa facture ${number} de ${i.firm} est disponible. ${how}`,
      link: `${core.origin}/#/abonnement`,
    },
  ]);
  if (direct) await scheduleCharge(db, i.tenantId, id, day);
  return { number, summary: `Facture ${number} émise : ${cents(i.netCents)} hors taxes` };
}
/** Met un prélèvement en file. La date suivante est posée d'avance : si le travail se perd, le cycle du lendemain le relance. */
export async function scheduleCharge(db: Db, tenant: string, invoice: string, day: Day): Promise<void> {
  await db.update('invoices', invoice, { nextChargeOn: addDays(day, 1) });
  await db.under({ kind: 'entreprise', tenant }, async (t) => {
    if (
      !(await t.one(`select 1 from jobs where type = 'prelevement' and status in ('en_attente', 'en_cours') and payload->>'facture' = $1`, [invoice]))
    )
      await enqueue(t, 'prelevement', { facture: invoice }, { maxAttempts: 4 });
  });
}
/** Jours d'attente avant chaque nouvelle tentative, après un refus de la banque. */
const RETRIES = [3, 4, 7];
/** Prélèvement automatique refusé : le client l'apprend, avec la date de la tentative suivante. */
export async function chargeRefused(core: Core, db: Db, invoice: string, reason: string | null, day: Day = today()): Promise<void> {
  const i = (await db.one<any>(
      `update invoices set charge_attempts = charge_attempts + 1 where id = $1 returning id, tenant_id, number, total_cents, paid_cents, credited_cents, charge_attempts`,
      [invoice],
    ))!,
    wait = RETRIES[i.chargeAttempts - 1],
    next = wait ? addDays(day, wait) : null;
  await db.update('invoices', i.id, { nextChargeOn: next });
  await announce(core, db, i.tenantId, [
    {
      kind: 'facturation',
      subject: `Prélèvement refusé pour la facture ${i.number}`,
      body: `Bonjour,\n\nLa banque a refusé le prélèvement de ${cents(balance(i))} pour la facture ${i.number}${reason ? ` : ${reason}` : ''}. ${next ? `Une nouvelle tentative aura lieu le ${formatDay(next, 'plein')}.` : 'Il n’y aura pas d’autre tentative.'}\n\nVous pouvez aussi la régler en ligne depuis votre abonnement. Le moyen de paiement employé servira ensuite pour les factures suivantes.`,
      link: `${core.origin}/#/abonnement`,
    },
  ]);
  await platformJournal(db, SYSTEM, {
    action: 'prelever',
    objectType: 'facture',
    objectId: i.id,
    tenant: i.tenantId,
    summary: `Prélèvement refusé pour la facture ${i.number}, tentative ${i.chargeAttempts}${next ? `, la suivante le ${formatDay(next)}` : ', la dernière'}`,
  });
}
