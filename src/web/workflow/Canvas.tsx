/** Schéma d'un workflow : étapes, passages et conditions. Modifiable dans l'éditeur, en lecture seule ailleurs. */
import {
  Background,
  BackgroundVariant,
  EdgeLabelRenderer,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type OnNodesChange,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {
  BellRing,
  Bot,
  Calculator,
  Check,
  CheckCheck,
  FileSearch,
  Flag,
  Handshake,
  ListChecks,
  ListPlus,
  LocateFixed,
  Maximize2,
  Minus,
  Plus,
  Presentation,
  Send,
  ShieldCheck,
  Timer,
  Trophy,
  UserSearch,
  Webhook,
  Zap,
  Lightbulb,
  Archive,
  type LucideIcon,
} from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Stage } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { readCondition, type Issue, type StepAction, type WorkflowGraph, type WorkflowLink, type WorkflowStep } from '@shared/workflow.ts';
import { cx, IconButton } from '../ui/index.tsx';
import type { Names } from './names.tsx';
import { firstView, labelAt, route, STEP, svgPath, type Path, type Point } from './place.ts';

export const PHASE_ICONS: Record<Stage, LucideIcon> = {
  qualification: Handshake,
  analyse: FileSearch,
  contribution: ListChecks,
  staffing: UserSearch,
  audit: ShieldCheck,
  chiffrage: Calculator,
  validation: CheckCheck,
  proposition: Presentation,
  remise: Send,
  resultat: Trophy,
  rex: Lightbulb,
  cloture: Archive,
};
export const ACTION_ICONS: Record<StepAction['kind'], LucideIcon> = { tache: ListPlus, agent: Bot, notification: BellRing, webhook: Webhook };
export type Selection = { kind: 'step' | 'link'; id: string } | null;
/** Où en est l'affaire, ou la simulation. */
export interface Track {
  current?: string;
  done: string[];
  path: string[];
}
interface Hub {
  names: Names;
  edit: boolean;
  selected: Selection;
  pick(s: Selection): void;
  track?: Track;
  start: string;
  issues: Map<string, Issue['level']>;
  insert?(link: string): void;
  busy: string | null;
}
const Ctx = createContext<Hub>(null as unknown as Hub);
interface Props {
  graph: WorkflowGraph;
  names: Names;
  selected?: Selection;
  onSelect?(s: Selection): void;
  issues?: Issue[];
  track?: Track;
  /** Rend le schéma modifiable. */ onChange?(g: WorkflowGraph, label: string): void;
  onInsert?(link: string): void;
  className?: string;
}
export function WorkflowCanvas(p: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...p} />
    </ReactFlowProvider>
  );
}

function Inner({ graph, names, selected = null, onSelect, issues = [], track, onChange, onInsert, className }: Props) {
  const edit = !!onChange,
    rf = useReactFlow(),
    [moved, setMoved] = useState<Map<string, Point>>(new Map()),
    [drag, setDrag] = useState<string | null>(null),
    at = (s: WorkflowStep): Point => moved.get(s.key) ?? { x: s.x, y: s.y },
    level = useMemo(() => {
      const m = new Map<string, Issue['level']>();
      for (const i of issues) for (const k of [i.step, i.link]) if (k && m.get(k) !== 'bloquant') m.set(k, i.level);
      return m;
    }, [issues]);
  const boxes = graph.steps.map((s) => ({ key: s.key, ...at(s) })),
    sig = JSON.stringify([boxes, graph.links.map((l) => [l.id, l.from, l.to])]);
  const texts = new Map(graph.links.map((l) => [l.id, textOf(l, graph, names)])),
    sigTexts = [...texts.values()].join('|');
  const paths = useMemo(() => {
    const by = new Map(boxes.map((b) => [b.key, b])),
      placed: { x: number; y: number; w: number }[] = [];
    return new Map(
      graph.links.flatMap((l) => {
        const a = by.get(l.from),
          b = by.get(l.to);
        if (!a || !b) return [];
        const points = route(
            a,
            b,
            boxes.filter((o) => o !== a && o !== b),
          ),
          text = texts.get(l.id)!,
          w = Math.min(176, text.length * 6 + 18),
          label = labelAt(points, w, boxes, placed);
        if (text) placed.push({ ...label, w });
        return [[l.id, { points, label }] as const];
      }),
    );
  }, [sig, sigTexts]);
  const nodes: Node[] = graph.steps.map((s) => ({
    id: s.key,
    type: 'step',
    position: at(s),
    data: { s },
    width: STEP.w,
    height: STEP.h,
    draggable: edit,
    connectable: edit,
    selectable: false,
    deletable: false,
    focusable: false,
    zIndex: 2,
  }));
  const edges: Edge[] = graph.links
    .filter((l) => paths.has(l.id))
    .map((l) => ({
      id: l.id,
      source: l.from,
      target: l.to,
      type: 'pass',
      data: { l, ...paths.get(l.id), text: texts.get(l.id) },
      focusable: false,
      selectable: false,
      deletable: false,
      interactionWidth: 22,
      zIndex: selected?.id === l.id ? 1 : 0,
    }));
  const changed: OnNodesChange = (set) => {
    const next = new Map(moved);
    let any = false;
    for (const s of graph.steps)
      for (const c of set.getForNode(s.key))
        if (c.type === 'position' && c.position && c.dragging) {
          next.set(s.key, c.position);
          any = true;
        }
    if (any) setMoved(next);
  };
  const drop = () => {
    setDrag(null);
    if (!moved.size) return;
    onChange!(
      {
        ...graph,
        steps: graph.steps.map((s) => {
          const p = moved.get(s.key);
          return p ? { ...s, x: Math.round(p.x), y: Math.round(p.y) } : s;
        }),
      },
      'Étape déplacée',
    );
    setMoved(new Map());
  };
  const shape = graph.steps.map((s) => s.key).join('|'),
    first = useRef(''),
    frame = useRef<HTMLDivElement>(null);
  // Le schéma se cadre à l'ouverture, sur le départ ou sur l'étape en cours. Ensuite, la vue appartient à la personne.
  useEffect(() => {
    if (first.current === shape) return;
    const start = !first.current,
      t = setTimeout(() => {
        first.current = shape;
        const box = frame.current;
        if (!box) return;
        if (start) {
          const focus = track?.current ? graph.steps.find((s) => s.key === track.current) : undefined;
          void rf.setViewport(firstView(graph.steps, { w: box.clientWidth, h: box.clientHeight }, focus));
        }
      }, 40);
    return () => clearTimeout(t);
  }, [shape, rf]);
  // Une étape choisie ailleurs que sur le schéma, dans le contrôle ou la simulation, vient dans le champ.
  const wanted = selected?.kind === 'step' ? selected.id : null;
  useEffect(() => {
    const s = graph.steps.find((x) => x.key === wanted),
      box = frame.current;
    if (!s || !box || !first.current) return;
    const { x, y, zoom } = rf.getViewport(),
      l = s.x * zoom + x,
      t = s.y * zoom + y;
    if (l < 8 || t < 8 || l + STEP.w * zoom > box.clientWidth - 8 || t + STEP.h * zoom > box.clientHeight - 8)
      void rf.setCenter(s.x + STEP.w / 2, s.y + STEP.h / 2, { zoom, duration: 260 });
  }, [wanted, graph.steps.length, rf]);
  const hub: Hub = { names, edit, selected, pick: (s) => onSelect?.(s), track, start: graph.start, issues: level, insert: onInsert, busy: drag };
  return (
    <Ctx.Provider value={hub}>
      <div ref={frame} className={cx('atelier relative isolate', className ?? 'h-[30rem]')}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODES}
          edgeTypes={EDGES}
          minZoom={0.25}
          maxZoom={1.5}
          nodesDraggable={edit}
          nodesConnectable={edit}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          panOnScroll={edit}
          zoomOnScroll={false}
          preventScrolling={edit}
          proOptions={{ hideAttribution: true }}
          onNodesChange={changed}
          onNodeDragStart={(_, n) => setDrag(n.id)}
          onNodeDragStop={drop}
          snapToGrid={edit}
          snapGrid={[8, 8]}
          onPaneClick={() => onSelect?.(null)}
          onEdgeClick={(_, e) => onSelect?.({ kind: 'link', id: e.id })}
          connectionRadius={36}
          isValidConnection={(c) => c.source !== c.target && !graph.links.some((l) => l.from === c.source && l.to === c.target)}
          onConnect={(c) => {
            if (!edit) return;
            const id = freeId(
                graph.links.map((l) => l.id),
                `${c.source}_${c.target}`,
              ),
              siblings = graph.links.some((l) => l.from === c.source && !l.when?.tests.length);
            onChange!(
              { ...graph, links: [...graph.links, { id, from: c.source!, to: c.target!, when: siblings ? { mode: 'toutes', tests: [] } : null }] },
              'Passage ajouté',
            );
            onSelect?.({ kind: 'link', id });
          }}
        >
          {edit && <Background variant={BackgroundVariant.Dots} gap={24} size={1.4} color="#d3dbe8" />}
        </ReactFlow>
        <Zoom />
      </div>
    </Ctx.Provider>
  );
}
/** Ce qui se lit sur un passage : son libellé, sinon sa condition ; « Sinon » dès qu'un autre passage pose une condition. */
const textOf = (l: WorkflowLink, g: WorkflowGraph, names: Names): string =>
  l.when !== null && !l.when.tests.length
    ? 'Condition à écrire'
    : l.label || (l.when?.tests.length ? readCondition(l.when, names.lists) : g.links.some((x) => x.from === l.from && x.when) ? 'Sinon' : '');
export const freeId = (taken: string[], want: string): string => {
  const base = want.slice(0, 34);
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}_${n}`;
  return id;
};
function Zoom() {
  const rf = useReactFlow(),
    { zoom } = useViewport();
  return (
    <div className="absolute right-3 bottom-3 z-10 flex items-center rounded-sm bg-white shadow-flottant">
      <IconButton small icon={Minus} label="Réduire" onClick={() => void rf.zoomOut({ duration: 160 })} />
      <span className="chiffres w-11 text-center text-xs text-gris">{Math.round(zoom * 100)} %</span>
      <IconButton small icon={Plus} label="Agrandir" onClick={() => void rf.zoomIn({ duration: 160 })} />
      <IconButton small icon={Maximize2} label="Voir tout le schéma" onClick={() => void rf.fitView({ padding: 0.08, maxZoom: 1, duration: 260 })} />
    </div>
  );
}

const Mark = ({ icon: Icon, n, title }: { icon: LucideIcon; n?: number | string; title: string }) => (
  <span title={title} className="chiffres inline-flex items-center gap-1 text-2xs text-gris">
    <Icon size={12} strokeWidth={2} aria-hidden />
    {n}
    <span className="sr-only">{title}</span>
  </span>
);
function StepNode({ data }: NodeProps) {
  const h = useContext(Ctx),
    s = (data as any).s as WorkflowStep,
    Icon = PHASE_ICONS[s.phase],
    on = h.selected?.kind === 'step' && h.selected.id === s.key,
    bad = h.issues.get(s.key),
    actions = [...s.onEnter, ...s.onLeave, ...s.onLate],
    agents = actions.filter((a) => a.kind === 'agent').length,
    others = actions.length - agents,
    t = h.track,
    now = t?.current === s.key,
    done = !!t?.done.includes(s.key) && !now,
    off = !!t && !now && !done && !t.path.includes(s.key);
  return (
    <div className="relative h-full w-full">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          h.pick({ kind: 'step', id: s.key });
        }}
        aria-pressed={on}
        title={off ? 'Hors du chemin suivi par cette affaire' : undefined}
        className={cx(
          'flex h-full w-full flex-col rounded-md px-3 py-2.5 text-left transition-shadow',
          off ? 'border border-dashed border-brume bg-fond text-gris' : 'bg-white',
          now
            ? 'shadow-[0_0_0_2px_var(--color-accent),0_10px_24px_-12px_rgb(52_35_194/0.5)]'
            : on
              ? 'shadow-[0_0_0_2px_var(--color-bleu)]'
              : bad === 'bloquant'
                ? 'shadow-[0_0_0_1.5px_var(--color-critique)]'
                : done
                  ? 'shadow-[0_0_0_1px_var(--color-succes-vif)]'
                  : !off && 'shadow-[0_0_0_1px_var(--color-filet),0_1px_2px_rgb(28_27_43/0.08)] hover:shadow-[0_0_0_1px_var(--color-brume)]',
        )}
      >
        <span className="flex items-start gap-2">
          <span
            aria-hidden
            className={cx(
              'mt-px flex size-6 shrink-0 items-center justify-center rounded-full',
              done
                ? 'bg-succes-vif text-white'
                : now
                  ? 'bg-accent text-white'
                  : off || s.phase === 'cloture'
                    ? 'bg-pilule text-gris'
                    : 'bg-voile text-accent',
            )}
          >
            {done ? <Check size={13} strokeWidth={3} /> : <Icon size={13} strokeWidth={2} />}
          </span>
          <span className="min-w-0">
            <span className={cx('block truncate text-sm leading-[1.15rem]', off ? 'font-medium' : 'font-bold')}>
              <span className="sr-only">Étape </span>
              {s.label || 'Sans nom'}
            </span>
            <span className="block truncate text-2xs text-gris">{h.names.who(s.owner)}</span>
          </span>
        </span>
        <span className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1.5">
          {s.gates.length > 0 && (
            <Mark icon={ShieldCheck} n={s.gates.length} title={`${s.gates.length} condition${s.gates.length > 1 ? 's' : ''} de sortie`} />
          )}
          {s.approvals.length > 0 && (
            <Mark icon={CheckCheck} n={s.approvals.length} title={`${s.approvals.length} validation${s.approvals.length > 1 ? 's' : ''}`} />
          )}
          {s.delay && (
            <Mark
              icon={Timer}
              n={s.delay.from === 'remise' ? `J-${s.delay.days}` : `${s.delay.days} j`}
              title={
                s.delay.from === 'remise'
                  ? `À finir ${plural(s.delay.days, 'jour ouvré', 'jours ouvrés')} avant la remise`
                  : `${plural(s.delay.days, 'jour ouvré', 'jours ouvrés')} dans l’étape`
              }
            />
          )}
          {agents > 0 && <Mark icon={Bot} n={agents} title={`${agents} intervention${agents > 1 ? 's' : ''} d’agent`} />}
          {others > 0 && <Mark icon={Zap} n={others} title={`${others} action${others > 1 ? 's' : ''} automatique${others > 1 ? 's' : ''}`} />}
          {s.auto && (
            <span className="text-2xs font-medium text-bleu-fonce" title="Passe à la suite sans intervention quand tout est rempli">
              Auto
            </span>
          )}
        </span>
      </button>
      {h.start === s.key && (
        <span className="absolute -top-2.5 left-3 inline-flex items-center gap-1 rounded-xs bg-barre px-1.5 text-2xs leading-[1.125rem] font-medium text-white">
          <Flag size={10} strokeWidth={2.4} aria-hidden />
          Départ
        </span>
      )}
      {now && (
        <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1 rounded-xs bg-accent px-1.5 text-2xs leading-[1.125rem] font-medium text-white">
          <LocateFixed size={10} strokeWidth={2.4} aria-hidden />
          Étape en cours
        </span>
      )}
      <Handle type="target" position={Position.Top} className={HANDLE} isConnectable={h.edit} style={{ visibility: h.edit ? 'visible' : 'hidden' }} />
      <Handle
        type="source"
        position={Position.Bottom}
        className={HANDLE}
        isConnectable={h.edit && s.phase !== 'cloture'}
        style={{ visibility: h.edit && s.phase !== 'cloture' ? 'visible' : 'hidden' }}
      />
    </div>
  );
}
const HANDLE = '!size-3 !rounded-full !border-2 !border-accent !bg-white hover:!bg-accent';
function PassEdge({ id, source, target, data }: EdgeProps) {
  const h = useContext(Ctx),
    { l, points, label, text } = data as unknown as { l: WorkflowLink; points: Path; label: Point; text: string },
    on = h.selected?.kind === 'link' && h.selected.id === id,
    bad = h.issues.get(id),
    t = h.track,
    took = !!t && t.done.includes(source) && (t.done.includes(target) || t.current === target),
    ahead =
      !!t &&
      !took &&
      (() => {
        const i = t.path.indexOf(source);
        return i >= 0 && t.path[i + 1] === target;
      })(),
    off = !!t && !took && !ahead,
    cond = !!l.when?.tests.length,
    incomplete = l.when !== null && !cond;
  const stroke = on
      ? 'var(--color-bleu)'
      : bad === 'bloquant' || incomplete
        ? 'var(--color-critique)'
        : took
          ? 'var(--color-succes-vif)'
          : ahead && t?.current
            ? 'var(--color-accent)'
            : cond
              ? 'var(--color-accent)'
              : '#93a1b6',
    last = points.at(-1)!,
    /* La pointe s'arrête au-dessus du point d'attache, quand il est visible. */ end = { x: last.x, y: last.y - (h.edit ? 7 : 0) },
    d = svgPath([...points.slice(0, -1), { x: end.x, y: end.y - 7 }]);
  return (
    <g style={{ opacity: off ? 0.35 : 1 }}>
      <path d={d} fill="none" stroke={stroke} strokeWidth={on || took ? 2.4 : 1.7} strokeDasharray={off ? '5 4' : undefined} />
      <path d={`M${end.x - 5},${end.y - 8.5}L${end.x},${end.y - 0.5}L${end.x + 5},${end.y - 8.5}Z`} fill={stroke} />
      <path d={d} fill="none" stroke="transparent" strokeWidth={22} className={h.edit || cond ? 'cursor-pointer' : undefined}>
        <title>{cond ? readCondition(l.when, h.names.lists) : 'Passage par défaut'}</title>
      </path>
      {(text || on) && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan absolute flex items-center gap-1"
            style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)`, pointerEvents: 'all', zIndex: on ? 5 : 3 }}
          >
            {text && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  h.pick({ kind: 'link', id });
                }}
                title={cond ? readCondition(l.when, h.names.lists) : undefined}
                className={cx(
                  'max-w-44 truncate rounded-full px-2 text-2xs leading-[1.125rem] font-medium',
                  on
                    ? 'bg-bleu-fonce text-white'
                    : incomplete
                      ? 'bg-critique text-white'
                      : cond && !off
                        ? 'bg-white text-accent shadow-[0_0_0_1px_var(--color-accent)]'
                        : 'bg-white text-gris shadow-[0_0_0_1px_var(--color-brume)]',
                )}
              >
                {text}
              </button>
            )}
            {on && h.edit && h.insert && (
              <button
                type="button"
                title="Insérer une étape ici"
                aria-label="Insérer une étape ici"
                onClick={(e) => {
                  e.stopPropagation();
                  h.insert!(id);
                }}
                className="flex size-5 items-center justify-center rounded-full bg-bleu-fonce text-white hover:bg-accent"
              >
                <Plus size={12} strokeWidth={2.6} />
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
const NODES = { step: StepNode },
  EDGES = { pass: PassEdge };
