import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { JOB_LABELS } from '@shared/jobs.ts';
import type { Permission } from '@shared/permissions.ts';
import type { Feature, PresenceStatus, TenantStatus } from '@shared/saas.ts';
import { api, ApiError } from './api.ts';

/* ---------- Lecture et écriture ---------- */
export const useApi = <T = any,>(path: string | null, o: Partial<UseQueryOptions<T, ApiError>> = {}) =>
  useQuery<T, ApiError>({ queryKey: [path], queryFn: () => api.get<T>(path!), enabled: !!path, ...o });

export interface Toast {
  id: number;
  tone: 'succes' | 'erreur' | 'info';
  text: string;
  action?: { label: string; run(): void };
}
const ToastContext = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children, render }: { children: ReactNode; render(list: Toast[], close: (id: number) => void): ReactNode }) {
  const [list, set] = useState<Toast[]>([]),
    seq = useRef(0),
    close = (id: number) => set((l) => l.filter((x) => x.id !== id));
  const push = useRef((t: Omit<Toast, 'id'>) => {
    const id = ++seq.current;
    set((l) => [...l.slice(-3), { ...t, id }]);
    setTimeout(() => close(id), t.tone === 'erreur' ? 9000 : 4500);
  });
  return (
    <ToastContext.Provider value={push.current}>
      {children}
      {render(list, close)}
    </ToastContext.Provider>
  );
}
/** Action : exécute, rafraîchit les données concernées, dit ce qui s'est passé. */
/** Émis dès qu'une écriture aboutit : une fenêtre sait alors que sa saisie est enregistrée. */
export const SAVED = 'adjugo:enregistre';
export function useAct<A = void, R = any>(
  run: (a: A) => Promise<R>,
  o: { done?: string | ((r: R, a: A) => string | null); refresh?: (string | RegExp)[]; onDone?(r: R, a: A): void; silent?: boolean } = {},
) {
  const q = useQueryClient(),
    toast = useToast();
  return useMutation<R, ApiError, A>({
    mutationFn: run,
    async onSuccess(r, a) {
      window.dispatchEvent(new Event(SAVED));
      await q.invalidateQueries({
        predicate: (x) => {
          const k = String(x.queryKey[0] ?? '');
          return !o.refresh || o.refresh.some((f) => (typeof f === 'string' ? k.startsWith(f) : f.test(k))) || k === '/moi';
        },
      });
      const text = typeof o.done === 'function' ? o.done(r, a) : o.done;
      if (text) toast({ tone: 'succes', text });
      o.onDone?.(r, a);
    },
    onError: (e) => {
      if (!o.silent) toast({ tone: 'erreur', text: e.message });
    },
  });
}
export const useDownload = () => {
  const toast = useToast();
  return async (p: string) => {
    try {
      const n = await api.download(p);
      toast({ tone: 'succes', text: `« ${n} » téléchargé` });
    } catch (e: any) {
      toast({ tone: 'erreur', text: e.message });
    }
  };
};

/* ---------- Session ---------- */
export interface Me {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  jobTitle: string | null;
  divisionId: string | null;
  activityId: string | null;
  division: string | null;
  activity: string | null;
  phone: string | null;
  photo: boolean;
  photoVersion: string | null;
  presence: PresenceStatus;
  presenceNote: string | null;
  awayFrom: string | null;
  awayUntil: string | null;
  preferences: Record<string, any>;
  secondFactor: boolean;
  lastLoginAt: string | null;
  roles: { key: string; name: string }[];
  permissions: Permission[];
  leads: string[];
  divisions: string[];
  mustChangePassword: boolean;
  mustEnrol: boolean;
  /** L'entreprise impose le second facteur. */ factorImposed: boolean;
  counters: { unread: number; approvals: number; tasks: number };
  tenant: {
    id: string;
    name: string;
    slug: string;
    kind: 'client' | 'demonstration';
    status: TenantStatus;
    trialEndsOn: string | null;
    features: Feature[];
  };
  host: { mode: 'navigateur' | 'serveur'; demo: boolean; version: string; mail: boolean };
}
export interface Refs {
  people: {
    id: string;
    firstName: string;
    lastName: string;
    jobTitle: string | null;
    divisionId: string | null;
    activityId: string | null;
    roles: string[];
    photo: boolean;
    presence: PresenceStatus;
    awayUntil: string | null;
  }[];
  divisions: { id: string; code: string; name: string; directorId: string | null }[];
  activities: { id: string; key: string; name: string; divisionId: string | null; leadId: string | null; color: number }[];
  roles: { key: string; name: string }[];
  firm: { name: string; tagline: string };
}
/** Compte qui règle la plateforme sans suivre d'affaire : son accueil est l'administration. */
export const settingsOnly = (me: Me): boolean =>
  me.permissions.some((p) => p.startsWith('admin.')) &&
  !me.permissions.some((p) => /^(?:affaire|document|analyse|tache|staffing|chiffrage|audit|deck)\.|^pilotage\.(?!personnel)/.test(p));
interface Session {
  me: Me;
  refs: Refs;
  can(...p: Permission[]): boolean;
  /** Fonction ouverte pour l'entreprise. */ has(f: Feature): boolean;
  leave(): void;
}
const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext)!;
/** Hors d'une session (entrée, console d'exploitation), renvoie null. */
export const useMaybeSession = () => useContext(SessionContext);
export function SessionProvider({ leave, children, fallback }: { leave(): void; children: ReactNode; fallback: ReactNode }) {
  const me = useApi<Me>('/moi', { refetchInterval: 60_000 }),
    refs = useApi<Refs>('/referentiels', { staleTime: 300_000 });
  const value = useMemo(
    () =>
      me.data && refs.data
        ? {
            me: me.data,
            refs: refs.data,
            can: (...p: Permission[]) => p.some((x) => me.data!.permissions.includes(x)),
            has: (f: Feature) => me.data!.tenant.features.includes(f),
            leave,
          }
        : null,
    [me.data, refs.data, leave],
  );
  return value ? <SessionContext.Provider value={value}>{children}</SessionContext.Provider> : <>{fallback}</>;
}

/* ---------- Travaux en arrière-plan ---------- */
export interface JobInfo {
  id: string;
  type: string;
  status: 'en_attente' | 'en_cours' | 'termine' | 'echec';
  progress: number;
  step: string | null;
  error: string | null;
}
/** Suit les travaux d'une affaire et rafraîchit les données quand l'un d'eux se termine. */
export function useJobs(affairId: string): JobInfo[] {
  const q = useQueryClient(),
    toast = useToast(),
    seen = useRef(new Map<string, string>());
  const { data = [] } = useApi<JobInfo[]>(`/affaires/${affairId}/travaux`, {
    refetchInterval: (x) => ((x.state.data as JobInfo[] | undefined)?.some((j) => ['en_attente', 'en_cours'].includes(j.status)) ? 700 : 20_000),
  });
  useEffect(() => {
    let done = false;
    for (const j of data) {
      const old = seen.current.get(j.id);
      if (old && old !== j.status && ['termine', 'echec'].includes(j.status)) {
        done = true;
        if (j.status === 'echec') toast({ tone: 'erreur', text: `${JOB_LABELS[j.type] ?? 'Le travail'} n’a pas abouti. ${j.error ?? ''}` });
      }
      seen.current.set(j.id, j.status);
    }
    if (done) void q.invalidateQueries();
  }, [data, q, toast]);
  return data;
}
export { JOB_LABELS };
export const running = (jobs: JobInfo[], type: string) => jobs.find((j) => j.type === type && ['en_attente', 'en_cours'].includes(j.status));

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
export function useLocal<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => {
    try {
      const s = localStorage.getItem(`adjugo-${key}`);
      return s === null ? initial : JSON.parse(s);
    } catch {
      return initial;
    }
  });
  return [
    v,
    (x) => {
      set(x);
      try {
        localStorage.setItem(`adjugo-${key}`, JSON.stringify(x));
      } catch {
        /* préférence non conservée */
      }
    },
  ];
}
export function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null),
    [w, set] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => set(Math.round(e!.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}
