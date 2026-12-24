import { canSee } from './access.ts';
import { newId } from './crypto.ts';
import type { Db } from './db.ts';

export interface Notice {
  kind: string;
  title: string;
  body?: string;
  link?: string;
  affairId?: string | null;
  /** Une seule notification par clé et par destinataire. */ dedupe?: string;
}
export async function notify(db: Db, userIds: (string | null | undefined)[], n: Notice, except?: string): Promise<void> {
  for (const userId of new Set(userIds)) {
    if (!userId || userId === except) continue;
    // Un avis nomme l'affaire et son client : il ne part qu'à qui peut l'ouvrir.
    if (n.affairId && !(await canSee(db, userId, n.affairId))) continue;
    await db.q(
      `insert into notifications (id, user_id, kind, title, body, link, affair_id, dedupe) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing`,
      [newId('ntf'), userId, n.kind, n.title, n.body ?? null, n.link ?? null, n.affairId ?? null, n.dedupe ?? null],
    );
  }
}
