/** Graphiques du produit. Une seule échelle par graphique, étiquettes en encre du texte, info-bulle au survol et au clavier, données lisibles en tableau. */
import { Table2 } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { num, pct } from '@shared/format.ts';
import { useWidth } from '../lib/hooks.tsx';
import { cx, IconButton } from '../ui/index.tsx';

interface Tip {
  x: number;
  y: number;
  body: ReactNode;
}
const TipBox = ({ tip, width }: { tip: Tip | null; width: number }) =>
  tip ? (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-max max-w-64 rounded-sm bg-barre px-3 py-2 text-xs text-white shadow-flottant"
      style={{ left: Math.max(4, Math.min(width - 200, tip.x + 12)), top: Math.max(0, tip.y - 12) }}
    >
      {tip.body}
    </div>
  ) : null;
const nice = (max: number, whole = false): number[] => {
  if (max <= 0) return [0, 1];
  if (whole && max <= 4) return Array.from({ length: Math.ceil(max) + 1 }, (_, i) => i);
  const raw = max / 4,
    p = 10 ** Math.floor(Math.log10(raw)),
    step = (whole ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10])
      .map((k) => k * p)
      .filter((s) => !whole || s >= 1)
      .find((s) => s >= raw)!,
    out = [0];
  while (out.at(-1)! < max - 1e-9) out.push(out.at(-1)! + step);
  return out;
};
const topRound = (x: number, y: number, w: number, h: number, r = 2) => {
  const k = Math.min(r, h, w / 2);
  return h <= 0 ? '' : `M${x} ${y + h}V${y + k}Q${x} ${y} ${x + k} ${y}H${x + w - k}Q${x + w} ${y} ${x + w} ${y + k}V${y + h}Z`;
};
/** Courbe monotone : elle adoucit le tracé sans jamais dépasser les valeurs, donc sans inventer de creux ni de pic. */
function curve(pts: [number, number][]): string {
  const n = pts.length;
  if (n < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i]![0]),
    m = pts.slice(1).map((p, i) => (p[1] - pts[i]![1]) / dx[i]!),
    t = pts.map((_, i) =>
      i === 0
        ? m[0]!
        : i === n - 1
          ? m[n - 2]!
          : m[i - 1]! * m[i]! <= 0
            ? 0
            : (3 * (dx[i - 1]! + dx[i]!)) / ((2 * dx[i]! + dx[i - 1]!) / m[i - 1]! + (dx[i]! + 2 * dx[i - 1]!) / m[i]!),
    );
  return pts
    .slice(1)
    .reduce(
      (d, p, i) =>
        `${d}C${pts[i]![0] + dx[i]! / 3} ${pts[i]![1] + (t[i]! * dx[i]!) / 3} ${p[0] - dx[i]! / 3} ${p[1] - (t[i + 1]! * dx[i]!) / 3} ${p[0]} ${p[1]}`,
      `M${pts[0]![0]} ${pts[0]![1]}`,
    );
}
/** Escalier : chaque valeur tient jusqu'à mi-chemin de la suivante. */
const stairs = (pts: [number, number][]): string =>
  pts.reduce((d, [x, y], i) => (i ? `${d}H${(pts[i - 1]![0] + x) / 2}V${y}` : `M${x} ${y}`), '') + (pts.length > 1 ? `H${pts.at(-1)![0]}` : '');
export interface Series {
  name: string;
  color: string;
  values: number[];
}
const say = (label: string, series: Series[], i: number, format: (n: number) => string) => (
  <>
    <b>{label}</b>
    {series.map((s) => (
      <span key={s.name} className="mt-0.5 flex items-center gap-1.5">
        <span aria-hidden className="size-2 rounded-full" style={{ background: s.color, boxShadow: '0 0 0 1px rgb(255 255 255 / 0.5)' }} />
        {s.name} : {format(s.values[i] ?? 0)}
      </span>
    ))}
  </>
);

/** Anneau de la référence : une seule mesure, son nom et sa valeur au centre. */
export function Ring({
  value,
  label,
  text,
  size = 156,
  color = 'var(--color-accent)',
  title,
}: {
  value: number | null;
  label: string;
  text: string;
  size?: number;
  color?: string;
  title?: string;
}) {
  const r = size / 2 - 11,
    c = 2 * Math.PI * r,
    v = Math.max(0, Math.min(1, value ?? 0));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={title ?? `${label} : ${text}`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ebebee" strokeWidth="13" />
      {v > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="13"
          strokeDasharray={`${c * v} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="transition-[stroke-dasharray] duration-700"
        />
      )}
      <text x="50%" y={size / 2 - 8} textAnchor="middle" fontSize="12" fill="var(--color-gris)">
        {label}
      </text>
      <text x="50%" y={size / 2 + 18} textAnchor="middle" fontSize="25" fontWeight="700" fill="var(--color-encre)">
        {text}
      </text>
    </svg>
  );
}
/** Courbes ou aires. Un repère vertical suit le pointeur ; au clavier, les flèches passent d'un point à l'autre. */
export function Curves({
  labels,
  series,
  height = 220,
  format = num,
  title,
  area,
  stack,
  steps,
  short,
  axis = true,
  reference,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  format?(n: number): string;
  title: string;
  /** Remplit sous la courbe. */ area?: boolean;
  /** Empile les aires : la ligne du haut donne le total. */ stack?: boolean;
  /** Tracé en escalier : des comptages par jour ou par semaine ne se lissent pas. */ steps?: boolean;
  /** Étiquette courte sous l'axe. */ short?: (label: string, i: number) => string;
  axis?: boolean;
  reference?: { value: number; label: string };
}) {
  const [box, w] = useWidth(),
    [at, set] = useState<number | null>(null),
    id = useId().replace(/\W/g, ''),
    rows = stack
      ? series.map((_, k) => labels.map((_l, i) => series.slice(0, k + 1).reduce((v, s) => v + (s.values[i] ?? 0), 0)))
      : series.map((s) => s.values),
    all = rows.flat(),
    whole = all.every(Number.isInteger),
    ticks = nice(Math.max(...all, reference?.value ?? 0, 0), whole),
    top = ticks.at(-1)! || 1,
    L = axis ? Math.max(22, Math.max(...ticks.map((t) => format(t).length)) * 6.4 + 8) : 4,
    B = 24,
    R = 10,
    T = 10,
    n = labels.length,
    x = (i: number) => L + (n < 2 ? (w - L - R) / 2 : (i / (n - 1)) * (w - L - R)),
    y = (v: number) => T + (height - B - T) * (1 - v / top),
    every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - L) / 64))));
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
      const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
      set(Math.max(0, Math.min(n - 1, Math.round(((px - L) / Math.max(1, w - L - R)) * (n - 1)))));
    },
    key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        set(Math.min(n - 1, (at ?? -1) + 1));
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        set(Math.max(0, (at ?? n) - 1));
      }
      if (e.key === 'Escape') set(null);
    };
  return (
    <figure ref={box} className="relative grid grid-cols-[minmax(0,1fr)]">
      <figcaption className="sr-only">{title}</figcaption>
      {w > 0 && n > 0 && (
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={`${title}. ${series.map((s) => `${s.name} : ${format(s.values.at(-1) ?? 0)} pour ${labels.at(-1)}`).join(' ; ')}`}
          tabIndex={0}
          onPointerMove={move}
          onPointerLeave={() => set(null)}
          onKeyDown={key}
          onBlur={() => set(null)}
          className="outline-offset-4"
        >
          <defs>
            {series.map((s, k) => (
              <linearGradient key={s.name} id={`${id}${k}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={s.color} stopOpacity="0.3" />
                <stop offset="1" stopColor={s.color} stopOpacity="0.05" />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} stroke={t ? 'var(--color-voile)' : 'var(--color-filet)'} />
              {axis && (
                <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-gris)" className="chiffres">
                  {format(t)}
                </text>
              )}
            </g>
          ))}
          {labels.map(
            (l, i) =>
              i % every === 0 && (
                <text
                  key={i}
                  x={x(i)}
                  y={height - 6}
                  textAnchor={i === 0 && !axis ? 'start' : i === n - 1 ? 'end' : 'middle'}
                  fontSize="11"
                  fill="var(--color-gris)"
                >
                  {short ? short(l, i) : l}
                </text>
              ),
          )}
          {reference && (
            <g>
              <line x1={L} x2={w - R} y1={y(reference.value)} y2={y(reference.value)} stroke="var(--color-gris-clair)" strokeDasharray="3 4" />
              <text x={w - R} y={y(reference.value) - 5} textAnchor="end" fontSize="11" fill="var(--color-gris)">
                {reference.label}
              </text>
            </g>
          )}
          {series.map((s, k) => {
            const pts = rows[k]!.map((v, i) => [x(i), y(v)] as [number, number]),
              d = steps ? stairs(pts) : curve(pts),
              under =
                stack && k
                  ? (steps ? stairs : curve)(rows[k - 1]!.map((v, i) => [x(i), y(v)] as [number, number]).reverse()).replace('M', 'L')
                  : `L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}`;
            return (
              <g key={s.name}>
                {(area || stack) && pts.length > 1 && <path d={`${d}${under}Z`} fill={`url(#${id}${k})`} />}
                <path d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />
                {n === 1 && <circle cx={x(0)} cy={y(rows[k]![0]!)} r="4" fill={s.color} />}
              </g>
            );
          })}
          {at !== null && (
            <g>
              <line x1={x(at)} x2={x(at)} y1={T} y2={height - B} stroke="var(--color-brume)" />
              {series.map((s, k) => (
                <circle key={s.name} cx={x(at)} cy={y(rows[k]![at] ?? 0)} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />
              ))}
            </g>
          )}
        </svg>
      )}
      <TipBox tip={at === null ? null : { x: x(at), y: 24, body: say(labels[at]!, series, at, format) }} width={w} />
    </figure>
  );
}
/** Colonnes empilées de la référence : la part pleine en bleu, le reste en gris. */
export function Stacked({
  labels,
  series,
  height = 200,
  format = num,
  title,
  onPick,
  axis = true,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  format?(n: number): string;
  title: string;
  onPick?(i: number): void;
  axis?: boolean;
}) {
  const [box, w] = useWidth(),
    [at, set] = useState<number | null>(null),
    sums = labels.map((_, i) => series.reduce((n, s) => n + (s.values[i] ?? 0), 0)),
    ticks = nice(Math.max(...sums, 0), sums.every(Number.isInteger)),
    top = ticks.at(-1)! || 1,
    L = axis ? Math.max(22, Math.max(...ticks.map((t) => format(t).length)) * 6.4 + 8) : 0,
    B = 22,
    T = 8,
    step = Math.max(1, (w - L) / Math.max(1, labels.length)),
    bw = Math.min(26, step * 0.62),
    y = (v: number) => T + (height - B - T) * (1 - v / top),
    every = Math.max(1, Math.ceil(44 / step));
  return (
    <figure ref={box} className="relative grid grid-cols-[minmax(0,1fr)]">
      <figcaption className="sr-only">{title}</figcaption>
      {w > 0 && (
        <svg width={w} height={height} role="group" aria-label={title}>
          {axis &&
            ticks.map((t) => (
              <g key={t}>
                <line x1={L} x2={w} y1={y(t)} y2={y(t)} stroke={t ? 'var(--color-voile)' : 'var(--color-filet)'} />
                <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-gris)" className="chiffres">
                  {format(t)}
                </text>
              </g>
            ))}
          {labels.map((l, i) => {
            let base = 0;
            const x0 = L + i * step + (step - bw) / 2,
              live = series.filter((s) => (s.values[i] ?? 0) > 0);
            return (
              <g
                key={l + i}
                role={onPick ? 'button' : 'img'}
                tabIndex={0}
                aria-label={`${l} : ${series.map((s) => `${s.name} ${format(s.values[i] ?? 0)}`).join(', ')}`}
                onMouseEnter={() => set(i)}
                onMouseLeave={() => set(null)}
                onFocus={() => set(i)}
                onBlur={() => set(null)}
                onClick={() => onPick?.(i)}
                onKeyDown={(e) => {
                  if (onPick && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onPick(i);
                  }
                }}
                className={cx('group outline-none', onPick && 'cursor-pointer')}
              >
                <rect
                  x={L + i * step}
                  y={0}
                  width={step}
                  height={height - B}
                  className="fill-transparent group-hover:fill-fond group-focus-visible:fill-voile"
                />
                {live.map((s, k) => {
                  const v = s.values[i]!,
                    y1 = y(base + v),
                    h = y(base) - y1 - (k < live.length - 1 ? 1 : 0);
                  base += v;
                  return <path key={s.name} d={k === live.length - 1 ? topRound(x0, y1, bw, h) : `M${x0} ${y1}h${bw}v${h}h${-bw}Z`} fill={s.color} />;
                })}
                {i % every === 0 && (
                  <text x={x0 + bw / 2} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--color-gris)">
                    {l}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      <TipBox tip={at === null ? null : { x: L + at * step + step / 2, y: 20, body: say(labels[at]!, series, at, format) }} width={w} />
    </figure>
  );
}
/** Les mêmes données en tableau : pour vérifier, copier, ou lire sans le graphique. */
export function DataView({
  labels,
  series,
  format = num,
  head = 'Période',
  children,
  note,
}: {
  labels: string[];
  series: Series[];
  format?(n: number): string;
  head?: string;
  children: ReactNode;
  /** Remplace la légende, quand les chiffres clés portent déjà les couleurs. */ note?: ReactNode;
}) {
  const [open, set] = useState(false);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        {series.length > 1 || note ? <div className="min-w-0">{note ?? <Legend items={series} />}</div> : <span />}
        <IconButton icon={Table2} small label={open ? 'Voir le graphique' : 'Voir les données'} aria-pressed={open} onClick={() => set(!open)} />
      </div>
      {open ? (
        <div className="max-h-64 overflow-auto">
          <table className="grille">
            <thead>
              <tr>
                <th>{head}</th>
                {series.map((s) => (
                  <th key={s.name} className="num">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((l, i) => (
                <tr key={l + i}>
                  <td>{l}</td>
                  {series.map((s) => (
                    <td key={s.name} className="num">
                      {format(s.values[i] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </div>
  );
}
/** Colonnes groupées ou simples. */
export function Columns({
  labels,
  series,
  height = 210,
  format = num,
  title,
}: {
  labels: string[];
  series: { name: string; color: string; values: number[] }[];
  height?: number;
  format?(n: number): string;
  title: string;
}) {
  const [box, w] = useWidth(),
    [tip, setTip] = useState<Tip | null>(null),
    all = series.flatMap((s) => s.values),
    ticks = nice(Math.max(...all, 0), all.every(Number.isInteger)),
    top = ticks.at(-1)!,
    L = Math.max(30, Math.max(...ticks.map((t) => format(t).length)) * 6.2 + 8),
    B = 22,
    plot = Math.max(80, w - L - 4),
    step = plot / labels.length,
    bw = Math.max(3, Math.min(18, (step - 8) / series.length - 2)),
    y = (v: number) => 8 + (height - B - 8) * (1 - v / top),
    every = Math.ceil(46 / step);
  return (
    <figure className="relative" ref={box}>
      <figcaption className="sr-only">{title}</figcaption>
      {w > 0 && (
        <svg width={w} height={height} role="group" aria-label={title}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={w - 4} y1={y(t)} y2={y(t)} stroke={t ? 'var(--color-voile)' : 'var(--color-brume)'} />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-gris)" className="chiffres">
                {format(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) => {
            const x0 = L + i * step + (step - series.length * (bw + 2) + 2) / 2,
              body = (
                <>
                  <b>{l}</b>
                  {series.map((s) => (
                    <span key={s.name} className="block">
                      {s.name} : {format(s.values[i]!)}
                    </span>
                  ))}
                </>
              ),
              on = () => setTip({ x: L + i * step + step / 2, y: 20, body });
            return (
              <g
                key={l + i}
                role="img"
                tabIndex={0}
                onMouseEnter={on}
                onFocus={on}
                onMouseLeave={() => setTip(null)}
                onBlur={() => setTip(null)}
                aria-label={`${l} : ${series.map((s) => `${s.name} ${format(s.values[i]!)}`).join(', ')}`}
                className="group outline-none"
              >
                <rect
                  x={L + i * step}
                  y={4}
                  width={step}
                  height={height - B - 4}
                  className="fill-transparent group-hover:fill-fond group-focus-visible:fill-fond"
                />
                {series.map((s, k) => (
                  <path key={s.name} d={topRound(x0 + k * (bw + 2), y(s.values[i]!), bw, y(0) - y(s.values[i]!))} fill={s.color} />
                ))}
                {i % every === 0 && (
                  <text x={L + i * step + step / 2} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--color-gris)">
                    {l}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      <TipBox tip={tip} width={w} />
    </figure>
  );
}
export const Legend = ({ items }: { items: { name: string; color: string }[] }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gris">
    {items.map((s) => (
      <li key={s.name} className="inline-flex items-center gap-1.5">
        <span aria-hidden className="size-2 rounded-full" style={{ background: s.color }} />
        {s.name}
      </li>
    ))}
  </ul>
);
/** Barres horizontales, valeur écrite au bout. */
export function BarRows({
  rows,
  format = num,
  color = 'var(--color-bleu)',
  max,
  onPick,
}: {
  rows: { key: string; label: ReactNode; value: number; note?: ReactNode; color?: string; title?: string }[];
  format?(n: number): string;
  color?: string;
  max?: number;
  onPick?(k: string): void;
}) {
  const top = max ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-1">
      {rows.map((r) => {
        const inner = (
            <>
              <span className="flex min-w-0 items-center gap-1.5 truncate text-sm">{r.label}</span>
              <span className="flex items-center gap-2">
                <span
                  className="block h-3.5 rounded-r-xs"
                  style={{
                    width: `calc((100% - 6.5rem) * ${Math.max(0, r.value) / top})`,
                    minWidth: r.value > 0 ? 3 : 0,
                    background: r.color ?? color,
                  }}
                />
                <span className="chiffres text-sm font-medium whitespace-nowrap">{format(r.value)}</span>
                {r.note && <span className="chiffres truncate text-xs text-gris">{r.note}</span>}
              </span>
            </>
          ),
          c = 'grid w-full grid-cols-[minmax(6rem,11rem)_minmax(0,1fr)] items-center gap-3 rounded-sm px-1 py-1 text-left';
        return (
          <li key={r.key} title={r.title}>
            {onPick ? (
              <button type="button" className={cx(c, 'hover:bg-fond')} onClick={() => onPick(r.key)}>
                {inner}
              </button>
            ) : (
              <div className={c}>{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
/** Répartition simulée de la charge : barres fines et repères de probabilité. */
export function Histogram({
  bins,
  marks,
  current,
  format,
}: {
  bins: { from: number; to: number; n: number }[];
  marks: { at: number; label: string; on?: boolean }[];
  current: number;
  format(n: number): string;
}) {
  const [box, w] = useWidth(),
    [tip, setTip] = useState<Tip | null>(null),
    H = 176,
    B = 22,
    T = 46,
    max = Math.max(...bins.map((b) => b.n), 1),
    lo = Math.min(bins[0]!.from, current),
    hi = Math.max(bins.at(-1)!.to, current),
    x = (v: number) => 6 + ((v - lo) / (hi - lo || 1)) * (w - 12),
    total = bins.reduce((n, b) => n + b.n, 0) || 1;
  let acc = 0;
  return (
    <figure ref={box} className="relative grid grid-cols-[minmax(0,1fr)]">
      <figcaption className="sr-only">Répartition de la charge simulée</figcaption>
      {w > 0 && (
        <svg
          width={w}
          height={H}
          role="img"
          aria-label={`Charge simulée de ${format(lo)} à ${format(hi)} ; ${marks.map((m) => `${m.label} ${format(m.at)}`).join(', ')}`}
        >
          {bins.map((b) => {
            acc += b.n;
            const h = (H - B - T) * (b.n / max),
              x0 = x(b.from) + 1,
              bw = Math.max(1, x(b.to) - x(b.from) - 2),
              under = acc / total,
              body = (
                <>
                  <b>
                    {format(b.from)} à {format(b.to)}
                  </b>
                  <span className="block">{pct(b.n / total)} des tirages</span>
                  <span className="block">{pct(under)} au plus à cette charge</span>
                </>
              );
            return (
              <g key={b.from} onMouseEnter={() => setTip({ x: x0, y: 40, body })} onMouseLeave={() => setTip(null)}>
                <rect x={x0 - 1} y={T} width={bw + 2} height={H - B - T} fill="transparent" />
                <path d={topRound(x0, H - B - h, bw, h, 3)} fill={b.to <= current ? 'var(--color-bleu)' : 'var(--color-serie-fond)'} />
              </g>
            );
          })}
          <line x1={6} x2={w - 6} y1={H - B} y2={H - B} stroke="var(--color-brume)" />
          {marks.map((m, i) => {
            const px = x(m.at),
              up = 14 + (i % 2) * 14,
              end = px > w - 90;
            return (
              <g key={m.label}>
                <line
                  x1={px}
                  x2={px}
                  y1={up + 3}
                  y2={H - B}
                  stroke={m.on ? 'var(--color-encre)' : 'var(--color-gris-clair)'}
                  strokeWidth={m.on ? 2 : 1}
                  strokeDasharray={m.on ? undefined : '3 3'}
                />
                <text
                  x={end ? px - 4 : px + 4}
                  y={up + 6}
                  textAnchor={end ? 'end' : 'start'}
                  fontSize="11"
                  fontWeight={m.on ? 700 : 400}
                  fill="var(--color-encre)"
                >
                  {m.label}, {format(m.at)}
                </text>
              </g>
            );
          })}
          <text x={6} y={H - 6} fontSize="11" fill="var(--color-gris)">
            {format(lo)}
          </text>
          <text x={w - 6} y={H - 6} textAnchor="end" fontSize="11" fill="var(--color-gris)">
            {format(hi)}
          </text>
        </svg>
      )}
      <TipBox tip={tip} width={w} />
    </figure>
  );
}
const RAMP = ['#e9f0fe', '#c3d7fd', '#8fb6fb', '#5a94f8', '#2f6fe0', '#2a1c9c'];
/** Charge par semaine : intensité d'une seule teinte, valeur écrite dans la case. */
export function Heat({
  rows,
  columns,
  format = num,
}: {
  rows: { key: string; label: ReactNode; values: number[] }[];
  columns: string[];
  format?(n: number): string;
}) {
  const max = Math.max(...rows.flatMap((r) => r.values), 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] text-sm">
        <thead>
          <tr>
            <th className="py-1 text-left text-xs font-medium text-gris">Jours restants</th>
            {columns.map((c) => (
              <th key={c} className="px-0.5 py-1 text-center text-xs font-medium whitespace-nowrap text-gris">
                {c}
              </th>
            ))}
            <th className="py-1 text-right text-xs font-medium text-gris">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row" className="max-w-44 truncate py-0.5 pr-3 text-left font-normal">
                {r.label}
              </th>
              {r.values.map((v, i) => {
                const k = v <= 0 ? -1 : Math.min(5, Math.ceil((v / max) * 5));
                return (
                  <td key={i} className="p-px">
                    <span
                      className="chiffres flex h-7 items-center justify-center rounded-[2px] text-xs font-medium"
                      style={{ background: k < 0 ? 'var(--color-fond)' : RAMP[k], color: k >= 3 ? '#fff' : 'var(--color-encre)' }}
                    >
                      {v >= 0.05 ? format(Math.round(v * 10) / 10) : ''}
                    </span>
                  </td>
                );
              })}
              <td className="chiffres py-0.5 pl-2 text-right font-medium">{format(Math.round(r.values.reduce((a, b) => a + b, 0) * 10) / 10)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
