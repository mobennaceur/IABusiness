/** Assemblage de l'API et de la file de travaux. Le même assemblage tourne sur un serveur Node et dans le navigateur. */
import type { Hono } from 'hono';
import { afterAffairWrite, mount, route, type Core, type Route } from './kernel/route.ts';
import { JOB_WORDS } from '../shared/jobs.ts';
import { recoverJobs, runNext, type JobEnd, type JobHandler } from './kernel/jobs.ts';
import { notify } from './kernel/notify.ts';
import { sendAlerts } from './alerts.ts';
import { sendReminders } from './reminders.ts';
import { sendLetter } from './kernel/mail.ts';
import { openapi } from './openapi.ts';
import { adminRoutes } from './modules/admin.ts';
import { catalogue } from './modules/agents/desk.ts';
import { agentRoutes } from './modules/agents/routes.ts';
import { agentEnds, agentJobs, trimSteps } from './modules/agents/runner.ts';
import { aiRoutes } from './modules/ai/admin.ts';
import { affairRoutes } from './modules/affairs.ts';
import { analysisEnds, analysisJobs, analysisRoutes } from './modules/analysis.ts';
import { approvalRoutes } from './modules/approvals.ts';
import { backupEnds, backupJobs, backupRoutes, sweepTransfers } from './modules/backup.ts';
import { boardRoutes } from './modules/boards.ts';
import { calendarRoutes } from './modules/calendar.ts';
import { clientRoutes } from './modules/clients.ts';
import { drainEvents } from './modules/connectors/events.ts';
import { intakeRoutes } from './modules/connectors/intake.ts';
import { connectorRoutes } from './modules/connectors/routes.ts';
import { connectorEnds, connectorJobs } from './modules/connectors/runner.ts';
import { deckJobs, deckRoutes } from './modules/decks.ts';
import { documentEnds, documentJobs, documentRoutes } from './modules/documents.ts';
import { exportRoutes } from './modules/exchange/exports.ts';
import { importRoutes } from './modules/exchange/imports.ts';
import { insightRoutes } from './modules/insights.ts';
import { knowledgeRoutes } from './modules/knowledge.ts';
import { offerJobs, offerRoutes } from './modules/offers.ts';
import { chargeInvoice } from './modules/platform/payments.ts';
import { platformRoutes } from './modules/platform/routes.ts';
import { pricingJobs, pricingRoutes } from './modules/pricing.ts';
import { privacyRoutes, sweep } from './modules/privacy.ts';
import { auditEnds, auditJobs, qualityRoutes } from './modules/quality.ts';
import { reportingRoutes } from './modules/reporting.ts';
import { drainIndex, searchRoutes } from './modules/search.ts';
import { sessionRoutes } from './modules/session.ts';
import { skillRoutes } from './modules/skills.ts';
import { ssoRoutes } from './modules/sso.ts';
import { staffingRoutes } from './modules/staffing.ts';
import { subscriptionRoutes } from './modules/subscription.ts';
import { taskJobs, taskRoutes } from './modules/tasks.ts';
import { autoAdvance, chaseLate } from './modules/workflow-engine.ts';
import { workflowRoutes } from './modules/workflows.ts';

export const ROUTES: Route[] = [
  ...sessionRoutes,
  ...ssoRoutes,
  ...affairRoutes,
  ...clientRoutes,
  ...documentRoutes,
  ...analysisRoutes,
  ...taskRoutes,
  ...staffingRoutes,
  ...skillRoutes,
  ...qualityRoutes,
  ...pricingRoutes,
  ...approvalRoutes,
  ...deckRoutes,
  ...knowledgeRoutes,
  ...reportingRoutes,
  ...calendarRoutes,
  ...boardRoutes,
  ...workflowRoutes,
  ...offerRoutes,
  ...searchRoutes,
  ...insightRoutes,
  ...agentRoutes,
  ...aiRoutes,
  ...connectorRoutes,
  ...intakeRoutes,
  ...importRoutes,
  ...exportRoutes,
  ...subscriptionRoutes,
  ...platformRoutes,
  ...privacyRoutes,
  ...backupRoutes,
  ...adminRoutes,
];
export const JOBS: Record<string, JobHandler> = {
  ...documentJobs,
  ...analysisJobs,
  ...taskJobs,
  ...auditJobs,
  ...pricingJobs,
  ...deckJobs,
  ...offerJobs,
  ...agentJobs,
  ...connectorJobs,
  ...backupJobs,
  alertes: async (host) => {
    await sendAlerts(host.db);
    await chaseLate(host, host.db);
    await sendReminders(host);
  },
  menage: async (host) => {
    await trimSteps(host);
    await sweep(host);
    await sweepTransfers(host);
  },
  courriel: async (host, job) => sendLetter(host, job.payload.id),
  prelevement: async (host, job) => chargeInvoice(host, job.payload.facture),
};
const ENDS: Record<string, JobEnd> = { ...documentEnds, ...analysisEnds, ...auditEnds, ...agentEnds, ...connectorEnds, ...backupEnds };
catalogue.routes = ROUTES;

// Une étape automatique se franchit dès que l'écriture qui la complète est faite, qu'elle vienne d'une personne ou d'un travail de fond.
afterAffairWrite.push(async (host, db, affair, requestId) => {
  if ((await db.one<{ auto: boolean }>(`select auto_step as auto from affairs where id = $1`, [affair.id]))?.auto)
    await autoAdvance(host, db, affair.id, requestId);
});
export function createApi(core: Core): Hono {
  return mount(core, [
    ...ROUTES,
    route({
      method: 'GET',
      path: '/openapi.json',
      tag: 'Session',
      summary: 'Description OpenAPI',
      access: 'connecte',
      handler: () => openapi(ROUTES, core.version),
    }),
  ]);
}
/** Traite les travaux. `kick` relance la boucle après une écriture ; un minuteur reprend les travaux différés. Plusieurs boucles avancent de front quand la base accepte plusieurs connexions. */
export interface Runner {
  kick(): void;
  idle(): Promise<void>;
  stop(): void;
  /** Reprend ce qu'un arrêt a laissé en plan. `alone` : aucun autre processus ne travaille sur cette base. */ recover(alone: boolean): Promise<void>;
}
export function createRunner(getCore: () => Core, loops = 1): Runner {
  let running: Promise<void> | null = null,
    again = false,
    stopped = false;
  const onEnd: JobEnd = async (host, job, message) => {
    await ENDS[job.type]?.(host, job, message);
    await notify(host.db, [job.createdBy], {
      kind: 'echec',
      title: `${JOB_WORDS[job.type]?.[1] ?? 'Un travail'} a échoué`,
      body: message,
      link: job.affairId ? `/affaires/${job.affairId}` : undefined,
      affairId: job.affairId,
    });
  };
  const handlers = Object.fromEntries(
    Object.entries(JOBS).map(([type, run]): [string, JobHandler] => [
      type,
      async (host, job, report) => {
        await run(host, job, report);
        if (job.affairId && (await host.db.one<{ auto: boolean }>(`select auto_step as auto from affairs where id = $1`, [job.affairId]))?.auto)
          await host.db.tx((t) => autoAdvance(host, t, job.affairId!));
      },
    ]),
  );
  const drain = async () => {
    while (!stopped && ((await runNext(getCore(), handlers, onEnd)) || (await drainEvents(getCore())) || (await drainIndex(getCore()))));
  };
  const loop = async () => {
    do {
      again = false;
      await Promise.all(Array.from({ length: loops }, drain));
    } while (again && !stopped);
  };
  const kick = () => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = loop()
      .catch((e) => console.error('[travaux]', e))
      .finally(() => {
        running = null;
        if (again) kick();
      });
  };
  const timer = setInterval(kick, 15_000);
  (timer as { unref?: () => void }).unref?.();
  return {
    kick,
    idle: async () => {
      while (running) await running;
    },
    recover: (alone) => recoverJobs(getCore(), alone, onEnd),
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
