/** Actions et repères de base. Les tailles et les couleurs viennent de styles.css. */
import { Loader2, type LucideIcon } from 'lucide-react';
import { useState, type ButtonHTMLAttributes, type FocusEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export type Kind = 'primaire' | 'secondaire' | 'discret' | 'danger' | 'sombre';
const KINDS: Record<Kind, string> = {
  primaire: 'bg-accent text-white hover:bg-accent-fonce disabled:bg-brume aria-disabled:bg-brume',
  secondaire: 'border border-filet bg-white text-encre hover:border-brume hover:bg-fond disabled:text-gris-clair aria-disabled:text-gris-clair',
  discret: 'text-accent hover:bg-voile disabled:text-gris-clair aria-disabled:text-gris-clair',
  danger: 'border border-critique/35 bg-white text-critique hover:bg-critique-fond disabled:opacity-50 aria-disabled:opacity-50',
  sombre: 'border border-white/25 text-white hover:bg-white/10',
};
type Native = ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> };
interface ButtonProps extends Native {
  kind?: Kind;
  small?: boolean;
  icon?: LucideIcon;
  busy?: boolean;
  to?: string;
}
/** Un bouton qui se désactive juste après qu'on l'a actionné ferait perdre sa place au clavier. Occupé, ou tenu par le curseur, il reste atteignable, s'annonce indisponible et ignore l'action. */
function useSoftOff({ disabled, onFocus, onBlur, onClick, ...p }: Native, busy?: boolean): Native {
  const [held, hold] = useState(false),
    off = !!(disabled || busy),
    soft = off && (held || !!busy);
  return {
    ...p,
    disabled: off && !soft,
    'aria-disabled': soft || undefined,
    onFocus: (e: FocusEvent<HTMLButtonElement>) => {
      hold(true);
      onFocus?.(e);
    },
    onBlur: (e: FocusEvent<HTMLButtonElement>) => {
      hold(false);
      onBlur?.(e);
    },
    onClick: soft
      ? (e: MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
        }
      : onClick,
  };
}
export function Button({ kind = 'secondaire', small, icon: Icon, busy, to, className, children, ...p }: ButtonProps) {
  const native = useSoftOff(p, busy);
  const c = cx(
    'inline-flex max-w-full shrink-0 items-center justify-center gap-2 rounded-sm font-medium whitespace-nowrap transition-colors duration-150 max-sm:whitespace-normal',
    small ? 'min-h-[1.875rem] px-2.5 py-1 text-xs' : 'min-h-9 px-3.5 py-1.5 text-sm',
    KINDS[kind],
    className,
  );
  const inner = (
    <>
      {busy ? (
        <Loader2 size={small ? 13 : 15} className="animate-[tourner_800ms_linear_infinite]" aria-hidden />
      ) : (
        Icon && <Icon size={small ? 13 : 15} strokeWidth={1.9} aria-hidden className={kind === 'secondaire' ? 'text-gris' : undefined} />
      )}
      {children}
    </>
  );
  return to ? (
    <Link to={to} className={c} title={p.title} onClick={p.onClick as never}>
      {inner}
    </Link>
  ) : (
    <button type="button" className={c} aria-busy={busy || undefined} {...native}>
      {inner}
    </button>
  );
}
export function IconButton({ icon: Icon, label, small, className, ...p }: Native & { icon: LucideIcon; label: string; small?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-sm text-gris transition-colors hover:bg-voile hover:text-encre disabled:opacity-40 aria-disabled:opacity-40',
        small ? 'size-[1.875rem]' : 'size-9',
        className,
      )}
      {...useSoftOff(p)}
    >
      <Icon size={small ? 15 : 17} strokeWidth={1.9} aria-hidden />
    </button>
  );
}

export type Tone = 'neutre' | 'info' | 'succes' | 'attention' | 'critique' | 'sombre' | 'marque' | 'bleu';
const TONES: Record<Tone, string> = {
  neutre: 'bg-pilule/70 text-gris',
  info: 'bg-voile text-accent',
  succes: 'bg-succes-fond text-succes',
  attention: 'bg-attention-fond text-attention-texte',
  critique: 'bg-critique-fond text-critique',
  sombre: 'bg-barre-actif text-white',
  marque: 'bg-marque-fonce text-white',
  bleu: 'bg-bleu-fonce text-white',
};
export const Tag = ({
  tone = 'neutre',
  children,
  icon: Icon,
  title,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  icon?: LucideIcon;
  title?: string;
  className?: string;
}) => (
  <span
    title={title}
    className={cx('inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium whitespace-nowrap', TONES[tone], className)}
  >
    {Icon && <Icon size={12} strokeWidth={2.1} aria-hidden />}
    {children}
  </span>
);
/** Pastille de comptage, comme sur la référence : un rond plein, le chiffre en blanc. */
export const Count = ({ value, tone = 'bleu', label }: { value: number; tone?: 'bleu' | 'marque' | 'succes' | 'gris'; label?: string }) =>
  value > 0 ? (
    <span
      title={label}
      className={cx(
        'chiffres inline-flex h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded-full px-1 text-2xs leading-none font-medium text-white',
        { bleu: 'bg-bleu-fonce', marque: 'bg-marque-fonce', succes: 'bg-succes', gris: 'bg-gris' }[tone],
      )}
    >
      {value > 99 ? '99+' : value}
    </span>
  ) : null;
const PRIO: Record<string, [string, string]> = {
  P1: ['bg-critique', 'Critique'],
  P2: ['bg-attention', 'Haute'],
  P3: ['bg-succes', 'Normale'],
  P4: ['bg-gris-clair', 'Basse'],
};
export const Priority = ({ value, full }: { value: string; full?: boolean }) => (
  <span className="inline-flex items-center gap-2 whitespace-nowrap">
    <span
      title={`Priorité ${PRIO[value]?.[1].toLowerCase() ?? value.slice(1)}`}
      className={cx(
        'inline-flex size-[1.125rem] items-center justify-center rounded-sm text-2xs leading-none font-bold text-white',
        (PRIO[value] ?? PRIO.P3!)[0],
      )}
    >
      <span className="sr-only">Priorité </span>
      {value.slice(1)}
    </span>
    {full && <span className="text-sm">{PRIO[value]?.[1]}</span>}
  </span>
);
export const Swatch = ({ color, className }: { color: number | null | undefined; className?: string }) => (
  <span
    aria-hidden
    className={cx('inline-block size-2 shrink-0 rounded-full', className)}
    style={{ background: color ? `var(--color-act-${color})` : 'var(--color-gris-clair)' }}
  />
);
