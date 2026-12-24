/** Alertes périodiques : une notification par sujet et par jour, adressée à celui qui peut agir. */
import { formatDay, today, dayOf } from '@shared/dates.ts';
import { OPEN_STAGES } from '@shared/domain.ts';
import type { AffairRow } from './kernel/access.ts';
import type { Db } from './kernel/db.ts';
import { notify } from './kernel/notify.ts';
import { healthOf, loadPlan, pendingApprovals, peopleNames, thresholds } from './modules/common.ts';

export async function sendAlerts(db: Db): Promise<number> {
  const affairs = await db.q<AffairRow & { directorId: string | null; clientName: string }>(
      `select a.*, d.director_id, c.name as client_name from affairs a join clients c on c.id = a.client_id left join divisions d on d.id = a.division_id where a.state = 'active' and a.submitted_at is null and a.stage = any($1::text[])`,
      [OPEN_STAGES],
    ),
    ids = affairs.map((a) => a.id);
  if (!ids.length) return 0;
  const [plans, pending, names, t] = [await loadPlan(db, ids), await pendingApprovals(db, ids), await peopleNames(db), await thresholds(db)],
    now = today();
  let sent = 0;
  for (const a of affairs) {
    const plan = plans.get(a.id)!,
      h = healthOf(a, plan, t, pending.get(a.id) ?? [], names),
      link = (tab: string) => `/affaires/${a.id}/${tab}`;
    for (const x of h.alerts) {
      const task = x.objectId ? plan.tasks.find((y) => y.id === x.objectId) : null,
        to = [
          a.ownerId,
          task?.review === 'a_revoir' ? null : task?.assigneeId,
          ...(x.level === 'risque' && ['echeance', 'delai'].includes(x.kind) ? [a.directorId] : []),
        ];
      if (x.kind === 'validation')
        to.push(
          ...((
            await db.one<any>(
              `select array_agg(distinct p) as ids from approval_steps s, unnest(s.approver_ids) p where s.approval_id = $1 and s.status = 'a_decider'`,
              [x.objectId],
            )
          )?.ids ?? []),
        );
      await notify(db, to, {
        kind: 'alerte',
        title: x.title,
        body: `${a.reference}, ${a.clientName}. ${x.detail}`,
        link: x.kind === 'validation' ? `/validations?demande=${x.objectId}` : `${link(x.tab)}${task ? `?tache=${task.id}` : ''}`,
        affairId: a.id,
        dedupe: `alerte-${a.id}-${x.kind}-${x.objectId ?? ''}-${now}`,
      });
      sent++;
    }
    // Rappel la veille de l'échéance d'une contribution.
    for (const y of plan.tasks)
      if (
        y.dueOn &&
        y.kind !== 'jalon' &&
        y.review !== 'a_revoir' &&
        ['a_faire', 'en_cours'].includes(y.status) &&
        y.dueOn >= now &&
        y.dueOn <= dayOf(new Date(Date.now() + 86_400_000).toISOString())
      )
        await notify(db, [y.assigneeId], {
          kind: 'echeance',
          title: `Contribution attendue ${y.dueOn === now ? 'aujourd’hui' : `demain, ${formatDay(y.dueOn)}`}`,
          body: `${y.title} (${a.clientName})`,
          link: `${link('taches')}?tache=${y.id}`,
          affairId: a.id,
          dedupe: `echeance-${y.id}-${y.dueOn}`,
        });
  }
  return sent;
}
