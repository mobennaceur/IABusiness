import type { PGliteOptions } from '@electric-sql/pglite';
import type { RawClient, RawDriver, Row } from './db.ts';

const iso = (v: string) => new Date(v).toISOString();
/** Un jour tiré d'un instant (« created_at::date », « current_date ») est un jour de Paris, comme partout dans l'application. */
const CLOCK = 'Europe/Paris';
const DATE = 1082, TIMESTAMPTZ = 1184, INT8 = 20, NUMERIC = 1700;

export async function openPglite(dataDir?: string, options: Omit<PGliteOptions, 'dataDir'> = {}): Promise<RawDriver & { raw: import('@electric-sql/pglite').PGlite; /** Attend que tout soit écrit sur le support. */ flush(): Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = await PGlite.create({
    ...options, dataDir, relaxedDurability: true,
    parsers: { [DATE]: (v: string) => v, [TIMESTAMPTZ]: iso, [INT8]: Number, [NUMERIC]: Number },
  });
  await pg.exec(`set timezone to '${CLOCK}'`);
  const wrap = (c: { query: (s: string, p?: any[]) => Promise<any>; exec: (s: string) => Promise<any> }): RawClient => ({
    query: (sql, params) => c.query(sql, params) as Promise<{ rows: Row[] }>,
    exec: (sql) => c.exec(sql),
  });
  // La base écrit en différé pour rester rapide. Deux écritures simultanées n'apporteraient rien : celle qui attend sert à toutes les demandes arrivées entre-temps.
  let writing: Promise<void> = Promise.resolve(), next: Promise<void> | null = null;
  const flush = (): Promise<void> => (next ??= writing.catch(() => {}).then(() => { next = null; return (writing = pg.fs?.syncToFs(false) ?? Promise.resolve()); }));
  return { ...wrap(pg), raw: pg, flush, transaction: (fn) => pg.transaction((t) => fn(wrap(t as any))) as any, close: () => pg.close() };
}

export async function openPostgres(url: string): Promise<RawDriver> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(DATE, (v) => v);
  pg.types.setTypeParser(TIMESTAMPTZ, iso as any);
  pg.types.setTypeParser(INT8, Number as any);
  pg.types.setTypeParser(NUMERIC, Number as any);
  const pool = new pg.Pool({ connectionString: url, options: `-c timezone=${CLOCK}`, max: +(process.env.BIDOPS_DB_POOL ?? 10) });
  // Une connexion coupée par la base (redémarrage, bascule) ne doit pas arrêter le serveur : le pool en ouvre une autre à la demande suivante.
  const lost = (e: Error) => { if (!closing) console.error('[base] connexion perdue :', e.message); };
  let closing = false;
  pool.on('error', lost);
  pool.on('connect', (c) => { c.on('error', lost); });
  const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<any> }): RawClient => ({ query: (s, p) => c.query(s, p), exec: (s) => c.query(s) });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const out = await fn(wrap(client));
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => { closing = true; return pool.end(); },
  };
}
