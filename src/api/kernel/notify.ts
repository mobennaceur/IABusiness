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
  /** Demande à trancher : `settle`, avec la même clé, éteint l’avis chez tous ceux qui l’ont reçu. */ awaits?: string;
}
export async function notify(db: Db, userIds: (string | null | undefined)[], n: Notice, except?: string): Promise<void> {
  for (const userId of new Set(userIds)) {
    if (!userId || userId === except) continue;
    // Un avis nomme l'affaire et son client : il ne part qu'à qui peut l'ouvrir.
    if (n.affairId && !(await canSee(db, userId, n.affairId))) continue;
    await db.q(
      `insert into notifications (id, user_id, kind, title, body, link, affair_id, dedupe) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing`,
      [
        newId('ntf'),
        userId,
        n.kind,
        n.title,
        n.body ?? null,
        n.link ?? null,
        n.affairId ?? null,
        n.dedupe ?? (n.awaits ? `attente:${n.awaits}:${newId('avis')}` : null),
      ],
    );
  }
}
/** Lien d’une demande de validation : l’avis l’ouvre, et la même adresse sert à éteindre l’avis une fois la demande tranchée. */
export const demand = (approvalId: string): string => `/validations?demande=${approvalId}`;
/** Une demande tranchée n’attend plus personne : l’avis qui l’annonçait passe pour lu. `key` : la clé `awaits` de l’avis, sa clé de dédoublonnage ou le lien de la demande ; `only` : chez cette personne seulement. */
export const settle = (db: Db, key: string, only: string | null = null) =>
  db.q(
    `update notifications set read_at = now() where read_at is null and ($2::text is null or user_id = $2) and (link = $1 or dedupe = $1 or starts_with(dedupe, 'attente:' || $1 || ':'))`,
    [key, only],
  );
