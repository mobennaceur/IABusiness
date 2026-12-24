/** Connecteurs : configuration, essais, rythmes, historique, dossier partagé d'une affaire, adresse d'entrée. */
import { z } from 'zod';
import { CONNECTORS, CONNECTOR_KINDS, missingFields, type ConnectorKind, type Field, type Use } from '@shared/connectors.ts';
import { EVENT_KEYS, type EventKey } from '@shared/events.ts';
import { isArchive } from '@engine/documents/archive.ts';
import { checkSignature } from '@engine/documents/parse.ts';
import { directory } from '../../integrations/microsoft.ts';
import { HIDDEN, hiddenSql } from '../../kernel/access.ts';
import type { Core, Host } from '../../kernel/core.ts';
import { newId, newToken, sha256 } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError, conflict, invalid, notFound, unavailable } from '../../kernel/errors.ts';
import { enqueue } from '../../kernel/jobs.ts';
import { journal } from '../../kernel/journal.ts';
import { outboundUrl } from '../../kernel/outbound.ts';
import { route, type Ctx, type Route } from '../../kernel/route.ts';
import { meter } from '../../kernel/tenancy.ts';
import { PERSON } from '../common.ts';
import { verifySignature } from './events.ts';
import { receive } from './intake.ts';
import { probe } from './runner.ts';
import { connectionFor, crmOf, dropTokens, graphOf, linksOf, openConnection, readyFor, rowOf, type Row } from './store.ts';
import { affairFolder, depositFiles, importRemote, remoteFiles, SYNCS } from './sync.ts';

const access = { profil: 'admin.integrations' as const },
  feature = 'connecteurs' as const,
  tag = 'Connecteurs';
const input = z
  .object({
    name: z.string().trim().min(2).max(80),
    settings: z.record(z.string().max(40), z.union([z.string().trim().max(500), z.record(z.string().max(40), z.string().trim().max(120))])),
    secrets: z.record(z.string().max(40), z.string().trim().max(4000).nullable()),
    uses: z.array(z.string()).max(12),
    events: z.array(z.enum(EVENT_KEYS as [EventKey, ...EventKey[]])),
  })
  .partial();
type Input = z.output<typeof input>;

function cleanValue(f: Field, raw: unknown): string | Record<string, string> {
  if (f.type === 'correspondance')
    return Object.fromEntries(Object.entries(typeof raw === 'object' && raw ? (raw as Record<string, string>) : {}).filter(([, v]) => v));
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v) return '';
  if (f.type === 'adresse') return outboundUrl(v);
  if (f.type === 'courriel' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw invalid(`${f.label} : adresse de courriel attendue.`);
  if (f.type === 'choix' && !(v in f.options!)) throw invalid(`${f.label} : choix inconnu.`);
  if (f.pattern && !new RegExp(f.pattern).test(v)) throw invalid(`${f.label} : format inattendu.${f.example ? ` Exemple : ${f.example}` : ''}`);
  return v;
}
/** Prépare les valeurs à enregistrer : réglages contrôlés, secrets chiffrés, usages connus. */
async function prepare(
  host: Host,
  kind: ConnectorKind,
  b: Input,
  before: Row | null,
): Promise<{ row: Record<string, unknown>; shown: Record<string, string>; changed: boolean }> {
  const def = CONNECTORS[kind],
    settings: Record<string, any> = { ...before?.settings },
    secrets: Record<string, string> = { ...before?.secrets },
    shown: Record<string, string> = {},
    field = (k: string) => def.fields.find((f) => f.key === k);
  for (const [k, v] of Object.entries(b.settings ?? {})) {
    const f = field(k);
    if (!f || f.type === 'secret') throw invalid(`Réglage inconnu : ${k}.`);
    settings[k] = cleanValue(f, v);
  }
  // Un secret appartient à l'adresse pour laquelle il a été saisi : si elle change, il est effacé et se ressaisit.
  const moved =
    !!before &&
    def.fields.some(
      (f) =>
        f.type === 'adresse' &&
        f.required === true &&
        settings[f.key] !== before.settings[f.key] &&
        before.settings[f.key] &&
        new URL(settings[f.key] || 'https://vide.invalid').origin !== new URL(before.settings[f.key]).origin,
    );
  if (moved) for (const k of Object.keys(secrets)) delete secrets[k];
  for (const [k, v] of Object.entries(b.secrets ?? {})) {
    const f = field(k);
    if (!f || f.type !== 'secret') throw invalid(`Secret inconnu : ${k}.`);
    if (!v) delete secrets[k];
    else secrets[k] = await sealed(host, f.key === 'adresse' ? outboundUrl(v) : v);
  }
  if (kind === 'webhook' && !secrets.signature) {
    shown.signature = newToken();
    secrets.signature = await sealed(host, shown.signature);
  }
  const known = def.uses.map((u) => u.key),
    uses = (b.uses ?? before?.uses ?? (known.length === 1 ? known : [])) as Use[];
  if (uses.some((u) => !known.includes(u))) throw invalid('Usage inconnu pour ce connecteur.');
  const events = known.includes('evenements') ? (b.events ?? before?.events ?? []) : [],
    changed = !before || b.settings !== undefined || b.secrets !== undefined || b.uses !== undefined;
  const has = (k: string) => (field(k)?.type === 'secret' ? !!secrets[k] : !!settings[k] || !!field(k)?.initial),
    missing = missingFields(kind, uses, has, (k) => settings[k] ?? '');
  return {
    shown,
    changed,
    row: {
      settings,
      secrets,
      uses,
      events,
      ...(changed
        ? {
            status: before?.status === 'suspendue' ? 'suspendue' : missing.length || !uses.length ? 'a_configurer' : 'a_verifier',
            checks: [],
            lastError: null,
          }
        : {}),
      updatedAt: new Date().toISOString(),
    },
  };
}
async function sealed(host: Host, v: string): Promise<string> {
  if (host.mode === 'navigateur')
    throw unavailable(
      'Cet espace tourne dans votre navigateur, sans serveur pour garder un secret ni appeler un service tiers. Les connecteurs s’activent sur une installation serveur.',
    );
  return host.vault.seal(v);
}
/** Une ligne de rythme par usage qui se synchronise ; les usages retirés perdent la leur. */
async function rhythms(db: Db, id: string, kind: ConnectorKind, uses: Use[]): Promise<void> {
  const wanted = CONNECTORS[kind].uses.filter((u) => uses.includes(u.key) && u.runs);
  await db.q(`delete from connection_syncs where connection_id = $1 and task <> all($2::text[])`, [id, wanted.map((u) => u.key)]);
  for (const u of wanted)
    await db.q(`insert into connection_syncs (id, connection_id, task, every_minutes) values ($1, $2, $3, $4) on conflict do nothing`, [
      newId('ryt'),
      id,
      u.key,
      u.every ?? null,
    ]);
}
const view = ({ secrets, ...r }: Row & Record<string, any>) => ({ ...r, secrets: Object.keys(secrets) });
const log = (c: Ctx<any, any>, action: string, id: string, summary: string, details?: unknown) =>
  journal(c.db, c.user, { action, objectType: 'connecteur', objectId: id, summary, details }, c.requestId);
const affairOf = async (c: Ctx<any, any>) =>
  (await c.db.one<any>(
    `select a.id, a.reference, a.name, a.confidentiality, k.name as client_name from affairs a join clients k on k.id = a.client_id where a.id = $1`,
    [c.affair.id],
  ))!;
async function sharing(c: Ctx<any, any>) {
  const conn = await connectionFor(c.host, 'fichiers', 'Le dossier partagé'),
    affair = await affairOf(c);
  if (affair.confidentiality === 'restreinte' && !conn.confidential)
    throw new AppError(403, 'restreinte', 'Cette affaire est restreinte : la connexion n’est pas autorisée à la transmettre.');
  return { conn, affair };
}

export const connectorRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/connecteurs',
    tag,
    feature,
    summary: 'Connexions de l’entreprise',
    access,
    async handler(c) {
      const rows = await c.db.q<any>(
        `select k.*, ${PERSON('u', 'author')}, (select count(*)::int from external_links l where l.connection_id = k.id) as links, coalesce((select jsonb_agg(jsonb_build_object('task', s.task, 'every', s.every_minutes, 'nextRunAt', s.next_run_at, 'lastRunAt', s.last_run_at, 'lastStatus', s.last_status) order by s.task) from connection_syncs s where s.connection_id = k.id), '[]') as syncs, (select count(*)::int from deliveries d where d.connection_id = k.id and d.status = 'echec' and d.created_at > now() - interval '7 days') as failed_deliveries from connections k left join users u on u.id = k.created_by order by k.created_at`,
      );
      return {
        ready: c.host.mode === 'serveur' && c.host.vault.ready,
        reason:
          c.host.mode === 'navigateur'
            ? 'Cet espace tourne dans votre navigateur, sans serveur pour garder un secret ni appeler un service tiers. Les procédures sont consultables ; les connexions s’activent sur une installation serveur.'
            : c.host.vault.ready
              ? null
              : 'Le coffre des secrets est fermé : l’exploitant doit définir ADJUGO_SECRET_KEY sur le serveur.',
        connections: rows.map(({ entryHash, ...r }) => view(r)),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/connecteurs/usages',
    tag,
    summary: 'Ce que les connexions ouvrent à tous',
    access: 'connecte',
    async handler(c) {
      if (!c.host.tenant.features.has(feature)) return {};
      const out: Record<string, string> = {};
      for (const use of ['fichiers', 'agenda', 'courriel', 'taches', 'opportunites', 'consultants'] as Use[]) {
        const [r] = await readyFor(c.db, use);
        if (r) out[use] = r.name;
      }
      return out;
    },
  }),
  route({
    method: 'POST',
    path: '/connecteurs',
    tag,
    feature,
    summary: 'Ajouter une connexion',
    access,
    body: input.extend({ kind: z.enum(CONNECTOR_KINDS as [ConnectorKind, ...ConnectorKind[]]) }),
    async handler(c) {
      const { kind, ...b } = c.body,
        def = CONNECTORS[kind];
      if (!def.many && (await c.db.one(`select 1 from connections where kind = $1`, [kind])))
        throw conflict(`${def.name} est déjà déclaré. Modifiez la connexion existante.`);
      const { row, shown } = await prepare(c.host, kind, b, null),
        id = newId('cnx'),
        entry = kind === 'entree' ? newToken() : null;
      if (entry && c.host.mode === 'navigateur') await sealed(c.host, entry);
      await c.db.insert('connections', {
        id,
        kind,
        name: b.name ?? def.name,
        ...row,
        ...(entry ? { entryHash: await sha256(entry) } : {}),
        createdBy: c.user.id,
      });
      await rhythms(c.db, id, kind, row.uses as Use[]);
      await log(c, 'creer', id, `Connexion ajoutée : ${b.name ?? def.name}`, { usages: row.uses });
      return { id, ...shown, ...(entry ? { address: `${c.core.origin}/api/entrees/${entry}` } : {}) };
    },
  }),
  route({
    method: 'PATCH',
    path: '/connecteurs/:id',
    tag,
    feature,
    summary: 'Modifier une connexion',
    access,
    body: input,
    async handler(c) {
      const before = await rowOf(c.db, c.params.id!),
        { row, shown, changed } = await prepare(c.host, before.kind, c.body, before);
      await c.db.update('connections', before.id, { ...row, ...(c.body.name ? { name: c.body.name } : {}) });
      if (changed) {
        await rhythms(c.db, before.id, before.kind, row.uses as Use[]);
        dropTokens(before.id);
      }
      // Les noms des secrets remplacés suffisent au journal ; leurs valeurs n'y entrent jamais.
      await log(c, 'modifier', before.id, `Connexion modifiée : ${c.body.name ?? before.name}`, {
        reglages: Object.keys(c.body.settings ?? {}),
        secrets: Object.keys(c.body.secrets ?? {}),
        usages: row.uses,
        evenements: row.events,
      });
      return { ...shown, status: row.status ?? before.status };
    },
  }),
  route({
    method: 'DELETE',
    path: '/connecteurs/:id',
    tag,
    feature,
    summary: 'Supprimer une connexion et ses liens',
    access,
    async handler(c) {
      const r = await rowOf(c.db, c.params.id!);
      await c.db.remove('connections', r.id);
      dropTokens(r.id);
      await log(c, 'supprimer', r.id, `Connexion supprimée : ${r.name}`);
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/connecteurs/:id/essai',
    tag,
    feature,
    summary: 'Essayer chaque usage par un appel réel',
    access,
    async handler(c) {
      const r = await rowOf(c.db, c.params.id!);
      if (r.status === 'suspendue') throw conflict('Réactivez la connexion avant de l’essayer.');
      if (r.status === 'a_configurer') throw conflict('Des réglages manquent encore.');
      if (c.host.mode === 'navigateur') await sealed(c.host, '');
      dropTokens(r.id);
      const checks = await probe(c.host, r.id, c.user.email);
      await log(c, 'essayer', r.id, `Essai de « ${r.name} » : ${checks.filter((x) => x.ok).length} sur ${checks.length} usages`, {
        resultats: checks,
      });
      return { checks, status: (await rowOf(c.db, r.id)).status };
    },
  }),
  route({
    method: 'POST',
    path: '/connecteurs/:id/etat',
    tag,
    feature,
    summary: 'Suspendre ou réactiver une connexion',
    access,
    body: z.object({ active: z.boolean() }),
    async handler(c) {
      const r = await rowOf(c.db, c.params.id!);
      if (c.body.active === (r.status !== 'suspendue')) return;
      await c.db.update('connections', r.id, { status: c.body.active ? 'a_verifier' : 'suspendue', checks: [], updatedAt: new Date().toISOString() });
      await log(c, c.body.active ? 'reactiver' : 'suspendre', r.id, `Connexion ${c.body.active ? 'réactivée, à essayer' : 'suspendue'} : ${r.name}`);
    },
  }),
  route({
    method: 'PUT',
    path: '/connecteurs/:id/rythmes/:usage',
    tag,
    feature,
    summary: 'Régler le rythme d’une synchronisation',
    access,
    body: z.object({ every: z.number().int().min(5).max(10_080).nullable() }),
    async handler(c) {
      const s = await c.db.one<any>(
        `update connection_syncs set every_minutes = $3::int, next_run_at = case when $3::int is null then null else now() + make_interval(mins => $3::int) end where connection_id = $1 and task = $2 returning id`,
        [c.params.id, c.params.usage, c.body.every],
      );
      if (!s) throw notFound('Synchronisation');
      await log(
        c,
        'regler',
        c.params.id!,
        c.body.every
          ? `Synchronisation « ${c.params.usage} » toutes les ${c.body.every} minutes`
          : `Synchronisation « ${c.params.usage} » à la demande`,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/connecteurs/:id/synchronisations/:usage',
    tag,
    feature,
    summary: 'Lancer une synchronisation',
    access,
    async handler(c) {
      const r = await rowOf(c.db, c.params.id!),
        task = c.params.usage as Use;
      if (!SYNCS[task] || !r.uses.includes(task)) throw notFound('Synchronisation');
      if (!(await readyFor(c.db, task)).some((x) => x.id === r.id)) throw conflict('Lancez d’abord un essai : cet usage n’est pas opérationnel.');
      return {
        jobId: await enqueue(c.db, 'synchronisation', { connectionId: r.id, task, trigger: 'manuel' }, { userId: c.user.id, maxAttempts: 1 }),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/connecteurs/:id/historique',
    tag,
    feature,
    summary: 'Synchronisations et envois récents',
    access,
    async handler(c) {
      await rowOf(c.db, c.params.id!);
      const p: unknown[] = [c.params.id],
        shut = hiddenSql(c.user, p),
        q: unknown[] = [];
      // Une ligne de synchronisation cite l'affaire en toutes lettres : celle qui nomme une affaire fermée à la personne est tue.
      const secret = (await c.db.q<any>(`select a.reference, a.name from affairs a where ${hiddenSql(c.user, q)}`, q)).flatMap(
          (a) => [a.reference, a.name] as string[],
        ),
        told = (x: any) => ({
          ...x,
          lines: ((x.lines ?? []) as { ok: boolean; text: string }[]).map((l) =>
            secret.some((s) => l.text.includes(s)) ? { ...l, text: HIDDEN } : l,
          ),
        });
      return {
        runs: (
          await c.db.q<any>(
            `select r.*, ${PERSON('u', 'requester')} from connection_runs r left join users u on u.id = r.requested_by where r.connection_id = $1 order by r.started_at desc limit 60`,
            [c.params.id],
          )
        ).map(told),
        deliveries: await c.db.q(
          `select d.id, d.event, d.status, d.attempts, d.response_status, d.response_excerpt, d.duration_ms, d.created_at, d.delivered_at, case when ${shut} then '${HIDDEN}' else d.payload->>'resume' end as summary, case when not ${shut} then a.reference end as reference from deliveries d left join affairs a on a.id = d.affair_id where d.connection_id = $1 order by d.created_at desc limit 100`,
          p,
        ),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/connecteurs/:id/envois/:envoi/reprise',
    tag,
    feature,
    summary: 'Renvoyer un événement en échec',
    access,
    async handler(c) {
      const d = await c.db.one<any>(
        `update deliveries set status = 'en_attente', response_excerpt = null where id = $1 and connection_id = $2 and status = 'echec' returning id`,
        [c.params.envoi, c.params.id],
      );
      if (!d) throw conflict('Seul un envoi en échec se reprend.');
      await enqueue(c.db, 'livraison', { id: d.id }, { userId: c.user.id, maxAttempts: 6 });
    },
  }),
  route({
    external: true,
    method: 'GET',
    path: '/connecteurs/:id/etapes',
    tag,
    feature,
    summary: 'Étapes connues du CRM',
    access,
    async handler(c) {
      const conn = await openConnection(c.host, c.params.id!);
      if (CONNECTORS[conn.kind].family !== 'crm') throw notFound('CRM');
      return crmOf(c.host, conn).stages();
    },
  }),
  route({
    external: true,
    method: 'GET',
    path: '/connecteurs/:id/annuaire',
    tag,
    feature,
    summary: 'Personnes de l’annuaire, avec leur compte ici',
    access: { profil: 'admin.utilisateurs' },
    async handler(c) {
      const conn = await openConnection(c.host, c.params.id!);
      if (conn.kind !== 'microsoft365' || !conn.uses.includes('annuaire')) throw conflict('L’annuaire n’est pas activé sur cette connexion.');
      const people = await directory(graphOf(c.host, conn), conn.get('groupe') || null),
        users = new Map((await c.db.q<any>(`select id, lower(email) as email, active, licensed from users`)).map((u) => [u.email, u])),
        links = new Map((await linksOf(c.db, conn.id, 'utilisateur')).map((l) => [l.externalId, l.objectId]));
      return people
        .map((p) => {
          const u = users.get(p.email) ?? [...users.values()].find((x) => x.id === links.get(p.id));
          return { ...p, account: u ? { id: u.id, active: u.active, licensed: u.licensed } : null };
        })
        .sort((a, b) => a.lastName.localeCompare(b.lastName, 'fr'));
    },
  }),
  route({
    method: 'POST',
    path: '/connecteurs/:id/annuaire',
    tag,
    feature,
    summary: 'Ouvrir des comptes pour des personnes de l’annuaire',
    access: { profil: 'admin.utilisateurs' },
    body: z.object({
      people: z
        .array(
          z.object({
            id: z.string().max(80),
            firstName: z.string().trim().min(1).max(80),
            lastName: z.string().trim().min(1).max(80),
            email: z.email().max(200),
            jobTitle: z.string().trim().max(120).nullish(),
          }),
        )
        .min(1)
        .max(200),
      roleIds: z.array(z.string()).max(6),
      divisionId: z.string().nullish(),
      activityId: z.string().nullish(),
      licensed: z.boolean().default(false),
    }),
    async handler(c) {
      const { people, ...b } = c.body,
        conn = await rowOf(c.db, c.params.id!),
        created: { id: string; email: string; link: string | null; sent: boolean }[] = [],
        left: { email: string; message: string }[] = [];
      for (const { id: external, ...p } of people)
        try {
          await c.db.savepoint(async () => {
            const u = await c.call('POST', '/admin/utilisateurs', {
              ...p,
              jobTitle: p.jobTitle || 'À préciser',
              email: p.email.toLowerCase(),
              ...b,
              invite: true,
            });
            await c.db.q(
              `insert into external_links (id, connection_id, object_type, object_id, external_id) values ($1, $2, 'utilisateur', $3, $4) on conflict do nothing`,
              [newId('lie'), conn.id, u.id, external],
            );
            created.push({ id: u.id, email: p.email, link: u.link ?? null, sent: !!u.sent });
          });
        } catch (e) {
          if (!(e instanceof AppError) || e.status === 403) throw e;
          left.push({ email: p.email, message: e.message });
        }
      return { created, left };
    },
  }),

  /* ---------- Dossier partagé et liens d'une affaire ---------- */
  route({
    external: true,
    method: 'GET',
    path: '/affaires/:affairId/dossier-partage',
    tag,
    feature,
    summary: 'Contenu du dossier SharePoint ou OneDrive de l’affaire',
    access: { affaire: 'document.importer' },
    async handler(c) {
      if (!(await readyFor(c.db, 'fichiers')).length) return { connection: null, folder: null, files: [] };
      const { conn } = await sharing(c),
        known = await c.db.one<any>(`select * from external_links where connection_id = $1 and object_type = 'dossier' and object_id = $2`, [
          conn.id,
          c.affair.id,
        ]);
      if (!known) return { connection: conn.name, folder: null, files: [] };
      return {
        connection: conn.name,
        folder: { name: known.data.nom, place: known.data.emplacement, url: known.externalUrl },
        files: await remoteFiles(c.host, conn, c.affair.id, { drive: known.data.drive, folder: known.externalId }),
      };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/affaires/:affairId/dossier-partage',
    tag,
    feature,
    summary: 'Créer le dossier partagé de l’affaire',
    access: { affaire: 'document.importer' },
    async handler(c) {
      const { conn, affair } = await sharing(c),
        at = await affairFolder(c.host, conn, affair);
      if (at.created)
        await c.db.tx((t) =>
          journal(
            t,
            c.user,
            { action: 'partager', objectType: 'document', affairId: affair.id, summary: `Dossier partagé créé dans ${conn.name}` },
            c.requestId,
          ),
        );
      return { url: at.url, created: at.created };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/affaires/:affairId/dossier-partage/import',
    tag,
    feature,
    summary: 'Reprendre des pièces du dossier partagé',
    access: { affaire: 'document.importer' },
    body: z.object({ ids: z.array(z.string()).min(1).max(50) }),
    async handler(c) {
      const { conn, affair } = await sharing(c),
        at = await affairFolder(c.host, conn, affair),
        files = await remoteFiles(c.host, conn, affair.id, at),
        done: string[] = [],
        left: { name: string; message: string }[] = [];
      for (const f of files.filter((x) => c.body.ids.includes(x.id)))
        try {
          await importRemote(c.host, conn, affair.id, at.drive, f, c.user);
          done.push(f.name);
        } catch (e) {
          if (!(e instanceof AppError)) throw e;
          left.push({ name: f.name, message: e.message });
        }
      return { done, left };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/affaires/:affairId/dossier-partage/depot',
    tag,
    feature,
    summary: 'Déposer des documents dans le dossier partagé',
    access: { affaire: 'document.importer' },
    body: z.object({ documentIds: z.array(z.string()).min(1).max(50) }),
    async handler(c) {
      const { conn, affair } = await sharing(c),
        docs = await c.db.q<any>(
          `select d.id, d.kind, d.confidentiality, v.file_name, v.mime, v.blob_key from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version where d.affair_id = $1 and d.deleted_at is null and d.id = any($2::text[])`,
          [affair.id, c.body.documentIds],
        );
      if (
        docs.some(
          (d) =>
            (['chiffrage', 'proposition'].includes(d.kind) && !c.can('chiffrage.voir')) ||
            (d.confidentiality === 'restreinte' && c.reach === 'contribution'),
        )
      )
        throw new AppError(403, 'interdit', 'Un des documents ne vous est pas ouvert.');
      const done = await depositFiles(
        c.host,
        conn,
        affair,
        await Promise.all(docs.map(async (d) => ({ name: d.fileName, type: d.mime, bytes: await c.host.blobs.get(c.db, d.blobKey), key: d.id }))),
      );
      await c.db.tx((t) =>
        journal(
          t,
          c.user,
          {
            action: 'deposer',
            objectType: 'document',
            affairId: affair.id,
            summary: `Déposé dans ${conn.name} : ${done.map((x) => x.name).join(', ')}`,
          },
          c.requestId,
        ),
      );
      return { done };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/liens',
    tag,
    summary: 'Objets externes liés à l’affaire',
    access: { affaire: 'lecture' },
    handler: async (c) =>
      (
        await c.db.q<any>(
          `select l.object_type, l.object_id, l.external_id, l.external_url, l.synced_at, k.name as connection, k.kind, case when l.object_type = 'affaire' then l.data end as data from external_links l join connections k on k.id = l.connection_id where l.affair_id = $1 and l.object_type in ('affaire', 'dossier', 'tache', 'fichier', 'depot') and l.external_url is not null order by l.synced_at desc`,
          [c.affair.id],
        )
      ).map((l) =>
        l.data
          ? {
              ...l,
              data: {
                nom: l.data.nom,
                etape: l.data.etape,
                etat: l.data.etat,
                ...(c.can('chiffrage.voir') ? { montant: l.data.montant, cloture: l.data.cloture } : {}),
              },
            }
          : l,
      ),
  }),

  /* ---------- Adresse d'entrée ---------- */
  route({
    external: true,
    method: 'POST',
    path: '/entrees/:jeton',
    tag,
    summary: 'Déposer une consultation depuis un autre système',
    access: 'public',
    async handler(c) {
      const found = await entryOf(c.core, c.params.jeton!);
      if (!found) throw new AppError(404, 'introuvable', 'Cette adresse n’existe pas ou plus.');
      const host = await c.core.at(found.tenantId),
        conn = await openConnection(host, found.id),
        raw = await c.request.text();
      if (conn.secrets.signature && !(await verifySignature(conn.secret('signature'), raw, c.request.headers.get('x-adjugo-signature'))))
        throw new AppError(401, 'signature', 'Signature absente, fausse ou trop ancienne.');
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        throw invalid('Le corps doit être un JSON.');
      }
      const parsed = entry.safeParse(json);
      if (!parsed.success)
        throw invalid(
          `Consultation refusée : ${parsed.error.issues
            .map((i) => `${i.path.join('.') || 'corps'}, ${i.message}`)
            .slice(0, 5)
            .join(' ; ')}`,
        );
      const b = parsed.data,
        files = b.fichiers.map((f) => {
          let bytes: Uint8Array;
          try {
            bytes = Uint8Array.from(atob(f.contenu), (x) => x.charCodeAt(0));
            if (!isArchive(f.nom)) checkSignature(f.nom, bytes);
          } catch (e: any) {
            throw invalid(`${f.nom} : ${e?.name === 'InvalidCharacterError' ? 'contenu en base64 attendu' : e.message}`);
          }
          return { name: f.nom, type: '', bytes };
        });
      if (files.reduce((n, f) => n + f.bytes.length, 0) > ENTRY_MAX) throw invalid('Les fichiers dépassent 20 Mo au total.');
      const r = await receive(host, {
        connectionId: conn.id,
        source: conn.id,
        externalId: b.reference,
        externalUrl: b.lien ?? null,
        title: b.titre,
        clientName: b.client,
        sender: b.contact,
        summary: b.resume,
        amount: b.montant,
        dueAt: b.echeance ? new Date(b.echeance).toISOString() : null,
        files,
        data: {},
      });
      await meter(host.db, 'appels_api');
      return new Response(JSON.stringify({ id: r.id, statut: r.state }), { status: 202, headers: { 'content-type': 'application/json' } });
    },
  }),
];
export const ENTRY_MAX = 20 * 1024 * 1024;
const entry = z.object({
  reference: z.string().trim().min(1).max(160),
  titre: z.string().trim().min(3).max(200),
  client: z.string().trim().max(160).nullish(),
  resume: z.string().trim().max(4000).nullish(),
  echeance: z.string().datetime({ offset: true, message: 'date ISO 8601 avec fuseau attendue' }).nullish(),
  montant: z.number().positive().max(1e10).nullish(),
  contact: z.string().trim().max(200).nullish(),
  lien: z.url().max(500).nullish(),
  fichiers: z
    .array(z.object({ nom: z.string().trim().min(3).max(180), contenu: z.string() }))
    .max(20)
    .default([]),
});
/** Entrée désignée par un jeton. L'hôte serveur s'en sert aussi pour n'accepter un corps lourd que sur une adresse connue. */
export async function entryOf(core: Core, token: string): Promise<{ id: string; tenantId: string } | null> {
  return (
    (await core.platform.one<{ id: string; tenantId: string }>(
      `select c.id, c.tenant_id from connections c join tenants t on t.id = c.tenant_id where c.entry_hash = $1 and c.status <> 'suspendue' and t.status in ('essai', 'active')`,
      [await sha256(token)],
    )) ?? null
  );
}
