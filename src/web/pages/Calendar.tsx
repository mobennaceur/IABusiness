/** Calendrier partagé : remises, questions, soutenances, étapes, tâches et absences. Mois, semaine ou liste. */
import {
  CalendarDays,
  CalendarOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Footprints,
  ListChecks,
  MessageCircleQuestion,
  Presentation,
  Send,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { addDays, addMonths, formatDay, formatTime, holidays, isBusinessDay, monthLabel, today, type Day } from '@shared/dates.ts';
import { capitalize, lcFirst, plural } from '@shared/format.ts';
import { useApi, useDownload, useLocal, useSession } from '../lib/hooks.tsx';
import { Avatar, Body, Button, Card, cx, Empty, Filter, IconButton, Loader, Modal, PageHeader, Segmented, Tag } from '../ui/index.tsx';

type Kind = 'remise' | 'questions' | 'soutenance' | 'etape' | 'tache' | 'absence';
const KINDS: Record<Kind, { label: string; icon: LucideIcon; dot: string; chip: string }> = {
  remise: { label: 'Remises', icon: Send, dot: 'var(--color-marque)', chip: 'bg-[#fde6ee] text-[#a30039]' },
  questions: { label: 'Questions', icon: MessageCircleQuestion, dot: 'var(--color-serie-3)', chip: 'bg-attention-fond text-attention-texte' },
  soutenance: { label: 'Soutenances', icon: Presentation, dot: 'var(--color-act-6)', chip: 'bg-[#efe8fe] text-[#5528b8]' },
  etape: { label: 'Fins d’étape', icon: Footprints, dot: 'var(--color-succes-vif)', chip: 'bg-succes-fond text-succes' },
  tache: { label: 'Tâches', icon: ListChecks, dot: 'var(--color-accent)', chip: 'bg-voile text-accent' },
  absence: { label: 'Absences', icon: CalendarOff, dot: 'var(--color-gris-clair)', chip: 'bg-pilule/70 text-gris' },
};
const WEEK = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const monday = (d: Day): Day => {
  const w = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(d, -w);
};
type View = 'mois' | 'semaine' | 'liste';
export function Calendar() {
  const { me, refs } = useSession(),
    [p, set] = useSearchParams(),
    now = today(),
    at = p.get('jour') ?? now,
    view = (p.get('vue') ?? (innerWidth < 760 ? 'liste' : 'mois')) as View,
    [off, setOff] = useLocal<Kind[]>('calendrier-masques', []),
    [who, setWho] = useState<'tous' | 'moi'>('tous'),
    [activity, setActivity] = useState(''),
    [pick, setPick] = useState<Day | null>(null),
    save = useDownload();
  const first = view === 'semaine' ? monday(at) : monday(`${at.slice(0, 7)}-01`),
    last = view === 'semaine' ? addDays(first, 6) : addDays(monday(addDays(addMonths(`${at.slice(0, 7)}-01`, 1), -1)), 6),
    q = useApi<any[]>(`/calendrier?du=${first}&au=${last}`),
    days = useMemo(() => {
      const l: Day[] = [];
      for (let d = first; d <= last; d = addDays(d, 1)) l.push(d);
      return l;
    }, [first, last]);
  const go = (v: Record<string, string | null>) =>
      set(
        (x) => {
          for (const [k, y] of Object.entries(v))
            if (y) x.set(k, y);
            else x.delete(k);
          return x;
        },
        { replace: true },
      ),
    step = (n: number) => go({ jour: view === 'semaine' ? addDays(at, 7 * n) : `${addMonths(`${at.slice(0, 7)}-01`, n)}` });
  const shown = useMemo(
      () =>
        (q.data ?? []).filter(
          (e) =>
            !off.includes(e.kind) &&
            (who === 'tous' || e.mine) &&
            (!activity || e.activityId === activity || (e.kind !== 'tache' && e.kind !== 'absence')),
        ),
      [q.data, off, who, activity],
    ),
    on = useMemo(() => {
      const m = new Map<Day, any[]>();
      for (const e of shown)
        for (let d: Day = e.day < first ? first : e.day; d <= (e.until ?? e.day) && d <= last; d = addDays(d, 1)) m.set(d, [...(m.get(d) ?? []), e]);
      return m;
    }, [shown, first, last]);
  const count = (k: Kind) => (q.data ?? []).filter((e) => e.kind === k && (who === 'tous' || e.mine)).length;
  return (
    <>
      <PageHeader
        title="Calendrier"
        intro="Échéances de vos affaires, tâches de vos équipes et absences."
        actions={
          <Button icon={Download} onClick={() => void save(`/calendrier/fichier?du=${first}&au=${last}${who === 'moi' ? '&miennes=oui' : ''}`)}>
            Exporter vers Outlook ou Google
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <div className="flex items-center gap-1">
            <IconButton icon={ChevronLeft} label="Période précédente" onClick={() => step(-1)} className="bg-white" />
            <IconButton icon={ChevronRight} label="Période suivante" onClick={() => step(1)} className="bg-white" />
            <Button className="ml-1" onClick={() => go({ jour: null })}>
              Aujourd’hui
            </Button>
          </div>
          <p className="text-md font-bold" aria-live="polite">
            {view === 'semaine' ? `${formatDay(first, 'court')} au ${formatDay(last, 'court')}` : capitalize(monthLabel(at.slice(0, 7), true))}
          </p>
          <Segmented<View>
            label="Vue"
            value={view}
            onChange={(v) => go({ vue: v })}
            options={[
              ['mois', 'Mois'],
              ['semaine', 'Semaine'],
              ['liste', 'Liste'],
            ]}
          />
          <Segmented<'tous' | 'moi'>
            label="Échéances"
            value={who}
            onChange={setWho}
            options={[
              ['tous', 'Toutes'],
              ['moi', 'Les miennes'],
            ]}
          />
          {refs.activities.length > 1 && (
            <Filter
              aria-label="Activité"
              empty="Toutes les activités"
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
              options={refs.activities.map((a) => [a.id, a.name] as [string, string])}
            />
          )}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
          {(Object.keys(KINDS) as Kind[]).map((k) => {
            const n = count(k),
              hide = off.includes(k);
            return (
              <li key={k}>
                <button
                  type="button"
                  aria-pressed={!hide}
                  onClick={() => setOff(hide ? off.filter((x) => x !== k) : [...off, k])}
                  className={cx('inline-flex items-center gap-1.5 text-xs hover:text-accent', hide && 'text-gris-clair line-through')}
                >
                  <span aria-hidden className="size-2.5 rounded-full" style={{ background: hide ? 'var(--color-brume)' : KINDS[k].dot }} />
                  {KINDS[k].label} <span className="chiffres text-gris">{n}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </PageHeader>
      <Body>
        <Loader query={q} lines={12}>
          {() =>
            view === 'liste' ? (
              <Agenda days={days.filter((d) => d.slice(0, 7) === at.slice(0, 7))} on={on} now={now} />
            ) : (
              <Card flush as="div" className="overflow-hidden">
                <div role="grid" aria-label={view === 'mois' ? 'Mois' : 'Semaine'}>
                  <div role="row" className="grid grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,0.6fr)_minmax(0,0.6fr)] border-b border-filet">
                    {WEEK.map((w, i) => (
                      <span key={w} role="columnheader" className={cx('px-2.5 py-2 text-xs font-bold', i > 4 && 'text-gris')}>
                        {w}
                        {view === 'semaine' && <span className="chiffres ml-1 font-normal text-gris">{+days[i]!.slice(8)}</span>}
                      </span>
                    ))}
                  </div>
                  {Array.from({ length: days.length / 7 }, (_, r) => (
                    <div
                      key={r}
                      role="row"
                      className="grid grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,0.6fr)_minmax(0,0.6fr)] border-b border-filet last:border-b-0"
                    >
                      {days.slice(r * 7, r * 7 + 7).map((d) => {
                        const list = on.get(d) ?? [],
                          out = view === 'mois' && d.slice(0, 7) !== at.slice(0, 7),
                          rest = !isBusinessDay(d),
                          feast = holidays(+d.slice(0, 4)).has(d),
                          max = view === 'semaine' ? 40 : 4;
                        return (
                          <div
                            key={d}
                            role="gridcell"
                            className={cx(
                              'min-w-0 border-r border-filet px-1.5 pt-1.5 pb-2 last:border-r-0',
                              view === 'semaine' ? 'min-h-[26rem]' : 'min-h-[7.25rem]',
                              (rest || out) && 'bg-fond',
                            )}
                          >
                            <div className="mb-1 flex items-center gap-1.5 px-1">
                              <button
                                type="button"
                                onClick={() => setPick(d)}
                                aria-label={`${+d.slice(8)}, ${formatDay(d, 'long')}, ${plural(list.length, 'événement')}`}
                                className={cx(
                                  'chiffres flex size-6 items-center justify-center rounded-full text-xs hover:bg-voile',
                                  d === now ? 'bg-accent font-bold text-white hover:bg-accent-fonce' : out ? 'text-gris-clair' : 'text-encre',
                                )}
                              >
                                {+d.slice(8)}
                              </button>
                              {feast && <span className="truncate text-2xs text-gris">Férié</span>}
                            </div>
                            <ul className="space-y-1">
                              {list.slice(0, list.length > max ? max - 1 : max).map((e) => (
                                <li key={e.id}>
                                  <Chip e={e} wide={view === 'semaine'} />
                                </li>
                              ))}
                              {list.length > max && (
                                <li>
                                  <button
                                    type="button"
                                    onClick={() => setPick(d)}
                                    className="px-1.5 text-2xs font-medium text-accent hover:underline"
                                  >
                                    {plural(list.length - max + 1, 'autre')}
                                  </button>
                                </li>
                              )}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </Card>
            )
          }
        </Loader>
      </Body>
      {pick && (
        <Modal open onClose={() => setPick(null)} title={capitalize(formatDay(pick, 'long'))}>
          {(on.get(pick) ?? []).length ? (
            <ul className="divide-y divide-filet">
              {(on.get(pick) ?? []).map((e) => (
                <Item key={e.id} e={e} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gris">Rien ce jour-là{isBusinessDay(pick) ? '' : ', qui n’est pas ouvré'}.</p>
          )}
        </Modal>
      )}
      <span className="sr-only">Calendrier de {me.firstName}</span>
    </>
  );
}
const linkOf = (e: any) =>
  !e.affairId
    ? '/equipe'
    : e.kind === 'tache'
      ? `/affaires/${e.affairId}/taches?tache=${e.taskId}`
      : e.kind === 'questions'
        ? `/affaires/${e.affairId}/analyse?vue=questions`
        : e.kind === 'etape'
          ? `/affaires/${e.affairId}/workflow`
          : `/affaires/${e.affairId}`;
const Chip = ({ e, wide }: { e: any; wide?: boolean }) => {
  const k = KINDS[e.kind as Kind],
    Icon = e.done ? Check : k.icon;
  return (
    <Link
      to={linkOf(e)}
      title={`${k.label} : ${e.client ? `${e.client}, ` : ''}${e.title}. ${e.detail}${e.late ? ', en retard' : e.done ? ', fait' : ''}`}
      className={cx(
        'flex items-start gap-1 rounded-xs px-1.5 py-0.5 text-2xs leading-4 hover:brightness-96',
        e.late ? 'bg-critique-fond text-critique' : e.done ? 'bg-pilule text-gris' : k.chip,
      )}
    >
      <Icon size={11} strokeWidth={2.2} className="mt-0.5 shrink-0" aria-hidden />
      <span className={cx('min-w-0', wide ? 'line-clamp-3' : 'truncate')}>
        {e.time && <span className="chiffres">{formatTime(e.time)} </span>}
        {e.client && e.kind !== 'tache' ? (
          <>
            <b className="font-medium">{e.client}</b>, {e.title}
          </>
        ) : (
          e.title
        )}
      </span>
    </Link>
  );
};
function Item({ e }: { e: any }) {
  const k = KINDS[e.kind as Kind];
  return (
    <li className="flex items-start gap-3 py-3">
      <span className={cx('flex size-7 shrink-0 items-center justify-center rounded-full', k.chip)}>
        <k.icon size={14} strokeWidth={2} aria-hidden />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <Link to={linkOf(e)} className="font-medium hover:text-accent">
          {e.title}
        </Link>
        <span className="block text-xs text-gris">
          {e.client && <span className="font-medium text-encre">{e.client}, </span>}
          {e.time ? `${formatTime(e.time)}, ` : ''}
          {lcFirst(e.detail)}
          {e.until && e.until !== e.day ? `, jusqu’au ${formatDay(e.until)}` : ''}
        </span>
      </div>
      {e.late && <Tag tone="critique">En retard</Tag>}
      {e.done && <Tag tone="succes">{e.kind === 'remise' ? 'Remise' : 'Validée'}</Tag>}
      {e.person && e.kind !== 'absence' && <Avatar person={e.person} size="sm" />}
    </li>
  );
}
/** Le mois en cours s'ouvre à aujourd'hui ; les jours passés se déplient. */
function Agenda({ days, on, now }: { days: Day[]; on: Map<Day, any[]>; now: Day }) {
  const [all, setAll] = useState(false),
    full = days.filter((d) => on.get(d)?.length),
    past = full.filter((d) => d < now),
    cut = !all && past.length > 0 && past.length < full.length,
    n = past.reduce((x, d) => x + on.get(d)!.length, 0);
  return full.length ? (
    <Card>
      {cut && (
        <Button small kind="discret" onClick={() => setAll(true)}>
          {plural(n, 'échéance passée', 'échéances passées')} ce mois-ci
        </Button>
      )}
      {(cut ? full.filter((d) => d >= now) : full).map((d) => (
        <section key={d} className="grid gap-x-6 border-b border-filet py-3 last:border-b-0 md:grid-cols-[10rem_minmax(0,1fr)]">
          <h2 className={cx('pt-3 text-sm', d === now ? 'text-accent' : d < now && 'text-gris')}>
            {capitalize(formatDay(d, 'long').replace(/ \d{4}$/, ''))}
            {d === now && <span className="block text-xs font-normal">Aujourd’hui</span>}
          </h2>
          <ul className="divide-y divide-filet">
            {on.get(d)!.map((e) => (
              <Item key={e.id} e={e} />
            ))}
          </ul>
        </section>
      ))}
    </Card>
  ) : (
    <Empty icon={CalendarDays} title="Rien sur ce mois">
      Changez de mois, ou réaffichez un type d’échéance.
    </Empty>
  );
}
