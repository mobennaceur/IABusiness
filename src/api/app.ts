/** Assemblage de l'API et de la file de travaux. Le même assemblage tourne sur un serveur Node et dans le navigateur. */
import type { Hono } from 'hono';
import { mount, route, type Core, type Host, type Route } from './kernel/route.ts';
import { runNext, type JobHandler } from './kernel/jobs.ts';
import { notify } from './kernel/notify.ts';
import { sendAlerts } from './alerts.ts';
import { sendLetter } from './kernel/mail.ts';
import { openapi } from './openapi.ts';
import { adminRoutes } from './modules/admin.ts';
import { affairRoutes } from './modules/affairs.ts';
import { analysisJobs, analysisRoutes } from './modules/analysis.ts';
import { approvalRoutes } from './modules/approvals.ts';
import { clientRoutes } from './modules/clients.ts';
import { deckJobs, deckRoutes } from './modules/decks.ts';
import { documentJobs, documentRoutes } from './modules/documents.ts';
import { knowledgeRoutes } from './modules/knowledge.ts';
import { platformRoutes } from './modules/platform/routes.ts';
import { pricingJobs, pricingRoutes } from './modules/pricing.ts';
import { auditJobs, qualityRoutes } from './modules/quality.ts';
import { reportingRoutes } from './modules/reporting.ts';
import { sessionRoutes } from './modules/session.ts';
import { staffingRoutes } from './modules/staffing.ts';
import { subscriptionRoutes } from './modules/subscription.ts';
import { taskJobs, taskRoutes } from './modules/tasks.ts';

export const ROUTES: Route[] = [...sessionRoutes, ...affairRoutes, ...clientRoutes, ...documentRoutes, ...analysisRoutes, ...taskRoutes, ...staffingRoutes, ...qualityRoutes, ...pricingRoutes, ...approvalRoutes, ...deckRoutes, ...knowledgeRoutes, ...reportingRoutes, ...subscriptionRoutes, ...platformRoutes, ...adminRoutes];
export const JOBS: Record<string, JobHandler> = { ...documentJobs, ...analysisJobs, ...taskJobs, ...auditJobs, ...pricingJobs, ...deckJobs, alertes: async (host) => { await sendAlerts(host.db); }, courriel: async (host, job) => sendLetter(host, job.payload.id) };
const JOB_NAMES: Record<string, string> = { 'document.lire': 'La lecture d’un document', analyse: 'L’analyse du dossier', plan: 'La génération du plan', audit: 'L’audit qualité', chiffrage: 'Le chiffrage', proposition: 'La composition de la proposition', alertes: 'L’envoi des alertes', courriel: 'L’envoi d’un courriel' };

export function createApi(core: Core): Hono {
  return mount(core, [...ROUTES, route({ method: 'GET', path: '/openapi.json', tag: 'Session', summary: 'Description OpenAPI', access: 'connecte', handler: () => openapi(ROUTES, core.version) })]);
}
/** Traite les travaux. `kick` relance la boucle après une écriture ; un minuteur reprend les travaux différés. Plusieurs boucles avancent de front quand la base accepte plusieurs connexions. */
export function createRunner(getCore: () => Core, loops = 1): { kick(): void; idle(): Promise<void>; stop(): void } {
  let running: Promise<void> | null = null, again = false, stopped = false;
  const onFailure = async (host: Host, job: { type: string; createdBy: string | null; affairId: string | null }, message: string) => { await notify(host.db, [job.createdBy], { kind: 'echec', title: `${JOB_NAMES[job.type] ?? 'Un travail'} a échoué`, body: message, link: job.affairId ? `/affaires/${job.affairId}` : undefined, affairId: job.affairId }); };
  const drain = async () => { while (!stopped && (await runNext(getCore(), JOBS, onFailure))); };
  const loop = async () => { do { again = false; await Promise.all(Array.from({ length: loops }, drain)); } while (again && !stopped); };
  const kick = () => { if (stopped) return; if (running) { again = true; return; } running = loop().catch((e) => console.error('[travaux]', e)).finally(() => { running = null; if (again) kick(); }); };
  const timer = setInterval(kick, 15_000);
  (timer as { unref?: () => void }).unref?.();
  return { kick, idle: async () => { while (running) await running; }, stop() { stopped = true; clearInterval(timer); } };
}
