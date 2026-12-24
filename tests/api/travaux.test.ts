/** File des travaux : reprise après un arrêt, essai dépassé, tour de rôle entre entreprises, pause d'une entreprise. */
import { afterEach, expect, it } from 'vitest';
import { enqueue, FatalJobError, recoverJobs, runNext, type JobHandler } from '../../src/api/kernel/jobs.ts';
import { provisionTenant } from '../../src/api/modules/platform/provision.ts';
import { bench, type Bench } from '../banc.ts';

let b!: Bench;
afterEach(async () => {
  await b?.close();
});
const row = async (id: string) => (await b.core.platform.one<any>(`select status, attempts, progress, error from jobs where id = $1`, [id]))!,
  ends: string[] = [];
const run = (h: Record<string, JobHandler>) =>
  runNext(b.core, h, async (_host, j, m) => {
    ends.push(`${j.id} ${m}`);
  });

it('laisse à l’essai en cours l’avancement et la fin d’un travail repris', async () => {
  b = await bench();
  const id = await enqueue(b.db, 'essai', {}),
    seen: string[] = [];
  // Le premier processus se tait. Un autre reprend le travail et le termine ; le premier se réveille ensuite.
  await run({
    essai: async (_h, j, report) => {
      seen.push(`premier ${j.attempts}`);
      await report(10, 'début');
      await b.core.platform.q(`update jobs set beat_at = now() - interval '10 minutes', started_at = now() - interval '10 minutes' where id = $1`, [
        id,
      ]);
      await recoverJobs(b.core, false);
      await run({
        essai: async (_h2, k, r2) => {
          seen.push(`second ${k.attempts}`);
          await r2(60, 'suite');
        },
      });
      expect(await row(id)).toMatchObject({ status: 'termine', attempts: 2, progress: 100 });
      await report(20, 'en retard');
      seen.push('jamais atteint');
    },
  });
  expect(seen).toEqual(['premier 1', 'second 2']);
  expect(await row(id)).toMatchObject({ status: 'termine', attempts: 2, progress: 100, error: null });
});

it('n’enregistre pas l’échec d’un essai dépassé', async () => {
  b = await bench();
  ends.length = 0;
  const id = await enqueue(b.db, 'essai', {});
  await run({
    essai: async () => {
      await b.core.platform.q(`update jobs set attempts = attempts + 1 where id = $1`, [id]);
      throw new FatalJobError('Panne du premier');
    },
  });
  expect(await row(id)).toMatchObject({ status: 'en_cours', attempts: 2, error: null });
  expect(ends).toEqual([]);
});

it('ne rejoue pas un travail qui a fait tomber le service deux fois', async () => {
  b = await bench();
  ends.length = 0;
  const id = await enqueue(b.db, 'essai', {}, { maxAttempts: 1 }),
    lost = () =>
      b.core.platform.q(`update jobs set status = 'en_cours', attempts = attempts + 1, started_at = now(), beat_at = now() where id = $1`, [id]);
  await lost();
  await recoverJobs(b.core, true);
  expect((await row(id)).status).toBe('en_attente');
  await lost();
  await recoverJobs(b.core, false);
  expect((await row(id)).status).toBe('en_cours');
  await recoverJobs(b.core, true, async (_h, j) => {
    ends.push(j.id);
  });
  expect(await row(id)).toMatchObject({ status: 'echec', attempts: 2, error: expect.stringContaining('Interrompu') });
  expect(ends).toEqual([id]);
});

it('sert chaque entreprise à son tour, et met de côté celle qui restaure ses données', async () => {
  b = await bench();
  await provisionTenant(b.core, { id: 'org_autre', name: 'Autre cabinet', slug: 'autre', status: 'active' });
  const other = await b.core.at('org_autre'),
    served: string[] = [];
  await b.core.platform.q(`update jobs set started_at = null where started_at is not null`);
  for (let i = 0; i < 3; i++) await enqueue(b.db, 'essai', { n: `a${i}` });
  await enqueue(other.db, 'essai', { n: 'b0' });
  const h: Record<string, JobHandler> = {
    essai: async (_x, j) => {
      served.push(j.payload.n);
    },
  };
  await run(h);
  await run(h);
  expect(served).toEqual(['a0', 'b0']);
  await b.core.platform.q(`update tenants set maintenance = now() where id = $1`, [b.host.tenant.id]).catch(async () => {
    await b.root.q(`update tenants set maintenance = now() where id = $1`, [b.host.tenant.id]);
  });
  expect(await run(h)).toBe(false);
  await b.root.q(`update tenants set maintenance = null where id = $1`, [b.host.tenant.id]);
  await run(h);
  await run(h);
  expect(served).toEqual(['a0', 'b0', 'a1', 'a2']);
});
