/** Déclaration des routes. Chaque route énonce qui peut l'appeler : l'absence de règle d'accès ne compile pas. */
import { Hono } from 'hono';
import { z } from 'zod';
import { today } from '@shared/dates.ts';
import type { Permission } from '@shared/permissions.ts';
import { FEATURES, type Feature, type PlatformPermission } from '@shared/saas.ts';
import { canInAffair, loadAffair, reachOf, type AffairRow, type Principal, type Reach, type Relation } from './access.ts';
import type { Core, Host } from './core.ts';
import type { Db } from './db.ts';
import { AppError, forbidden, invalid } from './errors.ts';
import { recordError } from './incidents.ts';
import { refuse } from './input.ts';
import { identify, identifyOperator, type Identity, type Operator } from './auth.ts';
import { newId } from './crypto.ts';

export type { Core, Host } from './core.ts';
/**
 * Qui peut appeler une route. « connecte », « profil » et « affaire » s'adressent à une entreprise ; « plateforme » à l'exploitant du service.
 * Les deux mondes ont leurs comptes, leurs sessions et leur portée en base : aucun jeton de l'un n'ouvre l'autre.
 */
export type Access = 'public' | 'connecte' | { profil: Permission | Permission[] } | { affaire: Permission | Permission[] | 'lecture' } | { plateforme: PlatformPermission | PlatformPermission[] | 'connecte' };

export interface Ctx<B = unknown, Q = unknown> {
  core: Core;
  /** Environnement de l'entreprise. Absent d'une route publique ou d'exploitation. */
  host: Host;
  db: Db;
  user: Principal;
  /** Personne connectée côté exploitation. */
  operator: Operator;
  /** Appel par clé d'API ou par session. */
  via: Identity['via'];
  requestId: string;
  request: Request;
  params: Record<string, string>;
  body: B;
  /** Champs réellement transmis : un PATCH n'applique pas les valeurs par défaut du schéma. */
  sent: Set<string>;
  query: Q;
  affair: AffairRow;
  relation: Relation;
  reach: Reach;
  sessionId: string | null;
  /** Permission dans l'affaire courante, ou au niveau du profil hors affaire. */
  can(p: Permission): boolean;
  need(p: Permission, message?: string): void;
}

export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  tag: string;
  summary: string;
  access: Access;
  body?: z.ZodType;
  query?: z.ZodType;
  /** Corps multipart lu par le gestionnaire. */
  /** Route qui reçoit un formulaire multipart : champs attendus et leur sens, pour la documentation. */
  upload?: true | Record<string, string>;
  /** Appel long à un service externe : le gestionnaire s'exécute hors transaction pour ne pas immobiliser la base. */
  external?: boolean;
  /** Fonction dont dépend la route : coupée pour l'entreprise, la route se ferme. */
  feature?: Feature;
  /** Écriture permise même quand l'abonnement est suspendu : session, abonnement, export. */
  always?: boolean;
  returns?: string;
  handler(c: Ctx<any, any>): unknown | Promise<unknown>;
}

export function route<B extends z.ZodType = z.ZodUndefined, Q extends z.ZodType = z.ZodUndefined>(
  spec: Omit<Route, 'body' | 'query' | 'handler'> & { body?: B; query?: Q; handler(c: Ctx<z.output<B>, z.output<Q>>): unknown | Promise<unknown> },
): Route {
  const scoped = typeof spec.access === 'object' && 'affaire' in spec.access;
  if (spec.path.includes(':affairId') !== scoped) throw new Error(`Accès incohérent sur ${spec.method} ${spec.path}`);
  return spec as unknown as Route;
}

function parse<T>(schema: z.ZodType<T> | undefined, value: unknown, what: string): T {
  if (!schema) return undefined as T;
  const r = schema.safeParse(value);
  return r.success ? r.data : refuse(r.error, what);
}

/** Appelées après chaque écriture réussie sur une affaire, dans la même transaction : passages automatiques du workflow. */
export const afterAffairWrite: ((host: Host, db: Db, affair: AffairRow, requestId: string) => Promise<void>)[] = [];
/** Ne garde que les champs transmis. */
export const patchOf = (c: Ctx<any, any>): Record<string, any> => Object.fromEntries(Object.entries(c.body as object).filter(([k]) => c.sent.has(k)));

/** Ce qui reste ouvert tant que le mot de passe provisoire n'a pas été remplacé. */
const BEFORE_CHANGE = new Set(['/moi', '/moi/mot-de-passe', '/session', '/plateforme/moi', '/plateforme/moi/mot-de-passe', '/plateforme/session']);

/** L'abonnement décide de ce qui reste ouvert : lecture et export quand il est suspendu, administrateurs seuls quand il est résilié. */
function gateSubscription(host: Host, user: Principal, r: Route): void {
  const { status, trialEndsOn } = host.tenant, over = status === 'essai' && !!trialEndsOn && trialEndsOn < today();
  if (status === 'resiliee' && !user.permissions.has('admin.abonnement')) throw new AppError(403, 'resiliee', 'L’abonnement de votre entreprise est résilié. Adressez-vous à votre administrateur pour récupérer vos données.');
  if (r.method === 'GET' || r.always || (status !== 'suspendue' && status !== 'resiliee' && !over)) return;
  throw new AppError(402, 'abonnement', over ? 'La période d’essai est terminée. Vos données restent consultables ; activez l’abonnement pour continuer à travailler.' : 'L’abonnement de votre entreprise est suspendu. Vos données restent consultables et exportables.');
}

export function mount(core: Core, routes: Route[]): Hono {
  const app = new Hono();
  for (const r of routes) {
    const operated = typeof r.access === 'object' && 'plateforme' in r.access;
    app.on(r.method, `/api${r.path}`, async (c) => {
      const requestId = newId('req'), request = c.req.raw;
      const auth = r.access === 'public' || operated ? null : await identify(core, request), desk = operated ? await identifyOperator(core, request) : null;
      c.set('entreprise' as never, auth?.host.tenant.id as never);
      // Un formulaire d'un autre site peut poster du texte, jamais du JSON sans l'accord du navigateur : la connexion ne s'ouvre donc pas depuis l'extérieur.
      if (!auth && !desk && r.body && !/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) throw new AppError(415, 'format', 'Un corps JSON est attendu.');
      if (((auth?.sessionId && auth.user.mustChangePassword) || desk?.operator.mustChangePassword) && !BEFORE_CHANGE.has(r.path)) throw new AppError(403, 'mot_de_passe_a_changer', 'Choisissez d’abord votre propre mot de passe.');
      if (auth) {
        if (r.feature && !auth.host.tenant.features.has(r.feature)) throw new AppError(403, 'fonction', `« ${FEATURES[r.feature].label} » n’est pas ouvert pour votre entreprise.`);
        gateSubscription(auth.host, auth.user, r);
      }
      // Le corps est lu avant d'ouvrir une transaction, et contrôlé seulement une fois l'accès accordé.
      let raw: unknown, unreadable = false;
      if (r.body) raw = await request.json().catch(() => { unreadable = true; });

      const run = async (db: Db) => {
        const user = auth?.user as Principal;
        const ctx = {
          core, host: auth?.host, db, user, operator: desk?.operator, via: auth?.via, requestId, request, params: c.req.param() as Record<string, string>, sent: new Set(raw && typeof raw === 'object' ? Object.keys(raw) : []), sessionId: auth?.sessionId ?? desk?.sessionId ?? null,
          can: (p: Permission) => user?.permissions.has(p) ?? false,
        } as unknown as Ctx;
        ctx.need = (p, message) => { if (!ctx.can(p)) throw forbidden(message); };
        if (typeof r.access === 'object') {
          if ('plateforme' in r.access) {
            const need = r.access.plateforme;
            if (need !== 'connecte' && !(Array.isArray(need) ? need : [need]).some((p) => desk!.operator.permissions.has(p))) throw forbidden();
          } else if ('affaire' in r.access) {
            const { affair, relation } = await loadAffair(db, user, ctx.params.affairId!);
            Object.assign(ctx, { affair, relation, reach: reachOf(relation), can: (p: Permission) => canInAffair(user, relation, p) });
            const need = r.access.affaire;
            if (need !== 'lecture' && !(Array.isArray(need) ? need : [need]).some((p) => ctx.can(p))) throw forbidden();
          } else {
            const need = r.access.profil;
            if (!(Array.isArray(need) ? need : [need]).some((p) => user.permissions.has(p))) throw forbidden();
          }
        }
        ctx.query = parse(r.query, Object.fromEntries(new URL(request.url).searchParams), 'Paramètres');
        if (unreadable) throw invalid('Le corps de la requête n’est pas un JSON lisible.');
        ctx.body = parse(r.body, raw, 'Saisie');
        const out = await r.handler(ctx);
        if (ctx.affair && r.method !== 'GET') for (const next of afterAffairWrite) await next(ctx.host, db, ctx.affair, requestId);
        return out;
      };
      const base = auth?.host.db ?? core.platform, out = r.method === 'GET' || r.external ? await run(base) : await base.tx(run);
      if (r.method !== 'GET') core.kick();
      if (out instanceof Response) return out;
      if (out === undefined || out === null) return c.body(null, 204);
      return c.json(out as object, 200, { 'x-request-id': requestId, 'cache-control': 'no-store' });
    });
  }
  app.notFound((c) => c.json({ code: 'introuvable', message: 'Cette adresse n’existe pas.' }, 404));
  app.onError((e, c) => {
    if (e instanceof AppError) return c.json({ code: e.code, message: e.message, details: e.details }, e.status as 400);
    // Un plafond tenu par la base elle-même : deux ajouts simultanés ne peuvent pas le dépasser.
    if ((e as { code?: string }).code === 'P0402') return c.json({ code: 'quota', message: `${String(e.message)} L’administrateur de l’abonnement peut le relever.` }, 402);
    console.error('[api]', c.req.method, c.req.path, e);
    void recordError(core, { source: 'api', place: `${c.req.method} ${c.req.path.replace(/\/[a-z]{2,4}_[0-9a-z]{16,}/g, '/:id')}`, error: e, tenant: c.get('entreprise' as never) as string | undefined });
    return c.json({ code: 'erreur', message: 'L’opération a échoué. Rien n’a été enregistré.', details: core.mode === 'navigateur' ? String(e?.message ?? e) : undefined }, 500);
  });
  return app;
}

/** Fichier renvoyé au client. */
export function file(bytes: Uint8Array, name: string, mime: string, inline = false): Response {
  const ascii = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .()-]/g, '_');
  return new Response(bytes as BodyInit, {
    headers: {
      'content-type': mime,
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store',
    },
  });
}
