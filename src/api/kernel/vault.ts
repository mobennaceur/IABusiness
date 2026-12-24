/** Coffre : AES-256-GCM. La clé vient de l'environnement du serveur, jamais de la base ; une sauvegarde volée ne livre donc aucun secret. */
import type { Core, Vault } from './core.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)),
  bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const SEALED = /^v1:[0-9a-f]{8}:/;
/** Clé d'un second facteur : au coffre dès qu'il est ouvert. Sans coffre, dans une démonstration ou un essai, elle reste en clair. */
export const keep = (core: Pick<Core, 'vault'>, plain: string): Promise<string> =>
  core.vault.ready ? core.vault.seal(plain) : Promise.resolve(plain);
/** Rend null si la clé du coffre a été perdue : il reste alors les codes de secours, ou un administrateur. */
export const reveal = async (core: Pick<Core, 'vault'>, kept: string | null): Promise<string | null> =>
  kept && SEALED.test(kept) ? core.vault.open(kept).catch(() => null) : kept;
async function keyOf(secret: string): Promise<{ id: string; key: CryptoKey }> {
  const raw = bytes(secret.trim());
  if (raw.length !== 32) throw new Error('ADJUGO_SECRET_KEY doit contenir 32 octets en base64. Générez-la avec : openssl rand -base64 32');
  const mark = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  return {
    id: Array.from(mark.slice(0, 4), (x) => x.toString(16).padStart(2, '0')).join(''),
    key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}
/** `previous` : ancienne clé, acceptée en lecture pendant un renouvellement. */
export async function openVault(secret: string, previous?: string): Promise<Vault> {
  const current = await keyOf(secret),
    keys = [current, ...(previous ? [await keyOf(previous)] : [])];
  return {
    ready: true,
    stale: (sealed) => SEALED.test(sealed) && sealed.split(':')[1] !== current.id,
    async seal(plain) {
      const iv = crypto.getRandomValues(new Uint8Array(12)),
        data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, current.key, new TextEncoder().encode(plain));
      return `v1:${current.id}:${b64(iv)}:${b64(new Uint8Array(data))}`;
    },
    async open(sealed) {
      const [v, id, iv, data] = sealed.split(':'),
        k = keys.find((x) => x.id === id);
      if (v !== 'v1' || !k || !iv || !data) throw new AppError(409, 'coffre', 'Ce secret a été chiffré avec une autre clé. Saisissez-le à nouveau.');
      try {
        return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, k.key, bytes(data)));
      } catch {
        throw new AppError(409, 'coffre', 'Ce secret est illisible. Saisissez-le à nouveau.');
      }
    },
  };
}

/** Fait passer à la clé courante tout ce qui était chiffré avec l'ancienne. Rejouée, l'opération ne trouve plus rien. */
export async function renewSecrets(core: Core): Promise<{ renewed: number; lost: number }> {
  const out = { renewed: 0, lost: 0 },
    v = core.vault;
  if (!v.ready) return out;
  const again = async (x: unknown): Promise<unknown> => {
    if (typeof x === 'string') {
      if (!v.stale(x)) return x;
      try {
        const y = await v.seal(await v.open(x));
        out.renewed++;
        return y;
      } catch {
        out.lost++;
        return x;
      }
    }
    if (Array.isArray(x)) return Promise.all(x.map(again));
    return x && typeof x === 'object' ? Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, y]) => [k, await again(y)]))) : x;
  };
  const table = async (db: Db, name: string, key: string, column: string) => {
    for (const r of await db.q<any>(`select ${key} as id, ${column} as held from ${name} where ${column}::text like '%v1:%'`)) {
      const next = await again(r.held);
      if (JSON.stringify(next) !== JSON.stringify(r.held))
        await db.q(`update ${name} set ${column} = $2 where ${key} = $1`, [r.id, typeof next === 'string' ? next : JSON.stringify(next)]);
    }
  };
  await table(core.platform, 'platform_settings', 'key', 'value');
  await table(core.platform, 'platform_users', 'id', 'totp_secret');
  for (const { id } of await core.platform.q<{ id: string }>(`select id from tenants where purged_at is null`)) {
    const { db } = await core.at(id);
    await table(db, 'connections', 'id', 'secrets');
    await table(db, 'ai_providers', 'id', 'secret');
    await table(db, 'settings', 'key', 'value');
    await table(db, 'users', 'id', 'totp_secret');
  }
  return out;
}
