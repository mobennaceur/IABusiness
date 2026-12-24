import { BarChart3, Bell, BookOpen, Briefcase, Building2, Calculator, CheckCheck, FolderKanban, KeyRound, LayoutDashboard, LogOut, Menu as MenuIcon, Network, Plus, Search, Settings2, UsersRound, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { formatDateTime } from '@shared/dates.ts';
import { STAGES, type Stage } from '@shared/domain.ts';
import { api, wipeLocal } from '../lib/api.ts';
import { settingsOnly, useAct, useApi, useDebounced, useSession } from '../lib/hooks.tsx';
import { Button, cx, Field, IconButton, initials, Input, Modal, useAsk } from '../ui/index.tsx';
import { Mark } from './Mark.tsx';

interface Item { to: string; label: string; icon: LucideIcon; show: boolean; count?: number }
function useNav(): Item[] {
  const { me, can } = useSession(), work = !settingsOnly(me);
  return [
    { to: '/', label: 'Vue d’ensemble', icon: LayoutDashboard, show: work },
    { to: '/mes-affaires', label: 'Mes affaires', icon: Briefcase, show: work },
    { to: '/portefeuille', label: 'Portefeuille des offres', icon: FolderKanban, show: can('affaire.voir.toutes') || can('affaire.voir.division') || can('affaire.voir.activite') || can('affaire.creer') },
    { to: '/contributions', label: 'Workflow et contributions', icon: Network, show: work, count: me.counters.tasks },
    { to: '/staffing', label: 'Staffing', icon: UsersRound, show: can('staffing.voir') },
    { to: '/chiffrages', label: 'Chiffrage', icon: Calculator, show: can('chiffrage.voir') },
    { to: '/validations', label: 'Validation', icon: CheckCheck, show: can('chiffrage.valider') || can('deck.valider') || can('chiffrage.modifier') || can('staffing.gerer') || me.counters.approvals > 0, count: me.counters.approvals },
    { to: '/connaissance', label: 'Base de connaissance', icon: BookOpen, show: can('connaissance.voir') },
    { to: '/clients', label: 'Clients', icon: Building2, show: can('client.voir') },
    { to: '/reporting', label: 'Reporting', icon: BarChart3, show: work && (can('pilotage.activite') || can('pilotage.division') || can('pilotage.global') || can('pilotage.personnel')) },
    { to: '/administration', label: 'Administration', icon: Settings2, show: me.permissions.some((p) => p.startsWith('admin.')) || can('modele.gerer') },
  ].filter((i) => i.show);
}
export function Shell({ children }: { children: ReactNode }) {
  const [open, set] = useState(false), nav = useNav(), { me, refs } = useSession(), where = useLocation();
  useEffect(() => { set(false); document.getElementById('contenu')?.scrollTo(0, 0); }, [where.pathname]);
  const list = <nav aria-label="Navigation principale" className="flex-1 overflow-y-auto px-2 py-2">{nav.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => cx('mb-0.5 flex min-h-9 items-center gap-2.5 rounded-sm px-2.5 text-sm transition-colors [font-stretch:92%]', isActive ? 'bg-white/14 font-bold text-white' : 'text-[#c3d3e1] hover:bg-white/8 hover:text-white')}><i.icon size={17} strokeWidth={1.8} aria-hidden className="shrink-0" /><span className="flex-1">{i.label}</span>{!!i.count && <span className="chiffres rounded-full bg-brume px-1.5 text-[11px] leading-4 font-bold text-nuit">{i.count}</span>}</NavLink>)}</nav>;
  const brand = <Link to="/" className="flex items-center gap-2.5 px-4 pt-4 pb-3"><Mark size={26} /><span><span className="etroit block text-lg leading-5 font-bold">Adjugo</span><span className="block text-[11px] leading-4 text-brume">{refs.firm.name}</span></span></Link>;
  return <div className="flex h-dvh overflow-hidden">
    <a href="#contenu" onClick={(e) => { e.preventDefault(); document.getElementById('contenu')?.focus(); }} className="sr-only z-50 bg-white px-3 py-2 focus:not-sr-only focus:absolute">Aller au contenu</a>
    <aside className="sur-nuit hidden w-64 shrink-0 flex-col bg-nuit text-white lg:flex">{brand}{list}<Account me={me} /></aside>
    {open && <div className="fixed inset-0 z-40 lg:hidden"><button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-nuit/50" onClick={() => set(false)} /><aside className="sur-nuit absolute inset-y-0 left-0 flex w-72 flex-col bg-nuit text-white"><div className="flex items-center justify-between pr-2">{brand}<IconButton icon={X} label="Fermer le menu" onClick={() => set(false)} className="text-white hover:bg-white/10 hover:text-white" /></div>{list}<Account me={me} /></aside></div>}
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="barre flex h-13 shrink-0 items-center gap-2 border-b border-filet px-3 lg:px-6"><IconButton icon={MenuIcon} label="Ouvrir le menu" onClick={() => set(true)} className="lg:hidden" /><Finder /><div className="flex-1" />{me.permissions.includes('affaire.creer') && <Button kind="primaire" icon={Plus} to="/affaires/nouvelle"><span className="hidden sm:inline">Nouvelle affaire</span><span className="sm:hidden">Affaire</span></Button>}<Notifications count={me.counters.unread} /></header>
      {/* relative : les éléments réservés aux lecteurs d’écran sont en position absolue ; sans repère ici, ils allongeraient la page entière. */}
      <main id="contenu" tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto outline-none">{children}</main>
    </div>
  </div>;
}
function Account({ me }: { me: ReturnType<typeof useSession>['me'] }) {
  const { leave } = useSession(), ask = useAsk(), [pass, setPass] = useState(false), local = me.host.mode === 'navigateur';
  const out = useAct(() => api.del('/session'), { silent: true, onDone: leave });
  const reset = useAct(() => wipeLocal(), { onDone: () => { leave(); location.reload(); } });
  return <div className="border-t border-white/12 px-3 py-3"><div className="flex items-center gap-2.5"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-marine text-xs font-bold ring-1 ring-brume/50">{initials(me)}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{me.firstName} {me.lastName}</p><p className="truncate text-[11px] text-brume">{me.roles.map((r) => r.name).join(', ')}</p></div><IconButton icon={LogOut} label={local ? 'Changer de compte' : 'Se déconnecter'} small onClick={() => out.mutate()} className="text-brume hover:bg-white/10 hover:text-white" /></div>
    <div className="mt-2 flex gap-3 text-[11px] text-brume">{local && <button type="button" className="underline decoration-brume/40 underline-offset-2 hover:text-white" onClick={async () => { if ((await ask({ title: 'Repartir du jeu de démonstration', action: 'Effacer et recommencer', danger: true, body: 'Toutes les données enregistrées dans ce navigateur seront effacées, y compris vos propres affaires. Le jeu de démonstration sera reconstruit.' })) !== null) reset.mutate(); }}>Réinitialiser la démonstration</button>}{!me.host.demo && <button type="button" className="inline-flex items-center gap-1 underline decoration-brume/40 underline-offset-2 hover:text-white" onClick={() => setPass(true)}><KeyRound size={11} />Mot de passe</button>}</div>
    <PasswordModal open={pass} onClose={() => setPass(false)} />
  </div>;
}
function PasswordModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const [v, set] = useState({ current: '', next: '' }), act = useAct(() => api.put('/moi/mot-de-passe', v), { done: 'Mot de passe modifié. Vos autres sessions sont fermées.', onDone: () => { set({ current: '', next: '' }); onClose(); } });
  return <Modal open={open} onClose={onClose} title="Changer de mot de passe" footer={<><Button onClick={onClose}>Annuler</Button><Button kind="primaire" busy={act.isPending} disabled={!v.current || v.next.length < 12} onClick={() => act.mutate()}>Changer le mot de passe</Button></>}><div className="space-y-3"><Field label="Mot de passe actuel">{(id) => <Input id={id} type="password" autoComplete="current-password" value={v.current} onChange={(e) => set({ ...v, current: e.target.value })} />}</Field><Field label="Nouveau mot de passe" hint="Douze caractères au moins.">{(id) => <Input id={id} type="password" autoComplete="new-password" value={v.next} onChange={(e) => set({ ...v, next: e.target.value })} />}</Field></div></Modal>;
}
/** Recherche d'affaire, accessible au clavier par Ctrl ou Cmd + K. */
function Finder() {
  const [q, set] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), word = useDebounced(q.trim(), 180), box = useRef<HTMLInputElement>(null), go = useNavigate(), { data = [] } = useApi<any[]>(word.length > 1 ? `/affaires?q=${encodeURIComponent(word)}` : null), rows = data.slice(0, 7);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.current?.focus(); } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);
  const pick = (a: any) => { set(''); setOpen(false); box.current?.blur(); go(`/affaires/${a.id}`); };
  return <div className="relative w-full max-w-sm"><Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-gris" aria-hidden /><input ref={box} type="search" role="combobox" aria-expanded={open && word.length > 1} aria-controls="trouver" aria-label="Chercher une affaire, un client ou une référence" placeholder="Affaire, client ou référence" className="champ border-transparent bg-fond pl-8" value={q} onChange={(e) => { set(e.target.value); setOpen(true); setAt(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(rows.length - 1, at + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)); } if (e.key === 'Enter' && rows[at]) pick(rows[at]); if (e.key === 'Escape') { set(''); box.current?.blur(); } }} />
    {open && word.length > 1 && <ul id="trouver" role="listbox" className="absolute z-40 mt-1 w-full min-w-80 rounded-md bg-white py-1 shadow-flottant">{rows.map((a, i) => <li key={a.id} role="option" aria-selected={i === at}><button type="button" onMouseDown={(e) => { e.preventDefault(); pick(a); }} onMouseEnter={() => setAt(i)} className={cx('block w-full px-3 py-2 text-left', i === at && 'bg-givre')}><span className="block truncate text-sm font-semibold">{a.name}</span><span className="block truncate text-xs text-gris">{a.client.name}, {a.reference}, {STAGES[a.stage as Stage].label.toLowerCase()}</span></button></li>)}{!rows.length && <li className="px-3 py-2 text-sm text-gris">Aucune affaire visible ne correspond.</li>}</ul>}
  </div>;
}
function Notifications({ count }: { count: number }) {
  const [open, set] = useState(false), box = useRef<HTMLDivElement>(null), go = useNavigate(), q = useApi<any[]>(open ? '/notifications' : null), read = useAct((ids?: string[]) => api.post('/notifications/lecture', ids ? { ids } : {}), { refresh: ['/notifications'], silent: true });
  useEffect(() => { if (!open) return; const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) set(false); }, esc = (e: KeyboardEvent) => e.key === 'Escape' && set(false); document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc); return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); }; }, [open]);
  return <div ref={box} className="relative"><button type="button" aria-label={count ? `Notifications, ${count} non lues` : 'Notifications'} aria-expanded={open} onClick={() => set(!open)} className="relative inline-flex size-9 items-center justify-center rounded-sm text-gris hover:bg-givre hover:text-nuit"><Bell size={18} />{count > 0 && <span className="chiffres absolute top-0.5 right-0.5 min-w-4 rounded-full bg-critique px-1 text-[10px] leading-4 font-bold text-white">{count > 99 ? '99+' : count}</span>}</button>
    {open && <div className="absolute right-0 z-40 mt-1 w-[min(25rem,calc(100vw-1.5rem))] rounded-md bg-white shadow-flottant"><div className="flex items-center justify-between border-b border-filet px-4 py-2.5"><h2 className="text-base">Notifications</h2>{count > 0 && <Button small kind="discret" onClick={() => read.mutate(undefined)}>Tout marquer comme lu</Button>}</div><ul className="max-h-[60vh] overflow-y-auto">{(q.data ?? []).map((n) => <li key={n.id} className="border-b border-filet/60 last:border-0"><button type="button" onClick={() => { read.mutate([n.id]); set(false); if (n.link) go(n.link); }} className={cx('flex w-full gap-2.5 px-4 py-2.5 text-left hover:bg-fond', !n.readAt && 'bg-givre/50')}><span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-acier')} /><span className="min-w-0"><span className="block text-sm font-semibold">{n.title}</span>{n.body && <span className="block text-xs text-gris">{n.body}</span>}<span className="chiffres mt-0.5 block text-[11px] text-gris-clair">{formatDateTime(n.createdAt)}{n.client ? `, ${n.client}` : ''}</span></span></button></li>)}{q.data && !q.data.length && <li className="px-4 py-5 text-sm text-gris">Rien à signaler.</li>}</ul></div>}
  </div>;
}
