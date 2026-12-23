import { z } from 'zod';
import { CATEGORIES, NATURES, OBLIGATIONS, PRIORITIES, REVIEW_STATUSES, type Category } from '@shared/domain.ts';
import { formatDay, today } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import { ANALYSIS_SYSTEM, analysisSchema, inert, attr } from '@engine/ai/prompts.ts';
import { analyzeByRules, headline, slaValues, topicsOf, volumesIn } from '@engine/analysis/rules.ts';
import type { AnalysisResult, DraftFinding, FindingValue, SourcePassage } from '@engine/analysis/types.ts';
import { writeDocx, type Block } from '@engine/documents/docx-writer.ts';
import { containment, jaccard, normalize, quoteFound, stems } from '@engine/text.ts';
import { writeWorkbook, type Cell } from '@engine/xlsx.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, invalid, notFound } from '../kernel/errors.ts';
import { enqueue, FatalJobError, type JobHandler } from '../kernel/jobs.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { notify } from '../kernel/notify.ts';
import { file, patchOf, route, type Host, type Route } from '../kernel/route.ts';
import { affairName } from './affairs.ts';
import { fieldNames, firm, PERSON } from './common.ts';
import { sourcePassages } from './documents.ts';
import { suggestKnowledge } from './knowledge.ts';

const cats = Object.keys(CATEGORIES) as [Category, ...Category[]];
export const MODES = ['auto', 'claude', 'regles'] as const;

/** Valeur exploitable d'un énoncé : engagement, volume ou date. Le calcul reste déterministe, même quand Claude a rédigé le constat. */
function valueOf(category: string, statement: string): FindingValue | null {
  if (category === 'volumetrie') { const v = volumesIn(statement)[0]; return v ? { kind: 'volume', ...v } : null; }
  return category === 'sla' || category === 'architecture' ? (slaValues(normalize(statement))[0] ?? null) : null;
}

async function analyzeWithClaude(host: Host, affairId: string, userId: string | null, passages: SourcePassage[], ctx: Awaited<ReturnType<typeof affairName>>, rules: AnalysisResult): Promise<{ result: AnalysisResult; model: string; stats: Record<string, number> }> {
  const context = `<dossier client="${attr(ctx.clientName)}" affaire="${attr(ctx.name)}">\n${passages.map((p, i) => `[p${i}] (${attr(p.document)}${p.page ? `, page ${p.page}` : ''}${p.section ? `, ${inert(p.section)}` : ''}) ${inert(p.text)}`).join('\n')}\n</dossier>`;
  const { data, model } = await host.ai.run(host.db, { purpose: 'analyse', system: ANALYSIS_SYSTEM, context, prompt: `Analyse ce dossier. Type d'offre présumé : ${ctx.serviceType}. Type de consultation : ${ctx.consultationType}. Client : ${ctx.clientName}. Date du jour : ${today()}.`, schema: analysisSchema, effort: 'high', maxTokens: 64_000, affairId, userId });
  let refused = 0;
  const findings = data.constats.map((c): DraftFinding => {
    const p = passages[Number(c.passage?.replace(/\D/g, '') || NaN)] ?? null, found = !!c.extrait && !!p && quoteFound(c.extrait, p.text), elsewhere = c.extrait && !found ? passages.find((x) => quoteFound(c.extrait!, x.text)) : null, source = found ? p : elsewhere;
    // Un « fait » dont l'extrait est introuvable n'en est pas un : il devient un point à confirmer.
    const nature = c.nature === 'fait' && !source ? (refused++, 'a_confirmer') : c.nature;
    // Ce que Claude déduit, suppose ou conseille n'engage pas le client : seul un fait sourcé garde son caractère obligatoire.
    return { category: c.categorie, nature, obligation: nature === 'fait' ? c.obligation : 'information', title: c.titre, statement: c.enonce, priority: c.priorite, weight: c.poids, topics: topicsOf(normalize(`${c.titre} ${c.enonce}`)), value: valueOf(c.categorie, source ? c.extrait! : c.enonce), confidence: source ? c.confiance : 'basse', passageId: source?.id ?? null, excerpt: source ? c.extrait : null, question: c.question ?? undefined };
  });
  // Contrôle de complétude : une obligation relevée par les règles et absente de la réponse est ajoutée, signalée comme telle.
  const seen = new Set(findings.map((f) => f.passageId).filter(Boolean)), st = findings.map((f) => new Set(stems(`${f.title} ${f.statement} ${f.excerpt ?? ''}`)));
  const missed = rules.findings.filter((r) => (r.obligation === 'obligatoire' || ['eliminatoire', 'contradiction', 'critere', 'volumetrie'].includes(r.category) || r.value?.kind === 'date') && !(seen.has(r.passageId) && st.some((s) => containment(stems(r.title), s) > 0.55)) && !st.some((s) => jaccard(stems(r.statement), s) > 0.6));
  return { model, stats: { claude: findings.length, extraitsRefuses: refused, ajoutsRegles: missed.length }, result: { findings: [...findings, ...missed], hints: rules.hints, brief: data.synthese.map((s) => ({ title: s.titre, items: s.lignes.map((l) => ({ text: l.texte, refs: l.constats.filter((i) => i >= 0 && i < findings.length) })) })) } };
}

/** Exécute l'analyse et enregistre les constats. Ce qu'une personne a déjà revu est conservé tel quel. */
export async function runAnalysis(host: Host, runId: string, report: (p: number, s: string) => Promise<void> = async () => {}): Promise<void> {
  const db = host.db, run = await db.one<any>(`select * from analysis_runs where id = $1`, [runId]);
  if (!run) throw new FatalJobError('Analyse supprimée.');
  const step = async (progress: number, s: string) => { await db.update('analysis_runs', runId, { status: 'en_cours', progress, step: s }); await report(progress, s); };
  await step(10, 'Lecture des passages');
  const waiting = await db.one<{ n: number }>(`select count(*)::int as n from document_versions v join documents d on d.id = v.document_id and d.current_version = v.version where d.affair_id = $1 and d.deleted_at is null and v.parse_status in ('en_attente', 'en_cours')`, [run.affairId]);
  if (waiting!.n) throw new Error('Des documents sont encore en cours de lecture.');
  const passages = await sourcePassages(db, run.affairId), a = await affairName(db, run.affairId);
  if (!passages.length) throw new FatalJobError('Aucun texte exploitable : importez un document de consultation lisible.');
  await step(30, 'Repérage des exigences, valeurs et dates');
  let result = analyzeByRules(passages, { serviceType: a.serviceType as any, consultationType: a.consultationType as any, clientName: a.clientName, affairName: a.name }), engine = 'regles', model: string | null = null, stats: Record<string, unknown> = {};
  const rulesFindings = new Set(result.findings);
  if (run.engine !== 'regles') {
    const status = await host.ai.status(db);
    if (status.ready) {
      await step(45, 'Analyse par Claude');
      const c = await analyzeWithClaude(host, run.affairId, run.createdBy, passages, a, result);
      result = c.result; engine = 'claude'; model = c.model; stats = c.stats;
    } else if (run.engine === 'claude') throw new FatalJobError(status.reason!);
    else stats.repli = status.reason;
  }
  await step(80, 'Enregistrement des constats');
  await db.tx(async (t) => {
    const kept = await t.q<any>(`select id, code, title, statement, category from findings where affair_id = $1 and (status <> 'propose' or origin = 'humain')`, [run.affairId]);
    await t.q(`delete from findings where affair_id = $1 and status = 'propose' and origin <> 'humain'`, [run.affairId]);
    let n = kept.reduce((m, k) => Math.max(m, +(k.code.match(/\d+/)?.[0] ?? 0)), 0);
    const by = new Map(passages.map((p) => [p.id, p])), ids: (string | null)[] = [], rows: any[] = [], codes: string[] = [];
    for (const f of result.findings) {
      const twin = kept.find((k) => k.category === f.category && jaccard(stems(k.statement), stems(f.statement)) > 0.75);
      if (twin) { ids.push(twin.id); codes.push(twin.code); continue; }
      const p = f.passageId ? by.get(f.passageId) : null, id = newId('cst'), code = `C${String(++n).padStart(3, '0')}`;
      ids.push(id); codes.push(code);
      rows.push({ id, affairId: run.affairId, runId, code, category: f.category, nature: f.nature, obligation: f.obligation, title: f.title, statement: f.statement, priority: f.priority, weight: f.weight, topics: f.topics, value: f.value, confidence: f.confidence, origin: rulesFindings.has(f) ? 'regles' : 'claude', sourceVersionId: p?.versionId ?? null, sourcePassageId: p?.id ?? null, sourceDocument: p?.document ?? null, sourcePage: p?.page ?? null, sourceSection: p?.section ?? null, sourceExcerpt: f.excerpt, sourceVerified: !!p && !!f.excerpt && quoteFound(f.excerpt, p.text) });
    }
    await t.insert('findings', rows);
    const existing = new Set((await t.q<any>(`select finding_id from client_questions where affair_id = $1`, [run.affairId])).map((x) => x.findingId));
    await t.q(`delete from client_questions where affair_id = $1 and status = 'a_poser' and origin <> 'humain' and finding_id is null`, [run.affairId]);
    await t.insert('client_questions', result.findings.map((f, i) => ({ f, id: ids[i]! })).filter((x) => x.f.question && !existing.has(x.id)).map((x) => ({ id: newId('qst'), affairId: run.affairId, findingId: x.id, text: x.f.question, origin: engine })));
    const version = ((await t.one<any>(`select max(version) as v from briefs where affair_id = $1`, [run.affairId]))?.v ?? 0) + 1;
    await t.insert('briefs', { id: newId('brf'), affairId: run.affairId, version, origin: engine, content: result.brief.map((s) => ({ title: s.title, items: s.items.map((i) => ({ text: i.text, refs: i.refs.map((r) => codes[r]).filter(Boolean) })) })), createdBy: run.createdBy });
    await t.update('analysis_runs', runId, { status: 'terminee', progress: 100, step: 'Terminée', engine, model, finishedAt: new Date().toISOString(), stats: { ...stats, passages: passages.length, constats: rows.length, conserves: kept.length } });
    await journal(t, SYSTEM, { action: 'analyser', objectType: 'analyse', objectId: runId, affairId: run.affairId, summary: `Analyse terminée : ${rows.length} constats (${engine === 'claude' ? model : 'moteur de règles'})`, details: stats });
    await notify(t, [run.createdBy, a.ownerId], { kind: 'analyse', title: `Analyse terminée pour ${a.reference}`, body: `${rows.length} constats à revoir`, link: `/affaires/${run.affairId}/analyse`, affairId: run.affairId });
  });
  await suggestKnowledge(host, run.affairId);
}
export const analysisJobs: Record<string, JobHandler> = {
  analyse: async (host, job, report) => {
    try { await runAnalysis(host, job.payload.runId, report); } catch (e: any) { const last = e instanceof FatalJobError || job.attempts >= job.maxAttempts; await host.db.update('analysis_runs', job.payload.runId, { status: last ? 'echec' : 'en_attente', error: String(e?.message ?? e).slice(0, 500), step: last ? 'Échec' : 'Nouvelle tentative programmée' }); throw e; }
  },
};

const findingInput = z.object({
  category: z.enum(cats), nature: z.enum(Object.keys(NATURES) as [string, ...string[]]), obligation: z.enum(Object.keys(OBLIGATIONS) as [string, ...string[]]), title: z.string().trim().min(3).max(160), statement: z.string().trim().min(3).max(2000), priority: z.enum(Object.keys(PRIORITIES) as [string, ...string[]]), weight: z.number().min(0).max(100).nullish(), reviewNote: z.string().trim().max(1000).nullish(),
});
const findingOf = async (db: Db, affairId: string, id: string) => { const f = await db.one<any>(`select * from findings where id = $1 and affair_id = $2`, [id, affairId]); if (!f) throw notFound('Constat'); return f; };

export const analysisRoutes: Route[] = [
  route({
    method: 'POST', path: '/affaires/:affairId/analyses', tag: 'Analyse', summary: 'Lancer une analyse du dossier', access: { affaire: 'analyse.lancer' }, body: z.object({ engine: z.enum(MODES).default('auto') }),
    async handler(c) {
      if (await c.db.one(`select 1 from analysis_runs where affair_id = $1 and status in ('en_attente', 'en_cours')`, [c.affair.id])) throw conflict('Une analyse est déjà en cours.');
      if (!(await c.db.one(`select 1 from documents where affair_id = $1 and deleted_at is null and kind not in ('livrable', 'proposition', 'chiffrage')`, [c.affair.id]))) throw invalid('Importez d’abord le dossier de consultation.');
      const id = newId('ana');
      await c.db.insert('analysis_runs', { id, affairId: c.affair.id, engine: c.body.engine, createdBy: c.user.id });
      const jobId = await enqueue(c.db, 'analyse', { runId: id }, { affairId: c.affair.id, userId: c.user.id, maxAttempts: 5 });
      await journal(c.db, c.user, { action: 'analyser', objectType: 'analyse', objectId: id, affairId: c.affair.id, summary: 'Analyse demandée', details: { moteur: c.body.engine } }, c.requestId);
      return { id, jobId };
    },
  }),
  route({ method: 'GET', path: '/affaires/:affairId/analyses', tag: 'Analyse', summary: 'Suivre les analyses', access: { affaire: 'lecture' }, handler: (c) => c.db.q(`select r.*, ${PERSON('u', 'author')} from analysis_runs r left join users u on u.id = r.created_by where r.affair_id = $1 order by r.created_at desc limit 20`, [c.affair.id]) }),
  route({
    method: 'GET', path: '/affaires/:affairId/constats', tag: 'Analyse', summary: 'Lister les constats et leurs sources', access: { affaire: 'lecture' },
    async handler(c) {
      const rows = await c.db.q<any>(`select f.*, ${PERSON('u', 'reviewer')}, coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title, 'status', t.status) order by t.code) from task_findings x join tasks t on t.id = x.task_id where x.finding_id = f.id and t.status <> 'annulee'), '[]') as tasks from findings f left join users u on u.id = f.reviewed_by where f.affair_id = $1 order by f.code`, [c.affair.id]);
      return c.reach === 'contribution' ? rows.filter((r) => r.status !== 'rejete' && r.category !== 'budget') : rows;
    },
  }),
  route({
    method: 'POST', path: '/affaires/:affairId/constats', tag: 'Analyse', summary: 'Ajouter un constat', access: { affaire: 'analyse.revoir' }, body: findingInput,
    async handler(c) {
      const n = await c.db.one<any>(`select coalesce(max(substring(code from '\\d+')::int), 0) + 1 as n from findings where affair_id = $1`, [c.affair.id]), id = newId('cst'), code = `C${String(n!.n).padStart(3, '0')}`;
      await c.db.insert('findings', { ...c.body, id, code, affairId: c.affair.id, topics: topicsOf(normalize(`${c.body.title} ${c.body.statement}`)), value: valueOf(c.body.category, c.body.statement), origin: 'humain', status: 'accepte', confidence: 'haute', reviewedBy: c.user.id, reviewedAt: new Date().toISOString() });
      await journal(c.db, c.user, { action: 'creer', objectType: 'constat', objectId: id, affairId: c.affair.id, summary: `Constat ${code} ajouté : ${c.body.title}` }, c.requestId);
      return { id, code };
    },
  }),
  route({
    method: 'PATCH', path: '/affaires/:affairId/constats/:findingId', tag: 'Analyse', summary: 'Corriger un constat', access: { affaire: 'analyse.revoir' }, body: findingInput.partial(),
    async handler(c) {
      const f = await findingOf(c.db, c.affair.id, c.params.findingId!), b = patchOf(c), changed = Object.keys(b).filter((k) => k !== 'reviewNote' && b[k] !== f[k]);
      const text = b.statement ?? f.statement, category = b.category ?? f.category;
      await c.db.update('findings', f.id, { ...b, ...(b.statement || b.category ? { value: f.value?.kind === 'date' ? f.value : (valueOf(category, text) ?? f.value), topics: topicsOf(normalize(`${b.title ?? f.title} ${text}`)) } : {}), ...(changed.length ? { status: 'corrige', original: f.original ?? { title: f.title, statement: f.statement, category: f.category, nature: f.nature, obligation: f.obligation, priority: f.priority } } : {}), reviewedBy: c.user.id, reviewedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      if (changed.length) await journal(c.db, c.user, { action: 'corriger', objectType: 'constat', objectId: f.id, affairId: c.affair.id, summary: `Constat ${f.code} corrigé : ${fieldNames(changed)}`, details: { avant: Object.fromEntries(changed.map((k) => [k, f[k]])), apres: b } }, c.requestId);
    },
  }),
  route({
    method: 'POST', path: '/affaires/:affairId/constats/revue', tag: 'Analyse', summary: 'Retenir ou écarter des constats', access: { affaire: 'analyse.revoir' }, body: z.object({ ids: z.array(z.string()).min(1).max(1000), status: z.enum(['propose', 'accepte', 'rejete']), note: z.string().trim().max(500).optional() }),
    async handler(c) {
      const { ids, status, note } = c.body, rows = await c.db.q<any>(`update findings set status = case when $3 = 'accepte' and original is not null then 'corrige' else $3 end, review_note = coalesce($4, review_note), reviewed_by = $5, reviewed_at = now(), updated_at = now() where affair_id = $1 and id = any($2::text[]) returning code`, [c.affair.id, ids, status, note ?? null, c.user.id]);
      await journal(c.db, c.user, { action: 'revoir', objectType: 'constat', affairId: c.affair.id, summary: `${plural(rows.length, 'constat')} : ${REVIEW_STATUSES[status].toLowerCase()}`, details: { codes: rows.map((r) => r.code), note } }, c.requestId);
      return { updated: rows.length };
    },
  }),
  route({ method: 'GET', path: '/affaires/:affairId/synthese', tag: 'Analyse', summary: 'Lire la synthèse exécutive', access: { affaire: 'lecture' }, handler: async (c) => (await c.db.one(`select b.*, ${PERSON('u', 'author')} from briefs b left join users u on u.id = b.created_by where b.affair_id = $1 order by b.version desc limit 1`, [c.affair.id])) ?? { content: [], version: 0 } }),
  route({
    method: 'PUT', path: '/affaires/:affairId/synthese', tag: 'Analyse', summary: 'Réécrire la synthèse exécutive', access: { affaire: 'analyse.revoir' }, body: z.object({ content: z.array(z.object({ title: z.string().trim().min(1).max(100), items: z.array(z.object({ text: z.string().trim().min(1).max(1200), refs: z.array(z.string()).max(20) })).max(20) })).max(14) }),
    async handler(c) { const v = ((await c.db.one<any>(`select max(version) as v from briefs where affair_id = $1`, [c.affair.id]))?.v ?? 0) + 1; await c.db.insert('briefs', { id: newId('brf'), affairId: c.affair.id, version: v, origin: 'humain', content: c.body.content, createdBy: c.user.id }); await journal(c.db, c.user, { action: 'modifier', objectType: 'synthese', affairId: c.affair.id, summary: `Synthèse réécrite, version ${v}` }, c.requestId); return { version: v }; },
  }),
  route({ method: 'GET', path: '/affaires/:affairId/questions', tag: 'Analyse', summary: 'Lister les questions au client', access: { affaire: 'lecture' }, handler: (c) => c.db.q(`select q.*, f.code as finding_code, f.title as finding_title, f.priority from client_questions q left join findings f on f.id = q.finding_id where q.affair_id = $1 and (f.id is null or f.status <> 'rejete') order by coalesce(f.priority, 'P3'), q.created_at`, [c.affair.id]) }),
  route({ method: 'POST', path: '/affaires/:affairId/questions', tag: 'Analyse', summary: 'Ajouter une question', access: { affaire: 'analyse.revoir' }, body: z.object({ text: z.string().trim().min(8).max(1000), findingId: z.string().nullish() }), async handler(c) { if (c.body.findingId) await findingOf(c.db, c.affair.id, c.body.findingId); const id = newId('qst'); await c.db.insert('client_questions', { id, affairId: c.affair.id, text: c.body.text, findingId: c.body.findingId ?? null, createdBy: c.user.id }); return { id }; } }),
  route({
    method: 'PATCH', path: '/affaires/:affairId/questions/:questionId', tag: 'Analyse', summary: 'Suivre une question', access: { affaire: 'analyse.revoir' }, body: z.object({ text: z.string().trim().min(8).max(1000), status: z.enum(['a_poser', 'posee', 'repondue', 'abandonnee']), answer: z.string().trim().max(3000).nullable() }).partial(),
    async handler(c) {
      const b = patchOf(c), q = await c.db.one<any>(`select * from client_questions where id = $1 and affair_id = $2`, [c.params.questionId, c.affair.id]);
      if (!q) throw notFound('Question');
      if (b.answer && !b.status) b.status = 'repondue';
      if (b.status === 'repondue' && !(b.answer ?? q.answer)) throw invalid('Indiquez la réponse du client.');
      await c.db.update('client_questions', q.id, { ...b, ...(b.status === 'posee' ? { askedOn: today() } : {}), ...(b.status === 'repondue' ? { answeredOn: today() } : {}) });
      if (b.status) await journal(c.db, c.user, { action: 'question', objectType: 'question', objectId: q.id, affairId: c.affair.id, summary: `Question ${({ a_poser: 'à poser', posee: 'posée', repondue: 'répondue', abandonnee: 'abandonnée' } as any)[b.status]}`, details: b }, c.requestId);
    },
  }),
  route({
    method: 'GET', path: '/affaires/:affairId/exports/exigences', tag: 'Analyse', summary: 'Exporter le référentiel des exigences (Excel)', access: { affaire: ['analyse.revoir', 'affaire.modifier'] },
    async handler(c) {
      const f = await c.db.q<any>(`select f.*, (select string_agg(t.code, ', ' order by t.code) from task_findings x join tasks t on t.id = x.task_id where x.finding_id = f.id and t.status <> 'annulee') as tasks from findings f where affair_id = $1 and status <> 'rejete' order by code`, [c.affair.id]), a = await affairName(c.db, c.affair.id);
      const head = ['Code', 'Catégorie', 'Intitulé', 'Énoncé', 'Nature', 'Obligation', 'Priorité', 'Revue', 'Document', 'Page', 'Section', 'Extrait source', 'Extrait vérifié', 'Tâches', 'Origine'], H = { bold: true, color: 'FFFFFF', fill: '0D2A4A', wrap: true, valign: 'center' as const }, W = { wrap: true, border: 'bas' as const };
      const rows: Cell[][] = [[{ v: `${a.reference}. Référentiel des exigences`, s: { bold: true, size: 14 } }], [{ v: `${a.clientName}, ${a.name}. Export du ${formatDay(today())}`, s: { color: '4F6378' } }], [], head.map((v) => ({ v, s: H })), ...f.map((x) => [x.code, CATEGORIES[x.category as Category].label, x.title, x.statement, (NATURES as any)[x.nature].label, (OBLIGATIONS as any)[x.obligation], x.priority, (REVIEW_STATUSES as any)[x.status], x.sourceDocument, x.sourcePage, x.sourceSection, x.sourceExcerpt, x.sourceVerified ? 'Oui' : 'Non', x.tasks, x.origin].map((v) => ({ v: v ?? null, s: W })))];
      return file(await writeWorkbook([{ name: 'Exigences', widths: [8, 22, 38, 60, 14, 13, 9, 11, 26, 7, 28, 60, 10, 14, 10], rows, freeze: 4, filter: `A4:O${rows.length}` }], { title: 'Référentiel des exigences', author: (await firm(c.db)).name }), `${a.reference} Exigences.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    },
  }),
  route({
    method: 'GET', path: '/affaires/:affairId/exports/questions', tag: 'Analyse', summary: 'Exporter les questions au client (Word)', access: { affaire: ['analyse.revoir', 'affaire.modifier'] },
    async handler(c) {
      const q = await c.db.q<any>(`select q.text, f.source_document, f.source_page, f.source_section from client_questions q left join findings f on f.id = q.finding_id where q.affair_id = $1 and q.status in ('a_poser', 'posee') and (f.id is null or f.status <> 'rejete') order by coalesce(f.priority, 'P3'), q.created_at`, [c.affair.id]), a = await affairName(c.db, c.affair.id), f = await firm(c.db);
      if (!q.length) throw invalid('Aucune question à transmettre.');
      const blocks: Block[] = [{ t: 'title', text: 'Questions relatives à la consultation' }, { t: 'subtitle', text: `${a.clientName}${a.consultationRef ? `, consultation ${a.consultationRef}` : ''}` }, { t: 'p', text: `${f.name} souhaite obtenir les précisions suivantes pour établir sa réponse.` }, { t: 'table', head: ['N°', 'Référence dans le dossier', 'Question'], widths: [1, 4, 9], rows: q.map((x, i) => [String(i + 1), [x.sourceDocument, x.sourcePage ? `page ${x.sourcePage}` : null, x.sourceSection].filter(Boolean).join(', ') || 'Point non traité dans le dossier', x.text]) }];
      return file(await writeDocx(blocks, { title: 'Questions relatives à la consultation', author: f.name, footer: `${f.name}, ${a.consultationRef ?? a.reference}` }), `${a.reference} Questions au client.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    },
  }),
];
export { headline };
