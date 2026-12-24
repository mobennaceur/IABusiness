/**
 * Contrôle d'accès. Deux questions distinctes, posées à chaque requête :
 *  1. l'affaire est-elle visible par cette personne ? (sinon 404, son existence n'est pas révélée)
 *  2. la permission demandée vaut-elle dans cette relation à l'affaire ? (sinon 403)
 */
import type { Permission } from '@shared/permissions.ts';
import type { Db } from './db.ts';
import { notFound } from './errors.ts';

export interface Principal {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  jobTitle: string | null;
  divisionId: string | null;
  activityId: string | null;
  roles: { key: string; name: string }[];
  permissions: Set<Permission>;
  /** Activités dont la personne est responsable. */
  leads: string[];
  /** Divisions qu'elle dirige, à défaut sa propre division. */
  divisions: string[];
  /** Mot de passe attribué par un tiers, à changer avant tout usage. */
  mustChangePassword: boolean;
  /** L'entreprise impose un second facteur que la personne n'a pas encore activé. */
  mustEnrol: boolean;
}

export async function loadPrincipal(db: Db, userId: string): Promise<Principal | undefined> {
  const u = await db.one<any>(
    `
    select u.id, u.email, u.first_name, u.last_name, u.job_title, u.division_id, u.activity_id, u.must_change_password,
      u.totp_confirmed_at is null and exists (select 1 from settings where key = 'acces' and value->>'secondFacteur' = 'obligatoire') as must_enrol,
      coalesce((select jsonb_agg(jsonb_build_object('key', r.key, 'name', r.name) order by r.name) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '[]') as roles,
      coalesce((select array_agg(distinct p) from user_roles ur join roles r on r.id = ur.role_id, unnest(r.permissions) p where ur.user_id = u.id), '{}') as permissions,
      coalesce((select array_agg(id) from activities where lead_id = u.id and active), '{}') as leads,
      coalesce((select array_agg(id) from divisions where director_id = u.id and active), '{}') as directed
    from users u where u.id = $1 and u.active and u.licensed`,
    [userId],
  );
  if (!u) return undefined;
  const { directed, ...rest } = u;
  return { ...rest, permissions: new Set(u.permissions), divisions: directed.length ? directed : u.divisionId ? [u.divisionId] : [] };
}

/** Tâche dont quelqu'un répond : une tâche générée que personne n'a relue n'engage pas son responsable supposé, et ne lui ouvre pas l'affaire. */
export const firmTask = (t: string) => `${t}.review is distinct from 'a_revoir'`;
/** Prédicat SQL des affaires visibles. Toute requête qui touche aux affaires passe par lui. */
export function visibleSql(u: Principal, p: unknown[], a = 'a'): string {
  const $ = (v: unknown) => `$${p.push(v)}`;
  const me = $(u.id),
    can = (x: Permission) => u.permissions.has(x);
  const direct = `${a}.owner_id = ${me}
    or exists (select 1 from affair_members vm where vm.affair_id = ${a}.id and vm.user_id = ${me})
    or exists (select 1 from tasks vt where vt.affair_id = ${a}.id and ${firmTask('vt')} and (vt.assignee_id = ${me} or exists (select 1 from task_contributors vc where vc.task_id = vt.id and vc.user_id = ${me})))
    or exists (select 1 from approvals va join approval_steps vs on vs.approval_id = va.id where va.affair_id = ${a}.id and vs.status <> 'en_attente' and ${me} = any(vs.approver_ids))`;
  const broad: string[] = [];
  if (can('affaire.voir.toutes')) broad.push('true');
  if (can('affaire.voir.division') && u.divisions.length) {
    const d = $(u.divisions);
    broad.push(
      `${a}.division_id = any(${d}::text[])`,
      `exists (select 1 from tasks vt join activities vx on vx.id = vt.activity_id where vt.affair_id = ${a}.id and vx.division_id = any(${d}::text[]))`,
    );
  }
  if (can('affaire.voir.activite') && u.leads.length)
    broad.push(`exists (select 1 from tasks vt where vt.affair_id = ${a}.id and vt.activity_id = any(${$(u.leads)}::text[]))`);
  if (!broad.length) return `(${direct})`;
  const guard = can('affaire.voir.restreintes') ? 'true' : `${a}.confidentiality = 'standard'`;
  return `(${direct} or (${guard} and (${broad.join(' or ')})))`;
}

/** Affaire que la personne n'a pas à connaître : restreinte, et sans lien direct avec elle. Une trace qui doit rester (journal, travaux, envois) garde sa ligne et tait l'affaire. */
export const hiddenSql = (u: Principal, p: unknown[], a = 'a'): string =>
  `coalesce(${a}.confidentiality = 'restreinte' and not ${visibleSql(u, p, a)}, false)`;
export const HIDDEN = 'Affaire à diffusion restreinte';
/** Un avis nomme l'affaire et son client : il cesse d'être lu quand l'affaire n'est plus ouverte à la personne. */
export const openNotice = (u: Principal, p: unknown[], n = 'n'): string =>
  `(${n}.affair_id is null or exists (select 1 from affairs a where a.id = ${n}.affair_id and ${visibleSql(u, p)}))`;

export interface Relation {
  owner: boolean;
  member: boolean;
  division: boolean;
  activity: boolean;
  global: boolean;
  contributor: boolean;
  approver: boolean;
}
export type Reach = 'pilotage' | 'activite' | 'contribution';

/** Permissions réservées à ceux qui portent l'affaire. */
const STEERING = new Set<Permission>([
  'affaire.modifier',
  'affaire.cloturer',
  'affaire.deroger',
  'analyse.lancer',
  'tache.affecter',
  'staffing.gerer',
  'audit.lancer',
  'deck.modifier',
  'deck.valider',
  'document.supprimer',
]);
const CONTRIBUTION = new Set<Permission>(['tache.contribuer']);
const APPROVAL = new Set<Permission>([
  'chiffrage.voir',
  'chiffrage.couts.voir',
  'chiffrage.valider',
  'staffing.voir',
  'staffing.tjm.voir',
  'deck.voir',
  'deck.valider',
]);

export function reachOf(r: Relation): Reach {
  return r.owner || r.member || r.division || r.global ? 'pilotage' : r.activity ? 'activite' : 'contribution';
}
export function canInAffair(u: Principal, r: Relation, perm: Permission): boolean {
  if (!u.permissions.has(perm)) return false;
  if (r.approver && APPROVAL.has(perm)) return true;
  if (r.owner || r.member) return true;
  if (r.division || r.global) return !STEERING.has(perm) || u.permissions.has('affaire.modifier.toutes');
  if (r.activity) return !STEERING.has(perm);
  return CONTRIBUTION.has(perm);
}

export type AffairRow = Record<string, any> & {
  id: string;
  reference: string;
  name: string;
  ownerId: string;
  divisionId: string | null;
  stage: string;
  state: string;
  serviceType: string;
  consultationType: string;
  confidentiality: string;
  dueAt: string | null;
};

/** Colonnes qui disent ce qui lie une personne à une affaire. $2 : la personne ; $3 : ses divisions. */
const RELATION = `
      exists (select 1 from affair_members m where m.affair_id = a.id and m.user_id = $2) as rel_member,
      exists (select 1 from tasks t where t.affair_id = a.id and ${firmTask('t')} and (t.assignee_id = $2 or exists (select 1 from task_contributors c where c.task_id = t.id and c.user_id = $2))) as rel_contributor,
      exists (select 1 from approvals x join approval_steps s on s.approval_id = x.id where x.affair_id = a.id and s.status <> 'en_attente' and $2 = any(s.approver_ids)) as rel_approver,
      exists (select 1 from tasks t join activities x on x.id = t.activity_id where t.affair_id = a.id and x.lead_id = $2) as rel_activity,
      exists (select 1 from tasks t join activities x on x.id = t.activity_id where t.affair_id = a.id and x.division_id = any(coalesce($3::text[], '{}'))) as rel_division_work`;
const relationFrom = (u: Principal, r: any): Relation => ({
  owner: r.ownerId === u.id,
  member: r.relMember,
  contributor: r.relContributor,
  approver: r.relApprover,
  global: u.permissions.has('affaire.voir.toutes'),
  division: u.permissions.has('affaire.voir.division') && (u.divisions.includes(r.divisionId) || r.relDivisionWork),
  activity: r.relActivity && u.permissions.has('affaire.voir.activite'),
});

export async function loadAffair(db: Db, u: Principal, affairId: string): Promise<{ affair: AffairRow; relation: Relation }> {
  const p: unknown[] = [affairId, u.id, u.divisions],
    row = await db.one<any>(`select a.*, ${RELATION} from affairs a where a.id = $1 and ${visibleSql(u, p)}`, p);
  if (!row) throw notFound('Affaire');
  const { relMember, relContributor, relApprover, relActivity, relDivisionWork, ...affair } = row;
  return { affair, relation: relationFrom(u, row) };
}

/** Ce qu'une personne peut faire sur chaque affaire d'une liste : une permission de profil ne vaut pas sur une affaire où l'on ne fait que contribuer. */
export async function rightsOn(db: Db, u: Principal, affairIds: string[]): Promise<Map<string, { reach: Reach; can(p: Permission): boolean }>> {
  if (!affairIds.length) return new Map();
  const rows = await db.q<any>(`select a.id, a.owner_id, a.division_id, ${RELATION} from affairs a where a.id = any($1::text[])`, [
    affairIds,
    u.id,
    u.divisions,
  ]);
  return new Map(
    rows.map((r) => {
      const rel = relationFrom(u, r);
      return [r.id as string, { reach: reachOf(rel), can: (p: Permission) => canInAffair(u, rel, p) }];
    }),
  );
}

/** Vrai si la personne peut voir l'affaire. Sert aux envois décidés par le système, sans requête de sa part. */
export async function canSee(db: Db, userId: string, affairId: string): Promise<boolean> {
  const u = await loadPrincipal(db, userId);
  if (!u) return false;
  const p: unknown[] = [affairId];
  return !!(await db.one(`select 1 from affairs a where a.id = $1 and ${visibleSql(u, p)}`, p));
}
