/** Connecteurs : catalogue, réglages par usage, essais, rythmes, historique. Un usage n'est dit opérationnel qu'après un appel réussi chez l'éditeur. */
import {
  ArrowRight,
  Check,
  CircleAlert,
  CircleDashed,
  Cloud,
  ExternalLink,
  Hash,
  IdCard,
  KeyRound,
  LayoutGrid,
  LogIn,
  Magnet,
  MessagesSquare,
  Pause,
  Play,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  SquareKanban,
  Trash2,
  TrendingUp,
  UserPlus,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router';
import {
  CONNECTION_STATUSES,
  CONNECTORS,
  CONNECTOR_KINDS,
  CRM_MOMENTS,
  FAMILIES,
  missingFields,
  RUN_OUTCOMES,
  type Check as Probe,
  type ConnectionStatus,
  type ConnectorKind,
  type Family,
  type Field as Setting,
  type Use,
} from '@shared/connectors.ts';
import { formatDateTime } from '@shared/dates.ts';
import { EVENT_KEYS, EVENTS, type EventKey } from '@shared/events.ts';
import { lcFirst, listFr, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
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
  Menu,
  Notice,
  PageHeader,
  Person,
  Scroll,
  Segmented,
  Select,
  Switch,
  Tag,
  useAsk,
  type Tone,
} from '../ui/index.tsx';
import { Secret } from '../admin/Access.tsx';
import { DirectoryDrawer } from './Directory.tsx';

export const KIND_ICONS: Record<ConnectorKind, LucideIcon> = {
  microsoft365: LayoutGrid,
  teams: MessagesSquare,
  slack: Hash,
  salesforce: Cloud,
  hubspot: Magnet,
  dynamics: TrendingUp,
  jira: SquareKanban,
  competences: IdCard,
  webhook: Webhook,
  entree: LogIn,
};
const TONE: Record<ConnectionStatus, Tone> = {
  operationnelle: 'succes',
  a_verifier: 'attention',
  a_configurer: 'neutre',
  en_erreur: 'critique',
  suspendue: 'neutre',
};
const RUN_TONE: Record<string, Tone> = { en_cours: 'info', terminee: 'succes', partielle: 'attention', echec: 'critique' };
const SENT: Record<string, [string, Tone]> = { en_attente: ['En attente', 'info'], livree: ['Reçu', 'succes'], echec: ['Échec', 'critique'] };
/** Rythmes proposés, en minutes. */
const RHYTHMS: [string, string][] = [
  ['', 'À la demande'],
  ['5', 'Toutes les 5 minutes'],
  ['15', 'Tous les quarts d’heure'],
  ['30', 'Toutes les demi-heures'],
  ['60', 'Toutes les heures'],
  ['240', 'Toutes les 4 heures'],
  ['720', 'Deux fois par jour'],
  ['1440', 'Une fois par jour'],
  ['10080', 'Une fois par semaine'],
];
/** Familles réunies sur une même ligne du catalogue. */
const ROWS: Family[][] = [['microsoft'], ['crm'], ['equipe', 'projet'], ['ouvert']];

export function Connectors() {
  const { can } = useSession();
  if (!can('admin.integrations'))
    return (
      <>
        <PageHeader title="Connecteurs" />
        <Body>
          <Empty title="Réservé à l’administration">Demandez à un administrateur de relier vos outils.</Empty>
        </Body>
      </>
    );
  return (
    <Routes>
      <Route index element={<Catalogue />} />
      <Route path="nouveau/:kind" element={<ByKind />} />
      <Route path=":id" element={<Existing />} />
      <Route path="*" element={<Navigate to="/connecteurs" replace />} />
    </Routes>
  );
}
const Mark = ({ kind, large }: { kind: ConnectorKind; large?: boolean }) => {
  const Icon = KIND_ICONS[kind];
  return (
    <span className={cx('flex shrink-0 items-center justify-center rounded-md bg-voile text-accent', large ? 'size-11' : 'size-9')} aria-hidden>
      <Icon size={large ? 22 : 18} strokeWidth={1.8} />
    </span>
  );
};
const Status = ({ value }: { value: ConnectionStatus }) => <Tag tone={TONE[value]}>{CONNECTION_STATUSES[value]}</Tag>;

function Catalogue() {
  const q = useApi<any>('/connecteurs', { refetchInterval: 60_000 });
  return (
    <>
      <PageHeader
        title="Connecteurs"
        intro="Ce que la plateforme lit et écrit dans vos autres outils. Chaque usage s’active séparément et se vérifie par un appel réel."
      />
      <Body className="space-y-6">
        <Loader query={q} lines={10}>
          {(d) => {
            const rows = d.connections as any[];
            return (
              <>
                {!d.ready && (
                  <Notice tone="attention" title="Aucune connexion ne peut s’activer ici">
                    {d.reason}
                  </Notice>
                )}
                {rows.length > 0 && (
                  <Card title="Connexions" count={rows.length} flush className="pb-1">
                    <ul className="liste">
                      {rows.map((k) => (
                        <li key={k.id} className="border-b border-filet">
                          <Link to={`/connecteurs/${k.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-fond">
                            <Mark kind={k.kind} />
                            <span className="min-w-0 flex-[1_1_14rem]">
                              <span className="block text-sm font-medium">{k.name}</span>
                              <span className="block truncate text-xs text-gris">
                                {CONNECTORS[k.kind as ConnectorKind].uses
                                  .filter((u) => k.uses.includes(u.key))
                                  .map((u) => u.label)
                                  .join(', ') || 'Aucun usage activé'}
                              </span>
                            </span>
                            <span className="w-52 text-xs text-gris">
                              {k.lastError ? (
                                <span className="line-clamp-2 text-critique">{k.lastError}</span>
                              ) : (
                                (last(k) ?? (k.links ? plural(k.links, 'objet relié', 'objets reliés') : ''))
                              )}
                            </span>
                            <Status value={k.status} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
                {ROWS.map((row) => {
                  const kinds = CONNECTOR_KINDS.filter((k) => row.includes(CONNECTORS[k].family)),
                    what = (k: ConnectorKind) => CONNECTORS[k].uses.map((u) => `${u.label}|${u.help}`).join(),
                    shared = kinds.length > 1 && kinds.every((k) => what(k) === what(kinds[0]!)) ? CONNECTORS[kinds[0]!].uses : null;
                  return (
                    <section key={row.join()} aria-label={listFr(row.map((f) => FAMILIES[f].label))}>
                      {row[0] !== 'microsoft' && (
                        <>
                          <h2>{listFr(row.map((f, i) => (i ? lcFirst(FAMILIES[f].label) : FAMILIES[f].label)))}</h2>
                          <p className="mb-3 text-sm text-gris">
                            {row.map((f) => FAMILIES[f].help).join('. ')}.{shared && ' Le même service avec chacun de ces outils :'}
                          </p>
                          {shared && (
                            <ul className="mb-4 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2 xl:grid-cols-3">
                              {shared.map((u) => (
                                <li key={u.key}>
                                  <span className="font-medium">{u.label}</span>
                                  <span className="block text-xs leading-5 text-gris">{u.help}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </>
                      )}
                      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {kinds.map((kind) => {
                          const def = CONNECTORS[kind],
                            own = rows.find((r) => r.kind === kind),
                            wide = def.uses.length > 3;
                          return (
                            <Card as="div" key={kind} className={cx('flex flex-col', wide && 'md:col-span-2 xl:col-span-3')}>
                              <div className="flex items-start gap-3.5">
                                <Mark kind={kind} large />
                                <div className="min-w-0">
                                  <h3 className="text-md">{def.name}</h3>
                                  <p className="mt-0.5 max-w-[80ch] text-sm text-gris">{def.summary}</p>
                                </div>
                              </div>
                              {!shared && (
                                <ul className={cx('mt-4 grid gap-x-8 gap-y-2.5 text-sm', wide && 'sm:grid-cols-2 xl:grid-cols-3')}>
                                  {def.uses.map((u) => (
                                    <li key={u.key}>
                                      <span className="font-medium">{u.label}</span>
                                      <span className="block text-xs leading-5 text-gris">{u.help}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                                {own && !def.many ? (
                                  <>
                                    <Status value={own.status} />
                                    <Button to={`/connecteurs/${own.id}`}>Ouvrir</Button>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-xs text-gris">
                                      {own ? plural(rows.filter((r) => r.kind === kind).length, 'connexion') : ''}
                                    </span>
                                    <Button icon={ArrowRight} to={`/connecteurs/nouveau/${kind}`}>
                                      {d.ready ? (own ? 'Ajouter' : 'Relier') : 'Voir la procédure'}
                                    </Button>
                                  </>
                                )}
                              </div>
                            </Card>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </>
            );
          }}
        </Loader>
      </Body>
    </>
  );
}
const last = (k: any): string | null => {
  const at = k.syncs
    .map((s: any) => s.lastRunAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  return at ? `Dernier échange le ${formatDateTime(at)}` : null;
};

/* ---------- Réglages ---------- */
interface Draft {
  name: string;
  settings: Record<string, any>;
  secrets: Record<string, string | null>;
  uses: Use[];
  events: EventKey[];
}
const initial = (kind: ConnectorKind) =>
  Object.fromEntries(
    CONNECTORS[kind].fields.filter((f) => f.type !== 'secret').map((f) => [f.key, f.type === 'correspondance' ? {} : (f.initial ?? '')]),
  );
const blank = (kind: ConnectorKind): Draft => ({
  name: CONNECTORS[kind].name,
  settings: initial(kind),
  secrets: {},
  uses: CONNECTORS[kind].uses.length === 1 ? [CONNECTORS[kind].uses[0]!.key] : [],
  events: [],
});
const from = (k: any): Draft => ({ name: k.name, settings: { ...initial(k.kind), ...k.settings }, secrets: {}, uses: k.uses, events: k.events });
/** Champs qui ont un sens pour les usages retenus ; le dépôt choisi décide entre site SharePoint et OneDrive. */
const shown = (kind: ConnectorKind, v: Draft, use?: Use) =>
  CONNECTORS[kind].fields.filter(
    (f) =>
      f.use === use &&
      !(kind === 'webhook' && f.key === 'signature') &&
      !(f.key === 'personne' && v.settings.depot !== 'onedrive') &&
      !(['site', 'bibliotheque'].includes(f.key) && kind === 'microsoft365' && v.settings.depot === 'onedrive'),
  );

/** Passer d'un connecteur à un autre repart d'un formulaire vierge. */
const ByKind = () => {
  const kind = useParams().kind as ConnectorKind;
  return CONNECTORS[kind] ? <Fresh key={kind} kind={kind} /> : <Navigate to="/connecteurs" replace />;
};
function Fresh({ kind }: { kind: ConnectorKind }) {
  const def = CONNECTORS[kind],
    q = useApi<any>('/connecteurs'),
    go = useNavigate(),
    [v, set] = useState<Draft>(() => blank(kind)),
    [once, setOnce] = useState<{ id: string; value: string; what: 'adresse' | 'signature' } | null>(null);
  const save = useAct(() => api.post<any>('/connecteurs', { kind, ...body(kind, v) }), {
    done: 'Connexion enregistrée',
    refresh: ['/connecteurs'],
    onDone: (r) =>
      r.address
        ? setOnce({ id: r.id, value: r.address, what: 'adresse' })
        : r.signature
          ? setOnce({ id: r.id, value: r.signature, what: 'signature' })
          : go(`/connecteurs/${r.id}`, { replace: true }),
  });
  return (
    <Loader page query={q} lines={9}>
      {(d) => (
        <>
          <PageHeader
            back={
              <Link to="/connecteurs" className="lien">
                Connecteurs
              </Link>
            }
            title={def.name}
            intro={def.summary}
          />
          <Body>
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
              <div className="space-y-5">
                {!d.ready && (
                  <Notice tone="attention" title="Consultation seule">
                    {d.reason}
                  </Notice>
                )}
                <Settings kind={kind} v={v} set={set} kept={[]} closed={!d.ready} />
                <Footer
                  kind={kind}
                  v={v}
                  kept={[]}
                  closed={!d.ready}
                  busy={save.isPending}
                  onSave={() => save.mutate()}
                  label="Enregistrer la connexion"
                />
              </div>
              <Steps kind={kind} />
            </div>
          </Body>
          {once && (
            <Secret
              title={once.what === 'adresse' ? 'Adresse d’entrée' : 'Clé de signature'}
              value={once.value}
              note={
                once.what === 'adresse'
                  ? 'Cette adresse vaut un mot de passe : copiez-la dans le système qui déposera les consultations. Elle ne sera plus affichée.'
                  : 'Copiez-la dans le système qui reçoit les appels : elle prouve qu’ils viennent d’ici. Elle ne sera plus affichée.'
              }
              onClose={() => go(`/connecteurs/${once.id}`, { replace: true })}
            />
          )}
        </>
      )}
    </Loader>
  );
}
const body = (kind: ConnectorKind, v: Draft) => ({
  name: v.name.trim(),
  settings: Object.fromEntries(CONNECTORS[kind].fields.filter((f) => f.type !== 'secret').map((f) => [f.key, v.settings[f.key] ?? ''])),
  secrets: v.secrets,
  uses: v.uses,
  events: v.events,
});

function Footer({
  kind,
  v,
  kept,
  closed,
  busy,
  onSave,
  label,
  changed = true,
}: {
  kind: ConnectorKind;
  v: Draft;
  kept: string[];
  closed: boolean;
  busy: boolean;
  onSave(): void;
  label: string;
  changed?: boolean;
}) {
  const def = CONNECTORS[kind],
    has = (k: string) => {
      const f = def.fields.find((x) => x.key === k);
      return f?.type === 'secret'
        ? k in v.secrets
          ? !!v.secrets[k]
          : kept.includes(k) || (kind === 'webhook' && k === 'signature')
        : !!v.settings[k];
    },
    missing = missingFields(kind, v.uses, has, (k) => v.settings[k] ?? '');
  return (
    <Card as="div" className="flex flex-wrap items-center justify-between gap-3 pt-5!">
      <p className="min-w-0 flex-[1_1_16rem] text-sm text-gris">
        {closed
          ? 'Les réglages s’enregistrent sur une installation serveur.'
          : !v.uses.length
            ? 'Activez au moins un usage.'
            : missing.length
              ? `Il manque : ${listFr(missing.map((f) => f.label.toLowerCase()))}. La connexion peut s’enregistrer et se compléter plus tard.`
              : changed
                ? 'Tout ce qui est nécessaire est renseigné. Un essai suivra l’enregistrement.'
                : 'Aucune modification en attente.'}
      </p>
      <Button kind="primaire" icon={Save} busy={busy} disabled={closed || !changed || v.name.trim().length < 2} onClick={onSave}>
        {label}
      </Button>
    </Card>
  );
}
function Settings({
  kind,
  v,
  set,
  kept,
  closed,
  checks = [],
  stages,
}: {
  kind: ConnectorKind;
  v: Draft;
  set(v: Draft): void;
  kept: string[];
  closed: boolean;
  checks?: Probe[];
  stages?: string[];
}) {
  const def = CONNECTORS[kind],
    several = def.uses.length > 1,
    put = (k: string, x: any) => set({ ...v, settings: { ...v.settings, [k]: x } }),
    one = (f: Setting) => (
      <Entry
        key={f.key}
        f={f}
        value={f.type === 'secret' ? (v.secrets[f.key] ?? '') : v.settings[f.key]}
        kept={kept.includes(f.key) && v.secrets[f.key] === undefined}
        closed={closed}
        stages={stages}
        onChange={(x) =>
          f.type === 'secret'
            ? set({ ...v, secrets: x ? { ...v.secrets, [f.key]: x } : Object.fromEntries(Object.entries(v.secrets).filter(([k]) => k !== f.key)) })
            : put(f.key, x)
        }
        need={f.required === true || (Array.isArray(f.required) && f.required.some((u) => v.uses.includes(u)))}
      />
    );
  const toggle = (u: Use, on: boolean) => set({ ...v, uses: on ? [...v.uses, u] : v.uses.filter((x) => x !== u) }),
    events = def.uses.some((u) => u.key === 'evenements');
  return (
    <>
      <Card title="Connexion">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom" hint={def.many ? 'Tel qu’il apparaît dans les workflows et l’historique.' : undefined}>
            {(id) => <Input id={id} value={v.name} maxLength={80} disabled={closed} onChange={(e) => set({ ...v, name: e.target.value })} />}
          </Field>
          {shown(kind, v).map(one)}
          {!several && def.uses.flatMap((u) => shown(kind, v, u.key)).map(one)}
        </div>
      </Card>
      {several && (
        <Card title="Usages" intro="Chaque usage demande son propre droit chez l’éditeur. N’accordez que ceux que vous activez.">
          <ul className="liste">
            {def.uses.map((u) => {
              const on = v.uses.includes(u.key),
                fields = shown(kind, v, u.key),
                check = checks.find((c) => c.use === u.key);
              return (
                <li key={u.key} className="border-b border-filet py-4 first:pt-1 last:pb-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {u.label}
                        {on && check && <Tag tone={check.ok ? 'succes' : 'critique'}>{check.ok ? 'Vérifié' : 'En échec'}</Tag>}
                      </p>
                      <p className="mt-0.5 max-w-[72ch] text-sm text-gris">{u.help}</p>
                      {u.grant && (
                        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-gris">
                          <KeyRound size={13} className="mt-0.5 shrink-0" aria-hidden />
                          <span>{u.grant}</span>
                        </p>
                      )}
                    </div>
                    <Switch hidden label={u.label} checked={on} onChange={(x) => toggle(u.key, x)} />
                  </div>
                  {on && fields.length > 0 && <div className="mt-4 grid gap-4 rounded-md bg-fond p-4 sm:grid-cols-2">{fields.map(one)}</div>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {events && <Events v={v} set={set} closed={closed} />}
    </>
  );
}
function Entry({
  f,
  value,
  onChange,
  kept,
  closed,
  need,
  stages,
}: {
  f: Setting;
  value: any;
  onChange(v: any): void;
  kept: boolean;
  closed: boolean;
  need: boolean;
  stages?: string[];
}) {
  if (f.type === 'correspondance')
    return (
      <div className="sm:col-span-2">
        <p className="text-sm font-medium">{f.label}</p>
        <p className="mb-3 text-xs text-gris">
          {f.help}
          {stages?.length ? ` Étapes lues dans le CRM : ${stages.join(', ')}.` : ''}
        </p>
        {stages && (
          <datalist id={`etapes-${f.key}`}>
            {stages.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(CRM_MOMENTS).map(([k, l]) => (
            <Field key={k} label={l} optional>
              {(id) => (
                <Input
                  id={id}
                  disabled={closed}
                  list={stages ? `etapes-${f.key}` : undefined}
                  value={value?.[k] ?? ''}
                  maxLength={120}
                  onChange={(e) => onChange({ ...value, [k]: e.target.value })}
                />
              )}
            </Field>
          ))}
        </div>
      </div>
    );
  return (
    <Field label={f.label} hint={f.help} optional={!need && f.type !== 'choix'}>
      {(id) =>
        f.type === 'choix' ? (
          <Select id={id} disabled={closed} value={value || f.initial || ''} onChange={(e) => onChange(e.target.value)} options={f.options!} />
        ) : (
          <Input
            id={id}
            disabled={closed}
            type={f.type === 'secret' ? 'password' : f.type === 'adresse' ? 'url' : f.type === 'courriel' ? 'email' : 'text'}
            autoComplete={f.type === 'secret' ? 'new-password' : 'off'}
            spellCheck={false}
            value={value ?? ''}
            placeholder={kept ? 'Enregistré. Saisir pour remplacer' : f.example}
            onChange={(e) => onChange(e.target.value)}
          />
        )
      }
    </Field>
  );
}
const GROUPS: [string, string][] = [
  ['affaire', 'Affaires'],
  ['document', 'Documents'],
  ['analyse', 'Analyse'],
  ['tache', 'Tâches'],
  ['livrable', 'Livrables'],
  ['validation', 'Validations'],
  ['offre', 'Offres'],
];
function Events({ v, set, closed }: { v: Draft; set(v: Draft): void; closed: boolean }) {
  const all = v.events.length === EVENT_KEYS.length;
  return (
    <Card
      title="Annonces envoyées"
      count={v.events.length}
      intro="Chaque annonce part au moment où l’événement s’inscrit au journal, avec le nom de l’affaire et celui de la personne."
      actions={
        <Button small disabled={closed} onClick={() => set({ ...v, events: all ? [] : [...EVENT_KEYS] })}>
          {all ? 'Tout décocher' : 'Tout cocher'}
        </Button>
      }
    >
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {GROUPS.map(([k, label]) => (
          <fieldset key={k}>
            <legend className="mb-2 text-xs font-bold">{label}</legend>
            <div className="space-y-2.5">
              {EVENT_KEYS.filter((e) => e.startsWith(`${k}.`)).map((e) => (
                <Checkbox
                  key={e}
                  disabled={closed}
                  label={EVENTS[e].label}
                  hint={EVENTS[e].help}
                  checked={v.events.includes(e)}
                  onChange={() => set({ ...v, events: v.events.includes(e) ? v.events.filter((x) => x !== e) : [...v.events, e] })}
                />
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </Card>
  );
}
function Steps({ kind }: { kind: ConnectorKind }) {
  const def = CONNECTORS[kind];
  return (
    <Card title="Mise en place" className="xl:sticky xl:top-4">
      <ol className="space-y-4">
        {def.steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span
              className="chiffres flex size-6 shrink-0 items-center justify-center rounded-full bg-voile text-xs font-bold text-accent"
              aria-hidden
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">{s.title}</p>
              <p className="mt-0.5 text-sm leading-5 break-words text-gris">{s.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      {def.doc && (
        <a href={def.doc.url} target="_blank" rel="noreferrer" className="lien mt-5 inline-flex items-center gap-1.5 text-sm">
          {def.doc.label}
          <ExternalLink size={14} aria-hidden />
        </a>
      )}
    </Card>
  );
}

/* ---------- Une connexion ---------- */
function Existing() {
  const { id = '' } = useParams(),
    q = useApi<any>('/connecteurs', { refetchInterval: 15_000 });
  return (
    <Loader page query={q} lines={10}>
      {(d) => {
        const k = d.connections.find((x: any) => x.id === id);
        return k ? <One key={k.id} k={k} ready={d.ready} reason={d.reason} /> : <Navigate to="/connecteurs" replace />;
      }}
    </Loader>
  );
}
function One({ k, ready, reason }: { k: any; ready: boolean; reason: string | null }) {
  const kind = k.kind as ConnectorKind,
    def = CONNECTORS[kind],
    go = useNavigate(),
    ask = useAsk(),
    { can } = useSession(),
    base = useMemo(() => from(k), [k.updatedAt]),
    [v, set] = useState<Draft>(base),
    [sign, setSign] = useState<string | null>(null),
    [people, setPeople] = useState(false);
  useEffect(() => set(base), [base]);
  const changed = JSON.stringify(v) !== JSON.stringify(base),
    idle = k.status === 'suspendue',
    runs = def.uses.filter((u) => u.runs && k.uses.includes(u.key)),
    crm = def.family === 'crm' && k.status === 'operationnelle',
    stages = useApi<string[]>(crm ? `/connecteurs/${k.id}/etapes` : null, { retry: false, staleTime: 600_000 });
  const test = useAct(() => api.post<any>(`/connecteurs/${k.id}/essai`), {
    done: (r) => {
      const ok = r.checks.filter((c: Probe) => c.ok).length;
      return ok === r.checks.length ? 'Essai réussi' : `${ok} usage${ok > 1 ? 's' : ''} sur ${r.checks.length} répond${ok > 1 ? 'ent' : ''}`;
    },
    refresh: ['/connecteurs'],
  });
  const save = useAct((x: any) => api.patch<any>(`/connecteurs/${k.id}`, x ?? body(kind, v)), {
      done: 'Réglages enregistrés',
      refresh: ['/connecteurs'],
      onDone: (r) => {
        if (r.signature) setSign(r.signature);
      },
    }),
    state = useAct((active: boolean) => api.post(`/connecteurs/${k.id}/etat`, { active }), {
      done: (_r, a) => (a ? 'Connexion réactivée, à essayer' : 'Connexion suspendue'),
      refresh: ['/connecteurs'],
    }),
    drop = useAct(() => api.del(`/connecteurs/${k.id}`), {
      done: 'Connexion supprimée',
      refresh: ['/connecteurs'],
      onDone: () => go('/connecteurs'),
    });
  return (
    <>
      <PageHeader
        back={
          <Link to="/connecteurs" className="lien">
            Connecteurs
          </Link>
        }
        title={k.name}
        intro={
          <span className="flex flex-wrap items-center gap-2">
            <Status value={k.status} />
            <span>
              {[k.name !== def.name && def.name, k.links > 0 && plural(k.links, 'objet relié', 'objets reliés')].filter(Boolean).join(', ')}
            </span>
          </span>
        }
        actions={
          <>
            {k.uses.includes('annuaire') && can('admin.utilisateurs') && k.status === 'operationnelle' && (
              <Button icon={UserPlus} onClick={() => setPeople(true)}>
                Ouvrir des comptes
              </Button>
            )}
            <Menu
              label="Plus"
              items={[
                kind === 'webhook' && {
                  label: 'Renouveler la clé de signature',
                  icon: RotateCcw,
                  run: () =>
                    void ask({
                      title: 'Renouveler la clé de signature',
                      action: 'Renouveler',
                      body: 'Le système qui reçoit les appels refusera les suivants jusqu’à ce que la nouvelle clé y soit copiée.',
                    }).then((x) => {
                      if (x !== null) save.mutate({ secrets: { signature: null } });
                    }),
                },
                idle
                  ? { label: 'Réactiver', icon: Play, run: () => state.mutate(true) }
                  : { label: 'Suspendre', icon: Pause, run: () => state.mutate(false) },
                {
                  label: 'Supprimer',
                  icon: Trash2,
                  danger: true,
                  run: () =>
                    void ask({
                      title: `Supprimer « ${k.name} »`,
                      action: 'Supprimer',
                      danger: true,
                      body: `Les réglages, les secrets et l’historique sont effacés.${k.links ? ` Les liens vers ${plural(k.links, 'objet externe', 'objets externes')} aussi ; rien n’est supprimé chez l’éditeur.` : ''}`,
                    }).then((x) => {
                      if (x !== null) drop.mutate();
                    }),
                },
              ]}
            />
            <Button
              kind="primaire"
              icon={PlugZap}
              busy={test.isPending}
              disabled={!ready || idle || changed || k.status === 'a_configurer'}
              title={changed ? 'Enregistrez d’abord les réglages' : undefined}
              onClick={() => test.mutate()}
            >
              {test.isPending ? 'Essai en cours' : 'Essayer'}
            </Button>
          </>
        }
      />
      <Body>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="space-y-5">
            {!ready && (
              <Notice tone="attention" title="Consultation seule">
                {reason}
              </Notice>
            )}
            {idle && <Notice title="Connexion suspendue">Rien n’est lu ni envoyé. Les réglages sont conservés.</Notice>}
            <Card
              title="Dernier essai"
              actions={k.checkedAt && k.checks.length > 0 && <span className="text-xs text-gris">{formatDateTime(k.checkedAt)}</span>}
            >
              {k.checks.length ? (
                <ul className="space-y-3">
                  {(k.checks as Probe[]).map((c, i) => (
                    <li key={c.use ?? i} className="flex items-start gap-2.5 text-sm">
                      {c.ok ? (
                        <Check size={17} strokeWidth={2.4} className="mt-0.5 shrink-0 text-succes" aria-label="Réussi" />
                      ) : (
                        <CircleAlert size={17} className="mt-0.5 shrink-0 text-critique" aria-label="En échec" />
                      )}
                      <span className="min-w-0">
                        <span className="font-medium">{c.label}</span>
                        <span className="block text-gris">{c.message}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-start gap-2.5 text-sm text-gris">
                  <CircleDashed size={17} className="mt-0.5 shrink-0" aria-hidden />
                  {k.status === 'a_configurer'
                    ? 'Complétez les réglages, puis lancez un essai.'
                    : 'Aucun essai depuis la dernière modification. Rien ne part ni n’arrive tant qu’un essai n’a pas réussi.'}
                </p>
              )}
            </Card>
            {runs.length > 0 && <Rhythm k={k} uses={runs} closed={!ready || k.status !== 'operationnelle'} />}
            <Settings kind={kind} v={v} set={set} kept={k.secrets} closed={!ready} checks={k.checks} stages={stages.data} />
            <Footer
              kind={kind}
              v={v}
              kept={k.secrets}
              closed={!ready}
              busy={save.isPending}
              changed={changed}
              label="Enregistrer"
              onSave={() => save.mutate(undefined)}
            />
            <History k={k} syncs={runs.length > 0} sends={k.uses.includes('evenements')} />
          </div>
          <Steps kind={kind} />
        </div>
      </Body>
      {sign && (
        <Secret
          title="Nouvelle clé de signature"
          value={sign}
          note="Copiez-la dans le système qui reçoit les appels. Elle ne sera plus affichée."
          onClose={() => setSign(null)}
        />
      )}
      {people && <DirectoryDrawer id={k.id} onClose={() => setPeople(false)} />}
    </>
  );
}
function Rhythm({ k, uses, closed }: { k: any; uses: { key: Use; label: string }[]; closed: boolean }) {
  const pace = useAct((x: { use: Use; every: number | null }) => api.put(`/connecteurs/${k.id}/rythmes/${x.use}`, { every: x.every }), {
      done: 'Rythme enregistré',
      refresh: ['/connecteurs'],
    }),
    run = useAct((u: Use) => api.post(`/connecteurs/${k.id}/synchronisations/${u}`), { done: 'Synchronisation lancée', refresh: ['/connecteurs'] });
  return (
    <Card title="Synchronisations">
      <Scroll>
        <table className="grille min-w-[40rem]">
          <thead>
            <tr>
              <th>Usage</th>
              <th className="w-56">Rythme</th>
              <th>Dernière</th>
              <th>Prochaine</th>
              <th className="w-28" />
            </tr>
          </thead>
          <tbody>
            {uses.map((u) => {
              const s = k.syncs.find((x: any) => x.task === u.key);
              return (
                <tr key={u.key}>
                  <td data-titre className="font-medium">
                    {u.label}
                  </td>
                  <td>
                    <Select
                      aria-label={`Rythme, ${u.label}`}
                      disabled={closed}
                      value={s?.every ? String(s.every) : ''}
                      onChange={(e) => pace.mutate({ use: u.key, every: e.target.value ? Number(e.target.value) : null })}
                      options={
                        s?.every && !RHYTHMS.some(([m]) => m === String(s.every))
                          ? [...RHYTHMS, [String(s.every), `Toutes les ${s.every} minutes`]]
                          : RHYTHMS
                      }
                    />
                  </td>
                  <td className="chiffres text-gris">
                    {s?.lastRunAt ? (
                      <>
                        {formatDateTime(s.lastRunAt)}
                        {s.lastStatus && s.lastStatus !== 'terminee' && (
                          <Tag tone={RUN_TONE[s.lastStatus]} className="ml-2">
                            {(RUN_OUTCOMES as Record<string, string>)[s.lastStatus]}
                          </Tag>
                        )}
                      </>
                    ) : (
                      'Jamais'
                    )}
                  </td>
                  <td className="chiffres text-gris">{s?.nextRunAt && !closed ? formatDateTime(s.nextRunAt) : ''}</td>
                  <td className="text-right">
                    <Button
                      small
                      icon={RefreshCw}
                      disabled={closed}
                      busy={run.isPending && run.variables === u.key}
                      onClick={() => run.mutate(u.key)}
                    >
                      Lancer
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Scroll>
    </Card>
  );
}
function History({ k, syncs, sends }: { k: any; syncs: boolean; sends: boolean }) {
  const [tab, setTab] = useState<'echanges' | 'envois'>(syncs ? 'echanges' : 'envois'),
    q = useApi<any>(syncs || sends ? `/connecteurs/${k.id}/historique` : null, { refetchInterval: 15_000 }),
    again = useAct((e: string) => api.post(`/connecteurs/${k.id}/envois/${e}/reprise`), { done: 'Envoi repris', refresh: ['/connecteurs'] }),
    [open, setOpen] = useState<string | null>(null),
    label = (t: string) => CONNECTORS[k.kind as ConnectorKind].uses.find((u) => u.key === t)?.label ?? t;
  if (!syncs && !sends) return null;
  return (
    <Card
      title="Historique"
      actions={
        syncs &&
        sends && (
          <Segmented<'echanges' | 'envois'>
            label="Historique affiché"
            value={tab}
            onChange={setTab}
            options={[
              ['echanges', 'Synchronisations'],
              ['envois', 'Annonces'],
            ]}
          />
        )
      }
    >
      <Loader query={q} lines={4}>
        {(d) =>
          tab === 'echanges' ? (
            d.runs.length ? (
              <Scroll>
                <table className="grille min-w-[44rem]">
                  <thead>
                    <tr>
                      <th>Début</th>
                      <th>Usage</th>
                      <th>Résultat</th>
                      <th>Échanges</th>
                      <th>Déclenchement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.runs.map((r: any) => (
                      <Lines key={r.id} open={open === r.id} lines={r.lines}>
                        <tr>
                          <td className="chiffres whitespace-nowrap">{formatDateTime(r.startedAt)}</td>
                          <td data-titre className="font-medium">
                            {r.lines.length ? (
                              <button
                                type="button"
                                className="lien text-left"
                                aria-expanded={open === r.id}
                                onClick={() => setOpen(open === r.id ? null : r.id)}
                              >
                                {label(r.task)}
                              </button>
                            ) : (
                              label(r.task)
                            )}
                          </td>
                          <td>
                            <Tag tone={RUN_TONE[r.status]}>{(RUN_OUTCOMES as Record<string, string>)[r.status]}</Tag>
                            {r.message && <span className="mt-1 block text-xs text-gris">{r.message}</span>}
                          </td>
                          <td className="chiffres text-gris">
                            {[
                              [r.readCount, 'lu'],
                              [r.createdCount, 'créé'],
                              [r.updatedCount, 'mis à jour'],
                              [r.failedCount, 'refusé'],
                            ]
                              .filter(([n]) => (n as number) > 0)
                              .map(([n, w]) => `${n} ${w === 'mis à jour' ? w : `${w}${(n as number) > 1 ? 's' : ''}`}`)
                              .join(', ') || 'Rien de nouveau'}
                          </td>
                          <td>
                            {r.requester ? (
                              <Person person={r.requester} small />
                            ) : (
                              <span className="text-gris">{r.trigger === 'workflow' ? 'Workflow' : 'Programmé'}</span>
                            )}
                          </td>
                        </tr>
                      </Lines>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            ) : (
              <p className="text-sm text-gris">Aucune synchronisation pour l’instant.</p>
            )
          ) : d.deliveries.length ? (
            <Scroll>
              <table className="grille min-w-[46rem]">
                <thead>
                  <tr>
                    <th>Envoyée le</th>
                    <th>Annonce</th>
                    <th>État</th>
                    <th>Réponse</th>
                    <th className="w-28" />
                  </tr>
                </thead>
                <tbody>
                  {d.deliveries.map((x: any) => (
                    <tr key={x.id}>
                      <td className="chiffres whitespace-nowrap">{formatDateTime(x.createdAt)}</td>
                      <td data-titre>
                        <span className="font-medium">{EVENTS[x.event as EventKey]?.label ?? x.event}</span>
                        <span className="block text-xs text-gris">{x.summary}</span>
                      </td>
                      <td>
                        <Tag tone={SENT[x.status]![1]}>{SENT[x.status]![0]}</Tag>
                      </td>
                      <td className="text-xs text-gris">
                        {x.responseStatus ? `Code ${x.responseStatus}` : ''}
                        {x.durationMs ? `, ${x.durationMs} ms` : ''}
                        {x.status !== 'livree' && x.responseExcerpt ? <span className="block">{x.responseExcerpt}</span> : ''}
                        {x.attempts > 1 ? <span className="block">{x.attempts} tentatives</span> : ''}
                      </td>
                      <td className="text-right">
                        {x.status === 'echec' && (
                          <Button small icon={RotateCcw} onClick={() => again.mutate(x.id)}>
                            Reprendre
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          ) : (
            <p className="text-sm text-gris">Aucune annonce envoyée pour l’instant.</p>
          )
        }
      </Loader>
    </Card>
  );
}
/** Détail ligne à ligne d'une synchronisation, replié sous sa ligne. */
const Lines = ({ children, open, lines }: { children: React.ReactNode; open: boolean; lines: { ok: boolean; text: string }[] }) => (
  <>
    {children}
    {open && (
      <tr>
        <td colSpan={5} className="bg-fond">
          <ul className="space-y-1.5 py-1 text-xs">
            {lines.map((l, i) => (
              <li key={i} className={cx(!l.ok && 'text-critique')}>
                {l.text}
              </li>
            ))}
          </ul>
        </td>
      </tr>
    )}
  </>
);
