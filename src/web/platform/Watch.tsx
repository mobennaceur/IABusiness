/** Supervision : usage, travaux de fond, erreurs. Une erreur garde son message technique, sans donnée de dossier. */
import { CircleCheck, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { CONNECTION_STATUSES, CONNECTORS, RUN_OUTCOMES, type ConnectorKind } from '@shared/connectors.ts';
import { addDays, diffDays, formatDateTime, formatDay, monthLabel, today, type Day } from '@shared/dates.ts';
import { num, plural } from '@shared/format.ts';
import { JOB_LABELS } from '@shared/jobs.ts';
import { METRICS, type Metric } from '@shared/saas.ts';
import { Columns } from '../charts/index.tsx';
import { useAct } from '../lib/hooks.tsx';
import { Body, Button, Card, Empty, Filter, Loader, Notice, PageHeader, Scroll, Segmented, Switch, TabsNav, Tag, type Tone } from '../ui/index.tsx';
import { desk, useDesk, useOperator } from './lib.tsx';

const TABS = [
  { to: '/plateforme/supervision', label: 'Usage', end: true },
  { to: '/plateforme/supervision/integrations', label: 'Intégrations' },
  { to: '/plateforme/supervision/travaux', label: 'Travaux' },
  { to: '/plateforme/supervision/erreurs', label: 'Erreurs' },
];
export function Watch() {
  const at = useParams()['*'] ?? '';
  return (
    <>
      <PageHeader title="Supervision">
        <TabsNav items={TABS} label="Supervision" />
      </PageHeader>
      <Body>{at === 'integrations' ? <Integrations /> : at === 'travaux' ? <Jobs /> : at === 'erreurs' ? <Errors /> : <Usage />}</Body>
    </>
  );
}

/** Un compte par jour sur un mois, par semaine sur un trimestre, par mois sur un an : des colonnes assez larges pour se comparer. */
const SPAN = {
  '30': ['par jour', (d: Day) => d, (k: string) => formatDay(k, 'court')],
  '90': ['par semaine', (d: Day) => addDays(d, -(((diffDays('2026-01-05', d) % 7) + 7) % 7)), (k: string) => formatDay(k, 'court')],
  '365': ['par mois', (d: Day) => d.slice(0, 7), (k: string) => monthLabel(k)],
} as const satisfies Record<string, readonly [string, (d: Day) => string, (k: string) => string]>;
function Usage() {
  const [days, setDays] = useState<keyof typeof SPAN>('30'),
    [metric, setMetric] = useState<Metric>('connexions'),
    q = useDesk<any>(`/plateforme/usage?jours=${days}`, { placeholderData: (x: any) => x }),
    from = addDays(today(), 1 - Number(days)),
    axis = Array.from({ length: Number(days) }, (_, i) => addDays(from, i));
  return (
    <Loader query={q} lines={9}>
      {(d) => {
        const [per, keyOf, nameOf] = SPAN[days],
          value = new Map(d.days.filter((x: any) => x.metric === metric).map((x: any) => [x.day, x.value])),
          /* La première semaine, ou le premier mois, est entamée : la montrer ferait croire à un creux. */ groups = [
            ...Map.groupBy(axis, (a) => keyOf(a)),
          ],
          bars = (days === '30' || keyOf(addDays(from, -1)) !== groups[0]![0] ? groups : groups.slice(1)).map(([k, l]) => ({
            label: nameOf(k),
            n: l.reduce((n, a) => n + Number(value.get(a) ?? 0), 0),
          })),
          firms = [...Map.groupBy(d.tenants as any[], (x) => x.id)].map(([id, l]) => ({
            id,
            name: l[0].name,
            of: Object.fromEntries(l.map((x: any) => [x.metric, x.value])) as Record<string, number>,
          })),
          used = (Object.keys(METRICS) as Metric[]).filter((m) => d.days.some((x: any) => x.metric === m) && m !== 'octets'),
          cols = used.slice(0, 7);
        return (
          <>
            {d.showcase && (
              <Notice title="Activité fictive">
                Les compteurs des entreprises clientes sont livrés avec la démonstration. Seuls ceux du cabinet de démonstration suivent ce que vous y
                faites.
              </Notice>
            )}
            <Card
              title={`${METRICS[metric]} ${per}`}
              actions={
                <>
                  <Filter
                    aria-label="Mesure"
                    value={metric}
                    onChange={(e) => setMetric(e.target.value as Metric)}
                    options={used.map((m) => [m, METRICS[m]] as [string, string])}
                  />
                  <Segmented
                    label="Durée"
                    value={days}
                    onChange={(v) => setDays(v as keyof typeof SPAN)}
                    options={[
                      ['30', '30 jours'],
                      ['90', '90 jours'],
                      ['365', 'Un an'],
                    ]}
                  />
                </>
              }
            >
              <Columns
                title={`${METRICS[metric]} ${per}`}
                labels={bars.map((x) => x.label)}
                series={[{ name: METRICS[metric], color: 'var(--color-serie-1)', values: bars.map((x) => x.n) }]}
                format={(n) => num(n, 0)}
              />
            </Card>
            <Card title="Par entreprise">
              {firms.length ? (
                <Scroll>
                  <table className="grille min-w-[50rem]">
                    <thead>
                      <tr>
                        <th>Entreprise</th>
                        {cols.map((m) => (
                          <th key={m} className="text-right!">
                            {METRICS[m]}
                          </th>
                        ))}
                        <th className="text-right!">Volume déposé</th>
                      </tr>
                    </thead>
                    <tbody>
                      {firms.map((f) => (
                        <tr key={f.id}>
                          <td data-titre>
                            <Link to={`/plateforme/organisations/${f.id}`} className="lien font-medium">
                              {f.name}
                            </Link>
                          </td>
                          {cols.map((m) => (
                            <td key={m} className="chiffres text-right">
                              {f.of[m] ? num(f.of[m], 0) : ''}
                            </td>
                          ))}
                          <td className="chiffres text-right">{f.of.octets ? `${num(f.of.octets / 1_048_576)} Mo` : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              ) : (
                <p className="text-sm text-gris">Aucune activité sur la période.</p>
              )}
            </Card>
            <Card title="Appels aux modèles d’IA" intro="Consommation des clés confiées par chaque entreprise.">
              {d.ai.length ? (
                <Scroll>
                  <table className="grille min-w-[44rem]">
                    <thead>
                      <tr>
                        <th>Entreprise</th>
                        <th className="text-right!">Appels</th>
                        <th className="text-right!">Échecs</th>
                        <th className="text-right!">Jetons lus</th>
                        <th className="text-right!">Jetons produits</th>
                        <th className="text-right!">Durée moyenne</th>
                        <th className="text-right!">Coût</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.ai.map((x: any) => (
                        <tr key={x.id}>
                          <td data-titre className="font-medium">
                            {x.name}
                          </td>
                          <td className="chiffres text-right">{num(x.calls, 0)}</td>
                          <td className="chiffres text-right">{x.failures || ''}</td>
                          <td className="chiffres text-right">{num(x.inputTokens, 0)}</td>
                          <td className="chiffres text-right">{num(x.outputTokens, 0)}</td>
                          <td className="chiffres text-right">{num((x.avgMs ?? 0) / 1000)} s</td>
                          <td className="chiffres text-right font-medium">{num(x.costUsd, 2)} $</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              ) : (
                <p className="text-sm text-gris">Aucun appel sur la période : les entreprises travaillent avec le moteur de règles.</p>
              )}
            </Card>
          </>
        );
      }}
    </Loader>
  );
}
const LINK_TONE: Record<string, Tone> = {
    a_configurer: 'neutre',
    a_verifier: 'attention',
    operationnelle: 'succes',
    en_erreur: 'critique',
    suspendue: 'neutre',
  },
  RUN_TONE: Record<string, Tone> = { en_cours: 'info', terminee: 'succes', partielle: 'attention', echec: 'critique' };
/** Santé des connecteurs : ce qui marche, ce qui est arrêté, et pourquoi. Le contenu échangé n'est pas lisible d'ici. */
function Integrations() {
  const q = useDesk<any>('/plateforme/integrations', { refetchInterval: 30_000 });
  return (
    <Loader query={q} lines={8}>
      {(d) => (
        <Card
          title="Connecteurs des entreprises"
          count={d.rows.length || undefined}
          intro={
            d.waiting.events || d.waiting.index
              ? `En attente : ${[d.waiting.events && plural(d.waiting.events, 'événement à envoyer', 'événements à envoyer'), d.waiting.index && plural(d.waiting.index, 'source à indexer', 'sources à indexer')].filter(Boolean).join(', ')}.`
              : undefined
          }
        >
          {d.rows.length ? (
            <Scroll>
              <table className="grille min-w-[60rem]">
                <thead>
                  <tr>
                    <th>Entreprise</th>
                    <th>Connecteur</th>
                    <th>État</th>
                    <th>Dernier passage</th>
                    <th>Prochain</th>
                    <th className="text-right!">Passages en 7 jours</th>
                    <th className="text-right!">En échec</th>
                    <th className="text-right!">Envois non remis</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((x: any) => (
                    <tr key={x.id}>
                      <td data-titre>
                        <Link to={`/plateforme/organisations/${x.tenantId}`} className="lien font-medium">
                          {x.tenantName}
                        </Link>
                      </td>
                      <td>{CONNECTORS[x.kind as ConnectorKind]?.name ?? x.kind}</td>
                      <td>
                        <Tag tone={LINK_TONE[x.status] ?? 'neutre'}>
                          {CONNECTION_STATUSES[x.status as keyof typeof CONNECTION_STATUSES] ?? x.status}
                        </Tag>
                        {x.lastError && <span className="mt-1 block max-w-80 text-xs text-critique">{x.lastError}</span>}
                      </td>
                      <td>
                        {x.lastRun ? (
                          <>
                            <Tag tone={RUN_TONE[x.lastRun.status] ?? 'neutre'}>
                              {RUN_OUTCOMES[x.lastRun.status as keyof typeof RUN_OUTCOMES] ?? x.lastRun.status}
                            </Tag>
                            <span className="chiffres mt-1 block text-xs text-gris">{formatDateTime(x.lastRun.at)}</span>
                          </>
                        ) : (
                          <span className="text-gris">Aucun</span>
                        )}
                      </td>
                      <td className="chiffres">{x.nextRunAt ? formatDateTime(x.nextRunAt) : ''}</td>
                      <td className="chiffres text-right">{x.runs || ''}</td>
                      <td className={`chiffres text-right ${x.failed ? 'font-bold text-critique' : ''}`}>
                        {x.failed || ''}
                        {x.partial ? (
                          <span className="block text-xs font-normal text-gris">{plural(x.partial, 'avec écarts', 'avec écarts')}</span>
                        ) : (
                          ''
                        )}
                      </td>
                      <td className={`chiffres text-right ${x.undelivered ? 'font-bold text-critique' : ''}`}>{x.undelivered || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          ) : (
            <p className="text-sm text-gris">Aucune entreprise n’a encore branché de connecteur.</p>
          )}
        </Card>
      )}
    </Loader>
  );
}
const JOB: Record<string, [string, Tone]> = {
  en_attente: ['En attente', 'neutre'],
  en_cours: ['En cours', 'info'],
  termine: ['Terminé', 'succes'],
  echec: ['Échec', 'critique'],
};
function Jobs() {
  const [p, set] = useSearchParams(),
    status = p.get('statut') ?? '',
    q = useDesk<any>(`/plateforme/travaux${status ? `?statut=${status}` : ''}`, { refetchInterval: 10_000 }),
    { can } = useOperator(),
    again = useAct((id: string) => desk.post(`/plateforme/travaux/${id}/relance`), { done: 'Travail relancé' });
  return (
    <Loader query={q} lines={9}>
      {(d) => {
        const types = [...Map.groupBy(d.types as any[], (x) => x.type)];
        return (
          <>
            <Card title="Sept derniers jours">
              {types.length ? (
                <Scroll>
                  <table className="grille min-w-[36rem]">
                    <thead>
                      <tr>
                        <th>Travail</th>
                        {Object.values(JOB).map(([l]) => (
                          <th key={l} className="text-right!">
                            {l}
                          </th>
                        ))}
                        <th className="text-right!">Durée moyenne</th>
                      </tr>
                    </thead>
                    <tbody>
                      {types.map(([t, l]) => {
                        const of = (s: string) => l.find((x: any) => x.status === s);
                        return (
                          <tr key={t}>
                            <td data-titre className="font-medium">
                              {JOB_LABELS[t] ?? t}
                            </td>
                            {Object.keys(JOB).map((s) => (
                              <td key={s} className={`chiffres text-right ${s === 'echec' && of(s) ? 'font-bold text-critique' : ''}`}>
                                {of(s)?.n ?? ''}
                              </td>
                            ))}
                            <td className="chiffres text-right">
                              {of('termine')?.seconds != null
                                ? of('termine').seconds < 0.1
                                  ? 'moins de 0,1 s'
                                  : `${num(of('termine').seconds, 1)} s`
                                : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </Scroll>
              ) : (
                <p className="text-sm text-gris">Aucun travail cette semaine.</p>
              )}
            </Card>
            <Card
              title="Travaux récents"
              actions={
                <Filter
                  aria-label="État"
                  empty="Tous les états"
                  value={status}
                  onChange={(e) => set(e.target.value ? { statut: e.target.value } : {}, { replace: true })}
                  options={Object.entries(JOB).map(([k, [l]]) => [k, l] as [string, string])}
                />
              }
            >
              {d.rows.length ? (
                <Scroll>
                  <table className="grille min-w-[50rem]">
                    <thead>
                      <tr>
                        <th>Travail</th>
                        <th>Entreprise</th>
                        <th>Demandé le</th>
                        <th>État</th>
                        <th className="text-right!">Essais</th>
                        <th className="w-28" />
                      </tr>
                    </thead>
                    <tbody>
                      {d.rows.map((j: any) => (
                        <tr key={j.id}>
                          <td data-titre className="font-medium">
                            {JOB_LABELS[j.type] ?? j.type}
                          </td>
                          <td>{j.tenantName}</td>
                          <td className="chiffres">{formatDateTime(j.createdAt)}</td>
                          <td>
                            <Tag tone={JOB[j.status]![1]}>{JOB[j.status]![0]}</Tag>
                            {j.error && <span className="mt-1 block max-w-96 text-xs text-critique">{j.error}</span>}
                          </td>
                          <td className="chiffres text-right">
                            {j.attempts} sur {j.maxAttempts}
                          </td>
                          <td className="text-right">
                            {j.status === 'echec' && can('supervision.agir') && (
                              <Button small icon={RefreshCw} onClick={() => again.mutate(j.id)}>
                                Relancer
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              ) : (
                <p className="text-sm text-gris">Aucun travail dans cet état.</p>
              )}
            </Card>
          </>
        );
      }}
    </Loader>
  );
}
function Errors() {
  const [closed, setClosed] = useState(false),
    q = useDesk<any[]>(`/plateforme/erreurs?closes=${closed ? 'oui' : 'non'}`, { refetchInterval: 30_000 }),
    { can } = useOperator(),
    end = useAct((id: string) => desk.post(`/plateforme/erreurs/${id}/resolution`), { done: 'Erreur close' });
  return (
    <Loader query={q} lines={8}>
      {(rows: any[]) => (
        <Card
          title={closed ? 'Erreurs closes' : 'Erreurs ouvertes'}
          count={rows.length || undefined}
          actions={<Switch label="Voir les closes" checked={closed} onChange={setClosed} />}
        >
          {rows.length ? (
            <ul className="liste">
              {rows.map((e) => (
                <li key={e.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-filet py-3.5">
                  <div className="min-w-0 flex-[1_1_24rem]">
                    <p className="text-sm font-medium">{e.message}</p>
                    <p className="mt-0.5 text-xs text-gris">
                      {e.place}. {e.tenantName ?? 'Toutes entreprises'}. {plural(e.occurrences, 'occurrence')}, la dernière le{' '}
                      {formatDateTime(e.lastAt)}.
                    </p>
                  </div>
                  {!closed && can('supervision.agir') && (
                    <Button small icon={CircleCheck} onClick={() => end.mutate(e.id)}>
                      Clore
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CircleCheck} title={closed ? 'Aucune erreur close' : 'Aucune erreur ouverte'} />
          )}
        </Card>
      )}
    </Loader>
  );
}
