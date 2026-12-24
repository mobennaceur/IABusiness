/**
 * Rail de remise : le temps de l'affaire, de la réception à la remise, en chevrons.
 * Largeur proportionnelle à la durée, avec un minimum pour rester lisible ; repère du jour ; jalons alternés dessus et dessous.
 */
import { CircleCheck, CircleHelp, Eye, FileCheck2, Flag, Inbox, Presentation, Scale, Send, ShieldCheck, Trophy, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { addDays, countdown, dayOf, diffDays, formatDay, maxDay, minDay, today, type Day } from '@shared/dates.ts';
import { useWidth } from '../lib/hooks.tsx';
import { cx } from '../ui/index.tsx';
import type { Point, PointState } from './points.ts';

const ICONS: Record<string, LucideIcon> = {
  reception: Inbox,
  decision: Scale,
  questions: CircleHelp,
  revue: Eye,
  audit: ShieldCheck,
  validation: FileCheck2,
  proposition: CircleCheck,
  remise: Send,
  soutenance: Presentation,
  resultat: Trophy,
};
const INK: Record<PointState, string> = {
  fait: 'var(--color-encre)',
  encours: 'var(--color-accent)',
  avenir: 'var(--color-gris)',
  retard: 'var(--color-critique)',
};

/** Échelle par morceaux : proportionnelle au temps, sauf pour les segments trop courts qui reçoivent une largeur minimale. */
export function scaleOf(days: Day[], width: number, min: number): (d: Day) => number {
  const spans = days.slice(1).map((d, i) => Math.max(0, diffDays(days[i]!, d))),
    total = spans.reduce((a, b) => a + b, 0) || 1,
    free = Math.max(0, width - spans.length * min),
    xs = [0];
  let small = new Set<number>(),
    left = total,
    room = width;
  for (let pass = 0; pass < spans.length; pass++) {
    const next = spans.findIndex((s, i) => !small.has(i) && (s / (left || 1)) * room < min);
    if (next < 0 || free <= 0) break;
    small = new Set([...small, next]);
    left -= spans[next]!;
    room -= min;
  }
  for (const [i, s] of spans.entries())
    xs.push(xs.at(-1)! + (small.has(i) ? min : left > 0 ? (s / left) * room : room / Math.max(1, spans.length - small.size)));
  return (d) => {
    if (d <= days[0]!) return 0;
    for (let i = 0; i < spans.length; i++)
      if (d <= days[i + 1]!) return xs[i]! + (spans[i] ? (diffDays(days[i]!, d) / spans[i]!) * (xs[i + 1]! - xs[i]!) : 0);
    return width;
  };
}
const chevron = (x0: number, x1: number, y: number, h: number, first: boolean, last: boolean) => {
  const n = Math.min(h / 2, (x1 - x0) * 0.7),
    gap = 2.5;
  return `M${x0 + (first ? 0 : gap / 2)} ${y}H${x1 - (last ? 0 : n) - gap / 2}${last ? `V${y + h}` : `L${x1 - gap / 2} ${y + h / 2}L${x1 - n - gap / 2} ${y + h}`}H${x0 + (first ? 0 : gap / 2)}${first ? '' : `L${x0 + n + gap / 2} ${y + h / 2}`}Z`;
};

/** Répartit des étiquettes sur une ligne : centrées sur leur jalon, sans chevauchement ni sortie du cadre. */
function spread(items: { x: number; w: number }[], width: number, gap: number): number[] {
  const left = items.map((i) => Math.max(0, Math.min(width - i.w, i.x - i.w / 2)));
  for (let i = 1; i < items.length; i++) left[i] = Math.max(left[i]!, left[i - 1]! + items[i - 1]!.w + gap);
  for (let i = items.length - 1; i >= 0; i--) left[i] = Math.min(left[i]!, (i === items.length - 1 ? width : left[i + 1]! - gap) - items[i]!.w);
  return left;
}
export function Rail({ points, compact = false }: { points: Point[]; compact?: boolean }) {
  const [box, w] = useWidth(),
    now = today(),
    pad = compact ? 0 : 56,
    inner = Math.max(120, w - pad * 2);
  const view = useMemo(() => {
    if (points.length < 2 || !w) return null;
    const days = [...new Set(points.map((p) => p.day))].sort(),
      x = scaleOf(days, inner, Math.min(compact ? 40 : 62, inner / days.length));
    const groups = days.map((d, i) => {
      const items = points.filter((p) => p.day === d);
      return {
        day: d,
        i,
        x: pad + x(d),
        up: i % 2 === 0,
        items,
        late: items.some((p) => p.state === 'retard'),
        done: items.every((p) => p.state === 'fait'),
        text: items.map((p) => (compact ? p.short : p.label)).join(', '),
      };
    });
    /* Largeur estimée au corps 11 resserré : 5,6 px par signe en gras, 5,2 en maigre. */
    const lefts = new Map<Day, { left: number; w: number; dated: boolean }>();
    /* Sur un écran étroit, le rail d'en-tête garde la réception, le jalon suivant et la remise. */
    const isDue = (g: (typeof groups)[number]) => g.items.some((p) => p.key === 'remise'),
      next = groups.find((g) => g.day > now && !isDue(g)),
      shown = groups.filter((g) => !compact || w >= 560 || g.i === 0 || g.late || g === next || isDue(g));
    for (const up of [true, false]) {
      const row = shown.filter((g) => g.up === up),
        near = (k: number) => Math.min(k ? row[k]!.x - row[k - 1]!.x : Infinity, k < row.length - 1 ? row[k + 1]!.x - row[k]!.x : Infinity);
      const sized = row.map((g, k) => {
        if (!compact) return { x: g.x, w: Math.min(168, Math.max(84, near(k) - 10), 2 * Math.min(g.x, w - g.x)), dated: true };
        const name = g.text.length * 5.7 + 2,
          full = name + formatDay(g.day, 'court').length * 5.3 + 5,
          dated = full <= near(k) + 24 || g.items.some((p) => p.key === 'remise');
        return { x: g.x, w: dated ? full : name, dated };
      });
      spread(sized, w, 8).forEach((left, k) => lefts.set(row[k]!.day, { left, w: sized[k]!.w, dated: sized[k]!.dated }));
    }
    return { days, x, groups, lefts, todayX: now >= days[0]! && now <= days.at(-1)! ? pad + x(now) : null };
  }, [points, w, inner, compact, pad, now]);
  const H = compact ? 14 : 24,
    top = compact ? 26 : 124,
    height = compact ? 66 : 272;
  if (!view) return <div ref={box} style={{ height }} />;
  const { groups, todayX, days, lefts } = view,
    due = points.find((p) => p.key === 'remise');
  return (
    <div
      ref={box}
      className="relative grid grid-cols-[minmax(0,1fr)] select-none"
      style={{ height }}
      role="img"
      aria-label={`Calendrier : ${points.map((p) => `${p.label} le ${formatDay(p.day)}`).join(', ')}`}
    >
      <svg width={w} height={height} className="absolute inset-0" aria-hidden>
        {groups.slice(1).map((g, i) => {
          const a = groups[i]!,
            over = due && a.day >= due.day,
            state = g.day <= now ? 'passe' : a.day <= now ? 'encours' : 'futur',
            isDue = g.items.some((p) => p.key === 'remise'),
            fill = over ? 'var(--color-filet)' : state === 'passe' ? 'var(--color-brume)' : isDue ? 'var(--color-encre)' : '#b9cbdb',
            d = chevron(a.x, g.x, top, H, i === 0, i === groups.length - 2);
          return (
            <g key={g.day}>
              <path d={d} fill={fill} />
              {state === 'encours' && todayX !== null && (
                <>
                  <clipPath id={`passe-${compact ? 'c' : 'g'}-${g.day}`}>
                    <rect x={a.x} y={top} width={Math.max(0, todayX - a.x)} height={H} />
                  </clipPath>
                  <path d={d} fill="var(--color-accent)" clipPath={`url(#passe-${compact ? 'c' : 'g'}-${g.day})`} />
                </>
              )}
            </g>
          );
        })}
        {!compact &&
          groups.map((g) => (
            <line
              key={g.day}
              x1={g.x}
              x2={g.x}
              y1={g.up ? 98 : top + H + 5}
              y2={g.up ? top - 5 : height - 98}
              stroke={g.late ? 'var(--color-critique)' : 'var(--color-brume)'}
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
          ))}
        {todayX !== null && (
          <g>
            <line
              x1={todayX}
              x2={todayX}
              y1={top - (compact ? 4 : 8)}
              y2={top + H + (compact ? 4 : 8)}
              stroke="var(--color-attention)"
              strokeWidth="2"
            />
            <path d={`M${todayX - 4} ${top - (compact ? 8 : 13)}h8l-4 5z`} fill="var(--color-attention)" />
          </g>
        )}
      </svg>
      {groups.map((g) => {
        const at = lefts.get(g.day),
          first = g.items[0]!,
          date = formatDay(g.day, 'court');
        if (!at) return null;
        if (compact)
          return (
            <div
              key={g.day}
              title={`${g.items.map((p) => p.label).join(', ')}, ${formatDay(g.day, 'long')}`}
              className="absolute text-center text-[11px] leading-4 whitespace-nowrap"
              style={{
                left: at.left,
                width: at.w,
                ...(g.up ? { top: top - 22 } : { top: top + H + 6 }),
                ...(g.i === 0 ? { textAlign: 'left' } : g.i === groups.length - 1 ? { textAlign: 'right' } : {}),
              }}
            >
              <span className={cx('font-medium', g.late ? 'text-critique' : 'text-encre')}>{g.text}</span>
              {at.dated && <span className="text-gris"> {date}</span>}
            </div>
          );
        const Icon = ICONS[g.items.at(-1)!.key] ?? Flag;
        return (
          <div key={g.day}>
            <span
              className="absolute flex size-11 items-center justify-center rounded-full border-2 bg-white"
              style={{
                left: g.x - 22,
                ...(g.up ? { top: 52 } : { top: height - 96 }),
                borderColor: g.late
                  ? 'var(--color-critique)'
                  : g.done
                    ? 'var(--color-encre)'
                    : first.state === 'encours'
                      ? 'var(--color-accent)'
                      : 'var(--color-brume)',
                background: g.done ? 'var(--color-encre)' : '#fff',
              }}
            >
              <Icon size={19} color={g.done ? '#fff' : g.late ? 'var(--color-critique)' : INK[first.state]} aria-hidden />
            </span>
            <div
              className="absolute text-center text-xs leading-4"
              style={{ left: at.left, width: at.w, ...(g.up ? { bottom: height - 47 } : { top: height - 47 }) }}
            >
              <span className="chiffres block text-sm leading-4 font-bold">{date}</span>
              <span className={g.late ? 'font-medium text-critique' : 'text-gris'}>
                {g.text}
                {g.late && ', en retard'}
              </span>
            </div>
          </div>
        );
      })}
      {!compact && todayX !== null && !days.includes(now) && (
        <span
          className="absolute -translate-x-1/2 rounded-sm bg-attention-texte px-1.5 text-[11px] leading-4 font-bold text-white"
          style={{ left: Math.min(w - 40, Math.max(40, todayX)), top: top - 31 }}
        >
          Aujourd’hui
        </span>
      )}
    </div>
  );
}

/** Axe commun à plusieurs affaires : permet de comparer les calendriers d'une liste. */
export interface Axis {
  from: Day;
  to: Day;
}
export function axisOf(rows: any[]): Axis {
  const now = today(),
    open = rows.filter((a) => a.dueAt),
    from = open.reduce((m, a) => minDay(m, a.receivedOn ?? now), now),
    to = open.reduce((m, a) => maxDay(m, dayOf(a.dueAt)), addDays(now, 14));
  return { from: maxDay(from, addDays(now, -45)), to: addDays(minDay(to, addDays(now, 75)), 2) };
}
export function MiniRail({ affair: a, axis }: { affair: any; axis: Axis }) {
  const [box, w] = useWidth(),
    now = today(),
    span = diffDays(axis.from, axis.to) || 1,
    x = (d: Day) => Math.max(0, Math.min(1, diffDays(axis.from, d) / span)) * Math.max(0, w - 8) + 4,
    due = a.dueAt ? dayOf(a.dueAt) : undefined,
    start = a.receivedOn ?? now,
    sent = !!a.submittedAt;
  if (!due)
    return (
      <div ref={box} className="text-xs text-gris-clair">
        Sans date de remise
      </div>
    );
  const x0 = x(start),
    x1 = Math.max(x0 + 14, x(due)),
    xt = x(now),
    finish = a.health?.finish,
    over = !sent && finish && finish > due,
    tone = sent
      ? 'var(--color-brume)'
      : a.health?.level === 'risque'
        ? 'var(--color-critique)'
        : a.health?.level === 'vigilance'
          ? 'var(--color-attention)'
          : 'var(--color-accent)';
  return (
    <div
      ref={box}
      className="relative grid grid-cols-[minmax(0,1fr)] h-9 min-w-36"
      title={`${formatDay(start)} au ${formatDay(due)}${finish && !sent ? `, fin prévue au plus tôt le ${formatDay(finish)}` : ''}`}
    >
      <svg width={w} height="36" aria-hidden className="absolute inset-0">
        <path d={`M${x0} 13H${x1 - 5}L${x1} 18L${x1 - 5} 23H${x0}L${x0 + 5} 18Z`} fill="#d5e0ea" />
        {xt > x0 + 5 && (
          <>
            <clipPath id={`mini-${a.id}`}>
              <rect x={x0} y="13" width={Math.min(xt, x1) - x0} height="10" />
            </clipPath>
            <path d={`M${x0} 13H${x1 - 5}L${x1} 18L${x1 - 5} 23H${x0}L${x0 + 5} 18Z`} fill={tone} clipPath={`url(#mini-${a.id})`} />
          </>
        )}
        {!sent && finish && finish >= now && (
          <path
            d={`M${x(finish)} 11.5v13`}
            stroke={over ? 'var(--color-critique)' : 'var(--color-encre)'}
            strokeWidth="2"
            strokeDasharray={over ? '2 2' : undefined}
          />
        )}
        {!sent && <path d={`M${xt} 7v22`} stroke="var(--color-attention)" strokeWidth="1.5" />}
      </svg>
      <span
        className="chiffres absolute top-[24px] text-[11px] leading-3 whitespace-nowrap text-gris"
        style={x1 > w - 60 ? { right: 0 } : { left: x1 + 3, top: 12 }}
      >
        {x1 > w - 60 ? '' : formatDay(due, 'court')}
      </span>
      <span className="sr-only">
        Remise {formatDay(due)}, {countdown(a.dueAt)}
      </span>
    </div>
  );
}
