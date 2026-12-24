/** Cadre de l'application, repris de la charte : en-tête blanc à onglets, barre latérale sombre, page bleutée. */
import { CheckCheck, ChevronDown, CircleHelp, KeyRound, LogOut, Menu as MenuIcon, RotateCcw, UserRound, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { diffDays, formatDay, today } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import { PRESENCES, type PresenceStatus } from '@shared/saas.ts';
import { api, wipeLocal } from '../lib/api.ts';
import { useAct, useApi, useLocal, useSession } from '../lib/hooks.tsx';
import { Avatar, Button, Count, cx, IconButton, MenuList, Notice, PRESENCE_TONE, Swatch, useAsk, useFloat } from '../ui/index.tsx';
import { Assistant } from './Assistant.tsx';
import { Finder } from './Finder.tsx';
import { Mark, Wordmark } from './Mark.tsx';
import { Notifications } from './Notifications.tsx';
import { useNav, useTabs, WIDE, type NavEntry } from './nav.ts';
import { origin, remember } from './origin.ts';

export function Shell({ children }: { children: ReactNode }) {
  const [open, set] = useState(false),
    [slim, setSlim] = useLocal('barre-reduite', false),
    tabs = useTabs(),
    { me, can } = useSession(),
    where = useLocation();
  remember(where.pathname, where.search);
  useEffect(() => {
    set(false);
    document.getElementById('contenu')?.scrollTo(0, 0);
  }, [where.pathname]);
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <a
        href="#contenu"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('contenu')?.focus();
        }}
        className="sr-only z-50 bg-white px-3 py-2 focus:not-sr-only focus:absolute"
      >
        Aller au contenu
      </a>
      <header className="barre relative z-30 flex h-14 shrink-0 items-center bg-white shadow-[0_1px_4px_rgb(28_27_43/0.07)]">
        <div
          className={cx(
            'flex h-full shrink-0 items-center pl-4 transition-[width] duration-200',
            slim ? 'lg:w-16 lg:justify-center lg:pl-0' : 'lg:w-[14.5rem]',
          )}
        >
          <Link to="/" aria-label="Adjugo, accueil" className="rounded-sm">
            {slim ? (
              <>
                <span className="lg:hidden">
                  <Wordmark />
                </span>
                <span className="max-lg:hidden">
                  <Mark size={30} />
                </span>
              </>
            ) : (
              <Wordmark />
            )}
          </Link>
        </div>
        <IconButton icon={MenuIcon} label="Ouvrir le menu" onClick={() => set(true)} className="ml-1 lg:hidden" />
        <IconButton
          icon={MenuIcon}
          label={slim ? 'Déployer la barre latérale' : 'Réduire la barre latérale'}
          aria-expanded={!slim}
          onClick={() => setSlim(!slim)}
          className="ml-2 text-encre max-lg:hidden"
        />
        <nav aria-label="Vues" className="ml-4 flex h-full items-stretch gap-1 max-md:hidden">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                cx(
                  'relative flex items-center px-4 text-sm transition-colors after:absolute after:inset-x-4 after:bottom-0 after:h-0.5',
                  isActive ? 'font-medium text-encre after:bg-marque' : 'text-gris after:bg-transparent hover:text-encre',
                )
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 pr-3 sm:gap-2 sm:pr-5">
          <Link to="/aide" className="flex items-center gap-1.5 rounded-sm px-2 py-1.5 text-sm text-gris hover:text-encre max-sm:hidden">
            <CircleHelp size={16} strokeWidth={1.8} aria-hidden />
            Aide
          </Link>
          {(can('chiffrage.valider', 'deck.valider') || me.counters.approvals > 0) && (
            <Link
              to="/validations"
              aria-label={`Validations, ${me.counters.approvals} en attente`}
              title="Validations en attente"
              className="relative inline-flex size-9 items-center justify-center rounded-sm text-encre hover:bg-fond"
            >
              <CheckCheck size={18} strokeWidth={1.8} aria-hidden />
              <span className="absolute -top-0.5 -right-0.5">
                <Count value={me.counters.approvals} tone="succes" />
              </span>
            </Link>
          )}
          <Notifications count={me.counters.unread} />
          <Account />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside
          className={cx(
            'sur-sombre hidden shrink-0 flex-col bg-barre text-white transition-[width] duration-200 lg:flex',
            slim ? 'w-16' : 'w-[14.5rem]',
          )}
        >
          <Side slim={slim} />
        </aside>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-barre/50" onClick={() => set(false)} />
            <aside className="sur-sombre absolute inset-y-0 left-0 flex w-72 max-w-[86vw] flex-col bg-barre text-white">
              <div className="flex items-center justify-between py-2.5 pr-2 pl-4">
                <Wordmark light size={26} />
                <IconButton icon={X} label="Fermer le menu" onClick={() => set(false)} className="text-white hover:bg-white/10 hover:text-white" />
              </div>
              <nav aria-label="Vues" className="grid grid-cols-2 gap-1.5 px-3 pb-3">
                {tabs.map((t) => (
                  <NavLink
                    key={t.to}
                    to={t.to}
                    end={t.end}
                    className={({ isActive }) =>
                      cx('rounded-sm px-3 py-2 text-sm', isActive ? 'bg-barre-actif font-medium' : 'bg-white/5 text-barre-texte')
                    }
                  >
                    {t.label}
                  </NavLink>
                ))}
              </nav>
              <Side />
            </aside>
          </div>
        )}
        {/* relative : les éléments réservés aux lecteurs d’écran sont en position absolue ; sans repère ici, ils allongeraient la page entière. */}
        <main id="contenu" tabIndex={-1} className="relative min-h-0 min-w-0 flex-1 overflow-y-auto outline-none">
          <AccessNotice />
          {children}
        </main>
      </div>
      <Assistant />
    </div>
  );
}

/* ---------- Barre latérale ---------- */
function Side({ slim }: { slim?: boolean }) {
  const { me, can } = useSession(),
    nav = useNav(),
    { pathname } = useLocation(),
    inside = pathname.startsWith('/affaires/') && pathname !== '/affaires/nouvelle',
    entries = nav.flatMap((g) => g.items.map((i) => i.to)),
    came = origin(can(...WIDE)).path,
    from = !inside ? null : entries.includes(came) ? came : entries.includes('/portefeuille') ? '/portefeuille' : '/mes-affaires';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Link to="/profil" title="Mon profil" className={cx('flex items-center gap-3 rounded-sm pt-4 pb-3.5', slim ? 'justify-center' : 'px-4')}>
        <Avatar person={{ ...me, roles: me.roles.map((r) => r.key) }} size={slim ? 'md' : 'lg'} presence ring="#1c1b2b" />
        {!slim && (
          <span className="min-w-0">
            <span className="block truncate text-md font-medium">
              {me.firstName} {me.lastName}
            </span>
            <span
              className="flex items-center gap-1.5 truncate text-xs"
              style={{ color: { disponible: '#4bd08d', occupe: '#ffb057', absent: '#a7aebd' }[me.presence] }}
            >
              {PRESENCES[me.presence]}
              {me.presence === 'absent' && me.awayUntil ? ` jusqu’au ${formatDay(me.awayUntil, 'court')}` : ''}
            </span>
          </span>
        )}
      </Link>
      {!slim && <Finder />}
      <nav aria-label="Navigation principale" className={cx('mt-2 min-h-0 flex-1 overflow-y-auto pb-4', slim ? 'px-2' : 'px-0')}>
        {nav.map((g) => (
          <div key={g.label} className="mt-3 first:mt-1">
            {slim ? (
              <span className="mx-3 my-2 block h-px bg-white/10 first:hidden" aria-hidden />
            ) : (
              <p className="px-4 pb-1 text-xs text-barre-texte/75">{g.label}</p>
            )}
            {g.items.map((i) => (
              <SideLink key={i.to} item={i} slim={slim} from={from} />
            ))}
          </div>
        ))}
        {!slim && <Shortcuts />}
      </nav>
    </div>
  );
}
function SideLink({
  item: i,
  slim,
  from,
}: {
  item: NavEntry;
  slim?: boolean;
  /** Dans une affaire, l'entrée d'où l'on vient. */ from: string | null;
}) {
  const { pathname } = useLocation(),
    on = pathname === i.to || (i.to !== '/affaires/nouvelle' && pathname.startsWith(`${i.to}/`)) || i.to === from;
  return (
    <Link
      to={i.to}
      aria-current={on ? 'page' : undefined}
      title={slim ? `${i.label}${i.count ? `, ${i.count}` : ''}` : undefined}
      className={cx(
        'relative flex min-h-9 items-center gap-3 text-sm transition-colors',
        slim ? 'mb-0.5 justify-center rounded-sm' : 'px-4',
        on ? 'bg-barre-actif font-medium text-white' : 'text-barre-texte hover:bg-white/6 hover:text-white',
      )}
    >
      <i.icon size={17} strokeWidth={1.8} aria-hidden className={cx('shrink-0', on && 'text-[#6ea4ff]')} />
      {slim ? (
        <>
          {!!i.count && <span className="absolute top-1.5 right-2 size-2 rounded-full bg-bleu" />}
          <span className="sr-only">{i.label}</span>
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">{i.label}</span>
          {!!i.count && <Count value={i.count} tone={i.tone ?? 'bleu'} />}
          {i.badge && <span className="rounded-xs bg-marque-fonce px-1.5 py-0.5 text-2xs leading-none font-medium text-white">{i.badge}</span>}
        </>
      )}
    </Link>
  );
}
/** Bas de la barre, comme les catégories de la référence : les activités pour qui les pilote, sinon les affaires suivies. */
function Shortcuts() {
  const { can, refs, me } = useSession(),
    lead = can('pilotage.activite', 'pilotage.division', 'pilotage.global'),
    scope = can('pilotage.global')
      ? refs.activities
      : refs.activities.filter((a) => me.leads.includes(a.id) || (can('pilotage.division') && !!a.divisionId && me.divisions.includes(a.divisionId))),
    mine = useApi<any[]>(!lead ? '/affaires?portee=miennes&etat=en_cours' : null, { staleTime: 60_000 });
  const rows = lead
    ? scope.slice(0, 9).map((a) => ({ key: a.id, to: `/?vue=equipe&activite=${a.id}`, label: a.name, color: a.color }))
    : (mine.data ?? []).slice(0, 5).map((a) => ({
        key: a.id,
        to: `/affaires/${a.id}`,
        label: a.name,
        color: { risque: 3, vigilance: 4, maitrisee: 5 }[a.health?.level as 'risque'] ?? 9,
      }));
  if (!rows.length) return null;
  return (
    <div className="mt-5">
      <p className="px-4 pb-1 text-xs text-barre-texte/75">{lead ? 'Activités' : 'Affaires suivies'}</p>
      {rows.map((r) => (
        <Link key={r.key} to={r.to} className="flex min-h-8 items-center gap-3 px-4 text-sm text-barre-texte hover:bg-white/6 hover:text-white">
          <span className="flex w-[17px] shrink-0 justify-center">
            <Swatch color={r.color} />
          </span>
          <span className="truncate">{r.label}</span>
        </Link>
      ))}
    </div>
  );
}

/* ---------- Compte ---------- */
function Account() {
  const { me, leave } = useSession(),
    ask = useAsk(),
    go = useNavigate(),
    [open, set] = useState(false),
    box = useFloat(open, () => set(false)),
    local = me.host.mode === 'navigateur';
  const out = useAct(() => api.del('/session'), { silent: true, onDone: leave }),
    reset = useAct(() => wipeLocal(), {
      onDone: () => {
        leave();
        location.reload();
      },
    }),
    here = useAct((presence: PresenceStatus) => api.patch('/moi', { presence, awayFrom: null, awayUntil: null }), {
      refresh: ['/moi', '/referentiels'],
      silent: true,
    });
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => set(!open)}
        className="flex items-center gap-2 rounded-sm py-1 pr-1 pl-1.5 text-sm hover:bg-fond"
      >
        <Avatar person={{ ...me, roles: me.roles.map((r) => r.key) }} size="sm" />
        <span className="max-w-40 truncate max-md:hidden">
          {me.firstName} {me.lastName}
        </span>
        <ChevronDown size={14} className="text-gris" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1.5 w-72 rounded-md bg-white shadow-flottant">
          <div className="flex items-center gap-3 px-4 pt-4 pb-3">
            <Avatar person={{ ...me, roles: me.roles.map((r) => r.key) }} size="lg" role />
            <div className="min-w-0">
              <p className="truncate font-medium">
                {me.firstName} {me.lastName}
              </p>
              <p className="truncate text-xs text-gris">{me.roles.map((r) => r.name).join(', ')}</p>
              <p className="truncate text-xs text-gris">{me.tenant.name}</p>
            </div>
          </div>
          <div role="radiogroup" aria-label="Ma présence" className="flex gap-1.5 px-4 pb-3">
            {(Object.keys(PRESENCES) as PresenceStatus[]).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={me.presence === p}
                onClick={() => here.mutate(p)}
                className={cx(
                  'inline-flex flex-1 items-center justify-center gap-1.5 rounded-sm px-1.5 py-1.5 text-xs',
                  me.presence === p ? 'bg-voile font-medium' : 'text-gris hover:bg-fond',
                )}
              >
                <span aria-hidden className="size-2 rounded-full" style={{ background: PRESENCE_TONE[p] }} />
                {PRESENCES[p]}
              </button>
            ))}
          </div>
          <MenuList
            close={() => set(false)}
            className="static mt-0 rounded-t-none border-t border-filet shadow-none"
            items={[
              { label: 'Mon profil', icon: UserRound, run: () => go('/profil') },
              !me.host.demo && { label: 'Mot de passe et sessions', icon: KeyRound, run: () => go('/profil/securite') },
              { label: 'Aide', icon: CircleHelp, run: () => go('/aide') },
              local && {
                label: 'Réinitialiser la démonstration',
                icon: RotateCcw,
                run: async () => {
                  if (
                    (await ask({
                      title: 'Repartir du jeu de démonstration',
                      action: 'Effacer et recommencer',
                      danger: true,
                      body: 'Toutes les données enregistrées dans ce navigateur seront effacées, y compris vos propres affaires. Le jeu de démonstration sera reconstruit.',
                    })) !== null
                  )
                    reset.mutate();
                },
              },
              { label: me.host.demo ? 'Changer de profil' : 'Se déconnecter', icon: LogOut, run: () => out.mutate() },
            ]}
          />
        </div>
      )}
    </div>
  );
}
/** État de l'abonnement, dit à ceux qui peuvent agir et à tous quand l'accès est réduit. */
function AccessNotice() {
  const { me, can } = useSession(),
    t = me.tenant,
    left = t.status === 'essai' && t.trialEndsOn ? diffDays(today(), t.trialEndsOn) : null,
    action = can('admin.abonnement') && (
      <Button small to="/abonnement">
        Voir l’abonnement
      </Button>
    );
  if (t.status === 'suspendue')
    return (
      <div className="px-4 pt-4 sm:px-6">
        <Notice tone="attention" title="Accès en lecture seule" actions={action}>
          L’abonnement de {t.name} est suspendu. Les données restent consultables et exportables.
        </Notice>
      </div>
    );
  if (t.status === 'resiliee')
    return (
      <div className="px-4 pt-4 sm:px-6">
        <Notice tone="critique" title="Abonnement terminé" actions={action}>
          Téléchargez vos données avant leur suppression.
        </Notice>
      </div>
    );
  return left !== null && left <= 10 && can('admin.abonnement') ? (
    <div className="px-4 pt-4 sm:px-6">
      <Notice
        title={left >= 0 ? `Période d’essai : ${plural(left, 'jour restant', 'jours restants')}` : 'La période d’essai est terminée'}
        actions={action}
      >
        Commandez l’abonnement pour garder l’accès en écriture.
      </Notice>
    </div>
  ) : null;
}
