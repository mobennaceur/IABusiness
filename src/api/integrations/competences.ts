/**
 * Adaptateur vers la plateforme de dossiers de compétences.
 * Le contrat attendu est décrit dans docs/contrats/competences.openapi.yaml. Tant qu'aucune adresse n'est configurée, l'adaptateur le dit : il ne simule rien.
 */
import { z } from 'zod';
import type { Db } from '../kernel/db.ts';
import { AppError, unavailable } from '../kernel/errors.ts';

const profile = z.object({
  id: z.string(), prenom: z.string(), nom: z.string(), intitule: z.string(), seniorite: z.enum(['junior', 'confirme', 'senior', 'expert']), annees_experience: z.number().int().min(0), ville: z.string().nullish(), mobilite: z.array(z.string()).default([]), teletravail: z.boolean().default(true), tjm: z.number().positive().nullish(),
  langues: z.array(z.object({ nom: z.string(), niveau: z.string() })).default([]), certifications: z.array(z.string()).default([]), competences: z.array(z.object({ nom: z.string(), annees: z.number().optional(), niveau: z.number().optional() })).default([]),
  experiences: z.array(z.object({ role: z.string(), secteur: z.string(), mois: z.number(), description: z.string(), competences: z.array(z.string()).default([]) })).default([]), disponibilite: z.object({ statut: z.enum(['confirmee', 'declaree', 'inconnue']), a_partir_du: z.string().nullish(), source: z.string().nullish() }).default({ statut: 'inconnue' }),
});
export type ExternalProfile = z.infer<typeof profile>;
export interface Connection { baseUrl: string; authHeader: string; secret: string | null }

async function call(c: Connection, path: string): Promise<unknown> {
  const url = `${c.baseUrl.replace(/\/$/, '')}${path}`;
  let r: Response;
  try { r = await fetch(url, { headers: { accept: 'application/json', ...(c.secret ? { [c.authHeader]: c.authHeader.toLowerCase() === 'authorization' ? `Bearer ${c.secret}` : c.secret } : {}) }, redirect: 'error', signal: AbortSignal.timeout(15_000) }); } catch (e: any) { throw new AppError(502, 'integration', e?.name === 'TimeoutError' ? 'La plateforme ne répond pas (délai de 15 secondes dépassé).' : 'La plateforme est injoignable : adresse erronée ou redirigée, réseau fermé ou origine non autorisée.'); }
  if (!r.ok) throw new AppError(502, 'integration', r.status === 401 || r.status === 403 ? 'La plateforme refuse l’authentification.' : `La plateforme répond par une erreur ${r.status}.`);
  return r.json().catch(() => { throw new AppError(502, 'integration', 'La réponse de la plateforme n’est pas un JSON lisible.'); });
}
export async function connection(db: Db): Promise<Connection> {
  const i = await db.one<any>(`select base_url, auth_header, secret from integrations where key = 'competences'`);
  if (!i?.baseUrl) throw unavailable('La plateforme de dossiers de compétences n’est pas connectée. Le vivier local reste utilisable.');
  return { baseUrl: i.baseUrl, authHeader: i.authHeader || 'Authorization', secret: i.secret };
}
export const checkPlatform = async (c: Connection): Promise<string> => { const r = z.object({ statut: z.string(), version: z.string().optional() }).safeParse(await call(c, '/v1/etat')); if (!r.success) throw new AppError(502, 'integration', 'La plateforme répond, mais pas selon le contrat attendu.'); return `Connexion établie${r.data.version ? `, version ${r.data.version}` : ''}`; };
export async function fetchProfiles(c: Connection, skills: string[] = []): Promise<ExternalProfile[]> {
  const out: ExternalProfile[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = z.object({ profils: z.array(profile), page_suivante: z.number().nullish() }).safeParse(await call(c, `/v1/profils?page=${page}${skills.length ? `&competences=${encodeURIComponent(skills.join(','))}` : ''}`));
    if (!r.success) throw new AppError(502, 'integration', `Profils reçus hors contrat : ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`);
    out.push(...r.data.profils);
    if (!r.data.page_suivante) break;
  }
  return out;
}
