/** Fenêtres, panneaux, menus et messages. Le curseur entre dans la fenêtre à l'ouverture et revient à son point de départ à la fermeture. */
import { Check, ChevronDown, CircleAlert, X, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { SAVED, type Toast } from '../lib/hooks.tsx';
import { Button, cx, IconButton, type Kind } from './base.tsx';
import { Field, Textarea } from './form.tsx';
import { OnCard } from './layout.tsx';

/** Le navigateur placerait le curseur sur la croix : une fenêtre de saisie s'ouvre sur son premier champ, les autres sur elles-mêmes. */
const FIELD = '[data-corps] :is(input:not([type=checkbox], [type=radio], [type=file]), textarea, select):not([disabled])';
/** Avant de fermer : une fonction décide, « false » ne vérifie rien. Sans consigne, une saisie en cours demande confirmation. */
type Guard = false | (() => boolean | Promise<boolean>);
type Typed = HTMLInputElement | HTMLTextAreaElement;
const TYPED = 'textarea, input:not([type=search], [type=file], [type=checkbox], [type=radio], [type=range])';
function useDialog(open: boolean, onClose: () => void, typing = false, guard?: Guard) {
  const ref = useRef<HTMLDialogElement>(null),
    first = useRef(new Map<Typed, string>()),
    ask = useAsk();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      ((typing && d.querySelector<HTMLElement>(FIELD)) || d).focus();
    }
    if (!open && d.open) d.close();
    if (!open) first.current.clear();
  }, [open, typing]);
  useEffect(() => {
    const saved = () => {
      first.current.clear();
      const a = document.activeElement;
      if (a?.matches(TYPED) && ref.current?.contains(a)) first.current.set(a as Typed, (a as Typed).value);
    };
    window.addEventListener(SAVED, saved);
    return () => window.removeEventListener(SAVED, saved);
  }, []);
  const leave = async (outside = false) => {
    if (typeof guard === 'function') {
      if (await guard()) onClose();
      return;
    }
    const lost = guard !== false && [...first.current].some(([el, v]) => el.isConnected && el.value !== v && !!(el.value.trim() || v.trim()));
    // Un clic à côté ne jette jamais une saisie.
    if (
      lost &&
      (outside ||
        (await ask({
          title: 'Fermer sans enregistrer',
          action: 'Fermer sans enregistrer',
          danger: true,
          body: 'Ce que vous venez de saisir sera perdu.',
        })) === null)
    )
      return;
    onClose();
  };
  return {
    ref,
    leave,
    props: {
      tabIndex: -1,
      onFocus: (e: any) => {
        const x = e.target as Typed;
        if (x.matches?.(TYPED) && !first.current.has(x)) first.current.set(x, x.value);
      },
      onCancel: (e: any) => {
        if (e.target === ref.current) {
          e.preventDefault();
          void leave();
        }
      },
      onMouseDown: (e: any) => {
        if (e.target === ref.current) void leave(true);
      },
    },
  };
}
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  guard,
}: {
  open: boolean;
  onClose(): void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean | 'large';
  guard?: Guard;
}) {
  const d = useDialog(open, onClose, true, guard),
    id = useId();
  return (
    <dialog
      ref={d.ref}
      {...d.props}
      aria-labelledby={id}
      className={cx(
        'fenetre m-auto max-h-[88vh] w-[calc(100vw-2rem)] overflow-hidden rounded-md bg-white p-0 text-encre shadow-flottant',
        wide === 'large' ? 'max-w-6xl' : wide ? 'max-w-4xl' : 'max-w-xl',
      )}
    >
      {open && (
        <OnCard>
          <div className="flex max-h-[88vh] flex-col">
            <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-2">
              <h2 id={id} className="text-lg">
                {title}
              </h2>
              <IconButton icon={X} label="Fermer" small onClick={() => void d.leave()} />
            </header>
            <div data-corps className="relative min-h-0 flex-1 overflow-y-auto px-6 py-3">
              {children}
            </div>
            {footer && <footer className="flex flex-wrap justify-end gap-2 px-6 pt-3 pb-5">{footer}</footer>}
          </div>
        </OnCard>
      )}
    </dialog>
  );
}
export function Drawer({
  open,
  onClose,
  title,
  children,
  footer,
  label,
  wide,
}: {
  open: boolean;
  onClose(): void;
  title: ReactNode;
  label: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const d = useDialog(open, onClose);
  return (
    <dialog
      ref={d.ref}
      {...d.props}
      aria-label={label}
      className={cx(
        'panneau m-0 ml-auto h-dvh max-h-none w-full overflow-hidden bg-white p-0 text-encre shadow-flottant',
        wide ? 'max-w-3xl' : 'max-w-xl',
      )}
    >
      {open && (
        <OnCard>
          <div className="flex h-full flex-col">
            <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
              <div className="min-w-0 flex-1">{typeof title === 'string' ? <h2 className="text-lg">{title}</h2> : title}</div>
              <IconButton icon={X} label="Fermer" small onClick={() => void d.leave()} />
            </header>
            <div className="relative min-h-0 flex-1 overflow-y-auto px-6 pb-5">{children}</div>
            {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-filet px-6 py-3.5">{footer}</footer>}
          </div>
        </OnCard>
      )}
    </dialog>
  );
}

interface Ask {
  title: string;
  body?: ReactNode;
  action: string;
  danger?: boolean;
  reason?: { label: string; min?: number; hint?: string };
}
const AskContext = createContext<(a: Ask) => Promise<string | null>>(async () => null);
/** Demande une confirmation, avec un motif si la règle l'exige. Renvoie null en cas d'abandon, sinon le motif saisi. */
export const useAsk = () => useContext(AskContext);
export function AskProvider({ children }: { children: ReactNode }) {
  const [ask, set] = useState<(Ask & { end(v: string | null): void }) | null>(null),
    [reason, setReason] = useState(''),
    open = useCallback(
      (a: Ask) =>
        new Promise<string | null>((end) => {
          setReason('');
          set({ ...a, end });
        }),
      [],
    ),
    close = (v: string | null) => {
      ask?.end(v);
      set(null);
    },
    short = !!ask?.reason && reason.trim().length < (ask.reason.min ?? 5);
  return (
    <AskContext.Provider value={open}>
      {children}
      <Modal
        guard={false}
        open={!!ask}
        onClose={() => close(null)}
        title={ask?.title ?? ''}
        footer={
          <>
            <Button onClick={() => close(null)}>Annuler</Button>
            <Button kind={ask?.danger ? 'danger' : 'primaire'} disabled={short} onClick={() => close(reason.trim())}>
              {ask?.action}
            </Button>
          </>
        }
      >
        {ask?.body && <div className="text-sm">{ask.body}</div>}
        {ask?.reason && (
          <Field label={ask.reason.label} optional={ask.reason.min === 0} hint={ask.reason.hint} className="mt-3">
            {(id) => <Textarea id={id} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        )}
      </Modal>
    </AskContext.Provider>
  );
}

/** Ferme un élément flottant au clic dehors ou à la touche Échap. */
export function useFloat(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null),
    shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => {
        if (!box.current?.contains(e.target as Node)) shut.current();
      },
      esc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') shut.current();
      };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', out);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return box;
}
export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  run(): void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
}
export const MenuList = ({ items, close, className }: { items: (MenuItem | null | false | undefined)[]; close(): void; className?: string }) => (
  <div role="menu" className={cx('absolute right-0 z-40 mt-1.5 min-w-56 rounded-md bg-white py-1.5 text-encre shadow-flottant', className)}>
    {items
      .filter((x): x is MenuItem => !!x)
      .map((i) => (
        <button
          key={i.label}
          type="button"
          role="menuitem"
          disabled={i.disabled}
          onClick={() => {
            close();
            i.run();
          }}
          className={cx(
            'flex w-full items-start gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-fond disabled:text-gris-clair',
            i.danger && 'text-critique',
          )}
        >
          {i.icon && <i.icon size={15} strokeWidth={1.9} className={cx('mt-0.5 shrink-0', !i.danger && 'text-gris')} aria-hidden />}
          <span>
            {i.label}
            {i.hint && <span className="block text-xs text-gris">{i.hint}</span>}
          </span>
        </button>
      ))}
  </div>
);
export function Menu({
  label,
  icon: Icon = ChevronDown,
  items,
  small,
  kind = 'secondaire',
  lead,
}: {
  label: ReactNode;
  icon?: LucideIcon;
  items: (MenuItem | null | false | undefined)[];
  small?: boolean;
  kind?: Kind;
  /** Icône placée avant le libellé. */ lead?: LucideIcon;
}) {
  const [open, set] = useState(false),
    box = useFloat(open, () => set(false));
  if (!items.some(Boolean)) return null;
  return (
    <div ref={box} className="relative">
      <Button small={small} kind={kind} icon={lead} aria-haspopup="menu" aria-expanded={open} onClick={() => set(!open)}>
        {label}
        <Icon size={14} className={kind === 'secondaire' ? 'text-gris' : ''} aria-hidden />
      </Button>
      {open && <MenuList items={items} close={() => set(false)} />}
    </div>
  );
}
export const Toasts = ({ list, close }: { list: Toast[]; close(id: number): void }) => (
  <div
    aria-live="polite"
    className="pointer-events-none fixed bottom-5 left-1/2 z-50 flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2"
  >
    {list.map((t) => (
      <div
        key={t.id}
        role={t.tone === 'erreur' ? 'alert' : 'status'}
        className={cx(
          'pointer-events-auto flex animate-[monter_180ms_ease-out] items-start gap-3 rounded-md px-4 py-3 text-sm text-white shadow-flottant',
          t.tone === 'erreur' ? 'bg-critique' : 'bg-barre',
        )}
      >
        {t.tone === 'erreur' ? (
          <CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden />
        ) : (
          <Check size={17} className="mt-0.5 shrink-0 text-succes-vif" aria-hidden />
        )}
        <span className="min-w-0 flex-1 break-words">{t.text}</span>
        {t.action && (
          <button
            type="button"
            className="font-medium underline underline-offset-3"
            onClick={() => {
              t.action!.run();
              close(t.id);
            }}
          >
            {t.action.label}
          </button>
        )}
        <button type="button" aria-label="Fermer" onClick={() => close(t.id)} className="opacity-70 hover:opacity-100">
          <X size={15} />
        </button>
      </div>
    ))}
  </div>
);
