import type { Core, Host } from './core.ts';
import { newId } from './crypto.ts';
import type { Db } from './db.ts';
import { recordError } from './incidents.ts';

export interface Job {
  id: string;
  type: string;
  payload: any;
  affairId: string | null;
  attempts: number;
  maxAttempts: number;
  createdBy: string | null;
}
export type JobHandler = (host: Host, job: Job, report: (progress: number, step: string) => Promise<void>) => Promise<void>;
/** Erreur définitive : la relance n'y changerait rien. */
export class FatalJobError extends Error {}
/** Le travail a été repris ailleurs : ce processus s'arrête sans rien écrire. */
class Superseded extends Error {}

export async function enqueue(
  db: Db,
  type: string,
  payload: object,
  o: { affairId?: string | null; userId?: string | null; maxAttempts?: number; /** Délai avant traitement, en secondes. */ delay?: number } = {},
): Promise<string> {
  const id = newId('job');
  await db.insert('jobs', {
    id,
    type,
    payload,
    affairId: o.affairId ?? null,
    createdBy: o.userId ?? null,
    maxAttempts: o.maxAttempts ?? 3,
    ...(o.delay ? { runAfter: new Date(Date.now() + o.delay * 1000).toISOString() } : {}),
  });
  return id;
}

/** Ce qu'il faut refermer quand un travail s'arrête pour de bon : une lecture ou une analyse restée « en cours » bloquerait la suite. */
export type JobEnd = (host: Host, job: Job, message: string) => Promise<void>;
const FIELDS = 'id, type, payload, affair_id, attempts, max_attempts, created_by',
  BEAT = 20,
  SILENT = 90;
/** Un processus resté muet a pu perdre son travail au profit d'un autre : seul l'essai en cours écrit son avancement et sa fin. */
const MINE = `where id = $1 and attempts = $2 and status = 'en_cours'`;

/**
 * Traite un travail en attente. Renvoie faux s'il n'y a rien à faire.
 * La file est commune à toutes les entreprises : le choix se fait côté exploitation, qui ne lit pas le contenu du travail, et l'exécution dans
 * l'environnement de l'entreprise. L'entreprise servie le moins récemment passe d'abord : un gros import ne retarde pas les autres.
 */
export async function runNext(core: Core, handlers: Record<string, JobHandler>, onEnd?: JobEnd): Promise<boolean> {
  const taken = await core.platform.one<{ id: string; tenantId: string }>(`
    update jobs set status = 'en_cours', attempts = attempts + 1, started_at = now(), beat_at = now(), error = null
    where id = (select j.id from jobs j where j.status = 'en_attente' and j.run_after <= now() and (j.type = 'restauration' or not exists (select 1 from tenants t where t.id = j.tenant_id and t.maintenance is not null)) order by (select max(k.started_at) from jobs k where k.tenant_id = j.tenant_id and k.started_at > now() - interval '1 hour') nulls first, j.created_at limit 1 for update skip locked)
    returning id, tenant_id`);
  if (!taken) return false;
  const host = await core.at(taken.tenantId),
    db = host.db,
    job = (await db.one<Job>(`select ${FIELDS} from jobs where id = $1`, [taken.id]))!;
  const beat = setInterval(() => {
    core.platform.q(`update jobs set beat_at = now() ${MINE}`, [job.id, job.attempts]).catch(() => {});
  }, BEAT * 1000);
  try {
    const handler = handlers[job.type];
    if (!handler) throw new FatalJobError(`Type de travail inconnu : ${job.type}`);
    await handler(host, job, async (progress, step) => {
      if (!(await db.q(`update jobs set progress = $3, step = $4 ${MINE} returning id`, [job.id, job.attempts, Math.round(progress), step])).length)
        throw new Superseded();
    });
    await db.q(`update jobs set status = 'termine', progress = 100, finished_at = now() ${MINE}`, [job.id, job.attempts]);
  } catch (e: any) {
    if (e instanceof Superseded) return true;
    const message = String(e?.message ?? e).slice(0, 1000),
      final = e instanceof FatalJobError || job.attempts >= job.maxAttempts;
    const kept = await db.q(
      `update jobs set status = $3, error = $4, run_after = now() + make_interval(secs => $5), finished_at = case when $3 = 'echec' then now() end ${MINE} returning id`,
      [job.id, job.attempts, final ? 'echec' : 'en_attente', message, 5 * 3 ** (job.attempts - 1)],
    );
    if (!kept.length) return true;
    if (final) await onEnd?.(host, job, message);
    if (!(e instanceof FatalJobError)) {
      console.warn('[travaux]', job.type, message);
      if (final) await recordError(core, { source: 'travail', place: job.type, error: e, tenant: taken.tenantId });
    }
  } finally {
    clearInterval(beat);
  }
  return true;
}

const LOST = 'Interrompu par un arrêt du service. Relancez l’opération.';
/**
 * Reprend les travaux dont le processus s'est arrêté. Seul sur la base, tout ce qui est « en cours » est à reprendre ; à plusieurs, seulement ce qui ne donne plus signe de vie.
 * Un travail qui a déjà fait tomber le service deux fois n'est pas rejoué : il l'empêcherait de redémarrer.
 */
export async function recoverJobs(core: Core, alone: boolean, onEnd?: JobEnd): Promise<void> {
  const lost = `status = 'en_cours' ${alone ? '' : `and coalesce(beat_at, started_at) < now() - interval '${SILENT} seconds'`}`;
  const dead = await core.platform.q<{ id: string; tenantId: string }>(
    `update jobs set status = 'echec', error = $1, finished_at = now() where ${lost} and attempts >= greatest(max_attempts, 2) returning id, tenant_id`,
    [LOST],
  );
  await core.platform.q(`update jobs set status = 'en_attente', run_after = now() where ${lost}`);
  for (const d of dead) {
    const host = await core.at(d.tenantId),
      job = (await host.db.one<Job>(`select ${FIELDS} from jobs where id = $1`, [d.id]))!;
    await onEnd?.(host, job, LOST);
    await recordError(core, { source: 'travail', place: job.type, error: new Error(LOST), tenant: d.tenantId });
  }
}
