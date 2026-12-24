import { z } from 'zod';
import { CANDIDACY_STATUSES, SENIORITIES, type Seniority } from '@shared/domain.ts';
import { formatDay, today } from '@shared/dates.ts';
import { ofName, plural } from '@shared/format.ts';
import { DEFAULT_WEIGHTS, match, type Weights } from '@engine/matching.ts';
import { extractMissions, type MissionDraft } from '@engine/missions.ts';
import { MISSION_SYSTEM, missionSchema, inert } from '@engine/ai/prompts.ts';
import { normalize } from '@engine/text.ts';
import type { CellValue } from '@engine/xlsx.ts';
import { fetchProfiles, type ExternalProfile } from '../integrations/competences.ts';
import { connectionFor, platformOf } from './connectors/store.ts';
import { rightsOn } from '../kernel/access.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { notify } from '../kernel/notify.ts';
import { alphabetical } from '../kernel/order.ts';
import { patchOf, route, type Ctx, type Route } from '../kernel/route.ts';
import { PERSON } from './common.ts';
import { sourcePassages } from './documents.ts';
import { MODES } from './analysis.ts';

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/),
  seniority = z.enum(Object.keys(SENIORITIES) as [Seniority, ...Seniority[]]);
const consultantInput = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  title: z.string().trim().min(2).max(140),
  seniority,
  years: z.number().int().min(0).max(50),
  city: z.string().trim().max(80).nullish(),
  mobility: z.array(z.string().trim().max(60)).max(20).default([]),
  remote: z.boolean().default(true),
  dailyRate: z.number().positive().max(5000).nullish(),
  languages: z
    .array(z.object({ name: z.string().max(40), level: z.string().max(40) }))
    .max(10)
    .default([]),
  certifications: z.array(z.string().trim().max(120)).max(30).default([]),
  skills: z
    .array(z.object({ name: z.string().trim().min(1).max(60), years: z.number().min(0).max(40).optional() }))
    .max(80)
    .default([]),
  experiences: z
    .array(
      z.object({
        role: z.string().max(120),
        sector: z.string().max(80),
        months: z.number().min(0).max(600),
        description: z.string().max(1500),
        skills: z.array(z.string().max(60)).max(30).default([]),
      }),
    )
    .max(30)
    .default([]),
  availableFrom: day.nullish(),
});
const missionInput = z.object({
  title: z.string().trim().min(3).max(140),
  headcount: z.number().int().min(1).max(30).default(1),
  context: z.string().trim().max(3000).default(''),
  responsibilities: z.array(z.string().max(400)).max(20).default([]),
  skills: z
    .array(z.object({ name: z.string().trim().min(1).max(60), required: z.boolean(), weight: z.number().min(0).max(5).optional() }))
    .max(40)
    .default([]),
  functionalSkills: z.array(z.string().max(100)).max(20).default([]),
  seniority: seniority.nullish(),
  minYears: z.number().int().min(0).max(40).nullish(),
  certifications: z.array(z.string().max(120)).max(12).default([]),
  languages: z
    .array(z.object({ name: z.string().max(40), level: z.string().max(40).optional() }))
    .max(6)
    .default([]),
  city: z.string().trim().max(80).nullish(),
  remotePolicy: z.string().trim().max(120).nullish(),
  startOn: day.nullish(),
  durationMonths: z.number().min(0.5).max(60).nullish(),
  rateCeiling: z.number().positive().max(5000).nullish(),
  constraints: z.array(z.string().max(300)).max(12).default([]),
});
const search = (x: any) =>
  normalize(
    [
      x.firstName,
      x.lastName,
      x.title,
      x.city,
      ...(x.skills ?? []).map((s: any) => s.name),
      ...(x.certifications ?? []),
      ...(x.experiences ?? []).map((e: any) => `${e.role} ${e.sector}`),
    ]
      .filter(Boolean)
      .join(' '),
  );
const mask = (c: Ctx<any, any>, x: any) => (c.can('staffing.tjm.voir') ? x : { ...x, dailyRate: null, proposedRate: null, rateHidden: true });
export const weightsOf = async (db: Db): Promise<Weights> =>
  (await db.one<any>(`select value from settings where key = 'matching'`))?.value ?? DEFAULT_WEIGHTS;
/** Un profil présenté dont la disponibilité change : celui qui porte l'affaire doit le savoir avant le client. */
async function warnAvailability(
  db: Db,
  k: { id: string; firstName: string; lastName: string },
  now: { availability: string; availableFrom: string | null },
  by: string | null,
): Promise<void> {
  const list = await db.q<any>(
    `select distinct a.id, a.reference, a.owner_id, m.start_on from candidacies x join missions m on m.id = x.mission_id join affairs a on a.id = x.affair_id where x.consultant_id = $1 and x.status in ('shortlist', 'en_validation', 'valide') and a.stage not in ('resultat', 'rex', 'cloture') and a.state = 'active'`,
    [k.id],
  );
  for (const a of list) {
    const late = now.availability === 'confirmee' && a.startOn && now.availableFrom && now.availableFrom > a.startOn;
    if (now.availability === 'confirmee' && !late) continue;
    await notify(
      db,
      [a.ownerId],
      {
        kind: 'staffing',
        title: `Disponibilité ${ofName(`${k.firstName} ${k.lastName}`)} à revoir sur ${a.reference}`,
        body: late
          ? `Disponible le ${formatDay(now.availableFrom)}, après le démarrage du ${formatDay(a.startOn)}`
          : 'La disponibilité n’est plus confirmée : à vérifier avant toute présentation au client',
        link: `/affaires/${a.id}/staffing`,
        affairId: a.id,
      },
      by ?? undefined,
    );
  }
}
const missionOf = async (c: Ctx, id: string) => {
  const m = await c.db.one<any>(`select * from missions where id = $1 and affair_id = $2`, [id, c.affair.id]);
  if (!m) throw notFound('Mission');
  return m;
};

/** Évalue tout le vivier pour une mission. Les décisions déjà prises sur un profil sont conservées. */
export async function runMatching(db: Db, missionId: string): Promise<number> {
  const m = await db.one<any>(`select * from missions where id = $1`, [missionId]),
    people = await db.q<any>(`select * from consultants where active`),
    weights = await weightsOf(db);
  const kept = new Map(
    (await db.q<any>(`select consultant_id, id, status from candidacies where mission_id = $1`, [missionId])).map((x) => [x.consultantId, x]),
  );
  for (const p of people) {
    const r = match(m, p, weights, today()),
      old = kept.get(p.id),
      row = {
        score: r.score,
        breakdown: { criteria: r.breakdown, matched: r.matched, missing: r.missing, relevant: r.relevant, rateGap: r.rateGap, warnings: r.warnings },
        strengths: r.strengths,
        gaps: r.gaps,
        weights,
        computedAt: new Date().toISOString(),
      };
    if (old) await db.update('candidacies', old.id, row);
    else
      await db.insert('candidacies', { id: newId('can'), missionId, affairId: m!.affairId, consultantId: p.id, proposedRate: p.dailyRate, ...row });
  }
  await db.update('missions', missionId, { matchedAt: new Date().toISOString() });
  return people.length;
}

/* ---------- Import d'un vivier ---------- */
const COLS: Record<string, RegExp> = {
  ref: /^(ref|id|matricule)/,
  experiences: /^experiences\b(?!.*annee)|^parcours|^missions realisees/,
  firstName: /prenom/,
  lastName: /^nom\b|nom de famille/,
  title: /intitule|titre|poste|fonction|profil/,
  seniority: /seniorite|niveau/,
  years: /annees|experience/,
  city: /ville|localisation|agence/,
  mobility: /mobilite/,
  dailyRate: /tjm|taux/,
  skills: /competence/,
  certifications: /certification/,
  languages: /langue/,
  availableFrom: /disponib/,
  sector: /secteur/,
};
/** « Développeur Java, banque, 24 mois, refonte du crédit » : une expérience par ligne ou par point-virgule. Seul ce qui est écrit est repris. */
function experiencesIn(
  cell: unknown,
  sector: unknown,
  title: string,
): { role: string; sector: string; months: number; description: string; skills: string[] }[] {
  const list = String(cell ?? '')
    .split(/[;\n]+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 3)
    .slice(0, 30)
    .map((line) => {
      const at = line.match(/(\d{1,3})\s*(mois|ans?)/i),
        parts = line
          .replace(at?.[0] ?? '\u0000', '')
          .split(/\s*[,|]\s*/)
          .map((x) => x.trim())
          .filter(Boolean);
      return {
        role: (parts[0] ?? title).slice(0, 120),
        sector: (parts[1] ?? '').slice(0, 80),
        months: at ? +at[1]! * (/^an/i.test(at[2]!) ? 12 : 1) : 0,
        description: (parts.slice(2).join(', ') || line).slice(0, 1500),
        skills: [],
      };
    });
  return list.length || !sector
    ? list
    : [
        {
          role: title,
          sector: String(sector).slice(0, 80),
          months: 0,
          description: 'Secteur indiqué dans le fichier importé, sans détail de mission.',
          skills: [],
        },
      ];
}
function rowsToConsultants(rows: CellValue[][]): { people: any[]; errors: string[] } {
  const h = rows.findIndex((r) => r.filter((x) => typeof x === 'string' && /nom|prenom|competence|tjm/.test(normalize(x))).length >= 2),
    errors: string[] = [],
    people: any[] = [];
  if (h < 0)
    throw invalid(
      'En-têtes introuvables. Colonnes attendues : Nom, Prénom, Intitulé, Années, Ville, TJM, Compétences, Certifications, Langues, Disponible le.',
    );
  const idx: Record<string, number> = {};
  rows[h]!.forEach((x, i) => {
    const n = normalize(String(x ?? ''));
    for (const [k, re] of Object.entries(COLS))
      if (idx[k] === undefined && re.test(n)) {
        idx[k] = i;
        break;
      }
  });
  const split = (v: unknown) =>
    String(v ?? '')
      .split(/[,;|/]/)
      .map((x) => x.trim())
      .filter(Boolean);
  for (const [i, r] of rows.slice(h + 1).entries()) {
    const g = (k: string) => (idx[k] === undefined ? null : (r[idx[k]!] ?? null)),
      line = h + i + 2;
    if (!r.some((x) => x !== null && x !== '')) continue;
    if (!g('lastName') || !g('firstName')) {
      errors.push(`Ligne ${line} : nom ou prénom absent`);
      continue;
    }
    const years = Math.round(
        Number(
          String(g('years') ?? 0)
            .replace(/[^\d.,]/g, '')
            .replace(',', '.'),
        ) || 0,
      ),
      level = normalize(String(g('seniority') ?? '')),
      rate = Number(
        String(g('dailyRate') ?? '')
          .replace(/[^\d.,]/g, '')
          .replace(',', '.'),
      ),
      from = String(g('availableFrom') ?? ''),
      date = /^\d{4}-\d\d-\d\d$/.test(from)
        ? from
        : (from
            .match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
            ?.slice(1)
            .reverse()
            .map((x) => x.padStart(2, '0'))
            .join('-') ?? null);
    people.push({
      externalRef: g('ref') ? String(g('ref')) : `${normalize(String(g('lastName')))}-${normalize(String(g('firstName')))}`,
      firstName: String(g('firstName')),
      lastName: String(g('lastName')),
      title: String(g('title') ?? 'Consultant'),
      years,
      seniority: /expert/.test(level)
        ? 'expert'
        : /senior/.test(level) || years >= 8
          ? 'senior'
          : /junior/.test(level) || years < 3
            ? 'junior'
            : 'confirme',
      city: g('city') ? String(g('city')) : null,
      mobility: split(g('mobility')),
      dailyRate: rate > 0 ? rate : null,
      skills: split(g('skills')).map((name) => ({ name })),
      certifications: split(g('certifications')),
      languages: split(g('languages')).map((x) => {
        const m = x.match(/^(.+?)\s*(?:\((.+)\)|:\s*(.+))?$/);
        return { name: m?.[1] ?? x, level: m?.[2] ?? m?.[3] ?? 'Non précisé' };
      }),
      availableFrom: date,
      experiences: experiencesIn(g('experiences'), g('sector'), String(g('title') ?? 'Consultant')),
    });
  }
  return { people, errors };
}
/** Une disponibilité importée est une déclaration. Seule une personne habilitée la confirme. */
/** Une disponibilité reçue d'ailleurs reste « supposée », même annoncée confirmée : seule une personne identifiée dans l'application la confirme. */
export async function upsertConsultants(db: Db, source: string, people: any[]): Promise<{ created: number; updated: number }> {
  let created = 0,
    updated = 0;
  for (const p of people) {
    const old = await db.one<any>(`select id, availability, available_from from consultants where source = $1 and external_ref = $2`, [
        source,
        p.externalRef,
      ]),
      row = {
        ...p,
        source,
        searchText: search(p),
        updatedAt: new Date().toISOString(),
        availability: p.availability === 'inconnue' || (!p.availability && !p.availableFrom) ? 'inconnue' : 'declaree',
        availabilityBy: null,
        availabilityAt: null,
        ...(p.availability === 'confirmee'
          ? { availabilityNote: `Annoncée confirmée par la source${p.availabilityNote ? ` : ${p.availabilityNote}` : ''}` }
          : {}),
      } as Record<string, unknown>;
    if (old) {
      if (old.availability === 'confirmee' && old.availableFrom === (p.availableFrom ?? null))
        for (const k of ['availability', 'availabilityBy', 'availabilityAt', 'availabilityNote']) delete row[k];
      await db.update('consultants', old.id, row);
      if (row.availability)
        await warnAvailability(
          db,
          { id: old.id, firstName: p.firstName, lastName: p.lastName },
          { availability: String(row.availability), availableFrom: p.availableFrom ?? null },
          null,
        );
      updated++;
    } else {
      await db.insert('consultants', { id: newId('csl'), ...row });
      created++;
    }
  }
  return { created, updated };
}

/** Profils reçus de la plateforme de compétences. Un tarif absent reste absent. */
export const importProfiles = (t: Db, list: ExternalProfile[]) =>
  upsertConsultants(
    t,
    'plateforme',
    list.map((p) => ({
      externalRef: p.id,
      firstName: p.prenom,
      lastName: p.nom,
      title: p.intitule,
      seniority: p.seniorite,
      years: p.annees_experience,
      city: p.ville ?? null,
      mobility: p.mobilite,
      remote: p.teletravail,
      dailyRate: p.tjm ?? null,
      languages: p.langues.map((l) => ({ name: l.nom, level: l.niveau })),
      certifications: p.certifications,
      skills: p.competences.map((s) => ({ name: s.nom, years: s.annees })),
      experiences: p.experiences.map((e) => ({ role: e.role, sector: e.secteur, months: e.mois, description: e.description, skills: e.competences })),
      availability: p.disponibilite.statut,
      availableFrom: p.disponibilite.a_partir_du ?? null,
      availabilityNote: p.disponibilite.source ?? null,
    })),
  );

export const staffingRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/consultants',
    tag: 'Staffing',
    summary: 'Consulter le vivier',
    access: { profil: 'staffing.voir' },
    query: z.object({ q: z.string().optional() }),
    handler: async (c) =>
      alphabetical(
        await c.db.q<any>(
          `select k.*, ${PERSON('u', 'confirmer')}, (select count(*)::int from candidacies x join affairs a on a.id = x.affair_id where x.consultant_id = k.id and x.status in ('shortlist', 'en_validation', 'valide') and a.stage not in ('rex', 'cloture')) as engaged from consultants k left join users u on u.id = k.availability_by where k.active and ($1::text is null or k.search_text like '%' || $1 || '%')`,
          [c.query.q ? normalize(c.query.q) : null],
        ),
        'lastName',
        'firstName',
      ).map(({ searchText: _s, ...x }) => mask(c, x)),
  }),
  route({
    method: 'POST',
    path: '/consultants',
    tag: 'Staffing',
    summary: 'Ajouter un consultant',
    access: { profil: 'staffing.disponibilite' },
    body: consultantInput,
    async handler(c) {
      const id = newId('csl');
      await c.db.insert('consultants', {
        ...c.body,
        id,
        source: 'saisie',
        availability: c.body.availableFrom ? 'declaree' : 'inconnue',
        searchText: search(c.body),
      });
      await journal(
        c.db,
        c.user,
        { action: 'creer', objectType: 'consultant', objectId: id, summary: `Consultant ajouté : ${c.body.firstName} ${c.body.lastName}` },
        c.requestId,
      );
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/consultants/:id',
    tag: 'Staffing',
    summary: 'Modifier un consultant',
    access: { profil: 'staffing.disponibilite' },
    body: consultantInput.partial(),
    async handler(c) {
      const k = await c.db.one<any>(`select * from consultants where id = $1`, [c.params.id]),
        b = patchOf(c);
      if (!k) throw notFound('Consultant');
      await c.db.update('consultants', k.id, {
        ...b,
        searchText: search({ ...k, ...b }),
        updatedAt: new Date().toISOString(),
        ...(b.availableFrom !== undefined && b.availableFrom !== k.availableFrom
          ? { availability: b.availableFrom ? 'declaree' : 'inconnue', availabilityBy: null, availabilityAt: null }
          : {}),
      });
      if (b.availableFrom !== undefined && b.availableFrom !== k.availableFrom)
        await warnAvailability(c.db, k, { availability: b.availableFrom ? 'declaree' : 'inconnue', availableFrom: b.availableFrom }, c.user.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'modifier',
          objectType: 'consultant',
          objectId: k.id,
          summary: `Consultant modifié : ${k.firstName} ${k.lastName}`,
          details: { champs: Object.keys(b) },
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/consultants/:id/disponibilite',
    tag: 'Staffing',
    summary: 'Confirmer ou infirmer une disponibilité',
    access: { profil: 'staffing.disponibilite' },
    body: z.object({
      availability: z.enum(['confirmee', 'declaree', 'inconnue']),
      availableFrom: day.nullable(),
      note: z.string().trim().min(5, 'indiquez auprès de qui la disponibilité a été vérifiée').max(400),
    }),
    async handler(c) {
      const k = await c.db.one<any>(`select * from consultants where id = $1`, [c.params.id]);
      if (!k) throw notFound('Consultant');
      if (c.body.availability === 'confirmee' && !c.body.availableFrom) throw invalid('Une disponibilité confirmée porte une date.');
      await c.db.update('consultants', k.id, {
        availability: c.body.availability,
        availableFrom: c.body.availableFrom,
        availabilityNote: c.body.note,
        availabilityBy: c.user.id,
        availabilityAt: new Date().toISOString(),
      });
      await warnAvailability(c.db, k, c.body, c.user.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'disponibilite',
          objectType: 'consultant',
          objectId: k.id,
          summary: `Disponibilité ${ofName(`${k.firstName} ${k.lastName}`)} : ${c.body.availability}`,
          details: c.body,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/consultants/import',
    tag: 'Staffing',
    summary: 'Importer un vivier depuis Excel ou CSV',
    access: { profil: 'staffing.disponibilite' },
    upload: { fichier: 'Vivier au format .xlsx ou .csv.' },
    async handler(c) {
      const f = (await c.request.formData()).get('fichier');
      if (!(f instanceof File)) throw invalid('Aucun fichier reçu.');
      const bytes = new Uint8Array(await f.arrayBuffer()),
        rows = /\.csv$/i.test(f.name)
          ? new TextDecoder()
              .decode(bytes)
              .split(/\r?\n/)
              .map((l) => l.split(l.includes(';') ? ';' : ',').map((x) => x.trim()))
          : ((
              await c.host.read.workbook(bytes).catch((e) => {
                throw invalid(`${f.name} : ${(e as Error).message}`);
              })
            )[0]?.rows ?? []),
        { people, errors } = rowsToConsultants(rows),
        r = await upsertConsultants(c.db, 'import', people);
      await journal(
        c.db,
        c.user,
        {
          action: 'importer',
          objectType: 'consultant',
          summary: `Vivier importé : ${r.created} créés, ${r.updated} mis à jour`,
          details: { fichier: f.name, erreurs: errors },
        },
        c.requestId,
      );
      return { ...r, errors };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/consultants/synchronisation',
    tag: 'Staffing',
    summary: 'Synchroniser avec la plateforme de dossiers de compétences',
    access: { profil: 'staffing.disponibilite' },
    async handler(c) {
      const list = await fetchProfiles(platformOf(c.host, await connectionFor(c.host, 'consultants', 'Le référentiel des dossiers de compétences')));
      return c.db.tx(async (t) => {
        const r = await importProfiles(t, list);
        await journal(
          t,
          c.user,
          { action: 'synchroniser', objectType: 'consultant', summary: `Plateforme synchronisée : ${list.length} profils` },
          c.requestId,
        );
        return r;
      });
    },
  }),
  route({
    method: 'GET',
    path: '/staffing/ponderation',
    tag: 'Staffing',
    summary: 'Lire la pondération du matching',
    access: { profil: 'staffing.voir' },
    handler: (c) => weightsOf(c.db),
  }),
  route({
    method: 'PUT',
    path: '/staffing/ponderation',
    tag: 'Staffing',
    summary: 'Régler la pondération du matching',
    access: { profil: 'admin.referentiels' },
    body: z.object(
      Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map((k) => [k, z.number().min(0).max(100)])) as Record<keyof Weights, z.ZodNumber>,
    ),
    async handler(c) {
      if (!Object.values(c.body).some((x) => x > 0)) throw invalid('Au moins un critère doit avoir un poids.');
      if ((c.body as Weights).tjm === 0) throw invalid('Le TJM est un critère de sélection : son poids ne peut pas être nul.');
      await c.db.q(
        `insert into settings (key, value, updated_by) values ('matching', $1, $2) on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
        [JSON.stringify(c.body), c.user.id],
      );
      await journal(
        c.db,
        c.user,
        { action: 'regler', objectType: 'matching', summary: 'Pondération du matching modifiée', details: c.body },
        c.requestId,
      );
    },
  }),
  route({
    method: 'GET',
    path: '/missions',
    tag: 'Staffing',
    summary: 'Missions ouvertes',
    access: { profil: 'staffing.voir' },
    handler: async (c) => {
      const { listAffairs } = await import('./affairs.ts');
      const all = await listAffairs(c, `a.service_type in ('regie', 'hybride') and a.closed_at is null`),
        rights = await rightsOn(
          c.db,
          c.user,
          all.map((x) => x.id),
        ),
        a = all.filter((x) => rights.get(x.id)!.can('staffing.voir')),
        by = new Map(a.map((x) => [x.id, x]));
      return (
        await c.db.q<any>(
          `select m.id, m.affair_id, m.title, m.headcount, m.start_on, m.rate_ceiling, m.city, m.matched_at, (select count(*)::int from candidacies x where x.mission_id = m.id and x.status in ('shortlist', 'en_validation', 'valide')) as kept, (select count(*)::int from candidacies x where x.mission_id = m.id) as evaluated from missions m where m.affair_id = any($1::text[]) order by m.start_on nulls last`,
          [[...by.keys()]],
        )
      ).map((m) => ({
        ...m,
        affair: {
          id: m.affairId,
          reference: by.get(m.affairId)!.reference,
          name: by.get(m.affairId)!.name,
          client: by.get(m.affairId)!.client.name,
          stage: by.get(m.affairId)!.stage,
        },
      }));
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/missions',
    tag: 'Staffing',
    summary: 'Lister les missions de l’affaire',
    access: { affaire: 'staffing.voir' },
    handler: (c) =>
      c.db.q(
        `select m.*, (select count(*)::int from candidacies x where x.mission_id = m.id and x.status in ('shortlist', 'en_validation', 'valide')) as kept from missions m where m.affair_id = $1 order by m.position, m.created_at`,
        [c.affair.id],
      ),
  }),
  route({
    external: true,
    method: 'POST',
    path: '/affaires/:affairId/missions/extraction',
    tag: 'Staffing',
    summary: 'Extraire les missions du dossier',
    access: { affaire: 'staffing.gerer' },
    body: z.object({ engine: z.enum(MODES).default('auto'), text: z.string().trim().max(20_000).optional() }),
    async handler(c) {
      const passages = c.body.text
        ? c.body.text
            .split(/\n+/)
            .filter((x) => x.trim())
            .map((text, i) => ({
              id: `t${i}`,
              versionId: 't',
              document: 'Texte saisi',
              page: null,
              section: null,
              kind: (/^(mission|profil|poste)\b/i.test(text) ? 'titre' : 'texte') as 'titre' | 'texte',
              text,
            }))
        : await sourcePassages(c.db, c.affair.id);
      if (!passages.length) throw invalid('Importez la demande du client ou collez son texte.');
      let list: MissionDraft[],
        origin = 'regles';
      if (c.body.engine !== 'regles' && (await c.host.ai.status(c.db)).ready) {
        const { data } = await c.host.ai.run(c.db, {
          purpose: 'matching',
          system: MISSION_SYSTEM,
          schema: missionSchema,
          affairId: c.affair.id,
          userId: c.user.id,
          maxTokens: 12_000,
          prompt: `<demande>\n${passages.map((p) => inert(p.text)).join('\n')}\n</demande>`,
        });
        list = data.missions.map((m) => ({
          title: m.titre,
          headcount: m.effectif,
          context: m.contexte,
          responsibilities: m.responsabilites,
          skills: m.competences.map((s) => ({ name: s.nom, required: s.obligatoire })),
          functionalSkills: m.competences_fonctionnelles,
          seniority: m.seniorite,
          minYears: m.annees_min,
          certifications: m.certifications,
          languages: m.langues.map((l) => ({ name: l.nom, level: l.niveau ?? undefined })),
          city: m.ville,
          remotePolicy: m.presence,
          startOn: /^\d{4}-\d\d-\d\d$/.test(m.debut ?? '') ? m.debut : null,
          durationMonths: m.duree_mois,
          rateCeiling: m.tjm_max,
          constraints: m.contraintes,
        }));
        origin = 'claude';
      } else if (c.body.engine === 'claude') throw invalid((await c.host.ai.status(c.db)).reason!);
      else list = extractMissions(passages);
      if (!list.length) throw invalid('Aucune mission reconnue dans ce texte. Saisissez-la à la main.');
      return c.db.tx(async (t) => {
        await t.q(
          `delete from missions m where affair_id = $1 and origin <> 'humain' and not exists (select 1 from candidacies x where x.mission_id = m.id and x.status <> 'evalue')`,
          [c.affair.id],
        );
        const have = (await t.q<any>(`select title from missions where affair_id = $1`, [c.affair.id])).map((x) => normalize(x.title)),
          fresh = list.filter((m) => !have.includes(normalize(m.title)));
        await t.insert(
          'missions',
          fresh.map((m, position) => ({ ...m, id: newId('mis'), affairId: c.affair.id, position, origin })),
        );
        await journal(
          t,
          c.user,
          {
            action: 'extraire',
            objectType: 'mission',
            affairId: c.affair.id,
            summary: `${plural(fresh.length, 'mission extraite', 'missions extraites')} du dossier`,
          },
          c.requestId,
        );
        return { created: fresh.length };
      });
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/missions',
    tag: 'Staffing',
    summary: 'Saisir une mission',
    access: { affaire: 'staffing.gerer' },
    body: missionInput,
    async handler(c) {
      const id = newId('mis');
      await c.db.insert('missions', { ...c.body, id, affairId: c.affair.id });
      await journal(
        c.db,
        c.user,
        { action: 'creer', objectType: 'mission', objectId: id, affairId: c.affair.id, summary: `Mission créée : ${c.body.title}` },
        c.requestId,
      );
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId/missions/:missionId',
    tag: 'Staffing',
    summary: 'Corriger une mission',
    access: { affaire: 'staffing.gerer' },
    body: missionInput.partial(),
    async handler(c) {
      const m = await missionOf(c, c.params.missionId!),
        b = patchOf(c);
      await c.db.update('missions', m.id, b);
      await journal(
        c.db,
        c.user,
        { action: 'modifier', objectType: 'mission', objectId: m.id, affairId: c.affair.id, summary: `Mission modifiée : ${m.title}`, details: b },
        c.requestId,
      );
      if (m.matchedAt) await runMatching(c.db, m.id);
    },
  }),
  route({
    method: 'DELETE',
    path: '/affaires/:affairId/missions/:missionId',
    tag: 'Staffing',
    summary: 'Supprimer une mission',
    access: { affaire: 'staffing.gerer' },
    async handler(c) {
      const m = await missionOf(c, c.params.missionId!);
      if (await c.db.one(`select 1 from candidacies where mission_id = $1 and status in ('en_validation', 'valide')`, [m.id]))
        throw conflict('Des profils de cette mission sont en validation.');
      await c.db.remove('missions', m.id);
      await journal(
        c.db,
        c.user,
        { action: 'supprimer', objectType: 'mission', objectId: m.id, affairId: c.affair.id, summary: `Mission supprimée : ${m.title}` },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/missions/:missionId/matching',
    tag: 'Staffing',
    summary: 'Évaluer le vivier pour une mission',
    access: { affaire: 'staffing.gerer' },
    async handler(c) {
      const m = await missionOf(c, c.params.missionId!),
        n = await runMatching(c.db, m.id);
      await journal(
        c.db,
        c.user,
        { action: 'evaluer', objectType: 'mission', objectId: m.id, affairId: c.affair.id, summary: `${n} profils évalués pour ${m.title}` },
        c.requestId,
      );
      return { evaluated: n };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/missions/:missionId/candidatures',
    tag: 'Staffing',
    summary: 'Comparer les profils évalués',
    access: { affaire: 'staffing.voir' },
    handler: async (c) => {
      await missionOf(c, c.params.missionId!);
      return (
        await c.db.q<any>(
          `select x.id, x.consultant_id, x.score, x.breakdown, x.strengths, x.gaps, x.status, x.note, x.proposed_rate, x.computed_at, k.first_name, k.last_name, k.title, k.seniority, k.years, k.city, k.daily_rate, k.availability, k.available_from, k.availability_note, k.availability_at, k.source, k.skills, k.experiences, k.certifications, k.languages from candidacies x join consultants k on k.id = x.consultant_id where x.mission_id = $1 order by array_position(array['valide','en_validation','shortlist','evalue','refuse'], x.status), x.score desc`,
          [c.params.missionId],
        )
      ).map((x) => {
        const m = mask(c, x);
        if (m.rateHidden)
          m.breakdown = {
            ...m.breakdown,
            rateGap: null,
            criteria: m.breakdown.criteria.map((k: any) => (k.criterion === 'tjm' ? { ...k, detail: 'TJM masqué par vos droits' } : k)),
          };
        return m;
      });
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId/candidatures/:candidacyId',
    tag: 'Staffing',
    summary: 'Retenir, écarter ou ajuster un profil',
    access: { affaire: 'staffing.gerer' },
    body: z
      .object({
        status: z.enum(['evalue', 'shortlist', 'refuse']),
        note: z.string().trim().max(600).nullable(),
        proposedRate: z.number().positive().max(5000).nullable(),
      })
      .partial(),
    async handler(c) {
      const x = await c.db.one<any>(
          `select x.*, k.first_name, k.last_name from candidacies x join consultants k on k.id = x.consultant_id where x.id = $1 and x.affair_id = $2`,
          [c.params.candidacyId, c.affair.id],
        ),
        b = patchOf(c);
      if (!x) throw notFound('Candidature');
      if (x.status === 'en_validation' && (b.status || b.proposedRate !== undefined))
        throw conflict('Ce profil est en cours de validation : attendez la décision pour le modifier.');
      // Un accord porte sur une personne et sur un tarif. Ni l'un ni l'autre ne change après coup ; le profil se retire, avec un motif.
      if (x.status === 'valide' && b.proposedRate !== undefined && b.proposedRate !== x.proposedRate)
        throw conflict('Le TJM d’un profil validé ne change plus. Retirez le profil, puis soumettez-le de nouveau avec son nouveau tarif.');
      if (x.status === 'valide' && b.status && (b.note ?? '').length < 5) throw invalid('Indiquez pourquoi ce profil validé est retiré.');
      if (b.status === 'refuse' && !(b.note ?? x.note)) throw invalid('Indiquez pourquoi ce profil est écarté.');
      await c.db.update('candidacies', x.id, b);
      if (x.status === 'valide' && b.status)
        await notify(
          c.db,
          [c.affair.ownerId],
          {
            kind: 'staffing',
            title: `Profil validé retiré sur ${c.affair.reference} : ${x.firstName} ${x.lastName}`,
            body: b.note,
            link: `/affaires/${c.affair.id}/staffing`,
            affairId: c.affair.id,
          },
          c.user.id,
        );
      await journal(
        c.db,
        c.user,
        {
          action: 'candidature',
          objectType: 'candidature',
          objectId: x.id,
          affairId: c.affair.id,
          summary: `${x.firstName} ${x.lastName}${b.status ? ` : ${CANDIDACY_STATUSES[b.status as keyof typeof CANDIDACY_STATUSES].toLowerCase()}` : ' : conditions modifiées'}`,
          details: b,
        },
        c.requestId,
      );
    },
  }),
];
