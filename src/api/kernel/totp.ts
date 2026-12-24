/** Codes à usage unique de la double authentification (RFC 6238, pas de 30 secondes, SHA-1, six chiffres), compatibles avec les applications courantes. */
import type { Core } from './core.ts';
import { newToken, sha256 } from './crypto.ts';
import type { Db } from './db.ts';
import { reveal } from './vault.ts';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = (): string => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => B32[b & 31]).join('');
function decode(secret: string): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  let bits = 0,
    value = 0;
  for (const c of secret.toUpperCase().replace(/=+$/, '')) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 255);
    }
  }
  return new Uint8Array(out);
}
export async function totpAt(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']),
    counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter.buffer as ArrayBuffer)),
    o = h[19]! & 15;
  return String((((h[o]! & 127) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!) % 1_000_000).padStart(6, '0');
}
/**
 * Pas de temps auquel correspond un code, ou rien s'il est refusé. Le pas courant, le précédent et le suivant sont admis : une horloge de
 * téléphone dérive de quelques secondes. `after` est le dernier pas employé : un code lu par-dessus l'épaule ne sert pas une seconde fois.
 */
export async function matchTotp(secret: string, code: string, after = 0, now = Date.now()): Promise<number | null> {
  const wanted = code.replace(/\s/g, ''),
    step = Math.floor(now / 30_000);
  if (!/^\d{6}$/.test(wanted)) return null;
  let found: number | null = null;
  for (const s of [step - 1, step, step + 1]) if (s > after && (await totpAt(secret, s)) === wanted) found = s;
  return found;
}
export const totpUri = (issuer: string, account: string, secret: string): string =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
/** Second facteur d'un compte, d'entreprise ou d'exploitation : code de l'application, ou l'un des codes de secours, qui ne sert alors qu'une fois. */
export async function checkFactor(
  core: Core,
  db: Db,
  table: 'users' | 'platform_users',
  u: { id: string; totpSecret: string; totpStep: number | string; recoveryCodes: string[] },
  code: string,
): Promise<boolean> {
  const key = await reveal(core, u.totpSecret),
    step = key && (await matchTotp(key, code, Number(u.totpStep)));
  if (step) return !!(await db.one(`update ${table} set totp_step = $2 where id = $1 and totp_step < $2 returning id`, [u.id, step]));
  const hash = await sha256(code.trim().toLowerCase());
  return !!(await db.one(`update ${table} set recovery_codes = recovery_codes - $2::text where id = $1 and recovery_codes ? $2 returning id`, [
    u.id,
    hash,
  ]));
}
/** Dix codes de secours, montrés une fois ; seules leurs empreintes sont gardées. */
export async function newRecoveryCodes(): Promise<{ codes: string[]; hashes: string[] }> {
  const codes = Array.from({ length: 10 }, () => {
    const t = newToken().slice(0, 10);
    return `${t.slice(0, 5)}-${t.slice(5)}`;
  });
  return { codes, hashes: await Promise.all(codes.map((c) => sha256(c))) };
}
