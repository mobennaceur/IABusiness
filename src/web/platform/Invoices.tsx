/** Factures et avoirs de toutes les entreprises : émission, règlements, avoirs, remboursements. Une facture émise ne se modifie plus. */
import { Banknote, Download, FileMinus2, Pencil, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDay, today } from '@shared/dates.ts';
import { cents, plural } from '@shared/format.ts';
import { ENTERED_METHODS, INVOICE_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from '@shared/saas.ts';
import { useAct } from '../lib/hooks.tsx';
import { InvoiceState } from '../pages/Subscription.tsx';
import {
  Body,
  Button,
  Card,
  Drawer,
  Empty,
  Fact,
  Field,
  Filter,
  IconButton,
  Input,
  Loader,
  Modal,
  Notice,
  NumberInput,
  PageHeader,
  Scroll,
  Select,
  Tag,
  useAsk,
} from '../ui/index.tsx';
import { desk, useDesk, useDeskDownload, useOperator } from './lib.tsx';

const FILTERS = { ...INVOICE_STATUSES, retard: 'En retard', refus: 'Prélèvement refusé', trop_percu: 'Trop-perçu' };
export function Invoices() {
  const [p, set] = useSearchParams(),
    status = p.get('statut') ?? '',
    firm = p.get('entreprise') ?? '',
    { can } = useOperator(),
    q = useDesk<any[]>(
      `/plateforme/factures?${new URLSearchParams({ ...(status ? { statut: status } : {}), ...(firm ? { entreprise: firm } : {}) })}`,
    ),
    firms = useDesk<any[]>(can('organisations.voir') ? '/plateforme/organisations' : null),
    [open, setOpen] = useState<string | null>(null),
    put = (k: string, v: string) =>
      set(
        (x) => {
          if (v) x.set(k, v);
          else x.delete(k);
          return x;
        },
        { replace: true },
      );
  return (
    <>
      <PageHeader title="Factures" intro="Une facture émise ne se modifie pas : une erreur se corrige par un avoir.">
        <div className="flex flex-wrap gap-2">
          <Filter aria-label="État" empty="Tous les états" value={status} onChange={(e) => put('statut', e.target.value)} options={FILTERS} />
          <Filter
            aria-label="Entreprise"
            empty="Toutes les entreprises"
            value={firm}
            onChange={(e) => put('entreprise', e.target.value)}
            options={(firms.data ?? []).map((t) => [t.id, t.name] as [string, string])}
          />
        </div>
      </PageHeader>
      <Body>
        <Loader query={q} lines={9}>
          {(rows: any[]) =>
            rows.length ? (
              <Card as="div">
                <Scroll>
                  <table className="grille min-w-[60rem]">
                    <thead>
                      <tr>
                        <th>Numéro</th>
                        <th>Entreprise</th>
                        <th>Émise le</th>
                        <th>Échéance</th>
                        <th className="text-right!">Hors taxes</th>
                        <th className="text-right!">TTC</th>
                        <th className="text-right!">Reste dû</th>
                        <th>État</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((i) => (
                        <tr key={i.id}>
                          <td data-titre>
                            <button type="button" className="lien chiffres font-medium" onClick={() => setOpen(i.id)}>
                              {i.number ?? 'En attente'}
                            </button>
                          </td>
                          <td>
                            <Link to={`/plateforme/organisations/${i.tenantId}`} className="hover:text-accent">
                              {i.tenantName}
                            </Link>
                          </td>
                          <td className="chiffres">{i.issuedOn ? formatDay(i.issuedOn) : ''}</td>
                          <td className="chiffres">{i.kind === 'avoir' || !i.dueOn ? '' : formatDay(i.dueOn)}</td>
                          <td className="chiffres text-right">{cents(i.netCents)}</td>
                          <td className="chiffres text-right">{cents(i.totalCents)}</td>
                          <td className="chiffres text-right font-medium">{i.dueCents > 0 && i.status === 'emise' ? cents(i.dueCents) : ''}</td>
                          <td>
                            <InvoiceState f={i} />
                            {i.reminderLevel > 0 && i.status === 'emise' && (
                              <span className="block text-xs text-gris">{plural(i.reminderLevel, 'relance')}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              </Card>
            ) : (
              <Empty title="Aucune facture ne correspond" />
            )
          }
        </Loader>
      </Body>
      {open && <InvoiceDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
export function InvoiceDrawer({ id, onClose }: { id: string; onClose(): void }) {
  const q = useDesk<any>(`/plateforme/factures/${id}`),
    get = useDeskDownload(),
    { can } = useOperator(),
    ask = useAsk(),
    [pay, setPay] = useState(false),
    [credit, setCredit] = useState(false),
    [edit, setEdit] = useState(false),
    [back, setBack] = useState<any>(null),
    issue = useAct(() => desk.post<any>(`/plateforme/factures/${id}/emission`), { done: (r) => `Facture ${r.number} émise et envoyée` }),
    drop = useAct(() => desk.del(`/plateforme/factures/${id}`), { done: 'Facture supprimée', onDone: onClose }),
    i = q.data,
    manage = can('facturation.gerer');
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      label="Facture"
      title={i ? `${i.kind === 'avoir' ? 'Avoir' : 'Facture'} ${i.number ?? 'en attente'}` : 'Facture'}
      footer={
        i && (
          <>
            <Button icon={Download} disabled={!i.number} onClick={() => void get(`/plateforme/factures/${id}/pdf`)}>
              PDF
            </Button>
            {manage && i.status === 'brouillon' && i.manual && (
              <>
                <Button
                  kind="danger"
                  icon={Trash2}
                  busy={drop.isPending}
                  onClick={async () => {
                    if (
                      (await ask({
                        title: 'Supprimer cette facture',
                        action: 'Supprimer',
                        danger: true,
                        body: 'Elle n’a pas été émise : aucun numéro n’est perdu.',
                      })) !== null
                    )
                      drop.mutate();
                  }}
                >
                  Supprimer
                </Button>
                <Button icon={Pencil} onClick={() => setEdit(true)}>
                  Modifier
                </Button>
              </>
            )}
            {manage && i.status === 'brouillon' && (
              <Button kind="primaire" icon={Send} busy={issue.isPending} onClick={() => issue.mutate()}>
                Émettre et envoyer
              </Button>
            )}
            {manage && i.kind !== 'avoir' && i.number && i.netCents + i.credits.reduce((a: number, x: any) => a + x.netCents, 0) > 0 && (
              <Button icon={FileMinus2} onClick={() => setCredit(true)}>
                Avoir
              </Button>
            )}
            {manage && i.status === 'emise' && i.dueCents > 0 && (
              <Button kind="primaire" icon={Banknote} onClick={() => setPay(true)}>
                Enregistrer un règlement
              </Button>
            )}
          </>
        )
      }
    >
      <Loader query={q} lines={7}>
        {(d) => (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              <Fact label="Entreprise">{d.tenantName}</Fact>
              <Fact label="État">
                <InvoiceState f={d} />
              </Fact>
              <Fact label="Émise le">{d.issuedOn ? formatDay(d.issuedOn) : null}</Fact>
              <Fact label="Échéance">{d.dueOn ? formatDay(d.dueOn) : null}</Fact>
            </dl>
            {d.reason && <Notice>{d.reason}</Notice>}
            {d.status === 'brouillon' && !d.manual && (
              <Notice tone="attention" title="Cette facture n’a pas pu partir">
                Il manque une mention obligatoire, chez vous ou chez le client. Elle partira d’elle-même dès que tout sera renseigné.
              </Notice>
            )}
            {d.overCents > 0 && (
              <Notice tone="attention" title={`${cents(d.overCents)} reçus en trop`}>
                Ils viendront en déduction de la prochaine facture. Un règlement en ligne peut aussi se rembourser ci-dessous.
              </Notice>
            )}
            {d.status === 'emise' && d.chargeAttempts > 0 && (
              <Notice tone="attention" title={`Prélèvement refusé, ${plural(d.chargeAttempts, 'tentative')}`}>
                {d.nextChargeOn
                  ? `La suivante aura lieu le ${formatDay(d.nextChargeOn, 'plein')}. Le client est prévenu.`
                  : 'Il n’y en aura pas d’autre. Le client est prévenu et peut régler en ligne.'}
              </Notice>
            )}
            <Scroll>
              <table className="grille min-w-[26rem]">
                <thead>
                  <tr>
                    <th>Désignation</th>
                    <th className="text-right!">Quantité</th>
                    <th className="text-right!">Prix unitaire</th>
                    <th className="text-right!">Hors taxes</th>
                  </tr>
                </thead>
                <tbody>
                  {d.lines.map((l: any, n: number) => (
                    <tr key={n}>
                      <td data-titre className="font-medium">
                        {l.label}
                        {l.detail && <span className="block text-xs font-normal text-gris">{l.detail}</span>}
                      </td>
                      <td className="chiffres text-right">{new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 }).format(l.quantity)}</td>
                      <td className="chiffres text-right">{cents(l.unitCents)}</td>
                      <td className="chiffres text-right">{cents(l.netCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
            <dl className="ml-auto max-w-64 space-y-1.5 text-sm">
              {[
                ['Hors taxes', d.netCents],
                ['TVA', d.vatCents],
                ['Toutes taxes comprises', d.totalCents],
                ...(d.paidCents ? [['Réglé', -d.paidCents]] : []),
                ...(d.creditedCents ? [['Avoirs', -d.creditedCents]] : []),
              ].map(([l, n]) => (
                <div key={l as string} className="flex justify-between gap-4">
                  <dt className="text-gris">{l}</dt>
                  <dd className="chiffres font-medium">{cents(n as number)}</dd>
                </div>
              ))}
              {d.status === 'emise' && (
                <div className="flex justify-between gap-4 border-t border-filet pt-2">
                  <dt>Reste dû</dt>
                  <dd className="chiffres text-md font-bold">{cents(d.dueCents)}</dd>
                </div>
              )}
            </dl>
            {d.payments.length > 0 && (
              <section>
                <h3 className="mb-2">Règlements</h3>
                <ul className="liste text-sm">
                  {d.payments.map((x: any) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-filet py-2.5">
                      <span>
                        <b className="chiffres">{cents(x.amountCents)}</b>, {PAYMENT_METHODS[x.method as 'virement'].toLowerCase()} du{' '}
                        {formatDay(x.receivedOn)}
                        <span className="block text-xs text-gris">
                          {[x.refundedCents > 0 && `${cents(x.refundedCents)} remboursés`, x.reference, x.note].filter(Boolean).join('. ')}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Tag tone={x.status === 'recu' ? 'succes' : 'neutre'}>{PAYMENT_STATUSES[x.status as 'recu']}</Tag>
                        {manage && x.provider && x.status === 'recu' && (
                          <Button small icon={Undo2} onClick={() => setBack(x)}>
                            Rembourser
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {d.credits.length > 0 && (
              <section>
                <h3 className="mb-2">Avoirs</h3>
                <ul className="liste text-sm">
                  {d.credits.map((x: any) => (
                    <li key={x.id} className="flex justify-between gap-3 border-b border-filet py-2.5">
                      <span>
                        <b className="chiffres">{x.number}</b> du {formatDay(x.issuedOn)}
                        <span className="block text-xs text-gris">{x.reason}</span>
                      </span>
                      <span className="chiffres">{cents(x.netCents)} HT</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Loader>
      {pay && i && <Pay i={i} onClose={() => setPay(false)} />}
      {credit && i && <Credit i={i} onClose={() => setCredit(false)} />}
      {back && <Refund invoice={id} x={back} over={i?.overCents ?? 0} onClose={() => setBack(null)} />}
      {edit && i && <FreeInvoice path={`/plateforme/factures/${id}`} start={i.lines} onClose={() => setEdit(false)} onDone={() => setEdit(false)} />}
    </Drawer>
  );
}
function Pay({ i, onClose }: { i: any; onClose(): void }) {
  const [v, set] = useState({ amount: (i.dueCents / 100) as number | null, method: 'virement', reference: '', receivedOn: today() }),
    act = useAct(
      () =>
        desk.post<any>(`/plateforme/factures/${i.id}/reglements`, {
          amountCents: Math.round((v.amount ?? 0) * 100),
          method: v.method,
          reference: v.reference.trim() || null,
          receivedOn: v.receivedOn,
        }),
      { done: (r) => (r.settled ? 'Facture soldée' : 'Règlement partiel enregistré'), onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title="Enregistrer un règlement"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!v.amount} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Montant reçu, TTC" hint={`Reste dû : ${cents(i.dueCents)}`}>
          {(id) => <NumberInput id={id} min={0} step="0.01" value={v.amount} onValue={(x) => set({ ...v, amount: x })} />}
        </Field>
        <Field label="Reçu le">
          {(id) => <Input id={id} type="date" max={today()} value={v.receivedOn} onChange={(e) => set({ ...v, receivedOn: e.target.value })} />}
        </Field>
        <Field label="Moyen">
          {(id) => (
            <Select
              id={id}
              value={v.method}
              onChange={(e) => set({ ...v, method: e.target.value })}
              options={Object.fromEntries(ENTERED_METHODS.map((k) => [k, PAYMENT_METHODS[k]]))}
            />
          )}
        </Field>
        <Field label="Référence" optional>
          {(id) => <Input id={id} value={v.reference} maxLength={120} onChange={(e) => set({ ...v, reference: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
function Credit({ i, onClose }: { i: any; onClose(): void }) {
  const left = i.netCents + i.credits.reduce((a: number, x: any) => a + x.netCents, 0),
    [v, set] = useState({ reason: '', amount: (left / 100) as number | null }),
    act = useAct(
      () =>
        desk.post<any>(`/plateforme/factures/${i.id}/avoir`, {
          reason: v.reason.trim(),
          ...(v.amount !== null && Math.round(v.amount * 100) !== left ? { netCents: Math.round(v.amount * 100) } : {}),
        }),
      { done: (r) => `Avoir ${r.number} émis`, onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Avoir sur la facture ${i.number}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.reason.trim().length < 5 || !v.amount} onClick={() => act.mutate()}>
            Émettre l’avoir
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Motif" hint="Il figure sur l’avoir remis au client.">
          {(id) => <Input id={id} maxLength={300} value={v.reason} onChange={(e) => set({ ...v, reason: e.target.value })} />}
        </Field>
        <Field label="Montant hors taxes" hint={`Au plus ${cents(left)}.`}>
          {(id) => <NumberInput id={id} className="w-40" min={0} step="0.01" value={v.amount} onValue={(x) => set({ ...v, amount: x })} />}
        </Field>
      </div>
    </Modal>
  );
}
function Refund({ invoice, x, over, onClose }: { invoice: string; x: any; over: number; onClose(): void }) {
  const left = x.amountCents - x.refundedCents,
    [v, set] = useState<number | null>((over > 0 ? Math.min(over, left) : left) / 100),
    act = useAct(() => desk.post(`/plateforme/factures/${invoice}/remboursement`, { paymentId: x.id, amountCents: Math.round((v ?? 0) * 100) }), {
      done: 'Remboursement transmis',
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Rembourser ce règlement"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="danger" busy={act.isPending} disabled={!v || Math.round(v * 100) > left} onClick={() => act.mutate()}>
            Rembourser
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">
        Le prestataire de paiement rend la somme au client. Cette opération ne s’annule pas. Sans avoir du même montant, la facture redevient due
        d’autant.
      </p>
      <Field label="Montant rendu, TTC" hint={`Au plus ${cents(left)}.`}>
        {(id) => <NumberInput id={id} className="w-40" min={0} step="0.01" value={v} onValue={set} />}
      </Field>
    </Modal>
  );
}
/** Facture libre : une formation, un accompagnement. Elle attend son émission, et se corrige jusque-là. */
export function FreeInvoice({ path, start, onClose, onDone }: { path: string; start?: any[]; onClose(): void; onDone(id: string): void }) {
  const none = { label: '', detail: null as string | null, quantity: 1 as number | null, price: null as number | null },
    [lines, set] = useState(
      start?.length ? start.map((l) => ({ label: l.label, detail: l.detail, quantity: l.quantity, price: l.unitCents / 100 })) : [none],
    ),
    ok = lines.filter((l) => l.label.trim().length > 2 && l.quantity && l.price),
    act = useAct(
      () =>
        (start ? desk.put<any> : desk.post<any>)(path, {
          lines: ok.map((l) => ({
            label: l.label.trim(),
            detail: l.detail?.trim() || null,
            quantity: l.quantity,
            unitCents: Math.round(l.price! * 100),
          })),
        }),
      { done: start ? 'Facture modifiée' : 'Facture préparée, à émettre', onDone: (r) => onDone(r?.id) },
    ),
    up = (i: number, p: Partial<typeof none>) => set(lines.map((l, n) => (n === i ? { ...l, ...p } : l)));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={start ? 'Modifier la facture' : 'Facture libre'}
      footer={
        <>
          <span className="mr-auto self-center text-sm">
            Total : <b className="chiffres">{cents(ok.reduce((a, l) => a + Math.round(l.quantity! * Math.round(l.price! * 100)), 0))}</b> hors taxes
          </span>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!ok.length} onClick={() => act.mutate()}>
            {start ? 'Enregistrer' : 'Préparer'}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">Pour une formation ou un accompagnement. La facture reste en attente jusqu’à ce que vous l’émettiez.</p>
      <ul className="space-y-4">
        {lines.map((l, i) => (
          <li key={i} className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_2.25rem]">
            <Field label="Prestation">{(id) => <Input id={id} value={l.label} onChange={(e) => up(i, { label: e.target.value })} />}</Field>
            <Field label="Quantité">
              {(id) => <NumberInput id={id} min={0} step="0.0001" value={l.quantity} onValue={(x) => up(i, { quantity: x })} />}
            </Field>
            <Field label="Prix unitaire HT">
              {(id) => <NumberInput id={id} min={0} step="0.01" value={l.price} onValue={(x) => up(i, { price: x })} />}
            </Field>
            <IconButton icon={Undo2} label="Retirer la ligne" disabled={lines.length === 1} onClick={() => set(lines.filter((_, n) => n !== i))} />
          </li>
        ))}
      </ul>
      <Button small icon={Plus} className="mt-4" onClick={() => set([...lines, none])}>
        Ajouter une ligne
      </Button>
    </Modal>
  );
}
