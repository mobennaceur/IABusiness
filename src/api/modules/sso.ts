/** Connexion unique : l'annuaire de l'entreprise identifie la personne, l'application décide de ce qu'elle peut faire. */
import { z } from 'zod';
import { authorizeUrl, challengeOf, discover, exchange, verifyIdToken, type Claims } from '../integrations/oidc.ts';
import type { Core, Host } from '../kernel/core.ts';
import { newId, newToken, sha256 } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { AppError, conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { outboundUrl } from '../kernel/outbound.ts';
import { route, type Route } from '../kernel/route.ts';
import { signIn } from './session.ts';

export interface SsoConfig {
  active: boolean;
  issuer: string;
  clientId: string;
  secret?: string;
  domains: string[];
  create: boolean;
  roleId: string | null;
  licensed: boolean;
  /** Mot de passe refusé, sauf aux administrateurs de la sécurité. */ required: boolean;
  testedAt?: string | null;
}
const EMPTY: SsoConfig = { active: false, issuer: '', clientId: '', domains: [], create: false, roleId: null, licensed: false, required: false };
export const ssoOf = async (db: Db): Promise<SsoConfig> => ({
  ...EMPTY,
  ...(await db.one<{ value: SsoConfig }>(`select value from settings where key = 'connexion_unique'`))?.value,
});
const redirectOf = (core: Core) => `${core.origin}/api/session/unique/retour`,
  BIND = 'adjugo_unique';
const readable = (core: Core) => core.mode === 'serveur' && core.vault.ready;
const refused = (m: string) => new AppError(401, 'connexion_unique', m);

/** Un mot de passe ouvre-t-il encore ce compte ? Un administrateur de la sécurité garde toujours cette issue. */
export async function passwordAllowed(host: Host, userId: string, db: Db = host.db): Promise<boolean> {
  if (!host.tenant.features.has('sso')) return true;
  const c = await ssoOf(db);
  return (
    !c.active ||
    !c.required ||
    !!(await db.one(`select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1 and 'admin.securite' = any(r.permissions)`, [
      userId,
    ]))
  );
}
/** Compte de la personne identifiée : retrouvé par son identifiant chez le fournisseur, sinon par son adresse, sinon ouvert si le réglage le permet. */
async function accountFor(t: Db, c: SsoConfig, k: Claims): Promise<any> {
  const subject = `${k.iss}|${k.sub}`,
    email = (k.email ?? k.preferred_username ?? k.upn ?? '').toLowerCase(),
    known = await t.one<any>(`select * from users where sso_subject = $1`, [subject]);
  if (known) return known;
  if (!/^[^@\s]+@[^@\s]+$/.test(email) || k.email_verified === false)
    throw refused('Votre annuaire ne transmet pas d’adresse vérifiée. Demandez l’ajout de l’attribut « email » à votre administrateur.');
  if (!c.domains.includes(email.split('@')[1]!)) throw refused(`Le domaine ${email.split('@')[1]} n’est pas autorisé pour cette entreprise.`);
  const same = await t.one<any>(`select * from users where lower(email) = $1`, [email]);
  if (same) {
    if (same.ssoSubject) throw refused('Cette adresse est déjà liée à une autre identité de l’annuaire. Un administrateur peut rompre ce lien.');
    await t.update('users', same.id, { ssoSubject: subject });
    await journal(t, SYSTEM, {
      action: 'lier',
      objectType: 'utilisateur',
      objectId: same.id,
      summary: `Compte de ${same.firstName} ${same.lastName} lié à l’annuaire de l’entreprise`,
    });
    return { ...same, ssoSubject: subject };
  }
  if (!c.create || !c.roleId) throw refused('Aucun compte n’est ouvert à votre nom. Demandez-le à l’administrateur de votre entreprise.');
  const [first, ...rest] = (k.name ?? email.split('@')[0]!).split(' '),
    u = {
      id: newId('usr'),
      email,
      firstName: k.given_name ?? first ?? '',
      lastName: k.family_name ?? (rest.join(' ') || email.split('@')[0]!),
      jobTitle: 'À préciser',
      licensed: c.licensed,
      ssoSubject: subject,
    };
  await t.insert('users', u);
  await t.insert('user_roles', { userId: u.id, roleId: c.roleId });
  await journal(t, SYSTEM, {
    action: 'creer',
    objectType: 'utilisateur',
    objectId: u.id,
    summary: `Compte ouvert à la première connexion de ${u.firstName} ${u.lastName}${c.licensed ? '' : ', sans licence'}`,
  });
  return { ...u, active: true };
}
const access = { profil: 'admin.securite' as const },
  feature = 'sso' as const,
  tag = 'Connexion unique';
export const ssoRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/admin/connexion-unique',
    tag,
    feature,
    summary: 'Réglages de la connexion unique',
    access,
    async handler(c) {
      const { secret, ...s } = await ssoOf(c.db);
      return {
        ...s,
        hasSecret: !!secret,
        redirect: redirectOf(c.core),
        entry: `${c.core.origin}/#/connexion/${c.host.tenant.slug}`,
        ready: readable(c.core),
        reason:
          c.host.mode === 'navigateur'
            ? 'La connexion unique demande un serveur : elle ne s’active pas dans l’espace de démonstration en ligne.'
            : c.core.vault.ready
              ? null
              : 'Le coffre des secrets est fermé : l’exploitant doit définir ADJUGO_SECRET_KEY sur le serveur.',
      };
    },
  }),
  route({
    external: true,
    method: 'PUT',
    path: '/admin/connexion-unique',
    tag,
    feature,
    summary: 'Régler la connexion unique',
    access,
    body: z.object({
      active: z.boolean(),
      issuer: z.string().trim().max(300),
      clientId: z.string().trim().max(200),
      secret: z.string().trim().max(1000).nullish(),
      domains: z
        .array(
          z
            .string()
            .trim()
            .toLowerCase()
            .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'domaine attendu, par exemple entreprise.fr'),
        )
        .max(20),
      create: z.boolean(),
      roleId: z.string().nullable(),
      licensed: z.boolean(),
      required: z.boolean(),
    }),
    async handler(c) {
      if (!readable(c.core)) throw conflict('La connexion unique demande un serveur et un coffre ouvert (ADJUGO_SECRET_KEY).');
      const before = await ssoOf(c.db),
        { secret, ...b } = c.body,
        issuer = b.issuer ? outboundUrl(b.issuer) : '',
        kept = secret ? await c.core.vault.seal(secret) : secret === null || issuer !== before.issuer ? undefined : before.secret;
      if (b.active) {
        if (!issuer || !b.clientId || !kept)
          throw invalid('L’activation demande l’adresse du fournisseur, l’identifiant de l’application et son secret.');
        if (!b.domains.length) throw invalid('Indiquez au moins un domaine de courriel autorisé.');
        await discover(c.core.net, issuer, true);
      }
      if (b.create) {
        const r = b.roleId ? await c.db.one<any>(`select permissions from roles where id = $1`, [b.roleId]) : null;
        if (!r) throw invalid('Choisissez le rôle donné aux comptes ouverts à la première connexion.');
        if (r.permissions.some((p: string) => p.startsWith('admin.')))
          throw invalid('Un compte ouvert automatiquement ne peut pas recevoir un rôle d’administration.');
      }
      if (b.required && !b.active) throw invalid('Le mot de passe ne se ferme que si la connexion unique est active.');
      await c.db.tx(async (t) => {
        await t.q(
          `insert into settings (key, value, updated_by) values ('connexion_unique', $1, $2) on conflict (tenant_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
          [JSON.stringify({ ...b, issuer, secret: kept, testedAt: b.active ? new Date().toISOString() : null }), c.user.id],
        );
        await journal(
          t,
          c.user,
          {
            action: 'modifier',
            objectType: 'reglage',
            objectId: 'connexion_unique',
            summary: `Connexion unique ${b.active ? `active${b.required ? ', mot de passe fermé' : ''}` : 'coupée'}`,
            details: { ...b, issuer, secret: secret ? 'remplacé' : undefined },
          },
          c.requestId,
        );
      });
    },
  }),
  route({
    method: 'DELETE',
    path: '/admin/utilisateurs/:id/connexion-unique',
    tag,
    feature,
    summary: 'Rompre le lien d’un compte avec l’annuaire',
    access,
    async handler(c) {
      const u = await c.db.one<any>(
        `update users set sso_subject = null where id = $1 and sso_subject is not null returning id, first_name, last_name`,
        [c.params.id],
      );
      if (!u) throw notFound('Lien');
      await journal(
        c.db,
        c.user,
        { action: 'delier', objectType: 'utilisateur', objectId: u.id, summary: `Lien avec l’annuaire rompu pour ${u.firstName} ${u.lastName}` },
        c.requestId,
      );
    },
  }),

  /* ---------- Aller et retour ---------- */
  route({
    external: true,
    method: 'GET',
    path: '/session/entreprises/:entreprise',
    tag,
    summary: 'Entreprise ouverte à la connexion unique',
    access: 'public',
    async handler(c) {
      const host = await byName(c.core, c.params.entreprise!);
      return { tenant: host.tenant.name, slug: host.tenant.slug };
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/session/unique',
    tag,
    summary: 'Partir vers l’annuaire de l’entreprise',
    access: 'public',
    body: z.object({
      tenant: z.string().trim().min(2).max(80),
      back: z
        .string()
        .max(300)
        .regex(/^\/(?!\/)/)
        .optional(),
    }),
    async handler(c) {
      const host = await byName(c.core, c.body.tenant),
        s = await ssoOf(host.db),
        p = await discover(c.core.net, s.issuer),
        state = newToken(),
        nonce = newToken(),
        verifier = newToken() + newToken();
      await c.db.q(`delete from sso_attempts where expires_at < now()`);
      await c.db.insert('sso_attempts', {
        id: await sha256(state),
        tenantId: host.tenant.id,
        nonce,
        verifier,
        back: c.body.back ?? null,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
      // L'état est aussi gardé par le navigateur : un retour ouvert ailleurs ne connecte personne.
      return Response.json(
        { url: authorizeUrl(p, { clientId: s.clientId, redirect: redirectOf(c.core), state, nonce, challenge: await challengeOf(verifier) }) },
        {
          headers: {
            'cache-control': 'no-store',
            'set-cookie': `${BIND}=${state}; Path=/api/session/unique; HttpOnly; SameSite=Lax; Max-Age=600${c.core.origin.startsWith('https:') ? '; Secure' : ''}`,
          },
        },
      );
    },
  }),
  route({
    external: true,
    method: 'GET',
    path: '/session/unique/retour',
    tag,
    summary: 'Retour de l’annuaire de l’entreprise',
    access: 'public',
    query: z.object({
      code: z.string().max(4000).optional(),
      state: z.string().max(200).optional(),
      error: z.string().max(200).optional(),
      error_description: z.string().max(1000).optional(),
    }),
    async handler(c) {
      const gone = (to: string, cookies: string[] = []) => {
        const h = new Headers({ location: `${c.core.origin}/#${to}`, 'cache-control': 'no-store' });
        for (const x of [...cookies, `${BIND}=; Path=/api/session/unique; HttpOnly; SameSite=Lax; Max-Age=0`]) h.append('set-cookie', x);
        return new Response(null, { status: 302, headers: h });
      };
      try {
        const { code, state, error } = c.query,
          held = c.request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${BIND}=([^;]+)`))?.[1];
        if (!state || held !== state) throw refused('La demande de connexion a expiré ou vient d’un autre navigateur. Recommencez.');
        const a = await c.db.one<any>(`delete from sso_attempts where id = $1 and expires_at > now() returning *`, [await sha256(state)]);
        if (!a) throw refused('La demande de connexion a expiré. Recommencez.');
        if (error || !code)
          throw refused(error === 'access_denied' ? 'L’accès a été refusé par votre annuaire.' : 'Votre annuaire n’a pas confirmé la connexion.');
        const host = await c.core.at(a.tenantId),
          s = await ssoOf(host.db);
        if (!s.active || !s.secret) throw refused('La connexion unique n’est plus active pour cette entreprise.');
        const p = await discover(c.core.net, s.issuer),
          token = await exchange(c.core.net, p, {
            clientId: s.clientId,
            secret: await c.core.vault.open(s.secret),
            code,
            verifier: a.verifier,
            redirect: redirectOf(c.core),
          }),
          claims = await verifyIdToken(c.core.net, p, token, { clientId: s.clientId, nonce: a.nonce });
        return await host.db.tx(async (t) => {
          const u = await accountFor(t, s, claims);
          if (!u.active) throw refused('Votre compte est fermé. Adressez-vous à l’administrateur de votre entreprise.');
          if (!u.licensed) return gone(`/connexion/${host.tenant.slug}?motif=licence`);
          const r = await signIn(host, t, c.request, u, 'Connexion par l’annuaire de l’entreprise', 'connexion_unique');
          return gone(a.back ?? '/', [r.headers.get('set-cookie')!]);
        });
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        return gone(`/connexion?erreur=${encodeURIComponent(e.message)}`);
      }
    },
  }),
];
async function byName(core: Core, name: string): Promise<Host> {
  const missing = () => notFound(`Connexion unique de « ${name.slice(0, 40)} »`),
    row = await core.platform.one<{ id: string }>(
      `select id from tenants where (slug = lower($1) or id = $1) and status in ('essai', 'active', 'suspendue')`,
      [name],
    );
  if (!row || !readable(core)) throw missing();
  const host = await core.at(row.id);
  if (!host.tenant.features.has('sso') || !(await ssoOf(host.db)).active) throw missing();
  return host;
}
