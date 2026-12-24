/** Description OpenAPI 3.1, tirée des routes déclarées : la documentation ne peut pas diverger du code. */
import { z } from 'zod';
import { PERMISSIONS, type Permission } from '@shared/permissions.ts';
import { PLATFORM_PERMISSIONS } from '@shared/saas.ts';
import type { Access, Route } from './kernel/route.ts';

/** Formulaire multipart : « fichiers » en reçoit plusieurs, les autres champs sont du texte. */
const formSchema = (fields: true | Record<string, string>) => {
  const f = fields === true ? { fichier: 'Fichier.' } : fields,
    file = { type: 'string', contentEncoding: 'binary' };
  return {
    type: 'object',
    required: Object.keys(f).slice(0, 1),
    properties: Object.fromEntries(
      Object.entries(f).map(([k, description]) => [
        k,
        k === 'fichiers' ? { type: 'array', items: file, description } : k === 'fichier' ? { ...file, description } : { type: 'string', description },
      ]),
    ),
  };
};
export function accessText(a: Access): string {
  if (a === 'public') return 'Accès libre.';
  if (a === 'connecte') return 'Toute personne connectée.';
  const list = (p: Permission | Permission[]) => (Array.isArray(p) ? p : [p]).map((x) => `« ${PERMISSIONS[x]} »`).join(' ou ');
  if ('plateforme' in a)
    return a.plateforme === 'connecte'
      ? 'Exploitation de la plateforme : tout compte connecté.'
      : `Exploitation de la plateforme : ${(Array.isArray(a.plateforme) ? a.plateforme : [a.plateforme]).map((x) => `« ${PLATFORM_PERMISSIONS[x]} »`).join(' ou ')}.`;
  if ('profil' in a) return `Permission : ${list(a.profil)}.`;
  return a.affaire === 'lecture'
    ? 'Toute personne qui voit l’affaire. Réponse 404 sinon.'
    : `Permission dans l’affaire : ${list(a.affaire)}. Réponse 404 si l’affaire n’est pas visible.`;
}
const schemaOf = (s: z.ZodType): any => {
  const { $schema: _, ...j } = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as any;
  return j;
};
export function openapi(routes: Route[], version: string): object {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const path = r.path.replace(/:(\w+)/g, '{$1}'),
      q = r.query ? schemaOf(r.query) : null;
    (paths[path] ??= {})[r.method.toLowerCase()] = {
      tags: [r.tag],
      summary: r.summary,
      description: accessText(r.access),
      ...(r.access === 'public' ? { security: [] } : {}),
      parameters: [
        ...[...r.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } })),
        ...Object.entries(q?.properties ?? {}).map(([name, schema]) => ({ name, in: 'query', required: (q.required ?? []).includes(name), schema })),
      ],
      ...(r.body
        ? { requestBody: { required: true, content: { 'application/json': { schema: schemaOf(r.body) } } } }
        : r.upload
          ? { requestBody: { required: true, content: { 'multipart/form-data': { schema: formSchema(r.upload) } } } }
          : {}),
      responses: {
        200: { description: 'Succès' },
        204: { description: 'Succès, sans contenu' },
        400: { $ref: '#/components/responses/Erreur' },
        ...(r.access === 'public' ? {} : { 401: { $ref: '#/components/responses/Erreur' } }),
        403: { $ref: '#/components/responses/Erreur' },
        404: { $ref: '#/components/responses/Erreur' },
        409: { $ref: '#/components/responses/Erreur' },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Adjugo',
      version,
      description:
        'API de gestion des affaires, appels d’offres et propositions. Chaque route applique les permissions de l’appelant : une affaire non visible répond 404.',
    },
    servers: [{ url: '/api' }],
    security: [{ cle: [] }, { session: [] }],
    tags: [...new Set(routes.map((r) => r.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        cle: { type: 'http', scheme: 'bearer', description: 'Clé d’API créée en administration.' },
        session: {
          type: 'apiKey',
          in: 'cookie',
          name: 'adjugo_session',
          description: 'Cookie de session. Les écritures exigent aussi l’en-tête x-adjugo: 1.',
        },
      },
      responses: {
        Erreur: {
          description: 'Erreur',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['code', 'message'],
                properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} },
              },
            },
          },
        },
      },
    },
  };
}
