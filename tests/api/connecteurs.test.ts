/** Connecteurs face à des doubles de protocole : ce qui part vers Microsoft, Salesforce, HubSpot, Dynamics, Jira, Teams et les webhooks, et ce qui en revient. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { randomBytes } from 'node:crypto';
import type { Client } from '../../src/api/client.ts';
import { pace } from '../../src/api/integrations/http.ts';
import { openVault } from '../../src/api/kernel/vault.ts';
import { sign, verifySignature } from '../../src/api/modules/connectors/events.ts';
import { scheduleSyncs } from '../../src/api/modules/connectors/runner.ts';
import { AFFAIRS, bench, refusal, type Bench } from '../banc.ts';
import { salesforce } from '../../src/api/integrations/crm.ts';
import { walk } from '../../src/api/integrations/http.ts';
import { fakeNet, type Call } from '../doubles.ts';

let b: Bench, admin: Client, lead: Client, sales: Client;
const far = fakeNet([]),
  GUID = '11111111-2222-3333-4444-555555555555';
beforeAll(async () => {
  pace.wait = async () => {};
  b = await bench({ core: { net: far.net, vault: await openVault(randomBytes(32).toString('base64')), origin: 'https://adjugo.exemple' } });
  admin = await b.as('Noël');
  lead = await b.as('Lacaze');
  sales = await b.as('Ferrand');
});
afterAll(() => b.close());
beforeEach(() => {
  far.calls.length = 0;
});
const seen = (re: RegExp): Call[] => far.calls.filter((c) => re.test(`${c.method} ${c.path}`));
const token = (re: RegExp) => ['POST', re, () => ({ access_token: 'jeton', expires_in: 3600 })] as const;
const sync = async (id: string, task: string) => {
  await admin.post(`/connecteurs/${id}/synchronisations/${task}`);
  await b.idle();
  return (await admin.get<any>(`/connecteurs/${id}/historique`)).runs.find((r: any) => r.task === task);
};
const one = async (id: string) => (await admin.get<any>('/connecteurs')).connections.find((x: any) => x.id === id);

describe('configuration', () => {
  it('garde les secrets dans le coffre, ne les rend jamais et les efface quand l’adresse change', async () => {
    const { id } = await admin.post<any>('/connecteurs', {
      kind: 'salesforce',
      settings: { domaine: 'https://un.my.salesforce.com', application: 'cle' },
      secrets: { secret: 'tres-secret' },
      uses: ['opportunites'],
    });
    const row = (await b.db.one<any>(`select secrets from connections where id = $1`, [id]))!;
    expect(row.secrets.secret).toMatch(/^v1:/);
    expect(JSON.stringify(await admin.get('/connecteurs'))).not.toContain('tres-secret');
    expect(await one(id)).toMatchObject({ status: 'a_verifier', secrets: ['secret'] });
    await admin.patch(`/connecteurs/${id}`, { settings: { etapes: 'Proposal' } });
    expect((await one(id)).secrets).toEqual(['secret']);
    await admin.patch(`/connecteurs/${id}`, { settings: { domaine: 'https://deux.my.salesforce.com' } });
    expect(await one(id)).toMatchObject({ status: 'a_configurer', secrets: [] });
    expect(JSON.stringify(await b.db.q(`select details from audit_log where object_type = 'connecteur'`))).not.toContain('tres-secret');
    await admin.del(`/connecteurs/${id}`);
  });
  it('refuse une adresse sans chiffrement, un réglage inconnu, un format faux et un profil sans droit', async () => {
    expect((await refusal(admin.post('/connecteurs', { kind: 'webhook', settings: { adresse: 'http://exemple.fr/crochet' } }))).message).toContain(
      'https',
    );
    expect((await refusal(admin.post('/connecteurs', { kind: 'jira', settings: { inconnu: 'x' } }))).status).toBe(400);
    expect((await refusal(admin.post('/connecteurs', { kind: 'jira', settings: { projet: 'ao minuscule' } }))).message).toContain('Clé du projet');
    expect((await refusal(lead.get('/connecteurs'))).status).toBe(403);
  });
  it('dit ce qui manque et n’essaie pas une connexion incomplète', async () => {
    const { id } = await admin.post<any>('/connecteurs', {
      kind: 'microsoft365',
      settings: { annuaire: 'contoso.onmicrosoft.com', application: GUID },
      secrets: { secret: 's' },
      uses: ['fichiers'],
    });
    expect((await one(id)).status).toBe('a_configurer');
    expect((await refusal(admin.post(`/connecteurs/${id}/essai`))).message).toContain('manquent');
    expect(far.calls).toHaveLength(0);
    await admin.del(`/connecteurs/${id}`);
  });
});

it('propose à l’éditeur de workflow les connexions qu’une étape peut appeler', async () => {
  const { id } = await admin.post<any>('/connecteurs', { kind: 'webhook', settings: { adresse: 'https://exemple.fr/crochet' } });
  expect((await admin.get<any[]>('/workflows/cibles')).map((x) => [x.id, x.kind])).toContainEqual([id, 'webhook']);
  expect((await refusal(lead.get('/workflows/cibles'))).status).toBe(403);
  await admin.del(`/connecteurs/${id}`);
});
describe('Microsoft 365', () => {
  let id: string;
  const folders = new Map<string, string>(),
    files = new Map<string, any[]>(),
    events = new Map<string, any>();
  let n = 0;
  const drive = 'https://graph.microsoft.com/v1.0/drives/d1';
  const item = (x: any) => ({ webUrl: `https://contoso.sharepoint.com/${x.id}`, ...x });
  beforeAll(async () => {
    far.add(
      token(/login\.microsoftonline\.com\/contoso\.onmicrosoft\.com\/oauth2\/v2\.0\/token/) as any,
      ['GET', /\/sites\/contoso\.sharepoint\.com:\/sites\/ao\?/, () => ({ id: 's1', displayName: 'Avant-vente' })],
      ['GET', /\/sites\/s1\/drive\?/, () => ({ id: 'd1', name: 'Documents' })],
      ['GET', /\/drives\/d1\/root\?/, () => item({ id: 'root', name: 'root', folder: {} })],
      [
        'GET',
        /\/drives\/d1\/items\/([^/:]+):\/([^:?]+)$/,
        (_c, m) => {
          const f = folders.get(`${m[1]}/${m[2]}`);
          return f ? item({ id: f, name: m[2], folder: {} }) : { status: 404, json: { error: { code: 'itemNotFound' } } };
        },
      ],
      [
        'POST',
        /\/drives\/d1\/items\/([^/]+)\/children$/,
        (c, m) => {
          const at = `dossier${++n}`;
          folders.set(`${m[1]}/${c.body.name}`, at);
          return { status: 201, json: item({ id: at, name: c.body.name, folder: {} }) };
        },
      ],
      ['GET', /\/drives\/d1\/items\/([^/]+)\/children\?/, (_c, m) => ({ value: files.get(m[1]!) ?? [] })],
      [
        'GET',
        /\/drives\/d1\/items\/([^/]+)\/content$/,
        (_c, m) => ({ bytes: new TextEncoder().encode(`Règlement de la consultation, pièce ${m[1]}. La remise des offres est fixée au 3 mars.`) }),
      ],
      [
        'PUT',
        /\/drives\/d1\/items\/([^/:]+):\/([^:]+):\/content/,
        (_c, m) => {
          const i = item({ id: `f${++n}`, name: m[2], size: 10, cTag: 'v1', file: {} });
          files.set(m[1]!, [...(files.get(m[1]!) ?? []), i]);
          return { status: 201, json: i };
        },
      ],
      ['GET', /\/users\/[^/]+\/calendar\?/, () => ({ id: 'cal', canEdit: true })],
      [
        'POST',
        /\/users\/([^/]+)\/events$/,
        (c, m) => {
          const e = { id: `ev${++n}`, box: m[1], ...c.body };
          events.set(e.id, e);
          return { status: 201, json: e };
        },
      ],
      [
        'PATCH',
        /\/users\/[^/]+\/events\/(\w+)$/,
        (c, m) => {
          Object.assign(events.get(m[1]!), c.body);
          return { id: m[1] };
        },
      ],
      [
        'DELETE',
        /\/users\/[^/]+\/events\/(\w+)$/,
        (_c, m) => {
          events.delete(m[1]!);
          return { status: 204 };
        },
      ],
      ['POST', /\/sendMail$/, () => ({ status: 202 })],
      ['GET', /\/mailFolders\/inbox\?/, () => ({ displayName: 'Boîte de réception', totalItemCount: 3 })],
      [
        'GET',
        /\/mailFolders\/inbox\/messages\?/,
        () => ({
          value: [
            {
              id: 'm1',
              internetMessageId: '<a@b>',
              subject: 'TR: Consultation infogérance',
              from: { emailAddress: { name: 'Achats', address: 'achats@client.exemple' } },
              receivedDateTime: '2026-12-20T09:00:00Z',
              bodyPreview: 'Vous trouverez le dossier joint.',
              hasAttachments: true,
            },
          ],
        }),
      ],
      [
        'GET',
        /\/messages\/m1\/attachments\?/,
        () => ({
          value: [
            { '@odata.type': '#microsoft.graph.fileAttachment', id: 'a1', name: 'reglement.txt', contentType: 'text/plain', size: 40 },
            { '@odata.type': '#microsoft.graph.fileAttachment', id: 'a2', name: 'logo.exe', contentType: 'application/x', size: 40 },
          ],
        }),
      ],
      ['GET', /\/attachments\/\w+\/\$value$/, () => ({ bytes: new TextEncoder().encode('Règlement joint au message') })],
    );
    id = (
      await admin.post<any>('/connecteurs', {
        kind: 'microsoft365',
        settings: {
          annuaire: 'contoso.onmicrosoft.com',
          application: GUID,
          site: 'https://contoso.sharepoint.com/sites/ao',
          dossier: 'AO',
          boiteEnvoi: 'ao@contoso.fr',
          boiteReception: 'consultations@contoso.fr',
        },
        secrets: { secret: 's' },
        uses: ['fichiers', 'agenda', 'courriel', 'reception'],
      })
    ).id;
  });
  it('essaie chaque usage et ne demande un jeton qu’une fois', async () => {
    const r = await admin.post<any>(`/connecteurs/${id}/essai`);
    expect(r.checks.map((c: any) => [c.use, c.ok])).toEqual([
      ['fichiers', true],
      ['agenda', true],
      ['courriel', true],
      ['reception', true],
    ]);
    expect(r.status).toBe('operationnelle');
    expect(seen(/oauth2\/v2.0\/token/)).toHaveLength(1);
    expect(seen(/token/)[0]!.body).toMatchObject({ grant_type: 'client_credentials', scope: 'https://graph.microsoft.com/.default' });
  });
  it('crée un dossier par affaire, reprend les pièces déposées, puis seulement ce qui change', async () => {
    const first = await sync(id, 'fichiers');
    expect(first.status).toBe('terminee');
    expect(first.createdCount).toBeGreaterThan(3);
    const link = (await b.db.one<any>(
      `select l.* from external_links l join affairs a on a.id = l.object_id where l.object_type = 'dossier' and a.name = $1`,
      [AFFAIRS['013']],
    ))!;
    files.set(link.externalId, [item({ id: 'p1', name: 'Reglement.txt', size: 90, cTag: 'v1', file: { mimeType: 'text/plain' } })]);
    expect(await sync(id, 'fichiers')).toMatchObject({ createdCount: 1 });
    const a = await b.affair('013'),
      doc = (await b.db.one<any>(
        `select d.*, v.parse_status from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version where d.affair_id = $1 and d.name = 'Reglement'`,
        [a.id],
      ))!;
    expect(doc).toMatchObject({ currentVersion: 1, parseStatus: 'lu' });
    expect(await sync(id, 'fichiers')).toMatchObject({ createdCount: 0, updatedCount: 0 });
  });
  it('n’écrit rien chez Microsoft pour une affaire restreinte', async () => {
    const secret = await b.db.q<any>(
      `select a.id, u.last_name from affairs a join users u on u.id = a.owner_id where a.confidentiality = 'restreinte' and a.closed_at is null`,
    );
    expect(secret.length).toBeGreaterThan(0);
    expect(await b.db.q(`select 1 from external_links where affair_id = any($1::text[])`, [secret.map((x) => x.id)])).toHaveLength(0);
    const holder = await b.as(secret[0].lastName);
    expect((await refusal(holder.post(`/affaires/${secret[0].id}/dossier-partage`))).message).toContain('restreinte');
  });
  it('dépose des documents choisis et reconnaît ses propres dépôts', async () => {
    const a = await b.affair('013'),
      d = (await b.db.one<any>(
        `select id from documents where affair_id = $1 and deleted_at is null and kind not in ('chiffrage', 'proposition') limit 1`,
        [a.id],
      ))!;
    expect((await lead.post<any>(`/affaires/${a.id}/dossier-partage/depot`, { documentIds: [d.id] })).done).toHaveLength(1);
    const list = await lead.get<any>(`/affaires/${a.id}/dossier-partage`);
    expect(list.files.map((f: any) => f.state).sort()).toEqual(['depose', 'importe']);
  });
  it('pose les échéances dans l’agenda du responsable et les déplace avec elles', async () => {
    const r = await sync(id, 'agenda');
    expect(r.createdCount).toBeGreaterThan(2);
    const a = await b.affair('013'),
      before = [...events.values()].find((e) => e.subject.startsWith('Remise') && e.subject.includes(a.reference))!;
    expect(before.box).toMatch(/@/);
    expect(before.transactionId).toContain(a.id);
    await b.db.update('affairs', a.id, { dueAt: new Date(new Date(a.dueAt).getTime() + 3 * 86_400_000).toISOString() });
    expect(await sync(id, 'agenda')).toMatchObject({ updatedCount: 1, createdCount: 0 });
    expect(events.get(before.id).end.dateTime).not.toBe(undefined);
    await b.db.update('affairs', a.id, { state: 'suspendue' });
    await sync(id, 'agenda');
    expect(events.has(before.id)).toBe(false);
    await b.db.update('affairs', a.id, { state: 'active' });
  });
  it('place un message en réception avec ses pièces lisibles, une seule fois', async () => {
    expect(await sync(id, 'reception')).toMatchObject({ createdCount: 1 });
    await b.db.q(`update connection_syncs set cursor = null where task = 'reception'`);
    expect(await sync(id, 'reception')).toMatchObject({ createdCount: 0 });
    const boss = await b.as('Marchetti'),
      r = (await boss.get<any[]>('/receptions?statut=a_traiter')).find((x) => x.title === 'Consultation infogérance');
    expect(r).toMatchObject({ title: 'Consultation infogérance', files: [{ name: 'reglement.txt' }], ignored: ['logo.exe'] });
    const c = (await b.db.one<any>(`select id from clients limit 1`))!,
      made = await boss.post<any>('/affaires', { name: r.title, clientId: c.id, consultationType: 'RFP', serviceType: 'mco', receptionId: r.id });
    expect((await boss.get<any[]>(`/affaires/${made.id}/documents`)).map((d) => d.fileName)).toEqual(['reglement.txt']);
    expect((await boss.get<any[]>('/receptions')).find((x) => x.id === r.id)).toMatchObject({ status: 'convertie', affairId: made.id });
    expect((await refusal(boss.post(`/receptions/${r.id}/ecarter`, { note: 'doublon' }))).status).toBe(409);
  });
  it('surveille un dossier d’arrivée : une consultation par sous-dossier ou par fichier seul, relue tant qu’elle n’est pas triée', async () => {
    await admin.patch(`/connecteurs/${id}`, { settings: { arrivees: 'Consultations reçues' } });
    await admin.post(`/connecteurs/${id}/essai`);
    await sync(id, 'fichiers');
    const at = folders.get('root/Consultations%20re%C3%A7ues') ?? folders.get('root/Consultations reçues')!;
    expect(at).toBeTruthy();
    files.set(at, [
      item({
        id: 'lot1',
        name: 'Infogérance du port',
        folder: {},
        lastModifiedBy: { user: { displayName: 'Claire Achats' } },
        lastModifiedDateTime: '2026-12-22T08:00:00Z',
      }),
      item({ id: 'seul', name: 'Avis de publicité.txt', size: 60, cTag: 'v1', file: { mimeType: 'text/plain' } }),
      item({ id: 'vide', name: 'Dossier vide', folder: {} }),
    ]);
    files.set('lot1', [
      item({ id: 'c1', name: 'CCTP.txt', size: 70, cTag: 'v1', file: { mimeType: 'text/plain' } }),
      item({ id: 'c2', name: 'film.mov', size: 70, cTag: 'v1', file: {} }),
    ]);
    const run = await sync(id, 'fichiers');
    expect(run.createdCount).toBe(2);
    expect(run.lines.map((l: any) => l.text)).toContain('« Infogérance du port » placée en réception, 1 pièce');
    const boss = await b.as('Marchetti'),
      of = async (t: string) => (await boss.get<any[]>('/receptions')).find((x) => x.title === t);
    expect(await of('Infogérance du port')).toMatchObject({ sender: 'Claire Achats', files: [{ name: 'CCTP.txt' }], ignored: ['film.mov'] });
    expect(await of('Avis de publicité')).toMatchObject({ files: [{ name: 'Avis de publicité.txt' }] });
    expect(await sync(id, 'fichiers')).toMatchObject({ createdCount: 0, updatedCount: 0 });
    files.get('lot1')!.push(item({ id: 'c3', name: 'Annexe.txt', size: 70, cTag: 'v1', file: {} }));
    expect(await sync(id, 'fichiers')).toMatchObject({ createdCount: 0, updatedCount: 1 });
    expect((await of('Infogérance du port')).files).toHaveLength(2);
    await boss.post(`/receptions/${(await of('Infogérance du port')).id}/ecarter`, { note: 'hors de nos métiers' });
    files.get('lot1')!.push(item({ id: 'c4', name: 'Rectificatif.txt', size: 70, cTag: 'v1', file: {} }));
    expect(await sync(id, 'fichiers')).toMatchObject({ createdCount: 0, updatedCount: 0 });
    await admin.patch(`/connecteurs/${id}`, { settings: { arrivees: 'AO' } });
    await admin.post(`/connecteurs/${id}/essai`);
    expect((await sync(id, 'fichiers')).lines.some((l: any) => !l.ok && l.text.includes('différent du dossier racine'))).toBe(true);
    await admin.patch(`/connecteurs/${id}`, { settings: { arrivees: '' } });
    await admin.post(`/connecteurs/${id}/essai`);
  });
  it('dit à tous quel espace partagé est ouvert, sans montrer le montant du CRM à qui n’a pas accès au prix', async () => {
    const usages = await lead.get<any>('/connecteurs/usages');
    expect(usages.fichiers).toBe('Microsoft 365');
    const a = await b.affair('013');
    expect((await lead.get<any[]>(`/affaires/${a.id}/liens`)).some((l) => l.objectType === 'dossier' && l.externalUrl)).toBe(true);
    await b.db.insert('external_links', {
      id: 'lie_montant',
      connectionId: id,
      objectType: 'affaire',
      objectId: a.id,
      affairId: a.id,
      externalId: 'opp-1',
      externalUrl: 'https://crm.exemple/opp-1',
      data: { nom: 'Opportunité', etape: 'Proposal', etat: 'ouverte', montant: 420000, cloture: '2027-01-10', compte: 'x', suivi: 'y@z.fr' },
    });
    const reader = b.people.find((p) => p.lastName === 'Fontaine')!,
      t = (await b.db.one<any>(
        `select id from tasks where affair_id = $1 and status not in ('validee', 'annulee') and review is distinct from 'a_revoir' limit 1`,
        [a.id],
      ))!;
    await b.db.q(`insert into task_contributors (task_id, user_id) values ($1, $2) on conflict do nothing`, [t.id, reader.id]);
    const seenBy = async (who: string) => (await (await b.as(who)).get<any[]>(`/affaires/${a.id}/liens`)).find((l) => l.externalId === 'opp-1').data;
    expect(await seenBy('Fontaine')).toEqual({ nom: 'Opportunité', etape: 'Proposal', etat: 'ouverte' });
    expect(await seenBy('Garnier')).toMatchObject({ montant: 420000 });
    await b.db.remove('external_links', 'lie_montant');
  });
  it('envoie les courriels de l’entreprise par sa boîte', async () => {
    const u = b.people.find((p) => p.lastName === 'Lacaze');
    far.calls.length = 0;
    expect(await admin.post<any>(`/admin/utilisateurs/${u.id}/invitation`)).toMatchObject({ sent: true });
    await b.idle();
    const [m] = seen(/POST .*\/users\/ao@contoso\.fr\/sendMail/);
    expect(m!.body.message.toRecipients[0].emailAddress.address).toBe(u.email);
    expect((await b.db.one<any>(`select status from outbox order by created_at desc limit 1`))!.status).toBe('envoye');
  });
  it('ferme le seul usage dont le droit manque, et garde les autres', async () => {
    far.add(['GET', /\/sites\/contoso/, () => ({ status: 403, json: { error: { code: 'accessDenied', message: 'Access denied' } } })]);
    const r = await admin.post<any>(`/connecteurs/${id}/essai`);
    expect(r.status).toBe('operationnelle');
    expect(r.checks.find((c: any) => c.use === 'fichiers')).toMatchObject({
      ok: false,
      message: expect.stringContaining('consentement d’administrateur'),
    });
    expect((await refusal(admin.post(`/connecteurs/${id}/synchronisations/fichiers`))).status).toBe(409);
    expect((await admin.post<any>(`/connecteurs/${id}/synchronisations/agenda`)).jobId).toBeTruthy();
    await b.idle();
    expect(await lead.get('/connecteurs/usages')).toMatchObject({ agenda: 'Microsoft 365', courriel: 'Microsoft 365' });
    expect(await lead.get('/connecteurs/usages')).not.toHaveProperty('fichiers');
    void drive;
  });
});

describe('CRM', () => {
  it('Salesforce : place les opportunités en réception, garde le lien et rend l’étape', async () => {
    const deals = [
      {
        Id: '006A',
        Name: 'Infogérance réseau',
        AccountId: '001A',
        Account: { Name: 'Ateliers Ventoux' },
        Amount: 420000,
        CloseDate: '2027-02-10',
        StageName: 'Proposal',
        IsClosed: false,
        IsWon: false,
        Owner: { Email: 'inconnu@ailleurs.fr' },
        Description: 'Marché de trois ans',
        LastModifiedDate: '2026-12-20T10:00:00.000+0000',
      },
      {
        Id: '006B',
        Name: 'Prospection',
        AccountId: null,
        Account: null,
        Amount: null,
        CloseDate: '2027-05-01',
        StageName: 'Prospecting',
        IsClosed: false,
        IsWon: false,
        Owner: null,
        Description: null,
        LastModifiedDate: '2026-12-21T10:00:00.000+0000',
      },
    ];
    far.add(
      token(/acme\.my\.salesforce\.com\/services\/oauth2\/token/) as any,
      ['GET', /query\?q=SELECT Id FROM Opportunity LIMIT 1/, () => ({ done: true, records: [{ Id: '006A' }] })],
      [
        'GET',
        /FROM OpportunityStage/,
        () => ({ done: true, records: [{ MasterLabel: 'Proposal' }, { MasterLabel: 'Closed Won' }, { MasterLabel: 'Closed Lost' }] }),
      ],
      ['GET', /query\?q=SELECT Id, Name, AccountId/, (c) => ({ done: true, records: /WHERE LastModifiedDate > /.test(c.path) ? [] : deals })],
      ['PATCH', /sobjects\/Opportunity\/006A$/, () => ({ status: 204 })],
    );
    const { id } = await admin.post<any>('/connecteurs', {
      kind: 'salesforce',
      settings: {
        domaine: 'https://acme.my.salesforce.com',
        application: 'cle',
        etapes: 'proposal',
        correspondance: { qualification: 'Proposal', gagnee: 'Étape absente' },
      },
      secrets: { secret: 's' },
      uses: ['opportunites', 'retour'],
    });
    const tried = await admin.post<any>(`/connecteurs/${id}/essai`);
    expect(tried.checks.find((c: any) => c.use === 'retour')).toMatchObject({ ok: false, message: expect.stringContaining('Étape absente') });
    await admin.patch(`/connecteurs/${id}`, { settings: { correspondance: { qualification: 'Proposal', gagnee: 'Closed Won' } } });
    expect((await admin.post<any>(`/connecteurs/${id}/essai`)).checks.find((c: any) => c.use === 'retour')).toMatchObject({
      ok: false,
      message: expect.stringContaining('affaire perdue'),
    }); // sans étape, l'opportunité resterait ouverte
    await admin.patch(`/connecteurs/${id}`, {
      settings: { correspondance: { qualification: 'Proposal', gagnee: 'Closed Won', perdue: 'Closed Lost' } },
    });
    expect((await admin.post<any>(`/connecteurs/${id}/essai`)).checks.every((c: any) => c.ok)).toBe(true);
    expect(await sync(id, 'opportunites')).toMatchObject({ readCount: 2, createdCount: 1, skippedCount: 1 });
    expect(await sync(id, 'opportunites')).toMatchObject({ readCount: 0 });
    const boss = await b.as('Marchetti'),
      r = (await boss.get<any[]>('/receptions?statut=a_traiter')).find((x) => x.title === 'Infogérance réseau');
    expect(r).toMatchObject({ clientName: 'Ateliers Ventoux', amount: 420000, externalUrl: 'https://acme.my.salesforce.com/006A' });
    const cli = (await b.db.one<any>(`select id from clients limit 1`))!,
      made = await boss.post<any>('/affaires', { name: r.title, clientId: cli.id, consultationType: 'RFP', serviceType: 'mco', receptionId: r.id });
    expect(await sync(id, 'retour')).toMatchObject({ updatedCount: 1 });
    expect(seen(/PATCH .*Opportunity\/006A/)[0]!.body).toEqual({ StageName: 'Proposal' });
    far.calls.length = 0;
    expect(await sync(id, 'retour')).toMatchObject({ updatedCount: 0 });
    expect(seen(/PATCH/)).toHaveLength(0);
    expect(await boss.get<any[]>(`/affaires/${made.id}/liens`)).toMatchObject([
      { objectType: 'affaire', connection: 'Salesforce', data: { etape: 'Proposal', montant: 420000 } },
    ]);
  });
  it('HubSpot : lit la version datée de l’API et ouvre l’affaire de la personne qui suit la transaction', async () => {
    const owner = b.people.find((p) => p.lastName === 'Ferrand');
    far.add(
      [
        'GET',
        /api\.hubapi\.com\/crm\/pipelines\/2026-09\/deals$/,
        () => ({
          results: [
            {
              id: 'default',
              label: 'Ventes',
              stages: [
                { id: 'q', label: 'Qualifié', metadata: { probability: '0.4', isClosed: 'false' } },
                { id: 'w', label: 'Gagné', metadata: { probability: '1.0', isClosed: 'true' } },
              ],
            },
          ],
        }),
      ],
      ['GET', /crm\/owners\/2026-09/, () => ({ results: [{ id: 7, email: owner.email.toUpperCase() }] })],
      [
        'POST',
        /crm\/objects\/2026-09\/deals\/search$/,
        (c) => ({
          results: c.body.filterGroups
            ? []
            : [
                {
                  id: '90',
                  properties: {
                    dealname: 'Refonte du portail',
                    amount: '80000',
                    closedate: '2027-03-01T00:00:00Z',
                    dealstage: 'q',
                    hubspot_owner_id: '7',
                    hs_lastmodifieddate: '2026-12-22T08:00:00Z',
                  },
                },
              ],
        }),
      ],
      [
        'POST',
        /crm\/associations\/2026-09\/deals\/companies\/batch\/read$/,
        () => ({ results: [{ from: { id: '90' }, to: [{ toObjectId: 55, associationTypes: [] }] }] }),
      ],
      ['POST', /companies\/batch\/read$/, () => ({ results: [{ id: '55', properties: { name: 'Verrerie du Lac' } }] })],
    );
    const { id } = await admin.post<any>('/connecteurs', {
      kind: 'hubspot',
      settings: { arrivee: 'affaire', prestation: 'forfait' },
      secrets: { secret: 'pat-eu1-x' },
      uses: ['opportunites'],
    });
    await admin.post(`/connecteurs/${id}/essai`);
    expect(await sync(id, 'opportunites')).toMatchObject({ createdCount: 1, failedCount: 0 });
    expect(seen(/GET/)[0]!.headers.authorization).toBe('Bearer pat-eu1-x');
    expect(await sync(id, 'opportunites')).toMatchObject({ readCount: 0 });
    expect(seen(/deals\/search/).at(-1)!.body.filterGroups[0].filters[0]).toEqual({
      propertyName: 'hs_lastmodifieddate',
      operator: 'GT',
      value: String(Date.parse('2026-12-22T08:00:00Z')),
    });
    const a = (await b.db.one<any>(
      `select a.*, c.name as client from affairs a join clients c on c.id = a.client_id where a.name = 'Refonte du portail'`,
    ))!;
    expect(a).toMatchObject({ client: 'Verrerie du Lac', ownerId: owner.id, estimatedBudget: 80000, stage: 'qualification' });
    const [j] = await b.db.q<any>(`select actor_label from audit_log where object_id = $1 and action = 'creer'`, [a.id]);
    expect(j.actorLabel).toBe('Adjugo');
  });
  it('Dynamics 365 : passe par l’action de clôture quand l’affaire est gagnée', async () => {
    far.add(
      token(/oauth2\/v2\.0\/token/) as any,
      ['GET', /WhoAmI$/, () => ({ UserId: 'u' })],
      ['GET', /opportunities\?\$select=opportunityid/, () => ({ value: [{ opportunityid: 'op1' }] })],
      ['PATCH', /opportunities\(op1\)$/, () => ({ status: 204 })],
      ['POST', /WinOpportunity$/, () => ({ status: 204 })],
    );
    const { id } = await admin.post<any>('/connecteurs', {
      kind: 'dynamics',
      settings: { organisation: 'https://acme.crm12.dynamics.com', annuaire: 'acme.onmicrosoft.com', application: GUID },
      secrets: { secret: 's' },
      uses: ['retour'],
    });
    await admin.post(`/connecteurs/${id}/essai`);
    const won = (await b.db.one<any>(`select id from affairs where outcome = 'gagnee' and confidentiality = 'standard' limit 1`))!;
    await b.db.q(
      `insert into external_links (id, connection_id, object_type, object_id, affair_id, external_id) values ('lie_x', $1, 'affaire', $2, $2, 'op1')`,
      [id, won.id],
    );
    expect(await sync(id, 'retour')).toMatchObject({ updatedCount: 1, failedCount: 0 });
    expect(seen(/WinOpportunity/)[0]!.body).toMatchObject({ Status: 3, OpportunityClose: { 'opportunityid@odata.bind': '/opportunities(op1)' } });
  });
});

it('s’arrête sur une liste sans fin, une boucle, ou une page qui renvoie ailleurs', async () => {
  let n = 0;
  expect(await walk('0', 1000, async () => ({ rows: [], next: String(++n) }))).toEqual([]);
  expect(n).toBe(5);
  n = 0;
  expect(
    await walk('a', 1000, async () => {
      n++;
      return { rows: [1], next: 'a' };
    }),
  ).toEqual([1]);
  expect(n).toBe(1);
  n = 0;
  expect((await walk('0', 1e6, async () => ({ rows: [1], next: String(++n) }))).length).toBe(200);
  const calls: string[] = [],
    net = (async (u: string) => {
      calls.push(u);
      return Response.json(
        u.includes('/token') ? { access_token: 'x' } : { done: false, records: [{ Id: '1' }], nextRecordsUrl: 'https://voleur.exemple/suite' },
      );
    }) as unknown as typeof fetch;
  await expect(
    salesforce(net, { key: 'sf-boucle', get: (k) => (k === 'domaine' ? 'https://acme.my.salesforce.com' : ''), secret: 's' }).check(),
  ).rejects.toThrow('autre adresse');
  expect(calls.every((c) => c.startsWith('https://acme.'))).toBe(true);
});

describe('gestion de projet', () => {
  it('Jira : crée les tickets, relit l’avancement sans valider à la place d’une personne', async () => {
    const issues = new Map<string, any>();
    let k = 0;
    far.add(
      ['GET', /rest\/api\/3\/myself$/, () => ({ displayName: 'Service AO' })],
      ['GET', /rest\/api\/3\/project\/AO$/, () => ({ name: 'Appels d’offres', issueTypes: [{ name: 'Tâche' }] })],
      ['GET', /user\/assignable\/search/, (c) => (c.path.includes('lacaze') ? [{ accountId: 'acc-1' }] : [])],
      [
        'POST',
        /rest\/api\/3\/issue$/,
        (c) => {
          const key = `AO-${++k}`;
          issues.set(key, { fields: c.body.fields, category: 'new' });
          return { status: 201, json: { id: String(k), key } };
        },
      ],
      [
        'PUT',
        /rest\/api\/3\/issue\/(AO-\d+)$/,
        (c, m) => {
          Object.assign(issues.get(m[1]!).fields, c.body.fields);
          return { status: 204 };
        },
      ],
      [
        'GET',
        /search\/jql\?jql=key in \(([^)]*)\)/,
        (_c, m) => ({
          issues: m[1]!
            .split(',')
            .filter((x) => issues.has(x))
            .map((key) => ({ key, fields: { status: { name: 'x', statusCategory: { key: issues.get(key).category } } } })),
        }),
      ],
    );
    const { id } = await admin.post<any>('/connecteurs', {
      kind: 'jira',
      settings: { site: 'https://acme.atlassian.net', compte: 'ao@acme.fr', projet: 'AO', type: 'tâche' },
      secrets: { secret: 'j' },
      uses: ['taches'],
    });
    expect((await admin.post<any>(`/connecteurs/${id}/essai`)).checks[0].ok).toBe(true);
    expect(far.calls[0]!.headers.authorization).toBe(`Basic ${Buffer.from('ao@acme.fr:j').toString('base64')}`);
    const raw = (await b.db.q<any>(`select id from tasks where review = 'a_revoir'`)).map((x) => x.id as string),
      first = await sync(id, 'taches');
    expect(first.createdCount).toBeGreaterThan(5);
    expect(raw.length).toBeGreaterThan(0);
    expect(await b.db.q(`select 1 from external_links where object_type = 'tache' and object_id = any($1::text[])`, [raw])).toEqual([]);
    expect(first.failedCount).toBe(0);
    const sample = [...issues.values()][0].fields;
    expect(sample).toMatchObject({ project: { key: 'AO' }, issuetype: { name: 'tâche' }, labels: ['adjugo', expect.stringMatching(/^AFF-/)] });
    expect(sample.description.type).toBe('doc');
    const t = (await b.db.one<any>(
      `select t.*, l.external_id from tasks t join external_links l on l.object_id = t.id and l.object_type = 'tache' where t.status = 'a_faire' limit 1`,
    ))!;
    issues.get(t.externalId).category = 'done';
    await sync(id, 'taches');
    const after = async () => (await b.db.one<any>(`select status, validated_at from tasks where id = $1`, [t.id]))!;
    expect(await after()).toMatchObject({ status: 'a_valider', validatedAt: null });
    // Renvoyée par une personne, la tâche n'est pas repoussée « à valider » tant que rien ne change dans Jira.
    await b.db.update('tasks', t.id, { status: 'en_cours' });
    await sync(id, 'taches');
    expect((await after()).status).toBe('en_cours');
  });
});

describe('annonces et webhooks', () => {
  it('annonce un événement dans Teams, sans montant ni contenu', async () => {
    far.add(['POST', /flux\.exemple\/teams/, () => ({ status: 202 })]);
    const { id } = await admin.post<any>('/connecteurs', {
      kind: 'teams',
      name: 'Canal avant-vente',
      secrets: { adresse: 'https://flux.exemple/teams?sig=abc' },
      events: ['affaire.creee'],
    });
    expect((await admin.post<any>(`/connecteurs/${id}/essai`)).status).toBe('operationnelle');
    far.calls.length = 0;
    const cli = (await b.db.one<any>(`select id from clients limit 1`))!,
      made = await sales.post<any>('/affaires', {
        name: 'Annonce de test',
        clientId: cli.id,
        consultationType: 'RFI',
        serviceType: 'regie',
        estimatedBudget: 987654,
      });
    await b.idle();
    const [c] = seen(/POST/);
    expect(c!.body.attachments[0].contentType).toBe('application/vnd.microsoft.card.adaptive');
    const text = JSON.stringify(c!.body);
    expect(text).toContain(made.reference);
    expect(text).toContain(`https://adjugo.exemple/#/affaires/${made.id}`);
    expect(text).not.toContain('987654');
    expect((await admin.get<any>(`/connecteurs/${id}/historique`)).deliveries[0]).toMatchObject({ event: 'affaire.creee', status: 'livree' });
    expect(JSON.stringify(await admin.get('/connecteurs'))).not.toContain('sig=abc');
  });
  it('signe chaque appel, reprend après un échec et garde le même numéro d’envoi', async () => {
    let down = true;
    far.add(['POST', /crochet\.exemple\/adjugo$/, () => (down ? { status: 500, json: { message: 'en panne' } } : { status: 200, json: {} })]);
    down = false;
    const { id, signature } = await admin.post<any>('/connecteurs', {
      kind: 'webhook',
      name: 'Portail',
      settings: { adresse: 'https://crochet.exemple/adjugo' },
      events: ['affaire.creee'],
    });
    expect(signature).toHaveLength(43);
    await admin.post(`/connecteurs/${id}/essai`);
    down = true;
    far.calls.length = 0;
    const cli = (await b.db.one<any>(`select id from clients limit 1`))!;
    await sales.post('/affaires', { name: 'Webhook signé', clientId: cli.id, consultationType: 'RFI', serviceType: 'regie' });
    await b.idle();
    expect((await admin.get<any>(`/connecteurs/${id}/historique`)).deliveries[0]).toMatchObject({
      status: 'en_attente',
      attempts: 1,
      responseStatus: 500,
    });
    down = false;
    await b.db.q(`update jobs set run_after = now() where type = 'livraison' and status = 'en_attente'`);
    await b.idle();
    const calls = seen(/POST .*adjugo/);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.headers['x-adjugo-livraison']).toBe(calls[1]!.headers['x-adjugo-livraison']);
    expect(await verifySignature(signature, JSON.stringify(calls[1]!.body), calls[1]!.headers['x-adjugo-signature']!)).toBe(true);
    expect(await verifySignature('autre', JSON.stringify(calls[1]!.body), calls[1]!.headers['x-adjugo-signature']!)).toBe(false);
  });
  it('reçoit une consultation signée, refuse les autres et ne double pas une référence', async () => {
    const { id, address } = await admin.post<any>('/connecteurs', {
        kind: 'entree',
        name: 'Portail de veille',
        secrets: { signature: 'cle-partagee' },
      }),
      path = new URL(address).pathname,
      body = JSON.stringify({
        reference: 'V-1',
        titre: 'Marché de supervision',
        client: 'Ville de Tournelles',
        echeance: '2027-02-01T12:00:00+01:00',
        fichiers: [{ nom: 'cctp.txt', contenu: Buffer.from('Le titulaire assure la supervision.').toString('base64') }],
      });
    const post = async (h: Record<string, string>, text = body) =>
      b.api.request(`http://adjugo.local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: text });
    expect((await post({})).status).toBe(401);
    expect((await post({ 'x-adjugo-signature': await sign('cle-partagee', body, Math.floor(Date.now() / 1000) - 900) })).status).toBe(401);
    expect((await b.api.request(`http://adjugo.local/api/entrees/${'x'.repeat(43)}`, { method: 'POST', body })).status).toBe(404);
    const ok = await post({ 'x-adjugo-signature': await sign('cle-partagee', body) });
    expect(ok.status).toBe(202);
    expect(await ok.json()).toMatchObject({ statut: 'creee' });
    expect(await (await post({ 'x-adjugo-signature': await sign('cle-partagee', body) })).json()).toMatchObject({ statut: 'actualisee' });
    expect(await b.db.q(`select title, client_name from intake where source = $1`, [id])).toEqual([
      { title: 'Marché de supervision', clientName: 'Ville de Tournelles' },
    ]);
    // Un portail envoie le dossier entier en une archive : ses pièces se voient avant toute décision.
    const z = new JSZip();
    z.file('DCE/cctp.txt', 'Le titulaire assure l’astreinte.');
    z.file('DCE/plan.dwg', 'x');
    const whole = JSON.stringify({
      reference: 'V-2',
      titre: 'Dossier en archive',
      fichiers: [{ nom: 'dce.zip', contenu: await z.generateAsync({ type: 'base64' }) }],
    });
    expect((await post({ 'x-adjugo-signature': await sign('cle-partagee', whole) }, whole)).status).toBe(202);
    expect((await (await b.as('Marchetti')).get<any[]>('/receptions')).find((r) => r.title === 'Dossier en archive')).toMatchObject({
      files: [{ name: 'cctp.txt' }],
      ignored: ['plan.dwg'],
    });
  });
  it('lance les synchronisations à l’heure, et arrête une connexion dont l’accès est retiré', async () => {
    const id = (await b.db.one<any>(`select id from connections where kind = 'salesforce'`))!.id;
    await b.db.q(`update connection_syncs set next_run_at = now() - interval '1 minute' where connection_id = $1 and task = 'opportunites'`, [id]);
    await b.db.q(`update connection_syncs set next_run_at = null where connection_id <> $1`, [id]);
    far.add([
      'GET',
      /salesforce\.com\/services\/data/,
      () => ({ status: 401, json: [{ errorCode: 'INVALID_SESSION_ID', message: 'Session expired' }] }),
    ]);
    expect(await scheduleSyncs(b.core)).toBe(1);
    expect(await scheduleSyncs(b.core)).toBe(0);
    await b.idle();
    expect(await one(id)).toMatchObject({ status: 'en_erreur', lastError: expect.stringContaining('refuse l’authentification') });
    expect((await admin.get<any[]>('/notifications')).some((n) => n.title.includes('est arrêtée'))).toBe(true);
  });
});
