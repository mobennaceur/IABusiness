/** Console de l'exploitant du service : entrée séparée, cadre propre, sept rubriques. */
import {
  Building2,
  ChevronDown,
  ClipboardList,
  FileText,
  Gauge,
  KeyRound,
  LogOut,
  Menu as MenuIcon,
  MonitorCheck,
  ServerCog,
  Settings2,
  ShieldCheck,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { PlatformPermission } from '@shared/saas.ts';
import { platform } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { EntryCard, PublicFrame, type PublicState } from '../entry/Entry.tsx';
import { Avatar, Body, Button, cx, Field, IconButton, Input, MenuList, Notice, Skeleton, Tag, useFloat } from '../ui/index.tsx';
import { Wordmark } from '../shell/Mark.tsx';
import { Account } from './Account.tsx';
import { Firm, Firms } from './Firms.tsx';
import { Invoices } from './Invoices.tsx';
import { desk, OperatorContext, useDesk, useOperator, type Operator } from './lib.tsx';
import { Overview } from './Overview.tsx';
import { Settings } from './Settings.tsx';
import { Journal, Team } from './Team.tsx';
import { Watch } from './Watch.tsx';

export function Platform({ state }: { state: PublicState }) {
  const me = useDesk<Operator>('/plateforme/moi', { retry: false }),
    q = useQueryClient(),
    go = useNavigate(),
    local = state.mode === 'navigateur';
  const leave = useCallback(() => {
    platform.setToken(null);
    q.removeQueries({ predicate: (x) => String(x.queryKey[0]).startsWith('console ') });
    void me.refetch();
  }, [me, q]);
  useEffect(() => platform.whenExpired(() => void me.refetch()), [me]);
  if (me.isPending)
    return (
      <Body className="pt-6">
        <Skeleton lines={6} />
      </Body>
    );
  if (me.error || !me.data) return <Entry state={state} onDone={() => void me.refetch()} onBack={() => go('/')} />;
  if (me.data.mustChangePassword)
    return (
      <PublicFrame narrow>
        <EntryCard title={`Bienvenue, ${me.data.firstName}`} intro="Choisissez votre mot de passe avant d’entrer dans la console.">
          <NewPassword onDone={() => void me.refetch()} />
        </EntryCard>
      </PublicFrame>
    );
  return (
    <OperatorContext.Provider value={{ me: me.data, local, leave }}>
      <Frame>
        <Routes>
          <Route path="plateforme" element={<Overview />} />
          <Route path="plateforme/organisations" element={<Firms />} />
          <Route path="plateforme/organisations/:id" element={<Firm />} />
          <Route path="plateforme/factures" element={<Invoices />} />
          <Route path="plateforme/supervision/*" element={<Watch />} />
          <Route path="plateforme/reglages" element={<Settings />} />
          <Route path="plateforme/equipe" element={<Team />} />
          <Route path="plateforme/journal" element={<Journal />} />
          <Route path="plateforme/compte" element={<Account />} />
          <Route path="*" element={<Navigate to="/plateforme" replace />} />
        </Routes>
      </Frame>
    </OperatorContext.Provider>
  );
}
function Entry({ state, onDone, onBack }: { state: PublicState; onDone(): void; onBack(): void }) {
  const [v, set] = useState({ email: '', password: '', code: '' }),
    [second, setSecond] = useState(false),
    open = state.showcase && state.mode === 'navigateur';
  const enter = useAct(() => desk.post<any>('/plateforme/session', { email: v.email, password: v.password, ...(v.code ? { code: v.code } : {}) }), {
      silent: true,
      onDone: (r) => {
        if (r?.secondFactor) {
          setSecond(true);
          return;
        }
        if (r?.token) platform.setToken(r.token);
        onDone();
      },
    }),
    demo = useAct(() => desk.post<any>('/plateforme/session/demonstration'), {
      onDone: (r) => {
        platform.setToken(r.token);
        onDone();
      },
    });
  return (
    <PublicFrame state={state} narrow>
      <EntryCard title="Console d’exploitation" intro="Réservée à l’éditeur du service. Les comptes des entreprises clientes n’y donnent pas accès.">
        {open && (
          <div className="mb-5">
            <Button kind="primaire" icon={ServerCog} className="w-full" busy={demo.isPending} onClick={() => demo.mutate()}>
              Entrer dans la console de démonstration
            </Button>
            <p className="mt-2 text-xs text-gris">Entreprises, licences et factures fictives, calculées par le vrai moteur.</p>
          </div>
        )}
        {!open && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              enter.mutate();
            }}
          >
            {second ? (
              <Field label="Code de vérification">
                {(id) => (
                  <Input
                    id={id}
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={v.code}
                    onChange={(e) => set({ ...v, code: e.target.value })}
                  />
                )}
              </Field>
            ) : (
              <>
                <Field label="Adresse électronique">
                  {(id) => (
                    <Input
                      id={id}
                      type="email"
                      required
                      autoComplete="username"
                      value={v.email}
                      onChange={(e) => set({ ...v, email: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Mot de passe">
                  {(id) => (
                    <Input
                      id={id}
                      type="password"
                      required
                      autoComplete="current-password"
                      value={v.password}
                      onChange={(e) => set({ ...v, password: e.target.value })}
                    />
                  )}
                </Field>
              </>
            )}
            {enter.error && <Notice tone="critique">{enter.error.message}</Notice>}
            <Button type="submit" kind="primaire" className="w-full" busy={enter.isPending}>
              {second ? 'Vérifier le code' : 'Entrer'}
            </Button>
          </form>
        )}
        <button type="button" className="lien mt-4 text-sm" onClick={onBack}>
          Revenir à l’application
        </button>
      </EntryCard>
    </PublicFrame>
  );
}
export function NewPassword({ onDone }: { onDone(): void }) {
  const [v, set] = useState({ current: '', next: '', again: '' }),
    act = useAct(() => desk.post('/plateforme/moi/mot-de-passe', { current: v.current, next: v.next }), {
      done: 'Mot de passe changé, autres sessions fermées',
      silent: true,
      onDone: () => {
        set({ current: '', next: '', again: '' });
        onDone();
      },
    }),
    field = (k: keyof typeof v, label: string, auto: string, hint?: string) => (
      <Field label={label} hint={hint}>
        {(id) => <Input id={id} type="password" required autoComplete={auto} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />}
      </Field>
    );
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        act.mutate();
      }}
    >
      {field('current', 'Mot de passe actuel', 'current-password')}
      {field('next', 'Nouveau mot de passe', 'new-password', 'Douze caractères au minimum.')}
      {field('again', 'Confirmation', 'new-password')}
      {act.error && <Notice tone="critique">{act.error.message}</Notice>}
      <Button type="submit" kind="primaire" icon={KeyRound} busy={act.isPending} disabled={v.next.length < 12 || v.next !== v.again}>
        Changer le mot de passe
      </Button>
    </form>
  );
}

/* ---------- Cadre ---------- */
const NAV: { to: string; label: string; icon: LucideIcon; need: PlatformPermission[]; end?: boolean }[] = [
  { to: '/plateforme', label: 'Vue d’ensemble', icon: Gauge, need: ['organisations.voir'], end: true },
  { to: '/plateforme/organisations', label: 'Entreprises clientes', icon: Building2, need: ['organisations.voir'] },
  { to: '/plateforme/factures', label: 'Factures', icon: FileText, need: ['facturation.voir'] },
  { to: '/plateforme/supervision', label: 'Supervision', icon: MonitorCheck, need: ['supervision.voir'] },
  { to: '/plateforme/reglages', label: 'Réglages', icon: Settings2, need: ['reglages.gerer', 'facturation.voir'] },
  { to: '/plateforme/equipe', label: 'Équipe', icon: UsersRound, need: ['equipe.gerer'] },
  { to: '/plateforme/journal', label: 'Journal', icon: ClipboardList, need: ['journal.voir'] },
];
function Frame({ children }: { children: React.ReactNode }) {
  const [open, set] = useState(false),
    { pathname } = useLocation(),
    { can } = useOperator(),
    nav = NAV.filter((n) => can(...n.need)),
    links = (
      <nav aria-label="Rubriques" className="mt-3">
        {nav.map((n) => {
          const on = n.end ? pathname === n.to : pathname.startsWith(n.to);
          return (
            <Link
              key={n.to}
              to={n.to}
              aria-current={on ? 'page' : undefined}
              className={cx(
                'flex min-h-10 items-center gap-3 px-4 text-sm',
                on ? 'bg-barre-actif font-medium text-white' : 'text-barre-texte hover:bg-white/6 hover:text-white',
              )}
            >
              <n.icon size={17} strokeWidth={1.8} aria-hidden className={cx('shrink-0', on && 'text-[#6ea4ff]')} />
              {n.label}
            </Link>
          );
        })}
      </nav>
    );
  useEffect(() => {
    set(false);
    document.getElementById('contenu')?.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="barre relative z-30 flex h-14 shrink-0 items-center bg-white shadow-[0_1px_4px_rgb(28_27_43/0.07)]">
        <Link to="/plateforme" aria-label="Adjugo, console d’exploitation" className="flex h-full items-center pl-4 lg:w-[14.5rem]">
          <Wordmark />
        </Link>
        <IconButton icon={MenuIcon} label="Ouvrir le menu" onClick={() => set(true)} className="lg:hidden" />
        <Tag tone="sombre" className="ml-3 max-sm:hidden">
          Exploitation
        </Tag>
        <div className="ml-auto flex items-center gap-3 pr-3 sm:pr-5">
          <OperatorMenu />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="sur-sombre hidden w-[14.5rem] shrink-0 bg-barre text-white lg:block">{links}</aside>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-barre/50" onClick={() => set(false)} />
            <aside className="sur-sombre absolute inset-y-0 left-0 w-72 max-w-[86vw] bg-barre text-white">
              <div className="flex items-center justify-between py-2.5 pr-2 pl-4">
                <Wordmark light size={26} />
                <IconButton icon={X} label="Fermer le menu" onClick={() => set(false)} className="text-white hover:bg-white/10 hover:text-white" />
              </div>
              {links}
            </aside>
          </div>
        )}
        <main id="contenu" tabIndex={-1} className="relative min-h-0 min-w-0 flex-1 overflow-y-auto outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}
function OperatorMenu() {
  const { me, local, leave } = useOperator(),
    go = useNavigate(),
    [open, set] = useState(false),
    box = useFloat(open, () => set(false)),
    out = useAct(() => desk.del('/plateforme/session'), { silent: true, onDone: leave });
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => set(!open)}
        className="flex items-center gap-2 rounded-sm px-1.5 py-1 text-sm hover:bg-fond"
      >
        <Avatar person={{ firstName: me.firstName, lastName: me.lastName }} size="sm" />
        <span className="max-md:hidden">
          {me.firstName} {me.lastName}
        </span>
        <ChevronDown size={14} className="text-gris" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1.5 w-64 rounded-md bg-white shadow-flottant">
          <p className="px-4 pt-3.5 pb-2.5 text-sm">
            <span className="font-medium">
              {me.firstName} {me.lastName}
            </span>
            <span className="block text-xs text-gris">{me.roleName}</span>
          </p>
          <MenuList
            close={() => set(false)}
            className="static mt-0 rounded-t-none border-t border-filet shadow-none"
            items={[
              !local && { label: 'Sécurité du compte', icon: ShieldCheck, run: () => go('/plateforme/compte') },
              { label: local ? 'Revenir à l’application' : 'Aller à l’application', icon: Building2, run: () => go('/') },
              { label: 'Se déconnecter', icon: LogOut, run: () => out.mutate() },
            ]}
          />
        </div>
      )}
    </div>
  );
}
