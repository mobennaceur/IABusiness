/** Connexion, profil, notifications, annuaire interne et suivi des travaux. */
import { z } from 'zod';
import { ofName } from '@shared/format.ts';
import { visibleSql } from '../kernel/access.ts';
import { COOKIE, openSession, SESSION_HOURS } from '../kernel/auth.ts';
import { hashPassword, verifyPassword } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { alphabetical } from '../kernel/order.ts';
import { route, type Host, type Route } from '../kernel/route.ts';
import { PERSON } from './common.ts';

export const MAX_FAILURES = 5, LOCK_MINUTES = 15;
/** Exigences sur un mot de passe. Renvoie le motif de refus, ou null. */
export function weakness(p: string, email = ''): string | null {
  if (p.length < 12) return 'Douze caractères au minimum.';
  if (new Set(p).size < 6) return 'Trop de caractères répétés.';
  if (email && p.toLowerCase().includes(email.split('@')[0]!.toLowerCase())) return 'Le mot de passe ne doit pas contenir votre identifiant.';
  if (/^(motdepasse|password|azerty|qwerty|123456)/i.test(p)) return 'Ce mot de passe figure parmi les plus courants.';
  return null;
}
const cookie = (request: Request, value: string, maxAge: number) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${request.url.startsWith('https:') || request.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : ''}`;
async function signIn(host: Host, db: Db, request: Request, user: { id: string; firstName: string; lastName: string }, how: string): Promise<Response> {
  const { token, expiresAt } = await openSession(db, user.id, request, request.headers.get('x-client-ip') ?? undefined);
  await journal(db, user, { action: 'connexion', objectType: 'session', summary: how });
  // Dans le navigateur, aucun cookie n'est possible : le jeton reste dans l'onglet et part en en-tête.
  return Response.json(host.mode === 'navigateur' ? { token, expiresAt } : { expiresAt }, { headers: { 'cache-control': 'no-store', ...(host.mode === 'serveur' ? { 'set-cookie': cookie(request, token, SESSION_HOURS * 3600) } : {}) } });
}
const demoList = async (db: Db) => alphabetical(await db.q(`select u.id, u.first_name, u.last_name, u.job_title, (select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id order by r.name limit 1) as role, (select r.key from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id order by r.name limit 1) as role_key, d.name as division, a.name as activity from users u left join divisions d on d.id = u.division_id left join activities a on a.id = u.activity_id where u.active and u.email like '%.exemple'`), 'lastName', 'firstName');

export const sessionRoutes: Route[] = [
  route({ method: 'GET', path: '/etat', tag: 'Session', summary: 'État de l’application', access: 'public', async handler(c) { const firm = await c.db.one<any>(`select value from settings where key = 'cabinet'`), n = await c.db.one<any>(`select count(*)::int as n from users where active`); return { mode: c.host.mode, demo: c.host.demo, version: c.host.version, firm: firm?.value ?? null, initialised: n!.n > 0, accounts: c.host.demo ? await demoList(c.db) : [] }; } }),
  route({
    // Hors transaction : le compteur d'échecs doit survivre au refus de connexion.
    external: true, method: 'POST', path: '/session', tag: 'Session', summary: 'Se connecter', access: 'public', body: z.object({ email: z.string().trim().max(200), password: z.string().max(400) }),
    async handler(c) {
      const u = await c.db.one<any>(`select id, first_name, last_name, password_hash, active, failed_logins, locked_until > now() as locked from users where lower(email) = lower($1)`, [c.body.email]), ok = await verifyPassword(c.body.password, u?.passwordHash ?? null), /* Une seule réponse, que le compte existe ou non, qu'il soit verrouillé ou non : elle n'apprend rien à qui essaie des adresses. */ refuse = () => new AppError(401, 'identifiants', `Adresse ou mot de passe incorrect. Après ${MAX_FAILURES} échecs, un compte se verrouille ${LOCK_MINUTES} minutes.`);
      if (u?.locked) throw refuse();
      if (!u || !u.active || !ok) {
        if (u) { await c.db.q(`update users set failed_logins = failed_logins + 1, locked_until = case when failed_logins + 1 >= $2 then now() + make_interval(mins => $3) else locked_until end where id = $1`, [u.id, MAX_FAILURES, LOCK_MINUTES]); if (u.failedLogins + 1 === MAX_FAILURES) await c.db.tx((t) => journal(t, SYSTEM, { action: 'verrouiller', objectType: 'utilisateur', objectId: u.id, summary: `Compte ${ofName(`${u.firstName} ${u.lastName}`)} verrouillé après ${MAX_FAILURES} échecs` })); }
        throw refuse();
      }
      return c.db.tx((t) => signIn(c.host, t, c.request, u, 'Connexion par mot de passe'));
    },
  }),
  route({ method: 'POST', path: '/session/demonstration', tag: 'Session', summary: 'Ouvrir un compte de démonstration', access: 'public', body: z.object({ userId: z.string() }), async handler(c) { if (!c.host.demo) throw notFound('Compte'); const u = await c.db.one<any>(`select id, first_name, last_name from users where id = $1 and active and email like '%.exemple'`, [c.body.userId]); if (!u) throw notFound('Compte'); return signIn(c.host, c.db, c.request, u, 'Connexion à un compte de démonstration'); } }),
  route({ method: 'DELETE', path: '/session', tag: 'Session', summary: 'Se déconnecter', access: 'connecte', async handler(c) { if (c.sessionId) await c.db.q(`update sessions set revoked_at = now() where id = $1`, [c.sessionId]); await journal(c.db, c.user, { action: 'deconnexion', objectType: 'session', summary: 'Déconnexion' }, c.requestId); return new Response(null, { status: 204, headers: c.host.mode === 'serveur' ? { 'set-cookie': cookie(c.request, '', 0) } : {} }); } }),
  route({
    method: 'GET', path: '/moi', tag: 'Session', summary: 'Profil et permissions de la personne connectée', access: 'connecte',
    async handler(c) { const u = c.user, n = await c.db.one<any>(`select (select count(*)::int from notifications where user_id = $1 and read_at is null) as unread, (select count(*)::int from approvals a join approval_steps s on s.approval_id = a.id where a.status = 'en_cours' and s.status = 'a_decider' and $1 = any(s.approver_ids)) as approvals, (select count(*)::int from tasks t join affairs a on a.id = t.affair_id where t.assignee_id = $1 and t.status in ('a_faire', 'en_cours', 'bloquee') and (t.gate is null or t.gate = 'revue') and a.state = 'active' and a.stage not in ('remise', 'resultat', 'rex', 'cloture')) as tasks`, [u.id]), org = await c.db.one<any>(`select (select name from divisions where id = $1) as division, (select name from activities where id = $2) as activity`, [u.divisionId, u.activityId]); return { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, jobTitle: u.jobTitle, divisionId: u.divisionId, activityId: u.activityId, ...org, roles: u.roles, permissions: [...u.permissions], mustChangePassword: u.mustChangePassword, leads: u.leads, divisions: u.divisions, counters: n, host: { mode: c.host.mode, demo: c.host.demo, version: c.host.version } }; },
  }),
  route({
    method: 'PUT', path: '/moi/mot-de-passe', tag: 'Session', summary: 'Changer son mot de passe', access: 'connecte', body: z.object({ current: z.string().max(400), next: z.string().max(400) }),
    async handler(c) { const u = await c.db.one<any>(`select password_hash from users where id = $1`, [c.user.id]), weak = weakness(c.body.next, c.user.email); if (!(await verifyPassword(c.body.current, u!.passwordHash))) throw invalid('Le mot de passe actuel est incorrect.'); if (weak) throw invalid(weak); if (c.body.next === c.body.current) throw invalid('Choisissez un mot de passe différent de l’actuel.'); await c.db.update('users', c.user.id, { passwordHash: await hashPassword(c.body.next), mustChangePassword: false }); await c.db.q(`update sessions set revoked_at = now() where user_id = $1 and id is distinct from $2 and revoked_at is null`, [c.user.id, c.sessionId]); await journal(c.db, c.user, { action: 'mot_de_passe', objectType: 'utilisateur', objectId: c.user.id, summary: 'Mot de passe changé, autres sessions fermées' }, c.requestId); },
  }),
  route({ method: 'GET', path: '/notifications', tag: 'Session', summary: 'Lire ses notifications', access: 'connecte', handler: (c) => c.db.q(`select n.id, n.kind, n.title, n.body, n.link, n.read_at, n.created_at, a.reference, cl.name as client from notifications n left join affairs a on a.id = n.affair_id left join clients cl on cl.id = a.client_id where n.user_id = $1 order by n.created_at desc limit 60`, [c.user.id]) }),
  route({ method: 'POST', path: '/notifications/lecture', tag: 'Session', summary: 'Marquer des notifications comme lues', access: 'connecte', body: z.object({ ids: z.array(z.string()).max(100).optional() }), handler: (c) => c.db.q(`update notifications set read_at = now() where user_id = $1 and read_at is null and ($2::text[] is null or id = any($2::text[]))`, [c.user.id, c.body.ids ?? null]).then(() => undefined) }),
  route({
    method: 'GET', path: '/referentiels', tag: 'Session', summary: 'Personnes, divisions et activités pour les listes de choix', access: 'connecte',
    async handler(c) { return { people: alphabetical(await c.db.q(`select u.id, u.first_name, u.last_name, u.job_title, u.division_id, u.activity_id, coalesce((select array_agg(r.key) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '{}') as roles from users u where u.active`), 'lastName', 'firstName'), divisions: await c.db.q(`select d.id, d.code, d.name, d.director_id from divisions d where active order by position`), activities: await c.db.q(`select id, key, name, division_id, lead_id, color from activities where active order by position`), firm: (await c.db.one<any>(`select value from settings where key = 'cabinet'`))?.value }; },
  }),
  route({ method: 'GET', path: '/ia/etat', tag: 'Intelligence artificielle', summary: 'Disponibilité de Claude', access: 'connecte', async handler(c) { const s = await c.host.ai.status(c.db); return { ready: s.ready, reason: s.reason, source: s.source, canSetKey: c.host.mode === 'navigateur' }; } }),
  route({ external: true, method: 'PUT', path: '/ia/cle', tag: 'Intelligence artificielle', summary: 'Renseigner une clé Claude pour la session (mode autonome)', access: 'connecte', body: z.object({ key: z.string().trim().max(400).nullable() }), async handler(c) { if (c.host.mode !== 'navigateur') throw conflict('Sur un serveur, la clé se définit par la variable ANTHROPIC_API_KEY.'); if (c.body.key && !/^sk-ant-/.test(c.body.key)) throw invalid('Une clé d’API Claude commence par « sk-ant- ».'); c.host.ai.setSessionKey(c.body.key); return c.host.ai.status(c.db).then((s) => ({ ready: s.ready, reason: s.reason })); } }),
  route({ method: 'GET', path: '/travaux/:id', tag: 'Travaux', summary: 'Suivre un travail', access: 'connecte', async handler(c) { const p: unknown[] = [c.params.id], j = await c.db.one<any>(`select j.id, j.type, j.status, j.progress, j.step, j.error, j.attempts, j.affair_id, j.created_at, j.finished_at from jobs j where j.id = $1 and (j.created_by = $${p.push(c.user.id)} or exists (select 1 from affairs a where a.id = j.affair_id and ${visibleSql(c.user, p)}))`, p); if (!j) throw notFound('Travail'); return j; } }),
  route({ method: 'GET', path: '/affaires/:affairId/travaux', tag: 'Travaux', summary: 'Travaux en cours ou récents de l’affaire', access: { affaire: 'lecture' }, handler: (c) => c.db.q(`select j.id, j.type, j.status, j.progress, j.step, j.error, j.attempts, j.created_at, j.finished_at, ${PERSON('u', 'author')} from jobs j left join users u on u.id = j.created_by where j.affair_id = $1 and (j.status in ('en_attente', 'en_cours') or j.finished_at > now() - interval '10 minutes') order by j.created_at desc limit 20`, [c.affair.id]) }),
];
