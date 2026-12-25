/** Poste de travail d'un agent : ses outils, le contexte laissé par les autres, ses étapes tracées et ses propositions en attente de décision. */
import type { z } from 'zod';
import { AGENTS, type AgentKey, type ProposalKind, type Source } from '@shared/agents.ts';
import { plural } from '@shared/format.ts';
import { truncate } from '@engine/text.ts';
import { loadPrincipal, type AffairRow, type Principal } from '../../kernel/access.ts';
import type { Host } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError } from '../../kernel/errors.ts';
import { findRoute, type Route } from '../../kernel/route.ts';

export type Affair = AffairRow & Record<string, any>;
/** Appel d'API qu'une proposition exécutera si quelqu'un l'accepte. */
export interface Act {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body: Record<string, unknown>;
}
export interface Draft {
  kind: ProposalKind;
  /** Identifie la proposition : la même n'est jamais faite deux fois. */ key: string;
  title: string;
  detail: string;
  act: Act;
  sources?: Source[];
  confidence?: 'haute' | 'moyenne' | 'basse';
  /** Ce qui s'affiche pour décider, quand l'appel ne suffit pas. */ view?: Record<string, unknown>;
}
export interface Note {
  agent: string;
  topic: string;
  content: string;
  createdAt: string;
}
export interface Tool<I = any> {
  name: string;
  label: string;
  description: string;
  input: z.ZodType<I>;
  /** Agents qui s'en servent. Vide : tous. */ agents?: AgentKey[];
  run(d: Desk, input: I): Promise<unknown>;
}
export class Stopped extends Error {
  constructor() {
    super('Mission arrêtée.');
  }
}

/** Les routes de l'application, connues une fois l'API assemblée : une proposition se contrôle avec le schéma de l'appel qu'elle fera. */
export const catalogue: { routes: Route[] } = { routes: [] };
export function checkAct(act: Act): void {
  const hit = findRoute(catalogue.routes, act.method, act.path);
  if (!hit) throw new AppError(400, 'proposition', 'Cette action n’existe pas.');
  const r = hit.route.body?.safeParse(act.body);
  if (r && !r.success)
    throw new AppError(
      400,
      'proposition',
      r.error.issues
        .slice(0, 4)
        .map((i) => `${i.path.join('.')} : ${i.message}`)
        .join(' ; '),
    );
}

/** Nombre de décisions qu'une mission peut demander à une personne. */
export const MAX_PROPOSALS = 25;
export class Desk {
  readonly db: Db;
  readonly path: string;
  proposed = 0;
  skipped = 0;
  capped = 0;
  tools = 0;
  private position = 0;
  private kept = new Set<string>();
  private asked?: Promise<Principal | undefined>;
  constructor(
    readonly host: Host,
    readonly affair: Affair,
    readonly agent: AgentKey | 'assistant',
    readonly runId: string,
    readonly userId: string | null,
    readonly instruction: string | null,
    private toolbox: Map<string, Tool>,
  ) {
    this.db = host.db;
    this.path = `/affaires/${affair.id}`;
  }

  /** Personne au nom de qui l'agent cherche hors de l'affaire : celle qui l'a lancé, sinon celle qui porte l'affaire. */
  reader(): Promise<Principal | undefined> {
    return (this.asked ??= loadPrincipal(this.db, this.userId ?? this.affair.ownerId).then((u) => u ?? loadPrincipal(this.db, this.affair.ownerId)));
  }
  /** Lève si quelqu'un a arrêté la mission. */
  async alive(): Promise<void> {
    // Rend la main entre deux outils : avec une base embarquée, une mission longue ne doit pas faire attendre l'écran, ni une demande d'arrêt.
    await new Promise((ok) => setTimeout(ok));
    if ((await this.db.one<any>(`select status from agent_runs where id = $1`, [this.runId]))?.status === 'annulee') throw new Stopped();
  }
  async step(kind: 'outil' | 'message' | 'proposition' | 'erreur', label: string, input?: unknown, output?: unknown, durationMs = 0): Promise<void> {
    await this.db.insert('agent_steps', {
      id: newId('ags'),
      runId: this.runId,
      position: this.position++,
      kind,
      label: truncate(label, 200),
      input: input === undefined ? null : input,
      output: output === undefined ? null : brief(output),
      durationMs,
    });
  }
  /** Appelle un outil et garde la trace de l'appel. Le même outil sert au moteur de règles et au modèle de langage. */
  async use<T = any>(name: string, input: object = {}): Promise<T> {
    const tool = this.toolbox.get(name);
    if (!tool) throw new AppError(400, 'outil', `Outil inconnu : ${name}`);
    const args = tool.input.safeParse(input);
    if (!args.success)
      throw new AppError(
        400,
        'outil',
        args.error.issues
          .slice(0, 4)
          .map((i) => `${i.path.join('.')} : ${i.message}`)
          .join(' ; '),
      );
    await this.alive();
    this.tools++;
    const at = Date.now();
    try {
      const out = await tool.run(this, args.data);
      await this.step('outil', tool.label, input, out, Date.now() - at);
      return out as T;
    } catch (e: any) {
      if (!(e instanceof Stopped)) await this.step('erreur', `${tool.label} : ${e?.message ?? e}`, input, undefined, Date.now() - at);
      throw e;
    }
  }
  /** Outils ouverts à cet agent. */
  available(): Tool[] {
    return [...this.toolbox.values()].filter((t) => !t.agents || t.agents.includes(this.agent as AgentKey));
  }
  /** Dépose une proposition. Rend ce qu'il en est : nouvelle, déjà en attente, ou déjà tranchée par quelqu'un. */
  async propose(p: Draft): Promise<string> {
    checkAct(p.act);
    // Au-delà, personne ne lit : les premières propositions, les plus importantes, comptent seules.
    if (this.proposed >= MAX_PROPOSALS) {
      this.capped++;
      return `limite de ${MAX_PROPOSALS} propositions atteinte pour cette mission`;
    }
    const same = await this.db.one<any>(
      `select id, status, run_id from agent_proposals where affair_id = $1 and kind = $2 and key = $3 order by created_at desc limit 1`,
      [this.affair.id, p.kind, p.key],
    );
    this.kept.add(`${p.kind}:${p.key}`);
    if (same && same.status !== 'perimee') {
      this.skipped++;
      if (same.status === 'proposee')
        await this.db.update('agent_proposals', same.id, {
          title: truncate(p.title, 200),
          detail: p.detail,
          payload: { act: p.act, view: p.view ?? null },
          sources: p.sources ?? [],
        });
      return same.status === 'proposee' ? 'déjà proposée' : same.status === 'acceptee' ? 'déjà acceptée' : 'déjà refusée';
    }
    await this.db.insert('agent_proposals', {
      id: newId('prp'),
      runId: this.runId,
      affairId: this.affair.id,
      agent: this.agent,
      kind: p.kind,
      key: p.key,
      title: truncate(p.title, 200),
      detail: p.detail,
      payload: { act: p.act, view: p.view ?? null },
      sources: p.sources ?? [],
      confidence: p.confidence ?? 'moyenne',
    });
    this.proposed++;
    await this.step('proposition', p.title, { type: p.kind });
    return 'proposée';
  }
  /** Ce que cet agent proposait avant et ne propose plus n'a plus lieu d'être. */
  async retire(): Promise<number> {
    const old = await this.db.q<any>(
        `select id, kind, key from agent_proposals where affair_id = $1 and agent = $2 and status = 'proposee' and run_id <> $3`,
        [this.affair.id, this.agent, this.runId],
      ),
      gone = old.filter((o) => !this.kept.has(`${o.kind}:${o.key}`));
    if (gone.length)
      await this.db.q(
        `update agent_proposals set status = 'perimee', decided_at = now(), decision_note = 'Le dossier a changé depuis' where id = any($1::text[])`,
        [gone.map((g) => g.id)],
      );
    return gone.length;
  }
  /** Laisse un résultat aux autres agents et aux personnes. Une seule note par sujet et par agent. */
  async note(topic: string, content: string, data?: unknown): Promise<void> {
    await this.db.q(`delete from agent_notes where affair_id = $1 and agent = $2 and topic = $3`, [this.affair.id, this.agent, topic]);
    await this.db.insert('agent_notes', {
      id: newId('nte'),
      affairId: this.affair.id,
      runId: this.runId,
      agent: this.agent,
      topic,
      content: truncate(content, 4000),
      data: data === undefined ? null : data,
    });
  }
  notes(): Promise<Note[]> {
    return this.db.q<Note>(`select agent, topic, content, created_at from agent_notes where affair_id = $1 and agent <> $2 order by created_at`, [
      this.affair.id,
      this.agent,
    ]);
  }
  get name(): string {
    return this.agent === 'assistant' ? 'Assistant' : AGENTS[this.agent].name;
  }
}
/** Garde un aperçu lisible d'un résultat volumineux : la trace explique, elle n'archive pas. */
function brief(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return truncate(v, 400);
  if (Array.isArray(v))
    return depth > 2
      ? `${v.length} éléments`
      : [...v.slice(0, 8).map((x) => brief(x, depth + 1)), ...(v.length > 8 ? [`… et ${plural(v.length - 8, 'autre')}`] : [])];
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .slice(0, 16)
        .map(([k, x]) => [k, brief(x, depth + 1)]),
    );
  return v;
}
