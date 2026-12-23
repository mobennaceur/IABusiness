/**
 * Accès aux données. Une seule interface pour deux moteurs du même dialecte :
 * PostgreSQL sur un serveur, PGlite (PostgreSQL compilé en WebAssembly) dans le navigateur, en test et en développement.
 */
export type Row = Record<string, any>;
export type Params = readonly unknown[];

export interface RawClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }>;
  exec(sql: string): Promise<unknown>;
}
export interface RawDriver extends RawClient {
  transaction<T>(fn: (client: RawClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const snake = (s: string): string => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camelCache = new Map<string, string>();
export const camel = (s: string): string => {
  let c = camelCache.get(s);
  if (c === undefined) camelCache.set(s, (c = s.replace(/_([a-z0-9])/g, (_, x: string) => x.toUpperCase())));
  return c;
};
const toCamel = (row: Row): Row => {
  const out: Row = {};
  for (const k in row) out[camel(k)] = row[k];
  return out;
};

/** Colonnes connues : protège des fautes de frappe et sérialise le JSON sans annotation dans les requêtes. */
type Catalog = Map<string, Map<string, string>>;

export class Db {
  constructor(private client: RawClient, private driver: RawDriver, private catalog: Catalog, readonly inTx = false) {}

  static async open(driver: RawDriver): Promise<Db> {
    return new Db(driver, driver, new Map());
  }
  async loadCatalog(): Promise<void> {
    const { rows } = await this.client.query(`select table_name, column_name, data_type from information_schema.columns where table_schema = 'public'`);
    this.catalog.clear();
    for (const r of rows) {
      if (!this.catalog.has(r.table_name)) this.catalog.set(r.table_name, new Map());
      this.catalog.get(r.table_name)!.set(r.column_name, r.data_type);
    }
  }
  async q<T = Row>(sql: string, params: Params = []): Promise<T[]> {
    const { rows } = await this.client.query(sql, params as unknown[]);
    return rows.map(toCamel) as T[];
  }
  async one<T = Row>(sql: string, params: Params = []): Promise<T | undefined> {
    return (await this.q<T>(sql, params))[0];
  }
  async exec(sql: string): Promise<void> {
    await this.client.exec(sql);
  }
  /** Exécute dans une transaction. Un appel imbriqué rejoint la transaction en cours. */
  async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    if (this.inTx) return fn(this);
    return this.driver.transaction((c) => fn(new Db(c, this.driver, this.catalog, true)));
  }
  close(): Promise<void> {
    return this.driver.close();
  }

  private encode(table: string, key: string, value: unknown): [string, unknown] {
    const col = snake(key), type = this.catalog.get(table)?.get(col);
    if (!type) throw new Error(`Colonne inconnue : ${table}.${col}`);
    if (value === undefined) return [col, null];
    if (type === 'jsonb') return [col, value === null ? null : JSON.stringify(value)];
    return [col, value];
  }
  async insert(table: string, input: Row | Row[]): Promise<void> {
    const rows = Array.isArray(input) ? input : [input];
    if (!rows.length) return;
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => r[k] !== undefined)))];
    const width = keys.length, size = Math.max(1, Math.floor(20_000 / width));
    for (let at = 0; at < rows.length; at += size) {
      const params: unknown[] = [];
      const tuples = rows.slice(at, at + size).map((r) => `(${keys.map((k) => {
        params.push(this.encode(table, k, r[k])[1]);
        return r[k] === undefined ? (params.pop(), 'default') : `$${params.length}`;
      }).join(',')})`);
      await this.client.query(`insert into ${table} (${keys.map((k) => this.encode(table, k, null)[0]).join(',')}) values ${tuples.join(',')}`, params);
    }
  }
  async update(table: string, where: string | Row, patch: Row): Promise<number> {
    const params: unknown[] = [];
    const sets = Object.keys(patch).filter((k) => patch[k] !== undefined).map((k) => {
      const [col, v] = this.encode(table, k, patch[k]);
      params.push(v);
      return `${col} = $${params.length}`;
    });
    if (!sets.length) return 0;
    const cond = Object.entries(typeof where === 'string' ? { id: where } : where).map(([k, v]) => {
      const [col, val] = this.encode(table, k, v);
      params.push(val);
      return `${col} = $${params.length}`;
    });
    if (!cond.length) throw new Error(`Mise à jour sans condition refusée : ${table}`);
    return (await this.client.query(`update ${table} set ${sets.join(', ')} where ${cond.join(' and ')} returning 1`, params)).rows.length;
  }
  async remove(table: string, where: string | Row): Promise<number> {
    const params: unknown[] = [];
    const cond = Object.entries(typeof where === 'string' ? { id: where } : where).map(([k, v]) => {
      const [col, val] = this.encode(table, k, v);
      params.push(val);
      return `${col} = $${params.length}`;
    });
    if (!cond.length) throw new Error(`Suppression sans condition refusée : ${table}`);
    return (await this.client.query(`delete from ${table} where ${cond.join(' and ')} returning 1`, params)).rows.length;
  }
}

/** Applique les migrations absentes, dans l'ordre de leur nom. */
export async function migrate(db: Db, migrations: Record<string, string>): Promise<string[]> {
  await db.exec(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await db.q<{ name: string }>(`select name from schema_migrations`)).map((r) => r.name));
  const applied: string[] = [];
  for (const name of Object.keys(migrations).sort()) {
    if (done.has(name)) continue;
    await db.tx(async (t) => {
      await t.exec(migrations[name]!);
      await t.q(`insert into schema_migrations(name) values ($1)`, [name]);
    });
    applied.push(name);
  }
  await db.loadCatalog();
  return applied;
}
