/** Agents IA de l'entreprise : ce qu'ils proposent, ce que fait chacun, et leur supervision. */
import { useQuery } from '@tanstack/react-query';
import { Bot, Settings2, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { CALLS } from '@shared/models.ts';
import { AGENTS, RUN_STATUSES, type AgentKey, type RunStatus } from '@shared/agents.ts';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { num, pct, plural } from '@shared/format.ts';
import { BarRows, Curves, DataView } from '../charts/index.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Card,
  Drawer,
  Empty,
  Field,
  Kpi,
  Loader,
  Modal,
  Notice,
  NumberInput,
  PageHeader,
  Scroll,
  Segmented,
  Switch,
  TabsNav,
  Tag,
  Textarea,
} from '../ui/index.tsx';
import { AgentFlow, AgentMark, agentName, EngineTag, NoProposal, Proposals, RUN_TONE, RunDrawer, type AgentState } from './parts.tsx';

export function Agents() {
  const { can } = useSession(),
    see = can('agent.superviser');
  return (
    <>
      <PageHeader
        title="Agents IA"
        intro="Huit agents spécialisés lisent les dossiers, comparent, préparent et surveillent. Ils proposent ; une personne décide."
        actions={
          can('admin.ia') && (
            <Button icon={Settings2} to="/administration/ia">
              Modèles d’IA
            </Button>
          )
        }
      >
        {see && (
          <TabsNav
            label="Rubriques"
            items={[
              { to: '/agents', label: 'Équipe et propositions', end: true },
              { to: '/agents/supervision', label: 'Supervision' },
            ]}
            className="-mb-3"
          />
        )}
      </PageHeader>
      <Body>
        <Routes>
          <Route index element={<Team />} />
          <Route path="supervision" element={see ? <Watch /> : <Navigate to="/agents" replace />} />
        </Routes>
      </Body>
    </>
  );
}
const useSettings = (on: boolean) => useQuery<any>({ queryKey: ['/admin/reglages'], queryFn: () => api.get('/admin/reglages'), enabled: on });
function Team() {
  const { can } = useSession(),
    q = useApi<any>('/agents'),
    decide = can('agent.valider'),
    wait = useApi<any[]>(decide ? '/agents/propositions' : null),
    admin = can('admin.ia'),
    settings = useSettings(admin),
    [open, setOpen] = useState<AgentKey | null>(null),
    [guide, setGuide] = useState<AgentKey | null>(null),
    rules = settings.data?.agents;
  const flip = useAct(
    (k: AgentKey) =>
      api.put('/admin/reglages/agents', { ...rules, off: rules.off.includes(k) ? rules.off.filter((x: string) => x !== k) : [...rules.off, k] }),
    { done: 'Réglage enregistré', refresh: ['/agents', '/admin/reglages'] },
  );
  const state = useMemo(
    () =>
      Object.fromEntries(
        (q.data?.agents ?? []).map((a: any) => [a.key, { enabled: a.enabled, proposals: (wait.data ?? []).filter((p) => p.agent === a.key).length }]),
      ) as Partial<Record<AgentKey, AgentState>>,
    [q.data, wait.data],
  );
  return (
    <Loader query={q} lines={8}>
      {(d) => (
        <>
          {!d.model.ready && (
            <Notice title="Aucun modèle de langage n’est relié">
              {d.model.reason} Sans lui, les agents calculent, comparent et préparent des trames sourcées à partir de vos données. Avec lui, ils
              rédigent et raisonnent sur le texte, toujours sous votre décision.
            </Notice>
          )}
          <Card title="Enchaînement">
            <AgentFlow state={state} onPick={setOpen} />
          </Card>
          {decide && (
            <Card title="Propositions à décider" count={wait.data?.length} intro="Toutes affaires confondues, dans la limite de vos droits.">
              {wait.data ? (
                wait.data.length ? (
                  <Proposals list={wait.data} canDecide withAffair short={3} />
                ) : (
                  <NoProposal />
                )
              ) : (
                <p className="text-sm text-gris">Lecture</p>
              )}
            </Card>
          )}
          <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-4">
            {d.agents.map((a: any) => (
              <Card key={a.key} className="flex flex-col">
                <div className="flex items-start gap-3">
                  <AgentMark agent={a.key} size={40} tone={a.enabled ? undefined : 'bg-pilule text-gris'} />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base">{a.name}</h2>
                    <p className="text-xs text-gris">
                      {a.runs
                        ? `${plural(a.runs, 'mission')} en 30 jours${a.lastAt ? `, la dernière le ${formatDay(a.lastAt)}` : ''}`
                        : 'Aucune mission en 30 jours'}
                    </p>
                  </div>
                  {admin && rules && (
                    <Switch hidden checked={a.enabled} disabled={flip.isPending} label={`${a.name} actif`} onChange={() => flip.mutate(a.key)} />
                  )}
                </div>
                <p className="mt-3 text-sm">{a.job}</p>
                <dl className="mt-3 space-y-2 text-xs">
                  <div>
                    <dt className="text-gris">Lit</dt>
                    <dd className="text-sm">{a.reads}</dd>
                  </div>
                  <div>
                    <dt className="text-gris">Rend</dt>
                    <dd className="text-sm">{a.gives}</dd>
                  </div>
                </dl>
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                  <Button small icon={Wrench} onClick={() => setOpen(a.key)}>
                    {plural(a.tools.length, 'outil')}
                  </Button>
                  {admin && rules && (
                    <Button small kind="discret" onClick={() => setGuide(a.key)}>
                      {rules.notes[a.key] ? 'Consigne permanente' : 'Donner une consigne'}
                    </Button>
                  )}
                  {!a.enabled && <Tag>Désactivé</Tag>}
                </div>
              </Card>
            ))}
          </div>
          {open && <Tools a={d.agents.find((x: any) => x.key === open)} onClose={() => setOpen(null)} />}
          {guide && rules && <Guide k={guide} rules={rules} onClose={() => setGuide(null)} />}
        </>
      )}
    </Loader>
  );
}
function Tools({ a, onClose }: { a: any; onClose(): void }) {
  return (
    <Drawer
      open
      onClose={onClose}
      label={a.name}
      title={
        <div className="flex items-start gap-3">
          <AgentMark agent={a.key} />
          <div>
            <h2 className="text-lg">{a.name}</h2>
            <p className="text-sm text-gris">{a.job}</p>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <section>
          <h3 className="mb-1.5">Ordre de passage</h3>
          <p className="text-sm">
            {a.after.length ? `Reprend le travail de : ${a.after.map((x: AgentKey) => AGENTS[x].name).join(', ')}.` : 'Ouvre l’enchaînement.'}
          </p>
        </section>
        <section>
          <h3 className="mb-1.5">Outils</h3>
          <p className="mb-2 text-xs text-gris">Les mêmes avec ou sans modèle de langage. Chaque appel est tracé dans le déroulé de la mission.</p>
          <ul className="divide-y divide-filet">
            {a.tools.map((t: any) => (
              <li key={t.name} className="py-2.5 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  {t.label}
                  {t.decides && <Tag tone="attention">Propose</Tag>}
                </p>
                <p className="text-gris">{t.description}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Drawer>
  );
}
function Guide({ k, rules, onClose }: { k: AgentKey; rules: any; onClose(): void }) {
  const [text, set] = useState<string>(rules.notes[k] ?? ''),
    act = useAct(
      () =>
        api.put('/admin/reglages/agents', {
          ...rules,
          notes: Object.fromEntries(Object.entries({ ...rules.notes, [k]: text.trim() }).filter(([, v]) => v)),
        }),
      { done: 'Consigne enregistrée', refresh: ['/admin/reglages'], onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Consigne permanente : ${AGENTS[k].name}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <Field
        label="Consigne"
        hint="Transmise à l’agent à chaque mission confiée à un modèle de langage : vocabulaire de l’entreprise, points à toujours vérifier. Elle ne lui donne aucun droit de plus."
      >
        {(id) => <Textarea id={id} rows={7} maxLength={3000} value={text} onChange={(e) => set(e.target.value)} />}
      </Field>
    </Modal>
  );
}

/* ---------- Supervision ---------- */
type Days = '7' | '30' | '90';
function Watch() {
  const { can } = useSession(),
    [days, setDays] = useState<Days>('30'),
    q = useApi<any>(`/agents/supervision?jours=${days}`),
    settings = useSettings(can('admin.ia')),
    [run, setRun] = useState<{ base: string; id: string } | null>(null),
    [limits, setLimits] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Days>
          label="Période"
          value={days}
          onChange={setDays}
          options={[
            ['7', '7 jours'],
            ['30', '30 jours'],
            ['90', '90 jours'],
          ]}
        />
        {settings.data?.agents && (
          <Button icon={Settings2} onClick={() => setLimits(true)}>
            Limites
          </Button>
        )}
      </div>
      <Loader query={q} lines={10}>
        {(d) => {
          const sum = (k: string) => d.agents.reduce((n: number, a: any) => n + (a[k] ?? 0), 0),
            runs = sum('runs'),
            decided = sum('accepted') + sum('refused');
          return (
            <>
              <Card>
                <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 xl:grid-cols-5">
                  <Kpi label="Missions" value={num(runs)} sub={sum('failed') ? `${plural(sum('failed'), 'échec')}` : 'Aucun échec'} />
                  <Kpi
                    label="Avec un modèle"
                    value={runs ? pct(sum('withModel') / runs) : '0 %'}
                    sub="Les autres suivent les règles de l’application"
                  />
                  <Kpi label="Propositions" value={num(sum('proposed'))} sub={`${plural(decided, 'décidée')}`} />
                  <Kpi label="Acceptées" value={decided ? pct(sum('accepted') / decided) : 'Sans objet'} sub="Part des propositions décidées" />
                  <Kpi
                    label="Dépense du mois"
                    value={`${num(d.budget.spent, 2)} $`}
                    sub={d.budget.limit ? `Plafond de ${num(d.budget.limit)} $` : 'Sans plafond'}
                  />
                </div>
              </Card>
              <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                <Card title="Missions par jour">
                  <DataView
                    labels={d.daily.map((x: any) => formatDay(x.day))}
                    series={[{ name: 'Missions', color: 'var(--color-accent)', values: d.daily.map((x: any) => x.runs) }]}
                    head="Jour"
                  >
                    <Curves
                      title="Missions par jour"
                      height={190}
                      steps
                      labels={d.daily.map((x: any) => formatDay(x.day))}
                      short={(_, i) => formatDay(d.daily[i].day, 'jm')}
                      series={[{ name: 'Missions', color: 'var(--color-accent)', values: d.daily.map((x: any) => x.runs) }]}
                    />
                  </DataView>
                </Card>
                <Card title="Utilité par agent" intro="Propositions faites, et part acceptée.">
                  {sum('proposed') ? (
                    <BarRows
                      rows={d.agents
                        .filter((a: any) => a.proposed)
                        .map((a: any) => ({ key: a.agent, label: agentName(a.agent), value: a.proposed, note: plural(a.accepted, 'acceptée') }))}
                    />
                  ) : (
                    <p className="text-sm text-gris">Aucune proposition sur la période.</p>
                  )}
                </Card>
              </div>
              <Card title="Par agent">
                <div className="overflow-x-auto">
                  <table className="grille min-w-[46rem]">
                    <thead>
                      <tr>
                        <th>Agent</th>
                        <th className="num">Missions</th>
                        <th className="num">Échecs</th>
                        <th className="num">Durée moyenne</th>
                        <th className="num">Proposées</th>
                        <th className="num">Acceptées</th>
                        <th className="num">Refusées</th>
                        <th className="num">Jetons</th>
                        <th className="num">Coût</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.agents.map((a: any) => (
                        <tr key={a.agent}>
                          <td>
                            <span className="inline-flex items-center gap-2 font-medium">
                              <AgentMark agent={a.agent} size={24} />
                              {agentName(a.agent)}
                            </span>
                          </td>
                          <td className="num">{a.runs}</td>
                          <td className="num">{a.failed || ''}</td>
                          <td className="num">{a.seconds === null ? '' : a.seconds < 1 ? '< 1 s' : `${num(a.seconds)} s`}</td>
                          <td className="num">{a.proposed || ''}</td>
                          <td className="num">{a.accepted || ''}</td>
                          <td className="num">{a.refused || ''}</td>
                          <td className="num">{a.tokens ? num(a.tokens) : ''}</td>
                          <td className="num">{a.cost ? `${num(a.cost, 2)} $` : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!d.agents.length && <p className="py-3 text-sm text-gris">Aucune mission sur la période.</p>}
                </div>
              </Card>
              <div className="grid items-start gap-5 xl:grid-cols-2">
                <Card title="Appels aux modèles">
                  {d.models.length ? (
                    <Scroll>
                      <table className="grille">
                        <thead>
                          <tr>
                            <th>Modèle</th>
                            <th>Usage</th>
                            <th className="num">Appels</th>
                            <th className="num">Erreurs</th>
                            <th className="num">Jetons lus</th>
                            <th className="num">Écrits</th>
                            <th className="num">Coût</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.models.map((m: any, i: number) => (
                            <tr key={i}>
                              <td className="font-medium">
                                {m.model}
                                <span className="block text-xs font-normal text-gris">{m.provider}</span>
                              </td>
                              <td>{CALLS[m.purpose] ?? m.purpose}</td>
                              <td className="num">{m.calls}</td>
                              <td className="num">{m.errors || ''}</td>
                              <td className="num">{num(m.input)}</td>
                              <td className="num">{num(m.output)}</td>
                              <td className="num">{num(m.cost, 2)} $</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </Scroll>
                  ) : (
                    <Empty icon={Bot} title="Aucun appel sur la période">
                      {d.budget.ready ? 'Les missions ont suivi les règles de l’application.' : d.budget.reason}
                    </Empty>
                  )}
                </Card>
                <Card title="Erreurs récentes" count={d.errors.length || undefined}>
                  {d.errors.length ? (
                    <ul className="liste">
                      {d.errors.map((e: any, i: number) => (
                        <li key={i} className="border-b border-filet py-2.5 text-sm">
                          <p>{e.message}</p>
                          <p className="chiffres text-xs text-gris">
                            {agentName(e.place)}, {formatDateTime(e.at)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gris">Aucune erreur sur la période.</p>
                  )}
                </Card>
              </div>
              <Card title="Dernières missions">
                {d.runs.length ? (
                  <Scroll>
                    <table className="grille min-w-[48rem]">
                      <thead>
                        <tr>
                          <th>Agent</th>
                          <th>Affaire</th>
                          <th>Résultat</th>
                          <th>État</th>
                          <th>Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.runs.map((r: any) => (
                          <tr key={r.id} className="ouvrable">
                            <td className="whitespace-nowrap">
                              <button
                                type="button"
                                disabled={!r.affairId}
                                onClick={() => setRun({ base: `/affaires/${r.affairId}`, id: r.id })}
                                className="font-medium text-accent hover:underline disabled:text-encre disabled:no-underline"
                              >
                                {agentName(r.agent)}
                              </button>
                            </td>
                            <td className="whitespace-nowrap">
                              {r.affairId ? (
                                <Link to={`/affaires/${r.affairId}/agents`} className="hover:text-accent">
                                  {r.reference}
                                </Link>
                              ) : (
                                ''
                              )}
                            </td>
                            <td className="text-gris">{r.error ?? r.summary}</td>
                            <td>
                              <span className="inline-flex gap-1.5">
                                <Tag tone={RUN_TONE[r.status as RunStatus]}>{RUN_STATUSES[r.status as RunStatus]}</Tag>
                                <EngineTag engine={r.engine} model={r.model} />
                              </span>
                            </td>
                            <td className="chiffres whitespace-nowrap text-xs text-gris">{formatDateTime(r.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Scroll>
                ) : (
                  <p className="text-sm text-gris">
                    {d.elsewhere ? 'Aucune mission sur les affaires qui vous sont ouvertes.' : 'Aucune mission sur la période.'}
                  </p>
                )}
                {d.elsewhere > 0 && (
                  <p className="mt-3 text-xs text-gris">
                    {plural(d.elsewhere, 'mission')} sur des affaires qui ne vous sont pas ouvertes : comptées plus haut, sans leur détail.
                  </p>
                )}
              </Card>
            </>
          );
        }}
      </Loader>
      {run && <RunDrawer key={run.id} base={run.base} id={run.id} onClose={() => setRun(null)} />}
      {limits && <Limits rules={settings.data.agents} onClose={() => setLimits(false)} />}
    </>
  );
}
function Limits({ rules, onClose }: { rules: any; onClose(): void }) {
  const [v, set] = useState({ maxSteps: rules.maxSteps, keepDays: rules.keepDays }),
    act = useAct(() => api.put('/admin/reglages/agents', { ...rules, ...v }), {
      done: 'Limites enregistrées',
      refresh: ['/admin/reglages'],
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Limites des agents"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Étapes par mission, au plus" hint="Au-delà, l’agent s’arrête et rend ce qu’il a. De 2 à 40.">
          {(id) => <NumberInput id={id} value={v.maxSteps} onValue={(n) => n && set({ ...v, maxSteps: Math.max(2, Math.min(40, Math.round(n))) })} />}
        </Field>
        <Field
          label="Conservation du déroulé, en jours"
          hint="Passé ce délai, les étapes détaillées sont effacées ; le résultat et les décisions restent."
        >
          {(id) => (
            <NumberInput id={id} value={v.keepDays} onValue={(n) => n && set({ ...v, keepDays: Math.max(7, Math.min(3650, Math.round(n))) })} />
          )}
        </Field>
        <p className="text-xs text-gris">Le budget mensuel et le choix des modèles se règlent dans Administration, Modèles d’IA.</p>
      </div>
    </Modal>
  );
}
