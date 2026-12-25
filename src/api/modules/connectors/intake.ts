/** Réceptions : consultations arrivées par un connecteur, en attente d'une décision humaine. */
import { z } from 'zod';
import { formatDay } from '@shared/dates.ts';
import { INTAKE_STATUSES } from '@shared/connectors.ts';
import { isArchive } from '@engine/documents/archive.ts';
import { mimeOf, unread } from '@engine/documents/parse.ts';
import type { Host } from '../../kernel/core.ts';
import { hiddenSql, type Principal } from '../../kernel/access.ts';
import { newId } from '../../kernel/crypto.ts';
import { keepFile } from '../../kernel/blobs.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError, conflict, notFound } from '../../kernel/errors.ts';
import { journal } from '../../kernel/journal.ts';
import { notify, settle } from '../../kernel/notify.ts';
import { file, route, type Route } from '../../kernel/route.ts';
import { onOpened } from '../affairs.ts';
import { PERSON } from '../common.ts';
import { addDocument } from '../documents.ts';
import { saveLink } from './store.ts';

export interface Received {
  connectionId: string | null;
  source: string;
  externalId: string;
  externalUrl?: string | null;
  title: string;
  clientName?: string | null;
  sender?: string | null;
  summary?: string | null;
  amount?: number | null;
  dueAt?: string | null;
  receivedAt?: string;
  data?: unknown;
  files?: { name: string; type: string; bytes: Uint8Array }[];
  /** Pièces déjà laissées de côté par la source. */ left?: string[];
}
/** Enregistre une arrivée, ou met à jour celle qui porte la même référence tant que personne n'en a décidé. */
export async function receive(host: Host, r: Received): Promise<{ id: string; state: 'creee' | 'actualisee' | 'deja_traitee' }> {
  // Une archive s'ouvre à l'arrivée : chaque pièce se voit et se télécharge avant de décider.
  const pieces: { name: string; bytes: Uint8Array }[] = [],
    left: string[] = [];
  for (const f of r.files ?? []) {
    if (!isArchive(f.name)) {
      if (unread(f.name)) left.push(f.name);
      else pieces.push(f);
      continue;
    }
    try {
      const a = await host.read.archive(f.bytes);
      pieces.push(...a.files);
      left.push(...a.left.map((x) => x.name));
    } catch (e) {
      left.push(`${f.name} (${(e as Error).message})`);
    }
  }
  return host.db.tx(async (t) => {
    await t.q(`select pg_advisory_xact_lock(712028, hashtext($1))`, [`${r.source}|${r.externalId}`]);
    const old = await t.one<any>(`select id, status, files from intake where source = $1 and external_id = $2`, [r.source, r.externalId]);
    if (old && old.status !== 'a_traiter') return { id: old.id, state: 'deja_traitee' };
    const files: any[] = [];
    for (const f of pieces) {
      files.push({ name: f.name, type: mimeOf(f.name), size: f.bytes.length, key: await keepFile(host, t, f.bytes) });
    }
    const row = {
      externalUrl: r.externalUrl ?? null,
      title: r.title.slice(0, 200),
      clientName: r.clientName?.slice(0, 160) ?? null,
      sender: r.sender?.slice(0, 200) ?? null,
      summary: r.summary?.slice(0, 4000) ?? null,
      amount: r.amount ?? null,
      dueAt: r.dueAt ?? null,
      data: { ...(r.data as object), ...(left.length || r.left?.length ? { ecartes: [...(r.left ?? []), ...left] } : {}) },
      ...(r.files ? { files } : {}),
    };
    if (old) {
      await t.update('intake', old.id, row);
      return { id: old.id, state: 'actualisee' };
    }
    const id = newId('rec');
    await t.insert('intake', {
      id,
      connectionId: r.connectionId,
      source: r.source,
      externalId: r.externalId,
      receivedAt: r.receivedAt ?? new Date().toISOString(),
      ...row,
    });
    // Qui peut ouvrir une affaire à la place des autres trie les arrivées.
    const people = (
      await t.q<{ id: string }>(
        `select distinct u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'affaire.creer' = any(r.permissions) and 'affaire.modifier.toutes' = any(r.permissions)`,
      )
    ).map((x) => x.id);
    await notify(t, people, {
      kind: 'reception',
      title: `Nouvelle consultation reçue : ${row.title}`,
      body: [r.clientName, r.dueAt ? `remise le ${formatDay(r.dueAt.slice(0, 10))}` : null].filter(Boolean).join(', ') || undefined,
      link: `/receptions?reception=${id}`,
      dedupe: `reception-${id}`,
    });
    return { id, state: 'creee' };
  });
}
/** Une réception devenue affaire en porte les pièces : elle se ferme avec elle quand l'affaire est restreinte. */
const intakeOf = async (c: { db: Db; user: Principal }, id: string) => {
  const p: unknown[] = [id],
    r = await c.db.one<any>(`select i.* from intake i left join affairs a on a.id = i.affair_id where i.id = $1 and not ${hiddenSql(c.user, p)}`, p);
  if (!r) throw notFound('Réception');
  return r;
};
/** L'affaire ouverte depuis une réception en reprend les pièces, et garde le lien avec l'opportunité d'origine. */
onOpened.reception = async (c, receptionId, affairId) => {
  const r = await intakeOf(c, receptionId);
  if (r.status !== 'a_traiter') throw conflict('Cette réception a déjà été traitée.');
  const refused: string[] = [];
  for (const f of r.files) {
    try {
      await addDocument(
        c.host,
        c.db,
        c.user,
        { affairId, fileName: f.name, bytes: await c.host.blobs.get(c.db, f.key), from: 'une réception' },
        c.requestId,
      );
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      refused.push(`${f.name} : ${e.message}`);
    }
  }
  await c.db.update('intake', r.id, {
    status: 'convertie',
    affairId,
    decidedBy: c.user.id,
    decidedAt: new Date().toISOString(),
    decisionNote: refused.join(' ') || null,
  });
  await settle(c.db, `reception-${r.id}`);
  if (r.connectionId && r.data?.opportunite)
    await saveLink(c.db, {
      connectionId: r.connectionId,
      objectType: 'affaire',
      objectId: affairId,
      affairId,
      externalId: r.externalId,
      externalUrl: r.externalUrl,
      data: r.data.opportunite,
    });
};
const access = { profil: 'affaire.creer' as const },
  feature = 'connecteurs' as const,
  tag = 'Réceptions';
export const intakeRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/receptions',
    tag,
    feature,
    summary: 'Consultations reçues par les connecteurs',
    access,
    query: z.object({
      statut: z.enum(Object.keys(INTAKE_STATUSES) as [keyof typeof INTAKE_STATUSES, ...(keyof typeof INTAKE_STATUSES)[]]).optional(),
    }),
    async handler(c) {
      const p: unknown[] = [c.query.statut ?? null];
      return (
        await c.db.q<any>(
          `select i.*, k.name as connection, a.reference, ${PERSON('u', 'decider')} from intake i left join connections k on k.id = i.connection_id left join affairs a on a.id = i.affair_id left join users u on u.id = i.decided_by where ($1::text is null or i.status = $1) and not ${hiddenSql(c.user, p)} order by (i.status = 'a_traiter') desc, i.due_at nulls last, i.received_at desc limit 300`,
          p,
        )
      ).map(({ data, files, ...r }) => ({
        ...r,
        ignored: data?.ecartes ?? [],
        files: files.map((f: any, rank: number) => ({ rank, name: f.name, type: f.type, size: f.size })),
      }));
    },
  }),
  route({
    method: 'GET',
    path: '/receptions/:id/fichiers/:rang',
    tag,
    feature,
    summary: 'Télécharger une pièce reçue',
    access,
    async handler(c) {
      const f = (await intakeOf(c, c.params.id!)).files[Number(c.params.rang)];
      if (!f) throw notFound('Pièce');
      return file(await c.host.blobs.get(c.db, f.key), f.name, f.type);
    },
  }),
  route({
    method: 'POST',
    path: '/receptions/:id/ecarter',
    tag,
    feature,
    summary: 'Écarter une réception',
    access,
    body: z.object({ note: z.string().trim().min(3, 'indiquez pourquoi').max(400) }),
    async handler(c) {
      const r = await intakeOf(c, c.params.id!);
      if (r.status !== 'a_traiter') throw conflict('Cette réception a déjà été traitée.');
      await c.db.update('intake', r.id, { status: 'ecartee', decidedBy: c.user.id, decidedAt: new Date().toISOString(), decisionNote: c.body.note });
      await settle(c.db, `reception-${r.id}`);
      await journal(
        c.db,
        c.user,
        { action: 'ecarter', objectType: 'reception', objectId: r.id, summary: `Réception écartée : ${r.title}`, details: { motif: c.body.note } },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/receptions/:id/reprise',
    tag,
    feature,
    summary: 'Remettre une réception écartée dans la liste',
    access,
    async handler(c) {
      const r = await intakeOf(c, c.params.id!);
      if (r.status !== 'ecartee') throw conflict('Seule une réception écartée se reprend.');
      await c.db.update('intake', r.id, { status: 'a_traiter', decidedBy: null, decidedAt: null, decisionNote: null });
    },
  }),
];
