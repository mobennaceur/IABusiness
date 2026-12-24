import type { PGliteOptions } from '@electric-sql/pglite';
import { INSTALLATION, scopeKey, scopeSql, type RawClient, type RawDriver, type Row, type Scope } from './db.ts';

const iso = (v: string) => new Date(v).toISOString();
/** Un jour tiré d'un instant (« created_at::date », « current_date ») est un jour de Paris, comme partout dans l'application. */
const CLOCK = 'Europe/Paris';
const DATE = 1082,
  TIMESTAMPTZ = 1184,
  INT8 = 20,
  NUMERIC = 1700;

export async function openPglite(
  dataDir?: string,
  options: Omit<PGliteOptions, 'dataDir'> = {},
): Promise<RawDriver & { raw: import('@electric-sql/pglite').PGlite; /** Attend que tout soit écrit sur le support. */ flush(): Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = await PGlite.create({
    ...options,
    dataDir,
    relaxedDurability: true,
    parsers: { [DATE]: (v: string) => v, [TIMESTAMPTZ]: iso, [INT8]: Number, [NUMERIC]: Number },
  });
  await pg.exec(`set timezone to '${CLOCK}'`);
  const wrap = (c: { query: (s: string, p?: any[]) => Promise<any>; exec: (s: string) => Promise<any> }): RawClient => ({
    query: (sql, params) => c.query(sql, params) as Promise<{ rows: Row[] }>,
    exec: (sql) => c.exec(sql),
  });
  // La base écrit en différé pour rester rapide. Deux écritures simultanées n'apporteraient rien : celle qui attend sert à toutes les demandes arrivées entre-temps.
  let writing: Promise<void> = Promise.resolve(),
    next: Promise<void> | null = null;
  const flush = (): Promise<void> =>
    (next ??= writing
      .catch(() => {})
      .then(() => {
        next = null;
        return (writing = pg.fs?.syncToFs(false) ?? Promise.resolve());
      }));
  // Une seule connexion pour toutes les portées : changer de portée et exécuter forment un tout, à l'abri des autres appels.
  let current = scopeKey(INSTALLATION),
    tail: Promise<unknown> = Promise.resolve();
  const alone = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = tail.then(fn, fn);
    tail = p.catch(() => {});
    return p;
  };
  const enter = async (s: Scope) => {
    const k = scopeKey(s);
    if (k === current) return;
    current = '';
    await pg.exec(scopeSql(s));
    current = k;
  };
  const view = (s: Scope): RawDriver => ({
    exclusive: true,
    query: (sql, params) =>
      alone(async () => {
        await enter(s);
        return wrap(pg).query(sql, params);
      }),
    exec: (sql) =>
      alone(async () => {
        await enter(s);
        return pg.exec(sql);
      }),
    transaction: (fn) =>
      alone(async () => {
        await enter(s);
        return pg.transaction((t) => fn(wrap(t as any))) as any;
      }),
    as: view,
    close: () => pg.close(),
  });
  return { ...view(INSTALLATION), raw: pg, flush };
}

export async function openPostgres(url: string): Promise<RawDriver> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(DATE, (v) => v);
  pg.types.setTypeParser(TIMESTAMPTZ, iso as any);
  pg.types.setTypeParser(INT8, Number as any);
  pg.types.setTypeParser(NUMERIC, Number as any);
  const pool = new pg.Pool({ connectionString: url, options: `-c timezone=${CLOCK}`, max: +(process.env.ADJUGO_DB_POOL ?? 10) });
  // Une connexion coupée par la base (redémarrage, bascule) ne doit pas arrêter le serveur : le pool en ouvre une autre à la demande suivante.
  const lost = (e: Error) => {
    if (!closing) console.error('[base] connexion perdue :', e.message);
  };
  let closing = false;
  pool.on('error', lost);
  pool.on('connect', (c) => {
    c.on('error', lost);
  });
  const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<any> }): RawClient => ({ query: (s, p) => c.query(s, p), exec: (s) => c.query(s) });
  /** Dans une transaction, les requêtes lancées ensemble passent une par une, dans l'ordre. Après un échec, celles qui attendaient sont refusées : aucune ne s'exécute hors de la transaction. */
  const lane = (c: import('pg').PoolClient) => {
    let tail: Promise<unknown> = Promise.resolve(),
      over = false;
    const next = <T>(fn: () => Promise<T>): Promise<T> => {
      const p = tail.then(() => {
        if (over) throw new Error('Transaction terminée.');
        return fn();
      });
      tail = p.catch(() => {});
      return p;
    };
    return {
      client: { query: (s, p) => next(() => c.query(s, p) as any), exec: (s) => next(() => c.query(s)) } as RawClient,
      settle: () => tail,
      stop: () => {
        over = true;
        return tail;
      },
    };
  };
  // Chaque connexion garde la portée de son dernier usage : on ne la change que si la demande suivante en veut une autre.
  const held = new WeakMap<object, string>();
  const run = async <T>(s: Scope, fn: (c: import('pg').PoolClient) => Promise<T>): Promise<T> => {
    const c = await pool.connect(),
      k = scopeKey(s);
    let broken = false;
    try {
      if ((held.get(c) ?? scopeKey(INSTALLATION)) !== k) {
        broken = true;
        await c.query(scopeSql(s));
        held.set(c, k);
        broken = false;
      }
      return await fn(c);
    } finally {
      c.release(broken);
    }
  };
  const view = (s: Scope): RawDriver => ({
    query: (sql, params) => run(s, (c) => wrap(c).query(sql, params)),
    exec: (sql) => run(s, (c) => c.query(sql)),
    transaction: (fn) =>
      run(s, async (c) => {
        const l = lane(c);
        try {
          await c.query('begin');
          const out = await fn(l.client);
          await l.settle();
          await c.query('commit');
          return out;
        } catch (e) {
          await l.stop();
          await c.query('rollback').catch(() => {});
          throw e;
        } finally {
          void l.stop();
        }
      }),
    as: view,
    close: () => {
      closing = true;
      return pool.end();
    },
  });
  return view(INSTALLATION);
}
