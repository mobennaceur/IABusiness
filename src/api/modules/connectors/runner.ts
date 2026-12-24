/** Exécution des synchronisations et essais de connexion. */
import { CONNECTORS, type Check, type Use } from '@shared/connectors.ts';
import { plural } from '@shared/format.ts';
import { checkPlatform } from '../../integrations/competences.ts';
import { RemoteError } from '../../integrations/http.ts';
import { checkJira } from '../../integrations/jira.ts';
import { driveOf, folderAt, planBuckets, sendMail } from '../../integrations/microsoft.ts';
import type { Core, Host } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { enqueue, FatalJobError, type JobEnd, type JobHandler } from '../../kernel/jobs.ts';
import { notify } from '../../kernel/notify.ts';
import { meter } from '../../kernel/tenancy.ts';
import { deliver, send } from './events.ts';
import { crmOf, graphOf, jiraOf, jiraSettings, mark, openConnection, platformOf, readyFor, type Opened } from './store.ts';
import { driveTarget, Report, SYNCS } from './sync.ts';

type Probe = (host: Host, c: Opened, who: string) => Promise<string>;
const person = (address: string) => `/users/${encodeURIComponent(address)}`;
const MICROSOFT: Partial<Record<Use, Probe>> = {
  async fichiers(host, c) {
    const g = graphOf(host, c),
      d = await driveOf(g, driveTarget(c)),
      f = await folderAt(g, d.id, c.get('dossier'));
    return `Dépôt trouvé : ${d.name}, dossier « ${f.name} »`;
  },
  async agenda(host, c, who) {
    const r = await graphOf(host, c).call('GET', `${person(who)}/calendar?$select=id,name,canEdit`);
    if (r.canEdit === false) throw new RemoteError(403, 'Agenda lisible, mais sans droit d’écriture.');
    return `Agenda de ${who} accessible en écriture`;
  },
  async courriel(host, c, who) {
    await sendMail(graphOf(host, c), c.get('boiteEnvoi'), {
      to: who,
      subject: 'Essai d’envoi',
      text: 'Ce message confirme que les courriels partent de cette boîte.',
    });
    return `Message d’essai envoyé à ${who} depuis ${c.get('boiteEnvoi')}`;
  },
  async reception(host, c) {
    const f = await graphOf(host, c).call('GET', `${person(c.get('boiteReception'))}/mailFolders/inbox?$select=displayName,totalItemCount`);
    return `Boîte ${c.get('boiteReception')} lisible, ${f.totalItemCount} messages`;
  },
  async taches(host, c) {
    const g = graphOf(host, c),
      p = await g.call('GET', `/planner/plans/${encodeURIComponent(c.get('plan'))}?$select=title`),
      b = await planBuckets(g, c.get('plan'));
    if (c.get('compartiment') && !b.some((x) => x.id === c.get('compartiment')))
      throw new RemoteError(404, `Le compartiment indiqué n’est pas dans le plan « ${p.title} ».`);
    return `Plan trouvé : ${p.title}`;
  },
  async annuaire(host, c) {
    const g = graphOf(host, c);
    if (c.get('groupe'))
      return `Groupe trouvé : ${(await g.call('GET', `/groups/${encodeURIComponent(c.get('groupe'))}?$select=displayName`)).displayName}`;
    await g.call('GET', '/users?$top=1&$select=id');
    return 'Annuaire lisible';
  },
};
const probesOf = (c: Opened): Partial<Record<Use, Probe>> => {
  if (c.kind === 'microsoft365') return MICROSOFT;
  if (c.kind === 'jira') return { taches: (h, k) => checkJira(jiraOf(h, k), jiraSettings(k)) };
  if (c.kind === 'competences') return { consultants: (h, k) => checkPlatform(platformOf(h, k)) };
  if (c.kind === 'entree') return { entree: async () => 'Adresse prête à recevoir' };
  if (c.kind === 'teams' || c.kind === 'slack' || c.kind === 'webhook')
    return {
      evenements: async (h, k) => {
        const r = await send(
          h,
          k,
          {
            evenement: 'essai',
            le: new Date().toISOString(),
            resume: `La connexion « ${k.name} » fonctionne.`,
            par: null,
            entreprise: { id: h.tenant.id, nom: h.tenant.name },
            objet: { type: 'connecteur', id: k.id },
          },
          newId('env'),
        );
        return `Message d’essai accepté (réponse ${r.status}, ${r.ms} ms)`;
      },
    };
  return {
    opportunites: (h, k) => crmOf(h, k).check(),
    async comptes(h, k) {
      await crmOf(h, k).accounts(new Date().toISOString());
      return 'Comptes lisibles';
    },
    async retour(h, k) {
      const crm = crmOf(h, k),
        map = k.map('correspondance'),
        wanted = Object.values(map).filter(Boolean),
        known = wanted.length || !crm.closes ? await crm.stages() : [],
        wrong = wanted.filter((s) => known.length && !known.includes(s)),
        left = crm.closes ? [] : (['gagnee', 'perdue'] as const).filter((m) => !map[m]);
      if (wrong.length) throw new RemoteError(400, `Étapes inconnues du CRM : ${wrong.join(', ')}. Étapes trouvées : ${known.join(', ')}.`);
      if (left.length)
        throw new RemoteError(
          400,
          `Indiquez l’étape du CRM pour une affaire ${left.map((m) => (m === 'gagnee' ? 'gagnée' : 'perdue')).join(' et pour une affaire ')} : sans elle, l’opportunité y resterait ouverte.${known.length ? ` Étapes trouvées : ${known.join(', ')}.` : ''}`,
        );
      return wanted.length
        ? `${plural(wanted.length, 'étape reconnue', 'étapes reconnues')}, montant et résultat écrits`
        : 'Le montant et le résultat seront écrits ; aucune étape intermédiaire n’est renseignée';
    },
  };
};
/** Essaie chaque usage par un appel réel. Un usage en échec se ferme seul ; la connexion reste ouverte pour les autres. */
export async function probe(host: Host, id: string, who: string): Promise<Check[]> {
  const c = await openConnection(host, id),
    probes = probesOf(c),
    out: Check[] = [];
  for (const use of c.uses) {
    const label = CONNECTORS[c.kind].uses.find((u) => u.key === use)?.label ?? use,
      run = probes[use];
    try {
      out.push({ use, label, ok: true, message: run ? await run(host, c, who) : 'Aucun essai possible pour cet usage' });
    } catch (e: any) {
      if (!(e instanceof RemoteError)) throw e;
      out.push({ use, label, ok: false, message: e.message });
    }
  }
  const ok = out.filter((x) => x.ok).length,
    first = out.find((x) => !x.ok);
  await mark(host.db, id, ok ? 'operationnelle' : 'en_erreur', first ? `${first.label} : ${first.message}` : null, out);
  if (ok)
    await host.db.q(
      `update connection_syncs set next_run_at = now() where connection_id = $1 and every_minutes is not null and next_run_at is null`,
      [id],
    );
  return out;
}

/** Durée au-delà de laquelle une synchronisation s'arrête : un service lent n'occupe pas la file de tous. */
export const SYNC_LIMIT = { ms: 15 * 60_000 };
export async function runSync(
  given: Host,
  connectionId: string,
  task: Use,
  o: { trigger?: string; userId?: string | null; progress?(p: number, s: string): Promise<void> } = {},
): Promise<{ runId: string; report: Report; /** Motif d'un passage qui n'a rien pu faire. */ failure: string | null } | null> {
  const slow = AbortSignal.timeout(SYNC_LIMIT.ms),
    host: Host = {
      ...given,
      net: ((input, init) => given.net(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, slow]) : slow })) as typeof fetch,
    },
    { db } = host,
    run = SYNCS[task];
  if (!run) throw new FatalJobError('Cet usage ne se synchronise pas.');
  if (
    await db.one(
      `select 1 from connection_runs where connection_id = $1 and task = $2 and status = 'en_cours' and started_at > now() - interval '30 minutes'`,
      [connectionId, task],
    )
  )
    return null;
  const conn = await openConnection(host, connectionId),
    runId = newId('syn'),
    out = new Report();
  if (!(await readyFor(db, task)).some((r) => r.id === connectionId))
    throw new FatalJobError(
      conn.status === 'operationnelle'
        ? 'Cet usage n’est pas activé, ou son dernier essai a échoué.'
        : 'La connexion n’est pas opérationnelle. Lancez un essai.',
    );
  const sync = await db.one<any>(`select * from connection_syncs where connection_id = $1 and task = $2`, [connectionId, task]);
  await db.insert('connection_runs', { id: runId, connectionId, task, trigger: o.trigger ?? 'manuel', requestedBy: o.userId ?? null });
  let status = 'terminee',
    message = '';
  try {
    await run({ host, db, conn, cursor: sync?.cursor ?? null, out, progress: o.progress ?? (async () => {}) });
    message = out.message;
    if (out.failed) status = out.created || out.updated || out.skipped ? 'partielle' : 'echec';
  } catch (e: any) {
    status = 'echec';
    message = slow.aborted
      ? 'Arrêtée après quinze minutes : le service répond trop lentement ou renvoie une liste sans fin.'
      : String(e?.message ?? e).slice(0, 500);
    out.note(message, false);
    // Un accès refusé ne se rétablit pas seul : la connexion s'arrête et les administrateurs sont prévenus une fois.
    if (e instanceof RemoteError && (e.remote === 401 || e.remote === 403 || e.remote === 400)) {
      await mark(db, connectionId, 'en_erreur', message);
      const admins = (
        await db.q<{ id: string }>(
          `select distinct u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'admin.integrations' = any(r.permissions)`,
        )
      ).map((u) => u.id);
      await notify(db, admins, {
        kind: 'alerte',
        title: `La connexion « ${conn.name} » est arrêtée`,
        body: message,
        link: `/connecteurs/${connectionId}`,
        dedupe: `connexion-${connectionId}-${new Date().toISOString().slice(0, 10)}`,
      });
    }
  }
  await db.q(
    `update connection_runs set status = $2, read_count = $3, created_count = $4, updated_count = $5, skipped_count = $6, failed_count = $7, message = $8, lines = $9, finished_at = now() where id = $1`,
    [runId, status, out.read, out.created, out.updated, out.skipped, out.failed, message, JSON.stringify(out.lines)],
  );
  if (sync)
    await db.q(
      `update connection_syncs set last_run_at = now(), last_status = $2, cursor = coalesce($3::jsonb, cursor), next_run_at = case when every_minutes is null then null else now() + make_interval(mins => every_minutes) end where id = $1`,
      [sync.id, status, out.cursor === undefined ? null : JSON.stringify(out.cursor)],
    );
  await db.q(`delete from connection_runs where connection_id = $1 and started_at < now() - interval '90 days'`, [connectionId]);
  await meter(db, 'synchronisations');
  return { runId, report: out, failure: status === 'echec' ? message || 'Aucun élément n’a pu être traité.' : null };
}
export const connectorJobs: Record<string, JobHandler> = {
  // Un passage en échec est un travail en échec : il se lit comme tel dans la file et dans la supervision.
  synchronisation: async (host, job, report) => {
    const r = await runSync(host, job.payload.connectionId, job.payload.task, {
      trigger: job.payload.trigger,
      userId: job.createdBy,
      progress: report,
    });
    if (r?.failure) throw new FatalJobError(r.failure);
  },
  livraison: async (host, job) => deliver(host, job.payload.id, job.attempts >= job.maxAttempts),
};
/** Un passage coupé par un arrêt du service se lit comme tel dans l'historique, et le suivant n'attend pas. */
export const connectorEnds: Record<string, JobEnd> = {
  synchronisation: async (host, job, message) => {
    await host.db.q(
      `update connection_runs set status = 'echec', message = $3, finished_at = now() where connection_id = $1 and task = $2 and status = 'en_cours'`,
      [job.payload.connectionId, job.payload.task, message.slice(0, 500)],
    );
  },
};
/** Met en file les synchronisations arrivées à échéance. Plusieurs processus peuvent l'appeler : la date suivante est posée avant la mise en file. */
export async function scheduleSyncs(core: Core): Promise<number> {
  const due = await core.platform.q<{ tenantId: string; id: string }>(
    `select s.tenant_id, s.id from connection_syncs s join connections c on c.id = s.connection_id and c.tenant_id = s.tenant_id join tenants t on t.id = s.tenant_id where c.status = 'operationnelle' and t.status in ('essai', 'active') and s.every_minutes is not null and s.next_run_at <= now() limit 200`,
  );
  let n = 0;
  for (const d of due) {
    const host = await core.at(d.tenantId);
    if (!host.tenant.features.has('connecteurs')) continue;
    await host.db.tx(async (t: Db) => {
      const s = await t.one<any>(
        `update connection_syncs set next_run_at = now() + make_interval(mins => every_minutes) where id = $1 and next_run_at <= now() returning connection_id, task`,
        [d.id],
      );
      if (s) {
        await enqueue(t, 'synchronisation', { connectionId: s.connectionId, task: s.task, trigger: 'planifie' }, { maxAttempts: 1 });
        n++;
      }
    });
  }
  if (n) core.kick();
  return n;
}
