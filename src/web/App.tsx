import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { api, setToken, whenExpired } from './lib/api.ts';
import { SessionProvider, settingsOnly, useApi, useSession } from './lib/hooks.tsx';
import { FirstPassword, Login } from './pages/Login.tsx';
import { Guard } from './shell/Guard.tsx';
import { Shell } from './shell/Shell.tsx';
import { Body, Notice, Skeleton } from './ui/index.tsx';

const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const Overview = page(() => import('./pages/Overview.tsx'), 'Overview'), Mine = page(() => import('./pages/Portfolio.tsx'), 'Mine'), Portfolio = page(() => import('./pages/Portfolio.tsx'), 'Portfolio'), NewAffair = page(() => import('./pages/NewAffair.tsx'), 'NewAffair'), Affair = page(() => import('./affair/Affair.tsx'), 'Affair'), Contributions = page(() => import('./pages/Contributions.tsx'), 'Contributions'), Staffing = page(() => import('./pages/Staffing.tsx'), 'Staffing'), Estimates = page(() => import('./pages/Estimates.tsx'), 'Estimates'), Approvals = page(() => import('./pages/Approvals.tsx'), 'Approvals'), Knowledge = page(() => import('./pages/Knowledge.tsx'), 'Knowledge'), Clients = page(() => import('./pages/Clients.tsx'), 'Clients'), Reporting = page(() => import('./pages/Reporting.tsx'), 'Reporting'), Admin = page(() => import('./admin/Admin.tsx'), 'Admin');

export function App() {
  const state = useApi<any>('/etat', { staleTime: Infinity }), me = useApi<any>('/moi', { retry: false }), q = useQueryClient(), go = useNavigate(), { pathname } = useLocation(), last = useRef<string | null>(null), [out, setOut] = useState(false);
  if (me.data?.id) last.current = me.data.id;
  // À la sortie, l'état public est relu : la liste des comptes a pu changer, notamment après une réinitialisation depuis un autre onglet.
  const quit = useCallback(() => { setOut(true); void q.invalidateQueries({ queryKey: ['/etat'] }); }, [q]), leave = useCallback(() => { setToken(null); quit(); go('/', { replace: true }); q.removeQueries({ predicate: (x) => x.queryKey[0] !== '/etat' }); }, [q, quit, go]);
  useEffect(() => whenExpired(quit), [quit]);
  useEffect(() => { document.title = 'Adjugo'; }, []);
  if (state.error && !state.data) return <Body><Notice tone="critique" title="L’application ne répond pas">{state.error.message}</Notice></Body>;
  if (!state.data || (me.isPending && !out)) return <Body><Skeleton lines={6} /></Body>;
  // Après une session expirée, la même personne retrouve sa page ; une autre repart de son accueil.
  const enter = async () => { const before = last.current; q.removeQueries({ predicate: (x) => x.queryKey[0] !== '/etat' }); const now = (await me.refetch()).data?.id; if (before && now !== before) go('/', { replace: true }); setOut(false); };
  if (out || me.error) return <Login state={state.data} onDone={() => void enter()} />;
  if (me.data?.mustChangePassword) return <FirstPassword name={me.data.firstName} onDone={() => void me.refetch()} onLeave={() => { void api.del('/session').catch(() => {}); leave(); }} />;
  return <SessionProvider leave={leave} fallback={<Body><Skeleton lines={8} /></Body>}><Shell><Guard at={pathname}><Suspense fallback={<Body><Skeleton lines={8} /></Body>}><Pages /></Suspense></Guard></Shell></SessionProvider>;
}
function Pages() {
  const { me } = useSession();
  return <Routes>
    <Route index element={settingsOnly(me) ? <Navigate to="/administration" replace /> : <Overview />} />
    <Route path="mes-affaires" element={<Mine />} />
    <Route path="portefeuille" element={<Portfolio />} />
    <Route path="affaires/nouvelle" element={<NewAffair />} />
    <Route path="affaires/:id/*" element={<Affair key={me.id} />} />
    <Route path="contributions" element={<Contributions />} />
    <Route path="staffing/*" element={<Staffing />} />
    <Route path="chiffrages" element={<Estimates />} />
    <Route path="validations" element={<Approvals />} />
    <Route path="connaissance" element={<Knowledge />} />
    <Route path="clients/*" element={<Clients />} />
    <Route path="reporting" element={<Reporting />} />
    <Route path="administration/*" element={<Admin />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}
