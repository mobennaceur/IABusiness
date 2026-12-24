/** Base de connaissance : recherche hybride, contrôle d'applicabilité, et retour d'expérience obligatoire. */
import { z } from 'zod';
import { KNOWLEDGE_KINDS, SERVICE_TYPES, type KnowledgeKind } from '@shared/domain.ts';
import { listFr, num, round } from '@shared/format.ts';
import { KNOWLEDGE_SYSTEM, knowledgeSchema, packed } from '@engine/ai/prompts.ts';
import { systemsIn, technologiesIn } from '@engine/analysis/rules.ts';
import { TOPICS, type Topic } from '@engine/analysis/lexicon.ts';
import { containment, normalize, stems, truncate } from '@engine/text.ts';
import { visibleSql, type Principal } from '../kernel/access.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { patchOf, route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { affairName } from './affairs.ts';
import { loadFindings, PERSON } from './common.ts';
import { completeGate } from './lifecycle.ts';
import { lessonsOf, missingAnswers, REX_FIELDS } from './rex-form.ts';
import { search } from './search.ts';

/** Le vocabulaire du métier rapproche des termes que les mots seuls séparent. */
const THESAURUS = [
  ['kubernetes', 'openshift', 'conteneur', 'k8s'],
  ['hors connexion', 'sans connexion', 'hors ligne', 'offline'],
  ['infogerance', 'mco', 'exploitation', 'maintien en condition'],
  ['reprise', 'migration', 'bascule'],
  ['sla', 'niveau de service', 'engagement', 'penalite'],
  ['formation', 'changement', 'accompagnement'],
  ['interface', 'integration', 'api', 'flux', 'echange'],
  ['pra', "reprise d'activite", 'rto', 'continuite'],
  ['predictif', 'machine learning', 'modele', 'prediction'],
  ['prise en charge', 'transition', 'sortant', 'transfert'],
  ['astreinte', 'couverture', '24'],
  ['chiffrage', 'estimation', 'charge', 'abaque'],
  ['hds', 'donnees de sante', 'sante'],
  ['terrain', 'mobile', 'technicien'],
];
export const expand = (q: string): string => {
  const n = normalize(q);
  return [n, ...THESAURUS.filter((g) => g.some((t) => n.includes(t))).flat()].join(' ');
};

export interface KnowledgeContext {
  serviceType?: string;
  sector?: string | null;
  technologies?: string[];
  topics?: string[];
  users?: number | null;
  applications?: number | null;
}
export interface Fit {
  score: number;
  reasons: string[];
  limits: string[];
}
/** Applicabilité à un dossier : points communs et différences, dits tous les deux. */
export function fitOf(k: KnowledgeContext, a: KnowledgeContext): Fit {
  const reasons: string[] = [],
    limits: string[] = [];
  let s = 0.35;
  if (k.serviceType && a.serviceType) {
    if (k.serviceType === a.serviceType) {
      s += 0.2;
      reasons.push(`même type d’offre (${(SERVICE_TYPES as any)[k.serviceType].toLowerCase()})`);
    } else {
      s -= 0.15;
      limits.push(`tiré d’une offre ${(SERVICE_TYPES as any)[k.serviceType].toLowerCase()}`);
    }
  }
  if (k.sector && a.sector) {
    if (normalize(k.sector) === normalize(a.sector)) {
      s += 0.12;
      reasons.push(`même secteur (${k.sector.toLowerCase()})`);
    } else limits.push(`secteur différent (${k.sector.toLowerCase()})`);
  }
  const tech = (k.technologies ?? []).filter((t) => (a.technologies ?? []).includes(t)),
    topics = (k.topics ?? []).filter((t) => (a.topics ?? []).includes(t));
  if (tech.length) {
    s += Math.min(0.2, tech.length * 0.08);
    reasons.push(`technologies communes : ${listFr(tech.slice(0, 3))}`);
  } else if (k.technologies?.length && a.technologies?.length) limits.push('environnement technique différent');
  if (topics.length) {
    s += Math.min(0.25, topics.length * 0.08);
    reasons.push(`sujets communs : ${listFr(topics.slice(0, 3).map((t) => TOPICS[t as Topic]?.label.toLowerCase() ?? t))}`);
  }
  for (const [key, label] of [
    ['users', 'utilisateurs'],
    ['applications', 'applications'],
  ] as const) {
    const x = k[key],
      y = a[key];
    if (x && y) {
      const r = Math.max(x, y) / Math.min(x, y);
      if (r > 3) {
        s -= 0.15;
        limits.push(`échelle différente : ${num(x)} ${label} contre ${num(y)} ici`);
      } else {
        s += 0.05;
        reasons.push(`échelle comparable (${num(x)} ${label})`);
      }
    }
  }
  return { score: round(Math.max(0, Math.min(1, s)), 2), reasons, limits };
}
export async function contextOf(db: Db, affairId: string): Promise<KnowledgeContext & { text: string }> {
  const a = await db.one<any>(
      `select a.service_type, a.name, a.summary, c.sector from affairs a join clients c on c.id = a.client_id where a.id = $1`,
      [affairId],
    ),
    f = await loadFindings(db, affairId),
    text = [a!.name, a!.summary ?? '', ...f.filter((x) => !['critere', 'planning'].includes(x.category)).map((x) => x.title)].join('. '),
    all = normalize(f.map((x) => x.statement).join(' '));
  const v = (d: string) => {
      const x = f.find((y) => y.value?.kind === 'volume' && y.value.driver === d);
      return x?.value?.kind === 'volume' ? x.value.value : null;
    },
    count = new Map<string, number>();
  for (const x of f) for (const t of x.topics.slice(0, 2)) count.set(t, (count.get(t) ?? 0) + 1);
  return {
    serviceType: a!.serviceType,
    sector: a!.sector,
    technologies: [...technologiesIn(all), ...systemsIn(all)],
    topics: [...count]
      .sort((p, q) => q[1] - p[1])
      .slice(0, 12)
      .map(([t]) => t),
    users: v('utilisateurs'),
    applications: v('applications'),
    text,
  };
}
/** Recherche plein texte française élargie par le thésaurus, puis classement par proximité de sens et applicabilité. */
export async function searchKnowledge(
  db: Db,
  q: string,
  o: { limit?: number; kinds?: string[]; context?: KnowledgeContext; user?: Principal; exclude?: string },
): Promise<any[]> {
  const terms = [...new Set(stems(expand(q)))].slice(0, 60);
  if (!terms.length) return [];
  const p: unknown[] = [
    terms
      .map((t) => `${t.replace(/[^a-z0-9]/g, '')}:*`)
      .filter((t) => t.length > 3)
      .join(' | '),
    o.kinds?.length ? o.kinds : null,
    o.exclude ?? null,
  ];
  // Un enseignement restreint n'est visible que si l'affaire d'origine l'est aussi.
  const guard = o.user
    ? `and (k.confidentiality = 'standard' or exists (select 1 from affairs a where a.id = k.affair_id and ${visibleSql(o.user, p)}))`
    : `and k.confidentiality = 'standard'`;
  const rows = await db.q<any>(
      `select k.*, ts_rank_cd(k.tsv, to_tsquery('french', $1)) as rank from knowledge k where k.status = 'publie' and k.tsv @@ to_tsquery('french', $1) and ($2::text[] is null or k.kind = any($2::text[])) and ($3::text is null or k.affair_id is distinct from $3) ${guard} order by rank desc limit 80`,
      p,
    ),
    query = stems(q),
    wide = new Set(terms);
  return rows
    .map((r) => {
      const own = new Set(stems(`${r.title} ${r.body} ${r.tags.join(' ')}`)),
        near = containment(query.slice(0, 40), own) * 0.55 + containment([...own], wide) * 0.45,
        fit = o.context ? fitOf(r.context, o.context) : null;
      const { tsv: _t, searchText: _s, rank: _r, ...k } = r;
      return { ...k, score: round(fit ? near * 0.45 + fit.score * 0.55 : near, 3), fit };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, o.limit ?? 20);
}
/** Enseignements retenus par l'équipe : ils alimentent le plan de travail, le chiffrage et l'audit de l'affaire. */
export const retainedLessons = (db: Db, affairId: string): Promise<{ id: string; title: string; content: string; category: string | null }[]> =>
  db.q(
    `select k.id, k.title, k.body as content, k.kind as category from knowledge_uses u join knowledge k on k.id = u.knowledge_id where u.affair_id = $1 and u.decision = 'retenue' order by u.score desc limit 12`,
    [affairId],
  );
/** Propose à une affaire les enseignements qui la concernent. Une décision déjà prise n'est pas remise en question. */
export async function suggestKnowledge(host: Host, affairId: string): Promise<number> {
  const db = host.db,
    ctx = await contextOf(db, affairId);
  let found = (await searchKnowledge(db, truncate(ctx.text, 6000), { limit: 40, context: ctx, exclude: affairId })).filter(
    (k) => k.fit.score >= 0.45,
  );
  // Une seule affaire ne doit pas occuper toute la liste : quatre enseignements au plus par origine.
  const from = new Map<string, number>();
  found = found
    .filter((k) => {
      const o = k.affairId ?? k.id,
        n = (from.get(o) ?? 0) + 1;
      from.set(o, n);
      return n <= 4;
    })
    .slice(0, 14);
  if (found.length && (await host.ai.status(db)).ready) {
    try {
      const { data } = await host.ai.run(db, {
        purpose: 'connaissance',
        system: KNOWLEDGE_SYSTEM,
        schema: knowledgeSchema,
        affairId,
        effort: 'low',
        maxTokens: 8000,
        prompt: `<dossier>${packed({ ...ctx, text: truncate(ctx.text, 5000) })}</dossier>\n<enseignements>${packed(found.map((k) => ({ id: k.id, titre: k.title, texte: k.body, origine: k.sourceLabel, contexte: k.context })))}</enseignements>`,
      });
      const by = new Map(data.avis.map((x) => [x.id, x]));
      found = found
        .filter((k) => by.get(k.id)?.applicable !== false)
        .map((k) => {
          const x = by.get(k.id);
          return x ? { ...k, fit: { ...k.fit, reasons: [x.pourquoi], limits: x.limite ? [x.limite] : k.fit.limits, by: 'claude' } } : k;
        });
    } catch (e: any) {
      console.warn('[connaissance]', e?.message);
    }
  }
  await db.q(`delete from knowledge_uses where affair_id = $1 and decision = 'suggeree'`, [affairId]);
  for (const k of found.slice(0, 8))
    await db.q(
      `insert into knowledge_uses (id, knowledge_id, affair_id, score, fit) values ($1, $2, $3, $4, $5) on conflict (knowledge_id, affair_id) do nothing`,
      [newId('use'), k.id, affairId, k.score, JSON.stringify(k.fit)],
    );
  return found.length;
}

/** Transforme un REX validé en enseignements réutilisables, reliés à leur affaire. */
async function publishRex(c: Ctx, answers: Record<string, unknown>): Promise<number> {
  const a = await affairName(c.db, c.affair.id),
    { text: _t, ...context } = await contextOf(c.db, c.affair.id),
    rows: any[] = [];
  await c.db.q(
    `delete from knowledge where affair_id = $1 and tags @> array['rex'] and not exists (select 1 from knowledge_uses u where u.knowledge_id = knowledge.id and u.decision = 'retenue')`,
    [c.affair.id],
  );
  // Un enseignement déjà retenu dans une autre affaire reste en place : il ne se publie pas une seconde fois.
  const kept = new Set(
    (await c.db.q<any>(`select body from knowledge where affair_id = $1 and tags @> array['rex']`, [c.affair.id])).map((k) => normalize(k.body)),
  );
  for (const { kind, title, body } of lessonsOf(answers, c.affair.outcome ?? null)) {
    if (kept.has(normalize(body))) continue;
    rows.push({
      id: newId('cns'),
      kind,
      title,
      body,
      tags: ['rex', ...(context.technologies ?? []).slice(0, 5)],
      context,
      affairId: c.affair.id,
      sourceLabel: `REX ${a.reference}, ${a.clientName}`,
      divisionId: a.divisionId,
      confidentiality: c.affair.confidentiality,
      searchText: normalize(`${title} ${body} ${(context.technologies ?? []).join(' ')} ${context.sector ?? ''}`),
      createdBy: c.user.id,
    });
  }
  await c.db.insert('knowledge', rows);
  return rows.length + kept.size;
}

const kinds = Object.keys(KNOWLEDGE_KINDS) as [KnowledgeKind, ...KnowledgeKind[]];
export const knowledgeRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/connaissance',
    tag: 'Connaissance',
    summary: 'Rechercher dans la base de connaissance',
    access: { profil: 'connaissance.voir' },
    query: z.object({ q: z.string().optional(), type: z.string().optional(), statut: z.enum(['publie', 'propose', 'archive']).optional() }),
    async handler(c) {
      if (c.query.q?.trim()) {
        // Le sens d'abord, puis les mots : un enseignement ajouté à l'instant n'est pas encore indexé, il se trouve par ses termes.
        const near = await search(c.host, c.db, c.query.q, { kinds: ['connaissance'], limit: 40, user: c.user }),
          words = await searchKnowledge(c.db, c.query.q, { limit: 40, kinds: c.query.type ? [c.query.type] : undefined, user: c.user }),
          rows = new Map(
            (
              await c.db.q<any>(
                `select k.*, (select count(*)::int from knowledge_uses u where u.knowledge_id = k.id and u.decision = 'retenue') as uses from knowledge k where k.id = any($1::text[]) and k.status = 'publie' and ($2::text is null or k.kind = $2)`,
                [near.map((h) => h.refId), c.query.type ?? null],
              )
            ).map(({ tsv: _t, searchText: _s, ...k }) => [k.id as string, k]),
          );
        return [
          ...near.flatMap((h) => {
            const k = rows.get(h.refId);
            return k ? [{ ...k, score: round(h.score, 3) }] : [];
          }),
          ...words.filter((k) => !near.some((h) => h.refId === k.id)),
        ].slice(0, 40);
      }
      const p: unknown[] = [c.query.type ?? null, c.user.permissions.has('connaissance.gerer') ? (c.query.statut ?? 'publie') : 'publie'],
        v = visibleSql(c.user, p);
      return (
        await c.db.q<any>(
          `select k.*, (select count(*)::int from knowledge_uses u where u.knowledge_id = k.id and u.decision = 'retenue') as uses from knowledge k where ($1::text is null or k.kind = $1) and k.status = $2 and (k.confidentiality = 'standard' or exists (select 1 from affairs a where a.id = k.affair_id and ${v})) order by k.created_at desc limit 200`,
          p,
        )
      ).map(({ tsv: _t, searchText: _s, ...k }) => k);
    },
  }),
  route({
    method: 'POST',
    path: '/connaissance',
    tag: 'Connaissance',
    summary: 'Ajouter un enseignement',
    access: { profil: 'connaissance.gerer' },
    body: z.object({
      kind: z.enum(kinds),
      title: z.string().trim().min(5).max(140),
      body: z.string().trim().min(10).max(4000),
      tags: z.array(z.string().trim().max(40)).max(12).default([]),
      sourceLabel: z.string().trim().min(3, 'source attendue').max(160),
    }),
    async handler(c) {
      const id = newId('cns');
      await c.db.insert('knowledge', {
        ...c.body,
        id,
        context: { technologies: technologiesIn(normalize(c.body.body)) },
        searchText: normalize(`${c.body.title} ${c.body.body} ${c.body.tags.join(' ')}`),
        createdBy: c.user.id,
      });
      await journal(
        c.db,
        c.user,
        { action: 'creer', objectType: 'connaissance', objectId: id, summary: `Enseignement ajouté : ${c.body.title}` },
        c.requestId,
      );
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/connaissance/:id',
    tag: 'Connaissance',
    summary: 'Modifier ou archiver un enseignement',
    access: { profil: 'connaissance.gerer' },
    body: z
      .object({
        title: z.string().trim().min(5).max(140),
        body: z.string().trim().min(10).max(4000),
        status: z.enum(['publie', 'propose', 'archive']),
        kind: z.enum(kinds),
      })
      .partial(),
    async handler(c) {
      const k = await c.db.one<any>(`select * from knowledge where id = $1`, [c.params.id]),
        b = patchOf(c);
      if (!k) throw notFound('Enseignement');
      await c.db.update('knowledge', k.id, { ...b, searchText: normalize(`${b.title ?? k.title} ${b.body ?? k.body} ${k.tags.join(' ')}`) });
      await journal(
        c.db,
        c.user,
        { action: 'modifier', objectType: 'connaissance', objectId: k.id, summary: `Enseignement modifié : ${k.title}`, details: b },
        c.requestId,
      );
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/connaissance',
    tag: 'Connaissance',
    summary: 'Enseignements proposés pour l’affaire',
    access: { affaire: 'lecture' },
    handler: (c) =>
      c.db.q(
        `select u.id, u.score, u.fit, u.decision, u.reason, u.decided_at, ${PERSON('d', 'decider')}, k.id as knowledge_id, k.kind, k.title, k.body, k.source_label, k.affair_id as source_affair_id from knowledge_uses u join knowledge k on k.id = u.knowledge_id left join users d on d.id = u.decided_by where u.affair_id = $1 and k.confidentiality = 'standard' order by u.decision = 'ecartee', u.score desc`,
        [c.affair.id],
      ),
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/connaissance/:useId',
    tag: 'Connaissance',
    summary: 'Retenir ou écarter un enseignement',
    access: { affaire: ['analyse.revoir', 'affaire.modifier'] },
    body: z.object({ decision: z.enum(['retenue', 'ecartee', 'suggeree']), reason: z.string().trim().max(500).optional() }),
    async handler(c) {
      if (c.body.decision === 'ecartee' && !c.body.reason) throw invalid('Indiquez pourquoi cet enseignement ne s’applique pas.');
      const n = await c.db.update(
        'knowledge_uses',
        { id: c.params.useId, affairId: c.affair.id },
        { decision: c.body.decision, reason: c.body.reason ?? null, decidedBy: c.user.id, decidedAt: new Date().toISOString() },
      );
      if (!n) throw notFound('Suggestion');
      await journal(
        c.db,
        c.user,
        {
          action: 'connaissance',
          objectType: 'connaissance',
          objectId: c.params.useId,
          affairId: c.affair.id,
          summary: `Enseignement ${c.body.decision === 'retenue' ? 'retenu' : c.body.decision === 'ecartee' ? 'écarté' : 'remis en suggestion'} : ${truncate((await c.db.one<any>(`select k.title from knowledge_uses u join knowledge k on k.id = u.knowledge_id where u.id = $1`, [c.params.useId]))?.title ?? '', 120)}`,
          details: c.body,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/rex',
    tag: 'REX',
    summary: 'Lire le retour d’expérience',
    access: { affaire: 'lecture' },
    async handler(c) {
      const r = await c.db.one<any>(
          `select r.*, ${PERSON('u', 'author')} from retrospectives r left join users u on u.id = r.completed_by where r.affair_id = $1`,
          [c.affair.id],
        ),
        t = await c.db.one<any>(
          `select coalesce(sum(effort_days), 0)::float8 as estimated, coalesce(sum(spent_days), 0)::float8 as actual from tasks where affair_id = $1 and status <> 'annulee'`,
          [c.affair.id],
        );
      return {
        fields: REX_FIELDS,
        answers: r?.answers ?? {},
        completedAt: r?.completedAt ?? null,
        author: r?.author ?? null,
        missing: missingAnswers(r?.answers ?? {}),
        bid: t,
        published: (await c.db.one<any>(`select count(*)::int as n from knowledge where affair_id = $1`, [c.affair.id]))!.n,
      };
    },
  }),
  route({
    method: 'PUT',
    path: '/affaires/:affairId/rex',
    tag: 'REX',
    summary: 'Enregistrer ou valider le retour d’expérience',
    access: { affaire: 'rex.saisir' },
    body: z.object({ answers: z.record(z.string(), z.union([z.string().max(6000), z.number()])), complete: z.boolean().default(false) }),
    async handler(c) {
      if (!['rex', 'resultat'].includes(c.affair.stage)) throw conflict('Le retour d’expérience se saisit après le résultat de la consultation.');
      const known = new Set(REX_FIELDS.map((f) => f.key)),
        answers = Object.fromEntries(Object.entries(c.body.answers).filter(([k]) => known.has(k))),
        missing = missingAnswers(answers);
      if (c.body.complete && missing.length) throw invalid(`À compléter avant validation : ${missing.join(', ')}.`, missing);
      const now = new Date().toISOString(),
        bid = (await c.db.one<any>(
          `select nullif(sum(effort_days), 0)::float8 as estimated, nullif(sum(spent_days), 0)::float8 as actual from tasks where affair_id = $1 and status <> 'annulee'`,
          [c.affair.id],
        ))!,
        done = c.body.complete
          ? { completedAt: now, completedBy: c.user.id, estimatedDays: bid.estimated, actualDays: bid.actual }
          : { completedAt: null, completedBy: null };
      if (await c.db.one(`select 1 from retrospectives where affair_id = $1`, [c.affair.id]))
        await c.db.update('retrospectives', { affairId: c.affair.id }, { answers, updatedAt: now, ...done });
      else await c.db.insert('retrospectives', { affairId: c.affair.id, answers, ...done });
      const published = c.body.complete ? await publishRex(c, answers) : 0;
      if (c.body.complete) await completeGate(c.db, c.affair.id, 'rex', c.user.id);
      await journal(
        c.db,
        c.user,
        {
          action: c.body.complete ? 'valider' : 'enregistrer',
          objectType: 'rex',
          objectId: c.affair.id,
          affairId: c.affair.id,
          summary: c.body.complete ? `REX validé, ${published} enseignements publiés` : 'REX enregistré',
        },
        c.requestId,
      );
      return { published, missing };
    },
  }),
];
