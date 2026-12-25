/**
 * Hôte navigateur : la même API, sur PostgreSQL compilé en WebAssembly, dans un worker partagé entre les onglets.
 * Les données restent dans le navigateur de la personne. Ce mode sert à évaluer l'application, pas à protéger des données.
 */
import '@shared/older.ts';
import type { Hono } from 'hono';
import { openPglite } from '../../api/kernel/drivers.ts';
import { AiGateway } from '../../api/modules/ai/gateway.ts';
import { boot, disposable, scheduleAlerts, type Booted } from '../install.ts';
import { DATABASE, type FromHost, type ToHost } from './protocol.ts';

const migrations = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../db/migrations/*.sql', { query: '?raw', import: 'default', eager: true })).map(([k, v]) => [
    k
      .split('/')
      .at(-1)!
      .replace(/\.sql$/, ''),
    v,
  ]),
);
interface Port {
  postMessage(m: FromHost, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToHost>) => void) | null;
}
const ports = new Set<Port>();
let last: FromHost = { t: 'progression', percent: 0, step: 'Démarrage' },
  booted: Booted | null = null,
  close: (() => Promise<void>) | null = null,
  api: Hono | null = null,
  wiping = false,
  flush: (() => Promise<void>) | null = null;
const tell = (m: FromHost) => {
  last = m;
  for (const p of ports) p.postMessage(m);
};
// L'adresse de base est celle de la page : les ressources publiques sont à côté du dossier des scripts.
const BASE = new URL('../', self.location.href).href;

/** Une seule instance écrit dans la base : le verrou est tenu tant que ce worker vit. Sans worker partagé, un second onglet attend, puis l'explique. */
let holding: Promise<void> | null = null;
const hold = (): Promise<void> =>
  (holding ??= new Promise((ok, ko) => {
    if (!navigator.locks) {
      ok();
      return;
    }
    const stop = new AbortController(),
      timer = setTimeout(() => stop.abort(), 8000);
    navigator.locks
      .request(`base-${DATABASE}`, { signal: stop.signal }, () => {
        clearTimeout(timer);
        ok();
        return new Promise<never>(() => {});
      })
      .catch(() => {
        holding = null;
        ko(new Busy());
      });
  }));
const drop = () =>
  new Promise<void>((ok, ko) => {
    const r = indexedDB.deleteDatabase(`/pglite/${DATABASE}`);
    r.onsuccess = () => ok();
    r.onerror = () => ko(r.error);
    r.onblocked = () => ok();
  });
/** Ouvrir une session ou en changer n'enregistre rien dans les données de la démonstration. */
const VISIT = /^\/api\/(?:plateforme\/)?session(?:\/|$)/;
class Busy extends Error {
  constructor() {
    super('Adjugo est déjà ouvert dans un autre onglet de ce navigateur. Fermez-le, puis réessayez.');
  }
}

async function start(): Promise<void> {
  try {
    await hold();
    let driver = await openPglite(`idb://${DATABASE}`);
    if (await disposable(driver)) {
      await driver.close();
      await drop();
      driver = await openPglite(`idb://${DATABASE}`);
    }
    close = () => driver.close();
    flush = driver.flush;
    booted = await boot({
      mode: 'navigateur',
      showcase: true,
      driver,
      migrations,
      ai: new AiGateway(null, true),
      report: (percent, step) => tell({ t: 'progression', percent, step }),
      async asset(name) {
        const r = await fetch(new URL(import.meta.env.DEV ? `/${name}` : name, import.meta.env.DEV ? self.location.origin : BASE));
        if (!r.ok) throw new Error(`Ressource introuvable : ${name}`);
        return new Uint8Array(await r.arrayBuffer());
      },
    });
    api = booted.api;
    tell({ t: 'pret' });
    alerts();
  } catch (e: any) {
    console.error(e);
    tell({ t: 'panne', message: String(e?.message ?? e), occupee: e instanceof Busy });
  }
}
const alerts = () => {
  if (booted && !wiping) scheduleAlerts(booted.core).catch((e) => console.warn('[alertes]', e));
};
setInterval(alerts, 15 * 60_000);
/** Efface la base puis en reconstruit une neuve dans le même worker : un autre onglet ouvert retrouve ainsi une application en état de marche. */
async function wipe(): Promise<void> {
  wiping = true;
  booted?.runner.stop();
  await booted?.runner.idle();
  await close?.();
  await drop();
  booted = null;
  api = null;
  close = null;
  flush = null;
  wiping = false;
  tell({ t: 'progression', percent: 0, step: 'Démarrage' });
}
function attach(port: Port): void {
  ports.add(port);
  port.postMessage(last);
  port.onmessage = async ({ data: m }) => {
    if (m.t === 'etat') {
      port.postMessage(last);
      return;
    }
    const reply = (status: number, body: ArrayBuffer | null, headers: [string, string][] = []) =>
        port.postMessage({ t: 'reponse', id: m.id, status, headers, body }, body ? [body] : []),
      refuse = (status: number, code: string, message: string) =>
        reply(status, new TextEncoder().encode(JSON.stringify({ code, message })).buffer as ArrayBuffer, [['content-type', 'application/json']]);
    if (m.t === 'effacer') {
      try {
        await wipe();
        reply(204, null);
        void start();
      } catch (e: any) {
        refuse(500, 'erreur', String(e?.message ?? e));
      }
      return;
    }
    if (!api || wiping) {
      refuse(503, 'demarrage', 'L’application démarre encore.');
      return;
    }
    if (m.method !== 'GET' && !VISIT.test(new URL(m.url).pathname)) await booted?.touch();
    const r = await api.fetch(new Request(m.url, { method: m.method, headers: m.headers, body: m.body && m.method !== 'GET' ? m.body : undefined }));
    // « Enregistré » doit rester vrai si l'onglet se ferme aussitôt : une écriture n'est confirmée qu'une fois dans le navigateur.
    if (m.method !== 'GET' && r.ok)
      try {
        await flush?.();
      } catch (e: any) {
        console.error(e);
        refuse(
          507,
          'stockage',
          'Le navigateur n’a pas pu écrire cette modification, faute de place le plus souvent. Libérez de l’espace, puis recommencez.',
        );
        return;
      }
    reply(r.status, r.status === 204 ? null : await r.arrayBuffer(), [...r.headers]);
  };
}
if ('onconnect' in self) (self as any).onconnect = (e: MessageEvent) => attach(e.ports[0] as unknown as Port);
else attach(self as unknown as Port);
void start();
