/** Appel de l'API sans réseau, avec les mêmes contrôles qu'un appel HTTP. Sert au jeu de démonstration et aux tests. */
import type { Hono } from 'hono';
import { formBytes } from '@shared/form.ts';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}
export interface Client {
  token: string | null;
  get<T = any>(path: string): Promise<T>;
  post<T = any>(path: string, body?: unknown): Promise<T>;
  patch<T = any>(path: string, body: unknown): Promise<T>;
  put<T = any>(path: string, body: unknown): Promise<T>;
  del<T = any>(path: string, body?: unknown): Promise<T>;
  upload<T = any>(path: string, form: FormData, method?: 'POST' | 'PUT'): Promise<T>;
  bytes(path: string): Promise<{ bytes: Uint8Array; name: string; type: string }>;
  raw(method: string, path: string, body?: unknown): Promise<Response>;
}
export function client(api: Hono, token: string | null = null): Client {
  const raw = async (method: string, path: string, body?: unknown) => {
    const form = body instanceof FormData ? await formBytes(body) : null;
    return api.request(`http://adjugo.local/api${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': form?.type ?? 'application/json' } : {}),
      },
      body: body === undefined ? undefined : (form?.bytes ?? JSON.stringify(body)),
    });
  };
  const fail = async (r: Response): Promise<never> => {
    const e = (await r.json().catch(() => ({}))) as any;
    throw new ApiError(r.status, e.code ?? 'erreur', e.message ?? `Erreur ${r.status}`, e.details);
  };
  const json = async (method: string, path: string, body?: unknown): Promise<any> => {
    const r = await raw(method, path, body);
    return r.ok ? (r.status === 204 ? undefined : r.json()) : fail(r);
  };
  return {
    token,
    raw,
    get: (p) => json('GET', p),
    post: (p, b) => json('POST', p, b ?? {}),
    patch: (p, b) => json('PATCH', p, b),
    put: (p, b) => json('PUT', p, b),
    del: (p, b) => json('DELETE', p, b),
    upload: (p, f, m = 'POST') => json(m, p, f),
    async bytes(p) {
      const r = await raw('GET', p);
      if (!r.ok) return fail(r);
      return {
        bytes: new Uint8Array(await r.arrayBuffer()),
        name: decodeURIComponent(r.headers.get('content-disposition')?.match(/filename\*=UTF-8''(.+)$/)?.[1] ?? ''),
        type: r.headers.get('content-type') ?? '',
      };
    },
  };
}
