/** Pilotage. Tous les indicateurs viennent des affaires visibles par la personne : un tableau ne montre jamais plus que ce que ses droits permettent. */
import { z } from 'zod';
import {
  AUDIT_AXES,
  CONSULTATION_TYPES,
  OPEN_STAGES,
  OUTCOMES,
  SERVICE_TYPES,
  STAGES,
  type AuditAxis,
  type ConsultationType,
  type ServiceType,
  type Stage,
} from '@shared/domain.ts';
import type { Permission } from '@shared/permissions.ts';
import { addDays, businessDaysBetween, dayOf, diffDays, formatDay, maxDay, minDay, today } from '@shared/dates.ts';
import { fullName, round } from '@shared/format.ts';
import { writeWorkbook, type Cell, type Style } from '@engine/xlsx.ts';
import { sumStakes } from '@shared/stake.ts';
import { firmTask, rightsOn } from '../kernel/access.ts';
import { meter } from '../kernel/tenancy.ts';
import { EXPORT_RIGHT } from '@shared/exports.ts';
import { forbidden, invalid } from '../kernel/errors.ts';
import { file, route, type Ctx, type Route } from '../kernel/route.ts';
import { listAffairs } from './affairs.ts';
import { firm } from './common.ts';
import { stageLabel } from './lifecycle.ts';

export const VIEWS = { personnel: 'Mes affaires', activite: 'Mon activité', division: 'Ma division', global: 'Portefeuille complet' } as const;
export type View = keyof typeof VIEWS;
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/),
  filters = z.object({
    vue: z.enum(Object.keys(VIEWS) as [View, ...View[]]).default('personnel'),
    du: day.optional(),
    au: day.optional(),
    division: z.string().optional(),
    activite: z.string().optional(),
    commercial: z.string().optional(),
    client: z.string().optional(),
    type: z.enum(Object.keys(SERVICE_TYPES) as [ServiceType, ...ServiceType[]]).optional(),
  });
const monday = (d: string) => {
  const n = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(d, -n);
};
interface Load {
  key: string;
  label: string;
  color: number | null;
  days: number[];
}
const ratio = (a: number, b: number) => (b ? a / b : null),
  mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : null);

export async function dashboard(c: Ctx<any, z.output<typeof filters>>): Promise<any> {
  const f = c.query,
    to = f.au ?? today(),
    from = f.du ?? addDays(to, -364);
  if (from > to) throw invalid('La date de début est postérieure à la date de fin.');
  if (!c.user.permissions.has(`pilotage.${f.vue}` as Permission)) throw forbidden('Cette vue ne vous est pas ouverte.');
  const p: unknown[] = [],
    $ = (v: unknown) => `$${p.push(v)}`,
    w: string[] = [];
  if (f.vue === 'personnel') {
    const me = $(c.user.id);
    w.push(
      `(a.owner_id = ${me} or exists (select 1 from affair_members m where m.affair_id = a.id and m.user_id = ${me}) or exists (select 1 from tasks t where t.affair_id = a.id and ${firmTask('t')} and t.assignee_id = ${me}))`,
    );
  }
  if (f.vue === 'activite') w.push(`exists (select 1 from tasks t where t.affair_id = a.id and t.activity_id = any(${$(c.user.leads)}::text[]))`);
  if (f.vue === 'division')
    w.push(
      `(a.division_id = any(${$(c.user.divisions)}::text[]) or exists (select 1 from tasks t join activities x on x.id = t.activity_id where t.affair_id = a.id and x.division_id = any(${$(c.user.divisions)}::text[])))`,
    );
  if (f.division) w.push(`a.division_id = ${$(f.division)}`);
  if (f.activite) w.push(`exists (select 1 from tasks t where t.affair_id = a.id and t.activity_id = ${$(f.activite)})`);
  if (f.commercial) w.push(`a.owner_id = ${$(f.commercial)}`);
  if (f.client) w.push(`a.client_id = ${$(f.client)}`);
  if (f.type) w.push(`a.service_type = ${$(f.type)}`);
  const all = await listAffairs(c, w.length ? w.join(' and ') : 'true', p),
    ids = all.map((a) => a.id),
    open = all.filter((a) => a.state === 'active' && !a.submittedAt && OPEN_STAGES.includes(a.stage)),
    waiting = all.filter((a) => a.state === 'active' && ['remise', 'resultat'].includes(a.stage) && a.submittedAt && !a.outcome),
    inRange = (d: string | null) => !!d && d >= from && d <= to;
  const decided = all.filter((a) => ['gagnee', 'perdue'].includes(a.outcome) && inRange(a.outcomeOn)),
    won = decided.filter((a) => a.outcome === 'gagnee'),
    sent = all.filter((a) => a.submittedAt && inRange(dayOf(a.submittedAt))),
    money = (list: any[]) => list.reduce((n, a) => n + (a.amount?.sell ?? 0), 0),
    seePrice = c.user.permissions.has('chiffrage.voir'),
    costs = c.user.permissions.has('chiffrage.couts.voir');

  /* Charge et contributions : limitées à l'activité dans la vue activité. */
  const scopeAct = f.vue === 'activite' ? c.user.leads : f.activite ? [f.activite] : null,
    onlyMe = f.vue === 'personnel' && !c.user.permissions.has('affaire.modifier') ? c.user.id : null;
  const rights = await rightsOn(c.db, c.user, ids),
    mineOnly = (id: string) => rights.get(id)!.reach === 'contribution';
  const tasks = ids.length
    ? (
        await c.db.q<any>(
          `select t.id, t.affair_id, t.code, t.title, t.status, t.start_on, t.due_on, t.effort_days, t.progress, t.assignee_id, t.activity_id, t.validated_at, t.completed_at, t.priority, t.blocked_reason, u.first_name, u.last_name, u.photo_key is not null as photo, x.name as activity, x.color, coalesce(x.division_id, a.division_id) as division_id, coalesce(z.name, y.name) as division from tasks t join affairs a on a.id = t.affair_id left join users u on u.id = t.assignee_id left join activities x on x.id = t.activity_id left join divisions z on z.id = x.division_id left join divisions y on y.id = a.division_id where t.affair_id = any($1::text[]) and t.kind <> 'jalon' and t.status <> 'annulee' and ($2::text[] is null or t.activity_id = any($2::text[])) and ($3::text is null or t.assignee_id = $3)`,
          [ids, scopeAct, onlyMe],
        )
      ).filter((t) => t.assigneeId === c.user.id || !mineOnly(t.affairId))
    : [];
  const openIds = new Set(open.map((a) => a.id)),
    dropped = all.filter((a) => a.outcome === 'abandonnee' && inRange(a.outcomeOn)),
    budgeted = open.filter((a) => a.estimatedBudget),
    live = tasks.filter((t) => openIds.has(t.affairId) && t.status !== 'validee'),
    late = live.filter((t) => t.dueOn && t.dueOn < today() && t.status !== 'a_valider'),
    start = monday(today()),
    weeks = Array.from({ length: 6 }, (_, i) => addDays(start, i * 7)),
    byDiv = new Map<string, Load>(),
    load = new Map<string, Load>();
  for (const t of live) {
    const rest = (t.effortDays ?? 0) * (1 - t.progress / 100);
    if (!rest || t.status === 'a_valider') continue;
    const dv = byDiv.get(t.divisionId ?? 'aucune') ?? {
        key: t.divisionId ?? 'aucune',
        label: t.division ?? 'Sans division',
        color: null,
        days: weeks.map(() => 0),
      },
      key = f.vue === 'activite' || onlyMe ? (t.assigneeId ?? 'aucun') : (t.activityId ?? 'autre'),
      row = load.get(key) ?? {
        key,
        label: f.vue === 'activite' || onlyMe ? (t.firstName ? fullName(t) : 'Sans responsable') : (t.activity ?? 'Pilotage d’affaire'),
        color: f.vue === 'activite' ? null : (t.color ?? null),
        days: weeks.map(() => 0),
      },
      a = maxDay(t.startOn ?? today(), today()),
      b = maxDay(t.dueOn ?? a, a),
      span = Math.max(1, businessDaysBetween(addDays(a, -1), b));
    weeks.forEach((m, i) => {
      const s = maxDay(a, m),
        e = minDay(b, addDays(m, 6));
      if (s <= e) {
        const part = (rest * Math.max(0, businessDaysBetween(addDays(s, -1), e))) / span;
        row.days[i]! += part;
        dv.days[i]! += part;
      }
    });
    load.set(key, row);
    byDiv.set(dv.key, dv);
  }
  const held = new Set(
      ids.length
        ? (
            await c.db.q<{ affairId: string }>(`select distinct affair_id from approvals where affair_id = any($1::text[]) and status = 'en_cours'`, [
              ids,
            ])
          ).map((x) => x.affairId)
        : [],
    ),
    affairOf = new Map(all.map((a) => [a.id as string, a]));
  const versions = ids.length
      ? await c.db.q<any>(
          `select v.deliverable_id, v.status, v.version, v.decided_at from deliverable_versions v join deliverables d on d.id = v.deliverable_id join tasks t on t.id = d.task_id where d.affair_id = any($1::text[]) and v.decided_at is not null and ($2::text[] is null or t.activity_id = any($2::text[])) and ($3::text is null or t.assignee_id = $3)`,
          [ids, scopeAct, onlyMe],
        )
      : [],
    judged = [
      ...Map.groupBy(
        versions.filter((v) => inRange(dayOf(v.decidedAt))),
        (v) => v.deliverableId as string,
      ).values(),
    ],
    first = judged.filter((l) => !l.some((v) => v.status === 'rejete')).length;
  const people = [
    ...Map.groupBy(
      tasks.filter((t) => t.assigneeId),
      (t) => t.assigneeId as string,
    ),
  ]
    .map(([id, l]) => {
      const done = l.filter((t) => t.status === 'validee'),
        onTime = done.filter((t) => t.dueOn && t.completedAt && dayOf(t.completedAt) <= t.dueOn);
      return {
        id,
        name: fullName(l[0]),
        open: l.filter((t) => t.status !== 'validee' && openIds.has(t.affairId)).length,
        late: late.filter((t) => t.assigneeId === id).length,
        done: done.length,
        onTime: ratio(onTime.length, done.length),
        restDays: round(
          live.filter((t) => t.assigneeId === id).reduce((n, t) => n + (t.effortDays ?? 0) * (1 - t.progress / 100), 0),
          1,
        ),
      };
    })
    .sort((a, b) => b.late - a.late || b.restDays - a.restDays);

  const audits = ids.length
      ? await c.db.q<any>(
          `select distinct on (affair_id) affair_id, score, axes, stats from quality_audits where affair_id = any($1::text[]) and status in ('termine', 'clos') and created_at::date between $2 and $3 order by affair_id, number desc`,
          [ids, from, to],
        )
      : [],
    approvals = ids.length
      ? await c.db.q<any>(
          `select a.affair_id, a.object_type, a.status, a.started_at, a.finished_at from approvals a where a.affair_id = any($1::text[]) and a.started_at::date between $2 and $3 and a.status <> 'annule'`,
          [ids, from, to],
        )
      : [],
    closed = approvals.filter((a) => a.finishedAt),
    reasons = ids.length
      ? await c.db.q<any>(
          `select a.id, a.reference, a.name, a.outcome, r.answers from retrospectives r join affairs a on a.id = r.affair_id where r.affair_id = any($1::text[]) and r.completed_at is not null and a.outcome_on between $2 and $3 order by a.outcome_on desc`,
          [ids, from, to],
        )
      : [];
  const costed = ids.filter((id) => rights.get(id)!.can('chiffrage.voir') && rights.get(id)!.can('chiffrage.couts.voir')),
    margins = costed.length
      ? await c.db.q<any>(
          `select distinct on (v.affair_id) v.affair_id, (v.totals->>'marginRate')::float8 as rate, (v.totals->>'sell')::float8 as sell, (v.totals->>'margin')::float8 as margin from estimate_versions v where v.affair_id = any($1::text[]) and v.status = 'approuve' order by v.affair_id, v.approved_at desc`,
          [costed],
        )
      : [],
    known = margins.filter((m) => m.rate !== null);
  const reuse = ids.length
    ? await c.db.one<any>(
        `select count(*) filter (where decision = 'retenue')::int as kept, count(*)::int as suggested, count(distinct affair_id) filter (where decision = 'retenue')::int as affairs from knowledge_uses where affair_id = any($1::text[]) and created_at::date between $2 and $3`,
        [ids, from, to],
      )
    : { kept: 0, suggested: 0, affairs: 0 };

  const months: { month: string; sent: number; won: number; lost: number; amountWon: number }[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7);) {
    const at = (d: string | null) => d?.slice(0, 7) === m;
    months.push({
      month: m,
      sent: all.filter((a) => a.submittedAt && at(dayOf(a.submittedAt))).length,
      won: won.filter((a) => at(a.outcomeOn)).length,
      lost: decided.filter((a) => a.outcome === 'perdue' && at(a.outcomeOn)).length,
      amountWon: won.filter((a) => at(a.outcomeOn)).reduce((n, a) => n + (a.awardedAmount ?? a.amount?.sell ?? 0), 0),
    });
    const [y, k] = m.split('-').map(Number) as [number, number];
    m = k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`;
    if (months.length > 60) break;
  }
  const group = (key: (a: any) => string, label: (a: any) => string) =>
    [...Map.groupBy(all, key)]
      .map(([id, l]) => {
        const d = l.filter((a) => decided.includes(a)),
          g = d.filter((a) => a.outcome === 'gagnee');
        return {
          id,
          label: label(l[0]),
          open: l.filter((a) => openIds.has(a.id)).length,
          amount: seePrice ? money(l.filter((a) => openIds.has(a.id))) : null,
          sent: l.filter((a) => sent.includes(a)).length,
          won: g.length,
          lost: d.length - g.length,
          rate: ratio(g.length, d.length),
        };
      })
      .filter((x) => x.open || x.sent || x.won || x.lost)
      .sort((a, b) => b.open - a.open || b.won - a.won);
  /** Expertises mobilisées par les affaires ouvertes. */
  const byActivity = [
    ...Map.groupBy(
      tasks.filter((t) => t.activityId && openIds.has(t.affairId)),
      (t) => t.activityId as string,
    ),
  ]
    .map(([id, l]) => {
      const rest = l.filter((t) => t.status !== 'validee');
      return {
        id,
        label: l[0].activity as string,
        color: l[0].color as number,
        affairs: new Set(l.map((t) => t.affairId)).size,
        tasks: rest.length,
        late: rest.filter((t) => late.includes(t)).length,
        days: round(
          rest.reduce((n, t) => n + (t.effortDays ?? 0) * (1 - t.progress / 100), 0),
          1,
        ),
      };
    })
    .sort((a, b) => b.affairs - a.affairs || b.days - a.days);
  const drift = ids.length
    ? (await c.db.one<any>(
        `select count(*)::int as n, sum(r.actual_days)::float8 as actual, sum(r.estimated_days)::float8 as estimated from retrospectives r join affairs a on a.id = r.affair_id where r.affair_id = any($1::text[]) and r.completed_at is not null and r.actual_days > 0 and r.estimated_days > 0 and a.outcome_on between $2 and $3`,
        [ids, from, to],
      ))!
    : { n: 0 };
  const table = (m: Map<string, Load>) =>
    [...m.values()]
      .map((r) => ({ ...r, days: r.days.map((d) => round(d, 1)) }))
      .sort((a, b) => b.days.reduce((x, y) => x + y, 0) - a.days.reduce((x, y) => x + y, 0));
  const lead = (l: any[]) => {
      const x = mean(l.filter((a) => a.receivedOn).map((a) => diffDays(a.receivedOn, dayOf(a.submittedAt))));
      return x === null ? null : round(x, 1);
    },
    gains = (l: any[]) => l.reduce((n, a) => n + (a.awardedAmount ?? a.amount?.sell ?? 0), 0),
    punctual = (l: any[]) => ratio(l.filter((a) => a.dueAt && a.submittedAt <= a.dueAt).length, l.filter((a) => a.dueAt).length);
  // La même durée, juste avant : chaque chiffre daté se lit avec son évolution.
  const span = diffDays(from, to) + 1,
    was = { from: addDays(from, -span), to: addDays(from, -1) },
    earlier = (d: string | null) => !!d && d >= was.from && d <= was.to,
    sentBefore = all.filter((a) => a.submittedAt && earlier(dayOf(a.submittedAt))),
    decidedBefore = all.filter((a) => ['gagnee', 'perdue'].includes(a.outcome) && earlier(a.outcomeOn)),
    wonBefore = decidedBefore.filter((a) => a.outcome === 'gagnee'),
    stake = sumStakes([...open, ...waiting]);
  return {
    view: f.vue,
    label: VIEWS[f.vue],
    from,
    to,
    seePrice,
    costs,
    kpis: {
      open: open.length,
      risk: open.filter((a) => a.health.level === 'risque').length,
      watch: open.filter((a) => a.health.level === 'vigilance').length,
      dueSoon: open.filter((a) => a.dueAt && dayOf(a.dueAt) >= today() && dayOf(a.dueAt) <= addDays(today(), 14)).length,
      pipeline: seePrice ? money(open) : null,
      unpriced: open.filter((a) => a.seePrice && !a.amount).length,
      budget: budgeted.length ? budgeted.reduce((n, a) => n + a.estimatedBudget, 0) : null,
      budgetKnown: budgeted.length,
      dropped: dropped.length,
      drift: drift.n ? drift.actual / drift.estimated - 1 : null,
      driftOn: drift.n,
      waiting: waiting.length,
      waitingAmount: seePrice ? money(waiting) : null,
      sent: sent.length,
      won: won.length,
      lost: decided.length - won.length,
      rate: ratio(won.length, decided.length),
      amountWon: seePrice ? gains(won) : null,
      stake: seePrice ? stake.value : null,
      stakeKnown: stake.known,
      leadDays: lead(sent),
      onTime: punctual(sent),
      tasksOpen: live.length,
      tasksLate: late.length,
      toValidate: live.filter((t) => t.status === 'a_valider').length,
      firstPass: ratio(first, judged.length),
      judged: judged.length,
      auditScore: audits.length ? round(mean(audits.map((a) => a.score))!, 0) : null,
      audits: audits.length,
      approvalDays: closed.length ? round(mean(closed.map((a) => businessDaysBetween(dayOf(a.startedAt), dayOf(a.finishedAt))))!, 1) : null,
      approvalsPending: approvals.length - closed.length,
      marginRate: known.length ? known.reduce((n, m) => n + m.margin, 0) / known.reduce((n, m) => n + m.sell, 0) : null,
      marginKnown: known.length,
      reuse: reuse!.kept,
      reuseAffairs: reuse!.affairs,
    },
    before: {
      from: was.from,
      to: was.to,
      sent: sentBefore.length,
      won: wonBefore.length,
      lost: decidedBefore.length - wonBefore.length,
      rate: ratio(wonBefore.length, decidedBefore.length),
      amountWon: seePrice ? gains(wonBefore) : null,
      leadDays: lead(sentBefore),
      onTime: punctual(sentBefore),
    },
    pipeline: OPEN_STAGES.map((s) => {
      const l = open.filter((a) => a.stage === s);
      return {
        stage: s,
        label: stageLabel(s),
        count: l.length,
        amount: seePrice ? money(l) : null,
        risk: l.filter((a) => a.health.level === 'risque').length,
      };
    }),
    months,
    byType: group(
      (a) => a.serviceType,
      (a) => SERVICE_TYPES[a.serviceType as ServiceType],
    ),
    byConsultation: group(
      (a) => a.consultationType,
      (a) => CONSULTATION_TYPES[a.consultationType as ConsultationType],
    ),
    byActivity,
    byClient: group(
      (a) => a.client.id,
      (a) => a.client.name,
    ),
    byOwner: group(
      (a) => a.ownerId,
      (a) => fullName(a.owner),
    ),
    byDivision: group(
      (a) => a.divisionId ?? 'aucune',
      (a) => a.division?.name ?? 'Sans division',
    ),
    load: {
      weeks,
      by: f.vue === 'activite' || onlyMe ? 'personne' : 'activité',
      rows: table(load),
      divisions: f.vue === 'global' || f.vue === 'division' ? table(byDiv) : [],
    },
    people,
    quality: (Object.keys(AUDIT_AXES) as AuditAxis[]).map((k) => ({
      key: k,
      label: AUDIT_AXES[k].label,
      score: audits.length ? round(mean(audits.map((a) => a.axes?.[k] ?? 0))!, 0) : null,
    })),
    lessons: reasons
      .map((r) => ({
        id: r.id,
        reference: r.reference,
        name: r.name,
        outcome: OUTCOMES[r.outcome as keyof typeof OUTCOMES],
        reason: r.answers.motif ?? '',
      }))
      .slice(0, 12),
    attention: open
      .filter((a) => a.health.alerts.length)
      .sort((a, b) => +(b.health.level === 'risque') - +(a.health.level === 'risque') || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'))
      .slice(0, 12)
      .map((a) => ({
        id: a.id,
        reference: a.reference,
        name: a.name,
        client: a.client.name,
        stage: a.stage,
        dueAt: a.dueAt,
        level: a.health.level,
        summary: a.health.summary,
        owner: fullName(a.owner),
        alerts: a.health.alerts.length,
      })),
    // Ce qu'il y a derrière chaque chiffre : l'écran ouvre la liste exacte des affaires ou des tâches comptées.
    sets: Object.fromEntries(
      Object.entries({
        open,
        risk: open.filter((a) => a.health.level === 'risque'),
        watch: open.filter((a) => a.health.level === 'vigilance'),
        dueSoon: open.filter((a) => a.dueAt && dayOf(a.dueAt) >= today() && dayOf(a.dueAt) <= addDays(today(), 14)),
        unpriced: open.filter((a) => a.seePrice && !a.amount),
        waiting,
        sent,
        won,
        lost: decided.filter((a) => a.outcome === 'perdue'),
        dropped,
        qualification: open.filter((a) => a.stage === 'qualification'),
        approval: open.filter((a) => held.has(a.id)),
        deposit: open.filter((a) => a.stage === 'remise' && !a.submittedAt),
      }).map(([k, l]) => [k, (l as any[]).map((a) => a.id)]),
    ),
    // Contributions encore attendues, la plus proche d'abord. Au-delà de 500, la liste s'arrête et l'écran le dit.
    taskList: [...live]
      .sort((x, y) => (x.dueOn ?? '9').localeCompare(y.dueOn ?? '9'))
      .slice(0, 500)
      .map((t) => ({
        id: t.id,
        affairId: t.affairId,
        affair: affairOf.get(t.affairId)!.name,
        client: affairOf.get(t.affairId)!.client.name,
        title: t.title,
        status: t.status,
        priority: t.priority,
        progress: t.progress,
        blockedReason: t.blockedReason,
        dueOn: t.dueOn,
        late: late.includes(t),
        activity: t.activity,
        assignee: t.assigneeId ? { id: t.assigneeId, firstName: t.firstName, lastName: t.lastName, photo: t.photo } : null,
      })),
    affairs: all.map((a) => ({
      id: a.id,
      reference: a.reference,
      name: a.name,
      client: a.client.name,
      ownerId: a.ownerId,
      owner: fullName(a.owner),
      divisionId: a.divisionId,
      division: a.division?.name ?? null,
      serviceType: a.serviceType,
      consultationType: a.consultationType,
      stage: a.stage,
      stepLabel: a.stepLabel,
      state: a.state,
      receivedOn: a.receivedOn,
      outcomeOn: a.outcomeOn,
      budget: a.estimatedBudget,
      awarded: a.awardedAmount,
      outcome: a.outcome,
      dueAt: a.dueAt,
      submittedAt: a.submittedAt,
      amount: a.amount?.sell ?? null,
      amountStatus: a.amount?.status ?? null,
      progress: a.health.progress,
      level: a.health.level,
    })),
  };
}
export const reportingRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/pilotage',
    tag: 'Pilotage',
    summary: 'Indicateurs du périmètre choisi',
    access: { profil: ['pilotage.personnel', 'pilotage.activite', 'pilotage.division', 'pilotage.global'] },
    query: filters,
    handler: dashboard,
  }),
  route({
    method: 'GET',
    path: '/pilotage/export',
    tag: 'Pilotage',
    summary: 'Exporter les indicateurs en Excel',
    access: { profil: ['pilotage.personnel', 'pilotage.activite', 'pilotage.division', 'pilotage.global'] },
    query: filters,
    async handler(c) {
      if (!c.user.permissions.has(EXPORT_RIGHT)) throw forbidden('Votre profil n’ouvre pas l’export des données.');
      const d = await dashboard(c),
        H: Style = { bold: true, color: 'FFFFFF', fill: '0D2A4A', wrap: true, valign: 'center' },
        T: Style = { border: 'bas' },
        E: Style = { ...T, format: '#,##0 "€"', align: 'right' },
        P: Style = { ...T, format: '0%', align: 'right' },
        k = d.kpis,
        head = (x: string[]) => x.map((v): Cell => ({ v, s: H }));
      const kpi: [string, number | null, Style][] = [
        ['Affaires ouvertes', k.open, T],
        ['Affaires à risque', k.risk, T],
        ['Affaires à surveiller', k.watch, T],
        ['Remises sous 14 jours', k.dueSoon, T],
        ['Montant en jeu, affaires ouvertes et offres en attente', k.stake, E],
        ['Dont chiffré sur les affaires ouvertes', k.pipeline, E],
        ['Offres remises sur la période', k.sent, T],
        ['Offres gagnées', k.won, T],
        ['Offres perdues', k.lost, T],
        ['Affaires abandonnées', k.dropped, T],
        ['Taux de réussite', k.rate, P],
        ['Budget annoncé des affaires ouvertes', k.budget, E],
        ['Montant gagné', k.amountWon, E],
        ['Délai moyen de réponse (jours)', k.leadDays, T],
        ['Remises dans les délais', k.onTime, P],
        ['Contributions en retard', k.tasksLate, T],
        ['Contributions validées sans reprise', k.firstPass, P],
        ['Score moyen d’audit', k.auditScore, T],
        ['Délai moyen de validation (jours ouvrés)', k.approvalDays, T],
        ['Écart entre charge de réponse prévue et passée', k.drift, P],
        ...(d.costs ? [['Marge moyenne des chiffrages approuvés', k.marginRate, P] as [string, number | null, Style]] : []),
      ];
      const sheet = (name: string, rows: (Cell | string | null)[][], widths: number[]) => ({ name, widths, rows, freeze: 3 });
      const bytes = await writeWorkbook(
        [
          sheet(
            'Indicateurs',
            [
              [{ v: `${d.label}, du ${formatDay(d.from)} au ${formatDay(d.to)}`, s: { bold: true, size: 14 } }],
              [],
              head(['Indicateur', 'Valeur']),
              ...kpi.map(([a, v, s]) => [
                { v: a, s: T },
                { v: v ?? 'Sans objet', s: v === null ? T : s },
              ]),
            ],
            [52, 20],
          ),
          sheet(
            'Affaires',
            [
              [{ v: 'Affaires du périmètre', s: { bold: true, size: 14 } }],
              [],
              head([
                'Référence',
                'Client',
                'Affaire',
                'Type',
                'Commercial',
                'Division',
                'Étape',
                'Remise',
                'Montant',
                'Avancement',
                'Santé',
                'Résultat',
              ]),
              ...d.affairs.map((a: any) =>
                [
                  a.reference,
                  a.client,
                  a.name,
                  SERVICE_TYPES[a.serviceType as ServiceType],
                  a.owner,
                  a.division,
                  STAGES[a.stage as Stage].label,
                  a.dueAt ? formatDay(dayOf(a.dueAt), 'num') : null,
                  { v: a.amount, s: E },
                  { v: a.progress / 100, s: P },
                  { risque: 'À risque', vigilance: 'À surveiller', maitrisee: 'Maîtrisée', terminee: 'Terminée' }[a.level as 'risque'],
                  a.outcome ? OUTCOMES[a.outcome as keyof typeof OUTCOMES] : null,
                ].map((v): Cell => (typeof v === 'object' && v !== null ? (v as Cell) : { v: v ?? null, s: T })),
              ),
            ],
            [14, 28, 42, 16, 22, 24, 16, 12, 14, 12, 14, 14],
          ),
          sheet(
            'Répartition',
            [
              [{ v: 'Répartition des affaires', s: { bold: true, size: 14 } }],
              [],
              head(['Axe', 'Valeur', 'Ouvertes', 'Montant chiffré', 'Remises', 'Gagnées', 'Perdues', 'Réussite']),
              ...(
                [
                  ['Type d’offre', d.byType],
                  ['Consultation', d.byConsultation],
                  ['Division', d.byDivision],
                  ['Commercial', d.byOwner],
                  ['Client', d.byClient],
                ] as [string, any[]][]
              ).flatMap(([axis, l]) =>
                l.map((x): Cell[] => [
                  { v: axis, s: T },
                  { v: x.label, s: T },
                  { v: x.open, s: T },
                  { v: x.amount, s: E },
                  { v: x.sent, s: T },
                  { v: x.won, s: T },
                  { v: x.lost, s: T },
                  { v: x.rate, s: P },
                ]),
              ),
            ],
            [16, 36, 11, 18, 11, 11, 11, 11],
          ),
          sheet(
            'Activités',
            [
              [{ v: 'Activités mobilisées par les affaires ouvertes', s: { bold: true, size: 14 } }],
              [],
              head(['Activité', 'Affaires', 'Contributions ouvertes', 'En retard', 'Jours restants']),
              ...d.byActivity.map((x: any): Cell[] => [
                { v: x.label, s: T },
                { v: x.affairs, s: T },
                { v: x.tasks, s: T },
                { v: x.late, s: T },
                { v: x.days, s: T },
              ]),
            ],
            [34, 12, 22, 12, 16],
          ),
          sheet(
            'Résultats',
            [
              [{ v: 'Résultats par mois', s: { bold: true, size: 14 } }],
              [],
              head(['Mois', 'Remises', 'Gagnées', 'Perdues', 'Montant gagné']),
              ...d.months.map((m: any) => [
                { v: m.month, s: T },
                { v: m.sent, s: T },
                { v: m.won, s: T },
                { v: m.lost, s: T },
                { v: d.seePrice ? m.amountWon : null, s: E },
              ]),
            ],
            [14, 12, 12, 12, 18],
          ),
        ],
        { title: `Pilotage ${d.label}`, author: (await firm(c.db)).name },
      );
      await meter(c.db, 'exports');
      return file(bytes, `Pilotage ${d.label} ${d.to}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    },
  }),
];
