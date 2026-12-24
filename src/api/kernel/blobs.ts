import { newId } from './crypto.ts';
import type { Db } from './db.ts';
import { notFound } from './errors.ts';

/** Stockage des fichiers. En base par défaut ; sur disque côté serveur ; un stockage objet s'ajoute avec la même interface. */
export interface BlobStore {
  /** `key` : clé d'origine, reprise par une restauration ; une autre est attribuée si elle est déjà prise. */
  put(db: Db, bytes: Uint8Array, key?: string): Promise<string>;
  get(db: Db, key: string): Promise<Uint8Array>;
  /** Efface tous les fichiers de l'entreprise de la portée courante. */
  clear(db: Db): Promise<void>;
}
export const BLOB_KEY = /^blob_[0-9a-z]{20}$/;
export const databaseBlobs: BlobStore = {
  async put(db, bytes, wanted) {
    if (wanted && BLOB_KEY.test(wanted) && (await db.one(`insert into blobs(key, bytes) values ($1, $2) on conflict do nothing returning key`, [wanted, bytes]))) return wanted;
    const key = newId('blob');
    await db.q(`insert into blobs(key, bytes) values ($1, $2)`, [key, bytes]);
    return key;
  },
  async get(db, key) {
    const row = await db.one<{ bytes: Uint8Array }>(`select bytes from blobs where key = $1`, [key]);
    if (!row) throw notFound('Fichier');
    return new Uint8Array(row.bytes);
  },
  async clear(db) { await db.q(`delete from blobs`); },
};
