/**
 * Workflow de l'affaire. Deux lectures des mêmes tâches :
 * le flux montre l'ordre, le chemin critique et les points de validation ; la carte montre qui porte quoi, par expertise.
 */
import {
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  useViewportStore,
  type Edge as RfEdge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {
  Boxes,
  Check,
  Cloud,
  CodeXml,
  Database,
  FileText,
  FlaskConical,
  Handshake,
  Headset,
  LocateFixed,
  Maximize2,
  Minus,
  Plus,
  Route as RouteIcon,
  ShieldHalf,
  Smartphone,
  User,
  Workflow,
  Briefcase,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { formatDay } from '@shared/dates.ts';
import { DELIVERABLE_STATUSES, TASK_STATUSES } from '@shared/domain.ts';
import { useLocal } from '../lib/hooks.tsx';
import { cx, IconButton, Pie, Priority, Segmented } from '../ui/index.tsx';
import { FLOW, flowLayout, flowPath, MAP, mapLayout, reduce, type Edge, type FlowLayout } from './layout.ts';

const ICON: Record<string, LucideIcon> = {
  architecture: Boxes,
  developpement: CodeXml,
  mobile: Smartphone,
  data: Database,
  cloud: Cloud,
  cybersecurite: ShieldHalf,
  amoa: Handshake,
  qualite: FlaskConical,
  exploitation: Headset,
  pilotage: Briefcase,
};
const NONE = 'pilotage',
  colorOf = (c: number | null | undefined) => (c ? `var(--color-act-${c})` : 'var(--color-encre)'),
  blockOf = (c: number | null | undefined) => (c ? `color-mix(in oklab, var(--color-act-${c}) 74%, #071a30)` : 'var(--color-encre)'); // fond assombri : le texte blanc y reste lisible
interface Hub {
  pick(id: string): void;
  focus: Set<string> | null;
  dim(id: string): boolean;
  selected: string | null;
  hover(id: string | null): void;
  toggle(b: string): void;
}
const Ctx = createContext<Hub>(null as unknown as Hub);

export function WorkflowGraph(p: { data: any; affair: any; visible: Set<string>; selected: string | null; onPick(id: string): void }) {
  return (
    <ReactFlowProvider>
      <Inner {...p} />
    </ReactFlowProvider>
  );
}
function Inner({
  data,
  affair,
  visible,
  selected,
  onPick,
}: {
  data: any;
  affair: any;
  visible: Set<string>;
  selected: string | null;
  onPick(id: string): void;
}) {
  const [mode, setMode] = useLocal<'flux' | 'carte'>('workflow', 'flux'),
    [critical, setCritical] = useLocal('chemin-critique', true),
    [hover, setHover] = useState<string | null>(null),
    [closed, setClosed] = useState<Set<string>>(new Set()),
    rf = useReactFlow();
  const tasks = useMemo(() => data.tasks.filter((t: any) => t.status !== 'annulee' && !t.parentId), [data]),
    subs = useMemo(
      () =>
        Map.groupBy(
          data.tasks.filter((t: any) => t.parentId && t.status !== 'annulee'),
          (t: any) => t.parentId as string,
        ),
      [data],
    ),
    by = useMemo(() => new Map<string, any>(tasks.map((t: any) => [t.id, t])), [tasks]);
  const edges = useMemo<Edge[]>(
    () =>
      reduce(
        tasks.map((t: any) => t.id),
        data.edges.map((e: any) => ({ from: e.dependsOnId, to: e.taskId })),
      ),
    [tasks, data],
  );
  const acts = useMemo(() => {
    const m = new Map<string, any>();
    for (const t of tasks) if (t.activity) m.set(t.activity.id, t.activity);
    return [...m.values()].sort((a, b) => a.color - b.color);
  }, [tasks]);
  /* Au survol, seule la chaîne amont et aval reste nette. */
  const focus = useMemo(() => {
    const at = hover ?? null;
    if (!at || !by.has(at)) return null;
    const out = new Set([at]),
      walk = (id: string, dir: 'from' | 'to') => {
        for (const e of edges)
          if (e[dir] === id) {
            const o = dir === 'from' ? e.to : e.from;
            if (!out.has(o)) {
              out.add(o);
              walk(o, dir);
            }
          }
      };
    walk(at, 'from');
    const down = new Set(out);
    out.clear();
    out.add(at);
    walk(at, 'to');
    return new Set([...down, ...out]);
  }, [hover, edges, by]);
  const view = useMemo(() => {
    let flow: FlowLayout | null = null;
    const nodes: Node[] = [],
      lines: RfEdge[] = [],
      base = { draggable: false, selectable: false, connectable: false, deletable: false };
    if (mode === 'flux') {
      const l = flowLayout(
          tasks.map((t: any) => ({ id: t.id, activityId: t.activity?.id ?? null, gate: t.gate, start: t.startOn ?? t.dueOn })),
          edges,
          [null, ...acts.map((x) => x.id)],
        ),
        gates = new Set<string>(tasks.filter((t: any) => t.gate).map((t: any) => t.id));
      flow = l;
      for (const [i, lane] of l.lanes.entries()) {
        nodes.push({
          ...base,
          id: `lane-${lane.id}`,
          type: 'lane',
          position: { x: 0, y: lane.y },
          data: { w: l.width, h: lane.h, odd: i % 2 === 1 },
          zIndex: 0,
          focusable: false,
        } as Node);
      }
      for (const [id, b] of l.boxes)
        nodes.push({
          ...base,
          id,
          type: gates.has(id) ? 'gate' : 'task',
          position: { x: b.x, y: b.y },
          width: b.w,
          height: b.h,
          data: { t: by.get(id), subs: subs.get(id)?.length ?? 0, critical },
          zIndex: 2,
          focusable: false,
        });
      edges.forEach((e, i) => {
        const p = flowPath(l, e, gates, i),
          a = by.get(e.from),
          b = by.get(e.to);
        lines.push({
          id: `${e.from}-${e.to}`,
          source: e.from,
          target: e.to,
          type: 'line',
          data: {
            ...p,
            critical: critical && a.critical && b.critical,
            stop: (b.blocking && ['bloquee'].includes(a.status)) || (a.blocking && a.late),
            done: a.status === 'validee',
          },
          zIndex: 1,
          focusable: false,
        });
      });
    } else {
      const groups: { id: string; a: any }[] = [
          ...acts.map((a) => ({ id: a.id, a })),
          ...(tasks.some((t: any) => !t.activity) ? [{ id: NONE, a: null }] : []),
        ],
        open = tasks.map((t: any) => ({ id: t.id, branch: t.activity?.id ?? NONE, size: t.title.length > 40 ? MAP.leaf.h + 16 : MAP.leaf.h })),
        l = mapLayout(
          groups.map((g) => g.id),
          open,
          closed,
        );
      nodes.push({
        ...base,
        id: 'hub',
        type: 'hub',
        position: { x: l.hub.x, y: l.hub.y },
        width: l.hub.w,
        height: l.hub.h,
        data: { affair },
        zIndex: 3,
        focusable: false,
      });
      for (const g of groups) {
        const b = l.branches.get(g.id)!,
          mine = tasks.filter((t: any) => (t.activity?.id ?? NONE) === g.id),
          done = mine.filter((t: any) => t.status === 'validee').length;
        nodes.push({
          ...base,
          id: `b-${g.id}`,
          type: 'branch',
          position: { x: b.x, y: b.y },
          width: b.w,
          height: b.h,
          data: {
            a: g.a,
            id: g.id,
            n: mine.length,
            done,
            late: mine.filter((t: any) => t.late || t.status === 'bloquee').length,
            closed: closed.has(g.id),
            side: b.side,
          },
          zIndex: 3,
          focusable: false,
        });
        const x0 = b.side * 56,
          x1 = b.side === 1 ? b.x : b.x + b.w,
          y1 = b.y + b.h / 2;
        lines.push({
          id: `h-${g.id}`,
          source: 'hub',
          target: `b-${g.id}`,
          type: 'line',
          data: {
            d: `M${x0} ${Math.max(-44, Math.min(44, y1 * 0.22))}C${x0 + b.side * 46} ${y1 * 0.5} ${x1 - b.side * 56} ${y1} ${x1} ${y1}`,
            color: colorOf(g.a?.color),
            width: 4,
          },
          focusable: false,
        });
      }
      for (const [id, b] of l.leaves) {
        const t = by.get(id),
          g = t.activity?.id ?? NONE,
          br = l.branches.get(g)!,
          sx = br.side === 1 ? br.x + br.w : br.x,
          tx = b.side === 1 ? b.x : b.x + b.w,
          sy = br.y + br.h / 2,
          ty = b.y + b.h - 18.5,
          mx = sx + (tx - sx) * 0.45,
          r = Math.min(9, Math.abs(ty - sy) / 2);
        nodes.push({
          ...base,
          id,
          type: 'leaf',
          position: { x: b.x, y: b.y },
          width: b.w,
          height: b.h,
          data: { t, subs: subs.get(id)?.length ?? 0, side: b.side, critical },
          zIndex: 2,
          focusable: false,
        });
        lines.push({
          id: `l-${id}`,
          source: `b-${g}`,
          target: id,
          type: 'line',
          data: {
            d:
              Math.abs(ty - sy) < 2
                ? `M${sx} ${sy}H${b.side === 1 ? b.x + b.w : b.x}`
                : `M${sx} ${sy}H${mx - b.side * r}Q${mx} ${sy} ${mx} ${sy + Math.sign(ty - sy) * r}V${ty - Math.sign(ty - sy) * r}Q${mx} ${ty} ${mx + b.side * r} ${ty}H${b.side === 1 ? b.x + b.w : b.x}`,
            color: colorOf(t.activity?.color),
            width: 1.75,
          },
          focusable: false,
        });
      }
    }
    return { nodes, lines, flow };
  }, [mode, tasks, edges, acts, by, subs, closed, critical, affair]);
  const frame = useRef<HTMLDivElement>(null),
    still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fit = (d = 420) => rf.fitView({ padding: 0.05, duration: still() ? 0 : d, minZoom: 0.2, maxZoom: 1.05 });
  /** Ouverture : taille lisible, calée sur la première tâche encore ouverte. « Tout afficher » donne la vue d'ensemble. */
  const open = (d = 0) => {
    const l = view.flow,
      el = frame.current;
    if (!el) return fit(d);
    if (!l) {
      const b = rf.getNodesBounds(rf.getNodes()),
        whole = Math.min((el.clientWidth - 16) / b.width, (el.clientHeight - 16) / b.height),
        z = Math.min(1.05, Math.max(1, whole));
      return rf.setCenter(b.x + b.width / 2, whole >= 1 ? b.y + b.height / 2 : 0, { zoom: z, duration: still() ? 0 : d });
    }
    const w = el.clientWidth,
      h = el.clientHeight,
      z = 1,
      live = tasks.filter((t: any) => !t.gate && !['validee', 'annulee'].includes(t.status)).map((t: any) => l.boxes.get(t.id)!),
      first = live.length ? Math.min(...live.map((b: { x: number }) => b.x)) : 0;
    const left = (at: number) => FLOW.label + 18 - at * z,
      start = left(Math.min(...[...l.boxes.values()].map((b) => b.x))),
      end = w - l.width * z,
      x = end >= start ? start : Math.max(left(first), end),
      y = l.height * z < h ? (h - l.height * z) / 2 : 0;
    return rf.setViewport({ x, y, zoom: z }, { duration: still() ? 0 : d });
  };
  useEffect(() => {
    const t = setTimeout(() => void open(), 60);
    return () => clearTimeout(t);
  }, [mode]);
  useEffect(() => {
    if (mode === 'carte' && closed.size) void fit();
  }, [closed.size]);
  const hub: Hub = {
    pick: onPick,
    focus,
    selected,
    hover: setHover,
    dim: (id) => (focus ? !focus.has(id) : by.has(id) && !visible.has(id)),
    toggle: (b) =>
      setClosed((s) => {
        const n = new Set(s);
        if (!n.delete(b)) n.add(b);
        return n;
      }),
  };
  const lanes = view.flow?.lanes.map((l, i) => {
    const mine = tasks.filter((t: any) => !t.gate && (t.activity?.id ?? null) === l.id);
    return {
      ...l,
      odd: i % 2 === 1,
      a: acts.find((x) => x.id === l.id),
      n: mine.length,
      done: mine.filter((t: any) => t.status === 'validee').length,
    };
  });
  return (
    <Ctx.Provider value={hub}>
      <div className="overflow-hidden rounded-md border border-filet bg-white">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-filet px-2.5 py-2">
          <Segmented
            label="Lecture du workflow"
            value={mode}
            onChange={setMode}
            options={[
              [
                'flux',
                <>
                  <RouteIcon size={14} aria-hidden />
                  Flux
                </>,
              ],
              [
                'carte',
                <>
                  <Waypoints size={14} aria-hidden />
                  Carte
                </>,
              ],
            ]}
          />
          {mode === 'flux' && (
            <button
              type="button"
              aria-pressed={critical}
              onClick={() => setCritical(!critical)}
              className={cx(
                'inline-flex min-h-8 items-center gap-1.5 rounded-sm border px-2.5 text-sm font-medium',
                critical ? 'border-encre bg-encre text-white' : 'border-brume bg-white text-gris hover:text-encre',
              )}
            >
              Chemin critique
            </button>
          )}
          <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-gris">
            <Key box="bg-succes-fond ring-succes/50">Validée</Key>
            <Key box="bg-voile ring-accent/60">En cours ou à valider</Key>
            <Key box="bg-white ring-brume">À faire</Key>
            <Key box="bg-critique-fond ring-critique">En retard ou bloquée</Key>
          </span>
          <span className="ml-auto flex">
            <IconButton small icon={Minus} label="Réduire" onClick={() => void rf.zoomOut({ duration: 160 })} />
            <IconButton small icon={Plus} label="Agrandir" onClick={() => void rf.zoomIn({ duration: 160 })} />
            <IconButton small icon={Maximize2} label="Tout afficher" onClick={() => void fit(260)} />
            {mode === 'flux' && <IconButton small icon={LocateFixed} label="Revenir aux tâches en cours" onClick={() => void open(260)} />}
          </span>
        </div>
        <div ref={frame} className="relative h-[max(32rem,calc(100dvh-20rem))]">
          <ReactFlow
            nodes={view.nodes}
            edges={view.lines}
            nodeTypes={NODES}
            edgeTypes={EDGES}
            minZoom={0.2}
            maxZoom={1.8}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            panOnScroll
            zoomOnDoubleClick={false}
            proOptions={{ hideAttribution: true }}
            aria-label="Workflow de l’affaire"
          >
            <MiniMap
              pannable
              zoomable
              ariaLabel="Vue d’ensemble du workflow"
              position="bottom-right"
              width={160}
              height={88}
              className="rounded-sm ring-1 ring-filet"
              maskColor="rgb(13 42 74 / 0.10)"
              nodeStrokeWidth={0}
              nodeBorderRadius={4}
              nodeColor={(n) => {
                const t = (n.data as any).t;
                return n.type === 'lane'
                  ? 'transparent'
                  : n.type === 'gate'
                    ? '#0d2a4a'
                    : n.type === 'hub'
                      ? '#81a4bf'
                      : n.type === 'branch'
                        ? '#2a5286'
                        : !t
                          ? '#d3dde8'
                          : t.status === 'validee'
                            ? '#8fbf9f'
                            : t.late || t.status === 'bloquee'
                              ? '#b91c1c'
                              : ['en_cours', 'a_valider'].includes(t.status)
                                ? '#2a5286'
                                : '#c3d0dc';
              }}
            />
          </ReactFlow>
          {lanes && <Lanes lanes={lanes} />}
        </div>
      </div>
    </Ctx.Provider>
  );
}
/** Colonne des expertises : reste à gauche pendant le défilement, comme les titres de ligne d'un tableau. */
function Lanes({ lanes }: { lanes: { id: string | null; y: number; h: number; odd: boolean; a: any; n: number; done: number }[] }) {
  const { y, zoom } = useViewport(),
    small = zoom < 0.55;
  return (
    <div className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden border-r border-filet" style={{ width: small ? 44 : FLOW.label }}>
      {lanes.map((l) => {
        const Icon = ICON[l.a?.key ?? NONE] ?? Workflow,
          name = l.a?.name ?? 'Pilotage de l’offre';
        return (
          <div
            key={l.id}
            title={name}
            className={cx(
              'absolute inset-x-0 flex flex-col justify-center overflow-hidden',
              small ? 'items-center' : 'pl-3',
              l.odd ? 'bg-white/95' : 'bg-fond/95',
            )}
            style={{ top: y + l.y * zoom, height: l.h * zoom }}
          >
            <span className={cx('flex items-center', small ? '' : 'gap-2')}>
              <span
                className={cx('flex shrink-0 items-center justify-center rounded-md text-white', small ? 'size-6' : 'size-8')}
                style={{ background: blockOf(l.a?.color) }}
              >
                <Icon size={small ? 13 : 17} aria-hidden />
              </span>
              {!small && (
                <span className="text-[12.5px] leading-4 font-bold">
                  {name}
                  <span className="chiffres block text-xs font-normal text-gris">
                    {l.done} sur {l.n}
                  </span>
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
const Key = ({ box, children }: { box: string; children: string }) => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden className={cx('size-3 rounded-[2px] ring-1', box)} />
    {children}
  </span>
);
const skin = (t: any) =>
  t.status === 'validee'
    ? 'bg-succes-fond border-succes/40'
    : t.status === 'bloquee' || t.late
      ? 'bg-critique-fond border-critique'
      : ['en_cours', 'a_valider'].includes(t.status)
        ? 'bg-voile border-accent/70'
        : 'bg-white border-brume/80';
/** Ce que la couleur et la position disent à l'œil, pour un lecteur d'écran. */
const Says = ({ t }: { t: any }) => (
  <span className="sr-only">{`. ${t.code}, ${TASK_STATUSES[t.status as 'en_cours'].toLowerCase()}${t.late ? ', en retard' : ''}. ${t.assignee ? `Responsable ${t.assignee.firstName} ${t.assignee.lastName}` : 'Sans responsable'}${t.dueOn ? `, échéance ${formatDay(t.dueOn)}` : ''}${t.deliverables?.length ? `. ${t.deliverables.length > 1 ? 'Livrables' : 'Livrable'} : ${t.deliverables.map((d: any) => `${d.title}, ${DELIVERABLE_STATUSES[d.status as 'valide'].toLowerCase()}`).join(' ; ')}` : ''}`}</span>
);
/** Vue d'ensemble : sous ce seuil, les cartes ne gardent que l'essentiel, en grand. */
const useFar = () => useViewportStore((s) => s.transform[2] < 0.55);
const Ends = () => (
  <>
    <Handle type="target" position={Position.Left} className="opacity-0!" isConnectable={false} />
    <Handle type="source" position={Position.Right} className="opacity-0!" isConnectable={false} />
  </>
);
function TaskCard({ data: { t, subs, critical } }: NodeProps<Node<any>>) {
  const c = useContext(Ctx),
    dim = c.dim(t.id),
    far = useFar(),
    made = t.deliverables.filter((d: any) => d.status === 'valide').length;
  return (
    <>
      <Ends />
      <button
        type="button"
        title={
          t.deliverables.length
            ? t.deliverables.map((d: any) => `${d.title} : ${DELIVERABLE_STATUSES[d.status as 'valide'].toLowerCase()}`).join('\n')
            : undefined
        }
        onClick={() => c.pick(t.id)}
        onMouseEnter={() => c.hover(t.id)}
        onMouseLeave={() => c.hover(null)}
        onFocus={() => c.hover(t.id)}
        onBlur={() => c.hover(null)}
        style={{ width: FLOW.w, height: FLOW.h }}
        className={cx(
          'nodrag nopan flex cursor-pointer flex-col justify-between rounded-md border px-2.5 py-2 text-left transition-opacity',
          skin(t),
          critical && t.critical && t.status !== 'validee' && 'border-2 border-encre!',
          c.selected === t.id && 'ring-3 ring-brume',
          dim && 'opacity-25',
        )}
      >
        {far ? (
          <span className="line-clamp-3 text-[21px] leading-[1.22] font-medium">{t.title}</span>
        ) : (
          <>
            <span className="flex items-start gap-1.5">
              <Priority value={t.priority} />
              <span className="line-clamp-2 text-xs leading-[1.35] font-medium">{t.title}</span>
            </span>
            <span className="flex items-center gap-1.5 text-xs">
              <Pie
                value={t.status === 'validee' ? 100 : t.progress}
                size={15}
                tone={
                  t.status === 'validee' ? 'var(--color-succes)' : t.late || t.status === 'bloquee' ? 'var(--color-critique)' : 'var(--color-accent)'
                }
              />
              <span className="min-w-0 flex-1 truncate text-gris">
                {t.assignee ? `R : ${t.assignee.firstName} ${t.assignee.lastName[0]}.` : 'Sans responsable'}
              </span>
              {subs > 0 && (
                <span className="chiffres rounded-full px-1 text-2xs ring-1 ring-brume" title={`${subs} sous-tâches`}>
                  {subs}
                </span>
              )}
              {t.deliverables.length > 0 && (
                <span className={cx('chiffres inline-flex items-center gap-0.5', made === t.deliverables.length ? 'text-succes' : 'text-gris')}>
                  <FileText size={11} aria-hidden />
                  {made}/{t.deliverables.length}
                </span>
              )}
              <span className={cx('chiffres', t.late ? 'font-bold text-critique' : 'text-gris')}>{formatDay(t.dueOn, 'court')}</span>
            </span>
          </>
        )}
        <Says t={t} />
      </button>
    </>
  );
}
/** Point de validation : un trait qui traverse toutes les expertises, parce que toutes doivent y passer. Son nom se répète tant que le schéma descend. */
function Gate({ data: { t }, height = 200 }: NodeProps<Node<any>>) {
  const c = useContext(Ctx),
    done = t.status === 'validee',
    far = useFar(),
    tone = done ? 'text-succes' : t.late ? 'text-critique' : 'text-encre';
  return (
    <>
      <Ends />
      <button
        type="button"
        onClick={() => c.pick(t.id)}
        onMouseEnter={() => c.hover(t.id)}
        onMouseLeave={() => c.hover(null)}
        className={cx('nodrag nopan group relative block cursor-pointer transition-opacity', tone, c.dim(t.id) && 'opacity-30')}
        style={{ width: FLOW.gate, height }}
      >
        <span aria-hidden className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-current" />
        {Array.from({ length: Math.max(1, Math.round(height / 520)) }, (_, i) => (
          <span
            key={i}
            aria-hidden={i > 0}
            style={{ top: 18 + i * 520 }}
            className={cx(
              'absolute left-1/2 flex w-max max-w-full -translate-x-1/2 flex-col items-center rounded-sm bg-white px-2 py-1 text-center font-medium ring-1 ring-current group-hover:bg-voile',
              far ? 'text-lg' : 'text-xs',
            )}
          >
            <span className="flex items-center gap-1 text-balance">
              {done && <Check size={13} className="shrink-0" aria-hidden />}
              {t.title}
            </span>
            <span className="chiffres font-normal">{formatDay(t.dueOn, 'court')}</span>
          </span>
        ))}
        <Says t={t} />
      </button>
    </>
  );
}
function Lane({ data: { w, h, odd } }: NodeProps<Node<any>>) {
  return <div style={{ width: w, height: h }} className={cx('pointer-events-none', odd ? 'bg-white' : 'bg-fond')} />;
}
function HubNode({ data: { affair: a } }: NodeProps<Node<any>>) {
  return (
    <>
      <Ends />
      <div className="flex size-full flex-col items-center justify-center rounded-full bg-fond px-4 text-center ring-1 ring-brume/70">
        <span className="line-clamp-3 text-sm leading-[1.2] font-bold">{a.client.name}</span>
        <span className="chiffres mt-1 text-xs text-gris">
          {a.health.done} sur {a.health.total}
        </span>
        <span className="chiffres text-xs font-medium">{a.dueAt ? formatDay(a.dueAt, 'court') : ''}</span>
      </div>
    </>
  );
}
function Branch({ data: { a, id, n, done, late, closed, side } }: NodeProps<Node<any>>) {
  const c = useContext(Ctx),
    Icon = ICON[a?.key ?? NONE] ?? Workflow;
  return (
    <>
      <Ends />
      <button
        type="button"
        aria-expanded={!closed}
        onClick={() => c.toggle(id)}
        className="nodrag nopan relative flex size-full cursor-pointer items-center gap-2.5 rounded-md px-3 text-left text-white"
        style={{ background: blockOf(a?.color) }}
      >
        <Icon size={24} strokeWidth={1.7} aria-hidden className="shrink-0" />
        <span className="min-w-0">
          <span className="line-clamp-2 text-sm leading-4 font-bold">{a?.name ?? 'Pilotage de l’offre'}</span>
          <span className="chiffres text-xs">
            {done} sur {n}
            <span className="sr-only"> tâches validées</span>
            {late ? `, ${late} en alerte` : ''}
          </span>
        </span>
        {closed && (
          <span
            className={cx(
              'chiffres absolute top-1/2 -translate-y-1/2 rounded-full bg-white px-2 text-xs font-bold text-encre ring-1 ring-brume',
              side === 1 ? '-right-9' : '-left-9',
            )}
          >
            {n}
          </span>
        )}
      </button>
    </>
  );
}
function LeafNode({ data: { t, subs, side }, height = MAP.leaf.h }: NodeProps<Node<any>>) {
  const c = useContext(Ctx),
    dim = c.dim(t.id),
    done = t.status === 'validee',
    bad = t.late || t.status === 'bloquee',
    made = t.deliverables.filter((d: any) => d.status === 'valide').length;
  return (
    <>
      <Ends />
      <button
        type="button"
        title={t.deliverables.map((d: any) => `${d.title} : ${DELIVERABLE_STATUSES[d.status as 'valide'].toLowerCase()}`).join('\n')}
        onClick={() => c.pick(t.id)}
        style={{ width: MAP.leaf.w, height }}
        className={cx(
          'nodrag nopan flex cursor-pointer flex-col justify-end pb-1.5 text-left transition-opacity hover:text-accent',
          dim && 'opacity-25',
          c.selected === t.id && 'rounded-sm ring-3 ring-brume',
        )}
      >
        <span className={cx('flex items-center gap-1.5 rounded-sm px-1', done && 'bg-succes-fond', bad && 'bg-critique-fond')}>
          <Pie
            value={done ? 100 : t.progress}
            size={15}
            tone={done ? 'var(--color-succes)' : bad ? 'var(--color-critique)' : 'var(--color-accent)'}
          />
          {!done && <Priority value={t.priority} />}
          <span className={cx('line-clamp-2 min-w-0 flex-1 text-xs leading-4 font-medium', t.gate && 'italic')}>{t.title}</span>
          {t.deliverables.length > 1 && (
            <span className="chiffres shrink-0 rounded-full px-1.5 text-2xs ring-1 ring-brume">
              {made}/{t.deliverables.length}
            </span>
          )}
        </span>
        <span className={cx('mt-1 flex items-center gap-2 text-[10.5px] leading-3 text-gris', side === -1 && 'justify-end')}>
          {t.assignee && (
            <span className="inline-flex items-center gap-0.5">
              <User size={10} aria-hidden />R : {t.assignee.firstName}
            </span>
          )}
          <span className={cx('chiffres', t.late && 'font-bold text-critique')}>{formatDay(t.dueOn, 'court')}</span>
          {subs > 0 && <span className="chiffres">{subs} sous-tâches</span>}
        </span>
        <Says t={t} />
      </button>
    </>
  );
}
function Line({ id, data: p, source, target }: EdgeProps<RfEdge<any>>) {
  const c = useContext(Ctx),
    off = c.focus ? !(c.focus.has(source) && c.focus.has(target)) && !p.color : false,
    color = p.color ?? (p.stop ? 'var(--color-critique)' : p.critical ? 'var(--color-encre)' : p.done ? '#9fb8a9' : '#a9bccd');
  return (
    <g opacity={off ? 0.15 : 1}>
      <path id={id} d={p.d} fill="none" stroke={color} strokeWidth={p.width ?? (p.critical || p.stop ? 2.75 : 1.5)} strokeLinecap="round" />
      {p.end && <path d={`M${p.end[0] - 7} ${p.end[1] - 4.5}L${p.end[0]} ${p.end[1]}L${p.end[0] - 7} ${p.end[1] + 4.5}Z`} fill={color} />}
    </g>
  );
}
const NODES = { task: TaskCard, gate: Gate, lane: Lane, hub: HubNode, branch: Branch, leaf: LeafNode },
  EDGES = { line: Line };
