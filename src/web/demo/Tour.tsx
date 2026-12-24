/** Lecteur de parcours : une petite fiche suit la personne d'écran en écran. Le compte change tout seul quand l'étape le demande. */
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Route as RouteIcon, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api, platform, setToken } from '../lib/api.ts';
import { useToast } from '../lib/hooks.tsx';
import { Button, IconButton, OnCard } from '../ui/index.tsx';
import { TOURS, type Tour } from './tours.ts';

interface Player {
  tour: Tour | null;
  start(key: string): void;
  stop(): void;
  busy: boolean;
}
const Context = createContext<Player>({ tour: null, start: () => {}, stop: () => {}, busy: false });
export const useTour = () => useContext(Context);
const KEY = 'adjugo-parcours',
  saved = (): { key: string; at: number } | null => {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    } catch {
      return null;
    }
  };
export function TourProvider({
  children,
  refresh,
}: {
  children: ReactNode;
  /** Relit la session après un changement de compte. */ refresh(): Promise<void>;
}) {
  const [now, set] = useState(saved),
    [busy, setBusy] = useState(false),
    go = useNavigate(),
    q = useQueryClient(),
    toast = useToast(),
    tour = TOURS.find((t) => t.key === now?.key) ?? null;
  const put = (v: { key: string; at: number } | null) => {
    set(v);
    try {
      if (v) sessionStorage.setItem(KEY, JSON.stringify(v));
      else sessionStorage.removeItem(KEY);
    } catch {
      /* le parcours vit le temps de la page */
    }
  };
  const open = useCallback(
    async (t: Tour, at: number) => {
      setBusy(true);
      try {
        const who = t.steps.slice(0, at + 1).findLast((s) => s.who)?.who,
          step = t.steps[at]!;
        if (who === 'plateforme') {
          if (!(await platform.api.get('/plateforme/moi').catch(() => null)))
            platform.setToken((await platform.api.post('/plateforme/session/demonstration')).token);
        } else if (who) {
          const me = await api.get('/moi').catch(() => null);
          if (me?.lastName !== who) {
            const u = (await api.get('/etat')).accounts.find((a: any) => a.lastName === who);
            if (!u) throw new Error('Le compte de ce parcours n’existe plus dans cette démonstration.');
            const s = await api.post('/session/demonstration', { userId: u.id });
            if (s?.token) setToken(s.token);
            q.removeQueries({ predicate: (x) => x.queryKey[0] !== '/etat' });
            await refresh();
          }
        }
        let to = step.to;
        if (to.startsWith('@')) {
          const cut = to.lastIndexOf('/'),
            name = to.slice(1, cut),
            a = (await api.get<any[]>(`/affaires?etat=toutes&q=${encodeURIComponent(name)}`))[0];
          if (!a) throw new Error(`L’affaire « ${name} » n’existe plus. Réinitialisez la démonstration pour la retrouver.`);
          to = `/affaires/${a.id}${to.slice(cut)}`;
        }
        put({ key: t.key, at });
        go(to);
      } catch (e: any) {
        toast({ tone: 'erreur', text: e.message });
      }
      setBusy(false);
    },
    [go, q, refresh, toast],
  );
  const value = useMemo<Player>(
    () => ({
      tour,
      busy,
      start: (key) => {
        const t = TOURS.find((x) => x.key === key);
        if (t) void open(t, 0);
      },
      stop: () => put(null),
    }),
    [tour, busy, open],
  );
  return (
    <Context.Provider value={value}>
      {children}
      {tour && now && (
        <Card tour={tour} at={Math.min(now.at, tour.steps.length - 1)} busy={busy} move={(at) => void open(tour, at)} stop={() => put(null)} />
      )}
    </Context.Provider>
  );
}
function Card({ tour, at, busy, move, stop }: { tour: Tour; at: number; busy: boolean; move(at: number): void; stop(): void }) {
  const s = tour.steps[at]!,
    last = at === tour.steps.length - 1;
  useEffect(() => {
    if (!s.spot) return;
    const el = document.querySelector<HTMLElement>(s.spot);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [s.spot]);
  return (
    <aside
      aria-label="Parcours guidé"
      className="sur-sombre sans-impression fixed bottom-5 left-5 z-40 w-[min(24rem,calc(100vw-2.5rem))] rounded-md bg-barre px-5 pt-4 pb-4 text-white shadow-flottant"
    >
      <OnCard>
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-2 text-xs text-barre-texte">
            <RouteIcon size={14} aria-hidden />
            {tour.title}, étape {at + 1} sur {tour.steps.length}
          </p>
          <IconButton
            icon={X}
            label="Quitter le parcours"
            small
            className="-mt-1.5 -mr-2 text-barre-texte hover:bg-white/10 hover:text-white"
            onClick={stop}
          />
        </div>
        <h2 className="mt-1 text-md">{s.title}</h2>
        <p className="mt-1.5 text-sm text-pretty text-[#dcdce6]">{s.text}</p>
        <div className="mt-3.5 flex items-center justify-between gap-3">
          <span className="flex gap-1.5" aria-hidden>
            {tour.steps.map((_, i) => (
              <span key={i} className={`size-1.5 rounded-full ${i === at ? 'bg-white' : i < at ? 'bg-white/50' : 'bg-white/20'}`} />
            ))}
          </span>
          <span className="flex gap-2">
            {at > 0 && (
              <Button small kind="sombre" icon={ArrowLeft} disabled={busy} onClick={() => move(at - 1)}>
                Précédent
              </Button>
            )}
            <Button small busy={busy} onClick={() => (last ? stop() : move(at + 1))} className="border-white!">
              {last ? 'Terminer' : 'Suivant'}
              {!last && !busy && <ArrowRight size={13} aria-hidden />}
            </Button>
          </span>
        </div>
      </OnCard>
    </aside>
  );
}
