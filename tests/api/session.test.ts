/** Connexion, verrouillage, sessions, clés d'API, comptes et rôles. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { client } from '../../src/api/client.ts';
import { hashPassword } from '../../src/api/kernel/crypto.ts';
import { verifyJournal } from '../../src/api/kernel/journal.ts';
import { newTotpSecret, totpAt } from '../../src/api/kernel/totp.ts';
import { keep, openVault, renewSecrets } from '../../src/api/kernel/vault.ts';
import { provisionTenant } from '../../src/api/modules/platform/provision.ts';
import { accountLink } from '../../src/api/modules/session.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench;
const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  b.api.request(`http://adjugo.local/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const login = (email: string, password: string) => post('/session', { email, password }),
  GOOD = 'Chemin-de-ronde-47';
beforeAll(async () => {
  b = await bench();
  await b.db.q(`update users set password_hash = $1 where last_name in ('Perrin', 'Leclerc')`, [await hashPassword(GOOD)]);
});
afterAll(() => b.close());
const mail = (n: string) => b.people.find((p) => p.lastName === n)!.email as string;

it('ouvre une session par mot de passe dans un cookie inaccessible aux scripts', async () => {
  const r = await login(mail('Perrin').toUpperCase(), GOOD),
    cookie = r.headers.get('set-cookie')!;
  expect(r.status).toBe(200);
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Strict/);
  expect(await r.json()).not.toHaveProperty('token');
  const token = cookie.match(/adjugo_session=([^;]+)/)![1]!,
    row = await b.db.one<any>(`select id from sessions order by created_at desc limit 1`);
  expect(row!.id).not.toContain(token); // seule l'empreinte du jeton est gardée
  expect((await login(mail('Perrin'), GOOD)).headers.get('set-cookie')).not.toBe(cookie);
});
it('répond de la même façon à un compte inconnu et à un mauvais mot de passe', async () => {
  const [a, z] = [await login('personne@orvelane.exemple', GOOD), await login(mail('Perrin'), 'faux')];
  expect([a.status, z.status]).toEqual([401, 401]);
  expect(await a.json()).toEqual(await z.json());
});
it('verrouille le compte après cinq échecs, même avec le bon mot de passe ensuite', async () => {
  for (let i = 0; i < 5; i++) expect((await login(mail('Leclerc'), `faux-${i}`)).status).toBe(401);
  // La réponse ne dit pas que le compte est verrouillé : elle ne distingue pas non plus une adresse inconnue.
  expect((await login(mail('Leclerc'), GOOD)).status).toBe(401);
  expect((await b.db.one<any>(`select count(*)::int as n from audit_log where action = 'verrouiller'`))!.n).toBe(1);
  await b.db.q(`update users set locked_until = now() - interval '1 second' where last_name = 'Leclerc'`);
  expect((await login(mail('Leclerc'), GOOD)).status).toBe(200);
});
it('compte les échecs de chaque compte quand une adresse existe dans deux entreprises', async () => {
  const other = await provisionTenant(b.core, { id: 'org_homonyme', name: 'Autre entreprise', slug: 'autre', status: 'active' }),
    address = mail('Roy'),
    here = () => b.db.one<any>(`select failed_logins, locked_until > now() as locked from users where lower(email) = $1`, [address]);
  await b.db.q(`update users set password_hash = $1 where last_name = 'Roy'`, [await hashPassword(GOOD)]);
  await other.host.db.insert('users', {
    id: 'usr_homonyme',
    email: address,
    firstName: 'Homonyme',
    lastName: 'Roy',
    passwordHash: await hashPassword('Autre-secret-valable-9'),
  });
  await login(address, 'faux');
  expect((await here())!.failedLogins).toBe(1);
  expect((await login(address, 'Autre-secret-valable-9')).status).toBe(200);
  expect((await here())!.failedLogins).toBe(1); // un mot de passe juste ailleurs n'est pas un échec
  for (let i = 0; i < 4; i++) await login(address, 'faux');
  expect((await here())!.locked).toBe(true);
  expect((await login(address, GOOD)).status).toBe(401);
});
it('ferme une session inactive depuis deux heures ou âgée de douze', async () => {
  const c = await b.as('Mercier');
  expect(await c.get('/moi')).toBeTruthy();
  await b.db.q(`update sessions set last_seen_at = now() - interval '3 hours' where user_id = $1`, [
    b.people.find((p) => p.lastName === 'Mercier')!.id,
  ]);
  expect((await refusal(c.get('/moi'))).code).toBe('non_connecte');
});
it('refuse les mots de passe faibles et ferme les autres sessions au changement', async () => {
  const token = async () => (await login(mail('Perrin'), GOOD)).headers.get('set-cookie')!.match(/adjugo_session=([^;]+)/)![1]!,
    one = client(b.api, await token()),
    two = client(b.api, await token());
  for (const next of ['court', 'aaaaaaaaaaaaaaaa', 'motdepasse12345'])
    expect((await refusal(one.put('/moi/mot-de-passe', { current: GOOD, next }))).status, next).toBe(400);
  expect((await refusal(one.put('/moi/mot-de-passe', { current: 'faux', next: 'Passerelle-du-nord-9' }))).status).toBe(400);
  await one.put('/moi/mot-de-passe', { current: GOOD, next: 'Passerelle-du-nord-9' });
  expect(await one.get('/moi')).toBeTruthy();
  expect((await refusal(two.get('/moi'))).status).toBe(401);
});
it('demande un second facteur : clé au coffre, code à usage unique, secours, puis obligation pour toute l’entreprise', async () => {
  await b.db.q(`update users set password_hash = $1 where last_name in ('Bertin', 'Diallo')`, [await hashPassword(GOOD)]);
  const enter = async (n: string, code?: string) => {
      const r = await post('/session', { email: mail(n), password: GOOD, ...(code ? { code } : {}) });
      return {
        status: r.status,
        body: (await r.json()) as any,
        c: client(b.api, r.headers.get('set-cookie')?.match(/adjugo_session=([^;]+)/)?.[1] ?? ''),
      };
    },
    step = () => Math.floor(Date.now() / 30_000);
  const one = await enter('Bertin'),
    { secret } = await one.c.post<any>('/moi/second-facteur', { password: GOOD }),
    held = async (n: string) => (await b.db.one<any>(`select totp_secret from users where last_name = $1`, [n]))!.totpSecret as string;
  expect(await held('Bertin')).toMatch(/^v1:/);
  expect(await held('Bertin')).not.toContain(secret);
  expect((await refusal(one.c.post('/moi/second-facteur/confirmation', { code: '000000' }))).message).toContain('Code incorrect');
  const { codes } = await one.c.post<any>('/moi/second-facteur/confirmation', { code: await totpAt(secret, step()) });
  expect(codes).toHaveLength(10);
  expect((await enter('Bertin')).body).toEqual({ secondFactor: true });
  expect((await enter('Bertin', await totpAt(secret, step()))).status).toBe(401); // le code qui a servi à l'activation est déjà employé
  expect((await enter('Bertin', await totpAt(secret, step() + 1))).status).toBe(200);
  expect((await enter('Bertin', codes[0].toUpperCase())).status).toBe(200);
  expect((await enter('Bertin', codes[0])).status).toBe(401);
  // Obligation : la personne connectée n'avance plus avant de l'avoir activée ; l'annuaire et les clés d'API ne sont pas concernés.
  const other = await enter('Diallo'),
    admin = await b.as('Noël');
  expect(await other.c.get('/notifications')).toBeInstanceOf(Array);
  await admin.put('/admin/reglages/acces', { secondFacteur: 'obligatoire' });
  expect(await refusal(other.c.get('/notifications'))).toMatchObject({ status: 403, code: 'second_facteur_a_activer' });
  expect(await other.c.get('/moi')).toMatchObject({ mustEnrol: true, factorImposed: true });
  expect((await refusal(one.c.del('/moi/second-facteur', { password: GOOD }))).message).toContain('impose');
  const again = await other.c.post<any>('/moi/second-facteur', { password: GOOD });
  await other.c.post('/moi/second-facteur/confirmation', { code: await totpAt(again.secret, step()) });
  expect(await other.c.get('/notifications')).toBeInstanceOf(Array);
  expect(await admin.get('/notifications')).toBeInstanceOf(Array);
  // Remplacement de la clé du coffre : tout repasse sous la nouvelle, et la première ne sert plus.
  const old = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
    next = randomBytes(32).toString('base64'),
    before = await held('Diallo');
  expect(await renewSecrets({ ...b.core, vault: await openVault(next, old), at: b.core.at })).toMatchObject({ renewed: 2, lost: 0 });
  expect(await held('Diallo')).not.toBe(before);
  expect(await (await openVault(next)).open(await held('Diallo'))).toBe(again.secret);
  expect(await renewSecrets({ ...b.core, vault: await openVault(old), at: b.core.at })).toMatchObject({ renewed: 0, lost: 2 });
  await admin.put('/admin/reglages/acces', { secondFacteur: 'libre' });
});
it('ne laisse un lien reçu par courriel contourner ni le second facteur, ni la licence, ni le verrou', async () => {
  const montel = b.people.find((p) => p.lastName === 'Montel')!,
    link = async (id: string) => (await accountLink(b.core, b.db, id, 'reinitialisation', null)).split('/').at(-1)!,
    step = () => Math.floor(Date.now() / 30_000),
    secret = newTotpSecret();
  await b.db.update('users', montel.id, {
    passwordHash: await hashPassword(GOOD),
    totpSecret: await keep(b.core, secret),
    totpConfirmedAt: new Date().toISOString(),
    totpStep: 0,
    recoveryCodes: [],
  });
  const key = await link(montel.id);
  expect(await (await b.api.request(`http://adjugo.local/api/session/liens/${key}`)).json()).toMatchObject({ secondFactor: true });
  const next = 'Un-autre-secret-4821',
    bare = await post(`/session/liens/${key}`, { password: next });
  expect(bare.status).toBe(401);
  expect(await bare.json()).toMatchObject({ code: 'code' });
  expect(bare.headers.get('set-cookie')).toBeNull();
  expect((await post(`/session/liens/${key}`, { password: next, code: '000000' })).status).toBe(401);
  expect((await post(`/session/liens/${key}`, { password: next, code: await totpAt(secret, step()) })).status).toBe(200); // le lien a servi une fois, avec le bon code
  for (let i = 0; i < 5; i++) await post(`/session/liens/${await link(montel.id)}`, { password: next, code: '000000' });
  const shut = await post(`/session/liens/${await link(montel.id)}`, { password: next, code: await totpAt(secret, step() + 1) });
  expect(await shut.json()).toMatchObject({ code: 'verrouille' });
  // Réinitialisation par un administrateur : la seule façon de retirer le second facteur de quelqu'un, dite et journalisée.
  const admin = await b.as('Noël'),
    { password } = await admin.post<any>(`/admin/utilisateurs/${montel.id}/mot-de-passe`),
    r = await post('/session', { email: montel.email, password });
  expect(r.status).toBe(200);
  expect(await r.json()).not.toHaveProperty('secondFactor');
  expect(
    (await b.db.one<any>(`select summary from audit_log where object_id = $1 and action = 'mot_de_passe' order by seq desc limit 1`, [montel.id]))!
      .summary,
  ).toContain('second facteur retiré');
  await b.db.update('users', montel.id, { licensed: false });
  const none = await b.api.request(`http://adjugo.local/api/session/liens/${await link(montel.id)}`);
  expect(none.status).toBe(403);
  expect(await none.json()).toMatchObject({ code: 'licence' });
  await b.db.update('users', montel.id, { licensed: true });
});
it('fait agir une clé d’API avec les droits de son compte, jusqu’à sa révocation', async () => {
  const admin = await b.as('Noël'),
    { id, key } = await admin.post<any>('/admin/cles', {
      name: 'Tableau de bord externe',
      userId: b.people.find((p) => p.lastName === 'Fontaine')!.id,
      days: 30,
    }),
    k = client(b.api, key);
  expect(key).toMatch(/^adj_/);
  expect((await k.get<any>('/moi')).lastName).toBe('Fontaine');
  expect((await refusal(k.get('/admin/journal'))).status).toBe(403);
  expect(JSON.stringify(await admin.get('/admin/cles'))).not.toContain(key);
  expect(
    (await (await b.as('Fontaine')).get<any[]>('/notifications')).some((n) => /agit en votre nom/.test(n.title)),
    'le titulaire est prévenu',
  ).toBe(true);
  await admin.del(`/admin/cles/${id}`);
  expect((await refusal(k.get('/moi'))).status).toBe(401);
});
it('crée un rôle sur mesure dont l’effet est immédiat, sans permettre de s’accorder des droits', async () => {
  const admin = await b.as('Noël'),
    c = await b.as('Vidal'),
    me = b.people.find((p) => p.lastName === 'Vidal')!,
    { id } = await admin.post<any>('/admin/roles', { name: 'Lecteur du portefeuille', permissions: ['affaire.voir.toutes', 'client.voir'] }),
    own = (await b.db.q<any>(`select role_id from user_roles where user_id = $1`, [me.id])).map((r) => r.roleId);
  const before = (await c.get<any[]>('/affaires?portee=toutes&etat=toutes')).length;
  await admin.patch(`/admin/utilisateurs/${me.id}`, { roleIds: [...own, id] });
  const list = await c.get<any[]>('/affaires?portee=toutes&etat=toutes');
  expect(list.length).toBeGreaterThan(before);
  expect(list.some((a) => a.confidentiality === 'restreinte')).toBe(false);
  expect((await refusal(c.patch(`/affaires/${list[0].id}`, { name: 'Modification interdite' }))).status).toBe(403);
  expect((await refusal(admin.patch(`/admin/utilisateurs/${b.people.find((p) => p.lastName === 'Noël')!.id}`, { roleIds: [id] }))).status).toBe(409);
  expect((await refusal(admin.del(`/admin/roles/${id}`))).status).toBe(409);
  // Élargir un rôle que l'on porte revient à s'accorder des droits.
  const mine = (await b.db.one<any>(`select id, permissions from roles where key = 'administrateur'`))!,
    wider = await refusal(admin.patch(`/admin/roles/${mine.id}`, { permissions: [...mine.permissions, 'affaire.voir.toutes'] }));
  expect(wider.status).toBe(409);
  expect(wider.message).toContain('Vous portez ce rôle');
});
it('ne laisse jamais l’application sans administrateur', async () => {
  const admin = await b.as('Noël'),
    role = await b.db.one<any>(`select id, permissions from roles where key = 'administrateur'`);
  const r = await refusal(admin.patch(`/admin/roles/${role!.id}`, { permissions: ['client.voir'] }));
  expect(r.status).toBe(409);
  expect((await b.db.one<any>(`select permissions from roles where id = $1`, [role!.id]))!.permissions).toEqual(role!.permissions);
});
it('désactive un compte et coupe ses sessions aussitôt', async () => {
  const admin = await b.as('Noël'),
    c = await b.as('Roy');
  await c.get('/moi');
  await admin.patch(`/admin/utilisateurs/${b.people.find((p) => p.lastName === 'Roy')!.id}`, { active: false });
  expect((await refusal(c.get('/moi'))).status).toBe(401);
});
it('tient un journal chaîné : ni modification ni retrait, et toute altération forcée se voit', async () => {
  const admin = await b.as('Noël'),
    ok = await admin.get<any>('/admin/journal/integrite');
  expect(ok.valid).toBe(true);
  expect(ok.entries).toBeGreaterThan(100);
  const { n, last } = (await b.db.one<any>(`select count(*)::int as n, max(seq)::int as last from audit_log`))!;
  expect(last, 'numérotation sans trou').toBe(n);
  await expect(b.db.q(`update audit_log set summary = 'effacé' where seq = 5`)).rejects.toThrow(/ne se modifie pas/);
  await expect(b.db.q(`delete from audit_log where seq = 5`)).rejects.toThrow(/ne se modifie pas/);
  await b.db.tx(async (t) => {
    await t.q(`select set_config('app.reprise', 'oui', true)`);
    await t.q(`update audit_log set summary = 'effacé' where seq = 5`);
  });
  expect(await verifyJournal(b.db)).toMatchObject({ valid: false, brokenAt: 5 });
});
it('n’ouvre un essai qu’une fois l’adresse confirmée', async () => {
  const sent: any[] = [],
    mail_ = b.core.mail;
  b.core.mail = {
    ready: true,
    send: async (m: any) => {
      sent.push(m);
    },
  } as any;
  const count = async () => (await b.root.one<any>(`select count(*)::int as n from tenants`))!.n,
    post = (p: string, body: any) => b.anonymous.raw('POST', p, body);
  const ask = { company: 'Atelier <b>Vermeil</b>', firstName: 'Lou', lastName: 'Marchand', email: 'Lou.Marchand@vermeil.exemple', accept: true };
  expect((await post('/inscription', ask)).status).toBe(404);
  await b.root.q(
    `insert into platform_settings (key, value) values ('inscription', '{"open": true}') on conflict (key) do update set value = excluded.value`,
  );
  const before = await count();
  expect((await post('/inscription', ask)).status).toBe(200);
  expect(await count(), 'aucune entreprise avant la confirmation').toBe(before);
  // Le message ne reprend rien de ce qui a été saisi : le formulaire ne doit pas servir à écrire à n'importe qui.
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe('lou.marchand@vermeil.exemple');
  expect(sent[0].text + sent[0].html).not.toMatch(/Vermeil<|Lou |Marchand,/);
  await post('/inscription', ask);
  expect(sent, 'une seule demande par adresse en dix minutes').toHaveLength(1);
  const token = sent[0].text.match(/inscription\/(\S+)/)![1];
  expect(await (await b.anonymous.raw('GET', `/inscription/${token}`)).json()).toMatchObject({
    company: ask.company,
    email: 'lou.marchand@vermeil.exemple',
  });
  expect((await b.anonymous.raw('GET', '/inscription/inconnu')).status).toBe(410);
  expect((await post(`/inscription/${token}`, { password: 'court' })).status).toBe(400);
  const r = await post(`/inscription/${token}`, { password: 'Vitrine-claire-du-soir-7' });
  expect(r.status).toBe(200);
  expect(r.headers.get('set-cookie')).toContain('adjugo_session=');
  expect(await count()).toBe(before + 1);
  expect((await post(`/inscription/${token}`, { password: 'Vitrine-claire-du-soir-7' })).status).toBe(410);
  expect((await login('lou.marchand@vermeil.exemple', 'Vitrine-claire-du-soir-7')).status).toBe(200);
  b.core.mail = mail_;
});
