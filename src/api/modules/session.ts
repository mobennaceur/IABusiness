/** Connexion, profil, double authentification, notifications, annuaire interne et suivi des travaux. */
import { z } from 'zod';
import { BRAND } from '@shared/brand.ts';
import { MAIL_TOPICS, type MailTopic } from '@shared/letters.ts';
import { ofName } from '@shared/format.ts';
import { aged } from '@shared/showcase.ts';
import { firmTask, openNotice, visibleSql } from '../kernel/access.ts';
import { keepFile } from '../kernel/blobs.ts';
import { COOKIE, openSession, SESSION_HOURS, type SignInMethod } from '../kernel/auth.ts';
import type { Core, Host } from '../kernel/core.ts';
import { hashPassword, newToken, sha256, verifyPassword } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { canMail, postMail } from '../kernel/mail.ts';
import { alphabetical } from '../kernel/order.ts';
import { file, patchOf, route, type Route } from '../kernel/route.ts';
import { checkFactor, matchTotp, newRecoveryCodes, newTotpSecret, totpUri } from '../kernel/totp.ts';
import { keep, reveal } from '../kernel/vault.ts';
import { PERSON } from './common.ts';
import * as sso from './sso.ts';

export const MAX_FAILURES = 5,
  LOCK_MINUTES = 15;
/** Exigences sur un mot de passe. Renvoie le motif de refus, ou null. */
export function weakness(p: string, email = ''): string | null {
  if (p.length < 12) return 'Douze caractères au minimum.';
  if (new Set(p).size < 6) return 'Trop de caractères répétés.';
  if (email && p.toLowerCase().includes(email.split('@')[0]!.toLowerCase())) return 'Le mot de passe ne doit pas contenir votre identifiant.';
  if (/^(motdepasse|password|azerty|qwerty|123456)/i.test(p)) return 'Ce mot de passe figure parmi les plus courants.';
  return null;
}
export const cookie = (request: Request, name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${request.url.startsWith('https:') || request.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : ''}`;
/** Ouvre la session d'une personne déjà identifiée. `db` est la transaction en cours dans son entreprise. */
export async function signIn(
  host: Host,
  db: Db,
  request: Request,
  user: { id: string; firstName: string; lastName: string },
  how: string,
  method: SignInMethod = 'mot_de_passe',
): Promise<Response> {
  const { token, expiresAt } = await openSession(db, user.id, request, request.headers.get('x-client-ip') ?? undefined, method);
  await journal(db, user, { action: 'connexion', objectType: 'session', summary: how });
  // Dans le navigateur, aucun cookie n'est possible : le jeton reste dans l'onglet et part en en-tête.
  return Response.json(host.mode === 'navigateur' ? { token, expiresAt } : { expiresAt }, {
    headers: {
      'cache-control': 'no-store',
      ...(host.mode === 'serveur' ? { 'set-cookie': cookie(request, COOKIE, token, SESSION_HOURS * 3600) } : {}),
    },
  });
}
/** Un lien de réinitialisation peut partir par le serveur d'envoi commun, ou par la boîte d'une entreprise. La réponse est la même pour toutes les adresses. */
const mailSomewhere = async (core: Core): Promise<boolean> =>
  core.mail.ready ||
  !!(await core.platform.one(`select 1 from connections where kind = 'microsoft365' and status = 'operationnelle' and uses ? 'courriel' limit 1`));
/** Comptes ouverts à tous, réservés à une entreprise de démonstration. */
async function demoAccounts(core: Core): Promise<unknown[]> {
  const t = await core.platform.one<{ id: string }>(`select id from tenants where kind = 'demonstration' order by created_at limit 1`);
  if (!t) return [];
  const { db } = await core.at(t.id);
  return alphabetical(
    await db.q(
      `select u.id, u.first_name, u.last_name, u.job_title, u.photo_key is not null as photo, (select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id order by r.name limit 1) as role, (select r.key from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id order by r.name limit 1) as role_key, d.name as division, a.name as activity from users u left join divisions d on d.id = u.division_id left join activities a on a.id = u.activity_id where u.active and u.licensed and u.email like '%.exemple'`,
    ),
    'lastName',
    'firstName',
  );
}

interface Found {
  host: Host;
  user: any;
}
/** Une adresse peut exister dans plusieurs entreprises : chaque compte garde son mot de passe, vérifié dans son entreprise. */
const ACCOUNT =
  'id, email, first_name, last_name, password_hash, active, licensed, failed_logins, locked_until > now() as locked, totp_secret, totp_confirmed_at, totp_step, recovery_codes';
async function accountsOf(core: Core, email: string, tenant?: string): Promise<Found[]> {
  const rows = await core.platform.q<{ id: string; tenantId: string }>(
      `select u.id, u.tenant_id from users u join tenants t on t.id = u.tenant_id where lower(u.email) = lower($1) and ($2::text is null or t.id = $2 or t.slug = $2) order by u.created_at limit 10`,
      [email, tenant ?? null],
    ),
    out: Found[] = [];
  for (const r of rows) {
    const host = await core.at(r.tenantId),
      user = await host.db.one<any>(`select ${ACCOUNT} from users where id = $1`, [r.id]);
    if (user) out.push({ host, user });
  }
  return out;
}
async function miss({ host, user }: Found): Promise<void> {
  await host.db.q(
    `update users set failed_logins = failed_logins + 1, locked_until = case when failed_logins + 1 >= $2 then now() + make_interval(mins => $3) else locked_until end where id = $1`,
    [user.id, MAX_FAILURES, LOCK_MINUTES],
  );
  if (user.failedLogins + 1 === MAX_FAILURES)
    await host.db.tx((t) =>
      journal(t, SYSTEM, {
        action: 'verrouiller',
        objectType: 'utilisateur',
        objectId: user.id,
        summary: `Compte ${ofName(`${user.firstName} ${user.lastName}`)} verrouillé après ${MAX_FAILURES} échecs`,
      }),
    );
}
const secondFactor = ({ host, user }: Found, code: string): Promise<boolean> => checkFactor(host, host.db, 'users', user, code);

export type LinkKind = 'invitation' | 'reinitialisation';
const LIFE: Record<LinkKind, number> = { invitation: 7 * 24, reinitialisation: 1 };
/** Lien à usage unique. Le jeton part dans le courriel ; la base n'en garde que l'empreinte. */
export async function accountLink(core: Core, db: Db, userId: string, kind: LinkKind, by: string | null): Promise<string> {
  const token = newToken();
  await db.q(`update account_tokens set used_at = now() where user_id = $1 and kind = $2 and used_at is null`, [userId, kind]);
  await db.insert('account_tokens', {
    id: await sha256(token),
    userId,
    kind,
    createdBy: by,
    expiresAt: new Date(Date.now() + LIFE[kind] * 3_600_000).toISOString(),
  });
  return `${core.origin}/#/${kind === 'invitation' ? 'invitation' : 'mot-de-passe'}/${token}`;
}
/** Page de connexion d'une entreprise, pour qui doit passer par son annuaire. */
const directoryLink = (h: Host) => `${h.origin}/#/connexion/${h.tenant.slug}`;
const viaDirectory = (h: Host) =>
  new AppError(403, 'connexion_unique', 'Votre entreprise demande de passer par son annuaire.', { tenant: h.tenant.slug });
/** Invite une personne à choisir son mot de passe, ou à passer par l'annuaire si l'entreprise l'exige. Sans serveur d'envoi, le lien est rendu à qui invite, pour qu'il le transmette. */
export async function inviteLink(
  core: Host,
  db: Db,
  u: { id: string; email: string; firstName: string; lastName: string },
  by: { id: string; firstName: string; lastName: string } | null,
  kind: LinkKind = 'invitation',
): Promise<{ link: string; sent: boolean; directory: boolean }> {
  const directory = !(await sso.passwordAllowed(core, u.id, db)),
    link = directory ? directoryLink(core) : await accountLink(core, db, u.id, kind, by?.id ?? null),
    { sent } = await postMail(core, db, {
      to: u.email,
      userId: u.id,
      kind,
      subject: `${core.tenant.name} vous ouvre un accès à ${BRAND.name}`,
      body: `Bonjour ${u.firstName},\n\n${by ? `${by.firstName} ${by.lastName} vous invite` : 'Vous êtes invité'} à rejoindre l’espace ${core.tenant.name} sur ${BRAND.name}.\n\n${directory ? 'Connectez-vous avec votre compte d’entreprise, depuis la page ci-dessous.' : 'Choisissez votre mot de passe avec le lien ci-dessous. Il sert une fois et expire dans sept jours.'}`,
      link,
    });
  return { link, sent, directory };
}
async function openLink(core: Core, token: string): Promise<Found & { kind: LinkKind; id: string }> {
  const t = await core.platform.one<any>(
    `select id, tenant_id, user_id, kind from account_tokens where id = $1 and used_at is null and expires_at > now()`,
    [await sha256(token)],
  );
  if (!t) throw new AppError(410, 'lien', 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.');
  const host = await core.at(t.tenantId),
    user = await host.db.one<any>(`select ${ACCOUNT} from users where id = $1`, [t.userId]);
  if (!user?.active) throw new AppError(410, 'lien', 'Ce compte n’est plus actif.');
  // Un lien reçu par courriel remplace le mot de passe, jamais les autres règles d'accès.
  if (!(await sso.passwordAllowed(host, user.id))) throw viaDirectory(host);
  if (!user.licensed)
    throw new AppError(
      403,
      'licence',
      'Aucune licence n’est attribuée à votre compte. Demandez-la à l’administrateur de votre entreprise, puis reprenez ce lien.',
    );
  return { host, user, kind: t.kind, id: t.id };
}

const PHOTO_TYPES: Record<string, (b: Uint8Array) => boolean> = {
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/webp': (b) => b[8] === 0x57 && b[9] === 0x45,
};
export const imageType = (b: Uint8Array): string | null => Object.entries(PHOTO_TYPES).find(([, ok]) => ok(b))?.[0] ?? null;

export const sessionRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/etat',
    tag: 'Session',
    summary: 'État de l’application',
    access: 'public',
    async handler(c) {
      const n = await c.db.one<any>(
        `select (select count(*)::int from tenants) as tenants, (select count(*)::int from platform_users) as operators, (select value from platform_settings where key = 'inscription') as signup, (select unit_amount_cents from plans where active order by position limit 1) as price, (select (value->>'trialDays')::int from platform_settings where key = 'facturation') as trial_days, (select value from platform_settings where key = 'demonstration') as showing`,
      );
      return {
        mode: c.core.mode,
        version: c.core.version,
        showcase: c.core.showcase,
        demo:
          c.core.mode === 'navigateur'
            ? { on: n!.showing?.on ?? null, version: n!.showing?.version ?? null, aged: aged(n!.showing, c.core.version) }
            : null,
        signup: !!n!.signup?.open && c.core.mode === 'serveur',
        initialised: n!.tenants > 0 || n!.operators > 0,
        licenceCents: n!.price ?? null,
        trialDays: n!.trialDays ?? null,
        mail: await mailSomewhere(c.core),
        accounts: c.core.showcase ? await demoAccounts(c.core) : [],
      };
    },
  }),
  route({
    // Hors transaction : le compteur d'échecs doit survivre au refus de connexion.
    external: true,
    method: 'POST',
    path: '/session',
    tag: 'Session',
    summary: 'Se connecter',
    access: 'public',
    body: z.object({
      email: z.string().trim().max(200),
      password: z.string().max(400),
      tenant: z.string().trim().max(80).optional(),
      code: z.string().trim().max(40).optional(),
    }),
    async handler(c) {
      // Une seule réponse, que le compte existe ou non, qu'il soit verrouillé ou non : elle n'apprend rien à qui essaie des adresses.
      const refuse = () =>
          new AppError(
            401,
            'identifiants',
            `Adresse ou mot de passe incorrect. Après ${MAX_FAILURES} échecs, un compte se verrouille ${LOCK_MINUTES} minutes.`,
          ),
        found = await accountsOf(c.core, c.body.email, c.body.tenant),
        good: Found[] = [];
      if (!found.length) await verifyPassword(c.body.password, null);
      for (const f of found) if (await verifyPassword(c.body.password, f.user.passwordHash)) good.push(f);
      // Une adresse peut ouvrir plusieurs entreprises, chacune avec son mot de passe : l'essai ne compte comme un échec que s'il n'en ouvre aucune.
      if (!good.length) for (const f of found) if (!f.user.locked) await miss(f);
      const open = good.filter((f) => f.user.active && !f.user.locked);
      if (!open.length) throw refuse();
      if (open.length > 1) return { choose: open.map((f) => ({ id: f.host.tenant.id, name: f.host.tenant.name })) };
      const f = open[0]!;
      if (!(await sso.passwordAllowed(f.host, f.user.id))) throw viaDirectory(f.host);
      if (!f.user.licensed)
        throw new AppError(403, 'licence', 'Aucune licence n’est attribuée à votre compte. Demandez-la à l’administrateur de votre entreprise.');
      if (f.user.totpConfirmedAt) {
        if (!c.body.code) return { secondFactor: true };
        if (!(await secondFactor(f, c.body.code))) {
          await miss(f);
          throw new AppError(401, 'code', 'Code de vérification incorrect.');
        }
      }
      return f.host.db.tx((t) => signIn(f.host, t, c.request, f.user, 'Connexion par mot de passe'));
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/session/demonstration',
    tag: 'Session',
    summary: 'Ouvrir un compte de démonstration',
    access: 'public',
    body: z.object({ userId: z.string() }),
    async handler(c) {
      const row = c.core.showcase
        ? await c.db.one<{ tenantId: string }>(
            `select u.tenant_id from users u join tenants t on t.id = u.tenant_id where u.id = $1 and u.active and u.licensed and u.email like '%.exemple' and t.kind = 'demonstration'`,
            [c.body.userId],
          )
        : null;
      if (!row) throw notFound('Compte');
      const host = await c.core.at(row.tenantId),
        u = await host.db.one<any>(`select id, first_name, last_name from users where id = $1`, [c.body.userId]);
      return host.db.tx((t) => signIn(host, t, c.request, u, 'Connexion à un compte de démonstration', 'demonstration'));
    },
  }),
  route({
    method: 'DELETE',
    path: '/session',
    tag: 'Session',
    summary: 'Se déconnecter',
    access: 'connecte',
    always: true,
    async handler(c) {
      if (c.sessionId) await c.db.q(`update sessions set revoked_at = now() where id = $1`, [c.sessionId]);
      await journal(c.db, c.user, { action: 'deconnexion', objectType: 'session', summary: 'Déconnexion' }, c.requestId);
      return new Response(null, { status: 204, headers: c.host.mode === 'serveur' ? { 'set-cookie': cookie(c.request, COOKIE, '', 0) } : {} });
    },
  }),

  /* ---------- Mot de passe oublié, invitation ---------- */
  route({
    external: true,
    method: 'POST',
    path: '/session/oubli',
    tag: 'Session',
    summary: 'Demander un lien de réinitialisation',
    access: 'public',
    body: z.object({ email: z.string().trim().max(200) }),
    async handler(c) {
      // Même réponse dans tous les cas : elle ne dit pas si l'adresse est connue.
      for (const { host, user } of await accountsOf(c.core, c.body.email))
        if (user.active && user.licensed && (await canMail(c.core, host.db)))
          await host.db.tx(async (t) => {
            const directory = !(await sso.passwordAllowed(host, user.id, t)),
              link = directory ? directoryLink(host) : await accountLink(c.core, t, user.id, 'reinitialisation', null),
              next = directory
                ? 'Votre entreprise demande de passer par son annuaire : connectez-vous avec votre compte d’entreprise, depuis la page ci-dessous.'
                : 'Le lien ci-dessous est valable une heure et ne sert qu’une fois.';
            await postMail(c.core, t, {
              to: user.email,
              userId: user.id,
              kind: 'reinitialisation',
              subject: directory ? 'Se connecter avec votre compte d’entreprise' : 'Choisir un nouveau mot de passe',
              body: `Bonjour ${user.firstName},\n\nVous avez demandé un nouveau mot de passe pour ${host.tenant.name}. ${next}\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.`,
              link,
            });
          });
      return { sent: await mailSomewhere(c.core) };
    },
  }),
  route({
    external: true,
    method: 'GET',
    path: '/session/liens/:jeton',
    tag: 'Session',
    summary: 'Lire une invitation ou un lien de réinitialisation',
    access: 'public',
    async handler(c) {
      const l = await openLink(c.core, c.params.jeton!);
      return { kind: l.kind, firstName: l.user.firstName, email: l.user.email, tenant: l.host.tenant.name, secondFactor: !!l.user.totpConfirmedAt };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/session/liens/:jeton',
    tag: 'Session',
    summary: 'Choisir son mot de passe depuis un lien',
    access: 'public',
    body: z.object({
      password: z.string().max(400),
      code: z.string().trim().max(40).optional().describe('Code de vérification, si le compte a un second facteur'),
    }),
    async handler(c) {
      const l = await openLink(c.core, c.params.jeton!),
        weak = weakness(c.body.password, l.user.email);
      if (weak) throw invalid(weak);
      if (l.user.totpConfirmedAt) {
        if (l.user.locked) throw new AppError(401, 'verrouille', `Trop de codes refusés : le compte est verrouillé ${LOCK_MINUTES} minutes.`);
        if (!c.body.code) throw new AppError(401, 'code', 'Saisissez le code de votre application d’authentification, ou un code de secours.');
        if (!(await secondFactor(l, c.body.code))) {
          await miss(l);
          throw new AppError(401, 'code', 'Code de vérification incorrect.');
        }
      }
      return l.host.db.tx(async (t) => {
        if (!(await t.one(`update account_tokens set used_at = now() where id = $1 and used_at is null returning id`, [l.id])))
          throw new AppError(410, 'lien', 'Ce lien a déjà servi.');
        await t.update('users', l.user.id, {
          passwordHash: await hashPassword(c.body.password),
          mustChangePassword: false,
          failedLogins: 0,
          lockedUntil: null,
        });
        await t.q(`update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [l.user.id]);
        await journal(t, l.user, {
          action: 'mot_de_passe',
          objectType: 'utilisateur',
          objectId: l.user.id,
          summary: l.kind === 'invitation' ? 'Invitation acceptée, mot de passe choisi' : 'Mot de passe réinitialisé par lien',
        });
        return signIn(l.host, t, c.request, l.user, 'Connexion après choix du mot de passe', 'invitation');
      });
    },
  }),

  /* ---------- Profil ---------- */
  route({
    method: 'GET',
    path: '/moi',
    tag: 'Session',
    summary: 'Profil et permissions de la personne connectée',
    access: 'connecte',
    async handler(c) {
      const u = c.user,
        p: unknown[] = [u.id],
        n = await c.db.one<any>(
          `select (select count(*)::int from notifications n where n.user_id = $1 and n.read_at is null and ${openNotice(u, p)}) as unread, (select count(*)::int from approvals a join approval_steps s on s.approval_id = a.id where a.status = 'en_cours' and s.status = 'a_decider' and $1 = any(s.approver_ids)) as approvals, (select count(*)::int from tasks t join affairs a on a.id = t.affair_id where t.assignee_id = $1 and ${firmTask('t')} and t.status in ('a_faire', 'en_cours', 'bloquee') and (t.gate is null or t.gate = 'revue') and a.state = 'active' and a.stage not in ('remise', 'resultat', 'rex', 'cloture')) as tasks`,
          p,
        );
      const more = await c.db.one<any>(
          `select (select name from divisions where id = $1) as division, (select name from activities where id = $2) as activity, u.phone, u.photo_key is not null as photo, u.photo_key as photo_version, u.presence, u.presence_note, u.away_from, u.away_until, u.preferences, u.totp_confirmed_at is not null as second_factor, exists (select 1 from settings where key = 'acces' and value->>'secondFacteur' = 'obligatoire') as factor_imposed, u.last_login_at from users u where u.id = $3`,
          [u.divisionId, u.activityId, u.id],
        ),
        t = c.host.tenant;
      return {
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        jobTitle: u.jobTitle,
        divisionId: u.divisionId,
        activityId: u.activityId,
        ...more,
        roles: u.roles,
        permissions: [...u.permissions],
        mustChangePassword: u.mustChangePassword,
        mustEnrol: u.mustEnrol,
        leads: u.leads,
        divisions: u.divisions,
        counters: n,
        tenant: { id: t.id, name: t.name, slug: t.slug, kind: t.kind, status: t.status, trialEndsOn: t.trialEndsOn, features: [...t.features] },
        host: { mode: c.host.mode, demo: c.host.demo, version: c.host.version, mail: await canMail(c.core, c.db) },
      };
    },
  }),
  route({
    method: 'PATCH',
    path: '/moi',
    tag: 'Session',
    summary: 'Mettre à jour ses coordonnées, sa présence et ses préférences',
    access: 'connecte',
    body: z
      .object({
        phone: z.string().trim().max(40).nullable(),
        presence: z.enum(['disponible', 'occupe', 'absent']),
        presenceNote: z.string().trim().max(140).nullable(),
        awayFrom: z.iso.date().nullable(),
        awayUntil: z.iso.date().nullable(),
        preferences: z
          .object({
            courriels: z.object({
              rythme: z.enum(['aucun', 'heure', 'jour']),
              sujets: z.array(z.enum(Object.keys(MAIL_TOPICS) as [MailTopic, ...MailTopic[]])).max(8),
            }),
          })
          .partial(),
      })
      .partial(),
    async handler(c) {
      const b = patchOf(c);
      if (b.awayFrom && b.awayUntil && b.awayUntil < b.awayFrom) throw invalid('La date de retour précède la date de départ.');
      if (b.preferences)
        b.preferences = { ...(await c.db.one<any>(`select preferences from users where id = $1`, [c.user.id]))!.preferences, ...b.preferences };
      await c.db.update('users', c.user.id, b);
    },
  }),
  route({
    method: 'POST',
    path: '/moi/photo',
    tag: 'Session',
    summary: 'Déposer sa photo',
    access: 'connecte',
    upload: { fichier: 'Image PNG, JPEG ou WebP, 2 Mo au plus.' },
    async handler(c) {
      const f = (await c.request.formData()).get('fichier');
      if (!(f instanceof File)) throw invalid('Choisissez une image.');
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (bytes.length > 2 * 1024 * 1024) throw invalid('Image trop lourde : 2 Mo au plus.');
      if (!imageType(bytes)) throw invalid('Format non reconnu : PNG, JPEG ou WebP attendu.');
      const old = (await c.db.one<any>(`select photo_key from users where id = $1`, [c.user.id]))!.photoKey as string | null;
      await c.db.update('users', c.user.id, { photoKey: await keepFile(c.host, c.db, bytes) });
      if (old) await c.host.blobs.remove(c.db, [old]);
    },
  }),
  route({
    method: 'DELETE',
    path: '/moi/photo',
    tag: 'Session',
    summary: 'Retirer sa photo',
    access: 'connecte',
    async handler(c) {
      const old = (await c.db.one<any>(`select photo_key from users where id = $1`, [c.user.id]))!.photoKey as string | null;
      await c.db.update('users', c.user.id, { photoKey: null });
      if (old) await c.host.blobs.remove(c.db, [old]);
    },
  }),
  route({
    method: 'GET',
    path: '/personnes/:id/photo',
    tag: 'Session',
    summary: 'Photo d’une personne de l’entreprise',
    access: 'connecte',
    async handler(c) {
      const u = await c.db.one<any>(`select photo_key from users where id = $1`, [c.params.id]);
      if (!u?.photoKey) throw notFound('Photo');
      const b = await c.host.blobs.get(c.db, u.photoKey);
      return file(b, 'photo', imageType(b) ?? 'application/octet-stream', true);
    },
  }),
  route({
    method: 'PUT',
    path: '/moi/mot-de-passe',
    tag: 'Session',
    summary: 'Changer son mot de passe',
    access: 'connecte',
    always: true,
    body: z.object({ current: z.string().max(400), next: z.string().max(400) }),
    async handler(c) {
      const u = await c.db.one<any>(`select password_hash from users where id = $1`, [c.user.id]),
        weak = weakness(c.body.next, c.user.email);
      if (!(await verifyPassword(c.body.current, u!.passwordHash))) throw invalid('Le mot de passe actuel est incorrect.');
      if (weak) throw invalid(weak);
      if (c.body.next === c.body.current) throw invalid('Choisissez un mot de passe différent de l’actuel.');
      await c.db.update('users', c.user.id, { passwordHash: await hashPassword(c.body.next), mustChangePassword: false });
      await c.db.q(`update sessions set revoked_at = now() where user_id = $1 and id is distinct from $2 and revoked_at is null`, [
        c.user.id,
        c.sessionId,
      ]);
      await journal(
        c.db,
        c.user,
        { action: 'mot_de_passe', objectType: 'utilisateur', objectId: c.user.id, summary: 'Mot de passe changé, autres sessions fermées' },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/moi/second-facteur',
    tag: 'Session',
    summary: 'Préparer la double authentification',
    access: 'connecte',
    body: z.object({ password: z.string().max(400) }),
    async handler(c) {
      const u = await c.db.one<any>(`select password_hash, totp_confirmed_at from users where id = $1`, [c.user.id]);
      if (u!.totpConfirmedAt) throw conflict('La double authentification est déjà active.');
      if (!(await verifyPassword(c.body.password, u!.passwordHash))) throw invalid('Le mot de passe est incorrect.');
      const secret = newTotpSecret();
      await c.db.update('users', c.user.id, { totpSecret: await keep(c.core, secret) });
      return { secret, uri: totpUri(BRAND.name, c.user.email, secret) };
    },
  }),
  route({
    method: 'POST',
    path: '/moi/second-facteur/confirmation',
    tag: 'Session',
    summary: 'Activer la double authentification',
    access: 'connecte',
    body: z.object({ code: z.string().trim().max(10) }),
    async handler(c) {
      const u = await c.db.one<any>(`select totp_secret, totp_confirmed_at from users where id = $1`, [c.user.id]);
      if (!u!.totpSecret || u!.totpConfirmedAt) throw conflict('Aucune activation en cours.');
      const key = await reveal(c.core, u!.totpSecret);
      const step = key && (await matchTotp(key, c.body.code));
      if (!step) throw invalid('Code incorrect. Vérifiez l’heure de votre téléphone, puis réessayez.');
      const { codes, hashes } = await newRecoveryCodes();
      await c.db.update('users', c.user.id, { totpConfirmedAt: new Date().toISOString(), totpStep: step, recoveryCodes: hashes });
      await journal(
        c.db,
        c.user,
        { action: 'second_facteur', objectType: 'utilisateur', objectId: c.user.id, summary: 'Double authentification activée' },
        c.requestId,
      );
      return { codes };
    },
  }),
  route({
    method: 'DELETE',
    path: '/moi/second-facteur',
    tag: 'Session',
    summary: 'Retirer la double authentification',
    access: 'connecte',
    body: z.object({ password: z.string().max(400) }),
    async handler(c) {
      if (!(await verifyPassword(c.body.password, (await c.db.one<any>(`select password_hash from users where id = $1`, [c.user.id]))!.passwordHash)))
        throw invalid('Le mot de passe est incorrect.');
      if (await c.db.one(`select 1 from settings where key = 'acces' and value->>'secondFacteur' = 'obligatoire'`))
        throw conflict(
          'Votre entreprise impose la double authentification. Pour changer de téléphone, demandez une réinitialisation à votre administrateur.',
        );
      await c.db.update('users', c.user.id, { totpSecret: null, totpConfirmedAt: null, recoveryCodes: [] });
      await journal(
        c.db,
        c.user,
        { action: 'second_facteur', objectType: 'utilisateur', objectId: c.user.id, summary: 'Double authentification retirée' },
        c.requestId,
      );
    },
  }),
  route({
    method: 'GET',
    path: '/moi/sessions',
    tag: 'Session',
    summary: 'Lister ses sessions ouvertes',
    access: 'connecte',
    handler: async (c) =>
      (
        await c.db.q<any>(
          `select id, created_at, last_seen_at, user_agent, ip, method from sessions where user_id = $1 and revoked_at is null and expires_at > now() order by last_seen_at desc`,
          [c.user.id],
        )
      ).map(({ id, ...s }) => ({ ...s, key: id.slice(0, 16), current: id === c.sessionId })),
  }),
  route({
    method: 'DELETE',
    path: '/moi/sessions/:cle',
    tag: 'Session',
    summary: 'Fermer une autre session',
    access: 'connecte',
    async handler(c) {
      await c.db.q(`update sessions set revoked_at = now() where user_id = $1 and left(id, 16) = $2 and id is distinct from $3`, [
        c.user.id,
        c.params.cle,
        c.sessionId,
      ]);
    },
  }),
  route({
    method: 'GET',
    path: '/notifications',
    tag: 'Session',
    summary: 'Lire ses notifications',
    access: 'connecte',
    handler(c) {
      const p: unknown[] = [c.user.id];
      return c.db.q(
        `select n.id, n.kind, n.title, n.body, n.link, n.read_at, n.created_at, a.reference, cl.name as client from notifications n left join affairs a on a.id = n.affair_id left join clients cl on cl.id = a.client_id where n.user_id = $1 and ${openNotice(c.user, p)} order by n.created_at desc limit 60`,
        p,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/notifications/lecture',
    tag: 'Session',
    summary: 'Marquer des notifications comme lues',
    access: 'connecte',
    always: true,
    body: z.object({ ids: z.array(z.string()).max(100).optional() }),
    handler: (c) =>
      c.db
        .q(`update notifications set read_at = now() where user_id = $1 and read_at is null and ($2::text[] is null or id = any($2::text[]))`, [
          c.user.id,
          c.body.ids ?? null,
        ])
        .then(() => undefined),
  }),
  route({
    method: 'GET',
    path: '/referentiels',
    tag: 'Session',
    summary: 'Personnes, divisions et activités pour les listes de choix',
    access: 'connecte',
    async handler(c) {
      return {
        people: alphabetical(
          await c.db.q(
            `select u.id, u.first_name, u.last_name, u.job_title, u.division_id, u.activity_id, u.photo_key is not null as photo, case when current_date between u.away_from and u.away_until then 'absent' else u.presence end as presence, u.away_until, coalesce((select array_agg(r.key) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '{}') as roles from users u where u.active`,
          ),
          'lastName',
          'firstName',
        ),
        divisions: await c.db.q(`select d.id, d.code, d.name, d.director_id from divisions d where active order by position`),
        activities: await c.db.q(`select id, key, name, division_id, lead_id, color from activities where active order by position`),
        roles: await c.db.q(`select key, name from roles order by name`),
        firm: (await c.db.one<any>(`select value from settings where key = 'cabinet'`))?.value,
      };
    },
  }),
  route({
    method: 'GET',
    path: '/ia/etat',
    tag: 'Intelligence artificielle',
    summary: 'Disponibilité de Claude',
    access: 'connecte',
    async handler(c) {
      const s = await c.host.ai.status(c.db);
      return { ready: s.ready, reason: s.reason, source: s.source, canSetKey: c.host.mode === 'navigateur' };
    },
  }),
  route({
    external: true,
    method: 'PUT',
    path: '/ia/cle',
    tag: 'Intelligence artificielle',
    summary: 'Renseigner une clé Claude pour la session (mode autonome)',
    access: 'connecte',
    body: z.object({ key: z.string().trim().max(400).nullable() }),
    async handler(c) {
      if (c.host.mode !== 'navigateur') throw conflict('Sur un serveur, la clé se définit par la variable ANTHROPIC_API_KEY.');
      if (c.body.key && !/^sk-ant-/.test(c.body.key)) throw invalid('Une clé d’API Claude commence par « sk-ant- ».');
      c.host.ai.setSessionKey(c.body.key);
      return c.host.ai.status(c.db).then((s) => ({ ready: s.ready, reason: s.reason }));
    },
  }),
  route({
    method: 'GET',
    path: '/travaux/:id',
    tag: 'Travaux',
    summary: 'Suivre un travail',
    access: 'connecte',
    async handler(c) {
      const p: unknown[] = [c.params.id],
        j = await c.db.one<any>(
          `select j.id, j.type, j.status, j.progress, j.step, j.error, j.attempts, j.affair_id, j.created_at, j.finished_at from jobs j where j.id = $1 and (j.created_by = $${p.push(c.user.id)} or exists (select 1 from affairs a where a.id = j.affair_id and ${visibleSql(c.user, p)}))`,
          p,
        );
      if (!j) throw notFound('Travail');
      return j;
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/travaux',
    tag: 'Travaux',
    summary: 'Travaux en cours ou récents de l’affaire',
    access: { affaire: 'lecture' },
    handler: (c) =>
      c.db.q(
        `select j.id, j.type, j.status, j.progress, j.step, j.error, j.attempts, j.created_at, j.finished_at, ${PERSON('u', 'author')} from jobs j left join users u on u.id = j.created_by where j.affair_id = $1 and (j.status in ('en_attente', 'en_cours') or j.finished_at > now() - interval '10 minutes') order by j.created_at desc limit 20`,
        [c.affair.id],
      ),
  }),
];
