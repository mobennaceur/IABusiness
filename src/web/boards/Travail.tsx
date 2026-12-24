/** Chefs de projet et contributeurs : quoi faire, dans quel ordre, ce qui attend quoi. */
import { AlertTriangle, Ban, CalendarClock, CheckCheck, ClipboardCheck, GitBranch, Send, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { addDays, businessDaysBetween, countdown, dayOf, formatDay, today, type Day } from '@shared/dates.ts';
import { APPROVAL_OBJECTS } from '@shared/domain.ts';
import { euros, lcFirst, listFr, num, plural } from '@shared/format.ts';
import { Ring, Stacked } from '../charts/index.tsx';
import { useApi, useSession } from '../lib/hooks.tsx';
import { Card, cx, Empty, Health, Loader, Meter, Priority, Row, Tag, Team } from '../ui/index.tsx';
import { TASK_TONE, TasksDetail, type Pick } from './parts.tsx';

const ALERT: Record<string, { icon: LucideIcon; tone: string; label: string }> = {
  retard: { icon: AlertTriangle, tone: 'text-critique', label: 'Retard' },
  blocage: { icon: Ban, tone: 'text-critique', label: 'Blocage' },
  dependance: { icon: GitBranch, tone: 'text-attention-texte', label: 'Dépendance' },
  echeance: { icon: CalendarClock, tone: 'text-attention-texte', label: 'Échéance proche' },
};
interface Todo {
  key: string;
  day: string | null;
  title: string;
  sub: string;
  to: string;
  icon: LucideIcon;
  late: boolean;
}
/** Ce qui attend une décision de la personne : validations, livrables de son équipe, offres à déposer. */
function useDecisions(): { rows: Todo[]; pending: boolean } {
  const { me } = useSession(),
    approvals = useApi<any[]>('/validations?vue=a_decider'),
    team = useApi<any[]>(me.leads.length ? '/contributions?vue=activite' : null),
    affairs = useApi<any[]>('/affaires?portee=miennes&etat=en_cours');
  const rows = useMemo(() => {
    const now = today(),
      out: Todo[] = [];
    for (const a of approvals.data ?? []) {
      const step = a.steps.find((s: any) => s.status === 'a_decider' && s.approverIds.includes(me.id));
      out.push({
        key: a.id,
        day: a.affair.dueAt ? dayOf(a.affair.dueAt) : null,
        title: `${APPROVAL_OBJECTS[a.objectType as 'chiffrage']} à valider${a.context?.amount ? `, ${euros(a.context.amount)}` : ''}`,
        sub: `${a.affair.client}, ${a.affair.name}`,
        to: `/validations?demande=${a.id}`,
        icon: CheckCheck,
        late: !!step?.openedAt && businessDaysBetween(dayOf(step.openedAt), now) > 2,
      });
    }
    for (const t of team.data ?? [])
      if (t.status === 'a_valider' && t.assignee?.id !== me.id)
        out.push({
          key: `v${t.id}`,
          day: t.dueOn,
          title: `Contribution à valider : ${t.title}`,
          sub: `${t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}, ` : ''}${t.affair.client}`,
          to: `/affaires/${t.affair.id}/taches?tache=${t.id}`,
          icon: ClipboardCheck,
          late: !!t.dueOn && t.dueOn < now,
        });
    for (const a of affairs.data ?? [])
      if (a.ownerId === me.id && a.state === 'active' && a.stage === 'remise' && !a.submittedAt)
        out.push({
          key: `${a.id}depot`,
          day: a.dueAt ? dayOf(a.dueAt) : null,
          title: 'Offre à déposer, remise à enregistrer',
          sub: `${a.client.name}, ${a.name}`,
          to: `/affaires/${a.id}/synthese`,
          icon: Send,
          late: !!a.dueAt && dayOf(a.dueAt) < now,
        });
    return out.sort((x, y) => +y.late - +x.late || (x.day ?? '9').localeCompare(y.day ?? '9'));
  }, [approvals.data, team.data, affairs.data, me]);
  return { rows, pending: approvals.isPending };
}
export function Travail() {
  const q = useApi<any>('/pilotage/travail');
  return (
    <Loader query={q} lines={10}>
      {(d) => <Content d={d} />}
    </Loader>
  );
}
function Content({ d }: { d: any }) {
  const { me } = useSession(),
    decide = useDecisions(),
    own = useApi<any[]>(d.affairs.some((a: any) => a.owned) ? '/affaires?portee=miennes&etat=en_cours' : null),
    [pick, set] = useState<Pick | null>(null),
    now = today(),
    week = addDays(now, 7),
    c = d.counts,
    open = (title: string, test: (t: any) => boolean, note?: string) => set({ title, note, rows: d.tasks.filter(test) }),
    live = d.tasks.filter((t: any) => t.status !== 'validee');
  const groups: [string, any[]][] = [
      ['En retard', live.filter((t: any) => t.late)],
      ['Dans les sept jours', live.filter((t: any) => !t.late && t.status !== 'a_valider' && t.dueOn && t.dueOn <= week)],
      ['Plus tard', live.filter((t: any) => !t.late && t.status !== 'a_valider' && (!t.dueOn || t.dueOn > week))],
      ['En attente de validation', live.filter((t: any) => t.status === 'a_valider')],
    ],
    health = new Map((own.data ?? []).map((a) => [a.id, a.health]));
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-[1.25fr_1.1fr_1fr]">
        <Card title="Mes tâches">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <Ring value={c.progress === null ? null : c.progress / 100} label="Avancement" text={c.progress === null ? 'n.d.' : `${c.progress} %`} />
            <div className="min-w-44 flex-1">
              <Row label="Ouvertes" onPick={() => open('Mes tâches ouvertes', (t) => t.status !== 'validee')}>
                {num(c.open)}
              </Row>
              <Row label="En retard" onPick={() => open('Mes tâches en retard', (t) => t.late)}>
                {c.late ? <span className="font-medium text-critique">{num(c.late)}</span> : '0'}
              </Row>
              <Row
                label="Dans les sept jours"
                onPick={() => open('Échéances des sept prochains jours', (t) => t.status !== 'validee' && t.dueOn >= now && t.dueOn <= week)}
              >
                {num(c.week)}
              </Row>
              <Row
                label="En attente d’une autre tâche"
                onPick={() => open('Tâches qui en attendent une autre', (t) => t.status !== 'validee' && t.waitingFor.length > 0)}
              >
                {num(c.waiting)}
              </Row>
              <Row label="Terminées" onPick={() => open('Tâches validées', (t) => t.status === 'validee')}>
                {num(c.done)}
              </Row>
            </div>
          </div>
        </Card>
        <Card title="Échéances des quinze prochains jours">
          {c.open ? (
            <Stacked
              title="Tâches à rendre par jour"
              labels={d.spread.map((x: any) => formatDay(x.day, 'jm'))}
              series={[{ name: 'Tâches à rendre', color: 'var(--color-bleu)', values: d.spread.map((x: any) => x.count) }]}
              height={178}
              onPick={(i) => open(`À rendre le ${formatDay(d.spread[i].day, 'long')}`, (t) => t.dueOn === d.spread[i].day)}
            />
          ) : (
            <p className="text-sm text-gris">Aucune tâche ouverte.</p>
          )}
        </Card>
        <Card title="Repères" className="lg:max-xl:col-span-2">
          <Row label="Affaires suivies">{num(d.affairs.length)}</Row>
          <Row label="Jours de travail restants">{num(c.days)}</Row>
          <Row label="Décisions attendues de ma part">
            {c.decide ? (
              <Link to="/validations" className="font-medium text-accent hover:underline">
                {num(c.decide)}
              </Link>
            ) : (
              '0'
            )}
          </Row>
          <Row label="Tâches bloquées" onPick={() => open('Mes tâches bloquées', (t) => t.status === 'bloquee')}>
            {num(c.blocked)}
          </Row>
          <Row label="Prochaine échéance">{d.first ? formatDay(d.first, 'court') : 'Aucune'}</Row>
        </Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Card title="À faire" count={live.length}>
          {live.length ? (
            <div className="space-y-5">
              {groups
                .filter(([, l]) => l.length)
                .map(([label, l]) => (
                  <section key={label}>
                    <h3 className={cx('mb-1 text-sm', label === 'En retard' ? 'text-critique' : 'text-gris')}>
                      {label} <span className="chiffres font-normal">{l.length}</span>
                    </h3>
                    <ul className="divide-y divide-filet">
                      {l.map((t) => (
                        <Task key={t.id} t={t} me={`${me.firstName} ${me.lastName}`} />
                      ))}
                    </ul>
                  </section>
                ))}
            </div>
          ) : (
            <Empty icon={CheckCheck} title="Aucune tâche ouverte">
              Une tâche apparaît ici dès qu’elle vous est confiée.
            </Empty>
          )}
        </Card>
        <div className="space-y-5">
          {decide.rows.length > 0 && (
            <Card title="Décisions attendues" count={decide.rows.length}>
              <ul className="divide-y divide-filet">
                {decide.rows.slice(0, 8).map((t) => (
                  <li key={t.key}>
                    <Link to={t.to} className="group flex items-start gap-3 py-2.5">
                      <t.icon size={16} strokeWidth={1.9} className={cx('mt-0.5 shrink-0', t.late ? 'text-critique' : 'text-accent')} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium group-hover:text-accent">{t.title}</span>
                        <span className="block truncate text-xs text-gris">{t.sub}</span>
                      </span>
                      {t.day && <span className="chiffres text-right text-xs whitespace-nowrap text-gris">{formatDay(t.day, 'court')}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Alertes et dépendances" count={d.alerts.length || undefined}>
            {d.alerts.length ? (
              <ul className="divide-y divide-filet">
                {d.alerts.slice(0, 10).map((a: any, i: number) => {
                  const A = ALERT[a.kind] ?? ALERT.echeance!;
                  return (
                    <li key={i}>
                      <Link
                        to={a.task ? `/affaires/${a.affairId}/taches?tache=${a.task}` : `/affaires/${a.affairId}/taches`}
                        className="group flex items-start gap-3 py-2.5"
                      >
                        <A.icon size={16} strokeWidth={1.9} className={cx('mt-0.5 shrink-0', A.tone)} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium group-hover:text-accent">{a.title}</span>
                          <span className="block text-xs text-gris">
                            {a.client}. {a.detail}
                          </span>
                        </span>
                        {a.day && <span className="chiffres text-xs whitespace-nowrap text-gris">{formatDay(a.day, 'court')}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-gris">Aucun retard, aucun blocage.</p>
            )}
          </Card>
          <Card title="Avancement collectif" count={d.affairs.length || undefined}>
            {d.affairs.length ? (
              <ul className="grid gap-x-10 gap-y-6 md:grid-cols-2 xl:grid-cols-1">
                {d.affairs.map((a: any) => (
                  <li key={a.id} className="min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={`/affaires/${a.id}`} className="block truncate font-medium text-accent hover:underline">
                          {a.name}
                        </Link>
                        <p className="truncate text-xs text-gris">
                          {a.client}
                          {a.owned ? ', vous portez cette affaire' : ''}
                        </p>
                      </div>
                      {a.dueAt && (
                        <span className="chiffres shrink-0 text-right text-xs">
                          {formatDay(a.dueAt, 'court')}
                          <span className="block text-gris">{countdown(a.dueAt)}</span>
                        </span>
                      )}
                    </div>
                    <Meter value={a.progress} className="mt-3" />
                    <div className="mt-2 flex items-center justify-between gap-3 text-xs">
                      <span className="chiffres text-gris">
                        Équipe {a.done} sur {a.total}
                        {a.mine > 0 ? `, vous ${a.mineDone} sur ${a.mine}` : ''}
                        {a.late > 0 && <span className="font-medium text-critique">, {plural(a.late, 'retard')}</span>}
                      </span>
                      <Team people={a.team} max={4} />
                    </div>
                    {health.get(a.id) && (
                      <p className="mt-2 text-xs">
                        <Health level={health.get(a.id).level} summary={health.get(a.id).summary} inline />
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gris">Vous ne suivez aucune affaire en cours.</p>
            )}
          </Card>
        </div>
      </div>
      <TasksDetail pick={pick} onClose={() => set(null)} />
    </div>
  );
}
/** Ce qu'une tâche attend : la tâche et sa personne quand elle est seule, sinon le nombre et les personnes. */
const waits = (l: any[], me: string) => {
  const who = (w: any) => (w.who === me ? 'vous' : (w.who ?? 'sans responsable'));
  return l.length === 1 ? `« ${l[0].title} », ${who(l[0])}` : `${l.length} tâches : ${listFr([...new Set(l.map(who))])}`;
};
function Task({ t, me }: { t: any; me: string }) {
  const S = TASK_TONE[t.status] ?? TASK_TONE.a_faire!,
    day = t.dueOn as Day | null;
  return (
    <li>
      <Link
        to={`/affaires/${t.affairId}/taches?tache=${t.id}`}
        className="group grid grid-cols-[1.125rem_minmax(0,1fr)_auto] items-start gap-3 py-2.5"
      >
        <Priority value={t.priority} />
        <span className="min-w-0">
          <span className="block text-sm font-medium group-hover:text-accent">{t.title}</span>
          <span className="block text-xs text-gris">
            {t.client}
            {!t.assigned ? ', en contribution' : ''}
            {t.awaitedBy.length > 0 && (
              <span title={t.awaitedBy.map((w: any) => w.title).join('\n')}>
                , attendue par {t.awaitedBy.length === 1 ? `« ${t.awaitedBy[0].title} »` : plural(t.awaitedBy.length, 'autre tâche', 'autres tâches')}
              </span>
            )}
          </span>
          {t.waitingFor.length > 0 && (
            <span
              title={t.waitingFor.map((w: any) => `${w.title}, ${w.who ?? 'sans responsable'}`).join('\n')}
              className="mt-1 flex items-start gap-1.5 text-xs text-attention-texte"
            >
              <GitBranch size={13} className="mt-0.5 shrink-0" aria-hidden />
              <span>Attend {waits(t.waitingFor, me)}</span>
            </span>
          )}
        </span>
        <span className="flex flex-col items-end gap-1 text-right">
          <span className={cx('chiffres text-xs whitespace-nowrap', t.late ? 'font-medium text-critique' : 'text-gris')}>
            {day ? `${formatDay(day, 'court')}, ${lcFirst(countdown(day))}` : 'Sans date'}
          </span>
          {t.status !== 'a_faire' && (
            <Tag tone={S.tone}>
              {S.label}
              {t.status === 'en_cours' && t.progress ? ` ${t.progress} %` : ''}
            </Tag>
          )}
        </span>
      </Link>
    </li>
  );
}

export const TRAVAIL_DEFINITIONS: [string, string][] = [
  ['Mes tâches', 'Tâches qui vous sont confiées ou auxquelles vous contribuez, sur les affaires en cours.'],
  ['Avancement', 'Moyenne de l’avancement déclaré ; une tâche validée compte pour 100 %.'],
  ['En attente d’une autre tâche', 'Une tâche dont elle dépend n’est pas encore validée.'],
  ['Alerte de dépendance', 'Une tâche que vous attendez est en retard : l’échéance de la vôtre est menacée avant même d’arriver.'],
  ['Avancement collectif', 'Tâches de toute l’équipe sur l’affaire, jalons exclus.'],
];
