import { z } from 'zod';
import { AGENTS, AGENT_KEYS, PROPOSAL_KINDS, type AgentKey } from '@shared/agents.ts';
import { truncate } from '@engine/text.ts';
import { rightsOn, visibleSql } from '../../kernel/access.ts';
import { conflict, forbidden, invalid, notFound } from '../../kernel/errors.ts';
import { journal } from '../../kernel/journal.ts';
import { route, type Ctx, type Route } from '../../kernel/route.ts';
import { PERSON } from '../common.ts';
import { assistantRoutes } from './assistant.ts';
import type { Act } from './desk.ts';
import { agentSettings, launch, launchTeam } from './runner.ts';
import { toolsOf } from './tools.ts';

const feature = 'agents' as const,
  tag = 'Agents IA',
  use = { affaire: 'agent.utiliser' as const },
  key = z.enum(AGENT_KEYS as [AgentKey, ...AgentKey[]]);
const RUN = `r.id, r.parent_id, r.affair_id, r.agent, r.trigger, r.instruction, r.target, r.status, r.engine, r.model, r.summary, r.opinion, r.checks, r.stats, r.error, r.input_tokens, r.output_tokens, r.cost_usd, r.created_at, r.started_at, r.finished_at, ${PERSON('u', 'author')}`;
const PROPOSAL = `p.id, p.run_id, p.affair_id, p.agent, p.kind, p.title, p.detail, p.payload, p.sources, p.confidence, p.status, p.result, p.decision_note, p.created_at, p.decided_at, r.engine, ${PERSON('d', 'decider')}`;
/** Lire le dossier et bâtir le plan demandent le droit de piloter l'affaire. */
const mayLaunch = (c: Ctx<any, any>, agents: AgentKey[]) => {
  if (agents.some((a) => a === 'analyse' || a === 'plan') && !c.can('analyse.lancer'))
    throw forbidden('Lancer l’analyse ou le plan revient à la personne qui porte l’affaire.');
};
const seeCosts = (c: Ctx<any, any>, rows: any[]) =>
  c.user.permissions.has('agent.superviser') ? rows : rows.map(({ costUsd: _c, inputTokens: _i, outputTokens: _o, ...r }) => r);

const MADE: Record<string, string> = { risque: 'findings', question: 'client_questions', tache: 'tasks' };
/** Exécute l'appel gardé dans la proposition, avec les droits de la personne qui décide. */
async function decide(c: Ctx<any, any>, p: any, accept: boolean, note: string | null, changes: Record<string, unknown> | null): Promise<unknown> {
  if (p.status !== 'proposee')
    throw conflict(
      p.status === 'perimee' ? 'Cette proposition n’est plus d’actualité : le dossier a changé.' : 'Cette proposition est déjà décidée.',
    );
  const act = (p.payload as { act: Act }).act;
  let result: any = null;
  if (accept) result = (await c.call(act.method, act.path, { ...act.body, ...(changes ?? {}) })) ?? null;
  // Ce qu'un agent a écrit garde son origine après l'accord d'une personne.
  const made = MADE[p.kind];
  if (accept && made && result?.id) await c.db.update(made, result.id, { origin: 'agent' });
  await c.db.update('agent_proposals', p.id, {
    status: accept ? 'acceptee' : 'refusee',
    decidedBy: c.user.id,
    decidedAt: new Date().toISOString(),
    decisionNote: note,
    result,
    ...(changes && accept ? { payload: { ...p.payload, act: { ...act, body: { ...act.body, ...changes } }, changed: Object.keys(changes) } } : {}),
  });
  await journal(
    c.db,
    c.user,
    {
      action: accept ? 'accepter' : 'refuser',
      objectType: 'proposition_agent',
      objectId: p.id,
      affairId: p.affairId,
      summary: `${PROPOSAL_KINDS[p.kind as 'tache'].label} de « ${AGENTS[p.agent as AgentKey]?.name ?? 'l’assistant'} » ${accept ? 'acceptée' : 'refusée'} : ${truncate(p.title, 140)}`,
      details: { note, modifiee: changes ? Object.keys(changes) : [] },
    },
    c.requestId,
  );
  return result;
}
const proposalOf = async (c: Ctx<any, any>, id: string) => {
  const p = await c.db.one<any>(`select * from agent_proposals where id = $1 and affair_id = $2`, [id, c.affair.id]);
  if (!p) throw notFound('Proposition');
  return p;
};

export const agentRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/agents',
    tag,
    feature,
    summary: 'Agents disponibles, outils et état du modèle',
    access: { profil: ['agent.utiliser', 'agent.superviser'] },
    async handler(c) {
      const s = await agentSettings(c.db),
        ai = await c.host.ai.status(c.db, 'agents'),
        stats = new Map(
          (
            await c.db.q<any>(
              `select agent, count(*)::int as runs, count(*) filter (where status = 'echec')::int as failed, max(finished_at) as last_at from agent_runs where created_at > now() - interval '30 days' group by agent`,
            )
          ).map((x) => [x.agent, x]),
        );
      return {
        model: { ready: ai.ready, reason: ai.reason, name: ai.ready ? ai.model : null },
        agents: AGENT_KEYS.map((k) => ({
          key: k,
          ...AGENTS[k],
          enabled: !s.off.includes(k),
          tools: toolsOf(k),
          runs: stats.get(k)?.runs ?? 0,
          failed: stats.get(k)?.failed ?? 0,
          lastAt: stats.get(k)?.lastAt ?? null,
        })),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/agents',
    tag,
    feature,
    summary: 'Missions, propositions et contexte partagé d’une affaire',
    access: use,
    async handler(c) {
      const runs = await c.db.q<any>(
          `select ${RUN} from agent_runs r left join users u on u.id = r.created_by where r.affair_id = $1 order by r.created_at desc, r.id limit 80`,
          [c.affair.id],
        ),
        proposals = await c.db.q<any>(
          `select ${PROPOSAL} from agent_proposals p join agent_runs r on r.id = p.run_id left join users d on d.id = p.decided_by where p.affair_id = $1 and (p.status = 'proposee' or p.created_at > now() - interval '60 days') order by p.status = 'proposee' desc, coalesce(p.decided_at, p.created_at) desc limit 200`,
          [c.affair.id],
        );
      return {
        runs: seeCosts(c, runs),
        proposals,
        notes: await c.db.q(`select agent, topic, content, data, created_at from agent_notes where affair_id = $1 order by created_at desc`, [
          c.affair.id,
        ]),
        canDecide: c.can('agent.valider'),
        canLaunch: c.can('analyse.lancer'),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/agents',
    tag,
    feature,
    summary: 'Faire travailler plusieurs agents ensemble',
    access: use,
    body: z.object({ agents: z.array(key).max(8).default([]).describe('Vide : tous'), instruction: z.string().trim().max(2000).nullish() }),
    async handler(c) {
      mayLaunch(c, c.body.agents.length ? c.body.agents : AGENT_KEYS);
      return {
        id: await launchTeam(c.db, {
          affairId: c.affair.id,
          agents: c.body.agents,
          instruction: c.body.instruction ?? null,
          trigger: 'humain',
          userId: c.user.id,
        }),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/agents/:agent',
    tag,
    feature,
    summary: 'Confier une mission à un agent',
    access: use,
    body: z.object({ instruction: z.string().trim().max(2000).nullish(), target: z.string().nullish().describe('Livrable visé, pour le rédacteur') }),
    async handler(c) {
      const agent = c.params.agent as AgentKey;
      if (!(agent in AGENTS)) throw notFound('Agent');
      mayLaunch(c, [agent]);
      if (c.body.target && !(await c.db.one(`select 1 from deliverables where id = $1 and affair_id = $2`, [c.body.target, c.affair.id])))
        throw invalid('Livrable inconnu.');
      return {
        id: await launch(c.db, {
          affairId: c.affair.id,
          agent,
          instruction: c.body.instruction ?? null,
          target: c.body.target ?? null,
          trigger: 'humain',
          userId: c.user.id,
        }),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/agents/missions/:runId',
    tag,
    feature,
    summary: 'Déroulé d’une mission : étapes, outils, résultats',
    access: use,
    async handler(c) {
      const r = await c.db.one<any>(`select ${RUN} from agent_runs r left join users u on u.id = r.created_by where r.id = $1 and r.affair_id = $2`, [
        c.params.runId,
        c.affair.id,
      ]);
      if (!r) throw notFound('Mission');
      return {
        ...seeCosts(c, [r])[0],
        steps: await c.db.q(`select id, kind, label, input, output, duration_ms, at from agent_steps where run_id = $1 order by position`, [r.id]),
        children: seeCosts(
          c,
          await c.db.q<any>(
            `select ${RUN} from agent_runs r left join users u on u.id = r.created_by where r.parent_id = $1 order by r.created_at, r.id`,
            [r.id],
          ),
        ),
        calls: c.user.permissions.has('agent.superviser')
          ? await c.db.q(
              `select id, at, purpose, provider, model, input_tokens, cached_tokens, output_tokens, cost_usd, duration_ms, status, error from ai_calls where run_id = $1 order by at`,
              [r.id],
            )
          : [],
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/agents/missions/:runId/arret',
    tag,
    feature,
    summary: 'Arrêter une mission',
    access: use,
    async handler(c) {
      const r = await c.db.one<any>(`select id, status, agent from agent_runs where id = $1 and affair_id = $2`, [c.params.runId, c.affair.id]);
      if (!r) throw notFound('Mission');
      if (!['en_attente', 'en_cours'].includes(r.status)) throw conflict('Cette mission est terminée.');
      await c.db.q(
        `update agent_runs set status = 'annulee', finished_at = now() where (id = $1 or parent_id = $1) and status in ('en_attente', 'en_cours')`,
        [r.id],
      );
      await journal(
        c.db,
        c.user,
        { action: 'arreter', objectType: 'mission', objectId: r.id, affairId: c.affair.id, summary: 'Mission d’agent arrêtée' },
        c.requestId,
      );
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/agents/propositions/:proposalId/decision',
    tag,
    feature,
    summary: 'Accepter, modifier ou refuser une proposition d’agent',
    access: { affaire: 'agent.valider' },
    body: z.object({
      accept: z.boolean(),
      note: z.string().trim().max(600).nullish(),
      changes: z.record(z.string(), z.unknown()).nullish().describe('Champs de l’appel modifiés avant d’accepter'),
    }),
    handler: async (c) => ({
      result: await decide(c, await proposalOf(c, c.params.proposalId!), c.body.accept, c.body.note ?? null, c.body.changes ?? null),
    }),
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/agents/propositions/decisions',
    tag,
    feature,
    summary: 'Décider de plusieurs propositions',
    access: { affaire: 'agent.valider' },
    body: z.object({ ids: z.array(z.string()).min(1).max(100), accept: z.boolean(), note: z.string().trim().max(600).nullish() }),
    async handler(c) {
      let done = 0;
      const failed: { id: string; title: string; message: string }[] = [];
      // Chaque décision tient seule : une proposition devenue impossible n'empêche pas les autres.
      for (const id of c.body.ids) {
        const p = await proposalOf(c, id);
        try {
          await c.db.savepoint(() => decide(c, p, c.body.accept, c.body.note ?? null, null));
          done++;
        } catch (e: any) {
          failed.push({ id, title: p.title, message: e?.message ?? 'Échec' });
        }
      }
      return { done, failed };
    },
  }),
  route({
    method: 'GET',
    path: '/agents/propositions',
    tag,
    feature,
    summary: 'Propositions d’agents en attente, toutes affaires',
    access: { profil: 'agent.valider' },
    async handler(c) {
      const p: unknown[] = [],
        rows = await c.db.q<any>(
          `select ${PROPOSAL}, jsonb_build_object('id', a.id, 'reference', a.reference, 'name', a.name) as affair from agent_proposals p join agent_runs r on r.id = p.run_id join affairs a on a.id = p.affair_id left join users d on d.id = p.decided_by where p.status = 'proposee' and a.state = 'active' and ${visibleSql(c.user, p)} order by p.created_at desc limit 200`,
          p,
        ),
        rights = await rightsOn(c.db, c.user, [...new Set(rows.map((r) => r.affairId as string))]);
      return rows.filter((r) => rights.get(r.affairId)?.can('agent.valider'));
    },
  }),
  route({
    method: 'GET',
    path: '/agents/supervision',
    tag,
    feature,
    summary: 'Exécutions, consommation, erreurs et utilité des agents',
    access: { profil: 'agent.superviser' },
    query: z.object({ jours: z.coerce.number().int().min(1).max(365).default(30) }),
    async handler(c) {
      // Les comptes portent sur toute l'entreprise. Le détail d'une mission, lui, cite l'affaire et résume ce qu'elle a lu : chacun ne voit que les siennes.
      const n: unknown[] = [c.query.jours],
        own: unknown[] = [c.query.jours],
        since = `now() - make_interval(days => $1)`,
        status = await c.host.ai.status(c.db, 'agents'),
        seen = `(r.affair_id is null or ${visibleSql(c.user, own)})`;
      return {
        days: c.query.jours,
        budget: { spent: status.spentUsd, limit: status.budgetUsd, ready: status.ready, reason: status.reason },
        agents: await c.db.q(
          `select r.agent, count(*)::int as runs, count(*) filter (where r.status = 'terminee')::int as ok, count(*) filter (where r.status = 'echec')::int as failed, count(*) filter (where r.engine = 'modele')::int as with_model, avg(extract(epoch from r.finished_at - r.started_at)) filter (where r.finished_at is not null)::float8 as seconds, sum(r.input_tokens + r.output_tokens)::int as tokens, sum(r.cost_usd)::float8 as cost, (select count(*)::int from agent_proposals p where p.agent = r.agent and p.created_at > ${since}) as proposed, (select count(*)::int from agent_proposals p where p.agent = r.agent and p.created_at > ${since} and p.status = 'acceptee') as accepted, (select count(*)::int from agent_proposals p where p.agent = r.agent and p.created_at > ${since} and p.status = 'refusee') as refused from agent_runs r where r.created_at > ${since} and r.agent <> 'equipe' group by r.agent order by runs desc`,
          n,
        ),
        models: await c.db.q(
          `select coalesce(provider, 'Claude') as provider, model, purpose, count(*)::int as calls, count(*) filter (where status <> 'ok')::int as errors, sum(input_tokens)::int as input, sum(cached_tokens)::int as cached, sum(output_tokens)::int as output, sum(cost_usd)::float8 as cost, avg(duration_ms)::float8 as ms from ai_calls where at > ${since} group by 1, 2, 3 order by cost desc, calls desc`,
          n,
        ),
        daily: await c.db.q(
          `select d::date as day, (select count(*)::int from agent_runs r where r.agent <> 'equipe' and r.created_at >= d and r.created_at < d + interval '1 day') as runs, (select coalesce(sum(cost_usd), 0)::float8 from ai_calls x where x.at >= d and x.at < d + interval '1 day') as cost from generate_series(date_trunc('day', ${since}) + interval '1 day', date_trunc('day', now()), interval '1 day') d`,
          n,
        ),
        runs: await c.db.q(
          `select ${RUN}, a.reference from agent_runs r left join users u on u.id = r.created_by left join affairs a on a.id = r.affair_id where r.created_at > ${since} and r.agent <> 'equipe' and ${seen} order by r.created_at desc limit 60`,
          own,
        ),
        elsewhere: (await c.db.one<{ n: number }>(
          `select count(*)::int as n from agent_runs r left join affairs a on a.id = r.affair_id where r.created_at > ${since} and r.agent <> 'equipe' and not ${seen}`,
          own,
        ))!.n,
        errors: await c.db.q(
          `select * from (select r.finished_at as at, r.agent as place, case when ${seen} then r.error else 'Erreur sur une affaire qui ne vous est pas ouverte' end as message from agent_runs r left join affairs a on a.id = r.affair_id where r.error is not null and r.created_at > ${since} union all select x.at, coalesce(x.provider, 'Claude') || ', ' || x.model, x.error from ai_calls x where x.error is not null and x.at > ${since}) e order by at desc limit 40`,
          own,
        ),
      };
    },
  }),
  ...assistantRoutes,
];
