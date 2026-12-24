import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { TourProvider } from './demo/Tour.tsx';
import { Entry } from './entry/Entry.tsx';
import { Enrol } from './entry/SecondFactor.tsx';
import { FirstPassword } from './entry/SignIn.tsx';
import { api, setToken, whenExpired, whenGated } from './lib/api.ts';
import { SessionProvider, settingsOnly, useApi, useSession } from './lib/hooks.tsx';
import { Guard } from './shell/Guard.tsx';
import { forgetOrigin } from './shell/origin.ts';
import { Shell } from './shell/Shell.tsx';
import { Body, Notice, Skeleton } from './ui/index.tsx';

const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const Board = page(() => import('./boards/Board.tsx'), 'Board'),
  Calendar = page(() => import('./pages/Calendar.tsx'), 'Calendar'),
  Reporting = page(() => import('./pages/Reporting.tsx'), 'Reporting'),
  People = page(() => import('./pages/People.tsx'), 'People');
const Intake = page(() => import('./pages/Intake.tsx'), 'Intake'),
  Mine = page(() => import('./pages/Portfolio.tsx'), 'Mine'),
  Portfolio = page(() => import('./pages/Portfolio.tsx'), 'Portfolio'),
  NewAffair = page(() => import('./pages/NewAffair.tsx'), 'NewAffair'),
  Affair = page(() => import('./affair/Affair.tsx'), 'Affair'),
  Contributions = page(() => import('./pages/Contributions.tsx'), 'Contributions'),
  Approvals = page(() => import('./pages/Approvals.tsx'), 'Approvals'),
  Estimates = page(() => import('./pages/Estimates.tsx'), 'Estimates');
const Agents = page(() => import('./agents/Agents.tsx'), 'Agents'),
  Offers = page(() => import('./offers/Offers.tsx'), 'Offers'),
  Knowledge = page(() => import('./pages/Knowledge.tsx'), 'Knowledge'),
  Skills = page(() => import('./pages/Skills.tsx'), 'Skills'),
  Staffing = page(() => import('./pages/Staffing.tsx'), 'Staffing'),
  Clients = page(() => import('./pages/Clients.tsx'), 'Clients');
const Workflows = page(() => import('./workflow/Workflows.tsx'), 'Workflows'),
  Connectors = page(() => import('./connectors/Connectors.tsx'), 'Connectors'),
  Exchange = page(() => import('./exchange/Exchange.tsx'), 'Exchange'),
  Admin = page(() => import('./admin/Admin.tsx'), 'Admin'),
  Subscription = page(() => import('./pages/Subscription.tsx'), 'Subscription');
const Demo = page(() => import('./demo/Demo.tsx'), 'Demo'),
  Help = page(() => import('./pages/Help.tsx'), 'Help'),
  Profile = page(() => import('./pages/Profile.tsx'), 'Profile'),
  Platform = page(() => import('./platform/Platform.tsx'), 'Platform');

export function App() {
  const state = useApi<any>('/etat', { staleTime: Infinity }),
    me = useApi<any>('/moi', { retry: false }),
    q = useQueryClient(),
    go = useNavigate(),
    { pathname } = useLocation(),
    last = useRef<string | null>(null),
    [out, setOut] = useState(false),
    operating = pathname.startsWith('/plateforme');
  if (me.data?.id) last.current = me.data.id;
  // À la sortie, l'état public est relu : la liste des comptes a pu changer, notamment après une réinitialisation depuis un autre onglet.
  const quit = useCallback(() => {
      setOut(true);
      void q.invalidateQueries({ queryKey: ['/etat'] });
    }, [q]),
    leave = useCallback(() => {
      setToken(null);
      forgetOrigin();
      quit();
      go('/', { replace: true });
      q.removeQueries({ predicate: (x) => x.queryKey[0] !== '/etat' });
    }, [q, quit, go]);
  const again = useCallback(async () => {
    await me.refetch();
    setOut(false);
  }, [me]);
  useEffect(() => whenExpired(quit), [quit]);
  // L'entreprise vient d'imposer un second facteur : le profil relu mène à sa mise en place.
  useEffect(() => whenGated(() => void q.invalidateQueries({ queryKey: ['/moi'] })), [q]);
  useEffect(() => {
    document.title = operating ? 'Adjugo, exploitation' : 'Adjugo';
  }, [operating]);
  if (state.error && !state.data)
    return (
      <Body className="pt-6">
        <Notice tone="critique" title="L’application ne répond pas">
          {state.error.message}
        </Notice>
      </Body>
    );
  if (!state.data || (me.isPending && !out && !operating))
    return (
      <Body className="pt-6">
        <Skeleton lines={6} />
      </Body>
    );
  // Après une session expirée, la même personne retrouve sa page ; une autre repart de son accueil.
  const enter = async () => {
    const before = last.current;
    q.removeQueries({ predicate: (x) => x.queryKey[0] !== '/etat' });
    const now = (await me.refetch()).data?.id;
    if (before && now !== before) {
      forgetOrigin();
      go('/', { replace: true });
    }
    setOut(false);
  };
  const inside = operating ? (
    <Suspense
      fallback={
        <Body className="pt-6">
          <Skeleton lines={8} />
        </Body>
      }
    >
      <Guard at={pathname}>
        <Platform state={state.data} />
      </Guard>
    </Suspense>
  ) : out || me.error ? (
    <Entry state={state.data} onDone={() => void enter()} />
  ) : me.data?.mustChangePassword ? (
    <FirstPassword
      name={me.data.firstName}
      onDone={() => void me.refetch()}
      onLeave={() => {
        void api.del('/session').catch(() => {});
        leave();
      }}
    />
  ) : me.data?.mustEnrol ? (
    <Enrol
      name={me.data.firstName}
      onDone={() => void me.refetch()}
      onLeave={() => {
        void api.del('/session').catch(() => {});
        leave();
      }}
    />
  ) : (
    <SessionProvider
      leave={leave}
      fallback={
        <Body className="pt-6">
          <Skeleton lines={8} />
        </Body>
      }
    >
      <Shell>
        <Guard at={pathname}>
          <Suspense
            fallback={
              <Body className="pt-6">
                <Skeleton lines={8} />
              </Body>
            }
          >
            <Pages />
          </Suspense>
        </Guard>
      </Shell>
    </SessionProvider>
  );
  return state.data.showcase ? <TourProvider refresh={again}>{inside}</TourProvider> : inside;
}
/** Adresses de la première version, encore présentes dans d'anciennes notifications. */
const Moved = ({ to }: { to: string }) => {
  const rest = useParams()['*'],
    { search } = useLocation();
  return <Navigate to={`${to}${rest ? `/${rest}` : ''}${search}`} replace />;
};
function Pages() {
  const { me } = useSession();
  return (
    <Routes>
      <Route index element={settingsOnly(me) ? <Navigate to="/administration" replace /> : <Board />} />
      <Route path="calendrier" element={<Calendar />} />
      <Route path="statistiques/*" element={<Reporting />} />
      <Route path="equipe/*" element={<People />} />
      <Route path="receptions" element={<Intake />} />
      <Route path="mes-affaires" element={<Mine />} />
      <Route path="portefeuille" element={<Portfolio />} />
      <Route path="affaires/nouvelle" element={<NewAffair />} />
      <Route path="affaires/:id/*" element={<Affair key={me.id} />} />
      <Route path="taches" element={<Contributions />} />
      <Route path="validations" element={<Approvals />} />
      <Route path="chiffrages" element={<Estimates />} />
      <Route path="agents/*" element={<Agents />} />
      <Route path="offres/*" element={<Offers />} />
      <Route path="connaissances" element={<Knowledge />} />
      <Route path="competences" element={<Skills />} />
      <Route path="staffing/*" element={<Staffing />} />
      <Route path="clients/*" element={<Clients />} />
      <Route path="workflows/*" element={<Workflows />} />
      <Route path="connecteurs/*" element={<Connectors />} />
      <Route path="echanges/*" element={<Exchange />} />
      <Route path="administration/*" element={<Admin />} />
      <Route path="abonnement" element={<Subscription />} />
      <Route path="demonstration" element={<Demo />} />
      <Route path="aide/*" element={<Help />} />
      <Route path="profil/*" element={<Profile />} />
      <Route path="contributions" element={<Moved to="/taches" />} />
      <Route path="connaissance" element={<Moved to="/connaissances" />} />
      <Route path="reporting/*" element={<Moved to="/statistiques" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
