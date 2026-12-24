import { Download, FileUp } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { euros, eurosCompact, num, pct, plural } from '@shared/format.ts';
import { FilterButton, FILTERS, PeriodMenu, useBoardFilters } from '../boards/parts.tsx';
import { BarRows, Columns, Heat, Legend } from '../charts/index.tsx';
import { qs } from '../lib/api.ts';
import { useApi, useDownload, useLocal, useSession } from '../lib/hooks.tsx';
import { Body, Button, cx, Empty, Health, Kpi, Loader, PageHeader, Row, Scroll, Section, Segmented, Swatch, Trend } from '../ui/index.tsx';

const MONTH = (m: string) =>
  new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' }).format(new Date(`${m}-15T00:00:00Z`)).replace('.', '');
type View = 'global' | 'division' | 'activite' | 'personnel';
export function Reporting() {
  const { can, me } = useSession(),
    [p] = useSearchParams(),
    f = useBoardFilters(),
    get = useDownload(),
    views = (
      [
        ['global', 'Portefeuille', can('pilotage.global')],
        ['division', 'Ma division', can('pilotage.division') && me.divisions.length > 0],
        ['activite', 'Mon activité', can('pilotage.activite') && me.leads.length > 0],
        ['personnel', 'Mes affaires', can('pilotage.personnel')],
      ] as [View, string, boolean][]
    ).filter((x) => x[2]),
    asked = p.get('vue'),
    view = (views.some((x) => x[0] === asked) ? asked : views[0]?.[0]) as View,
    params = qs({ vue: view, du: f.du, au: f.au, ...f.chosen }),
    q = useApi<any>(view ? `/pilotage${params}` : null, { placeholderData: (x: any) => x }),
    [table, setTable] = useState(false);
  return (
    <>
      <PageHeader
        title="Statistiques"
        intro={q.data ? `Du ${formatDay(q.data.from)} au ${formatDay(q.data.to)}, sur les affaires que vous avez le droit de voir.` : ' '}
        actions={
          <>
            <PeriodMenu f={f} />
            <FilterButton
              f={f}
              only={FILTERS.filter(
                (k) => k !== (view === 'division' ? 'division' : view === 'activite' ? 'activite' : view === 'personnel' ? 'commercial' : ''),
              )}
            />
            {can('donnees.exporter') && (
              <Button icon={Download} onClick={() => get(`/pilotage/export${params}`)}>
                Exporter
              </Button>
            )}
          </>
        }
      >
        {views.length > 1 && (
          <Segmented
            label="Périmètre"
            value={view}
            onChange={(v) => f.put({ vue: v === views[0]![0] ? null : v })}
            options={views.map(([k, l]) => [k, l])}
          />
        )}
      </PageHeader>
      <Body>
        <Loader query={q}>{(d) => <Board d={d} table={table} onTable={() => setTable(!table)} onFilter={(k, v) => f.put({ [k]: v })} />}</Loader>
      </Body>
    </>
  );
}
/** Trois mois par barre quand les effectifs sont faibles : un mois à zéro ou un ne se compare à rien. */
function byQuarter(months: any[]): any[] {
  return [...Map.groupBy(months, (m) => `T${Math.floor((+m.month.slice(5, 7) - 1) / 3) + 1} ${m.month.slice(0, 4)}`)].map(([label, l]) => ({
    label,
    sent: l.reduce((n, m) => n + m.sent, 0),
    won: l.reduce((n, m) => n + m.won, 0),
    lost: l.reduce((n, m) => n + m.lost, 0),
  }));
}
const AXES = {
  type: 'Type d’offre',
  consultation: 'Consultation',
  commercial: 'Commercial',
  division: 'Division',
  client: 'Client',
  activite: 'Activité',
} as const;
type Axis = keyof typeof AXES;
function Board({ d, table, onTable, onFilter }: { d: any; table: boolean; onTable(): void; onFilter(k: string, v: string): void }) {
  const [by, setBy] = useState<'rows' | 'divisions'>('rows'),
    k = d.kpis,
    was = d.before,
    none = <span className="text-lg font-medium text-gris">Sans donnée</span>,
    change = (now: number | null, then: number | null) => (now === null || !then ? null : now / then - 1),
    since = 'sur la période précédente';
  const months = d.months.map((m: any) => ({ ...m, label: `${MONTH(m.month)} ${m.month.slice(0, 4)}` }));
  const few = months.length >= 6 && months.every((m: any) => m.sent <= 3 && m.won <= 3 && m.lost <= 3),
    bars: any[] = few ? byQuarter(months) : d.months.map((m: any) => ({ ...m, label: MONTH(m.month) }));
  const marks: [string, React.ReactNode, React.ReactNode?][] = [
    ['Offres remises', num(k.sent), was.sent ? `${num(was.sent)} avant` : null],
    ['Remises dans les délais', k.onTime === null ? 'n.d.' : pct(k.onTime), was.onTime === null ? null : `${pct(was.onTime)} avant`],
    [
      'Délai de réponse, de la réception à la remise',
      k.leadDays === null ? 'n.d.' : `${num(k.leadDays)} j`,
      was.leadDays === null ? null : `${num(was.leadDays)} j avant`,
    ],
    [
      'Validées du premier coup',
      k.firstPass === null ? 'n.d.' : pct(k.firstPass),
      `sur ${plural(k.judged, 'contribution jugée', 'contributions jugées')}`,
    ],
    ['Délai de validation, en jours ouvrés', k.approvalDays === null ? 'n.d.' : `${num(k.approvalDays)} j`, `${k.approvalsPending} en cours`],
    ...(k.driftOn
      ? [
          ['Temps passé contre prévu', `${k.drift > 0 ? '+' : ''}${pct(k.drift)}`, `sur ${plural(k.driftOn, 'réponse')}`] as [
            string,
            React.ReactNode,
            React.ReactNode,
          ],
        ]
      : []),
    ...(k.budgetKnown && d.seePrice
      ? [
          ['Budget annoncé par les clients', eurosCompact(k.budget), `sur ${plural(k.budgetKnown, 'affaire ouverte', 'affaires ouvertes')}`] as [
            string,
            React.ReactNode,
            React.ReactNode,
          ],
        ]
      : []),
    ...(d.costs && k.marginRate !== null
      ? [
          ['Marge des chiffrages approuvés', pct(k.marginRate, 1), `pondérée, sur ${k.marginKnown} affaires`] as [
            string,
            React.ReactNode,
            React.ReactNode,
          ],
        ]
      : []),
    ['Enseignements repris', num(k.reuse), k.reuseAffairs ? `sur ${plural(k.reuseAffairs, 'affaire')}` : null],
    ...(k.dropped ? [['Consultations abandonnées', num(k.dropped)] as [string, React.ReactNode]] : []),
  ];
  return (
    <>
      <div className={cx('grid gap-5 sm:grid-cols-2', d.seePrice && 'xl:grid-cols-4')}>
        <Section>
          <Kpi
            label="Affaires ouvertes"
            value={num(k.open)}
            sub={
              <>
                {k.risk ? (
                  <span className="font-medium text-critique">{plural(k.risk, 'remise menacée', 'remises menacées')}</span>
                ) : (
                  'Aucune remise menacée'
                )}
                , {num(k.dueSoon)} sous 14 jours
              </>
            }
          />
        </Section>
        {d.seePrice && (
          <Section>
            <Kpi
              label="Montant en jeu"
              value={eurosCompact(k.stake)}
              sub={`${eurosCompact(k.pipeline)} chiffrés, ${eurosCompact(k.waitingAmount)} en attente de décision`}
            />
          </Section>
        )}
        <Section>
          <Kpi
            label="Taux de réussite"
            value={k.rate === null ? none : pct(k.rate)}
            sub={
              k.rate !== null && was.rate !== null ? (
                <Trend value={k.rate - was.rate} unit="pts" note={since} />
              ) : (
                `${plural(k.won, 'gagnée')} sur ${plural(k.won + k.lost, 'décision')}`
              )
            }
          />
        </Section>
        {d.seePrice && (
          <Section>
            <Kpi
              label="Montant gagné"
              value={eurosCompact(k.amountWon)}
              sub={
                was.amountWon ? (
                  <Trend value={change(k.amountWon, was.amountWon)} note={since} />
                ) : (
                  `${plural(k.won, 'offre gagnée', 'offres gagnées')} sur la période`
                )
              }
            />
          </Section>
        )}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Section
          title="Affaires ouvertes par étape"
          intro={d.seePrice ? 'Chaque affaire est nommée par son client. Le montant chiffré figure à droite.' : undefined}
        >
          {k.open ? <Stages d={d} /> : <Empty title="Aucune affaire ouverte" />}
        </Section>
        <Section
          title={few ? 'Offres remises et résultats par trimestre' : 'Offres remises et résultats par mois'}
          actions={
            <Button small kind="discret" onClick={onTable}>
              {table ? 'Voir le graphique' : 'Voir le tableau'}
            </Button>
          }
        >
          {table ? (
            <Scroll>
              <table className="grille">
                <thead>
                  <tr>
                    <th>Mois</th>
                    <th className="num">Remises</th>
                    <th className="num">Gagnées</th>
                    <th className="num">Perdues</th>
                    {d.seePrice && <th className="num">Montant gagné</th>}
                  </tr>
                </thead>
                <tbody>
                  {months.map((m: any) => (
                    <tr key={m.month}>
                      <td>{m.label}</td>
                      <td className="num">{m.sent || ''}</td>
                      <td className="num">{m.won || ''}</td>
                      <td className="num">{m.lost || ''}</td>
                      {d.seePrice && <td className="num">{m.amountWon ? euros(m.amountWon) : ''}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          ) : (
            <>
              <Legend items={RESULTS} />
              <Columns
                title={`Offres remises, gagnées et perdues par ${few ? 'trimestre' : 'mois'}`}
                height={250}
                labels={bars.map((m) => m.label)}
                series={RESULTS.map((s) => ({ ...s, values: bars.map((m) => m[s.key]) }))}
              />
            </>
          )}
        </Section>
      </div>
      <Section
        title="Repères"
        intro={`Sur la période, comparée à celle du ${formatDay(was.from, 'court')} au ${formatDay(was.to, 'court')} quand elle a des données.`}
      >
        <div className="gap-x-12 md:columns-2">
          {marks.map(([l, v, note]) => (
            <div key={l} className="break-inside-avoid">
              <Row
                label={
                  <>
                    {l}
                    {note && <span className="block text-xs text-gris">{note}</span>}
                  </>
                }
              >
                <span className="font-medium text-encre">{v}</span>
              </Row>
            </div>
          ))}
        </div>
      </Section>
      {d.load.rows.length > 0 && (
        <Section
          title={`Charge restante par ${by === 'divisions' ? 'division' : d.load.by}`}
          actions={
            d.load.divisions.length > 1 && (
              <Segmented<'rows' | 'divisions'>
                label="Regrouper la charge"
                value={by}
                onChange={setBy}
                options={[
                  ['rows', 'Activité'],
                  ['divisions', 'Division'],
                ]}
              />
            )
          }
          intro="Jours de contribution encore à produire, répartis sur les six prochaines semaines selon les dates prévues."
        >
          <Heat
            columns={d.load.weeks.map((w: string) => `sem. du ${formatDay(w, 'court')}`)}
            rows={(by === 'divisions' ? d.load.divisions : d.load.rows).map((r: any) => ({
              key: r.key,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  {r.color !== null && <Swatch color={r.color} />}
                  {r.label}
                </span>
              ),
              values: r.days,
            }))}
          />
        </Section>
      )}
      <Breakdown d={d} onFilter={onFilter} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Section title="Contributions par personne">
          {d.people.length ? (
            <Scroll>
              <table className="grille">
                <thead>
                  <tr>
                    <th>Personne</th>
                    <th className="num">Ouvertes</th>
                    <th className="num">En retard</th>
                    <th className="num">Terminées</th>
                    <th className="num">À l’heure</th>
                    <th className="num">Reste</th>
                  </tr>
                </thead>
                <tbody>
                  {d.people.slice(0, 12).map((x: any) => (
                    <tr key={x.id}>
                      <td className="font-medium">{x.name}</td>
                      <td className="num">{x.open || ''}</td>
                      <td className={cx('num', x.late && 'font-bold text-critique')}>{x.late || ''}</td>
                      <td className="num">{x.done || ''}</td>
                      <td className="num">{x.onTime === null ? '' : pct(x.onTime)}</td>
                      <td className="num">{x.restDays ? `${num(x.restDays)} j` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          ) : (
            <Empty title="Aucune contribution sur ce périmètre" />
          )}
        </Section>
        <div className="space-y-5">
          <Section title="Remises à surveiller">
            {d.attention.length ? (
              <ul className="liste">
                {d.attention.slice(0, 6).map((a: any) => (
                  <li key={a.id} className="border-b border-filet py-2">
                    <Link
                      to={`/affaires/${a.id}`}
                      className="grid gap-x-4 text-sm hover:text-accent sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto]"
                    >
                      <span className="font-medium">{a.client}</span>
                      <Health level={a.level} summary={a.summary} label={false} />
                      <span className="chiffres text-gris">{formatDay(a.dueAt, 'court')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gris">Aucune alerte sur ce périmètre.</p>
            )}
          </Section>
          <Section
            title="Qualité des réponses"
            intro={k.audits ? `Moyenne de ${plural(k.audits, 'audit')}, score global ${k.auditScore} sur 100.` : undefined}
          >
            {k.audits ? (
              <BarRows
                max={100}
                rows={d.quality.map((x: any) => ({
                  key: x.key,
                  label: x.label,
                  value: x.score ?? 0,
                  color: (x.score ?? 0) < 75 ? 'var(--color-attention)' : undefined,
                  title: (x.score ?? 0) < 75 ? 'Sous 75 sur 100, axe à renforcer' : undefined,
                }))}
              />
            ) : (
              <Empty title="Aucun audit sur la période" />
            )}
          </Section>
        </div>
      </div>
      <Reliability />
      {d.lessons.length > 0 && (
        <Section title="Motifs de résultat" intro="Tels que saisis dans les retours d’expérience.">
          <ul className="grid gap-x-8 xl:grid-cols-2">
            {d.lessons.map((l: any) => (
              <li key={l.id} className="border-b border-filet py-2.5 text-sm">
                <Link to={`/affaires/${l.id}/rex`} className="font-medium hover:text-accent">
                  {l.name}
                </Link>
                <span className="text-gris">, {l.outcome.toLowerCase()}</span>
                <span className="block">{l.reason}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
const RESULTS = [
  { key: 'sent', name: 'Remises', color: 'var(--color-serie-2)' },
  { key: 'won', name: 'Gagnées', color: 'var(--color-serie-1)' },
  { key: 'lost', name: 'Perdues', color: 'var(--color-serie-3)' },
];
/** Un seul tableau, lu selon l'axe choisi. Cliquer une ligne filtre toute la page. */
function Breakdown({ d, onFilter }: { d: any; onFilter(k: string, v: string): void }) {
  const [axis, set] = useLocal<Axis>('statistiques-axe', 'type'),
    rows: any[] =
      { type: d.byType, consultation: d.byConsultation, commercial: d.byOwner, division: d.byDivision, client: d.byClient, activite: d.byActivity }[
        axis
      ] ?? d.byType,
    price = d.seePrice,
    pick = axis === 'consultation' ? null : (id: string) => id !== 'aucune' && onFilter(axis, id);
  const name = (r: any) => {
    const text = (
      <>
        {axis === 'activite' && <Swatch color={r.color} />}
        {r.label}
      </>
    );
    return pick ? (
      <button
        type="button"
        className="inline-flex items-center gap-1.5 text-left font-medium hover:text-accent hover:underline"
        title="Filtrer la page sur cette ligne"
        onClick={() => pick(r.id)}
      >
        {text}
      </button>
    ) : (
      <span className="font-medium">{text}</span>
    );
  };
  return (
    <Section
      title="Répartition"
      actions={<Segmented<Axis> label="Axe" value={axis} onChange={set} options={Object.entries(AXES) as [Axis, string][]} />}
      intro={axis === 'activite' ? 'Expertises mobilisées par les affaires ouvertes.' : undefined}
    >
      {rows.length ? (
        <Scroll>
          {axis === 'activite' ? (
            <table className="grille">
              <thead>
                <tr>
                  <th>Activité</th>
                  <th className="num">Affaires ouvertes</th>
                  <th className="num">Contributions ouvertes</th>
                  <th className="num">En retard</th>
                  <th className="num">Jours restants</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id}>
                    <td>{name(x)}</td>
                    <td className="num">{x.affairs}</td>
                    <td className="num">{x.tasks || ''}</td>
                    <td className={cx('num', x.late && 'font-bold text-critique')}>{x.late || ''}</td>
                    <td className="num">{x.days ? num(x.days) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="grille">
              <thead>
                <tr>
                  <th>{AXES[axis]}</th>
                  <th className="num">Ouvertes</th>
                  {price && <th className="num">Chiffré en cours</th>}
                  <th className="num">Remises</th>
                  <th className="num">Gagnées</th>
                  <th className="num">Perdues</th>
                  <th className="num">Réussite</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 25).map((r) => (
                  <tr key={r.id}>
                    <td>{name(r)}</td>
                    <td className="num">{r.open || ''}</td>
                    {price && <td className="num">{r.amount ? euros(r.amount) : ''}</td>}
                    <td className="num">{r.sent || ''}</td>
                    <td className="num">{r.won || ''}</td>
                    <td className="num">{r.lost || ''}</td>
                    <td className="num font-medium">{r.rate === null ? '' : pct(r.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Scroll>
      ) : (
        <p className="text-sm text-gris">Aucune donnée sur cet axe.</p>
      )}
    </Section>
  );
}
/** Chaque affaire est un élément nommé : avec quelques dizaines de dossiers, voir lesquels compte plus que voir combien. */
function Stages({ d }: { d: any }) {
  const open = d.affairs.filter((a: any) => a.state === 'active' && !a.submittedAt),
    tone: Record<string, string> = {
      risque: 'bg-critique-fond text-critique ring-critique/40',
      vigilance: 'bg-attention-fond text-attention-texte ring-attention/40',
      maitrisee: 'bg-voile text-encre ring-brume/50',
    };
  if (d.kpis.open > 40)
    return (
      <BarRows
        rows={d.pipeline.map((x: any) => ({ key: x.stage, label: x.label, value: x.count, note: x.amount ? eurosCompact(x.amount) : null }))}
      />
    );
  return (
    <ul className="liste">
      {d.pipeline.map((x: any) => (
        <li key={x.stage} className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-start gap-3 border-b border-filet py-1.5 text-sm">
          <span className={cx('pt-0.5', !x.count && 'text-gris-clair')}>{x.label}</span>
          <span className="flex flex-wrap gap-1">
            {open
              .filter((a: any) => a.stage === x.stage)
              .map((a: any) => (
                <Link
                  key={a.id}
                  to={`/affaires/${a.id}`}
                  title={a.name}
                  className={cx('serre rounded-sm px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset hover:ring-2', tone[a.level] ?? tone.maitrisee)}
                >
                  {a.client}
                </Link>
              ))}
          </span>
          <span className="chiffres pt-0.5 font-medium">{x.amount ? eurosCompact(x.amount) : ''}</span>
        </li>
      ))}
    </ul>
  );
}
/** Ce que valent les prévisions : chaque consultation close est estimée sans elle-même, puis comparée à son résultat. */
function Reliability() {
  const { can, has } = useSession(),
    open = has('predictif') && can('pilotage.global', 'pilotage.division', 'agent.superviser'),
    q = useApi<any>(open ? '/previsions/qualite' : null);
  if (!open) return null;
  return (
    <Section
      title="Fiabilité de la prévision"
      intro="Chaque consultation close est estimée comme si elle n’était pas connue, puis comparée à son résultat."
      actions={
        can('donnees.importer') && (
          <Button small icon={FileUp} to="/echanges/importer?nature=historique">
            Importer un historique
          </Button>
        )
      }
    >
      <Loader query={q} lines={4}>
        {(d) => {
          const x = d.quality;
          return !x ? (
            <p className="text-sm text-gris">
              {plural(d.sample, 'consultation close', 'consultations closes')} : il en faut huit au moins pour mesurer la prévision, et une trentaine
              pour s’y fier.
            </p>
          ) : (
            <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              <div>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
                  <div>
                    <dt className="text-sm text-gris">Bon pronostic</dt>
                    <dd className="chiffres text-2xl font-bold">{pct(x.hits)}</dd>
                    <dd className="text-xs text-gris">des {num(x.n)} consultations closes</dd>
                  </div>
                  <div>
                    <dt className="text-sm text-gris">Gain sur la moyenne</dt>
                    <dd className={cx('chiffres text-2xl font-bold', x.brier >= x.reference && 'text-attention-texte')}>
                      {x.brier < x.reference ? pct(1 - x.brier / x.reference) : 'Aucun'}
                    </dd>
                    <dd className="text-xs text-gris">d’erreur en moins qu’en annonçant toujours {pct(d.baseRate)}</dd>
                  </div>
                </dl>
                <p className="mt-5 text-xs text-gris">
                  {d.imported ? `${plural(d.imported, 'consultation importée', 'consultations importées')} dans l’historique. ` : ''}
                  {d.live
                    ? `Sur ${plural(d.live.n, 'affaire')} estimée${d.live.n > 1 ? 's' : ''} avant décision, l’erreur est de ${num(d.live.brier, 2)}.`
                    : 'Aucune affaire estimée ici n’a encore été décidée.'}{' '}
                  {x.n < 30 ? 'L’échantillon reste court : lisez ces chiffres avec prudence.' : ''}
                </p>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium">Annoncé et constaté</p>
                <Scroll>
                  <table className="grille min-w-[24rem]">
                    <thead>
                      <tr>
                        <th>Chances annoncées</th>
                        <th className="num">Affaires</th>
                        <th className="num">Moyenne annoncée</th>
                        <th className="num">Gagnées</th>
                      </tr>
                    </thead>
                    <tbody>
                      {x.bands.map((b: any) => (
                        <tr key={b.from}>
                          <td data-titre className="font-medium">
                            De {pct(b.from)} à {pct(b.to)}
                          </td>
                          <td className="num">{b.n}</td>
                          <td className="num">{pct(b.announced)}</td>
                          <td className="num font-medium">{pct(b.real)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              </div>
            </div>
          );
        }}
      </Loader>
    </Section>
  );
}
