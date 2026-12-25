/** Ce que l'on sait mesurer d'une affaire : couverture des exigences, compétences, engagements comparés, informations manquantes, chances de succès. Aucun modèle de langage n'intervient ici. */
import { z } from 'zod';
import { OPEN_STAGES, REQUIREMENT_CATEGORIES } from '@shared/domain.ts';
import { addBusinessDays, businessDaysBetween, dayOf, today, type Day } from '@shared/dates.ts';
import { plural, round } from '@shared/format.ts';
import type { CoveredRequirement, RequirementGap } from '@shared/offers.ts';
import { compareCommitments, coverSkills, measured, skillsAsked, type Comparison, type Holder, type SkillCover } from '@engine/capabilities.ts';
import { weightOf } from '@engine/coverage.ts';
import { basisOf, FACTORS, featuresOf, measure, predict, train, type Deal, type FactorKey, type Forecast, type Model } from '@engine/forecast.ts';
import { skillFit } from '@engine/matching.ts';
import { normalize } from '@engine/text.ts';
import { firmTask, type AffairRow } from '../kernel/access.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { patchOf, route, type Route } from '../kernel/route.ts';
import { EVALUATORS } from './gates.ts';
import { commitmentsByOffer } from './offers.ts';
import { factProviders } from './workflow-engine.ts';

type Affair = AffairRow & Record<string, any>;

/* ---------- Personnes et compétences ---------- */
/** Collaborateurs et consultants actifs, avec leurs compétences. Un collaborateur sans fiche de compétences n'apparaît pas. */
export async function holdersOf(db: Db): Promise<Holder[]> {
  const staff = await db.q<any>(
      `select u.id, u.first_name || ' ' || u.last_name as name, u.away_until, array_agg(s.name order by k.level desc) as skills from users u join user_skills k on k.user_id = u.id and k.level >= 2 join skills s on s.id = k.skill_id and s.active where u.active group by u.id`,
    ),
    pool = await db.q<any>(
      `select id, first_name || ' ' || last_name as name, seniority, skills, certifications, availability, available_from from consultants where active`,
    );
  return [
    ...staff.map((u): Holder => ({
      id: u.id,
      name: u.name,
      kind: 'collaborateur',
      skills: u.skills,
      certifications: [],
      availability: 'interne',
      availableFrom: u.awayUntil ?? null,
    })),
    ...pool.map((c): Holder => ({
      id: c.id,
      name: c.name,
      kind: 'consultant',
      seniority: c.seniority,
      skills: (c.skills as { name: string }[]).map((s) => s.name),
      certifications: c.certifications,
      availability: c.availability,
      availableFrom: c.availableFrom,
    })),
  ];
}
export async function skillsOf(db: Db, a: Pick<Affair, 'id'>, holders?: Holder[]): Promise<SkillCover[]> {
  const f = await db.q<any>(
      `select code, category, obligation, title, statement from findings where affair_id = $1 and status <> 'rejete' order by code`,
      [a.id],
    ),
    m = await db.q<any>(`select skills, certifications, start_on from missions where affair_id = $1`, [a.id]);
  return coverSkills(
    skillsAsked(f, m),
    holders ?? (await holdersOf(db)),
    m
      .map((x) => x.startOn)
      .filter(Boolean)
      .sort()[0] ?? null,
  );
}
export interface Load {
  userId: string;
  /** Jours restant à produire sur les tâches ouvertes, dans la fenêtre. */ days: number;
  /** Part de la capacité, à cinq jours par semaine. */ rate: number;
  open: number;
  late: number;
}
/** Charge d'avant-vente de chacun sur les prochaines semaines, d'après ses tâches ouvertes. */
export async function workloads(db: Db, weeks = 3, ids?: string[]): Promise<Map<string, Load>> {
  const until = addBusinessDays(today(), weeks * 5),
    rows = await db.q<any>(
      `select t.assignee_id as id, coalesce(sum(greatest(coalesce(t.effort_days, 1) * (1 - t.progress / 100.0), 0)) filter (where coalesce(t.start_on, current_date) <= $1::date), 0)::float8 as days, count(*)::int as open, count(*) filter (where t.due_on < current_date and t.status <> 'a_valider')::int as late
    from tasks t join affairs a on a.id = t.affair_id where t.status not in ('validee', 'annulee') and ${firmTask('t')} and t.kind <> 'jalon' and a.state = 'active' and a.stage = any($2::text[]) and t.assignee_id is not null group by t.assignee_id`,
      [until, OPEN_STAGES],
    );
  const out = new Map(
    rows.map((r) => [r.id as string, { userId: r.id, days: round(r.days, 1), rate: round(r.days / (weeks * 5), 2), open: r.open, late: r.late }]),
  );
  for (const id of ids ?? []) if (!out.has(id)) out.set(id, { userId: id, days: 0, rate: 0, open: 0, late: 0 });
  return out;
}
export interface Suggested {
  userId: string;
  name: string;
  jobTitle: string | null;
  score: number;
  fit: { skill: string; score: number }[];
  load: Load;
  lead: boolean;
  reasons: string[];
  away: boolean;
}
/** Personnes les mieux placées pour une tâche : compétences, activité, charge, présence. Chaque raison est dite. */
export async function suggestPeople(
  db: Db,
  need: { skills: string[]; activityId: string | null; dueOn: Day | null },
  limit = 4,
): Promise<Suggested[]> {
  const people =
      await db.q<any>(`select u.id, u.first_name || ' ' || u.last_name as name, u.job_title, u.activity_id, u.presence, u.away_from, u.away_until, coalesce((select array_agg(x.id) from activities x where x.lead_id = u.id), '{}') as leads, coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'level', k.level)) from user_skills k join skills s on s.id = k.skill_id where k.user_id = u.id), '[]') as skills
      from users u where u.active and u.licensed and exists (select 1 from user_roles r join roles x on x.id = r.role_id where r.user_id = u.id and 'tache.contribuer' = any(x.permissions))`),
    load = await workloads(
      db,
      3,
      people.map((p) => p.id),
    );
  return people
    .map((p): Suggested => {
      const mine = p.skills as { name: string; level: number }[],
        fit = need.skills
          .map((skill) => {
            const f = skillFit(
                skill,
                mine.map((x) => x.name),
              ),
              level = mine.find((x) => normalize(x.name) === normalize(f.via ?? skill))?.level ?? 2;
            return { skill, score: round(f.score * (0.55 + level * 0.15), 2) };
          })
          .filter((f) => f.score > 0.3),
        lead = !!need.activityId && p.leads.includes(need.activityId),
        same = lead || (!!need.activityId && p.activityId === need.activityId),
        l = load.get(p.id)!,
        away = p.presence === 'absent' || !!(p.awayUntil && p.awayUntil >= today() && (p.awayFrom ?? today()) <= (need.dueOn ?? today()));
      const cover = need.skills.length ? Math.min(1, fit.reduce((n, f) => n + f.score, 0) / need.skills.length) : 0,
        score = Math.max(0, cover * 0.5 + (same ? 0.3 : 0) + Math.max(0, 1 - l.rate) * 0.2 - (away ? 0.6 : 0));
      return {
        userId: p.id,
        name: p.name,
        jobTitle: p.jobTitle,
        score: Math.round(score * 100),
        fit,
        load: l,
        lead,
        away,
        reasons: [
          ...(fit.length
            ? [
                `maîtrise ${fit
                  .slice(0, 3)
                  .map((f) => f.skill)
                  .join(', ')}`,
              ]
            : []),
          ...(lead ? ['responsable de l’activité'] : same ? ['travaille dans cette activité'] : []),
          `${String(l.days).replace('.', ',')} jour${l.days >= 2 ? 's' : ''} déjà prévu${l.days >= 2 ? 's' : ''} sur trois semaines`,
          ...(away ? ['absent sur la période'] : []),
        ],
      };
    })
    .filter((p) => p.fit.length || p.reasons.some((r) => /activité/.test(r)))
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
}

/* ---------- Couverture ---------- */
export type ResponseState = 'validee' | 'redigee' | 'prevue' | 'absente';
export const RESPONSE_STATES: Record<ResponseState, string> = {
  validee: 'Réponse validée',
  redigee: 'Réponse rédigée',
  prevue: 'Tâche prévue',
  absente: 'Aucune tâche',
};
export interface CoverRow {
  id: string;
  code: string;
  title: string;
  category: string;
  obligation: string;
  priority: string;
  capability: 'couverte' | 'partielle' | 'aucune';
  proofs: {
    offerId: string;
    versionId: string;
    matchId: string;
    offer: string;
    level: string;
    retained: boolean;
    place: string;
    page: number | null;
    excerpt: string;
    source: string;
    note?: string;
  }[];
  /** Preuve contraire : nos offres traitent le point, en dessous de la demande. */ against: { offerId: string; offer: string; note: string }[];
  people: string[];
  response: ResponseState;
  deliverables: { id: string; title: string; taskId: string; task: string; status: string }[];
}
export interface Cover {
  capability: number;
  response: number;
  rows: CoverRow[];
  exposed: CoverRow[];
}
const RANK = { couverte: 1, partielle: 0.5, aucune: 0 } as const,
  WRITTEN: Record<ResponseState, number> = { validee: 1, redigee: 0.7, prevue: 0, absente: 0 };
/** Deux questions distinctes pour chaque exigence : savons-nous le faire, et notre réponse le dit-elle ? */
export async function coverageOf(db: Db, affairId: string, skills?: SkillCover[]): Promise<Cover> {
  const rows = await db.q<any>(
      `select id, code, title, category, obligation, priority from findings where affair_id = $1 and status <> 'rejete' and category = any($2::text[]) order by code`,
      [affairId, REQUIREMENT_CATEGORIES],
    ),
    matches = await db.q<any>(
      `select m.id, m.offer_id, m.coverage, m.gaps, m.decision, v.name from offer_matches m join offer_versions v on v.id = m.version_id where m.affair_id = $1 and m.decision <> 'ecartee'`,
      [affairId],
    );
  const work = await db.q<any>(
      `select x.finding_id, t.id as task_id, t.code, t.status as task_status, d.id, d.title, d.status, d.current_version, (x.linked_at is null or x.linked_at <= coalesce(d.validated_at, t.validated_at)) as answered, (x.linked_at is null or x.linked_at <= (select max(v.created_at) from deliverable_versions v where v.deliverable_id = d.id)) as written from task_findings x join tasks t on t.id = x.task_id and t.status <> 'annulee' left join deliverables d on d.task_id = t.id where t.affair_id = $1`,
      [affairId],
    ),
    by = Map.groupBy(work, (w) => w.findingId as string),
    known = skills ?? (await skillsOf(db, { id: affairId })),
    contrary = (id: string) =>
      matches
        .flatMap((m) =>
          (m.gaps as RequirementGap[])
            .filter((g) => g.findingId === id && g.note)
            .map((g) => ({ offerId: m.offerId as string, offer: m.name as string, note: g.note! })),
        )
        .slice(0, 3);
  const out = rows.map((r): CoverRow => {
    const proofs = matches
        .flatMap((m) =>
          (m.coverage as CoveredRequirement[])
            .filter((c) => c.findingId === r.id)
            .map((c) => ({
              offerId: m.offerId,
              versionId: m.versionId,
              matchId: m.id,
              offer: m.name,
              level: c.level,
              retained: m.decision === 'retenue',
              near: c.near,
              ...c.evidence,
              ...(c.note ? { note: c.note } : {}),
            })),
        )
        .sort((x, y) => Number(y.level === 'couverte') - Number(x.level === 'couverte') || y.near - x.near),
      wanted = known.filter((s) => s.codes.includes(r.code)),
      people = r.category === 'competence' && wanted.length ? wanted : [];
    const bySkill = people.length
        ? people.every((s) => s.state === 'couverte')
          ? 'couverte'
          : people.some((s) => s.state !== 'manquante')
            ? 'partielle'
            : 'aucune'
        : 'aucune',
      sure = proofs[0]?.level === 'couverte',
      against = sure ? [] : contrary(r.id),
      byOffer = sure ? 'couverte' : proofs.length && !against.length ? 'partielle' : 'aucune',
      capability = RANK[bySkill] > RANK[byOffer] ? bySkill : byOffer;
    const w = by.get(r.id) ?? [],
      done = w.filter((x) => x.id),
      response: ResponseState =
        done.some((x) => x.status === 'valide' && x.answered) ||
        (w.length > 0 && !done.length && w.every((x) => x.taskStatus === 'validee' && x.answered))
          ? 'validee'
          : done.some((x) => x.currentVersion > 0 && x.written)
            ? 'redigee'
            : w.length
              ? 'prevue'
              : 'absente';
    return {
      ...r,
      capability,
      proofs: against.length ? [] : proofs.slice(0, 4).map(({ near: _n, ...p }) => p),
      against,
      people: [...new Set(people.flatMap((s) => s.holders.filter((h) => h.fit >= 0.85).map((h) => h.name)))].slice(0, 5),
      response,
      deliverables: done.map((x) => ({ id: x.id, title: x.title, taskId: x.taskId, task: x.code, status: x.status })),
    };
  });
  const total = out.reduce((n, r) => n + weightOf(r), 0) || 1,
    share = (f: (r: CoverRow) => number) => Math.round((out.reduce((n, r) => n + weightOf(r) * f(r), 0) / total) * 100);
  return {
    capability: share((r) => RANK[r.capability]),
    response: share((r) => WRITTEN[r.response]),
    rows: out,
    exposed: out.filter(
      (r) =>
        (r.category === 'eliminatoire' || (r.obligation === 'obligatoire' && r.priority === 'P1')) &&
        r.capability === 'aucune' &&
        r.response !== 'validee',
    ),
  };
}
/** Engagements demandés par le client, face à ce que nos offres publiées écrivent. */
export async function commitmentsOf(db: Db, affairId: string): Promise<Comparison[]> {
  const asked = await db.q<any>(
    `select id, code, title, statement, obligation, value from findings where affair_id = $1 and status <> 'rejete' and category = any($2::text[]) and (value->>'kind' in ('sla', 'plage') or statement ilike '%garantie%') order by code`,
    [affairId, REQUIREMENT_CATEGORIES],
  );
  if (!asked.length) return [];
  return compareCommitments(asked, [...(await commitmentsByOffer(db)).values()].flat());
}

/* ---------- Informations manquantes ---------- */
export interface Missing {
  key: string;
  level: 'bloquant' | 'important' | 'utile';
  title: string;
  detail: string;
  tab: string;
  objectId?: string;
}
/** Repères laissés dans un texte par son auteur ou par un premier jet. */
const TODO =
  /\[[^\]\n]{0,60}(?:compl[ée]ter|pr[ée]ciser|confirmer|renseigner|ins[ée]rer)[^\]\n]{0,60}\]|\b(?:TODO|TBD|XXX+)\b|à compléter|lorem ipsum/i;
/** Ce qui manque avant de valider une réponse, du plus bloquant au plus accessoire. */
export async function missingOf(
  db: Db,
  a: Affair,
  given: { cover?: Cover; skills?: SkillCover[]; commitments?: Comparison[] } = {},
): Promise<Missing[]> {
  const out: Missing[] = [],
    add = (key: string, level: Missing['level'], title: string, detail: string, tab: string, objectId?: string) =>
      out.push({ key, level, title, detail, tab, ...(objectId ? { objectId } : {}) }),
    late = ['audit', 'chiffrage', 'validation', 'proposition', 'remise'].includes(a.stage);
  const skills = given.skills ?? (await skillsOf(db, a)),
    cover = given.cover ?? (await coverageOf(db, a.id, skills)),
    pledges = given.commitments ?? (await commitmentsOf(db, a.id)),
    names = (l: { code: string }[]) => {
      const c = [...new Set(l.map((x) => x.code))];
      return c.slice(0, 5).join(', ') + (c.length > 5 ? ` et ${plural(c.length - 5, 'autre')}` : '');
    };
  if (!a.dueAt)
    add('echeance', 'bloquant', 'Date limite de remise inconnue', 'Sans elle, ni le planning ni les alertes ne peuvent être calculés.', 'synthese');
  const unread = await db.q<any>(
    `select d.id, d.name from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version where d.affair_id = $1 and d.deleted_at is null and v.parse_status = 'echec'`,
    [a.id],
  );
  if (unread.length)
    add(
      'documents',
      'important',
      plural(unread.length, 'document illisible', 'documents illisibles'),
      `${unread.map((d) => d.name).join(', ')} : leur contenu n’a pas été pris en compte.`,
      'documents',
    );
  const open = await db.q<any>(
      `select f.id, f.code, f.title, f.category, f.priority, q.status as question from findings f left join client_questions q on q.finding_id = f.id and q.status <> 'abandonnee' where f.affair_id = $1 and f.status <> 'rejete' and f.category in ('manquant', 'ambiguite', 'contradiction')`,
      [a.id],
    ),
    unsettled = open.filter((f) => f.question !== 'repondue');
  const hard = unsettled.filter((f) => ['P1', 'P2'].includes(f.priority) || f.category === 'contradiction'),
    unasked = hard.filter((f) => !f.question),
    ready = hard.filter((f) => f.question === 'a_poser');
  if (hard.length)
    add(
      'points_ouverts',
      late ? 'bloquant' : 'important',
      plural(hard.length, 'point du dossier à éclaircir', 'points du dossier à éclaircir'),
      `${names(hard)} : ${[unasked.length ? `${plural(unasked.length, 'point')} sans question au client` : '', ready.length ? `${plural(ready.length, 'question')} à lui envoyer` : '', hard.length - unasked.length - ready.length ? `${plural(hard.length - unasked.length - ready.length, 'réponse attendue', 'réponses attendues')}` : ''].filter(Boolean).join(', ')}.`,
      'analyse',
    );
  const elim = cover.exposed.filter((r) => r.category === 'eliminatoire');
  if (elim.length)
    add(
      'eliminatoires',
      'bloquant',
      plural(elim.length, 'condition éliminatoire sans preuve', 'conditions éliminatoires sans preuve'),
      `${names(elim)} : aucune offre publiée ni contribution validée ne la démontre.`,
      'analyse',
    );
  const bare = cover.rows.filter((r) => r.obligation === 'obligatoire' && r.category !== 'eliminatoire' && r.response === 'absente');
  if (bare.length && a.stage !== 'qualification' && a.stage !== 'analyse')
    add(
      'sans_tache',
      late ? 'bloquant' : 'important',
      plural(bare.length, 'exigence obligatoire sans réponse prévue', 'exigences obligatoires sans réponse prévue'),
      `${names(bare)} ne sont rattachées à aucune tâche.`,
      'taches',
    );
  if (late) {
    const empty = cover.rows.filter((r) => r.obligation === 'obligatoire' && r.response === 'prevue');
    if (empty.length)
      add(
        'sans_texte',
        'bloquant',
        plural(empty.length, 'exigence obligatoire sans texte', 'exigences obligatoires sans texte'),
        `${names(empty)} : la tâche existe, rien n’est encore rédigé.`,
        'taches',
      );
  }
  const short = pledges.filter((p) => p.verdict === 'insuffisant'),
    silent = pledges.filter((p) => p.verdict === 'non_documente' && p.obligation === 'obligatoire');
  if (short.length)
    add(
      'engagements',
      'important',
      plural(short.length, 'engagement demandé au-delà du nôtre', 'engagements demandés au-delà des nôtres'),
      short
        .slice(0, 3)
        .map(
          (p) =>
            `${p.code}, ${measured(p).replace(/^\p{Lu}(?=\p{Ll})/u, (l) => l.toLowerCase())} : le client demande ${p.asked}, « ${p.best!.offer} » va au mieux à ${p.best!.text}`,
        )
        .join(' ; '),
      'analyse',
    );
  if (silent.length)
    add(
      'engagements_muets',
      'utile',
      plural(silent.length, 'engagement sans base écrite', 'engagements sans base écrite'),
      `${names(silent)} : aucune offre publiée ne chiffre ce niveau de service.`,
      'analyse',
    );
  const gone = skills.filter((s) => s.state === 'manquante' && s.required),
    unsure = skills.filter((s) => s.state === 'a_confirmer' && s.required);
  if (gone.length)
    add(
      'competences',
      'important',
      plural(gone.length, 'compétence exigée absente de l’entreprise', 'compétences exigées absentes de l’entreprise'),
      `${gone.map((s) => s.name).join(', ')} : à recruter, à sous-traiter ou à traiter avec un partenaire.`,
      'analyse',
    );
  if (unsure.length)
    add(
      'disponibilites',
      'utile',
      plural(unsure.length, 'compétence à confirmer', 'compétences à confirmer'),
      `${unsure.map((s) => s.name).join(', ')} : des profils l’ont, leur disponibilité reste supposée.`,
      'analyse',
    );
  const drafts = (
    await db.q<any>(
      `select d.id, d.title, d.task_id, v.content from deliverables d join tasks t on t.id = d.task_id and t.status <> 'annulee' join deliverable_versions v on v.deliverable_id = d.id and v.version = d.current_version where d.affair_id = $1`,
      [a.id],
    )
  ).filter((d) => TODO.test(d.content));
  if (drafts.length)
    add(
      'a_completer',
      late ? 'bloquant' : 'important',
      plural(drafts.length, 'texte contient un passage à compléter', 'textes contiennent un passage à compléter'),
      drafts
        .slice(0, 4)
        .map((d) => d.title)
        .join(', '),
      'taches',
      drafts[0]!.taskId,
    );
  const alone = (await db.one<any>(
    `select count(*)::int as n from tasks where affair_id = $1 and assignee_id is null and status not in ('validee', 'annulee') and kind <> 'jalon'`,
    [a.id],
  ))!.n;
  if (alone)
    add(
      'responsables',
      'important',
      plural(alone, 'tâche sans responsable', 'tâches sans responsable'),
      'Personne n’est prévenu de leur échéance.',
      'taches',
    );
  const raw = (await db.one<any>(
    `select count(*)::int as n from tasks where affair_id = $1 and review = 'a_revoir' and status not in ('validee', 'annulee')`,
    [a.id],
  ))!.n;
  if (raw)
    add(
      'relecture',
      'important',
      plural(raw, 'tâche générée à relire', 'tâches générées à relire'),
      'Leurs responsables ne sont pas encore prévenus, et rien ne part vers votre outil de projet.',
      'taches',
    );
  const criteria = (await db.one<any>(
    `select count(*)::int as n, count(weight)::int as weighed from findings where affair_id = $1 and category = 'critere' and status <> 'rejete'`,
    [a.id],
  ))!;
  if (criteria.n && !criteria.weighed)
    add(
      'ponderation',
      'utile',
      'Critères de notation sans pondération',
      'Demandez au client le poids de chaque critère pour savoir où porter l’effort.',
      'analyse',
    );
  if (!a.estimatedBudget) add('budget', 'utile', 'Budget du client inconnu', 'Il affine la prévision et le positionnement du prix.', 'synthese');
  const order = { bloquant: 0, important: 1, utile: 2 };
  return out.sort((x, y) => order[x.level] - order[y.level]);
}

/* ---------- Prévision ---------- */
export interface Signals {
  incumbent?: 'nous' | 'concurrent' | 'aucun' | null;
  rivals?: number | null;
  relation?: number | null;
  note?: string | null;
}
export const FORECAST_DEFAULTS = { baseRate: 0.3 };
const rateOf = async (db: Db): Promise<number> =>
  (await db.one<any>(`select value from settings where key = 'prevision'`))?.value?.baseRate ?? FORECAST_DEFAULTS.baseRate;
/** Affaires closes de l'application et historique importé, dans une même forme. */
export async function dealsOf(db: Db, only?: string): Promise<Deal[]> {
  const rows = await db.q<any>(
    `select a.id, a.client_id, c.name as client, c.sector, a.service_type, a.estimated_budget, a.awarded_amount, a.received_on, a.created_at::date as created_on, a.due_at, a.outcome, a.outcome_on, a.signals,
      (select (v.totals->>'sell')::float8 from estimate_versions v where v.affair_id = a.id and v.status in ('approuve', 'soumis') order by (v.status = 'approuve') desc, v.created_at desc limit 1) as sell, (select q.score from quality_audits q where q.affair_id = a.id and q.score is not null order by q.number desc limit 1) as audit
    from affairs a join clients c on c.id = a.client_id where ${only ? 'a.id = $1' : `a.outcome in ('gagnee', 'perdue')`}`,
    only ? [only] : [],
  );
  const out = rows.map((r): Deal => {
    const from = r.receivedOn ?? r.createdOn,
      s = (r.signals ?? {}) as Signals;
    return {
      id: r.id,
      clientKey: normalize(r.client),
      sector: r.sector ? normalize(r.sector) : null,
      serviceType: r.serviceType,
      amount: r.sell ?? r.awardedAmount,
      budget: r.estimatedBudget,
      on: r.outcomeOn ?? (r.dueAt ? dayOf(r.dueAt) : today()),
      won: r.outcome === 'gagnee' ? true : r.outcome === 'perdue' ? false : null,
      workdays: r.dueAt ? Math.max(businessDaysBetween(from, dayOf(r.dueAt)), 0) : null,
      audit: r.audit,
      incumbent: s.incumbent ?? null,
      rivals: s.rivals ?? null,
      relation: s.relation ?? null,
    };
  });
  if (only) return out;
  const past = await db.q<any>(`select * from past_deals`);
  return [
    ...out,
    ...past.map((p): Deal => ({
      id: p.id,
      clientKey: normalize(p.clientName),
      sector: p.sector ? normalize(p.sector) : null,
      serviceType: p.serviceType,
      amount: p.amount,
      budget: p.budget,
      on: p.decidedOn ?? p.submittedOn ?? p.receivedOn ?? '1900-01-01',
      won: p.outcome === 'gagnee',
      workdays: p.receivedOn && p.submittedOn ? Math.max(businessDaysBetween(p.receivedOn, p.submittedOn), 0) : null,
    })),
  ].sort((a, b) => a.on.localeCompare(b.on));
}
/** Couverture et preuves : relevées sur ce qui est enregistré, sans relancer de recherche. */
async function enrich(db: Db, d: Deal): Promise<Deal> {
  const any = await db.one(`select 1 from findings where affair_id = $1 and status <> 'rejete' limit 1`, [d.id]);
  if (!any) return d;
  const cover = await coverageOf(db, d.id),
    cases = (await db.one<any>(
      `select count(*)::int as n from offer_matches m join offer_versions v on v.id = m.version_id, jsonb_array_elements(v.cases) x where m.affair_id = $1 and m.decision <> 'ecartee' and (x->>'citable')::boolean`,
      [d.id],
    ))!.n;
  return {
    ...d,
    coverage: cover.rows.length ? cover.capability / 100 : null,
    exposed: cover.rows.length
      ? cover.exposed
          .filter((r) => r.category === 'eliminatoire')
          .reduce((n, r) => n + (r.response === 'absente' ? 1 : r.response === 'prevue' ? 0.35 : 0.15), 0)
      : null,
    references: cases,
  };
}
export async function modelOf(db: Db): Promise<{ model: Model; past: Deal[]; base: number }> {
  const base = await rateOf(db),
    past = await dealsOf(db);
  return {
    model: train(
      past.map((d) => ({ x: featuresOf(d, past, base), won: !!d.won })),
      base,
    ),
    past,
    base,
  };
}
export async function forecastOf(db: Db, affairId: string, given?: Awaited<ReturnType<typeof modelOf>>): Promise<Forecast> {
  const [d] = await dealsOf(db, affairId),
    { model, past, base } = given ?? (await modelOf(db)),
    deal = await enrich(db, { ...d!, on: '9999-12-31' });
  return predict(model, featuresOf(deal, past, base), basisOf(deal, past));
}
/** Garde une prévision par jour et par affaire : elle se comparera au résultat réel. */
export async function saveForecast(db: Db, affairId: string, f: Forecast): Promise<void> {
  const last = await db.one<any>(`select id, probability, created_at from forecasts where affair_id = $1 order by created_at desc limit 1`, [
      affairId,
    ]),
    row = {
      probability: f.probability,
      low: f.low,
      high: f.high,
      factors: { start: f.start, contributions: f.contributions, missing: f.missing, reliability: f.reliability },
      sample: f.sample,
      model: 'logistique-bayesienne-2',
    };
  if (last && dayOf(last.createdAt) === today()) await db.update('forecasts', last.id, { ...row, createdAt: new Date().toISOString() });
  else await db.insert('forecasts', { id: newId('prv'), affairId, ...row });
}
/** Dernière prévision enregistrée de plusieurs affaires. */
export const lastForecasts = async (db: Db, ids: string[]): Promise<Map<string, { probability: number; low: number; high: number; at: string }>> =>
  new Map(
    (
      await db.q<any>(
        `select distinct on (affair_id) affair_id, probability, low, high, created_at as at from forecasts where affair_id = any($1::text[]) order by affair_id, created_at desc`,
        [ids],
      )
    ).map(({ affairId, ...f }) => [affairId, f]),
  );

factProviders.couverture = async (db, id) => {
  const c = await coverageOf(db, id);
  return c.rows.length ? c.capability : null;
};
factProviders.chances = async (db, id) => Math.round((await forecastOf(db, id)).probability * 100);
EVALUATORS.score_couverture = async (db, a, min) => {
  const c = await coverageOf(db, a.id);
  return {
    ok: c.rows.length > 0 && c.capability >= min,
    detail: c.rows.length ? `${c.capability} % des exigences couvertes, ${min} % attendus` : 'Aucune exigence relevée',
  };
};
EVALUATORS.propositions_ia = async (db, a) => {
  const n = (await db.one<any>(`select count(*)::int as n from agent_proposals where affair_id = $1 and status = 'proposee'`, [a.id]))!.n,
    tasks = (await db.one<any>(`select count(*)::int as n from tasks where affair_id = $1 and review = 'a_revoir' and status = 'a_faire'`, [a.id]))!
      .n;
  return {
    ok: !n && !tasks,
    detail:
      [
        n ? plural(n, 'proposition à décider', 'propositions à décider') : '',
        tasks ? plural(tasks, 'tâche générée à relire', 'tâches générées à relire') : '',
      ]
        .filter(Boolean)
        .join(', ') || 'Toutes décidées',
  };
};

const READ = ['analyse.revoir', 'affaire.modifier', 'chiffrage.voir', 'deck.voir'] as const;
export const insightRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/affaires/:affairId/indicateurs',
    tag: 'Analyse',
    summary: 'Couverture, compétences, engagements comparés et informations manquantes',
    access: { affaire: [...READ] },
    async handler(c) {
      const skills = await skillsOf(c.db, c.affair),
        cover = await coverageOf(c.db, c.affair.id, skills),
        commitments = await commitmentsOf(c.db, c.affair.id),
        missing = await missingOf(c.db, c.affair, { cover, skills, commitments });
      const chances = c.host.tenant.features.has('predictif') && !c.affair.outcome ? await forecastOf(c.db, c.affair.id) : null,
        history = await c.db.q<any>(`select probability, low, high, created_at from forecasts where affair_id = $1 order by created_at`, [
          c.affair.id,
        ]);
      return {
        coverage: { capability: cover.capability, response: cover.response, total: cover.rows.length, rows: cover.rows },
        skills,
        commitments,
        missing,
        forecast: chances,
        history,
        signals: c.affair.signals ?? {},
      };
    },
  }),
  route({
    method: 'PUT',
    path: '/affaires/:affairId/contexte',
    tag: 'Analyse',
    summary: 'Renseigner ce que l’équipe sait du contexte concurrentiel',
    access: { affaire: 'affaire.modifier' },
    body: z.object({
      incumbent: z.enum(['nous', 'concurrent', 'aucun']).nullish(),
      rivals: z.number().int().min(0).max(50).nullish(),
      relation: z.number().int().min(0).max(3).nullish(),
      note: z.string().trim().max(1000).nullish(),
    }),
    async handler(c) {
      const signals = { ...(c.affair.signals ?? {}), ...patchOf(c) };
      await c.db.update('affairs', c.affair.id, { signals, updatedAt: new Date().toISOString() });
      await journal(
        c.db,
        c.user,
        {
          action: 'modifier',
          objectType: 'affaire',
          objectId: c.affair.id,
          affairId: c.affair.id,
          summary: 'Contexte concurrentiel mis à jour',
          details: signals,
        },
        c.requestId,
      );
      if (!c.host.tenant.features.has('predictif')) return { forecast: null };
      const f = await forecastOf(c.db, c.affair.id);
      await saveForecast(c.db, c.affair.id, f);
      return { forecast: f };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/prevision',
    tag: 'Analyse',
    summary: 'Calculer et enregistrer les chances de succès',
    feature: 'predictif',
    access: { affaire: ['analyse.lancer', 'analyse.revoir'] },
    async handler(c) {
      const f = await forecastOf(c.db, c.affair.id);
      await saveForecast(c.db, c.affair.id, f);
      return f;
    },
  }),
  route({
    method: 'GET',
    path: '/previsions/qualite',
    tag: 'Pilotage',
    summary: 'Fiabilité de la prévision sur les affaires closes',
    feature: 'predictif',
    access: { profil: ['pilotage.global', 'pilotage.division', 'agent.superviser'] },
    async handler(c) {
      const { model, past, base } = await modelOf(c.db),
        rows = past.map((d) => ({ x: featuresOf(d, past, base), won: !!d.won })),
        kept = await c.db.q<any>(
          `select distinct on (f.affair_id) f.probability, a.outcome from forecasts f join affairs a on a.id = f.affair_id where a.outcome in ('gagnee', 'perdue') and f.created_at < coalesce(a.outcome_on::timestamptz, now()) order by f.affair_id, f.created_at desc`,
        );
      return {
        sample: past.length,
        imported: past.filter((d) => d.id.startsWith('pas_')).length,
        baseRate: base,
        quality: measure(rows, base),
        live: kept.length
          ? { n: kept.length, brier: kept.reduce((n, k) => n + (k.probability - Number(k.outcome === 'gagnee')) ** 2, 0) / kept.length }
          : null,
        factors: (Object.keys(FACTORS) as FactorKey[]).map((key, i) => ({
          key,
          ...FACTORS[key],
          start: FACTORS[key].mean,
          weight: round(model.beta[i + 1]!, 2),
          spread: round(Math.sqrt(model.cov[i + 1]![i + 1]!), 2),
          known: rows.filter((r) => r.x[key] !== undefined).length,
        })),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/taches/:taskId/ressources',
    tag: 'Tâches',
    summary: 'Personnes les mieux placées pour une tâche',
    access: { affaire: ['tache.affecter', 'tache.affecter.activite'] },
    async handler(c) {
      const t = await c.db.one<any>(`select skills, activity_id, due_on from tasks where id = $1 and affair_id = $2`, [c.params.taskId, c.affair.id]);
      if (!t) throw notFound('Tâche');
      return suggestPeople(c.db, t);
    },
  }),
];
