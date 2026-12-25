import { CheckCheck, UsersRound } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { addDays, formatDay, today } from '@shared/dates.ts';
import { TASK_STATUSES, type TaskStatus } from '@shared/domain.ts';
import { days, num, plural, round } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import { TaskStatusTag } from '../affair/Tasks.tsx';
import {
  Body,
  cx,
  Empty,
  Loader,
  PageHeader,
  Person,
  PersonCell,
  Pie,
  Priority,
  Scroll,
  SearchBox,
  Section,
  Segmented,
  Filter,
  Swatch,
} from '../ui/index.tsx';

type View = 'miennes' | 'activite' | 'suivies' | 'toutes';
/** Contributions de toutes les affaires : pour celui qui produit, pour le responsable qui répartit, pour celui qui suit. */
export function Contributions() {
  const { me, can } = useSession(),
    [p, setP] = useSearchParams(),
    lead = me.leads.length > 0,
    wide = can('affaire.voir.toutes') || can('affaire.voir.division'),
    follow = can('affaire.modifier') && !wide,
    view = (p.get('vue') as View) || (lead ? 'activite' : wide ? 'toutes' : follow ? 'suivies' : 'miennes'),
    q = useApi<any[]>(`/contributions?vue=${view}`),
    g = (k: string) => p.get(k) ?? '',
    set = (k: string, v: string) =>
      setP(
        (x) => {
          if (v) x.set(k, v);
          else x.delete(k);
          return x;
        },
        { replace: true },
      );
  const rows = useMemo(() => {
      const w = g('q').toLowerCase();
      return (q.data ?? []).filter(
        (t) =>
          (g('statut') ? (g('statut') === 'retard' ? t.late : t.status === g('statut')) : t.status !== 'validee') &&
          (!w || `${t.title} ${t.affair.client} ${t.affair.name} ${t.assignee?.lastName ?? ''}`.toLowerCase().includes(w)),
      );
    }, [q.data, p]),
    now = today(),
    marks = rows.filter((t) => t.kind === 'jalon').length,
    ready = rows.filter((t) => t.status === 'a_valider'),
    rest = rows.filter((t) => t.status !== 'a_valider'),
    bands: [string, any[]][] = [
      ['En retard', rest.filter((t) => t.late)],
      ['À valider', ready],
      ['Cette semaine', rest.filter((t) => !t.late && t.dueOn && t.dueOn <= addDays(now, 6))],
      ['Ensuite', rest.filter((t) => !t.late && (!t.dueOn || t.dueOn > addDays(now, 6)))],
    ];
  return (
    <>
      <PageHeader
        title="Tâches"
        intro={
          q.data
            ? `${plural(rows.length - marks, 'contribution')}${marks ? ` et ${plural(marks, 'jalon')}` : ''}${g('statut') ? '' : ' à terminer'} sur ${plural(new Set(rows.map((t) => t.affair.id)).size, 'affaire')}.`
            : ' '
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Périmètre"
            value={view}
            onChange={(v) => set('vue', v)}
            options={[
              ['miennes', 'Mes contributions'],
              ...(lead ? [['activite', 'Mon activité'] as [View, string]] : []),
              ...(follow ? [['suivies', 'Mes affaires'] as [View, string]] : []),
              ...(wide ? [['toutes', can('affaire.voir.toutes') ? 'Toutes les affaires' : 'Ma division'] as [View, string]] : []),
            ]}
          />
          <Filter
            aria-label="Statut"
            empty="À terminer"
            value={g('statut')}
            onChange={(e) => set('statut', e.target.value)}
            options={{ retard: 'En retard', ...TASK_STATUSES }}
          />
          <SearchBox value={g('q')} onChange={(v) => set('q', v)} placeholder="Chercher" className="w-52" />
        </div>
      </PageHeader>
      <Body>
        <Loader query={q}>
          {(all: any[]) => (
            <>
              {view === 'activite' && all.length > 0 && <Team rows={all} />}
              {rows.length ? (
                bands
                  .filter(([, l]) => l.length)
                  .map(([label, list]) => (
                    <Section key={label} title={<span className={cx(label === 'En retard' && 'text-critique')}>{label}</span>} count={list.length}>
                      <Table rows={list} assign={view === 'activite' && can('tache.affecter.activite')} />
                    </Section>
                  ))
              ) : (
                <Empty icon={CheckCheck} title={all.length ? 'Aucune contribution ne correspond' : 'Aucune contribution en cours'}>
                  {view === 'miennes' && 'Les tâches qui vous sont confiées apparaissent ici, toutes affaires confondues.'}
                </Empty>
              )}
            </>
          )}
        </Loader>
      </Body>
    </>
  );
}
function Table({ rows, assign }: { rows: any[]; assign: boolean }) {
  const go = useNavigate(),
    give = useAct((x: { t: any; to: string }) => api.patch(`/affaires/${x.t.affair.id}/taches/${x.t.id}`, { assigneeId: x.to }), {
      done: 'Tâche réaffectée',
    }),
    url = (t: any) => `/affaires/${t.affair.id}/taches?tache=${t.id}`;
  return (
    <Scroll>
      <table className="grille min-w-[57rem] table-fixed">
        <thead>
          <tr>
            <th className="w-9">
              <span className="sr-only">Priorité</span>
            </th>
            <th>Contribution</th>
            <th className="w-[22%]">Affaire</th>
            <th className="w-[11.5rem]">Responsable</th>
            <th className="w-[5.5rem]">Échéance</th>
            <th className="num w-[4.75rem]">Charge</th>
            <th className="w-[7.25rem]">Statut</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr
              key={t.id}
              className="ouvrable cursor-pointer"
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest('a,select,button')) go(url(t));
              }}
            >
              <td>
                <Priority value={t.priority} />
              </td>
              <td>
                <Link to={url(t)} className="font-medium hover:text-accent hover:underline">
                  {t.title}
                </Link>
                <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-gris">
                  {t.activity && (
                    <span className="inline-flex items-center gap-1">
                      <Swatch color={t.activity.color} />
                      {t.activity.name}
                    </span>
                  )}
                  {t.deliverables.length > 0 && (
                    <span>
                      {t.deliverables.filter((d: any) => d.status === 'valide').length} sur{' '}
                      {plural(t.deliverables.length, 'livrable validé', 'livrables validés')}
                    </span>
                  )}
                  {t.blockedReason && <span className="font-medium text-critique">{t.blockedReason}</span>}
                </span>
              </td>
              <td>
                <span className="font-medium">{t.affair.client}</span>
                <span className="block text-xs text-gris">
                  {t.affair.name}, remise {formatDay(t.affair.dueAt, 'court')}
                </span>
              </td>
              <td>
                {assign && t.status !== 'validee' ? (
                  <PersonCell person={t.assignee} activityId={t.activity?.id} editable onChange={(to) => give.mutate({ t, to })} />
                ) : (
                  <Person person={t.assignee} small />
                )}
              </td>
              <td className={cx('chiffres', t.late && 'font-bold text-critique')}>{t.dueOn ? formatDay(t.dueOn, 'court') : ''}</td>
              <td className="num">{t.effortDays ? days(t.effortDays) : ''}</td>
              <td>
                <TaskStatusTag status={t.status as TaskStatus} late={t.late} />
                {t.progress > 0 && ['en_cours', 'bloquee', 'a_faire'].includes(t.status) && (
                  <span className="chiffres mt-1 flex items-center gap-1.5 text-xs text-gris">
                    <Pie value={t.progress} size={13} />
                    {t.progress} %
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}
/** Charge restante par personne : la base d'une redistribution. */
function Team({ rows }: { rows: any[] }) {
  const { refs, me } = useSession(),
    left = (t: any) => (t.effortDays ?? 0) * (1 - t.progress / 100),
    live = rows.filter((t) => !['validee', 'a_valider'].includes(t.status)),
    team = refs.people.filter((p) => (p.activityId && me.leads.includes(p.activityId)) || live.some((t) => t.assignee?.id === p.id)),
    data = team
      .map((p) => {
        const l = live.filter((t) => t.assignee?.id === p.id);
        return {
          p,
          n: l.length,
          days: round(
            l.reduce((s, t) => s + left(t), 0),
            1,
          ),
          late: l.filter((t) => t.late).length,
        };
      })
      .sort((a, b) => b.days - a.days),
    max = Math.max(...data.map((d) => d.days), 1),
    wait = rows.filter((t) => t.status === 'a_valider').length;
  return (
    <Section
      title="Charge de l’équipe"
      intro={wait ? `${plural(wait, 'contribution')} ${wait > 1 ? 'attendent' : 'attend'} votre validation.` : undefined}
    >
      {data.length ? (
        <ul className="grid gap-x-10 gap-y-2 md:grid-cols-2">
          {data.map(({ p, n, days: d, late }) => (
            <li key={p.id} className="grid grid-cols-[11rem_minmax(0,1fr)_9rem] items-center gap-3 text-sm">
              <Person person={p} small />
              <span className="h-2 rounded-full bg-voile">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${(d / max) * 100}%` }} />
              </span>
              <span className="chiffres text-xs">
                <span className="font-medium">{num(d)} j</span>, {plural(n, 'tâche')}
                {late ? <span className="font-medium text-critique">, {late} en retard</span> : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={UsersRound} title="Aucune personne rattachée à votre activité" />
      )}
    </Section>
  );
}
