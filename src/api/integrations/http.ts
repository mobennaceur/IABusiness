/** Appels aux services tiers : authentification, reprises, pagination et messages d'erreur utiles à qui configure. */
import { AppError } from '../kernel/errors.ts';

export class RemoteError extends AppError {
  constructor(
    readonly remote: number,
    message: string,
    readonly body?: any,
  ) {
    super(502, 'integration', message);
  }
}
export interface CallOptions {
  headers?: Record<string, string>;
  json?: unknown;
  form?: Record<string, string>;
  bytes?: Uint8Array;
  type?: string;
  /** Contenu binaire attendu. */ binary?: boolean;
  /** Statuts d'erreur à rendre comme « absent » au lieu de lever. */ absent?: number[];
}
export interface Remote {
  call<T = any>(method: string, url: string, o?: CallOptions): Promise<T>;
  name: string;
}
export interface RemoteSpec {
  name: string;
  net: typeof fetch;
  base?: string;
  /** En-têtes d'authentification. `fresh` : le jeton connu vient d'être refusé. */
  auth(fresh: boolean): Promise<Record<string, string>>;
  /** Explication propre au service, quand le code ne suffit pas. */
  explain?(status: number, body: any, url: string): string | null;
  /** Attente entre deux reprises ; raccourcie dans les tests. */
  wait?(ms: number): Promise<void>;
}
const pause = (ms: number) =>
    new Promise<void>((ok) => {
      setTimeout(ok, ms);
    }),
  BUSY = new Set([429, 502, 503, 504]);
export const LONGEST_WAIT = 20_000;
/** Raccourci dans les tests : aucune attente réelle. */
export const pace = { wait: pause };

/**
 * Parcourt une liste page par page. L'adresse de la page suivante vient du service distant : une boucle, des pages vides ou une liste sans fin s'arrêtent ici,
 * car la file des travaux est commune à toutes les entreprises.
 */
export async function walk<T>(
  first: string,
  max: number,
  read: (at: string) => Promise<{ rows: T[]; next: string | null | undefined }>,
): Promise<T[]> {
  const out: T[] = [],
    seen = new Set<string>();
  let empty = 0,
    at: string | null | undefined = first;
  while (at && out.length < max && seen.size < 200 && !seen.has(at) && empty < 5) {
    seen.add(at);
    const page: { rows: T[]; next: string | null | undefined } = await read(at);
    empty = page.rows.length ? 0 : empty + 1;
    for (const r of page.rows) if (out.length < max) out.push(r);
    at = page.next;
  }
  return out;
}
export function remote(spec: RemoteSpec): Remote {
  const { name, net } = spec,
    wait = spec.wait ?? ((ms: number) => pace.wait(ms));
  return {
    name,
    async call(method, path, o = {}) {
      const url = /^https?:\/\//.test(path) ? path : `${spec.base ?? ''}${path}`;
      // Une adresse rendue par le service, comme la page suivante d'une liste, ne doit pas emporter le jeton ailleurs.
      if (spec.base && new URL(url).origin !== new URL(spec.base).origin)
        throw new RemoteError(0, `${name} renvoie vers une autre adresse : l’appel est abandonné.`);
      let renewed = false;
      for (let attempt = 1; ; attempt++) {
        const headers: Record<string, string> = {
            accept: o.binary ? '*/*' : 'application/json',
            ...(await spec.auth(renewed && attempt === 2)),
            ...o.headers,
          },
          body = o.json !== undefined ? JSON.stringify(o.json) : o.form ? new URLSearchParams(o.form).toString() : o.bytes;
        if (o.json !== undefined) headers['content-type'] = 'application/json';
        else if (o.form) headers['content-type'] = 'application/x-www-form-urlencoded';
        else if (o.bytes) headers['content-type'] = o.type ?? 'application/octet-stream';
        let r: Response;
        try {
          // Une redirection emporterait un en-tête d'authentification : seul un contenu à télécharger peut en suivre une.
          r = await net(url, {
            method,
            headers,
            body: body as BodyInit | undefined,
            redirect: o.binary ? 'follow' : 'error',
            signal: AbortSignal.timeout(o.binary || o.bytes ? 120_000 : 30_000),
          });
        } catch (e: any) {
          if (attempt < 3 && method === 'GET') {
            await wait(500 * attempt);
            continue;
          }
          throw new RemoteError(
            0,
            e?.name === 'TimeoutError'
              ? `${name} ne répond pas.`
              : (e?.cause?.code ?? e?.code) === 'EADRESSE'
                ? String(e.cause?.message ?? e.message)
                : `${name} est injoignable : vérifiez l’adresse et la sortie réseau du serveur.`,
          );
        }
        if (r.status === 401 && !renewed) {
          renewed = true;
          await r.body?.cancel().catch(() => {});
          if (attempt < 3) {
            attempt = 1;
            continue;
          }
        }
        if (BUSY.has(r.status) && attempt < 4) {
          const asked = +(r.headers.get('retry-after') ?? 0) * 1000;
          await r.body?.cancel().catch(() => {});
          await wait(Math.min(asked || 1000 * 2 ** attempt, LONGEST_WAIT));
          continue;
        }
        if (o.absent?.includes(r.status)) {
          await r.body?.cancel().catch(() => {});
          return null as any;
        }
        if (!r.ok) {
          const text = await r.text().catch(() => '');
          let parsed: any = null;
          try {
            parsed = JSON.parse(text);
          } catch {
            /* réponse non JSON */
          }
          throw new RemoteError(r.status, spec.explain?.(r.status, parsed, url) ?? plain(name, r.status, parsed, text), parsed);
        }
        if (o.binary) return new Uint8Array(await r.arrayBuffer()) as any;
        if (r.status === 204 || r.status === 202) return null as any;
        const text = await r.text();
        if (!text) return null as any;
        try {
          return JSON.parse(text);
        } catch {
          throw new RemoteError(r.status, `La réponse de ${name} n’est pas un JSON lisible.`);
        }
      }
    },
  };
}
const said = (b: any): string => {
  const m =
    b?.error_description ??
    b?.error?.message ??
    b?.message ??
    (Array.isArray(b) ? b[0]?.message : null) ??
    (b?.errorMessages?.length ? b.errorMessages.join(' ') : null) ??
    (b?.errors && typeof b.errors === 'object'
      ? Object.entries(b.errors)
          .map(([k, v]) => `${k} : ${typeof v === 'string' ? v : JSON.stringify(v)}`)
          .join(' ; ')
      : null);
  return typeof m === 'string' ? m.replace(/\s+/g, ' ').slice(0, 260) : '';
};
function plain(name: string, status: number, body: any, text: string): string {
  const detail = said(body) || (/^[^<]{3,200}$/.test(text.trim()) ? text.trim() : ''),
    after = detail ? ` Message reçu : ${detail}` : '';
  if (status === 401) return `${name} refuse l’authentification. Le secret est faux, expiré ou révoqué.${after}`;
  if (status === 403) return `${name} refuse l’accès : un droit manque.${after}`;
  if (status === 404) return `${name} ne trouve pas l’élément demandé.${after}`;
  if (status === 429) return `${name} limite le nombre d’appels. Réessayez dans quelques minutes.`;
  return `${name} répond par une erreur ${status}.${after}`;
}

/* ---------- Jetons « Client Credentials » ---------- */
interface Kept {
  value: string;
  until: number;
}
const tokens = new Map<string, Kept>();
/** Un jeton sert à tous les appels d'une connexion jusqu'à une minute avant son échéance. Il reste en mémoire : la base n'en garde rien. */
export async function clientToken(
  net: typeof fetch,
  key: string,
  name: string,
  url: string,
  form: Record<string, string>,
  fresh: boolean,
): Promise<Kept & { data: any }> {
  const known = tokens.get(key) as (Kept & { data: any }) | undefined;
  if (known && !fresh && known.until > Date.now()) return known;
  const r = remote({ name, net, auth: async () => ({}), explain: (s, b) => (s === 400 || s === 401 ? tokenFault(name, b) : null) }),
    data = await r.call('POST', url, { form: { grant_type: 'client_credentials', ...form } });
  if (typeof data?.access_token !== 'string') throw new RemoteError(200, `${name} n’a pas rendu de jeton d’accès.`);
  const kept = { value: data.access_token as string, until: Date.now() + Math.max(60, Number(data.expires_in ?? 1800) - 60) * 1000, data };
  tokens.set(key, kept);
  return kept;
}
export const forgetTokens = (prefix: string): void => {
  for (const k of tokens.keys()) if (k.startsWith(prefix)) tokens.delete(k);
};
function tokenFault(name: string, b: any): string {
  const code = String(b?.error ?? ''),
    text = String(b?.error_description ?? '');
  if (/AADSTS7000222|expired/i.test(text)) return `${name} : le secret client a expiré. Créez-en un nouveau et saisissez-le ici.`;
  if (/AADSTS7000215|invalid_client_secret/i.test(text)) return `${name} : le secret client est faux. Copiez sa valeur, et non son identifiant.`;
  if (/AADSTS90002|AADSTS900023/i.test(text)) return `${name} : l’annuaire indiqué n’existe pas.`;
  if (/AADSTS700016/i.test(text)) return `${name} : cette application n’est pas connue dans l’annuaire indiqué.`;
  if (/no client credentials user enabled/i.test(text))
    return `${name} : aucun utilisateur d’intégration n’est désigné pour le flux « Client Credentials ».`;
  return `${name} refuse l’authentification${code ? ` (${code})` : ''}.${text ? ` ${text.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`;
}
