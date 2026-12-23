/** Déclaration des routes. Chaque route énonce qui peut l'appeler : l'absence de règle d'accès ne compile pas. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Permission } from '@shared/permissions.ts';
import type { AiGateway } from '../modules/ai/gateway.ts';
import { canInAffair, loadAffair, reachOf, type AffairRow, type Principal, type Reach, type Relation } from './access.ts';
import type { BlobStore } from './blobs.ts';
import type { Db } from './db.ts';
import { AppError, forbidden, invalid } from './errors.ts';
import { authenticate } from './auth.ts';
import { newId } from './crypto.ts';

export interface Host {
  mode: 'serveur' | 'navigateur';
  demo: boolean;
  version: string;
  db: Db;
  blobs: BlobStore;
  ai: AiGateway;
  /** Réveille la file de travaux après une écriture. */
  kick(): void;
  /** Lit une ressource livrée avec l'application (modèle PowerPoint de référence). */
  asset(name: string): Promise<Uint8Array>;
}

export type Access = 'public' | 'connecte' | { profil: Permission | Permission[] } | { affaire: Permission | Permission[] | 'lecture' };

export interface Ctx<B = unknown, Q = unknown> {
  host: Host;
  db: Db;
  user: Principal;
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

const fieldErrors = (e: z.ZodError) => e.issues.map((i) => ({ champ: i.path.join('.'), message: i.message }));
function parse<T>(schema: z.ZodType<T> | undefined, value: unknown, what: string): T {
  if (!schema) return undefined as T;
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const first = fieldErrors(r.error)[0]!;
  throw invalid(`${what} : ${first.champ ? `« ${first.champ} », ` : ''}${first.message}`, fieldErrors(r.error));
}

/** Ne garde que les champs transmis. */
export const patchOf = (c: Ctx<any, any>): Record<string, any> => Object.fromEntries(Object.entries(c.body as object).filter(([k]) => c.sent.has(k)));

/** Ce qui reste ouvert tant que le mot de passe provisoire n'a pas été remplacé. */
const BEFORE_CHANGE = new Set(['/moi', '/moi/mot-de-passe', '/session']);

export function mount(host: Host, routes: Route[]): Hono {
  const app = new Hono();
  for (const r of routes) {
    app.on(r.method, `/api${r.path}`, async (c) => {
      const requestId = newId('req'), request = c.req.raw;
      const auth = r.access === 'public' ? null : await authenticate(host.db, request);
      // Un formulaire d'un autre site peut poster du texte, jamais du JSON sans l'accord du navigateur : la connexion ne s'ouvre donc pas depuis l'extérieur.
      if (!auth && r.body && !/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) throw new AppError(415, 'format', 'Un corps JSON est attendu.');
      if (auth?.sessionId && auth.user.mustChangePassword && !BEFORE_CHANGE.has(r.path)) throw new AppError(403, 'mot_de_passe_a_changer', 'Choisissez d’abord votre propre mot de passe.');
      // Le corps est lu avant d'ouvrir une transaction, et contrôlé seulement une fois l'accès accordé.
      let raw: unknown, unreadable = false;
      if (r.body) raw = await request.json().catch(() => { unreadable = true; });

      const run = async (db: Db) => {
        const user = auth?.user as Principal;
        const ctx = {
          host, db, user, requestId, request, params: c.req.param() as Record<string, string>, sent: new Set(raw && typeof raw === 'object' ? Object.keys(raw) : []), sessionId: auth?.sessionId ?? null,
          can: (p: Permission) => user?.permissions.has(p) ?? false,
        } as unknown as Ctx;
        ctx.need = (p, message) => { if (!ctx.can(p)) throw forbidden(message); };
        if (typeof r.access === 'object') {
          if ('affaire' in r.access) {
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
        return r.handler(ctx);
      };
      const out = r.method === 'GET' || r.external ? await run(host.db) : await host.db.tx(run);
      if (r.method !== 'GET') host.kick();
      if (out instanceof Response) return out;
      if (out === undefined || out === null) return c.body(null, 204);
      return c.json(out as object, 200, { 'x-request-id': requestId, 'cache-control': 'no-store' });
    });
  }
  app.notFound((c) => c.json({ code: 'introuvable', message: 'Cette adresse n’existe pas.' }, 404));
  app.onError((e, c) => {
    if (e instanceof AppError) return c.json({ code: e.code, message: e.message, details: e.details }, e.status as 400);
    console.error('[api]', c.req.method, c.req.path, e);
    return c.json({ code: 'erreur', message: 'L’opération a échoué. Rien n’a été enregistré.', details: host.mode === 'navigateur' ? String(e?.message ?? e) : undefined }, 500);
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
