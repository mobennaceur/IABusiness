/** Catalogue d'offres : fiche, PDF de référence obligatoire, versions, validation par une seconde personne, rapprochement avec les consultations. */
import { z } from 'zod';
import { REQUIREMENT_CATEGORIES, SERVICE_TYPES } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { EMPTY_OFFER, missingForReview, OFFER_FIELDS, completeness, type OfferContent, type OfferField } from '@shared/offers.ts';
import { certificationsIn, technologiesIn, topicsOf } from '@engine/analysis/rules.ts';
import { commitmentsIn, compareCommitments, measured, type Commitment } from '@engine/capabilities.ts';
import { isEvidence, matchOffers as compare, type OfferSide, type Pledge, type Proof, type Requirement } from '@engine/coverage.ts';
import { checkSignature, extension, mimeOf } from '@engine/documents/parse.ts';
import { normalize, stems } from '@engine/text.ts';
import type { Host } from '../kernel/core.ts';
import { visibleSql } from '../kernel/access.ts';
import { newId, sha256 } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import type { JobHandler } from '../kernel/jobs.ts';
import { enqueue } from '../kernel/jobs.ts';
import { notify, settle } from '../kernel/notify.ts';
import { file, patchOf, route, type Ctx, type Route } from '../kernel/route.ts';
import { keepFile } from '../kernel/blobs.ts';
import { PERSON } from './common.ts';
import { MAX_UPLOAD } from './documents.ts';
import { afterIndex, embedderOf, sources, type Entry } from './search.ts';

type C = Ctx<any, any>;
const tag = 'Catalogue d’offres',
  feature = 'offres' as const,
  see = { profil: ['offre.voir', 'offre.gerer', 'offre.gerer.toutes', 'offre.valider'] } as const satisfies { profil: string[] },
  manage = { profil: ['offre.gerer', 'offre.gerer.toutes'] } as const satisfies { profil: string[] };
const COLS = `name, positioning, pitch, structure, problems, needs, method, services, skills, expertises, cases, deliverables, strengths, service_types, sectors`;
const line = z.string().trim().min(1).max(400),
  list = z.array(line).max(60),
  part = z.object({ title: z.string().trim().min(1).max(160), text: z.string().trim().max(4000).default('') }),
  parts = z.array(part).max(30);
export const offerContent = z.object({
  name: z.string().trim().min(3, 'trois caractères au moins').max(120),
  positioning: z.string().trim().max(6000),
  pitch: z.string().trim().max(4000),
  structure: parts,
  problems: list,
  needs: list,
  method: parts,
  services: parts,
  skills: list,
  expertises: list,
  cases: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        client: z.string().trim().max(120).optional(),
        context: z.string().trim().max(2000).default(''),
        result: z.string().trim().max(1000).optional(),
        year: z.number().int().min(1990).max(2100).nullish(),
        citable: z.boolean().default(false),
      }),
    )
    .max(30),
  deliverables: list,
  strengths: list,
  serviceTypes: z.array(z.enum(Object.keys(SERVICE_TYPES) as [keyof typeof SERVICE_TYPES])).max(4),
  sectors: list,
});
const contentOf = (v: any): OfferContent =>
  Object.fromEntries((Object.keys(EMPTY_OFFER) as OfferField[]).map((k) => [k, v[k]])) as unknown as OfferContent;

/** Une activité relève de son responsable et du directeur de sa division ; un droit général ouvre tout le catalogue. */
export async function scopeOf(c: Pick<C, 'db' | 'user'>): Promise<string[] | 'toutes'> {
  if (c.user.permissions.has('offre.gerer.toutes')) return 'toutes';
  if (!c.user.permissions.has('offre.gerer')) return [];
  return (
    await c.db.q<any>(
      `select a.id from activities a left join divisions d on d.id = a.division_id where a.lead_id = $1 or d.director_id = $1 or a.id = (select activity_id from users where id = $1)`,
      [c.user.id],
    )
  ).map((x) => x.id);
}
const inScope = (s: string[] | 'toutes', activity: string) => s === 'toutes' || s.includes(activity);
const LIST = `select o.id, o.reference, o.status, o.activity_id, o.updated_at, a.name as activity, a.color, a.key as activity_key, ${PERSON('u', 'owner')},
  (select to_jsonb(x) from (select v.id, v.number, v.name, v.positioning, v.pitch, v.skills, v.service_types as "serviceTypes", v.sectors, v.published_at as "publishedAt", v.pdf_name as "pdfName", v.pdf_pages as "pdfPages", v.pdf_chars as "pdfChars", cardinality(v.needs) as needs, jsonb_array_length(v.cases) as cases from offer_versions v where v.offer_id = o.id and v.status = 'publiee') x) as live,
  (select to_jsonb(x) from (select v.id, v.number, v.name, v.pitch, v.positioning, v.skills, v.status, v.updated_at as "updatedAt", v.pdf_key is not null as pdf, v.submitted_by as "submittedBy", v.decision_note as "decisionNote" from offer_versions v where v.offer_id = o.id and v.status in ('brouillon', 'soumise', 'refusee')) x) as open,
  (select count(*)::int from offer_matches m where m.offer_id = o.id and m.decision = 'retenue') as uses, (select count(*)::int from offer_matches m join affairs f on f.id = m.affair_id where m.offer_id = o.id and m.decision = 'retenue' and f.outcome = 'gagnee') as wins from offers o join activities a on a.id = o.activity_id left join users u on u.id = o.owner_id`;
const load = async (c: C, id = c.params.id!): Promise<any> => {
  const o = await c.db.one<any>(`${LIST} where o.id = $1`, [id]);
  if (!o || (!o.live && !inScope(await scopeOf(c), o.activityId) && !c.user.permissions.has('offre.valider'))) throw notFound('Offre');
  return o;
};
const mine = async (c: C): Promise<any> => {
  const o = await load(c);
  if (!inScope(await scopeOf(c), o.activityId)) throw forbidden('Cette offre relève d’une autre activité.');
  return o;
};
const log = (c: C, action: string, id: string, summary: string, details?: unknown) =>
  journal(c.db, c.user, { action, objectType: 'offre', objectId: id, summary, details }, c.requestId);
/** Brouillon ouvert, seul état modifiable. */
async function openVersion(c: C, o: any): Promise<any> {
  const v = await c.db.one<any>(`select * from offer_versions where offer_id = $1 and status in ('brouillon', 'soumise', 'refusee') for update`, [
    o.id,
  ]);
  if (!v) throw conflict('Aucune modification n’est ouverte : créez une nouvelle version.');
  if (v.status === 'soumise') throw conflict('Cette version attend sa validation. Retirez-la pour la modifier.');
  return v;
}
const nextRef = async (db: Db): Promise<string> => {
  await db.q(`select pg_advisory_xact_lock(712030, hashtext(current_setting('app.tenant', true)))`);
  return `OFF-${String((await db.one<any>(`select coalesce(max(substring(reference from '\\d+$')::int), 0) + 1 as n from offers`))!.n).padStart(3, '0')}`;
};
export async function createOffer(
  c: Pick<C, 'db' | 'user'>,
  b: { activityId: string; content: Partial<OfferContent> & { name: string }; ownerId?: string | null },
): Promise<{ id: string; versionId: string; reference: string }> {
  const act = await c.db.one<any>(`select id, lead_id from activities where id = $1 and active`, [b.activityId]);
  if (!act) throw invalid('Activité inconnue.');
  if (!inScope(await scopeOf(c), act.id)) throw forbidden('Vous ne gérez pas les offres de cette activité.');
  if (
    await c.db.one(
      `select 1 from offer_versions v join offers o on o.id = v.offer_id where o.status <> 'archivee' and lower(v.name) = lower($1) and v.status <> 'remplacee'`,
      [b.content.name],
    )
  )
    throw conflict(`Une offre porte déjà le nom « ${b.content.name} ».`);
  const id = newId('off'),
    versionId = newId('ofv'),
    reference = await nextRef(c.db);
  await c.db.insert('offers', { id, reference, activityId: act.id, ownerId: b.ownerId ?? act.leadId ?? c.user.id, createdBy: c.user.id });
  await c.db.insert('offer_versions', { id: versionId, offerId: id, number: 1, ...EMPTY_OFFER, ...b.content, createdBy: c.user.id });
  return { id, versionId, reference };
}
/** Dépose et lit le PDF de référence. Le texte lu sert aux agents et aux rapprochements, page par page. */
export async function attachPdf(host: Host, db: Db, versionId: string, f: File): Promise<{ pages: number; chars: number; warning: string | null }> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (extension(f.name) !== 'pdf') throw invalid('Le document de référence est un PDF.');
  if (bytes.length > MAX_UPLOAD) throw invalid('Le PDF dépasse 40 Mo.');
  try {
    checkSignature(f.name, bytes);
  } catch (e) {
    throw invalid((e as Error).message);
  }
  const read = await host.read.document(f.name, bytes).catch((e) => {
      const m = String((e as Error).message);
      throw invalid(/numérisation/.test(m) ? m : `Ce PDF n’a pas pu être ouvert : ${m.slice(0, 160)}`);
    }),
    chars = read.passages.reduce((n, p) => n + p.text.length, 0),
    warning = chars < 200 ? 'Ce PDF contient très peu de texte. Les agents s’appuieront surtout sur la fiche.' : null;
  await db.remove('offer_passages', { versionId });
  await db.insert(
    'offer_passages',
    read.passages.map((p, ordinal) => ({ id: newId('ofp'), versionId, ordinal, page: p.page, section: p.section, text: p.text })),
  );
  await db.update('offer_versions', versionId, {
    pdfKey: await keepFile(host, db, bytes),
    pdfName: f.name,
    pdfSize: bytes.length,
    pdfSha256: await sha256(bytes),
    pdfPages: read.pages,
    pdfChars: chars,
    pdfError: warning,
    updatedAt: new Date().toISOString(),
  });
  return { pages: read.pages ?? 0, chars, warning };
}
const required = async (c: C): Promise<{ selfPublish: boolean }> =>
  (await c.db.one<any>(`select value from settings where key = 'offres'`))?.value ?? { selfPublish: false };

/* ---------- Ce que la recherche lit d'une offre publiée ---------- */
sources.offre = {
  async all(db) {
    return (
      await db.q<any>(`select o.id from offers o join offer_versions v on v.offer_id = o.id and v.status = 'publiee' where o.status = 'active'`)
    ).map((x) => x.id);
  },
  async read(db, id) {
    const v = await db.one<any>(
      `select v.* from offers o join offer_versions v on v.offer_id = o.id and v.status = 'publiee' where o.id = $1 and o.status = 'active'`,
      [id],
    );
    if (!v) return [];
    const out: Entry[] = [],
      put = (key: string, place: string, text: string) => {
        if (text.trim().length > 15) out.push({ part: `fiche/${key}`, title: v.name, place, text });
      };
    put('positionnement', OFFER_FIELDS.positioning.label, v.positioning);
    put('presentation', OFFER_FIELDS.pitch.label, v.pitch);
    for (const [k, l] of [
      ['problems', v.problems],
      ['needs', v.needs],
      ['deliverables', v.deliverables],
      ['strengths', v.strengths],
    ] as [OfferField, string[]][])
      (l ?? []).forEach((t, i) => put(`${k}/${i}`, OFFER_FIELDS[k].label, t));
    put('competences', OFFER_FIELDS.skills.label, [...v.skills, ...v.expertises].join(', '));
    for (const k of ['structure', 'method', 'services'] as const)
      (v[k] as any[]).forEach((s, i) => put(`${k}/${i}`, OFFER_FIELDS[k].label, `${s.title}. ${s.text}`));
    (v.cases as any[]).forEach((x, i) => put(`cases/${i}`, OFFER_FIELDS.cases.label, [x.title, x.context, x.result].filter(Boolean).join('. ')));
    for (const p of await db.q<any>(
      `select id, page, section, text from offer_passages where version_id = $1 and length(text) > 25 order by ordinal`,
      [v.id],
    ))
      out.push({ part: `pdf/${p.id}`, title: v.name, place: p.section ? `PDF, ${p.section}` : 'PDF de référence', page: p.page, text: p.text });
    return out;
  },
};

/* ---------- Rapprochement ---------- */
/** Exigences utiles d'une affaire, avec leur vecteur. */
export async function requirementsOf(host: Host, db: Db, affairId: string): Promise<(Requirement & { value: any })[]> {
  const rows = await db.q<any>(
      `select id, code, title, statement, category, obligation, priority, topics, value from findings where affair_id = $1 and status <> 'rejete' and category = any($2::text[]) order by code`,
      [affairId, REQUIREMENT_CATEGORIES],
    ),
    client = (await db.one<any>(`select c.name from affairs a join clients c on c.id = a.client_id where a.id = $1`, [affairId]))?.name ?? '',
    model = await embedderOf(host),
    v = await model.embed(rows.map((r) => `${r.title}. ${r.statement}`));
  return rows.map((r, i) => {
    const text = normalize(`${r.title}. ${r.statement}`);
    return { ...r, topics: r.topics ?? [], vector: v[i]!, certifications: certificationsIn(text), technologies: technologiesIn(text), client };
  });
}
/** Engagements chiffrés que chaque offre publiée écrit, dans son PDF ou dans sa fiche. */
export async function commitmentsByOffer(db: Db): Promise<Map<string, Commitment[]>> {
  const texts = await db.q<any>(
      `select o.id, v.name, p.text, p.page, p.section from offers o join offer_versions v on v.offer_id = o.id and v.status = 'publiee' join offer_passages p on p.version_id = v.id where o.status = 'active'`,
    ),
    cards = await db.q<any>(
      `select o.id, v.name, v.positioning, v.services, v.strengths from offers o join offer_versions v on v.offer_id = o.id and v.status = 'publiee' where o.status = 'active'`,
    );
  return Map.groupBy(
    [
      ...texts.flatMap((t) =>
        commitmentsIn(t.text, { offerId: t.id, offer: t.name, place: t.section ? `PDF, ${t.section}` : 'PDF de référence', page: t.page }),
      ),
      ...cards.flatMap((c) =>
        commitmentsIn([c.positioning, ...c.services.map((s: any) => `${s.title}. ${s.text}`), ...c.strengths].join('\n'), {
          offerId: c.id,
          offer: c.name,
          place: 'Fiche',
          page: null,
        }),
      ),
    ],
    (c) => c.offerId,
  );
}
/** Ce qu'une offre promet sur une exigence chiffrée. Plusieurs valeurs dans la même exigence : la moins bien tenue l'emporte. */
function pledgeOf(ours: Commitment[], r: Requirement & { value: any }): Pledge | null {
  const all = compareCommitments([r], ours);
  if (!all.length) return null;
  const rank = { insuffisant: 0, non_documente: 1, a_verifier: 2, tenu: 3 } as const,
    worst = all.sort((x, y) => rank[x.verdict] - rank[y.verdict])[0]!,
    b = worst.best;
  return {
    verdict: worst.verdict,
    what: measured(worst),
    asked: worst.asked,
    best: b?.text ?? null,
    evidence: b ? { place: b.place, page: b.page, excerpt: b.excerpt.slice(0, 260), source: b.place === 'Fiche' ? 'fiche' : 'pdf' } : null,
  };
}
export async function offerSides(db: Db, model: string): Promise<(OfferSide & { versionId: string; name: string })[]> {
  const offers = await db.q<any>(
      `select o.id, v.id as version_id, v.name, v.service_types, v.sectors, v.problems, v.needs, v.skills, v.positioning from offers o join offer_versions v on v.offer_id = o.id and v.status = 'publiee' where o.status = 'active'`,
    ),
    rows = await db.q<any>(
      `select ref_id, part, place, page, text, vector from search_index where kind = 'offre' and model = $1 and vector is not null and part not like 'fiche/problems/%' and part not like 'fiche/needs/%'`,
      [model],
    ),
    by = Map.groupBy(rows, (r) => r.refId as string);
  return offers.map((o) => {
    const proofs: Proof[] = (by.get(o.id) ?? [])
      .filter((r) => !r.part.startsWith('pdf/') || isEvidence(r.place, r.text))
      .map((r) => ({
        ref: r.part,
        place: r.place,
        page: r.page,
        text: r.text,
        source: r.part.startsWith('pdf/') ? 'pdf' : 'fiche',
        vector: new Int8Array(r.vector.buffer, r.vector.byteOffset, r.vector.byteLength),
        stems: new Set(stems(r.text)),
        topics: topicsOf(normalize(r.text)),
        certifications: certificationsIn(normalize(r.text)),
      }));
    return {
      offerId: o.id,
      versionId: o.versionId,
      name: o.name,
      proofs,
      topics: new Set(topicsOf(normalize([o.name, o.positioning, ...o.problems, ...o.needs, ...o.skills].join('. '))).slice(0, 5)),
      serviceTypes: o.serviceTypes,
      sectors: o.sectors,
      technologies: new Set(technologiesIn(normalize([...o.skills, ...proofs.map((p) => p.text)].join('. ')))),
    };
  });
}
/** Propose à une affaire les offres qui la concernent. Une décision déjà prise reste telle quelle ; seuls les chiffres sont mis à jour. */
export async function matchOffers(host: Host, affairId: string): Promise<{ kept: number; seen: number }> {
  const db = host.db,
    a = await db.one<any>(`select a.service_type, c.sector from affairs a join clients c on c.id = a.client_id where a.id = $1`, [affairId]);
  if (!a) return { kept: 0, seen: 0 };
  const [reqs, model] = [await requirementsOf(host, db, affairId), await embedderOf(host)],
    sides = await offerSides(db, model.id),
    pledges = await commitmentsByOffer(db),
    byId = new Map(reqs.map((r) => [r.id, r])),
    found = reqs.length
      ? compare(sides, reqs, { ...a, pledge: (offerId, r) => pledgeOf(pledges.get(offerId) ?? [], byId.get(r.id)!) })
          .map((m, i) => ({ ...m, versionId: sides[i]!.versionId }))
          .filter((m) => m.score >= 25 && (m.covered.some((x) => x.level === 'couverte') || m.covered.length > 1))
          .sort((x, y) => y.score - x.score)
          .slice(0, 8)
      : [];
  await db.tx(async (t) => {
    await t.q(`delete from offer_matches where affair_id = $1 and decision = 'suggeree'`, [affairId]);
    for (const m of found)
      await t.q(
        `insert into offer_matches (id, affair_id, offer_id, version_id, score, coverage, gaps, reasons) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (affair_id, offer_id) do update set version_id = excluded.version_id, score = excluded.score, coverage = excluded.coverage, gaps = excluded.gaps, reasons = excluded.reasons, engine = 'regles'`,
        [
          newId('ofm'),
          affairId,
          m.offerId,
          m.versionId,
          m.score,
          JSON.stringify(m.covered),
          JSON.stringify(m.gaps.slice(0, 40)),
          JSON.stringify(m.reasons),
        ],
      );
  });
  return { kept: found.length, seen: sides.length };
}
export const offerJobs: Record<string, JobHandler> = {
  async offres(host, job) {
    const fresh = (job.payload?.offers ?? []) as string[],
      known = fresh.length
        ? new Set((await host.db.q<any>(`select offer_id from offer_matches where affair_id = $1`, [job.affairId])).map((x) => x.offerId as string))
        : new Set<string>();
    await matchOffers(host, job.affairId!);
    // Une offre publiée pendant la réponse et qui répond au dossier se signale à qui porte l'affaire.
    const found = fresh.length
      ? (
          await host.db.q<any>(
            `select m.offer_id, v.name, a.owner_id, a.reference from offer_matches m join offer_versions v on v.id = m.version_id join affairs a on a.id = m.affair_id where m.affair_id = $1 and m.offer_id = any($2::text[]) and m.decision = 'suggeree' order by m.score desc`,
            [job.affairId, fresh],
          )
        ).filter((x) => !known.has(x.offerId))
      : [];
    if (found.length)
      await notify(host.db, [found[0].ownerId], {
        kind: 'offre',
        title: `${plural(found.length, 'offre nouvelle répond', 'offres nouvelles répondent')} à ${found[0].reference}`,
        body: found
          .map((x) => x.name)
          .slice(0, 3)
          .join(', '),
        link: `/affaires/${job.affairId}/offres`,
        affairId: job.affairId,
      });
  },
};
/** Une offre publiée, modifiée ou archivée se compare aussitôt aux réponses en cours, une fois son texte dans l'index. */
afterIndex.offre = async (host, offers) => {
  for (const a of await host.db.q<any>(
    `select a.id from affairs a where a.state = 'active' and a.closed_at is null and a.submitted_at is null and exists (select 1 from findings f where f.affair_id = a.id and f.status <> 'rejete') and not exists (select 1 from jobs j where j.type = 'offres' and j.affair_id = a.id and j.status = 'en_attente')`,
  ))
    await enqueue(host.db, 'offres', { offers }, { affairId: a.id });
};
/** À appeler quand les exigences d'une affaire changent. */
export const rematch = async (db: Db, affairId: string, userId?: string | null): Promise<void> => {
  if (!(await db.one(`select 1 from jobs where type = 'offres' and affair_id = $1 and status = 'en_attente'`, [affairId])))
    await enqueue(db, 'offres', {}, { affairId, userId });
};
export const matchesOf = (db: Db, affairId: string) =>
  db.q<any>(
    `select m.id, m.offer_id, m.version_id, m.score, m.coverage, m.gaps, m.reasons, m.engine, m.decision, m.decision_note, m.decided_at, m.created_at, ${PERSON('u', 'decider')}, o.reference, o.status as offer_status, v.name, v.pitch, v.positioning, v.number, v.pdf_name, v.pdf_pages, a.name as activity, a.color, ${PERSON('w', 'owner')} from offer_matches m join offers o on o.id = m.offer_id join offer_versions v on v.id = m.version_id join activities a on a.id = o.activity_id left join users u on u.id = m.decided_by left join users w on w.id = o.owner_id where m.affair_id = $1 order by m.decision = 'ecartee', m.score desc`,
    [affairId],
  );

export const offerRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/offres',
    tag,
    feature,
    summary: 'Lister les offres',
    access: see,
    query: z.object({ activite: z.string().optional(), vue: z.enum(['catalogue', 'miennes', 'a_valider', 'archives']).default('catalogue') }),
    async handler(c) {
      const scope = await scopeOf(c),
        all = scope === 'toutes' || c.user.permissions.has('offre.valider'),
        rows = await c.db.q<any>(
          `${LIST} where ($1::text is null or o.activity_id = $1) and case $2 when 'archives' then o.status = 'archivee' when 'a_valider' then exists (select 1 from offer_versions v where v.offer_id = o.id and v.status = 'soumise') else o.status <> 'archivee' end order by a.position, o.reference`,
          [c.query.activite ?? null, c.query.vue],
        );
      return rows
        .filter((o) => (c.query.vue === 'miennes' ? inScope(scope, o.activityId) : o.live || all || inScope(scope, o.activityId)))
        .map((o) => {
          const editable = inScope(scope, o.activityId);
          return { ...o, editable, open: editable || c.user.permissions.has('offre.valider') ? o.open : null };
        });
    },
  }),
  route({
    method: 'POST',
    path: '/offres',
    tag,
    feature,
    summary: 'Créer une offre',
    access: manage,
    body: z.object({ activityId: z.string(), content: offerContent.partial().extend({ name: offerContent.shape.name }) }),
    async handler(c) {
      const made = await createOffer(c, c.body);
      await log(c, 'creer', made.id, `Offre ${made.reference} créée : ${c.body.content.name}`);
      return made;
    },
  }),
  route({
    method: 'GET',
    path: '/offres/:id',
    tag,
    feature,
    summary: 'Fiche d’une offre, versions et usages',
    access: see,
    async handler(c) {
      const o = await load(c),
        scope = await scopeOf(c),
        editable = inScope(scope, o.activityId),
        judge = c.user.permissions.has('offre.valider'),
        p: unknown[] = [o.id],
        visible = visibleSql(c.user, p, 'f'),
        versions = await c.db.q<any>(
          `select v.id, v.number, v.status, v.note, ${COLS.split(', ')
            .map((x) => `v.${x}`)
            .join(
              ', ',
            )}, v.pdf_name, v.pdf_size, v.pdf_pages, v.pdf_chars, v.pdf_error, v.pdf_key is not null as pdf, v.created_at, v.updated_at, v.submitted_at, v.decided_at, v.decision_note, v.published_at, ${PERSON('a', 'author')}, ${PERSON('s', 'submitter')}, ${PERSON('d', 'decider')}, coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'size', f.size, 'mime', f.mime) order by f.created_at) from offer_files f where f.version_id = v.id), '[]') as files from offer_versions v left join users a on a.id = v.created_by left join users s on s.id = v.submitted_by left join users d on d.id = v.decided_by where v.offer_id = $1 and ($2 or v.status in ('publiee', 'remplacee')) order by v.number desc`,
          [o.id, editable || judge],
        );
      return {
        ...o,
        open: editable || judge ? o.open : null,
        editable,
        canDecide: judge && !!o.open && o.open.status === 'soumise' && ((await required(c)).selfPublish || o.open.submittedBy !== c.user.id),
        versions: versions.map((v) => ({
          ...v,
          complete: completeness(contentOf(v), v.pdf),
          missing: ['brouillon', 'refusee'].includes(v.status) ? missingForReview(contentOf(v), v.pdf) : [],
        })), // Une affaire que la personne ne voit pas compte dans le total d'emplois, sans être nommée.
        usage: await c.db.q(
          `select m.affair_id, m.score, m.decision, f.reference, f.name, f.outcome, f.stage, k.name as client from offer_matches m join affairs f on f.id = m.affair_id join clients k on k.id = f.client_id where m.offer_id = $1 and m.decision = 'retenue' and ${visible} order by f.created_at desc limit 20`,
          p,
        ),
      };
    },
  }),
  route({
    method: 'PATCH',
    path: '/offres/:id',
    tag,
    feature,
    summary: 'Changer le responsable, archiver ou remettre au catalogue',
    access: manage,
    body: z.object({ ownerId: z.string().nullable(), activityId: z.string(), archived: z.boolean() }).partial(),
    async handler(c) {
      const o = await mine(c),
        { archived, ...b } = patchOf(c);
      if (b.activityId && !inScope(await scopeOf(c), b.activityId)) throw forbidden('Vous ne gérez pas les offres de cette activité.');
      if (b.ownerId && !(await c.db.one(`select 1 from users where id = $1 and active`, [b.ownerId]))) throw invalid('Responsable inconnu.');
      await c.db.update('offers', o.id, {
        ...b,
        ...(archived === undefined ? {} : { status: archived ? 'archivee' : o.live ? 'active' : 'brouillon' }),
        updatedAt: new Date().toISOString(),
      });
      await log(
        c,
        archived ? 'archiver' : 'modifier',
        o.id,
        `Offre ${o.reference} ${archived ? 'archivée' : archived === false ? 'remise au catalogue' : 'modifiée'}`,
        patchOf(c),
      );
    },
  }),
  route({
    method: 'POST',
    path: '/offres/:id/version',
    tag,
    feature,
    summary: 'Ouvrir une nouvelle version',
    access: manage,
    async handler(c) {
      const o = await mine(c);
      if (o.open) throw conflict('Une version est déjà ouverte.');
      const live = (await c.db.one<any>(`select * from offer_versions where offer_id = $1 order by number desc limit 1`, [o.id]))!,
        id = newId('ofv');
      await c.db.insert('offer_versions', {
        id,
        offerId: o.id,
        number: live.number + 1,
        ...contentOf(live),
        pdfKey: live.pdfKey,
        pdfName: live.pdfName,
        pdfSize: live.pdfSize,
        pdfSha256: live.pdfSha256,
        pdfPages: live.pdfPages,
        pdfChars: live.pdfChars,
        pdfError: live.pdfError,
        createdBy: c.user.id,
      });
      await c.db.q(
        `insert into offer_passages (id, version_id, ordinal, page, section, text) select 'ofp_' || substr(md5(random()::text || id), 1, 20), $1, ordinal, page, section, text from offer_passages where version_id = $2`,
        [id, live.id],
      );
      await c.db.q(
        `insert into offer_files (id, version_id, name, mime, size, blob_key, created_by) select 'ofi_' || substr(md5(random()::text || id), 1, 20), $1, name, mime, size, blob_key, created_by from offer_files where version_id = $2`,
        [id, live.id],
      );
      await log(c, 'versionner', o.id, `Offre ${o.reference} : version ${live.number + 1} ouverte`);
      return { versionId: id, number: live.number + 1 };
    },
  }),
  route({
    method: 'PATCH',
    path: '/offres/:id/brouillon',
    tag,
    feature,
    summary: 'Modifier la version ouverte',
    access: manage,
    body: offerContent
      .partial()
      .extend({ note: z.string().trim().max(400).nullish(), seen: z.string().optional().describe('Horodatage de la version ouverte à l’écran') }),
    async handler(c) {
      const o = await mine(c),
        v = await openVersion(c, o),
        { seen, ...b } = patchOf(c);
      if (seen && new Date(seen).getTime() !== new Date(v.updatedAt).getTime())
        throw conflict('Cette fiche a été modifiée entre-temps. Rechargez-la avant d’enregistrer.');
      const updatedAt = new Date().toISOString();
      await c.db.update('offer_versions', v.id, { ...b, status: 'brouillon', updatedAt });
      await c.db.update('offers', o.id, { updatedAt });
      const next = contentOf({ ...v, ...b });
      return { updatedAt, complete: completeness(next, !!v.pdfKey), missing: missingForReview(next, !!v.pdfKey) };
    },
  }),
  route({
    method: 'DELETE',
    path: '/offres/:id/brouillon',
    tag,
    feature,
    summary: 'Abandonner la version ouverte',
    access: manage,
    async handler(c) {
      const o = await mine(c),
        v = await openVersion(c, o);
      if (v.number === 1) await c.db.remove('offers', o.id);
      else await c.db.remove('offer_versions', v.id);
      await log(c, 'abandonner', o.id, `Offre ${o.reference} : version ${v.number} abandonnée`);
    },
  }),
  route({
    method: 'PUT',
    path: '/offres/:id/brouillon/pdf',
    tag,
    feature,
    summary: 'Déposer le PDF de référence',
    access: manage,
    upload: { fichier: 'PDF de référence de l’offre, 40 Mo au plus.' },
    async handler(c) {
      const o = await mine(c),
        v = await openVersion(c, o),
        f = (await c.request.formData()).get('fichier');
      if (!(f instanceof File)) throw invalid('Aucun fichier reçu.');
      const r = await attachPdf(c.host, c.db, v.id, f);
      if (v.status === 'refusee') await c.db.update('offer_versions', v.id, { status: 'brouillon' });
      await log(c, 'deposer', o.id, `Offre ${o.reference} : PDF de référence « ${f.name} », ${plural(r.pages, 'page')}`);
      return r;
    },
  }),
  route({
    method: 'GET',
    path: '/offres/:id/versions/:version/pdf',
    tag,
    feature,
    summary: 'Ouvrir le PDF de référence',
    access: see,
    async handler(c) {
      await load(c);
      const v = await c.db.one<any>(`select pdf_key, pdf_name from offer_versions where id = $1 and offer_id = $2 and pdf_key is not null`, [
        c.params.version,
        c.params.id,
      ]);
      if (!v) throw notFound('PDF');
      return file(await c.host.blobs.get(c.db, v.pdfKey), v.pdfName, 'application/pdf', true);
    },
  }),
  route({
    method: 'POST',
    path: '/offres/:id/brouillon/fichiers',
    tag,
    feature,
    summary: 'Joindre un document complémentaire',
    access: manage,
    upload: { fichier: 'Document complémentaire : PDF, DOCX, XLSX, PPTX, image.' },
    async handler(c) {
      const o = await mine(c),
        v = await openVersion(c, o),
        f = (await c.request.formData()).get('fichier');
      if (!(f instanceof File)) throw invalid('Aucun fichier reçu.');
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (bytes.length > MAX_UPLOAD) throw invalid('Le fichier dépasse 40 Mo.');
      try {
        checkSignature(f.name, bytes);
      } catch (e) {
        throw invalid((e as Error).message);
      }
      const id = newId('ofi');
      await c.db.insert('offer_files', {
        id,
        versionId: v.id,
        name: f.name,
        mime: mimeOf(f.name),
        size: bytes.length,
        blobKey: await keepFile(c.host, c.db, bytes),
        createdBy: c.user.id,
      });
      return { id };
    },
  }),
  route({
    method: 'GET',
    path: '/offres/:id/fichiers/:file',
    tag,
    feature,
    summary: 'Télécharger un document complémentaire',
    access: see,
    async handler(c) {
      await load(c);
      const f = await c.db.one<any>(
        `select f.* from offer_files f join offer_versions v on v.id = f.version_id where f.id = $1 and v.offer_id = $2`,
        [c.params.file, c.params.id],
      );
      if (!f) throw notFound('Document');
      return file(await c.host.blobs.get(c.db, f.blobKey), f.name, f.mime);
    },
  }),
  route({
    method: 'DELETE',
    path: '/offres/:id/brouillon/fichiers/:file',
    tag,
    feature,
    summary: 'Retirer un document complémentaire',
    access: manage,
    async handler(c) {
      const o = await mine(c),
        v = await openVersion(c, o);
      if (!(await c.db.remove('offer_files', { id: c.params.file, versionId: v.id }))) throw notFound('Document');
    },
  }),
  route({
    method: 'POST',
    path: '/offres/:id/soumission',
    tag,
    feature,
    summary: 'Soumettre la version à validation',
    access: manage,
    body: z.object({ note: z.string().trim().max(400).optional() }),
    async handler(c) {
      const o = await mine(c),
        v = await openVersion(c, o),
        missing = missingForReview(contentOf(v), !!v.pdfKey);
      if (missing.length) throw conflict(`Il manque ${missing.join(', ')}.`, missing);
      await c.db.update('offer_versions', v.id, {
        status: 'soumise',
        submittedBy: c.user.id,
        submittedAt: new Date().toISOString(),
        decidedBy: null,
        decidedAt: null,
        decisionNote: null,
        note: c.body.note || v.note,
      });
      const judges = (
        await c.db.q<any>(
          `select distinct u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'offre.valider' = any(r.permissions) and u.id <> $1`,
          [c.user.id],
        )
      ).map((x) => x.id);
      if (!judges.length && !(await required(c)).selfPublish)
        throw conflict(
          'Personne d’autre que vous ne peut valider une offre. Donnez ce droit à un collègue, ou autorisez l’auteur à publier dans l’administration.',
        );
      await notify(c.db, judges, {
        kind: 'validation',
        title: `Offre à valider : ${v.name}`,
        body: v.note ?? `Version ${v.number}`,
        link: `/offres/${o.id}`,
        awaits: `offre:${o.id}`,
      });
      await log(c, 'soumettre', o.id, `Offre ${o.reference}, version ${v.number} soumise à validation`);
    },
  }),
  route({
    method: 'POST',
    path: '/offres/:id/retrait',
    tag,
    feature,
    summary: 'Reprendre une version soumise',
    access: manage,
    async handler(c) {
      const o = await mine(c);
      if (
        !(
          await c.db.q(
            `update offer_versions set status = 'brouillon', submitted_at = null, updated_at = now() where offer_id = $1 and status = 'soumise' returning id`,
            [o.id],
          )
        ).length
      )
        throw conflict('Aucune version n’attend de validation.');
      await settle(c.db, `offre:${o.id}`);
      await log(c, 'retirer', o.id, `Offre ${o.reference} : demande de validation retirée`);
    },
  }),
  route({
    method: 'POST',
    path: '/offres/:id/decision',
    tag,
    feature,
    summary: 'Publier la version soumise, ou la renvoyer à son auteur',
    access: { profil: 'offre.valider' },
    body: z.object({ decision: z.enum(['publier', 'refuser']), note: z.string().trim().max(1000).optional() }),
    async handler(c) {
      const o = await load(c),
        v = await c.db.one<any>(`select * from offer_versions where offer_id = $1 and status = 'soumise' for update`, [o.id]);
      if (!v) throw conflict('Aucune version n’attend de validation.');
      if (v.submittedBy === c.user.id && !(await required(c)).selfPublish)
        throw forbidden('Une autre personne doit valider l’offre que vous avez soumise.');
      const now = new Date().toISOString(),
        yes = c.body.decision === 'publier';
      if (!yes && (c.body.note ?? '').length < 5) throw invalid('Dites ce qui est à corriger.');
      if (yes) await c.db.q(`update offer_versions set status = 'remplacee' where offer_id = $1 and status = 'publiee'`, [o.id]);
      await c.db.update('offer_versions', v.id, {
        status: yes ? 'publiee' : 'refusee',
        decidedBy: c.user.id,
        decidedAt: now,
        decisionNote: c.body.note ?? null,
        ...(yes ? { publishedAt: now } : {}),
      });
      if (yes) await c.db.update('offers', o.id, { status: 'active', updatedAt: now });
      await settle(c.db, `offre:${o.id}`);
      await notify(
        c.db,
        [v.submittedBy, o.owner?.id],
        {
          kind: 'validation',
          title: yes ? `Offre publiée : ${v.name}` : `Offre à corriger : ${v.name}`,
          body: c.body.note ?? '',
          link: `/offres/${o.id}`,
        },
        c.user.id,
      );
      await log(c, yes ? 'publier' : 'refuser', o.id, `Offre ${o.reference}, version ${v.number} ${yes ? 'publiée' : 'renvoyée à son auteur'}`, {
        note: c.body.note,
      });
    },
  }),

  route({
    method: 'GET',
    path: '/affaires/:affairId/offres',
    tag,
    feature,
    summary: 'Offres recommandées pour l’affaire, preuves et écarts',
    access: { affaire: 'lecture' },
    async handler(c) {
      const matches = c.can('offre.voir') || c.reach === 'pilotage' ? await matchesOf(c.db, c.affair.id) : [],
        used = matches.filter((m) => m.decision !== 'ecartee'),
        seen = new Set(used.flatMap((m) => m.coverage.map((x: any) => x.findingId))),
        must = await c.db.q<any>(
          `select id as finding_id, code, title, obligation, category from findings where affair_id = $1 and status <> 'rejete' and obligation = 'obligatoire' and category = any($2::text[]) order by code`,
          [c.affair.id, REQUIREMENT_CATEGORIES],
        );
      return {
        matches,
        uncovered: must.filter((f) => !seen.has(f.findingId)),
        mandatory: must.length,
        running: !!(await c.db.one(`select 1 from jobs where type = 'offres' and affair_id = $1 and status in ('en_attente', 'en_cours')`, [
          c.affair.id,
        ])),
        offers: (await c.db.one<any>(`select count(*)::int as n from offers where status = 'active'`))!.n,
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/offres/recherche',
    tag,
    feature,
    summary: 'Relancer la recherche d’offres',
    access: { affaire: ['affaire.modifier', 'analyse.lancer'] },
    handler: async (c) => {
      await rematch(c.db, c.affair.id, c.user.id);
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/offres',
    tag,
    feature,
    summary: 'Ajouter une offre que la recherche n’a pas proposée',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ offerId: z.string(), note: z.string().trim().max(400).optional() }),
    async handler(c) {
      const v = await c.db.one<any>(
        `select v.id, v.name from offers o join offer_versions v on v.offer_id = o.id and v.status = 'publiee' where o.id = $1 and o.status = 'active'`,
        [c.body.offerId],
      );
      if (!v) throw notFound('Offre active');
      await c.db.q(
        `insert into offer_matches (id, affair_id, offer_id, version_id, score, reasons, engine, decision, decision_note, decided_by, decided_at) values ($1, $2, $3, $4, 0, '["ajoutée à la main"]', 'humain', 'retenue', $5, $6, now()) on conflict (affair_id, offer_id) do update set decision = 'retenue', decision_note = excluded.decision_note, decided_by = excluded.decided_by, decided_at = now()`,
        [newId('ofm'), c.affair.id, c.body.offerId, v.id, c.body.note ?? null, c.user.id],
      );
      await journal(
        c.db,
        c.user,
        { action: 'retenir', objectType: 'offre', objectId: c.body.offerId, affairId: c.affair.id, summary: `Offre retenue : ${v.name}` },
        c.requestId,
      );
      await rematch(c.db, c.affair.id, c.user.id);
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId/offres/:match',
    tag,
    feature,
    summary: 'Retenir ou écarter une offre recommandée',
    access: { affaire: 'affaire.modifier' },
    body: z.object({ decision: z.enum(['retenue', 'ecartee', 'suggeree']), note: z.string().trim().max(400).optional() }),
    async handler(c) {
      const m = await c.db.one<any>(
        `select m.id, m.offer_id, v.name, o.owner_id from offer_matches m join offer_versions v on v.id = m.version_id join offers o on o.id = m.offer_id where m.id = $1 and m.affair_id = $2`,
        [c.params.match, c.affair.id],
      );
      if (!m) throw notFound('Recommandation');
      const { decision, note } = c.body,
        open = decision === 'suggeree';
      await c.db.update('offer_matches', m.id, {
        decision,
        decisionNote: note ?? null,
        decidedBy: open ? null : c.user.id,
        decidedAt: open ? null : new Date().toISOString(),
      });
      if (decision === 'retenue')
        await notify(
          c.db,
          [m.ownerId],
          {
            kind: 'affaire',
            title: `Votre offre « ${m.name} » est mobilisée sur ${c.affair.reference}`,
            body: c.affair.name,
            link: `/affaires/${c.affair.id}/offres`,
            affairId: c.affair.id,
          },
          c.user.id,
        );
      await journal(
        c.db,
        c.user,
        {
          action: { retenue: 'retenir', ecartee: 'ecarter', suggeree: 'rouvrir' }[decision as 'retenue'],
          objectType: 'offre',
          objectId: m.offerId,
          affairId: c.affair.id,
          summary: `Offre ${{ retenue: 'retenue', ecartee: 'écartée', suggeree: 'à redécider' }[decision as 'retenue']} : ${m.name}`,
          details: { note },
        },
        c.requestId,
      );
    },
  }),
];
