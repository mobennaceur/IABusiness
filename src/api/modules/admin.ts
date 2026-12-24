/** Administration : comptes, rôles, organisation, référentiels, circuits, réglages, IA, intégrations, journaux et données. */
import { z } from 'zod';
import {
  POLICY_OBJECTS,
  LINE_NATURES,
  RESOLVERS,
  SENIORITIES,
  SERVICE_TYPES,
  WORK_FAMILIES,
  type PolicyObject,
  type LineNature,
  type Resolver,
  type Seniority,
  type ServiceType,
  type WorkFamily,
} from '@shared/domain.ts';
import { DEFAULT_ROLES, PERMISSIONS, type Permission } from '@shared/permissions.ts';
import { formatDateTime } from '@shared/dates.ts';
import { ofName, plural } from '@shared/format.ts';
import { HIDDEN, hiddenSql } from '../kernel/access.ts';
import { API_KEY_PREFIX } from '../kernel/auth.ts';
import { DEFAULT_SETTINGS } from '../../db/seed/reference.ts';
import { hashPassword, newId, newToken, sha256 } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../kernel/errors.ts';
import { refuse } from '../kernel/input.ts';
import { journal, verifyJournal } from '../kernel/journal.ts';
import { alphabetical } from '../kernel/order.ts';
import { readable, redact, seesOf } from '../kernel/redact.ts';
import { notify } from '../kernel/notify.ts';
import { file, patchOf, route, type Ctx, type Route } from '../kernel/route.ts';
import { AGENT_KEYS, type AgentKey } from '@shared/agents.ts';
import { PURPOSES, type AiSettings, type Purpose } from './ai/gateway.ts';
import { matches, reasons, redesignate, type ApprovalContext } from './approvals.ts';
import { PERSON } from './common.ts';
import { rebuildIndex } from './search.ts';
import { inviteLink, weakness } from './session.ts';
import { passwordAllowed } from './sso.ts';

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/),
  log = (c: Ctx<any, any>, action: string, objectType: string, objectId: string | null, summary: string, details?: unknown) =>
    journal(c.db, c.user, { action, objectType, objectId, summary, details }, c.requestId);

/** Ce qui désigne l'affaire dans une ligne de journal : vide quand elle est fermée à la personne. La ligne reste, avec son auteur, sa date et son empreinte. */
const TOLD = (shut: string) =>
  `${shut} as shut, case when not ${shut} then l.object_id end as object_id, case when not ${shut} then l.affair_id end as affair_id, case when not ${shut} then a.reference end as reference, l.summary`;

/* ---------- Comptes et rôles ---------- */
/** Mot de passe provisoire lisible : quatre groupes, sans caractère ambigu. */
const provisional = () =>
  newToken()
    .slice(0, 16)
    .replace(/(.{4})(?=.)/g, '$1-');
/** Il doit toujours rester quelqu'un capable d'administrer les comptes. */
async function keepAdmin(db: Db): Promise<void> {
  if (
    !(await db.one(
      `select 1 from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'admin.utilisateurs' = any(r.permissions) limit 1`,
    ))
  )
    throw conflict('Cette modification laisserait la plateforme sans administrateur des comptes.');
}
const userInput = z.object({
  email: z.string().trim().toLowerCase().email('adresse électronique invalide').max(200),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  jobTitle: z.string().trim().max(120).nullish(),
  divisionId: z.string().nullish(),
  activityId: z.string().nullish(),
  roleIds: z.array(z.string()).min(1, 'attribuez au moins un rôle').max(10),
});
/** Personne n'attribue un rôle comportant une permission qu'il n'a pas lui-même, sauf à disposer de la gestion des rôles. */
async function checkGrant(c: Ctx<any, any>, roleIds: string[]): Promise<void> {
  const roles = await c.db.q<any>(`select name, permissions from roles where id = any($1::text[])`, [roleIds]);
  if (roles.length !== new Set(roleIds).size) throw invalid('Rôle inconnu.');
  if (!c.can('admin.roles'))
    for (const r of roles)
      if (r.permissions.some((p: Permission) => !c.user.permissions.has(p)))
        throw new AppError(403, 'interdit', `Vous ne pouvez pas attribuer le rôle « ${r.name} », qui dépasse vos propres droits.`);
}

/** Un compte aux droits supérieurs ne se touche qu'avec la gestion des rôles : lui attribuer un mot de passe reviendrait à prendre ses droits. */
export async function notAbove(c: Ctx<any, any>, userId: string): Promise<void> {
  if (c.can('admin.roles')) return;
  const held = (await c.db.one<any>(
    `select coalesce(array_agg(distinct p), '{}') as p from user_roles ur join roles r on r.id = ur.role_id, unnest(r.permissions) p where ur.user_id = $1`,
    [userId],
  ))!.p as Permission[];
  if (held.some((p) => !c.user.permissions.has(p)))
    throw new AppError(403, 'interdit', 'Ce compte a des droits supérieurs aux vôtres : sa gestion revient à un administrateur des rôles.');
}

/** Personne n'élargit ses propres droits : un rôle que l'on porte ne reçoit que des permissions que l'on a déjà. */
async function notOwn(c: Ctx<any, any>, roleId: string, wanted?: Permission[]): Promise<void> {
  const more = (wanted ?? []).filter((p) => !c.user.permissions.has(p));
  if (more.length && (await c.db.one(`select 1 from user_roles where user_id = $1 and role_id = $2`, [c.user.id, roleId])))
    throw conflict(`Vous portez ce rôle : un autre administrateur doit y ajouter « ${PERMISSIONS[more[0]!]} ».`);
}

/* ---------- Référentiels ---------- */
interface Referential {
  table: string;
  permission: Permission;
  label: string;
  schema: z.ZodObject<any>;
  prefix: string;
  order: string;
  select?: string;
  check?(c: Ctx<any, any>, row: any): Promise<void>;
  used?: string;
}
const triple = (x: any) => {
  if (!(x.low <= x.likely && x.likely <= x.high))
    throw invalid('La valeur basse doit être inférieure à la valeur probable, elle-même inférieure à la valeur haute.');
};
const senior = z.enum(Object.keys(SENIORITIES) as [Seniority, ...Seniority[]]),
  positive = z.number().min(0).max(100_000),
  DRIVERS = [
    'applications',
    'applications_critiques',
    'applications_standard',
    'serveurs',
    'environnements',
    'bases_oracle',
    'bases_sqlserver',
    'incidents_mois',
    'demandes_mois',
    'sites',
    'astreinte',
    'plage_service',
    'forfait',
    'presence_site',
  ] as const;
const REFS: Record<string, Referential> = {
  divisions: {
    table: 'divisions',
    permission: 'admin.organisation',
    label: 'Division',
    prefix: 'div',
    order: 'position, name',
    select: `d.*, ${PERSON('u', 'director')} from divisions d left join users u on u.id = d.director_id`,
    schema: z.object({
      code: z.string().trim().min(2).max(12),
      name: z.string().trim().min(2).max(120),
      directorId: z.string().nullish(),
      active: z.boolean().default(true),
      position: z.number().int().default(0),
    }),
    used: `select 1 from affairs where division_id = $1 union all select 1 from users where division_id = $1 limit 1`,
  },
  activites: {
    table: 'activities',
    permission: 'admin.organisation',
    label: 'Activité',
    prefix: 'act',
    order: 'position, name',
    select: `d.*, ${PERSON('u', 'lead')}, v.name as division_name from activities d left join users u on u.id = d.lead_id left join divisions v on v.id = d.division_id`,
    schema: z.object({
      key: z
        .string()
        .trim()
        .regex(/^[a-z0-9_]{2,40}$/, 'lettres minuscules, chiffres et tirets bas'),
      name: z.string().trim().min(2).max(120),
      divisionId: z.string().nullish(),
      leadId: z.string().nullish(),
      color: z.number().int().min(0).max(9).default(0),
      description: z.string().trim().max(400).nullish(),
      active: z.boolean().default(true),
      position: z.number().int().default(0),
    }),
    used: `select 1 from tasks where activity_id = $1 limit 1`,
  },
  profils: {
    table: 'profiles',
    permission: 'admin.referentiels',
    label: 'Profil',
    prefix: 'prf',
    order: 'position, name',
    select: `d.*, a.name as activity_name from profiles d left join activities a on a.id = d.activity_id`,
    schema: z.object({
      key: z
        .string()
        .trim()
        .regex(/^[a-z0-9_]{2,40}$/, 'lettres minuscules, chiffres et tirets bas'),
      name: z.string().trim().min(2).max(120),
      activityId: z.string().nullish(),
      description: z.string().trim().max(400).nullish(),
      active: z.boolean().default(true),
      position: z.number().int().default(0),
    }),
    used: `select 1 from estimate_lines where profile_id = $1 union all select 1 from rates where profile_id = $1 union all select 1 from effort_references e join profiles p on p.key = e.profile_key where p.id = $1 union all select 1 from service_catalog s join profiles p on p.key = s.profile_key where p.id = $1 limit 1`,
  },
  abaques: {
    table: 'effort_references',
    permission: 'admin.referentiels',
    label: 'Abaque',
    prefix: 'aba',
    order: 'position, label',
    schema: z.object({
      key: z
        .string()
        .trim()
        .regex(/^[a-z0-9_]{2,40}$/, 'lettres minuscules, chiffres et tirets bas'),
      label: z.string().trim().min(3).max(160),
      family: z.enum(Object.keys(WORK_FAMILIES) as [WorkFamily, ...WorkFamily[]]),
      unit: z.string().trim().min(1).max(80),
      low: positive,
      likely: positive,
      high: positive,
      profileKey: z.string(),
      seniority: senior,
      note: z.string().trim().max(600).nullish(),
      source: z.string().trim().min(5, 'indiquez l’origine de l’abaque').max(300),
      active: z.boolean().default(true),
      position: z.number().int().default(0),
    }),
    async check(c, x) {
      triple(x);
      if (!(await c.db.one(`select 1 from profiles where key = $1`, [x.profileKey]))) throw invalid('Profil inconnu.');
    },
  },
  services: {
    table: 'service_catalog',
    permission: 'admin.referentiels',
    label: 'Service',
    prefix: 'srv',
    order: 'position, code',
    schema: z.object({
      code: z.string().trim().min(2).max(20),
      name: z.string().trim().min(3).max(160),
      category: z.string().trim().min(2).max(80),
      description: z.string().trim().min(5).max(800),
      driver: z.enum(DRIVERS),
      nature: z.enum(Object.keys(LINE_NATURES) as [LineNature, ...LineNature[]]),
      low: positive,
      likely: positive,
      high: positive,
      profileKey: z.string(),
      seniority: senior,
      slaNote: z.string().trim().max(400).nullish(),
      source: z.string().trim().min(5, 'indiquez l’origine de la charge').max(300),
      active: z.boolean().default(true),
      position: z.number().int().default(0),
    }),
    async check(c, x) {
      triple(x);
      if (!(await c.db.one(`select 1 from profiles where key = $1`, [x.profileKey]))) throw invalid('Profil inconnu.');
    },
  },
};
const refOf = (c: Ctx<any, any>): Referential => {
  const r = REFS[c.params.nom!];
  if (!r) throw notFound('Référentiel');
  c.need(r.permission);
  return r;
};
const unique = (e: any): never => {
  if (/duplicate key|unique/i.test(String(e?.message))) throw conflict('Cette clé ou ce code existe déjà.');
  throw e;
};

/* ---------- Circuits ---------- */
const conditions = z
  .object({
    minAmount: z.number().min(0),
    maxAmount: z.number().min(0),
    serviceTypes: z.array(z.enum(Object.keys(SERVICE_TYPES) as [ServiceType, ...ServiceType[]])),
    divisionIds: z.array(z.string()),
    riskLevels: z.array(z.enum(['faible', 'moyen', 'eleve'])),
    maxMarginRate: z.number().min(0).max(1),
    minComplexity: z.number().min(1).max(5),
  })
  .partial();
const policyInput = z.object({
  name: z.string().trim().min(3).max(120),
  objectType: z.enum(Object.keys(POLICY_OBJECTS) as [PolicyObject, ...PolicyObject[]]),
  position: z.number().int().min(0).max(1000).default(0),
  conditions: conditions.extend({ anyOf: conditions.optional() }),
  steps: z
    .array(z.object({ label: z.string().trim().min(3).max(120), resolver: z.enum(Object.keys(RESOLVERS) as [Resolver, ...Resolver[]]) }))
    .min(1, 'une étape au moins')
    .max(8),
  active: z.boolean().default(true),
});
/** Un objet sans circuit actif ne pourrait plus être validé du tout. */
async function keepPolicies(db: Db): Promise<void> {
  for (const [k, label] of Object.entries(POLICY_OBJECTS))
    if (!(await db.one(`select 1 from approval_policies where object_type = $1 and active and conditions = '{}'::jsonb limit 1`, [k])))
      throw conflict(`Gardez un circuit actif sans condition pour « ${label} » : il s’applique quand aucun autre ne convient.`);
}

/** Durées de conservation, relues chaque jour par le ménage. */
const retention = z.object({
  avisJours: z.number().int().min(30).max(3650),
  tracesJours: z.number().int().min(30).max(3650),
  affairesMois: z.number().int().min(6).max(240),
  vivierMois: z.number().int().min(6).max(120),
});
const purpose = z.enum(Object.keys(PURPOSES) as [Purpose, ...Purpose[]]);
export const SETTINGS: Record<string, { permission: Permission; schema: z.ZodType }> = {
  cabinet: {
    permission: 'admin.organisation',
    schema: z.object({ name: z.string().trim().min(2).max(120), tagline: z.string().trim().max(200).default('') }),
  },
  seuils: {
    permission: 'admin.workflows',
    schema: z.object({
      revalidationPct: z.number().min(0).max(50),
      minMarginRate: z.number().min(0).max(0.9),
      alertDays: z.number().int().min(1).max(60),
      bufferDays: z.number().int().min(0).max(30),
      approvalReminderDays: z.number().int().min(1).max(30),
      billableDaysPerMonth: z.number().min(10).max(23),
    }),
  },
  facteurs: {
    permission: 'admin.referentiels',
    schema: z.object({
      scale: z.object({
        1: z.number().min(-30).max(0),
        2: z.literal(0),
        3: z.number().min(0).max(60),
        4: z.number().min(0).max(80),
        5: z.number().min(0).max(100),
      }),
      cap: z.number().min(0).max(150),
    }),
  },
  ia: {
    permission: 'admin.ia',
    schema: z
      .object({
        enabled: z.boolean(),
        monthlyBudgetUsd: z.number().min(0).max(100_000),
        models: z.partialRecord(purpose, z.string().regex(/^claude-/, 'identifiant de modèle Claude attendu')),
        prices: z.record(z.string(), z.tuple([z.number().min(0), z.number().min(0)])),
        routes: z.partialRecord(purpose, z.object({ provider: z.string(), model: z.string().min(1).max(200) })).optional(),
        embeddings: z.object({ provider: z.string(), model: z.string().min(1).max(200) }).nullish(),
      })
      .refine((x) => Object.values(x.models).every((m) => x.prices[m!]), 'chaque modèle utilisé doit avoir un prix'),
  },
  agents: {
    permission: 'admin.ia',
    schema: z.object({
      off: z.array(z.enum(AGENT_KEYS as [AgentKey, ...AgentKey[]])).max(8),
      notes: z.partialRecord(z.enum(AGENT_KEYS as [AgentKey, ...AgentKey[]]), z.string().trim().max(3000)),
      maxSteps: z.number().int().min(2).max(40),
      keepDays: z.number().int().min(7).max(3650),
    }),
  },
  prevision: { permission: 'admin.ia', schema: z.object({ baseRate: z.number().min(0.02).max(0.95) }) },
  offres: { permission: 'admin.workflows', schema: z.object({ selfPublish: z.boolean() }) },
  conservation: { permission: 'admin.donnees', schema: retention },
  acces: { permission: 'admin.securite', schema: z.object({ secondFacteur: z.enum(['libre', 'obligatoire']) }) },
};

export const adminRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/admin/utilisateurs',
    tag: 'Administration',
    summary: 'Lister les comptes',
    access: { profil: 'admin.utilisateurs' },
    handler: async (c) =>
      alphabetical(
        await c.db.q<any>(
          `select u.id, u.email, u.first_name, u.last_name, u.job_title, u.division_id, u.activity_id, u.active, u.last_login_at, u.locked_until > now() as locked, u.password_hash is not null as has_password, u.licensed, u.photo_key is not null as photo, u.presence, u.totp_confirmed_at is not null as second_factor, u.sso_subject is not null as sso, u.created_at, d.name as division, a.name as activity, coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'key', r.key, 'name', r.name) order by r.name) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '[]') as roles, (select count(*)::int from sessions s where s.user_id = u.id and s.revoked_at is null and s.expires_at > now()) as sessions from users u left join divisions d on d.id = u.division_id left join activities a on a.id = u.activity_id`,
        ),
        'lastName',
        'firstName',
      ).sort((x, y) => +y.active - +x.active),
  }),
  route({
    method: 'POST',
    path: '/admin/utilisateurs',
    tag: 'Administration',
    summary: 'Créer un compte',
    access: { profil: 'admin.utilisateurs' },
    body: userInput.extend({
      licensed: z.boolean().default(true),
      invite: z.boolean().default(false).describe('Envoyer un lien d’invitation au lieu d’un mot de passe provisoire'),
    }),
    async handler(c) {
      const { roleIds, invite, ...b } = c.body,
        id = newId('usr');
      await checkGrant(c, roleIds);
      if (await c.db.one(`select 1 from users where lower(email) = $1`, [b.email])) throw conflict('Un compte utilise déjà cette adresse.');
      await c.db.insert('users', { ...b, id });
      await c.db.insert(
        'user_roles',
        [...new Set(roleIds)].map((roleId) => ({ userId: id, roleId })),
      );
      await log(c, 'creer', 'utilisateur', id, `Compte créé : ${b.firstName} ${b.lastName}${b.licensed ? '' : ', sans licence'}`, { roles: roleIds });
      if (roleIds.length) await redesignate(c.db, c.user, c.requestId);
      // Une entreprise qui a fermé la connexion par mot de passe n'en attribue pas : la personne reçoit l'adresse de l'annuaire.
      if (invite || !(await passwordAllowed(c.host, id, c.db))) return { id, ...(await inviteLink(c.host, c.db, { id, ...b }, c.user)) };
      const password = provisional();
      await c.db.update('users', id, { passwordHash: await hashPassword(password), mustChangePassword: true });
      return { id, password };
    },
  }),
  route({
    method: 'POST',
    path: '/admin/utilisateurs/:id/invitation',
    tag: 'Administration',
    summary: 'Envoyer un lien pour choisir son mot de passe',
    access: { profil: 'admin.utilisateurs' },
    async handler(c) {
      const u = await c.db.one<any>(`select id, email, first_name, last_name from users where id = $1 and active`, [c.params.id]);
      if (!u) throw notFound('Compte actif');
      await notAbove(c, u.id);
      const made = await inviteLink(c.host, c.db, u, c.user);
      await log(c, 'inviter', 'utilisateur', u.id, `Lien d’accès créé pour ${u.firstName} ${u.lastName}`);
      return made;
    },
  }),
  route({
    method: 'PATCH',
    path: '/admin/utilisateurs/:id',
    tag: 'Administration',
    summary: 'Modifier un compte ou ses rôles',
    access: { profil: 'admin.utilisateurs' },
    body: userInput.extend({ active: z.boolean(), licensed: z.boolean() }).partial(),
    async handler(c) {
      const u = await c.db.one<any>(`select * from users where id = $1`, [c.params.id]),
        { roleIds, ...b } = patchOf(c);
      if (!u) throw notFound('Compte');
      if (u.id === c.user.id && (b.active === false || b.licensed === false || roleIds))
        throw conflict('Vous ne pouvez ni désactiver votre compte ni changer vos propres rôles.');
      await notAbove(c, u.id);
      const before = (await c.db.q<any>(`select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1`, [u.id])).map(
        (r) => r.name,
      );
      await c.db.update('users', u.id, b);
      if (roleIds) {
        await checkGrant(c, roleIds);
        await c.db.remove('user_roles', { userId: u.id });
        await c.db.insert(
          'user_roles',
          [...new Set(roleIds as string[])].map((roleId) => ({ userId: u.id, roleId })),
        );
      }
      if (b.active === false || b.licensed === false)
        await c.db.q(`update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [u.id]);
      await keepAdmin(c.db);
      if (b.active !== undefined || roleIds) await redesignate(c.db, c.user, c.requestId);
      await log(
        c,
        b.active === false ? 'desactiver' : 'modifier',
        'utilisateur',
        u.id,
        `Compte modifié : ${u.firstName} ${u.lastName}${roleIds ? ', rôles' : ''}${b.active === false ? ', désactivé' : ''}${b.licensed === false ? ', licence retirée' : b.licensed ? ', licence attribuée' : ''}`,
        {
          avant: Object.fromEntries(Object.keys(b).map((k) => [k, u[k] ?? null])),
          apres: b,
          ...(roleIds
            ? {
                rolesAvant: before,
                rolesApres: (await c.db.q<any>(`select name from roles where id = any($1::text[])`, [roleIds])).map((r) => r.name),
              }
            : {}),
        },
      );
    },
  }),
  route({
    method: 'POST',
    path: '/admin/utilisateurs/:id/mot-de-passe',
    tag: 'Administration',
    summary: 'Attribuer un mot de passe provisoire et retirer le second facteur',
    access: { profil: 'admin.utilisateurs' },
    async handler(c) {
      const id = c.params.id!,
        u = await c.db.one<any>(`select first_name, last_name, email, totp_confirmed_at is not null as second_factor from users where id = $1`, [id]);
      if (!u) throw notFound('Compte');
      await notAbove(c, id);
      if (!(await passwordAllowed(c.host, id, c.db)))
        throw conflict('Votre entreprise a fermé la connexion par mot de passe : cette personne entre par l’annuaire.');
      let password = provisional();
      while (weakness(password, u.email)) password = provisional();
      // Le second facteur part avec : c'est le recours de qui a perdu son téléphone et ses codes de secours.
      await c.db.update('users', id, {
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
        failedLogins: 0,
        lockedUntil: null,
        totpSecret: null,
        totpConfirmedAt: null,
        recoveryCodes: [],
      });
      await c.db.q(`update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [id]);
      await log(
        c,
        'mot_de_passe',
        'utilisateur',
        id,
        `Mot de passe réinitialisé pour ${u.firstName} ${u.lastName}${u.secondFactor ? ', second facteur retiré' : ''}`,
      );
      await notify(
        c.db,
        [id],
        {
          kind: 'securite',
          title: 'Votre mot de passe a été réinitialisé',
          body: `Par ${c.user.firstName} ${c.user.lastName}. Vos sessions ouvertes ont été fermées${u.secondFactor ? ' et votre second facteur retiré : activez-le de nouveau depuis votre profil' : ''}.`,
        },
        c.user.id,
      );
      return { password };
    },
  }),
  route({
    method: 'GET',
    path: '/admin/roles',
    tag: 'Administration',
    summary: 'Lister les rôles',
    access: { profil: ['admin.roles', 'admin.utilisateurs'] },
    handler: (c) =>
      c.db.q(
        `select r.*, (select count(*)::int from user_roles ur join users u on u.id = ur.user_id where ur.role_id = r.id and u.active) as users from roles r order by r.system desc, r.name`,
      ),
  }),
  route({
    method: 'POST',
    path: '/admin/roles',
    tag: 'Administration',
    summary: 'Créer un rôle',
    access: { profil: 'admin.roles' },
    body: z.object({
      name: z.string().trim().min(3).max(80),
      description: z.string().trim().max(300).default(''),
      permissions: z.array(z.enum(Object.keys(PERMISSIONS) as [Permission, ...Permission[]])).min(1),
    }),
    async handler(c) {
      const id = newId('rol'),
        key = `perso_${newToken().slice(0, 8)}`;
      await c.db.insert('roles', { id, key, ...c.body });
      await log(c, 'creer', 'role', id, `Rôle créé : ${c.body.name}`, { permissions: c.body.permissions });
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/admin/roles/:id',
    tag: 'Administration',
    summary: 'Modifier les permissions d’un rôle',
    access: { profil: 'admin.roles' },
    body: z
      .object({
        name: z.string().trim().min(3).max(80),
        description: z.string().trim().max(300),
        permissions: z.array(z.enum(Object.keys(PERMISSIONS) as [Permission, ...Permission[]])).min(1),
      })
      .partial(),
    async handler(c) {
      const r = await c.db.one<any>(`select * from roles where id = $1`, [c.params.id]),
        b = patchOf(c);
      if (!r) throw notFound('Rôle');
      await notOwn(c, r.id, b.permissions);
      await c.db.update('roles', r.id, b);
      await keepAdmin(c.db);
      if (b.permissions) await redesignate(c.db, c.user, c.requestId);
      const now = new Set<string>(b.permissions ?? r.permissions),
        was = new Set<string>(r.permissions);
      await log(c, 'modifier', 'role', r.id, `Rôle modifié : ${r.name}`, {
        ajoutees: [...now].filter((x) => !was.has(x)),
        retirees: [...was].filter((x) => !now.has(x)),
      });
    },
  }),
  route({
    method: 'POST',
    path: '/admin/roles/:id/origine',
    tag: 'Administration',
    summary: 'Rétablir un rôle livré',
    access: { profil: 'admin.roles' },
    async handler(c) {
      const r = await c.db.one<any>(`select * from roles where id = $1`, [c.params.id]),
        d = r && DEFAULT_ROLES[r.key as keyof typeof DEFAULT_ROLES];
      if (!d) throw notFound('Rôle livré');
      await notOwn(c, r.id, d.permissions);
      await c.db.update('roles', r.id, { name: d.name, description: d.description, permissions: [...new Set(d.permissions)] });
      await keepAdmin(c.db);
      await log(c, 'retablir', 'role', r.id, `Rôle rétabli : ${d.name}`);
    },
  }),
  route({
    method: 'DELETE',
    path: '/admin/roles/:id',
    tag: 'Administration',
    summary: 'Supprimer un rôle personnalisé',
    access: { profil: 'admin.roles' },
    async handler(c) {
      const r = await c.db.one<any>(`select r.*, (select count(*)::int from user_roles where role_id = r.id) as n from roles r where id = $1`, [
        c.params.id,
      ]);
      if (!r) throw notFound('Rôle');
      if (r.system) throw conflict('Un rôle livré se modifie mais ne se supprime pas.');
      if (r.n) throw conflict(`${plural(r.n, 'compte porte', 'comptes portent')} encore ce rôle.`);
      await c.db.remove('roles', r.id);
      await log(c, 'supprimer', 'role', r.id, `Rôle supprimé : ${r.name}`);
    },
  }),
  route({
    method: 'GET',
    path: '/admin/sessions',
    tag: 'Administration',
    summary: 'Sessions ouvertes',
    access: { profil: 'admin.utilisateurs' },
    handler: (c) =>
      c.db.q(
        `select left(s.id, 16) as id, s.created_at, s.last_seen_at, s.expires_at, s.user_agent, s.ip, s.id = $1 as current, ${PERSON('u', 'person')} from sessions s join users u on u.id = s.user_id where s.revoked_at is null and s.expires_at > now() order by s.last_seen_at desc limit 200`,
        [c.sessionId ?? ''],
      ),
  }),
  route({
    method: 'DELETE',
    path: '/admin/sessions/:id',
    tag: 'Administration',
    summary: 'Fermer une session',
    access: { profil: 'admin.utilisateurs' },
    async handler(c) {
      if (!/^[0-9a-f]{16}$/.test(c.params.id!)) throw notFound('Session');
      const n = await c.db.q(`update sessions set revoked_at = now() where left(id, 16) = $1 and revoked_at is null returning id`, [c.params.id]);
      if (!n.length) throw notFound('Session');
      await log(c, 'fermer', 'session', null, 'Session fermée par un administrateur');
    },
  }),
  route({
    method: 'GET',
    path: '/admin/cles',
    tag: 'Administration',
    summary: 'Clés d’accès à l’API',
    access: { profil: 'admin.integrations' },
    handler: (c) =>
      c.db.q(
        `select k.id, k.name, k.prefix, k.created_at, k.expires_at, k.last_used_at, k.revoked_at, ${PERSON('u', 'person')} from api_keys k join users u on u.id = k.user_id order by k.created_at desc`,
      ),
  }),
  route({
    method: 'POST',
    path: '/admin/cles',
    tag: 'Administration',
    summary: 'Créer une clé d’API',
    access: { profil: 'admin.integrations' },
    body: z.object({ name: z.string().trim().min(3).max(80), userId: z.string(), days: z.number().int().min(1).max(365).default(90) }),
    async handler(c) {
      const u = await c.db.one<any>(
        `select id, first_name, last_name, coalesce((select array_agg(distinct p) from user_roles ur join roles r on r.id = ur.role_id, unnest(r.permissions) p where ur.user_id = users.id), '{}') as permissions from users where id = $1 and active`,
        [c.body.userId],
      );
      if (!u) throw invalid('Compte inconnu ou inactif.');
      if (u.permissions.some((p: Permission) => !c.user.permissions.has(p)) && !c.can('admin.roles'))
        throw new AppError(403, 'interdit', 'Ce compte a des droits supérieurs aux vôtres.');
      const key = `${API_KEY_PREFIX}_${newToken()}`,
        id = newId('cle');
      await c.db.insert('api_keys', {
        id,
        name: c.body.name,
        prefix: key.slice(0, 9),
        keyHash: await sha256(key),
        userId: u.id,
        createdBy: c.user.id,
        expiresAt: new Date(Date.now() + c.body.days * 86_400_000).toISOString(),
      });
      await log(c, 'creer', 'cle_api', id, `Clé d’API créée : ${c.body.name}, au nom ${ofName(`${u.firstName} ${u.lastName}`)}`);
      await notify(
        c.db,
        [u.id],
        {
          kind: 'securite',
          title: 'Une clé d’API agit en votre nom',
          body: `« ${c.body.name} », créée par ${c.user.firstName} ${c.user.lastName}, valable ${c.body.days} jours.`,
        },
        c.user.id,
      );
      return { id, key };
    },
  }),
  route({
    method: 'DELETE',
    path: '/admin/cles/:id',
    tag: 'Administration',
    summary: 'Révoquer une clé d’API',
    access: { profil: 'admin.integrations' },
    async handler(c) {
      if (!(await c.db.q(`update api_keys set revoked_at = now() where id = $1 and revoked_at is null returning id`, [c.params.id])).length)
        throw notFound('Clé');
      await log(c, 'revoquer', 'cle_api', c.params.id!, 'Clé d’API révoquée');
    },
  }),

  route({
    method: 'GET',
    path: '/admin/referentiels/:nom',
    tag: 'Référentiels',
    summary: 'Lire un référentiel',
    access: { profil: ['admin.referentiels', 'admin.organisation', 'chiffrage.modifier'] },
    handler: (c) => {
      const r = REFS[c.params.nom!];
      if (!r) throw notFound('Référentiel');
      return c.db.q(
        `select ${r.select ?? `d.* from ${r.table} d`} order by ${r.order
          .split(', ')
          .map((x) => `d.${x}`)
          .join(', ')}`,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/admin/referentiels/:nom',
    tag: 'Référentiels',
    summary: 'Ajouter une entrée',
    access: { profil: ['admin.referentiels', 'admin.organisation'] },
    body: z.record(z.string(), z.unknown()),
    async handler(c) {
      const r = refOf(c),
        p = r.schema.safeParse(c.body);
      if (!p.success) refuse(p.error);
      await r.check?.(c, p.data);
      const id = newId(r.prefix);
      await c.db.insert(r.table, { id, ...p.data }).catch(unique);
      await log(c, 'creer', r.table, id, `${r.label}, ajout : ${(p.data as any).name ?? (p.data as any).label}`, p.data);
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/admin/referentiels/:nom/:id',
    tag: 'Référentiels',
    summary: 'Modifier une entrée',
    access: { profil: ['admin.referentiels', 'admin.organisation'] },
    body: z.record(z.string(), z.unknown()),
    async handler(c) {
      const r = refOf(c),
        old = await c.db.one<any>(`select * from ${r.table} where id = $1`, [c.params.id]);
      if (!old) throw notFound(r.label);
      const p = r.schema.safeParse({ ...old, ...c.body });
      if (!p.success) refuse(p.error);
      await r.check?.(c, p.data);
      await c.db.update(r.table, old.id, p.data as Record<string, unknown>).catch(unique);
      if (r.table === 'profiles' && (p.data as any).key !== old.key)
        for (const t of ['effort_references', 'service_catalog'])
          await c.db.q(`update ${t} set profile_key = $2 where profile_key = $1`, [old.key, (p.data as any).key]);
      const changed = Object.keys(c.body).filter((k) => JSON.stringify((old as any)[k]) !== JSON.stringify((p.data as any)[k]));
      await log(c, 'modifier', r.table, old.id, `${r.label}, modification : ${old.name ?? old.label}`, {
        avant: Object.fromEntries(changed.map((k) => [k, old[k]])),
        apres: Object.fromEntries(changed.map((k) => [k, (p.data as any)[k]])),
      });
      if (['divisions', 'activities'].includes(r.table) && changed.some((k) => ['directorId', 'leadId', 'divisionId'].includes(k)))
        await redesignate(c.db, c.user, c.requestId);
    },
  }),
  route({
    method: 'DELETE',
    path: '/admin/referentiels/:nom/:id',
    tag: 'Référentiels',
    summary: 'Retirer une entrée jamais utilisée',
    access: { profil: ['admin.referentiels', 'admin.organisation'] },
    async handler(c) {
      const r = refOf(c),
        old = await c.db.one<any>(`select * from ${r.table} where id = $1`, [c.params.id]);
      if (!old) throw notFound(r.label);
      if (r.used && (await c.db.one(r.used, [old.id])))
        throw conflict('Cette entrée est utilisée ailleurs : désactivez-la, ce qui s’y rattache reste lisible.');
      await c.db.remove(r.table, old.id);
      await log(c, 'supprimer', r.table, old.id, `${r.label}, retrait : ${old.name ?? old.label}`);
    },
  }),
  route({
    method: 'GET',
    path: '/admin/grilles',
    tag: 'Référentiels',
    summary: 'Grilles tarifaires',
    access: { profil: ['admin.referentiels', 'chiffrage.couts.voir'] },
    handler: (c) =>
      c.db.q(
        `select g.*, k.name as client_name, d.name as division_name, ${PERSON('u', 'author')}, coalesce((select jsonb_agg(jsonb_build_object('profileId', r.profile_id, 'seniority', r.seniority, 'dailyRate', r.daily_rate, 'dailyCost', r.daily_cost)) from rates r where r.rate_card_id = g.id), '[]') as rates, (select count(*)::int from estimate_versions v where v.rate_card_id = g.id) as uses from rate_cards g left join clients k on k.id = g.client_id left join divisions d on d.id = g.division_id left join users u on u.id = g.created_by order by g.active desc, g.valid_from desc`,
      ),
  }),
  route({
    method: 'PUT',
    path: '/admin/grilles/:id',
    tag: 'Référentiels',
    summary: 'Créer ou remplacer une grille tarifaire',
    access: { profil: 'admin.referentiels' },
    body: z.object({
      name: z.string().trim().min(3).max(120),
      source: z.string().trim().min(5, 'indiquez l’origine des tarifs').max(300),
      clientId: z.string().nullish(),
      divisionId: z.string().nullish(),
      validFrom: day,
      validTo: day.nullish(),
      active: z.boolean().default(true),
      rates: z
        .array(
          z.object({
            profileId: z.string(),
            seniority: senior,
            dailyRate: z.number().positive().max(5000),
            dailyCost: z.number().positive().max(5000).nullish(),
          }),
        )
        .max(400),
    }),
    async handler(c) {
      const { rates, ...b } = c.body,
        old = c.params.id === 'nouvelle' ? null : await c.db.one<any>(`select * from rate_cards where id = $1`, [c.params.id]),
        id = old?.id ?? newId('gri');
      if (c.params.id !== 'nouvelle' && !old) throw notFound('Grille');
      if (b.validTo && b.validTo < b.validFrom) throw invalid('La fin de validité précède le début.');
      if (new Set(rates.map((r) => `${r.profileId}|${r.seniority}`)).size !== rates.length)
        throw invalid('Un profil apparaît deux fois avec la même séniorité.');
      const before = new Map(
        (await c.db.q<any>(`select profile_id, seniority, daily_rate, daily_cost from rates where rate_card_id = $1`, [id])).map((r) => [
          `${r.profileId}|${r.seniority}`,
          r,
        ]),
      );
      if (old) await c.db.update('rate_cards', id, b);
      else await c.db.insert('rate_cards', { id, ...b, createdBy: c.user.id });
      await c.db.remove('rates', { rateCardId: id });
      await c.db.insert(
        'rates',
        rates.map((r) => ({ id: newId('tar'), rateCardId: id, ...r })),
      );
      // Les chiffrages déjà établis gardent leurs tarifs : une grille ne s'applique qu'aux calculs à venir.
      await log(c, old ? 'modifier' : 'creer', 'grille', id, `Grille tarifaire ${old ? 'modifiée' : 'créée'} : ${b.name}`, {
        tarifs: rates.filter((r) => {
          const o = before.get(`${r.profileId}|${r.seniority}`);
          return !o || o.dailyRate !== r.dailyRate || o.dailyCost !== (r.dailyCost ?? null);
        }).length,
        retires: [...before.keys()].filter((k) => !rates.some((r) => `${r.profileId}|${r.seniority}` === k)).length,
      });
      return { id };
    },
  }),

  route({
    method: 'GET',
    path: '/admin/circuits',
    tag: 'Circuits',
    summary: 'Circuits de validation',
    access: { profil: 'admin.workflows' },
    handler: (c) => c.db.q(`select * from approval_policies order by object_type, position`),
  }),
  route({
    method: 'PUT',
    path: '/admin/circuits/:id',
    tag: 'Circuits',
    summary: 'Créer ou modifier un circuit',
    access: { profil: 'admin.workflows' },
    body: policyInput,
    async handler(c) {
      const old = c.params.id === 'nouveau' ? null : await c.db.one<any>(`select * from approval_policies where id = $1`, [c.params.id]),
        id = old?.id ?? newId('cir');
      if (c.params.id !== 'nouveau' && !old) throw notFound('Circuit');
      if (old) await c.db.update('approval_policies', id, { ...c.body, updatedAt: new Date().toISOString() });
      else await c.db.insert('approval_policies', { id, ...c.body });
      await keepPolicies(c.db);
      await log(c, old ? 'modifier' : 'creer', 'circuit', id, `Circuit ${old ? 'modifié' : 'créé'} : ${c.body.name}`, { avant: old, apres: c.body });
      return { id };
    },
  }),
  route({
    method: 'DELETE',
    path: '/admin/circuits/:id',
    tag: 'Circuits',
    summary: 'Supprimer un circuit',
    access: { profil: 'admin.workflows' },
    async handler(c) {
      const p = await c.db.one<any>(`select * from approval_policies where id = $1`, [c.params.id]);
      if (!p) throw notFound('Circuit');
      await c.db.remove('approval_policies', p.id);
      await keepPolicies(c.db);
      await log(c, 'supprimer', 'circuit', p.id, `Circuit supprimé : ${p.name}`, p);
    },
  }),
  route({
    method: 'POST',
    path: '/admin/circuits/simulation',
    tag: 'Circuits',
    summary: 'Tester le choix d’un circuit',
    access: { profil: 'admin.workflows' },
    body: z.object({
      objectType: z.enum(Object.keys(POLICY_OBJECTS) as [PolicyObject, ...PolicyObject[]]),
      amount: z.number().nullable(),
      marginRate: z.number().nullable(),
      serviceType: z.enum(Object.keys(SERVICE_TYPES) as [ServiceType, ...ServiceType[]]),
      divisionId: z.string().nullable(),
      riskLevel: z.enum(['faible', 'moyen', 'eleve']),
    }),
    async handler(c) {
      const x: ApprovalContext = { ...c.body, activityIds: [], ownerId: '' },
        p = (await c.db.q<any>(`select * from approval_policies where object_type = $1 and active order by position`, [c.body.objectType])).find(
          (q) => matches(q.conditions, x),
        );
      return p ? { id: p.id, name: p.name, steps: p.steps, reasons: reasons(p.conditions, x) } : { id: null, name: null, steps: [], reasons: [] };
    },
  }),

  route({
    method: 'GET',
    path: '/admin/reglages',
    tag: 'Réglages',
    summary: 'Lire les réglages',
    access: { profil: ['admin.securite', 'admin.organisation', 'admin.workflows', 'admin.referentiels', 'admin.ia', 'admin.donnees'] },
    async handler(c) {
      const rows = new Map((await c.db.q<any>(`select key, value from settings`)).map((s) => [s.key, s.value]));
      return Object.fromEntries(
        Object.entries(SETTINGS)
          .filter(([, s]) => c.can(s.permission))
          .map(([k]) => [k, rows.get(k) ?? (DEFAULT_SETTINGS as Record<string, unknown>)[k]]),
      );
    },
  }),
  route({
    method: 'PUT',
    path: '/admin/reglages/:cle',
    tag: 'Réglages',
    summary: 'Modifier un réglage',
    access: { profil: ['admin.securite', 'admin.organisation', 'admin.workflows', 'admin.referentiels', 'admin.ia', 'admin.donnees'] },
    body: z.unknown(),
    async handler(c) {
      const s = SETTINGS[c.params.cle!];
      if (!s) throw notFound('Réglage');
      c.need(s.permission);
      const p = s.schema.safeParse(c.body);
      if (!p.success) refuse(p.error);
      const old = await c.db.one<any>(`select value from settings where key = $1`, [c.params.cle]);
      await c.db.q(
        `insert into settings (key, value, updated_by) values ($1, $2::jsonb, $3) on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
        [c.params.cle, JSON.stringify(p.data), c.user.id],
      );
      if (c.params.cle === 'ia') {
        const by = (x: any) => (x?.enabled && x.embeddings ? `${x.embeddings.provider}/${x.embeddings.model}` : '');
        if (by(old?.value) !== by(p.data)) await rebuildIndex(c.db);
      }
      await log(c, 'regler', 'reglage', c.params.cle!, `Réglage modifié : ${c.params.cle}`, { avant: old?.value, apres: p.data });
    },
  }),
  route({
    method: 'GET',
    path: '/admin/ia',
    tag: 'Intelligence artificielle',
    summary: 'État, usage et coût de Claude',
    access: { profil: 'admin.ia' },
    async handler(c) {
      const s = await c.host.ai.status(c.db),
        p: unknown[] = [],
        shut = hiddenSql(c.user, p);
      return {
        ...s,
        purposes: PURPOSES,
        usage: await c.db.q(
          `select purpose, model, count(*)::int as calls, count(*) filter (where status <> 'ok')::int as failures, sum(input_tokens)::int as input_tokens, sum(cached_tokens)::int as cached_tokens, sum(output_tokens)::int as output_tokens, sum(cost_usd)::float8 as cost_usd, avg(duration_ms)::int as avg_ms from ai_calls where at >= date_trunc('month', now()) group by purpose, model order by sum(cost_usd) desc`,
        ),
        recent: await c.db.q(
          `select i.id, i.at, i.purpose, i.model, i.prompt_version, i.input_tokens, i.output_tokens, i.cost_usd, i.duration_ms, i.status, i.error, i.request_id, case when not ${shut} then a.reference end as reference, ${PERSON('u', 'person')} from ai_calls i left join affairs a on a.id = i.affair_id left join users u on u.id = i.user_id order by i.at desc limit 50`,
          p,
        ),
      };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/admin/ia/essai',
    tag: 'Intelligence artificielle',
    summary: 'Vérifier la clé et le modèle par un appel réel',
    access: { profil: 'admin.ia' },
    async handler(c) {
      const t = Date.now(),
        { data, model } = await c.host.ai.run(c.db, {
          purpose: 'connaissance',
          system: 'Réponds en français.',
          prompt: 'Renvoie le mot « prêt ».',
          schema: z.object({ mot: z.string().max(20) }),
          effort: 'low',
          maxTokens: 400,
          userId: c.user.id,
        });
      return { ok: /pr[êe]t/i.test(data.mot), model, ms: Date.now() - t };
    },
  }),

  route({
    method: 'GET',
    path: '/admin/journal',
    tag: 'Journaux',
    summary: 'Consulter le journal',
    access: { profil: 'admin.journaux' },
    query: z.object({
      q: z.string().optional(),
      acteur: z.string().optional(),
      objet: z.string().optional(),
      affaire: z.string().optional(),
      avant: z.coerce.number().optional(),
      limite: z.coerce.number().int().min(1).max(500).default(100),
    }),
    async handler(c) {
      const p: unknown[] = [],
        $ = (v: unknown) => `$${p.push(v)}`,
        w = ['true'],
        q = c.query,
        shut = hiddenSql(c.user, p);
      /* Chercher un mot dans une ligne tue dirait qu'elle le contient. */ if (q.q) w.push(`l.summary ilike ${$(`%${q.q}%`)}`, `not ${shut}`);
      if (q.acteur) w.push(`l.actor_id = ${$(q.acteur)}`);
      if (q.objet) w.push(`l.object_type = ${$(q.objet)}`);
      if (q.affaire) w.push(`l.affair_id = ${$(q.affaire)}`, `not ${shut}`);
      if (q.avant) w.push(`l.seq < ${$(q.avant)}`);
      /* Le détail d'une affaire peut contenir un prix : l'administrateur en voit la trace, pas le contenu. */ const rows = await c.db.q<any>(
          `select l.seq, l.at, l.actor_id, l.actor_label, l.action, l.object_type, l.request_id, left(l.hash, 12) as hash, case when l.affair_id is null then l.details end as details, ${TOLD(shut)} from audit_log l left join affairs a on a.id = l.affair_id where ${w.join(' and ')} order by l.seq desc limit ${q.limite}`,
          p,
        ),
        can = (x: Permission) => c.user.permissions.has(x),
        see = seesOf(can);
      return rows.map(({ shut: tu, ...r }) =>
        tu ? { ...r, summary: HIDDEN } : !r.affairId ? r : { ...r, summary: readable(r.objectType, can) ? redact(r.summary, see) : r.action },
      );
    },
  }),
  route({
    method: 'GET',
    path: '/admin/journal/integrite',
    tag: 'Journaux',
    summary: 'Vérifier la chaîne du journal',
    access: { profil: 'admin.journaux' },
    handler: (c) => verifyJournal(c.db),
  }),
  route({
    method: 'GET',
    path: '/admin/journal/export',
    tag: 'Journaux',
    summary: 'Exporter le journal (CSV)',
    access: { profil: 'admin.journaux' },
    async handler(c) {
      const p: unknown[] = [],
        rows = await c.db.q<any>(
          `select l.seq, l.at, l.actor_label, l.action, l.object_type, ${TOLD(hiddenSql(c.user, p))}, l.hash from audit_log l left join affairs a on a.id = l.affair_id order by l.seq`,
          p,
        ),
        cell = (v: unknown) => {
          const s = String(v ?? '');
          return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
        },
        can = (x: Permission) => c.user.permissions.has(x),
        see = seesOf(can);
      return file(
        new TextEncoder().encode(
          `\ufeff${[['Numéro', 'Date', 'Auteur', 'Action', 'Objet', 'Identifiant', 'Affaire', 'Résumé', 'Empreinte'], ...rows.map((r) => [r.seq, formatDateTime(r.at), r.actorLabel, r.action, r.objectType, r.objectId, r.reference, r.shut ? HIDDEN : !r.reference ? r.summary : readable(r.objectType, can) ? redact(r.summary, see) : r.action, r.hash])].map((l) => l.map(cell).join(';')).join('\r\n')}`,
        ),
        'Journal Adjugo.csv',
        'text/csv; charset=utf-8',
      );
    },
  }),
  route({
    method: 'GET',
    path: '/admin/travaux',
    tag: 'Travaux',
    summary: 'File des travaux',
    access: { profil: ['admin.journaux', 'admin.ia'] },
    handler(c) {
      const p: unknown[] = [],
        shut = hiddenSql(c.user, p);
      return c.db.q(
        `select j.id, j.type, j.status, j.attempts, j.max_attempts, j.progress, case when ${shut} then '${HIDDEN}' else j.step end as step, case when ${shut} and j.error is not null then 'Le motif cite une affaire à diffusion restreinte.' else j.error end as error, j.created_at, j.started_at, j.finished_at, case when not ${shut} then a.reference end as reference, ${PERSON('u', 'person')} from jobs j left join affairs a on a.id = j.affair_id left join users u on u.id = j.created_by order by j.created_at desc limit 100`,
        p,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/admin/travaux/:id/relance',
    tag: 'Travaux',
    summary: 'Relancer un travail en échec',
    access: { profil: ['admin.journaux', 'admin.ia'] },
    async handler(c) {
      if (
        !(
          await c.db.q(
            `update jobs set status = 'en_attente', attempts = 0, run_after = now(), error = null, finished_at = null where id = $1 and status = 'echec' returning id`,
            [c.params.id],
          )
        ).length
      )
        throw conflict('Seul un travail en échec se relance.');
      await log(c, 'relancer', 'travail', c.params.id!, 'Travail relancé');
    },
  }),
];
export type { AiSettings };
