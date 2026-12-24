/** Recherche dans toutes les sources de l'entreprise : mots et sens réunis, droits appliqués, extrait et emplacement rendus avec chaque résultat. */
import { z } from 'zod';
import { containment, normalize, stems, truncate } from '@engine/text.ts';
import { cosine, isBlank, localEmbedder, readLexicon, signature, type Embedder, type Vector } from '@engine/semantic.ts';
import { rightsOn, visibleSql, type Principal } from '../kernel/access.ts';
import type { Core, Host } from '../kernel/core.ts';
import { newId, sha256 } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { AppError } from '../kernel/errors.ts';
import { recordError } from '../kernel/incidents.ts';
import { route, type Route } from '../kernel/route.ts';
import { meter } from '../kernel/tenancy.ts';

export type SourceKind = 'document' | 'offre' | 'connaissance' | 'consultant' | 'reponse';
export const SOURCE_KINDS: Record<SourceKind, string> = {
  document: 'Dossiers de consultation',
  offre: 'Offres',
  connaissance: 'Enseignements',
  consultant: 'Vivier',
  reponse: 'Réponses validées',
};

/* ---------- Vecteurs ---------- */
let local: Promise<Embedder> | null = null;
/** Les vecteurs livrés se lisent une fois par processus. */
export const localModel = (core: Pick<Core, 'asset'>): Promise<Embedder> =>
  (local ??= core
    .asset('langue/fr.bin')
    .then(readLexicon)
    .then(localEmbedder)
    .catch((e) => {
      local = null;
      throw e;
    }));
/** Modèle de l'entreprise, s'il en est réglé un ; remplacé par le module d'IA. */
export const embedders: { choose: ((host: Host) => Promise<Embedder | null>) | null } = { choose: null };
export const embedderOf = async (host: Host): Promise<Embedder> => (await embedders.choose?.(host)) ?? localModel(host);

/* ---------- Index ---------- */
export interface Entry {
  part: string;
  affairId?: string | null;
  title: string;
  place?: string | null;
  page?: number | null;
  text: string;
}
/** Contenu à indexer pour une référence, par type de source. Vide : la source a disparu ou n'est pas publiée, l'index se nettoie. */
export const sources: Partial<Record<SourceKind, { all(db: Db): Promise<string[]>; read(db: Db, ref: string): Promise<Entry[]> }>> = {
  document: {
    async all(db) {
      return (await db.q<any>(`select id from documents where deleted_at is null and kind not in ('chiffrage', 'proposition')`)).map((x) => x.id);
    },
    async read(db, id) {
      return db.q<Entry>(
        `select p.id as part, d.affair_id, d.name as title, p.section as place, p.page, p.text from documents d join document_versions v on v.document_id = d.id and v.version = (select max(version) from document_versions w where w.document_id = d.id and w.parse_status = 'lu') join passages p on p.version_id = v.id where d.id = $1 and d.deleted_at is null and d.kind not in ('chiffrage', 'proposition') and length(p.text) > 15 order by p.ordinal`,
        [id],
      );
    },
  },
  connaissance: {
    async all(db) {
      return (await db.q<any>(`select id from knowledge where status = 'publie'`)).map((x) => x.id);
    },
    async read(db, id) {
      return (await db.q<any>(`select title, body, source_label, tags from knowledge where id = $1 and status = 'publie'`, [id])).map((k) => ({
        part: 'texte',
        title: k.title,
        place: k.sourceLabel,
        text: `${k.title}. ${k.body}${k.tags.length ? `\n${k.tags.join(', ')}` : ''}`,
      }));
    },
  },
  consultant: {
    async all(db) {
      return (await db.q<any>(`select id from consultants where active`)).map((x) => x.id);
    },
    async read(db, id) {
      return (
        await db.q<any>(
          `select first_name, last_name, title, seniority, years, skills, certifications, experiences, city from consultants where id = $1 and active`,
          [id],
        )
      ).map((k) => ({
        part: 'fiche',
        title: `${k.firstName} ${k.lastName}`,
        place: k.title,
        text: `${k.title}, ${k.years} ans d’expérience. Compétences : ${(k.skills as any[]).map((s) => s.name ?? s).join(', ')}. Certifications : ${k.certifications.join(', ') || 'aucune'}. ${(k.experiences as any[]).map((x) => [x.title ?? x.role, x.client ?? x.context, x.summary ?? x.description].filter(Boolean).join(', ')).join('. ')}`,
      }));
    },
  },
  reponse: {
    async all(db) {
      return (
        await db.q<any>(
          `select distinct d.task_id as id from deliverables d join deliverable_versions v on v.deliverable_id = d.id and v.status = 'valide' where length(v.content) > 200`,
        )
      ).map((x) => x.id);
    },
    async read(db, id) {
      return (
        await db.q<any>(
          `select distinct on (d.id) d.id, d.affair_id, d.title, t.title as task, v.content from deliverables d join tasks t on t.id = d.task_id join deliverable_versions v on v.deliverable_id = d.id and v.status = 'valide' where d.task_id = $1 and length(v.content) > 200 order by d.id, v.version desc`,
          [id],
        )
      ).flatMap((d) => chunk(d.content).map((text, i) => ({ part: `${d.id}/${i}`, affairId: d.affairId, title: d.title, place: d.task, text })));
    },
  },
};
/** Découpe un long texte en morceaux d'environ neuf cents signes, aux fins de paragraphe ou de phrase. */
export function chunk(text: string, size = 900): string[] {
  const out: string[] = [];
  let line = '';
  for (const p of text
    .split(/\n{2,}|(?<=[.!?])\s+(?=[A-ZÀ-Ü])/)
    .map((x) => x.trim())
    .filter(Boolean)) {
    if (line && line.length + p.length > size) {
      out.push(line);
      line = '';
    }
    line = line ? `${line} ${p}` : p;
  }
  if (line) out.push(line);
  return out;
}
/** À faire quand le texte d'une source vient de changer dans l'index. */
export const afterIndex: { [K in SourceKind]?: (host: Host, refs: string[]) => Promise<void> } = {};
/** Met l'index à jour pour quelques références. Rejouée sans changement, l'opération n'écrit rien. */
export async function indexRefs(host: Host, kind: SourceKind, refs: string[], changed?: Set<string>): Promise<number> {
  const src = sources[kind];
  if (!src || !refs.length) return 0;
  const model = await embedderOf(host);
  let written = 0;
  for (const ref of refs) {
    const entries = await src.read(host.db, ref),
      known = new Map(
        (await host.db.q<any>(`select id, part, stamp, model from search_index where kind = $1 and ref_id = $2`, [kind, ref])).map((x) => [
          x.part as string,
          x,
        ]),
      ),
      keep = new Set(entries.map((e) => e.part)),
      fresh: (Entry & { stamp: string })[] = [];
    for (const e of entries) {
      const stamp = (await sha256(`${e.title}\u001f${e.place ?? ''}\u001f${e.text}`)).slice(0, 24),
        old = known.get(e.part);
      if (old?.stamp !== stamp || old.model !== model.id) fresh.push({ ...e, stamp });
    }
    const gone = [...known.values()].filter((x) => !keep.has(x.part) || fresh.some((f) => f.part === x.part)).map((x) => x.id as string);
    if (!gone.length && !fresh.length) continue;
    changed?.add(ref);
    const vectors: Vector[] = [];
    for (let i = 0; i < fresh.length; i += 64) vectors.push(...(await model.embed(fresh.slice(i, i + 64).map((e) => `${e.title}. ${e.text}`))));
    await host.db.tx(async (t) => {
      if (gone.length) await t.q(`delete from search_index where id = any($1::text[])`, [gone]);
      for (let i = 0; i < fresh.length; i += 100)
        await t.insert(
          'search_index',
          fresh.slice(i, i + 100).map((e, k) => {
            const v = vectors[i + k]!;
            return {
              id: newId('idx'),
              kind,
              refId: ref,
              part: e.part,
              affairId: e.affairId ?? null,
              title: e.title,
              place: e.place ?? null,
              page: e.page ?? null,
              text: e.text,
              stamp: e.stamp,
              searchText: normalize(`${e.title} ${e.place ?? ''} ${e.text}`),
              model: model.id,
              vector: isBlank(v) ? null : new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
              signature: isBlank(v) ? null : signature(v),
            };
          }),
        );
    });
    written += fresh.length;
  }
  return written;
}
/** Traite les sources marquées par la base. Une source reprise en cours de route est relue ; une panne la remet en jeu au bout de cinq minutes. */
export async function drainIndex(core: Core): Promise<boolean> {
  const due = `claimed_at is null or claimed_at < now() - interval '5 minutes'`,
    next = await core.platform.one<{ tenantId: string }>(`select tenant_id from index_queue where ${due} order by at limit 1`);
  if (!next) return false;
  const host = await core.at(next.tenantId),
    rows = await host.db.q<{ kind: SourceKind; refId: string }>(
      `update index_queue set claimed_at = now() where (kind, ref_id) in (select kind, ref_id from index_queue where ${due} order by at limit 40 for update skip locked) returning kind, ref_id`,
    );
  for (const [kind, list] of Map.groupBy(rows, (r) => r.kind)) {
    const refs = list.map((r) => r.refId);
    try {
      const changed = new Set<string>();
      await indexRefs(host, kind, refs, changed);
      if (changed.size) await afterIndex[kind]?.(host, [...changed]);
      await host.db.q(`delete from index_queue where kind = $1 and ref_id = any($2::text[]) and claimed_at is not null`, [kind, refs]);
    } catch (e) {
      // Plafond d'IA atteint : l'index attend une heure et la recherche se fait par les mots. Ce n'est pas une panne.
      if (e instanceof AppError && e.code === 'ia_indisponible') {
        await host.db.q(`update index_queue set claimed_at = now() + interval '55 minutes' where kind = $1 and ref_id = any($2::text[])`, [
          kind,
          refs,
        ]);
        continue;
      }
      await recordError(core, { source: 'travail', place: `Indexation, ${SOURCE_KINDS[kind].toLowerCase()}`, error: e, tenant: next.tenantId });
    }
  }
  return true;
}
/** Remet tout en file : changement de modèle, ou doute sur l'index. */
export async function rebuildIndex(db: Db): Promise<number> {
  let n = 0;
  for (const [kind, src] of Object.entries(sources) as [SourceKind, (typeof sources)[SourceKind]][]) {
    const all = await src!.all(db);
    n += all.length;
    await db.q(`delete from search_index where kind = $1 and ref_id <> all($2::text[])`, [kind, all]);
    await db.q(
      `insert into index_queue (kind, ref_id) select $1, x from unnest($2::text[]) x on conflict (tenant_id, kind, ref_id) do update set at = now(), claimed_at = null`,
      [kind, all],
    );
  }
  return n;
}

/* ---------- Recherche ---------- */
export interface Hit {
  id: string;
  kind: SourceKind;
  refId: string;
  part: string;
  affairId: string | null;
  title: string;
  place: string | null;
  page: number | null;
  text: string;
  score: number;
  /** Proximité de sens, de 0 à 1. */ near: number;
  /** Part des mots de la question présents. */ words: number;
}
export interface SearchOptions {
  kinds?: SourceKind[];
  limit?: number;
  affairId?: string | null;
  /** Restreint à quelques références. */ refs?: string[];
  /** Sans personne, la recherche sert un traitement interne de l'entreprise. */ user?: Principal | null;
  exclude?: string | null;
  floor?: number;
  /** Résultats montrés à toute une équipe : ce qui vient d'une affaire restreinte n'en sort pas. */ shared?: boolean;
}
/** Poids des mots communs face à la proximité de sens, réglé sur le jeu de mesure des tests. */
export const WORD_WEIGHT = 0.35;
export const relevance = (near: number, words: number): number => near + words * WORD_WEIGHT;
/** Deux listes, l'une par les mots, l'autre par le sens, réunies puis notées sur le texte complet. */
export async function search(host: Host, db: Db, question: string, o: SearchOptions = {}): Promise<Hit[]> {
  // Un service de vecteurs externe en panne ne coupe pas la recherche : elle se fait alors par les mots.
  const model = await embedderOf(host),
    q = await model.embed([question]).then(
      (v) => v[0]!,
      () => new Int8Array(1),
    ),
    terms = [...new Set(stems(question))].filter((t) => t.length > 2).slice(0, 40),
    own = terms,
    kinds = allowedKinds(o.user, o.kinds),
    limit = o.limit ?? 12;
  if (!kinds.length || (!terms.length && isBlank(q))) return [];
  const p: unknown[] = [kinds],
    $ = (v: unknown) => `$${p.push(v)}`,
    w = [`s.kind = any($1::text[])`];
  if (o.affairId) w.push(`s.affair_id = ${$(o.affairId)}`);
  if (o.exclude) w.push(`s.affair_id is distinct from ${$(o.exclude)}`);
  if (o.refs) w.push(`s.ref_id = any(${$(o.refs)}::text[])`);
  if (o.user) {
    const seen = visibleSql(o.user, p);
    w.push(`(s.affair_id is null or exists (select 1 from affairs a where a.id = s.affair_id and ${seen}))`);
    if (kinds.includes('connaissance'))
      w.push(
        `(s.kind <> 'connaissance' or exists (select 1 from knowledge k where k.id = s.ref_id and (k.confidentiality = 'standard' or exists (select 1 from affairs a where a.id = k.affair_id and ${visibleSql(o.user, p)}))))`,
      );
  }
  if (o.shared)
    w.push(
      `(s.affair_id is null or s.affair_id = ${$(o.affairId ?? null)} or exists (select 1 from affairs a where a.id = s.affair_id and a.confidentiality = 'standard'))`,
      `(s.kind <> 'connaissance' or exists (select 1 from knowledge k where k.id = s.ref_id and k.confidentiality = 'standard'))`,
    );
  const where = w.join(' and '),
    cols = `s.id, s.kind, s.ref_id, s.part, s.affair_id, s.title, s.place, s.page, s.text, s.model, s.vector`,
    ts = terms
      .map((t) => `${t.replace(/[^a-z0-9]/g, '')}:*`)
      .filter((t) => t.length > 4)
      .join(' | ');
  const base = [...p],
    byWords = ts
      ? db.q<any>(
          `select ${cols} from search_index s where ${where} and s.tsv @@ to_tsquery('french', $${base.length + 1}) order by ts_rank_cd(s.tsv, to_tsquery('french', $${base.length + 1})) desc limit 80`,
          [...base, ts],
        )
      : [];
  const bySense = isBlank(q)
    ? []
    : db.q<any>(
        `select ${cols} from search_index s where ${where} and s.model = $${base.length + 1} and s.signature is not null order by bit_count(s.signature # $${base.length + 2}::bit(256)) limit 200`,
        [...base, model.id, signature(q)],
      );
  const rows = new Map<string, any>();
  for (const r of [...(await byWords), ...(await bySense)]) rows.set(r.id, r);
  let hits: Hit[] = [...rows.values()].map(({ vector, model: from, ...r }) => {
    const near =
        vector && from === model.id && !isBlank(q) ? Math.max(cosine(q, new Int8Array(vector.buffer, vector.byteOffset, vector.byteLength)), 0) : 0,
      words = containment(own, new Set(stems(`${r.title} ${r.text}`)));
    return { ...r, near, words, score: relevance(near, words) };
  });
  hits.sort((a, b) => b.score - a.score);
  hits = hits.filter((h) => h.score >= (o.floor ?? 0.22)).slice(0, limit * 3);
  if (o.user && hits.some((h) => h.affairId)) hits = await openHits(db, o.user, hits);
  return hits.slice(0, limit);
}
/** Un contributeur ne lit d'une affaire que les documents à diffusion standard, et pas les réponses des autres. */
async function openHits(db: Db, user: Principal, hits: Hit[]): Promise<Hit[]> {
  const rights = await rightsOn(db, user, [...new Set(hits.flatMap((h) => (h.affairId ? [h.affairId] : [])))]),
    closed = new Set(
      (
        await db.q<any>(`select id from documents where confidentiality <> 'standard' and id = any($1::text[])`, [
          hits.filter((h) => h.kind === 'document').map((h) => h.refId),
        ])
      ).map((x) => x.id),
    );
  return hits.filter((h) => {
    if (!h.affairId) return true;
    const r = rights.get(h.affairId);
    if (!r) return false;
    return r.reach !== 'contribution' || (h.kind === 'document' && !closed.has(h.refId));
  });
}
const NEED: Partial<Record<SourceKind, string>> = { offre: 'offre.voir', connaissance: 'connaissance.voir', consultant: 'staffing.voir' };
const allowedKinds = (user: Principal | null | undefined, asked?: SourceKind[]): SourceKind[] =>
  (asked?.length ? asked : (Object.keys(SOURCE_KINDS) as SourceKind[])).filter((k) => !user || !NEED[k] || user.permissions.has(NEED[k] as never));
export const publicHit = (h: Hit) => ({
  id: h.id,
  kind: h.kind,
  refId: h.refId,
  affairId: h.affairId,
  title: h.title,
  place: h.place,
  page: h.page,
  excerpt: truncate(h.text, 420),
  score: Math.round(Math.min(h.score, 1) * 100),
});

export const searchRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/recherche',
    tag: 'Recherche',
    summary: 'Chercher dans les dossiers, offres, enseignements, vivier et réponses',
    access: 'connecte',
    query: z.object({
      q: z.string().trim().min(2).max(600),
      sources: z.string().optional().describe('Types séparés par des virgules'),
      affaire: z.string().optional(),
      limite: z.coerce.number().int().min(1).max(50).default(20),
    }),
    async handler(c) {
      const hits = await search(c.host, c.db, c.query.q, {
        user: c.user,
        limit: c.query.limite,
        affairId: c.query.affaire,
        kinds: c.query.sources?.split(',').filter((k): k is SourceKind => k in SOURCE_KINDS),
      });
      await meter(c.db, 'recherches');
      const names = new Map(
        (
          await c.db.q<any>(`select id, reference, name from affairs where id = any($1::text[])`, [
            hits.flatMap((h) => (h.affairId ? [h.affairId] : [])),
          ])
        ).map((a) => [a.id, a]),
      );
      return hits.map((h) => ({ ...publicHit(h), affair: h.affairId ? (names.get(h.affairId) ?? null) : null }));
    },
  }),
  route({
    method: 'GET',
    path: '/admin/index',
    tag: 'Recherche',
    summary: 'État de l’index de recherche',
    access: { profil: ['admin.ia', 'admin.journaux'] },
    async handler(c) {
      return {
        model: (await embedderOf(c.host)).id,
        kinds: await c.db.q(
          `select kind, count(*)::int as entries, count(distinct ref_id)::int as sources, count(*) filter (where vector is null)::int as blank, max(updated_at) as updated_at, array_agg(distinct model) as models from search_index group by kind order by kind`,
        ),
        waiting: (await c.db.one<any>(`select count(*)::int as n from index_queue`))!.n,
        paused: (await embedders.choose?.(c.host)) ? await c.host.ai.paused(c.db) : null,
      };
    },
  }),
  route({
    method: 'POST',
    path: '/admin/index',
    tag: 'Recherche',
    summary: 'Reconstruire l’index',
    access: { profil: 'admin.ia' },
    handler: async (c) => ({ sources: await rebuildIndex(c.db) }),
  }),
];
