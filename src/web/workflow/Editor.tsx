/** Éditeur visuel de workflow : le schéma à gauche, les réglages à droite, le contrôle et la simulation à chaque modification. */
import {
  Check,
  CircleAlert,
  Download,
  FlaskConical,
  History,
  LayoutGrid,
  Plus,
  Redo2,
  Rocket,
  Settings2,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { formatDateTime, formatTime, timeOf } from '@shared/dates.ts';
import { CONSULTATION_TYPES, SERVICE_TYPES, STAGES } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import {
  checkGraph,
  FACTS,
  flowOf,
  GATES,
  linksFrom,
  nextLink,
  readCondition,
  stepOf,
  type FactKey,
  type Facts,
  type Issue,
  type WorkflowGraph,
  type WorkflowLink,
  type WorkflowStep,
} from '@shared/workflow.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession, useToast } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Checkbox,
  cx,
  Field,
  IconButton,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  NumberInput,
  OnCard,
  PageHeader,
  Select,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { freeId, WorkflowCanvas, type Selection } from './Canvas.tsx';
import { useNames } from './names.tsx';
import { LinkPanel, StepPanel, useFactOptions } from './panels.tsx';
import { arrange, STEP } from './place.ts';
import { useApplies } from './Workflows.tsx';

export function WorkflowEditor() {
  const { id = '' } = useParams(),
    q = useApi<any>(`/workflows/${id}`, { refetchOnWindowFocus: false }),
    [round, set] = useState(0);
  // L'éditeur repart à neuf après une publication, un abandon ou un rechargement demandé ; jamais pendant la saisie.
  return (
    <Loader page query={q} lines={8}>
      {(w) => <Edit key={`${w.id}-${round}`} w={w} reload={() => void q.refetch().then(() => set((n) => n + 1))} />}
    </Loader>
  );
}

interface Step {
  graph: WorkflowGraph;
  label: string;
}
/** Annuler et rétablir. Des frappes successives dans un même champ ne font qu'une entrée. */
function useTrack(start: WorkflowGraph) {
  const [t, set] = useState<{ past: Step[]; now: Step; next: Step[] }>({ past: [], now: { graph: start, label: '' }, next: [] }),
    last = useRef({ label: '', at: 0 });
  const push = useCallback((graph: WorkflowGraph, label: string) => {
    const same = label === last.current.label && Date.now() - last.current.at < 1500;
    last.current = { label, at: Date.now() };
    set((x) => ({ past: same && x.past.length ? x.past : [...x.past.slice(-80), x.now], now: { graph, label }, next: [] }));
  }, []);
  const undo = useCallback(() => {
      last.current.label = '';
      set((x) => (x.past.length ? { past: x.past.slice(0, -1), now: x.past.at(-1)!, next: [x.now, ...x.next] } : x));
    }, []),
    redo = useCallback(() => {
      last.current.label = '';
      set((x) => (x.next.length ? { past: [...x.past, x.now], now: x.next[0]!, next: x.next.slice(1) } : x));
    }, []);
  return { graph: t.now.graph, push, undo, redo, before: t.past.length ? t.now.label : null, after: t.next[0]?.label ?? null };
}
const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30) || 'etape';

/** Tout ce qui modifie un schéma : partagé par la bibliothèque et par l'adaptation d'une seule affaire. */
export function useEditing(start: WorkflowGraph, locked: boolean) {
  const toast = useToast(),
    { graph, push, undo, redo, before, after } = useTrack(start),
    [sel, setSel] = useState<Selection>(null),
    [mode, setMode] = useState<'reglages' | 'simulation'>('reglages'),
    [facts, setFacts] = useState<Facts>({ type_offre: 'forfait', type_consultation: 'RFP', priorite: 'P2' }),
    issues = useMemo(() => checkGraph(graph), [graph]),
    path = useMemo(() => (mode === 'simulation' ? flowOf(graph, graph.start, [], facts) : []), [mode, graph, facts]);
  const setStep = (key: string, patch: Partial<WorkflowStep>, label: string) =>
      push({ ...graph, steps: graph.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }, `${label}, ${key}`),
    setLink = (id: string, patch: Partial<WorkflowLink>, label: string) =>
      push({ ...graph, links: graph.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) }, label);
  const fresh = (label: string, like: Partial<WorkflowStep>, at: { x: number; y: number }): WorkflowStep => ({
    phase: 'analyse',
    description: '',
    owner: 'commercial',
    delay: null,
    gates: [],
    approvals: [],
    auto: false,
    onEnter: [],
    onLeave: [],
    onLate: [],
    ...structuredClone(like),
    key: freeId(
      graph.steps.map((s) => s.key),
      slug(label),
    ),
    label,
    x: at.x,
    y: at.y,
  });
  /** Place libre la plus proche, pour qu'une étape ajoutée n'en recouvre pas une autre. */
  const free = (x: number, y: number) => {
    let k = 0;
    while (graph.steps.some((s) => Math.abs(s.x - (x + k * STEP.dx)) < STEP.w + 12 && Math.abs(s.y - y) < STEP.h + 12)) k++;
    return { x: x + k * STEP.dx, y };
  };
  const insert = (id: string) => {
    const l = graph.links.find((x) => x.id === id)!,
      a = stepOf(graph, l.from)!,
      b = stepOf(graph, l.to)!,
      s = fresh('Nouvelle étape', { phase: a.phase, owner: a.owner }, free(Math.round((a.x + b.x) / 2), Math.round((a.y + b.y) / 2))),
      next = {
        ...graph,
        steps: [...graph.steps, s],
        links: [
          ...graph.links.map((x) => (x.id === id ? { ...x, to: s.key } : x)),
          {
            id: freeId(
              graph.links.map((x) => x.id),
              `${s.key}_${l.to}`,
            ),
            from: s.key,
            to: l.to,
            when: null,
          },
        ],
      },
      near = b.y - a.y < STEP.dy * 1.6;
    push(near ? tidy(next) : next, 'Étape insérée');
    setSel({ kind: 'step', id: s.key });
    setMode('reglages');
  };
  const append = (from?: WorkflowStep) => {
    const last = from ?? graph.steps.reduce((a, b) => (b.phase !== 'cloture' && b.y > a.y ? b : a), graph.steps[0]!),
      out = from ? linksFrom(graph, from.key) : [],
      def = out.find((l) => !l.when?.tests.length);
    if (from && def) return insert(def.id);
    const s = fresh('Nouvelle étape', { phase: last.phase, owner: last.owner }, free(last.x + (from ? 0 : STEP.dx), last.y + (from ? STEP.dy : 0)));
    push(
      {
        ...graph,
        steps: [...graph.steps, s],
        links: from
          ? [
              ...graph.links,
              {
                id: freeId(
                  graph.links.map((x) => x.id),
                  `${from.key}_${s.key}`,
                ),
                from: from.key,
                to: s.key,
                when: null,
              },
            ]
          : graph.links,
      },
      'Étape ajoutée',
    );
    setSel({ kind: 'step', id: s.key });
    setMode('reglages');
  };
  /** Retirer une étape recolle ses voisines : ce qui y menait mène à ce qui la suivait. */
  const removeStep = (key: string) => {
    const s = stepOf(graph, key);
    if (!s) return;
    const out = linksFrom(graph, key),
      after = (out.find((l) => !l.when?.tests.length) ?? out[0])?.to,
      links = graph.links
        .filter((l) => l.from !== key)
        .flatMap((l) =>
          l.to !== key
            ? [l]
            : after && after !== l.from && !graph.links.some((x) => x.from === l.from && x.to === after)
              ? [{ ...l, to: after }]
              : [],
        );
    push(
      {
        start: graph.start === key ? (after ?? graph.steps.find((x) => x.key !== key)?.key ?? '') : graph.start,
        steps: graph.steps.filter((x) => x.key !== key),
        links,
      },
      'Étape supprimée',
    );
    setSel(null);
    toast({ tone: 'succes', text: `« ${s.label} » supprimée. Annuler la remet en place.` });
  };
  const removeLink = (id: string) => {
    push({ ...graph, links: graph.links.filter((l) => l.id !== id) }, 'Passage supprimé');
    setSel(null);
  };
  const tidy = (g: WorkflowGraph): WorkflowGraph => {
    const p = arrange(g);
    return { ...g, steps: g.steps.map((s) => ({ ...s, ...(p.get(s.key) ?? {}) })) };
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement,
        typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!document.querySelector('dialog[open]');
      if (locked) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && sel) {
        e.preventDefault();
        if (sel.kind === 'step') removeStep(sel.id);
        else removeLink(sel.id);
      } else if (e.key === 'Escape' && !typing) setSel(null);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });
  return {
    graph,
    push,
    undo,
    redo,
    before,
    after,
    sel,
    setSel,
    mode,
    setMode,
    facts,
    setFacts,
    issues,
    bad: issues.filter((i) => i.level === 'bloquant'),
    path,
    setStep,
    setLink,
    fresh,
    free,
    insert,
    append,
    removeStep,
    removeLink,
    tidy,
    locked,
  };
}
type Editing = ReturnType<typeof useEditing>;
/** Schéma et panneau de réglages, côte à côte. */
export function Workbench({
  e,
  settings,
  className,
}: {
  e: Editing;
  /** Panneau affiché quand rien n'est choisi. */ settings: ReactNode;
  className?: string;
}) {
  const names = useNames(),
    { graph, push, sel, setSel, locked, issues } = e,
    step = sel?.kind === 'step' ? stepOf(graph, sel.id) : undefined,
    link = sel?.kind === 'link' ? graph.links.find((l) => l.id === sel.id) : undefined;
  return (
    <div
      className={cx(
        'grid min-h-[34rem] flex-1 gap-5 lg:grid-cols-[minmax(0,1fr)_23.5rem]',
        className ?? 'lg:grid-rows-[minmax(34rem,calc(100dvh-13.5rem))]',
      )}
    >
      <div className="carte relative min-h-0 overflow-hidden max-lg:h-[26rem]">
        <WorkflowCanvas
          className="h-full"
          graph={graph}
          names={names}
          selected={sel}
          onSelect={(s) => {
            setSel(s);
            if (s) e.setMode('reglages');
          }}
          issues={issues}
          track={e.mode === 'simulation' ? { done: [], path: e.path } : undefined}
          onChange={locked ? undefined : push}
          onInsert={locked ? undefined : e.insert}
        />
        {!locked && (
          <div className="absolute top-3 left-3 z-10">
            <Button small icon={Plus} onClick={() => e.append()}>
              Ajouter une étape
            </Button>
          </div>
        )}
      </div>
      <aside className="carte min-h-0 overflow-y-auto px-5 py-4">
        <OnCard>
          {e.mode === 'simulation' ? (
            <Simulation
              g={graph}
              facts={e.facts}
              set={e.setFacts}
              path={e.path}
              names={names}
              issues={issues}
              onStep={(k) => setSel({ kind: 'step', id: k })}
            />
          ) : step ? (
            <>
              <PanelTitle onClose={() => setSel(null)}>Étape</PanelTitle>
              <Checks list={issues.filter((i) => i.step === step.key)} />
              <StepPanel
                g={graph}
                s={step}
                names={names}
                locked={locked}
                change={(p, l) => e.setStep(step.key, p, l)}
                onLink={(id) => setSel({ kind: 'link', id })}
                onStart={() => push({ ...graph, start: step.key }, 'Étape de départ')}
                onCopy={() => {
                  const s = e.fresh(`${step.label} (copie)`, step, e.free(step.x + STEP.dx, step.y));
                  push({ ...graph, steps: [...graph.steps, s] }, 'Étape dupliquée');
                  setSel({ kind: 'step', id: s.key });
                }}
                onRemove={() => e.removeStep(step.key)}
                onAdd={() => e.append(step)}
              />
            </>
          ) : link ? (
            <>
              <PanelTitle onClose={() => setSel(null)}>Passage</PanelTitle>
              <Checks list={issues.filter((i) => i.link === link.id)} />
              <LinkPanel
                g={graph}
                l={link}
                names={names}
                locked={locked}
                change={(p, l) => e.setLink(link.id, p, l)}
                onStep={(k) => setSel({ kind: 'step', id: k })}
                onRemove={() => e.removeLink(link.id)}
                onInsert={() => e.insert(link.id)}
                onFirst={() => {
                  const same = graph.links.filter((l) => l.from === link.from && l.when?.tests.length),
                    i = same.findIndex((l) => l.id === link.id);
                  if (i < 1) return;
                  const swap = same[i - 1]!;
                  push({ ...graph, links: graph.links.map((l) => (l.id === link.id ? swap : l.id === swap.id ? link : l)) }, 'Ordre des passages');
                }}
              />
            </>
          ) : (
            settings
          )}
        </OnCard>
      </aside>
    </div>
  );
}
export function EditTools({ e }: { e: Editing }) {
  return (
    <>
      {!e.locked && (
        <span className="flex rounded-sm border border-filet bg-white">
          <IconButton
            icon={Undo2}
            label={e.before ? `Annuler : ${e.before.split(',')[0]!.toLowerCase()}` : 'Rien à annuler'}
            disabled={e.before === null}
            onClick={e.undo}
          />
          <IconButton
            icon={Redo2}
            label={e.after ? `Rétablir : ${e.after.split(',')[0]!.toLowerCase()}` : 'Rien à rétablir'}
            disabled={e.after === null}
            onClick={e.redo}
          />
        </span>
      )}
      <Button
        icon={FlaskConical}
        aria-pressed={e.mode === 'simulation'}
        className={e.mode === 'simulation' ? '!border-accent !text-accent' : ''}
        onClick={() => {
          e.setMode(e.mode === 'simulation' ? 'reglages' : 'simulation');
          e.setSel(null);
        }}
      >
        Simuler
      </Button>
    </>
  );
}

function Edit({ w, reload }: { w: any; reload(): void }) {
  const { can, has } = useSession(),
    ask = useAsk(),
    top = w.versions[0],
    live = w.versions.find((v: any) => v.status === 'publiee'),
    start = w.versions.find((v: any) => v.status === 'brouillon') ?? live ?? top,
    locked = !can('admin.workflows') || !has('workflows') || !!w.archivedAt;
  const e = useEditing(start.graph, locked),
    { graph, push, setSel } = e,
    [publish, setPublish] = useState(false),
    [old, setOld] = useState<any>(null);
  const [saved, setSaved] = useState<{ state: 'a_jour' | 'attente' | 'envoi' | 'erreur'; at: string | null; error?: string; code?: string }>({
      state: 'a_jour',
      at: null,
    }),
    seen = useRef<string | undefined>(start.status === 'brouillon' ? start.updatedAt : undefined),
    draft = useRef(start.status === 'brouillon'),
    written = useRef<WorkflowGraph>(start.graph);
  // Le brouillon s'enregistre de lui-même ; rien ne change pour les affaires tant qu'il n'est pas publié.
  const save = useCallback(
    async (g: WorkflowGraph) => {
      setSaved((s) => ({ ...s, state: 'envoi' }));
      try {
        const r = await api.put<any>(`/workflows/${w.id}/brouillon`, { graph: g, ...(seen.current ? { seen: seen.current } : {}) });
        seen.current = r.updatedAt;
        draft.current = true;
        setSaved({ state: 'a_jour', at: r.updatedAt });
        return true;
      } catch (e: any) {
        setSaved({ state: 'erreur', at: null, error: e.message, code: e.code });
        return false;
      }
    },
    [w.id],
  );
  const pending = useRef<{ g: WorkflowGraph; t: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => {
    if (locked || written.current === graph) return;
    written.current = graph;
    setSaved((s) => ({ ...s, state: 'attente' }));
    if (pending.current) clearTimeout(pending.current.t);
    pending.current = {
      g: graph,
      t: setTimeout(() => {
        pending.current = null;
        void save(graph);
      }, 900),
    };
  }, [graph, locked, save]);
  useEffect(
    () => () => {
      if (pending.current) {
        clearTimeout(pending.current.t);
        void api.put(`/workflows/${w.id}/brouillon`, { graph: pending.current.g, ...(seen.current ? { seen: seen.current } : {}) }).catch(() => {});
      }
    },
    [w.id],
  );
  const flush = async () => {
    if (!pending.current) return saved.state !== 'erreur';
    clearTimeout(pending.current.t);
    const g = pending.current.g;
    pending.current = null;
    return save(g);
  };

  const drop = useAct(() => api.del(`/workflows/${w.id}/brouillon`), { done: 'Brouillon abandonné', onDone: reload });
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ name: w.name, description: w.description, applies: w.applies, graph }, null, 2)], { type: 'application/json' }),
    );
    a.download = `workflow-${slug(w.name)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const status = locked
    ? 'Lecture seule'
    : saved.state === 'attente' || saved.state === 'envoi'
      ? 'Enregistrement'
      : saved.state === 'erreur'
        ? 'Non enregistré'
        : saved.at
          ? `Brouillon enregistré à ${formatTime(timeOf(saved.at))}`
          : draft.current
            ? `Brouillon de la version ${start.number}`
            : `Version ${live?.number ?? top.number} publiée`;
  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        back={
          <Link to="/workflows" className="lien">
            Workflows
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {w.name}
            {w.isDefault && <Tag tone="succes">Par défaut</Tag>}
            {w.archivedAt && <Tag>Archivé</Tag>}
          </span>
        }
        intro={
          <span role="status" className={cx(saved.state === 'erreur' && 'text-critique')}>
            {status}
            {w.running > 0 ? `. ${plural(w.running, 'affaire en cours le suit', 'affaires en cours le suivent')}` : ''}
          </span>
        }
        actions={
          <>
            <EditTools e={e} />
            <Menu
              label="Plus"
              items={[
                !locked && {
                  label: 'Ranger le schéma',
                  icon: LayoutGrid,
                  hint: 'Aligne les étapes sans changer leur ordre',
                  run: () => push(e.tidy(graph), 'Schéma rangé'),
                },
                { label: 'Exporter en fichier', icon: Download, hint: 'Pour l’importer dans une autre entreprise', run: download },
                { label: 'Versions', icon: History, run: () => setOld(w.versions) },
                !locked &&
                  w.live &&
                  (draft.current || saved.at) && {
                    label: 'Abandonner le brouillon',
                    icon: Trash2,
                    danger: true,
                    run: async () => {
                      if (
                        (await ask({
                          title: 'Abandonner le brouillon',
                          action: 'Abandonner',
                          danger: true,
                          body: `Vos modifications sont perdues. La version ${live?.number} reste en service.`,
                        })) !== null
                      ) {
                        if (pending.current) {
                          clearTimeout(pending.current.t);
                          pending.current = null;
                        }
                        drop.mutate();
                      }
                    },
                  },
              ]}
            />
            {!locked && (
              <Button
                kind="primaire"
                icon={Rocket}
                disabled={!draft.current && !saved.at && saved.state === 'a_jour'}
                onClick={async () => {
                  if (await flush()) setPublish(true);
                }}
              >
                Publier
              </Button>
            )}
          </>
        }
      />
      <Body className="flex flex-1 flex-col gap-4">
        {saved.state === 'erreur' && (
          <Notice
            tone="critique"
            title="Le brouillon n’est pas enregistré"
            actions={
              <>
                <Button small onClick={reload}>
                  Recharger
                </Button>
                <Button small onClick={() => void save(graph)}>
                  Réessayer
                </Button>
              </>
            }
          >
            {saved.error}
          </Notice>
        )}
        {!has('workflows') && (
          <Notice>La création de workflows n’est pas ouverte pour votre entreprise. Vous consultez celui qui est en service.</Notice>
        )}
        <Workbench
          e={e}
          settings={
            <Settings
              w={w}
              locked={locked}
              issues={e.issues}
              onIssue={(i) => setSel(i.step ? { kind: 'step', id: i.step } : i.link ? { kind: 'link', id: i.link } : null)}
            />
          }
        />
      </Body>
      {publish && (
        <Publish
          w={w}
          bad={e.bad}
          warn={e.issues.length - e.bad.length}
          onClose={() => setPublish(false)}
          onDone={() => {
            setPublish(false);
            reload();
          }}
        />
      )}
      {old && (
        <Versions
          w={w}
          list={old}
          locked={locked}
          onClose={() => setOld(null)}
          onTake={(v) => {
            push(v.graph, `Reprise de la version ${v.number}`);
            setOld(null);
            setSel(null);
          }}
        />
      )}
    </div>
  );
}
const PanelTitle = ({ children, onClose }: { children: string; onClose(): void }) => (
  <div className="mb-3 flex items-center justify-between">
    <h2>{children}</h2>
    <IconButton small icon={X} label="Revenir aux réglages du workflow" onClick={onClose} />
  </div>
);
export function Checks({ list, onPick }: { list: Issue[]; onPick?(i: Issue): void }) {
  if (!list.length) return null;
  return (
    <ul className="mb-4 space-y-1.5">
      {list.map((i, k) => {
        const Icon = i.level === 'bloquant' ? CircleAlert : TriangleAlert,
          body = (
            <>
              <Icon
                size={15}
                strokeWidth={2}
                className={cx('mt-0.5 shrink-0', i.level === 'bloquant' ? 'text-critique' : 'text-attention')}
                aria-label={i.level === 'bloquant' ? 'Bloquant' : 'Avertissement'}
              />
              <span>{i.message}</span>
            </>
          ),
          c = cx(
            'flex w-full items-start gap-2 rounded-md px-3 py-2 text-left text-sm',
            i.level === 'bloquant' ? 'bg-critique-fond' : 'bg-attention-fond',
          );
        return (
          <li key={k}>
            {onPick && (i.step || i.link) ? (
              <button type="button" className={cx(c, 'hover:brightness-97')} onClick={() => onPick(i)}>
                {body}
              </button>
            ) : (
              <div className={c}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Settings({ w, locked, issues, onIssue }: { w: any; locked: boolean; issues: Issue[]; onIssue(i: Issue): void }) {
  const { refs } = useSession(),
    say = useApplies(),
    [v, set] = useState({ name: w.name, description: w.description ?? '', applies: w.applies as any }),
    act = useAct(() => api.patch(`/workflows/${w.id}`, { name: v.name.trim(), description: v.description.trim() || null, applies: v.applies }), {
      done: 'Réglages enregistrés',
      refresh: ['/workflows'],
    }),
    dirty = JSON.stringify([w.name, w.description ?? '', w.applies]) !== JSON.stringify([v.name, v.description, v.applies]),
    flip = (k: string, x: string) => {
      const l: string[] = v.applies[k] ?? [],
        n = l.includes(x) ? l.filter((y) => y !== x) : [...l, x];
      set({ ...v, applies: { ...v.applies, [k]: n.length ? n : undefined } });
    },
    on = (k: string, x: string) => (v.applies[k] ?? []).includes(x);
  return (
    <div className="space-y-5">
      <h2 className="flex items-center gap-2">
        <Settings2 size={17} className="text-gris" aria-hidden />
        Réglages du workflow
      </h2>
      <section>
        <h3 className="mb-2 text-sm">Contrôle</h3>
        {issues.length ? (
          <Checks list={issues} onPick={onIssue} />
        ) : (
          <p className="flex items-center gap-2 text-sm text-succes">
            <Check size={16} strokeWidth={2.4} aria-hidden />
            Toutes les étapes mènent à la clôture, aucune règle n’est enfreinte.
          </p>
        )}
      </section>
      <fieldset disabled={locked} className="space-y-4">
        <Field label="Nom">{(id) => <Input id={id} value={v.name} maxLength={80} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field label="Usage" optional>
          {(id) => (
            <Textarea id={id} rows={2} className="min-h-0" value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} />
          )}
        </Field>
        {!w.isDefault && (
          <div>
            <p className="text-sm font-medium">Appliqué d’office aux affaires</p>
            <p className="mt-0.5 mb-3 text-xs text-gris">
              Tous les critères cochés doivent être réunis. Sans critère, le workflow se choisit à la main.
            </p>
            <div className="space-y-3.5">
              <Group title="Type d’offre">
                {Object.entries(SERVICE_TYPES).map(([k, l]) => (
                  <Checkbox key={k} label={l} checked={on('serviceTypes', k)} onChange={() => flip('serviceTypes', k)} />
                ))}
              </Group>
              <Group title="Type de consultation">
                {Object.entries(CONSULTATION_TYPES).map(([k, l]) => (
                  <Checkbox key={k} label={l.split(',')[0]} checked={on('consultationTypes', k)} onChange={() => flip('consultationTypes', k)} />
                ))}
              </Group>
              {refs.divisions.length > 1 && (
                <Group title="Division">
                  {refs.divisions.map((d) => (
                    <Checkbox key={d.id} label={d.name} checked={on('divisionIds', d.id)} onChange={() => flip('divisionIds', d.id)} />
                  ))}
                </Group>
              )}
              <Field label="Budget estimé à partir de" optional>
                {(id) => (
                  <div className="flex items-center gap-2">
                    <NumberInput
                      id={id}
                      value={v.applies.minAmount ?? null}
                      onValue={(n) => set({ ...v, applies: { ...v.applies, minAmount: n ?? undefined } })}
                    />
                    <span className="text-sm text-gris">€</span>
                  </div>
                )}
              </Field>
            </div>
          </div>
        )}
        {w.isDefault && <p className="text-sm text-gris">Workflow par défaut : il s’applique à toute affaire qu’aucun autre ne vise.</p>}
        {!locked && (
          <Button
            kind={dirty ? 'primaire' : 'secondaire'}
            disabled={!dirty || v.name.trim().length < 3}
            busy={act.isPending}
            onClick={() => act.mutate()}
          >
            Enregistrer les réglages
          </Button>
        )}
      </fieldset>
      <p className="text-xs text-gris">
        Cliquez sur une étape ou un passage pour le régler. Tirez un trait d’un point à l’autre pour créer un passage.
        {say(v.applies) ? ` Affaires visées : ${say(v.applies)}.` : ''}
      </p>
    </div>
  );
}
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div>
    <p className="mb-1.5 text-xs text-gris">{title}</p>
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">{children}</div>
  </div>
);

/** Fait passer une consultation imaginaire dans le schéma, avec les règles qui servent réellement. */
function Simulation({
  g,
  facts,
  set,
  path,
  names,
  issues,
  onStep,
}: {
  g: WorkflowGraph;
  facts: Facts;
  set(f: Facts): void;
  path: string[];
  names: ReturnType<typeof useNames>;
  issues: Issue[];
  onStep(k: string): void;
}) {
  const options = useFactOptions(),
    used = new Set(g.links.flatMap((l) => l.when?.tests.map((t) => t.fact) ?? [])),
    keys = (Object.keys(FACTS) as FactKey[]).filter((k) => used.has(k)),
    put = (k: FactKey, v: any) => set({ ...facts, [k]: v === '' ? null : v });
  return (
    <div className="space-y-5">
      <h2 className="flex items-center gap-2">
        <FlaskConical size={17} className="text-gris" aria-hidden />
        Simuler une consultation
      </h2>
      <Checks list={issues.filter((i) => i.level === 'bloquant')} />
      {keys.length ? (
        <div className="space-y-3.5">
          {keys.map((k) => {
            const s = FACTS[k];
            return (
              <Field key={k} label={s.label}>
                {(id) =>
                  s.kind === 'nombre' ? (
                    <div className="flex items-center gap-2">
                      <NumberInput id={id} value={(facts[k] as number) ?? null} onValue={(n) => put(k, n)} />
                      <span className="text-xs text-gris">{(s as any).unit}</span>
                    </div>
                  ) : s.kind === 'oui_non' ? (
                    <Select
                      id={id}
                      empty="Inconnu"
                      value={facts[k] === true ? 'oui' : facts[k] === false ? 'non' : ''}
                      onChange={(e) => put(k, e.target.value === '' ? null : e.target.value === 'oui')}
                      options={{ oui: 'Oui', non: 'Non' }}
                    />
                  ) : (
                    <Select
                      id={id}
                      empty="Inconnu"
                      value={(Array.isArray(facts[k]) ? (facts[k] as string[])[0] : (facts[k] as string)) ?? ''}
                      onChange={(e) => put(k, s.kind === 'liste' && e.target.value ? [e.target.value] : e.target.value)}
                      options={options(k)}
                    />
                  )
                }
              </Field>
            );
          })}
          <p className="text-xs text-gris">Une information inconnue ne remplit aucune condition : le passage « Sinon » s’applique.</p>
        </div>
      ) : (
        <p className="text-sm text-gris">Ce workflow n’a aucune branche : toutes les affaires suivent le même parcours.</p>
      )}
      <section>
        <h3 className="mb-2 text-sm">
          Parcours suivi <span className="chiffres font-normal text-gris">{plural(path.length, 'étape')}</span>
        </h3>
        <ol>
          {path.map((k, i) => {
            const s = stepOf(g, k)!,
              n = nextLink(g, k, facts),
              many = linksFrom(g, k).length > 1;
            return (
              <li
                key={k}
                className="relative flex gap-3 pb-3.5 before:absolute before:top-6 before:bottom-0 before:left-[0.6875rem] before:w-px before:bg-brume last:before:hidden"
              >
                <span className="chiffres mt-0.5 flex size-[1.4375rem] shrink-0 items-center justify-center rounded-full bg-accent text-2xs font-medium text-white">
                  {i + 1}
                </span>
                <div className="min-w-0 text-sm">
                  <button type="button" onClick={() => onStep(k)} className="text-left font-medium hover:text-accent">
                    {s.label}
                  </button>
                  <p className="text-xs text-gris">
                    {names.who(s.owner)}
                    {s.delay
                      ? `, ${s.delay.from === 'remise' ? `${plural(s.delay.days, 'jour ouvré', 'jours ouvrés')} avant la remise` : plural(s.delay.days, 'jour ouvré', 'jours ouvrés')}`
                      : ''}
                  </p>
                  {(s.gates.length > 0 || s.approvals.length > 0) && (
                    <p className="text-xs text-gris">
                      Exige : {[...s.gates.map((x) => x.label || GATES[x.key].label), ...s.approvals.map((a) => a.label)].join(', ').toLowerCase()}
                    </p>
                  )}
                  {s.onEnter.length > 0 && <p className="text-xs text-gris">À l’entrée : {s.onEnter.map(names.action).join(' ; ')}</p>}
                  {many && n && (
                    <p className="mt-0.5 text-xs text-accent">
                      {n.when?.tests.length
                        ? `Suite retenue car ${readCondition(n.when, names.lists)}`
                        : 'Suite par défaut : aucune condition remplie'}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {path.length > 0 && stepOf(g, path.at(-1))?.phase !== 'cloture' && <Notice tone="critique">Le parcours s’arrête avant la clôture.</Notice>}
      </section>
    </div>
  );
}
function Publish({ w, bad, warn, onClose, onDone }: { w: any; bad: Issue[]; warn: number; onClose(): void; onDone(): void }) {
  const [note, set] = useState(''),
    act = useAct(() => api.post<any>(`/workflows/${w.id}/publication`, { note: note.trim() || undefined }), {
      done: (r) => `Version ${r.number} publiée`,
      refresh: ['/workflows'],
      onDone,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Publier « ${w.name} »`}
      footer={
        <>
          <Button onClick={onClose}>{bad.length ? 'Fermer' : 'Annuler'}</Button>
          {!bad.length && (
            <Button kind="primaire" icon={Rocket} busy={act.isPending} onClick={() => act.mutate()}>
              Publier la version
            </Button>
          )}
        </>
      }
    >
      {bad.length ? (
        <>
          <p className="mb-3 text-sm">
            Le contrôle relève {plural(bad.length, 'point bloquant', 'points bloquants')}. Corrigez-les avant de publier.
          </p>
          <Checks list={bad} />
        </>
      ) : (
        <div className="space-y-4">
          <p className="text-sm">
            Les nouvelles affaires suivront cette version.{' '}
            {w.running
              ? `${plural(w.running, 'affaire en cours garde', 'affaires en cours gardent')} celle avec laquelle ${w.running > 1 ? 'elles ont' : 'elle a'} commencé.`
              : ''}
          </p>
          {warn > 0 && (
            <Notice tone="attention">{plural(warn, 'avertissement')} : relisez le contrôle dans les réglages si ce n’est pas voulu.</Notice>
          )}
          <Field label="Ce qui change" optional hint="Affiché dans l’historique des versions.">
            {(id) => <Textarea id={id} rows={2} maxLength={400} value={note} onChange={(e) => set(e.target.value)} />}
          </Field>
        </div>
      )}
    </Modal>
  );
}
const VSTATUS: Record<string, [string, 'succes' | 'attention' | 'neutre']> = {
  publiee: ['En service', 'succes'],
  brouillon: ['Brouillon', 'attention'],
  remplacee: ['Remplacée', 'neutre'],
};
function Versions({ w, list, locked, onClose, onTake }: { w: any; list: any[]; locked: boolean; onClose(): void; onTake(v: any): void }) {
  return (
    <Modal wide open onClose={onClose} title={`Versions de « ${w.name} »`}>
      <ul className="divide-y divide-filet">
        {list.map((v) => (
          <li key={v.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0 text-sm">
              <p className="flex items-center gap-2 font-medium">
                Version {v.number}
                <Tag tone={VSTATUS[v.status]?.[1]}>{VSTATUS[v.status]?.[0] ?? v.status}</Tag>
              </p>
              <p className="text-gris">{v.note ?? 'Sans commentaire'}</p>
              <p className="text-xs text-gris">
                {v.author ? `${v.author.firstName} ${v.author.lastName}, ` : ''}
                {formatDateTime(v.publishedAt ?? v.updatedAt)}, {plural(v.graph.steps.length, 'étape')}
                {v.running ? `, suivie par ${plural(v.running, 'affaire')}` : ''}
              </p>
            </div>
            {!locked && v.status !== 'brouillon' && (
              <Button small onClick={() => onTake(v)}>
                Reprendre cette version
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-gris">
        Reprendre une version la copie dans le brouillon. Elle n’entre en service qu’à la publication. Phases disponibles :{' '}
        {Object.values(STAGES)
          .map((s) => s.label.toLowerCase())
          .join(', ')}
        .
      </p>
    </Modal>
  );
}
