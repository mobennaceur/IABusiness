/** Doubles de protocole : un faux réseau qui répond comme les services tiers et garde la trace de chaque appel. */
export interface Call {
  method: string;
  url: string;
  path: string;
  headers: Record<string, string>;
  body: any;
}
type Answer = { status?: number; json?: unknown; bytes?: Uint8Array; headers?: Record<string, string> };
export type Rule = [method: string, match: RegExp, answer: (c: Call, m: RegExpMatchArray) => Answer | unknown];
const isAnswer = (x: any): x is Answer => !!x && typeof x === 'object' && ('status' in x || 'json' in x || 'bytes' in x);
export function fakeNet(rules: Rule[]): { net: typeof fetch; calls: Call[]; add(...r: Rule[]): void } {
  const calls: Call[] = [],
    all = [...rules];
  const net = (async (input: any, init: any = {}) => {
    const url = String(input),
      u = new URL(url),
      headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)])),
      raw = init.body;
    let body: any = raw ?? null;
    if (typeof raw === 'string') {
      if (headers['content-type'] === 'application/x-www-form-urlencoded') body = Object.fromEntries(new URLSearchParams(raw));
      else
        try {
          body = JSON.parse(raw);
        } catch {
          body = raw;
        }
    }
    const call: Call = { method: init.method ?? 'GET', url, path: decodeURIComponent(u.pathname + u.search), headers, body };
    calls.push(call);
    for (const [method, match, answer] of all) {
      const m = method === call.method ? decodeURIComponent(url).match(match) : null;
      if (!m) continue;
      const a = answer(call, m),
        r: Answer = isAnswer(a) ? a : { json: a };
      return new Response(r.bytes ? (r.bytes as any) : r.json === undefined ? null : JSON.stringify(r.json), {
        status: r.status ?? 200,
        headers: { 'content-type': r.bytes ? 'application/octet-stream' : 'application/json', ...r.headers },
      });
    }
    throw Object.assign(new Error(`Appel non prévu : ${call.method} ${url}`), { code: 'IMPREVU' });
  }) as typeof fetch;
  return {
    net,
    calls,
    add: (...r) => {
      all.unshift(...r);
    },
  };
}
