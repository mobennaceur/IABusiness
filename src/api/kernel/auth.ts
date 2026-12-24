import type { PlatformPermission, PlatformRole } from '@shared/saas.ts';
import { PLATFORM_ROLES } from '@shared/saas.ts';
import { loadPrincipal, type Principal } from './access.ts';
import type { Core, Host } from './core.ts';
import { newToken, sha256 } from './crypto.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';
import { meter } from './tenancy.ts';

export const COOKIE = 'adjugo_session',
  PLATFORM_COOKIE = 'adjugo_plateforme',
  CSRF_HEADER = 'x-adjugo';
/** Début des clés d'API et des jetons d'exploitation : il les distingue d'une session sans rien révéler. */
export const API_KEY_PREFIX = 'adj',
  PLATFORM_PREFIX = 'plt';
export const SESSION_HOURS = 12,
  IDLE_MINUTES = 120;
const unauthenticated = (m = 'Connexion requise.') => new AppError(401, 'non_connecte', m);
const cookieOf = (r: Request, name: string) => r.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1];
/** Un cookie part avec toute requête du navigateur : une écriture exige en plus un en-tête qu'un site tiers ne peut pas poser. */
const sameOrigin = (r: Request) => {
  if (r.method !== 'GET' && r.headers.get(CSRF_HEADER) !== '1') throw new AppError(403, 'origine', 'Requête refusée : en-tête d’origine absent.');
};

export type SignInMethod = 'mot_de_passe' | 'connexion_unique' | 'demonstration' | 'invitation';
export async function openSession(
  db: Db,
  userId: string,
  request: Request,
  ip?: string,
  method: SignInMethod = 'mot_de_passe',
): Promise<{ token: string; expiresAt: string }> {
  const token = newToken(),
    expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString();
  await db.insert('sessions', {
    id: await sha256(token),
    userId,
    expiresAt,
    userAgent: request.headers.get('user-agent')?.slice(0, 200) ?? null,
    ip: ip ?? null,
    method,
  });
  await db.q(`update users set last_login_at = now(), failed_logins = 0, locked_until = null where id = $1`, [userId]);
  await meter(db, 'connexions');
  return { token, expiresAt };
}

export interface Identity {
  host: Host;
  user: Principal;
  sessionId: string | null;
  via: 'session' | 'cle';
}
/** Appels par clé d'API, comptés par entreprise et par minute. */
const calls = new Map<string, { n: number; until: number }>();
function throttle(host: Host): void {
  const max = host.tenant.quotas.appelsApiMinute,
    now = Date.now(),
    seen = calls.get(host.tenant.id);
  if (max === null) return;
  if (!seen || seen.until < now) {
    calls.set(host.tenant.id, { n: 1, until: now + 60_000 });
    return;
  }
  if (++seen.n > max) throw new AppError(429, 'debit', `Limite de ${max} appels par minute atteinte pour votre entreprise.`);
}

/** Identifie l'appelant : jeton de session (cookie ou en-tête) ou clé d'API. L'entreprise vient du jeton, jamais de la demande. */
export async function identify(core: Core, request: Request): Promise<Identity> {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1],
    token = bearer ?? cookieOf(request, COOKIE);
  if (!token || token.startsWith(PLATFORM_PREFIX)) throw unauthenticated();
  if (!bearer) sameOrigin(request);
  const hash = await sha256(token);
  if (token.startsWith(`${API_KEY_PREFIX}_`)) {
    const key = await core.platform.one<{ tenantId: string; userId: string }>(
      `update api_keys set last_used_at = now() where key_hash = $1 and revoked_at is null and (expires_at is null or expires_at > now()) returning tenant_id, user_id`,
      [hash],
    );
    const host = key && (await core.at(key.tenantId)),
      user = host && (await loadPrincipal(host.db, key.userId));
    if (!host || !user) throw unauthenticated('Clé d’API inconnue, expirée ou révoquée.');
    if (!host.tenant.features.has('api')) throw new AppError(403, 'fonction', 'L’accès par API n’est pas ouvert pour votre entreprise.');
    throttle(host);
    await meter(host.db, 'appels_api');
    return { host, user, sessionId: null, via: 'cle' };
  }
  const s = await core.platform.one<{ id: string; tenantId: string; userId: string; method: SignInMethod; stale: boolean }>(
    `
    select id, tenant_id, user_id, method, last_seen_at < now() - interval '1 minute' as stale from sessions
    where id = $1 and revoked_at is null and expires_at > now() and last_seen_at > now() - make_interval(mins => $2)`,
    [hash, IDLE_MINUTES],
  );
  const host = s && (await core.at(s.tenantId)),
    user = host && (await loadPrincipal(host.db, s.userId));
  if (!s || !host || !user) throw unauthenticated('Session expirée. Reconnectez-vous.');
  if (s.stale) await core.platform.q(`update sessions set last_seen_at = now() where id = $1`, [s.id]);
  // L'annuaire de l'entreprise a sa propre règle, et un compte de démonstration n'a pas de mot de passe à protéger.
  if (s.method === 'connexion_unique' || s.method === 'demonstration') user.mustEnrol = false;
  return { host, user, sessionId: s.id, via: 'session' };
}

/* ---------- Exploitation de la plateforme ---------- */
export interface Operator {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: PlatformRole;
  permissions: Set<PlatformPermission>;
  mustChangePassword: boolean;
}
export async function openPlatformSession(db: Db, userId: string, request: Request, ip?: string): Promise<{ token: string; expiresAt: string }> {
  const token = `${PLATFORM_PREFIX}${newToken()}`,
    expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString();
  await db.insert('platform_sessions', {
    id: await sha256(token),
    userId,
    expiresAt,
    userAgent: request.headers.get('user-agent')?.slice(0, 200) ?? null,
    ip: ip ?? null,
  });
  await db.q(`update platform_users set last_login_at = now(), failed_logins = 0, locked_until = null where id = $1`, [userId]);
  return { token, expiresAt };
}
export async function identifyOperator(core: Core, request: Request): Promise<{ operator: Operator; sessionId: string }> {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1],
    token = bearer ?? cookieOf(request, PLATFORM_COOKIE);
  if (!token?.startsWith(PLATFORM_PREFIX)) throw unauthenticated();
  if (!bearer) sameOrigin(request);
  const u = await core.platform.one<any>(
    `select s.id as session_id, s.last_seen_at < now() - interval '1 minute' as stale, u.id, u.email, u.first_name, u.last_name, u.role, u.must_change_password from platform_sessions s join platform_users u on u.id = s.user_id and u.active
    where s.id = $1 and s.revoked_at is null and s.expires_at > now() and s.last_seen_at > now() - make_interval(mins => $2)`,
    [await sha256(token), IDLE_MINUTES],
  );
  if (!u) throw unauthenticated('Session expirée. Reconnectez-vous.');
  if (u.stale) await core.platform.q(`update platform_sessions set last_seen_at = now() where id = $1`, [u.sessionId]);
  return {
    sessionId: u.sessionId,
    operator: {
      id: u.id,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      role: u.role,
      mustChangePassword: u.mustChangePassword,
      permissions: new Set(PLATFORM_ROLES[u.role as PlatformRole].permissions),
    },
  };
}
