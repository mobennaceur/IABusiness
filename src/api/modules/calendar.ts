/** Calendrier : remises, questions, soutenances, étapes, tâches et absences, dans la limite de ce que la personne peut voir. */
import { z } from 'zod';
import { dayOf, diffDays, timeOf, type Day } from '@shared/dates.ts';
import { TASK_STATUSES, type TaskStatus } from '@shared/domain.ts';
import { stepOf } from '@shared/workflow.ts';
import { firmTask, rightsOn, visibleSql } from '../kernel/access.ts';
import { invalid } from '../kernel/errors.ts';
import { file, route, type Ctx, type Route } from '../kernel/route.ts';
import { PERSON } from './common.ts';
import { graphOf } from './workflow-engine.ts';

export type EventKind = 'remise' | 'questions' | 'soutenance' | 'etape' | 'tache' | 'absence';
export interface CalendarEvent {
  id: string;
  kind: EventKind;
  day: Day;
  /** Dernier jour, pour une absence. */ until?: Day;
  time?: string;
  title: string;
  detail: string;
  affairId?: string;
  taskId?: string;
  reference?: string;
  color?: number | null;
  person?: { id: string; firstName: string; lastName: string } | null;
  /** Client de l'affaire : c'est lui qu'on reconnaît d'abord dans une case. */ client?: string;
  mine: boolean;
  late?: boolean;
  done?: boolean;
  activityId?: string | null;
}
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/),
  query = z.object({ du: day, au: day });

async function eventsOf(c: Ctx<any, { du: Day; au: Day }>): Promise<CalendarEvent[]> {
  const { du, au } = c.query,
    me = c.user.id;
  if (au < du || diffDays(du, au) > 120) throw invalid('Choisissez une période de quatre mois au plus.');
  const p: unknown[] = [du, au],
    seen = visibleSql(c.user, p),
    out: CalendarEvent[] = [];
  const affairs = await c.db.q<any>(
      `select a.id, a.reference, a.name, a.due_at, a.submitted_at, a.questions_due_on, a.defense_on, a.step_due_on, a.step, a.workflow_version_id, a.owner_id, a.state, cl.name as client, ${PERSON('u', 'owner')} from affairs a join clients cl on cl.id = a.client_id left join users u on u.id = a.owner_id
    where a.state = 'active' and ${seen} and ((a.due_at at time zone 'Europe/Paris')::date between $1 and $2 or a.questions_due_on between $1 and $2 or a.defense_on between $1 and $2 or a.step_due_on between $1 and $2)`,
      p,
    ),
    within = (d: string | null) => !!d && d >= du && d <= au;
  for (const a of affairs) {
    const base = { affairId: a.id as string, reference: a.reference as string, person: a.owner, mine: a.ownerId === me },
      due = a.dueAt ? dayOf(a.dueAt) : null;
    if (within(due))
      out.push({
        ...base,
        id: `${a.id}:remise`,
        kind: 'remise',
        day: due!,
        time: timeOf(a.dueAt),
        title: a.name,
        detail: a.submittedAt ? 'Offre remise' : 'Remise de l’offre',
        client: a.client,
        done: !!a.submittedAt,
      });
    if (within(a.questionsDueOn) && !a.submittedAt)
      out.push({
        ...base,
        id: `${a.id}:questions`,
        kind: 'questions',
        day: a.questionsDueOn,
        title: a.name,
        detail: 'Limite des questions au client',
        client: a.client,
      });
    if (within(a.defenseOn))
      out.push({ ...base, id: `${a.id}:soutenance`, kind: 'soutenance', day: a.defenseOn, title: a.name, detail: 'Soutenance', client: a.client });
    if (within(a.stepDueOn))
      out.push({
        ...base,
        id: `${a.id}:etape`,
        kind: 'etape',
        day: a.stepDueOn,
        title: a.name,
        detail: `Fin de l’étape « ${stepOf(await graphOf(c.db, a.workflowVersionId), a.step)?.label ?? a.step} »`,
        client: a.client,
      });
  }
  const t: unknown[] = [du, au, me],
    open = visibleSql(c.user, t),
    tasks = await c.db.q<any>(
      `select t.id, t.code, t.title, t.status, t.due_on, t.kind, t.activity_id, t.affair_id, a.reference, a.name as affair, cl.name as client, ac.color, ${PERSON('u', 'assignee')}, (t.assignee_id = $3 or exists (select 1 from task_contributors k where k.task_id = t.id and k.user_id = $3)) as mine from tasks t join affairs a on a.id = t.affair_id join clients cl on cl.id = a.client_id left join activities ac on ac.id = t.activity_id left join users u on u.id = t.assignee_id
    where t.due_on between $1 and $2 and t.status <> 'annulee' and ${firmTask('t')} and t.gate is null and a.state = 'active' and a.closed_at is null and ${open} order by t.due_on, t.code`,
      t,
    ),
    rights = await rightsOn(c.db, c.user, [...new Set(tasks.map((x) => x.affairId as string))]),
    today = new Date();
  // Qui n'a qu'une contribution sur une affaire n'en voit que ses tâches, ici comme ailleurs.
  for (const x of tasks)
    if (x.mine || rights.get(x.affairId)?.reach !== 'contribution')
      out.push({
        id: x.id,
        kind: 'tache',
        day: x.dueOn,
        title: x.title,
        detail: `${x.affair}, ${TASK_STATUSES[x.status as TaskStatus].toLowerCase()}`,
        client: x.client,
        affairId: x.affairId,
        taskId: x.id,
        reference: x.reference,
        color: x.color,
        person: x.assignee,
        mine: x.mine,
        done: x.status === 'validee',
        late: x.dueOn < dayOf(today.toISOString()) && !['validee', 'a_valider'].includes(x.status),
        activityId: x.activityId,
      });
  for (const u of await c.db.q<any>(
    `select id, first_name, last_name, presence_note, away_from, away_until, activity_id from users where active and away_from is not null and away_from <= $2 and coalesce(away_until, away_from) >= $1`,
    [du, au],
  ))
    out.push({
      id: `${u.id}:absence`,
      kind: 'absence',
      day: u.awayFrom,
      until: u.awayUntil ?? u.awayFrom,
      title: `${u.firstName} ${u.lastName}`,
      detail: 'Absence',
      person: { id: u.id, firstName: u.firstName, lastName: u.lastName },
      mine: u.id === me,
      activityId: u.activityId,
    });
  return out.sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '99').localeCompare(b.time ?? '99'));
}
/** Texte d'une ligne iCalendar : caractères réservés échappés, lignes repliées à 74 octets. */
const line = (k: string, v: string): string => {
  const bytes = new TextEncoder(),
    s = `${k}:${v}`,
    out: string[] = [];
  let cur = '',
    n = 0;
  for (const ch of s) {
    const w = bytes.encode(ch).length;
    if (n + w > 74) {
      out.push(cur);
      cur = ' ';
      n = 1;
    }
    cur += ch;
    n += w;
  }
  return [...out, cur].join('\r\n');
};
const esc = (s: string) => s.replace(/[\\;,]/g, (x) => `\\${x}`).replace(/\r?\n/g, '\\n');
const NAMES: Record<EventKind, string> = {
  remise: 'Remise',
  questions: 'Questions',
  soutenance: 'Soutenance',
  etape: 'Étape',
  tache: 'Tâche',
  absence: 'Absence',
};
export function toIcs(events: CalendarEvent[], origin: string, stamp: string): string {
  const compact = (d: string) => d.replace(/-/g, ''),
    next = (d: Day) => {
      const x = new Date(`${d}T12:00:00Z`);
      x.setUTCDate(x.getUTCDate() + 1);
      return compact(x.toISOString().slice(0, 10));
    };
  const rows = events.flatMap((e) => [
    'BEGIN:VEVENT',
    line('UID', `${e.id}@adjugo`),
    `DTSTAMP:${stamp}`,
    ...(e.time
      ? [`DTSTART;TZID=Europe/Paris:${compact(e.day)}T${e.time.replace(':', '')}00`, 'DURATION:PT30M']
      : [`DTSTART;VALUE=DATE:${compact(e.day)}`, `DTEND;VALUE=DATE:${next(e.until ?? e.day)}`]),
    line('SUMMARY', esc(`${NAMES[e.kind]} : ${e.client ? `${e.client}, ` : ''}${e.title}`)),
    line('DESCRIPTION', esc([e.detail, e.reference].filter(Boolean).join('\n'))),
    ...(e.affairId ? [line('URL', `${origin}/#/affaires/${e.affairId}${e.taskId ? `/taches?tache=${e.taskId}` : ''}`)] : []),
    `TRANSP:${e.kind === 'remise' || e.kind === 'soutenance' ? 'OPAQUE' : 'TRANSPARENT'}`,
    'END:VEVENT',
  ]);
  const paris = [
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Paris',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:+0100',
    'TZOFFSETTO:+0200',
    'DTSTART:19700329T020000',
    'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'DTSTART:19701025T030000',
    'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Adjugo//Calendrier//FR',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Adjugo',
    ...paris,
    ...rows,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
export const calendarRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/calendrier',
    tag: 'Pilotage',
    summary: 'Échéances et absences sur une période',
    access: 'connecte',
    query,
    handler: eventsOf,
  }),
  route({
    method: 'GET',
    path: '/calendrier/fichier',
    tag: 'Pilotage',
    summary: 'Calendrier au format iCalendar, pour Outlook ou Google Agenda',
    access: 'connecte',
    query: query.extend({ miennes: z.enum(['oui', 'non']).default('non') }),
    async handler(c) {
      const list = (await eventsOf(c as any)).filter((e) => (c.query.miennes === 'oui' ? e.mine : true));
      return file(
        new TextEncoder().encode(toIcs(list, c.host.origin ?? '', `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`)),
        `adjugo-${c.query.du}.ics`,
        'text/calendar; charset=utf-8',
      );
    },
  }),
];
