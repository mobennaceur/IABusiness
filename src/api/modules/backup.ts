/**
 * Sauvegarde et restauration d'une entreprise. L'archive est un ZIP ordinaire : une table par fichier de lignes JSON, les pièces telles quelles.
 * Elle se construit et se relit en tâche de fond, par morceaux : son poids ne dépend ni de la mémoire du serveur ni de la taille permise à un envoi.
 */
import { z } from 'zod';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { fileSize, plural } from '@shared/format.ts';
import { entryBytes, join, linesOf, readEntry, zipEntries, ZipWriter, type Source, type ZipEntry } from '@engine/zip.ts';
import { BLOB_KEY, dropOrphans, FILE_KEYS } from '../kernel/blobs.ts';
import type { Host } from '../kernel/core.ts';
import { newId } from '../kernel/crypto.ts';
import { PLATEFORME, type Db } from '../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../kernel/errors.ts';
import { formOf } from '../kernel/input.ts';
import { enqueue, FatalJobError, type JobEnd, type JobHandler } from '../kernel/jobs.ts';
import { journal, platformJournal, reinscribe } from '../kernel/journal.ts';
import { notify } from '../kernel/notify.ts';
import { route, type Ctx, type Route } from '../kernel/route.ts';
import { tenantTables } from '../kernel/tables.ts';

const FORMAT = 'adjugo-sauvegarde',
  VERSION = 3,
  MB = 1024 * 1024;
/** Taille d'un morceau. L'application qui envoie une archive la découpe à cette mesure. */
export const PART = 4 * MB;
const MAX_FILE = 200 * MB,
  KEEP_HOURS = 24;
/** Ce qui ne se sauvegarde pas : les accès ouverts, la file de travaux, les courriels, qui portent des liens, et les pièces, rangées à part. */
const TRANSIENT = ['sessions', 'api_keys', 'jobs', 'account_tokens', 'outbox', 'transfers', 'blobs'];
/** Les secrets restent sur l'installation qui sait les lire. */
const SECRETS = ['secret', 'totp_secret', 'recovery_codes', 'secrets'];
/** Où vivent ces secrets. L'archive dit seulement qu'il y en avait un. */
const SEALED: Record<string, string> = {
  connections: `x.secrets <> '{}'`,
  ai_providers: 'x.secret is not null',
  settings: `x.value->>'secret' is not null`,
};
const tag = 'Données',
  access = { profil: 'admin.donnees' as const };
interface Manifest {
  format: string;
  version: number;
  application: string;
  at: string;
  entreprise: { id: string; nom: string };
  auteur: string | null;
}

/* ---------- Construire ---------- */
/** Lignes d'une table, par lots, dans la transaction en cours. Les colonnes calculées et les secrets ne quittent pas la base. */
async function* rowsOf(t: Db, table: string): AsyncGenerator<Uint8Array> {
  const enc = new TextEncoder();
  await t.exec(
    `declare lecture no scroll cursor for select ((to_jsonb(x) - 'tsv' - 'tenant_id'${SECRETS.map((k) => ` - '${k}'`).join('')})${table === 'settings' ? ` #- '{value,secret}'` : ''}${SEALED[table] ? ` || jsonb_build_object('attend_un_secret', coalesce(${SEALED[table]}, false))` : ''})::text as r from ${table} x`,
  );
  for (;;) {
    const rows = await t.q<{ r: string }>('fetch 300 from lecture');
    if (!rows.length) break;
    yield enc.encode(`${rows.map((x) => x.r).join('\n')}\n`);
  }
  await t.exec('close lecture');
}
async function build(host: Host, id: string, author: string | null, say: (progress: number, step: string) => Promise<void>): Promise<void> {
  const { db } = host,
    keys: string[] = [],
    counts: Record<string, number> = {},
    missing: string[] = [];
  let held: Uint8Array[] = [],
    waiting = 0,
    at = db,
    refs: string[] = [];
  const store = async (b: Uint8Array) => {
      keys.push(await host.blobs.put(at, b));
    },
    cut = async (last: boolean) => {
      while (waiting >= PART || (last && waiting)) {
        const all = join(held),
          n = Math.min(PART, all.length);
        await store(all.slice(0, n));
        held = [all.subarray(n)];
        waiting = all.length - n;
      }
    };
  const zip = new ZipWriter(async (c) => {
    held.push(c);
    waiting += c.length;
    if (waiting >= PART) await cut(false);
  });
  try {
    const manifest: Manifest = {
      format: FORMAT,
      version: VERSION,
      application: host.version,
      at: new Date().toISOString(),
      entreprise: { id: host.tenant.id, nom: host.tenant.name },
      auteur: author,
    };
    await zip.file('adjugo.json', new TextEncoder().encode(JSON.stringify(manifest, null, 2)));
    // Toutes les tables au même instant : une affaire modifiée pendant la copie ne donne pas une archive incohérente.
    await db.tx(async (t) => {
      await t.exec('set transaction isolation level repeatable read');
      at = t;
      for (const { name } of await tenantTables(t, TRANSIENT)) {
        await zip.stream(`donnees/${name}.jsonl`, rowsOf(t, name));
        counts[name] = (await t.one<{ n: number }>(`select count(*)::int as n from ${name}`))!.n;
      }
      refs = (await t.q<{ key: string }>(FILE_KEYS)).map((x) => x.key);
    });
    at = db;
    for (const [i, key] of refs.entries()) {
      // Un fichier absent du stockage n'empêche pas le reste : la fiche du document est sauvegardée, et le manque est noté.
      const bytes = await host.blobs.get(db, key).catch(() => null);
      if (bytes) await zip.file(`fichiers/${key}`, bytes);
      else missing.push(key);
      if (i % 20 === 19) await say(10 + (85 * i) / refs.length, `Pièce ${i + 1} sur ${refs.length}`);
    }
    await zip.file(
      'fin.json',
      new TextEncoder().encode(JSON.stringify({ lignes: counts, fichiers: refs.length - missing.length, absents: missing })),
    );
    await zip.close();
    await cut(true);
  } catch (e) {
    await host.blobs.remove(db, keys).catch(() => {});
    throw e;
  }
  const rows = Object.values(counts).reduce((a, b) => a + b, 0);
  await db.tx(async (t) => {
    await t.update('transfers', id, {
      status: 'pret',
      parts: keys,
      size: zip.size,
      progress: 100,
      step: null,
      finishedAt: new Date().toISOString(),
      stats: { lignes: rows, fichiers: refs.length - missing.length, absents: missing.length, affaires: counts.affairs ?? 0 },
    });
    const x = (await t.one<any>(`select created_by from transfers where id = $1`, [id]))!;
    await notify(t, [x.createdBy], {
      kind: 'sauvegarde',
      title: 'Votre sauvegarde est prête',
      body: `${fileSize(zip.size)}, à télécharger dans les ${KEEP_HOURS} heures.`,
      link: '/administration/donnees',
    });
  });
}

/* ---------- Relire ---------- */
/** Archive reçue par morceaux de taille égale, sauf le dernier. Deux restent en mémoire : la lecture avance presque toujours vers la suite. */
function sourceOf(host: Host, db: Db, keys: string[], size: number): Source {
  const kept = new Map<number, Uint8Array>(),
    part = async (i: number) => {
      const hit = kept.get(i);
      if (hit) return hit;
      const b = await host.blobs.get(db, keys[i]!);
      if (kept.size > 1) kept.delete(kept.keys().next().value!);
      kept.set(i, b);
      return b;
    };
  return {
    size,
    async read(at, length) {
      const end = at + length;
      if (at < 0 || end > size) throw new Error('Archive incomplète ou endommagée.');
      const out: Uint8Array[] = [];
      for (let p = at; p < end;) {
        const i = Math.floor(p / PART),
          from = p - i * PART,
          b = (await part(i)).subarray(from, from + end - p);
        if (!b.length) throw new Error('Archive incomplète ou endommagée.');
        out.push(b);
        p += b.length;
      }
      return out.length === 1 ? out[0]! : join(out);
    },
  };
}
interface Opened {
  src: Source;
  entries: Map<string, ZipEntry>;
  manifest: Manifest;
  counts: Record<string, number>;
  files: string[];
}
async function open(host: Host, db: Db, x: any): Promise<Opened> {
  const src = sourceOf(host, db, x.parts, Number(x.size)),
    wrong = () => invalid('Ce fichier n’est pas une sauvegarde Adjugo de cette version.');
  const entries = await zipEntries(src).catch((e) => {
      throw invalid(`Ce fichier n’est pas une sauvegarde lisible : ${(e as Error).message}`);
    }),
    head = entries.get('adjugo.json'),
    tail = entries.get('fin.json');
  if (!head || !tail) throw wrong();
  const read = async (e: ZipEntry) => JSON.parse(new TextDecoder().decode(await entryBytes(src, e, 20 * MB))),
    manifest: Manifest = await read(head).catch(() => {
      throw wrong();
    }),
    end = await read(tail).catch(() => {
      throw wrong();
    });
  if (manifest?.format !== FORMAT || manifest.version !== VERSION || typeof manifest.entreprise?.id !== 'string') throw wrong();
  return {
    src,
    entries,
    manifest,
    counts: end.lignes ?? {},
    files: [...entries.keys()].filter((k) => k.startsWith('fichiers/')).map((k) => k.slice(9)),
  };
}
const tableEntry = (o: Opened, table: string) => o.entries.get(`donnees/${table}.jsonl`);
async function* rowsIn(o: Opened, table: string): AsyncGenerator<string> {
  const e = tableEntry(o, table);
  if (e) yield* linesOf(readEntry(o.src, e));
}
/** Ce que contient l'archive, dit avant de remplacer quoi que ce soit. */
async function inspect(host: Host, db: Db, x: any) {
  const o = await open(host, db, x),
    admins = new Set<string>(),
    roles = new Set<string>(),
    people: any[] = [];
  for await (const l of rowsIn(o, 'roles')) {
    const r = JSON.parse(l);
    if (r.permissions?.includes('admin.utilisateurs')) roles.add(r.id);
  }
  for await (const l of rowsIn(o, 'user_roles')) {
    const r = JSON.parse(l);
    if (roles.has(r.role_id)) admins.add(r.user_id);
  }
  for await (const l of rowsIn(o, 'users')) {
    const u = JSON.parse(l);
    people.push({
      id: u.id,
      name: `${u.first_name} ${u.last_name}`,
      email: u.email,
      on: u.active,
      licensed: u.active && u.licensed,
      admin: u.active && admins.has(u.id),
    });
  }
  const taken =
      o.manifest.entreprise.id !== host.tenant.id &&
      !!(await db.under(PLATEFORME, (p) => p.one(`select 1 from tenants where id = $1 and purged_at is null`, [o.manifest.entreprise.id]))),
    seats = people.filter((p) => p.licensed).length,
    cap = (await db.under(PLATEFORME, (p) =>
      p.one<{ n: number | null }>(`select licences_plafond($1, (select seat_limit from subscriptions where tenant_id = $1)) as n`, [host.tenant.id]),
    ))!.n,
    now = (await db.one<{ n: number }>(`select count(*)::int as n from users where active and licensed`))!.n;
  return {
    manifest: o.manifest,
    taken,
    same: o.manifest.entreprise.id === host.tenant.id,
    rows: Object.values(o.counts).reduce((a, b) => a + b, 0),
    affairs: o.counts.affairs ?? 0,
    files: o.files.length,
    people,
    seats,
    now,
    cap,
    admins: people.filter((p) => p.admin),
  };
}

/* ---------- Restaurer ---------- */
const ALREADY = 'ses identifiants y sont déjà employés. Elle se restaure dans cette entreprise, ou sur une autre installation.';
const PAUSE = 'Une restauration des données est en cours';
/** Suspend les écritures de l'entreprise. Chaque processus relit l'état d'une entreprise toutes les cinq secondes : on attend que tous l'aient vu. */
async function pause(host: Host, on: boolean): Promise<void> {
  await host.platform.q(`update tenants set maintenance = $2 where id = $1`, [host.tenant.id, on ? PAUSE : null]);
  host.forget(host.tenant.id);
  if (on && !host.db.exclusive) await wait(5500);
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Attend la fin des travaux déjà lancés : ils écriraient dans des affaires qui viennent d'être remplacées. Aucun autre ne commence pendant la pause. */
async function settle(host: Host, jobId: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (
      !(await host.db.one(
        `select 1 from jobs where status = 'en_cours' and id <> $1 and coalesce(beat_at, started_at) > now() - interval '90 seconds'`,
        [jobId],
      ))
    )
      return;
    await wait(1000);
  }
  throw invalid('Des travaux de votre entreprise sont toujours en cours. Relancez la restauration quand ils seront terminés.');
}
async function restore(host: Host, x: any, jobId: string, say: (progress: number, step: string) => Promise<void>): Promise<void> {
  const { db } = host,
    began = new Date(),
    o = await open(host, db, x),
    keys = new Map<string, string>(),
    added: string[] = [];
  const order = await db.tx((t) => tenantTables(t, ['transfers', 'blobs', 'audit_log', 'jobs'])),
    names = new Set(order.map((t) => t.name)),
    odd = [...o.entries.keys()]
      .map((k) => k.match(/^donnees\/(.+)\.jsonl$/)?.[1])
      .find((t) => t && t !== 'audit_log' && (!names.has(t) || TRANSIENT.includes(t)));
  if (odd) throw invalid(`Contenu inattendu dans la sauvegarde : ${odd}.`);
  try {
    // Les pièces d'abord, hors transaction : tant que les lignes ne sont pas remplacées, rien ne les cite et rien n'a changé.
    const here = new Set(await host.blobs.list(db));
    for (const [i, key] of o.files.entries()) {
      if (!BLOB_KEY.test(key)) throw invalid('Contenu inattendu dans la sauvegarde.');
      if (here.has(key)) keys.set(key, key);
      else {
        const got = await host.blobs.put(db, await entryBytes(o.src, o.entries.get(`fichiers/${key}`)!, MAX_FILE), key);
        keys.set(key, got);
        added.push(got);
      }
      if (i % 20 === 19) await say((40 * i) / o.files.length, `Pièce ${i + 1} sur ${o.files.length}`);
    }
    await say(40, 'Suspension des écritures');
    await pause(host, true);
    try {
      await settle(host, jobId);
      // Le suivi de l'opération s'écrit à côté de la transaction. Détaché du compte avant elle, il n'attend pas la fin du remplacement.
      await db.q(`update transfers set created_by = null where id = $1`, [x.id]);
      await db.q(`update jobs set created_by = null where id = $1`, [jobId]);
      await db.tx((t) => replace(host, t, { x, jobId, order, keys, say: db.exclusive ? async () => {} : say }));
    } catch (e) {
      await db.q(`update transfers set created_by = (select id from users where id = $2) where id = $1`, [x.id, x.createdBy]);
      await db.q(`update jobs set created_by = (select id from users where id = $2) where id = $1`, [jobId, x.createdBy]);
      throw e;
    } finally {
      await pause(host, false);
    }
  } catch (e) {
    await host.blobs.remove(db, added).catch(() => {});
    throw e;
  }
  // Les fichiers de l'ancien contenu et les morceaux de l'archive ne servent plus.
  await db.update('transfers', x.id, { parts: [] });
  await dropOrphans(host.blobs, db, began);
}
/** Remplace les lignes de l'entreprise courante, en une transaction. Rien ne touche aux autres : tout passe par sa portée en base. */
async function replace(
  host: Host,
  t: Db,
  k: {
    x: any;
    jobId: string;
    order: Awaited<ReturnType<typeof tenantTables>>;
    keys: Map<string, string>;
    say(progress: number, step: string): Promise<void>;
  },
): Promise<void> {
  // L'archive se relit par la transaction : une base à une seule connexion ne répondrait pas à côté d'elle.
  const o = await open(host, t, k.x),
    same = o.manifest.entreprise.id === host.tenant.id,
    seats = (await t.one<{ n: number }>(`select count(*)::int as n from users where active and licensed`))!.n,
    session = k.x.stats.session ? await t.one<any>(`select * from sessions where id = $1`, [k.x.stats.session]) : null;
  // Accès et secrets en vigueur : la sauvegarde ne les porte pas, et ceux d'aujourd'hui valent mieux que ceux d'hier.
  const guards = await t.q<any>(
      `select id, password_hash, must_change_password, totp_secret, totp_confirmed_at, totp_step, recovery_codes, sso_subject from users`,
    ),
    sealed = {
      connections: await t.q<any>(`select id, secrets from connections where secrets <> '{}'`),
      providers: await t.q<any>(`select id, secret from ai_providers where secret is not null`),
      sso: (await t.one<any>(`select value->>'secret' as secret from settings where key = 'connexion_unique'`))?.secret as string | undefined,
    };
  await t.q(`select set_config('app.reprise', 'oui', true)`);
  await t.q(`delete from jobs where id <> $1`, [k.jobId]);
  for (const x of k.order) for (const c of x.late) await t.q(`update ${x.name} set ${c} = null where ${c} is not null`);
  for (const x of [...k.order].reverse()) await t.q(`delete from ${x.name}`);
  const renamed = [...k.keys].some(([a, b]) => a !== b),
    moved = (row: any) => {
      for (const c of ['blob_key', 'photo_key', 'pdf_key']) if (row[c]) row[c] = k.keys.get(row[c]) ?? row[c];
      for (const c of ['attachments', 'files']) if (Array.isArray(row[c])) for (const f of row[c]) if (f?.key) f.key = k.keys.get(f.key) ?? f.key;
      return row;
    };
  let rows = 0;
  for (const [i, x] of k.order.entries()) {
    let cols = '',
      n = 0,
      batch: string[] = [],
      weight = 0;
    const flush = async () => {
      if (!batch.length) return;
      await t.q(`insert into ${x.name} (${cols}) select ${cols} from jsonb_populate_recordset(null::${x.name}, $1::jsonb)`, [`[${batch.join(',')}]`]);
      batch = [];
      weight = 0;
    };
    for await (const line of rowsIn(o, x.name)) {
      if (!cols) {
        // Une sauvegarde faite avant l'ajout d'une colonne ne la connaît pas : la valeur par défaut s'applique, au lieu d'un vide refusé.
        const own = new Set(Object.keys(JSON.parse(line)));
        cols = (
          await t.q<any>(
            `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' and column_name <> 'tenant_id'`,
            [x.name],
          )
        )
          .map((c) => c.columnName as string)
          .filter((c) => own.has(c) && !x.late.includes(c))
          .map((c) => `"${c}"`)
          .join(', ');
      }
      batch.push(renamed ? JSON.stringify(moved(JSON.parse(line))) : line);
      weight += line.length;
      n++;
      if (!x.self && (batch.length >= 300 || weight > 4 * MB)) await flush();
    }
    await flush();
    if (n !== (o.counts[x.name] ?? 0))
      throw invalid(`Sauvegarde incomplète : ${n} lignes lues pour « ${x.name} », ${o.counts[x.name] ?? 0} annoncées.`);
    rows += n;
    await k.say(45 + (45 * (i + 1)) / k.order.length, 'Reprise des données');
  }
  for (const x of k.order.filter((y) => y.late.length)) {
    let batch: any[] = [];
    const flush = async () => {
      for (const c of x.late) {
        const set = batch.filter((r) => r[c]).map((r) => ({ id: r.id, v: r[c] }));
        if (set.length)
          await t.q(`update ${x.name} y set ${c} = z.v from jsonb_to_recordset($1::jsonb) as z(id text, v text) where y.id = z.id`, [
            JSON.stringify(set),
          ]);
      }
      batch = [];
    };
    for await (const line of rowsIn(o, x.name)) {
      const r = JSON.parse(line);
      batch.push(Object.fromEntries(['id', ...x.late].map((c) => [c, r[c]])));
      if (batch.length >= 1000) await flush();
    }
    await flush();
  }
  // Un compte encore présent garde son mot de passe, son second facteur et son lien à l'annuaire. Un second facteur sans clé s'efface : il fermerait le compte.
  await t.q(`update users set totp_confirmed_at = null, totp_step = 0`);
  for (const g of guards)
    await t.q(
      `update users set password_hash = $2, must_change_password = $3, totp_secret = $4, totp_confirmed_at = $5, totp_step = $6, recovery_codes = $7, sso_subject = $8 where id = $1`,
      [g.id, g.passwordHash, g.mustChangePassword, g.totpSecret, g.totpConfirmedAt, g.totpStep, JSON.stringify(g.recoveryCodes), g.ssoSubject],
    );
  for (const c of sealed.connections) await t.q(`update connections set secrets = $2 where id = $1`, [c.id, JSON.stringify(c.secrets)]);
  for (const p of sealed.providers) await t.q(`update ai_providers set secret = $2 where id = $1`, [p.id, p.secret]);
  if (sealed.sso)
    await t.q(`update settings set value = jsonb_set(value, '{secret}', to_jsonb($1::text)) where key = 'connexion_unique'`, [sealed.sso]);
  // Ce qui n'a plus son secret s'arrête et le dit, plutôt que de paraître en service.
  const wanted = async (table: string, key = 'id') => {
    const out: string[] = [];
    for await (const l of rowsIn(o, table)) {
      const r = JSON.parse(l);
      if (r.attend_un_secret) out.push(r[key]);
    }
    return out;
  };
  const off = {
    connecteurs: (
      await t.q<any>(
        `update connections set status = 'a_configurer', checks = '[]', last_error = 'Secret à saisir de nouveau après la restauration' where secrets = '{}' and status not in ('a_configurer', 'suspendue') and id = any($1::text[]) returning name`,
        [await wanted('connections')],
      )
    ).map((r) => r.name as string),
    modeles: (
      await t.q<any>(
        `update ai_providers set active = false, check_error = 'Clé à saisir de nouveau après la restauration' where secret is null and active and id = any($1::text[]) returning name`,
        [await wanted('ai_providers')],
      )
    ).map((r) => r.name as string),
    annuaire:
      (await wanted('settings', 'key')).includes('connexion_unique') &&
      !!(await t.one(
        `update settings set value = value || '{"active": false}' where key = 'connexion_unique' and (value->>'active')::boolean and value->>'secret' is null returning 1 as x`,
      )),
  };
  if (
    !(await t.one(
      `select 1 from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'admin.utilisateurs' = any(r.permissions) limit 1`,
    ))
  )
    throw invalid('Cette sauvegarde ne contient aucun administrateur actif : plus personne ne pourrait gérer les comptes.');
  const now = (await t.one<{ n: number }>(`select licences_recompter($1) as n`, [seats]))!.n;
  // La personne qui restaure garde sa session si son compte existe encore. Les autres se reconnectent.
  if (k.x.createdBy && (await t.one(`select 1 from users where id = $1 and active`, [k.x.createdBy]))) {
    await t.update('transfers', k.x.id, { createdBy: k.x.createdBy });
    await t.update('jobs', k.jobId, { createdBy: k.x.createdBy });
    if (session) await t.insert('sessions', Object.fromEntries(Object.entries(session).filter(([c]) => c !== 'tenantId')));
  }
  // Le journal en place continue : une restauration n'efface pas ce qui s'est passé depuis. Celui d'une autre installation s'inscrit à la suite.
  const past = same ? 0 : await reinscribe(t, rowsIn(o, 'audit_log'), o.manifest.entreprise.nom);
  const from = `Sauvegarde ${same ? '' : `de « ${o.manifest.entreprise.nom} » `}du ${formatDateTime(o.manifest.at)}`,
    author = { id: k.x.createdBy ?? null, label: k.x.stats.auteur ?? host.tenant.name } as any;
  await journal(
    t,
    { id: null, label: author.label },
    {
      action: 'restaurer',
      objectType: 'donnees',
      summary: `${from} restaurée : ${plural(rows, 'ligne')}, ${plural(o.files.length, 'fichier')}${past ? `, ${plural(past, 'entrée')} de journal reprises` : ''}`,
      details: { licencesAvant: seats, licencesApres: now, aReconfigurer: off },
    },
  );
  await t.under(PLATEFORME, (p) =>
    platformJournal(
      p,
      { id: null, label: `${host.tenant.name}, ${author.label}` },
      {
        action: 'restaurer',
        objectType: 'entreprise',
        objectId: host.tenant.id,
        tenant: host.tenant.id,
        summary: `${from} restaurée par l’entreprise. Licences : ${seats} avant, ${now} après`,
      },
    ),
  );
  await t.update('transfers', k.x.id, {
    status: 'termine',
    progress: 100,
    step: null,
    finishedAt: new Date().toISOString(),
    stats: { ...k.x.stats, session: undefined, lignes: rows, fichiers: o.files.length, licences: now, aReconfigurer: off },
  });
}

/* ---------- Travaux ---------- */
const progress = (host: Host, id: string) => async (n: number, step: string) => {
  await host.db.q(`update transfers set progress = $2, step = $3 where id = $1`, [id, Math.round(n), step]);
};
export const backupJobs: Record<string, JobHandler> = {
  async sauvegarde(host, job) {
    const x = await host.db.one<any>(`update transfers set status = 'en_cours' where id = $1 returning *`, [job.payload.id]);
    if (x) await build(host, x.id, x.stats.auteur ?? null, progress(host, x.id));
  },
  async restauration(host, job) {
    const x = await host.db.one<any>(`update transfers set status = 'en_cours' where id = $1 and status <> 'termine' returning *`, [job.payload.id]);
    // Déjà faite : le service s'est arrêté juste après. Il ne reste qu'à rouvrir les écritures.
    if (!x) {
      await pause(host, false);
      return;
    }
    // Un contenu refusé le sera encore à la tentative suivante : rien ne sert de recommencer.
    await restore(host, x, job.id, progress(host, x.id)).catch((e) => {
      throw new FatalJobError(
        e instanceof AppError
          ? e.message
          : e?.code === '23505'
            ? `Des données de cette sauvegarde existent déjà chez une autre entreprise de ce service : ${ALREADY}`
            : String(e?.message ?? e).slice(0, 200),
      );
    });
  },
};
const failed: JobEnd = async (host, job, message) => {
  if (job.type === 'restauration') {
    await host.platform.q(`update tenants set maintenance = null where id = $1`, [host.tenant.id]);
    host.forget(host.tenant.id);
  }
  await host.db.q(`update transfers set status = 'echec', step = null, error = $2, finished_at = now() where id = $1`, [job.payload.id, message]);
};
export const backupEnds: Record<string, JobEnd> = { sauvegarde: failed, restauration: failed };
/** Efface les archives arrivées au bout de leur délai, puis les fichiers que plus rien ne cite depuis deux jours. */
export async function sweepTransfers(host: Host): Promise<number> {
  await host.db.q(`delete from transfers where expires_at < now() and status <> 'en_cours'`);
  return dropOrphans(host.blobs, host.db, new Date(Date.now() - 2 * 86_400_000));
}

/* ---------- Routes ---------- */
type C = Ctx<any, any>;
const log = (c: C, action: string, summary: string) => journal(c.db, c.user, { action, objectType: 'donnees', summary }, c.requestId),
  until = (hours = KEEP_HOURS) => new Date(Date.now() + hours * 3_600_000).toISOString(),
  who = (c: C) => `${c.user.firstName} ${c.user.lastName}`;
const FIELDS = `id, kind, status, name, size::float8, expected::float8, jsonb_array_length(parts) as parts, progress, step, error, stats - 'session' as stats, created_at, finished_at, expires_at`;
const one = async (c: C, kind: string, lock = false): Promise<any> => {
  const x = await c.db.one<any>(`select * from transfers where id = $1 and kind = $2${lock ? ' for update' : ''}`, [c.params.id, kind]);
  if (!x) throw notFound(kind === 'sauvegarde' ? 'Sauvegarde' : 'Restauration');
  return x;
};
export const backupRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/admin/sauvegardes',
    tag,
    summary: 'Sauvegardes et restaurations récentes',
    access,
    handler: (c) => c.db.q(`select ${FIELDS} from transfers order by created_at desc limit 20`),
  }),
  route({
    method: 'POST',
    path: '/admin/sauvegardes',
    tag,
    summary: 'Préparer une sauvegarde complète de l’entreprise',
    access,
    always: true,
    async handler(c) {
      if (await c.db.one(`select 1 from transfers where kind = 'sauvegarde' and status in ('en_attente', 'en_cours')`))
        throw conflict('Une sauvegarde est déjà en préparation.');
      const id = newId('trf');
      await c.db.insert('transfers', {
        id,
        kind: 'sauvegarde',
        name: `Adjugo ${c.host.tenant.slug} ${new Date().toISOString().slice(0, 10)}.zip`,
        stats: { auteur: who(c) },
        createdBy: c.user.id,
        expiresAt: until(),
      });
      await enqueue(c.db, 'sauvegarde', { id }, { userId: c.user.id, maxAttempts: 2 });
      await log(c, 'exporter', 'Sauvegarde complète demandée');
      return { id };
    },
  }),
  route({
    method: 'GET',
    path: '/admin/sauvegardes/:id',
    tag,
    summary: 'Avancement d’une sauvegarde ou d’une restauration',
    access,
    async handler(c) {
      const x = await c.db.one(`select ${FIELDS} from transfers where id = $1`, [c.params.id]);
      if (!x) throw notFound('Sauvegarde');
      return x;
    },
  }),
  route({
    method: 'GET',
    path: '/admin/sauvegardes/:id/fichier',
    tag,
    summary: 'Télécharger une sauvegarde prête',
    access,
    async handler(c) {
      const x = await one(c, 'sauvegarde');
      if (x.status !== 'pret') throw conflict('Cette sauvegarde n’est pas prête.');
      await log(c, 'exporter', `Sauvegarde du ${formatDay(x.createdAt, 'plein')} téléchargée`);
      let i = 0;
      return new Response(
        new ReadableStream<Uint8Array>({
          async pull(to) {
            const key = x.parts[i++];
            if (!key) {
              to.close();
              return;
            }
            to.enqueue(await c.host.blobs.get(c.host.db, key));
          },
        }),
        {
          headers: {
            'content-type': 'application/zip',
            'content-length': String(x.size),
            'content-disposition': `attachment; filename="${x.name}"; filename*=UTF-8''${encodeURIComponent(x.name)}`,
            'x-content-type-options': 'nosniff',
            'cache-control': 'private, no-store',
          },
        },
      );
    },
  }),
  route({
    method: 'DELETE',
    path: '/admin/sauvegardes/:id',
    tag,
    summary: 'Effacer une sauvegarde ou un envoi',
    access,
    always: true,
    async handler(c) {
      const x = await c.db.one<any>(`delete from transfers where id = $1 and status <> 'en_cours' returning parts`, [c.params.id]);
      if (!x) throw conflict('Cette opération est en cours, ou n’existe plus.');
      await c.host.blobs.remove(c.db, x.parts);
    },
  }),
  route({
    method: 'POST',
    path: '/admin/restaurations',
    tag,
    summary: 'Annoncer l’envoi d’une sauvegarde à restaurer',
    access,
    always: true,
    body: z.object({ name: z.string().trim().min(1).max(200), size: z.number().int().min(100) }),
    async handler(c) {
      const go = c.host.tenant.quotas.stockageGo,
        max = go === null ? 200 : go * 1.5 + 1;
      if (c.body.size > max * 1024 * MB)
        throw invalid(`Cette archive pèse ${fileSize(c.body.size)}, au-delà des ${Math.round(max)} Go admis pour votre entreprise.`);
      for (const x of await c.db.q<any>(
        `delete from transfers where kind = 'restauration' and status = 'reception' and created_by = $1 returning parts`,
        [c.user.id],
      ))
        await c.host.blobs.remove(c.db, x.parts);
      const id = newId('trf');
      await c.db.insert('transfers', {
        id,
        kind: 'restauration',
        status: 'reception',
        name: c.body.name,
        expected: c.body.size,
        createdBy: c.user.id,
        expiresAt: until(),
      });
      return { id, part: PART };
    },
  }),
  route({
    method: 'PUT',
    path: '/admin/restaurations/:id/morceaux/:rang',
    tag,
    summary: 'Envoyer un morceau de l’archive, dans l’ordre',
    access,
    always: true,
    upload: { morceau: `Octets du morceau : ${PART / MB} Mo, moins pour le dernier.` },
    async handler(c) {
      const f = (await formOf(c.request)).piece('morceau'),
        x = await one(c, 'restauration', true),
        rank = Number(c.params.rang),
        size = Number(x.size),
        left = Number(x.expected) - size;
      if (!f) throw invalid('Aucun morceau reçu.');
      if (x.status !== 'reception') throw conflict('Cet envoi est terminé.');
      // Un morceau renvoyé après une coupure est déjà là : l'envoi reprend au suivant.
      if (rank < x.parts.length) return { received: size, expected: Number(x.expected) };
      if (rank !== x.parts.length) throw conflict(`Le morceau ${x.parts.length} est attendu.`);
      if (f.bytes.length !== Math.min(PART, left)) throw invalid('Ce morceau n’a pas la taille attendue.');
      const key = await c.host.blobs.put(c.db, f.bytes);
      await c.db.update('transfers', x.id, { parts: [...x.parts, key], size: size + f.bytes.length });
      return { received: size + f.bytes.length, expected: Number(x.expected) };
    },
  }),
  route({
    method: 'GET',
    path: '/admin/restaurations/:id/controle',
    tag,
    summary: 'Lire ce que contient l’archive reçue, avant de remplacer quoi que ce soit',
    access,
    async handler(c) {
      const x = await one(c, 'restauration');
      if (Number(x.size) !== Number(x.expected)) throw conflict('L’archive n’est pas encore reçue en entier.');
      const i = await c.db.tx((t) => inspect(c.host, t, x)),
        me = i.people.find((p) => p.id === c.user.id);
      return {
        at: i.manifest.at,
        firm: i.manifest.entreprise.nom,
        author: i.manifest.auteur,
        same: i.same,
        rows: i.rows,
        affairs: i.affairs,
        files: i.files,
        accounts: i.people.length,
        seats: i.seats,
        seatsNow: i.now,
        seatCap: i.cap,
        admins: i.admins.map((p) => ({ name: p.name, email: p.email })),
        keepsMe: !!me?.on,
        blocked: i.taken
          ? `Cette sauvegarde vient de « ${i.manifest.entreprise.nom} », encore ouverte sur ce service : ${ALREADY}`
          : !i.admins.length
            ? 'Cette sauvegarde ne contient aucun administrateur actif.'
            : i.cap !== null && i.seats > i.cap && i.seats > i.now
              ? `Cette sauvegarde porte ${i.seats} licences actives, pour un plafond de ${i.cap}. Relevez le plafond avant de restaurer.`
              : null,
      };
    },
  }),
  route({
    method: 'POST',
    path: '/admin/restaurations/:id/lancement',
    tag,
    summary: 'Remplacer les données de l’entreprise par celles de l’archive',
    access,
    always: true,
    body: z.object({ confirmation: z.string() }),
    async handler(c) {
      const x = await one(c, 'restauration', true);
      if (c.body.confirmation.trim() !== c.host.tenant.name)
        throw invalid(`Recopiez le nom de l’entreprise, « ${c.host.tenant.name} », pour confirmer le remplacement de toutes ses données.`);
      if (x.status !== 'reception' || Number(x.size) !== Number(x.expected))
        throw conflict('L’archive n’est pas reçue en entier, ou la restauration est déjà lancée.');
      await c.db.update('transfers', x.id, { status: 'en_attente', stats: { auteur: who(c), session: c.sessionId } });
      await enqueue(c.db, 'restauration', { id: x.id }, { userId: c.user.id, maxAttempts: 1 });
      await log(c, 'restaurer', `Restauration demandée depuis « ${x.name} »`);
    },
  }),
];
