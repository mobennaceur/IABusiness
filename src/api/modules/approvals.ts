/** Circuits de validation. Les règles de choix et les valideurs sont explicites ; aucun modèle d'IA n'intervient ici. */
import { z } from 'zod';
import { APPROVAL_OBJECTS, APPROVAL_STATUSES, RESOLVERS, SERVICE_TYPES, type ApprovalObject, type Resolver } from '@shared/domain.ts';
import { euros, pct, plural } from '@shared/format.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { notify } from '../kernel/notify.ts';
import { route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { PERSON } from './common.ts';

export interface ApprovalContext { amount?: number | null; marginRate?: number | null; serviceType: string; divisionId: string | null; riskLevel?: 'faible' | 'moyen' | 'eleve'; complexity?: number; activityIds: string[]; ownerId: string }
interface Conditions { minAmount?: number; maxAmount?: number; serviceTypes?: string[]; divisionIds?: string[]; riskLevels?: string[]; maxMarginRate?: number; minComplexity?: number; anyOf?: Conditions }
const checks = (c: Conditions, x: ApprovalContext): boolean[] => [
  ...(c.minAmount !== undefined ? [(x.amount ?? 0) >= c.minAmount] : []), ...(c.maxAmount !== undefined ? [(x.amount ?? 0) <= c.maxAmount] : []), ...(c.serviceTypes?.length ? [c.serviceTypes.includes(x.serviceType)] : []), ...(c.divisionIds?.length ? [!!x.divisionId && c.divisionIds.includes(x.divisionId)] : []),
  ...(c.riskLevels?.length ? [!!x.riskLevel && c.riskLevels.includes(x.riskLevel)] : []), ...(c.maxMarginRate !== undefined ? [x.marginRate !== null && x.marginRate !== undefined && x.marginRate < c.maxMarginRate] : []), ...(c.minComplexity !== undefined ? [(x.complexity ?? 0) >= c.minComplexity] : []),
];
export const matches = (c: Conditions, x: ApprovalContext): boolean => checks(c, x).every(Boolean) && (!c.anyOf || !checks(c.anyOf, x).length || checks(c.anyOf, x).some(Boolean));
/** Motifs lisibles du choix d'un circuit. */
export function reasons(c: Conditions, x: ApprovalContext): string[] {
  const out: string[] = [], one = (k: Conditions) => {
    if (k.minAmount !== undefined && (x.amount ?? 0) >= k.minAmount) out.push(`montant de ${euros(x.amount)}, au-delà de ${euros(k.minAmount)}`);
    if (k.maxAmount !== undefined && (x.amount ?? 0) <= k.maxAmount) out.push(`montant de ${euros(x.amount)}, sous ${euros(k.maxAmount)}`);
    if (k.serviceTypes?.includes(x.serviceType)) out.push(`offre en ${(SERVICE_TYPES as any)[x.serviceType].toLowerCase()}`);
    if (k.riskLevels?.includes(x.riskLevel ?? '')) out.push(`niveau de risque ${x.riskLevel === 'eleve' ? 'élevé' : x.riskLevel}`);
    if (k.maxMarginRate !== undefined && x.marginRate !== null && x.marginRate !== undefined && x.marginRate < k.maxMarginRate) out.push(`marge de ${pct(x.marginRate, 1)}, sous ${pct(k.maxMarginRate)}`);
    if (k.minComplexity !== undefined && (x.complexity ?? 0) >= k.minComplexity) out.push('complexité élevée');
  };
  one(c); if (c.anyOf) one(c.anyOf);
  return out.length ? out : ['circuit appliqué par défaut'];
}
export async function pickPolicy(db: Db, type: ApprovalObject, x: ApprovalContext): Promise<any> {
  const p = (await db.q<any>(`select * from approval_policies where object_type = $1 and active order by position`, [type])).find((q) => matches(q.conditions, x));
  if (!p) throw conflict(`Aucun circuit de validation actif ne s’applique (${APPROVAL_OBJECTS[type].toLowerCase()}). Vérifiez l’administration.`);
  return p;
}
const withRole = async (db: Db, key: string) => (await db.q<any>(`select u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.key = $1 and u.active`, [key])).map((x) => x.id as string);
interface PlannedStep { position: number; label: string; resolver: Resolver; approverIds: string[] }
/** Désigne les valideurs. Le demandeur est toujours exclu : personne n'approuve sa propre demande. */
export async function planSteps(db: Db, policy: any, x: ApprovalContext, requester: string): Promise<PlannedStep[]> {
  const out: PlannedStep[] = [];
  for (const [i, s] of (policy.steps as { label: string; resolver: Resolver }[]).entries()) {
    const position = i + 1, push = (label: string, ids: (string | null | undefined)[]) => { const approverIds = [...new Set(ids.filter((y): y is string => !!y && y !== requester))]; if (approverIds.length) out.push({ position, label, resolver: s.resolver, approverIds }); return approverIds.length; };
    if (s.resolver === 'responsable_activite') {
      const acts = x.activityIds.length ? await db.q<any>(`select a.name, u.id as lead_id, w.id as director_id from activities a left join users u on u.id = a.lead_id and u.active left join divisions v on v.id = a.division_id left join users w on w.id = v.director_id and w.active where a.id = any($1::text[]) order by a.position`, [x.activityIds]) : [];
      // Une activité sans responsable, ou dont le responsable est le demandeur, remonte à son directeur, puis à la direction commerciale : ses charges sont toujours relues par quelqu'un.
      const led = (y: any) => y.leadId && y.leadId !== requester, names = (l: any[]) => l.map((y) => y.name).join(', ');
      for (const [lead, list] of Map.groupBy(acts.filter(led), (y) => y.leadId as string)) push(`${s.label} : ${names(list)}`, [lead]);
      for (const [boss, list] of Map.groupBy(acts.filter((y) => !led(y)), (y) => (y.directorId as string | null) ?? '')) if (!push(`${s.label} : ${names(list)}, exercée par le directeur de division`, [boss]) && !push(`${s.label} : ${names(list)}, exercée par la direction commerciale`, await withRole(db, 'direction_commerciale'))) throw conflict(`Aucun valideur disponible pour ${names(list)} : désignez un responsable d’activité.`);
      continue;
    }
    const ids = s.resolver === 'directeur_division' ? [(await db.one<any>(`select d.director_id from divisions d join users u on u.id = d.director_id where d.id = $1 and u.active`, [x.divisionId]))?.directorId] : s.resolver === 'commercial' ? [x.ownerId] : await withRole(db, s.resolver);
    // Le demandeur est le seul titulaire du rôle : la décision remonte à la direction commerciale plutôt que de disparaître.
    if (!push(s.label, ids) && !push(`${s.label}, exercée par la direction commerciale`, await withRole(db, 'direction_commerciale'))) throw conflict(`Aucun valideur disponible pour « ${s.label} » (${RESOLVERS[s.resolver].toLowerCase()}).`);
  }
  if (!out.length) throw conflict('Ce circuit ne désigne aucun valideur.');
  return out;
}
export async function startApproval(c: Ctx<any, any>, o: { type: ApprovalObject; objectId: string; context: ApprovalContext; summary: string }): Promise<string> {
  const { db } = c, policy = await pickPolicy(db, o.type, o.context), steps = await planSteps(db, policy, o.context, c.user.id), id = newId('val'), first = Math.min(...steps.map((s) => s.position));
  await db.q(`update approvals set status = 'annule', finished_at = now() where object_type = $1 and object_id = $2 and status = 'en_cours'`, [o.type, o.objectId]);
  await db.insert('approvals', { id, objectType: o.type, objectId: o.objectId, affairId: c.affair.id, policyId: policy.id, policyName: policy.name, context: { ...o.context, motifs: reasons(policy.conditions, o.context), resume: o.summary }, startedBy: c.user.id });
  await db.insert('approval_steps', steps.map((s) => ({ id: newId('vst'), approvalId: id, ...s, status: s.position === first ? 'a_decider' : 'en_attente', openedAt: s.position === first ? new Date().toISOString() : null })));
  await notify(db, steps.filter((s) => s.position === first).flatMap((s) => s.approverIds), { kind: 'validation', title: `${APPROVAL_OBJECTS[o.type]} à valider sur ${c.affair.reference}`, body: o.summary, link: `/validations?demande=${id}`, affairId: c.affair.id }, c.user.id);
  await journal(db, c.user, { action: 'soumettre', objectType: o.type, objectId: o.objectId, affairId: c.affair.id, summary: `${APPROVAL_OBJECTS[o.type]} soumis au circuit « ${policy.name} »`, details: { motifs: reasons(policy.conditions, o.context), etapes: steps.map((s) => s.label) } }, c.requestId);
  return id;
}

export type Outcome = 'approuve' | 'refuse' | 'a_corriger';
type Effect = (c: { db: Db; host: Host; user: Ctx['user']; requestId: string }, a: any, outcome: Outcome, comment: string | null) => Promise<void>;
/** Conséquence métier d'une décision, enregistrée par chaque module. */
export const effects: Partial<Record<ApprovalObject, Effect>> = {};

const LIST = `select a.id, a.object_type, a.object_id, a.affair_id, a.policy_name, a.context, a.status, a.started_at, a.finished_at, ${PERSON('u', 'requester')}, jsonb_build_object('id', f.id, 'reference', f.reference, 'name', f.name, 'client', cl.name, 'dueAt', f.due_at, 'serviceType', f.service_type) as affair,
  (select jsonb_agg(jsonb_build_object('id', s.id, 'position', s.position, 'label', s.label, 'resolver', s.resolver, 'status', s.status, 'comment', s.comment, 'decidedAt', s.decided_at, 'openedAt', s.opened_at, 'approverIds', s.approver_ids, 'approvers', (select jsonb_agg(jsonb_build_object('id', x.id, 'firstName', x.first_name, 'lastName', x.last_name) order by x.last_name) from users x where x.id = any(s.approver_ids)), 'decidedBy', (select jsonb_build_object('id', x.id, 'firstName', x.first_name, 'lastName', x.last_name) from users x where x.id = s.decided_by)) order by s.position, s.label) from approval_steps s where s.approval_id = a.id) as steps
  from approvals a join affairs f on f.id = a.affair_id join clients cl on cl.id = f.client_id left join users u on u.id = a.started_by`;
/** Le coût et la marge ne sont montrés qu'à qui peut les voir. */
const redact = (c: Ctx, rows: any[]) => rows.map((r) => (c.user.permissions.has('chiffrage.couts.voir') ? r : { ...r, context: { ...r.context, marginRate: undefined, motifs: (r.context.motifs ?? []).filter((m: string) => !m.startsWith('marge')) } }));

export const approvalRoutes: Route[] = [
  route({
    method: 'GET', path: '/validations', tag: 'Validation', summary: 'Demandes à décider, en cours et passées', access: 'connecte', query: z.object({ vue: z.enum(['a_decider', 'demandees', 'traitees']).default('a_decider') }),
    async handler(c) {
      const w = c.query.vue === 'a_decider' ? `a.status = 'en_cours' and exists (select 1 from approval_steps s where s.approval_id = a.id and s.status = 'a_decider' and $1 = any(s.approver_ids))` : c.query.vue === 'demandees' ? `a.started_by = $1` : `exists (select 1 from approval_steps s where s.approval_id = a.id and s.decided_by = $1)`;
      return redact(c, await c.db.q(`${LIST} where ${w} order by a.status = 'en_cours' desc, a.started_at desc limit 100`, [c.user.id]));
    },
  }),
  route({ method: 'GET', path: '/affaires/:affairId/validations', tag: 'Validation', summary: 'Historique des validations de l’affaire', access: { affaire: 'lecture' }, handler: async (c) => redact(c, (await c.db.q<any>(`${LIST} where a.affair_id = $1 order by a.started_at desc`, [c.affair.id])).filter((a) => (a.objectType !== 'chiffrage' || c.can('chiffrage.voir')) && (a.objectType !== 'staffing' || c.can('staffing.voir')))) }),
  route({
    method: 'POST', path: '/validations/:stepId/decision', tag: 'Validation', summary: 'Approuver, refuser ou demander une correction', access: 'connecte', body: z.object({ decision: z.enum(['approuve', 'refuse', 'a_corriger']), comment: z.string().trim().max(2000).optional() }),
    async handler(c) {
      const s = await c.db.one<any>(`select s.*, a.status as approval_status, a.object_type, a.object_id, a.affair_id, a.started_by from approval_steps s join approvals a on a.id = s.approval_id where s.id = $1 for update of s, a`, [c.params.stepId]);
      if (!s || !s.approverIds.includes(c.user.id)) throw notFound('Demande de validation');
      if (s.startedBy === c.user.id) throw forbidden('Vous ne pouvez pas décider de votre propre demande.');
      if (s.approvalStatus !== 'en_cours' || s.status !== 'a_decider') throw conflict('Cette étape a déjà été traitée.');
      const need = s.objectType === 'chiffrage' ? 'chiffrage.valider' : s.objectType === 'proposition' ? 'deck.valider' : null;
      if (need && !c.user.permissions.has(need)) throw forbidden('Votre rôle ne comporte plus le droit de valider cet objet.');
      const { decision, comment } = c.body, now = new Date().toISOString();
      if (decision !== 'approuve' && (!comment || comment.length < 5)) throw invalid('Motivez votre décision : le demandeur en a besoin pour corriger.');
      await c.db.update('approval_steps', s.id, { status: decision, comment: comment ?? null, decidedBy: c.user.id, decidedAt: now });
      const a = (await c.db.one<any>(`select a.*, f.reference, f.owner_id, f.name as affair_name from approvals a join affairs f on f.id = a.affair_id where a.id = $1`, [s.approvalId]))!, link = `/affaires/${a.affairId}/validation`;
      await journal(c.db, c.user, { action: decision, objectType: s.objectType, objectId: s.objectId, affairId: s.affairId, summary: `${s.label} : ${APPROVAL_STATUSES[decision as Outcome].toLowerCase()}`, details: { commentaire: comment } }, c.requestId);
      const finish = async (outcome: Outcome) => {
        await c.db.update('approvals', a.id, { status: outcome, finishedAt: now });
        await c.db.q(`update approval_steps set status = 'sans_objet' where approval_id = $1 and status in ('en_attente', 'a_decider')`, [a.id]);
        await effects[s.objectType as ApprovalObject]?.(c, a, outcome, comment ?? null);
        await notify(c.db, [a.startedBy, a.ownerId], { kind: 'validation', title: `${APPROVAL_OBJECTS[s.objectType as ApprovalObject]} ${APPROVAL_STATUSES[outcome].toLowerCase()} sur ${a.reference}`, body: comment ?? a.affairName, link, affairId: a.affairId }, c.user.id);
      };
      if (decision !== 'approuve') { await finish(decision); return { status: decision }; }
      if (await c.db.one(`select 1 from approval_steps where approval_id = $1 and position = $2 and status = 'a_decider'`, [a.id, s.position])) return { status: 'en_cours' };
      const next = await c.db.q<any>(`update approval_steps set status = 'a_decider', opened_at = now() where approval_id = $1 and position = (select min(position) from approval_steps where approval_id = $1 and status = 'en_attente') returning approver_ids`, [a.id]);
      if (next.length) { await notify(c.db, next.flatMap((x) => x.approverIds), { kind: 'validation', title: `${APPROVAL_OBJECTS[s.objectType as ApprovalObject]} à valider sur ${a.reference}`, body: a.context.resume, link: `/validations?demande=${a.id}`, affairId: a.affairId }, c.user.id); return { status: 'en_cours' }; }
      await finish('approuve');
      return { status: 'approuve' };
    },
  }),
  route({
    method: 'POST', path: '/affaires/:affairId/staffing/soumission', tag: 'Validation', summary: 'Soumettre la shortlist à validation', access: { affaire: 'staffing.gerer' },
    async handler(c) {
      const rows = await c.db.q<any>(`select x.id, x.mission_id, m.title, k.first_name, k.last_name, k.availability from candidacies x join missions m on m.id = x.mission_id join consultants k on k.id = x.consultant_id where x.affair_id = $1 and x.status = 'shortlist'`, [c.affair.id]);
      if (!rows.length) throw invalid('Aucun profil en shortlist.');
      const unsure = rows.filter((r) => r.availability !== 'confirmee');
      if (unsure.length) throw conflict(`Disponibilité à confirmer avant soumission : ${unsure.map((r) => `${r.firstName} ${r.lastName}`).join(', ')}.`);
      const acts = (await c.db.q<any>(`select distinct activity_id from tasks where affair_id = $1 and activity_id is not null and family in ('Recherche de profils', 'Disponibilité')`, [c.affair.id])).map((x) => x.activityId), activityIds = acts.length ? acts : (await c.db.q<any>(`select id from activities where division_id = $1 order by position limit 1`, [c.affair.divisionId])).map((x) => x.id);
      const id = await startApproval(c, { type: 'staffing', objectId: c.affair.id, summary: `${plural(rows.length, 'profil')} : ${rows.map((r) => `${r.firstName} ${r.lastName}`).join(', ')}`, context: { serviceType: c.affair.serviceType, divisionId: c.affair.divisionId, activityIds, ownerId: c.affair.ownerId } });
      await c.db.q(`update candidacies set status = 'en_validation' where affair_id = $1 and status = 'shortlist'`, [c.affair.id]);
      return { id };
    },
  }),
];
effects.staffing = async (c, a, outcome) => { await c.db.q(`update candidacies set status = $2 where affair_id = $1 and status = 'en_validation'`, [a.affairId, outcome === 'approuve' ? 'valide' : 'shortlist']); };
