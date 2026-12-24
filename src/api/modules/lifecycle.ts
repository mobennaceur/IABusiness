/** Repères du cycle de vie partagés par les modules : retours en arrière, jalons du plan, tâche qui suit son document. */
import { STAGES, type ApprovalObject, type Stage } from '@shared/domain.ts';
import { PHASE_ORDER } from '@shared/workflow.ts';
import type { AffairRow } from '../kernel/access.ts';
import type { Db } from '../kernel/db.ts';

/** Date du dernier retour à une étape antérieure à celle-ci. Un audit ou un prix plus ancien ne dit rien du dossier repris. */
export async function lastReturn(db: Db, a: Pick<AffairRow, 'id'>, before: Stage): Promise<string | null> {
  const at = (s: string | null) => PHASE_ORDER.indexOf(s as Stage),
    rows = await db.q<any>(`select from_stage, to_stage, at from stage_history where affair_id = $1 order by at desc`, [a.id]);
  return rows.find((r) => r.fromStage && at(r.toStage) >= 0 && at(r.toStage) < at(r.fromStage) && at(r.toStage) < at(before))?.at ?? null;
}
export const since = (when: string | null, mark: string | null) => !!when && (!mark || new Date(when) > new Date(mark));
/** Contributions validées après la clôture du dernier audit : l'audit ne les a pas lues. */
export const unaudited = (db: Db, affairId: string, closedAt: string | null) =>
  db.q<any>(
    `select code, title from tasks where affair_id = $1 and kind = 'tache' and status = 'validee' and validated_at > $2::timestamptz and coalesce(family, '') not in ('Chiffrage', 'Proposition', 'Correction d’audit') order by code`,
    [affairId, closedAt],
  );
export const stageLabel = (s: string): string => STAGES[s as Stage]?.label ?? s;
/** Un jalon du plan est validé quand l'événement correspondant a eu lieu. */
export async function completeGate(db: Db, affairId: string, gate: string, userId: string | null): Promise<void> {
  await db.q(
    `update tasks set status = 'validee', progress = 100, completed_at = now(), validated_at = now(), validated_by = $3, updated_at = now() where affair_id = $1 and gate = $2 and status not in ('validee', 'annulee')`,
    [affairId, gate, userId],
  );
}
export async function reopenGate(db: Db, affairId: string, gates: string[]): Promise<void> {
  await db.q(
    `update tasks set status = 'a_faire', progress = 0, completed_at = null, validated_at = null, validated_by = null, updated_at = now() where affair_id = $1 and gate = any($2::text[]) and status = 'validee'`,
    [affairId, gates],
  );
}
/**
 * Chiffrer et composer n'ont pas de livrable à déposer dans la tâche : elle suit le document qu'elle produit. Soumis, il n'attend plus rien de son auteur,
 * et son retard n'est plus celui de la contribution ; refusé, retiré ou rouvert, il lui revient. L'approbation, elle, valide la tâche.
 */
export async function followDocument(db: Db, affairId: string, type: ApprovalObject, to: 'a_valider' | 'en_cours'): Promise<void> {
  const family = ({ chiffrage: 'Chiffrage', proposition: 'Proposition' } as Partial<Record<ApprovalObject, string>>)[type],
    from = to === 'a_valider' ? ['a_faire', 'en_cours', 'bloquee'] : ['a_valider', 'validee'];
  if (family)
    await db.q(
      `update tasks set status = $3, progress = case when $3 = 'a_valider' then greatest(progress, 90) else least(progress, 90) end, blocked_reason = null, completed_at = null, validated_at = null, validated_by = null, updated_at = now() where affair_id = $1 and family = $2 and kind = 'tache' and status = any($4::text[])`,
      [affairId, family, to, from],
    );
}
