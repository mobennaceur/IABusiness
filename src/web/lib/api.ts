/** Accès à l'API. Même interface que l'hôte soit un serveur ou le worker du navigateur. */
import type { Transport } from '../../hosts/browser/transport.ts';

export class ApiError extends Error { constructor(readonly status: number, readonly code: string, message: string, readonly details?: any) { super(message); } }
let transport: Transport | null = null, token: string | null = null;
const KEY = 'adjugo-session';
export const setTransport = (t: Transport | null) => { transport = t; try { token = t ? sessionStorage.getItem(KEY) : null; } catch { token = null; } };
export const setToken = (t: string | null) => { token = t; try { if (t) sessionStorage.setItem(KEY, t); else sessionStorage.removeItem(KEY); } catch { /* stockage refusé : la session dure le temps de l'onglet */ } };
export const wipeLocal = () => transport?.wipe() ?? Promise.resolve();
let onExpired: () => void = () => {};
export const whenExpired = (f: () => void) => { onExpired = f; };

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const form = body instanceof FormData, headers: Record<string, string> = { 'x-adjugo': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) }, init = { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) };
  let r: Response;
  try { r = transport ? await transport.fetch(`/api${path}`, init) : await fetch(`/api${path}`, { ...init, credentials: 'same-origin' }); } catch { throw new ApiError(0, 'reseau', 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.'); }
  if (!r.ok) { const e = (await r.json().catch(() => ({}))) as any; if (r.status === 401 && e.code === 'non_connecte') { setToken(null); onExpired(); } throw new ApiError(r.status, e.code ?? 'erreur', e.message ?? 'L’opération a échoué.', e.details); }
  return r;
}
const json = async (m: string, p: string, b?: unknown) => { const r = await send(m, p, b); return r.status === 204 ? undefined : r.json(); };
export const api = {
  get: <T = any>(p: string): Promise<T> => json('GET', p), post: <T = any>(p: string, b?: unknown): Promise<T> => json('POST', p, b ?? {}), patch: <T = any>(p: string, b: unknown): Promise<T> => json('PATCH', p, b), put: <T = any>(p: string, b: unknown): Promise<T> => json('PUT', p, b), del: <T = any>(p: string): Promise<T> => json('DELETE', p), upload: <T = any>(p: string, f: FormData): Promise<T> => json('POST', p, f),
  async blob(p: string): Promise<{ blob: Blob; name: string }> { const r = await send('GET', p); return { blob: await r.blob(), name: decodeURIComponent(r.headers.get('content-disposition')?.match(/filename\*=UTF-8''(.+)$/)?.[1] ?? 'fichier') }; },
  async download(p: string): Promise<string> { const { blob, name } = await this.blob(p), url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30_000); return name; },
};
export const qs = (o: Record<string, string | number | null | undefined>): string => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ''; };
