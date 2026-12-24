/** Pièces communes aux deux vues des agents : l'affaire et la supervision. */
import {
  ArrowRight,
  Bot,
  BellRing,
  BookOpenCheck,
  ChartGantt,
  Check,
  CircleAlert,
  FileSearch,
  ListChecks,
  Loader2,
  PenLine,
  Pencil,
  ShieldCheck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CALLS } from '@shared/models.ts';
import {
  AGENTS,
  PROPOSAL_KINDS,
  PROPOSAL_STATUSES,
  RUN_STATUSES,
  type AgentKey,
  type ProposalKind,
  type ProposalStatus,
  type RunStatus,
} from '@shared/agents.ts';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { CATEGORIES, OBLIGATIONS, PRIORITIES } from '@shared/domain.ts';
import { FIELDS } from '@shared/fields.ts';
import { capitalize, listFr, num, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession, useToast } from '../lib/hooks.tsx';
import { SourceList } from '../shell/Assistant.tsx';
import {
  Button,
  cx,
  Drawer,
  Empty,
  Field,
  Input,
  Loader,
  Modal,
  NumberInput,
  PersonSelect,
  Scroll,
  Select,
  Tag,
  Textarea,
  useAsk,
  type Tone,
} from '../ui/index.tsx';
import { Markdown } from '../ui/markdown.tsx';

export const AGENT_ICONS: Record<AgentKey, LucideIcon> = {
  analyse: FileSearch,
  exigences: ListChecks,
  competences: Users,
  offres: BookOpenCheck,
  plan: ChartGantt,
  redaction: PenLine,
  conformite: ShieldCheck,
  suivi: BellRing,
};
export const agentName = (k: string) => (k === 'equipe' ? 'Équipe complète' : k === 'assistant' ? 'Assistant' : (AGENTS[k as AgentKey]?.name ?? k));
export function AgentMark({ agent, size = 36, tone = 'bg-voile text-accent' }: { agent: string; size?: number; tone?: string }) {
  const Icon = AGENT_ICONS[agent as AgentKey] ?? Bot;
  return (
    <span aria-hidden className={cx('inline-flex shrink-0 items-center justify-center rounded-full', tone)} style={{ width: size, height: size }}>
      <Icon size={size * 0.48} strokeWidth={1.9} />
    </span>
  );
}
export const RUN_TONE: Record<RunStatus, Tone> = {
  en_attente: 'neutre',
  en_cours: 'info',
  terminee: 'succes',
  echec: 'critique',
  annulee: 'attention',
};
export const EngineTag = ({ engine, model }: { engine: string | null; model?: string | null }) =>
  engine ? (
    <Tag
      tone={engine === 'modele' ? 'info' : 'neutre'}
      title={engine === 'modele' ? 'Rédigé par un modèle de langage, à relire' : 'Calculé par les règles de l’application, sans modèle de langage'}
    >
      {engine === 'modele' ? (model ?? 'Modèle') : 'Règles'}
    </Tag>
  ) : null;

/** Colonnes de l'enchaînement : un agent se place après tous ceux dont il reprend le travail. */
const DEPTH = (() => {
  const d = new Map<AgentKey, number>(),
    at = (k: AgentKey): number => d.get(k) ?? (d.set(k, 0), d.set(k, Math.max(0, ...AGENTS[k].after.map((x) => at(x) + 1))), d.get(k)!);
  (Object.keys(AGENTS) as AgentKey[]).forEach(at);
  return d;
})();
const COLUMNS = Math.max(...DEPTH.values()) + 1;
export interface AgentState {
  status?: RunStatus;
  summary?: string | null;
  proposals?: number;
  id?: string;
  enabled?: boolean;
}
/** Enchaînement des agents : qui travaille après qui, et où en est chacun. */
export function AgentFlow({ state, onPick }: { state: Partial<Record<AgentKey, AgentState>>; onPick?(k: AgentKey): void }) {
  const cols = useMemo(() => Array.from({ length: COLUMNS }, (_, i) => (Object.keys(AGENTS) as AgentKey[]).filter((k) => DEPTH.get(k) === i)), []);
  return (
    <ol className="flex items-stretch gap-0 overflow-x-auto pb-1 max-lg:flex-col max-lg:gap-2" aria-label="Enchaînement des agents">
      {cols.map((col, i) => (
        <li key={i} className="flex min-w-0 flex-1 items-stretch">
          {i > 0 && (
            <span aria-hidden className="flex w-5 shrink-0 items-center max-lg:hidden">
              <span className="relative h-px w-full -translate-y-[1.1rem] bg-brume after:absolute after:-top-[3px] after:right-0 after:size-[7px] after:rotate-45 after:border-t after:border-r after:border-brume" />
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
            {col.map((k) => {
              const s = state[k] ?? {},
                live = s.status === 'en_cours' || s.status === 'en_attente',
                A = AGENTS[k],
                off = s.enabled === false;
              const inner = (
                <>
                  <span className="flex items-center gap-2 max-lg:contents">
                    <span className="relative">
                      <AgentMark
                        agent={k}
                        size={34}
                        tone={
                          off
                            ? 'bg-pilule text-gris'
                            : s.status === 'echec'
                              ? 'bg-critique-fond text-critique'
                              : live
                                ? 'bg-accent text-white'
                                : undefined
                        }
                      />
                      {s.status && (
                        <span className="absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-full bg-white">
                          {s.status === 'en_cours' ? (
                            <Loader2 size={12} className="animate-[tourner_800ms_linear_infinite] text-accent" />
                          ) : s.status === 'terminee' ? (
                            <span className="flex size-3 items-center justify-center rounded-full bg-succes-vif text-white">
                              <Check size={8} strokeWidth={4} />
                            </span>
                          ) : s.status === 'echec' ? (
                            <CircleAlert size={12} className="text-critique" />
                          ) : (
                            <span className="size-2 rounded-full bg-brume" />
                          )}
                        </span>
                      )}
                    </span>
                    {!!s.proposals && (
                      <span
                        className="chiffres rounded-full bg-bleu-fonce px-1.5 text-2xs leading-[1.125rem] font-medium text-white"
                        title={plural(s.proposals, 'proposition à décider', 'propositions à décider')}
                      >
                        {s.proposals}
                      </span>
                    )}
                  </span>
                  <span className="block min-w-0 lg:min-h-8">
                    <span className="block text-xs leading-4 font-medium text-balance">{A.name}</span>
                    <span className="sr-only">{s.status ? RUN_STATUSES[s.status] : 'Pas encore lancé'}</span>
                    {off && <span className="block text-2xs text-gris">Désactivé</span>}
                  </span>
                </>
              );
              const c = 'flex min-w-0 flex-col items-start gap-1.5 rounded-md px-2 py-2 text-left max-lg:flex-row max-lg:items-center max-lg:gap-3';
              return onPick ? (
                <button key={k} type="button" title={A.job} onClick={() => onPick(k)} className={cx(c, 'hover:bg-fond')}>
                  {inner}
                </button>
              ) : (
                <div key={k} title={A.job} className={c}>
                  {inner}
                </div>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
}

const show = (v: unknown): string =>
  v === null || v === undefined || v === ''
    ? 'vide'
    : typeof v === 'boolean'
      ? v
        ? 'oui'
        : 'non'
      : Array.isArray(v)
        ? `${v.length} élément${v.length > 1 ? 's' : ''}`
        : typeof v === 'object'
          ? JSON.stringify(v)
          : /^\d{4}-\d\d-\d\d$/.test(String(v))
            ? formatDay(String(v))
            : String(v);
/** Déroulé d'une mission : chaque outil appelé, ce qu'on lui a demandé, ce qu'il a rendu. */
export function RunDrawer({ base, id, onClose, onPick }: { base: string; id: string; onClose(): void; onPick?(id: string): void }) {
  const q = useApi<any>(`${base}/agents/missions/${id}`, {
      refetchInterval: (x) => (['en_attente', 'en_cours'].includes((x.state.data as any)?.status) ? 1000 : false),
    }),
    stop = useAct(() => api.post(`${base}/agents/missions/${id}/arret`), { done: 'Mission arrêtée' }),
    r = q.data,
    live = r && ['en_attente', 'en_cours'].includes(r.status);
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      label="Déroulé de la mission"
      title={
        <div className="flex items-start gap-3">
          <AgentMark agent={r?.agent ?? ''} />
          <div className="min-w-0">
            <h2 className="text-lg">{r ? agentName(r.agent) : 'Mission'}</h2>
            <p className="text-xs text-gris">
              {r ? (
                <>
                  {formatDateTime(r.createdAt)}
                  {r.author ? `, lancée par ${r.author.firstName} ${r.author.lastName}` : ', lancée automatiquement'}
                </>
              ) : (
                ' '
              )}
            </p>
          </div>
        </div>
      }
      footer={
        live && (
          <Button kind="danger" icon={X} busy={stop.isPending} onClick={() => stop.mutate()}>
            Arrêter la mission
          </Button>
        )
      }
    >
      <Loader query={q}>
        {() => {
          const secs = r.startedAt && r.finishedAt ? (Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000 : null;
          return (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Tag tone={RUN_TONE[r.status as RunStatus]}>{RUN_STATUSES[r.status as RunStatus]}</Tag>
                <EngineTag engine={r.engine} model={r.model} />
                {secs !== null && <span className="text-xs text-gris">{secs < 1 ? 'moins d’une seconde' : `${num(secs, 1)} s`}</span>}
                {r.costUsd > 0 && <span className="text-xs text-gris">{num(r.costUsd, 3)} $ de modèle</span>}
              </div>
              {r.summary && <p className="text-sm">{r.summary}</p>}
              {r.opinion && (
                <div className="rounded-md bg-voile px-4 py-3 text-sm">
                  <p className="text-xs font-medium text-gris">Avis rédigé par {r.model ?? 'le modèle'}, à vérifier avant usage</p>
                  <p className="mt-1 whitespace-pre-line">{r.opinion}</p>
                  {r.checks?.length > 0 && <p className="mt-2 text-xs text-attention-texte">Non confirmé par les lectures : {listFr(r.checks)}.</p>}
                </div>
              )}
              {r.error && <p className="rounded-md bg-critique-fond px-4 py-3 text-sm text-critique">{r.error}</p>}
              {r.instruction && (
                <div className="rounded-md bg-fond px-4 py-3 text-sm">
                  <p className="text-xs font-medium text-gris">Consigne donnée</p>
                  <p className="mt-0.5">{r.instruction}</p>
                </div>
              )}
              {r.children.length > 0 && (
                <section>
                  <h3 className="mb-1.5">Agents mobilisés</h3>
                  <ul className="divide-y divide-filet">
                    {r.children.map((k: any) => (
                      <li key={k.id}>
                        <button
                          type="button"
                          onClick={() => onPick?.(k.id)}
                          className="flex w-full items-start gap-3 py-2.5 text-left hover:text-accent"
                        >
                          <AgentMark agent={k.agent} size={30} />
                          <span className="min-w-0 flex-1 text-sm">
                            <span className="flex flex-wrap items-center gap-2 font-medium">
                              {agentName(k.agent)}
                              <Tag tone={RUN_TONE[k.status as RunStatus]}>{RUN_STATUSES[k.status as RunStatus]}</Tag>
                            </span>
                            <span className="block text-xs text-gris">{k.error ?? k.summary}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {r.steps.length > 0 && (
                <section>
                  <h3 className="mb-1.5">
                    Étapes <span className="chiffres text-sm font-normal text-gris">{r.steps.length}</span>
                  </h3>
                  <ol className="space-y-0">
                    {r.steps.map((s: any, i: number) => (
                      <li
                        key={s.id}
                        className="relative flex gap-3 pb-3 before:absolute before:top-5 before:bottom-0 before:left-[0.5625rem] before:w-px before:bg-filet last:before:hidden"
                      >
                        <span
                          className={cx(
                            'chiffres relative mt-0.5 flex size-[1.1875rem] shrink-0 items-center justify-center rounded-full text-2xs font-medium',
                            s.kind === 'erreur'
                              ? 'bg-critique text-white'
                              : s.kind === 'proposition'
                                ? 'bg-accent text-white'
                                : 'bg-pilule text-gris',
                          )}
                        >
                          {i + 1}
                        </span>
                        <details className="min-w-0 flex-1 text-sm">
                          <summary className="cursor-pointer leading-5">
                            <span className={cx(s.kind === 'erreur' && 'text-critique')}>
                              {s.kind === 'proposition' ? `Propose : ${s.label}` : s.label}
                            </span>
                            {s.durationMs > 0 && <span className="chiffres ml-2 text-xs text-gris">{num(s.durationMs)} ms</span>}
                          </summary>
                          <StepData label="Demande" v={s.input} />
                          <StepData label="Résultat" v={s.output} />
                        </details>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {r.calls.length > 0 && (
                <section>
                  <h3 className="mb-1.5">Appels au modèle</h3>
                  <Scroll>
                    <table className="grille">
                      <thead>
                        <tr>
                          <th>Modèle</th>
                          <th>Usage</th>
                          <th className="num">Jetons</th>
                          <th className="num">Coût</th>
                          <th>État</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.calls.map((c: any) => (
                          <tr key={c.id}>
                            <td>{c.model}</td>
                            <td>{CALLS[c.purpose] ?? c.purpose}</td>
                            <td className="num">{num(c.inputTokens + c.outputTokens)}</td>
                            <td className="num">{num(c.costUsd ?? 0, 4)} $</td>
                            <td>{c.error ?? 'Abouti'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Scroll>
                </section>
              )}
            </div>
          );
        }}
      </Loader>
    </Drawer>
  );
}
function StepData({ label, v }: { label: string; v: unknown }) {
  if (v === null || v === undefined || (typeof v === 'object' && !Object.keys(v as object).length)) return null;
  return (
    <div className="mt-1.5 rounded-md bg-fond px-3 py-2 text-xs">
      <p className="font-medium text-gris">{label}</p>
      <pre className="mt-1 max-h-60 overflow-auto font-sans leading-5 whitespace-pre-wrap">{typeof v === 'string' ? v : outline(v)}</pre>
    </div>
  );
}
/** Résultat d'un outil, lisible sans connaître le format JSON. */
const outline = (v: any, pad = ''): string =>
  v === null || v === undefined
    ? 'vide'
    : typeof v !== 'object'
      ? show(v)
      : Array.isArray(v)
        ? v.length
          ? v.map((x) => `${pad}- ${typeof x === 'object' && x ? outline(x, `${pad}  `).trimStart() : show(x)}`).join('\n')
          : 'aucun'
        : Object.entries(v)
            .map(
              ([k, x]) =>
                `${pad}${FIELDS[k] ?? k} : ${x && typeof x === 'object' ? (Object.keys(x).length ? `\n${outline(x, `${pad}  `)}` : 'aucun') : show(x)}`,
            )
            .join('\n');

const STATUS_TONE: Record<ProposalStatus, Tone> = { proposee: 'attention', acceptee: 'succes', refusee: 'neutre', perimee: 'neutre' };
/** Champs qu'on peut ajuster avant d'accepter, selon ce que l'agent propose. */
const EDITABLE: Record<ProposalKind, string[] | 'tous'> = {
  fiche: 'tous',
  question: ['text'],
  exigence: ['title', 'statement', 'category', 'obligation', 'priority', 'note'],
  risque: ['title', 'statement', 'priority'],
  offre: [],
  enseignement: [],
  tache: ['title', 'description', 'activityId', 'assigneeId', 'startOn', 'dueOn', 'effortDays', 'priority'],
  affectation: ['assigneeId'],
  echeance: ['startOn', 'dueOn'],
  relance: ['message'],
  contenu: ['content'],
};
export const editable = (p: any): string[] => {
  const e = EDITABLE[p.kind as ProposalKind],
    body = p.payload?.act?.body ?? {};
  return (e === 'tous' ? Object.keys(body) : (e ?? []).filter((k) => k in body)).filter((k) => typeof body[k] !== 'object' || body[k] === null);
};

/** Propositions par agent. « short » : au-delà de ce nombre, le groupe se déplie à la demande. */
export function Proposals({ list, canDecide, withAffair, short = 5 }: { list: any[]; canDecide: boolean; withAffair?: boolean; short?: number }) {
  const [wide, setWide] = useState<string[]>([]),
    [chosen, choose] = useState<string[]>([]),
    [edit, setEdit] = useState<any>(null),
    ask = useAsk(),
    toast = useToast(),
    open = list.filter((p) => p.status === 'proposee'),
    ids = chosen.filter((c) => open.some((p) => p.id === c));
  const act = useAct(
    (x: { p: any; accept: boolean; note?: string; changes?: Record<string, unknown> }) =>
      api.post(`/affaires/${x.p.affairId}/agents/propositions/${x.p.id}/decision`, {
        accept: x.accept,
        note: x.note ?? null,
        changes: x.changes ?? null,
      }),
    { done: (_r, x) => (x.accept ? `${PROPOSAL_KINDS[x.p.kind as ProposalKind].label} : accepté` : 'Proposition refusée') },
  );
  const many = useAct(
    async (accept: boolean) => {
      const by = Map.groupBy(ids, (i) => open.find((p) => p.id === i)!.affairId as string),
        out = { done: 0, failed: [] as { title: string; message: string }[] };
      for (const [affair, part] of by) {
        const r = await api.post<any>(`/affaires/${affair}/agents/propositions/decisions`, { ids: part, accept });
        out.done += r.done;
        out.failed.push(...r.failed);
      }
      return out;
    },
    {
      onDone: (r, accept) => {
        choose([]);
        toast(
          r.failed.length
            ? {
                tone: 'erreur',
                text: `${plural(r.done, 'proposition traitée', 'propositions traitées')}. ${plural(r.failed.length, 'n’a pas pu l’être', 'n’ont pas pu l’être')} : ${r.failed.map((f: any) => `${f.title} (${f.message})`).join(' ; ')}`,
              }
            : { tone: 'succes', text: `${plural(r.done, 'proposition')} ${accept ? 'acceptée' : 'refusée'}${r.done > 1 ? 's' : ''}` },
        );
      },
    },
  );
  // Sur la page générale, l'affaire vient d'abord : on décide dossier par dossier, puis agent par agent.
  const affairs = withAffair ? [...Map.groupBy(list, (p) => p.affairId as string).values()] : [list];
  return (
    <>
      {ids.length > 0 && (
        <div className="sur-sombre sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-md bg-barre px-4 py-2.5 text-sm text-white shadow-flottant">
          <span className="mr-auto">{plural(ids.length, 'proposition choisie', 'propositions choisies')}</span>
          <Button small kind="sombre" icon={Check} busy={many.isPending} onClick={() => many.mutate(true)}>
            Accepter
          </Button>
          <Button small kind="sombre" icon={X} disabled={many.isPending} onClick={() => many.mutate(false)}>
            Refuser
          </Button>
          <Button small kind="sombre" onClick={() => choose([])}>
            Désélectionner
          </Button>
        </div>
      )}
      <div className="space-y-8">
        {affairs.map((l) => (
          <div key={l[0].affairId}>
            {withAffair && l[0].affair && (
              <p className="mb-3 flex flex-wrap items-baseline gap-x-2.5 border-b border-brume/60 pb-2">
                <Link to={`/affaires/${l[0].affair.id}/agents`} className="text-md font-bold hover:text-accent hover:underline">
                  {l[0].affair.name}
                </Link>
                <span className="text-sm text-gris">{plural(l.length, 'proposition')}</span>
              </p>
            )}
            <div className="space-y-6">
              {[...Map.groupBy(l, (p) => p.agent as string).values()].map((g) => {
                const first = g[0],
                  waiting = g.filter((p) => p.status === 'proposee').map((p) => p.id),
                  all = waiting.length > 0 && waiting.every((i) => ids.includes(i));
                return (
                  <section key={first.id}>
                    <h3 className="flex items-center gap-2.5 border-b border-filet pb-2">
                      {canDecide && waiting.length > 0 && (
                        <input
                          type="checkbox"
                          className="size-4"
                          aria-label={`Choisir les propositions de ${agentName(first.agent)}`}
                          checked={all}
                          onChange={() => choose(all ? ids.filter((i) => !waiting.includes(i)) : [...new Set([...ids, ...waiting])])}
                        />
                      )}
                      <AgentMark agent={first.agent} size={26} />
                      {agentName(first.agent)}
                      <span className="chiffres text-sm font-normal text-gris">{g.length}</span>
                    </h3>
                    <ul className="liste">
                      {(wide.includes(first.id) || g.length <= short + 1 ? g : g.slice(0, short)).map((p) => (
                        <Proposal
                          key={p.id}
                          p={p}
                          canDecide={canDecide}
                          checked={ids.includes(p.id)}
                          busy={act.isPending && act.variables?.p.id === p.id}
                          onCheck={() => choose(ids.includes(p.id) ? ids.filter((i) => i !== p.id) : [...ids, p.id])}
                          onAccept={() => act.mutate({ p, accept: true })}
                          onEdit={() => setEdit(p)}
                          onRefuse={async () => {
                            const note = await ask({
                              title: 'Refuser la proposition',
                              action: 'Refuser',
                              body: <p className="text-gris">{p.title}</p>,
                              reason: { label: 'Motif', min: 0, hint: 'L’agent ne la refera pas. Le motif sert à comprendre la décision plus tard.' },
                            });
                            if (note !== null) act.mutate({ p, accept: false, note: note || undefined });
                          }}
                        />
                      ))}
                    </ul>
                    {!wide.includes(first.id) && g.length > short + 1 && (
                      <Button small kind="discret" className="mt-1" onClick={() => setWide([...wide, first.id])}>
                        Afficher les {g.length - short} autres
                      </Button>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {edit && (
        <EditProposal
          p={edit}
          busy={act.isPending}
          onClose={() => setEdit(null)}
          onSave={(changes) => {
            act.mutate({ p: edit, accept: true, changes }, { onSuccess: () => setEdit(null) });
          }}
        />
      )}
    </>
  );
}
function Proposal({
  p,
  canDecide,
  checked,
  busy,
  onCheck,
  onAccept,
  onEdit,
  onRefuse,
}: {
  p: any;
  canDecide: boolean;
  checked: boolean;
  busy: boolean;
  onCheck(): void;
  onAccept(): void;
  onEdit(): void;
  onRefuse(): void;
}) {
  const [open, set] = useState(false),
    kind = PROPOSAL_KINDS[p.kind as ProposalKind],
    view = p.payload?.view,
    content = p.payload?.act?.body?.content as string | undefined,
    waiting = p.status === 'proposee',
    before = view && 'avant' in view;
  const diff: [string, unknown, unknown][] = !before
    ? []
    : view.apres && typeof view.apres === 'object'
      ? Object.keys(view.apres).map((k) => [FIELDS[k] ?? k, view.avant?.[k], view.apres[k]])
      : [['', view.avant, view.apres]];
  return (
    <li className="flex items-start gap-3 border-b border-filet py-3 max-md:flex-wrap">
      {canDecide && waiting && (
        <input type="checkbox" className="mt-1 size-4 shrink-0" aria-label={`Choisir : ${p.title}`} checked={checked} onChange={onCheck} />
      )}
      <div className="min-w-0 flex-1 max-md:basis-[calc(100%-2.5rem)]">
        <p className="flex flex-wrap items-center gap-2">
          <Tag>{kind.label}</Tag>
          <span className="text-sm font-medium">{p.title}</span>
          {!waiting && <Tag tone={STATUS_TONE[p.status as ProposalStatus]}>{PROPOSAL_STATUSES[p.status as ProposalStatus]}</Tag>}
          {p.confidence === 'basse' && waiting && <Tag tone="attention">Confiance basse</Tag>}
          {p.engine === 'modele' && <EngineTag engine="modele" />}
        </p>
        {p.detail && p.detail !== p.title && (
          <p className={cx('mt-1 max-w-[92ch] text-sm text-gris', !open && 'line-clamp-2')}>{capitalize(p.detail)}</p>
        )}
        {diff.length > 0 && (
          <p className="mt-1 text-sm">
            {diff.map(([k, a, b], i) => (
              <span key={i} className="mr-4 inline-flex flex-wrap items-center gap-1.5">
                {k && <span className="text-gris">{capitalize(k)} :</span>}
                <span className="text-gris line-through decoration-gris-clair">{show(a)}</span>
                <ArrowRight size={13} className="text-gris" aria-label="devient" />
                <span className="font-medium">{show(b)}</span>
              </span>
            ))}
          </p>
        )}
        {(content || p.sources?.length > 0) && (
          <button type="button" onClick={() => set(!open)} aria-expanded={open} className="mt-1.5 text-xs font-medium text-accent hover:underline">
            {open ? 'Réduire' : content ? 'Lire le texte et ses sources' : plural(p.sources.length, 'source')}
          </button>
        )}
        {open && (
          <div className="mt-2.5 space-y-3">
            {content && (
              <div className="max-h-96 overflow-y-auto rounded-md bg-fond px-4 py-3" tabIndex={0} role="group" aria-label="Contenu proposé">
                <Markdown text={content} />
              </div>
            )}
            {p.sources?.length > 0 && (
              <div className="rounded-md bg-fond px-4 py-3">
                <SourceList sources={p.sources.map((s: any) => ({ affairId: p.affairId, ...s }))} />
              </div>
            )}
          </div>
        )}
        {!waiting && p.decider && (
          <p className="mt-1 text-xs text-gris">
            {p.decider.firstName} {p.decider.lastName}, {formatDateTime(p.decidedAt)}
            {p.decisionNote ? ` : ${p.decisionNote}` : ''}
          </p>
        )}
      </div>
      {canDecide && waiting && (
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5 max-md:w-full">
          <Button small icon={Check} busy={busy} onClick={onAccept}>
            {kind.verb}
          </Button>
          {editable(p).length > 0 && (
            <Button small icon={Pencil} disabled={busy} onClick={onEdit}>
              Modifier
            </Button>
          )}
          <Button small kind="discret" icon={X} disabled={busy} onClick={onRefuse}>
            Refuser
          </Button>
        </div>
      )}
    </li>
  );
}
function EditProposal({ p, onSave, onClose, busy }: { p: any; onSave(c: Record<string, unknown>): void; onClose(): void; busy: boolean }) {
  const { refs } = useSession(),
    keys = editable(p),
    body = p.payload.act.body,
    [v, set] = useState<Record<string, any>>(Object.fromEntries(keys.map((k) => [k, body[k]]))),
    put = (k: string, x: unknown) => set({ ...v, [k]: x }),
    changed = Object.fromEntries(keys.filter((k) => v[k] !== body[k]).map((k) => [k, v[k]]));
  return (
    <Modal
      open
      wide={'content' in v}
      onClose={onClose}
      title="Modifier avant d’accepter"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" icon={Check} busy={busy} onClick={() => onSave(changed)}>
            {PROPOSAL_KINDS[p.kind as ProposalKind].verb}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">{p.title}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {keys.map((k) => (
          <Field
            key={k}
            label={capitalize(FIELDS[k] ?? k)}
            className={['content', 'message', 'text', 'statement', 'description', 'title', 'note', 'summary'].includes(k) ? 'sm:col-span-2' : ''}
          >
            {(id) =>
              k === 'assigneeId' ? (
                <PersonSelect id={id} value={v[k]} activityId={v.activityId ?? null} onChange={(x) => put(k, x)} />
              ) : k === 'activityId' ? (
                <Select
                  id={id}
                  empty="Aucune"
                  value={v[k] ?? ''}
                  onChange={(e) => put(k, e.target.value || null)}
                  options={refs.activities.map((a) => [a.id, a.name] as [string, string])}
                />
              ) : k === 'priority' ? (
                <Select id={id} value={v[k]} onChange={(e) => put(k, e.target.value)} options={PRIORITIES} />
              ) : k === 'obligation' ? (
                <Select id={id} value={v[k]} onChange={(e) => put(k, e.target.value)} options={OBLIGATIONS} />
              ) : k === 'category' ? (
                <Select
                  id={id}
                  value={v[k]}
                  onChange={(e) => put(k, e.target.value)}
                  options={Object.entries(CATEGORIES).map(([a, b]) => [a, b.label] as [string, string])}
                />
              ) : /On$/.test(k) ? (
                <Input id={id} type="date" value={v[k] ?? ''} onChange={(e) => put(k, e.target.value || null)} />
              ) : typeof body[k] === 'number' || k === 'effortDays' ? (
                <NumberInput id={id} value={v[k]} onValue={(n) => put(k, n)} />
              ) : k === 'title' ? (
                <Input id={id} value={v[k] ?? ''} onChange={(e) => put(k, e.target.value)} />
              ) : (
                <Textarea id={id} rows={k === 'content' ? 18 : 4} value={v[k] ?? ''} onChange={(e) => put(k, e.target.value)} />
              )
            }
          </Field>
        ))}
      </div>
    </Modal>
  );
}
export const NoProposal = ({ children }: { children?: React.ReactNode }) => (
  <Empty icon={Bot} title="Aucune proposition à décider">
    {children ?? 'Les agents déposent ici ce qu’ils proposent. Rien n’entre dans l’affaire tant que personne n’a accepté.'}
  </Empty>
);
