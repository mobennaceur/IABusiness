import type { PGliteOptions } from '@electric-sql/pglite';
import type { RawClient, RawDriver, Row } from './db.ts';

const iso = (v: string) => new Date(v).toISOString();
const DATE = 1082, TIMESTAMPTZ = 1184, INT8 = 20, NUMERIC = 1700;

export async function openPglite(dataDir?: string, options: Omit<PGliteOptions, 'dataDir'> = {}): Promise<RawDriver & { raw: import('@electric-sql/pglite').PGlite }> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = await PGlite.create({
    ...options, dataDir, relaxedDurability: true,
    parsers: { [DATE]: (v: string) => v, [TIMESTAMPTZ]: iso, [INT8]: Number, [NUMERIC]: Number },
  });
  const wrap = (c: { query: (s: string, p?: any[]) => Promise<any>; exec: (s: string) => Promise<any> }): RawClient => ({
    query: (sql, params) => c.query(sql, params) as Promise<{ rows: Row[] }>,
    exec: (sql) => c.exec(sql),
  });
  return { ...wrap(pg), raw: pg, transaction: (fn) => pg.transaction((t) => fn(wrap(t as any))) as any, close: () => pg.close() };
}

export async function openPostgres(url: string): Promise<RawDriver> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(DATE, (v) => v);
  pg.types.setTypeParser(TIMESTAMPTZ, iso as any);
  pg.types.setTypeParser(INT8, Number as any);
  pg.types.setTypeParser(NUMERIC, Number as any);
  const pool = new pg.Pool({ connectionString: url, max: +(process.env.BIDOPS_DB_POOL ?? 10) });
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
    close: () => pool.end(),
  };
}
