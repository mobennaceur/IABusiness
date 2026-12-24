import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUTES } from '../../src/api/app.ts';
import type { Client } from '../../src/api/client.ts';
import { PERMISSIONS, type Permission } from '../../src/shared/permissions.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, ids: Record<string, string>, near: Record<string, string>;
/** Un compte par rôle, plus ceux dont la relation aux affaires diffère. */
const ACCOUNTS = ['Vasseur', 'Roussel', 'Ferrand', 'Garrel', 'Zeroual', 'Marchetti', 'Garnier', 'Fontaine', 'Vidal', 'Noël'];
const affairRoutes = ROUTES.filter((r) => typeof r.access === 'object' && 'affaire' in r.access);
const needs = (r: (typeof ROUTES)[number]): Permission[] => {
  const a = r.access as any,
    n = a.profil ?? a.affaire;
  return n === 'lecture' || !n ? [] : Array.isArray(n) ? n : [n];
};

/** Identifiants d'objets d'une affaire, pour remplir les chemins. */
async function objectsOf(affairId: string): Promise<Record<string, string>> {
  const one = async (sql: string) => (await b.db.one<any>(sql, [affairId]))?.id as string | undefined;
  const out = {
    docId: await one(`select id from documents where affair_id = $1 limit 1`),
    findingId: await one(`select id from findings where affair_id = $1 limit 1`),
    questionId: await one(`select id from client_questions where affair_id = $1 limit 1`),
    taskId: await one(`select id from tasks where affair_id = $1 and gate is null limit 1`),
    deliverableId: await one(`select d.id from deliverables d join tasks t on t.id = d.task_id where t.affair_id = $1 limit 1`),
    missionId: await one(`select id from missions where affair_id = $1 limit 1`),
    candidacyId: await one(`select id from candidacies where affair_id = $1 limit 1`),
    auditId: await one(`select id from quality_audits where affair_id = $1 limit 1`),
    recoId: await one(`select r.id from quality_findings r join quality_audits a on a.id = r.audit_id where a.affair_id = $1 limit 1`),
    versionId: await one(`select v.id from estimate_versions v join estimates e on e.id = v.estimate_id where e.affair_id = $1 limit 1`),
    lineId: await one(
      `select l.id from estimate_lines l join estimate_versions v on v.id = l.version_id join estimates e on e.id = v.estimate_id where e.affair_id = $1 limit 1`,
    ),
    deckId: await one(`select id from decks where affair_id = $1 limit 1`),
    slideId: await one(`select s.id from slides s join decks d on d.id = s.deck_id where d.affair_id = $1 limit 1`),
    useId: await one(`select id from knowledge_uses where affair_id = $1 limit 1`),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as Record<string, string>;
}
const fill = (path: string, values: Record<string, string>) =>
  path.replace(/:(\w+)/g, (_m, k: string) => (k === 'id' && values[`id ${path.split('/:')[0]}`]) || values[k] || `absent_${k}`);
const queries = (r: (typeof ROUTES)[number]): string[] => {
  const shape = (r.query as any)?.shape ?? {},
    out = [''];
  for (const [k, v] of Object.entries<any>(shape)) {
    const e = v.def?.entries ?? v.def?.innerType?.def?.entries;
    if (e) for (const x of Object.keys(e)) out.push(`?${k}=${x}`);
  }
  if (r.path.endsWith('/commentaires')) return [`?type=affaire&id=${ids.affairId}`];
  if (r.path.endsWith('/comparaison')) return [`?avec=${ids.versionId}`];
  if (shape.q) out.push(`?q=${encodeURIComponent('réversibilité d’une % _ \' " ; --')}`);
  if (shape.du) out.push('?du=2026-01-01&au=2026-12-31');
  if (shape.limite) out.push('?limite=5');
  return out;
};

beforeAll(async () => {
  b = await bench();
  const one = async (sql: string) => (await b.db.one<any>(sql))!.id as string;
  const general = {
    nom: 'divisions',
    clientId: await one(`select id from clients order by name limit 1`),
    'id /travaux': await one(`select id from jobs order by created_at limit 1`),
    'id /modeles': await one(`select id from deck_templates limit 1`),
    'id /connaissance': await one(`select id from knowledge limit 1`),
    'id /consultants': await one(`select id from consultants limit 1`),
    'id /admin/utilisateurs': await one(`select id from users where last_name = 'Toumi'`),
    'id /admin/roles': await one(`select id from roles limit 1`),
    'id /admin/grilles': await one(`select id from rate_cards limit 1`),
    'id /admin/circuits': await one(`select id from approval_policies limit 1`),
    'id /admin/travaux': await one(`select id from jobs order by created_at limit 1`),
    'id /validations': 'absent',
  };
  const a = await b.affair('009'),
    c = await b.affair('013'),
    o = await b.affair('010');
  ids = { ...general, affairId: a.id, ...(await objectsOf(c.id)), ...(await objectsOf(a.id)) };
  near = { ...general, affairId: a.id, ...(await objectsOf(c.id)), ...(await objectsOf(o.id)) };
});
afterAll(() => b.close());

describe('Sans connexion', () => {
  it('refuse toutes les routes non publiques', async () => {
    const open: string[] = [];
    for (const r of ROUTES.filter((x) => x.access !== 'public')) {
      const s = (await b.anonymous.raw(r.method, fill(r.path, ids), r.body ? {} : undefined)).status;
      if (s !== 401) open.push(`${r.method} ${r.path} : ${s}`);
    }
    expect(open).toEqual([]);
  });
  it('refuse un jeton inventé, une session fermée et un cookie sans en-tête d’origine', async () => {
    const { client } = await import('../../src/api/client.ts'),
      c = await b.as('Perrin');
    expect((await client(b.api, 'jeton-invente').raw('GET', '/moi')).status).toBe(401);
    const cookie = { cookie: `adjugo_session=${c.token}` },
      call = (method: string, headers: Record<string, string>) =>
        b.api.request('http://adjugo.local/api/notifications/lecture', {
          method,
          headers: { 'content-type': 'application/json', ...cookie, ...headers },
          body: '{}',
        });
    expect((await call('POST', {})).status).toBe(403);
    expect((await call('POST', { 'x-adjugo': '1' })).status).toBe(204);
    await c.del('/session');
    expect((await refusal(c.get('/moi'))).status).toBe(401);
  });
});

describe('Lecture par chaque compte', () => {
  it('aucune adresse ne tombe en erreur, quels que soient le compte et les paramètres', async () => {
    const broken: string[] = [];
    for (const who of ACCOUNTS) {
      const c = await b.as(who);
      for (const r of ROUTES.filter((x) => x.method === 'GET'))
        for (const q of queries(r))
          for (const id of r.path === '/admin/referentiels/:nom' ? ['divisions', 'activites', 'profils', 'abaques', 'services', 'inconnu'] : ['']) {
            const res = await c.raw('GET', fill(r.path, id ? { ...ids, nom: id } : ids) + q);
            if (res.status >= 500) broken.push(`${who} ${r.path}${q} : ${res.status} ${(await res.text()).slice(0, 120)}`);
          }
    }
    expect(broken).toEqual([]);
  });
  it('un compte sans la permission n’obtient jamais de réponse', async () => {
    const leaks: string[] = [];
    for (const who of ACCOUNTS) {
      const c = await b.as(who),
        mine = new Set<string>((await c.get<any>('/moi')).permissions);
      for (const r of ROUTES) {
        const need = needs(r);
        if (!need.length || need.some((p) => mine.has(p))) continue;
        const s = (await c.raw(r.method, fill(r.path, ids), r.body ? {} : undefined)).status;
        if (s !== 403 && s !== 404) leaks.push(`${who} ${r.method} ${r.path} : ${s}`);
      }
    }
    expect(leaks).toEqual([]);
  });
});

describe('Affaire connue par son identifiant', () => {
  it('reste introuvable pour qui n’a aucun lien avec elle, sur toutes ses routes', async () => {
    const a = await b.affair('014'),
      values = { ...ids, ...(await objectsOf(a.id)), affairId: a.id },
      open: string[] = [];
    for (const who of ['Vidal', 'Fontaine', 'Ferrand']) {
      const c = await b.as(who),
        list = await c.get<any[]>('/affaires?portee=toutes');
      expect(
        list.some((x) => x.id === a.id),
        `${who} ne doit pas voir l’affaire restreinte`,
      ).toBe(false);
      for (const r of affairRoutes) {
        const res = await c.raw(r.method, fill(r.path, values), r.body ? {} : undefined);
        if (res.status !== 404) open.push(`${who} ${r.method} ${r.path} : ${res.status}`);
      }
    }
    expect(open).toEqual([]);
  });
  it('n’apparaît dans aucune liste, aucun total nommé, aucune recherche', async () => {
    const a = await b.affair('014'),
      traces: string[] = [];
    for (const who of ['Vidal', 'Fontaine', 'Ferrand', 'Zeroual']) {
      const c = await b.as(who);
      if ((await c.get<any[]>('/affaires?portee=toutes')).some((x) => x.id === a.id)) continue;
      for (const r of ROUTES.filter((x) => x.method === 'GET' && !x.path.includes(':affairId')))
        for (const q of queries(r)) {
          const res = await c.raw('GET', fill(r.path, { ...ids, clientId: a.clientId }) + q);
          if (!res.ok || !/json/.test(res.headers.get('content-type') ?? '')) continue;
          const text = await res.text();
          if (text.includes(a.id) || text.includes(a.reference) || text.includes(a.name)) traces.push(`${who} ${r.path}${q}`);
        }
    }
    expect(traces).toEqual([]);
  });
  it('un objet d’une autre affaire n’est pas joignable en passant par la sienne', async () => {
    const c = await b.as('Vasseur'),
      crossed: string[] = [];
    for (const r of affairRoutes.filter((x) => (x.path.match(/:/g) ?? []).length > 1)) {
      const url = fill(r.path, near),
        bodies: Record<string, unknown> = {
          PATCH: { title: 'Titre pris à une autre affaire', status: 'accepte', notes: 'x', content: {} },
          POST: { status: 'accepte', note: 'Motif suffisamment long', content: 'x', decision: 'valide', comment: 'x', engine: 'regles' },
          PUT: { values: {}, order: [], factors: {} },
          DELETE: undefined,
        };
      const res = await c.raw(r.method, url, r.body ? bodies[r.method] : undefined);
      if (res.status < 400) crossed.push(`${r.method} ${r.path} : ${res.status}`);
    }
    expect(crossed).toEqual([]);
  });
});

describe('Informations réservées', () => {
  const keysOf = (v: unknown, out = new Set<string>()): Set<string> => {
    if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (x !== null && x !== undefined) out.add(k);
        keysOf(x, out);
      }
    return out;
  };
  it('un contributeur n’accède ni aux prix, ni au staffing, ni à l’audit de l’affaire où il produit', async () => {
    const c = await b.as('Fontaine'),
      a = await b.affair('012'),
      seen = await c.get<any>(`/affaires/${a.id}`);
    expect(seen.reach).toBe('contribution');
    for (const p of ['chiffrages', 'missions', 'audits', 'propositions'])
      expect((await refusal(c.get(`/affaires/${a.id}/${p}`))).status, p).toBe(403);
    const { health, ...rest } = seen;
    expect(health.level).toBeTruthy(); // « margin » y désigne les jours de marge avant la remise
    expect([...keysOf(rest)].filter((k) => /budget|amount|sell|margin|cost|tjm|rate/i.test(k))).toEqual([]);
  });
  it('un commercial voit le prix de vente sans les coûts internes ni la marge', async () => {
    const c = await b.as('Roussel'),
      a = await b.affair('010'),
      v = (await c.get<any[]>(`/affaires/${a.id}/chiffrages`))[0],
      full = await c.get<any>(`/affaires/${a.id}/chiffrages/${v.id}`),
      chief = await (await b.as('Vasseur')).get<any>(`/affaires/${a.id}/chiffrages/${v.id}`);
    const inner = (o: any) => [...keysOf(o)].filter((k) => /cost|margin/i.test(k) && k !== 'costsVisible').sort();
    expect(full.totals.sell).toBeGreaterThan(0);
    expect(inner(full)).toEqual([]);
    expect(inner(chief).length).toBeGreaterThan(0);
  });
  it('les TJM du vivier ne sont montrés qu’aux profils habilités', async () => {
    await b.db.q(`update roles set permissions = array_remove(permissions, 'staffing.tjm.voir') where key = 'commercial'`);
    const list = await (await b.as('Roussel')).get<any[]>('/consultants');
    expect(list.length).toBeGreaterThan(5);
    expect([...keysOf(list)].filter((k) => /tjm|rate/i.test(k) && k !== 'rateHidden')).toEqual([]);
    await b.db.q(`update roles set permissions = array_append(permissions, 'staffing.tjm.voir') where key = 'commercial'`);
    expect([...keysOf(await (await b.as('Roussel')).get('/consultants'))].some((k) => /tjm|rate/i.test(k) && k !== 'rateHidden')).toBe(true);
  });
  it('chaque route réservée cite une permission du catalogue', () => {
    for (const r of ROUTES) for (const p of needs(r)) expect(Object.keys(PERMISSIONS), `${r.path} : ${p}`).toContain(p);
    expect(ROUTES.map((r) => `${r.method} ${r.path}`)).toHaveLength(new Set(ROUTES.map((r) => `${r.method} ${r.path}`)).size);
  });
  it('l’administrateur technique ne lit pas les affaires qui ne le concernent pas', async () => {
    const c: Client = await b.as('Noël'),
      mine = new Set<string>((await c.get<any>('/moi')).permissions);
    if (!mine.has('affaire.voir.toutes')) expect(await c.get<any[]>('/affaires?portee=toutes')).toEqual([]);
  });
  it('ne nomme pas une affaire restreinte dans la fiche d’une offre, ni le brouillon d’une version à venir', async () => {
    const hidden = await b.affair('014'),
      reader = await b.as('Leclerc'),
      o = (await reader.get<any[]>('/offres')).find((x) => x.live),
      v = o.live.id;
    await b.db.q(
      `insert into offer_matches (id, affair_id, offer_id, version_id, score, decision) values ('ofm_acces', $1, $2, $3, 80, 'retenue') on conflict (affair_id, offer_id) do update set decision = 'retenue'`,
      [hidden.id, o.id, v],
    );
    const seen = await reader.get<any>(`/offres/${o.id}`),
      boss = await (await b.as('Vasseur')).get<any>(`/offres/${o.id}`);
    expect(seen.usage.some((u: any) => u.affairId === hidden.id)).toBe(false);
    expect(seen.uses).toBeGreaterThan(seen.usage.length);
    expect(boss.usage.some((u: any) => u.affairId === hidden.id)).toBe(true);
    const lead = await b.as('Lacaze'),
      mine = (await lead.get<any[]>('/offres?vue=miennes')).find((x) => x.live && !x.open)!;
    await lead.post(`/offres/${mine.id}/version`, {});
    await lead.patch(`/offres/${mine.id}/brouillon`, { pitch: 'ACCROCHE EN PRÉPARATION' });
    expect((await lead.get<any[]>('/offres')).find((x) => x.id === mine.id).open).toMatchObject({ pitch: 'ACCROCHE EN PRÉPARATION' });
    expect(JSON.stringify([await reader.get('/offres'), await reader.get(`/offres/${mine.id}`)])).not.toContain('EN PRÉPARATION');
  });
  it('garde pour l’équipe de l’affaire le contexte concurrentiel, le motif de décision et le commentaire du résultat', async () => {
    const a = await b.affair('012');
    await b.db.update('affairs', a.id, { signals: { note: 'MARQUE-CONCURRENT' }, goReason: 'MARQUE-DECISION', outcomeNote: 'MARQUE-RESULTAT' });
    await b.db.q(`update stage_history set reason = 'MARQUE-MOTIF' where affair_id = $1`, [a.id]);
    const read = async (who: string) => JSON.stringify([await (await b.as(who)).get(`/affaires/${a.id}`), await (await b.as(who)).get('/affaires')]);
    expect((await (await b.as('Fontaine')).get<any>(`/affaires/${a.id}`)).reach).toBe('contribution');
    expect((await read('Fontaine')).match(/MARQUE-\w+/g)).toBeNull();
    expect(new Set((await read('Roussel')).match(/MARQUE-\w+/g))).toEqual(
      new Set(['MARQUE-CONCURRENT', 'MARQUE-DECISION', 'MARQUE-RESULTAT', 'MARQUE-MOTIF']),
    );
  });
  it('exporte les données d’un consultant dans la limite de ce que l’exportateur peut lire, et dit ce qui manque', async () => {
    const k = (await b.db.one<any>(
        `select k.id, k.daily_rate from consultants k where k.daily_rate is not null order by (select count(*) from candidacies c where c.consultant_id = k.id) desc limit 1`,
      ))!,
      file = async (who: string) => JSON.parse(new TextDecoder().decode((await (await b.as(who)).bytes(`/consultants/${k.id}/donnees`)).bytes));
    const tech = await file('Noël');
    expect(tech.profil.dailyRate).toBeUndefined();
    expect(tech.candidatures).toEqual([]);
    expect(tech.aCompleter).toHaveLength(2);
    const role = (await b.db.one<any>(
        `select id, permissions from roles where 'staffing.disponibilite' = any(permissions) and 'staffing.tjm.voir' = any(permissions) limit 1`,
      ))!,
      holder = b.people.find((p) => p.roles?.includes?.(role.key));
    void holder;
    const lead = await file('Garrel');
    expect(lead.profil.dailyRate).toBe(k.dailyRate);
  });
});
