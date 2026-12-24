/** Connexions d'une entreprise : lecture, secrets ouverts au moment de l'appel, liens avec les objets externes. */
import { CONNECTORS, type ConnectionStatus, type ConnectorKind, type Check, type Use } from '@shared/connectors.ts';
import type { EventKey } from '@shared/events.ts';
import { dynamics, hubspot, salesforce, type Crm } from '../../integrations/crm.ts';
import type { Connection as Platform } from '../../integrations/competences.ts';
import { forgetTokens, type Remote } from '../../integrations/http.ts';
import { jira, type JiraSettings } from '../../integrations/jira.ts';
import { graph, sendMail } from '../../integrations/microsoft.ts';
import type { Host } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError, notFound, unavailable } from '../../kernel/errors.ts';
import { tenantMail } from '../../kernel/mail.ts';

export interface Row {
  id: string;
  kind: ConnectorKind;
  name: string;
  settings: Record<string, any>;
  secrets: Record<string, string>;
  uses: Use[];
  events: EventKey[];
  status: ConnectionStatus;
  checks: Check[];
  checkedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}
export interface Opened extends Row {
  /** Valeur d'un réglage, ou sa valeur de départ. */ get(key: string): string;
  map(key: string): Record<string, string>;
  /** Secret déjà déchiffré. */ secret(key?: string): string;
  /** Une affaire restreinte peut-elle sortir par ici ? */ confidential: boolean;
  tokenKey: string;
}

export async function rowOf(db: Db, id: string): Promise<Row> {
  const r = await db.one<Row>(`select * from connections where id = $1`, [id]);
  if (!r) throw notFound('Connexion');
  return r;
}
export async function openRow(host: Host, r: Row): Promise<Opened> {
  const def = CONNECTORS[r.kind],
    open: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.secrets)) open[k] = await host.vault.open(v);
  const get = (key: string): string => {
    const v = r.settings[key];
    return typeof v === 'string' && v !== '' ? v : (def.fields.find((f) => f.key === key)?.initial ?? '');
  };
  return {
    ...r,
    get,
    map: (key) => (r.settings[key] && typeof r.settings[key] === 'object' ? r.settings[key] : {}),
    secret: (key = 'secret') => open[key] ?? '',
    confidential: get('restreintes') === 'oui',
    tokenKey: `${r.id}:${r.updatedAt}`,
  };
}
export const openConnection = async (host: Host, id: string): Promise<Opened> => openRow(host, await rowOf(host.db, id));
/** Connexions prêtes pour un usage. Un usage dont le dernier essai a échoué reste fermé, sans arrêter les autres. */
const PASSED = `not exists (select 1 from jsonb_array_elements(checks) x where x->>'use' = $1 and not (x->>'ok')::boolean)`;
export const readyFor = (db: Db, use: Use): Promise<Row[]> =>
  db.q<Row>(`select * from connections where status = 'operationnelle' and uses ? $1 and ${PASSED} order by created_at`, [use]);
export async function connectionFor(host: Host, use: Use, what: string): Promise<Opened> {
  const [r] = await readyFor(host.db, use);
  if (!r) throw unavailable(`${what} n’est pas connecté. Un administrateur peut l’activer dans Connecteurs.`);
  return openRow(host, r);
}

export const crmOf = (host: Host, c: Opened): Crm =>
  ({ salesforce, hubspot, dynamics })[c.kind as 'salesforce' | 'hubspot' | 'dynamics'](host.net, { key: c.tokenKey, get: c.get, secret: c.secret() });
export const graphOf = (host: Host, c: Opened): Remote =>
  graph(host.net, { key: c.tokenKey, tenant: c.get('annuaire'), client: c.get('application'), secret: c.secret() });
export const jiraSettings = (c: Opened): JiraSettings => ({
  site: c.get('site'),
  account: c.get('compte'),
  token: c.secret(),
  project: c.get('projet'),
  type: c.get('type'),
});
export const jiraOf = (host: Host, c: Opened): Remote => jira(host.net, jiraSettings(c));
export const platformOf = (host: Host, c: Opened): Platform => ({
  baseUrl: c.get('adresse'),
  authHeader: c.get('enTete'),
  secret: c.secret() || null,
  net: host.net,
});
/** Change l'état d'une connexion sans toucher à sa date de réglage, qui sert de version aux jetons. */
export async function mark(db: Db, id: string, status: ConnectionStatus, error: string | null, checks?: Check[]): Promise<void> {
  await db.q(
    `update connections set status = case when status = 'suspendue' then status else $2 end, last_error = $3, checked_at = case when $4::jsonb is null then checked_at else now() end, checks = coalesce($4::jsonb, checks) where id = $1`,
    [id, status, error, checks ? JSON.stringify(checks) : null],
  );
}
export const dropTokens = (id: string): void => forgetTokens(`${id}:`);

/* ---------- Liens avec les objets externes ---------- */
export interface Link {
  id: string;
  connectionId: string;
  objectType: string;
  objectId: string;
  affairId: string | null;
  externalId: string;
  externalUrl: string | null;
  stamp: string | null;
  data: any;
  syncedAt: string;
}
export const linkOf = (db: Db, connection: string, type: string, objectId: string) =>
  db.one<Link>(`select * from external_links where connection_id = $1 and object_type = $2 and object_id = $3`, [connection, type, objectId]);
export const linkBack = (db: Db, connection: string, type: string, externalId: string) =>
  db.one<Link>(`select * from external_links where connection_id = $1 and object_type = $2 and external_id = $3`, [connection, type, externalId]);
export const linksOf = (db: Db, connection: string, type: string) =>
  db.q<Link>(`select * from external_links where connection_id = $1 and object_type = $2`, [connection, type]);
export async function saveLink(
  db: Db,
  l: {
    connectionId: string;
    objectType: string;
    objectId: string;
    affairId?: string | null;
    externalId: string;
    externalUrl?: string | null;
    stamp?: string | null;
    data?: unknown;
  },
): Promise<void> {
  await db.q(
    `insert into external_links (id, connection_id, object_type, object_id, affair_id, external_id, external_url, stamp, data) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    on conflict (connection_id, object_type, object_id) do update set external_id = excluded.external_id, external_url = coalesce(excluded.external_url, external_links.external_url), stamp = excluded.stamp, data = excluded.data, synced_at = now()`,
    [
      newId('lie'),
      l.connectionId,
      l.objectType,
      l.objectId,
      l.affairId ?? null,
      l.externalId,
      l.externalUrl ?? null,
      l.stamp ?? null,
      JSON.stringify(l.data ?? {}),
    ],
  );
}
export const dropLink = (db: Db, id: string) => db.remove('external_links', id);

/* ---------- Courriels par la boîte de l'entreprise ---------- */
tenantMail.ready = async (db) => (await readyFor(db, 'courriel')).length > 0;
tenantMail.open = async (host) => {
  const [r] = (await readyFor(host.db, 'courriel')).filter((x) => x.kind === 'microsoft365');
  if (!r) return null;
  const c = await openRow(host, r),
    g = graphOf(host, c),
    box = c.get('boiteEnvoi');
  return {
    ready: true,
    from: box,
    async send(m) {
      await sendMail(g, box, m);
    },
  };
};
export const wrongUse = () => new AppError(409, 'usage', 'Cet usage n’est pas activé sur la connexion.');
