import { newId } from './crypto.ts';
import type { Db } from './db.ts';
import { notFound } from './errors.ts';

/** Stockage des fichiers. En base par défaut ; sur disque côté serveur ; un stockage objet s'ajoute avec la même interface. */
export interface BlobStore {
  put(db: Db, bytes: Uint8Array): Promise<string>;
  get(db: Db, key: string): Promise<Uint8Array>;
}
export const databaseBlobs: BlobStore = {
  async put(db, bytes) {
    const key = newId('blob');
    await db.q(`insert into blobs(key, bytes) values ($1, $2)`, [key, bytes]);
    return key;
  },
  async get(db, key) {
    const row = await db.one<{ bytes: Uint8Array }>(`select bytes from blobs where key = $1`, [key]);
    if (!row) throw notFound('Fichier');
    return new Uint8Array(row.bytes);
  },
};
