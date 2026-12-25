/** Côté page : ouvre le worker partagé (ou dédié, à défaut) et expose un `fetch` équivalent. */
import { formBytes } from '@shared/form.ts';
import type { FromHost, ToHost } from './protocol.ts';

export interface Transport {
  fetch(path: string, init: { method: string; headers: Record<string, string>; body?: BodyInit | null }): Promise<Response>;
  wipe(): Promise<void>;
}
export function connect(onProgress: (percent: number, step: string) => void): Promise<Transport> {
  return new Promise((ready, fail) => {
    const waiting = new Map<number, (m: Extract<FromHost, { t: 'reponse' }>) => void>();
    let seq = 0,
      port: { postMessage(m: ToHost, t?: Transferable[]): void; onmessage: ((e: MessageEvent<FromHost>) => void) | null };
    // Options littérales : la compilation doit pouvoir les lire pour empaqueter le worker.
    if (typeof SharedWorker !== 'undefined') {
      const w = new SharedWorker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'adjugo' });
      w.onerror = (e) => fail(new Error((e as ErrorEvent).message || 'Le moteur local n’a pas pu démarrer.'));
      port = w.port as any;
    } else {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'adjugo' });
      w.onerror = (e) => fail(new Error(e.message || 'Le moteur local n’a pas pu démarrer.'));
      port = w as any;
    }
    const send = (m: ToHost, t?: Transferable[]) => port.postMessage(m, t),
      ask = (make: (id: number) => ToHost, t?: Transferable[]) =>
        new Promise<Extract<FromHost, { t: 'reponse' }>>((ok) => {
          const id = ++seq;
          waiting.set(id, ok);
          send(make(id), t);
        });
    port.onmessage = ({ data: m }) => {
      if (m.t === 'progression') onProgress(m.percent, m.step);
      else if (m.t === 'panne') fail(Object.assign(new Error(m.message), { busy: m.occupee }));
      else if (m.t === 'reponse') {
        waiting.get(m.id)?.(m);
        waiting.delete(m.id);
      } else
        ready({
          async fetch(path, init) {
            const form = init.body instanceof FormData ? await formBytes(init.body) : null,
              url = new URL(path, 'http://adjugo.local').href,
              q = new Request(url, {
                method: init.method,
                headers: form ? { ...init.headers, 'content-type': form.type } : init.headers,
                body: init.method === 'GET' ? undefined : (form?.bytes ?? init.body ?? undefined),
              }),
              body = init.method === 'GET' ? null : await q.arrayBuffer();
            const r = await ask((id) => ({ t: 'appel', id, method: init.method, url, headers: [...q.headers], body }), body ? [body] : []);
            return new Response(r.body, { status: r.status, headers: r.headers });
          },
          async wipe() {
            const r = await ask((id) => ({ t: 'effacer', id }));
            if (r.status >= 400) throw new Error('Les données locales n’ont pas pu être effacées.');
          },
        });
    };
  });
}
