import { newId } from './crypto.ts';
import type { Db } from './db.ts';
import { notFound } from './errors.ts';
import { meter, withinQuota, type Tenant } from './tenancy.ts';

/** Stockage des fichiers. En base par défaut ; sur disque côté serveur ; un stockage objet s'ajoute avec la même interface. */
export interface BlobStore {
  /** `key` : clé d'origine, reprise par une restauration ; une autre est attribuée si elle est déjà prise. */
  put(db: Db, bytes: Uint8Array, key?: string): Promise<string>;
  get(db: Db, key: string): Promise<Uint8Array>;
  /** Efface des fichiers devenus inutiles ; une clé absente est ignorée. */
  remove(db: Db, keys: string[]): Promise<void>;
  /** Efface tous les fichiers de l'entreprise de la portée courante. */
  clear(db: Db): Promise<void>;
  /** Clés rangées pour l'entreprise ; `before` : seulement celles déposées avant cet instant. */
  list(db: Db, before?: Date): Promise<string[]>;
}
export const BLOB_KEY = /^blob_[0-9a-z]{20}$/;
export const databaseBlobs: BlobStore = {
  async put(db, bytes, wanted) {
    if (
      wanted &&
      BLOB_KEY.test(wanted) &&
      (await db.one(`insert into blobs(key, bytes) values ($1, $2) on conflict do nothing returning key`, [wanted, bytes]))
    )
      return wanted;
    const key = newId('blob');
    await db.q(`insert into blobs(key, bytes) values ($1, $2)`, [key, bytes]);
    return key;
  },
  async get(db, key) {
    const row = await db.one<{ bytes: Uint8Array }>(`select bytes from blobs where key = $1`, [key]);
    if (!row) throw notFound('Fichier');
    return new Uint8Array(row.bytes);
  },
  async remove(db, keys) {
    if (keys.length) await db.q(`delete from blobs where key = any($1::text[])`, [keys]);
  },
  async clear(db) {
    await db.q(`delete from blobs`);
  },
  async list(db, before) {
    return (
      await db.q<{ key: string }>(`select key from blobs where $1::timestamptz is null or created_at < $1`, [before?.toISOString() ?? null])
    ).map((x) => x.key);
  },
};
/** Place occupée par les documents, les livrables, les offres et les pièces reçues. */
export const storedBytes = async (db: Db): Promise<number> =>
  (await db.one<{ n: number }>(
    `select (coalesce((select sum(size) from document_versions), 0) + coalesce((select sum(pdf_size) from offer_versions), 0) + coalesce((select sum(size) from offer_files), 0) + coalesce((select sum((f->>'size')::float8) from intake, jsonb_array_elements(files) f), 0))::float8 as n`,
  ))!.n;
/** Range un fichier déposé : la place restante est vérifiée avant l'écriture, et le dépôt est compté. */
export async function keepFile(host: { blobs: BlobStore; tenant: Tenant }, db: Db, bytes: Uint8Array): Promise<string> {
  withinQuota(host.tenant, 'stockageGo', ((await storedBytes(db)) + bytes.length) / 1e9);
  await meter(db, 'octets', bytes.length);
  return host.blobs.put(db, bytes);
}
/** Toutes les clés de fichiers citées par les données de l'entreprise courante. Une nouvelle table qui range un fichier s'ajoute ici : la sauvegarde et le ménage en dépendent. */
export const FILE_KEYS = `select blob_key as key from document_versions union select photo_key from users where photo_key is not null union select pdf_key from offer_versions where pdf_key is not null union select blob_key from offer_files union select blob_key from imports union select a->>'key' from imports, jsonb_array_elements(attachments) a union select f->>'key' from intake, jsonb_array_elements(files) f`;
/** Les mêmes, avec les morceaux d'une sauvegarde ou d'une restauration en cours. */
const HELD = `${FILE_KEYS} union select p #>> '{}' from transfers, jsonb_array_elements(parts) p`;
/** Efface les fichiers que plus rien ne cite. `before` protège ceux qu'une opération vient de déposer sans les avoir encore rattachés. */
export async function dropOrphans(blobs: BlobStore, db: Db, before?: Date): Promise<number> {
  const held = new Set((await db.q<{ key: string }>(HELD)).map((x) => x.key)),
    lost = (await blobs.list(db, before)).filter((k) => !held.has(k));
  for (let i = 0; i < lost.length; i += 500) await blobs.remove(db, lost.slice(i, i + 500));
  return lost.length;
}
