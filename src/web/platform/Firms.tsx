/** Entreprises clientes : ouverture, abonnement, comptes, fonctions, limites et usage. */
import { Ban, Copy, FilePlus2, LogOut, MailPlus, Pencil, Plus, ReceiptText, RotateCcw, Save, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { cents, num, plural } from '@shared/format.ts';
import {
  FEATURES,
  METRICS,
  QUOTAS,
  SUBSCRIPTION_STATUSES,
  TENANT_STATUSES,
  type Feature,
  type Metric,
  type Quotas,
  type TenantStatus,
} from '@shared/saas.ts';
import { useAct, useToast } from '../lib/hooks.tsx';
import { COUNTRIES, InvoiceState } from '../pages/Subscription.tsx';
import {
  Body,
  Button,
  Card,
  cx,
  Empty,
  Fact,
  Field,
  Filter,
  IconButton,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  NumberInput,
  PageHeader,
  Scroll,
  SearchBox,
  Select,
  Switch,
  Tag,
  Textarea,
  useAsk,
  type Tone,
} from '../ui/index.tsx';
import { FreeInvoice, InvoiceDrawer } from './Invoices.tsx';
import { desk, useDesk, useOperator } from './lib.tsx';

export const FIRM_TONE: Record<TenantStatus, Tone> = { essai: 'info', active: 'succes', suspendue: 'critique', resiliee: 'neutre' };
export function Firms() {
  const q = useDesk<any[]>('/plateforme/organisations'),
    { can } = useOperator(),
    [p, set] = useSearchParams(),
    [w, setW] = useState(''),
    [add, setAdd] = useState(false),
    status = p.get('statut') ?? '',
    rows = (q.data ?? []).filter(
      (t) => (!status || t.status === status) && `${t.name} ${t.slug} ${t.sector ?? ''}`.toLowerCase().includes(w.toLowerCase()),
    );
  return (
    <>
      <PageHeader
        title="Entreprises clientes"
        actions={
          can('organisations.gerer') && (
            <Button kind="primaire" icon={Plus} onClick={() => setAdd(true)}>
              Ouvrir une entreprise
            </Button>
          )
        }
      >
        <div className="flex flex-wrap gap-2">
          <SearchBox value={w} onChange={setW} placeholder="Nom ou secteur" className="w-72 max-w-full" />
          <Filter
            aria-label="Statut"
            empty="Tous les statuts"
            value={status}
            onChange={(e) => set(e.target.value ? { statut: e.target.value } : {}, { replace: true })}
            options={Object.entries(TENANT_STATUSES).map(([k, v]) => [k, v.label])}
          />
        </div>
      </PageHeader>
      <Body>
        <Loader query={q} lines={8}>
          {() =>
            rows.length ? (
              <Card as="div">
                <Scroll>
                  <table className="grille min-w-[62rem]">
                    <thead>
                      <tr>
                        <th>Entreprise</th>
                        <th>Statut</th>
                        <th className="text-right!">Licences</th>
                        <th className="text-right!">Par mois, HT</th>
                        <th>Prochaine échéance</th>
                        <th className="text-right!">Reste dû</th>
                        <th>Dernière connexion</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((t) => (
                        <tr key={t.id}>
                          <td data-titre>
                            <Link to={`/plateforme/organisations/${t.id}`} className="lien font-medium">
                              {t.name}
                            </Link>
                            <span className="block text-xs text-gris">{[t.sector, t.sizeLabel].filter(Boolean).join(', ')}</span>
                          </td>
                          <td>
                            <Tag tone={FIRM_TONE[t.status as TenantStatus]}>{TENANT_STATUSES[t.status as TenantStatus].label}</Tag>
                            {t.kind === 'demonstration' && <Tag className="ml-1.5">Démonstration</Tag>}
                            {t.cancelAtPeriodEnd && <span className="block text-xs text-attention-texte">Résiliation demandée</span>}
                          </td>
                          <td className="chiffres text-right">{t.seats}</td>
                          <td className="chiffres text-right font-medium">
                            {['essai', 'resiliee'].includes(t.subscription) ? '' : cents(t.seats * t.unitAmountCents)}
                          </td>
                          <td className="chiffres">
                            {t.status === 'essai'
                              ? `Fin d’essai ${formatDay(t.trialEndsOn)}`
                              : t.status === 'resiliee'
                                ? t.purgedAt
                                  ? 'Données supprimées'
                                  : t.purgeOn
                                    ? `Suppression ${formatDay(t.purgeOn)}`
                                    : ''
                                : formatDay(t.periodEnd)}
                          </td>
                          <td className={cx('chiffres text-right', t.dueCents > 0 && 'font-medium')}>{t.dueCents ? cents(t.dueCents) : ''}</td>
                          <td className="chiffres text-gris">{t.lastLoginAt ? formatDateTime(t.lastLoginAt) : 'Jamais'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              </Card>
            ) : (
              <Empty title="Aucune entreprise ne correspond" />
            )
          }
        </Loader>
      </Body>
      {add && <Create onClose={() => setAdd(false)} />}
    </>
  );
}
function Access({ link, sent, onClose }: { link: string; sent: boolean; onClose(): void }) {
  const toast = useToast();
  return (
    <Modal
      open
      onClose={onClose}
      title="Lien d’accès"
      footer={
        <Button kind="primaire" onClick={onClose}>
          Terminer
        </Button>
      }
    >
      <Notice tone={sent ? 'succes' : 'attention'} title={sent ? 'Courriel envoyé' : 'Aucun courriel n’est parti'}>
        {sent
          ? 'L’administrateur choisit son mot de passe en ouvrant le lien.'
          : 'L’envoi de courriels n’est pas configuré : transmettez ce lien par un canal sûr.'}
      </Notice>
      <p className="mt-4 flex items-start gap-2">
        <code className="min-w-0 flex-1 rounded-sm bg-fond px-3 py-2 text-xs break-all">{link}</code>
        <Button icon={Copy} onClick={() => void navigator.clipboard.writeText(link).then(() => toast({ tone: 'succes', text: 'Lien copié' }))}>
          Copier
        </Button>
      </p>
    </Modal>
  );
}
function Create({ onClose }: { onClose(): void }) {
  const go = useNavigate(),
    usual = useDesk<any>('/plateforme/reglages').data?.facturation?.trialDays as number | undefined,
    [v, set] = useState({
      name: '',
      sector: '',
      sizeLabel: '',
      country: 'FR',
      trialDays: undefined as number | null | undefined,
      email: '',
      firstName: '',
      lastName: '',
    }),
    [done, setDone] = useState<any>(null),
    act = useAct(
      () =>
        desk.post<any>('/plateforme/organisations', {
          name: v.name.trim(),
          sector: v.sector.trim() || null,
          sizeLabel: v.sizeLabel.trim() || null,
          country: v.country,
          trialDays: v.trialDays === undefined ? undefined : (v.trialDays ?? 0),
          admin: { email: v.email, firstName: v.firstName, lastName: v.lastName },
        }),
      { done: 'Entreprise ouverte', onDone: setDone },
    ),
    text = (k: 'name', label: string, o: { optional?: boolean; type?: string; className?: string } = {}) => (
      <Field label={label} optional={o.optional} className={o.className}>
        {(id) => <Input id={id} type={o.type} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />}
      </Field>
    );
  if (done) return <Access link={done.link} sent={done.sent} onClose={() => go(`/plateforme/organisations/${done.id}`)} />;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Ouvrir une entreprise"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={v.name.trim().length < 2 || !v.email || !v.firstName.trim() || !v.lastName.trim()}
            onClick={() => act.mutate()}
          >
            Ouvrir l’espace
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {text('name', 'Raison sociale', { className: 'sm:col-span-2' })}
        {text('sector' as 'name', 'Secteur', { optional: true })}
        {text('sizeLabel' as 'name', 'Effectif', { optional: true })}
        <Field label="Pays">
          {(id) => <Select id={id} value={v.country} onChange={(e) => set({ ...v, country: e.target.value })} options={COUNTRIES} />}
        </Field>
        <Field label="Essai, en jours" hint="Zéro ouvre l’abonnement aussitôt.">
          {(id) => (
            <NumberInput
              id={id}
              min={0}
              max={180}
              value={v.trialDays === undefined ? (usual ?? null) : v.trialDays}
              onValue={(x) => set({ ...v, trialDays: x })}
            />
          )}
        </Field>
        <h3 className="mt-2 sm:col-span-2">Premier administrateur</h3>
        {text('firstName' as 'name', 'Prénom')}
        {text('lastName' as 'name', 'Nom')}
        {text('email' as 'name', 'Adresse électronique', { type: 'email', className: 'sm:col-span-2' })}
      </div>
    </Modal>
  );
}

/* ---------- Fiche ---------- */
export function Firm() {
  const { id = '' } = useParams(),
    q = useDesk<any>(`/plateforme/organisations/${id}`);
  return (
    <Loader page query={q} lines={10}>
      {(t) => <Sheet key={t.id} t={t} />}
    </Loader>
  );
}
function Sheet({ t }: { t: any }) {
  const { can } = useOperator(),
    ask = useAsk(),
    manage = can('organisations.gerer'),
    base = `/plateforme/organisations/${t.id}`,
    s = t.subscription,
    status = t.status as TenantStatus,
    [edit, setEdit] = useState(false),
    [invite, setInvite] = useState(false),
    [access, setAccess] = useState<any>(null),
    [bill, setBill] = useState(false),
    [open, setOpen] = useState<string | null>(null);
  const turn = useAct((x: { status: string; reason: string }) => desk.post(`${base}/statut`, x), { done: 'Statut enregistré' }),
    out = useAct(() => desk.post<any>(`${base}/deconnexion`), { done: (r) => plural(r.closed, 'session fermée', 'sessions fermées') }),
    again = useAct((u: string) => desk.post<any>(`${base}/comptes/${u}/invitation`), { onDone: setAccess });
  const change = async (next: 'active' | 'suspendue' | 'resiliee', title: string, action: string, body: string) => {
    const reason = await ask({ title, action, body, danger: next !== 'active', reason: { label: 'Motif', min: 3 } });
    if (typeof reason === 'string') turn.mutate({ status: next, reason });
  };
  return (
    <>
      <PageHeader
        back={
          <Link to="/plateforme/organisations" className="lien">
            Entreprises clientes
          </Link>
        }
        title={t.name}
        intro={
          <span className="flex flex-wrap items-center gap-2">
            <Tag tone={FIRM_TONE[status]}>{TENANT_STATUSES[status].label}</Tag>
            {[t.sector, t.sizeLabel, `depuis le ${formatDay(t.createdAt)}`].filter(Boolean).join(', ')}
          </span>
        }
        actions={
          manage && (
            <>
              <Menu
                label="Actions"
                items={[
                  { label: 'Modifier la fiche', icon: Pencil, run: () => setEdit(true) },
                  { label: 'Inviter un administrateur', icon: MailPlus, run: () => setInvite(true) },
                  {
                    label: 'Fermer toutes les sessions',
                    icon: LogOut,
                    run: () =>
                      void ask({ title: 'Fermer toutes les sessions', action: 'Fermer', body: 'Chaque personne devra se reconnecter.' }).then((x) => {
                        if (x !== null) out.mutate();
                      }),
                  },
                  status === 'essai' &&
                    !s.activatedAt && {
                      label: 'Enregistrer la commande',
                      icon: ReceiptText,
                      run: () =>
                        void change(
                          'active',
                          `Commande de ${t.name}`,
                          'Enregistrer',
                          `L’entreprise a commandé par un autre moyen que l’application. L’abonnement commence à la fin de l’essai${t.trialEndsOn ? `, le ${formatDay(t.trialEndsOn, 'plein')}` : ''}, ou aussitôt si l’essai est terminé.`,
                        ),
                    },
                  status !== 'resiliee' &&
                    status !== 'suspendue' && {
                      label: 'Suspendre',
                      icon: Ban,
                      danger: true,
                      run: () =>
                        void change(
                          'suspendue',
                          `Suspendre ${t.name}`,
                          'Suspendre',
                          'L’accès passe en lecture et export seulement. Aucune donnée n’est supprimée.',
                        ),
                    },
                  status !== 'resiliee' && {
                    label: 'Résilier',
                    icon: Trash2,
                    danger: true,
                    run: () =>
                      void change(
                        'resiliee',
                        `Résilier ${t.name}`,
                        'Résilier',
                        'Les administrateurs gardent l’accès pour récupérer leurs données, puis elles sont supprimées au terme du délai de conservation.',
                      ),
                  },
                ]}
              />
              {['suspendue', 'resiliee'].includes(status) && !t.purgedAt && (
                <Button
                  kind="primaire"
                  icon={RotateCcw}
                  onClick={() =>
                    void change(
                      'active',
                      `Rouvrir ${t.name}`,
                      'Rouvrir',
                      s.activatedAt
                        ? 'L’accès complet reprend aussitôt. Si la période payée est passée, une nouvelle commence aujourd’hui et se facture.'
                        : 'L’entreprise n’a rien commandé : elle retrouve son essai.',
                    )
                  }
                >
                  Rouvrir
                </Button>
              )}
            </>
          )
        }
      />
      <Body>
        {status === 'suspendue' && (
          <Notice tone="critique" title={`Suspendue le ${formatDay(t.statusSince)}`}>
            {t.statusReason}
          </Notice>
        )}
        {status === 'resiliee' && (
          <Notice
            tone="attention"
            title={
              t.purgedAt ? `Données supprimées le ${formatDay(t.purgedAt)}` : `Suppression des données prévue le ${formatDay(t.purgeOn, 'plein')}`
            }
          >
            {t.statusReason}
          </Notice>
        )}
        {s.cancelAtPeriodEnd && status !== 'resiliee' && (
          <Notice tone="attention" title={`Résiliation demandée pour le ${formatDay(s.periodEnd, 'plein')}`}>
            {s.cancelReason ?? 'Sans motif.'}
          </Notice>
        )}
        {t.notes && <Notice title="Note interne">{t.notes}</Notice>}
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            <Card title="Abonnement">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                <Fact label="État">{SUBSCRIPTION_STATUSES[s.status as 'active']}</Fact>
                <Fact label="Licences">
                  <span className="chiffres">
                    {t.forecast?.seats ?? 0}
                    {s.seatLimit ? `, plafond ${s.seatLimit}` : ''}
                  </span>
                </Fact>
                <Fact label="Prix par licence">
                  <span className="chiffres">{cents(s.unitAmountCents)}</span>
                </Fact>
                <Fact label="Par mois, hors taxes">
                  <span className="chiffres text-base font-bold">{t.forecast ? cents(t.forecast.monthlyCents) : ''}</span>
                </Fact>
                <Fact label="Début">{formatDay(s.startedOn)}</Fact>
                <Fact label="Période en cours">{s.periodStart ? `${formatDay(s.periodStart)} au ${formatDay(s.periodEnd)}` : null}</Fact>
                <Fact label="Prochaine facture">
                  {t.forecast?.nextOn ? `${formatDay(t.forecast.nextOn)}, ${cents(t.forecast.next.netCents)}` : null}
                </Fact>
                <Fact label="Coordonnées">{t.billingMissing.length ? <span className="text-attention-texte">À compléter</span> : 'Complètes'}</Fact>
              </dl>
            </Card>
            <Card
              title="Factures"
              count={t.invoices.length || undefined}
              actions={
                can('facturation.gerer') &&
                !t.purgedAt && (
                  <Button small icon={FilePlus2} onClick={() => setBill(true)}>
                    Facture libre
                  </Button>
                )
              }
            >
              {t.invoices.length ? (
                <Scroll>
                  <table className="grille min-w-[34rem]">
                    <thead>
                      <tr>
                        <th>Numéro</th>
                        <th>Émise le</th>
                        <th className="text-right!">Hors taxes</th>
                        <th className="text-right!">Reste dû</th>
                        <th>État</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.invoices.slice(0, 12).map((i: any) => (
                        <tr key={i.id}>
                          <td data-titre>
                            <button type="button" className="lien chiffres font-medium" onClick={() => setOpen(i.id)}>
                              {i.number ?? 'En attente'}
                            </button>
                          </td>
                          <td className="chiffres">{i.issuedOn ? formatDay(i.issuedOn) : ''}</td>
                          <td className="chiffres text-right">{cents(i.netCents)}</td>
                          <td className="chiffres text-right">{i.dueCents > 0 ? cents(i.dueCents) : ''}</td>
                          <td>
                            <InvoiceState f={i} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              ) : (
                <p className="text-sm text-gris">Aucune facture.</p>
              )}
            </Card>
            <Card title="Comptes" count={t.users.length}>
              <Scroll>
                <table className="grille min-w-[34rem]">
                  <thead>
                    <tr>
                      <th>Personne</th>
                      <th>Rôles</th>
                      <th>Licence</th>
                      <th>Dernière connexion</th>
                      <th className="w-9">
                        <span className="sr-only">Lien d’accès</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.users.map((u: any) => (
                      <tr key={u.id} className={cx(!u.active && 'opacity-55')}>
                        <td data-titre className="font-medium">
                          {u.firstName} {u.lastName}
                          <span className="block text-xs font-normal text-gris">{u.email}</span>
                        </td>
                        <td className="text-gris">{u.roles.join(', ')}</td>
                        <td>{u.active && u.licensed ? <Tag tone="succes">Active</Tag> : <Tag>{u.active ? 'Sans licence' : 'Compte fermé'}</Tag>}</td>
                        <td className="chiffres text-gris">{u.lastLoginAt ? formatDay(u.lastLoginAt) : 'Jamais'}</td>
                        <td>
                          {manage && u.administrator && u.active && (
                            <IconButton
                              small
                              icon={Send}
                              label={`Renvoyer un lien d’accès à ${u.firstName} ${u.lastName}`}
                              onClick={() => again.mutate(u.id)}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            </Card>
          </div>
          <div className="space-y-5">
            <Limits t={t} manage={manage} />
            <Card title="Usage" intro="Sur les douze derniers mois.">
              {t.usage.length || t.ai.calls ? (
                <ul className="liste text-sm">
                  {t.usage.map((u: any) => (
                    <li key={u.metric} className="flex justify-between gap-3 border-b border-filet py-2">
                      <span>{METRICS[u.metric as Metric] ?? u.metric}</span>
                      <span className="chiffres text-right text-gris">
                        <b className="text-encre">{u.metric === 'octets' ? `${num(u.total / 1_048_576)} Mo` : num(u.total, 0)}</b>, dont{' '}
                        {u.metric === 'octets' ? `${num(u.month / 1_048_576)} Mo` : num(u.month, 0)} ce mois
                      </span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-3 border-b border-filet py-2">
                    <span>Dépense d’IA du mois</span>
                    <span className="chiffres">{num(t.ai.monthUsd, 2)} $</span>
                  </li>
                </ul>
              ) : (
                <p className="text-sm text-gris">Aucune activité.</p>
              )}
            </Card>
            {t.errors.length > 0 && (
              <Card title="Erreurs ouvertes" count={t.errors.length}>
                <ul className="liste text-sm">
                  {t.errors.map((e: any) => (
                    <li key={e.id} className="border-b border-filet py-2.5">
                      <p className="font-medium">{e.message}</p>
                      <p className="text-xs text-gris">
                        {e.place}, {plural(e.occurrences, 'fois', 'fois')}, {formatDateTime(e.lastAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {t.events.length > 0 && (
              <Card title="Mouvements de licences">
                <ul className="liste text-sm">
                  {t.events.slice(0, 8).map((e: any) => (
                    <li key={e.id} className="flex items-baseline justify-between gap-3 border-b border-filet py-2">
                      <span className="min-w-0">
                        <b className={cx('chiffres mr-2', e.delta > 0 ? 'text-succes' : 'text-gris')}>{e.delta > 0 ? '+1' : '-1'}</b>
                        {e.userLabel}
                        <span className="block text-xs text-gris">
                          {e.reason}
                          {e.billableDays ? `, prorata de ${plural(e.billableDays, 'jour')}` : ''}
                        </span>
                      </span>
                      <span className="chiffres shrink-0 text-xs text-gris">{formatDay(e.at)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      </Body>
      {edit && <Edit t={t} onClose={() => setEdit(false)} />}
      {invite && (
        <Invite
          base={base}
          onClose={() => setInvite(false)}
          onDone={(r) => {
            setInvite(false);
            setAccess(r);
          }}
        />
      )}
      {access && <Access link={access.link} sent={access.sent} onClose={() => setAccess(null)} />}
      {bill && (
        <FreeInvoice
          path={`${base}/factures`}
          onClose={() => setBill(false)}
          onDone={(id) => {
            setBill(false);
            setOpen(id);
          }}
        />
      )}
      {open && <InvoiceDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
/** Une fonction suit le réglage général tant que l'entreprise n'a pas le sien. */
function Limits({ t, manage }: { t: any; manage: boolean }) {
  const base = `/plateforme/organisations/${t.id}`,
    [q, setQ] = useState<Partial<Quotas>>(t.quotas ?? {}),
    flip = useAct((x: { k: Feature; on: boolean }) => desk.patch(base, { features: { ...t.features, [x.k]: x.on } }), {
      done: 'Fonction enregistrée',
    }),
    save = useAct(() => desk.patch(base, { quotas: q }), { done: 'Limites enregistrées' }),
    changed = JSON.stringify(q) !== JSON.stringify(t.quotas ?? {});
  return (
    <>
      <Card title="Fonctions ouvertes">
        <ul className="space-y-3.5">
          {(Object.keys(FEATURES) as Feature[]).map((k) => {
            const on = t.openFeatures.includes(k);
            return (
              <li key={k} className="flex items-start justify-between gap-4">
                <span className="min-w-0 text-sm">
                  <span className="font-medium">{FEATURES[k].label}</span>
                  <span className="block text-xs text-gris">{FEATURES[k].help}</span>
                </span>
                <Switch
                  hidden
                  label={FEATURES[k].label}
                  checked={on}
                  disabled={!manage || flip.isPending}
                  onChange={(x) => flip.mutate({ k, on: x })}
                />
              </li>
            );
          })}
        </ul>
      </Card>
      <Card title="Limites" intro="Vide : la limite générale s’applique.">
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          {(Object.keys(QUOTAS) as (keyof Quotas)[]).map((k) => (
            <Field
              key={k}
              label={QUOTAS[k].label}
              hint={`Général : ${typeof t.generalQuotas?.[k] === 'number' ? `${num(t.generalQuotas[k], 0)} ${QUOTAS[k].unit}` : 'sans limite'}`}
            >
              {(id) => (
                <NumberInput
                  id={id}
                  disabled={!manage}
                  min={0}
                  value={q[k] ?? null}
                  onValue={(x) => {
                    const n = { ...q };
                    if (x === null) delete n[k];
                    else n[k] = x;
                    setQ(n);
                  }}
                />
              )}
            </Field>
          ))}
        </div>
        {manage && (
          <div className="mt-4 flex justify-end">
            <Button icon={Save} busy={save.isPending} disabled={!changed} onClick={() => save.mutate()}>
              Enregistrer
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
function Edit({ t, onClose }: { t: any; onClose(): void }) {
  const [v, set] = useState({
      name: t.name,
      sector: t.sector ?? '',
      sizeLabel: t.sizeLabel ?? '',
      notes: t.notes ?? '',
      trialEndsOn: t.trialEndsOn ?? '',
      price: (t.subscription.unitAmountCents / 100) as number | null,
    }),
    trial = t.status === 'essai',
    act = useAct(
      () =>
        desk.patch(`/plateforme/organisations/${t.id}`, {
          name: v.name.trim(),
          sector: v.sector.trim() || null,
          sizeLabel: v.sizeLabel.trim() || null,
          notes: v.notes.trim() || null,
          ...(trial && v.trialEndsOn ? { trialEndsOn: v.trialEndsOn } : {}),
          ...(v.price !== null && Math.round(v.price * 100) !== t.subscription.unitAmountCents ? { unitAmountCents: Math.round(v.price * 100) } : {}),
        }),
      { done: 'Fiche enregistrée', onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Modifier ${t.name}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 2} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom" className="sm:col-span-2">
          {(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}
        </Field>
        <Field label="Secteur" optional>
          {(id) => <Input id={id} value={v.sector} onChange={(e) => set({ ...v, sector: e.target.value })} />}
        </Field>
        <Field label="Effectif" optional>
          {(id) => <Input id={id} value={v.sizeLabel} onChange={(e) => set({ ...v, sizeLabel: e.target.value })} />}
        </Field>
        <Field label="Prix d’une licence, hors taxes" hint="Appliqué à la prochaine période. Celle en cours garde son prix.">
          {(id) => <NumberInput id={id} min={0} step="0.01" value={v.price} onValue={(x) => set({ ...v, price: x })} />}
        </Field>
        {trial && (
          <Field label="Fin de l’essai">
            {(id) => <Input id={id} type="date" value={v.trialEndsOn} onChange={(e) => set({ ...v, trialEndsOn: e.target.value })} />}
          </Field>
        )}
        <Field label="Note interne" optional className="sm:col-span-2" hint="Invisible de l’entreprise.">
          {(id) => <Textarea id={id} rows={3} maxLength={2000} value={v.notes} onChange={(e) => set({ ...v, notes: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
function Invite({ base, onClose, onDone }: { base: string; onClose(): void; onDone(r: any): void }) {
  const [v, set] = useState({ email: '', firstName: '', lastName: '' }),
    act = useAct(() => desk.post<any>(`${base}/administrateurs`, v), { done: 'Administrateur invité', onDone });
  return (
    <Modal
      open
      onClose={onClose}
      title="Inviter un administrateur"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!v.email || !v.firstName.trim() || !v.lastName.trim()} onClick={() => act.mutate()}>
            Inviter
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prénom">{(id) => <Input id={id} value={v.firstName} onChange={(e) => set({ ...v, firstName: e.target.value })} />}</Field>
        <Field label="Nom">{(id) => <Input id={id} value={v.lastName} onChange={(e) => set({ ...v, lastName: e.target.value })} />}</Field>
        <Field label="Adresse électronique" className="sm:col-span-2" hint="Ce compte prend une licence.">
          {(id) => <Input id={id} type="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
