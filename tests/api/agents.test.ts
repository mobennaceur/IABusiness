/** Agents : travail par les règles, approfondissement par un modèle, propositions décidées par une personne, traces, droits et fournisseurs. */
import { afterEach, expect, it } from 'vitest';
import { AiGateway } from '../../src/api/modules/ai/gateway.ts';
import { loadPrincipal } from '../../src/api/kernel/access.ts';
import { search } from '../../src/api/modules/search.ts';
import { openVault } from '../../src/api/kernel/vault.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { fakeClaude, fakeOpenai, type Reply } from '../faux-claude.ts';

let b: Bench;
afterEach(() => b?.close());
const TEAM = /Tu fais partie d'une équipe d'agents/,
  vault = () => openVault(btoa(String.fromCharCode(...new Uint8Array(32).fill(7))));
const withClaude = async (answer: (body: any, n: number) => Reply) => {
  const f = fakeClaude(answer);
  b = await bench({ ai: new AiGateway('sk-ant-essai', false, f.options) });
  return f;
};

it('fait travailler l’équipe entière sans modèle, dans l’ordre, et laisse chaque décision à une personne', async () => {
  b = await bench();
  const a = await b.affair('012'),
    c = await b.as('Roussel'),
    before = await c.get<any>(`/affaires/${a.id}/taches`),
    { id } = await c.post<any>(`/affaires/${a.id}/agents`, {});
  expect((await refusal(c.post(`/affaires/${a.id}/agents`, {}))).message).toContain('travaillent déjà');
  await b.idle();
  const d = await c.get<any>(`/affaires/${a.id}/agents`),
    team = d.runs.find((r: any) => r.id === id),
    runs = d.runs.filter((r: any) => r.parentId === id),
    end = new Map(runs.map((r: any) => [r.agent, r.finishedAt])),
    start = new Map(runs.map((r: any) => [r.agent, r.startedAt]));
  expect(team).toMatchObject({ status: 'terminee', agent: 'equipe' });
  expect(runs.map((r: any) => r.status)).toEqual(Array(8).fill('terminee'));
  expect(runs.every((r: any) => r.engine === 'regles' && r.summary)).toBe(true);
  for (const [x, y] of [
    ['analyse', 'exigences'],
    ['exigences', 'offres'],
    ['offres', 'plan'],
    ['plan', 'redaction'],
    ['conformite', 'suivi'],
  ])
    expect(String(start.get(y)) >= String(end.get(x)), `${x} avant ${y}`).toBe(true);
  // Rien n'a changé dans l'affaire : tout attend une décision.
  expect((await c.get<any>(`/affaires/${a.id}/taches`)).tasks.map((t: any) => [t.id, t.assigneeId, t.dueOn])).toEqual(
    before.tasks.map((t: any) => [t.id, t.assigneeId, t.dueOn]),
  );
  expect(d.proposals.length).toBeGreaterThan(10);
  expect(d.proposals.every((p: any) => p.status === 'proposee' && p.detail.length > 10)).toBe(true);
  expect(d.notes.map((n: any) => n.agent)).toEqual(expect.arrayContaining(['analyse', 'offres', 'conformite']));
  const run = await c.get<any>(`/affaires/${a.id}/agents/missions/${runs.find((r: any) => r.agent === 'offres').id}`);
  expect(run.steps.some((s: any) => s.kind === 'outil' && s.label === 'Chercher dans le savoir de l’entreprise' && s.output)).toBe(true);
  expect(run).not.toHaveProperty('costUsd');
});
it('applique une proposition acceptée avec les droits de la personne, et garde un refus', async () => {
  b = await bench();
  const a = await b.affair('012'),
    c = await b.as('Roussel');
  await c.post(`/affaires/${a.id}/agents/conformite`, {});
  await c.post(`/affaires/${a.id}/agents/suivi`, {});
  await b.idle();
  const list = async () => (await c.get<any>(`/affaires/${a.id}/agents`)).proposals,
    risk = (await list()).find((p: any) => p.kind === 'risque' && p.sources.length),
    chase = (await list()).find((p: any) => p.kind === 'relance');
  expect(risk.sources[0]).toMatchObject({ kind: 'exigence' });
  expect(risk.sources[0].excerpt).toBeTruthy();
  const { result } = await c.post<any>(`/affaires/${a.id}/agents/propositions/${risk.id}/decision`, {
      accept: true,
      changes: { priority: 'P1', title: 'Perte de données : un quart d’heure demandé' },
    }),
    made = (await c.get<any[]>(`/affaires/${a.id}/constats`)).find((f) => f.id === result.id);
  expect(made).toMatchObject({
    category: 'risque',
    nature: 'deduction',
    obligation: 'information',
    priority: 'P1',
    title: 'Perte de données : un quart d’heure demandé',
    status: 'accepte',
  });
  expect((await refusal(c.post(`/affaires/${a.id}/agents/propositions/${risk.id}/decision`, { accept: false }))).message).toContain('déjà décidée');
  expect(made.origin).toBe('agent');
  await c.post(`/affaires/${a.id}/agents/propositions/${chase.id}/decision`, { accept: true });
  const target = b.people.find((p) => chase.title.includes(p.lastName))!;
  expect((await (await b.as(target.lastName)).get<any[]>('/notifications')).some((n) => n.kind === 'relance')).toBe(true);
  const refused = (await list()).find((p: any) => p.kind === 'relance' && p.status === 'proposee');
  await c.post(`/affaires/${a.id}/agents/propositions/${refused.id}/decision`, { accept: false, note: 'Vu de vive voix' });
  await c.post(`/affaires/${a.id}/agents/suivi`, {});
  await b.idle();
  const same = (await list()).filter((p: any) => p.title === refused.title);
  expect(same).toHaveLength(1);
  expect(same[0]).toMatchObject({ status: 'refusee', decisionNote: 'Vu de vive voix' });
  const log = await b.db.q<any>(`select action, summary from audit_log where object_type = 'proposition_agent' order by seq`);
  expect(log.map((l) => l.action)).toEqual(['accepter', 'accepter', 'refuser']);
});
it('ne fait d’une hypothèse un fait que si le dossier le dit', async () => {
  b = await bench();
  const a = await b.affair('012'),
    c = await b.as('Roussel'),
    at = `/affaires/${a.id}`,
    all = await c.get<any[]>(`${at}/constats`),
    guess = all.find((f) => f.nature !== 'fait' && !f.sourceVerified && f.origin === 'regles')!,
    fact = all.find((f) => f.sourceVerified && f.sourceExcerpt.length > 40)!;
  expect((await refusal(c.patch(`${at}/constats/${guess.id}`, { nature: 'fait' }))).message).toContain('collez l’extrait');
  expect(
    (await refusal(c.patch(`${at}/constats/${guess.id}`, { nature: 'fait', excerpt: 'Une phrase que le client n’a jamais écrite.' }))).message,
  ).toContain('aucune pièce lue');
  await c.patch(`${at}/constats/${guess.id}`, { nature: 'fait', excerpt: fact.sourceExcerpt });
  expect((await c.get<any[]>(`${at}/constats`)).find((f) => f.id === guess.id)).toMatchObject({
    nature: 'fait',
    sourceVerified: true,
    sourceDocument: fact.sourceDocument,
  });
  // Une information reçue autrement se saisit avec sa provenance.
  const said = {
    category: 'budget',
    nature: 'fait',
    obligation: 'information',
    title: 'Budget donné par le client',
    statement: 'Le client annonce une enveloppe de deux millions.',
    priority: 'P2',
  };
  expect((await refusal(c.post(`${at}/constats`, said))).message).toContain('d’où vient l’information');
  expect(await c.post(`${at}/constats`, { ...said, reviewNote: 'Échange téléphonique du 12 janvier' })).toHaveProperty('code');
});
it('ne cite jamais une affaire restreinte dans un travail partagé avec une équipe', async () => {
  b = await bench();
  const a = await b.affair('012'),
    src = (await b.db.one<any>(
      `select affair_id, text from search_index where kind = 'reponse' and affair_id is not null and affair_id <> $1 order by length(text) desc limit 1`,
      [a.id],
    ))!,
    ask = src.text.slice(0, 200),
    boss = b.people.find((p) => p.lastName === 'Vasseur')!,
    user = (await loadPrincipal(b.db, boss.id))!;
  const found = (shared: boolean) =>
    search(b.host, b.db, ask, { user, shared, kinds: ['reponse'], limit: 10 }).then((l) => l.some((h) => h.affairId === src.affairId));
  expect(await found(true)).toBe(true);
  await b.db.q(`update affairs set confidentiality = 'restreinte' where id = $1`, [src.affairId]);
  // La directrice commerciale la voit dans sa propre recherche ; les agents, dont le travail est lu par toute l'équipe, ne la citent pas.
  expect(await found(false)).toBe(true);
  expect(await found(true)).toBe(false);
  await (await b.as('Roussel')).post(`/affaires/${a.id}/agents`, {});
  await b.idle();
  const left = await b.db.q<any>(
    `select id from agent_steps where output::text like $1 union all select id from agent_proposals where sources::text like $1`,
    [`%${src.affairId}%`],
  );
  expect(left).toEqual([]);
});
it('crée un plan à relire, avec compétences, échéance et personnes recommandées', async () => {
  b = await bench();
  const a = await b.affair('014'),
    c = await b.as('Kessler');
  await c.post(`/affaires/${a.id}/agents/plan`, {});
  await b.idle();
  const { tasks } = await c.get<any>(`/affaires/${a.id}/taches`),
    work = tasks.filter((t: any) => t.kind === 'tache');
  expect(work.length).toBeGreaterThan(6);
  expect(work.every((t: any) => t.review === 'a_revoir' && t.dueOn && t.assigneeId)).toBe(true);
  expect(work.filter((t: any) => t.findings.length).length).toBeGreaterThan(6);
  expect(work.some((t: any) => t.skills.length && t.originRef.recommended?.length)).toBe(true);
  expect(tasks.filter((t: any) => t.gate === 'remise')[0].dueOn).toBe(
    work
      .map((t: any) => t.dueOn)
      .concat(tasks.filter((t: any) => t.gate === 'remise')[0].dueOn)
      .sort()
      .at(-1),
  );
  const [x, y, z] = work;
  await c.patch(`/affaires/${a.id}/taches/${x.id}`, { title: 'Intitulé corrigé par le commercial' });
  expect(await c.post(`/affaires/${a.id}/plan/relecture`, { ids: [y.id], decision: 'supprimer' })).toEqual({ done: 1, kept: 0 });
  await c.post(`/affaires/${a.id}/plan/relecture`, { ids: [z.id], decision: 'garder' });
  const after = (await c.get<any>(`/affaires/${a.id}/taches`)).tasks;
  expect(after.find((t: any) => t.id === x.id).review).toBe('revue');
  expect(after.find((t: any) => t.id === z.id).review).toBe('revue');
  expect(after.some((t: any) => t.id === y.id)).toBe(false);
});
it('donne la main au modèle avec les mêmes outils, refuse ce qui n’existe pas et compte la dépense', async () => {
  const f = await withClaude((body, _n) => {
      if (!TEAM.test(body.system[0].text)) return { json: { avis: [] } };
      const turn = body.messages.length;
      if (turn === 1)
        return {
          text: 'Je vérifie le dossier.',
          tools: [
            { name: 'chercher_dossier', input: { question: 'délai de rétablissement' } },
            {
              name: 'proposer_risque',
              input: {
                titre: 'Pénalités sans plafond',
                enonce: 'Le dossier ne fixe aucun plafond de pénalités, ce qui expose la marge.',
                exigences: ['C999'],
              },
            },
          ],
        };
      if (turn === 3)
        return {
          tools: [
            {
              name: 'proposer_risque',
              input: {
                titre: 'Pénalités sans plafond',
                enonce: 'Le dossier ne fixe aucun plafond de pénalités, ce qui expose la marge.',
                priorite: 'P1',
                exigences: [],
              },
            },
            { name: 'proposer_affectation', input: { tache: 'T01', personne: 'x', motif: 'Hors de son périmètre' } },
          ],
        };
      return { text: 'Deux délais de rétablissement se contredisent. Le plafond des pénalités manque. L’exposition atteint 87 000 €.' };
    }),
    a = await b.affair('012'),
    c = await b.as('Roussel');
  await c.post(`/affaires/${a.id}/agents/conformite`, { instruction: 'Regarde surtout les pénalités.' });
  await b.idle();
  const d = await c.get<any>(`/affaires/${a.id}/agents`),
    run = d.runs[0],
    calls = f.calls.filter((x) => TEAM.test(x.body.system[0].text));
  expect(run).toMatchObject({
    status: 'terminee',
    engine: 'modele',
    model: 'claude-opus-5-6',
    opinion: 'Deux délais de rétablissement se contredisent. Le plafond des pénalités manque. L’exposition atteint 87 000 €.',
    checks: ['87 000 €'],
  });
  // Le résultat établi par les outils reste le bilan ; le texte du modèle s'affiche à part, comme un avis.
  expect(run.summary).toMatch(/^Nos offres et compétences couvrent \d+ %/);
  expect(calls).toHaveLength(3);
  expect(calls[0]!.body.tools.map((t: any) => t.name)).toEqual(expect.arrayContaining(['chercher_dossier', 'proposer_risque']));
  expect(calls[0]!.body.tools.map((t: any) => t.name)).not.toContain('proposer_affectation');
  expect(calls[0]!.body.messages[0].content[0].text).toContain('Regarde surtout les pénalités.');
  const back = calls[1]!.body.messages.at(-1).content;
  expect(back[0].content).toContain('RTV-014');
  expect(back[1]).toMatchObject({ is_error: true });
  expect(back[1].content).toContain('Exigence inconnue');
  expect(calls[2]!.body.messages.at(-1).content[1]).toMatchObject({ is_error: true });
  const p = d.proposals.find((x: any) => x.title === 'Pénalités sans plafond');
  expect(p).toMatchObject({ kind: 'risque', status: 'proposee', engine: 'modele' });
  const boss = await b.as('Vasseur'),
    s = await boss.get<any>(`/affaires/${a.id}/agents/missions/${run.id}`);
  expect(s.calls).toHaveLength(3);
  expect(s.costUsd).toBeCloseTo((3 * (1000 * 4 + 200 * 20)) / 1e6, 6);
  expect(s.steps.some((x: any) => x.kind === 'erreur' && x.label.includes('Exigence inconnue'))).toBe(true);
  const sup = await boss.get<any>('/agents/supervision');
  expect(sup.agents.find((x: any) => x.agent === 'conformite')).toMatchObject({ failed: 0, withModel: 1 });
  expect(sup.models.find((m: any) => m.purpose === 'agents')).toMatchObject({ calls: 3, errors: 0 });
});
it('garde le travail des règles quand le modèle échoue, et le dit', async () => {
  await withClaude((body) => (TEAM.test(body.system[0].text) ? { status: 401 } : { json: { avis: [] } }));
  const a = await b.affair('012'),
    c = await b.as('Roussel');
  await c.post(`/affaires/${a.id}/agents/suivi`, {});
  await b.idle();
  const d = await c.get<any>(`/affaires/${a.id}/agents`);
  expect(d.runs[0]).toMatchObject({ status: 'terminee', engine: 'regles' });
  expect(d.runs[0].error).toContain('clé d’API');
  expect(d.proposals.length).toBeGreaterThan(0);
});
it('arrête une mission en cours de route', async () => {
  let stop: (() => Promise<unknown>) | null = null,
    turns = 0,
    asked: Promise<unknown> | null = null;
  await withClaude((body) => {
    if (TEAM.test(body.system[0].text) && ++turns === 1) asked = stop!();
    return { tools: [{ name: 'lire_manques', input: {} }] };
  });
  const a = await b.affair('012'),
    c = await b.as('Roussel');
  await (await b.as('Noël')).put('/admin/reglages/agents', { off: [], notes: {}, maxSteps: 40, keepDays: 30 });
  let id = '';
  stop = () => c.post(`/affaires/${a.id}/agents/missions/${id}/arret`);
  id = (await c.post<any>(`/affaires/${a.id}/agents/suivi`, {})).id;
  await b.idle();
  await asked;
  expect((await c.get<any>(`/affaires/${a.id}/agents/missions/${id}`)).status).toBe('annulee');
  expect(turns).toBeLessThan(10);
});
it('ferme les agents à qui ne pilote pas l’affaire', async () => {
  b = await bench();
  const a = await b.affair('012'),
    helper = await b.as('Perrin'),
    admin = await b.as('Noël');
  expect((await refusal(helper.get(`/affaires/${a.id}/agents`))).status).toBe(403);
  expect((await refusal(helper.post(`/affaires/${a.id}/agents`, {}))).status).toBe(403);
  expect((await refusal(admin.get(`/affaires/${a.id}/agents`))).status).toBe(404);
  expect((await refusal(helper.get('/agents/supervision'))).status).toBe(403);
  expect((await admin.get<any>('/agents')).agents).toHaveLength(8);
  await admin.put('/admin/reglages/agents', {
    off: ['redaction'],
    notes: { conformite: 'Signaler toute clause de réversibilité.' },
    maxSteps: 6,
    keepDays: 30,
  });
  expect((await refusal((await b.as('Roussel')).post(`/affaires/${a.id}/agents/redaction`, {}))).message).toContain('désactivé');
});
it('branche un fournisseur propre à l’entreprise, clé au coffre, et l’emploie pour un usage choisi', async () => {
  const f = fakeOpenai((body, url) =>
    url.endsWith('/embeddings') ? { vectors: body.input.map((t: string) => [t.length % 7, 1, 2, 3]) } : { text: 'prêt' },
  );
  b = await bench({ core: { net: f.net, vault: await vault() } });
  const admin = await b.as('Noël'),
    KEY = 'cle-secrete-mistral-123';
  expect(
    (await refusal(admin.post('/admin/ia/fournisseurs', { name: 'Interne', kind: 'openai', baseUrl: 'http://169.254.169.254/v1', models: [] })))
      .message,
  ).toContain('https://');
  const { id } = await admin.post<any>('/admin/ia/fournisseurs', {
    name: 'Mistral',
    kind: 'openai',
    baseUrl: 'https://api.mistral.example/v1/',
    key: KEY,
    models: [
      { id: 'mistral-large', input: 2, output: 6 },
      { id: 'mistral-embed', input: 0.1, output: 0, embeddings: true },
    ],
  });
  const seen = await admin.get<any>('/admin/ia/fournisseurs');
  expect(seen.providers[0]).toMatchObject({ name: 'Mistral', hasKey: true, baseUrl: 'https://api.mistral.example/v1' });
  expect(JSON.stringify(seen)).not.toContain(KEY);
  expect(JSON.stringify(await b.db.q('select * from ai_providers'))).not.toContain(KEY);
  expect(await admin.post(`/admin/ia/fournisseurs/${id}/essai`, { model: 'mistral-large' })).toMatchObject({ ok: true });
  expect(f.calls[0]).toMatchObject({ url: 'https://api.mistral.example/v1/chat/completions' });
  expect(f.calls[0]!.headers.get('authorization')).toBe(`Bearer ${KEY}`);
  expect((await refusal(admin.patch(`/admin/ia/fournisseurs/${id}`, { baseUrl: 'https://ailleurs.example/v1' }))).message).toContain(
    'saisissez de nouveau la clé',
  );
  const s = (await admin.get<any>('/admin/ia')).settings;
  await admin.put('/admin/reglages/ia', { ...s, routes: { assistant: { provider: id, model: 'mistral-large' } } });
  expect((await refusal(admin.del(`/admin/ia/fournisseurs/${id}`))).message).toContain('Assistant');
  const c = await b.as('Roussel'),
    r = await c.post<any>('/assistant/messages', { question: 'Bonjour' });
  expect(r).toMatchObject({ content: 'prêt', engine: 'mistral-large' });
  expect(await b.db.one(`select provider, model, input_tokens, cached_tokens from ai_calls where purpose = 'assistant'`)).toMatchObject({
    provider: 'Mistral',
    model: 'mistral-large',
    inputTokens: 1200,
    cachedTokens: 200,
  });
  await admin.put('/admin/ia/recherche', { provider: id, model: 'mistral-embed' });
  await b.idle();
  expect(f.calls.some((x) => x.url.endsWith('/embeddings'))).toBe(true);
  expect((await admin.get<any>('/admin/index')).model).toBe(`${id}/mistral-embed`);
});
