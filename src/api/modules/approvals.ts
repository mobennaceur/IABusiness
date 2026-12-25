/** Circuits de validation. Les règles de choix et les valideurs sont explicites ; aucun modèle d'IA n'intervient ici. */
import { z } from 'zod';
import { APPROVAL_OBJECTS, APPROVAL_STATUSES, RESOLVERS, SERVICE_TYPES, type ApprovalObject, type Resolver } from '@shared/domain.ts';
import type { ApprovalRule } from '@shared/workflow.ts';
import { formatDay } from '@shared/dates.ts';
import { euros, pct, plural } from '@shared/format.ts';
import type { Permission } from '@shared/permissions.ts';
import { rightsOn } from '../kernel/access.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { journal, type Actor } from '../kernel/journal.ts';
import { demand, notify, settle } from '../kernel/notify.ts';
import { redact, seesOf } from '../kernel/redact.ts';
import { route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { PERSON } from './common.ts';
import { followDocument } from './lifecycle.ts';

export interface ApprovalContext {
  /** Candidatures soumises : la décision ne porte que sur elles. */ candidacyIds?: string[];
  amount?: number | null;
  marginRate?: number | null;
  serviceType: string;
  divisionId: string | null;
  riskLevel?: 'faible' | 'moyen' | 'eleve';
  complexity?: number;
  activityIds: string[];
  ownerId: string;
}
interface Conditions {
  minAmount?: number;
  maxAmount?: number;
  serviceTypes?: string[];
  divisionIds?: string[];
  riskLevels?: string[];
  maxMarginRate?: number;
  minComplexity?: number;
  anyOf?: Conditions;
}
const checks = (c: Conditions, x: ApprovalContext): boolean[] => [
  ...(c.minAmount !== undefined ? [(x.amount ?? 0) >= c.minAmount] : []),
  ...(c.maxAmount !== undefined ? [(x.amount ?? 0) <= c.maxAmount] : []),
  ...(c.serviceTypes?.length ? [c.serviceTypes.includes(x.serviceType)] : []),
  ...(c.divisionIds?.length ? [!!x.divisionId && c.divisionIds.includes(x.divisionId)] : []),
  ...(c.riskLevels?.length ? [!!x.riskLevel && c.riskLevels.includes(x.riskLevel)] : []),
  ...(c.maxMarginRate !== undefined ? [x.marginRate !== null && x.marginRate !== undefined && x.marginRate < c.maxMarginRate] : []),
  ...(c.minComplexity !== undefined ? [(x.complexity ?? 0) >= c.minComplexity] : []),
];
export const matches = (c: Conditions, x: ApprovalContext): boolean =>
  checks(c, x).every(Boolean) && (!c.anyOf || !checks(c.anyOf, x).length || checks(c.anyOf, x).some(Boolean));
/** Motifs lisibles du choix d'un circuit. */
export function reasons(c: Conditions, x: ApprovalContext): string[] {
  const out: string[] = [],
    one = (k: Conditions) => {
      if (k.minAmount !== undefined && (x.amount ?? 0) >= k.minAmount) out.push(`montant de ${euros(x.amount)}, au-delà de ${euros(k.minAmount)}`);
      if (k.maxAmount !== undefined && (x.amount ?? 0) <= k.maxAmount) out.push(`montant de ${euros(x.amount)}, sous ${euros(k.maxAmount)}`);
      if (k.serviceTypes?.includes(x.serviceType)) out.push(`offre en ${(SERVICE_TYPES as any)[x.serviceType].toLowerCase()}`);
      if (k.riskLevels?.includes(x.riskLevel ?? '')) out.push(`niveau de risque ${x.riskLevel === 'eleve' ? 'élevé' : x.riskLevel}`);
      if (k.maxMarginRate !== undefined && x.marginRate !== null && x.marginRate !== undefined && x.marginRate < k.maxMarginRate)
        out.push(`marge de ${pct(x.marginRate, 1)}, sous ${pct(k.maxMarginRate)}`);
      if (k.minComplexity !== undefined && (x.complexity ?? 0) >= k.minComplexity) out.push('complexité élevée');
    };
  one(c);
  if (c.anyOf) one(c.anyOf);
  return out.length ? out : ['circuit appliqué par défaut'];
}
export async function pickPolicy(db: Db, type: ApprovalObject, x: ApprovalContext): Promise<any> {
  const p = (await db.q<any>(`select * from approval_policies where object_type = $1 and active order by position`, [type])).find((q) =>
    matches(q.conditions, x),
  );
  if (!p) throw conflict(`Aucun circuit de validation actif ne s’applique (${APPROVAL_OBJECTS[type].toLowerCase()}). Vérifiez l’administration.`);
  return p;
}
/** Droit exigé pour décider. Un circuit ne désigne que des personnes actives qui le portent : une demande confiée à quelqu'un d'autre ne trouverait jamais sa décision. */
const NEED: Record<ApprovalObject, Permission | null> = { chiffrage: 'chiffrage.valider', proposition: 'deck.valider', staffing: null, etape: null };
const deciders = async (db: Db, type: ApprovalObject | undefined): Promise<Set<string>> => {
  const need = type ? NEED[type] : null;
  return new Set(
    (
      await db.q<any>(
        need
          ? `select distinct u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and '${need}' = any(r.permissions)`
          : `select id from users where active`,
      )
    ).map((x) => x.id as string),
  );
};
const withRole = async (db: Db, key: string) =>
  (
    await db.q<any>(
      `select u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.key = $1 and u.active`,
      [key],
    )
  ).map((x) => x.id as string);
interface PlannedStep {
  position: number;
  label: string;
  resolver: Resolver;
  approverIds: string[];
}
/** Une étape sans valideur possible remonte. L'ordre évite, autant que possible, de confier deux étapes à la même personne. */
const ESCALATION: [string, string][] = [
  ['direction_commerciale', 'la direction commerciale'],
  ['autorite_financiere', 'l’autorité financière'],
  ['directeur_division', 'un directeur de division'],
];
/** Désigne les valideurs. Le demandeur est toujours exclu : personne n'approuve sa propre demande. */
export async function planSteps(db: Db, policy: any, x: ApprovalContext, requester: string): Promise<PlannedStep[]> {
  const out: PlannedStep[] = [],
    all = policy.steps as { label: string; resolver: Resolver }[],
    holders = new Map<string, string[]>();
  const able = await deciders(db, policy.objectType),
    ok = (y: string | null | undefined): y is string => !!y && y !== requester && able.has(y);
  const role = async (key: string) => holders.get(key) ?? holders.set(key, (await withRole(db, key)).filter(ok)).get(key)!;
  const direct = async (s: { resolver: Resolver }): Promise<string[]> =>
    (s.resolver === 'directeur_division'
      ? [
          (
            await db.one<any>(`select d.director_id from divisions d join users u on u.id = d.director_id where d.id = $1 and u.active`, [
              x.divisionId,
            ])
          )?.directorId,
        ]
      : s.resolver === 'commercial'
        ? [x.ownerId]
        : s.resolver === 'responsable_activite'
          ? []
          : s.resolver.startsWith('user:')
            ? [s.resolver.slice(5)]
            : await role(s.resolver.replace(/^role:/, ''))
    ).filter(ok);
  // Personnes déjà seules à décider d'une autre étape : elles ne sont choisies pour une étape remontée qu'à défaut.
  const alone = new Set<string>();
  for (const s of all) {
    const ids = await direct(s);
    if (ids.length === 1) alone.add(ids[0]!);
  }
  const escalate = async (label: string, position: number, resolver: Resolver): Promise<boolean> => {
    const options = [];
    for (const [key, name] of ESCALATION) {
      const ids = await role(key);
      if (ids.length) options.push({ name, ids, free: ids.filter((y) => !alone.has(y)) });
    }
    const best = options.find((o) => o.free.length) ?? options[0];
    if (!best) return false;
    out.push({ position, label: `${label}, exercée par ${best.name}`, resolver, approverIds: best.free.length ? best.free : best.ids });
    return true;
  };
  for (const [i, s] of all.entries()) {
    const position = i + 1,
      push = (label: string, ids: (string | null | undefined)[]) => {
        const approverIds = [...new Set(ids.filter(ok))];
        if (approverIds.length) out.push({ position, label, resolver: s.resolver, approverIds });
        return approverIds.length;
      };
    if (s.resolver === 'responsable_activite') {
      const acts = x.activityIds.length
        ? await db.q<any>(
            `select a.name, u.id as lead_id, w.id as director_id from activities a left join users u on u.id = a.lead_id and u.active left join divisions v on v.id = a.division_id left join users w on w.id = v.director_id and w.active where a.id = any($1::text[]) order by a.position`,
            [x.activityIds],
          )
        : [];
      // Une activité sans responsable, ou dont le responsable est le demandeur, remonte à son directeur, puis à la direction commerciale : ses charges sont toujours relues par quelqu'un.
      const led = (y: any) => ok(y.leadId),
        names = (l: any[]) => l.map((y) => y.name).join(', ');
      for (const [lead, list] of Map.groupBy(acts.filter(led), (y) => y.leadId as string)) push(`${s.label} : ${names(list)}`, [lead]);
      for (const [boss, list] of Map.groupBy(
        acts.filter((y) => !led(y)),
        (y) => (y.directorId as string | null) ?? '',
      ))
        if (
          !push(`${s.label} : ${names(list)}, exercée par le directeur de division`, [boss]) &&
          !(await escalate(`${s.label} : ${names(list)}`, position, s.resolver))
        )
          throw conflict(`Aucun valideur disponible pour ${names(list)} : désignez un responsable d’activité.`);
      continue;
    }
    // Le demandeur est le seul titulaire du rôle, ou le rôle est vacant : la décision remonte plutôt que de disparaître.
    if (!push(s.label, await direct(s)) && !(await escalate(s.label, position, s.resolver)))
      throw conflict(`Aucun valideur disponible pour « ${s.label} »${RESOLVERS[s.resolver] ? ` (${RESOLVERS[s.resolver].toLowerCase()})` : ''}.`);
  }
  // Une même personne peut rester seule pour deux étapes, quand le cabinet n'a personne d'autre : la fiche le dit.
  for (const s of out)
    if (
      s.approverIds.length === 1 &&
      out.some((y) => y !== s && y.position !== s.position && y.approverIds.length === 1 && y.approverIds[0] === s.approverIds[0]) &&
      !/même personne/.test(s.label)
    )
      s.label = `${s.label} (même personne pour plusieurs étapes)`;
  if (!out.length) throw conflict('Ce circuit ne désigne aucun valideur.');
  return out;
}
/** Circuit propre à une étape de workflow : ses valideurs viennent du graphe, dans l'ordre où il les donne. */
export const stepPolicy = (label: string, rules: ApprovalRule[]) => ({
  id: null,
  name: `Étape « ${label} »`,
  objectType: 'etape',
  conditions: {},
  steps: rules.map((r) => ({ label: r.label, resolver: r.by as Resolver })),
});
export interface Asking {
  db: Db;
  affair: { id: string; reference: string };
  /** Le demandeur : il ne pourra pas décider. */ user: { id: string; firstName: string; lastName: string };
  requestId?: string;
}
export async function startApproval(
  c: Asking,
  o: { type: ApprovalObject; objectId: string; context: ApprovalContext & { regles?: ApprovalRule[]; etape?: string }; summary: string },
  by: Actor = c.user,
): Promise<string> {
  const { db } = c,
    policy = o.context.regles ? stepPolicy(o.context.etape ?? '', o.context.regles) : await pickPolicy(db, o.type, o.context),
    steps = await planSteps(db, policy, o.context, c.user.id),
    id = newId('val'),
    first = Math.min(...steps.map((s) => s.position));
  for (const old of await db.q<any>(
    `update approvals set status = 'annule', finished_at = now() where object_type = $1 and object_id = $2 and status = 'en_cours' returning id`,
    [o.type, o.objectId],
  ))
    await settle(db, demand(old.id));
  await db.insert('approvals', {
    id,
    objectType: o.type,
    objectId: o.objectId,
    affairId: c.affair.id,
    policyId: policy.id,
    policyName: policy.name,
    context: {
      ...o.context,
      motifs: o.context.regles ? ['valideurs prévus par le workflow'] : reasons(policy.conditions, o.context),
      resume: o.summary,
    },
    startedBy: c.user.id,
  });
  await db.insert(
    'approval_steps',
    steps.map((s) => ({
      id: newId('vst'),
      approvalId: id,
      ...s,
      status: s.position === first ? 'a_decider' : 'en_attente',
      openedAt: s.position === first ? new Date().toISOString() : null,
    })),
  );
  await followDocument(db, c.affair.id, o.type, 'a_valider');
  await notify(
    db,
    steps.filter((s) => s.position === first).flatMap((s) => s.approverIds),
    {
      kind: 'validation',
      title: `${APPROVAL_OBJECTS[o.type]} à valider sur ${c.affair.reference}`,
      body: o.summary,
      link: demand(id),
      affairId: c.affair.id,
    },
    c.user.id,
  );
  await journal(
    db,
    by,
    {
      action: 'soumettre',
      objectType: o.type,
      objectId: o.objectId,
      affairId: c.affair.id,
      summary: `${APPROVAL_OBJECTS[o.type]} soumis au circuit « ${policy.name} »`,
      details: { motifs: o.context.regles ? [] : reasons(policy.conditions, o.context), etapes: steps.map((s) => s.label) },
    },
    c.requestId,
  );
  return id;
}

/**
 * L'étape en attente suit la fonction. Titulaire parti, remplacé ou privé de son droit : elle revient à qui occupe désormais la fonction, ou remonte.
 * Sans personne pour décider, le demandeur est prévenu qu'il peut retirer sa demande.
 */
export async function redesignate(db: Db, by: { id: string; firstName: string; lastName: string } | null, requestId?: string): Promise<number> {
  const short = (l: string) => l.split(', exercée par ')[0]!.replace(/ \(même personne.*$/, ''),
    scope = (l: string) => short(l).split(' : ').slice(1).join(' : ').split(', '),
    same = (x: string[], y: string[]) => x.length === y.length && x.every((v) => y.includes(v));
  let moved = 0;
  for (const a of await db.q<any>(`select a.*, f.reference from approvals a join affairs f on f.id = a.affair_id where a.status = 'en_cours'`)) {
    const steps = await db.q<any>(
      `select * from approval_steps where approval_id = $1 and status in ('a_decider', 'en_attente') order by position, label`,
      [a.id],
    );
    if (!steps.length) continue;
    const able = await deciders(db, a.objectType),
      policy = a.policyId
        ? await db.one<any>(`select * from approval_policies where id = $1`, [a.policyId])
        : a.context.regles
          ? stepPolicy(a.context.etape ?? '', a.context.regles)
          : null,
      plan = policy ? await planSteps(db, policy, a.context as ApprovalContext, a.startedBy).catch(() => []) : [];
    for (const s of steps) {
      const was = s.approverIds as string[],
        left = was.filter((x) => able.has(x)),
        peers = plan.filter((p) => p.position === s.position && p.resolver === s.resolver),
        twin = peers.find((p) => short(p.label) === short(s.label)) ?? (peers.length === 1 ? peers[0] : undefined);
      // Une personne validait pour deux activités, et l'une d'elles change de responsable : l'étape se partage.
      const parts = twin ? [] : peers.filter((p) => scope(p.label).every((n) => scope(s.label).includes(n))),
        split =
          parts.length > 1 &&
          same(
            parts.flatMap((p) => scope(p.label)),
            scope(s.label),
          );
      const next = twin
        ? [{ label: short(s.label) + twin.label.slice(short(twin.label).length), approverIds: twin.approverIds }]
        : split
          ? parts
          : [{ label: s.label as string, approverIds: left }];
      if (!next[0]!.approverIds.length) {
        await notify(db, [a.startedBy], {
          kind: 'validation',
          title: `Plus aucun valideur pour « ${s.label} » sur ${a.reference}`,
          body: 'Retirez la demande, ou faites désigner un valideur par l’administration.',
          link: `/affaires/${a.affairId}/validation`,
          affairId: a.affairId,
        });
        continue;
      }
      if (!split && same(was, next[0]!.approverIds)) continue;
      await db.update('approval_steps', s.id, { approverIds: next[0]!.approverIds, label: next[0]!.label });
      moved++;
      if (next.length > 1)
        await db.insert(
          'approval_steps',
          next.slice(1).map((p) => ({
            id: newId('vst'),
            approvalId: a.id,
            position: s.position,
            resolver: s.resolver,
            label: p.label,
            approverIds: p.approverIds,
            status: s.status,
            openedAt: s.openedAt,
          })),
        );
      const named = [...new Set(next.flatMap((p) => p.approverIds))],
        fresh = named.filter((x) => !was.includes(x));
      for (const x of was) if (!named.includes(x)) await settle(db, demand(a.id), x);
      if (s.status === 'a_decider')
        await notify(db, fresh, {
          kind: 'validation',
          title: `${APPROVAL_OBJECTS[a.objectType as ApprovalObject]} à valider sur ${a.reference}`,
          body: a.context.resume,
          link: demand(a.id),
          affairId: a.affairId,
        });
      if (by) {
        const names = async (ids: string[]) =>
          (await db.q<any>(`select first_name || ' ' || last_name as n from users where id = any($1::text[]) order by last_name`, [ids])).map(
            (x) => x.n as string,
          );
        await journal(
          db,
          by,
          {
            action: 'redesigner',
            objectType: a.objectType,
            objectId: a.objectId,
            affairId: a.affairId,
            summary: `Valideurs mis à jour : ${next.map((p) => p.label).join(', ')}`,
            details: { avant: await names(was), apres: await names(named) },
          },
          requestId,
        );
      }
    }
  }
  return moved;
}

export type Outcome = 'approuve' | 'refuse' | 'a_corriger';
type Effect = (c: { db: Db; host: Host; user: Ctx['user']; requestId: string }, a: any, outcome: Outcome, comment: string | null) => Promise<void>;
/** Conséquence métier d'une décision, enregistrée par chaque module. */
export const effects: Partial<Record<ApprovalObject, Effect>> = {};

const LIST = `select a.id, a.object_type, a.object_id, a.affair_id, a.policy_name, a.context, a.status, a.started_at, a.finished_at, ${PERSON('u', 'requester')}, jsonb_build_object('id', f.id, 'reference', f.reference, 'name', f.name, 'client', cl.name, 'dueAt', f.due_at, 'serviceType', f.service_type) as affair,
  (select jsonb_agg(jsonb_build_object('id', s.id, 'position', s.position, 'label', s.label, 'resolver', s.resolver, 'status', s.status, 'comment', s.comment, 'decidedAt', s.decided_at, 'openedAt', s.opened_at, 'approverIds', s.approver_ids, 'approvers', (select jsonb_agg(jsonb_build_object('id', x.id, 'firstName', x.first_name, 'lastName', x.last_name) order by x.last_name) from users x where x.id = any(s.approver_ids)), 'decidedBy', (select jsonb_build_object('id', x.id, 'firstName', x.first_name, 'lastName', x.last_name) from users x where x.id = s.decided_by)) order by s.position, s.label) from approval_steps s where s.approval_id = a.id) as steps
  from approvals a join affairs f on f.id = a.affair_id join clients cl on cl.id = f.client_id left join users u on u.id = a.started_by`;
/** Montant, coût et marge ne sont montrés qu'à qui peut les voir, dans la relation qu'il a à l'affaire. */
const masked = (rows: any[], can: (p: Permission) => boolean) => rows.map((r) => ({ ...r, context: redact(r.context, seesOf(can)) }));
const VIEW: Record<ApprovalObject, Permission | null> = {
  chiffrage: 'chiffrage.voir',
  staffing: 'staffing.voir',
  proposition: 'deck.voir',
  etape: null,
};
const shows = (type: string, can: (p: Permission) => boolean): boolean => {
  const p = VIEW[type as ApprovalObject];
  return !p || can(p);
};

export const approvalRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/validations',
    tag: 'Validation',
    summary: 'Demandes à décider, en cours et passées',
    access: 'connecte',
    query: z.object({ vue: z.enum(['a_decider', 'demandees', 'traitees']).default('a_decider') }),
    async handler(c) {
      const w =
        c.query.vue === 'a_decider'
          ? `a.status = 'en_cours' and exists (select 1 from approval_steps s where s.approval_id = a.id and s.status = 'a_decider' and $1 = any(s.approver_ids))`
          : c.query.vue === 'demandees'
            ? `a.started_by = $1`
            : `exists (select 1 from approval_steps s where s.approval_id = a.id and s.decided_by = $1)`;
      const rows = await c.db.q<any>(`${LIST} where ${w} order by a.status = 'en_cours' desc, a.started_at desc limit 100`, [c.user.id]),
        rights = await rightsOn(c.db, c.user, [...new Set(rows.map((r) => r.affairId as string))]);
      return rows.flatMap((r) => masked([r], rights.get(r.affairId)?.can ?? (() => false)));
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/validations',
    tag: 'Validation',
    summary: 'Historique des validations de l’affaire',
    access: { affaire: 'lecture' },
    handler: async (c) =>
      masked(
        (await c.db.q<any>(`${LIST} where a.affair_id = $1 order by a.started_at desc`, [c.affair.id])).filter((a) => shows(a.objectType, c.can)),
        c.can,
      ),
  }),
  route({
    method: 'POST',
    path: '/validations/:stepId/decision',
    tag: 'Validation',
    summary: 'Approuver, refuser ou demander une correction',
    access: 'connecte',
    body: z.object({ decision: z.enum(['approuve', 'refuse', 'a_corriger']), comment: z.string().trim().max(2000).optional() }),
    async handler(c) {
      const s = await c.db.one<any>(
        `select s.*, a.status as approval_status, a.object_type, a.object_id, a.affair_id, a.started_by from approval_steps s join approvals a on a.id = s.approval_id where s.id = $1 for update of s, a`,
        [c.params.stepId],
      );
      if (!s || !s.approverIds.includes(c.user.id)) throw notFound('Demande de validation');
      if (s.startedBy === c.user.id) throw forbidden('Vous ne pouvez pas décider de votre propre demande.');
      if (s.approvalStatus !== 'en_cours' || s.status !== 'a_decider') throw conflict('Cette étape a déjà été traitée.');
      const need = NEED[s.objectType as ApprovalObject];
      if (need && !c.user.permissions.has(need)) throw forbidden('Votre rôle ne comporte plus le droit de valider cet objet.');
      const { decision, comment } = c.body,
        now = new Date().toISOString();
      if (decision !== 'approuve' && (!comment || comment.length < 5))
        throw invalid('Motivez votre décision : le demandeur en a besoin pour corriger.');
      await c.db.update('approval_steps', s.id, { status: decision, comment: comment ?? null, decidedBy: c.user.id, decidedAt: now });
      const a = (await c.db.one<any>(
          `select a.*, f.reference, f.owner_id, f.name as affair_name from approvals a join affairs f on f.id = a.affair_id where a.id = $1`,
          [s.approvalId],
        ))!,
        link = `/affaires/${a.affairId}/validation`;
      await journal(
        c.db,
        c.user,
        {
          action: decision,
          objectType: s.objectType,
          objectId: s.objectId,
          affairId: s.affairId,
          summary: `${s.label} : ${APPROVAL_STATUSES[decision as Outcome].toLowerCase()}`,
          details: { commentaire: comment },
        },
        c.requestId,
      );
      await settle(c.db, demand(a.id), c.user.id);
      const finish = async (outcome: Outcome) => {
        await c.db.update('approvals', a.id, { status: outcome, finishedAt: now });
        await settle(c.db, demand(a.id));
        await c.db.q(`update approval_steps set status = 'sans_objet' where approval_id = $1 and status in ('en_attente', 'a_decider')`, [a.id]);
        await effects[s.objectType as ApprovalObject]?.(c, a, outcome, comment ?? null);
        await notify(
          c.db,
          [a.startedBy, a.ownerId],
          {
            kind: 'validation',
            title: `${APPROVAL_OBJECTS[s.objectType as ApprovalObject]} ${APPROVAL_STATUSES[outcome].toLowerCase()} sur ${a.reference}`,
            body: comment ?? a.affairName,
            link,
            affairId: a.affairId,
          },
          c.user.id,
        );
      };
      if (decision !== 'approuve') {
        await finish(decision);
        return { status: decision };
      }
      if (await c.db.one(`select 1 from approval_steps where approval_id = $1 and position = $2 and status = 'a_decider'`, [a.id, s.position]))
        return { status: 'en_cours' };
      const next = await c.db.q<any>(
        `update approval_steps set status = 'a_decider', opened_at = now() where approval_id = $1 and position = (select min(position) from approval_steps where approval_id = $1 and status = 'en_attente') returning approver_ids`,
        [a.id],
      );
      if (next.length) {
        await settle(c.db, demand(a.id));
        await notify(
          c.db,
          next.flatMap((x) => x.approverIds),
          {
            kind: 'validation',
            title: `${APPROVAL_OBJECTS[s.objectType as ApprovalObject]} à valider sur ${a.reference}`,
            body: a.context.resume,
            link: demand(a.id),
            affairId: a.affairId,
          },
          c.user.id,
        );
        return { status: 'en_cours' };
      }
      await finish('approuve');
      return { status: 'approuve' };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/validations/:approvalId/retrait',
    tag: 'Validation',
    summary: 'Retirer une demande avant sa décision',
    access: { affaire: 'lecture' },
    body: z.object({ reason: z.string().trim().min(5, 'indiquez le motif du retrait').max(600) }),
    async handler(c) {
      const a = await c.db.one<any>(`select * from approvals where id = $1 and affair_id = $2 for update`, [c.params.approvalId, c.affair.id]),
        submits: Record<ApprovalObject, Permission> = {
          chiffrage: 'chiffrage.modifier',
          staffing: 'staffing.gerer',
          proposition: 'deck.modifier',
          etape: 'affaire.modifier',
        };
      if (!a || !shows(a.objectType, c.can)) throw notFound('Demande de validation');
      if (a.startedBy !== c.user.id && !(c.reach === 'pilotage' && c.can(submits[a.objectType as ApprovalObject])))
        throw forbidden('Le retrait revient à la personne qui a fait la demande, ou à celle qui porte l’affaire.');
      if (a.status !== 'en_cours') throw conflict('Cette demande a déjà reçu sa décision.');
      const waiting = (await c.db.q<any>(`select approver_ids from approval_steps where approval_id = $1 and status = 'a_decider'`, [a.id])).flatMap(
        (x) => x.approverIds as string[],
      );
      await c.db.update('approvals', a.id, { status: 'annule', finishedAt: new Date().toISOString() });
      await settle(c.db, demand(a.id));
      await c.db.q(`update approval_steps set status = 'sans_objet' where approval_id = $1 and status in ('en_attente', 'a_decider')`, [a.id]);
      await effects[a.objectType as ApprovalObject]?.(c, a, 'a_corriger', c.body.reason);
      // Personne n'a demandé de correction : la version retirée redevient un brouillon.
      if (a.objectType === 'chiffrage') await c.db.update('estimate_versions', a.objectId, { status: 'brouillon', submittedAt: null });
      await notify(
        c.db,
        waiting,
        {
          kind: 'validation',
          title: `Demande retirée sur ${c.affair.reference}`,
          body: c.body.reason,
          link: `/affaires/${c.affair.id}/validation`,
          affairId: c.affair.id,
        },
        c.user.id,
      );
      await journal(
        c.db,
        c.user,
        {
          action: 'retirer',
          objectType: a.objectType,
          objectId: a.objectId,
          affairId: c.affair.id,
          summary: `${APPROVAL_OBJECTS[a.objectType as ApprovalObject]} : demande de validation retirée`,
          details: { motif: c.body.reason },
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/staffing/soumission',
    tag: 'Validation',
    summary: 'Soumettre la shortlist à validation',
    access: { affaire: 'staffing.gerer' },
    body: z.object({ note: z.string().trim().min(10, 'expliquez l’écart en quelques mots').max(600).optional() }),
    async handler(c) {
      // Une nouvelle demande reprend aussi les profils encore en circuit : la précédente est annulée, et la décision porte sur une liste écrite.
      const rows = await c.db.q<any>(
        `select x.id, x.mission_id, x.status, x.proposed_rate, m.title, m.start_on, k.first_name, k.last_name, k.availability, k.available_from from candidacies x join missions m on m.id = x.mission_id join consultants k on k.id = x.consultant_id where x.affair_id = $1 and x.status in ('shortlist', 'en_validation') order by m.position, k.last_name`,
        [c.affair.id],
      );
      if (!rows.some((r) => r.status === 'shortlist')) throw invalid('Aucun profil en shortlist.');
      const unsure = rows.filter((r) => r.availability !== 'confirmee');
      if (unsure.length)
        throw conflict(`Disponibilité à confirmer avant soumission : ${unsure.map((r) => `${r.firstName} ${r.lastName}`).join(', ')}.`);
      const late = rows.filter((r) => r.startOn && r.availableFrom && r.availableFrom > r.startOn);
      if (late.length && !c.body.note)
        throw conflict(
          `Disponibilité postérieure au démarrage : ${late.map((r) => `${r.firstName} ${r.lastName} le ${formatDay(r.availableFrom)}, pour un démarrage le ${formatDay(r.startOn)}`).join(' ; ')}. Expliquez l’écart pour soumettre.`,
          { motif: true },
        );
      const acts = (
          await c.db.q<any>(
            `select distinct activity_id from tasks where affair_id = $1 and activity_id is not null and family in ('Recherche de profils', 'Disponibilité')`,
            [c.affair.id],
          )
        ).map((x) => x.activityId),
        activityIds = acts.length
          ? acts
          : (await c.db.q<any>(`select id from activities where division_id = $1 order by position limit 1`, [c.affair.divisionId])).map((x) => x.id);
      const id = await startApproval(c, {
        type: 'staffing',
        objectId: c.affair.id,
        summary: `${plural(rows.length, 'profil')} : ${rows.map((r) => `${r.firstName} ${r.lastName}`).join(', ')}${late.length ? `. Disponibilité après le démarrage : ${c.body.note}` : ''}`,
        context: {
          candidacyIds: rows.map((r) => r.id),
          serviceType: c.affair.serviceType,
          divisionId: c.affair.divisionId,
          activityIds,
          ownerId: c.affair.ownerId,
        },
      });
      await c.db.q(`update candidacies set status = 'en_validation' where affair_id = $1 and status = 'shortlist'`, [c.affair.id]);
      return { id };
    },
  }),
];
effects.staffing = async (c, a, outcome) => {
  await c.db.q(
    `update candidacies set status = $2 where affair_id = $1 and status = 'en_validation' and ($3::text[] is null or id = any($3::text[]))`,
    [a.affairId, outcome === 'approuve' ? 'valide' : 'shortlist', a.context.candidacyIds ?? null],
  );
};
