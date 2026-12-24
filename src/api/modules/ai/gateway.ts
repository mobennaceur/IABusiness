/** Passerelle unique vers les modèles de langage : choix du fournisseur et du modèle, plafond de dépense, traçabilité, sorties structurées validées. Aucun autre module n'appelle une API de modèle. */
import type { z } from 'zod';
import { MODEL_PRICES, PURPOSES, type Purpose } from '@shared/models.ts';
import { dropNulls, strictSchema } from '@engine/ai/schema.ts';
import { PROMPT_VERSION } from '@engine/ai/prompts.ts';
import type { Core, Host } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError } from '../../kernel/errors.ts';
import { FatalJobError } from '../../kernel/jobs.ts';
import { anthropic, explain, openaiCompatible, type LlmMessage, type LlmProvider, type LlmReply, type ToolSpec } from './providers.ts';

export { PURPOSES, type Purpose };
/** `routes` : fournisseur de l'entreprise choisi pour un usage. Sans choix, le modèle de `models` part chez le fournisseur du serveur. */
export interface AiSettings {
  enabled: boolean;
  monthlyBudgetUsd: number;
  models: Partial<Record<Purpose, string>>;
  prices: Record<string, [number, number]>;
  routes?: Partial<Record<Purpose, { provider: string; model: string }>>;
  embeddings?: { provider: string; model: string } | null;
}
export interface AiRequest<T> {
  purpose: Purpose;
  system: string;
  /** Matière volumineuse, mise en cache entre deux appels. */ context?: string;
  prompt: string;
  schema: z.ZodType<T>;
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
  affairId?: string | null;
  userId?: string | null;
  runId?: string | null;
}
export type AiSource = 'serveur' | 'session' | 'entreprise';
export interface AiStatus {
  ready: boolean;
  reason: string | null;
  source: AiSource | null;
  spentUsd: number;
  /** Plafond appliqué : le plus bas de celui de l'entreprise et de celui de l'exploitant. */ budgetUsd: number;
  settings: AiSettings;
  model: string | null;
}
export interface ProviderModel {
  id: string;
  /** Prix en dollars par million de jetons. */ input: number;
  output: number;
  embeddings?: boolean;
}
interface Way {
  provider: LlmProvider;
  model: string;
  prices: [number, number];
  source: AiSource;
}

/** Modèles dont la lecture de cache est facturée 5 % du prix d'entrée au lieu de 10 % (tarif public relevé en décembre 2026). */
const CHEAP_CACHE = /^claude-(opus|sonnet)-5-6/;
export class AiUnavailable extends AppError {
  constructor(message: string) {
    super(503, 'ia_indisponible', message);
  }
}

export class AiGateway {
  private sessionKey: string | null = null;
  private core: Pick<Core, 'vault' | 'net'> | null = null;
  constructor(
    private serverKey: string | null,
    private browser: boolean,
    private options: { baseURL?: string; fetch?: typeof fetch } = {},
  ) {}
  /** Coffre et sortie réseau de l'hôte, pour les fournisseurs propres à une entreprise. */
  attach(core: Pick<Core, 'vault' | 'net'>): void {
    this.core = core;
  }

  /** Clé saisie par l'utilisateur en mode autonome : gardée en mémoire, jamais écrite. */
  setSessionKey(key: string | null): void {
    this.sessionKey = key?.trim() || null;
  }
  get source(): AiSource | null {
    return this.serverKey ? 'serveur' : this.sessionKey ? 'session' : null;
  }

  async settings(db: Db): Promise<AiSettings> {
    return (await db.one<{ value: AiSettings }>(`select value from settings where key = 'ia'`))!.value;
  }
  async spent(db: Db): Promise<number> {
    return (await db.one<{ n: number }>(`select coalesce(sum(cost_usd), 0)::float8 as n from ai_calls where at >= date_trunc('month', now())`))!.n;
  }
  /** Ouvre un fournisseur déclaré par l'entreprise. */
  async open(p: { name: string; kind: string; baseUrl: string | null; apiVersion: string | null; secret: string | null }): Promise<LlmProvider> {
    const key = p.secret ? await this.core!.vault.open(p.secret) : null,
      net = this.core!.net;
    if (p.kind === 'anthropic')
      return anthropic({ key: key ?? '', name: p.name, browser: this.browser, fetch: net, ...(p.baseUrl ? { baseURL: p.baseUrl } : {}) });
    if (!p.baseUrl) throw new AppError(409, 'ia_erreur', `L’adresse du fournisseur « ${p.name} » n’est pas renseignée.`);
    return openaiCompatible({ key, baseURL: p.baseUrl, fetch: net, name: p.name, azure: p.kind === 'azure' ? (p.apiVersion ?? '2024-10-21') : null });
  }
  /** Fournisseur et modèle pour un usage : celui de l'entreprise s'il est réglé, sinon celui du serveur. */
  private async way(db: Db, purpose: Purpose, settings: AiSettings): Promise<Way | null> {
    const chosen = settings.routes?.[purpose];
    if (chosen && this.core) {
      const p = await db.one<any>(`select * from ai_providers where id = $1 and active`, [chosen.provider]);
      if (p) {
        const m = (p.models as ProviderModel[]).find((x) => x.id === chosen.model);
        return { provider: await this.open(p), model: chosen.model, prices: [m?.input ?? 0, m?.output ?? 0], source: 'entreprise' };
      }
    }
    const key = this.serverKey ?? this.sessionKey,
      model = settings.models[purpose] ?? settings.models.analyse ?? 'claude-opus-5-6',
      set = settings.prices[model] ?? [0, 0],
      list = this.serverKey ? (MODEL_PRICES[model] ?? [0, 0]) : [0, 0];
    // La clé du serveur se paie au prix public : un prix saisi plus bas ferait passer sous le plafond une dépense bien réelle.
    return key
      ? {
          provider: anthropic({ key, browser: this.browser, ...this.options }),
          model,
          prices: [Math.max(set[0], list[0]!), Math.max(set[1], list[1]!)],
          source: this.source!,
        }
      : null;
  }
  /** Dépense du mois, plafond appliqué, et raison qui arrête tout appel : interrupteur de l'entreprise, son budget, ou la limite de l'exploitant. */
  private async margin(db: Db, settings: AiSettings): Promise<{ spentUsd: number; budgetUsd: number; halt: string | null }> {
    const spentUsd = await this.spent(db),
      cap = (await db.one<{ n: number | null }>(`select plafond($1, 'iaUsdMois') as n`, [db.tenant]))?.n ?? Infinity,
      budgetUsd = Math.min(settings.monthlyBudgetUsd, cap);
    return {
      spentUsd,
      budgetUsd,
      halt: !settings.enabled
        ? 'L’usage de l’IA est désactivé en administration.'
        : spentUsd < budgetUsd
          ? null
          : cap < settings.monthlyBudgetUsd
            ? 'La limite mensuelle de dépense d’IA de votre abonnement est atteinte.'
            : 'Le budget mensuel d’IA est atteint.',
    };
  }
  /** Raison qui met en pause les appels d'un service de vecteurs, s'il y en a une. */
  async paused(db: Db): Promise<string | null> {
    return (await this.margin(db, await this.settings(db))).halt;
  }
  /** Vecteurs demandés à un service externe : même interrupteur, même plafond et même journal que les autres appels. */
  async embed(
    db: Db,
    p: { name: string; kind: string; baseUrl: string | null; apiVersion: string | null; secret: string | null; models: ProviderModel[] },
    model: string,
    texts: string[],
  ): Promise<number[][]> {
    const halt = await this.paused(db);
    if (halt) throw new AiUnavailable(halt);
    const provider = await this.open(p),
      started = Date.now();
    if (!provider.embed) throw new AppError(409, 'ia_erreur', `« ${p.name} » ne propose pas de vecteurs.`);
    const write = (x: Record<string, unknown>) =>
      db.insert('ai_calls', {
        id: newId('ia'),
        provider: provider.name,
        purpose: 'recherche',
        model,
        promptVersion: 'vecteurs',
        durationMs: Date.now() - started,
        ...x,
      });
    try {
      const r = await provider.embed(texts, model);
      await write({
        inputTokens: r.tokens,
        cachedTokens: 0,
        outputTokens: 0,
        costUsd: (r.tokens * (p.models.find((m) => m.id === model)?.input ?? 0)) / 1e6,
        status: 'ok',
        requestId: r.requestId,
      });
      return r.vectors;
    } catch (e) {
      const known = e instanceof AppError ? e : explain(e, p.name);
      await write({ status: 'erreur', error: known.message });
      throw known;
    }
  }
  async status(db: Db, purpose: Purpose = 'analyse'): Promise<AiStatus> {
    const settings = await this.settings(db),
      { spentUsd, budgetUsd, halt } = await this.margin(db, settings),
      way = settings.enabled ? await this.way(db, purpose, settings).catch(() => null) : null;
    const reason = !settings.enabled
      ? halt
      : !way
        ? this.browser
          ? 'Aucune clé d’API Claude n’est renseignée pour cette session.'
          : 'Aucun modèle n’est branché : ajoutez un fournisseur en administration, ou définissez ANTHROPIC_API_KEY sur le serveur.'
        : halt;
    return { ready: !reason, reason, source: way?.source ?? this.source, spentUsd, budgetUsd, settings, model: way?.model ?? null };
  }

  /** Un échange avec le modèle, compté et tracé. `converse` rend la réponse telle quelle ; `run` impose une forme et la contrôle. */
  async converse(
    db: Db,
    r: {
      purpose: Purpose;
      system: string;
      messages: LlmMessage[];
      tools?: ToolSpec[];
      schema?: object;
      effort?: 'low' | 'medium' | 'high';
      maxTokens?: number;
      affairId?: string | null;
      userId?: string | null;
      runId?: string | null;
    },
  ): Promise<{ reply: LlmReply; model: string; costUsd: number; log(status: string, error?: string): Promise<void> }> {
    const status = await this.status(db, r.purpose);
    if (status.reason) throw new AiUnavailable(status.reason);
    const {
        provider,
        model,
        prices: [pin, pout],
      } = (await this.way(db, r.purpose, status.settings))!,
      started = Date.now(),
      id = newId('ia');
    const write = (x: Record<string, unknown>) =>
      db.insert('ai_calls', {
        id,
        userId: r.userId ?? null,
        affairId: r.affairId ?? null,
        runId: r.runId ?? null,
        provider: provider.name,
        purpose: r.purpose,
        model,
        promptVersion: PROMPT_VERSION,
        durationMs: Date.now() - started,
        ...x,
      });
    let reply: LlmReply;
    try {
      reply = await provider.call({
        model,
        system: r.system,
        messages: r.messages,
        tools: r.tools,
        schema: r.schema,
        maxTokens: r.maxTokens ?? 32_000,
        effort: r.effort ?? 'medium',
      });
    } catch (e) {
      const known = e instanceof AppError ? e : explain(e, provider.name);
      await write({ status: 'erreur', error: known.message, requestId: (known.details as any)?.requestId ?? null });
      throw known;
    }
    const u = reply.usage,
      costUsd = (u.input * pin + u.written * pin * 1.25 + u.cached * pin * (CHEAP_CACHE.test(model) ? 0.05 : 0.1) + u.output * pout) / 1e6,
      usage = { inputTokens: u.input + u.cached + u.written, cachedTokens: u.cached, outputTokens: u.output, costUsd, requestId: reply.requestId };
    if (reply.stop === 'refus') {
      await write({ ...usage, status: 'refus', error: 'Demande déclinée par le modèle' });
      throw new AppError(422, 'ia_refus', `${provider.name} a décliné cette demande. Le moteur de règles reste utilisable.`);
    }
    if (reply.stop === 'longueur') {
      await write({ ...usage, status: 'tronque', error: 'Réponse interrompue par la limite de longueur' });
      throw new AppError(422, 'ia_tronque', `La réponse de ${provider.name} dépasse la longueur prévue. Réduisez le périmètre analysé.`);
    }
    return { reply, model, costUsd, log: (s, error) => write({ ...usage, status: s, error: error ?? null }) };
  }
  async run<T>(db: Db, r: AiRequest<T>): Promise<{ data: T; model: string }> {
    const x = await this.converse(db, {
      ...r,
      schema: strictSchema(r.schema),
      messages: [
        {
          role: 'user',
          content: [...(r.context ? [{ type: 'text' as const, text: r.context, cache: true }] : []), { type: 'text' as const, text: r.prompt }],
        },
      ],
    });
    let raw: unknown;
    try {
      raw = JSON.parse(x.reply.text);
    } catch {
      await x.log('invalide', 'Réponse illisible');
      throw new AppError(502, 'ia_erreur', 'La réponse du modèle n’est pas lisible.');
    }
    const parsed = r.schema.safeParse(dropMissing(r.schema, raw));
    if (!parsed.success) {
      await x.log(
        'invalide',
        parsed.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join('.')} : ${i.message}`)
          .join(' ; '),
      );
      throw new AppError(502, 'ia_invalide', 'La réponse du modèle ne respecte pas le format attendu.');
    }
    await x.log('ok');
    return { data: parsed.data, model: x.model };
  }
}
/**
 * Travail du modèle par-dessus celui des règles. En mode automatique, un modèle absent ou qui échoue laisse le résultat des règles, avec la raison.
 * Quand la personne a choisi le modèle, son échec est celui de l'opération : un service surchargé se rejoue, un refus ou une réponse hors format non.
 */
export async function orRules<T>(
  host: Host,
  engine: string,
  purpose: Purpose,
  work: () => Promise<T>,
): Promise<{ value: T | null; reason: string | null }> {
  if (engine === 'regles') return { value: null, reason: null };
  const st = await host.ai.status(host.db, purpose);
  if (!st.ready) {
    if (engine === 'claude') throw new FatalJobError(st.reason!);
    return { value: null, reason: st.reason };
  }
  try {
    return { value: await work(), reason: null };
  } catch (e) {
    const message = String((e as Error)?.message ?? e);
    if (engine === 'claude') throw (e as AppError).details && ((e as AppError).details as any).retryable ? e : new FatalJobError(message);
    return { value: null, reason: `${message} Le résultat vient du moteur de règles.` };
  }
}
/** Un champ facultatif renvoyé à null est absent ; un champ déclaré « nullable » garde son null. */
function dropMissing(schema: z.ZodType, value: unknown): unknown {
  return schema.safeParse(value).success ? value : schema.safeParse(dropNulls(value)).success ? dropNulls(value) : value;
}
