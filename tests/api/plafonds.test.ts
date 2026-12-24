/** Plafonds de l'abonnement et mesure de l'usage : chaque limite arrête l'action qu'elle nomme, chaque compteur suit l'action qu'il compte. */
import { afterEach, expect, it } from 'vitest';
import { AiGateway } from '../../src/api/modules/ai/gateway.ts';
import { openVault } from '../../src/api/kernel/vault.ts';
import { usedThisMonth } from '../../src/api/kernel/tenancy.ts';
import type { Metric } from '../../src/shared/saas.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { fakeClaude, fakeOpenai } from '../faux-claude.ts';

let b: Bench;
afterEach(() => b?.close());
const limit = async (quotas: object) => {
  await b.root.q(`update tenants set quotas = $2::jsonb where id = $1`, [b.host.tenant.id, JSON.stringify(quotas)]);
  b.core.forget(b.host.tenant.id);
};
const used = (m: Metric) => usedThisMonth(b.db, m);
const text = (name: string, content: string) => {
  const f = new FormData();
  f.append('fichiers', new File([content], name));
  return f;
};
const vault = () => openVault(btoa(String.fromCharCode(...new Uint8Array(32).fill(9))));

it('refuse un document au-delà du nombre mensuel, puis au-delà du stockage, en nommant la limite', async () => {
  b = await bench();
  const a = await b.affair('012'),
    c = await b.as('Roussel'),
    read = await used('documents'),
    bytes = await used('octets');
  await limit({ documentsMois: read + 1 });
  await c.upload(`/affaires/${a.id}/documents`, text('note-1.txt', 'Le titulaire doit superviser les serveurs.'));
  expect(await used('documents')).toBe(read + 1);
  expect(await used('octets')).toBeGreaterThan(bytes);
  expect(await refusal(c.upload(`/affaires/${a.id}/documents`, text('note-2.txt', 'Le titulaire doit sauvegarder les bases.')))).toMatchObject({
    status: 402,
    code: 'quota',
    message: expect.stringContaining('documents'),
  });
  // Rien n'est compté ni rangé quand l'action est refusée.
  expect(await used('documents')).toBe(read + 1);
  await limit({ stockageGo: 0 });
  expect(await refusal(c.upload(`/affaires/${a.id}/documents`, text('note-3.txt', 'Le titulaire doit tenir un registre.')))).toMatchObject({
    status: 402,
    message: expect.stringContaining('Go'),
  });
});
it('compte les affaires, analyses, tâches, missions, questions et exports au moment où ils ont lieu', async () => {
  b = await bench();
  const c = await b.as('Roussel'),
    a = await b.affair('012'),
    before = Object.fromEntries(
      await Promise.all((['analyses', 'missions_agents', 'questions', 'exports'] as const).map(async (m) => [m, await used(m)] as const)),
    );
  await c.post(`/affaires/${a.id}/analyses`, { engine: 'regles' });
  await b.idle();
  await c.post(`/affaires/${a.id}/agents/conformite`, {});
  await b.idle();
  await c.post('/assistant/messages', { question: 'Quelles sont mes tâches ?' });
  await c.raw('GET', `/affaires/${a.id}/exports/exigences`);
  for (const m of ['analyses', 'missions_agents', 'questions', 'exports'] as const) expect(await used(m), m).toBe(before[m]! + 1);
});
it('arrête les modèles à la limite de l’exploitant, même si le budget de l’entreprise est plus haut', async () => {
  const f = fakeClaude(() => ({ text: 'prêt' }));
  b = await bench({ ai: new AiGateway('sk-ant-essai', false, f.options) });
  const admin = await b.as('Noël');
  expect(await admin.get<any>('/admin/ia')).toMatchObject({ ready: true, budgetUsd: 200 });
  await limit({ iaUsdMois: 0 });
  expect(await admin.get<any>('/admin/ia')).toMatchObject({ ready: false, budgetUsd: 0, reason: expect.stringContaining('abonnement') });
  const c = await b.as('Roussel'),
    r = await c.post<any>('/assistant/messages', { question: 'Quelles sont mes tâches ?' });
  expect(r.engine).toBe('regles');
  expect(r.note).toContain('limite mensuelle');
  expect(f.calls).toHaveLength(0);
});
it('compte au moins le prix public une dépense faite avec la clé du serveur', async () => {
  const f = fakeClaude(() => ({ text: 'prêt' }));
  b = await bench({ ai: new AiGateway('sk-ant-essai', false, f.options) });
  const admin = await b.as('Noël'),
    s = (await admin.get<any>('/admin/ia')).settings;
  await admin.put('/admin/reglages/ia', { ...s, prices: Object.fromEntries(Object.keys(s.prices).map((k) => [k, [0, 0]])) });
  await (await b.as('Roussel')).post('/assistant/messages', { question: 'Bonjour' });
  expect((await b.db.one<any>(`select cost_usd from ai_calls where purpose = 'assistant'`))!.costUsd).toBeGreaterThan(0);
});
it('n’envoie plus aucun texte à un service de vecteurs quand l’IA est coupée ou le plafond atteint, et journalise ses appels', async () => {
  const f = fakeOpenai((body) => ({ vectors: body.input.map((t: string) => [t.length % 7, 1, 2, 3]) }));
  b = await bench({ core: { net: f.net, vault: await vault() } });
  const admin = await b.as('Noël'),
    c = await b.as('Roussel');
  const { id } = await admin.post<any>('/admin/ia/fournisseurs', {
    name: 'Vecteurs',
    kind: 'openai',
    baseUrl: 'https://api.vecteurs.example/v1',
    key: 'cle',
    models: [{ id: 'embed', input: 1000, output: 0, embeddings: true }],
  });
  await admin.put('/admin/ia/recherche', { provider: id, model: 'embed' });
  await b.idle();
  const calls = await b.db.q<any>(`select purpose, model, status, cost_usd, input_tokens from ai_calls where purpose = 'recherche'`);
  expect(calls).toHaveLength(f.calls.length);
  expect(calls[0]).toMatchObject({ model: 'embed', status: 'ok', inputTokens: 10, costUsd: 0.01 });
  // Plafond atteint : la recherche répond par les mots, l'index attend, rien ne sort.
  await limit({ iaUsdMois: 0 });
  let sent = f.calls.length;
  expect((await c.get<any[]>('/recherche?q=supervision des serveurs')).length).toBeGreaterThan(0);
  expect(f.calls).toHaveLength(sent);
  expect(await admin.get<any>('/admin/index')).toMatchObject({ paused: expect.stringContaining('limite') });
  // IA coupée : retour au modèle livré, et l'index se refait avec lui.
  await limit({});
  const s = (await admin.get<any>('/admin/ia')).settings;
  await admin.put('/admin/reglages/ia', { ...s, enabled: false });
  sent = f.calls.length;
  await b.idle();
  const d = await admin.get<any>('/admin/index');
  expect(d.model).not.toContain('embed');
  expect(d.kinds.every((k: any) => k.models.length === 1 && k.models[0] === d.model)).toBe(true);
  expect((await c.get<any[]>('/recherche?q=supervision des serveurs')).length).toBeGreaterThan(0);
  expect(f.calls).toHaveLength(sent);
});
