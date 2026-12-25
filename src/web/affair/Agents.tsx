/** Agents au travail sur une affaire : enchaînement, propositions à décider, contexte qu'ils partagent, missions passées. */
import { History, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { AGENT_KEYS, AGENTS, RUN_STATUSES, type AgentKey, type RunStatus } from '@shared/agents.ts';
import { formatDateTime } from '@shared/dates.ts';
import { num, plural } from '@shared/format.ts';
import { AgentFlow, AgentMark, agentName, EngineTag, NoProposal, Proposals, RUN_TONE, RunDrawer, type AgentState } from '../agents/parts.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import { Button, Card, Checkbox, Empty, Field, Filter, Loader, Modal, Notice, Segmented, Select, Tag, Textarea } from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';

const live = (s: string) => s === 'en_attente' || s === 'en_cours';
export function AffairAgents() {
  const { a, base, open } = useAffair(),
    q = useApi<any>(`${base}/agents`, { refetchInterval: (x) => ((x.state.data as any)?.runs.some((r: any) => live(r.status)) ? 1200 : false) }),
    all = useApi<any>('/agents', { staleTime: 60_000 });
  const [launch, setLaunch] = useState<AgentKey[] | null>(null),
    [run, setRun] = useState<string | null>(null),
    [view, setView] = useState<'a_decider' | 'decidees'>('a_decider'),
    [by, setBy] = useState(''),
    [past, setPast] = useState(false);
  const state = useMemo(() => {
    const s: Partial<Record<AgentKey, AgentState>> = {};
    if (!q.data) return s;
    for (const k of AGENT_KEYS) {
      const last = q.data.runs.find((r: any) => r.agent === k);
      s[k] = {
        status: last?.status,
        summary: last?.summary,
        id: last?.id,
        proposals: q.data.proposals.filter((p: any) => p.agent === k && p.status === 'proposee').length,
        enabled: all.data?.agents.find((x: any) => x.key === k)?.enabled,
      };
    }
    return s;
  }, [q.data, all.data]);
  return (
    <Wrap>
      <Loader query={q} lines={8}>
        {(d) => {
          const team = d.runs.find((r: any) => r.agent === 'equipe'),
            busy = d.runs.some((r: any) => live(r.status)),
            waiting = d.proposals.filter((p: any) => p.status === 'proposee'),
            list = (view === 'a_decider' ? waiting : d.proposals.filter((p: any) => p.status !== 'proposee')).filter(
              (p: any) => !by || p.agent === by,
            );
          return (
            <>
              <Card
                title="Équipe d’agents"
                actions={
                  <>
                    {d.runs.length > 0 && (
                      <Button icon={History} onClick={() => setPast(true)}>
                        Missions passées
                      </Button>
                    )}
                    {open && (
                      <Button kind="primaire" icon={Play} disabled={busy} onClick={() => setLaunch([])}>
                        {busy ? 'Mission en cours' : d.runs.length ? 'Relancer les agents' : 'Lancer les agents'}
                      </Button>
                    )}
                  </>
                }
                intro="Chacun reprend le travail de ceux qui le précèdent et laisse ses conclusions aux suivants. Ouvrez un agent pour voir ce qu’il a consulté et ce qu’il a rendu."
              >
                <AgentFlow state={state} onPick={(k) => (state[k]?.id ? setRun(state[k]!.id!) : open ? setLaunch([k]) : undefined)} />
                {team && (
                  <p className="mt-3 flex flex-wrap items-center gap-2 border-t border-filet pt-3 text-sm">
                    <Tag tone={RUN_TONE[team.status as RunStatus]}>{RUN_STATUSES[team.status as RunStatus]}</Tag>
                    <button type="button" onClick={() => setRun(team.id)} className="text-left hover:text-accent">
                      {team.summary ?? 'Les agents travaillent.'}
                    </button>
                    <span className="text-xs text-gris">{formatDateTime(team.createdAt)}</span>
                  </p>
                )}
              </Card>
              {all.data && !all.data.model.ready && (
                <Notice title="Les agents travaillent avec les règles de l’application">
                  {all.data.model.reason} Ils comparent, calculent et préparent des trames sourcées ; ils ne rédigent pas librement. Un administrateur
                  relie un modèle dans Administration, Modèles d’IA.
                </Notice>
              )}
              <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
                <Card
                  title="Propositions"
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      <Segmented<'a_decider' | 'decidees'>
                        label="Propositions"
                        value={view}
                        onChange={setView}
                        options={[
                          [
                            'a_decider',
                            <>
                              À décider <span className="chiffres">{waiting.length}</span>
                            </>,
                          ],
                          [
                            'decidees',
                            <>
                              Décidées <span className="chiffres">{d.proposals.length - waiting.length}</span>
                            </>,
                          ],
                        ]}
                      />
                      <Filter
                        aria-label="Agent"
                        empty="Tous les agents"
                        value={by}
                        onChange={(e) => setBy(e.target.value)}
                        options={AGENT_KEYS.filter((k) => d.proposals.some((p: any) => p.agent === k)).map(
                          (k) => [k, AGENTS[k].name] as [string, string],
                        )}
                      />
                    </div>
                  }
                >
                  {!d.canDecide && waiting.length > 0 && (
                    <Notice className="mb-3">Vous consultez les propositions. Les accepter revient à la personne qui porte l’affaire.</Notice>
                  )}
                  {list.length ? (
                    <Proposals list={list} canDecide={d.canDecide && view === 'a_decider'} />
                  ) : view === 'a_decider' ? (
                    <NoProposal />
                  ) : (
                    <p className="text-sm text-gris">Aucune décision pour l’instant.</p>
                  )}
                </Card>
                <Card title="Contexte partagé" intro="Ce que chaque agent a retenu, relu par les autres et par l’assistant.">
                  {d.notes.length ? (
                    <ul className="liste">
                      {d.notes.map((n: any) => (
                        <li key={`${n.agent}-${n.topic}`} className="flex gap-3 border-b border-filet py-3">
                          <AgentMark agent={n.agent} size={26} />
                          <div className="min-w-0 text-sm">
                            <p className="font-medium">{n.topic}</p>
                            <p className="mt-0.5 text-gris">{n.content}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gris">Rien pour l’instant : les agents n’ont pas encore travaillé sur cette affaire.</p>
                  )}
                </Card>
              </div>
              {launch && (
                <LaunchModal
                  start={launch}
                  canLaunch={d.canLaunch}
                  off={(all.data?.agents ?? []).filter((x: any) => !x.enabled).map((x: any) => x.key)}
                  onClose={() => setLaunch(null)}
                />
              )}
              {run && <RunDrawer key={run} base={base} id={run} onClose={() => setRun(null)} onPick={setRun} />}
              {past && (
                <Modal wide open onClose={() => setPast(false)} title="Missions passées">
                  {d.runs.length ? (
                    <ul className="divide-y divide-filet">
                      {d.runs
                        .filter((r: any) => !r.parentId)
                        .map((r: any) => (
                          <li key={r.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setPast(false);
                                setRun(r.id);
                              }}
                              className="flex w-full items-start gap-3 py-3 text-left hover:text-accent"
                            >
                              <AgentMark agent={r.agent} size={30} />
                              <span className="min-w-0 flex-1 text-sm">
                                <span className="flex flex-wrap items-center gap-2 font-medium">
                                  {agentName(r.agent)}
                                  <Tag tone={RUN_TONE[r.status as RunStatus]}>{RUN_STATUSES[r.status as RunStatus]}</Tag>
                                  <EngineTag engine={r.engine} model={r.model} />
                                </span>
                                <span className="block text-gris">{r.error ?? r.summary}</span>
                                <span className="chiffres block text-xs text-gris">
                                  {formatDateTime(r.createdAt)}
                                  {r.author ? `, ${r.author.firstName} ${r.author.lastName}` : ''}
                                  {r.costUsd > 0 ? `, ${num(r.costUsd, 3)} $` : ''}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                    </ul>
                  ) : (
                    <Empty title="Aucune mission" />
                  )}
                </Modal>
              )}
              <p className="text-xs text-gris">
                {plural(d.runs.filter((r: any) => r.agent !== 'equipe').length, 'mission')} sur « {a.name} ». Un refus est mémorisé : l’agent ne
                propose pas deux fois la même chose.
              </p>
            </>
          );
        }}
      </Loader>
    </Wrap>
  );
}
function LaunchModal({ start, canLaunch, off, onClose }: { start: AgentKey[]; canLaunch: boolean; off: string[]; onClose(): void }) {
  const { base, a } = useAffair(),
    locked = (k: AgentKey) => off.includes(k) || (!canLaunch && (k === 'analyse' || k === 'plan')),
    [who, setWho] = useState<AgentKey[]>(start.length ? start : AGENT_KEYS.filter((k) => !locked(k))),
    [text, setText] = useState(''),
    [target, setTarget] = useState(''),
    alone = who.length === 1 ? who[0]! : null;
  const tasks = useApi<any>(alone === 'redaction' ? `${base}/taches` : null),
    papers = (tasks.data?.tasks ?? []).flatMap((t: any) =>
      (t.deliverables ?? []).map((l: any) => [l.id, `${t.code}, ${l.title}`] as [string, string]),
    );
  const act = useAct(
    () =>
      alone
        ? api.post(`${base}/agents/${alone}`, { instruction: text.trim() || null, target: target || null })
        : api.post(`${base}/agents`, { agents: who.length === AGENT_KEYS.length ? [] : who, instruction: text.trim() || null }),
    { done: alone ? `Mission confiée : ${AGENTS[alone].name}` : 'Les agents se mettent au travail', onDone: onClose },
  );
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Lancer les agents"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" icon={Play} busy={act.isPending} disabled={!who.length} onClick={() => act.mutate()}>
            {alone ? 'Lancer cet agent' : `Lancer ${plural(who.length, 'agent')}`}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">
        Ils lisent le dossier, calculent et proposent. Rien n’est écrit dans l’affaire sans décision, sauf le plan de travail, dont chaque tâche
        attend votre relecture{a.counts.tasks ? '' : ' : il sera créé s’il n’existe pas encore'}.
      </p>
      <fieldset className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <legend className="sr-only">Agents à mobiliser</legend>
        {AGENT_KEYS.map((k) => (
          <div key={k} className="flex items-start gap-3">
            <AgentMark agent={k} size={30} />
            <Checkbox
              checked={who.includes(k)}
              disabled={locked(k)}
              onChange={() => setWho(who.includes(k) ? who.filter((x) => x !== k) : AGENT_KEYS.filter((x) => x === k || who.includes(x)))}
              label={<span className="font-medium">{AGENTS[k].name}</span>}
              hint={off.includes(k) ? 'Désactivé par votre administrateur' : locked(k) ? 'Revient à la personne qui porte l’affaire' : AGENTS[k].job}
            />
          </div>
        ))}
      </fieldset>
      <div className="mt-5 space-y-4">
        {alone === 'redaction' && (
          <Field label="Livrable à rédiger" optional hint="Sans choix, l’agent prend les livrables vides dans l’ordre des échéances.">
            {(id) => <Select id={id} empty="Les livrables vides" value={target} onChange={(e) => setTarget(e.target.value)} options={papers} />}
          </Field>
        )}
        <Field label="Consigne" optional hint="Elle est transmise à chaque agent et gardée dans le déroulé.">
          {(id) => <Textarea id={id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}
