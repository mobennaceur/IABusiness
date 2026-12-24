/** Vie de l'abonnement : essai, périodes, licences ajoutées, factures à émettre, relances, suspension, reprise, fin et suppression des données. Tout en portée d'exploitation. */
import { addDays, addMonths, dayOf, diffDays, formatDay, maxDay, monthsBetween, today, type Day } from '@shared/dates.ts';
import { cents, listFr, plural } from '@shared/format.ts';
import type { BillingRules, Issuer } from '@shared/saas.ts';
import type { Core } from '../../kernel/core.ts';
import type { Db } from '../../kernel/db.ts';
import { recordError } from '../../kernel/incidents.ts';
import { platformJournal, SYSTEM } from '../../kernel/journal.ts';
import { emptyTenant } from '../../kernel/tables.ts';
import {
  announce,
  balance,
  carryOver,
  draftInvoice,
  missingBuyer,
  missingIssuer,
  scheduleCharge,
  sendInvoice,
  setting,
  type Line,
  type Message,
} from './invoices.ts';

export const UNPAID = 'Facture impayée',
  INCOMPLETE = 'Coordonnées de facturation incomplètes';

/* ---------- Périodes ---------- */
/** Période mensuelle qui commence un jour donné, calée sur le quantième du premier jour payé. */
export function periodFrom(anchor: Day, start: Day): { start: Day; end: Day } {
  return { start, end: addDays(addMonths(anchor, monthsBetween(anchor, start) + 1), -1) };
}
const seatsOf = async (db: Db, tenant: string): Promise<number> =>
  (await db.one<{ n: number }>(`select count(*)::int as n from users where tenant_id = $1 and active and licensed`, [tenant]))!.n;
/** Places ajoutées en cours de période et pas encore facturées, regroupées par jour. */
async function prorataLines(db: Db, tenant: string): Promise<{ lines: Line[]; ids: string[] }> {
  const rows = await db.q<any>(
    `select on_day, billable_days, period_days, unit_amount_cents, count(*)::int as n, array_agg(id) as ids from seat_events where tenant_id = $1 and billable_days > 0 and invoiced_id is null group by 1, 2, 3, 4 order by 1`,
    [tenant],
  );
  return {
    ids: rows.flatMap((r) => r.ids),
    lines: rows.map((r) => ({
      label: `Licences ajoutées le ${formatDay(r.onDay, 'plein')}`,
      detail: `Prorata de ${plural(r.billableDays, 'jour')} sur ${r.periodDays}`,
      quantity: r.n,
      unitCents: Math.round((r.unitAmountCents * r.billableDays) / r.periodDays),
    })),
  };
}
const licenceLine = (seats: number, unit: number, p: { start: Day; end: Day }): Line => ({
  label: 'Licences Adjugo',
  detail: `Du ${formatDay(p.start, 'plein')} au ${formatDay(p.end, 'plein')}`,
  quantity: seats,
  unitCents: unit,
});
/** Licences ouvertes au soir du premier jour. Celles d'après portent chacune leur prorata. */
const openingSeats = async (db: Db, sub: any): Promise<number> =>
  sub.paidSeats -
  (await db.one<{ n: number }>(`select count(*)::int as n from seat_events where tenant_id = $1 and billable_days > 0 and invoiced_id is null`, [
    sub.tenantId,
  ]))!.n;

/* ---------- Une entreprise, un jour ---------- */
interface Turn {
  core: Core;
  t: Db;
  day: Day;
  sub: any;
  org: any;
  rules: BillingRules;
  notes: string[];
  letters: Message[];
  link: string;
}
const setSub = async (x: Turn, values: Record<string, unknown>) => {
  Object.assign(x.sub, values);
  await x.t.update('subscriptions', x.sub.id, { ...values, updatedAt: new Date().toISOString() });
};
const setOrg = async (x: Turn, status: string, reason: string | null = null, more: Record<string, unknown> = {}) => {
  if (x.org.status === status && x.org.statusReason === reason) return;
  Object.assign(x.org, { status, statusReason: reason }, more);
  await x.t.update('tenants', x.org.id, { status, statusReason: reason, statusSince: new Date().toISOString(), ...more });
};
async function turnOf(core: Core, t: Db, tenant: string, day: Day): Promise<Turn | null> {
  const sub = await t.one<any>(`select * from subscriptions where tenant_id = $1 for update`, [tenant]),
    org = await t.one<any>(`select * from tenants where id = $1`, [tenant]);
  return sub && org
    ? { core, t, day, sub, org, rules: await setting<BillingRules>(t, 'facturation'), notes: [], letters: [], link: `${core.origin}/#/abonnement` }
    : null;
}
const say = (x: Turn, subject: string, ...body: string[]) =>
  x.letters.push({ kind: 'facturation', subject, body: ['Bonjour,', ...body].join('\n\n'), link: x.link });
/** Prépare les factures d'une nouvelle période et la rend courante. */
async function openPeriod(
  x: Turn,
  period: { start: Day; end: Day },
  seats: number,
  more: { lines: Line[]; ids: string[] } = { lines: [], ids: [] },
): Promise<void> {
  const unit = x.sub.unitAmountCents;
  await bill(x, [licenceLine(seats, unit, period), ...more.lines], period, more.ids);
  await setSub(x, { periodStart: period.start, periodEnd: period.end, periodAmountCents: unit, billedUntil: period.end, paidSeats: seats });
}
async function bill(x: Turn, lines: Line[], period?: { start: Day; end: Day }, events: string[] = []): Promise<void> {
  const id = await draftInvoice(x.t, { tenant: x.org.id, lines, period, day: x.day });
  if (id && events.length) await x.t.q(`update seat_events set invoiced_id = $1 where id = any($2::text[])`, [id, events]);
}
/** Fin d'abonnement : ce qui restait à facturer l'est, l'accès se ferme, les données attendent leur suppression. */
async function finish(x: Turn, endedOn: Day, reason: string): Promise<void> {
  const added = await prorataLines(x.t, x.org.id);
  await bill(x, added.lines, undefined, added.ids);
  // Même si le cycle a pris du retard, il reste deux semaines pour récupérer les données.
  const purgeOn = maxDay(addDays(endedOn, x.rules.retentionDays), addDays(x.day, 14));
  await setSub(x, { status: 'resiliee', endedOn });
  await setOrg(x, 'resiliee', reason, { purgeOn });
  x.notes.push(`Abonnement terminé le ${formatDay(endedOn)}`);
}
const goodbye = (x: Turn) =>
  say(
    x,
    'Votre abonnement Adjugo est terminé',
    `L’abonnement de ${x.org.name} a pris fin le ${formatDay(x.sub.endedOn, 'plein')}.`,
    `Vos administrateurs gardent un accès pour télécharger les données jusqu’au ${formatDay(x.org.purgeOn, 'plein')}. Elles seront supprimées ensuite.`,
  );

/** Fait avancer l'abonnement d'une entreprise jusqu'au jour donné. Rejouée le même jour, l'opération ne change plus rien. Tout tient dans une transaction : une facture émise a son message et son prélèvement en file. */
export async function advance(core: Core, tenant: string, day: Day = today()): Promise<string[]> {
  const notes = await core.platform.tx(async (t) => {
    const x = await turnOf(core, t, tenant, day);
    if (!x) return [];
    if (x.sub.status === 'essai') await trial(x);
    if (!['essai', 'resiliee'].includes(x.sub.status)) await periods(x);
    await emit(x);
    await chase(x);
    await announce(core, t, tenant, x.letters);
    if (x.notes.length) await platformJournal(t, SYSTEM, { action: 'facturer', objectType: 'abonnement', tenant, summary: x.notes.join('. ') });
    return x.notes;
  });
  core.forget(tenant);
  core.kick();
  return notes;
}
/** Essai : l'abonnement commence à son terme si l'entreprise l'a commandé. Sinon l'accès passe en lecture, sans facture, puis les données sont supprimées après deux avis. */
async function trial(x: Turn): Promise<void> {
  const { sub, org, day } = x,
    end: Day | null = org.trialEndsOn;
  if (sub.activatedAt) {
    if (end && end >= day) return;
    const start = end ? maxDay(addDays(end, 1), dayOf(sub.activatedAt)) : dayOf(sub.activatedAt),
      seats = await seatsOf(x.t, org.id);
    await openPeriod(x, periodFrom(start, start), seats);
    await setSub(x, { status: 'active', startedOn: start });
    await setOrg(x, 'active');
    x.notes.push(`Abonnement ouvert le ${formatDay(start)} pour ${plural(seats, 'licence')}`);
    return;
  }
  if (!end) return;
  const over = addDays(end, x.rules.retentionDays),
    level = day > addDays(over, -14) ? 3 : day > end ? 2 : day >= addDays(end, -7) ? 1 : 0;
  if (day > over) {
    await setSub(x, { status: 'resiliee', endedOn: end });
    await setOrg(x, 'resiliee', 'Essai terminé sans commande', { purgeOn: day });
    x.notes.push('Essai sans suite, données à supprimer');
    return;
  }
  if (level <= sub.noticeLevel) return;
  await setSub(x, { noticeLevel: level });
  if (level === 1)
    say(
      x,
      `Votre essai Adjugo se termine le ${formatDay(end, 'plein')}`,
      `L’essai de ${org.name} se termine le ${formatDay(end, 'plein')}. Pour continuer sans interruption, commandez l’abonnement depuis votre espace avant cette date.`,
      'Sans commande, rien n’est facturé : l’accès passe en lecture seule.',
    );
  else
    say(
      x,
      level === 2 ? 'Votre essai Adjugo est terminé' : `Vos données seront supprimées le ${formatDay(addDays(over, 1), 'plein')}`,
      `L’essai de ${org.name} a pris fin le ${formatDay(end, 'plein')}. L’accès est en lecture seule, et rien n’a été facturé.`,
      `Vous pouvez encore commander l’abonnement ou télécharger vos données. Sans commande, elles seront supprimées le ${formatDay(addDays(over, 1), 'plein')}.`,
    );
  x.notes.push(['', 'Fin d’essai proche', 'Essai terminé sans commande', 'Dernier avis avant suppression'][level]!);
}
/** Échéances passées, une par une, même après un arrêt prolongé du service. Rien n'est facturé pendant une suspension, mais une résiliation demandée y prend effet. */
async function periods(x: Turn): Promise<void> {
  const { sub, day } = x,
    running = () => ['active', 'impayee'].includes(sub.status);
  // Ouverture sans essai : la première facture part le lendemain, pour les licences ouvertes au soir du premier jour.
  if (running() && !sub.billedUntil && sub.periodStart < day) {
    const seats = (await openingSeats(x.t, sub)) || (await seatsOf(x.t, x.org.id)),
      paid = sub.paidSeats;
    await openPeriod(x, { start: sub.periodStart, end: sub.periodEnd }, seats);
    await setSub(x, { paidSeats: Math.max(paid, seats) });
    x.notes.push(`Première période, du ${formatDay(sub.periodStart)} au ${formatDay(sub.periodEnd)}, facturée pour ${plural(seats, 'licence')}`);
  }
  while (sub.periodEnd < day && (running() || (sub.status === 'suspendue' && sub.cancelAtPeriodEnd))) {
    if (sub.cancelAtPeriodEnd) {
      await finish(x, sub.periodEnd, sub.cancelReason ?? 'Résiliation demandée par l’entreprise');
      goodbye(x);
      return;
    }
    const period = periodFrom(sub.startedOn, addDays(sub.periodEnd, 1)),
      seats = await seatsOf(x.t, x.org.id);
    await openPeriod(x, period, seats, await prorataLines(x.t, x.org.id));
    x.notes.push(`Période du ${formatDay(period.start)} au ${formatDay(period.end)} facturée pour ${plural(seats, 'licence')}`);
  }
}
const suspend = async (x: Turn, reason: string, note: string) => {
  await setSub(x, { status: 'suspendue' });
  await setOrg(x, 'suspendue', reason);
  x.notes.push(`Accès suspendu : ${note}`);
};
/** Émission. Une facture à qui il manque une mention ne part pas : le client en est averti, avec les mêmes délais que pour un retard. */
async function emit(x: Turn): Promise<void> {
  const { t, sub, org, rules, day } = x,
    issuer = await setting<Issuer>(t, 'emetteur'),
    buyer = (await t.one<any>(`select * from billing_profiles where tenant_id = $1`, [org.id]))!,
    lacking = missingBuyer(buyer);
  const drafts = await t.q<any>(
    `select id, drafted_on, reminder_level from invoices where tenant_id = $1 and status = 'brouillon' and not manual order by created_at, id for update skip locked`,
    [org.id],
  );
  if (sub.status === 'suspendue' && org.statusReason === INCOMPLETE && !lacking.length) {
    await resume(x);
    x.notes.push('Accès rouvert, coordonnées complétées');
    return emit(x);
  }
  if (!drafts.length || missingIssuer(issuer).length) return;
  if (!lacking.length) {
    for (const { id } of drafts) x.notes.push((await sendInvoice(x.core, t, id, day)).summary);
    return;
  }
  const first = drafts[0],
    waiting = diffDays(first.draftedOn, day),
    level = 1 + rules.reminderDays.filter((d) => waiting >= d).length;
  if (level > first.reminderLevel) {
    await t.update('invoices', first.id, { reminderLevel: level, lastReminderOn: day });
    x.notes.push(`Facture en attente des coordonnées du client, rappel ${level}`);
    say(
      x,
      'Vos coordonnées de facturation sont incomplètes',
      `Une facture de ${org.name} ne peut pas être établie : il manque ${listFr(lacking)}.`,
      `Complétez vos coordonnées depuis votre abonnement.${level > rules.reminderDays.length ? ` Sans cela avant le ${formatDay(addDays(first.draftedOn, rules.suspendAfterDays), 'plein')}, l’accès passera en lecture seule.` : ''}`,
    );
  }
  if (waiting > rules.suspendAfterDays && ['active', 'impayee'].includes(sub.status)) {
    await suspend(x, INCOMPLETE, `coordonnées de facturation incomplètes depuis ${plural(waiting, 'jour')}`);
    say(
      x,
      'Accès Adjugo passé en lecture seule',
      `Les coordonnées de facturation de ${org.name} restent incomplètes. L’accès est en lecture seule depuis aujourd’hui.`,
      'Il se rouvre dès que vous les avez complétées.',
    );
  }
}
/** Retards : relances, puis suspension. Tout règlement complet rouvre l'accès. Après la fin de l'abonnement, les factures dues se relancent encore. */
async function chase(x: Turn): Promise<void> {
  const { t, sub, org, rules, day } = x,
    ended = sub.status === 'resiliee';
  const moved = await carryOver(t, org.id, day);
  if (moved) x.notes.push(`Trop-perçu de ${cents(moved)} reporté sur une facture due`);
  for (const i of await t.q<any>(
    `select i.id from invoices i join billing_profiles b on b.tenant_id = i.tenant_id where i.tenant_id = $1 and i.status = 'emise' and i.next_charge_on <= $2 and b.payment_method <> 'virement' and b.provider_method is not null and not exists (select 1 from payments p where p.invoice_id = i.id and p.status = 'en_cours')`,
    [org.id, day],
  ))
    await scheduleCharge(t, org.id, i.id, day);
  const late = await t.q<any>(
    `select * from invoices where tenant_id = $1 and status = 'emise' and kind = 'facture' and due_on < $2 order by due_on`,
    [org.id, day],
  );
  for (const i of late) {
    const days = diffDays(i.dueOn, day),
      level = rules.reminderDays.filter((d) => days >= d).length;
    if (level <= i.reminderLevel) continue;
    await t.update('invoices', i.id, { reminderLevel: level, lastReminderOn: day });
    x.notes.push(`Relance ${level} pour la facture ${i.number}`);
    say(
      x,
      `Facture ${i.number} en attente de règlement`,
      `La facture ${i.number}, échue le ${formatDay(i.dueOn, 'plein')}, reste due pour ${cents(balance(i))}.${level >= rules.reminderDays.length && !ended ? `\n\nSans règlement avant le ${formatDay(addDays(i.dueOn, rules.suspendAfterDays), 'plein')}, l’accès passera en lecture seule. Vos données resteront consultables et exportables.` : ''}`,
      'Si le règlement vient de partir, ce message est sans objet.',
    );
  }
  const worst = late.length ? diffDays(late[0].dueOn, day) : 0;
  if (worst > rules.suspendAfterDays && ['active', 'impayee'].includes(sub.status)) {
    await suspend(x, UNPAID, `facture ${late[0].number} impayée depuis ${plural(worst, 'jour')}`);
    say(
      x,
      'Accès Adjugo passé en lecture seule',
      `La facture ${late[0].number} reste impayée. L’accès de ${org.name} est en lecture seule depuis aujourd’hui.`,
      'Il se rouvre dès le règlement reçu.',
    );
  } else if (late.length && sub.status === 'active') await setSub(x, { status: 'impayee' });
  else if (!late.length && sub.status === 'impayee') await setSub(x, { status: 'active' });
  else if (!late.length && sub.status === 'suspendue' && org.statusReason === UNPAID) {
    await resume(x);
    x.notes.push(x.sub.status === 'resiliee' ? 'Résiliation appliquée après règlement' : 'Accès rouvert après règlement');
    await emit(x);
  }
}
/** Rend l'accès. Une entreprise qui n'a jamais commandé retrouve son essai ; une résiliation échue s'applique ; une période passée laisse place à une nouvelle, facturée ce jour-là. */
async function resume(x: Turn): Promise<void> {
  const { sub, org, day } = x,
    open = { statusReason: null, purgeOn: null };
  if (!sub.activatedAt) {
    await setSub(x, { status: 'essai', endedOn: null, cancelAtPeriodEnd: false, cancelReason: null });
    await setOrg(x, 'essai', null, open);
    return;
  }
  if (sub.cancelAtPeriodEnd && sub.periodEnd < day) {
    await finish(x, sub.periodEnd, sub.cancelReason ?? 'Résiliation demandée par l’entreprise');
    goodbye(x);
    return;
  }
  if (sub.periodEnd < day) {
    const period = periodFrom(day, day);
    await setSub(x, { startedOn: day });
    await openPeriod(x, period, await seatsOf(x.t, org.id), await prorataLines(x.t, org.id));
  }
  await setSub(x, { status: 'active', endedOn: null });
  await setOrg(x, 'active', null, open);
}
/** Décision de l'exploitant : enregistrer une commande, rouvrir, suspendre ou résilier. Les factures qui en découlent partent aussitôt. */
export async function decide(
  core: Core,
  db: Db,
  tenant: string,
  to: 'active' | 'suspendue' | 'resiliee',
  reason: string,
  day: Day = today(),
): Promise<string[]> {
  const x = (await turnOf(core, db, tenant, day))!,
    { sub, org } = x;
  if (to === 'active') {
    if (sub.status === 'essai') {
      await setSub(x, { activatedAt: new Date().toISOString() });
      await trial(x);
    } else {
      if (org.status === 'resiliee') await setSub(x, { cancelAtPeriodEnd: false, cancelReason: null, cancelRequestedAt: null });
      await resume(x);
    }
  } else if (to === 'suspendue') {
    await setSub(x, { status: 'suspendue' });
    await setOrg(x, 'suspendue', reason);
  } else {
    await setSub(x, { cancelReason: reason });
    await finish(x, day, reason);
    goodbye(x);
  }
  await emit(x);
  await announce(core, db, tenant, x.letters);
  return x.notes;
}
export type Notes = { tenant: string; name: string; note: string }[];
/**
 * Passe quotidienne : les entreprises abonnées, celles qui sont parties en laissant une facture due, puis les suppressions arrivées à échéance.
 * Une erreur sur l'une n'arrête pas les autres. Interrompue, la passe reste ouverte et reprend : chaque entreprise se rejoue sans effet double.
 */
export async function runBilling(
  core: Core,
  o: { day?: Day; demo?: boolean; /** Vrai quand le service s'arrête. */ stopping?(): boolean } = {},
): Promise<{ tenants: number; notes: Notes; done: boolean }> {
  const day = o.day ?? today(),
    db = core.platform,
    notes: Notes = [],
    startedAt = new Date().toISOString(),
    failed = async (t: any, place: string, e: unknown) => {
      await recordError(core, { source: 'facturation', place, error: e, tenant: t.id });
      notes.push({ tenant: t.id, name: t.name, note: `Échec : ${String((e as Error).message).slice(0, 200)}` });
    };
  const mark = (value: object) =>
    db.q(
      `insert into platform_settings (key, value) values ('cycle', $1) on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [{ day, startedAt, ...value }],
    );
  const rows = await db.q<any>(
    `select t.id, t.name from tenants t join subscriptions s on s.tenant_id = t.id where t.purged_at is null and (s.status <> 'resiliee' or exists (select 1 from invoices i where i.tenant_id = t.id and (i.status = 'emise' or (i.status = 'brouillon' and not i.manual)))) and (t.kind = 'client' or $1) order by t.created_at`,
    [!!o.demo],
  );
  let n = 0;
  for (const t of rows) {
    if (o.stopping?.()) return { tenants: n, notes, done: false };
    try {
      for (const note of await advance(core, t.id, day)) notes.push({ tenant: t.id, name: t.name, note });
    } catch (e) {
      await failed(t, 'Cycle de facturation', e);
    }
    if (++n % 10 === 0) await mark({ finishedAt: null, tenants: n, notes: notes.length });
  }
  for (const t of await db.q<any>(`select id, name from tenants where status = 'resiliee' and purged_at is null and purge_on < $1`, [day])) {
    if (o.stopping?.()) return { tenants: n, notes, done: false };
    try {
      notes.push({ tenant: t.id, name: t.name, note: `Données supprimées : ${plural(await purge(core, t.id), 'ligne')}` });
    } catch (e) {
      await failed(t, 'Suppression des données d’une entreprise', e);
    }
  }
  await mark({ finishedAt: new Date().toISOString(), at: new Date().toISOString(), tenants: n, notes: notes.length });
  return { tenants: n, notes, done: true };
}
/** Supprime le contenu d'une entreprise partie. Ses factures restent : la loi demande de les garder dix ans. Les mouvements de licences restent aussi, sans les noms. */
export async function purge(core: Core, tenant: string): Promise<number> {
  const host = await core.at(tenant);
  const n = await emptyTenant(core.root, tenant);
  await host.blobs.clear(host.db);
  await core.platform.q(`update seat_events set user_id = null, user_label = null where tenant_id = $1`, [tenant]);
  await core.platform.update('tenants', tenant, { purgedAt: new Date().toISOString() });
  await platformJournal(core.platform, SYSTEM, {
    action: 'supprimer',
    objectType: 'entreprise',
    objectId: tenant,
    tenant,
    summary: `Contenu supprimé au terme du délai de conservation : ${plural(n, 'ligne')}`,
  });
  core.forget(tenant);
  return n;
}
/** Ce que l'entreprise paiera, telle qu'elle est aujourd'hui. */
export interface Forecast {
  seats: number;
  unitCents: number;
  monthlyCents: number;
  paidSeats: number;
  nextOn: Day;
  /** Dernière facture avant la fin de l'abonnement. */ last: boolean;
  next: { lines: Line[]; netCents: number };
  add: { days: number; periodDays: number; netCents: number } | null;
}
export async function forecast(db: Db, tenant: string, extra = 0): Promise<Forecast> {
  const sub = (await db.one<any>(`select * from subscriptions where tenant_id = $1`, [tenant]))!,
    org = (await db.one<any>(`select trial_ends_on from tenants where id = $1`, [tenant]))!,
    now = today(),
    seats = await seatsOf(db, tenant),
    onTrial = sub.status === 'essai',
    unbilled = !onTrial && !sub.billedUntil,
    added = await prorataLines(db, tenant),
    last = !onTrial && sub.cancelAtPeriodEnd;
  const nextOn = onTrial ? addDays(org.trialEndsOn ?? now, 1) : unbilled ? maxDay(addDays(sub.periodStart, 1), now) : addDays(sub.periodEnd, 1),
    unit = sub.unitAmountCents;
  const lines = (
    unbilled
      ? [licenceLine((await openingSeats(db, sub)) || seats, unit, { start: sub.periodStart, end: sub.periodEnd })]
      : last
        ? added.lines
        : [licenceLine(seats, unit, periodFrom(onTrial ? nextOn : sub.startedOn, nextOn)), ...added.lines]
  ).filter((l) => l.quantity > 0);
  const opening = unbilled && now <= sub.periodStart,
    days = Math.max(diffDays(now, sub.periodEnd) + 1, 0),
    periodDays = diffDays(sub.periodStart, sub.periodEnd) + 1,
    over = Math.max(seats + extra - Math.max(sub.paidSeats, seats), 0);
  return {
    seats,
    unitCents: unit,
    monthlyCents: seats * unit,
    paidSeats: sub.paidSeats,
    nextOn,
    last,
    next: { lines, netCents: lines.reduce((a, l) => a + Math.round(l.quantity * l.unitCents), 0) },
    add: extra
      ? {
          days: onTrial ? 0 : days,
          periodDays,
          netCents: onTrial ? 0 : opening ? over * unit : over * Math.round(((sub.periodAmountCents ?? unit) * days) / periodDays),
        }
      : null,
  };
}
