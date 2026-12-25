/** Briques communes aux trois niveaux de tableau de bord : période, filtres, détail derrière un chiffre. */
import { CalendarDays, Download, Info, SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { addDays, addMonths, countdown, formatDay, today, type Day } from '@shared/dates.ts';
import { AFFAIR_STATES, OUTCOMES, SERVICE_TYPES } from '@shared/domain.ts';
import { EXPORT_RIGHT, EXPORTS, FORMATS, type ExportKey } from '@shared/exports.ts';
import { euros, pct, plural } from '@shared/format.ts';
import { unpriced } from '@shared/stake.ts';
import { qs } from '../lib/api.ts';
import { useApi, useDownload, useSession } from '../lib/hooks.tsx';
import {
  Avatar,
  Button,
  Chip,
  Count,
  cx,
  Drawer,
  Field,
  Health,
  Input,
  Menu,
  Meter,
  Modal,
  outcomeTone,
  Priority,
  Scroll,
  Select,
  Tag,
  type MenuItem,
} from '../ui/index.tsx';

const PERIODS = {
  '30j': '30 derniers jours',
  '90j': '3 derniers mois',
  '6m': '6 derniers mois',
  '12m': '12 derniers mois',
  annee: 'Année en cours',
} as const;
type Period = keyof typeof PERIODS | 'libre';
const rangeOf = (p: Period, now: Day): { du: Day; au: Day } =>
  p === '30j'
    ? { du: addDays(now, -29), au: now }
    : p === '90j'
      ? { du: addDays(addMonths(now, -3), 1), au: now }
      : p === '6m'
        ? { du: addDays(addMonths(now, -6), 1), au: now }
        : p === 'annee'
          ? { du: `${now.slice(0, 4)}-01-01`, au: now }
          : { du: addDays(addMonths(now, -12), 1), au: now };
export const FILTERS = ['division', 'activite', 'commercial', 'client', 'type'] as const;
const NAMES: Record<(typeof FILTERS)[number], string> = {
  division: 'Division',
  activite: 'Activité',
  commercial: 'Commercial',
  client: 'Client',
  type: 'Type d’offre',
};
/** Période et filtres vivent dans l'adresse : une vue filtrée se partage par son lien. */
export function useBoardFilters() {
  const [p, set] = useSearchParams(),
    key = (p.get('periode') ?? '12m') as Period,
    r = key === 'libre' && p.get('du') && p.get('au') ? { du: p.get('du')!, au: p.get('au')! } : rangeOf(key, today()),
    put = (v: Record<string, string | null>) =>
      set(
        (x) => {
          for (const [k, w] of Object.entries(v))
            if (w) x.set(k, w);
            else x.delete(k);
          return x;
        },
        { replace: true },
      );
  const chosen = Object.fromEntries(FILTERS.map((k) => [k, p.get(k)]).filter(([, v]) => v)) as Record<string, string>;
  return {
    period: key,
    ...r,
    chosen,
    put,
    query: qs({ du: r.du, au: r.au, ...chosen }),
    label: key === 'libre' ? `du ${formatDay(r.du, 'court')} au ${formatDay(r.au, 'court')}` : PERIODS[key as '12m'],
  };
}
export type BoardFilters = ReturnType<typeof useBoardFilters>;
export function PeriodMenu({ f }: { f: BoardFilters }) {
  const [free, set] = useState(false),
    [v, put] = useState({ du: f.du, au: f.au });
  return (
    <>
      <Menu
        lead={CalendarDays}
        label={f.period === 'libre' ? `${formatDay(f.du, 'court')} au ${formatDay(f.au, 'court')}` : f.label}
        items={[
          ...Object.entries(PERIODS).map(([k, label]) => ({ label, run: () => f.put({ periode: k === '12m' ? null : k, du: null, au: null }) })),
          {
            label: 'Choisir les dates',
            run: () => {
              put({ du: f.du, au: f.au });
              set(true);
            },
          },
        ]}
      />
      <Modal
        open={free}
        onClose={() => set(false)}
        title="Période"
        footer={
          <>
            <Button onClick={() => set(false)}>Annuler</Button>
            <Button
              kind="primaire"
              disabled={!v.du || !v.au || v.au < v.du}
              onClick={() => {
                f.put({ periode: 'libre', du: v.du, au: v.au });
                set(false);
              }}
            >
              Appliquer la période
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Du">
            {(id) => <Input id={id} type="date" value={v.du} max={v.au} onChange={(e) => put({ ...v, du: e.target.value })} />}
          </Field>
          <Field label="Au">
            {(id) => <Input id={id} type="date" value={v.au} min={v.du} onChange={(e) => put({ ...v, au: e.target.value })} />}
          </Field>
        </div>
      </Modal>
    </>
  );
}
export function FilterButton({ f, only }: { f: BoardFilters; only?: readonly (typeof FILTERS)[number][] }) {
  const { refs, can } = useSession(),
    [open, set] = useState(false),
    opener = useRef<HTMLButtonElement>(null),
    clients = useApi<any[]>((open || f.chosen.client) && can('client.voir') ? '/clients' : null, { staleTime: 60_000 }),
    n = Object.keys(f.chosen).length,
    show = (k: (typeof FILTERS)[number]) => !only || only.includes(k),
    sellers = refs.people.filter((p) => p.roles.includes('commercial'));
  const names: Record<string, string | undefined> = {
    division: refs.divisions.find((d) => d.id === f.chosen.division)?.name,
    activite: refs.activities.find((d) => d.id === f.chosen.activite)?.name,
    commercial: refs.people.find((d) => d.id === f.chosen.commercial)?.lastName,
    type: SERVICE_TYPES[f.chosen.type as 'mco'],
    client: clients.data?.find((c) => c.id === f.chosen.client)?.name ?? 'Client',
  };
  return (
    <>
      {Object.keys(f.chosen)
        .filter((k) => show(k as 'type'))
        .map((k) => (
          <Chip
            key={k}
            name={NAMES[k as 'type']}
            value={names[k] ?? ''}
            onRemove={() => {
              f.put({ [k]: null });
              opener.current?.focus();
            }}
          />
        ))}
      <Button ref={opener} icon={SlidersHorizontal} aria-haspopup="dialog" onClick={() => set(true)}>
        Filtrer{n > 0 && <Count value={n} />}
      </Button>
      <Drawer
        open={open}
        onClose={() => set(false)}
        label="Filtres"
        title={<h2 className="text-lg">Filtrer le tableau de bord</h2>}
        footer={
          <>
            <Button onClick={() => f.put(Object.fromEntries(FILTERS.map((k) => [k, null])))} disabled={!n}>
              Effacer les filtres
            </Button>
            <Button kind="primaire" onClick={() => set(false)}>
              Voir le résultat
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {show('division') && refs.divisions.length > 1 && (
            <Field label="Division">
              {(id) => (
                <Select
                  id={id}
                  empty="Toutes"
                  value={f.chosen.division ?? ''}
                  onChange={(e) => f.put({ division: e.target.value || null })}
                  options={refs.divisions.map((d) => [d.id, d.name])}
                />
              )}
            </Field>
          )}
          {show('activite') && (
            <Field label="Activité mobilisée">
              {(id) => (
                <Select
                  id={id}
                  empty="Toutes"
                  value={f.chosen.activite ?? ''}
                  onChange={(e) => f.put({ activite: e.target.value || null })}
                  options={refs.activities.map((d) => [d.id, d.name])}
                />
              )}
            </Field>
          )}
          {show('commercial') && (
            <Field label="Commercial">
              {(id) => (
                <Select
                  id={id}
                  empty="Tous"
                  value={f.chosen.commercial ?? ''}
                  onChange={(e) => f.put({ commercial: e.target.value || null })}
                  options={sellers.map((d) => [d.id, `${d.lastName} ${d.firstName}`])}
                />
              )}
            </Field>
          )}
          {show('client') && can('client.voir') && (
            <Field label="Client">
              {(id) => (
                <Select
                  id={id}
                  empty="Tous"
                  value={f.chosen.client ?? ''}
                  onChange={(e) => f.put({ client: e.target.value || null })}
                  options={(clients.data ?? []).map((d) => [d.id, d.name])}
                />
              )}
            </Field>
          )}
          {show('type') && (
            <Field label="Type d’offre">
              {(id) => (
                <Select
                  id={id}
                  empty="Tous"
                  value={f.chosen.type ?? ''}
                  onChange={(e) => f.put({ type: e.target.value || null })}
                  options={SERVICE_TYPES}
                />
              )}
            </Field>
          )}
        </div>
      </Drawer>
    </>
  );
}
export function ExportMenu({
  document,
  query = '',
  path,
}: {
  document: ExportKey;
  query?: string;
  /** Chemin d'un document d'affaire. */ path?: string;
}) {
  const { can } = useSession(),
    d = EXPORTS[document],
    open = (d.own || can(EXPORT_RIGHT)) && (path ? true : !d.permission || can(...d.permission)),
    save = useDownload(),
    NAMES = {
      pdf: ['Rapport PDF', 'À lire ou à imprimer'],
      pptx: ['Présentation PowerPoint', 'Graphiques modifiables, une idée par page'],
      docx: ['Document Word', 'À compléter'],
      xlsx: ['Classeur Excel', 'Toutes les lignes, une feuille par sujet'],
      csv: ['Fichier CSV', 'Pour un autre logiciel'],
    } as const;
  return open ? (
    <Menu
      lead={Download}
      label="Exporter"
      items={d.formats.map((x) => ({
        label: NAMES[x][0],
        hint: NAMES[x][1],
        run: () => void save(`${path ?? `/exports/${document}`}${query ? `${query}&` : '?'}format=${x}`),
      }))}
    />
  ) : null;
}
/** Rapports d'une affaire, tous formats confondus : un seul bouton par rubrique. */
export function ReportsMenu({ base, documents, extra = [] }: { base: string; documents: ExportKey[]; extra?: MenuItem[] }) {
  const save = useDownload(),
    { can } = useSession();
  if (!can(EXPORT_RIGHT)) return null;
  return (
    <Menu
      lead={Download}
      label="Exporter"
      items={[
        ...documents.flatMap((k) =>
          EXPORTS[k].formats.map((x) => ({
            label: `${EXPORTS[k].label}, ${FORMATS[x].label}`,
            run: () => void save(`${base}/rapports/${k}?format=${x}`),
          })),
        ),
        ...extra,
      ]}
    />
  );
}
/** Définition de chaque chiffre : ce qu'il compte et ce qu'il laisse de côté. */
export function Definitions({ items }: { items: [string, string][] }) {
  const [open, set] = useState(false);
  return (
    <>
      <Button icon={Info} onClick={() => set(true)}>
        Définitions
      </Button>
      <Drawer open={open} onClose={() => set(false)} label="Définitions" title={<h2 className="text-lg">Ce que compte chaque chiffre</h2>}>
        <dl className="space-y-3.5">
          {items.map(([k, v]) => (
            <div key={k}>
              <dt className="text-sm font-medium">{k}</dt>
              <dd className="mt-0.5 text-sm text-pretty text-gris">{v}</dd>
            </div>
          ))}
        </dl>
      </Drawer>
    </>
  );
}

/* ---------- Ce que compte un chiffre ---------- */
export interface Pick {
  title: string;
  rows: any[];
  note?: string;
}
export function AffairsDetail({
  pick,
  onClose,
  seePrice,
  chances,
}: {
  pick: Pick | null;
  onClose(): void;
  seePrice: boolean;
  chances?: Map<string, any>;
}) {
  return (
    <Drawer
      wide
      open={!!pick}
      onClose={onClose}
      label={pick?.title ?? 'Détail'}
      title={
        <>
          <h2 className="text-lg">{pick?.title}</h2>
          <p className="mt-0.5 text-sm text-gris">
            {plural(pick?.rows.length ?? 0, 'affaire')}
            {pick?.note ? `. ${pick.note}` : ''}
          </p>
        </>
      }
    >
      {pick &&
        (pick.rows.length ? (
          <Scroll>
            <table className="grille">
              <thead>
                <tr>
                  <th>Affaire</th>
                  <th>Étape</th>
                  <th>Remise</th>
                  {chances && <th className="num">Chances</th>}
                  {seePrice && <th className="num">Montant</th>}
                </tr>
              </thead>
              <tbody>
                {pick.rows.map((a) => {
                  const f = chances?.get(a.id);
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link to={`/affaires/${a.id}`} className="font-medium text-accent hover:underline">
                          {a.name}
                        </Link>
                        <span className="block text-xs text-gris">
                          {a.client}, {a.reference}
                        </span>
                      </td>
                      <td>
                        {a.outcome ? (
                          <Tag tone={outcomeTone(a.outcome)}>{OUTCOMES[a.outcome as 'gagnee']}</Tag>
                        ) : a.state !== 'active' ? (
                          <Tag tone="attention">{AFFAIR_STATES[a.state as 'suspendue']}</Tag>
                        ) : (
                          a.stepLabel
                        )}
                      </td>
                      <td className="whitespace-nowrap">{a.dueAt ? formatDay(a.dueAt, 'court') : 'À fixer'}</td>
                      {chances && <td className="num">{f?.probability === null || !f ? '' : pct(f.probability)}</td>}
                      {seePrice && (
                        <td className="num">
                          {(a.awarded ?? a.amount ?? a.budget) ? (
                            <>
                              {euros(a.awarded ?? a.amount ?? a.budget)}
                              {a.awarded === null && a.amount === null && <span className="block text-xs text-gris">budget du client</span>}
                            </>
                          ) : (
                            <span className="text-gris">{unpriced(a.consultationType)}</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Scroll>
        ) : (
          <p className="text-sm text-gris">Aucune affaire dans cette période.</p>
        ))}
    </Drawer>
  );
}
export function TasksDetail({ pick, onClose }: { pick: Pick | null; onClose(): void }) {
  return (
    <Drawer
      wide
      open={!!pick}
      onClose={onClose}
      label={pick?.title ?? 'Détail'}
      title={
        <>
          <h2 className="text-lg">{pick?.title}</h2>
          <p className="mt-0.5 text-sm text-gris">
            {plural(pick?.rows.length ?? 0, 'tâche')}
            {pick?.note ? `. ${pick.note}` : ''}
          </p>
        </>
      }
    >
      {pick && (pick.rows.length ? <TaskRows rows={pick.rows} /> : <p className="text-sm text-gris">Aucune tâche.</p>)}
    </Drawer>
  );
}
export const lateOf = (t: any) => !!t.dueOn && t.dueOn < today() && !['validee', 'a_valider'].includes(t.status);
export const TASK_TONE: Record<string, { label: string; tone: 'neutre' | 'info' | 'succes' | 'attention' | 'critique' | 'bleu' }> = {
  a_faire: { label: 'À faire', tone: 'neutre' },
  en_cours: { label: 'En cours', tone: 'info' },
  bloquee: { label: 'Bloquée', tone: 'critique' },
  a_valider: { label: 'À valider', tone: 'attention' },
  validee: { label: 'Validée', tone: 'succes' },
  annulee: { label: 'Annulée', tone: 'neutre' },
};
export const TaskRows = ({
  rows,
  own,
}: {
  rows: any[];
  /** Les tâches d'une seule personne : la colonne du responsable disparaît. */ own?: boolean;
}) => (
  <Scroll>
    <table className="grille">
      <thead>
        <tr>
          <th>Tâche</th>
          <th>Affaire</th>
          {!own && <th>Responsable</th>}
          <th>Échéance</th>
          <th className="w-28">Avancement</th>
          <th>Statut</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id}>
            <td>
              <span className="flex items-start gap-2">
                <Priority value={t.priority} />
                <span>
                  <Link to={`/affaires/${t.affairId}/taches?tache=${t.id}`} className="font-medium text-accent hover:underline">
                    {t.title}
                  </Link>
                  <span className="block text-xs text-gris">
                    {[t.activity ? (t.activity.name ?? t.activity) : 'Pilotage de l’offre', t.blockedReason].filter(Boolean).join('. ')}
                  </span>
                </span>
              </span>
            </td>
            <td>
              {t.affair}
              <span className="block text-xs text-gris">{t.client}</span>
            </td>
            {!own && (
              <td>
                {t.assignee ? (
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <Avatar person={t.assignee} size="sm" />
                    {t.assignee.firstName} {t.assignee.lastName}
                  </span>
                ) : (
                  <span className="text-attention-texte">À attribuer</span>
                )}
              </td>
            )}
            <td className="whitespace-nowrap">
              {t.dueOn ? formatDay(t.dueOn, 'court') : 'Sans date'}
              {t.dueOn && t.status !== 'validee' && (
                <span className={cx('block text-xs', lateOf(t) ? 'font-medium text-critique' : 'text-gris')}>{countdown(t.dueOn)}</span>
              )}
            </td>
            <td>
              <span className="flex items-center gap-2">
                <Meter value={t.status === 'validee' ? 100 : t.progress} className="w-16" />
                <span className="chiffres text-xs text-gris">{t.status === 'validee' ? 100 : t.progress} %</span>
              </span>
            </td>
            <td>
              <Tag tone={(TASK_TONE[t.status] ?? TASK_TONE.a_faire!).tone}>{(TASK_TONE[t.status] ?? TASK_TONE.a_faire!).label}</Tag>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </Scroll>
);
export { Health };
