/** Outils des agents. Chacun lit ou calcule sur les données réelles de l'entreprise ; ceux qui commencent par « proposer » déposent une demande de décision. */
import { z } from 'zod';
import type { AgentKey, Source } from '@shared/agents.ts';
import { CATEGORIES, SECTIONS, TASK_STATUSES, type Category, type Section, type TaskStatus } from '@shared/domain.ts';
import { addBusinessDays, dayOf, formatDay, minDay, today } from '@shared/dates.ts';
import { isEvidence } from '@engine/coverage.ts';
import { plainText, truncate } from '@engine/text.ts';
import { AppError } from '../../kernel/errors.ts';
import { dateGaps } from '../affairs.ts';
import { healthOf, loadPlan, peopleNames, pendingApprovals, thresholds } from '../common.ts';
import { commitmentsOf, coverageOf, missingOf, skillsOf, suggestPeople, workloads } from '../insights.ts';
import { matchesOf } from '../offers.ts';
import { search, type Hit, type SourceKind } from '../search.ts';
import type { Desk, Tool } from './desk.ts';

const tool = <I>(t: Tool<I>): Tool => t as Tool;
const KIND: Record<SourceKind, Source['kind']> = {
  document: 'document',
  offre: 'offre',
  reponse: 'reponse',
  connaissance: 'connaissance',
  consultant: 'consultant',
};
export const sourceOf = (h: Hit): Source => ({
  kind: KIND[h.kind],
  id: h.refId,
  label: h.title,
  place: h.place,
  page: h.page,
  excerpt: truncate(readable(h), 320),
  affairId: h.affairId,
});
/** Une réponse passée est en Markdown, et un enseignement répète son titre : l'extrait montre le texte seul. */
const readable = (h: Hit): string =>
  h.kind === 'reponse'
    ? plainText(h.text)
    : h.kind === 'connaissance' && h.text.startsWith(h.title)
      ? h.text
          .slice(h.title.length)
          .replace(/^[.\s]+/, '')
          .split('\n')[0]!
      : h.text.replace(/\s+/g, ' ').trim();
const refused = (m: string) => new AppError(400, 'outil', m);
const byCode = async (d: Desk, code: string) => {
  const f = await d.db.one<any>(`select * from findings where affair_id = $1 and code = $2`, [d.affair.id, code.trim().toUpperCase()]);
  if (!f) throw refused(`Exigence inconnue : ${code}`);
  return f;
};
const taskBy = async (d: Desk, code: string) => {
  const t = await d.db.one<any>(`select * from tasks where affair_id = $1 and code = $2`, [d.affair.id, code.trim().toUpperCase()]);
  if (!t) throw refused(`Tâche inconnue : ${code}`);
  return t;
};
const asSource = (f: any): Source => ({
  kind: 'exigence',
  id: f.id,
  label: `${f.code}, ${f.title}`,
  place: f.sourceDocument ? [f.sourceDocument, f.sourceSection].filter(Boolean).join(', ') : null,
  page: f.sourcePage,
  excerpt: f.sourceExcerpt ?? f.statement,
  affairId: f.affairId,
});
const priority = z.enum(['P1', 'P2', 'P3', 'P4']),
  day = z.string().regex(/^\d{4}-\d\d-\d\d$/, 'date au format AAAA-MM-JJ'),
  why = z.string().trim().min(8).max(900),
  codes = z.array(z.string()).max(40);

export const TOOLS: Tool[] = [
  tool({
    name: 'lire_affaire',
    label: 'Lire la fiche de l’affaire',
    description: 'Client, type, étape, dates, commercial, équipe de réponse.',
    input: z.object({}),
    async run(d) {
      const a = await d.db.one<any>(
        `select a.reference, a.name, a.service_type, a.consultation_type, a.stage, a.received_on, a.due_at, a.questions_due_on, a.defense_on, a.estimated_budget, a.priority, c.name as client, c.sector, u.first_name || ' ' || u.last_name as owner from affairs a join clients c on c.id = a.client_id join users u on u.id = a.owner_id where a.id = $1`,
        [d.affair.id],
      );
      return {
        ...a,
        dateGaps: await dateGaps(d.db, d.affair as any),
        documents: await d.db.q(
          `select d.name, d.kind, v.page_count as pages, v.parse_status as status from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version where d.affair_id = $1 and d.deleted_at is null and d.kind not in ('livrable', 'proposition', 'chiffrage')`,
          [d.affair.id],
        ),
      };
    },
  }),
  tool({
    name: 'chercher_dossier',
    label: 'Chercher dans le dossier du client',
    description: 'Recherche par le sens et par les mots dans les documents de cette consultation. Rend des passages avec leur document et leur page.',
    input: z.object({ question: z.string().trim().min(3).max(600), limite: z.number().int().min(1).max(12).default(6) }),
    async run(d, i) {
      return (await search(d.host, d.db, i.question, { kinds: ['document'], affairId: d.affair.id, limit: i.limite })).map(sourceOf);
    },
  }),
  tool({
    name: 'chercher_savoir',
    label: 'Chercher dans le savoir de l’entreprise',
    description: 'Recherche dans les offres publiées et leurs PDF, les réponses validées d’autres affaires, les enseignements et le vivier.',
    input: z.object({
      question: z.string().trim().min(3).max(600),
      sources: z
        .array(z.enum(['offre', 'reponse', 'connaissance', 'consultant']))
        .min(1)
        .default(['offre', 'reponse', 'connaissance']),
      limite: z.number().int().min(1).max(12).default(6),
      exigeant: z.boolean().default(false).describe('Vrai : seulement les passages nettement proches'),
    }),
    async run(d, i) {
      const user = await d.reader();
      if (!user) return [];
      return (
        await search(d.host, d.db, i.question, {
          user,
          shared: true,
          kinds: i.sources,
          exclude: d.affair.id,
          limit: i.limite * 2,
          floor: i.exigeant ? 0.62 : 0.3,
        })
      )
        .filter(
          (h) =>
            h.kind !== 'offre' || (isEvidence(h.place, h.text) && !h.part.startsWith('fiche/problems') && !h.part.startsWith('fiche/competences')),
        )
        .slice(0, i.limite)
        .map(sourceOf);
    },
  }),
  tool({
    name: 'lister_exigences',
    label: 'Lister les exigences',
    description: 'Exigences relevées, avec leur code, leur catégorie, leur obligation, leur statut et leur extrait d’origine.',
    input: z.object({
      categories: z.array(z.string()).max(22).optional(),
      obligation: z.enum(['obligatoire', 'souhaite', 'information']).optional(),
    }),
    async run(d, i) {
      return d.db.q(
        `select id, code, category, obligation, priority, nature, status, title, statement, topics, value, source_document, source_section, source_page, source_excerpt, source_verified from findings where affair_id = $1 and status <> 'rejete' and ($2::text[] is null or category = any($2::text[])) and ($3::text is null or obligation = $3) order by code`,
        [d.affair.id, i.categories ?? null, i.obligation ?? null],
      );
    },
  }),
  tool({
    name: 'lire_couverture',
    label: 'Mesurer la couverture des exigences',
    description: 'Pour chaque exigence : preuve dans nos offres, réponse rédigée ou non.',
    input: z.object({}),
    run: (d) => coverageOf(d.db, d.affair.id),
  }),
  tool({
    name: 'lire_engagements',
    label: 'Comparer les engagements',
    description: 'Niveaux de service demandés, face aux engagements chiffrés de nos offres publiées.',
    input: z.object({}),
    run: (d) => commitmentsOf(d.db, d.affair.id),
  }),
  tool({
    name: 'lire_competences',
    label: 'Comparer les compétences',
    description: 'Compétences et certifications demandées, avec les personnes qui les possèdent et leur disponibilité.',
    input: z.object({}),
    run: (d) => skillsOf(d.db, d.affair),
  }),
  tool({
    name: 'lire_offres',
    label: 'Lire les offres rapprochées',
    description: 'Offres du catalogue déjà rapprochées de cette affaire : score, preuves, écarts, décision.',
    input: z.object({}),
    run: (d) => matchesOf(d.db, d.affair.id),
  }),
  tool({
    name: 'lire_plan',
    label: 'Lire le plan de travail',
    description: 'Tâches, responsables, échéances, statuts, dépendances et livrables attendus.',
    input: z.object({}),
    async run(d) {
      return d.db.q(
        `select t.id, t.code, t.title, t.kind, t.gate, t.status, t.priority, t.start_on, t.due_on, t.effort_days, t.progress, t.skills, t.activity_id, a.name as activity, t.assignee_id, u.first_name || ' ' || u.last_name as assignee, t.blocked_reason, coalesce((select array_agg(p.code order by p.code) from task_dependencies x join tasks p on p.id = x.depends_on_id where x.task_id = t.id), '{}') as after, coalesce((select array_agg(f.code order by f.code) from task_findings x join findings f on f.id = x.finding_id where x.task_id = t.id), '{}') as requirements, coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'section', l.section, 'status', l.status, 'written', l.current_version > 0) order by l.position) from deliverables l where l.task_id = t.id), '[]') as deliverables from tasks t left join activities a on a.id = t.activity_id left join users u on u.id = t.assignee_id where t.affair_id = $1 and t.status <> 'annulee' order by t.position`,
        [d.affair.id],
      );
    },
  }),
  tool({
    name: 'lire_sante',
    label: 'Mesurer le retard et la marge',
    description: 'Projection du planning : fin prévue, marge avant la remise, tâches en retard ou qui bloquent la suite.',
    input: z.object({}),
    async run(d) {
      const plan = (await loadPlan(d.db, [d.affair.id])).get(d.affair.id)!,
        h = healthOf(
          d.affair,
          plan,
          await thresholds(d.db),
          (await pendingApprovals(d.db, [d.affair.id])).get(d.affair.id) ?? [],
          await peopleNames(d.db),
        );
      return {
        level: h.level,
        summary: h.summary,
        margin: h.margin,
        finish: h.finish,
        progress: h.progress,
        alerts: h.alerts,
        late: h.projection.late,
        blocking: h.projection.blocking,
      };
    },
  }),
  tool({
    name: 'lire_charge',
    label: 'Lire la charge des personnes',
    description: 'Jours d’avant-vente déjà prévus sur trois semaines pour chaque responsable de tâche.',
    input: z.object({}),
    async run(d) {
      const w = await workloads(d.db),
        names = await peopleNames(d.db);
      return [...w.values()].map((x) => ({ ...x, name: names.get(x.userId) })).sort((a, b) => b.rate - a.rate);
    },
  }),
  tool({
    name: 'trouver_personnes',
    label: 'Chercher qui peut prendre une tâche',
    description: 'Personnes les mieux placées selon les compétences, l’activité, la charge et la présence.',
    input: z.object({ tache: z.string().describe('Code de la tâche, par exemple T04') }),
    async run(d, i) {
      const t = await taskBy(d, i.tache);
      return suggestPeople(d.db, t);
    },
  }),
  tool({
    name: 'lire_manques',
    label: 'Chercher ce qui manque',
    description: 'Informations manquantes, conditions sans preuve, textes à compléter, du plus bloquant au plus accessoire.',
    input: z.object({}),
    run: (d) => missingOf(d.db, d.affair),
  }),
  tool({
    name: 'lire_livrable',
    label: 'Lire un livrable',
    description: 'Dernier texte enregistré d’un livrable de cette affaire.',
    input: z.object({ livrable: z.string() }),
    async run(d, i) {
      const l = await d.db.one<any>(
        `select l.id, l.title, l.section, l.status, t.code as task, v.content, v.version from deliverables l join tasks t on t.id = l.task_id left join deliverable_versions v on v.deliverable_id = l.id and v.version = l.current_version where l.id = $1 and l.affair_id = $2`,
        [i.livrable, d.affair.id],
      );
      if (!l) throw refused('Livrable inconnu.');
      return { ...l, content: truncate(l.content ?? '', 12_000) };
    },
  }),
  tool({
    name: 'noter',
    label: 'Laisser une note aux autres agents',
    description: 'Partage un constat utile aux agents qui passent après toi. Une phrase ou deux.',
    input: z.object({ sujet: z.string().trim().min(3).max(80), contenu: z.string().trim().min(10).max(2000) }),
    async run(d, i) {
      await d.note(i.sujet, i.contenu);
      return { note: 'enregistrée' };
    },
  }),

  /* ---------- Propositions ---------- */
  tool({
    name: 'proposer_question',
    label: 'Proposer une question au client',
    description: 'Question à poser au client sur un point ambigu, contradictoire ou absent du dossier. Rédigée pour être envoyée telle quelle.',
    agents: ['analyse', 'exigences', 'conformite'],
    input: z.object({
      texte: z.string().trim().min(12).max(1000),
      exigence: z.string().optional().describe('Code de l’exigence concernée'),
      motif: why,
    }),
    async run(d, i) {
      const f = i.exigence ? await byCode(d, i.exigence) : null;
      if (
        f &&
        (await d.db.one(`select 1 from client_questions where affair_id = $1 and finding_id = $2 and status <> 'abandonnee'`, [d.affair.id, f.id]))
      )
        return { statut: 'une question existe déjà sur ce point' };
      return {
        statut: await d.propose({
          kind: 'question',
          key: f ? `constat:${f.id}` : `texte:${i.texte.toLowerCase().replace(/\W+/g, ' ').slice(0, 80)}`,
          title: i.texte,
          detail: i.motif,
          act: { method: 'POST', path: `${d.path}/questions`, body: { text: i.texte, ...(f ? { findingId: f.id } : {}) } },
          sources: f ? [asSource(f)] : [],
        }),
      };
    },
  }),
  tool({
    name: 'proposer_exigence',
    label: 'Proposer une correction d’exigence',
    description: 'Corrige la qualification d’une exigence : catégorie, obligation, priorité, nature, intitulé ; ou l’écarte comme doublon.',
    agents: ['exigences', 'conformite'],
    input: z.object({
      code: z.string(),
      categorie: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]).optional(),
      obligation: z.enum(['obligatoire', 'souhaite', 'information']).optional(),
      priorite: priority.optional(),
      nature: z.enum(['fait', 'deduction', 'hypothese', 'recommandation', 'a_confirmer']).optional(),
      intitule: z.string().trim().min(3).max(160).optional(),
      doublon_de: z.string().optional(),
      motif: why,
    }),
    async run(d, i) {
      const f = await byCode(d, i.code);
      if (i.doublon_de) {
        const o = await byCode(d, i.doublon_de);
        if (o.id === f.id) throw refused('Une exigence n’est pas son propre doublon.');
        return {
          statut: await d.propose({
            kind: 'exigence',
            key: `doublon:${f.id}`,
            title: `Écarter ${f.code}, doublon de ${o.code}`,
            detail: i.motif,
            act: { method: 'POST', path: `${d.path}/constats/revue`, body: { ids: [f.id], status: 'rejete', note: `Doublon de ${o.code}` } },
            sources: [asSource(f), asSource(o)],
          }),
        };
      }
      const body = Object.fromEntries(
        Object.entries({ category: i.categorie, obligation: i.obligation, priority: i.priorite, nature: i.nature, title: i.intitule }).filter(
          ([k, v]) => v !== undefined && v !== f[k],
        ),
      );
      if (!Object.keys(body).length) throw refused('Rien ne change sur cette exigence.');
      if (body.nature === 'fait' && !f.sourceVerified) throw refused('Ce constat ne cite aucune phrase du dossier : il ne peut pas devenir un fait.');
      return {
        statut: await d.propose({
          kind: 'exigence',
          key: `constat:${f.id}:${Object.keys(body).sort().join('+')}`,
          title: `${f.code}, ${truncate(f.title, 90)}`,
          detail: i.motif,
          act: { method: 'PATCH', path: `${d.path}/constats/${f.id}`, body },
          sources: [asSource(f)],
          view: { avant: Object.fromEntries(Object.keys(body).map((k) => [k, f[k]])), apres: body },
        }),
      };
    },
  }),
  tool({
    name: 'proposer_risque',
    label: 'Proposer un risque',
    description: 'Risque ou incohérence à suivre dans le dossier. Formulé comme une déduction, jamais comme une exigence du client.',
    agents: ['competences', 'conformite', 'exigences', 'suivi'],
    input: z.object({
      titre: z.string().trim().min(6).max(160),
      enonce: z.string().trim().min(12).max(1500),
      priorite: priority.default('P2'),
      exigences: codes.default([]),
    }),
    async run(d, i) {
      const f = await Promise.all(i.exigences.slice(0, 8).map((c) => byCode(d, c)));
      return {
        statut: await d.propose({
          kind: 'risque',
          key: `risque:${i.titre.toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 90)}`,
          title: i.titre,
          detail: i.enonce,
          act: {
            method: 'POST',
            path: `${d.path}/constats`,
            body: {
              category: 'risque',
              nature: 'deduction',
              obligation: 'information',
              title: i.titre,
              statement: i.enonce,
              priority: i.priorite,
              reviewNote: `Relevé par l’agent « ${d.name} »`,
            },
          },
          sources: f.map(asSource),
        }),
      };
    },
  }),
  tool({
    name: 'proposer_offre',
    label: 'Proposer une offre',
    description: 'Recommande de mobiliser une offre rapprochée de l’affaire.',
    agents: ['offres'],
    input: z.object({ rapprochement: z.string().describe('Identifiant du rapprochement rendu par lire_offres'), motif: why }),
    async run(d, i) {
      const m = (await matchesOf(d.db, d.affair.id)).find((x) => x.id === i.rapprochement || x.offerId === i.rapprochement);
      if (!m) throw refused('Cette offre n’est pas rapprochée de l’affaire.');
      if (m.decision !== 'suggeree') return { statut: m.decision === 'retenue' ? 'déjà retenue' : 'déjà écartée' };
      return {
        statut: await d.propose({
          kind: 'offre',
          key: `offre:${m.offerId}`,
          title: `Mobiliser « ${m.name} »`,
          detail: i.motif,
          act: { method: 'PATCH', path: `${d.path}/offres/${m.id}`, body: { decision: 'retenue' } },
          confidence: m.score >= 60 ? 'haute' : m.score >= 40 ? 'moyenne' : 'basse',
          sources: m.coverage.slice(0, 5).map((c: any): Source => ({
            kind: 'offre',
            id: m.offerId,
            label: `${c.code}, ${c.title}`,
            place: c.evidence.place,
            page: c.evidence.page,
            excerpt: c.evidence.excerpt,
          })),
          view: {
            score: m.score,
            couvertes: m.coverage.filter((c: any) => c.level === 'couverte').length,
            partielles: m.coverage.filter((c: any) => c.level === 'partielle').length,
            ecarts: m.gaps.length,
          },
        }),
      };
    },
  }),
  tool({
    name: 'proposer_enseignement',
    label: 'Proposer un enseignement',
    description: 'Recommande de reprendre un enseignement d’une affaire passée.',
    agents: ['offres', 'conformite'],
    input: z.object({ suggestion: z.string().describe('Identifiant de la suggestion'), motif: why }),
    async run(d, i) {
      const u = await d.db.one<any>(
        `select u.id, u.decision, k.id as kid, k.title, k.body, k.source_label from knowledge_uses u join knowledge k on k.id = u.knowledge_id where u.id = $1 and u.affair_id = $2`,
        [i.suggestion, d.affair.id],
      );
      if (!u) throw refused('Suggestion inconnue.');
      if (u.decision !== 'suggeree') return { statut: 'déjà décidé' };
      return {
        statut: await d.propose({
          kind: 'enseignement',
          key: `connaissance:${u.kid}`,
          title: u.title,
          detail: i.motif,
          act: { method: 'POST', path: `${d.path}/connaissance/${u.id}`, body: { decision: 'retenue' } },
          sources: [{ kind: 'connaissance', id: u.kid, label: u.title, place: u.sourceLabel, excerpt: u.body }],
        }),
      };
    },
  }),
  tool({
    name: 'proposer_tache',
    label: 'Proposer une tâche',
    description: 'Ajoute une tâche au plan : intitulé, description, raison, échéance, compétences, livrable, dépendances et exigences traitées.',
    agents: ['plan', 'competences', 'conformite'],
    input: z.object({
      titre: z.string().trim().min(6).max(180),
      description: z.string().trim().max(3000).default(''),
      raison: z.string().trim().min(10).max(900),
      activite: z.string().optional().describe('Clé de l’activité'),
      responsable: z.string().optional().describe('Identifiant de la personne'),
      competences: z.array(z.string().max(60)).max(12).default([]),
      echeance: day.optional(),
      charge_jours: z.number().min(0.25).max(30).optional(),
      priorite: priority.default('P2'),
      livrable: z.string().trim().max(160).optional(),
      rubrique: z.enum(Object.keys(SECTIONS) as [Section, ...Section[]]).optional(),
      depend_de: codes.default([]),
      exigences: codes.default([]),
    }),
    async run(d, i) {
      const act = i.activite ? await d.db.one<any>(`select id, lead_id from activities where active and (key = $1 or id = $1)`, [i.activite]) : null;
      if (i.activite && !act) throw refused(`Activité inconnue : ${i.activite}`);
      const f = await Promise.all(i.exigences.map((c) => byCode(d, c))),
        after = await Promise.all(i.depend_de.map((c) => taskBy(d, c))),
        who = i.responsable ?? act?.leadId ?? d.affair.ownerId,
        limit = d.affair.dueAt ? addBusinessDays(dayOf(d.affair.dueAt), -1) : null;
      const due = i.echeance ?? addBusinessDays(today(), 5),
        dueOn = limit && limit >= today() ? minDay(due, limit) : due;
      return {
        statut: await d.propose({
          kind: 'tache',
          key: `tache:${i.titre.toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 90)}`,
          title: i.titre,
          detail: i.raison,
          act: {
            method: 'POST',
            path: `${d.path}/taches`,
            body: {
              title: i.titre,
              description: i.description,
              rationale: i.raison,
              priority: i.priorite,
              startOn: today() <= dueOn ? today() : dueOn,
              dueOn,
              effortDays: i.charge_jours ?? null,
              activityId: act?.id ?? null,
              assigneeId: who,
              skills: i.competences,
              findingIds: f.map((x) => x.id),
              dependsOn: after.map((x) => x.id),
              ...(i.livrable ? { deliverables: [{ title: i.livrable, section: i.rubrique ?? null }] } : {}),
            },
          },
          sources: f.slice(0, 8).map(asSource),
        }),
      };
    },
  }),
  tool({
    name: 'proposer_affectation',
    label: 'Proposer une affectation',
    description: 'Confie une tâche à la personne la mieux placée.',
    agents: ['competences', 'suivi'],
    input: z.object({ tache: z.string(), personne: z.string().describe('Identifiant de la personne'), motif: why }),
    async run(d, i) {
      const t = await taskBy(d, i.tache),
        u = await d.db.one<any>(`select id, first_name || ' ' || last_name as name from users where id = $1 and active`, [i.personne]);
      if (!u) throw refused('Personne inconnue.');
      if (t.assigneeId === u.id) return { statut: 'cette personne porte déjà la tâche' };
      const now = t.assigneeId ? (await peopleNames(d.db)).get(t.assigneeId) : null;
      return {
        statut: await d.propose({
          kind: 'affectation',
          key: `tache:${t.id}:${u.id}`,
          title: `${t.code}, ${truncate(t.title, 80)} : ${u.name}`,
          detail: i.motif,
          act: { method: 'PATCH', path: `${d.path}/taches/${t.id}`, body: { assigneeId: u.id } },
          sources: [
            { kind: 'tache', id: t.id, label: `${t.code}, ${t.title}` },
            { kind: 'personne', id: u.id, label: u.name },
          ],
          view: { avant: now, apres: u.name },
        }),
      };
    },
  }),
  tool({
    name: 'proposer_echeance',
    label: 'Proposer une nouvelle échéance',
    description: 'Déplace l’échéance d’une tâche. Sans tâche, propose de recaler tout le plan sur la date de remise.',
    agents: ['suivi'],
    input: z.object({ tache: z.string().optional(), echeance: day.optional(), motif: why }),
    async run(d, i) {
      if (!i.tache)
        return {
          statut: await d.propose({
            kind: 'echeance',
            key: `plan:${d.affair.dueAt}`,
            title: 'Recaler les tâches restantes sur la date de remise',
            detail: i.motif,
            act: { method: 'POST', path: `${d.path}/plan/recaler`, body: {} },
          }),
        };
      const t = await taskBy(d, i.tache);
      if (!i.echeance) throw refused('Indiquez la nouvelle échéance.');
      return {
        statut: await d.propose({
          kind: 'echeance',
          key: `tache:${t.id}:${i.echeance}`,
          title: `${t.code}, ${truncate(t.title, 80)} : ${formatDay(i.echeance)}`,
          detail: i.motif,
          act: {
            method: 'PATCH',
            path: `${d.path}/taches/${t.id}`,
            body: { dueOn: i.echeance, ...(t.startOn && t.startOn > i.echeance ? { startOn: i.echeance } : {}) },
          },
          sources: [{ kind: 'tache', id: t.id, label: `${t.code}, ${t.title}` }],
          view: { avant: t.dueOn, apres: i.echeance },
        }),
      };
    },
  }),
  tool({
    name: 'proposer_relance',
    label: 'Proposer une relance',
    description: 'Relance la personne qui porte une tâche en retard ou bloquée, avec un message court et factuel.',
    agents: ['suivi'],
    input: z.object({ tache: z.string(), message: z.string().trim().min(10).max(600) }),
    async run(d, i) {
      const t = await taskBy(d, i.tache);
      if (!t.assigneeId) throw refused('Cette tâche n’a pas de responsable.');
      const who = (await peopleNames(d.db)).get(t.assigneeId);
      return {
        statut: await d.propose({
          kind: 'relance',
          key: `tache:${t.id}:${today()}`,
          title: `Relancer ${who} : ${t.title}`,
          detail: i.message,
          act: { method: 'POST', path: `${d.path}/taches/${t.id}/relance`, body: { message: i.message } },
          sources: [
            {
              kind: 'tache',
              id: t.id,
              label: `${t.code}, ${t.title}`,
              excerpt: `${TASK_STATUSES[t.status as TaskStatus]}${t.dueOn ? `, échéance du ${formatDay(t.dueOn)}` : ''}`,
            },
          ],
        }),
      };
    },
  }),
  tool({
    name: 'proposer_contenu',
    label: 'Proposer un texte',
    description:
      'Premier texte d’un livrable, en Markdown. Il s’enregistre en brouillon après accord, sans être soumis. Un fait absent s’écrit [à compléter : …].',
    agents: ['redaction'],
    input: z.object({
      livrable: z.string(),
      texte: z.string().trim().min(80).max(30_000),
      motif: why,
      origine: z.enum(['claude', 'regles']).default('claude'),
    }),
    async run(d, i) {
      const l = await d.db.one<any>(
        `select l.id, l.title, l.current_version, t.id as task_id, t.code from deliverables l join tasks t on t.id = l.task_id where l.id = $1 and l.affair_id = $2`,
        [i.livrable, d.affair.id],
      );
      if (!l) throw refused('Livrable inconnu.');
      if (l.currentVersion > 0) return { statut: 'ce livrable a déjà un texte : il n’est pas remplacé' };
      return {
        statut: await d.propose({
          kind: 'contenu',
          key: `livrable:${l.id}`,
          title: `Premier texte : ${l.title}`,
          detail: i.motif,
          act: { method: 'POST', path: `${d.path}/livrables/${l.id}/versions`, body: { content: i.texte, submit: false, origin: i.origine } },
          sources: [{ kind: 'tache', id: l.taskId, label: `${l.code}, ${l.title}` }],
        }),
      };
    },
  }),
  tool({
    name: 'proposer_fiche',
    label: 'Proposer une mise à jour du dossier',
    description: 'Aligne une date de l’affaire sur celle qu’écrit le dossier du client.',
    agents: ['analyse'],
    input: z.object({ champ: z.enum(['dueAt', 'questionsDueOn', 'defenseOn']), valeur: z.string(), motif: why, exigence: z.string().optional() }),
    async run(d, i) {
      const f = i.exigence ? await byCode(d, i.exigence) : null,
        label = { dueAt: 'Date limite de remise', questionsDueOn: 'Limite des questions', defenseOn: 'Soutenance' }[i.champ];
      return {
        statut: await d.propose({
          kind: 'fiche',
          key: `${i.champ}:${i.valeur}`,
          title: `${label} : ${formatDay(dayOf(i.valeur), 'long')}`,
          detail: i.motif,
          confidence: 'haute',
          act: { method: 'PATCH', path: d.path, body: { [i.champ]: i.valeur } },
          sources: f ? [asSource(f)] : [],
          view: { avant: d.affair[i.champ] ?? null, apres: i.valeur },
        }),
      };
    },
  }),
];
export const TOOLBOX = new Map(TOOLS.map((t) => [t.name, t]));
/** Ce que chaque agent peut utiliser, pour l'écran d'administration. */
export const toolsOf = (k: AgentKey): { name: string; label: string; description: string; decides: boolean }[] =>
  TOOLS.filter((t) => !t.agents || t.agents.includes(k)).map((t) => ({
    name: t.name,
    label: t.label,
    description: t.description,
    decides: t.name.startsWith('proposer'),
  }));
