/** Gestes communs aux scénarios : chaque appel passe par l'API, avec le compte de la personne concernée. */
import { writeDocx } from '@engine/documents/docx-writer.ts';
import { addDays, nextBusinessDay, parisToIso, today, type Day } from '@shared/dates.ts';
import type { Client } from '../src/api/client.ts';
import type { Bench } from './banc.ts';
import { saintAubrac } from './fixtures/saint-aubrac.ts';

export const RULES = { engine: 'regles' },
  biz = (n: number): Day => nextBusinessDay(addDays(today(), n));
export const filesOf = async (client: string, docs: { fileName: string; title: string; blocks: any[] }[]) =>
  Promise.all(docs.map(async (d) => new File([(await writeDocx(d.blocks, { title: d.title, author: client })) as BlobPart], d.fileName)));
export const form = (files: File[], field = 'fichiers') => {
  const f = new FormData();
  for (const x of files) f.append(field, x);
  return f;
};
export const tenderDates = () => ({ questions: biz(12), due: biz(30), defense: biz(45), start: biz(75), live: biz(240) });

/** Dépose le dossier de Saint-Aubrac et crée l'affaire avec ce que la lecture en a relevé. */
export async function openTender(b: Bench, owner = 'Roussel') {
  const c = await b.as(owner),
    d = tenderDates(),
    files = await filesOf('Ville de Saint-Aubrac', saintAubrac(d)),
    read = await c.upload<any>('/lecture-consultation', form(files));
  const client = read.client ?? (await c.post('/clients', { name: read.hints.clientName }));
  const a = await c.post<any>('/affaires', {
    name: read.hints.name,
    clientId: client.id,
    consultationRef: read.hints.reference,
    consultationType: read.hints.consultationType,
    serviceType: read.hints.serviceType,
    receivedOn: today(),
    questionsDueOn: read.hints.questionsDay,
    dueAt: parisToIso(read.hints.dueDay, read.hints.dueTime),
    defenseOn: read.hints.defenseDay,
    estimatedBudget: read.hints.budget,
  });
  await c.upload(`/affaires/${a.id}/documents`, form(files));
  await b.idle();
  return { id: a.id as string, reference: a.reference as string, c, d, read, clientId: client.id as string };
}
/** Ouvre une affaire à partir d'un texte : de quoi éprouver une phrase de cahier des charges de bout en bout. */
export const textFile = (text: string, name = 'cahier-des-charges.txt') => new File([text], name, { type: 'text/plain' });
export async function openText(
  b: Bench,
  owner: string,
  o: { name: string; client: string; service: string; text: string; division?: string; fileName?: string },
) {
  const c = await b.as(owner),
    known = (await c.get<any[]>('/clients')).find((x) => x.name === o.client) ?? (await c.post<any>('/clients', { name: o.client })),
    division = o.division ? (await b.db.one<any>(`select id from divisions where code = $1`, [o.division]))!.id : undefined;
  const a = await c.post<any>('/affaires', {
    name: o.name,
    clientId: known.id,
    consultationType: 'RFP',
    serviceType: o.service,
    dueAt: parisToIso(biz(60)),
    ...(division ? { divisionId: division } : {}),
  });
  await c.upload(`/affaires/${a.id}/documents`, form([textFile(o.text, o.fileName)]));
  await b.idle();
  return { id: a.id as string, c };
}
/** Lance un chiffrage par le moteur de règles et rend la dernière version, lignes comprises. */
export async function price(b: Bench, c: Client, id: string, body: object = {}): Promise<any> {
  await c.post(`/affaires/${id}/chiffrages`, { ...RULES, ...body });
  await b.idle();
  return c.get<any>(`/affaires/${id}/chiffrages/${(await c.get<any[]>(`/affaires/${id}/chiffrages`))[0].id}`);
}
export const to = (c: Client, id: string, stage: string, more: object = {}) => c.post(`/affaires/${id}/etape`, { to: stage, ...more });
export async function analyse(b: Bench, c: Client, id: string) {
  await c.post(`/affaires/${id}/decision`, { decision: 'go', reason: 'Compétences réunies et délai tenable.' });
  await to(c, id, 'analyse');
  await c.post(`/affaires/${id}/analyses`, RULES);
  await b.idle();
  const findings = await c.get<any[]>(`/affaires/${id}/constats`);
  await c.post(`/affaires/${id}/constats/revue`, { ids: findings.map((f: any) => f.id), status: 'accepte' });
  return findings;
}
/** Garde les tâches générées : leurs responsables les voient alors. */
export async function keepAll(c: Client, id: string) {
  const raw = (await c.get<any>(`/affaires/${id}/taches`)).tasks.filter((t: any) => t.review === 'a_revoir');
  if (raw.length) await c.post(`/affaires/${id}/plan/relecture`, { ids: raw.map((t: any) => t.id), decision: 'garder' });
}
/** Plan généré, relu, tâches réparties par les responsables d'activité, contributions écrites puis validées. */
export async function contribute(b: Bench, c: Client, id: string, text: (d: any, t: any) => string) {
  await to(c, id, 'contribution');
  await c.post(`/affaires/${id}/plan`, { ...RULES, mode: 'creer' });
  await b.idle();
  await keepAll(c, id);
  const { tasks } = await c.get<any>(`/affaires/${id}/taches`),
    acts = await b.db.q<any>(`select a.id, u.last_name from activities a join users u on u.id = a.lead_id`),
    leads = new Map(acts.map((x) => [x.id, x.lastName as string])),
    names = new Map(b.people.map((p) => [p.id, p.lastName as string]));
  const work = tasks.filter((t: any) => t.kind === 'tache' && !['Chiffrage', 'Proposition'].includes(t.family));
  for (const t of work) {
    const lead = t.activityId ? await b.as(leads.get(t.activityId)!) : c,
      writer = await b.as(names.get(t.assigneeId ?? t.assignee?.id)!);
    for (const d of t.deliverables) {
      await writer.post(`/affaires/${id}/livrables/${d.id}/versions`, { content: text(d, t), submit: true });
      await lead.post(`/affaires/${id}/livrables/${d.id}/decision`, { accept: true });
    }
    await writer.patch(`/affaires/${id}/taches/${t.id}`, {
      spentDays: t.effortDays ?? 1,
      acceptance: t.acceptance.map((k: any) => ({ ...k, done: true })),
    });
    await lead.post(`/affaires/${id}/taches/${t.id}/statut`, { status: 'validee' });
  }
  return { tasks: tasks as any[], work: work as any[] };
}
export async function gate(c: Client, id: string, key: string) {
  const { tasks } = await c.get<any>(`/affaires/${id}/taches`),
    g = tasks.find((t: any) => t.gate === key);
  if (g) await c.post(`/affaires/${id}/taches/${g.id}/statut`, { status: 'validee' });
}
export async function audit(b: Bench, c: Client, id: string, chief: string) {
  const { id: auditId } = await c.post<any>(`/affaires/${id}/audits`, RULES);
  await b.idle();
  const r = await c.get<any>(`/affaires/${id}/audits`),
    boss = await b.as(chief);
  for (const f of r.findings)
    await (f.severity === 'bloquante' ? boss : c).post(`/affaires/${id}/audits/${auditId}/recommandations/${f.id}`, {
      status: 'traitee',
      note: 'Corrigé dans la contribution, relu avec son auteur.',
    });
  await c.post(`/affaires/${id}/audits/${auditId}/cloture`);
  return r as any;
}
/** Chaque valideur désigné décide, dans l'ordre du circuit. Renvoie les étapes franchies. */
export async function approve(b: Bench, affairId: string, limit = 99): Promise<{ label: string; by: string }[]> {
  const out: { label: string; by: string }[] = [],
    names = new Map(b.people.map((p) => [p.id, p.lastName as string]));
  while (out.length < limit) {
    const s = await b.db.one<any>(
      `select s.id, s.label, s.approver_ids from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1 and a.status = 'en_cours' and s.status = 'a_decider' order by s.position, s.label limit 1`,
      [affairId],
    );
    if (!s) break;
    const by = names.get(s.approverIds[0])!;
    await (await b.as(by)).post(`/validations/${s.id}/decision`, { decision: 'approuve', comment: 'Conforme.' });
    out.push({ label: s.label, by });
  }
  return out;
}
export const REX = {
  motif: 'Note technique la plus haute, prix second.',
  pertinence_chiffrage: 4,
  ecart_charges: 'Réponse : 3 jours de plus que prévu sur la reprise de données.',
  difficultes: 'Contrôle de la qualité des données de reprise trop tardif',
  coordination: 'Point quotidien de quinze minutes la dernière semaine.',
  points_forts: 'Démonstration du parcours famille sur téléphone\nPlan de reprise chiffré par lot de familles',
  points_faibles: 'Références de collectivités trop peu détaillées\nRien à signaler d’autre',
  erreurs: 'Attendre la réponse du client pour dimensionner la reprise des données familles',
  bonnes_pratiques: 'Demander un extrait anonymisé des données familles avant de chiffrer la reprise',
  recommandations: 'Prévoir deux répétitions de reprise avant l’ouverture du portail aux familles',
};
