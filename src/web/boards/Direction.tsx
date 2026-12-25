/** Direction générale : où en est le portefeuille, ce qu'il vaut, ce qui demande un arbitrage. Un commercial a la même vue, réduite aux affaires qu'il porte. */
import { Award, Coins, Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { addDays, addMonths, countdown, dayOf, formatDay, monthLabel, today, type Day } from '@shared/dates.ts';
import { euros, eurosCompact, num, pct, plural } from '@shared/format.ts';
import { unpriced } from '@shared/stake.ts';
import { Curves, DataView, Ring, Stacked, type Series } from '../charts/index.tsx';
import { useApi, useSession } from '../lib/hooks.tsx';
import { Button, Card, Health, Kpi, Loader, Meter, Notice, Row, Scroll, Segmented } from '../ui/index.tsx';
import { AffairsDetail, type BoardFilters, type Pick, TasksDetail } from './parts.tsx';

type Unit = 'jour' | 'semaine' | 'mois';
interface Stock {
  day: Day;
  open: number;
  waiting: number;
}
const monday = (d: Day): Day => {
  const w = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(d, -w);
};
/** Une valeur par tranche : celle du dernier jour. Une affaire en cours ne s'additionne pas d'un jour à l'autre. */
function groupStock(days: Stock[], unit: Unit): { label: string; short: string; open: number; waiting: number }[] {
  const by = Map.groupBy(days, (d) => (unit === 'jour' ? d.day : unit === 'semaine' ? monday(d.day) : d.day.slice(0, 7)));
  return [...by].map(([key, l]) => ({
    label:
      unit === 'mois' ? monthLabel(key, true) : unit === 'semaine' ? `Semaine du ${formatDay(key as Day, 'court')}` : formatDay(key as Day, 'long'),
    short: unit === 'mois' ? monthLabel(key) : formatDay(key as Day, 'jm'),
    open: l.at(-1)!.open,
    waiting: l.at(-1)!.waiting,
  }));
}
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0),
  one = (n: number) => num(Math.round(n * 10) / 10);
/** Charge à produire par semaine : les deux premières divisions, puis le reste. Avec une seule division, le détail descend aux activités. */
function loadSeries(load: any): Series[] {
  const rows: { label: string; days: number[] }[] = load.divisions.length > 1 ? load.divisions : load.rows,
    colors = ['var(--color-serie-1)', 'var(--color-serie-2)', 'var(--color-serie-3)'],
    lead = rows.slice(0, rows.length > 3 ? 2 : 3),
    rest = rows.slice(lead.length);
  return [
    ...lead.map((r) => ({ name: r.label, values: r.days })),
    ...(rest.length
      ? [{ name: 'Autres', values: load.weeks.map((_: string, i: number) => Math.round(rest.reduce((n, r) => n + r.days[i]!, 0) * 10) / 10) }]
      : []),
  ].map((x, i) => ({ ...x, color: colors[i]! }));
}

export function Direction({ f, own }: { f: BoardFilters; /** Les seules affaires que la personne porte. */ own?: boolean }) {
  const q = useApi<any>(`/pilotage/${own ? 'commercial' : 'direction'}${f.query}`, { placeholderData: (x: any) => x }),
    [pick, set] = useState<Pick | null>(null);
  return (
    <Loader query={q} lines={10}>
      {(d) => (
        <Content
          d={d}
          own={own}
          open={(title, ids, note) => {
            const by = new Map(d.affairs.map((a: any) => [a.id, a]));
            set({ title, note, rows: ids.map((i) => by.get(i)).filter(Boolean) as any[] });
          }}
          pick={pick}
          close={() => set(null)}
        />
      )}
    </Loader>
  );
}
function Content({
  d,
  own,
  open,
  pick,
  close,
}: {
  d: any;
  own?: boolean;
  open(title: string, ids: string[], note?: string): void;
  pick: Pick | null;
  close(): void;
}) {
  const { can } = useSession(),
    [tasks, setTasks] = useState<Pick | null>(null),
    k = d.kpis,
    t = d.trend,
    seePrice = d.seePrice,
    f = d.forecast,
    stock: Stock[] = d.stock,
    [unit, setUnit] = useState<Unit>(stock.length > 200 ? 'mois' : stock.length > 45 ? 'semaine' : 'jour'),
    flow = useMemo(() => groupStock(stock, unit), [stock, unit]),
    chances = useMemo(() => new Map<string, any>(f.rows.map((r: any) => [r.id, r])), [f]);
  const by = useMemo(() => new Map<string, any>(d.affairs.map((a: any) => [a.id, a])), [d]),
    total = d.status.reduce((n: number, s: any) => n + s.count, 0),
    statuses = d.status.filter((s: any) => s.count || s.key !== 'abandonnee'),
    next = d.affairs
      .filter((a: any) => d.sets.open.includes(a.id) && a.dueAt)
      .sort((a: any, b: any) => a.dueAt.localeCompare(b.dueAt))
      .slice(0, 5),
    progress = Math.round(mean(d.sets.open.map((id: string) => by.get(id)?.progress ?? 0))),
    load = useMemo(() => loadSeries(d.load), [d]),
    weeks: Day[] = d.load.weeks;
  // Une période close s'arrête à son dernier jour : le chiffre porte cette date, jamais « aujourd'hui ».
  const last = stock.at(-1)?.day,
    asOf = !last || last === today() ? 'Aujourd’hui' : `Au ${formatDay(last, 'court')}`;
  // Montants cumulés depuis le début de la période : la fin de chaque courbe est le total écrit au-dessus.
  const money = useMemo(() => {
    const months: string[] = [];
    for (let m = d.from.slice(0, 7); m <= d.to.slice(0, 7); m = addMonths(`${m}-01`, 1).slice(0, 7)) months.push(m);
    const at = (when: (a: any) => string | null) => {
      let sum = 0;
      return months.map(
        (m) =>
          (sum += d.affairs
            .filter((a: any) => {
              const x = when(a);
              return x && x >= d.from && x <= d.to && x.slice(0, 7) === m;
            })
            .reduce((n: number, a: any) => n + (a.awarded ?? a.amount ?? 0), 0)),
      );
    };
    return {
      months,
      sent: at((a) => (a.submittedAt ? dayOf(a.submittedAt) : null)),
      won: at((a) => (a.outcome === 'gagnee' ? a.outcomeOn : null)),
      lost: at((a) => (a.outcome === 'perdue' ? a.outcomeOn : null)),
    };
  }, [d]);
  const amounts: Series[] = [
      { name: 'Remis', color: 'var(--color-serie-2)', values: money.sent },
      { name: 'Gagné', color: 'var(--color-serie-1)', values: money.won },
      { name: 'Perdu', color: 'var(--color-serie-3)', values: money.lost },
    ],
    fm = f.months,
    inPlay = f.rows.map((r: any) => r.id),
    evolution: Series[] = [
      { name: 'Offres en attente de décision', color: 'var(--color-serie-1)', values: flow.map((x) => x.waiting) },
      { name: 'Réponses en cours', color: 'var(--color-serie-4)', values: flow.map((x) => x.open) },
    ];
  return (
    <div className="space-y-5">
      {!d.affairs.length && (
        <Notice title={own ? 'Vous ne portez aucune affaire dans ce périmètre' : 'Aucune affaire dans ce périmètre'}>
          {own ? 'Une affaire que vous créez, ou qui vous est confiée, apparaît ici.' : 'Élargissez la période ou retirez un filtre.'}
        </Notice>
      )}
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-[1.35fr_0.95fr_1fr]">
        <Card title="Consultations par statut" className="flex flex-col">
          <div className="flex flex-1 flex-wrap items-center gap-x-8 gap-y-4">
            <button
              type="button"
              title="Voir les décisions reçues"
              onClick={() => open('Décisions reçues sur la période', [...d.sets.won, ...d.sets.lost])}
              className="rounded-full"
            >
              <Ring value={k.rate} label="Taux de réussite" text={k.rate === null ? 'n.d.' : pct(k.rate)} />
            </button>
            <div className="min-w-44 flex-1">
              {statuses.map((s: any) => (
                <Row
                  key={s.key}
                  onPick={() => open(s.label, s.ids)}
                  label={
                    <span className="flex items-center gap-2.5">
                      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-bleu" />
                      {s.label}
                    </span>
                  }
                >
                  {s.count}
                  {total > 0 && ` (${pct(s.count / total)})`}
                </Row>
              ))}
            </div>
          </div>
        </Card>
        <Card title="Charge à venir">
          {load.some((s) => s.values.some((v) => v > 0)) ? (
            <DataView head="Semaine" labels={weeks.map((w) => `Semaine du ${formatDay(w, 'court')}`)} series={load} format={(n) => `${num(n)} j`}>
              <Curves
                stack
                title="Jours de contribution à produire par semaine"
                labels={weeks.map((w) => `Semaine du ${formatDay(w, 'court')}`)}
                short={(_, i) => formatDay(weeks[i]!, 'jm')}
                series={load}
                format={(n) => `${num(n)} j`}
                height={186}
              />
            </DataView>
          ) : (
            <p className="text-sm text-gris">Aucune contribution planifiée sur les six prochaines semaines.</p>
          )}
        </Card>
        <Card title="Repères" className="lg:max-xl:col-span-2">
          <Row
            label="Opportunités à qualifier"
            onPick={can('affaire.creer') && d.identified.intake.length ? undefined : () => open('En qualification', d.sets.qualification)}
          >
            {num(d.identified.count)}
            {d.identified.intake.length > 0 && (
              <>
                {' '}
                dont{' '}
                <Link to="/receptions" className="text-accent hover:underline">
                  {plural(d.identified.intake.length, 'réception', 'réceptions')}
                </Link>
              </>
            )}
          </Row>
          <Row label="Appels d’offres en cours" onPick={() => open('Réponses en cours', d.sets.open)}>
            {num(k.open)}
          </Row>
          <Row label="Remises menacées" onPick={() => open('Remises menacées', d.sets.risk)}>
            {k.risk ? <span className="font-medium text-critique">{num(k.risk)}</span> : '0'}
          </Row>
          <Row label="Remises sous 14 jours" onPick={() => open('Remises sous 14 jours', d.sets.dueSoon)}>
            {num(k.dueSoon)}
          </Row>
          {d.sets.deposit.length > 0 && (
            <Row
              label="Offres à déposer chez le client"
              onPick={() => open('Offres à déposer chez le client', d.sets.deposit, 'Réponses validées, dont la remise reste à enregistrer.')}
            >
              <span className="font-medium text-attention-texte">{num(d.sets.deposit.length)}</span>
            </Row>
          )}
          <Row
            label="Contributions attendues"
            onPick={() =>
              setTasks({
                title: 'Contributions attendues',
                rows: d.taskList,
                note: k.tasksOpen > d.taskList.length ? `Les ${d.taskList.length} premières échéances` : undefined,
              })
            }
          >
            {num(k.tasksOpen)}
            {k.tasksLate > 0 && (
              <>
                {' '}
                dont <span className="font-medium text-critique">{num(k.tasksLate)} en retard</span>
              </>
            )}
          </Row>
          <Row label="En attente d’une validation" onPick={() => open('Affaires en attente d’une validation', d.sets.approval)}>
            {num(d.sets.approval.length)}
          </Row>
          <Row label="Avancement moyen des réponses">{num(progress)} %</Row>
          <Meter value={progress} className="mt-1.5" />
        </Card>
      </div>
      <div className={seePrice ? 'grid gap-5 lg:grid-cols-2 xl:grid-cols-[1.12fr_1.8fr_0.95fr]' : 'grid gap-5'}>
        <Card
          title="Prochaines remises"
          actions={
            <Button small kind="discret" to="/portefeuille">
              Tout voir
            </Button>
          }
        >
          {next.length ? (
            <table className="grille">
              <thead>
                <tr>
                  <th>Client et affaire</th>
                  <th className="num">Remise</th>
                </tr>
              </thead>
              <tbody>
                {next.map((a: any) => (
                  <tr key={a.id}>
                    <td className="py-2.5!">
                      <Link to={`/affaires/${a.id}`} className="font-medium text-accent hover:underline">
                        {a.client}
                      </Link>
                      <span title={a.name} className="line-clamp-2 text-xs text-gris">
                        {a.name}
                      </span>
                    </td>
                    <td className="num w-21 py-2.5! pl-0!">
                      {a.level !== 'maitrisee' && <Health level={a.level} label={false} className="mr-1 align-[-3px]" />}
                      {formatDay(a.dueAt, 'court')}
                      <span className="block text-xs text-gris">{countdown(a.dueAt)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-gris">Aucune remise à venir.</p>
          )}
        </Card>
        {seePrice && (
          <Card title="Montants des offres" className="lg:max-xl:order-last lg:max-xl:col-span-2">
            <DataView
              labels={money.months.map((m) => monthLabel(m, true))}
              series={amounts}
              format={euros}
              note={
                <div className="flex flex-wrap gap-x-9 gap-y-2">
                  {(
                    [
                      ['Remis', Send, 'text-marque-fonce'],
                      ['Gagné', Award, 'text-accent'],
                      ['Perdu', Coins, 'text-attention-texte'],
                    ] as const
                  ).map(([label, Icon, c], i) => (
                    <span key={label}>
                      <span className="flex items-center gap-1.5 text-xs">
                        <Icon size={13} className={c} aria-hidden />
                        {label}
                      </span>
                      <span className={`chiffres block text-lg font-bold ${c}`}>{eurosCompact(amounts[i]!.values.at(-1) ?? 0)}</span>
                    </span>
                  ))}
                </div>
              }
            >
              <Curves
                title="Montants remis, gagnés et perdus, cumulés depuis le début de la période"
                labels={money.months.map((m) => `Cumul à fin ${monthLabel(m, true)}`)}
                short={(_, i) => monthLabel(money.months[i]!)}
                series={amounts}
                format={eurosCompact}
                height={296}
              />
            </DataView>
          </Card>
        )}
        {seePrice && (
          <Card title="Montants en jeu" className="flex flex-col">
            <div className="flex flex-1 flex-col gap-5">
              <Kpi
                label="Offres en cours et en attente"
                value={eurosCompact(f.worth)}
                sub={`Montant connu pour ${plural(f.priced, 'affaire')} sur ${f.rows.length}`}
                onPick={() => open('Affaires en jeu', inPlay)}
              />
              {d.predicted && (
                <Kpi
                  label="Pondéré par les chances de succès"
                  value={eurosCompact(f.weighted)}
                  sub={`Calculé sur ${plural(f.weightedOn, 'affaire estimée', 'affaires estimées')}`}
                  onPick={() => open('Affaires en jeu', inPlay, 'Montant multiplié par la chance de succès estimée')}
                />
              )}
              {fm.length > 0 && (
                <div className="mt-auto">
                  <Stacked
                    title="Montants en jeu par mois de remise"
                    height={158}
                    axis={false}
                    format={eurosCompact}
                    labels={fm.map((m: any) => monthLabel(m.month))}
                    series={
                      d.predicted
                        ? [
                            { name: 'Pondéré', color: 'var(--color-bleu)', values: fm.map((m: any) => m.weighted) },
                            { name: 'Reste du montant', color: 'var(--color-serie-fond)', values: fm.map((m: any) => m.worth - m.weighted) },
                          ]
                        : [{ name: 'Montant', color: 'var(--color-bleu)', values: fm.map((m: any) => m.worth) }]
                    }
                    onPick={(i) =>
                      open(
                        `Remises de ${monthLabel(fm[i].month, true)}`,
                        f.rows.filter((r: any) => r.dueAt?.slice(0, 7) === fm[i].month && r.worth !== null).map((r: any) => r.id),
                      )
                    }
                  />
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
      <Card
        title={d.predicted ? 'Affaires en cours et prévision' : 'Affaires en cours'}
        count={f.rows.length}
        actions={
          <Button small kind="discret" to="/statistiques">
            Statistiques détaillées
          </Button>
        }
      >
        {f.rows.length ? (
          <Scroll>
            <table className="grille min-w-[52rem]">
              <thead>
                <tr>
                  <th>Affaire</th>
                  <th>Étape</th>
                  <th>Remise</th>
                  <th>Situation</th>
                  {d.predicted && <th className="num">Chances</th>}
                  {seePrice && (
                    <>
                      <th className="num">Montant</th>
                      {d.predicted && <th className="num">Pondéré</th>}
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {f.rows.map((r: any) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/affaires/${r.id}`} className="font-medium text-accent hover:underline">
                        {r.name}
                      </Link>
                      <span className="block text-xs text-gris">
                        {r.client}, {r.owner}
                      </span>
                    </td>
                    <td>{r.stepLabel}</td>
                    <td className="whitespace-nowrap">{r.dueAt ? formatDay(r.dueAt, 'court') : 'À fixer'}</td>
                    <td>
                      <Health level={r.level} />
                    </td>
                    {d.predicted && (
                      <td className="num">
                        {r.probability === null ? (
                          <span className="text-gris">Non estimées</span>
                        ) : (
                          <Link to={`/affaires/${r.id}/indicateurs`} className="hover:text-accent" title={`Entre ${pct(r.low)} et ${pct(r.high)}`}>
                            {pct(r.probability)}
                          </Link>
                        )}
                      </td>
                    )}
                    {seePrice && (
                      <>
                        <td className="num">
                          {r.worth === null ? (
                            <span className="text-gris">{unpriced(r.consultationType)}</span>
                          ) : (
                            <>
                              {euros(r.worth)}
                              <span className="block text-xs text-gris">{r.basis}</span>
                            </>
                          )}
                        </td>
                        {d.predicted && <td className="num font-medium">{r.weighted === null ? '' : euros(r.weighted)}</td>}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        ) : (
          <p className="text-sm text-gris">Aucune affaire en cours.</p>
        )}
      </Card>
      <Card
        title="Évolution du portefeuille"
        actions={
          <Segmented<Unit>
            label="Regroupement"
            value={unit}
            onChange={setUnit}
            options={[
              ['jour', 'Jour'],
              ['semaine', 'Semaine'],
              ['mois', 'Mois'],
            ]}
          />
        }
        intro={`${formatDay(d.from, 'long')} au ${formatDay(d.to, 'long')}`}
      >
        <div className="grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1fr)_15.5rem]">
          <DataView head={{ jour: 'Jour', semaine: 'Semaine', mois: 'Mois' }[unit]} labels={flow.map((x) => x.label)} series={evolution}>
            <Curves
              stack
              steps
              title={`Offres en attente de décision et réponses en cours, en fin de ${unit}`}
              labels={flow.map((x) => x.label)}
              short={(_, i) => flow[i]!.short}
              series={evolution}
              height={340}
            />
          </DataView>
          <div className="space-y-4">
            {(
              [
                ['Réponses en cours', 'open'],
                ['En attente de décision', 'waiting'],
              ] as const
            ).map(([label, key]) => (
              <div key={key}>
                <p className="mb-0.5 text-sm font-medium text-succes">{label}</p>
                <Row label={asOf}>{num(stock.at(-1)?.[key] ?? 0)}</Row>
                <Row label="Moyenne">{one(mean(stock.map((x) => x[key])))}</Row>
                <Row label="Maximum">{num(Math.max(0, ...stock.map((x) => x[key])))}</Row>
                <Row label="Moyenne précédente">{one(d.stockBefore[key])}</Row>
              </div>
            ))}
            <div>
              <p className="mb-0.5 text-sm font-medium text-succes">Sur la période</p>
              <Row label="Consultations reçues">{num(t.now.received)}</Row>
              <Row label="Offres remises" onPick={() => open('Offres remises sur la période', d.sets.sent)}>
                {num(t.now.sent)}
              </Row>
              <Row label="Gagnées et perdues" onPick={() => open('Décisions reçues sur la période', [...d.sets.won, ...d.sets.lost])}>
                {num(t.now.won)} et {num(t.now.lost)}
              </Row>
            </div>
          </div>
        </div>
      </Card>
      <AffairsDetail pick={pick} onClose={close} seePrice={seePrice} chances={d.predicted ? chances : undefined} />
      <TasksDetail pick={tasks} onClose={() => setTasks(null)} />
    </div>
  );
}
export const DIRECTION_DEFINITIONS: [string, string][] = [
  [
    'Taux de réussite',
    'Offres gagnées divisées par les décisions reçues sur la période, gagnées et perdues. Les consultations abandonnées n’y entrent pas.',
  ],
  [
    'Contributions attendues',
    'Tâches ouvertes sur les réponses en cours, toutes équipes confondues. Une tâche soumise y reste jusqu’à sa validation.',
  ],
  ['En attente d’une validation', 'Réponses en cours dont le prix, la proposition, la shortlist ou une étape attend une décision interne.'],
  [
    'Offres à déposer chez le client',
    'Réponses arrivées à l’étape de remise dont le dépôt n’est pas enregistré. La ligne n’apparaît que s’il y en a.',
  ],
  ['Opportunités à qualifier', 'Affaires à l’étape de qualification, plus les consultations reçues par un connecteur et pas encore ouvertes.'],
  [
    'Remise menacée',
    'Au moins une alerte élevée : date limite dépassée ou à deux jours ouvrés au plus, fin du plan prévue après la date limite, tâche bloquée ou en retard que d’autres attendent.',
  ],
  [
    'Charge à venir',
    'Jours de contribution encore à produire, répartis sur les six prochaines semaines selon les dates prévues. Cumul par division, ou par activité quand une seule division est concernée.',
  ],
  [
    'Montants des offres',
    'Cumul depuis le début de la période : prix des offres à leur date de remise, montant attribué ou prix remis à la date de la décision.',
  ],
  [
    'Montant en jeu',
    'Affaires en cours et offres en attente de décision. Prix approuvé si l’affaire en a un, sinon chiffrage en cours, sinon budget annoncé par le client. Une affaire sans montant connu reste dans les comptes et hors des sommes.',
  ],
  [
    'Montant pondéré',
    'Montant multiplié par la chance de succès estimée, pour les affaires qui ont les deux. Il se lit sur l’ensemble du portefeuille, pas affaire par affaire.',
  ],
  [
    'Évolution du portefeuille',
    'Nombre de réponses en cours et d’offres en attente au dernier jour de chaque tranche. Une affaire suspendue n’y compte pas.',
  ],
  [
    'Chances de succès',
    'Estimation calculée sur l’historique des consultations de l’entreprise. Le détail des critères est dans l’onglet Indicateurs de chaque affaire.',
  ],
];
