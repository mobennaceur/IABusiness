/** Référentiel de compétences, niveaux des collaborateurs et couverture par l'équipe et le vivier. */
import { z } from 'zod';
import { plural } from '@shared/format.ts';
import { skillFit } from '@engine/matching.ts';
import { newId } from '../kernel/crypto.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { patchOf, route, type Ctx, type Route } from '../kernel/route.ts';
import { workloads } from './insights.ts';

export const LEVELS: Record<1 | 2 | 3 | 4, string> = { 1: 'Notions', 2: 'Autonome', 3: 'Confirmé', 4: 'Référent' };
const tag = 'Compétences',
  manage = { profil: ['staffing.gerer', 'admin.referentiels'] as ('staffing.gerer' | 'admin.referentiels')[] },
  input = z.object({
    name: z.string().trim().min(2).max(80),
    category: z.string().trim().min(2).max(60).default('Autres'),
    description: z.string().trim().max(500).nullish(),
    activityId: z.string().nullish(),
    active: z.boolean().default(true),
  });
/** Chacun tient ses propres niveaux. Un responsable d'activité tient ceux de son équipe ; la direction et l'administration, tous. */
async function mayRate(c: Ctx<any, any>, userId: string): Promise<void> {
  if (userId === c.user.id || c.user.permissions.has('staffing.gerer') || c.user.permissions.has('admin.utilisateurs')) return;
  if (c.user.leads.length && (await c.db.one(`select 1 from users where id = $1 and activity_id = any($2::text[])`, [userId, c.user.leads]))) return;
  throw forbidden('Vous ne pouvez modifier que vos compétences et celles de votre activité.');
}
export const skillRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/competences',
    tag,
    summary: 'Compétences, personnes qui les possèdent et besoins des affaires ouvertes',
    access: 'connecte',
    async handler(c) {
      const skills = await c.db.q<any>(
          `select s.id, s.name, s.category, s.description, s.active, s.activity_id, a.name as activity, a.color, coalesce((select jsonb_agg(jsonb_build_object('userId', u.id, 'name', u.first_name || ' ' || u.last_name, 'level', k.level) order by k.level desc, u.last_name) from user_skills k join users u on u.id = k.user_id and u.active where k.skill_id = s.id), '[]') as people from skills s left join activities a on a.id = s.activity_id order by s.category, s.name`,
        ),
        see = c.user.permissions.has('staffing.voir');
      const pool = see
          ? await c.db.q<any>(`select id, first_name || ' ' || last_name as name, skills, certifications, availability from consultants where active`)
          : [],
        load = await workloads(c.db);
      const people = await c.db.q<any>(
        `select u.id, u.first_name, u.last_name, u.job_title, u.presence, u.photo_key is not null as photo, a.name as activity, a.color, a.id as activity_id from users u left join activities a on a.id = u.activity_id where u.active and exists (select 1 from user_roles r join roles x on x.id = r.role_id where r.user_id = u.id and 'tache.contribuer' = any(x.permissions)) order by a.position nulls last, u.last_name`,
      );
      return {
        levels: LEVELS,
        canManage: manage.profil.some((p) => c.user.permissions.has(p)),
        skills: skills.map((s) => ({
          ...s,
          consultants: pool
            .filter((k) => skillFit(s.name, [...(k.skills as { name: string }[]).map((x) => x.name), ...k.certifications]).score >= 0.85)
            .map((k) => ({ id: k.id, name: k.name, availability: k.availability })),
        })),
        people: people.map((p) => ({ ...p, load: load.get(p.id) ?? { days: 0, rate: 0, open: 0, late: 0 } })),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/annuaire',
    tag: 'Équipe',
    summary: 'Collègues : fonction, rôle, disponibilité, compétences et charge',
    access: 'connecte',
    async handler(c) {
      const load = await workloads(c.db),
        rows = await c.db
          .q<any>(`select u.id, u.first_name, u.last_name, u.job_title, u.email, u.phone, u.photo_key is not null as photo, u.photo_key as photo_version, case when current_date between u.away_from and u.away_until then 'absent' else u.presence end as presence, u.presence_note, u.away_from, u.away_until, d.name as division, d.id as division_id, a.name as activity, a.id as activity_id, a.color, (a.lead_id = u.id) as leads, (d.director_id = u.id) as directs,
      coalesce((select jsonb_agg(jsonb_build_object('key', r.key, 'name', r.name) order by r.name) from user_roles x join roles r on r.id = x.role_id where x.user_id = u.id), '[]') as roles, coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'level', k.level) order by k.level desc, s.name) from user_skills k join skills s on s.id = k.skill_id and s.active where k.user_id = u.id), '[]') as skills
      from users u left join divisions d on d.id = u.division_id left join activities a on a.id = u.activity_id where u.active order by a.position nulls first, u.last_name`);
      return rows.map((p) => ({ ...p, load: load.get(p.id) ?? { days: 0, rate: 0, open: 0, late: 0 } }));
    },
  }),
  route({
    method: 'POST',
    path: '/competences',
    tag,
    summary: 'Ajouter une compétence',
    access: manage,
    body: input,
    async handler(c) {
      if (await c.db.one(`select 1 from skills where lower(name) = lower($1)`, [c.body.name])) throw conflict('Cette compétence existe déjà.');
      const id = newId('cmp');
      await c.db.insert('skills', { id, ...c.body });
      await journal(
        c.db,
        c.user,
        { action: 'creer', objectType: 'competence', objectId: id, summary: `Compétence ajoutée : ${c.body.name}` },
        c.requestId,
      );
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/competences/:id',
    tag,
    summary: 'Modifier ou retirer une compétence du référentiel',
    access: manage,
    body: input.partial(),
    async handler(c) {
      const b = patchOf(c),
        s = await c.db.one<any>(`select * from skills where id = $1`, [c.params.id]);
      if (!s) throw notFound('Compétence');
      if (b.name && (await c.db.one(`select 1 from skills where lower(name) = lower($1) and id <> $2`, [b.name, s.id])))
        throw conflict('Cette compétence existe déjà.');
      await c.db.update('skills', s.id, b);
      await journal(
        c.db,
        c.user,
        { action: 'modifier', objectType: 'competence', objectId: s.id, summary: `Compétence modifiée : ${b.name ?? s.name}` },
        c.requestId,
      );
    },
  }),
  route({
    method: 'DELETE',
    path: '/competences/:id',
    tag,
    summary: 'Supprimer une compétence que personne ne porte',
    access: manage,
    async handler(c) {
      const n = (await c.db.one<any>(`select count(*)::int as n from user_skills where skill_id = $1`, [c.params.id]))!.n;
      if (n) throw conflict(`${plural(n, 'personne porte', 'personnes portent')} cette compétence : retirez-la du référentiel sans la supprimer.`);
      await c.db.remove('skills', c.params.id!);
    },
  }),
  route({
    method: 'PUT',
    path: '/personnes/:id/competences',
    tag,
    summary: 'Enregistrer les compétences d’une personne',
    access: 'connecte',
    body: z.object({ skills: z.array(z.object({ skillId: z.string(), level: z.number().int().min(1).max(4) })).max(120) }),
    async handler(c) {
      const u = await c.db.one<any>(`select id, first_name, last_name from users where id = $1 and active`, [c.params.id]);
      if (!u) throw notFound('Personne');
      await mayRate(c, u.id);
      const ids = c.body.skills.map((s) => s.skillId);
      if (
        new Set(ids).size !== ids.length ||
        (ids.length && (await c.db.q(`select 1 from skills where id = any($1::text[])`, [ids])).length !== ids.length)
      )
        throw invalid('Une compétence est inconnue ou répétée.');
      await c.db.remove('user_skills', { userId: u.id });
      await c.db.insert(
        'user_skills',
        c.body.skills.map((s) => ({ userId: u.id, skillId: s.skillId, level: s.level })),
      );
      await journal(
        c.db,
        c.user,
        {
          action: 'modifier',
          objectType: 'competence',
          objectId: u.id,
          summary: `Compétences de ${u.firstName} ${u.lastName} mises à jour (${plural(ids.length, 'compétence')})`,
        },
        c.requestId,
      );
    },
  }),
];
