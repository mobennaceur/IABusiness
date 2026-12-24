/** Accès à l'API. Même interface que l'hôte soit un serveur ou le worker du navigateur. */
import type { Transport } from '../../hosts/browser/transport.ts';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: any,
  ) {
    super(message);
  }
}
let transport: Transport | null = null;
interface Client {
  get<T = any>(p: string): Promise<T>;
  post<T = any>(p: string, b?: unknown): Promise<T>;
  patch<T = any>(p: string, b: unknown): Promise<T>;
  put<T = any>(p: string, b: unknown): Promise<T>;
  del<T = any>(p: string, b?: unknown): Promise<T>;
  upload<T = any>(p: string, f: FormData, method?: 'POST' | 'PUT'): Promise<T>;
  blob(p: string): Promise<{ blob: Blob; name: string }>;
  download(p: string): Promise<string>;
}
/** Un accès par session : l'entreprise d'un côté, la console d'exploitation de l'autre. Se connecter à l'une ne donne rien dans l'autre. */
function access(key: string): {
  api: Client;
  setToken(t: string | null): void;
  restore(): void;
  whenExpired(f: () => void): void;
  /** Une règle s'interpose avant la suite : mot de passe à changer, second facteur à activer. */ whenGated(f: () => void): void;
} {
  let token: string | null = null,
    onExpired: () => void = () => {},
    onGated: () => void = () => {};
  const setToken = (t: string | null) => {
    token = t;
    try {
      if (t) sessionStorage.setItem(key, t);
      else sessionStorage.removeItem(key);
    } catch {
      /* stockage refusé : la session dure le temps de l'onglet */
    }
  };
  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    const form = body instanceof FormData,
      headers: Record<string, string> = {
        'x-adjugo': '1',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}),
      },
      init = { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) };
    let r: Response;
    try {
      r = transport ? await transport.fetch(`/api${path}`, init) : await fetch(`/api${path}`, { ...init, credentials: 'same-origin' });
    } catch {
      throw new ApiError(0, 'reseau', 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.');
    }
    if (!r.ok) {
      const e = (await r.json().catch(() => ({}))) as any;
      if (r.status === 401 && e.code === 'non_connecte') {
        setToken(null);
        onExpired();
      }
      if (e.code === 'second_facteur_a_activer' || e.code === 'mot_de_passe_a_changer') onGated();
      throw new ApiError(r.status, e.code ?? 'erreur', e.message ?? 'L’opération a échoué.', e.details);
    }
    return r;
  }
  const json = async (m: string, p: string, b?: unknown) => {
    const r = await send(m, p, b);
    return r.status === 204 ? undefined : r.json();
  };
  const api: Client = {
    get: (p) => json('GET', p),
    post: (p, b) => json('POST', p, b ?? {}),
    patch: (p, b) => json('PATCH', p, b),
    put: (p, b) => json('PUT', p, b),
    del: (p, b) => json('DELETE', p, b),
    upload: (p, f, method = 'POST') => json(method, p, f),
    async blob(p) {
      const r = await send('GET', p);
      return {
        blob: await r.blob(),
        name: decodeURIComponent(r.headers.get('content-disposition')?.match(/filename\*=UTF-8''(.+)$/)?.[1] ?? 'fichier'),
      };
    },
    async download(p) {
      const { blob, name } = await api.blob(p),
        url = URL.createObjectURL(blob),
        a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return name;
    },
  };
  return {
    api,
    setToken,
    restore: () => {
      try {
        token = transport ? sessionStorage.getItem(key) : null;
      } catch {
        token = null;
      }
    },
    whenExpired: (f) => {
      onExpired = f;
    },
    whenGated: (f) => {
      onGated = f;
    },
  };
}
const firm = access('adjugo-session'),
  operator = access('adjugo-exploitation');
export const { api, setToken, whenExpired, whenGated } = firm;
/** Console d'exploitation : même API, autre session. */
export const platform = operator;
export const setTransport = (t: Transport | null) => {
  transport = t;
  firm.restore();
  operator.restore();
};
export const wipeLocal = () => transport?.wipe() ?? Promise.resolve();
export const qs = (o: Record<string, string | number | null | undefined>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
