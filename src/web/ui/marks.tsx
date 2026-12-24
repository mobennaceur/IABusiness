/** Repères de lecture : état d'une affaire, avancement, chiffres clés. */
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Check, CircleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { HEALTH_LEVELS, type HealthLevel } from '@shared/domain.ts';
import { cx } from './base.tsx';

const HEALTH_TONE: Record<HealthLevel, { tone: string; icon: LucideIcon }> = {
  risque: { tone: 'text-critique', icon: CircleAlert },
  vigilance: { tone: 'text-attention-texte', icon: AlertTriangle },
  maitrisee: { tone: 'text-succes', icon: Check },
  terminee: { tone: 'text-gris', icon: Check },
};
export function Health({
  level,
  summary,
  label = true,
  inline,
  className,
}: {
  level: HealthLevel;
  summary?: string;
  label?: boolean;
  inline?: boolean;
  className?: string;
}) {
  const h = HEALTH_TONE[level],
    text = HEALTH_LEVELS[level];
  return (
    <span title={label || summary ? undefined : text} className={cx('inline-flex min-w-0 items-start gap-1.5', className)}>
      <h.icon size={15} strokeWidth={2} className={cx('mt-0.5 shrink-0', h.tone)} aria-hidden />
      <span className="min-w-0">
        {label && <span className={cx('font-medium', h.tone)}>{text}</span>}
        {!label && <span className="sr-only">{text}. </span>}
        {summary && (
          <span className={cx('text-gris', label && !inline && 'block text-xs')}>
            {inline && ' '}
            {summary}
          </span>
        )}
      </span>
    </span>
  );
}
/** Couleur d'un résultat, la même dans les étiquettes et dans les courbes : indigo pour gagné, orange pour perdu. */
export const outcomeTone = (o: string | null | undefined) => (o === 'gagnee' ? 'info' : o === 'perdue' ? 'attention' : 'neutre');
/** Camembert d'avancement. */
export function Pie({ value, size = 16, tone = 'var(--color-accent)', title }: { value: number; size?: number; tone?: string; title?: string }) {
  const v = Math.max(0, Math.min(100, value)),
    a = (v / 100) * 2 * Math.PI,
    r = 7,
    x = 8 + r * Math.sin(a),
    y = 8 - r * Math.cos(a);
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={title ?? `Avancement ${Math.round(v)} %`} className="shrink-0">
      <circle cx="8" cy="8" r="7" fill="#fff" stroke={tone} strokeWidth="1.4" />
      {v >= 99.5 ? (
        <>
          <circle cx="8" cy="8" r="7" fill={tone} />
          <path d="m4.8 8.2 2.2 2.2 4.2-4.6" fill="none" stroke="#fff" strokeWidth="1.8" />
        </>
      ) : (
        v > 0 && <path d={`M8 8V1A7 7 0 ${v > 50 ? 1 : 0} 1 ${x} ${y}Z`} fill={tone} />
      )}
    </svg>
  );
}
export function Meter({ value, tone = 'bg-succes-vif', label, className }: { value: number; tone?: string; label?: string; className?: string }) {
  return (
    <span
      role="meter"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? 'Avancement'}
      className={cx('block h-1.5 overflow-hidden rounded-full bg-pilule', className)}
    >
      <span
        className={cx('block h-full rounded-full transition-[width] duration-500', tone)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  );
}
/** Variation par rapport à la période précédente. Le sens favorable dépend de ce qui est compté. */
export function Trend({
  value,
  unit = '%',
  good = 'hausse',
  note,
}: {
  value: number | null | undefined;
  unit?: '%' | 'pts';
  good?: 'hausse' | 'baisse' | 'neutre';
  note?: string;
}) {
  if (value === null || value === undefined) return <span className="text-xs text-gris">{note ?? 'Pas de période comparable'}</span>;
  const v = Math.round(value * 100),
    Icon = v < 0 ? ArrowDownRight : ArrowUpRight,
    tone = v === 0 || good === 'neutre' ? 'text-gris' : v > 0 === (good === 'hausse') ? 'text-succes' : 'text-critique';
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <span className={cx('chiffres inline-flex items-center gap-0.5 font-medium', tone)}>
        {v !== 0 && <Icon size={13} strokeWidth={2.2} aria-hidden />}
        {v > 0 ? '+' : v < 0 ? '−' : ''}
        {Math.abs(v)} {unit}
      </span>
      {note && <span className="text-gris">{note}</span>}
    </span>
  );
}
/** Chiffre clé de la référence : intitulé bleu, valeur en gras, explication dessous. Cliquable, il ouvre ce qu'il compte. */
export function Kpi({
  label,
  value,
  sub,
  onPick,
  icon: Icon,
  tone,
  title,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  onPick?(): void;
  icon?: LucideIcon;
  tone?: string;
  title?: string;
}) {
  const inner = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-medium text-bleu-fonce">
        {Icon && <Icon size={14} strokeWidth={2} aria-hidden />}
        {label}
      </span>
      <span className={cx('chiffres mt-0.5 block text-2xl font-bold', tone)}>{value}</span>
      {sub && <span className="mt-0.5 block text-xs text-gris">{sub}</span>}
    </>
  );
  return onPick ? (
    <button
      type="button"
      title={title ?? 'Voir ce que compte ce chiffre'}
      onClick={onPick}
      className="group -m-2 min-w-0 rounded-md p-2 text-left transition-colors hover:bg-fond"
    >
      {inner}
    </button>
  ) : (
    <div className="min-w-0" title={title}>
      {inner}
    </div>
  );
}
