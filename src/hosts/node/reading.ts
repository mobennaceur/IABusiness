/**
 * Lecture isolée. Un fichier piégé peut épuiser la mémoire ou tourner sans fin ; ici il n'emporte que le processus qui le lit.
 * Ce processus ne reçoit aucune variable d'environnement du service : ni base, ni clé, ni coffre.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Reader } from '../../engine/reader.ts';

export interface Limits {
  /** Mémoire du moteur JavaScript, en Mo. */ heap: number;
  /** Mémoire totale du processus, en Mo : la décompression d'un PDF échappe à la première. */ total: number;
  seconds: number;
  /** Lectures menées de front. */ lanes: number;
  /** Options de Node, celles du service à défaut. */ exec: string[];
}
const DEFAULTS: Limits = { heap: 768, total: 1500, seconds: 300, lanes: 2, exec: process.execArgv },
  IDLE = 120_000,
  KEPT = ['PATH', 'HOME', 'TMPDIR', 'TZ', 'LANG', 'NODE_ENV', 'NODE_PATH'];
const HEAVY = 'Fichier refusé : sa lecture demande trop de mémoire. Scindez-le, ou enregistrez-le en PDF.',
  LONG = 'Fichier refusé : sa lecture dure trop longtemps. Scindez-le, ou enregistrez-le dans un autre format.',
  LOST = 'La lecture s’est interrompue. Réessayez, ou enregistrez le fichier dans un autre format.';
interface Task {
  task: keyof Reader;
  args: unknown[];
  ok(v: any): void;
  ko(e: Error): void;
}

export function isolatedReader(script: string, given: Partial<Limits> = {}): Reader & { close(): void } {
  const o = { ...DEFAULTS, ...given },
    waiting: Task[] = [],
    lanes = Array.from({ length: o.lanes }, lane);
  let closed = false;
  // Les droits d'écriture, de lancement et d'extension native sont retirés quand la version de Node le permet.
  const locked =
    script.endsWith('.js') && process.allowedNodeEnvironmentFlags.has('--permission')
      ? ['--permission', `--allow-fs-read=${dirname(dirname(script))}`]
      : [];
  const start = (): ChildProcess => {
    const child = fork(script, [], {
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: Object.fromEntries(KEPT.flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : []))),
      execArgv: [...o.exec.filter((x) => !/^--(?:inspect|max-old)/.test(x)), ...locked, `--max-old-space-size=${o.heap}`],
    });
    // À court de mémoire, le système arrête d'abord ce processus. Sans effet hors de Linux.
    try {
      writeFileSync(`/proc/${child.pid}/oom_score_adj`, '900');
    } catch {
      /* hors de Linux */
    }
    return child;
  };
  function lane() {
    let child: ChildProcess | null = null,
      now: Task | null = null,
      idle: NodeJS.Timeout | undefined,
      done = 0,
      id = 0;
    const stop = () => {
      clearTimeout(idle);
      const c = child;
      child = null;
      c?.kill('SIGKILL');
    };
    return {
      stop,
      get free() {
        return !now;
      },
      take(t: Task) {
        clearTimeout(idle);
        now = t;
        const c = (child ??= start()),
          mine = ++id,
          fail = (why: string) => finish(() => t.ko(new Error(why)), true);
        const limit = setTimeout(() => fail(LONG), o.seconds * 1000),
          watch = setInterval(() => {
            try {
              if (+readFileSync(`/proc/${c.pid}/statm`, 'utf8').split(' ')[1]! * 4096 > o.total * 1048576) fail(HEAVY);
            } catch {
              /* hors de Linux, ou processus déjà arrêté */
            }
          }, 250);
        const onExit = (code: number | null, signal: string | null) =>
            fail(signal === 'SIGABRT' || signal === 'SIGKILL' || code === 134 || code === 137 ? HEAVY : LOST),
          onMessage = (m: any) => {
            if (m.id === mine) finish(() => (m.error === undefined ? t.ok(m.value) : t.ko(new Error(m.error))));
          };
        const finish = (end: () => void, drop = false) => {
            if (now !== t) return;
            now = null;
            clearTimeout(limit);
            clearInterval(watch);
            c.off('exit', onExit);
            c.off('message', onMessage);
            c.off('error', onError);
            if (drop || ++done >= 200) {
              done = 0;
              stop();
            } else idle = setTimeout(stop, IDLE).unref();
            end();
            next();
          },
          onError = () => fail(LOST);
        c.on('exit', onExit);
        c.on('message', onMessage);
        c.on('error', onError);
        c.send({ id: mine, task: t.task, args: t.args }, (e) => {
          if (e) fail(LOST);
        });
      },
    };
  }
  const next = () => {
    for (const l of lanes) if (l.free && waiting.length) l.take(waiting.shift()!);
  };
  const run = (task: keyof Reader, ...args: unknown[]) =>
    new Promise<any>((ok, ko) => {
      if (closed) {
        ko(new Error(LOST));
        return;
      }
      waiting.push({ task, args, ok, ko });
      next();
    });
  return {
    document: (n, b) => run('document', n, b),
    tables: (n, b) => run('tables', n, b),
    workbook: (b) => run('workbook', b),
    archive: (b) => run('archive', b),
    close() {
      closed = true;
      for (const l of lanes) l.stop();
    },
  };
}
