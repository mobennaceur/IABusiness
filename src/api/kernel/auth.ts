import { loadPrincipal, type Principal } from './access.ts';
import { newToken, sha256 } from './crypto.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';

export const COOKIE = 'bidops_session';
export const SESSION_HOURS = 12;
export const IDLE_MINUTES = 120;
const unauthenticated = (m = 'Connexion requise.') => new AppError(401, 'non_connecte', m);

export async function openSession(db: Db, userId: string, request: Request, ip?: string): Promise<{ token: string; expiresAt: string }> {
  const token = newToken(), expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString();
  await db.insert('sessions', { id: await sha256(token), userId, expiresAt, userAgent: request.headers.get('user-agent')?.slice(0, 200) ?? null, ip: ip ?? null });
  await db.q(`update users set last_login_at = now(), failed_logins = 0, locked_until = null where id = $1`, [userId]);
  return { token, expiresAt };
}

/** Identifie l'appelant : jeton de session (cookie ou en-tête) ou clé d'API. */
export async function authenticate(db: Db, request: Request): Promise<{ user: Principal; sessionId: string | null }> {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const cookie = request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  const token = bearer ?? cookie;
  if (!token) throw unauthenticated();
  // Un cookie part avec toute requête du navigateur : une écriture exige en plus un en-tête qu'un site tiers ne peut pas poser.
  if (!bearer && request.method !== 'GET' && request.headers.get('x-bidops') !== '1') throw new AppError(403, 'origine', 'Requête refusée : en-tête d’origine absent.');
  const hash = await sha256(token);
  if (token.startsWith('bok')) {
    const key = await db.one<{ id: string; userId: string }>(`update api_keys set last_used_at = now() where key_hash = $1 and revoked_at is null and (expires_at is null or expires_at > now()) returning id, user_id`, [hash]);
    const user = key && (await loadPrincipal(db, key.userId));
    if (!user) throw unauthenticated('Clé d’API inconnue, expirée ou révoquée.');
    return { user, sessionId: null };
  }
  const s = await db.one<{ id: string; userId: string; stale: boolean }>(`
    select id, user_id, last_seen_at < now() - interval '1 minute' as stale from sessions
    where id = $1 and revoked_at is null and expires_at > now() and last_seen_at > now() - make_interval(mins => $2)`, [hash, IDLE_MINUTES]);
  const user = s && (await loadPrincipal(db, s.userId));
  if (!s || !user) throw unauthenticated('Session expirée. Reconnectez-vous.');
  if (s.stale) await db.q(`update sessions set last_seen_at = now() where id = $1`, [s.id]);
  return { user, sessionId: s.id };
}
