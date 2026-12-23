/** Passerelle unique vers Claude : choix du modèle, plafond de dépense, traçabilité, sorties structurées validées. Aucun autre module n'appelle l'API. */
import type { z } from 'zod';
import { dropNulls, strictSchema } from '@engine/ai/schema.ts';
import { PROMPT_VERSION } from '@engine/ai/prompts.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError } from '../../kernel/errors.ts';
import { newId } from '../../kernel/crypto.ts';

export type Purpose = 'analyse' | 'taches' | 'audit' | 'chiffrage' | 'redaction' | 'matching' | 'connaissance';
export const PURPOSES: Record<Purpose, string> = { analyse: 'Analyse documentaire', taches: 'Plan de travail', audit: 'Audit qualité', chiffrage: 'Aide au chiffrage', redaction: 'Rédaction et deck', matching: 'Lecture des missions', connaissance: 'Réutilisation des REX' };
export interface AiSettings { enabled: boolean; monthlyBudgetUsd: number; models: Record<Purpose, string>; prices: Record<string, [number, number]> }
export interface AiRequest<T> { purpose: Purpose; system: string; /** Matière volumineuse, mise en cache entre deux appels. */ context?: string; prompt: string; schema: z.ZodType<T>; effort?: 'low' | 'medium' | 'high'; maxTokens?: number; affairId?: string | null; userId?: string | null }
export interface AiStatus { ready: boolean; reason: string | null; source: 'serveur' | 'session' | null; spentUsd: number; settings: AiSettings }

/** Modèles dont la lecture de cache est facturée 5 % du prix d'entrée au lieu de 10 % (tarif public relevé en décembre 2026). */
const CHEAP_CACHE = /^claude-(opus|sonnet)-5-6/;

export class AiUnavailable extends AppError { constructor(message: string) { super(503, 'ia_indisponible', message); } }

const explain = (e: any): string => {
  const s = e?.status as number | undefined;
  if (s === 401) return 'La clé d’API Claude est refusée. Vérifiez-la, ou contrôlez que votre organisation autorise les appels depuis un navigateur.';
  if (s === 403) return 'Cette clé d’API n’a pas accès au modèle demandé.';
  if (s === 429) return 'Limite de débit atteinte sur l’API Claude. L’opération sera relancée.';
  if (s === 529 || s === 503) return 'L’API Claude est momentanément surchargée. L’opération sera relancée.';
  if (s === 400) return `Requête refusée par l’API Claude : ${String(e?.error?.error?.message ?? e?.message ?? '').slice(0, 300)}`;
  if (!s) return 'L’API Claude est injoignable. Vérifiez la connexion.';
  return `Erreur ${s} de l’API Claude.`;
};

export class AiGateway {
  private sessionKey: string | null = null;
  constructor(private serverKey: string | null, private browser: boolean, private options: { baseURL?: string; fetch?: typeof fetch } = {}) {}

  /** Clé saisie par l'utilisateur en mode autonome : gardée en mémoire, jamais écrite. */
  setSessionKey(key: string | null): void { this.sessionKey = key?.trim() || null; }
  get source(): AiStatus['source'] { return this.serverKey ? 'serveur' : this.sessionKey ? 'session' : null; }

  async settings(db: Db): Promise<AiSettings> { return (await db.one<{ value: AiSettings }>(`select value from settings where key = 'ia'`))!.value; }
  async spent(db: Db): Promise<number> { return (await db.one<{ n: number }>(`select coalesce(sum(cost_usd), 0)::float8 as n from ai_calls where at >= date_trunc('month', now())`))!.n; }
  async status(db: Db): Promise<AiStatus> {
    const settings = await this.settings(db), spentUsd = await this.spent(db);
    const reason = !settings.enabled ? 'L’usage de Claude est désactivé en administration.' : !this.source ? (this.browser ? 'Aucune clé d’API Claude n’est renseignée pour cette session.' : 'La variable ANTHROPIC_API_KEY n’est pas définie sur le serveur.') : spentUsd >= settings.monthlyBudgetUsd ? 'Le budget mensuel d’IA est atteint.' : null;
    return { ready: !reason, reason, source: this.source, spentUsd, settings };
  }

  async run<T>(db: Db, r: AiRequest<T>): Promise<{ data: T; model: string }> {
    const status = await this.status(db);
    if (status.reason) throw new AiUnavailable(status.reason);
    const model = status.settings.models[r.purpose], [pin, pout] = status.settings.prices[model] ?? [0, 0], started = Date.now(), id = newId('ia');
    const log = (x: Record<string, unknown>) => db.insert('ai_calls', { id, userId: r.userId ?? null, affairId: r.affairId ?? null, purpose: r.purpose, model, promptVersion: PROMPT_VERSION, durationMs: Date.now() - started, ...x });
    try {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      const client = new Anthropic({ apiKey: this.serverKey ?? this.sessionKey, dangerouslyAllowBrowser: this.browser, maxRetries: 2, ...this.options });
      const stream = client.messages.stream({
        model, max_tokens: r.maxTokens ?? 32_000,
        system: [{ type: 'text', text: r.system }],
        messages: [{ role: 'user', content: [...(r.context ? [{ type: 'text' as const, text: r.context, cache_control: { type: 'ephemeral' as const } }] : []), { type: 'text' as const, text: r.prompt }] }],
        output_config: { effort: r.effort ?? 'medium', format: { type: 'json_schema', schema: strictSchema(r.schema) } },
      });
      const m = await stream.finalMessage(), u = m.usage, cached = u.cache_read_input_tokens ?? 0, written = u.cache_creation_input_tokens ?? 0;
      const usage = { inputTokens: u.input_tokens + cached + written, cachedTokens: cached, outputTokens: u.output_tokens, costUsd: (u.input_tokens * pin + written * pin * 1.25 + cached * pin * (CHEAP_CACHE.test(model) ? 0.05 : 0.1) + u.output_tokens * pout) / 1e6, requestId: stream.request_id ?? null };
      if (m.stop_reason === 'refusal') { await log({ ...usage, status: 'refus', error: 'Demande déclinée par le modèle' }); throw new AppError(422, 'ia_refus', 'Claude a décliné cette demande. Le moteur de règles reste utilisable.'); }
      if (m.stop_reason === 'max_tokens') { await log({ ...usage, status: 'tronque', error: 'Réponse interrompue par la limite de longueur' }); throw new AppError(422, 'ia_tronque', 'La réponse de Claude dépasse la longueur prévue. Réduisez le périmètre analysé.'); }
      const text = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      const parsed = r.schema.safeParse(dropMissing(r.schema, JSON.parse(text)));
      if (!parsed.success) { await log({ ...usage, status: 'invalide', error: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} : ${i.message}`).join(' ; ') }); throw new AppError(502, 'ia_invalide', 'La réponse de Claude ne respecte pas le format attendu.'); }
      await log({ ...usage, status: 'ok' });
      return { data: parsed.data, model };
    } catch (e: any) {
      if (e instanceof AppError) throw e;
      const message = e instanceof SyntaxError ? 'La réponse de Claude n’est pas lisible.' : explain(e);
      await log({ status: 'erreur', error: message, requestId: e?.requestID ?? e?.request_id ?? null });
      throw new AppError(e?.status === 401 ? 401 : 502, 'ia_erreur', message, { retryable: [429, 500, 503, 529, undefined].includes(e?.status) });
    }
  }
}
/** Un champ facultatif renvoyé à null est absent ; un champ déclaré « nullable » garde son null. */
function dropMissing(schema: z.ZodType, value: unknown): unknown {
  return schema.safeParse(value).success ? value : schema.safeParse(dropNulls(value)).success ? dropNulls(value) : value;
}
