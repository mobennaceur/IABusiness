/** Trois CRM derrière une même interface : opportunités, comptes, retour des résultats. */
import { clientToken, remote, RemoteError, walk, type Remote } from './http.ts';
import { LOGIN } from './microsoft.ts';

export interface Deal {
  id: string;
  name: string;
  account: string | null;
  accountId: string | null;
  amount: number | null;
  closeOn: string | null;
  stage: string;
  state: 'ouverte' | 'gagnee' | 'perdue';
  owner: string | null;
  summary: string | null;
  url: string | null;
  updatedAt: string;
}
export interface Account {
  id: string;
  name: string;
  sector: string | null;
  city: string | null;
  website: string | null;
  url: string | null;
  updatedAt: string;
}
export interface DealPatch {
  stage?: string;
  amount?: number | null;
  closeOn?: string | null;
  result?: 'gagnee' | 'perdue';
  note?: string;
}
export interface Crm {
  /** Le service clôt une opportunité par une action à lui. Sinon, la clôture passe par une étape, à désigner dans les réglages. */
  closes: boolean;
  /** Un appel réel, qui prouve que les droits suffisent. */
  check(): Promise<string>;
  stages(): Promise<string[]>;
  deals(since: string | null): Promise<Deal[]>;
  accounts(since: string | null): Promise<Account[]>;
  update(id: string, patch: DealPatch): Promise<void>;
}
export interface CrmSettings {
  key: string;
  get(k: string): string;
  secret: string;
}
const site = (raw: string) => raw.replace(/\/+$/, ''),
  num = (x: unknown): number | null => (x === null || x === undefined || x === '' || Number.isNaN(+(x as string)) ? null : +(x as string)),
  day = (x: unknown): string | null => (typeof x === 'string' && /^\d{4}-\d\d-\d\d/.test(x) ? x.slice(0, 10) : null);
const LIMIT = 1000;

/* ---------- Salesforce ---------- */
/** Une apostrophe ou une barre oblique inverse dans une valeur ne doit pas sortir de la chaîne. */
const soql = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
export function salesforce(net: typeof fetch, s: CrmSettings): Crm {
  const home = site(s.get('domaine')),
    api = `/services/data/${s.get('version') || 'v64.0'}`;
  const g = remote({
    name: 'Salesforce',
    net,
    base: home,
    auth: async (fresh) => ({
      authorization: `Bearer ${(await clientToken(net, s.key, 'Salesforce', `${home}/services/oauth2/token`, { client_id: s.get('application'), client_secret: s.secret }, fresh)).value}`,
    }),
    explain: (status, b) => {
      const code = b?.[0]?.errorCode;
      return code === 'INVALID_TYPE'
        ? 'Salesforce : l’utilisateur d’intégration ne voit pas cet objet. Donnez-lui la lecture des opportunités et des comptes.'
        : code === 'NOT_FOUND' && status === 404
          ? 'Salesforce ne connaît pas cette version d’API ou cet enregistrement.'
          : /RESTRICTED_PICKLIST|INVALID_FIELD_FOR/.test(code ?? '')
            ? `Salesforce refuse la valeur envoyée : ${b[0].message}`
            : null;
    },
  });
  const query = (q: string) =>
    walk<any>(`${api}/query?q=${encodeURIComponent(q)}`, LIMIT, async (at) => {
      const r = await g.call('GET', at);
      return { rows: r.records ?? [], next: r.done ? null : r.nextRecordsUrl };
    });
  const after = (since: string | null) => (since ? ` WHERE LastModifiedDate > ${new Date(since).toISOString()}` : '');
  return {
    closes: false,
    async check() {
      const n = (await query('SELECT Id FROM Opportunity LIMIT 1')).length;
      return n ? 'Connexion établie, opportunités lisibles' : 'Connexion établie ; aucune opportunité visible pour l’utilisateur d’intégration';
    },
    stages: async () => (await query('SELECT MasterLabel FROM OpportunityStage WHERE IsActive = true ORDER BY SortOrder')).map((x) => x.MasterLabel),
    deals: async (since) =>
      (
        await query(
          `SELECT Id, Name, AccountId, Account.Name, Amount, CloseDate, StageName, IsClosed, IsWon, Owner.Email, Description, LastModifiedDate FROM Opportunity${after(since)} ORDER BY LastModifiedDate`,
        )
      ).map((x) => ({
        id: x.Id,
        name: x.Name,
        account: x.Account?.Name ?? null,
        accountId: x.AccountId ?? null,
        amount: num(x.Amount),
        closeOn: day(x.CloseDate),
        stage: x.StageName,
        state: x.IsClosed ? (x.IsWon ? 'gagnee' : 'perdue') : 'ouverte',
        owner: x.Owner?.Email?.toLowerCase() ?? null,
        summary: x.Description ?? null,
        url: `${home}/${x.Id}`,
        updatedAt: new Date(x.LastModifiedDate).toISOString(),
      })),
    accounts: async (since) =>
      (await query(`SELECT Id, Name, Industry, BillingCity, Website, LastModifiedDate FROM Account${after(since)} ORDER BY LastModifiedDate`)).map(
        (x) => ({
          id: x.Id,
          name: x.Name,
          sector: x.Industry ?? null,
          city: x.BillingCity ?? null,
          website: x.Website ?? null,
          url: `${home}/${x.Id}`,
          updatedAt: new Date(x.LastModifiedDate).toISOString(),
        }),
      ),
    async update(id, p) {
      const body = {
        ...(p.stage ? { StageName: p.stage } : {}),
        ...(p.amount !== undefined ? { Amount: p.amount } : {}),
        ...(p.closeOn ? { CloseDate: p.closeOn } : {}),
      };
      if (Object.keys(body).length) await g.call('PATCH', `${api}/sobjects/Opportunity/${encodeURIComponent(id)}`, { json: body });
    },
  };
}
export { soql };

/* ---------- HubSpot ---------- */
export function hubspot(net: typeof fetch, s: CrmSettings): Crm {
  const v = s.get('version') || '2026-09',
    g = remote({
      name: 'HubSpot',
      net,
      base: 'https://api.hubapi.com',
      auth: async () => ({ authorization: `Bearer ${s.secret}` }),
      explain: (status, b) =>
        status === 403 && b?.category === 'MISSING_SCOPES'
          ? `HubSpot : il manque un périmètre à l’application.${b.errors?.[0]?.context?.requiredGranularScopes ? ` Demandé : ${b.errors[0].context.requiredGranularScopes.join(', ')}.` : ''}`
          : null,
    });
  // La recherche rend les fiches dans l'ordre de leur modification : chaque passage reprend où le précédent s'est arrêté, quel que soit leur nombre.
  const changed = (object: string, props: string[], since: string | null) =>
    walk<any>('0', LIMIT, async (at) => {
      const r = await g.call('POST', `/crm/objects/${v}/${object}/search`, {
        json: {
          limit: 100,
          properties: props,
          sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'ASCENDING' }],
          ...(since
            ? { filterGroups: [{ filters: [{ propertyName: 'hs_lastmodifieddate', operator: 'GT', value: String(Date.parse(since)) }] }] }
            : {}),
          ...(at === '0' ? {} : { after: at }),
        },
      });
      return { rows: r.results ?? [], next: r.paging?.next?.after };
    });
  const batches = async <T>(ids: string[], read: (part: { id: string }[]) => Promise<T[]>): Promise<T[]> => {
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += 100) out.push(...(await read(ids.slice(i, i + 100).map((id) => ({ id })))));
    return out;
  };
  const pipelines = async (): Promise<any[]> =>
    ((await g.call('GET', `/crm/pipelines/${v}/deals`)).results ?? []).filter((p: any) => !s.get('pipeline') || p.id === s.get('pipeline'));
  return {
    closes: false,
    async check() {
      const p = await pipelines();
      if (!p.length) throw new RemoteError(404, 'HubSpot : le pipeline indiqué n’existe pas.');
      return `Connexion établie : ${p.map((x) => x.label).join(', ')}`;
    },
    stages: async () => (await pipelines()).flatMap((p) => p.stages.map((x: any) => x.label)),
    async deals(since) {
      const steps = new Map((await pipelines()).flatMap((p) => p.stages.map((x: any) => [x.id, x] as const))),
        owners = new Map(
          ((await g.call('GET', `/crm/owners/${v}?limit=500`)).results ?? []).map((o: any) => [String(o.id), String(o.email ?? '').toLowerCase()]),
        );
      const rows = (
        await changed(
          'deals',
          ['dealname', 'amount', 'closedate', 'dealstage', 'pipeline', 'hubspot_owner_id', 'description', 'hs_lastmodifieddate'],
          since,
        )
      ).filter((d) => steps.has(d.properties.dealstage));
      const firms = new Map(
          (
            await batches(
              rows.map((d) => String(d.id)),
              async (inputs) => (await g.call('POST', `/crm/associations/${v}/deals/companies/batch/read`, { json: { inputs } })).results ?? [],
            )
          ).map((x: any) => [String(x.from?.id), x.to?.[0]?.toObjectId ? String(x.to[0].toObjectId) : null] as const),
        ),
        firm = (d: any): string | null => firms.get(String(d.id)) ?? null;
      const names = new Map(
        (
          await batches(
            [...new Set([...firms.values()].filter((x): x is string => !!x))],
            async (inputs) =>
              (await g.call('POST', `/crm/objects/${v}/companies/batch/read`, { json: { properties: ['name'], inputs } })).results ?? [],
          )
        ).map((x: any) => [String(x.id), x.properties.name as string]),
      );
      return rows
        .map((d): Deal => {
          const p = d.properties,
            step: any = steps.get(p.dealstage),
            closed = String(step.metadata?.isClosed) === 'true',
            a = firm(d);
          return {
            id: d.id,
            name: p.dealname ?? 'Transaction sans nom',
            account: a ? (names.get(a) ?? null) : null,
            accountId: a,
            amount: num(p.amount),
            closeOn: day(p.closedate),
            stage: step.label,
            state: !closed ? 'ouverte' : +(step.metadata?.probability ?? 0) >= 1 ? 'gagnee' : 'perdue',
            owner: (owners.get(String(p.hubspot_owner_id)) as string | undefined) || null,
            summary: p.description ?? null,
            url: null,
            updatedAt: p.hs_lastmodifieddate,
          };
        })
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    },
    accounts: async (since) =>
      (await changed('companies', ['name', 'industry', 'city', 'website', 'hs_lastmodifieddate'], since))
        .filter((c) => c.properties.name)
        .map((c) => ({
          id: c.id,
          name: c.properties.name,
          sector: c.properties.industry ?? null,
          city: c.properties.city ?? null,
          website: c.properties.website ?? null,
          url: null,
          updatedAt: c.properties.hs_lastmodifieddate,
        }))
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)),
    async update(id, p) {
      const props: Record<string, unknown> = {};
      if (p.stage) {
        const step = (await pipelines()).flatMap((x) => x.stages).find((x: any) => x.label === p.stage || x.id === p.stage);
        if (!step) throw new RemoteError(400, `HubSpot n’a pas d’étape « ${p.stage} ».`);
        props.dealstage = step.id;
      }
      if (p.amount !== undefined) props.amount = p.amount ?? '';
      if (p.closeOn) props.closedate = p.closeOn;
      if (Object.keys(props).length) await g.call('PATCH', `/crm/objects/${v}/deals/${encodeURIComponent(id)}`, { json: { properties: props } });
    },
  };
}

/* ---------- Dynamics 365 Sales (Dataverse) ---------- */
export function dynamics(net: typeof fetch, s: CrmSettings): Crm {
  const home = site(s.get('organisation')),
    g: Remote = remote({
      name: 'Dynamics 365',
      net,
      base: `${home}/api/data/v9.2`,
      auth: async (fresh) => ({
        authorization: `Bearer ${(await clientToken(net, s.key, 'Dynamics 365', `${LOGIN}/${encodeURIComponent(s.get('annuaire'))}/oauth2/v2.0/token`, { client_id: s.get('application'), client_secret: s.secret, scope: `${home}/.default` }, fresh)).value}`,
        'odata-version': '4.0',
        'odata-maxversion': '4.0',
      }),
      explain: (status, b) =>
        status === 403 && /not a member of the organization/i.test(b?.error?.message ?? '')
          ? 'Dynamics 365 : aucun utilisateur d’application n’est créé pour cette application dans l’environnement.'
          : null,
    });
  const list = (path: string) =>
    walk<any>(path, LIMIT, async (at) => {
      const r = await g.call('GET', at, {
        headers: { prefer: 'odata.maxpagesize=200,odata.include-annotations="OData.Community.Display.V1.FormattedValue"' },
      });
      return { rows: r.value ?? [], next: r['@odata.nextLink'] };
    });
  const after = (since: string | null) => (since ? `&$filter=modifiedon gt ${new Date(since).toISOString()}` : ''),
    label = (x: any, f: string) => x[`${f}@OData.Community.Display.V1.FormattedValue`] ?? null,
    page = (entity: string, id: string) => `${home}/main.aspx?etn=${entity}&id=${id}&pagetype=entityrecord`;
  return {
    closes: true,
    async check() {
      await g.call('GET', '/WhoAmI');
      const n = (await list('/opportunities?$select=opportunityid&$top=1')).length;
      return n ? 'Connexion établie, opportunités lisibles' : 'Connexion établie ; aucune opportunité visible pour l’utilisateur d’application';
    },
    stages: async () => [...new Set((await list('/opportunities?$select=stepname&$top=500')).map((x) => x.stepname).filter(Boolean))].sort(),
    deals: async (since) =>
      (
        await list(
          `/opportunities?$select=name,estimatedvalue,estimatedclosedate,statecode,stepname,description,modifiedon,_parentaccountid_value&$expand=parentaccountid($select=name),owninguser($select=internalemailaddress)&$orderby=modifiedon${after(since)}`,
        )
      ).map((x) => ({
        id: x.opportunityid,
        name: x.name,
        account: x.parentaccountid?.name ?? label(x, '_parentaccountid_value'),
        accountId: x._parentaccountid_value ?? null,
        amount: num(x.estimatedvalue),
        closeOn: day(x.estimatedclosedate),
        stage: x.stepname ?? label(x, 'statecode') ?? '',
        state: x.statecode === 1 ? 'gagnee' : x.statecode === 2 ? 'perdue' : 'ouverte',
        owner: x.owninguser?.internalemailaddress?.toLowerCase() ?? null,
        summary: x.description ?? null,
        url: page('opportunity', x.opportunityid),
        updatedAt: new Date(x.modifiedon).toISOString(),
      })),
    accounts: async (since) =>
      (await list(`/accounts?$select=name,address1_city,websiteurl,industrycode,modifiedon&$orderby=modifiedon${after(since)}`)).map((x) => ({
        id: x.accountid,
        name: x.name,
        sector: label(x, 'industrycode'),
        city: x.address1_city ?? null,
        website: x.websiteurl ?? null,
        url: page('account', x.accountid),
        updatedAt: new Date(x.modifiedon).toISOString(),
      })),
    async update(id, p) {
      const body = {
        ...(p.stage ? { stepname: p.stage } : {}),
        ...(p.amount !== undefined ? { estimatedvalue: p.amount } : {}),
        ...(p.closeOn ? { estimatedclosedate: p.closeOn } : {}),
      };
      if (Object.keys(body).length) await g.call('PATCH', `/opportunities(${id})`, { json: body });
      // La clôture d'une opportunité passe par une action de Dataverse, qui crée aussi l'activité de clôture.
      if (p.result)
        await g.call('POST', p.result === 'gagnee' ? '/WinOpportunity' : '/LoseOpportunity', {
          json: {
            Status: p.result === 'gagnee' ? 3 : 4,
            OpportunityClose: {
              subject: p.note ?? (p.result === 'gagnee' ? 'Affaire gagnée' : 'Affaire perdue'),
              'opportunityid@odata.bind': `/opportunities(${id})`,
            },
          },
        });
    },
  };
}
