/** Imports : lecture du fichier, rapprochement des colonnes, contrôle ligne à ligne, puis écriture par les mêmes opérations que la saisie. */
import { z } from 'zod';
import { DUPLICATE_MODES, IMPORTS, IMPORT_KINDS, LINE_STATES, type DuplicateMode, type ImportKind, type LineReport } from '@shared/imports.ts';
import { num, plural } from '@shared/format.ts';
import { checkSignature, extension } from '@engine/documents/parse.ts';
import { convert, guessMapping, headerKey, isEmptyRow, locate } from '@engine/tabular.ts';
import { plainText } from '@engine/text.ts';
import { writeWorkbook, type CellValue } from '@engine/xlsx.ts';
import { hiddenSql } from '../../kernel/access.ts';
import { newId } from '../../kernel/crypto.ts';
import { keepFile } from '../../kernel/blobs.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../../kernel/errors.ts';
import { journal } from '../../kernel/journal.ts';
import { file, route, type Ctx, type Route } from '../../kernel/route.ts';
import { meter } from '../../kernel/tenancy.ts';
import { PERSON } from '../common.ts';
import { attachPdf } from '../offers.ts';
import { upsertConsultants } from '../staffing.ts';

type C = Ctx<any, any>;
type Record_ = Record<string, any>;
const MAX_ROWS = 5000,
  MAX_FILE = 20 * 1024 * 1024,
  XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
interface Line {
  line: number;
  record: Record_;
  errors: string[];
  notes: string[];
}
/** Tables de correspondance entre ce qu'on écrit dans un fichier et les identifiants de l'application. */
async function lookups(db: Db) {
  const by = (rows: any[], ...keys: string[]) =>
    new Map(rows.flatMap((r) => keys.filter((k) => r[k]).map((k) => [headerKey(r[k]), r.id as string] as const)));
  return {
    activities: by(await db.q(`select id, name, key from activities where active`), 'name', 'key'),
    divisions: by(await db.q(`select id, name, code from divisions where active`), 'name', 'code'),
    roles: by(await db.q(`select id, name, key from roles`), 'name', 'key'),
    users: new Map((await db.q<any>(`select id, lower(email) as email from users where active`)).map((u) => [u.email as string, u.id as string])),
    clients: by(await db.q(`select id, name from clients`), 'name'),
    skills: by(await db.q(`select id, name from skills`), 'name'),
  };
}
type Look = Awaited<ReturnType<typeof lookups>>;
interface Handler {
  /** Résout les noms en identifiants et signale ce qui ne se retrouve pas. */
  check?(l: Line, k: Look): void;
  /** Identité d'une ligne, pour repérer les doublons. */
  key(r: Record_): string;
  existing(db: Db, affairId: string | null): Promise<Map<string, string>>;
  label(r: Record_): string;
  create(c: C, r: Record_, x: Apply): Promise<void>;
  update?(c: C, id: string, r: Record_, mode: DuplicateMode, x: Apply): Promise<void>;
}
interface Apply {
  affairId: string | null;
  look: Look;
  attachments: Map<string, { name: string; key: string }>;
  source: string;
}
const same = (...x: unknown[]) => x.map((v) => headerKey(v)).join('|'),
  refer = (l: Line, field: string, map: Map<string, string>, to: string, what: string) => {
    const v = l.record[field];
    if (!v) return;
    const id = map.get(headerKey(v)) ?? map.get(String(v).toLowerCase());
    if (id) l.record[to] = id;
    else l.errors.push(`${what} « ${v} » introuvable`);
  };
const filled = (o: Record_) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));
/** Champs à écrire sur une fiche existante : tout ce que le fichier apporte, ou seulement ce qui manque ici. */
const patch = (before: Record_, next: Record_, mode: DuplicateMode): Record_ =>
  mode === 'remplacer'
    ? filled(next)
    : Object.fromEntries(
        Object.entries(filled(next)).filter(
          ([k]) => before[k] === null || before[k] === undefined || before[k] === '' || (Array.isArray(before[k]) && !before[k].length),
        ),
      );
const pairs = async (db: Db, sql: string, p: unknown[], key: (r: any) => string) =>
  new Map((await db.q<any>(sql, p)).map((r) => [key(r), r.id as string]));

const HANDLERS: Record<ImportKind, Handler> = {
  competences: {
    check: (l, k) => refer(l, 'activity', k.activities, 'activityId', 'Activité'),
    key: (r) => same(r.name),
    label: (r) => r.name,
    existing: (db) => pairs(db, `select id, name from skills`, [], (r) => same(r.name)),
    create: (c, r) =>
      c.call('POST', '/competences', {
        name: r.name,
        category: r.category ?? 'Autres',
        description: r.description ?? null,
        activityId: r.activityId ?? null,
      }),
    async update(c, id, r, mode) {
      const before = (await c.db.one<any>(`select * from skills where id = $1`, [id]))!,
        b = patch(
          { ...before, category: before.category === 'Autres' ? null : before.category },
          { category: r.category, description: r.description, activityId: r.activityId },
          mode,
        );
      if (Object.keys(b).length) await c.call('PATCH', `/competences/${id}`, b);
    },
  },
  evaluations: {
    check: (l, k) => {
      refer(l, 'email', k.users, 'userId', 'Compte');
      if (l.record.skill && !k.skills.has(headerKey(l.record.skill))) l.notes.push(`La compétence « ${l.record.skill} » sera créée`);
    },
    key: (r) => same(r.email, r.skill),
    label: (r) => `${r.email}, ${r.skill}`,
    existing: (db) =>
      pairs(
        db,
        `select us.user_id || '|' || us.skill_id as id, u.email, s.name from user_skills us join users u on u.id = us.user_id join skills s on s.id = us.skill_id`,
        [],
        (r) => same(r.email, r.name),
      ),
    async create(c, r, x) {
      let skill = x.look.skills.get(headerKey(r.skill));
      if (!skill) {
        skill = ((await c.call('POST', '/competences', { name: r.skill, category: 'Autres' })) as { id: string }).id;
        x.look.skills.set(headerKey(r.skill), skill);
      }
      await c.db.q(
        `insert into user_skills (user_id, skill_id, level, source) values ($1, $2, $3, 'import') on conflict (user_id, skill_id) do update set level = excluded.level, source = 'import', updated_at = now()`,
        [r.userId, skill, Number(r.level)],
      );
    },
    async update(c, id, r, mode) {
      if (mode === 'remplacer') {
        const [user, skill] = id.split('|');
        await c.db.q(`update user_skills set level = $3, source = 'import', updated_at = now() where user_id = $1 and skill_id = $2`, [
          user,
          skill,
          Number(r.level),
        ]);
      }
    },
  },
  collaborateurs: {
    check: (l, k) => {
      refer(l, 'role', k.roles, 'roleId', 'Rôle');
      refer(l, 'division', k.divisions, 'divisionId', 'Division');
      refer(l, 'activity', k.activities, 'activityId', 'Activité');
      if (l.record.licensed) l.notes.push('Une licence sera attribuée');
    },
    key: (r) => same(r.email),
    label: (r) => `${r.firstName} ${r.lastName}`,
    existing: (db) => pairs(db, `select id, email from users`, [], (r) => same(r.email)),
    create: (c, r) =>
      c.call('POST', '/admin/utilisateurs', {
        email: r.email,
        firstName: r.firstName,
        lastName: r.lastName,
        jobTitle: r.jobTitle,
        divisionId: r.divisionId ?? null,
        activityId: r.activityId ?? null,
        roleIds: [r.roleId],
        licensed: r.licensed ?? false,
        invite: true,
      }),
    async update(c, id, r, mode) {
      const b = patch(
        (await c.db.one<any>(`select * from users where id = $1`, [id]))!,
        { firstName: r.firstName, lastName: r.lastName, jobTitle: r.jobTitle, divisionId: r.divisionId, activityId: r.activityId },
        mode,
      );
      if (Object.keys(b).length) await c.call('PATCH', `/admin/utilisateurs/${id}`, b);
    },
  },
  consultants: {
    key: (r) => (r.ref ? same(r.ref) : same(r.lastName, r.firstName)),
    label: (r) => `${r.firstName} ${r.lastName}`,
    existing: async (db) =>
      new Map(
        (await db.q<any>(`select id, external_ref, first_name, last_name from consultants where active`)).flatMap(
          (r) => [[same(r.lastName, r.firstName), r.id], ...(r.externalRef ? [[same(r.externalRef), r.id]] : [])] as [string, string][],
        ),
      ),
    async create(c, r) {
      await upsertConsultants(c.db, 'import', [consultantOf(r)]);
    },
    async update(c, id, r, mode) {
      const before = (await c.db.one<any>(`select * from consultants where id = $1`, [id]))!,
        b = patch(before, consultantOf(r), mode);
      delete b.externalRef;
      delete b.availability;
      if (Object.keys(b).length) await c.call('PATCH', `/consultants/${id}`, { ...b, ...(b.skills ? { skills: b.skills } : {}) });
    },
  },
  offres: {
    check: (l, k) => {
      refer(l, 'activity', k.activities, 'activityId', 'Activité');
    },
    key: (r) => same(r.activity, r.name),
    label: (r) => r.name,
    existing: (db) =>
      pairs(
        db,
        `select distinct on (o.id) o.id, a.name as activity, v.name from offers o join activities a on a.id = o.activity_id join offer_versions v on v.offer_id = o.id where o.status <> 'archivee' order by o.id, v.number desc`,
        [],
        (r) => same(r.activity, r.name),
      ),
    async create(c, r, x) {
      const o = (await c.call('POST', '/offres', { activityId: r.activityId, content: offerOf(r) })) as { id: string },
        pdf = r.pdf ? x.attachments.get(headerKey(r.pdf)) : null;
      if (pdf) await joinPdf(c, o.id, pdf);
    },
    async update(c, id, r, mode, x) {
      const open = await c.db.one<any>(`select * from offer_versions where offer_id = $1 and status in ('brouillon', 'refusee')`, [id]);
      // Une version publiée ne se modifie pas : le fichier ouvre une nouvelle version, à relire et à publier.
      if (!open) await c.call('POST', `/offres/${id}/version`, { note: `Reprise du fichier ${x.source}` });
      const v = (await c.db.one<any>(`select * from offer_versions where offer_id = $1 and status in ('brouillon', 'refusee')`, [id]))!,
        b = patch(v, offerOf(r), mode);
      if (Object.keys(b).length) await c.call('PATCH', `/offres/${id}/brouillon`, b);
      const pdf = r.pdf ? x.attachments.get(headerKey(r.pdf)) : null;
      if (pdf && (mode === 'remplacer' || !v.pdfKey)) await joinPdf(c, id, pdf);
    },
  },
  clients: {
    key: (r) => same(r.name),
    label: (r) => r.name,
    existing: (db) => pairs(db, `select id, name from clients`, [], (r) => same(r.name)),
    async create(c, r) {
      const { id } = (await c.call(
        'POST',
        '/clients',
        filled({ name: r.name, sector: r.sector, sizeLabel: r.sizeLabel, city: r.city, website: site(r.website) }),
      )) as { id: string };
      if (r.contactName)
        await c.call(
          'POST',
          `/clients/${id}/contacts`,
          filled({ name: r.contactName, role: r.contactRole, email: r.contactEmail, phone: r.contactPhone }),
        );
    },
    async update(c, id, r, mode) {
      const b = patch(
        (await c.db.one<any>(`select * from clients where id = $1`, [id]))!,
        { sector: r.sector, sizeLabel: r.sizeLabel, city: r.city, website: site(r.website) },
        mode,
      );
      if (Object.keys(b).length) await c.call('PATCH', `/clients/${id}`, b);
      if (r.contactName && !(await c.db.one(`select 1 from client_contacts where client_id = $1 and lower(name) = lower($2)`, [id, r.contactName])))
        await c.call(
          'POST',
          `/clients/${id}/contacts`,
          filled({ name: r.contactName, role: r.contactRole, email: r.contactEmail, phone: r.contactPhone }),
        );
    },
  },
  historique: {
    check: (l) => {
      const r = l.record;
      if (r.receivedOn && r.submittedOn && r.receivedOn > r.submittedOn) l.errors.push('La remise précède la réception');
      if (r.submittedOn && r.decidedOn && r.submittedOn > r.decidedOn) l.errors.push('La décision précède la remise');
      if (!r.amount && !r.budget) l.notes.push('Sans montant, cette ligne pèse moins dans l’estimation des chances');
    },
    key: (r) => same(r.label, r.clientName, r.decidedOn),
    label: (r) => `${r.label}, ${r.clientName}`,
    existing: (db) => pairs(db, `select id, label, client_name, decided_on from past_deals`, [], (r) => same(r.label, r.clientName, r.decidedOn)),
    async create(c, r, x) {
      await c.db.insert('past_deals', {
        id: newId('pas'),
        label: r.label,
        clientName: r.clientName,
        clientId: x.look.clients.get(headerKey(r.clientName)) ?? null,
        sector: r.sector ?? null,
        serviceType: r.serviceType ?? null,
        consultationType: r.consultationType ?? null,
        amount: r.amount ?? null,
        budget: r.budget ?? null,
        receivedOn: r.receivedOn ?? null,
        submittedOn: r.submittedOn ?? null,
        decidedOn: r.decidedOn ?? null,
        outcome: r.outcome,
        note: r.note ?? null,
        source: 'import',
      });
    },
    async update(c, id, r, mode) {
      const before = (await c.db.one<any>(`select * from past_deals where id = $1`, [id]))!,
        b = patch(
          before,
          {
            sector: r.sector,
            serviceType: r.serviceType,
            consultationType: r.consultationType,
            amount: r.amount,
            budget: r.budget,
            receivedOn: r.receivedOn,
            submittedOn: r.submittedOn,
            outcome: mode === 'remplacer' ? r.outcome : null,
            note: r.note,
          },
          mode,
        );
      if (Object.keys(b).length) await c.db.update('past_deals', id, b);
    },
  },
  connaissances: {
    check: (l) => {
      if (l.record.title && l.record.title.length < 5) l.errors.push('Titre : cinq caractères au moins');
      if (l.record.body && l.record.body.length > 4000) l.errors.push(`Contenu : 4 000 caractères au plus, ${num(l.record.body.length)} lus`);
    },
    key: (r) => same(r.title),
    label: (r) => r.title,
    existing: (db) => pairs(db, `select id, title from knowledge where status <> 'archive'`, [], (r) => same(r.title)),
    create: (c, r, x) =>
      c.call('POST', '/connaissance', {
        kind: r.kind ?? 'bonne_pratique',
        title: r.title.slice(0, 140),
        body: r.body,
        tags: (r.tags ?? []).slice(0, 12).map((t: string) => t.slice(0, 40)),
        sourceLabel: `Import, ${x.source}`.slice(0, 160),
      }),
    async update(c, id, r, mode) {
      if (mode === 'remplacer') await c.call('PATCH', `/connaissance/${id}`, filled({ body: r.body, tags: r.tags }));
    },
  },
  plan: {
    check: (l, k) => {
      refer(l, 'email', k.users, 'assigneeId', 'Compte');
      refer(l, 'activity', k.activities, 'activityId', 'Activité');
      if (l.record.startOn && l.record.dueOn && l.record.startOn > l.record.dueOn) l.errors.push('L’échéance précède le début');
    },
    key: (r) => same(r.title),
    label: (r) => r.title,
    existing: (db, affair) => pairs(db, `select id, title from tasks where affair_id = $1 and status <> 'annulee'`, [affair], (r) => same(r.title)),
    create: (c, r, x) =>
      c.call(
        'POST',
        `/affaires/${x.affairId}/taches`,
        filled({
          title: r.title,
          description: r.description,
          rationale: `Reprise du plan « ${x.source} »`,
          activityId: r.activityId,
          assigneeId: r.assigneeId,
          priority: r.priority ?? 'P3',
          startOn: r.startOn,
          dueOn: r.dueOn,
          effortDays: r.effortDays,
          deliverables: r.deliverable ? [{ title: r.deliverable }] : undefined,
        }),
      ),
    async update(c, id, r, mode, x) {
      const b = patch(
        (await c.db.one<any>(`select * from tasks where id = $1`, [id]))!,
        {
          description: r.description,
          activityId: r.activityId,
          assigneeId: r.assigneeId,
          priority: r.priority,
          startOn: r.startOn,
          dueOn: r.dueOn,
          effortDays: r.effortDays,
        },
        mode,
      );
      if (Object.keys(b).length) await c.call('PATCH', `/affaires/${x.affairId}/taches/${id}`, b);
    },
  },
};
const site = (v: string | null) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : undefined);
const consultantOf = (r: Record_) => ({
  externalRef: r.ref ? String(r.ref) : `${headerKey(r.lastName)}-${headerKey(r.firstName)}`,
  firstName: r.firstName,
  lastName: r.lastName,
  title: r.title,
  years: Math.round(r.years ?? 0),
  seniority: r.seniority ?? ((r.years ?? 0) >= 12 ? 'expert' : (r.years ?? 0) >= 7 ? 'senior' : (r.years ?? 0) >= 3 ? 'confirme' : 'junior'),
  city: r.city ?? null,
  dailyRate: r.dailyRate ?? null,
  skills: (r.skills ?? []).map((name: string) => ({ name })),
  certifications: r.certifications ?? [],
  languages: (r.languages ?? []).map((l: string) => {
    const [name, ...level] = l.split(/\s+/);
    return { name, level: level.join(' ') || 'non précisé' };
  }),
  availableFrom: r.availableFrom ?? null,
  availability: r.availableFrom ? 'declaree' : 'inconnue',
});
const offerOf = (r: Record_) =>
  filled({
    name: r.name,
    positioning: r.positioning,
    pitch: r.pitch,
    problems: r.problems,
    needs: r.needs,
    skills: r.skills,
    expertises: r.expertises,
    deliverables: r.deliverables,
    strengths: r.strengths,
    serviceTypes: r.serviceTypes,
    sectors: r.sectors,
  });
async function joinPdf(c: C, offerId: string, a: { name: string; key: string }): Promise<void> {
  const v = await c.db.one<any>(`select id from offer_versions where offer_id = $1 and status in ('brouillon', 'refusee')`, [offerId]);
  if (v) await attachPdf(c.host, c.db, v.id, new File([(await c.host.blobs.get(c.db, a.key)) as BlobPart], a.name, { type: 'application/pdf' }));
}

/* ---------- Contrôle ---------- */
interface Stored {
  id: string;
  kind: ImportKind;
  affairId: string | null;
  fileName: string;
  sheet: string | null;
  headers: string[];
  mapping: Record<string, number>;
  rows: CellValue[][];
  firstLine: number;
  attachments: { name: string; key: string }[];
  status: string;
  duplicates: DuplicateMode;
  counts: any;
  rejected: { line: number; message: string }[];
}
export interface Review {
  lines: LineReport[];
  counts: Record<string, number>;
  missing: string[];
  ready: number;
}
async function review(db: Db, s: Stored): Promise<{ review: Review; good: { line: Line; id: string | null }[]; look: Look }> {
  const def = IMPORTS[s.kind],
    h = HANDLERS[s.kind],
    look = await lookups(db),
    known = await h.existing(db, s.affairId),
    seen = new Map<string, number>(),
    files = new Set(s.attachments.map((a) => headerKey(a.name))),
    lines: LineReport[] = [],
    good: { line: Line; id: string | null }[] = [];
  const missing = def.columns.filter((c) => c.required && s.mapping[c.key] === undefined).map((c) => c.label);
  for (const [i, row] of s.rows.entries()) {
    if (isEmptyRow(row)) continue;
    const l: Line = { line: s.firstLine + i, record: {}, errors: [], notes: [] };
    for (const c of def.columns) {
      const at = s.mapping[c.key];
      if (at === undefined) continue;
      const r = convert(row[at] ?? null, c);
      l.record[c.key] = r.value;
      if (r.error) l.errors.push(r.error);
    }
    if (!l.errors.length && !missing.length) h.check?.(l, look);
    if (s.kind === 'offres' && l.record.pdf && !files.has(headerKey(l.record.pdf)))
      l.notes.push(`PDF « ${l.record.pdf} » absent des pièces : l’offre restera en brouillon`);
    else if (s.kind === 'offres' && !l.record.pdf) l.notes.push('Sans PDF, l’offre reste en brouillon');
    const label = l.errors.length || missing.length ? String(row.find((x) => x) ?? '').slice(0, 80) : h.label(l.record).slice(0, 120),
      key = missing.length ? '' : h.key(l.record),
      twin = key ? seen.get(key) : undefined,
      id = key ? (known.get(key) ?? null) : null;
    if (missing.length || l.errors.length)
      lines.push({ line: l.line, state: 'erreur', label, messages: missing.length ? [`Colonne à désigner : ${missing.join(', ')}`] : l.errors });
    else if (twin !== undefined) lines.push({ line: l.line, state: 'doublon', label, messages: [`Même identité que la ligne ${twin}`] });
    else {
      seen.set(key, l.line);
      good.push({ line: l, id });
      lines.push({ line: l.line, state: id ? 'existante' : 'nouvelle', label, messages: l.notes });
    }
  }
  const counts = Object.fromEntries(Object.keys(LINE_STATES).map((k) => [k, lines.filter((l) => l.state === k).length]));
  return { review: { lines, counts, missing, ready: good.length }, good, look };
}
const stored = async (c: C, id: string): Promise<Stored> => {
  const r = await c.db.one<any>(`select * from imports where id = $1`, [id]);
  if (!r) throw notFound('Import');
  await allowed(c, r.kind, r.affairId);
  return r;
};
/** L'import demande le droit de la donnée qu'il écrit, et l'accès à l'affaire quand il en vise une. */
async function allowed(c: C, kind: ImportKind, affairId: string | null): Promise<void> {
  const def = IMPORTS[kind];
  if (def.feature && !c.host.tenant.features.has(def.feature))
    throw new AppError(403, 'fonction', 'Cette fonction n’est pas ouverte pour votre entreprise.');
  if (def.affair) {
    if (!affairId) throw invalid('Choisissez l’affaire à compléter.');
    await c.call('GET', `/affaires/${affairId}`);
  } else c.need(def.permission, `L’import « ${def.label} » demande une permission que vous n’avez pas.`);
}
const show = (s: Stored, r: Review) => {
  const { rows, attachments, ...x } = s as Stored & Record<string, unknown>;
  delete (x as any).blobKey;
  return {
    ...x,
    sample: rows.filter((q) => !isEmptyRow(q)).slice(0, 4),
    total: rows.filter((q) => !isEmptyRow(q)).length,
    attachments: attachments.map((a) => a.name),
    review: {
      ...r,
      lines: [
        ...r.lines.filter((l) => l.state === 'erreur' || l.state === 'doublon'),
        ...r.lines.filter((l) => l.state !== 'erreur' && l.state !== 'doublon'),
      ].slice(0, 400),
    },
  };
};
const tag = 'Import et export',
  kinds = z.enum(IMPORT_KINDS as [ImportKind, ...ImportKind[]]);

export const importRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/imports',
    tag,
    summary: 'Imports récents',
    access: 'connecte',
    handler(c) {
      const p: unknown[] = [c.user.id, c.user.permissions.has('admin.donnees')];
      return c.db.q(
        `select i.id, i.kind, i.file_name, i.status, i.counts, i.created_at, i.applied_at, i.affair_id, a.reference, jsonb_array_length(i.rejected) as rejected, ${PERSON('u', 'author')} from imports i left join users u on u.id = i.created_by left join affairs a on a.id = i.affair_id where i.status <> 'annule' and (i.created_by = $1 or $2) and not ${hiddenSql(c.user, p)} order by i.created_at desc limit 60`,
        p,
      );
    },
  }),
  route({
    method: 'GET',
    path: '/imports/modeles/:nature',
    tag,
    summary: 'Modèle de fichier à remplir',
    access: 'connecte',
    async handler(c) {
      const kind = kinds.safeParse(c.params.nature);
      if (!kind.success) throw notFound('Modèle');
      const def = IMPORTS[kind.data],
        head = { bold: true, fill: '0D2A4A', color: 'FFFFFF' };
      const values = (x: (typeof def.columns)[number]) =>
        x.type === 'choix'
          ? Object.values(x.options!)
              .map((o) => o.label)
              .join(', ')
          : (
              {
                texte: 'Texte',
                long: 'Texte long',
                nombre: 'Nombre',
                date: 'JJ/MM/AAAA',
                courriel: 'Adresse de courriel',
                liste: 'Valeurs séparées par un point-virgule',
                ouinon: 'oui ou non',
              } as Record<string, string>
            )[x.type]!;
      return file(
        await writeWorkbook(
          [
            {
              name: def.label.slice(0, 28),
              widths: def.columns.map((x) => Math.max(14, Math.min(44, x.example.length + 4, 44))),
              freeze: 1,
              rows: [
                def.columns.map((x) => ({ v: x.label, s: head })),
                def.columns.map((x) => (x.type === 'nombre' ? Number(x.example) : x.example)),
              ],
            },
            {
              name: 'Mode d’emploi',
              widths: [28, 14, 46, 60],
              freeze: 1,
              rows: [
                ['Colonne', 'Obligatoire', 'Valeurs acceptées', 'Précision'].map((v) => ({ v, s: head })),
                ...def.columns.map((x) => [x.label, x.required ? 'oui' : 'non', values(x), x.help ?? '']),
              ],
            },
          ],
          { title: `Modèle, ${def.label}`, author: c.host.tenant.name },
        ),
        `Modele ${def.label}.xlsx`,
        XLSX,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/imports',
    tag,
    summary: 'Lire un fichier et préparer son import, sans rien écrire',
    access: 'connecte',
    upload: {
      nature: `Nature des données : ${IMPORT_KINDS.join(', ')}.`,
      fichier: 'Tableau au format XLSX, CSV, DOCX ou PPTX, 20 Mo au plus.',
      affaire: 'Affaire visée, pour un plan de travail.',
      pieces: 'Fichiers qui accompagnent le tableau, par exemple les PDF des offres.',
    },
    async handler(c) {
      const form = await c.request.formData().catch(() => {
          throw invalid('Envoi illisible : un formulaire multipart est attendu.');
        }),
        parsed = kinds.safeParse(form.get('nature')),
        f = form.get('fichier'),
        affairId = String(form.get('affaire') ?? '') || null;
      if (!parsed.success) throw invalid('Nature de données inconnue.');
      if (!(f instanceof File) || !f.size) throw invalid('Aucun fichier reçu.');
      if (f.size > MAX_FILE) throw invalid('Le fichier dépasse 20 Mo.');
      const kind = parsed.data,
        def = IMPORTS[kind];
      await allowed(c, kind, affairId);
      const bytes = new Uint8Array(await f.arrayBuffer());
      let tables;
      try {
        checkSignature(f.name, bytes);
        tables = await c.host.read.tables(f.name, bytes);
      } catch (e) {
        throw invalid(`${f.name} : ${(e as Error).message}`);
      }
      const hit = locate(tables, def);
      if (!hit)
        throw invalid(
          tables.length
            ? `Aucune colonne attendue dans ce fichier. Colonnes possibles : ${def.columns.map((x) => x.label).join(', ')}.`
            : 'Ce fichier ne contient aucun tableau.',
        );
      const headers = hit.table.rows[hit.at]!.map((x) => String(x ?? '').trim()),
        rows = hit.table.rows.slice(hit.at + 1);
      if (rows.filter((r) => !isEmptyRow(r)).length > MAX_ROWS) throw invalid(`Le fichier compte plus de ${num(MAX_ROWS)} lignes. Découpez-le.`);
      if (!rows.some((r) => !isEmptyRow(r))) throw invalid('Le tableau n’a pas de ligne sous ses en-têtes.');
      const attachments: { name: string; key: string }[] = [];
      if (kind === 'offres')
        for (const p of form.getAll('pieces'))
          if (p instanceof File && p.size) {
            const b = new Uint8Array(await p.arrayBuffer());
            if (extension(p.name) !== 'pdf') throw invalid(`${p.name} : seuls des PDF accompagnent le catalogue d’offres.`);
            try {
              checkSignature(p.name, b);
            } catch (e) {
              throw invalid(`${p.name} : ${(e as Error).message}`);
            }
            attachments.push({ name: p.name, key: await keepFile(c.host, c.db, b) });
          }
      const row = {
        id: newId('imp'),
        kind,
        affairId,
        fileName: f.name,
        blobKey: await keepFile(c.host, c.db, bytes),
        sheet: hit.table.name,
        headers,
        mapping: guessMapping(headers, def.columns),
        rows,
        firstLine: hit.at + 2,
        attachments,
        createdBy: c.user.id,
      };
      await c.db.insert('imports', row);
      const s = await stored(c, row.id);
      return show(s, (await review(c.db, s)).review);
    },
  }),
  route({
    method: 'GET',
    path: '/imports/:id',
    tag,
    summary: 'Relire un import et son contrôle',
    access: 'connecte',
    async handler(c) {
      const s = await stored(c, c.params.id!);
      return show(
        s,
        s.status === 'a_verifier'
          ? (await review(c.db, s)).review
          : {
              lines: s.rejected.map((r) => ({ line: r.line, state: 'erreur', label: '', messages: [r.message] })),
              counts: s.counts,
              missing: [],
              ready: 0,
            },
      );
    },
  }),
  route({
    method: 'PUT',
    path: '/imports/:id/correspondance',
    tag,
    summary: 'Désigner les colonnes du fichier',
    access: 'connecte',
    body: z.object({ mapping: z.record(z.string(), z.number().int().min(0).max(400).nullable()) }),
    async handler(c) {
      const s = await stored(c, c.params.id!);
      if (s.status !== 'a_verifier') throw conflict('Cet import est terminé.');
      const known = new Set(IMPORTS[s.kind].columns.map((x) => x.key)),
        mapping = Object.fromEntries(Object.entries(c.body.mapping).filter(([k, v]) => known.has(k) && v !== null && v < s.headers.length)) as Record<
          string,
          number
        >;
      if (new Set(Object.values(mapping)).size !== Object.keys(mapping).length)
        throw invalid('Une colonne du fichier ne peut alimenter qu’un seul champ.');
      await c.db.update('imports', s.id, { mapping });
      return show({ ...s, mapping }, (await review(c.db, { ...s, mapping })).review);
    },
  }),
  route({
    method: 'POST',
    path: '/imports/:id/application',
    tag,
    summary: 'Écrire les lignes valides',
    access: 'connecte',
    body: z.object({ duplicates: z.enum(Object.keys(DUPLICATE_MODES) as [DuplicateMode, ...DuplicateMode[]]).default('ignorer') }),
    async handler(c) {
      const s = await stored(c, c.params.id!),
        mode = c.body.duplicates,
        h = HANDLERS[s.kind],
        def = IMPORTS[s.kind];
      if (s.status !== 'a_verifier') throw conflict('Cet import est déjà terminé.');
      const { review: r, good, look } = await review(c.db, s),
        counts = { created: 0, updated: 0, ignored: r.counts.doublon ?? 0, failed: r.counts.erreur ?? 0 },
        rejected: { line: number; message: string }[] = r.lines
          .filter((l) => l.state === 'erreur' || l.state === 'doublon')
          .map((l) => ({ line: l.line, message: l.messages.join(' ; ') }));
      if (!good.length) throw invalid('Aucune ligne valide à importer.');
      const x: Apply = { affairId: s.affairId, look, attachments: new Map(s.attachments.map((a) => [headerKey(a.name), a])), source: s.fileName };
      for (const { line, id } of good) {
        if (id && mode === 'ignorer') {
          counts.ignored++;
          continue;
        }
        // Une ligne refusée n'emporte pas les autres : elle est annulée seule, avec son motif.
        try {
          await c.db.savepoint(async () => {
            if (id) await h.update?.(c, id, line.record, mode, x);
            else await h.create(c, line.record, x);
          });
          if (id) counts.updated++;
          else counts.created++;
        } catch (e) {
          if (!(e instanceof AppError) || (e.status === 403 && !counts.created && !counts.updated)) throw e;
          counts.failed++;
          rejected.push({ line: line.line, message: e.message });
        }
      }
      await c.db.update('imports', s.id, {
        status: 'importe',
        duplicates: mode,
        counts,
        rejected: rejected.sort((a, b) => a.line - b.line),
        appliedAt: new Date().toISOString(),
      });
      await journal(
        c.db,
        c.user,
        {
          action: 'importer',
          objectType: 'donnees',
          objectId: s.id,
          affairId: s.affairId,
          summary: `${def.label} : ${[counts.created && plural(counts.created, 'créée', 'créées'), counts.updated && plural(counts.updated, 'mise à jour', 'mises à jour'), counts.ignored && plural(counts.ignored, 'ignorée', 'ignorées'), counts.failed && plural(counts.failed, 'refusée', 'refusées')].filter(Boolean).join(', ')} depuis ${s.fileName}`,
          details: { ...counts, doublons: mode },
        },
        c.requestId,
      );
      await meter(c.db, 'imports');
      return { ...counts, rejected };
    },
  }),
  route({
    method: 'GET',
    path: '/imports/:id/rejets',
    tag,
    summary: 'Lignes refusées, à corriger et à renvoyer',
    access: 'connecte',
    async handler(c) {
      const s = await stored(c, c.params.id!),
        bad =
          s.status === 'importe'
            ? s.rejected
            : (await review(c.db, s)).review.lines
                .filter((l) => l.state === 'erreur' || l.state === 'doublon')
                .map((l) => ({ line: l.line, message: l.messages.join(' ; ') }));
      if (!bad.length) throw notFound('Ligne refusée');
      const head = { bold: true, fill: '0D2A4A', color: 'FFFFFF' };
      return file(
        await writeWorkbook(
          [
            {
              name: 'À corriger',
              widths: [8, 60, ...s.headers.map(() => 22)],
              freeze: 1,
              rows: [
                ['Ligne', 'Motif', ...s.headers].map((v) => ({ v, s: head })),
                ...bad.map((b) => [b.line, b.message, ...s.headers.map((_, i) => s.rows[b.line - s.firstLine]?.[i] ?? null)]),
              ],
            },
          ],
          { title: 'Lignes à corriger', author: c.host.tenant.name },
        ),
        `A corriger ${s.fileName.replace(/\.[^.]+$/, '')}.xlsx`,
        XLSX,
      );
    },
  }),
  route({
    method: 'DELETE',
    path: '/imports/:id',
    tag,
    summary: 'Abandonner un import non appliqué',
    access: 'connecte',
    async handler(c) {
      const s = await stored(c, c.params.id!);
      if (s.status !== 'a_verifier') throw conflict('Cet import est terminé : il reste dans l’historique.');
      await c.db.update('imports', s.id, { status: 'annule', rows: [] });
    },
  }),

  /* ---------- Documents métier ---------- */
  route({
    method: 'POST',
    path: '/connaissance/documents',
    tag,
    summary: 'Reprendre une réponse passée ou un document métier, partie par partie',
    access: { profil: 'connaissance.gerer' },
    upload: { fichiers: 'Documents PDF, DOCX, PPTX, TXT ou MD, 40 Mo au plus chacun.' },
    async handler(c) {
      const files = (await c.request.formData()).getAll('fichiers').filter((f): f is File => f instanceof File && f.size > 0),
        out: { name: string; created: number; message: string | null }[] = [];
      if (!files.length) throw invalid('Aucun fichier reçu.');
      for (const f of files.slice(0, 10)) {
        try {
          const bytes = new Uint8Array(await f.arrayBuffer());
          checkSignature(f.name, bytes);
          const doc = await c.host.read.document(f.name, bytes),
            parts = new Map<string, string[]>();
          let at = '';
          for (const p of doc.passages) {
            if (p.kind === 'titre') {
              at = p.text;
              continue;
            }
            const k = p.section ?? at;
            parts.set(k, [...(parts.get(k) ?? []), p.text]);
          }
          const known = new Set((await c.db.q<any>(`select lower(title) as t from knowledge where status <> 'archive'`)).map((k) => k.t as string)),
            keep = [...parts]
              .map(([title, text]) => ({
                title: plainText(title || f.name.replace(/\.[^.]+$/, ''))
                  .replace(/^\d+(?:\.\d+)*[.)]?\s+/, '')
                  .slice(0, 140),
                body: plainText(text.join('\n')).slice(0, 4000),
              }))
              .filter((p) => p.body.length >= 160 && p.title.length >= 5 && !known.has(p.title.toLowerCase()))
              .slice(0, 60);
          // Chaque partie arrive en proposition : une personne choisit ce qui mérite d'être réutilisé.
          for (const p of keep)
            await c.db.insert('knowledge', {
              id: newId('cns'),
              kind: 'reference',
              title: p.title,
              body: p.body,
              tags: ['document'],
              context: { document: f.name },
              sourceLabel: `Document, ${f.name}`.slice(0, 160),
              status: 'propose',
              searchText: headerKey(`${p.title} ${p.body}`),
              createdBy: c.user.id,
            });
          out.push({ name: f.name, created: keep.length, message: keep.length ? null : 'Aucune partie assez développée, ou déjà présente' });
        } catch (e) {
          out.push({ name: f.name, created: 0, message: (e as Error).message });
        }
      }
      const n = out.reduce((a, x) => a + x.created, 0);
      if (n)
        await journal(
          c.db,
          c.user,
          {
            action: 'importer',
            objectType: 'connaissance',
            summary: `${plural(n, 'partie reprise', 'parties reprises')} de ${plural(files.length, 'document')}, à relire`,
          },
          c.requestId,
        );
      return out;
    },
  }),
];
