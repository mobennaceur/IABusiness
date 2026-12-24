import type { Core, Host } from './core.ts';
import { newId } from './crypto.ts';
import type { Db } from './db.ts';
import { recordError } from './incidents.ts';

export interface Job { id: string; type: string; payload: any; affairId: string | null; attempts: number; maxAttempts: number; createdBy: string | null }
export type JobHandler = (host: Host, job: Job, report: (progress: number, step: string) => Promise<void>) => Promise<void>;
/** Erreur définitive : la relance n'y changerait rien. */
export class FatalJobError extends Error {}

export async function enqueue(db: Db, type: string, payload: object, o: { affairId?: string | null; userId?: string | null; maxAttempts?: number; /** Délai avant traitement, en secondes. */ delay?: number } = {}): Promise<string> {
  const id = newId('job');
  await db.insert('jobs', { id, type, payload, affairId: o.affairId ?? null, createdBy: o.userId ?? null, maxAttempts: o.maxAttempts ?? 3, ...(o.delay ? { runAfter: new Date(Date.now() + o.delay * 1000).toISOString() } : {}) });
  return id;
}

/**
 * Traite un travail en attente. Renvoie faux s'il n'y a rien à faire.
 * La file est commune à toutes les entreprises : le choix se fait côté exploitation, qui ne lit pas le contenu du travail, et l'exécution dans
 * l'environnement de l'entreprise. L'entreprise servie le moins récemment passe d'abord : un gros import ne retarde pas les autres.
 */
export async function runNext(core: Core, handlers: Record<string, JobHandler>, onFailure?: (host: Host, job: Job, message: string) => Promise<void>): Promise<boolean> {
  const taken = await core.platform.one<{ id: string; tenantId: string }>(`
    update jobs set status = 'en_cours', attempts = attempts + 1, started_at = now(), error = null
    where id = (select j.id from jobs j where j.status = 'en_attente' and j.run_after <= now() order by (select max(k.started_at) from jobs k where k.tenant_id = j.tenant_id and k.started_at > now() - interval '1 hour') nulls first, j.created_at limit 1 for update skip locked)
    returning id, tenant_id`);
  if (!taken) return false;
  const host = await core.at(taken.tenantId), db = host.db, job = (await db.one<Job>(`select id, type, payload, affair_id, attempts, max_attempts, created_by from jobs where id = $1`, [taken.id]))!;
  try {
    const handler = handlers[job.type];
    if (!handler) throw new FatalJobError(`Type de travail inconnu : ${job.type}`);
    await handler(host, job, async (progress, step) => { await db.q(`update jobs set progress = $2, step = $3 where id = $1`, [job.id, Math.round(progress), step]); });
    await db.q(`update jobs set status = 'termine', progress = 100, finished_at = now() where id = $1`, [job.id]);
  } catch (e: any) {
    const message = String(e?.message ?? e).slice(0, 1000), final = e instanceof FatalJobError || job.attempts >= job.maxAttempts;
    await db.q(`update jobs set status = $2, error = $3, run_after = now() + make_interval(secs => $4), finished_at = case when $2 = 'echec' then now() end where id = $1`,
      [job.id, final ? 'echec' : 'en_attente', message, 5 * 3 ** (job.attempts - 1)]);
    if (final) await onFailure?.(host, job, message);
    if (!(e instanceof FatalJobError)) { console.warn('[travaux]', job.type, message); if (final) await recordError(core, { source: 'travail', place: job.type, error: e, tenant: taken.tenantId }); }
  }
  return true;
}
/** Remet en file les travaux interrompus par un arrêt. */
export const recoverJobs = (core: Core) => core.platform.q(`update jobs set status = 'en_attente', run_after = now() where status = 'en_cours'`);
