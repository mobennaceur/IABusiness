/** Hôte serveur : démarrage réel d'un processus, fichiers statiques, en-têtes, limites, arrêt et reprise. */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const PORT = 18_000 + (process.pid % 2000),
  URL_ = `http://127.0.0.1:${PORT}`,
  ADMIN = { email: 'admin@cabinet.exemple', password: 'Rive-gauche-du-canal-31' };
let dir: string,
  child: ChildProcess,
  out = '';
const start = async (env: Record<string, string> = {}) => {
  out = '';
  child = spawn(process.execPath, ['--import', 'tsx', 'src/hosts/node/server.ts'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      ADJUGO_DATA: dir,
      ADJUGO_FILES: join(dir, 'fichiers'),
      DATABASE_URL: '',
      ANTHROPIC_API_KEY: '',
      ADJUGO_DEMO: '0',
      ADJUGO_ORGANISATION: 'Cabinet du Canal',
      ADJUGO_ADMIN_EMAIL: ADMIN.email,
      ADJUGO_ADMIN_PASSWORD: ADMIN.password,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout!.on('data', (x) => {
    out += x;
  });
  child.stderr!.on('data', (x) => {
    out += x;
  });
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) return false;
    if (
      await fetch(`${URL_}/sante`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Le serveur n’a pas démarré : ${out}`);
};
const stop = () =>
  new Promise<number | null>((ok) => {
    child.once('exit', ok);
    child.kill('SIGTERM');
  });
const login = (password = ADMIN.password, headers: Record<string, string> = {}) =>
  fetch(`${URL_}/api/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ email: ADMIN.email, password }),
  });
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'adjugo-'));
});
afterAll(async () => {
  if (child?.exitCode === null) await stop();
  await rm(dir, { recursive: true, force: true });
});

it('refuse de démarrer avec un mot de passe administrateur trop faible', async () => {
  expect(await start({ ADJUGO_ADMIN_PASSWORD: 'admin' })).toBe(false);
  expect(out).toContain('ADJUGO_ADMIN_PASSWORD refusé');
});
it('démarre, crée le premier administrateur et ne l’affiche pas en clair', async () => {
  expect(await start()).toBe(true);
  expect(out).toContain(`Entreprise créée : Cabinet du Canal. Compte d’administration créé : ${ADMIN.email}`);
  expect(out).not.toContain(ADMIN.password);
  expect(await (await fetch(`${URL_}/api/etat`)).json()).toMatchObject({ mode: 'serveur', showcase: false, initialised: true, accounts: [] });
});
it('ouvre la session et exige l’en-tête d’origine sur les écritures', async () => {
  const cookie = (await login()).headers.get('set-cookie')!.split(';')[0]!,
    make = (headers: Record<string, string>) =>
      fetch(`${URL_}/api/clients`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ name: 'Client de contrôle' }),
      });
  expect((await fetch(`${URL_}/api/moi`, { headers: { cookie } })).status).toBe(200);
  expect((await fetch(`${URL_}/api/moi`)).status).toBe(401);
  expect((await make({})).status).toBe(403);
  expect([200, 403]).toContain((await make({ 'x-adjugo': '1' })).status);
});
it('pose les en-têtes de sécurité et ne sert rien hors du dossier public', async () => {
  const r = await fetch(`${URL_}/api/etat`),
    h = r.headers;
  expect(h.get('content-security-policy')).toMatch(/default-src 'self'.*frame-ancestors 'none'/s);
  expect(h.get('x-content-type-options')).toBe('nosniff');
  expect(h.get('referrer-policy')).toBeTruthy();
  for (const p of ['/../package.json', '/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/etc/passwd', '/.env'])
    expect(['400', '404'], p).toContain((await raw(p)).split(' ')[1]);
  expect((await fetch(`${URL_}/api/inconnue`)).status).toBe(404);
});
it.runIf(existsSync('dist/web/index.html'))('sert l’interface compilée', async () => {
  const page = await fetch(URL_),
    html = await page.text();
  expect(page.headers.get('content-type')).toContain('text/html');
  const asset = html.match(/src="\.\/(assets\/[^"]+\.js)"/)![1];
  const js = await fetch(`${URL_}/${asset}`);
  expect(js.status).toBe(200);
  expect(js.headers.get('cache-control')).toContain('immutable');
});
it('limite les essais de connexion par adresse, sans croire un en-tête forgé ni un chemin codé', async () => {
  const cookie = (await login()).headers.get('set-cookie')!.split(';')[0]!,
    before: number[] = [];
  for (let i = 0; i < 20; i++) before.push((await login()).status);
  expect(
    before.every((x) => x === 200),
    'un accès réussi ne compte pas',
  ).toBe(true);
  // Les demandes qui font partir un courriel sont plus serrées encore.
  const asked: number[] = [];
  for (let i = 0; i < 7; i++)
    asked.push(
      (
        await fetch(`${URL_}/api/session/oubli`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: `personne${i}@ailleurs.exemple` }),
        })
      ).status,
    );
  expect(asked.slice(0, 5).every((x) => x === 200)).toBe(true);
  expect(asked.at(-1)).toBe(429);
  const codes: number[] = [];
  for (let i = 0; i < 18; i++) codes.push((await login('faux', { 'x-forwarded-for': `10.0.0.${i}` })).status);
  expect(codes.filter((x) => x === 401)).toHaveLength(15);
  expect(codes.at(-1)).toBe(429);
  expect((await fetch(`${URL_}/api/moi`, { headers: { cookie } })).status).toBe(200);
  // « %73ession » se lit « session » pour le routeur : la limite doit le lire de même.
  const coded = await fetch(`${URL_}/api/%73ession`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: ADMIN.email, password: 'faux' }),
  });
  expect(coded.status).toBe(429);
  expect((await raw('/api/%zz')).split(' ')[1]).toBe('400');
});
it('s’arrête proprement et retrouve ses données au redémarrage', async () => {
  expect(await stop()).toBe(0);
  expect(await start()).toBe(true);
  expect(out).not.toContain('Compte d’administration créé');
  // Le compte a pu être verrouillé par les essais précédents : la base s'en souvient, c'est le but.
  expect([200, 401, 429]).toContain((await login()).status);
});
it('traite une variable vide comme absente et marque le cookie « Secure » derrière un certificat', async () => {
  await stop();
  expect(await start({ ADJUGO_DATA: join(dir, 'neuf'), ADJUGO_ADMIN_PASSWORD: '', ADJUGO_HTTPS: '1' })).toBe(true);
  const shown = out.match(/affiché une seule fois : (\S+)/)?.[1];
  expect(shown, 'mot de passe provisoire annoncé').toBeTruthy();
  expect([400, 401]).toContain((await login('')).status);
  const r = await login(shown!);
  expect(r.status).toBe(200);
  expect(r.headers.get('set-cookie')).toMatch(/HttpOnly.*SameSite=Strict.*Secure/);
  expect(r.headers.get('strict-transport-security')).toBeTruthy();
});
/** Requête brute : fetch normaliserait le chemin avant l'envoi. */
const raw = (path: string) =>
  new Promise<string>((ok, no) => {
    const s = connect(PORT, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let d = '';
    s.on('data', (x) => {
      d += x;
    });
    s.on('end', () => ok(d));
    s.on('error', no);
  });
