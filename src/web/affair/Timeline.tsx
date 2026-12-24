import { CalendarSync } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { addDays, dayOf, diffDays, formatDay, isBusinessDay, maxDay, minDay, today, type Day } from '@shared/dates.ts';
import { PHASES, type Phase } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useWidth } from '../lib/hooks.tsx';
import { pointsOf, type Point } from '../timeline/points.ts';
import { Rail } from '../timeline/Rail.tsx';
import { Button, cx, Empty, Loader, Notice, Scroll, Section, Swatch, useAsk } from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';

export function Timeline() {
  const { a, base, can, open } = useAffair(),
    q = useApi<any>(`${base}/taches`),
    ask = useAsk(),
    shift = useAct(() => api.post<any>(`${base}/plan/recaler`), {
      done: (r) =>
        r.feasible
          ? 'Planning recalé sur la date de remise'
          : `Planning recalé, mais il manque ${plural(r.length - r.window, 'jour ouvré', 'jours ouvrés')}`,
    });
  return (
    <Wrap className="space-y-8">
      <Loader query={q}>
        {(d) => {
          const points = pointsOf(a, d.tasks),
            alerts = a.submittedAt ? [] : a.health.alerts;
          return (
            <>
              <Section title="De la réception à la remise">
                <div className="max-sm:hidden">
                  <Scroll matrice>
                    <div className="min-w-[46rem]">
                      <Rail points={points} />
                    </div>
                  </Scroll>
                </div>
                <Steps points={points} />
              </Section>
              <Section
                title="Alertes"
                count={alerts.length}
                intro="Calculées à partir des échéances, des dépendances et du chemin critique. Les personnes concernées sont prévenues une fois par jour tant que la situation dure."
              >
                {alerts.length ? (
                  <ul className="grid gap-2 md:grid-cols-2">
                    {alerts.map((x: any, i: number) => (
                      <li key={i}>
                        <Notice tone={x.level === 'risque' ? 'critique' : 'attention'} title={x.title}>
                          {x.detail}
                        </Notice>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-gris">
                    Aucune alerte.{' '}
                    {a.health.margin > 0 && `Il reste ${plural(a.health.margin, 'jour ouvré', 'jours ouvrés')} de marge avant la remise.`}
                  </p>
                )}
              </Section>
              <Section
                title="Planning des contributions"
                actions={
                  can('tache.affecter') &&
                  open &&
                  d.tasks.length > 0 && (
                    <Button
                      small
                      icon={CalendarSync}
                      busy={shift.isPending}
                      onClick={async () => {
                        if (
                          (await ask({
                            title: 'Recaler le planning',
                            action: 'Recaler',
                            body: 'Les dates des tâches non terminées seront recalculées à partir d’aujourd’hui, selon leurs dépendances et leur charge.',
                          })) !== null
                        )
                          shift.mutate();
                      }}
                    >
                      Recaler
                    </Button>
                  )
                }
              >
                {d.tasks.length ? (
                  <>
                    <div className="max-sm:hidden">
                      <Gantt data={d} affair={a} />
                    </div>
                    <Dated tasks={d.tasks} />
                  </>
                ) : (
                  <Empty title="Aucune tâche planifiée" />
                )}
              </Section>
            </>
          );
        }}
      </Loader>
    </Wrap>
  );
}
/** Sur téléphone, la frise et le planning se lisent en listes datées. */
const POINT = {
  fait: ['bg-succes-vif', 'Fait'],
  retard: ['bg-critique', 'En retard'],
  encours: ['bg-accent', 'Aujourd’hui'],
  avenir: ['bg-brume', ''],
} as const;
const Steps = ({ points }: { points: Point[] }) => (
  <ol className="sm:hidden">
    {points.map((p) => (
      <li key={p.key} className="flex items-baseline gap-3 border-b border-filet py-2.5 text-sm last:border-b-0">
        <span aria-hidden className={cx('size-2 shrink-0 rounded-full', POINT[p.state][0])} />
        <span className="chiffres w-20 shrink-0">{formatDay(p.day, 'court')}</span>
        <span className="min-w-0 flex-1 font-medium">
          {p.label}
          {p.note && (
            <span className="block text-xs font-normal text-gris">{p.note.replace(/\d{4}-\d\d-\d\d/, (x) => formatDay(x as Day, 'court'))}</span>
          )}
        </span>
        {POINT[p.state][1] && <span className={cx('text-xs', p.state === 'retard' ? 'text-critique' : 'text-gris')}>{POINT[p.state][1]}</span>}
      </li>
    ))}
  </ol>
);
function Dated({ tasks }: { tasks: any[] }) {
  const { base } = useAffair(),
    live = tasks.filter((t) => !['annulee', 'validee'].includes(t.status) && t.dueOn).sort((x, y) => x.dueOn.localeCompare(y.dueOn)),
    done = tasks.filter((t) => t.status === 'validee').length;
  return (
    <div className="sm:hidden">
      <p className="mb-1 text-xs text-gris">
        {plural(live.length, 'tâche')} à venir ou en retard{done > 0 && `, ${plural(done, 'validée')}`}.
      </p>
      <ul>
        {live.map((t) => (
          <li key={t.id} className="border-b border-filet last:border-b-0">
            <Link to={`${base}/taches?tache=${t.id}`} className="flex items-baseline gap-3 py-2.5 text-sm">
              <span className={cx('chiffres w-16 shrink-0', t.late && 'font-medium text-critique')}>{formatDay(t.dueOn, 'court')}</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t.title}</span>
                <span className="block text-xs text-gris">
                  {t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}` : 'Sans responsable'}
                  {t.late ? ', en retard' : t.status === 'bloquee' ? ', bloquée' : ''}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
const ROW = 26;
function Gantt({ data, affair }: { data: any; affair: any }) {
  const [box, w] = useWidth(),
    go = useNavigate(),
    { base } = useAffair(),
    now = today(),
    tasks = data.tasks.filter((t: any) => t.status !== 'annulee' && t.dueOn),
    acts = [...new Map(tasks.filter((t: any) => t.activity).map((t: any) => [t.activity.id, t.activity])).values()] as any[];
  // Une ligne d'intitulé par phase, puis ses tâches dans l'ordre du plan.
  const rows = (Object.keys(PHASES) as Phase[]).flatMap((p) => {
    const mine = tasks.filter((t: any) => t.phase === p);
    return mine.length
      ? [{ phase: p, done: mine.filter((t: any) => t.status === 'validee').length, n: mine.length }, ...mine.map((t: any) => ({ t }))]
      : [];
  }) as { t?: any; phase?: Phase; done?: number; n?: number }[];
  const { from, to } = useMemo(() => {
    const starts = tasks.map((t: any) => t.startOn ?? t.dueOn),
      ends = tasks.map((t: any) => (t.projected && t.status !== 'validee' ? maxDay(t.projected.end, t.dueOn) : t.dueOn));
    return { from: addDays(starts.reduce(minDay, now), -1), to: addDays([...ends, affair.dueAt ? dayOf(affair.dueAt) : now].reduce(maxDay, now), 2) };
  }, [tasks, affair.dueAt, now]);
  const label = Math.min(330, Math.max(170, w * 0.3)),
    area = Math.max(320, w - label),
    n = diffDays(from, to) + 1,
    px = area / n,
    x = (d: string) => label + diffDays(from, d) * px,
    list = Array.from({ length: n }, (_, i) => addDays(from, i)),
    due = affair.dueAt ? dayOf(affair.dueAt) : null,
    height = rows.length * ROW + 34,
    every = px * 5 > 62 ? 1 : 2;
  let monday = -1;
  return (
    <Scroll>
      <div ref={box} className="min-w-[46rem]">
        {w > 0 && (
          <svg
            width={Math.max(w, label + area)}
            height={height}
            role="group"
            aria-label={`Planning de ${tasks.length} tâches du ${formatDay(from)} au ${formatDay(to)}`}
            className="block text-[11px]"
          >
            {list.map((d) => !isBusinessDay(d) && <rect key={d} x={x(d)} y={28} width={px + 0.5} height={height - 28} fill="var(--color-fond)" />)}
            {list.map((d) => {
              if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 1) return null;
              monday++;
              return (
                <g key={d}>
                  <line x1={x(d)} x2={x(d)} y1={22} y2={height} stroke="var(--color-filet)" />
                  {monday % every === 0 && !(due && x(d) + 48 > x(due) + px - 86) && (
                    <text x={x(d) + 4} y={16} fill="var(--color-gris)">
                      {formatDay(d, 'court')}
                    </text>
                  )}
                </g>
              );
            })}
            {rows.map(({ t, phase, done: ok, n: many }, i) => {
              const top = 30 + i * ROW;
              if (phase)
                return (
                  <g key={phase}>
                    <rect x={0} y={top} width={label + area} height={ROW} fill="var(--color-voile)" />
                    <text x={4} y={top + 17} fontWeight={700} fontSize={12} fill="var(--color-encre)">
                      {PHASES[phase]}
                      <tspan dx={8} fontWeight={400} className="chiffres" fill="var(--color-gris)">
                        {ok} sur {many}
                      </tspan>
                    </text>
                  </g>
                );
              const y = top,
                x0 = x(t.startOn ?? t.dueOn),
                x1 = x(t.dueOn) + px,
                done = t.status === 'validee',
                late = t.late || t.status === 'bloquee',
                fill = done ? '#9fc4ac' : late ? 'var(--color-critique)' : t.critical ? 'var(--color-encre)' : 'var(--color-accent)',
                slip = !done && t.projected && t.projected.end > t.dueOn ? x(t.projected.end) + px : null;
              return (
                <g key={t.id} className="group cursor-pointer" onClick={() => go(`${base}/taches?tache=${t.id}`)}>
                  <rect
                    x={0}
                    y={y}
                    width={label + area}
                    height={ROW}
                    className="fill-transparent group-focus-within:fill-voile group-hover:fill-voile/60"
                  />
                  <text x={4} y={y + 17} fill="var(--color-gris)" className="chiffres">
                    {t.code}
                  </text>
                  <foreignObject x={36} y={y + 3} width={label - 44} height={ROW - 4}>
                    <div className={cx('flex items-center gap-1.5 truncate text-xs leading-5', t.kind === 'jalon' && 'font-bold')}>
                      {t.activity && <Swatch color={t.activity.color} />}
                      <span className="truncate">{t.title}</span>
                    </div>
                  </foreignObject>
                  {t.kind === 'jalon' ? (
                    <path d={`M${x1 - 16} ${y + 6}h9l7 7-7 7h-9l6-7z`} fill={fill} />
                  ) : (
                    <>
                      <rect x={x0 + 1} y={y + 7} width={Math.max(4, x1 - x0 - 2)} height={12} rx={2} fill={done ? fill : '#c7d5e2'} />
                      {!done && t.progress > 0 && (
                        <rect x={x0 + 1} y={y + 7} width={Math.max(3, (x1 - x0 - 2) * (t.progress / 100))} height={12} rx={2} fill={fill} />
                      )}
                      {!done && t.progress === 0 && (
                        <rect
                          x={x0 + 1.75}
                          y={y + 7.75}
                          width={Math.max(3, x1 - x0 - 3.5)}
                          height={10.5}
                          rx={2}
                          fill="none"
                          stroke={fill}
                          strokeWidth={1.5}
                        />
                      )}
                    </>
                  )}
                  {slip && (
                    <>
                      <line x1={x1} x2={slip} y1={y + 13} y2={y + 13} stroke="var(--color-critique)" strokeWidth={2} strokeDasharray="3 2" />
                      <line x1={slip} x2={slip} y1={y + 8} y2={y + 18} stroke="var(--color-critique)" strokeWidth={2} />
                    </>
                  )}
                  <rect
                    role="link"
                    tabIndex={0}
                    aria-label={`${t.code} ${t.title}, ${t.activity?.name ?? 'pilotage de l’offre'}, ${t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}` : 'sans responsable'}, du ${formatDay(t.startOn ?? t.dueOn)} au ${formatDay(t.dueOn)}`}
                    x={0}
                    y={y}
                    width={label + area}
                    height={ROW}
                    fill="transparent"
                    className="outline-none"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') go(`${base}/taches?tache=${t.id}`);
                    }}
                  />
                </g>
              );
            })}
            {due && (
              <g>
                <line x1={x(due) + px} x2={x(due) + px} y1={4} y2={height} stroke="var(--color-encre)" strokeWidth={2} />
                <text x={x(due) + px - 5} y={16} textAnchor="end" fill="var(--color-encre)" fontWeight={700}>
                  Remise {formatDay(due, 'court')}
                </text>
              </g>
            )}
            <g>
              <line x1={x(now) + px / 2} x2={x(now) + px / 2} y1={22} y2={height} stroke="var(--color-attention)" strokeWidth={1.5} />
              <path d={`M${x(now) + px / 2 - 4} 20h8l-4 6z`} fill="var(--color-attention)" />
            </g>
          </svg>
        )}
      </div>
      {acts.length > 0 && (
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gris">
          {acts.map((x) => (
            <span key={x.id} className="inline-flex items-center gap-1.5">
              <Swatch color={x.color} />
              {x.name}
            </span>
          ))}
        </p>
      )}
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gris">
        <Mark c="#9fc4ac">Validée</Mark>
        <Mark c="var(--color-encre)">Chemin critique</Mark>
        <Mark c="var(--color-accent)">Autre tâche</Mark>
        <Mark c="var(--color-critique)">En retard ou bloquée</Mark>
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="8" aria-hidden>
            <path d="M0 4h18" stroke="var(--color-critique)" strokeWidth="2" strokeDasharray="3 2" />
          </svg>
          Fin au plus tôt après l’échéance
        </span>
      </p>
    </Scroll>
  );
}
const Mark = ({ c, children }: { c: string; children: string }) => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden className="h-2.5 w-4 rounded-[2px]" style={{ background: c }} />
    {children}
  </span>
);
