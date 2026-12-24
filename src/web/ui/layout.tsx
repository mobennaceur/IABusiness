/** Structure des pages : titre sur la page bleutée, contenu dans des cartes blanches. Une carte ne se pose jamais dans une autre. */
import { AlertTriangle, Check, CircleAlert, Info, type LucideIcon } from 'lucide-react';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Button, Count, cx } from './base.tsx';

const Surface = createContext<'page' | 'carte'>('page');
/** Déclare une surface blanche : fenêtres et panneaux s'en servent pour que leurs sections restent sans carte. */
export const OnCard = ({ children }: { children: ReactNode }) => <Surface.Provider value="carte">{children}</Surface.Provider>;
export const useOnCard = () => useContext(Surface) === 'carte';

export function PageHeader({
  title,
  intro,
  actions,
  children,
  back,
}: {
  title: ReactNode;
  intro?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="px-4 pt-5 pb-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          {back && <div className="mb-1 text-xs text-gris">{back}</div>}
          <h1>{title}</h1>
          {intro && <p className="mt-0.5 max-w-[82ch] text-sm text-pretty text-gris">{intro}</p>}
        </div>
        {actions && <div className="sans-impression flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
export const Body = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cx('px-4 pb-20 sm:px-6', className ?? 'space-y-5')}>{children}</div>
);

interface CardProps {
  title?: ReactNode;
  count?: number;
  actions?: ReactNode;
  intro?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** Contenu bord à bord, pour une liste ou un schéma. */ flush?: boolean;
  as?: 'section' | 'div';
  id?: string;
}
/** Carte de la charte. Déjà sur une carte, elle devient une simple section. */
export function Card({ title, count, actions, intro, children, className, flush, as: As = 'section', id }: CardProps) {
  const nested = useOnCard(),
    head = (title || actions) && (
      <div
        className={cx(
          'flex min-h-[1.875rem] flex-wrap items-center justify-between gap-x-3 gap-y-2',
          flush && !nested && 'px-5 pt-4',
          children ? 'mb-3' : '',
        )}
      >
        {title ? (
          <h2 className="flex min-w-0 items-center gap-2">
            {title}
            {count !== undefined && <span className="chiffres text-sm font-normal text-gris">{count}</span>}
          </h2>
        ) : (
          <span />
        )}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    );
  return (
    <As id={id} className={cx('min-w-0', !nested && 'carte', !nested && !flush && 'px-5 pt-4 pb-5', className)}>
      <OnCard>
        {head}
        {intro && <p className={cx('-mt-1.5 mb-3 max-w-[82ch] text-sm text-pretty text-gris', flush && !nested && 'px-5')}>{intro}</p>}
        {children}
      </OnCard>
    </As>
  );
}
export const Section = Card;
/** Contenu nu posé sur la page : il reçoit une carte s'il n'en a pas déjà une. */
const Plate = ({ children, className }: { children: ReactNode; className?: string }) =>
  useOnCard() ? (
    <div className={className}>{children}</div>
  ) : (
    <div className={cx('carte px-5 py-4', className)}>
      <OnCard>{children}</OnCard>
    </div>
  );

/**
 * Tableau large. Sur téléphone, chaque ligne devient un bloc : la cellule qui porte le lien passe en titre, les autres reprennent
 * l'intitulé de leur colonne. « matrice » garde le défilement horizontal, pour les tableaux qui se lisent en croisant deux axes.
 */
export function Scroll({ children, className, matrice }: { children: ReactNode; className?: string; matrice?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const t = matrice ? null : box.current?.querySelector('table');
    if (!t) return;
    const heads = [...(t.tHead?.rows[0]?.cells ?? [])].flatMap((c) =>
      Array.from({ length: c.colSpan }, () =>
        c.dataset.nom
          ? c.dataset.nom
          : c.querySelector('.sr-only') || c.textContent === 'N°'
            ? ''
            : ([...c.childNodes].find((n) => n.nodeType === 3)?.textContent ?? c.textContent ?? '').trim(),
      ),
    );
    t.setAttribute('role', 'table');
    for (const r of t.querySelectorAll<HTMLTableRowElement>(':scope > tbody > tr, :scope > tfoot > tr')) {
      const cells = [...r.cells],
        lead =
          cells.find((c) => c.hasAttribute('data-titre')) ??
          cells.find((c) => c.querySelector('a, button, h3') && !c.querySelector('select')) ??
          cells.find((c) => (c.textContent ?? '').trim());
      let k = 0;
      r.setAttribute('role', 'row');
      for (const c of cells) {
        c.dataset.l = c === lead ? '' : (heads[k] ?? '');
        c.toggleAttribute('data-titre', c === lead);
        c.setAttribute('role', 'cell');
        k += c.colSpan;
      }
    }
  });
  return (
    <Plate>
      <div ref={box} className={cx('defile overflow-x-auto', !matrice && 'empile', className)}>
        {children}
      </div>
    </Plate>
  );
}
export interface TabItem {
  to: string;
  label: string;
  count?: number | null;
  alert?: boolean;
  end?: boolean;
  icon?: LucideIcon;
  badge?: string;
}
/** Onglets de la charte : texte simple, trait framboise sous l'onglet ouvert. */
export function TabsNav({ items, label, className }: { items: TabItem[]; label: string; className?: string }) {
  const bar = useRef<HTMLElement>(null),
    { pathname } = useLocation();
  // L'onglet ouvert reste visible dans sa barre. La page, elle, ne bouge pas.
  useEffect(() => {
    const box = bar.current,
      on = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !on) return;
    const left = on.offsetLeft - box.offsetLeft,
      right = left + on.offsetWidth;
    if (left < box.scrollLeft) box.scrollLeft = left - 12;
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth + 12;
  }, [pathname]);
  return (
    <nav ref={bar} aria-label={label} className={cx('flex gap-1 overflow-x-auto [scrollbar-width:none]', className)}>
      {items.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            cx(
              'relative inline-flex min-h-10 items-center gap-2 px-3 text-sm whitespace-nowrap transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:transition-colors',
              isActive ? 'font-medium text-encre after:bg-marque' : 'text-gris after:bg-transparent hover:text-encre',
            )
          }
        >
          {t.icon && <t.icon size={15} strokeWidth={1.9} aria-hidden />}
          {t.label}
          {!!t.count && <Count value={t.count} tone={t.alert ? 'marque' : 'gris'} />}
          {t.badge && <span className="rounded-xs bg-marque-fonce px-1.5 py-px text-2xs font-medium text-white">{t.badge}</span>}
        </NavLink>
      ))}
    </nav>
  );
}
export function Empty({ title, children, action, icon: Icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: LucideIcon }) {
  return (
    <Plate>
      <div className="flex flex-col items-start gap-2 py-2 text-sm">
        {Icon && (
          <span className="mb-1 flex size-9 items-center justify-center rounded-full bg-voile text-accent">
            <Icon size={18} strokeWidth={1.9} aria-hidden />
          </span>
        )}
        <p className="text-md font-bold">{title}</p>
        {children && <div className="max-w-[68ch] text-gris">{children}</div>}
        {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
      </div>
    </Plate>
  );
}
export function Notice({
  tone = 'info',
  title,
  children,
  actions,
  className,
}: {
  tone?: 'info' | 'attention' | 'critique' | 'succes';
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const Icon = { info: Info, attention: AlertTriangle, critique: CircleAlert, succes: Check }[tone],
    plain = !useOnCard();
  return (
    <div
      role={tone === 'critique' ? 'alert' : undefined}
      className={cx(
        'flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md px-4 py-3 text-sm',
        tone === 'info'
          ? plain
            ? 'bg-white shadow-carte'
            : 'bg-voile'
          : { attention: 'bg-attention-fond', critique: 'bg-critique-fond', succes: 'bg-succes-fond' }[tone],
        className,
      )}
    >
      <Icon
        size={17}
        strokeWidth={1.9}
        className={cx('mt-0.5 shrink-0', { info: 'text-bleu', attention: 'text-attention', critique: 'text-critique', succes: 'text-succes' }[tone])}
        aria-hidden
      />
      <div className="min-w-0 flex-1 basis-60">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="text-pretty text-encre/85">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
export const Skeleton = ({ lines = 5 }: { lines?: number }) => (
  <Plate>
    <div role="status" aria-label="Chargement" className="space-y-3 py-1">
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          className="h-4 animate-[pulser_1.4s_ease-in-out_infinite] rounded-sm bg-voile"
          style={{ width: `${92 - ((i * 17) % 40)}%`, animationDelay: `${i * 80}ms` }}
        />
      ))}
    </div>
  </Plate>
);
/** Attente et échec d'une lecture. « page » : le contenu attendu est une page entière, avec ses marges. */
export function Loader({
  query,
  children,
  lines,
  page,
}: {
  query: { data?: any; error: any; isPending: boolean; refetch?: () => void };
  children(data: any): ReactNode;
  lines?: number;
  page?: boolean;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  const out = query.error ? (
    <Notice
      tone="critique"
      title={query.error.status === 404 ? 'Introuvable, ou hors de votre périmètre' : 'Ces informations n’ont pas pu être chargées'}
      actions={
        query.error.status !== 404 &&
        query.refetch && (
          <Button small onClick={() => query.refetch!()}>
            Réessayer
          </Button>
        )
      }
    >
      {query.error.message}
    </Notice>
  ) : (
    <Skeleton lines={lines} />
  );
  return page ? <Body className="pt-6">{out}</Body> : out;
}
export const Fact = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
  <div className={cx('min-w-0', className)}>
    <dt className="text-xs text-gris">{label}</dt>
    <dd className="mt-0.5 text-sm font-medium">{children ?? <span className="font-normal text-gris-clair">Non renseigné</span>}</dd>
  </div>
);
/** Ligne intitulé, valeur : la liste de droite de la référence. */
export const Row = ({ label, children, onPick, strong }: { label: ReactNode; children: ReactNode; onPick?(): void; strong?: boolean }) => {
  const inner = (
    <>
      <span className={cx('min-w-0', strong ? 'font-medium' : '')}>{label}</span>
      <span className="chiffres shrink-0 text-right text-gris">{children}</span>
    </>
  );
  return onPick ? (
    <button
      type="button"
      onClick={onPick}
      className="-mx-2 flex w-[calc(100%+1rem)] items-baseline justify-between gap-4 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-fond hover:text-accent"
    >
      {inner}
    </button>
  ) : (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">{inner}</div>
  );
};
