/** Abonnement de l'entreprise : ce qu'elle paie, pourquoi, quand, et ce que coûterait une licence de plus. */
import { CreditCard, Download, FileText, RotateCcw, Save, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { addDays, formatDateTime, formatDay, today } from '@shared/dates.ts';
import { cents, fileSize, listFr, num, plural } from '@shared/format.ts';
import {
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  SUBSCRIPTION_STATUSES,
  TENANT_STATUSES,
  type InvoiceStatus,
  type SubscriptionStatus,
} from '@shared/saas.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDebounced, useDownload, useSession, useToast } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Card,
  Checkbox,
  cx,
  Empty,
  Field,
  Input,
  Loader,
  Meter,
  Notice,
  NumberInput,
  PageHeader,
  Scroll,
  Select,
  Tag,
  useAsk,
  type Tone,
} from '../ui/index.tsx';

export const SUB_TONE: Record<SubscriptionStatus, Tone> = {
  essai: 'info',
  active: 'succes',
  impayee: 'attention',
  suspendue: 'critique',
  resiliee: 'neutre',
};
export const INVOICE_TONE: Record<InvoiceStatus, Tone> = { brouillon: 'neutre', emise: 'info', payee: 'succes', annulee: 'neutre' };
/** État lisible d'une facture : un retard l'emporte sur « à régler », un avoir n'attend rien. */
export const InvoiceState = ({ f }: { f: any }) =>
  f.kind === 'avoir' ? (
    <Tag>Avoir</Tag>
  ) : f.overCents > 0 ? (
    <Tag tone="attention">Trop-perçu</Tag>
  ) : f.late ? (
    <Tag tone="critique">En retard</Tag>
  ) : f.status === 'emise' && f.paidCents > 0 ? (
    <Tag tone="attention">Réglée en partie</Tag>
  ) : (
    <Tag tone={INVOICE_TONE[f.status as InvoiceStatus]}>{INVOICE_STATUSES[f.status as InvoiceStatus]}</Tag>
  );

export function Subscription() {
  const { can } = useSession(),
    q = useApi<any>(can('admin.abonnement') ? '/abonnement' : null);
  if (!can('admin.abonnement'))
    return (
      <>
        <PageHeader title="Abonnement" />
        <Body>
          <Empty title="Cette page ne vous est pas ouverte">L’abonnement se gère avec le rôle d’administrateur.</Empty>
        </Body>
      </>
    );
  return (
    <>
      <PageHeader
        title="Abonnement"
        intro={`${q.data?.forecast ? `${cents(q.data.forecast.unitCents)} hors taxes par` : 'Un prix par'} utilisateur sous licence active et par mois, sans engagement de durée.`}
      />
      <Body>
        <Loader query={q} lines={10}>
          {(d) => <Content d={d} />}
        </Loader>
      </Body>
    </>
  );
}
function Content({ d }: { d: any }) {
  const s = d.subscription,
    f = d.forecast,
    status = s.status as SubscriptionStatus,
    ask = useAsk(),
    toast = useToast(),
    [p, setP] = useSearchParams(),
    late = d.invoices.filter((i: any) => i.late),
    due = d.invoices.filter((i: any) => i.dueCents > 0),
    missing = d.billingMissing as string[];
  const back = useAct(() => api.del('/abonnement/resiliation'), { done: 'L’abonnement continue' }),
    stop = useAct((reason: string) => api.post<any>('/abonnement/resiliation', { reason: reason || null }), {
      done: (r) => `Résiliation prévue le ${formatDay(r.endsOn, 'plein')}`,
    }),
    drop = useAct(() => api.post('/abonnement/resiliation', {}), { done: 'Commande annulée. L’essai continue.' }),
    order = useAct(() => api.post<any>('/abonnement/activation', { accept: true }), {
      done: (r) => `Abonnement commandé, facturé à partir du ${formatDay(r.startsOn, 'plein')}`,
    });
  // Retour de la page de paiement : l'encaissement n'est acquis qu'à réception de l'événement signé.
  useEffect(() => {
    if (p.get('paiement')) {
      toast({
        tone: 'info',
        text:
          p.get('paiement') === 'abandonne'
            ? 'Paiement abandonné. La facture reste à régler.'
            : 'Paiement transmis. La facture passe à « Réglée » dès sa confirmation.',
      });
      setP({}, { replace: true });
    }
  }, [p, setP, toast]);
  return (
    <>
      {d.showcase && (
        <Notice title="Abonnement fictif">
          Les factures sont calculées par le vrai moteur de facturation, à partir des comptes de cet espace. Aucun règlement n’est demandé.
        </Notice>
      )}
      {s.access === 'suspendue' && (
        <Notice tone="critique" title="L’accès est limité à la lecture et à l’export">
          {s.statusReason ?? TENANT_STATUSES.suspendue.help}.{' '}
          {missing.length
            ? `Il se rouvre dès que vos coordonnées sont complètes : il manque ${listFr(missing)}.`
            : due.length
              ? 'Il se rouvre dès l’enregistrement du règlement.'
              : 'Contactez l’éditeur pour le rouvrir.'}
        </Notice>
      )}
      {status !== 'suspendue' && status !== 'essai' && missing.length > 0 && (
        <Notice tone="attention" title="Une facture attend vos coordonnées">
          Il manque {listFr(missing)}. Sans elles, l’accès passera en lecture seule.
        </Notice>
      )}
      {status === 'resiliee' && (
        <Notice tone="attention" title={`Abonnement terminé le ${formatDay(s.endedOn, 'plein')}`}>
          {s.purgeOn
            ? `Vos données seront supprimées le ${formatDay(s.purgeOn, 'plein')}. D’ici là, téléchargez-en une copie depuis l’administration.`
            : ''}
        </Notice>
      )}
      {status !== 'suspendue' && late.length > 0 && (
        <Notice tone="attention" title={plural(late.length, 'facture en retard', 'factures en retard')}>
          {cents(late.reduce((a: number, i: any) => a + i.dueCents, 0))} toutes taxes comprises restent dus.
        </Notice>
      )}
      {s.cancelAtPeriodEnd && status !== 'resiliee' && (
        <Notice
          tone="attention"
          title={`Résiliation prévue le ${formatDay(s.periodEnd, 'plein')}`}
          actions={
            <Button small icon={RotateCcw} busy={back.isPending} onClick={() => back.mutate()}>
              Garder l’abonnement
            </Button>
          }
        >
          L’accès reste entier jusqu’à cette date.{' '}
          {f?.next.netCents
            ? `Une dernière facture de ${cents(f.next.netCents)} hors taxes reprendra les licences ajoutées en cours de période.`
            : 'Aucune facture ne suivra.'}{' '}
          Vos données restent récupérables {d.rules.retentionDays} jours de plus.
        </Notice>
      )}
      {status === 'essai' && (
        <Trial
          d={d}
          busy={order.isPending || drop.isPending}
          onOrder={() => order.mutate()}
          onDrop={() =>
            void ask({
              title: 'Annuler la commande',
              action: 'Annuler la commande',
              body: 'L’essai continue jusqu’à son terme, puis l’accès passe en lecture. Rien n’est facturé.',
            }).then((x) => {
              if (x !== null) drop.mutate();
            })
          }
        />
      )}
      {f && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Card
            title={status === 'essai' ? 'Première facture estimée' : f.last ? 'Dernière facture' : 'Prochaine facture'}
            actions={<Tag tone={SUB_TONE[status]}>{SUBSCRIPTION_STATUSES[status]}</Tag>}
          >
            {f.next.netCents ? (
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="chiffres text-3xl font-bold">{cents(f.next.netCents)}</span>
                <span className="text-sm text-gris">hors taxes, le {formatDay(f.nextOn, 'plein')}</span>
              </p>
            ) : (
              <p className="text-sm">Aucune facture à venir.</p>
            )}
            <ul className="mt-5">
              {f.next.lines.map((l: any, i: number) => (
                <li key={i} className="flex items-start justify-between gap-4 border-t border-filet py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{l.label}</span>
                    <span className="block text-xs text-gris">{l.detail}</span>
                  </span>
                  <span className="chiffres shrink-0 text-right">
                    {l.quantity} × {cents(l.unitCents)}
                    <span className="block font-medium">{cents(l.quantity * l.unitCents)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="border-t border-filet pt-3 text-xs text-gris">
              {s.periodStart ? `Période en cours : du ${formatDay(s.periodStart)} au ${formatDay(s.periodEnd)}. ` : ''}Règlement à{' '}
              {d.rules.paymentDays} jours, TVA à {num(d.rules.vatRate)} % en sus.
            </p>
          </Card>
          <Seats d={d} f={f} />
        </div>
      )}
      <Invoices d={d} due={due} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Billing d={d} missing={missing} />
        <div className="space-y-5">
          <Card title="Consommation">
            <dl className="space-y-4">
              {(
                [
                  ['Stockage des documents', d.usage.storageBytes, d.quotas.stockageGo ? d.quotas.stockageGo * 1_073_741_824 : null, fileSize],
                  ['Documents lus ce mois-ci', d.usage.documents, d.quotas.documentsMois, (n: number) => num(n, 0)],
                ] as [string, number, number | null, (n: number) => string][]
              ).map(([l, n, max, show]) => (
                <div key={l}>
                  <dt className="flex justify-between gap-3 text-sm">
                    <span>{l}</span>
                    <span className="chiffres text-gris">
                      {show(n)}
                      {max ? ` sur ${max >= 1_073_741_824 ? `${num(max / 1_073_741_824, 0)} Go` : show(max)}` : ''}
                    </span>
                  </dt>
                  {max && (
                    <dd className="mt-1.5">
                      <Meter label={l} value={(n / max) * 100} tone={n / max > 0.9 ? 'bg-attention' : 'bg-succes-vif'} />
                    </dd>
                  )}
                </div>
              ))}
            </dl>
          </Card>
          {['active', 'impayee'].includes(status) && !s.cancelAtPeriodEnd && (
            <Card title="Résiliation">
              <p className="mb-3 text-sm text-gris">
                L’abonnement s’arrête à la fin de la période déjà payée, le {formatDay(s.periodEnd, 'plein')}. Vos données restent récupérables{' '}
                {d.rules.retentionDays} jours, puis elles sont supprimées.
              </p>
              <Button
                kind="danger"
                onClick={() =>
                  void ask({
                    title: 'Résilier l’abonnement',
                    action: 'Résilier à l’échéance',
                    danger: true,
                    body: `L’accès reste ouvert jusqu’au ${formatDay(s.periodEnd, 'plein')}. Vous pouvez revenir sur cette décision jusque-là.`,
                    reason: { label: 'Raison (facultative)', min: 0 },
                  }).then((x) => {
                    if (x !== null) stop.mutate(typeof x === 'string' ? x : '');
                  })
                }
              >
                Demander la résiliation
              </Button>
            </Card>
          )}
        </div>
      </div>
      <Moves events={d.events} />
    </>
  );
}
function Trial({ d, busy, onOrder, onDrop }: { d: any; busy: boolean; onOrder(): void; onDrop(): void }) {
  const s = d.subscription,
    [ok, setOk] = useState(false),
    missing = d.billingMissing as string[];
  if (s.activatedAt)
    return (
      <Notice
        tone="succes"
        title="Abonnement commandé"
        actions={
          <Button small busy={busy} onClick={onDrop}>
            Annuler la commande
          </Button>
        }
      >
        La facturation commence le {formatDay(addDays(s.trialEndsOn ?? today(), 1), 'plein')}, à la fin de l’essai.
      </Notice>
    );
  return (
    <Card
      title={`Essai jusqu’au ${formatDay(s.trialEndsOn, 'plein')}`}
      intro="Toutes les fonctions sont ouvertes. Sans commande, l’accès passe en lecture à cette date et rien n’est facturé."
    >
      <Checkbox
        checked={ok}
        onChange={() => setOk(!ok)}
        label={`Je commande l’abonnement : ${plural(d.forecast.seats, 'licence')}, soit ${cents(d.forecast.monthlyCents)} hors taxes par mois à ce jour.`}
        hint="Le montant suit le nombre de comptes sous licence. La facturation commence à la fin de l’essai."
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button kind="primaire" busy={busy} disabled={!ok || missing.length > 0} onClick={onOrder}>
          Commander l’abonnement
        </Button>
        {missing.length > 0 && <span className="text-sm text-attention-texte">Complétez d’abord vos coordonnées : {listFr(missing)}.</span>}
      </div>
    </Card>
  );
}
/** Licences payées, licences employées, et le prix exact d'un ajout. */
function Seats({ d, f }: { d: any; f: any }) {
  const { can } = useSession(),
    s = d.subscription,
    [n, setN] = useState(1),
    asked = useDebounced(Math.max(1, Math.min(500, n || 1)), 300),
    q = useApi<any>(`/abonnement/estimation?licences=${asked}`, { placeholderData: (x: any) => x }),
    [limit, setLimit] = useState<number | null>(s.seatLimit),
    cap = useAct((v: number | null) => api.patch('/abonnement/plafond', { seatLimit: v }), {
      done: (_r, v) => (v === null ? 'Plafond retiré' : `Plafond fixé à ${plural(v, 'licence')}`),
    }),
    free = Math.max(0, s.paidSeats - f.seats);
  return (
    <Card
      title="Licences"
      actions={
        can('admin.utilisateurs') && (
          <Button small icon={Users} to="/administration/utilisateurs">
            Gérer les comptes
          </Button>
        )
      }
    >
      <p className="chiffres text-3xl font-bold">{f.seats}</p>
      <p className="text-sm text-gris">
        {f.seats > 1 ? 'licences actives' : 'licence active'}, soit {cents(f.monthlyCents)} hors taxes par mois
        {free > 0 ? `. ${plural(free, 'place déjà payée est libre', 'places déjà payées sont libres')} jusqu’au ${formatDay(s.periodEnd)}` : ''}.
      </p>
      <div className="mt-5 border-t border-filet pt-4">
        <Field label="Estimer un ajout" hint="Une licence est prise à l’activation d’un compte, dans Gérer les comptes.">
          {(id) => (
            <div className="flex items-center gap-3">
              <NumberInput id={id} className="w-24" value={n} min={1} max={500} onValue={(v) => setN(v ?? 1)} />
              <span className="text-sm text-gris">{q.data ? <>{cents((f.seats + asked) * f.unitCents)} par mois ensuite</> : ''}</span>
            </div>
          )}
        </Field>
        {q.data?.add ? (
          <p className="mt-2 text-sm">
            {q.data.add.netCents > 0 ? (
              <>
                <b className="chiffres">{cents(q.data.add.netCents)}</b> hors taxes pour les{' '}
                {plural(q.data.add.days, 'jour restant', 'jours restants')} de la période, ajoutés à la prochaine facture.
              </>
            ) : (
              'Aucun supplément sur la période en cours : des places déjà payées sont libres.'
            )}
          </p>
        ) : (
          <p className="mt-2 text-sm text-gris">Aucun montant n’est dû pendant l’essai.</p>
        )}
      </div>
      <div className="mt-5 border-t border-filet pt-4">
        <Field label="Plafond" optional hint="Au-delà, l’ouverture d’un compte sous licence est refusée.">
          {(id) => (
            <div className="flex gap-2">
              <NumberInput id={id} className="w-24" value={limit} min={f.seats} onValue={setLimit} />
              <Button busy={cap.isPending} disabled={limit === s.seatLimit} onClick={() => cap.mutate(limit)}>
                {limit === null && s.seatLimit !== null ? 'Retirer' : 'Fixer'}
              </Button>
            </div>
          )}
        </Field>
      </div>
    </Card>
  );
}
function Invoices({ d, due }: { d: any; due: any[] }) {
  const get = useDownload(),
    pay = useAct((id: string) => api.post<any>(`/abonnement/factures/${id}/paiement`), {
      onDone: (r) => {
        location.href = r.url;
      },
    });
  return (
    <Card
      title="Factures"
      count={d.invoices.length || undefined}
      actions={
        due.length > 0 && (
          <span className="text-sm">
            Reste à régler : <b className="chiffres">{cents(due.reduce((a, i) => a + i.dueCents, 0))}</b> TTC
          </span>
        )
      }
    >
      {d.invoices.length ? (
        <Scroll>
          <table className="grille min-w-[52rem]">
            <thead>
              <tr>
                <th>Numéro</th>
                <th>Période</th>
                <th>Émise le</th>
                <th>Échéance</th>
                <th className="text-right!">Hors taxes</th>
                <th className="text-right!">TTC</th>
                <th>État</th>
                <th className="w-44" />
              </tr>
            </thead>
            <tbody>
              {d.invoices.map((i: any) => (
                <tr key={i.id}>
                  <td data-titre className="chiffres font-medium">
                    {i.number}
                  </td>
                  <td className="chiffres text-gris">
                    {i.periodStart ? `${formatDay(i.periodStart)} au ${formatDay(i.periodEnd)}` : (i.reason ?? 'Prestation')}
                  </td>
                  <td className="chiffres">{formatDay(i.issuedOn)}</td>
                  <td className="chiffres">{i.kind === 'avoir' ? '' : formatDay(i.dueOn)}</td>
                  <td className="chiffres text-right">{cents(i.netCents)}</td>
                  <td className="chiffres text-right font-medium">{cents(i.totalCents)}</td>
                  <td>
                    <InvoiceState f={i} />
                    {i.dueCents > 0 && i.chargeAttempts > 0 && (
                      <span className="block text-xs text-attention-texte">
                        {i.nextChargeOn ? `Prélèvement refusé, nouvelle tentative le ${formatDay(i.nextChargeOn)}` : 'Prélèvement refusé'}
                      </span>
                    )}
                    {i.overCents > 0 && <span className="block text-xs text-gris">{cents(i.overCents)} en déduction de la prochaine facture</span>}
                  </td>
                  <td className="text-right">
                    <span className="inline-flex gap-1.5">
                      {d.online && i.dueCents > 0 && (
                        <Button
                          small
                          kind="primaire"
                          icon={CreditCard}
                          busy={pay.isPending && pay.variables === i.id}
                          onClick={() => pay.mutate(i.id)}
                        >
                          Payer
                        </Button>
                      )}
                      <Button small icon={Download} onClick={() => void get(`/abonnement/factures/${i.id}/pdf`)}>
                        PDF
                      </Button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      ) : (
        <p className="flex items-center gap-2 text-sm text-gris">
          <FileText size={16} aria-hidden />
          Aucune facture pour l’instant.
        </p>
      )}
      {!d.online && due.length > 0 && !d.showcase && (
        <p className="mt-3 text-xs text-gris">
          Le règlement se fait par virement, aux coordonnées bancaires inscrites sur la facture. Rappelez son numéro dans le libellé.
        </p>
      )}
    </Card>
  );
}
const COUNTRIES = {
  FR: 'France',
  BE: 'Belgique',
  LU: 'Luxembourg',
  CH: 'Suisse',
  DE: 'Allemagne',
  ES: 'Espagne',
  IT: 'Italie',
  NL: 'Pays-Bas',
  PT: 'Portugal',
  MA: 'Maroc',
  TN: 'Tunisie',
  DZ: 'Algérie',
  CA: 'Canada',
};
export { COUNTRIES };
function Billing({ d, missing }: { d: any; missing: string[] }) {
  const keys = [
      'legalName',
      'registration',
      'vatNumber',
      'addressLine1',
      'addressLine2',
      'postalCode',
      'city',
      'country',
      'email',
      'purchaseOrder',
      'paymentMethod',
    ] as const,
    start = Object.fromEntries(keys.map((k) => [k, d.billing?.[k] ?? ''])) as Record<(typeof keys)[number], string>,
    [v, set] = useState(start),
    changed = JSON.stringify(v) !== JSON.stringify(start),
    act = useAct(
      () =>
        api.patch(
          '/abonnement/facturation',
          Object.fromEntries(keys.filter((k) => v[k] !== start[k]).map((k) => [k, v[k].trim() || (k === 'country' ? 'FR' : null)])),
        ),
      { done: 'Coordonnées enregistrées' },
    ),
    text = (k: (typeof keys)[number], label: string, o: { optional?: boolean; hint?: string; type?: string; className?: string } = {}) => (
      <Field label={label} optional={o.optional} hint={o.hint} className={o.className}>
        {(id) => <Input id={id} type={o.type} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />}
      </Field>
    );
  return (
    <Card title="Coordonnées de facturation" intro="Elles figurent sur les factures à venir. Une facture émise garde celles de sa date.">
      {missing.length > 0 && (
        <Notice tone="attention" className="mb-4">
          À compléter : {listFr(missing)}.
        </Notice>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {text('legalName', 'Raison sociale', { className: 'sm:col-span-2' })}
          {text('registration', 'SIREN ou identifiant')}
          {text('vatNumber', 'Numéro de TVA', { optional: true, hint: 'Nécessaire à l’autoliquidation hors de France.' })}
          {text('addressLine1', 'Adresse', { className: 'sm:col-span-2' })}
          {text('addressLine2', 'Complément', { optional: true, className: 'sm:col-span-2' })}
          {text('postalCode', 'Code postal')}
          {text('city', 'Ville')}
          <Field label="Pays">
            {(id) => <Select id={id} value={v.country || 'FR'} onChange={(e) => set({ ...v, country: e.target.value })} options={COUNTRIES} />}
          </Field>
          {text('email', 'Courriel de la comptabilité', { type: 'email', hint: 'Reçoit les factures et les rappels.' })}
          {text('purchaseOrder', 'Référence de commande', { optional: true, hint: 'Reprise sur chaque facture.' })}
          <Field label="Règlement" hint={d.online ? undefined : 'Le paiement en ligne n’est pas ouvert par l’éditeur.'}>
            {(id) => (
              <Select
                id={id}
                disabled={!d.online}
                value={v.paymentMethod || 'virement'}
                onChange={(e) => set({ ...v, paymentMethod: e.target.value })}
                options={{ virement: PAYMENT_METHODS.virement, carte: PAYMENT_METHODS.carte, prelevement: PAYMENT_METHODS.prelevement }}
              />
            )}
          </Field>
        </div>
        <div className="mt-5 flex justify-end">
          <Button type="submit" kind="primaire" icon={Save} busy={act.isPending} disabled={!changed}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Card>
  );
}
function Moves({ events }: { events: any[] }) {
  const [all, setAll] = useState(false),
    rows = all ? events : events.slice(0, 6);
  return events.length ? (
    <Card
      title="Mouvements de licences"
      intro="Chaque ajout au-delà des places déjà payées se facture au prorata des jours restants. Une place libérée se réutilise sans frais jusqu’à l’échéance."
      actions={
        events.length > 6 && (
          <Button small onClick={() => setAll(!all)}>
            {all ? 'Réduire' : 'Tout voir'}
          </Button>
        )
      }
    >
      <ul className="liste">
        {rows.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-filet py-2.5 text-sm">
            <span className={cx('chiffres w-8 font-bold', e.delta > 0 ? 'text-succes' : 'text-gris')}>{e.delta > 0 ? '+1' : '-1'}</span>
            <span className="min-w-0 flex-[1_1_12rem]">
              <span className="font-medium">{e.userLabel}</span>
              <span className="text-gris">, {e.reason.toLowerCase()}</span>
            </span>
            <span className="chiffres text-xs text-gris">
              {e.billableDays > 0
                ? `Prorata de ${plural(e.billableDays, 'jour')} : ${cents(Math.round((e.unitAmountCents * e.billableDays) / e.periodDays))}`
                : 'Sans supplément'}
            </span>
            <span className="chiffres w-40 text-right text-xs text-gris">{formatDateTime(e.at)}</span>
          </li>
        ))}
      </ul>
    </Card>
  ) : null;
}
