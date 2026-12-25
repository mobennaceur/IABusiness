/** Tableaux de bord par niveau : direction générale, responsables d'activité, chefs de projet et contributeurs. Chaque chiffre porte la liste de ce qu'il compte. */
import { z } from 'zod';
import { OUTCOMES, SERVICE_TYPES, type ServiceType } from '@shared/domain.ts';
import { addDays, dayOf, diffDays, today } from '@shared/dates.ts';
import { listFr, round } from '@shared/format.ts';
import { stakeOf } from '@shared/stake.ts';
import { visibleSql } from '../kernel/access.ts';
import { invalid } from '../kernel/errors.ts';
import { route, type Ctx, type Route } from '../kernel/route.ts';
import { PERSON } from './common.ts';
import { DELIV } from './tasks.ts';
import { lastForecasts, skillsOf, holdersOf, workloads } from './insights.ts';

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/),
  tag = 'Pilotage',
  text = z.string().max(60).optional();
const query = z.object({
  du: day.optional(),
  au: day.optional(),
  division: text,
  activite: text,
  commercial: text,
  client: text,
  type: z.enum(Object.keys(SERVICE_TYPES) as [ServiceType, ...ServiceType[]]).optional(),
});
type Q = z.output<typeof query>;
const base = (c: Ctx<any, any>, vue: string, q: Q) =>
  c.call(
    'GET',
    '/pilotage',
    undefined,
    Object.fromEntries(
      Object.entries({
        vue,
        du: q.du,
        au: q.au,
        division: q.division,
        activite: q.activite,
        commercial: q.commercial,
        client: q.client,
        type: q.type,
      }).filter(([, v]) => v),
    ) as Record<string, string>,
  );
const change = (now: number, before: number): number | null => (before ? round((now - before) / before, 3) : null);

/* ---------- Direction générale, et la même vue réduite aux affaires d'un commercial ---------- */
async function direction(c: Ctx<any, Q>, own = false) {
  const d = await (own
      ? base(c, 'personnel', { ...c.query, division: undefined, commercial: c.user.id })
      : base(c, c.user.permissions.has('pilotage.global') ? 'global' : 'division', c.query)),
    by = new Map<string, any>(d.affairs.map((a: any) => [a.id, a])),
    live = [...d.sets.open, ...d.sets.waiting].map((id: string) => by.get(id)).filter((a: any) => a.state === 'active'),
    chances = c.host.tenant.features.has('predictif')
      ? await lastForecasts(
          c.db,
          live.map((a: any) => a.id),
        )
      : new Map();
  // Une affaire sans montant connu reste dans les comptes, jamais dans les sommes.
  const rows = live
    .map((a: any) => {
      const f = chances.get(a.id),
        stake = d.seePrice
          ? stakeOf({ amount: a.amount === null ? null : { sell: a.amount, status: a.amountStatus }, estimatedBudget: a.budget })
          : null,
        worth = stake?.value ?? null;
      return {
        id: a.id,
        reference: a.reference,
        name: a.name,
        client: a.client,
        owner: a.owner,
        stepLabel: a.stepLabel,
        stage: a.stage,
        consultationType: a.consultationType,
        dueAt: a.dueAt,
        submittedAt: a.submittedAt,
        level: a.level,
        progress: a.progress,
        worth,
        basis: stake?.basis ?? null,
        probability: f?.probability ?? null,
        low: f?.low ?? null,
        high: f?.high ?? null,
        weighted: f && worth !== null ? Math.round(worth * f.probability) : null,
      };
    })
    .sort((a, b) => (b.weighted ?? -1) - (a.weighted ?? -1));
  const known = rows.filter((r) => r.worth !== null),
    both = known.filter((r) => r.weighted !== null),
    total = (l: typeof rows, k: 'worth' | 'weighted') => l.reduce((n, r) => n + (r[k] ?? 0), 0),
    months = [
      ...Map.groupBy(
        known.filter((r) => r.dueAt),
        (r) => r.dueAt.slice(0, 7) as string,
      ),
    ]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, l]) => ({ month, worth: total(l, 'worth'), weighted: total(l, 'weighted'), count: l.length }));
  const span = diffDays(d.from, d.to) + 1,
    was = { from: addDays(d.from, -span), to: addDays(d.from, -1) },
    all: any[] = d.affairs,
    within = (x: string | null, r: { from: string; to: string }) => !!x && x >= r.from && x <= r.to,
    count = (r: { from: string; to: string }) => {
      const sent = all.filter((a) => a.submittedAt && within(dayOf(a.submittedAt), r)),
        won = all.filter((a) => a.outcome === 'gagnee' && within(a.outcomeOn, r)),
        lost = all.filter((a) => a.outcome === 'perdue' && within(a.outcomeOn, r)),
        received = all.filter((a) => within(a.receivedOn, r));
      return {
        received: received.length,
        sent: sent.length,
        won: won.length,
        lost: lost.length,
        rate: won.length + lost.length ? won.length / (won.length + lost.length) : null,
        amountWon: d.seePrice ? won.reduce((n, a) => n + (a.awarded ?? a.amount ?? 0), 0) : null,
      };
    };
  const now = count({ from: d.from, to: d.to }),
    before = count(was);
  // Réponses en cours et offres en attente de décision, jour par jour : ce que l'équipe porte, ce que les clients doivent trancher. Une affaire suspendue n'occupe personne.
  const spans = all
      .filter((a) => a.state === 'active' || a.outcomeOn)
      .map((a) => ({
        in: (a.receivedOn as string | null) ?? was.from,
        sent: a.submittedAt ? dayOf(a.submittedAt) : null,
        out: (a.outcomeOn as string | null) ?? (a.stage === 'cloture' ? a.receivedOn : null),
      })),
    held = (x: string) => {
      let open = 0,
        wait = 0;
      for (const s of spans)
        if (s.in <= x && !(s.out && s.out <= x)) {
          if (s.sent && s.sent <= x) wait++;
          else open++;
        }
      return { day: x, open, waiting: wait };
    };
  const stock: { day: string; open: number; waiting: number }[] = [];
  for (let x = d.from as string; x <= d.to; x = addDays(x, 1)) stock.push(held(x));
  const past = Array.from({ length: Math.min(span, 366) }, (_, i) => held(addDays(was.from, i))),
    avg = (k: 'open' | 'waiting') => round(past.reduce((n, x) => n + x[k], 0) / Math.max(1, past.length), 1);
  const waiting = c.user.permissions.has('affaire.creer')
    ? await c.db.q<any>(
        `select id, title, client_name, due_at, received_at, source from intake where status = 'a_traiter' order by due_at nulls last limit 50`,
      )
    : [];
  const status = [
    ['qualification', 'En qualification', d.sets.qualification],
    ['reponse', 'Réponse en cours', d.sets.open.filter((id: string) => !d.sets.qualification.includes(id))],
    ['attente', 'En attente de décision', d.sets.waiting],
    ['gagnee', OUTCOMES.gagnee, d.sets.won],
    ['perdue', OUTCOMES.perdue, d.sets.lost],
    ['abandonnee', 'Abandonnées', d.sets.dropped],
  ].map(([key, label, ids]) => ({ key, label, ids, count: (ids as string[]).length }));
  return {
    ...d,
    status,
    predicted: c.host.tenant.features.has('predictif'),
    identified: { intake: waiting, count: waiting.length + d.sets.qualification.length },
    trend: {
      now,
      before,
      from: was.from,
      to: was.to,
      change: {
        received: change(now.received, before.received),
        sent: change(now.sent, before.sent),
        won: change(now.won, before.won),
        amountWon: now.amountWon !== null && before.amountWon !== null ? change(now.amountWon, before.amountWon) : null,
        rate: now.rate !== null && before.rate !== null ? round(now.rate - before.rate, 3) : null,
      },
    },
    stock,
    stockBefore: { open: avg('open'), waiting: avg('waiting') },
    forecast: {
      rows,
      worth: d.seePrice ? total(rows, 'worth') : null,
      weighted: d.seePrice ? total(rows, 'weighted') : null,
      priced: known.length,
      weightedOn: both.length,
      expected: round(
        rows.reduce((n, r) => n + (r.probability ?? 0), 0),
        1,
      ),
      estimated: rows.filter((r) => r.probability !== null).length,
      months,
    },
  };
}

/* ---------- Responsables d'activité ---------- */
async function team(c: Ctx<any, Q>) {
  const wide = c.user.permissions.has('pilotage.global')
      ? 'true'
      : c.user.permissions.has('pilotage.division')
        ? 'a.division_id = any($1::text[]) or a.id = any($2::text[])'
        : 'a.id = any($2::text[]) and $1::text[] is not null',
    open = await c.db.q<{ id: string; name: string; color: number; key: string }>(
      `select a.id, a.name, a.color, a.key from activities a where a.active and (${wide}) order by a.position, a.name`,
      wide === 'true' ? [] : [c.user.divisions, c.user.leads],
    );
  if (c.query.activite && !open.some((a) => a.id === c.query.activite)) throw invalid('Cette activité ne relève pas de votre périmètre.');
  const scope = c.query.activite
      ? open.filter((a) => a.id === c.query.activite)
      : c.user.leads.length
        ? open.filter((a) => c.user.leads.includes(a.id))
        : open,
    ids = scope.map((a) => a.id),
    p: unknown[] = [ids],
    visible = visibleSql(c.user, p),
    extra = [
      c.query.type && `a.service_type = $${p.push(c.query.type)}`,
      c.query.client && `a.client_id = $${p.push(c.query.client)}`,
      c.query.commercial && `a.owner_id = $${p.push(c.query.commercial)}`,
    ]
      .filter(Boolean)
      .map((x) => ` and ${x}`)
      .join('');
  const tasks = await c.db.q<any>(
    `select t.id, t.code, t.title, t.status, t.priority, t.start_on, t.due_on, t.effort_days, t.progress, t.blocked_reason, t.review, t.activity_id, t.affair_id, ac.name as activity, ac.color, ${PERSON('u', 'assignee')}, a.reference, a.name as affair, a.due_at, a.stage, cl.name as client, (t.due_on < current_date and t.status not in ('validee', 'a_valider')) as late, ${DELIV}
    from tasks t join affairs a on a.id = t.affair_id join clients cl on cl.id = a.client_id join activities ac on ac.id = t.activity_id left join users u on u.id = t.assignee_id where t.activity_id = any($1::text[]) and t.status <> 'annulee' and t.kind <> 'jalon' and a.state = 'active' and a.closed_at is null and a.stage not in ('remise', 'resultat', 'rex', 'cloture') and ${visible}${extra} order by t.due_on nulls last`,
    p,
  );
  const affairs = [...Map.groupBy(tasks, (t) => t.affairId as string)]
    .map(([id, l]) => ({
      id,
      reference: l[0].reference,
      name: l[0].affair,
      client: l[0].client,
      dueAt: l[0].dueAt,
      stage: l[0].stage,
      tasks: l.length,
      done: l.filter((t) => t.status === 'validee').length,
      late: l.filter((t) => t.late).length,
      blocked: l.filter((t) => t.status === 'bloquee').length,
      toValidate: l.filter((t) => t.status === 'a_valider').length,
      days: round(
        l.reduce((n, t) => n + (t.status === 'validee' ? 0 : (t.effortDays ?? 0) * (1 - t.progress / 100)), 0),
        1,
      ),
      progress: Math.round(l.reduce((n, t) => n + (t.status === 'validee' ? 100 : t.progress), 0) / l.length),
      next: l.find((t) => !['validee', 'a_valider'].includes(t.status) && t.dueOn >= today())?.dueOn ?? null,
    }))
    .sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  const staff = await c.db.q<any>(
      `select u.id, u.first_name, u.last_name, u.job_title, u.photo_key is not null as photo, u.presence, u.away_until, coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'level', us.level) order by us.level desc, s.name) from user_skills us join skills s on s.id = us.skill_id and s.active where us.user_id = u.id), '[]') as skills from users u where u.active and (u.activity_id = any($1::text[]) or u.id = any($2::text[]))`,
      [ids, [...new Set(tasks.filter((t) => t.assignee && t.status !== 'validee').map((t) => t.assignee.id))]],
    ),
    load = await workloads(
      c.db,
      3,
      staff.map((u) => u.id),
    );
  const people = staff
    .map((u) => {
      const l = tasks.filter((t) => t.assignee?.id === u.id && t.status !== 'validee'),
        w = load.get(u.id)!;
      return {
        ...u,
        open: l.length,
        late: l.filter((t) => t.late).length,
        blocked: l.filter((t) => t.status === 'bloquee').length,
        days: w.days,
        rate: w.rate,
        elsewhere: w.open - l.length,
        tasks: l.map((t) => t.id),
      };
    })
    .sort((a, b) => b.rate - a.rate || a.lastName.localeCompare(b.lastName, 'fr'));
  const holders = await holdersOf(c.db),
    asked = new Map<string, { name: string; affairs: string[]; required: boolean }>();
  for (const a of affairs)
    for (const s of await skillsOf(c.db, { id: a.id }, holders)) {
      const k = asked.get(s.name) ?? { name: s.name, affairs: [], required: false };
      k.affairs.push(a.client);
      k.required ||= s.required;
      asked.set(s.name, k);
    }
  const mine = new Map(
    staff.flatMap((u) =>
      (u.skills as { name: string; level: number }[])
        .filter((s) => s.level >= 2)
        .map((s) => [`${s.name.toLowerCase()}|${u.id}`, { id: u.id, name: `${u.firstName} ${u.lastName}`, level: s.level }] as const),
    ),
  );
  const skills = [...asked.values()]
    .map((s) => ({
      ...s,
      holders: [...mine].filter(([k]) => k.startsWith(`${s.name.toLowerCase()}|`)).map(([, v]) => v),
      others: holders.filter((h) => h.skills.some((x) => x.toLowerCase() === s.name.toLowerCase())).length,
    }))
    .sort((a, b) => b.affairs.length - a.affairs.length || a.name.localeCompare(b.name, 'fr'))
    .slice(0, 40);
  const offers = c.host.tenant.features.has('offres')
    ? await c.db.q<any>(
        `select o.id, o.reference, o.status, a.name as activity, a.color, v.name, v.number, v.published_at, (select w.status from offer_versions w where w.offer_id = o.id and w.status in ('brouillon', 'soumise', 'refusee') limit 1) as open, (select count(*)::int from offer_matches m join affairs f on f.id = m.affair_id where m.offer_id = o.id and f.state = 'active' and f.closed_at is null) as suggested, (select count(*)::int from offer_matches m where m.offer_id = o.id and m.decision = 'retenue') as kept from offers o join activities a on a.id = o.activity_id join lateral (select name, number, published_at from offer_versions v where v.offer_id = o.id order by (v.status = 'publiee') desc, v.number desc limit 1) v on true where o.activity_id = any($1::text[]) and o.status <> 'archivee' order by suggested desc, v.name`,
        [ids],
      )
    : [];
  const count = (f: (t: any) => boolean) => tasks.filter(f).length;
  return {
    activities: open,
    scope: scope.map((a) => a.id),
    counts: {
      affairs: affairs.length,
      open: count((t) => t.status !== 'validee'),
      done: count((t) => t.status === 'validee'),
      late: count((t) => t.late),
      blocked: count((t) => t.status === 'bloquee'),
      toValidate: count((t) => t.status === 'a_valider'),
      unassigned: count((t) => !t.assignee && t.status !== 'validee'),
      toReview: count((t) => t.review === 'a_revoir'),
      days: round(
        affairs.reduce((n, a) => n + a.days, 0),
        1,
      ),
      overloaded: people.filter((x) => x.rate > 1).length,
      offers: offers.filter((o) => o.publishedAt).length,
    },
    affairs,
    people,
    skills,
    offers,
    tasks,
  };
}

/* ---------- Chefs de projet et contributeurs ---------- */
async function work(c: Ctx<any, any>) {
  const me = c.user.id,
    p: unknown[] = [me],
    visible = visibleSql(c.user, p),
    rows = await c.db.q<any>(
      `select t.id, t.code, t.title, t.kind, t.status, t.priority, t.start_on, t.due_on, t.effort_days, t.progress, t.blocked_reason, t.affair_id, t.review, t.phase, (t.assignee_id = $1) as assigned, a.reference, a.name as affair, a.due_at, a.owner_id = $1 as owned, cl.name as client, case when ac.id is null then null else jsonb_build_object('id', ac.id, 'name', ac.name, 'color', ac.color) end as activity, (t.due_on < current_date and t.status not in ('validee', 'a_valider')) as late, ${DELIV},
    coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'title', x.title, 'dueOn', x.due_on, 'status', x.status, 'who', w.first_name || ' ' || w.last_name) order by x.due_on) from task_dependencies d join tasks x on x.id = d.depends_on_id left join users w on w.id = x.assignee_id where d.task_id = t.id and x.status not in ('validee', 'annulee')), '[]') as waiting_for,
    coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'title', x.title, 'who', w.first_name || ' ' || w.last_name) order by x.due_on) from task_dependencies d join tasks x on x.id = d.task_id left join users w on w.id = x.assignee_id where d.depends_on_id = t.id and x.status not in ('validee', 'annulee')), '[]') as awaited_by
    from tasks t join affairs a on a.id = t.affair_id join clients cl on cl.id = a.client_id left join activities ac on ac.id = t.activity_id where (t.assignee_id = $1 or exists (select 1 from task_contributors k where k.task_id = t.id and k.user_id = $1)) and t.status <> 'annulee' and (t.gate is null or t.gate = 'revue') and a.state = 'active' and a.closed_at is null and ${visible} order by (t.status = 'validee'), t.due_on nulls last, t.priority`,
      p,
    );
  const open = rows.filter((t) => t.status !== 'validee'),
    week = addDays(today(), 7),
    closing = rows.filter((t) => t.status === 'validee');
  const q: unknown[] = [me],
    seen = visibleSql(c.user, q),
    affairs = await c.db.q<any>(
      `select a.id, a.reference, a.name, a.due_at, a.stage, cl.name as client, a.owner_id = $1 as owned, count(t.id)::int as total, count(t.id) filter (where t.status = 'validee')::int as done, count(t.id) filter (where t.due_on < current_date and t.status not in ('validee', 'a_valider'))::int as late, count(t.id) filter (where t.status = 'bloquee')::int as blocked, count(t.id) filter (where t.assignee_id = $1)::int as mine, count(t.id) filter (where t.assignee_id = $1 and t.status = 'validee')::int as mine_done, coalesce(round(avg(case when t.status = 'validee' then 100 else t.progress end)), 0)::int as progress,
    coalesce(jsonb_agg(distinct jsonb_build_object('id', u.id, 'firstName', u.first_name, 'lastName', u.last_name, 'photo', u.photo_key is not null)) filter (where u.id is not null), '[]') as team
    from affairs a join clients cl on cl.id = a.client_id join tasks t on t.affair_id = a.id and t.status <> 'annulee' and t.kind <> 'jalon' left join users u on u.id = t.assignee_id where a.state = 'active' and a.closed_at is null and (a.owner_id = $1 or exists (select 1 from tasks k where k.affair_id = a.id and k.assignee_id = $1 and k.status <> 'annulee') or exists (select 1 from affair_members m where m.affair_id = a.id and m.user_id = $1)) and ${seen} group by a.id, cl.name order by a.due_at nulls last`,
      q,
    );
  const decide = ((await c.call('GET', '/validations')) as unknown[]).length;
  // Une alerte par tâche, avec sa cause la plus lourde. Une tâche qui en attend une autre en retard est signalée avant sa propre échéance.
  const overdue = (t: any) => t.waitingFor.filter((w: any) => w.dueOn && w.dueOn < today()),
    alerts = [
      ...open.flatMap((t) => {
        const x = overdue(t),
          at = { task: t.id, affairId: t.affairId, title: t.title as string, client: t.client as string, day: t.dueOn as string | null };
        return t.status === 'bloquee'
          ? [{ ...at, kind: 'blocage', detail: `Bloquée${t.late ? ' et en retard' : ''}${t.blockedReason ? `. ${t.blockedReason}` : ''}` }]
          : t.late
            ? [{ ...at, kind: 'retard', detail: 'Échéance dépassée' }]
            : x.length
              ? [
                  {
                    ...at,
                    kind: 'dependance',
                    detail: `Attend ${x.length === 1 ? `« ${x[0].title} »` : `${x.length} tâches`} en retard, ${x.length === 1 ? (x[0].who ?? 'sans responsable') : listFr([...new Set(x.map((w: any) => w.who ?? 'sans responsable'))] as string[])}`,
                  },
                ]
              : [];
      }),
      ...affairs
        .filter((a) => a.owned && a.dueAt && a.progress < 70 && dayOf(a.dueAt) >= today() && dayOf(a.dueAt) <= addDays(today(), 5))
        .map((a) => ({
          kind: 'echeance',
          task: null,
          affairId: a.id,
          title: a.name as string,
          client: a.client as string,
          detail: `Remise proche, réponse avancée à ${a.progress} %`,
          day: dayOf(a.dueAt) as string | null,
        })),
    ].sort((a, b) => (a.day ?? '9').localeCompare(b.day ?? '9'));
  const spread = Array.from({ length: 15 }, (_, i) => addDays(today(), i)).map((d) => ({ day: d, count: open.filter((t) => t.dueOn === d).length }));
  return {
    counts: {
      open: open.length,
      late: open.filter((t) => t.late).length,
      week: open.filter((t) => t.dueOn && t.dueOn >= today() && t.dueOn <= week).length,
      blocked: open.filter((t) => t.status === 'bloquee').length,
      waiting: open.filter((t) => t.waitingFor.length).length,
      toValidate: open.filter((t) => t.status === 'a_valider').length,
      done: closing.length,
      decide,
      days: round(
        open.reduce((n, t) => n + (t.effortDays ?? 0) * (1 - t.progress / 100), 0),
        1,
      ),
      progress: rows.length ? Math.round(rows.reduce((n, t) => n + (t.status === 'validee' ? 100 : t.progress), 0) / rows.length) : null,
    },
    tasks: rows,
    affairs,
    alerts,
    spread,
    first:
      open
        .map((t) => t.dueOn as string | null)
        .filter((x): x is string => !!x && x >= today())
        .sort()[0] ?? null,
  };
}
export const boardRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/pilotage/direction',
    tag,
    summary: 'Vue de la direction : activité, statuts, montants, prévisions',
    access: { profil: ['pilotage.global', 'pilotage.division'] },
    query,
    handler: (c) => direction(c),
  }),
  route({
    method: 'GET',
    path: '/pilotage/commercial',
    tag,
    summary: 'Vue d’un commercial : les affaires qu’il porte, leurs montants, leurs résultats, ce qu’elles attendent',
    access: { profil: ['affaire.creer'] },
    query,
    handler: (c) => direction(c, true),
  }),
  route({
    method: 'GET',
    path: '/pilotage/equipe',
    tag,
    summary: 'Vue d’un responsable d’activité : charge, compétences, offres, contributions',
    access: { profil: ['pilotage.activite', 'pilotage.division', 'pilotage.global'] },
    query,
    handler: team,
  }),
  route({
    method: 'GET',
    path: '/pilotage/travail',
    tag,
    summary: 'Vue d’un chef de projet ou d’un contributeur : tâches, dépendances, avancement',
    access: 'connecte',
    handler: work,
  }),
];
