/** Fournisseurs de modèles de langage. Une seule forme de demande et de réponse ; chaque fournisseur la traduit. En ajouter un ne touche à aucun agent. */
import { AppError } from '../../kernel/errors.ts';

export type Part =
  | { type: 'text'; text: string; /** Matière volumineuse, à garder en cache quand le fournisseur le permet. */ cache?: boolean }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; content: string; error?: boolean };
export interface LlmMessage {
  role: 'user' | 'assistant';
  content: Part[];
}
export interface ToolSpec {
  name: string;
  description: string;
  schema: object;
}
export interface LlmRequest {
  model: string;
  system: string;
  messages: LlmMessage[];
  tools?: ToolSpec[];
  /** Forme imposée de la réponse. */ schema?: object;
  maxTokens: number;
  effort: 'low' | 'medium' | 'high';
}
export interface LlmReply {
  text: string;
  calls: { id: string; name: string; input: unknown }[];
  stop: 'fin' | 'outil' | 'longueur' | 'refus';
  usage: { input: number; cached: number; written: number; output: number };
  requestId: string | null;
}
export interface LlmProvider {
  kind: string;
  name: string;
  call(r: LlmRequest): Promise<LlmReply>;
  embed?(texts: string[], model: string): Promise<{ vectors: number[][]; tokens: number; requestId: string | null }>;
}

/** Explique une erreur de façon utile, sans révéler la clé. */
export function explain(e: any, name: string): AppError {
  const s = e?.status as number | undefined,
    said = String(e?.error?.error?.message ?? e?.error?.message ?? e?.message ?? '').slice(0, 300);
  const message =
    s === 401
      ? `La clé d’API ${name} est refusée. Vérifiez-la${name === 'Claude' ? ', ou contrôlez que votre organisation autorise les appels depuis un navigateur' : ''}.`
      : s === 403
        ? `Cette clé d’API n’a pas accès au modèle demandé (${name}).`
        : s === 404
          ? `Modèle ou adresse introuvable chez ${name}.`
          : s === 429
            ? `Limite de débit atteinte sur l’API ${name}. L’opération sera relancée.`
            : s === 529 || s === 503
              ? `L’API ${name} est momentanément surchargée. L’opération sera relancée.`
              : s === 400
                ? `Requête refusée par l’API ${name} : ${said}`
                : !s
                  ? `L’API ${name} est injoignable. Vérifiez la connexion.`
                  : `Erreur ${s} de l’API ${name}.`;
  return new AppError(s === 401 ? 401 : 502, 'ia_erreur', message, {
    retryable: [429, 500, 503, 529, undefined].includes(s),
    requestId: e?.requestID ?? e?.request_id ?? null,
  });
}

/** Une redirection emporterait la clé vers un autre hôte : aucun appel à un modèle n'en suit. */
const direct =
  (f: typeof fetch): typeof fetch =>
  (input, init) =>
    f(input, { ...init, redirect: 'error' });

export function anthropic(o: { key: string; browser?: boolean; baseURL?: string; fetch?: typeof fetch; name?: string }): LlmProvider {
  const name = o.name ?? 'Claude';
  return {
    kind: 'anthropic',
    name,
    async call(r) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk'),
        client = new Anthropic({
          apiKey: o.key,
          dangerouslyAllowBrowser: !!o.browser,
          maxRetries: 2,
          ...(o.baseURL ? { baseURL: o.baseURL } : {}),
          ...(o.fetch ? { fetch: direct(o.fetch) } : {}),
        });
      const stream = client.messages.stream({
        model: r.model,
        max_tokens: r.maxTokens,
        system: [{ type: 'text', text: r.system }],
        ...(r.tools?.length
          ? { tools: r.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as { type: 'object' } })) }
          : {}),
        messages: r.messages.map((m) => ({
          role: m.role,
          content: m.content.map((p) =>
            p.type === 'text'
              ? { type: 'text' as const, text: p.text, ...(p.cache ? { cache_control: { type: 'ephemeral' as const } } : {}) }
              : p.type === 'tool_use'
                ? { type: 'tool_use' as const, id: p.id, name: p.name, input: p.input as Record<string, unknown> }
                : { type: 'tool_result' as const, tool_use_id: p.id, content: p.content, is_error: !!p.error },
          ),
        })),
        output_config: { effort: r.effort, ...(r.schema ? { format: { type: 'json_schema', schema: r.schema as Record<string, unknown> } } : {}) },
      });
      const m = await stream.finalMessage(),
        u = m.usage;
      return {
        text: m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''),
        calls: m.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [])),
        stop: m.stop_reason === 'refusal' ? 'refus' : m.stop_reason === 'max_tokens' ? 'longueur' : m.stop_reason === 'tool_use' ? 'outil' : 'fin',
        usage: {
          input: u.input_tokens,
          cached: u.cache_read_input_tokens ?? 0,
          written: u.cache_creation_input_tokens ?? 0,
          output: u.output_tokens,
        },
        requestId: stream.request_id ?? null,
      };
    },
  };
}
/** Toute API qui parle le format « chat completions » : OpenAI, Azure OpenAI, Mistral, vLLM, Ollama. */
export function openaiCompatible(o: { key: string | null; baseURL: string; fetch: typeof fetch; name: string; azure?: string | null }): LlmProvider {
  const base = o.baseURL.replace(/\/+$/, ''),
    post = async (path: string, model: string, body: object): Promise<any> => {
      const url = o.azure
          ? `${base}/openai/deployments/${encodeURIComponent(model)}${path}?api-version=${encodeURIComponent(o.azure)}`
          : `${base}${path}`,
        wait = (n: number) => new Promise((ok) => setTimeout(ok, n));
      for (let i = 0; ; i++) {
        const r = await direct(o.fetch)(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(o.key ? (o.azure ? { 'api-key': o.key } : { authorization: `Bearer ${o.key}` }) : {}) },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(300_000),
        });
        if (r.ok) return r.json();
        const error = await r.json().catch(() => ({}));
        if (i < 2 && [429, 500, 503].includes(r.status)) {
          await wait(400 * 3 ** i);
          continue;
        }
        throw Object.assign(new Error(error?.error?.message ?? `HTTP ${r.status}`), { status: r.status, error });
      }
    };
  return {
    kind: o.azure ? 'azure' : 'openai',
    name: o.name,
    async call(r) {
      const messages: any[] = [{ role: 'system', content: r.system }];
      for (const m of r.messages) {
        const text = m.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n\n'),
          uses = m.content.flatMap((p) =>
            p.type === 'tool_use' ? [{ id: p.id, type: 'function', function: { name: p.name, arguments: JSON.stringify(p.input) } }] : [],
          );
        for (const p of m.content) if (p.type === 'tool_result') messages.push({ role: 'tool', tool_call_id: p.id, content: p.content });
        if (text || uses.length) messages.push({ role: m.role, content: text || null, ...(uses.length ? { tool_calls: uses } : {}) });
      }
      const j = await post('/chat/completions', r.model, {
          ...(o.azure ? {} : { model: r.model }),
          messages,
          max_tokens: r.maxTokens,
          ...(r.tools?.length
            ? { tools: r.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })) }
            : {}),
          ...(r.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'reponse', schema: r.schema, strict: true } } } : {}),
        }),
        c = j.choices?.[0],
        u = j.usage ?? {},
        cached = u.prompt_tokens_details?.cached_tokens ?? 0;
      const calls = (c?.message?.tool_calls ?? []).map((t: any) => {
        let input: unknown = {};
        try {
          input = JSON.parse(t.function.arguments || '{}');
        } catch {
          /* arguments illisibles : l'outil dira ce qui manque */
        }
        return { id: t.id, name: t.function.name, input };
      });
      return {
        text: c?.message?.content ?? '',
        calls,
        stop:
          c?.message?.refusal || c?.finish_reason === 'content_filter'
            ? 'refus'
            : c?.finish_reason === 'length'
              ? 'longueur'
              : calls.length
                ? 'outil'
                : 'fin',
        usage: { input: (u.prompt_tokens ?? 0) - cached, cached, written: 0, output: u.completion_tokens ?? 0 },
        requestId: j.id ?? null,
      };
    },
    async embed(texts, model) {
      const j = await post('/embeddings', model, { ...(o.azure ? {} : { model }), input: texts });
      return {
        vectors: (j.data as { index: number; embedding: number[] }[]).sort((a, b) => a.index - b.index).map((d) => d.embedding),
        tokens: j.usage?.prompt_tokens ?? j.usage?.total_tokens ?? 0,
        requestId: j.id ?? null,
      };
    },
  };
}
