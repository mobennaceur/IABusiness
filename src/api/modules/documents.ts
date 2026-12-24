import { z } from 'zod';
import { today } from '@shared/dates.ts';
import { DOC_KINDS, type DocKind } from '@shared/domain.ts';
import type { Permission } from '@shared/permissions.ts';
import { isArchive } from '@engine/documents/archive.ts';
import { checkSignature, extension, mimeOf, unread } from '@engine/documents/parse.ts';
import { analyzeByRules } from '@engine/analysis/rules.ts';
import type { SourcePassage } from '@engine/analysis/types.ts';
import { normalize } from '@engine/text.ts';
import { render } from '../../db/seed/consultations.ts';
import { EXAMPLES } from '../../db/seed/examples.ts';
import { newId, sha256 } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { AppError, conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { enqueue, FatalJobError, type JobEnd, type JobHandler } from '../kernel/jobs.ts';
import { journal, type Actor } from '../kernel/journal.ts';
import { file, patchOf, route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { keepFile } from '../kernel/blobs.ts';
import { meter, usedThisMonth, withinQuota } from '../kernel/tenancy.ts';
import { PERSON } from './common.ts';

export const MAX_UPLOAD = 40 * 1024 * 1024;
const PARSED = new Set(['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'md', 'csv']);
export function guessKind(name: string): DocKind {
  const n = normalize(name).replace(/[_-]+/g, ' ');
  return /reglement|\brc\b|\brfi\b/.test(n)
    ? 'consultation'
    : /cctp|cahier des charges|\bcdc\b|expression de besoin|besoin|mission/.test(n)
      ? 'cahier_charges'
      : /bpu|dpgf|dqe|bordereau|prix/.test(n)
        ? 'bordereau_prix'
        : /sla|niveaux? de service/.test(n)
          ? 'sla'
          : /architecture|technique|inventaire/.test(n)
            ? 'technique'
            : /annexe/.test(n)
              ? 'annexe'
              : 'autre';
}
export async function storeVersion(
  c: { db: Db; host: Pick<Host, 'blobs' | 'tenant'>; userId: string | null },
  d: { documentId: string; version: number; fileName: string; bytes: Uint8Array },
): Promise<string> {
  const id = newId('ver'),
    legible = PARSED.has(extension(d.fileName));
  if (legible) {
    withinQuota(c.host.tenant, 'documentsMois', (await usedThisMonth(c.db, 'documents')) + 1);
    await meter(c.db, 'documents');
  }
  await c.db.insert('document_versions', {
    id,
    documentId: d.documentId,
    version: d.version,
    fileName: d.fileName,
    mime: mimeOf(d.fileName),
    size: d.bytes.length,
    sha256: await sha256(d.bytes),
    blobKey: await keepFile(c.host, c.db, d.bytes),
    parseStatus: legible ? 'en_attente' : 'sans_objet',
    createdBy: c.userId,
  });
  return id;
}
/** Lit un fichier et enregistre ses passages. Une nouvelle lecture remplace la précédente. */
export async function parseVersion(host: Pick<Host, 'db' | 'blobs' | 'read'>, versionId: string): Promise<number> {
  const v = await host.db.one<any>(
    `select v.id, v.file_name, v.blob_key, d.affair_id from document_versions v join documents d on d.id = v.document_id where v.id = $1`,
    [versionId],
  );
  if (!v) throw new FatalJobError('Document supprimé.');
  await host.db.update('document_versions', versionId, { parseStatus: 'en_cours', parseError: null });
  try {
    const parsed = await host.read.document(v.fileName, await host.blobs.get(host.db, v.blobKey));
    await host.db.tx(async (t) => {
      await t.remove('passages', { versionId });
      await t.insert(
        'passages',
        parsed.passages.map((p, ordinal) => ({
          id: newId('psg'),
          versionId,
          affairId: v.affairId,
          ordinal,
          page: p.page,
          section: p.section,
          kind: p.kind,
          text: p.text,
          searchText: normalize(p.text),
        })),
      );
      await t.update('document_versions', versionId, {
        parseStatus: 'lu',
        pageCount: parsed.pages,
        charCount: parsed.passages.reduce((n, p) => n + p.text.length, 0),
        parseError: parsed.warnings.join(' ') || null,
      });
    });
    return parsed.passages.length;
  } catch (e: any) {
    await host.db.update('document_versions', versionId, { parseStatus: 'echec', parseError: String(e?.message ?? e).slice(0, 500) });
    throw new FatalJobError(String(e?.message ?? e));
  }
}
export const documentJobs: Record<string, JobHandler> = {
  'document.lire': async (host, job, report) => {
    await report(20, 'Lecture du fichier');
    await parseVersion(host, job.payload.versionId);
  },
};
export const documentEnds: Record<string, JobEnd> = {
  'document.lire': async (host, job, message) => {
    await host.db.q(
      `update document_versions set parse_status = 'echec', parse_error = $2 where id = $1 and parse_status in ('en_attente', 'en_cours')`,
      [job.payload.versionId, message.slice(0, 500)],
    );
  },
};

/** Passages exploitables d'une affaire : dernière version de chaque document de consultation. */
export async function sourcePassages(db: Db, affairId: string): Promise<SourcePassage[]> {
  return db.q(
    `select p.id, p.version_id, d.name as document, p.page, p.section, p.kind, p.text from passages p join document_versions v on v.id = p.version_id join documents d on d.id = v.document_id and v.version = d.current_version
    where d.affair_id = $1 and d.deleted_at is null and d.kind not in ('livrable', 'proposition', 'chiffrage') order by array_position(array['cahier_charges','consultation','sla','technique','annexe','bordereau_prix','echange','autre'], d.kind), d.created_at, p.ordinal`,
    [affairId],
  );
}
/** Pièces archivées par l'application : elles portent des prix, suivent la permission de leur module, et personne n'en dépose une version à la main. */
const ARCHIVED: Record<string, Permission[]> = { chiffrage: ['chiffrage.voir'], proposition: ['deck.voir', 'chiffrage.voir'] };
const opens = (c: Ctx, d: { kind: string }): boolean => (ARCHIVED[d.kind] ?? []).every((p) => c.can(p));
/** Un document restreint n'est servi qu'à ceux qui portent l'affaire. */
const guard = (c: Ctx, d: { kind: string; confidentiality: string }) => {
  if (d.confidentiality === 'restreinte' && c.reach === 'contribution') throw forbidden('Ce document est réservé à l’équipe de l’affaire.');
  if (!opens(c, d)) throw forbidden('Ce document contient des prix : il demande une permission spécifique.');
};
const docOf = async (c: Ctx, id: string) => {
  const d = await c.db.one<any>(`select * from documents where id = $1 and affair_id = $2 and deleted_at is null`, [id, c.affair.id]);
  if (!d) throw notFound('Document');
  guard(c, d);
  return d;
};

/** Ajoute un document à une affaire, ou une version à un document. Un contenu déjà présent est refusé, d'où qu'il vienne. */
export async function addDocument(
  host: Pick<Host, 'blobs' | 'tenant'>,
  db: Db,
  actor: Actor,
  o: {
    affairId: string;
    fileName: string;
    bytes: Uint8Array;
    kind?: string;
    replaces?: { id: string; currentVersion: number } | null;
    from?: string;
  },
  requestId?: string,
): Promise<{ id: string; name: string; version: number }> {
  try {
    checkSignature(o.fileName, o.bytes);
  } catch (e: any) {
    throw invalid(`${o.fileName} : ${e.message}`);
  }
  const sha = await sha256(o.bytes),
    twin = await db.one<any>(
      `select d.name from document_versions v join documents d on d.id = v.document_id where d.affair_id = $1 and d.deleted_at is null and v.sha256 = $2 and v.version = d.current_version`,
      [o.affairId, sha],
    );
  if (twin) throw conflict(`« ${o.fileName} » est identique au document « ${twin.name} » déjà présent.`);
  const id = o.replaces?.id ?? newId('doc'),
    version = (o.replaces?.currentVersion ?? 0) + 1;
  if (o.replaces) await db.update('documents', id, { currentVersion: version });
  else
    await db.insert('documents', {
      id,
      scope: 'affaire',
      affairId: o.affairId,
      kind: o.kind && o.kind in DOC_KINDS ? o.kind : guessKind(o.fileName),
      name: o.fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' '),
      createdBy: actor.id,
    });
  const versionId = await storeVersion({ db, host, userId: actor.id }, { documentId: id, version, fileName: o.fileName, bytes: o.bytes });
  if (PARSED.has(extension(o.fileName)))
    await enqueue(db, 'document.lire', { versionId }, { affairId: o.affairId, userId: actor.id, maxAttempts: 1 });
  await journal(
    db,
    actor,
    {
      action: 'importer',
      objectType: 'document',
      objectId: id,
      affairId: o.affairId,
      summary: `${version > 1 ? `Version ${version} de` : 'Document importé :'} ${o.fileName}${o.from ? `, depuis ${o.from}` : ''}`,
      details: { sha256: sha, taille: o.bytes.length },
    },
    requestId,
  );
  return { id, name: o.fileName, version };
}
export interface Deposited {
  id: string | null;
  name: string;
  version: number;
  /** Pourquoi le fichier n'a pas été repris. */ message?: string;
}
/**
 * Verse le contenu d'une archive dans une affaire. Un dossier rectifié revient souvent entier : une pièce identique est laissée,
 * une pièce du même nom au contenu différent devient une nouvelle version, le reste s'ajoute.
 */
export async function addArchive(
  host: Pick<Host, 'blobs' | 'read' | 'tenant'>,
  db: Db,
  actor: Actor,
  o: { affairId: string; fileName: string; bytes: Uint8Array; from?: string },
  requestId?: string,
): Promise<Deposited[]> {
  const { files, left } = await host.read.archive(o.bytes).catch((e) => {
      throw invalid(`${o.fileName} : ${(e as Error).message}`);
    }),
    out: Deposited[] = [];
  for (const f of files) {
    const replaces =
      (await db.one<any>(
        `select d.id, d.current_version from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version where d.affair_id = $1 and d.deleted_at is null and d.kind not in ('livrable', 'proposition', 'chiffrage') and lower(v.file_name) = lower($2) limit 1`,
        [o.affairId, f.name],
      )) ?? null;
    try {
      out.push(
        await addDocument(
          host,
          db,
          actor,
          { affairId: o.affairId, fileName: f.name, bytes: f.bytes, replaces, from: [o.from, `l’archive ${o.fileName}`].filter(Boolean).join(', ') },
          requestId,
        ),
      );
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      out.push({ id: null, name: f.name, version: 0, message: e.code === 'conflit' ? 'Identique à une pièce déjà présente' : e.message });
    }
  }
  return [...out, ...left.map((x) => ({ id: null, name: x.name, version: 0, message: x.message }))];
}
async function filesOf(request: Request): Promise<{ form: FormData; files: File[] }> {
  const form = await request.formData().catch(() => {
      throw invalid('Envoi illisible : un formulaire multipart est attendu.');
    }),
    files = form.getAll('fichiers').filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) throw invalid('Aucun fichier reçu.');
  if (files.some((f) => f.size > MAX_UPLOAD)) throw invalid('Un fichier dépasse 40 Mo.');
  return { form, files };
}

export const documentRoutes: Route[] = [
  route({
    method: 'POST',
    path: '/lecture-consultation',
    tag: 'Documents',
    summary: 'Lire un dossier pour préremplir une affaire, sans rien enregistrer',
    access: { profil: 'affaire.creer' },
    upload: { fichiers: 'Un ou plusieurs documents de consultation, ou une archive ZIP.' },
    async handler(c) {
      const { files } = await filesOf(c.request),
        passages: SourcePassage[] = [],
        read: { name: string; pages: number | null; passages: number; error: string | null; kind: string }[] = [],
        list: { name: string; bytes: Uint8Array }[] = [];
      for (const f of files) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (!isArchive(f.name)) {
          list.push({ name: f.name, bytes });
          continue;
        }
        try {
          const a = await c.host.read.archive(bytes);
          list.push(...a.files);
          read.push(...a.left.map((x) => ({ name: x.name, pages: null, passages: 0, error: x.message, kind: guessKind(x.name) })));
        } catch (e: any) {
          read.push({ name: f.name, pages: null, passages: 0, error: e.message, kind: 'autre' });
        }
      }
      for (const f of list) {
        if (!PARSED.has(extension(f.name)) && !unread(f.name)) {
          read.push({ name: f.name, pages: null, passages: 0, error: null, kind: guessKind(f.name) });
          continue;
        }
        try {
          const p = await c.host.read.document(f.name, f.bytes);
          passages.push(...p.passages.map((x, i) => ({ ...x, id: `${f.name}#${i}`, versionId: f.name, document: f.name })));
          read.push({ name: f.name, pages: p.pages, passages: p.passages.length, error: null, kind: guessKind(f.name) });
        } catch (e: any) {
          read.push({ name: f.name, pages: null, passages: 0, error: String(e?.message ?? e), kind: guessKind(f.name) });
        }
      }
      if (!passages.length) return { files: read, hints: {}, sources: {}, client: null };
      const r = analyzeByRules(passages, { serviceType: 'forfait', consultationType: 'RFP', clientName: '', affairName: '' }),
        text = passages.map((p) => p.text).join(' \n ');
      const clients = await c.db.q<{ id: string; name: string }>(`select id, name from clients`),
        client = clients.find((x) => normalize(text).includes(normalize(x.name))) ?? null;
      const sources = Object.fromEntries(
        r.findings
          .filter((f) => f.value?.kind === 'date' && f.excerpt)
          .map((f) => [(f.value as any).role, { excerpt: f.excerpt, document: passages.find((p) => p.id === f.passageId)?.document }]),
      );
      const budget = r.findings.find((f) => f.category === 'budget' && f.excerpt && f.value?.kind === 'montant');
      return {
        files: read,
        hints: r.hints,
        sources: {
          ...sources,
          ...(budget ? { budget: { excerpt: budget.excerpt, document: passages.find((p) => p.id === budget.passageId)?.document } } : {}),
        },
        client,
      };
    },
  }),
  route({
    method: 'GET',
    path: '/exemples',
    tag: 'Documents',
    summary: 'Dossiers de consultation fictifs, en mode démonstration',
    access: { profil: 'affaire.creer' },
    handler: (c) =>
      Promise.resolve(
        c.host.demo ? EXAMPLES.map((x) => ({ key: x.key, title: x.title, detail: x.detail, files: x.docs(today()).map((d) => d.fileName) })) : [],
      ),
  }),
  route({
    method: 'GET',
    path: '/exemples/:key/:rank',
    tag: 'Documents',
    summary: 'Télécharger un fichier d’un dossier fictif',
    access: { profil: 'affaire.creer' },
    async handler(c) {
      const d = c.host.demo ? EXAMPLES.find((x) => x.key === c.params.key)?.docs(today())[Number(c.params.rank)] : undefined;
      if (!d) throw notFound('Fichier');
      return file(await render(d, 'Dossier fictif'), d.fileName, mimeOf(d.fileName));
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/documents',
    tag: 'Documents',
    summary: 'Lister les documents d’une affaire',
    access: { affaire: 'lecture' },
    handler: async (c) =>
      (
        await c.db.q<any>(
          `select d.id, d.name, d.kind, d.confidentiality, d.current_version, d.created_at, ${PERSON('u', 'author')}, v.file_name, v.mime, v.size, v.sha256, v.parse_status, v.parse_error, v.page_count, v.char_count, v.id as version_id, (select jsonb_agg(jsonb_build_object('version', x.version, 'fileName', x.file_name, 'size', x.size, 'at', x.created_at) order by x.version desc) from document_versions x where x.document_id = d.id) as versions, (select count(*)::int from findings f where f.source_version_id = v.id and f.status <> 'rejete') as citations
      from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version left join users u on u.id = d.created_by where d.affair_id = $1 and d.deleted_at is null and ($2 or d.confidentiality = 'standard') order by d.kind in ('livrable', 'proposition', 'chiffrage'), d.created_at`,
          [c.affair.id, c.reach !== 'contribution'],
        )
      ).filter((d) => opens(c, d)),
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/documents',
    tag: 'Documents',
    summary: 'Importer des documents ou une nouvelle version',
    access: { affaire: ['document.importer', 'tache.contribuer'] },
    upload: {
      fichiers: 'Un ou plusieurs documents, 40 Mo au plus chacun. Une archive ZIP est versée pièce par pièce.',
      nature: 'Nature du document. Déduite du nom du fichier si elle est absente.',
      documentId: 'Document dont le fichier est une nouvelle version.',
    },
    async handler(c) {
      const { form, files } = await filesOf(c.request),
        kind = String(form.get('nature') ?? ''),
        target = form.get('documentId'),
        out: Deposited[] = [];
      if (!c.can('document.importer') && kind !== 'livrable') throw forbidden('Vous pouvez seulement joindre des livrables.');
      if (target && files.length > 1) throw invalid('Une nouvelle version correspond à un seul fichier.');
      if (ARCHIVED[kind]) throw forbidden('Le chiffrage et la proposition validés sont archivés par l’application.');
      for (const f of files) {
        let replaces: any = null;
        if (isArchive(f.name)) {
          if (target || kind === 'livrable') throw invalid('Déposez le fichier lui-même, sans archive.');
          out.push(
            ...(await addArchive(
              c.host,
              c.db,
              c.user,
              { affairId: c.affair.id, fileName: f.name, bytes: new Uint8Array(await f.arrayBuffer()) },
              c.requestId,
            )),
          );
          continue;
        }
        if (typeof target === 'string' && target) {
          replaces = await docOf(c, target);
          if (ARCHIVED[replaces.kind])
            throw forbidden('Le chiffrage et la proposition validés sont archivés par l’application : leur contenu ne se remplace pas.');
          // La nature annoncée ne dit rien du document visé : un contributeur ne remplace que les livrables qu'il a lui-même déposés.
          if (!c.can('document.importer') && (replaces.kind !== 'livrable' || replaces.createdBy !== c.user.id))
            throw forbidden('Vous pouvez seulement remplacer vos propres livrables.');
        }
        out.push(
          await addDocument(
            c.host,
            c.db,
            c.user,
            { affairId: c.affair.id, fileName: f.name, bytes: new Uint8Array(await f.arrayBuffer()), kind, replaces },
            c.requestId,
          ),
        );
      }
      return out;
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId/documents/:docId',
    tag: 'Documents',
    summary: 'Requalifier un document',
    access: { affaire: 'document.importer' },
    body: z
      .object({
        name: z.string().trim().min(1).max(160),
        kind: z.enum(Object.keys(DOC_KINDS) as [DocKind, ...DocKind[]]),
        confidentiality: z.enum(['standard', 'restreinte']),
      })
      .partial(),
    async handler(c) {
      const d = await docOf(c, c.params.docId!),
        b = patchOf(c);
      if (ARCHIVED[d.kind] || (b.kind && ARCHIVED[b.kind])) throw conflict('Le chiffrage et la proposition archivés gardent leur nature.');
      await c.db.update('documents', d.id, b);
      await journal(
        c.db,
        c.user,
        { action: 'modifier', objectType: 'document', objectId: d.id, affairId: c.affair.id, summary: `Document requalifié : ${d.name}`, details: b },
        c.requestId,
      );
    },
  }),
  route({
    method: 'DELETE',
    path: '/affaires/:affairId/documents/:docId',
    tag: 'Documents',
    summary: 'Retirer un document',
    access: { affaire: 'document.supprimer' },
    async handler(c) {
      const d = await docOf(c, c.params.docId!);
      if (ARCHIVED[d.kind]) throw conflict('Le chiffrage et la proposition validés restent archivés dans l’affaire.');
      await c.db.update('documents', d.id, { deletedAt: new Date().toISOString() });
      await journal(
        c.db,
        c.user,
        { action: 'retirer', objectType: 'document', objectId: d.id, affairId: c.affair.id, summary: `Document retiré : ${d.name}` },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/documents/:docId/lecture',
    tag: 'Documents',
    summary: 'Relancer la lecture d’un document',
    access: { affaire: 'document.importer' },
    async handler(c) {
      const d = await docOf(c, c.params.docId!),
        v = await c.db.one<any>(`select id from document_versions where document_id = $1 and version = $2`, [d.id, d.currentVersion]);
      await c.db.update('document_versions', v!.id, { parseStatus: 'en_attente', parseError: null });
      return { jobId: await enqueue(c.db, 'document.lire', { versionId: v!.id }, { affairId: c.affair.id, userId: c.user.id, maxAttempts: 1 }) };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/documents/:docId/fichier',
    tag: 'Documents',
    summary: 'Télécharger un document',
    access: { affaire: 'lecture' },
    query: z.object({ version: z.coerce.number().int().optional() }),
    async handler(c) {
      const d = await docOf(c, c.params.docId!),
        v = await c.db.one<any>(`select * from document_versions where document_id = $1 and version = $2`, [
          d.id,
          c.query.version ?? d.currentVersion,
        ]);
      if (!v) throw notFound('Version');
      return file(await c.host.blobs.get(c.db, v.blobKey), v.fileName, v.mime);
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/documents/:docId/passages',
    tag: 'Documents',
    summary: 'Lire le texte d’un document, passage par passage',
    access: { affaire: 'lecture' },
    async handler(c) {
      const d = await docOf(c, c.params.docId!);
      return {
        id: d.id,
        name: d.name,
        passages: await c.db.q(
          `select p.id, p.page, p.section, p.kind, p.text from passages p join document_versions v on v.id = p.version_id where v.document_id = $1 and v.version = $2 order by p.ordinal`,
          [d.id, d.currentVersion],
        ),
      };
    },
  }),
];
