/** Données personnelles : conservation, demandes des personnes, destinataires et registre. */
import { z } from 'zod';
import { today } from '@shared/dates.ts';
import { ofName, plural } from '@shared/format.ts';
import { CONNECTORS, type ConnectorKind, type Use } from '@shared/connectors.ts';
import { DEFAULT_RETENTION, REGISTER, type Retention } from '@shared/privacy.ts';
import { HIDDEN, hiddenSql, visibleSql, type Principal } from '../kernel/access.ts';
import { FILE_KEYS } from '../kernel/blobs.ts';
import type { Host } from '../kernel/core.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { file, route, type Ctx, type Route } from '../kernel/route.ts';
import { notAbove } from './admin.ts';

const tag = 'Données personnelles',
  access = { profil: 'admin.donnees' as const };
export const retentionOf = async (db: Db): Promise<Retention> => ({
  ...DEFAULT_RETENTION,
  ...((await db.one<any>(`select value from settings where key = 'conservation'`))?.value ?? {}),
});

/** Ménage quotidien : ne touche qu'aux traces. Une affaire ou un profil ne disparaît que sur décision d'une personne. */
export async function sweep(host: Host, force = false): Promise<Record<string, number> | null> {
  const { db } = host,
    r = await retentionOf(db),
    last = (await db.one<any>(`select value from settings where key = 'menage'`))?.value?.le;
  if (!force && last === today()) return null;
  const out: Record<string, number> = {},
    freed: string[] = [];
  await db.tx(async (t) => {
    const run = async (what: string, sql: string, days: number) => {
      out[what] = (await t.q(`${sql} returning 1`, [days])).length;
    };
    await run('avis', `delete from notifications where created_at < now() - make_interval(days => $1::int)`, r.avisJours);
    await run('courriels', `delete from outbox where created_at < now() - make_interval(days => $1::int)`, r.avisJours);
    await run('sessions', `delete from sessions where coalesce(revoked_at, expires_at) < now() - make_interval(days => $1::int)`, r.tracesJours);
    await run('liens', `delete from account_tokens where expires_at < now() - make_interval(days => $1::int)`, r.tracesJours);
    await run('echanges', `delete from connection_runs where started_at < now() - make_interval(days => $1::int)`, r.tracesJours);
    await run('envois', `delete from deliveries where created_at < now() - make_interval(days => $1::int)`, r.tracesJours);
    await run(
      'travaux',
      `delete from jobs where status in ('termine', 'echec') and created_at < now() - make_interval(days => $1::int)`,
      r.tracesJours,
    );
    // Un import garde son bilan ; le contenu du fichier, lui, n'a plus d'usage.
    const old = await t.q<any>(
      `select id, blob_key, attachments from imports where (blob_key is not null or jsonb_array_length(rows) > 0) and created_at < now() - make_interval(days => $1::int)`,
      [r.tracesJours],
    );
    out.imports = old.length;
    if (old.length) {
      freed.push(...old.flatMap((x) => [x.blobKey, ...(x.attachments as any[]).map((a) => a.key)]).filter(Boolean));
      await t.q(`update imports set rows = '[]', attachments = '[]', blob_key = null where id = any($1::text[])`, [old.map((x) => x.id)]);
    }
    // Une réception triée a donné une affaire, ou un refus : passé le délai, sa copie des pièces n'a plus d'usage. Celles qui attendent restent.
    const sorted = await t.q<any>(
      `delete from intake where status <> 'a_traiter' and coalesce(decided_at, received_at) < now() - make_interval(days => $1::int) returning files`,
      [r.tracesJours],
    );
    out.receptions = sorted.length;
    freed.push(...sorted.flatMap((x) => (x.files as any[]).map((f) => f.key as string)));
    await t.q(
      `insert into settings (key, value) values ('menage', $1::jsonb) on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`,
      [JSON.stringify({ le: today(), efface: out })],
    );
    await dropFiles(host, t, freed);
  });
  return out;
}
/** Efface du stockage les fichiers que plus rien ne cite, parmi ceux donnés. */
async function dropFiles(host: Host, db: Db, keys: string[]): Promise<void> {
  if (!keys.length) return;
  const kept = new Set((await db.q<{ key: string }>(FILE_KEYS)).map((x) => x.key));
  await host.blobs.remove(
    db,
    keys.filter((k) => !kept.has(k)),
  );
}
/**
 * Tout ce qui se rapporte à une personne, dans un fichier lisible par une machine (droit d'accès et de portabilité).
 * Ce qui touche une affaire restreinte fermée au lecteur est compté et annoncé, jamais livré : une personne habilitée complète l'envoi.
 */
async function personFile(db: Db, id: string, reader: Principal): Promise<object | null> {
  const u = await db.one<any>(
    `select u.id, u.email, u.first_name, u.last_name, u.job_title, u.phone, u.active, u.licensed, u.created_at, u.last_login_at, u.presence, u.presence_note, u.away_from, u.away_until, u.preferences, u.totp_confirmed_at is not null as second_factor, d.name as division, a.name as activity, coalesce((select array_agg(r.name order by r.name) from user_roles x join roles r on r.id = x.role_id where x.user_id = u.id), '{}') as roles from users u left join divisions d on d.id = u.division_id left join activities a on a.id = u.activity_id where u.id = $1`,
    [id],
  );
  if (!u) return null;
  const q = (sql: string) => db.q<any>(sql, [id]);
  let left = 0;
  const onAffairs = async (columns: string, from: string, who: string, order: string) => {
    const p: unknown[] = [id],
      rows = await db.q<any>(`select ${hiddenSql(reader, p)} as shut, ${columns} from ${from} where ${who} = $1 order by ${order}`, p),
      open = rows.filter((r) => !r.shut);
    left += rows.length - open.length;
    return open.map(({ shut: _, ...r }) => r);
  };
  const out = {
    format: 'adjugo-personne',
    le: new Date().toISOString(),
    compte: u,
    competences: await q(
      `select s.name, k.level, k.source, k.updated_at from user_skills k join skills s on s.id = k.skill_id where k.user_id = $1 order by s.name`,
    ),
    sessions: await q(
      `select created_at, last_seen_at, expires_at, revoked_at, user_agent, ip, method from sessions where user_id = $1 order by created_at desc`,
    ),
    taches: await onAffairs(
      'a.reference, t.code, t.title, t.status, t.due_on, t.spent_days',
      'tasks t join affairs a on a.id = t.affair_id',
      't.assignee_id',
      't.due_on',
    ),
    contributions: await onAffairs(
      'a.reference, d.title, v.version, v.status, v.created_at, v.content',
      'deliverable_versions v join deliverables d on d.id = v.deliverable_id join affairs a on a.id = d.affair_id',
      'v.created_by',
      'v.created_at',
    ),
    commentaires: await onAffairs(
      'a.reference, c.object_type, c.body, c.created_at',
      'comments c join affairs a on a.id = c.affair_id',
      'c.author_id',
      'c.created_at',
    ),
    decisions: await onAffairs(
      'a.reference, p.object_type, s.label, s.status, s.comment, s.decided_at',
      'approval_steps s join approvals p on p.id = s.approval_id left join affairs a on a.id = p.affair_id',
      's.decided_by',
      's.decided_at',
    ),
    notifications: await onAffairs(
      'n.kind, n.title, n.body, n.created_at, n.read_at',
      'notifications n left join affairs a on a.id = n.affair_id',
      'n.user_id',
      'n.created_at desc',
    ),
    journal: await onAffairs(
      'l.at, l.action, l.object_type, l.summary',
      'audit_log l left join affairs a on a.id = l.affair_id',
      'l.actor_id',
      'l.seq desc',
    ),
  };
  return left
    ? { ...out, aCompleter: [`${plural(left, 'élément')} sur des affaires à diffusion restreinte, à demander à une personne qui y a accès`] }
    : out;
}
const json = (x: unknown, name: string) => file(new TextEncoder().encode(JSON.stringify(x, null, 2)), name, 'application/json');
const log = (c: Ctx<any, any>, action: string, type: string, id: string | null, summary: string, details?: unknown) =>
  journal(c.db, c.user, { action, objectType: type, objectId: id, summary, details }, c.requestId);
const CLOSED = `a.closed_at is not null and a.closed_at < now() - make_interval(months => $1::int)`;

export const privacyRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/admin/confidentialite',
    tag,
    summary: 'Conservation, demandes en attente, destinataires et registre',
    access,
    async handler(c) {
      const r = await retentionOf(c.db),
        p: unknown[] = [r.affairesMois],
        shut = hiddenSql(c.user, p),
        [affairs, consultants, people, sweepAt, ai, links] = await Promise.all([
          // Une affaire restreinte arrive elle aussi à échéance : elle se supprime d'ici, sans être nommée.
          c.db.q<any>(
            `select a.id, case when not ${shut} then a.reference end as reference, case when ${shut} then '${HIDDEN}' else a.name end as name, a.closed_at, case when not ${shut} then k.name end as client from affairs a join clients k on k.id = a.client_id where ${CLOSED} order by a.closed_at`,
            p,
          ),
          c.db.q<any>(
            `select id, first_name, last_name, title, updated_at from consultants where active and updated_at < now() - make_interval(months => $1::int) order by updated_at`,
            [r.vivierMois],
          ),
          c.db.q<any>(
            `select id, first_name, last_name, email, job_title, active, last_login_at, anonymised_at from users where anonymised_at is null order by active, last_name`,
          ),
          c.db.one<any>(`select value from settings where key = 'menage'`),
          c.db.q<any>(`select name, kind, base_url from ai_providers where active order by name`),
          c.db.q<any>(`select name, kind, uses, status from connections where status <> 'suspendue' order by name`),
        ]),
        own = await c.host.ai.status(c.db);
      const recipients = [
        ...(own.ready
          ? [{ name: 'Anthropic (Claude)', role: 'Modèle d’IA', what: 'Extraits des dossiers et des offres, le temps de chaque demande' }]
          : []),
        ...ai.map((p) => ({
          name: p.name,
          role: 'Modèle d’IA',
          what: `Extraits des dossiers et des offres${p.baseUrl ? `, envoyés à ${new URL(p.baseUrl).host}` : ''}`,
        })),
        ...links.map((k) => ({
          name: k.name,
          role: CONNECTORS[k.kind as ConnectorKind].name,
          what:
            CONNECTORS[k.kind as ConnectorKind].uses
              .filter((u) => (k.uses as Use[]).includes(u.key))
              .map((u) => u.label)
              .join(', ') || 'Aucun usage activé',
        })),
        ...(c.host.mail.ready
          ? [{ name: c.host.mail.from, role: 'Serveur d’envoi de courriels', what: 'Adresses et contenu des messages envoyés' }]
          : []),
      ];
      return {
        retention: r,
        swept: sweepAt?.value ?? null,
        due: { affairs, consultants },
        people,
        recipients,
        register: REGISTER.map(({ keep, ...x }) => ({ ...x, keep: keep(r) })),
        local: c.host.mode === 'navigateur',
      };
    },
  }),
  route({
    method: 'POST',
    path: '/admin/confidentialite/menage',
    tag,
    summary: 'Effacer maintenant les traces arrivées à échéance',
    access,
    async handler(c) {
      const out = (await sweep(c.host, true))!,
        n = Object.values(out).reduce((a, b) => a + b, 0);
      await log(c, 'effacer', 'donnees', null, `Ménage : ${plural(n, 'trace effacée', 'traces effacées')}`, out);
      return { erased: n, ...out };
    },
  }),
  route({
    method: 'POST',
    path: '/admin/confidentialite/affaires',
    tag,
    summary: 'Supprimer des affaires closes depuis plus longtemps que la durée retenue',
    access,
    body: z.object({ ids: z.array(z.string()).min(1).max(100), confirmation: z.string() }),
    async handler(c) {
      if (c.body.confirmation.trim().toUpperCase() !== 'SUPPRIMER')
        throw invalid('Écrivez SUPPRIMER pour confirmer : cette opération ne s’annule pas.');
      const r = await retentionOf(c.db),
        rows = await c.db.q<any>(`select a.id, a.reference, a.name from affairs a where ${CLOSED} and a.id = any($2::text[])`, [
          r.affairesMois,
          c.body.ids,
        ]);
      if (rows.length !== new Set(c.body.ids).size)
        throw conflict('Une des affaires n’est pas close depuis assez longtemps, ou n’existe plus. Rien n’a été supprimé.');
      const ids = rows.map((x) => x.id),
        keys = (
          await c.db.q<{ key: string }>(
            `select v.blob_key as key from document_versions v join documents d on d.id = v.document_id where d.affair_id = any($1::text[]) union all select blob_key from imports where affair_id = any($1::text[]) and blob_key is not null union all select a->>'key' from imports, jsonb_array_elements(attachments) a where affair_id = any($1::text[]) union all select f->>'key' from intake, jsonb_array_elements(files) f where affair_id = any($1::text[])`,
            [ids],
          )
        ).map((x) => x.key);
      // La consultation reçue et les avis portent le contenu ou le nom de l'affaire : ils partent avec elle.
      const came = (await c.db.q<any>(`delete from intake where affair_id = any($1::text[]) returning id`, [ids])).map((x) => x.id as string);
      await c.db.q(
        `delete from notifications where affair_id = any($1::text[]) or link = any(select '/receptions?reception=' || x from unnest($2::text[]) x)`,
        [ids, came],
      );
      await c.db.q(`delete from outbox o where exists (select 1 from unnest($1::text[]) x where o.link like '%/affaires/' || x || '%')`, [ids]);
      await c.db.q(`delete from search_index where affair_id = any($1::text[])`, [ids]);
      await c.db.q(`delete from affairs where id = any($1::text[])`, [ids]);
      await dropFiles(c.host, c.db, keys);
      // Le journal garde la référence de l'affaire supprimée : on sait qu'elle a existé et qui l'a effacée, sans son contenu.
      for (const a of rows) await log(c, 'supprimer', 'donnees', a.id, `Affaire ${a.reference} supprimée au terme de sa conservation`);
      return { deleted: rows.length };
    },
  }),
  route({
    method: 'GET',
    path: '/admin/utilisateurs/:id/donnees',
    tag,
    summary: 'Exporter les données d’une personne',
    access,
    async handler(c) {
      const p = await personFile(c.db, c.params.id!, c.user);
      if (!p) throw notFound('Compte');
      const u = (p as any).compte;
      await log(c, 'exporter', 'utilisateur', c.params.id!, `Données personnelles ${ofName(`${u.firstName} ${u.lastName}`)} exportées`);
      return json(p, `Donnees ${u.firstName} ${u.lastName}.json`);
    },
  }),
  route({
    method: 'GET',
    path: '/moi/donnees',
    tag,
    summary: 'Télécharger ses propres données',
    access: 'connecte',
    async handler(c) {
      const p = (await personFile(c.db, c.user.id, c.user))!;
      await log(c, 'exporter', 'utilisateur', c.user.id, `${c.user.firstName} ${c.user.lastName} a téléchargé ses données`);
      return json(p, 'Mes donnees.json');
    },
  }),
  route({
    method: 'POST',
    path: '/admin/utilisateurs/:id/anonymisation',
    tag,
    summary: 'Anonymiser un compte fermé',
    access,
    body: z.object({ confirmation: z.string() }),
    async handler(c) {
      const u = await c.db.one<any>(`select * from users where id = $1`, [c.params.id]);
      if (!u) throw notFound('Compte');
      if (u.anonymisedAt) throw conflict('Ce compte est déjà anonymisé.');
      if (u.id === c.user.id) throw conflict('Vous ne pouvez pas anonymiser votre propre compte.');
      if (u.active) throw conflict('Désactivez d’abord ce compte.');
      await notAbove(c, u.id);
      if (c.body.confirmation.trim().toLowerCase() !== u.lastName.toLowerCase()) throw invalid(`Recopiez le nom « ${u.lastName} » pour confirmer.`);
      const open = await c.db.one<any>(
        `select count(*)::int as n from tasks t join affairs a on a.id = t.affair_id where t.assignee_id = $1 and t.status in ('a_faire', 'en_cours', 'bloquee', 'a_valider') and a.closed_at is null`,
        [u.id],
      );
      if (open!.n)
        throw conflict(`${plural(open!.n, 'tâche est encore confiée', 'tâches sont encore confiées')} à cette personne. Réaffectez-les d’abord.`);
      const rank = (await c.db.one<any>(`select count(*)::int as n from users where anonymised_at is not null`))!.n + 1;
      await c.db.update('users', u.id, {
        firstName: 'Ancien',
        lastName: `collaborateur ${rank}`,
        email: `${u.id}@anonyme.invalid`,
        jobTitle: null,
        phone: null,
        photoKey: null,
        passwordHash: null,
        totpSecret: null,
        totpConfirmedAt: null,
        recoveryCodes: [],
        ssoSubject: null,
        preferences: {},
        presence: 'absent',
        presenceNote: null,
        awayFrom: null,
        awayUntil: null,
        lastLoginAt: null,
        licensed: false,
        anonymisedAt: new Date().toISOString(),
      });
      for (const t of ['sessions', 'api_keys', 'account_tokens', 'notifications', 'user_skills', 'user_roles'])
        await c.db.q(`delete from ${t} where user_id = $1`, [u.id]);
      await c.db.q(`delete from outbox where user_id = $1 or lower(recipient) = lower($2)`, [u.id, u.email]);
      await c.db.q(`delete from external_links where object_type = 'utilisateur' and object_id = $1`, [u.id]);
      if (u.photoKey) await dropFiles(c.host, c.db, [u.photoKey]);
      await log(c, 'anonymiser', 'utilisateur', u.id, `Compte anonymisé, désormais « Ancien collaborateur ${rank} »`);
    },
  }),
  route({
    method: 'GET',
    path: '/consultants/:id/donnees',
    tag,
    summary: 'Exporter les données d’un consultant du vivier',
    access: { profil: ['admin.donnees', 'staffing.disponibilite'] },
    async handler(c) {
      const k = await c.db.one<any>(`select * from consultants where id = $1`, [c.params.id]);
      if (!k) throw notFound('Consultant');
      const { searchText: _s, dailyRate, ...row } = k,
        rate = c.user.permissions.has('staffing.tjm.voir'),
        p: unknown[] = [k.id],
        visible = visibleSql(c.user, p),
        left = (await c.db.one<any>(
          `select count(*)::int as n from candidacies c join affairs a on a.id = c.affair_id where c.consultant_id = $1 and not ${visible}`,
          p,
        ))!.n as number;
      // La personne a droit à toutes ses données. Ce que l'exportateur ne peut pas lire lui-même est annoncé, pour qu'un collègue habilité complète l'envoi.
      const missing = [
        ...(rate || dailyRate === null ? [] : ['Tarif journalier : droit « Voir les TJM » requis']),
        ...(left ? [`${plural(left, 'candidature')} sur des affaires qui ne vous sont pas ouvertes`] : []),
      ];
      await log(c, 'exporter', 'consultant', k.id, `Données ${ofName(`${k.firstName} ${k.lastName}`)} exportées`);
      return json(
        {
          format: 'adjugo-consultant',
          le: new Date().toISOString(),
          ...(missing.length ? { aCompleter: missing } : {}),
          profil: rate ? { ...row, dailyRate } : row,
          candidatures: await c.db.q(
            `select a.reference, m.title, c.status, c.score, c.strengths, c.gaps, c.computed_at from candidacies c join missions m on m.id = c.mission_id join affairs a on a.id = c.affair_id where c.consultant_id = $1 and ${visible} order by c.computed_at desc`,
            p,
          ),
        },
        `Donnees ${k.firstName} ${k.lastName}.json`,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/consultants/effacement',
    tag,
    summary: 'Effacer des profils du vivier',
    access: { profil: ['admin.donnees', 'staffing.disponibilite'] },
    body: z.object({ ids: z.array(z.string()).min(1).max(200) }),
    async handler(c) {
      let deleted = 0,
        masked = 0;
      for (const id of new Set(c.body.ids)) {
        const k = await c.db.one<any>(
          `select id, (select count(*)::int from candidacies x where x.consultant_id = k.id and x.status in ('shortlist', 'en_validation', 'valide')) as used from consultants k where id = $1`,
          [id],
        );
        if (!k) continue;
        // Un profil retenu sur une mission passée laisse une trace sans identité : la décision d'alors reste compréhensible.
        if (k.used) {
          await c.db.update('consultants', id, {
            externalRef: null,
            firstName: 'Profil',
            lastName: 'effacé',
            title: 'Profil effacé',
            years: 0,
            city: null,
            mobility: [],
            dailyRate: null,
            languages: [],
            certifications: [],
            skills: [],
            experiences: [],
            availability: 'inconnue',
            availableFrom: null,
            availabilityNote: null,
            active: false,
            searchText: '',
            updatedAt: new Date().toISOString(),
          });
          masked++;
        } else {
          await c.db.remove('consultants', id);
          deleted++;
        }
        await c.db.q(`delete from search_index where kind = 'consultant' and ref_id = $1`, [id]);
      }
      await log(c, 'effacer', 'consultant', null, `${plural(deleted + masked, 'profil effacé', 'profils effacés')} du vivier`, {
        supprimes: deleted,
        masques: masked,
      });
      return { deleted, masked };
    },
  }),
];
