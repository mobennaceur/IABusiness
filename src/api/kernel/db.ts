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
/**
 * Portée d'une connexion. « entreprise » : les lignes d'une seule entreprise, la base écarte les autres. « plateforme » : l'exploitation du
 * service, sans droit de lecture sur le contenu des dossiers. « installation » : migrations et contrôles au démarrage, jamais une requête d'utilisateur.
 */
export type Scope = { kind: 'entreprise'; tenant: string } | { kind: 'plateforme' } | { kind: 'installation' };
export const INSTALLATION: Scope = { kind: 'installation' },
  PLATEFORME: Scope = { kind: 'plateforme' };
export const scopeKey = (s: Scope): string => (s.kind === 'entreprise' ? s.tenant : s.kind);
/** Ordre SQL qui place une connexion dans une portée. L'identifiant est contrôlé ici : il entre tel quel dans la requête. */
export function scopeSql(s: Scope): string {
  const tenant = s.kind === 'entreprise' ? s.tenant : '';
  if (s.kind === 'entreprise' && !/^org_[a-z0-9]+$/.test(tenant)) throw new Error('Entreprise non reconnue');
  return `${s.kind === 'installation' ? 'reset role' : `set role ${s.kind === 'entreprise' ? 'app_entreprise' : 'app_plateforme'}`}; select set_config('app.tenant', '${tenant}', false)`;
}
export interface RawDriver extends RawClient {
  transaction<T>(fn: (client: RawClient) => Promise<T>): Promise<T>;
  /** Une seule connexion pour tous : une transaction ouverte fait attendre les autres appels, y compris les siens faits à côté d'elle. */
  exclusive?: boolean;
  /** Même base, vue depuis une autre portée. */
  as(scope: Scope): RawDriver;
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
  constructor(
    private client: RawClient,
    private driver: RawDriver,
    private catalog: Catalog,
    readonly scope: Scope,
    readonly inTx = false,
  ) {}

  static async open(driver: RawDriver): Promise<Db> {
    return new Db(driver, driver, new Map(), INSTALLATION);
  }
  /** Même base, bornée à une portée. Une transaction garde la sienne du début à la fin. */
  as(scope: Scope): Db {
    if (this.inTx) throw new Error('La portée ne change pas en cours de transaction');
    const d = this.driver.as(scope);
    return new Db(d, d, this.catalog, scope);
  }
  /** Une transaction ouverte bloque-t-elle les autres appels ? */
  get exclusive(): boolean {
    return !!this.driver.exclusive;
  }
  /** Entreprise courante. */
  get tenant(): string {
    if (this.scope.kind !== 'entreprise') throw new Error('Aucune entreprise dans cette portée');
    return this.scope.tenant;
  }
  async loadCatalog(): Promise<void> {
    const { rows } = await this.client.query(
      `select table_name, column_name, data_type from information_schema.columns where table_schema = 'public'`,
    );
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
    return this.driver.transaction((c) => fn(new Db(c, this.driver, this.catalog, this.scope, true)));
  }
  /** Tente une suite d'écritures dans la transaction en cours. Si elle échoue, elle seule est annulée. */
  async savepoint<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.inTx) return fn();
    await this.client.exec('savepoint essai');
    try {
      const out = await fn();
      await this.client.exec('release savepoint essai');
      return out;
    } catch (e) {
      await this.client.exec('rollback to savepoint essai');
      throw e;
    }
  }
  /**
   * Agit dans une autre portée le temps d'un appel, sans quitter la transaction : les deux écritures aboutissent ou échouent ensemble.
   * À employer pour tout ce qui touche l'exploitation depuis une transaction d'entreprise ; ouvrir une seconde connexion bloquerait une base qui n'en a qu'une.
   */
  async under<T>(scope: Scope, fn: (db: Db) => Promise<T>): Promise<T> {
    if (!this.inTx) return this.as(scope).tx(fn);
    await this.client.exec(scopeSql(scope));
    const out = await fn(new Db(this.client, this.driver, this.catalog, scope, true));
    // Après une erreur, l'annulation de la transaction rend d'elle-même sa portée à la connexion.
    await this.client.exec(scopeSql(this.scope));
    return out;
  }
  close(): Promise<void> {
    return this.driver.close();
  }

  private encode(table: string, key: string, value: unknown): [string, unknown] {
    const col = snake(key),
      type = this.catalog.get(table)?.get(col);
    if (!type) throw new Error(`Colonne inconnue : ${table}.${col}`);
    if (value === undefined) return [col, null];
    if (type === 'jsonb') return [col, value === null ? null : JSON.stringify(value)];
    return [col, value];
  }
  async insert(table: string, input: Row | Row[]): Promise<void> {
    const rows = Array.isArray(input) ? input : [input];
    if (!rows.length) return;
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => r[k] !== undefined)))];
    const width = keys.length,
      size = Math.max(1, Math.floor(20_000 / width));
    for (let at = 0; at < rows.length; at += size) {
      const params: unknown[] = [];
      const tuples = rows.slice(at, at + size).map(
        (r) =>
          `(${keys
            .map((k) => {
              params.push(this.encode(table, k, r[k])[1]);
              return r[k] === undefined ? (params.pop(), 'default') : `$${params.length}`;
            })
            .join(',')})`,
      );
      await this.client.query(
        `insert into ${table} (${keys.map((k) => this.encode(table, k, null)[0]).join(',')}) values ${tuples.join(',')}`,
        params,
      );
    }
  }
  async update(table: string, where: string | Row, patch: Row): Promise<number> {
    const params: unknown[] = [];
    const sets = Object.keys(patch)
      .filter((k) => patch[k] !== undefined)
      .map((k) => {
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

/**
 * Contrôle au démarrage : la portée « entreprise » doit réellement être bornée. Une installation dont le rôle SQL contournerait
 * la sécurité au niveau des lignes, ou dont une table échapperait au cloisonnement, ne démarre pas.
 */
export async function checkIsolation(db: Db): Promise<void> {
  const open = await db.q<{ name: string }>(
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
  );
  if (open.length) throw new Error(`Tables sans cloisonnement entre entreprises : ${open.map((t) => t.name).join(', ')}`);
  let who: { name: string; bypass: boolean } | undefined;
  try {
    who = await db
      .as({ kind: 'entreprise', tenant: 'org_sonde' })
      .one(`select current_user as name, (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as bypass`);
  } catch (e: any) {
    throw new Error(
      `Le compte PostgreSQL ne peut pas prendre le rôle « app_entreprise » (${e.message}). Exécutez docs/exploitation/roles.sql avec un compte autorisé à créer des rôles.`,
    );
  }
  if (who!.bypass)
    throw new Error(
      `Le rôle SQL « ${who!.name} » contourne la sécurité au niveau des lignes : le cloisonnement entre entreprises ne serait pas garanti.`,
    );
}
/** Références qui sortiraient d'une entreprise. Toujours vide, puisque les clés étrangères portent l'entreprise ; le contrôle le vérifie sans le supposer. */
export async function crossedReferences(db: Db): Promise<{ table: string; column: string; rows: number }[]> {
  const links = await db.q<{ child: string; col: string; parent: string }>(
      `select k.conrelid::regclass::text as child, a.attname as col, k.confrelid::regclass::text as parent from pg_constraint k join lateral unnest(k.conkey) c(n) on true join pg_attribute a on a.attrelid = k.conrelid and a.attnum = c.n where k.contype = 'f' and array_length(k.conkey, 1) = 2 and a.attname <> 'tenant_id'`,
    ),
    out: { table: string; column: string; rows: number }[] = [];
  for (const l of links) {
    const n = (await db.one<{ n: number }>(
      `select count(*)::int as n from ${l.child} x join ${l.parent} y on y.id = x.${l.col} where y.tenant_id <> x.tenant_id`,
    ))!.n;
    if (n) out.push({ table: l.child, column: l.col, rows: n });
  }
  return out;
}
