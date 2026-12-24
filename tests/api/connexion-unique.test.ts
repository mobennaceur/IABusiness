/** Connexion unique face à un faux fournisseur OpenID Connect qui signe pour de vrai. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { generateKeyPairSync, randomBytes, sign as rsa, type KeyObject } from 'node:crypto';
import type { Client } from '../../src/api/client.ts';
import { openVault } from '../../src/api/kernel/vault.ts';
import { hashPassword } from '../../src/api/kernel/crypto.ts';
import { accountLink } from '../../src/api/modules/session.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { fakeNet } from '../doubles.ts';

const ISS = 'https://annuaire.exemple/v2',
  good = generateKeyPairSync('rsa', { modulusLength: 2048 }),
  bad = generateKeyPairSync('rsa', { modulusLength: 2048 }),
  b64 = (x: unknown) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
let b: Bench,
  admin: Client,
  claims: Record<string, unknown> = {},
  key: KeyObject = good.privateKey,
  nonce = '',
  head: Record<string, unknown> = {};
const jwt = () => {
  const text = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: ISS, aud: 'appli', exp: Math.floor(Date.now() / 1000) + 600, sub: 'oid-1', nonce, ...claims })}`;
  return `${text}.${rsa('sha256', Buffer.from(text), key).toString('base64url')}`;
};
const far = fakeNet([
  [
    'GET',
    /openid-configuration$/,
    () => ({ issuer: ISS, authorization_endpoint: `${ISS}/authorize`, token_endpoint: `${ISS}/token`, jwks_uri: `${ISS}/keys` }),
  ],
  ['GET', /\/keys$/, () => ({ keys: [{ ...(good.publicKey.export({ format: 'jwk' }) as object), kid: 'k1', use: 'sig', alg: 'RS256' }] })],
  ['POST', /\/token$/, () => ({ id_token: jwt(), access_token: 'x' })],
]);
const settings = {
  active: true,
  issuer: ISS,
  clientId: 'appli',
  secret: 'secret-idp',
  domains: ['orvelane.exemple'],
  create: false,
  roleId: null,
  licensed: false,
  required: false,
};
beforeAll(async () => {
  b = await bench({ core: { net: far.net, vault: await openVault(randomBytes(32).toString('base64')), origin: 'https://adjugo.exemple' } });
  admin = await b.as('Noël');
});
afterAll(() => b.close());
/** Un aller-retour complet, avec le cookie du navigateur. */
async function trip(o: { cookie?: boolean; tenant?: string } = {}): Promise<{ location: string; session: string | null }> {
  const r = await b.api.request('http://adjugo.local/api/session/unique', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: o.tenant ?? 'orvelane' }),
    }),
    url = new URL(((await r.json()) as any).url),
    held = r.headers.get('set-cookie')!.split(';')[0]!;
  nonce = (claims.nonce as string) ?? url.searchParams.get('nonce')!;
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(r.headers.get('set-cookie')).toContain('HttpOnly');
  const back = await b.api.request(`http://adjugo.local/api/session/unique/retour?code=abc&state=${url.searchParams.get('state')}`, {
    headers: o.cookie === false ? {} : { cookie: held },
  });
  expect(back.status).toBe(302);
  return {
    location: decodeURIComponent(back.headers.get('location')!),
    session: back.headers.get('set-cookie')?.match(/adjugo_session=([^;]+)/)?.[1] ?? null,
  };
}

it('n’ouvre rien tant qu’elle n’est pas réglée, et vérifie le fournisseur avant de s’activer', async () => {
  expect((await b.api.request('http://adjugo.local/api/session/entreprises/orvelane')).status).toBe(404);
  expect((await refusal(admin.put('/admin/connexion-unique', { ...settings, secret: null }))).message).toContain('secret');
  await admin.put('/admin/connexion-unique', settings);
  const shown = await admin.get<any>('/admin/connexion-unique');
  expect(shown).toMatchObject({ active: true, hasSecret: true, redirect: 'https://adjugo.exemple/api/session/unique/retour' });
  expect(JSON.stringify(shown)).not.toContain('secret-idp');
  expect((await b.api.request('http://adjugo.local/api/session/entreprises/orvelane')).status).toBe(200);
  expect((await refusal((await b.as('Lacaze')).get('/admin/connexion-unique'))).status).toBe(403);
});
it('connecte la personne reconnue par son adresse, puis par son identifiant même si son adresse change', async () => {
  const u = b.people.find((p) => p.lastName === 'Lacaze');
  claims = { email: u.email.toUpperCase() };
  const r = await trip();
  expect(r.location).toBe('https://adjugo.exemple/#/');
  expect(r.session).toBeTruthy();
  const me = await b.api.request('http://adjugo.local/api/moi', { headers: { cookie: `adjugo_session=${r.session}` } });
  expect(((await me.json()) as any).id).toBe(u.id);
  expect(far.calls.find((c) => c.path.endsWith('/token'))!.body.code_verifier.length).toBeGreaterThan(42);
  claims = { email: 'nouvelle.adresse@orvelane.exemple' };
  expect((await trip()).session).toBeTruthy();
  expect((await b.db.one<any>(`select sso_subject from users where id = $1`, [u.id]))!.ssoSubject).toBe(`${ISS}|oid-1`);
  expect((await b.db.one<any>(`select method from sessions where user_id = $1 order by created_at desc limit 1`, [u.id]))!.method).toBe(
    'connexion_unique',
  );
});
it('refuse un jeton falsifié, périmé, destiné à d’autres ou rejoué', async () => {
  const u = b.people.find((p) => p.lastName === 'Lacaze'),
    base = { email: u.email },
    no = async (set: () => void, text: string, o?: { cookie?: boolean }) => {
      claims = base;
      key = good.privateKey;
      head = {};
      set();
      const r = await trip(o);
      expect(r.session, text).toBeNull();
      expect(r.location).toContain(text);
    };
  await no(() => {
    key = bad.privateKey;
  }, 'signature');
  await no(() => {
    head = { alg: 'none' };
  }, 'procédé accepté');
  await no(() => {
    head = { kid: 'inconnue' };
  }, 'pas publiée');
  await no(() => {
    claims = { ...base, exp: 1 };
  }, 'expiré');
  await no(() => {
    claims = { ...base, aud: 'autre' };
  }, 'autre application');
  await no(() => {
    claims = { ...base, iss: 'https://pirate.exemple' };
  }, 'autre émetteur');
  await no(() => {
    claims = { ...base, nonce: 'ancien' };
  }, 'ne correspond pas');
  await no(() => {}, 'autre navigateur', { cookie: false });
  key = good.privateKey;
  head = {};
});
it('refuse un domaine étranger, une adresse non vérifiée et un compte absent, puis ouvre un compte si le réglage le permet', async () => {
  claims = { sub: 'oid-2', email: 'x@ailleurs.exemple' };
  expect((await trip()).location).toContain('n’est pas autorisé');
  claims = { sub: 'oid-2', email: 'nina.poret@orvelane.exemple', email_verified: false };
  expect((await trip()).location).toContain('adresse vérifiée');
  claims = { sub: 'oid-2', email: 'nina.poret@orvelane.exemple', given_name: 'Nina', family_name: 'Poret' };
  expect((await trip()).location).toContain('Aucun compte');
  const roles = await b.db.q<any>(`select id, key from roles`),
    id = (k: string) => roles.find((r) => r.key === k).id;
  expect(
    (await refusal(admin.put('/admin/connexion-unique', { ...settings, secret: undefined, create: true, roleId: id('administrateur') }))).message,
  ).toContain('administration');
  await admin.put('/admin/connexion-unique', { ...settings, secret: undefined, create: true, roleId: id('contributeur') });
  expect((await trip()).location).toContain('motif=licence');
  expect(await b.db.one(`select first_name, licensed, password_hash from users where email = 'nina.poret@orvelane.exemple'`)).toMatchObject({
    firstName: 'Nina',
    licensed: false,
    passwordHash: null,
  });
});
it('ferme le mot de passe quand l’entreprise le demande, sauf aux administrateurs de la sécurité', async () => {
  const pass = async (last: string) => {
    const u = b.people.find((p) => p.lastName === last);
    await b.db.update('users', u.id, { passwordHash: await hashPassword('Mot-de-passe-1234'), mustChangePassword: false });
    return b.api.request('http://adjugo.local/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: u.email, password: 'Mot-de-passe-1234' }),
    });
  };
  expect((await pass('Bertin')).status).toBe(200);
  await admin.put('/admin/connexion-unique', { ...settings, secret: undefined, required: true });
  const r = await pass('Bertin');
  expect(r.status).toBe(403);
  expect(await r.json()).toMatchObject({ code: 'connexion_unique', details: { tenant: 'orvelane' } });
  expect((await pass('Noël')).status).toBe(200);
});
it('applique la même règle aux liens reçus, aux comptes créés et aux réinitialisations', async () => {
  const diallo = b.people.find((p) => p.lastName === 'Diallo'),
    link = (await accountLink(b.core, b.db, diallo.id, 'reinitialisation', null)).split('/').at(-1)!,
    roles = await b.db.q<any>(`select id, key from roles`),
    role = roles.find((r) => r.key === 'contributeur').id;
  await admin.put('/admin/connexion-unique', { ...settings, secret: undefined, required: true });
  const read = await b.api.request(`http://adjugo.local/api/session/liens/${link}`);
  expect(read.status).toBe(403);
  expect(await read.json()).toMatchObject({ code: 'connexion_unique', details: { tenant: 'orvelane' } });
  expect(
    (
      await b.api.request(`http://adjugo.local/api/session/liens/${link}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: 'Un-autre-secret-4821' }),
      })
    ).status,
  ).toBe(403);
  const made = await admin.post<any>('/admin/utilisateurs', {
    email: 'lea.morin@orvelane.exemple',
    firstName: 'Léa',
    lastName: 'Morin',
    jobTitle: null,
    divisionId: null,
    activityId: null,
    roleIds: [role],
    invite: false,
  });
  expect(made).toMatchObject({ directory: true, link: 'https://adjugo.exemple/#/connexion/orvelane' });
  expect(made.password).toBeUndefined();
  expect((await refusal(admin.post(`/admin/utilisateurs/${diallo.id}/mot-de-passe`))).message).toContain('annuaire');
});
