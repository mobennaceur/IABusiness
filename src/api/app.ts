/** Assemblage de l'API et de la file de travaux. Le même assemblage tourne sur un serveur Node et dans le navigateur. */
import type { Hono } from 'hono';
import { mount, route, type Host, type Route } from './kernel/route.ts';
import { runNext, type JobHandler } from './kernel/jobs.ts';
import { notify } from './kernel/notify.ts';
import { sendAlerts } from './alerts.ts';
import { openapi } from './openapi.ts';
import { adminRoutes } from './modules/admin.ts';
import { affairRoutes } from './modules/affairs.ts';
import { analysisJobs, analysisRoutes } from './modules/analysis.ts';
import { approvalRoutes } from './modules/approvals.ts';
import { clientRoutes } from './modules/clients.ts';
import { deckJobs, deckRoutes } from './modules/decks.ts';
import { documentJobs, documentRoutes } from './modules/documents.ts';
import { knowledgeRoutes } from './modules/knowledge.ts';
import { pricingJobs, pricingRoutes } from './modules/pricing.ts';
import { auditJobs, qualityRoutes } from './modules/quality.ts';
import { reportingRoutes } from './modules/reporting.ts';
import { sessionRoutes } from './modules/session.ts';
import { staffingRoutes } from './modules/staffing.ts';
import { taskJobs, taskRoutes } from './modules/tasks.ts';

export const ROUTES: Route[] = [...sessionRoutes, ...affairRoutes, ...clientRoutes, ...documentRoutes, ...analysisRoutes, ...taskRoutes, ...staffingRoutes, ...qualityRoutes, ...pricingRoutes, ...approvalRoutes, ...deckRoutes, ...knowledgeRoutes, ...reportingRoutes, ...adminRoutes];
export const JOBS: Record<string, JobHandler> = { ...documentJobs, ...analysisJobs, ...taskJobs, ...auditJobs, ...pricingJobs, ...deckJobs, alertes: async (host) => { await sendAlerts(host.db); } };
const JOB_NAMES: Record<string, string> = { 'document.lire': 'La lecture d’un document', analyse: 'L’analyse du dossier', plan: 'La génération du plan', audit: 'L’audit qualité', chiffrage: 'Le chiffrage', proposition: 'La composition de la proposition', alertes: 'L’envoi des alertes' };

export function createApi(host: Host): Hono {
  return mount(host, [...ROUTES, route({ method: 'GET', path: '/openapi.json', tag: 'Session', summary: 'Description OpenAPI', access: 'connecte', handler: () => openapi(ROUTES, host.version) })]);
}
/** Traite les travaux un par un. `kick` relance la boucle après une écriture ; un minuteur reprend les travaux différés. */
export function createRunner(getHost: () => Host): { kick(): void; idle(): Promise<void>; stop(): void } {
  let running: Promise<void> | null = null, again = false, stopped = false;
  const onFailure = async (host: Host, job: { type: string; createdBy: string | null; affairId: string | null }, message: string) => { await notify(host.db, [job.createdBy], { kind: 'echec', title: `${JOB_NAMES[job.type] ?? 'Un travail'} a échoué`, body: message, link: job.affairId ? `/affaires/${job.affairId}` : undefined, affairId: job.affairId }); };
  const loop = async () => { do { again = false; while (!stopped && (await runNext(getHost(), JOBS, onFailure))); } while (again && !stopped); };
  const kick = () => { if (stopped) return; if (running) { again = true; return; } running = loop().catch((e) => console.error('[travaux]', e)).finally(() => { running = null; if (again) kick(); }); };
  const timer = setInterval(kick, 15_000);
  (timer as { unref?: () => void }).unref?.();
  return { kick, idle: async () => { while (running) await running; }, stop() { stopped = true; clearInterval(timer); } };
}
