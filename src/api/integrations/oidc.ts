/** OpenID Connect, flux « code » avec PKCE : découverte, échange du code, contrôle complet du jeton d'identité. */
import { AppError } from '../kernel/errors.ts';
import { remote, RemoteError } from './http.ts';

export interface Provider {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}
export interface Claims {
  sub: string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat?: number;
  nbf?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  preferred_username?: string;
  upn?: string;
  given_name?: string;
  family_name?: string;
  name?: string;
}
const refused = (m: string) => new AppError(401, 'connexion_unique', m);
const seen = new Map<string, { until: number; value: any }>();
async function cached<T>(key: string, minutes: number, load: () => Promise<T>): Promise<T> {
  const k = seen.get(key);
  if (k && k.until > Date.now()) return k.value;
  const value = await load();
  seen.set(key, { until: Date.now() + minutes * 60_000, value });
  return value;
}
const service = (net: typeof fetch) => remote({ name: 'Le fournisseur d’identité', net, auth: async () => ({}) });

export async function discover(net: typeof fetch, issuer: string, fresh = false): Promise<Provider> {
  const home = issuer.replace(/\/+$/, '');
  if (fresh) seen.delete(`oidc|${home}`);
  return cached(`oidc|${home}`, 60, async () => {
    const d = await service(net).call('GET', `${home}/.well-known/openid-configuration`);
    if (!d?.issuer || !d.authorization_endpoint || !d.token_endpoint || !d.jwks_uri)
      throw new RemoteError(200, 'Cette adresse ne décrit pas un fournisseur OpenID Connect.');
    if (d.issuer.replace(/\/+$/, '') !== home)
      throw new RemoteError(200, `Le fournisseur s’annonce sous une autre adresse : ${d.issuer}. Reprenez celle-ci.`);
    for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'])
      if (!/^https:\/\//.test(d[k])) throw new RemoteError(200, 'Le fournisseur propose une adresse sans chiffrement.');
    return { issuer: d.issuer, authorization_endpoint: d.authorization_endpoint, token_endpoint: d.token_endpoint, jwks_uri: d.jwks_uri };
  });
}
const b64url = (b: Uint8Array) =>
    btoa(String.fromCharCode(...b))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, ''),
  unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const challengeOf = async (verifier: string): Promise<string> =>
  b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
export function authorizeUrl(p: Provider, o: { clientId: string; redirect: string; state: string; nonce: string; challenge: string }): string {
  const u = new URL(p.authorization_endpoint);
  for (const [k, v] of Object.entries({
    client_id: o.clientId,
    response_type: 'code',
    redirect_uri: o.redirect,
    scope: 'openid profile email',
    state: o.state,
    nonce: o.nonce,
    code_challenge: o.challenge,
    code_challenge_method: 'S256',
    response_mode: 'query',
  }))
    u.searchParams.set(k, v);
  return u.toString();
}
const ALGORITHMS: Record<string, { key: any; verify: any }> = {
  RS256: { key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
  RS384: { key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
  RS512: { key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
  PS256: { key: { name: 'RSA-PSS', hash: 'SHA-256' }, verify: { name: 'RSA-PSS', saltLength: 32 } },
  ES256: { key: { name: 'ECDSA', namedCurve: 'P-256' }, verify: { name: 'ECDSA', hash: 'SHA-256' } },
};
/** Contrôle signature, émetteur, destinataire, dates et nonce. Un seul défaut suffit à refuser. */
export async function verifyIdToken(net: typeof fetch, p: Provider, token: string, o: { clientId: string; nonce: string }): Promise<Claims> {
  const [h, b, s] = token.split('.');
  let head: { alg: string; kid?: string }, claims: Claims;
  try {
    head = JSON.parse(new TextDecoder().decode(unb64(h!)));
    claims = JSON.parse(new TextDecoder().decode(unb64(b!)));
  } catch {
    throw refused('Le jeton d’identité est illisible.');
  }
  const alg = ALGORITHMS[head.alg];
  if (!alg || !s) throw refused('Le jeton d’identité n’est pas signé par un procédé accepté.');
  const keysOf = () =>
      cached(`jwks|${p.jwks_uri}`, 60, async () => ((await service(net).call('GET', p.jwks_uri))?.keys ?? []) as (JsonWebKey & { kid?: string })[]),
    pick = (keys: (JsonWebKey & { kid?: string })[]) =>
      keys.find((k) => (head.kid ? k.kid === head.kid : true) && (k.kty === 'EC') === head.alg.startsWith('ES'));
  let jwk = pick(await keysOf());
  // Les clés du fournisseur tournent : une clé inconnue se cherche une fois à la source.
  if (!jwk) {
    seen.delete(`jwks|${p.jwks_uri}`);
    jwk = pick(await keysOf());
  }
  if (!jwk) throw refused('La clé qui signe ce jeton n’est pas publiée par le fournisseur d’identité.');
  const key = await crypto.subtle.importKey('jwk', { ...jwk, alg: undefined, use: undefined, key_ops: undefined } as JsonWebKey, alg.key, false, [
    'verify',
  ]);
  if (!(await crypto.subtle.verify(alg.verify, key, unb64(s) as BufferSource, new TextEncoder().encode(`${h}.${b}`))))
    throw refused('La signature du jeton d’identité est fausse.');
  const now = Date.now() / 1000,
    skew = 300;
  if (claims.iss !== p.issuer) throw refused('Le jeton d’identité vient d’un autre émetteur.');
  if (![claims.aud].flat().includes(o.clientId)) throw refused('Le jeton d’identité est destiné à une autre application.');
  if (!claims.exp || claims.exp + skew < now || (claims.nbf ?? 0) - skew > now)
    throw refused('Le jeton d’identité a expiré, ou l’horloge du serveur est décalée.');
  if (claims.nonce !== o.nonce) throw refused('Le jeton d’identité ne correspond pas à cette demande.');
  if (!claims.sub) throw refused('Le jeton d’identité ne désigne personne.');
  return claims;
}
export async function exchange(
  net: typeof fetch,
  p: Provider,
  o: { clientId: string; secret: string; code: string; verifier: string; redirect: string },
): Promise<string> {
  const r = await service(net).call('POST', p.token_endpoint, {
    form: {
      grant_type: 'authorization_code',
      client_id: o.clientId,
      client_secret: o.secret,
      code: o.code,
      code_verifier: o.verifier,
      redirect_uri: o.redirect,
    },
  });
  if (typeof r?.id_token !== 'string') throw refused('Le fournisseur d’identité n’a pas rendu de jeton d’identité.');
  return r.id_token;
}
