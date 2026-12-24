/** Vie d'un abonnement jour après jour : essai, première facture, règlements en désordre, résiliation, départ, avoirs, TVA. Horloge simulée, donc sur PGlite seulement. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleBilling } from '../../src/hosts/install.ts';
import { recordPayment } from '../../src/api/modules/platform/invoices.ts';
import { today } from '../../src/shared/dates.ts';
import { refusal } from '../banc.ts';
import { clock, firm, hook, intent, lab, live, stripeDouble, type Firm, type Lab } from '../entreprise.ts';
import { PG } from '../socle.ts';

let l: Lab | null = null;
afterEach(async () => {
  vi.useRealTimers();
  await l?.b.close();
  l = null;
});
const open = async (day: string, o: Parameters<typeof lab>[0] = {}) => {
  clock(day);
  return (l = await lab(o));
};
describe.skipIf(!!PG)('abonnement', () => {
  /** Vingt licences, commandées pendant l'essai, facturées le 31 janvier 2027 : 300 € hors taxes, 360 € toutes taxes comprises. */
  const twenty = async (s = stripeDouble()) => {
    await open('2027-01-01', { net: s.net });
    await l!.desk.put('/plateforme/paiement/stripe', { secret: 'sk_test_bonne', webhook: 'whsec_abc' });
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 29, order: true });
    await live(l!, '2027-01-30', '2027-02-04');
    clock('2027-02-05');
    await f.relog();
    await l!.relog();
    return { f, s, i: (await f.bills())[0] };
  };

  it('garde un règlement reçu quand une annonce plus ancienne arrive après', async () => {
    const { f, i } = await twenty();
    expect(i).toMatchObject({ number: 'F2027-00001', totalCents: 36000 });
    expect(await hook(l!, 'evt_1', 'payment_intent.succeeded', intent(i.id, 'pi_1', 'succeeded'))).toBe('Règlement reçu');
    expect(await hook(l!, 'evt_2', 'payment_intent.processing', intent(i.id, 'pi_1', 'processing'))).toBe('Déjà enregistré');
    expect(await hook(l!, 'evt_3', 'payment_intent.payment_failed', intent(i.id, 'pi_1', 'requires_payment_method'))).toBe('Déjà enregistré');
    expect((await f.bills())[0]).toMatchObject({ status: 'payee', paidCents: 36000 });
  });
  it('ne retire que le montant remboursé, même annoncé avant le règlement', async () => {
    const { f, i } = await twenty(),
      back = (id: string, cents: number) =>
        hook(l!, id, 'charge.refunded', {
          id: 'ch_1',
          payment_intent: 'pi_1',
          amount: 36000,
          amount_captured: 36000,
          amount_refunded: cents,
          metadata: { invoice: i.id },
          payment_method_details: { card: {} },
        });
    expect(await back('evt_r1', 3600)).toBe('Règlement remboursé');
    await hook(l!, 'evt_1', 'payment_intent.succeeded', intent(i.id, 'pi_1', 'succeeded'));
    expect((await f.bills())[0]).toMatchObject({ status: 'emise', paidCents: 32400 });
    // L'avoir qui motive le remboursement remet la facture à l'équilibre : rien n'est réclamé au client.
    await l!.desk.post(`/plateforme/factures/${i.id}/avoir`, { reason: 'Panne de trois jours', netCents: 3000 });
    expect((await f.bills())[0]).toMatchObject({ status: 'payee', creditedCents: 3600 });
    expect((await live(l!, '2027-02-06', '2027-02-20')).filter((n) => /Relance|suspendu/.test(n))).toEqual([]);
    await back('evt_r2', 36000);
    expect((await f.bills())[0]).toMatchObject({ status: 'emise', paidCents: 0 });
  });
  it('rouvre la même page de paiement, puis reporte un trop-perçu sur la facture suivante', async () => {
    const { f, s, i } = await twenty(),
      pay = () => f.boss.post<any>(`/abonnement/factures/${i.id}/paiement`);
    const one = (await pay()).url;
    expect((await pay()).url).toBe(one);
    expect(s.calls.filter((c) => c.path === '/checkout/sessions')).toHaveLength(1);
    // Le montant dû a changé : l'ancienne page se ferme.
    await l!.desk.post(`/plateforme/factures/${i.id}/reglements`, { amountCents: 6000, method: 'virement' });
    expect((await pay()).url).not.toBe(one);
    expect(s.pages.get('cs_1')!.state).toBe('expired');
    expect(s.pages.get('cs_2')!.amount).toBe(30000);
    s.pages.get('cs_2')!.state = 'complete';
    expect((await refusal(pay())).message).toContain('vient d’être réglée');
    // La première page avait tout de même servi : 360 € de plus que dû.
    await hook(l!, 'evt_a', 'payment_intent.succeeded', intent(i.id, 'pi_a', 'succeeded', 30000));
    await hook(l!, 'evt_b', 'payment_intent.succeeded', intent(i.id, 'pi_b', 'succeeded', 36000));
    expect(await l!.desk.get<any>(`/plateforme/factures/${i.id}`)).toMatchObject({ status: 'payee', overCents: 36000 });
    expect((await l!.desk.get<any>('/plateforme/synthese')).late).toMatchObject({ over: 1, overCents: 36000 });
    await live(l!, '2027-02-06', '2027-03-01');
    const all = await f.bills();
    expect(all[1]).toMatchObject({ number: 'F2027-00002', status: 'payee', paidCents: 36000 });
    expect(all[0]).toMatchObject({ status: 'payee', paidCents: 36000 });
    expect((await l!.q(`select body from outbox where subject = 'Facture F2027-00002'`))[0].body).toContain('trop-perçu');
  });
  it('réessaie un prélèvement refusé à dates fixes, en prévenant le client à chaque fois', async () => {
    const { f, s, i } = await twenty();
    await hook(l!, 'evt_1', 'payment_intent.succeeded', intent(i.id, 'pi_1', 'succeeded'));
    await f.boss.patch('/abonnement/facturation', { paymentMethod: 'carte' });
    let n = 0;
    s.charge = () =>
      Response.json(
        {
          error: {
            message: 'Your card has insufficient funds.',
            code: 'card_declined',
            decline_code: 'insufficient_funds',
            payment_intent: { id: `pi_refus_${++n}` },
          },
        },
        { status: 402 },
      );
    s.calls.length = 0;
    await live(l!, '2027-02-06', '2027-03-20');
    const tries = s.calls.filter((c) => c.path === '/payment_intents');
    expect(tries).toHaveLength(4);
    expect(new Set(tries.map((c) => c.key)).size).toBe(4);
    const mails = await l!.q(`select created_at::date as d, body from outbox where subject like 'Prélèvement refusé%' order by created_at`);
    expect(mails.map((m) => m.d)).toEqual(['2027-02-28', '2027-03-03', '2027-03-07', '2027-03-14']);
    expect(mails[0].body).toContain('provision insuffisante');
    expect(mails[0].body).toContain('3 mars 2027');
    expect(mails[3].body).toContain('pas d’autre tentative');
    await l!.relog();
    expect((await l!.desk.get<any[]>('/plateforme/factures?statut=refus')).map((x) => x.number)).toEqual(['F2027-00002']);
  });
  it('rejoue avec la même clé un prélèvement resté sans réponse, et n’en lance pas deux', async () => {
    const { f, s, i } = await twenty();
    await hook(l!, 'evt_1', 'payment_intent.succeeded', intent(i.id, 'pi_1', 'succeeded'));
    await f.boss.patch('/abonnement/facturation', { paymentMethod: 'prelevement' });
    s.charge = () => {
      throw new Error('ECONNRESET');
    };
    s.calls.length = 0;
    await live(l!, '2027-02-06', '2027-02-28');
    await l!.q(`update jobs set run_after = now() - interval '1 second' where type = 'prelevement' and status = 'en_attente'`);
    s.charge = (p) =>
      Response.json({
        id: 'pi_sepa',
        status: 'processing',
        amount: +p.get('amount')!,
        customer: 'cus_1',
        payment_method: 'pm_1',
        payment_method_types: ['sepa_debit'],
        metadata: { invoice: p.get('metadata[invoice]'), origine: p.get('metadata[origine]') },
      });
    await live(l!, '2027-03-01', '2027-03-10');
    const tries = s.calls.filter((c) => c.path === '/payment_intents');
    expect(new Set(tries.map((c) => c.key)).size, 'une seule clé tant que rien n’est connu').toBe(1);
    expect(tries.length).toBeGreaterThan(1);
    expect(await l!.q(`select status, method from payments where provider_ref = 'pi_sepa'`)).toEqual([{ status: 'en_cours', method: 'prelevement' }]);
    // Un prélèvement en route bloque une seconde demande ; son échec, des jours après, prévient le client.
    await f.relog();
    const second = (await f.bills())[1];
    expect((await refusal(f.boss.post(`/abonnement/factures/${second.id}/paiement`))).message).toContain('déjà en cours');
    await hook(
      l!,
      'evt_f',
      'payment_intent.payment_failed',
      intent(second.id, 'pi_sepa', 'requires_payment_method', 36000, {
        metadata: { invoice: second.id, origine: 'automatique' },
        last_payment_error: { code: 'debit_not_authorized' },
      }),
    );
    expect((await f.letters()).at(-1)).toBe('Prélèvement refusé pour la facture F2027-00002');
  });

  it('annule une commande avant la fin de l’essai, sans facture', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 30 });
    expect((await refusal(f.boss.post('/abonnement/resiliation', {}))).message).toContain('s’arrête de lui-même');
    await f.boss.post('/abonnement/activation', { accept: true });
    clock('2027-01-10');
    await f.relog();
    expect(await f.boss.post<any>('/abonnement/resiliation', { reason: 'Finalement non' })).toEqual({ endsOn: '2027-02-01', cancelled: true });
    await live(l!, '2027-01-11', '2027-03-05');
    expect(await f.bills()).toEqual([]);
    expect((await f.sub()).status).toBe('essai');
  });
  it('applique une résiliation même à un accès suspendu, et ne facture plus ensuite', async () => {
    await open('2026-12-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 29, order: true });
    await live(l!, '2026-12-30', '2027-03-02');
    clock('2027-03-02');
    await f.relog();
    const { endsOn } = await f.boss.post<any>('/abonnement/resiliation', { reason: 'Changement d’outil' });
    expect(endsOn).toBe('2027-03-31');
    await live(l!, '2027-03-03', '2027-04-10');
    expect(await f.sub()).toMatchObject({ status: 'resiliee', endedOn: '2027-03-31' });
    expect(await f.org()).toMatchObject({ status: 'resiliee', purgeOn: '2027-06-29' });
    const n = (await f.bills()).length;
    await l!.relog();
    for (const i of await f.bills())
      if (i.status === 'emise')
        await l!.desk.post(`/plateforme/factures/${i.id}/reglements`, { amountCents: Number(i.totalCents), method: 'virement' });
    await live(l!, '2027-04-11', '2027-04-14');
    expect((await f.sub()).status).toBe('resiliee');
    expect(await f.bills()).toHaveLength(n);
  });
  it('annonce la dernière facture quand la résiliation laisse un prorata', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 29, order: true });
    await live(l!, '2027-01-31', '2027-02-09');
    clock('2027-02-10');
    await f.relog();
    await f.seat(5);
    await f.boss.post('/abonnement/resiliation', {});
    const { forecast } = await f.boss.get<any>('/abonnement');
    await live(l!, '2027-02-11', '2027-03-02');
    const last = (await f.bills()).at(-1);
    expect(forecast).toMatchObject({ last: true, nextOn: '2027-03-01', next: { netCents: Number(last.netCents) } });
    expect(await f.lines(last.id)).toHaveLength(1);
    expect((await f.sub()).status).toBe('resiliee');
  });
  it('relance la dernière facture d’un client parti', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 29, order: true });
    await live(l!, '2027-01-31', '2027-02-10');
    clock('2027-02-10');
    await f.relog();
    await f.boss.post('/abonnement/resiliation', {});
    const notes = await live(l!, '2027-02-11', '2027-04-01');
    expect(notes.filter((n) => n.includes('Relance')).map((n) => n.slice(0, 10))).toEqual(['2027-03-06', '2027-03-13', '2027-03-23']);
    expect((await f.letters()).filter((s) => s.includes('en attente de règlement'))).toHaveLength(3);
    expect(
      (await l!.q(`select body from outbox where subject like '%en attente de règlement' order by created_at desc limit 1`))[0].body,
    ).not.toContain('lecture seule');
  });
  it('facture le prorata en attente lors d’une résiliation immédiate', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 29, order: true });
    await live(l!, '2027-01-31', '2027-02-04');
    clock('2027-02-05');
    await f.seat(10);
    clock('2027-02-20');
    await l!.relog();
    await l!.desk.post(`/plateforme/organisations/${f.id}/statut`, { status: 'resiliee', reason: 'Accord des deux parties' });
    const last = (await f.bills()).at(-1);
    expect(last).toMatchObject({ status: 'emise', netCents: 10 * Math.round((1500 * 24) / 28) });
    expect(await f.letters()).toEqual(expect.arrayContaining([`Facture ${last.number}`, 'Votre abonnement Adjugo est terminé']));
  });

  it('rouvre en essai une entreprise qui n’a rien commandé', async () => {
    await open('2027-01-04');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 30 }),
      turn = (status: string) => l!.desk.post<any>(`/plateforme/organisations/${f.id}/statut`, { status, reason: 'Vérification du dossier' });
    clock('2027-01-08');
    await l!.relog();
    await turn('suspendue');
    clock('2027-01-11');
    await l!.relog();
    expect(await turn('active')).toEqual({ status: 'essai' });
    const [u] = await f.seat(1);
    await f.host.db.update('users', u!, { active: false });
    await live(l!, '2027-01-12', '2027-02-10');
    expect(await f.sub()).toMatchObject({ status: 'essai', activatedAt: null });
    expect(await f.bills()).toEqual([]);
    // L'exploitant peut enregistrer une commande reçue par ailleurs : l'abonnement commence alors aussitôt, l'essai étant fini.
    await l!.relog();
    expect(await turn('active')).toEqual({ status: 'active' });
    expect((await f.bills()).at(-1)).toMatchObject({ status: 'emise', netCents: 30000, periodStart: '2027-02-10' });
  });
  it('facture dès le lendemain une ouverture sans essai, pour les licences du premier jour', async () => {
    await open('2027-05-31');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 0 });
    expect((await f.boss.get<any>('/abonnement')).forecast).toMatchObject({ seats: 20, nextOn: '2027-06-01', next: { netCents: 30000 } });
    clock('2027-06-01', '04:00');
    await f.seat(1);
    await live(l!, '2027-06-01', '2027-06-30');
    const all = await f.bills();
    expect(all.map((i) => [i.issuedOn, i.netCents, i.periodStart, i.periodEnd])).toEqual([
      ['2027-06-01', 30000, '2027-05-31', '2027-06-29'],
      ['2027-06-30', 31500 + Math.round((1500 * 29) / 30), '2027-06-30', '2027-07-30'],
    ]);
  });
  it('garde le prix de la période en cours après un changement de tarif', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 29, order: true });
    await live(l!, '2027-01-31', '2027-02-09');
    clock('2027-02-10');
    await l!.relog();
    const plan = (await l!.desk.get<any>('/plateforme/reglages')).plans[0];
    await l!.desk.patch(`/plateforme/offres/${plan.id}`, { unitAmountCents: 1800, apply: true });
    clock('2027-02-11');
    await f.relog();
    const quote = (await f.boss.get<any>('/abonnement/estimation?licences=1')).add;
    await f.seat(1);
    expect(quote.netCents).toBe(Math.round((1500 * 18) / 28));
    await live(l!, '2027-02-12', '2027-03-01');
    expect((await f.lines((await f.bills()).at(-1).id)).map((x) => [Number(x.quantity), Number(x.unitCents)])).toEqual([
      [21, 1800],
      [1, Math.round((1500 * 18) / 28)],
    ]);
  });
  it('avertit, puis suspend, quand une facture attend les coordonnées du client', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 20, trialDays: 0, siren: null });
    const notes = await live(l!, '2027-01-03', '2027-02-05');
    expect(notes.filter((n) => n.includes('coordonnées du client')).map((n) => n.slice(0, 10))).toEqual([
      '2027-01-03',
      '2027-01-06',
      '2027-01-13',
      '2027-01-23',
    ]);
    expect(await f.org()).toMatchObject({ status: 'suspendue', statusReason: 'Coordonnées de facturation incomplètes' });
    expect((await f.bills()).every((i) => !i.number)).toBe(true);
    clock('2027-02-06');
    await f.relog();
    await f.boss.patch('/abonnement/facturation', {
      legalName: 'Ferrand SARL',
      registration: '732829320',
      addressLine1: '12 rue des Presses',
      postalCode: '69003',
      city: 'Lyon',
    });
    expect((await f.org()).status).toBe('active');
    expect((await f.bills()).every((i) => i.number)).toBe(true);
    // Une fois abonnée, l'entreprise ne peut plus vider une mention obligatoire.
    expect((await refusal(f.boss.patch('/abonnement/facturation', { registration: null }))).message).toContain('le SIREN');
    expect((await refusal(f.boss.patch('/abonnement/facturation', { vatNumber: 'FR44552100554' }))).message).toContain('ne correspond pas');
    await f.boss.patch('/abonnement/facturation', { registration: '732 829 320 00074', vatNumber: 'FR44732829320' });
  });
  it('avertit avant de supprimer un essai resté sans suite', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', seats: 3, trialDays: 30 });
    const notes = await live(l!, '2027-01-03', '2027-05-06');
    expect(notes.map((n) => n.slice(0, 10))).toEqual(['2027-01-25', '2027-02-02', '2027-04-19', '2027-05-03', '2027-05-04']);
    expect(await f.org()).toMatchObject({ status: 'resiliee', purgedAt: expect.anything() });
    expect(await l!.q(`select 1 from users where tenant_id = $1`, [f.id])).toEqual([]);
    expect(await l!.q(`select distinct user_label from seat_events where tenant_id = $1`, [f.id])).toEqual([{ userLabel: null }]);
  });

  it('solde au centime une facture reprise en plusieurs avoirs', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Ferrand', trialDays: 30 }),
      bill = async (unitCents: number) => {
        const { id } = await l!.desk.post<any>(`/plateforme/organisations/${f.id}/factures`, {
          lines: [{ label: 'Accompagnement', quantity: 1, unitCents }],
        });
        await l!.desk.post(`/plateforme/factures/${id}/emission`);
        return id as string;
      };
    for (const [total, parts] of [
      [31714, [5002]],
      [30000, [10002, 10002]],
    ] as const) {
      const id = await bill(total);
      for (const netCents of parts) await l!.desk.post(`/plateforme/factures/${id}/avoir`, { reason: 'Geste commercial', netCents });
      await l!.desk.post(`/plateforme/factures/${id}/avoir`, { reason: 'Reprise du solde' });
      expect(await l!.desk.get<any>(`/plateforme/factures/${id}`)).toMatchObject({ status: 'annulee', dueCents: 0, overCents: 0 });
    }
  });
  it('calcule la TVA au jour de l’émission', async () => {
    await open('2027-01-02');
    const f = await firm(l!, { name: 'Berlin', seats: 20, trialDays: 0, siren: null });
    await live(l!, '2027-01-03', '2027-01-04');
    expect((await f.bills())[0]).toMatchObject({ number: null, vatCents: 6000 });
    clock('2027-01-06');
    await f.relog();
    await f.boss.patch('/abonnement/facturation', {
      legalName: 'Berlin GmbH',
      registration: 'HRB12345',
      vatNumber: 'DE123456789',
      addressLine1: 'Hauptstrasse 1',
      postalCode: '10115',
      city: 'Berlin',
      country: 'DE',
    });
    expect((await f.bills())[0]).toMatchObject({
      status: 'emise',
      netCents: 30000,
      vatRate: 0,
      vatCents: 0,
      totalCents: 30000,
      vatNote: expect.stringContaining('Autoliquidation'),
      seller: expect.objectContaining({ vatNumber: 'FR96552100554' }),
    });
  });
  it('garde les factures libres à l’abri du cycle, et prévient le client à l’émission', async () => {
    await open('2027-02-10');
    const f = await firm(l!, { name: 'Ferrand', trialDays: 30 }),
      at = `/plateforme/organisations/${f.id}/factures`,
      line = { label: 'Reprise de données', quantity: 1.25, unitCents: 80000 },
      { id } = await l!.desk.post<any>(at, { lines: [line] });
    await live(l!, '2027-02-11', '2027-02-12');
    await l!.relog();
    expect((await f.bills())[0]).toMatchObject({ number: null, netCents: 100000 });
    expect((await refusal(l!.desk.post(at, { lines: [{ ...line, quantity: 0.33333 }] }))).message).toContain('quatre décimales');
    await l!.desk.put(`/plateforme/factures/${id}`, { lines: [{ ...line, quantity: 2 }] });
    await l!.desk.post(`/plateforme/factures/${id}/emission`);
    expect((await f.bills())[0]).toMatchObject({ status: 'emise', totalCents: 192000 });
    expect(await f.letters()).toEqual(['Facture F2027-00001']);
    expect((await refusal(l!.desk.del(`/plateforme/factures/${id}`))).message).toContain('avoir');
    const other = await l!.desk.post<any>(at, { lines: [line] });
    await l!.desk.del(`/plateforme/factures/${other.id}`);
    expect(await f.bills()).toHaveLength(1);
  });
  it('ne laisse rien changer d’une facture émise, ni ses lignes, ni son document', async () => {
    const { f, i } = await twenty(),
      no = (sql: string) => expect(l!.b.core.platform.q(sql, [i.id])).rejects.toThrow(/avoir|règlement|document|avoirs/);
    await hook(l!, 'evt_1', 'payment_intent.succeeded', intent(i.id, 'pi_1', 'succeeded'));
    for (const sql of [
      `update invoice_lines set quantity = 1 where invoice_id = $1`,
      `delete from invoice_lines where invoice_id = $1`,
      `insert into invoice_lines (id, invoice_id, tenant_id, position, label, quantity, unit_cents, net_cents) select 'x', id, tenant_id, 9, 'Ajout', 1, 1, 1 from invoices where id = $1`,
      `update invoices set vat_note = 'autre' where id = $1`,
      `update invoices set credited_cents = 100 where id = $1`,
      `update invoices set paid_cents = 1 where id = $1`,
      `update invoice_files set name = 'autre' where invoice_id = $1`,
      `delete from payments where invoice_id = $1`,
      `update payments set amount_cents = 1 where invoice_id = $1`,
    ])
      await no(sql);
    const one = await f.boss.bytes(`/abonnement/factures/${i.id}/pdf`);
    clock('2027-03-05');
    await f.relog();
    const two = await f.boss.bytes(`/abonnement/factures/${i.id}/pdf`);
    expect(Buffer.from(two.bytes).equals(Buffer.from(one.bytes)), 'le même document, un mois après').toBe(true);
  });
  it('reprend le cycle qu’un arrêt a coupé, sans rien doubler', async () => {
    await open('2027-01-02');
    const firms: Firm[] = [];
    for (const name of ['Ferrand', 'Lanoë', 'Marsac']) firms.push(await firm(l!, { name, seats: 2, trialDays: 0 }));
    clock('2027-01-03', '05:00');
    let seen = 0;
    await scheduleBilling(l!.b.core, { stopping: () => seen++ >= 1 });
    const count = async () => (await Promise.all(firms.map((f) => f.bills()))).flat().filter((i) => i.number).length;
    expect(await count()).toBe(1);
    await scheduleBilling(l!.b.core);
    expect(await count(), 'un autre processus le tient peut-être encore').toBe(1);
    await scheduleBilling(l!.b.core, { alone: true });
    expect(await count()).toBe(3);
    await scheduleBilling(l!.b.core, { alone: true });
    expect(await count()).toBe(3);
    expect((await l!.q(`select value from platform_settings where key = 'cycle'`))[0].value).toMatchObject({
      day: today(),
      finishedAt: expect.any(String),
      tenants: 3,
    });
    // Le message part de la même transaction que la facture : aucune facture n'est restée sans lui.
    expect((await l!.q(`select count(*)::int as n from outbox where subject like 'Facture F2027%'`))[0].n).toBe(3);
  });
  it('continue les suppressions quand l’une échoue', async () => {
    await open('2027-01-02');
    const a = await firm(l!, { name: 'Ferrand', trialDays: 30 }),
      b = await firm(l!, { name: 'Lanoë', trialDays: 30 });
    for (const f of [a, b]) await l!.q(`update tenants set status = 'resiliee', purge_on = '2027-01-01' where id = $1`, [f.id]);
    const { blobs } = l!.b.core;
    l!.b.core.blobs = {
      ...blobs,
      clear: async (db) => {
        if (db.tenant === a.id) throw new Error('disque absent');
        return blobs.clear(db);
      },
    };
    await live(l!, '2027-01-03', '2027-01-03');
    expect((await a.org()).purgedAt).toBeNull();
    expect((await b.org()).purgedAt).toBeTruthy();
    expect((await l!.q(`select place from error_events`)).map((e) => e.place)).toContain('Suppression des données d’une entreprise');
  });
  it('refuse deux fois le même solde saisi à la main', async () => {
    const { i } = await twenty();
    await l!.b.core.platform.tx((t) => recordPayment(t, { invoiceId: i.id, amountCents: 36000, method: 'virement' }));
    await expect(l!.b.core.platform.tx((t) => recordPayment(t, { invoiceId: i.id, amountCents: 1, method: 'virement' }))).rejects.toThrow('dépasse');
  });
});
