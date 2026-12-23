/** Hôte serveur : HTTP, fichiers statiques, en-têtes de sécurité, limites, base PostgreSQL ou PGlite sur disque. */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { authenticate } from '../../api/kernel/auth.ts';
import type { BlobStore } from '../../api/kernel/blobs.ts';
import { hashPassword, newId } from '../../api/kernel/crypto.ts';
import type { Db } from '../../api/kernel/db.ts';
import { openPglite, openPostgres } from '../../api/kernel/drivers.ts';
import { AiGateway } from '../../api/modules/ai/gateway.ts';
import { weakness } from '../../api/modules/session.ts';
import { boot, scheduleAlerts } from '../install.ts';

// Les échéances et les jours ouvrés se comptent à l'heure de Paris, quel que soit le fuseau de la machine.
process.env.TZ ||= 'Europe/Paris';
// Une variable laissée vide, comme dans un fichier .env à compléter, vaut une variable absente.
const env = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')) as NodeJS.ProcessEnv, here = dirname(fileURLToPath(import.meta.url)), first = (...p: string[]) => p.map((x) => resolve(here, x)).find(existsSync) ?? resolve(here, p[0]!);
const WEB = first('web', '../../../dist/web'), PUBLIC = first('web', '../../../public'), MIGRATIONS = first('migrations', '../../db/migrations'), PORT = +(env.PORT ?? 8080), DEMO = env.BIDOPS_DEMO === '1', DATA = env.BIDOPS_DATA ?? '.data', MAX_BODY = 60 * 1024 * 1024;

/** Sans identification, seul un corps de connexion est attendu ; un JSON reste court, un envoi de fichiers peut être lourd. */
const SMALL_BODY = 16 * 1024, JSON_BODY = 8 * 1024 * 1024;
/** Lit le corps en comptant les octets reçus : l'en-tête de longueur peut manquer ou mentir. Renvoie null au-delà de la limite. */
async function readUpTo(r: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (+(r.headers.get('content-length') ?? 0) > max) return null;
  if (!r.body) return new Uint8Array();
  const reader = r.body.getReader(), parts: Uint8Array[] = [];
  let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > max) { await reader.cancel().catch(() => {}); return null; } parts.push(value); }
  const out = new Uint8Array(n); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Fichiers sur disque, rangés par préfixe et nommés au hasard. */
function fileBlobs(root: string): BlobStore {
  const path = (key: string) => { if (!/^blob_[0-9a-z]+$/.test(key)) throw new Error('Clé de fichier invalide'); return join(root, key.slice(5, 7), key); };
  return {
    async put(_db, bytes) { const key = newId('blob'), p = path(key); await mkdir(dirname(p), { recursive: true }); await writeFile(`${p}.tmp`, bytes, { mode: 0o600 }); await rename(`${p}.tmp`, p); return key; },
    async get(_db, key) { return new Uint8Array(await readFile(path(key))); },
  };
}
/** Premier administrateur : créé une seule fois, à partir de l'environnement ou d'un mot de passe tiré au hasard et affiché au démarrage. */
async function firstAdmin(db: Db): Promise<void> {
  if (await db.one(`select 1 from users limit 1`)) return;
  const email = (env.BIDOPS_ADMIN_EMAIL ?? 'admin@localhost').toLowerCase(), given = env.BIDOPS_ADMIN_PASSWORD, password = given ?? randomBytes(12).toString('base64url'), weak = given ? weakness(given, email) : null, id = newId('usr');
  if (weak) throw new Error(`BIDOPS_ADMIN_PASSWORD refusé : ${weak}`);
  await db.insert('users', { id, email, firstName: 'Administrateur', lastName: 'BidOps', passwordHash: await hashPassword(password), mustChangePassword: !given });
  await db.q(`insert into user_roles (user_id, role_id) select $1, id from roles where key = 'administrateur'`, [id]);
  console.log(given ? `Compte administrateur créé : ${email}` : `Compte administrateur créé : ${email}\nMot de passe provisoire, affiché une seule fois : ${password}`);
}

const driver = env.DATABASE_URL ? await openPostgres(env.DATABASE_URL) : (await mkdir(DATA, { recursive: true }), await openPglite(join(DATA, 'base')));
const migrations: Record<string, string> = {};
for (const f of await readdir(MIGRATIONS)) if (f.endsWith('.sql')) migrations[f.replace(/\.sql$/, '')] = await readFile(join(MIGRATIONS, f), 'utf8');
const { host, api, runner, fresh } = await boot({ mode: 'serveur', demo: DEMO, driver, migrations, ai: new AiGateway(env.ANTHROPIC_API_KEY ?? null, false), asset: async (n) => new Uint8Array(await readFile(join(PUBLIC, n))), blobs: env.BIDOPS_FILES ? fileBlobs(resolve(env.BIDOPS_FILES)) : undefined, report: (p, s) => { if (p % 10 === 0 || p > 90) console.log(`Préparation ${p} % : ${s}`); } });
if (!DEMO || fresh) await firstAdmin(host.db);

/* ---------- Limites de débit, par adresse ---------- */
const hits = new Map<string, { n: number; until: number }>();
function limited(key: string, max: number, seconds: number): boolean { const now = Date.now(), h = hits.get(key); if (!h || h.until < now) { hits.set(key, { n: 1, until: now + seconds * 1000 }); return false; } return ++h.n > max; }
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.until < now) hits.delete(k); }, 60_000).unref();

const SECURITY = { 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'", 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=()', 'cross-origin-opener-policy': 'same-origin' };
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

const app = new Hono<{ Bindings: { incoming: import('node:http').IncomingMessage } }>();
app.use('*', async (c, next) => {
  await next();
  for (const [k, v] of Object.entries(SECURITY)) if (!c.res.headers.has(k)) c.res.headers.set(k, v);
  if (env.BIDOPS_HTTPS === '1') c.res.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
});
app.get('/sante', async (c) => { try { await host.db.one('select 1 as ok'); const late = await host.db.one<any>(`select count(*)::int as n from jobs where status = 'en_attente' and run_after < now() - interval '10 minutes'`); return c.json({ statut: 'ok', version: host.version, travauxEnRetard: late!.n }); } catch { return c.json({ statut: 'base indisponible' }, 503); } });
app.all('/api/*', async (c) => {
  // L'adresse vient de la connexion ; l'en-tête d'un mandataire n'est cru que si BIDOPS_PROXY le déclare.
  const ip = (env.BIDOPS_PROXY === '1' && c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()) || c.env.incoming.socket.remoteAddress || 'inconnue', path = new URL(c.req.url).pathname;
  if (limited(`t|${ip}`, 900, 60) || (path.startsWith('/api/session') && c.req.method === 'POST' && limited(`s|${ip}`, 12, 60))) return c.json({ code: 'debit', message: 'Trop de requêtes. Patientez une minute.' }, 429);
  const headers = new Headers(c.req.raw.headers), claimed = headers.has('authorization') || /bidops_session=/.test(headers.get('cookie') ?? ''), length = headers.get('content-length'), heavy = length === null ? !!c.req.raw.body : +length > SMALL_BODY,
    // Un jeton présenté n'ouvre un envoi lourd qu'une fois retrouvé : un cookie inventé ne suffit pas.
    known = claimed && (!heavy || (await authenticate(host.db, new Request(c.req.url, { headers })).then(() => true, () => false))), max = !known ? SMALL_BODY : /^multipart\//.test(headers.get('content-type') ?? '') ? MAX_BODY : JSON_BODY;
  const body = await readUpTo(c.req.raw, max);
  if (body === null) return c.json({ code: 'taille', message: `Envoi trop volumineux : ${max >= 1024 * 1024 ? `${max / 1024 / 1024} Mo` : `${max / 1024} Ko`} au maximum.` }, 413);
  headers.set('x-client-ip', ip);
  // Derrière un mandataire HTTPS, le cookie de session est marqué « Secure » ; sans mandataire déclaré, l'en-tête reçu n'est pas cru.
  if (env.BIDOPS_HTTPS === '1') headers.set('x-forwarded-proto', 'https'); else if (env.BIDOPS_PROXY !== '1') headers.delete('x-forwarded-proto');
  headers.delete('content-length'); headers.delete('transfer-encoding');
  return api.fetch(new Request(c.req.url, { method: c.req.method, headers, body: body.length ? body : undefined }));
});
app.get('*', async (c) => {
  const wanted = decodeURIComponent(new URL(c.req.url).pathname), path = normalize(join(WEB, wanted === '/' ? 'index.html' : wanted));
  if (path !== WEB && !path.startsWith(WEB + sep)) return c.text('Introuvable', 404);
  const file = (await stat(path).catch(() => null))?.isFile() ? path : null;
  if (!file) return c.text('Introuvable', 404);
  return c.body(await readFile(file), 200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': /\/assets\//.test(wanted) ? 'public, max-age=31536000, immutable' : 'no-cache' });
});

const server = serve({ fetch: app.fetch, port: PORT, hostname: env.HOST ?? '0.0.0.0' }, () => console.log(`BidOps ${host.version} écoute sur le port ${PORT} (${env.DATABASE_URL ? 'PostgreSQL' : `base embarquée, dossier ${DATA}`}${DEMO ? ', démonstration' : ''})`));
const alerts = setInterval(() => { scheduleAlerts(host).catch((e) => console.error('[alertes]', e)); }, 15 * 60_000);
scheduleAlerts(host).catch((e) => console.error('[alertes]', e));
let closing = false;
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { if (closing) return; closing = true; clearInterval(alerts); runner.stop(); server.close(() => { runner.idle().then(() => host.db.close()).finally(() => process.exit(0)); }); setTimeout(() => process.exit(0), 10_000).unref(); });
