/** Proposition : modèles PowerPoint, composition à partir des contributions validées, retouche diapositive par diapositive, contrôle, validation et export. */
import { z } from 'zod';
import { SECTIONS, SERVICE_TYPES, type Section, type ServiceType } from '@shared/domain.ts';
import { dayOf } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import { DECK_SYSTEM, deckSchema, slideSchema, inert, attr, packed } from '@engine/ai/prompts.ts';
import { compose, type PlacedSlide } from '@engine/deck/layout.ts';
import { slideContent, SLIDE_KINDS, type LayoutRole, type Scene, type SlideContent, type SlideDraft } from '@engine/deck/model.ts';
import { buildOutline, summarize, type Contribution } from '@engine/deck/outline.ts';
import { writeDeck, type DeckImage } from '@engine/deck/pptx.ts';
import { analyzeTemplate, templateImage, working, type TemplateAnalysis } from '@engine/deck/template.ts';
import { normalize } from '@engine/text.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { enqueue, FatalJobError, type JobHandler } from '../kernel/jobs.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { notify } from '../kernel/notify.ts';
import { file, patchOf, route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { affairName } from './affairs.ts';
import { MODES } from './analysis.ts';
import { effects, startApproval } from './approvals.ts';
import { firm, loadFindings, PERSON } from './common.ts';
import { storeVersion } from './documents.ts';
import { completeGate } from './lifecycle.ts';
import { riskOf } from './pricing.ts';

/** Intitulés vus par le client : « Prix » plutôt que « Chiffrage », terme de travail. */
const HEADINGS: Record<string, string> = { ...SECTIONS, chiffrage: 'Prix', hypotheses: 'Hypothèses et réserves' };
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const REFERENCE = 'bidops-reference.pptx';

/* ---------- Modèles ---------- */
export async function templateBytes(host: Host, db: Db, t: { documentId: string | null }): Promise<Uint8Array> {
  if (!t.documentId) return host.asset(`modeles/${REFERENCE}`);
  const v = await db.one<any>(`select v.blob_key from document_versions v join documents d on d.id = v.document_id where v.document_id = $1 and v.version = d.current_version`, [t.documentId]);
  if (!v) throw notFound('Modèle');
  return host.blobs.get(db, v.blobKey);
}
/** Modèle retenu : celui du client, sinon celui du type d'offre, sinon le modèle par défaut. */
async function pickTemplate(db: Db, a: { clientId: string; serviceType: string }, id?: string | null): Promise<any> {
  const t = await db.one<any>(id ? `select * from deck_templates where id = $1 and active` : `select * from deck_templates where active and (client_id = $1 or client_id is null) and (service_type = $2 or service_type is null) order by (client_id is not null) desc, (service_type is not null) desc, is_default desc, created_at desc limit 1`, id ? [id] : [a.clientId, a.serviceType]);
  if (!t) throw conflict('Aucun modèle PowerPoint actif. Importez-en un dans les modèles.');
  return t;
}
/** Dispositions choisies à la main : le cadre de travail et la palette suivent la disposition de contenu retenue. */
const withRoles = (a: TemplateAnalysis, roles: Record<LayoutRole, string>): TemplateAnalysis => { const content = a.layouts.find((l) => l.path === roles.contenu)!; return { ...a, roles, ...working(content, a.width, a.height, a.colors, a.fonts.minor) }; };

/* ---------- Images ---------- */
export function imageInfo(b: Uint8Array): { ext: 'png' | 'jpeg'; width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && v.getUint32(0) === 0x89504e47) return { ext: 'png', width: v.getUint32(16), height: v.getUint32(20) };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length; ) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]!; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { ext: 'jpeg', height: v.getUint16(i + 5), width: v.getUint16(i + 7) }; i += 2 + (m === 0xff ? -1 : m >= 0xd0 && m <= 0xd9 ? 0 : v.getUint16(i + 2)); }
  return null;
}
/** Logo du client, seulement s'il a été validé. */
async function clientLogo(host: Host, db: Db, clientId: string): Promise<DeckImage | null> {
  const v = await db.one<any>(`select v.blob_key from clients c join documents d on d.id = c.logo_document_id join document_versions v on v.document_id = d.id and v.version = d.current_version where c.id = $1 and c.logo_status = 'valide'`, [clientId]);
  if (!v) return null;
  const bytes = await host.blobs.get(db, v.blobKey), i = imageInfo(bytes);
  return i ? { bytes, ...i } : null;
}
/** Pose le logo sur la couverture, sur un cartouche clair, dans le premier angle libre. */
function placeLogo(scene: Scene, a: TemplateAnalysis, img: DeckImage): void {
  const l = a.layouts.find((x) => x.path === a.roles.couverture)!, k = a.width / 960, H = a.height / k, ratio = img.width / img.height, h = Math.min(54, 150 / ratio), w = h * ratio, pad = 12, bw = w + 2 * pad, bh = h + 2 * pad, m = 36;
  const taken = [...l.zones, ...l.decor.filter((d) => d.t === 'image')].map((z) => ({ x: z.x / k, y: z.y / k, w: z.w / k, h: z.h / k })).filter((z) => z.w < 900 || z.h < H * 0.9), free = (x: number, y: number) => !taken.some((z) => x < z.x + z.w && x + bw > z.x && y < z.y + z.h && y + bh > z.y);
  const spot = [[960 - m - bw, m], [960 - m - bw, H - m - bh], [m, H - m - bh], [m, m]].find(([x, y]) => free(x!, y!)) as [number, number] | undefined;
  if (!spot) return;
  scene.elements.push({ t: 'shape', shape: 'roundRect', x: spot[0], y: spot[1], w: bw, h: bh, fill: { c: 'paper' }, name: 'Cartouche du logo client' }, { t: 'image', key: 'client', x: spot[0] + pad, y: spot[1] + pad, w, h, name: 'Logo du client' });
}

/* ---------- Contrôle avant validation ---------- */
export interface DeckIssue { level: 'bloquant' | 'attention'; slideId: string | null; title: string; message: string }
const figures = (s: string): string[] => normalize(s).match(/\d[\d ]*(?:[.,]\d+)?/g)?.map((x) => x.replace(/ /g, '').replace(',', '.')).filter((x) => x.length > 1 || +x > 5) ?? [];
export function inspectDeck(slides: any[], scenes: Scene[], o: { clientName: string; approvedId: string | null; approvedTotal: number | null; deckEstimateId: string | null; priced: boolean; sources: Map<string, string> }): DeckIssue[] {
  const out: DeckIssue[] = [], push = (level: DeckIssue['level'], s: any, message: string) => out.push({ level, slideId: s?.id ?? null, title: s?.title ?? 'Présentation', message }), all = [...o.sources.values()].join('\n');
  const facts = new Set(figures(all));
  for (const s of slides) {
    const text = `${s.title}\n${summarize(s.content)}`;
    if (/\[(à|a) compléter|\bTODO\b|lorem ipsum/i.test(text)) push('bloquant', s, 'Un passage reste à compléter.');
    if (/\b(EX|T)-?\d{2,3}\b/.test(text)) push('bloquant', s, 'Un code interne figure dans le texte : remplacez-le par son intitulé.');
    if (s.title.length > 60) push('attention', s, `Titre de ${s.title.length} caractères : il gagnerait à être raccourci.`);
    if (/[?!.]$/.test(s.title.trim())) push('attention', s, 'Le titre se termine par une ponctuation de phrase.');
    if (/\b(titulaire|le marché est conclu)\b/i.test(text)) push('attention', s, 'Une formulation présente le marché comme déjà attribué.');
    if (s.origin === 'claude' && s.content.kind !== 'prix') { const unknown = [...new Set(figures(text))].filter((x) => !facts.has(x)); if (unknown.length) push('attention', s, `Chiffre absent des contributions validées : ${unknown.slice(0, 4).join(', ')}.`); }
    if (scenes.some((x) => x.slideId === s.id && x.dense)) push('attention', s, 'Contenu dense : scindez la diapositive ou allégez-la.');
  }
  if (!normalize(slides.map((s) => `${s.title} ${summarize(s.content)}`).join(' ')).includes(normalize(o.clientName))) push('bloquant', null, 'Le nom du client n’apparaît nulle part.');
  if (o.priced && !slides.some((s) => s.section === 'chiffrage')) push('bloquant', null, 'La proposition ne comporte pas de prix.');
  for (const s of slides) if (s.content.kind === 'prix') { const sum = s.content.lines.reduce((n: number, l: any) => n + l.amount, 0); if (Math.abs(sum - s.content.total) > 1) push('bloquant', s, `Le détail du prix ne correspond pas au total : écart de ${Math.round(sum - s.content.total)} €.`); else if (o.approvedTotal !== null && o.deckEstimateId === o.approvedId && Math.abs(s.content.total - o.approvedTotal) > 1) push('bloquant', s, 'Le total affiché n’est pas celui du chiffrage approuvé : reprenez le prix.'); } else if (s.section === 'chiffrage' && s.origin === 'humain') push('attention', s, 'Conditions financières modifiées à la main : à rapprocher du chiffrage approuvé.');
  if (o.priced && o.deckEstimateId !== o.approvedId) push('bloquant', null, 'Le prix affiché ne vient pas du dernier chiffrage approuvé.');
  return out.sort((a, b) => +(b.level === 'bloquant') - +(a.level === 'bloquant'));
}

/* ---------- Composition ---------- */
/** Prix présenté au client. L'ajustement (provision, remise) est réparti au prorata, et la somme des lignes redonne exactement le total approuvé. */
export function clientPrice(t: { sell: number; adjustment: number; transition: number; monthly: number; oneOff: number; byLot: { label: string; sell: number }[] }, months: number): { total: number; lots: { label: string; sell: number }[]; transition: number; monthly: number; oneOff: number } {
  const base = t.sell - t.adjustment, k = base ? t.sell / base : 1, lots = t.byLot.map((l) => ({ label: l.label, sell: Math.round(l.sell * k) })), gap = t.sell - lots.reduce((n, l) => n + l.sell, 0);
  if (lots.length) lots.reduce((a, b) => (b.sell > a.sell ? b : a)).sell += gap;
  let transition = Math.round(t.transition * k), oneOff = Math.round(t.oneOff * k), monthly = t.monthly ? Math.round(t.monthly * k) : 0;
  const rest = t.sell - transition - oneOff - monthly * months;
  if (t.monthly) { if (transition) transition += rest; else if (oneOff) oneOff += rest; else monthly += rest / months; } else oneOff += rest;
  return { total: t.sell, lots, transition, monthly, oneOff };
}
async function outlineInput(db: Db, affairId: string): Promise<{ input: Parameters<typeof buildOutline>[0]; pending: number; estimateId: string | null; affair: any }> {
  const a = await affairName(db, affairId), findings = await loadFindings(db, affairId, 'utiles');
  const contributions = await db.q<Contribution>(`select d.id, d.title, d.section, v.content, t.code as task_code from deliverables d join tasks t on t.id = d.task_id join deliverable_versions v on v.deliverable_id = d.id and v.version = d.validated_version where d.affair_id = $1 and d.section is not null and t.status <> 'annulee' order by t.position, d.position`, [affairId]);
  const pending = (await db.one<any>(`select count(*)::int as n from deliverables d join tasks t on t.id = d.task_id where d.affair_id = $1 and d.section is not null and d.validated_version is null and t.status <> 'annulee' and t.gate is null and coalesce(t.family, '') not in ('Chiffrage', 'Proposition')`, [affairId]))!.n;
  const e = a.consultationType === 'RFI' ? null : await db.one<any>(`select v.id, v.version, v.totals, v.horizon_months, v.assumptions, e.label from estimate_versions v join estimates e on e.id = v.estimate_id where v.affair_id = $1 and v.status = 'approuve' order by v.approved_at desc limit 1`, [affairId]);
  const staff = await db.q<any>(`select m.title as mission, k.first_name || ' ' || k.last_name as name, k.title, k.years, x.strengths, x.proposed_rate as rate from candidacies x join missions m on m.id = x.mission_id join consultants k on k.id = x.consultant_id where x.affair_id = $1 and x.status = 'valide' order by m.position, x.score desc`, [affairId]);
  return { affair: a, pending, estimateId: e?.id ?? null, input: { affairName: a.name, clientName: a.clientName, reference: a.consultationRef, serviceType: a.serviceType as ServiceType, dueDay: a.dueAt ? dayOf(a.dueAt) : null, firmName: (await firm(db)).name, findings, contributions, staff, estimate: e ? { id: e.id, label: e.label, version: e.version, ...clientPrice(e.totals, e.horizonMonths), months: e.horizonMonths, assumptions: (e.assumptions as any[]).filter((x) => x.origin === 'humain' || x.status === 'validee').map((x) => x.text) } : null } };
}
/** Intercalaires du modèle, devant les parties d'au moins deux diapositives d'un dossier long. */
function withDividers(slides: SlideDraft[], mode: 'auto' | 'oui' | 'non'): SlideDraft[] {
  const n = new Map<string, number>();
  for (const s of slides) if (s.section) n.set(s.section, (n.get(s.section) ?? 0) + 1);
  if (mode === 'non' || (mode === 'auto' && (slides.length < 30 || n.size < 5))) return slides;
  const out: SlideDraft[] = [];
  for (const s of slides) { if (s.section && s.section !== out.at(-1)?.section && n.get(s.section)! > (mode === 'oui' ? 0 : 1)) out.push({ kind: 'intercalaire', section: s.section, title: SECTIONS[s.section as Section], content: { kind: 'intercalaire' }, sources: [] }); out.push(s); }
  return out;
}
export async function composeDeck(host: Host, affairId: string, o: { engine: string; templateId?: string | null; dividers: 'auto' | 'oui' | 'non'; userId: string | null }, report: (p: number, s: string) => Promise<void> = async () => {}): Promise<string> {
  const db = host.db, { input, pending, estimateId, affair: a } = await outlineInput(db, affairId), template = await pickTemplate(db, a, o.templateId);
  if (!input.contributions.length && !input.staff.length) throw new FatalJobError('Aucune contribution validée : la proposition se compose à partir de livrables validés.');
  await report(25, 'Mise en ordre des contributions');
  let slides = buildOutline(input).map((s) => ({ ...s, origin: 'regles' })), origin = 'regles', model: string | null = null;
  if (o.engine !== 'regles') {
    const st = await host.ai.status(db);
    if (st.ready) {
      await report(45, 'Composition par Claude');
      const crit = input.findings.filter((f) => f.category === 'critere'), r = await host.ai.run(db, { purpose: 'redaction', system: DECK_SYSTEM, schema: deckSchema, effort: 'medium', maxTokens: 48_000, affairId, userId: o.userId, context: input.contributions.map((c) => `<contribution id="${c.id}" titre="${attr(c.title)}" rubrique="${attr(c.section)}">\n${inert(c.content)}\n</contribution>`).join('\n'), prompt: `Client : ${a.clientName}. Affaire : ${a.name}.\nCritères de jugement : ${crit.map((f) => `${f.title}${f.weight ? ` (${f.weight} %)` : ''}`).join(' ; ') || 'non communiqués'}.` });
      model = r.model; origin = 'claude';
      const by = new Map(input.contributions.map((c) => [c.id, c])), body = r.data.diapositives.map((d) => ({ kind: d.contenu.kind, section: d.section as string, title: d.titre, content: d.contenu, sources: d.contributions.map((x) => by.get(x)).filter((x): x is Contribution => !!x).map((x) => ({ type: 'livrable', id: x.id, label: `${x.taskCode} ${x.title}` })), origin: 'claude' })).filter((d) => !['couverture', 'sommaire', 'cloture', 'prix', 'intercalaire'].includes(d.kind));
      const frame = (kinds: string[]) => slides.filter((s) => kinds.includes(s.kind)), money = slides.filter((s) => s.section === 'chiffrage'), team = slides.filter((s) => s.kind === 'equipe' && !s.sources.length);
      slides = [...frame(['couverture', 'sommaire']), ...body.filter((d) => d.section !== 'chiffrage'), ...team, ...money, ...frame(['cloture'])];
    } else if (o.engine === 'claude') throw new FatalJobError(st.reason!);
  }
  await report(80, 'Mise en page sur le modèle');
  const all = withDividers(slides, o.dividers).map((s) => ({ ...s, origin: (s as any).origin ?? 'regles' }));
  return db.tx(async (t) => {
    const version = ((await t.one<any>(`select max(version) as n from decks where affair_id = $1`, [affairId]))?.n ?? 0) + 1, id = newId('prp');
    await t.q(`update decks set status = 'remplace' where affair_id = $1 and status = 'brouillon'`, [affairId]);
    await t.insert('decks', { id, affairId, version, templateId: template.id, title: `Proposition ${a.clientName}`, estimateVersionId: estimateId, origin, createdBy: o.userId });
    await t.insert('slides', all.map((s, position) => ({ id: newId('dia'), deckId: id, position, kind: s.kind, section: s.section, title: s.title, content: s.content, sources: s.sources, notes: s.notes ?? null, origin: s.origin })));
    await journal(t, SYSTEM, { action: 'composer', objectType: 'proposition', objectId: id, affairId, summary: `Proposition V${version} composée : ${plural(all.length, 'diapositive')} à partir de ${plural(input.contributions.length, 'contribution')}${pending ? `, ${plural(pending, 'contribution non validée laissée', 'contributions non validées laissées')} de côté` : ''}`, details: { modele: template.name, moteur: origin, ia: model } });
    await notify(t, [o.userId], { kind: 'proposition', title: `Proposition composée sur ${a.reference}`, body: plural(all.length, 'diapositive'), link: `/affaires/${affairId}/proposition`, affairId });
    return id;
  });
}
export const deckJobs: Record<string, JobHandler> = { proposition: async (host, job, report) => { await composeDeck(host, job.affairId!, { ...job.payload, userId: job.createdBy }, report); } };

/* ---------- Lecture d'une proposition ---------- */
const deckOf = async (c: Ctx<any, any>): Promise<any> => { const d = await c.db.one<any>(`select * from decks where id = $1 and affair_id = $2`, [c.params.deckId, c.affair.id]); if (!d) throw notFound('Proposition'); return d; };
const editable = async (c: Ctx<any, any>) => { const d = await deckOf(c); if (d.status === 'remplace') throw conflict('Cette version a été remplacée.'); if (d.status !== 'brouillon') throw conflict(d.status === 'soumis' ? 'La proposition est en cours de validation.' : 'La proposition est validée. Rouvrez-la pour la modifier.'); return d; };
const slidesOf = (db: Db, deckId: string) => db.q<any>(`select s.*, ${PERSON('u', 'editor')} from slides s left join users u on u.id = s.updated_by where s.deck_id = $1 order by s.position`, [deckId]);
const place = (s: any): PlacedSlide => ({ id: s.id, section: s.section, title: s.title, content: s.content, own: s.history.length ? s.history[0].title !== s.title : s.origin === 'humain' });
export async function renderDeck(host: Host, db: Db, d: any): Promise<{ slides: any[]; scenes: Scene[]; analysis: TemplateAnalysis; template: any; logo: DeckImage | null }> {
  const template = (await db.one<any>(`select * from deck_templates where id = $1`, [d.templateId]))!, slides = await slidesOf(db, d.id), analysis = template.analysis as TemplateAnalysis, scenes = compose(slides.map(place), analysis.frame, HEADINGS), a = await affairName(db, d.affairId), logo = await clientLogo(host, db, a.clientId), cover = scenes.find((s) => s.role === 'couverture');
  if (logo && cover) placeLogo(cover, analysis, logo);
  return { slides, scenes, analysis, template, logo };
}
export async function exportDeck(host: Host, db: Db, d: any): Promise<{ bytes: Uint8Array; name: string }> {
  const r = await renderDeck(host, db, d), a = await affairName(db, d.affairId), f = await firm(db);
  return { bytes: await writeDeck({ template: await templateBytes(host, db, r.template), analysis: r.analysis, scenes: r.scenes, images: r.logo ? { client: r.logo } : {}, meta: { title: d.title, author: f.name, footer: `${a.clientName}${a.consultationRef ? `, consultation ${a.consultationRef}` : ''}` } }), name: `${a.reference} Proposition V${d.version}.pptx` };
}
async function issuesOf(c: Ctx<any, any>, d: any, slides: any[], scenes: Scene[]): Promise<DeckIssue[]> {
  const { input, estimateId } = await outlineInput(c.db, c.affair.id), a = await affairName(c.db, c.affair.id);
  return inspectDeck(slides, scenes, { clientName: a.clientName, approvedId: estimateId, approvedTotal: input.estimate?.total ?? null, deckEstimateId: d.estimateVersionId, priced: a.consultationType !== 'RFI', sources: new Map(input.contributions.map((x) => [x.id, x.content] as [string, string]).concat([['faits', input.findings.map((f) => f.statement).join('\n')]])) });
}
async function revise(db: Db, s: any, patch: Record<string, unknown>, by: { id: string; firstName: string; lastName: string }): Promise<void> {
  const history = [...(s.history as any[]), { revision: s.revision, title: s.title, content: s.content, section: s.section, origin: s.origin, at: s.updatedAt, by: s.editor ? `${s.editor.firstName} ${s.editor.lastName}` : null }].slice(-12);
  await db.update('slides', s.id, { ...patch, revision: s.revision + 1, history, updatedBy: by.id, updatedAt: new Date().toISOString() });
}
const slideOf = async (c: Ctx<any, any>, deckId: string) => { const s = await c.db.one<any>(`select s.*, ${PERSON('u', 'editor')} from slides s left join users u on u.id = s.updated_by where s.id = $1 and s.deck_id = $2`, [c.params.slideId, deckId]); if (!s) throw notFound('Diapositive'); return s; };
const sectionKey = z.enum(Object.keys(SECTIONS) as [Section, ...Section[]]);
const lite = (t: any, full = false) => { const a = t.analysis as TemplateAnalysis; return { id: t.id, name: t.name, description: t.description, serviceType: t.serviceType, clientId: t.clientId, clientName: t.clientName ?? null, isDefault: t.isDefault, active: t.active, createdAt: t.createdAt, builtin: !t.documentId, width: a.width, height: a.height, fonts: a.fonts, colors: a.colors, palette: a.palette, roles: a.roles, warnings: a.warnings, layouts: full ? a.layouts : a.layouts.map((l) => ({ path: l.path, name: l.name, title: l.zones.some((z) => /title/i.test(z.type)) })) }; };

export const deckRoutes: Route[] = [
  route({ method: 'GET', path: '/modeles', tag: 'Proposition', summary: 'Lister les modèles PowerPoint', access: { profil: ['deck.voir', 'modele.gerer'] }, handler: async (c) => (await c.db.q<any>(`select t.*, k.name as client_name from deck_templates t left join clients k on k.id = t.client_id where t.active or $1::boolean order by t.is_default desc, t.name`, [c.can('modele.gerer')])).map((t) => lite(t)) }),
  route({
    method: 'POST', path: '/modeles', tag: 'Proposition', summary: 'Importer un modèle PowerPoint', access: { profil: 'modele.gerer' }, upload: true,
    async handler(c) {
      const form = await c.request.formData(), f = form.get('fichier'), name = String(form.get('nom') ?? '').trim(), serviceType = String(form.get('type') ?? '') || null, clientId = String(form.get('client') ?? '') || null;
      if (!(f instanceof File)) throw invalid('Aucun fichier reçu.');
      if (!/\.pptx$/i.test(f.name)) throw invalid('Le modèle doit être un fichier .pptx. Un .potx s’enregistre en .pptx depuis PowerPoint.');
      if (f.size > 40 * 1024 * 1024) throw invalid('Le modèle dépasse 40 Mo.');
      if (serviceType && !(serviceType in SERVICE_TYPES)) throw invalid('Type d’offre inconnu.');
      if (clientId && !(await c.db.one(`select 1 from clients where id = $1`, [clientId]))) throw invalid('Client inconnu.');
      const bytes = new Uint8Array(await f.arrayBuffer()), analysis = await analyzeTemplate(bytes).catch((e) => { throw invalid(String(e.message ?? e)); }), documentId = newId('doc'), id = newId('mdl');
      await c.db.insert('documents', { id: documentId, scope: 'modele', clientId, kind: 'autre', name: name || f.name, createdBy: c.user.id });
      await storeVersion({ db: c.db, host: c.host, userId: c.user.id }, { documentId, version: 1, fileName: f.name, bytes });
      await c.db.insert('deck_templates', { id, name: name || f.name.replace(/\.pptx$/i, ''), serviceType, clientId, documentId, analysis, createdBy: c.user.id });
      await journal(c.db, c.user, { action: 'importer', objectType: 'modele', objectId: id, summary: `Modèle PowerPoint importé : ${name || f.name}`, details: { dispositions: analysis.layouts.length, avertissements: analysis.warnings } }, c.requestId);
      return { id, warnings: analysis.warnings };
    },
  }),
  route({
    method: 'PATCH', path: '/modeles/:id', tag: 'Proposition', summary: 'Régler un modèle et ses dispositions', access: { profil: 'modele.gerer' }, body: z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().max(400).nullable(), serviceType: z.enum(Object.keys(SERVICE_TYPES) as [ServiceType, ...ServiceType[]]).nullable(), clientId: z.string().nullable(), isDefault: z.boolean(), active: z.boolean(), roles: z.object({ couverture: z.string(), intercalaire: z.string(), contenu: z.string(), cloture: z.string() }) }).partial(),
    async handler(c) {
      const t = await c.db.one<any>(`select * from deck_templates where id = $1`, [c.params.id]), { roles, ...b } = patchOf(c);
      if (!t) throw notFound('Modèle');
      if (roles && Object.values(roles as object).some((p) => !(t.analysis as TemplateAnalysis).layouts.some((l) => l.path === p))) throw invalid('Disposition inconnue dans ce modèle.');
      if (b.isDefault) await c.db.q(`update deck_templates set is_default = false where id <> $1`, [t.id]);
      if (b.active === false && t.isDefault) throw conflict('Choisissez d’abord un autre modèle par défaut.');
      await c.db.update('deck_templates', t.id, { ...b, ...(roles ? { analysis: withRoles(t.analysis, roles) } : {}) });
      await journal(c.db, c.user, { action: 'modifier', objectType: 'modele', objectId: t.id, summary: `Modèle modifié : ${t.name}`, details: { champs: Object.keys(c.body as object) } }, c.requestId);
    },
  }),
  route({
    method: 'GET', path: '/modeles/:id/apercu', tag: 'Proposition', summary: 'Lire les dispositions et les images d’un modèle', access: { profil: ['deck.voir', 'modele.gerer'] },
    async handler(c) { const t = await c.db.one<any>(`select t.*, k.name as client_name from deck_templates t left join clients k on k.id = t.client_id where t.id = $1`, [c.params.id]); if (!t) throw notFound('Modèle'); const a = t.analysis as TemplateAnalysis, bytes = await templateBytes(c.host, c.db, t), used = a.layouts.filter((l) => Object.values(a.roles).includes(l.path)), parts = [...new Set(used.flatMap((l) => [...(l.background.image ? [l.background.image] : []), ...l.decor.flatMap((d) => (d.t === 'image' ? [d.part] : []))]))], images: Record<string, string> = {}; for (const p of parts) { const u = await templateImage(bytes, p); if (u) images[p] = u; } return { ...lite(t, true), images }; },
  }),
  route({ method: 'GET', path: '/modeles/:id/fichier', tag: 'Proposition', summary: 'Télécharger un modèle', access: { profil: ['deck.voir', 'modele.gerer'] }, async handler(c) { const t = await c.db.one<any>(`select * from deck_templates where id = $1`, [c.params.id]); if (!t) throw notFound('Modèle'); return file(await templateBytes(c.host, c.db, t), `${t.name}.pptx`, PPTX); } }),

  route({
    method: 'POST', path: '/affaires/:affairId/propositions', tag: 'Proposition', summary: 'Composer la proposition', access: { affaire: 'deck.modifier' }, body: z.object({ engine: z.enum(MODES).default('auto'), templateId: z.string().nullish(), dividers: z.enum(['auto', 'oui', 'non']).default('auto') }),
    async handler(c) {
      if (['qualification', 'analyse', 'contribution', 'staffing', 'audit'].includes(c.affair.stage)) throw conflict('La proposition se compose après l’audit, à partir des contributions validées.');
      if (await c.db.one(`select 1 from jobs where affair_id = $1 and type = 'proposition' and status in ('en_attente', 'en_cours')`, [c.affair.id])) throw conflict('Une composition est déjà en cours.');
      if (await c.db.one(`select 1 from decks where affair_id = $1 and status = 'soumis'`, [c.affair.id])) throw conflict('Une version est en cours de validation.');
      await pickTemplate(c.db, c.affair as any, c.body.templateId);
      return { jobId: await enqueue(c.db, 'proposition', c.body, { affairId: c.affair.id, userId: c.user.id }) };
    },
  }),
  route({
    method: 'GET', path: '/affaires/:affairId/propositions', tag: 'Proposition', summary: 'Lister les versions de la proposition', access: { affaire: 'deck.voir' },
    async handler(c) { const decks = await c.db.q(`select d.id, d.version, d.title, d.status, d.origin, d.created_at, d.validated_at, d.template_id, t.name as template_name, d.estimate_version_id, v.version as estimate_version, ${PERSON('u', 'author')}, (select count(*)::int from slides s where s.deck_id = d.id) as slides from decks d left join deck_templates t on t.id = d.template_id left join estimate_versions v on v.id = d.estimate_version_id left join users u on u.id = d.created_by where d.affair_id = $1 order by d.version desc`, [c.affair.id]), { input, pending, estimateId } = await outlineInput(c.db, c.affair.id); return { decks, ready: { contributions: input.contributions.length, pending, staff: input.staff.length, estimate: !!estimateId, estimateId, priced: c.affair.consultationType !== 'RFI' } }; },
  }),
  route({
    method: 'GET', path: '/affaires/:affairId/propositions/:deckId', tag: 'Proposition', summary: 'Lire une proposition et son aperçu', access: { affaire: 'deck.voir' },
    async handler(c) { const d = await deckOf(c), r = await renderDeck(c.host, c.db, d), v = d.estimateVersionId ? await c.db.one<any>(`select version, status from estimate_versions where id = $1`, [d.estimateVersionId]) : null; return { ...d, templateName: r.template.name, estimate: v, slides: r.slides, scenes: r.scenes, issues: await issuesOf(c, d, r.slides, r.scenes), logo: r.logo ? `data:image/${r.logo.ext};base64,${toBase64(r.logo.bytes)}` : null, canEdit: d.status === 'brouillon' && c.can('deck.modifier') }; },
  }),
  route({ method: 'PATCH', path: '/affaires/:affairId/propositions/:deckId', tag: 'Proposition', summary: 'Renommer ou changer de modèle', access: { affaire: 'deck.modifier' }, body: z.object({ title: z.string().trim().min(3).max(140), templateId: z.string() }).partial(), async handler(c) { const d = await editable(c), b = patchOf(c); if (b.templateId) await pickTemplate(c.db, c.affair as any, b.templateId); await c.db.update('decks', d.id, b); await journal(c.db, c.user, { action: 'modifier', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Proposition V${d.version} : ${b.templateId ? 'modèle changé' : 'titre modifié'}` }, c.requestId); } }),
  route({
    method: 'POST', path: '/affaires/:affairId/propositions/:deckId/prix', tag: 'Proposition', summary: 'Reprendre le prix du chiffrage approuvé', access: { affaire: 'deck.modifier' },
    async handler(c) {
      const d = await editable(c), { input, estimateId } = await outlineInput(c.db, c.affair.id);
      if (!estimateId) throw conflict('Aucun chiffrage approuvé.');
      // Chaque diapositive de prix est mise à jour sur place : titre et notes écrits par une personne restent, l'état antérieur rejoint l'historique. Une diapositive ajoutée à la main n'est pas retirée.
      const fresh = buildOutline(input).filter((s) => s.section === 'chiffrage'), old = (await slidesOf(c.db, d.id)).filter((s) => s.section === 'chiffrage' && s.kind !== 'intercalaire'), left = [...old], extra: typeof fresh = [];
      for (const s of fresh) {
        const k = left.findIndex((o) => o.kind === s.kind);
        if (k < 0) { extra.push(s); continue; }
        const o = left.splice(k, 1)[0]!, first = o.history[0] ?? o, notes = s.content.kind === 'prix' && JSON.stringify(first.content.notes) !== JSON.stringify(o.content.notes) ? { notes: o.content.notes } : {};
        await revise(c.db, o, { title: first.title === o.title ? s.title : o.title, content: { ...s.content, ...notes }, sources: s.sources, origin: 'regles' }, c.user);
      }
      await c.db.q(`delete from slides where id = any($1::text[])`, [left.filter((s) => s.origin !== 'humain').map((s) => s.id)]);
      if (extra.length) {
        const end = await c.db.one<any>(`select min(position) as p from slides where deck_id = $1 and kind = 'cloture'`, [d.id]), at = old.length ? old.at(-1)!.position + 1 : end?.p ?? 999;
        await c.db.q(`update slides set position = position + $2 where deck_id = $1 and position >= $3`, [d.id, extra.length, at]);
        await c.db.insert('slides', extra.map((s, i) => ({ id: newId('dia'), deckId: d.id, position: at + i, kind: s.kind, section: s.section, title: s.title, content: s.content, sources: s.sources, origin: 'regles', updatedBy: c.user.id })));
      }
      await c.db.update('decks', d.id, { estimateVersionId: estimateId });
      await journal(c.db, c.user, { action: 'actualiser', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Prix de la proposition V${d.version} repris du chiffrage approuvé V${input.estimate!.version}` }, c.requestId);
    },
  }),
  route({ method: 'POST', path: '/affaires/:affairId/propositions/:deckId/diapositives', tag: 'Proposition', summary: 'Ajouter une diapositive', access: { affaire: 'deck.modifier' }, body: z.object({ after: z.number().int().min(-1), section: sectionKey.nullable(), title: z.string().trim().min(2).max(70), content: slideContent }), async handler(c) { if (c.body.content.kind === 'prix') throw forbidden('Le prix se reprend du chiffrage approuvé, il ne se saisit pas ici.'); const d = await editable(c), id = newId('dia'), position = c.body.after + 1; await c.db.q(`update slides set position = position + 1 where deck_id = $1 and position >= $2`, [d.id, position]); await c.db.insert('slides', { id, deckId: d.id, position, kind: c.body.content.kind, section: c.body.section, title: c.body.title, content: c.body.content, origin: 'humain', updatedBy: c.user.id }); await journal(c.db, c.user, { action: 'ajouter', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Diapositive ajoutée : ${c.body.title}` }, c.requestId); return { id }; } }),
  route({
    method: 'PATCH', path: '/affaires/:affairId/propositions/:deckId/diapositives/:slideId', tag: 'Proposition', summary: 'Modifier une diapositive', access: { affaire: 'deck.modifier' }, body: z.object({ title: z.string().trim().min(2).max(90), section: sectionKey.nullable(), content: slideContent, notes: z.string().trim().max(3000).nullable() }).partial(),
    async handler(c) { const d = await editable(c), s = await slideOf(c, d.id), b = patchOf(c); if (s.kind !== 'prix' && (b.content as any)?.kind === 'prix') throw forbidden('Le prix se reprend du chiffrage approuvé, il ne se saisit pas ici.'); if (s.kind === 'prix' && b.content) { const before = (s.content as any).total, after = (b.content as any).total, sum = (b.content as any).lines?.reduce((n: number, l: any) => n + l.amount, 0); if (after !== before || Math.abs(sum - after) > 1) throw forbidden('Les montants viennent du chiffrage approuvé. Modifiez le chiffrage, puis actualisez le prix.'); } await revise(c.db, s, { ...b, ...(b.content ? { kind: (b.content as SlideContent).kind } : {}), origin: 'humain' }, c.user); await journal(c.db, c.user, { action: 'modifier', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Diapositive ${s.position + 1} modifiée : ${b.title ?? s.title}` }, c.requestId); },
  }),
  route({
    external: true, method: 'POST', path: '/affaires/:affairId/propositions/:deckId/diapositives/:slideId/regeneration', tag: 'Proposition', summary: 'Régénérer une seule diapositive', access: { affaire: 'deck.modifier' }, body: z.object({ instructions: z.string().trim().max(1500).default(''), kind: z.enum(Object.keys(SLIDE_KINDS) as [SlideContent['kind'], ...SlideContent['kind'][]]).nullish() }),
    async handler(c) {
      const d = await editable(c), s = await slideOf(c, d.id), { input } = await outlineInput(c.db, c.affair.id), ids = new Set((s.sources as any[]).map((x) => x.id));
      if (s.kind === 'prix' || s.section === 'chiffrage') throw conflict('Le prix se met à jour depuis le chiffrage approuvé.');
      const src = input.contributions.filter((x) => ids.has(x.id) || (!ids.size && x.section === s.section));
      if ((await c.host.ai.status(c.db)).ready) {
        if (!src.length) throw conflict('Cette diapositive n’est rattachée à aucune contribution.');
        const a = await affairName(c.db, c.affair.id), { data, model } = await c.host.ai.run(c.db, { purpose: 'redaction', system: DECK_SYSTEM, schema: slideSchema, effort: 'low', maxTokens: 8000, affairId: c.affair.id, userId: c.user.id, context: src.map((x) => `<contribution id="${x.id}" titre="${attr(x.title)}">\n${inert(x.content)}\n</contribution>`).join('\n'), prompt: `Client : ${a.clientName}.\nRefais cette seule diapositive.\n<actuelle>${packed({ titre: s.title, contenu: s.content })}</actuelle>\nConsignes : ${c.body.instructions || 'aucune'}${c.body.kind ? `\nForme attendue : ${c.body.kind}` : ''}` });
        await c.db.tx(async (t) => { await revise(t, s, { title: data.titre, content: data.contenu, kind: data.contenu.kind, origin: 'claude' }, c.user); await journal(t, c.user, { action: 'regenerer', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Diapositive ${s.position + 1} régénérée par Claude : ${data.titre}`, details: { modele: model, consignes: c.body.instructions } }, c.requestId); });
        return { origin: 'claude' };
      }
      if (c.body.instructions) throw conflict('Les consignes libres demandent Claude, qui n’est pas disponible. Sans consigne, la diapositive est reprise de la contribution d’origine.');
      const again = buildOutline(input).filter((x) => x.sources.some((y) => ids.has(y.id))), hit = again.find((x) => x.title === s.title) ?? again.find((x) => x.kind === s.kind) ?? again[0];
      if (!hit) throw conflict('La contribution d’origine n’est plus disponible.');
      await c.db.tx(async (t) => { await revise(t, s, { title: hit.title, content: hit.content, kind: hit.kind, origin: 'regles' }, c.user); await journal(t, c.user, { action: 'regenerer', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Diapositive ${s.position + 1} reprise de la contribution : ${hit.title}` }, c.requestId); });
      return { origin: 'regles' };
    },
  }),
  route({ method: 'POST', path: '/affaires/:affairId/propositions/:deckId/diapositives/:slideId/restauration', tag: 'Proposition', summary: 'Revenir à une révision antérieure', access: { affaire: 'deck.modifier' }, body: z.object({ revision: z.number().int().min(1) }), async handler(c) { const d = await editable(c), s = await slideOf(c, d.id), h = (s.history as any[]).find((x) => x.revision === c.body.revision); if (!h) throw notFound('Révision'); const now = s.content as any, content = s.kind === 'prix' && h.content.kind === 'prix' ? { ...h.content, lines: now.lines, total: now.total, totalLabel: now.totalLabel } : h.content; await revise(c.db, s, { title: h.title, content, kind: h.content.kind, section: h.section, origin: h.origin }, c.user); await journal(c.db, c.user, { action: 'restaurer', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Diapositive ${s.position + 1} revenue à la révision ${c.body.revision}` }, c.requestId); } }),
  route({ method: 'DELETE', path: '/affaires/:affairId/propositions/:deckId/diapositives/:slideId', tag: 'Proposition', summary: 'Retirer une diapositive', access: { affaire: 'deck.modifier' }, async handler(c) { const d = await editable(c), s = await slideOf(c, d.id); await c.db.remove('slides', s.id); await c.db.q(`update slides set position = position - 1 where deck_id = $1 and position > $2`, [d.id, s.position]); await journal(c.db, c.user, { action: 'retirer', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Diapositive retirée : ${s.title}`, details: { contenu: s.content } }, c.requestId); } }),
  route({ method: 'PUT', path: '/affaires/:affairId/propositions/:deckId/ordre', tag: 'Proposition', summary: 'Réordonner les diapositives', access: { affaire: 'deck.modifier' }, body: z.object({ ids: z.array(z.string()).min(1).max(200) }), async handler(c) { const d = await editable(c), have = (await c.db.q<any>(`select id from slides where deck_id = $1`, [d.id])).map((x) => x.id); if (have.length !== c.body.ids.length || have.some((x) => !c.body.ids.includes(x))) throw conflict('La liste des diapositives a changé. Rechargez la proposition.'); for (const [position, id] of c.body.ids.entries()) await c.db.update('slides', id, { position }); await journal(c.db, c.user, { action: 'reordonner', objectType: 'proposition', objectId: d.id, affairId: c.affair.id, summary: `Diapositives réordonnées, version ${d.version}` }, c.requestId); } }),
  route({ method: 'GET', path: '/affaires/:affairId/propositions/:deckId/fichier', tag: 'Proposition', summary: 'Exporter la présentation PowerPoint', access: { affaire: 'deck.voir' }, async handler(c) { const r = await exportDeck(c.host, c.db, await deckOf(c)); return file(r.bytes, r.name, PPTX); } }),
  route({
    method: 'POST', path: '/affaires/:affairId/propositions/:deckId/soumission', tag: 'Proposition', summary: 'Soumettre la proposition à validation', access: { affaire: 'deck.modifier' },
    async handler(c) {
      const d = await editable(c), r = await renderDeck(c.host, c.db, d), stop = (await issuesOf(c, d, r.slides, r.scenes)).filter((x) => x.level === 'bloquant');
      if (c.affair.stage !== 'proposition') throw conflict('La proposition se soumet à l’étape Proposition, une fois le chiffrage approuvé.');
      if (stop.length) throw conflict(`À corriger avant soumission : ${stop.slice(0, 3).map((x) => `${x.title}, ${x.message.toLowerCase().replace(/\.$/, '')}`).join(' ; ')}.`);
      const v = d.estimateVersionId ? await c.db.one<any>(`select totals, factors from estimate_versions where id = $1`, [d.estimateVersionId]) : null;
      await c.db.update('decks', d.id, { status: 'soumis' });
      return { id: await startApproval(c, { type: 'proposition', objectId: d.id, summary: `Version ${d.version}, ${plural(r.slides.length, 'diapositive')}`, context: { amount: v?.totals.sell ?? null, marginRate: v?.totals.marginRate ?? null, riskLevel: v ? riskOf(v.factors).level : 'faible', serviceType: c.affair.serviceType, divisionId: c.affair.divisionId, activityIds: [], ownerId: c.affair.ownerId } }) };
    },
  }),
  route({ method: 'POST', path: '/affaires/:affairId/propositions/:deckId/reouverture', tag: 'Proposition', summary: 'Rouvrir une proposition validée', access: { affaire: 'deck.modifier' }, body: z.object({ reason: z.string().trim().min(8, 'indiquez le motif').max(500) }), async handler(c) { const d = await deckOf(c); if (d.status !== 'valide') throw conflict('Seule une proposition validée se rouvre.'); if (c.affair.submittedAt) throw conflict('L’offre est déjà remise : la version envoyée reste figée.'); const id = newId('prp'), version = ((await c.db.one<any>(`select max(version) as n from decks where affair_id = $1`, [c.affair.id]))!.n as number) + 1; await c.db.insert('decks', { id, affairId: c.affair.id, version, templateId: d.templateId, title: d.title, estimateVersionId: d.estimateVersionId, origin: d.origin, createdBy: c.user.id }); await c.db.insert('slides', (await c.db.q<any>(`select * from slides where deck_id = $1 order by position`, [d.id])).map((s) => ({ ...s, id: newId('dia'), deckId: id }))); await journal(c.db, c.user, { action: 'rouvrir', objectType: 'proposition', objectId: id, affairId: c.affair.id, summary: `Version ${version} ouverte à partir de la version validée ${d.version}`, details: c.body }, c.requestId); return { id }; } }),
];
const toBase64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

effects.proposition = async (c, a, outcome) => {
  const { db, host, user } = c, d = (await db.one<any>(`select * from decks where id = $1`, [a.objectId]))!;
  if (outcome !== 'approuve') { await db.update('decks', d.id, { status: 'brouillon' }); return; }
  await db.q(`update decks set status = 'remplace' where affair_id = $1 and id <> $2 and status <> 'remplace'`, [d.affairId, d.id]);
  await db.update('decks', d.id, { status: 'valide', validatedBy: user.id, validatedAt: new Date().toISOString() });
  await completeGate(db, d.affairId, 'proposition', user.id);
  await db.q(`update tasks set status = 'validee', progress = 100, completed_at = now(), validated_at = now(), validated_by = $2, updated_at = now() where affair_id = $1 and family = 'Proposition' and kind = 'tache' and status not in ('validee', 'annulee')`, [d.affairId, user.id]);
  const r = await exportDeck(host, db, d), old = await db.one<any>(`select id, current_version from documents where affair_id = $1 and kind = 'proposition' and deleted_at is null order by created_at limit 1`, [d.affairId]), documentId = old?.id ?? newId('doc'), version = (old?.currentVersion ?? 0) + 1;
  if (old) await db.update('documents', old.id, { currentVersion: version }); else await db.insert('documents', { id: documentId, scope: 'affaire', affairId: d.affairId, kind: 'proposition', name: 'Proposition validée', currentVersion: version, createdBy: user.id });
  await storeVersion({ db, host, userId: user.id }, { documentId, version, fileName: r.name, bytes: r.bytes });
};
