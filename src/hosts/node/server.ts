/** Hôte serveur : HTTP, fichiers statiques, en-têtes de sécurité, limites, base PostgreSQL ou PGlite sur disque. */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, writeFile, rm } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { COOKIE, identify, identifyOperator, PLATFORM_COOKIE } from '../../api/kernel/auth.ts';
import { BLOB_KEY, type BlobStore } from '../../api/kernel/blobs.ts';
import type { Core } from '../../api/kernel/core.ts';
import { hashPassword, newId } from '../../api/kernel/crypto.ts';
import { openPglite, openPostgres } from '../../api/kernel/drivers.ts';
import { openVault, renewSecrets } from '../../api/kernel/vault.ts';
import { AiGateway } from '../../api/modules/ai/gateway.ts';
import { entryOf } from '../../api/modules/connectors/routes.ts';
import { scheduleSyncs } from '../../api/modules/connectors/runner.ts';
import { provisionTenant, slugOf } from '../../api/modules/platform/provision.ts';
import { weakness } from '../../api/modules/session.ts';
import { boot, scheduleAlerts, scheduleBilling } from '../install.ts';
import { smtpMailer } from './mail.ts';
import { guardedFetch } from './net.ts';
import { isolatedReader } from './reading.ts';

// Une variable laissée vide, comme dans un fichier .env à compléter, vaut une variable absente.
const env = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')) as NodeJS.ProcessEnv,
  here = dirname(fileURLToPath(import.meta.url)),
  first = (...p: string[]) => p.map((x) => resolve(here, x)).find(existsSync) ?? resolve(here, p[0]!);
const WEB = first('web', '../../../dist/web'),
  PUBLIC = first('web', '../../../public'),
  MIGRATIONS = first('migrations', '../../db/migrations'),
  PORT = +(env.PORT ?? 8080),
  DEMO = env.ADJUGO_DEMO === '1',
  DATA = env.ADJUGO_DATA ?? '.data',
  MAX_BODY = 60 * 1024 * 1024;

/** Sans identification, seul un corps de connexion est attendu ; un JSON reste court, un envoi de fichiers peut être lourd. */
const SMALL_BODY = 16 * 1024,
  JSON_BODY = 8 * 1024 * 1024,
  /** Une consultation déposée par un autre système, pièces en base64 comprises. */ ENTRY_BODY = 28 * 1024 * 1024;
/** Lit le corps en comptant les octets reçus : l'en-tête de longueur peut manquer ou mentir. Renvoie null au-delà de la limite. */
async function readUpTo(r: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (+(r.headers.get('content-length') ?? 0) > max) return null;
  if (!r.body) return new Uint8Array();
  const reader = r.body.getReader(),
    parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Fichiers sur disque : un dossier par entreprise, puis par préfixe, noms tirés au hasard. L'entreprise vient de la portée de la base, pas de la clé demandée. */
function fileBlobs(root: string): BlobStore {
  const path = (tenant: string, key: string) => {
    if (!BLOB_KEY.test(key)) throw new Error('Clé de fichier invalide');
    return join(root, tenant, key.slice(5, 7), key);
  };
  return {
    async put(db, bytes, wanted) {
      const free = wanted && BLOB_KEY.test(wanted) && !existsSync(path(db.tenant, wanted)),
        key = free ? wanted : newId('blob'),
        p = path(db.tenant, key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(`${p}.tmp`, bytes, { mode: 0o600 });
      await rename(`${p}.tmp`, p);
      return key;
    },
    async get(db, key) {
      return new Uint8Array(await readFile(path(db.tenant, key)));
    },
    async remove(db, keys) {
      for (const k of keys) await rm(path(db.tenant, k), { force: true });
    },
    async clear(db) {
      await rm(join(root, db.tenant), { recursive: true, force: true });
    },
    async list(db, before) {
      const out: string[] = [],
        base = join(root, db.tenant);
      for (const d of await readdir(base).catch(() => []))
        for (const f of await readdir(join(base, d)).catch(() => []))
          if (BLOB_KEY.test(f) && (!before || ((await stat(join(base, d, f)).catch(() => null))?.mtime ?? before) < before)) out.push(f);
      return out;
    },
  };
}
/**
 * Premier démarrage : le propriétaire de la plateforme, et une première entreprise si ADJUGO_ORGANISATION la nomme.
 * Le mot de passe vient de l'environnement, ou il est tiré au hasard et affiché une seule fois.
 */
async function firstAccounts(core: Core): Promise<void> {
  const db = core.platform;
  if (await db.one(`select 1 from platform_users limit 1`)) return;
  const email = (env.ADJUGO_ADMIN_EMAIL ?? 'admin@localhost').toLowerCase(),
    given = env.ADJUGO_ADMIN_PASSWORD,
    password = given ?? randomBytes(12).toString('base64url'),
    weak = given ? weakness(given, email) : null;
  if (weak) throw new Error(`ADJUGO_ADMIN_PASSWORD refusé : ${weak}`);
  const passwordHash = await hashPassword(password),
    who = {
      email,
      firstName: env.ADJUGO_ADMIN_FIRST_NAME ?? 'Administrateur',
      lastName: env.ADJUGO_ADMIN_LAST_NAME ?? 'principal',
      passwordHash,
      mustChangePassword: !given,
    };
  await db.insert('platform_users', { id: newId('exp'), ...who, role: 'proprietaire' });
  const name = env.ADJUGO_ORGANISATION;
  if (name) {
    const { host, base } = await provisionTenant(core, { name, slug: slugOf(name), status: 'active' }),
      id = newId('usr');
    await host.db.tx(async (t) => {
      await t.insert('users', { id, ...who });
      await t.insert('user_roles', { userId: id, roleId: base.roles.administrateur });
    });
  }
  console.log(
    `${name ? `Entreprise créée : ${name}. ` : ''}Compte d’administration créé : ${email}${given ? '' : `\nMot de passe provisoire, affiché une seule fois : ${password}`}`,
  );
}

const reader = isolatedReader(first('reader.js', 'reader.ts'), {
  ...(env.ADJUGO_LECTURE_MO ? { heap: +env.ADJUGO_LECTURE_MO, total: +env.ADJUGO_LECTURE_MO + 700 } : {}),
  ...(env.ADJUGO_LECTEURS ? { lanes: Math.max(1, +env.ADJUGO_LECTEURS) } : {}),
});
const driver = env.DATABASE_URL
  ? await openPostgres(env.DATABASE_URL)
  : (await mkdir(DATA, { recursive: true }), await openPglite(join(DATA, 'base')));
const migrations: Record<string, string> = {};
for (const f of await readdir(MIGRATIONS)) if (f.endsWith('.sql')) migrations[f.replace(/\.sql$/, '')] = await readFile(join(MIGRATIONS, f), 'utf8');
const { core, api, runner } = await boot({
  mode: 'serveur',
  showcase: DEMO,
  driver,
  migrations,
  ai: new AiGateway(env.ANTHROPIC_API_KEY ?? null, false),
  origin: (env.ADJUGO_URL ?? `http://localhost:${PORT}`).replace(/\/+$/, ''),
  loops: env.DATABASE_URL ? +(env.ADJUGO_WORKERS ?? 2) : 1,
  shared: !!env.DATABASE_URL,
  read: reader,
  asset: async (n) => new Uint8Array(await readFile(join(PUBLIC, n))),
  blobs: env.ADJUGO_FILES ? fileBlobs(resolve(env.ADJUGO_FILES)) : undefined,
  vault: env.ADJUGO_SECRET_KEY ? await openVault(env.ADJUGO_SECRET_KEY, env.ADJUGO_SECRET_KEY_PREVIOUS) : undefined,
  net: guardedFetch((env.ADJUGO_HOTES_INTERNES ?? '').split(',')),
  mail: env.ADJUGO_SMTP_URL ? smtpMailer(env.ADJUGO_SMTP_URL, env.ADJUGO_MAIL_FROM ?? 'ne-pas-repondre@localhost') : undefined,
  report: (p, s) => {
    if (p % 10 === 0 || p > 90) console.log(`Préparation ${p} % : ${s}`);
  },
});
await firstAccounts(core);
if (env.ADJUGO_SECRET_KEY && env.ADJUGO_SECRET_KEY_PREVIOUS) {
  const { renewed, lost } = await renewSecrets(core);
  console.log(
    `${renewed} secret(s) chiffré(s) à nouveau avec la clé courante. ${lost ? `${lost} illisible(s) : à saisir de nouveau.` : 'ADJUGO_SECRET_KEY_PREVIOUS peut être retirée.'}`,
  );
}

/* ---------- Limites de débit, par adresse ---------- */
const hits = new Map<string, { n: number; until: number }>();
function limited(key: string, max: number, seconds: number): boolean {
  const now = Date.now(),
    h = hits.get(key);
  if (!h || h.until < now) {
    hits.set(key, { n: 1, until: now + seconds * 1000 });
    return false;
  }
  return ++h.n > max;
}
const spent = (key: string, max: number): boolean => {
  const h = hits.get(key);
  return !!h && h.until >= Date.now() && h.n >= max;
};
/** Chemin tel que le routeur le lira : « %73ession » désigne la même route que « session ». */
const decoded = (url: string): string | null => {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
};
const ENTRY = /^\/api\/(?:(?:plateforme\/)?session|inscription\/)/,
  MAILING = /^\/api\/(?:session\/oubli|inscription)\/?$/;
setInterval(() => {
  const now = Date.now();
  for (const [k, h] of hits) if (h.until < now) hits.delete(k);
}, 60_000).unref();

const SECURITY = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
};
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const app = new Hono<{ Bindings: { incoming: import('node:http').IncomingMessage } }>();
app.use('*', async (c, next) => {
  await next();
  for (const [k, v] of Object.entries(SECURITY)) if (!c.res.headers.has(k)) c.res.headers.set(k, v);
  if (env.ADJUGO_HTTPS === '1') c.res.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
});
app.get('/sante', async (c) => {
  try {
    await core.platform.one('select 1 as ok');
    const late = await core.platform.one<any>(
      `select count(*)::int as n from jobs where status = 'en_attente' and run_after < now() - interval '10 minutes'`,
    );
    return c.json({ statut: 'ok', version: core.version, travauxEnRetard: late!.n });
  } catch {
    return c.json({ statut: 'base indisponible' }, 503);
  }
});
app.all('/api/*', async (c) => {
  // L'adresse vient de la connexion ; l'en-tête d'un mandataire n'est cru que si ADJUGO_PROXY le déclare.
  const ip =
      (env.ADJUGO_PROXY === '1' && c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()) || c.env.incoming.socket.remoteAddress || 'inconnue',
    path = decoded(c.req.url),
    posting = c.req.method === 'POST';
  if (path === null) return c.json({ code: 'adresse', message: 'Adresse illisible.' }, 400);
  // Un accès refusé compte contre l'adresse, un accès réussi non : tout un bureau peut se connecter à neuf heures. Ce qui fait partir un courriel à un inconnu est plus serré.
  const opening = posting && ENTRY.test(path),
    busy = limited(`t|${ip}`, 900, 60) || (opening && spent(`s|${ip}`, 15)) || (posting && MAILING.test(path) && limited(`m|${ip}`, 5, 600));
  if (busy)
    return c.json(
      {
        code: 'debit',
        message:
          posting && MAILING.test(path)
            ? 'Trop de demandes depuis votre réseau. Réessayez dans dix minutes.'
            : 'Trop de requêtes. Patientez une minute.',
      },
      429,
    );
  const headers = new Headers(c.req.raw.headers),
    claimed = headers.has('authorization') || [COOKIE, PLATFORM_COOKIE].some((n) => (headers.get('cookie') ?? '').includes(`${n}=`)),
    length = headers.get('content-length'),
    heavy = length === null ? !!c.req.raw.body : +length > SMALL_BODY,
    // Un jeton présenté n'ouvre un envoi lourd qu'une fois retrouvé : un cookie inventé ne suffit pas.
    known =
      claimed &&
      (!heavy ||
        (await (path.startsWith('/api/plateforme/') ? identifyOperator : identify)(core, new Request(c.req.url, { headers })).then(
          () => true,
          () => false,
        ))),
    max = !known ? SMALL_BODY : /^multipart\//.test(headers.get('content-type') ?? '') ? MAX_BODY : JSON_BODY;
  const entry = path.match(/^\/api\/entrees\/([\w-]{20,80})$/)?.[1],
    cap = entry && (await entryOf(core, entry)) ? ENTRY_BODY : max,
    body = await readUpTo(c.req.raw, cap);
  if (body === null)
    return c.json(
      { code: 'taille', message: `Envoi trop volumineux : ${cap >= 1024 * 1024 ? `${cap / 1024 / 1024} Mo` : `${cap / 1024} Ko`} au maximum.` },
      413,
    );
  headers.set('x-client-ip', ip);
  // Derrière un mandataire HTTPS, le cookie de session est marqué « Secure » ; sans mandataire déclaré, l'en-tête reçu n'est pas cru.
  if (env.ADJUGO_HTTPS === '1') headers.set('x-forwarded-proto', 'https');
  else if (env.ADJUGO_PROXY !== '1') headers.delete('x-forwarded-proto');
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  const answer = await api.fetch(new Request(c.req.url, { method: c.req.method, headers, body: body.length ? body : undefined }));
  if (opening && [401, 403, 410].includes(answer.status)) limited(`s|${ip}`, 0, 60);
  return answer;
});
app.get('*', async (c) => {
  const wanted = decodeURIComponent(new URL(c.req.url).pathname),
    path = normalize(join(WEB, wanted === '/' ? 'index.html' : wanted));
  if (path !== WEB && !path.startsWith(WEB + sep)) return c.text('Introuvable', 404);
  const file = (await stat(path).catch(() => null))?.isFile() ? path : null;
  if (!file) return c.text('Introuvable', 404);
  return c.body(await readFile(file), 200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'cache-control': /\/assets\//.test(wanted) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
});

const server = serve({ fetch: app.fetch, port: PORT, hostname: env.HOST ?? '0.0.0.0' }, () =>
  console.log(
    `Adjugo ${core.version} écoute sur le port ${PORT} (${env.DATABASE_URL ? 'PostgreSQL' : `base embarquée, dossier ${DATA}`}${DEMO ? ', démonstration' : ''})`,
  ),
);
// Au-delà du délai d'attente habituel des mandataires : sinon l'un ferme la connexion pendant que l'autre la réemploie.
Object.assign(server, { keepAliveTimeout: 75_000, headersTimeout: 80_000 });
const alerts = setInterval(() => {
  scheduleAlerts(core).catch((e) => console.error('[alertes]', e));
}, 15 * 60_000);
scheduleAlerts(core).catch((e) => console.error('[alertes]', e));
const syncs = setInterval(() => {
  scheduleSyncs(core).catch((e) => console.error('[connecteurs]', e));
}, 60_000);
let closing = false,
  cycle: Promise<void> = Promise.resolve();
const bill = (alone = false) => {
  cycle = scheduleBilling(core, { alone, stopping: () => closing }).catch((e) => console.error('[facturation]', e));
};
const billing = setInterval(bill, 30 * 60_000);
// Seul sur sa base, le service reprend aussitôt un cycle coupé par l'arrêt précédent.
bill(!env.DATABASE_URL);
for (const s of ['SIGTERM', 'SIGINT'] as const)
  process.on(s, () => {
    if (closing) return;
    closing = true;
    clearInterval(alerts);
    clearInterval(syncs);
    clearInterval(billing);
    runner.stop();
    server.close(() => {
      Promise.all([runner.idle(), cycle])
        .then(() => {
          reader.close();
          return core.root.close();
        })
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  });
