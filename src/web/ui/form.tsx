/** Champs de saisie : libellé toujours visible, aide dessous, erreur à la place de l'aide. */
import { Loader2, Search, Upload } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  type Ref,
} from 'react';
import { cx } from './base.tsx';

export function Field({
  label,
  hint,
  error,
  children,
  optional,
  className,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children(id: string): ReactNode;
  optional?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
        {optional && <span className="font-normal text-gris"> (facultatif)</span>}
      </label>
      {children(id)}
      {error ? (
        <p role="alert" className="mt-1.5 text-xs text-critique">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1.5 text-xs text-pretty text-gris">{hint}</p>
      )}
    </div>
  );
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={cx('champ', className)} {...p} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) => (
  <textarea className={cx('champ min-h-20 resize-y py-2', className)} {...p} />
);
export function Select({
  options,
  empty,
  className,
  ...p
}: SelectHTMLAttributes<HTMLSelectElement> & { options: Record<string, string> | [string, string][]; empty?: string }) {
  return (
    <select className={cx('champ', className)} {...p}>
      {empty !== undefined && <option value="">{empty}</option>}
      {(Array.isArray(options) ? options : Object.entries(options)).map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}
/** Filtre au-dessus d'une liste : même champ, plus compact. */
export const Filter = ({ className, ...p }: Parameters<typeof Select>[0]) => (
  <Select className={cx('w-auto text-sm', className ?? 'max-w-52')} {...p} />
);
const shown = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
export function NumberInput({
  value,
  onValue,
  ...p
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: number | null | undefined; onValue(v: number | null): void }) {
  const [text, set] = useState(shown(value)),
    last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      set(shown(value));
    }
  }, [value]);
  return (
    <Input
      inputMode="decimal"
      className="text-right"
      {...p}
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,\s-]/g, '');
        set(t);
        const n = t.trim() === '' ? null : Number(t.replace(/\s/g, '').replace(',', '.'));
        if (n === null || Number.isFinite(n)) {
          last.current = n;
          onValue(n);
        }
      }}
    />
  );
}
export function Checkbox({ label, hint, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className={cx('flex items-start gap-2.5', className)}>
      <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0" {...p} />
      <label htmlFor={id} className="text-sm leading-5">
        {label}
        {hint && <span className="block text-xs text-gris">{hint}</span>}
      </label>
    </div>
  );
}
/** Interrupteur : une activation qui prend effet tout de suite. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  hidden,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  disabled?: boolean;
  /** Libellé réservé aux lecteurs d'écran, quand la ligne le dit déjà. */ hidden?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={hidden ? label : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2.5 text-sm disabled:opacity-50"
    >
      <span aria-hidden className={cx('relative h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-succes-vif' : 'bg-brume')}>
        <span
          className={cx('absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-carte transition-transform', checked && 'translate-x-4')}
        />
      </span>
      {!hidden && label}
    </button>
  );
}
/** Pastilles grises de la référence ; celle qui est choisie passe en indigo. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange(v: T): void;
  options: [T, ReactNode][];
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex max-w-full flex-wrap gap-1.5', className)}>
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cx(
            'inline-flex min-h-[1.875rem] items-center gap-1.5 rounded-sm px-3 text-sm font-medium whitespace-nowrap transition-colors',
            value === v ? 'bg-barre-actif text-white' : 'bg-pilule text-encre hover:bg-[#d9dce5]',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder = 'Rechercher',
  className,
}: {
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cx('relative', className)}>
      <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gris" aria-hidden />
      <Input
        type="search"
        aria-label={placeholder}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="pl-9 [&:placeholder-shown::-webkit-search-cancel-button]:hidden"
      />
    </div>
  );
}
export function FileDrop({
  onFiles,
  accept,
  multiple,
  busy,
  children,
  compact,
  label,
}: {
  onFiles(f: File[]): void;
  accept?: string;
  multiple?: boolean;
  busy?: boolean;
  children?: ReactNode;
  compact?: boolean;
  label?: string;
}) {
  const [over, set] = useState(false),
    id = useId();
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        set(true);
      }}
      onDragLeave={() => set(false)}
      onDrop={(e) => {
        e.preventDefault();
        set(false);
        const f = [...e.dataTransfer.files];
        if (f.length && !busy) onFiles(multiple ? f : f.slice(0, 1));
      }}
      className={cx(
        'rounded-md border border-dashed text-center transition-colors',
        compact ? 'px-3 py-3.5' : 'px-6 py-9',
        over ? 'border-accent bg-voile' : 'border-brume bg-fond',
      )}
    >
      <input
        id={id}
        type="file"
        className="peer sr-only"
        accept={accept}
        multiple={multiple}
        disabled={busy}
        onChange={(e) => {
          const f = [...(e.target.files ?? [])];
          e.target.value = '';
          if (f.length) onFiles(f);
        }}
      />
      <label
        htmlFor={id}
        className="inline-flex items-center gap-2 rounded-sm text-sm font-medium text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-bleu"
      >
        {busy ? <Loader2 size={16} className="animate-[tourner_800ms_linear_infinite]" /> : <Upload size={16} aria-hidden />}
        {busy ? 'Envoi en cours' : (label ?? (multiple ? 'Choisir des fichiers ou les déposer ici' : 'Choisir un fichier ou le déposer ici'))}
      </label>
      {children && <div className="mt-1 text-xs text-gris">{children}</div>}
    </div>
  );
}
/** Liste de mots courts : compétences, technologies, secteurs. */
export function TagsInput({
  value,
  onChange,
  id,
  placeholder,
  suggestions = [],
}: {
  value: string[];
  onChange(v: string[]): void;
  id?: string;
  placeholder?: string;
  suggestions?: string[];
}) {
  const [text, set] = useState(''),
    list = useId(),
    add = (raw: string) => {
      const next = raw
        .split(/[;,\n]/)
        .map((x) => x.trim())
        .filter((x) => x && !value.some((v) => v.toLowerCase() === x.toLowerCase()));
      if (next.length) onChange([...value, ...next]);
      set('');
    };
  return (
    <div className="champ flex flex-wrap items-center gap-1.5 py-1.5 focus-within:border-bleu focus-within:ring-2 focus-within:ring-bleu/20">
      {value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 rounded-sm bg-voile py-0.5 pr-1 pl-2 text-xs font-medium text-accent">
          {v}
          <button
            type="button"
            aria-label={`Retirer ${v}`}
            className="rounded-sm px-0.5 text-gris hover:bg-white hover:text-critique"
            onClick={() => onChange(value.filter((x) => x !== v))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        id={id}
        list={suggestions.length ? list : undefined}
        value={text}
        placeholder={value.length ? '' : placeholder}
        onChange={(e) => {
          const v = e.target.value;
          if (/[;,]$/.test(v) || suggestions.includes(v)) add(v);
          else set(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(text);
          }
          if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => text && add(text)}
        className="min-w-32 flex-1 bg-transparent text-sm outline-none placeholder:text-gris-clair"
      />
      {suggestions.length > 0 && (
        <datalist id={list}>
          {suggestions
            .filter((s) => !value.includes(s))
            .slice(0, 200)
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
      )}
    </div>
  );
}
