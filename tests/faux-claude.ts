/** Double de l'API Claude : même protocole (flux SSE, en-têtes, erreurs), réponses fixées par le test. Aucun appel ne sort de la machine. */
export interface Reply { status?: number; json?: unknown; text?: string; stop?: string; usage?: Partial<{ input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }> }
export function fakeClaude(answer: (body: any, call: number) => Reply) {
  const calls: { url: string; body: any; headers: Headers }[] = [];
  const fetch = async (url: any, init: any): Promise<Response> => {
    const body = JSON.parse(init.body), headers = new Headers(init.headers); calls.push({ url: String(url), body, headers });
    const r = answer(body, calls.length), id = `req_test_${calls.length}`;
    if (r.status && r.status >= 400) return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'erreur simulée' } }), { status: r.status, headers: { 'content-type': 'application/json', 'request-id': id, 'retry-after-ms': '5' } });
    const text = r.text ?? JSON.stringify(r.json), usage = { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...r.usage }, events: [string, object][] = [
      ['message_start', { type: 'message_start', message: { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
      ...text.match(/[\s\S]{1,400}/g)!.map((t): [string, object] => ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } }]),
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: r.stop ?? 'end_turn', stop_sequence: null }, usage: { output_tokens: r.usage?.output_tokens ?? 200 } }],
      ['message_stop', { type: 'message_stop' }],
    ];
    return new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream', 'request-id': id } });
  };
  return { calls, options: { fetch: fetch as typeof globalThis.fetch, baseURL: 'http://claude.test' } };
}
