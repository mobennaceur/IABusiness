import '@shared/older.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router';
import { App } from './App.tsx';
import { api, ApiError, platform, setToken, setTransport } from './lib/api.ts';
import { ToastProvider } from './lib/hooks.tsx';
import { AskProvider, Toasts } from './ui/index.tsx';
import { Boot } from './pages/Boot.tsx';
import { Guard, reloadWhenReplaced } from './shell/Guard.tsx';
import './styles.css';

/** Le moteur local se prépare : on attend, sans afficher d'erreur. */
const starting = (e: unknown): boolean => e instanceof ApiError && e.code === 'demarrage';
const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: 10 * 60_000,
      retry: (n, e) => (starting(e) ? n < 40 : n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500)),
      retryDelay: (n, e) => (starting(e) ? 1000 : Math.min(1000 * 2 ** n, 30_000)),
      refetchOnWindowFocus: true,
    },
  },
});
function Root() {
  const [state, set] = useState<{ ready: boolean; percent: number; step: string; error: string | null; busy: boolean }>({
    ready: __HOST__ === 'serveur',
    percent: 0,
    step: 'Démarrage',
    error: null,
    busy: false,
  });
  useEffect(() => {
    if (__HOST__ === 'serveur') return;
    let alive = true;
    import('../hosts/browser/transport.ts')
      .then((m) => m.connect((percent, step) => alive && set((s) => ({ ...s, percent, step }))))
      .then(
        (t) => {
          if (!alive) return;
          setTransport(t);
          set((s) => ({ ...s, ready: true }));
        },
        (e) => alive && set((s) => ({ ...s, error: String(e?.message ?? e), busy: !!e?.busy })),
      );
    return () => {
      alive = false;
    };
  }, []);
  return state.ready ? (
    <HashRouter>
      <App />
    </HashRouter>
  ) : (
    <Boot percent={state.percent} step={state.step} error={state.error} busy={state.busy} />
  );
}
// En développement seulement : les captures d'écran entrent par ici.
if (import.meta.env.DEV) (window as any).adjugo = { api, setToken, platform };
reloadWhenReplaced();
createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <ToastProvider render={(list, close) => <Toasts list={list} close={close} />}>
        <AskProvider>
          <Guard at="">
            <Root />
          </Guard>
        </AskProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
