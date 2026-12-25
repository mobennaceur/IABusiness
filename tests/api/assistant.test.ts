/** Assistant : il ne voit que ce que voit la personne, cite ses sources, et reste utile sans modèle. */
import { afterEach, expect, it } from 'vitest';
import { AiGateway } from '../../src/api/modules/ai/gateway.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { fakeClaude } from '../faux-claude.ts';

let b: Bench;
afterEach(() => b?.close());
const ask = (c: any, question: string, affairId?: string, threadId?: string) =>
  c.post('/assistant/messages', { question, affairId, threadId }) as Promise<any>;
it('répond sans modèle aux questions courantes, avec les chiffres de l’application', async () => {
  b = await bench();
  const c = await b.as('Roussel'),
    a = await b.affair('012'),
    i = await c.get<any>(`/affaires/${a.id}/indicateurs`);
  const cover = await ask(c, 'Quelles exigences ne savons-nous pas couvrir ?', a.id);
  expect(cover.engine).toBe('regles');
  expect(cover.content).toContain(`${i.coverage.capability} %`);
  expect((await ask(c, 'Quelles sont nos chances de succès ?', a.id)).content).toContain(`${Math.round(i.forecast.probability * 100)} %`);
  const criteria = await ask(c, 'Quels sont les critères de notation ?', a.id);
  expect(criteria.content).toMatch(/Prix, \*\*25 %\*\* \[\d\]/);
  expect(criteria.sources).toHaveLength(4);
  expect(criteria.sources[0]).toMatchObject({ kind: 'exigence', place: expect.stringContaining('RTV-014') });
  const passage = await ask(c, 'Que demande le client sur le fonctionnement sans réseau ?', a.id);
  expect(passage.sources[0].excerpt).toContain('sans connexion pendant une vacation');
  expect(passage.note).toContain('Aucun modèle');
  expect((await ask(c, 'zxqv blorg ?')).content).toContain('ne traite de « zxqv » ni « blorg »');
  const who = await ask(c, 'Qui maîtrise Kubernetes ?');
  expect(who.content).toContain('Romain Lacaze, référent');
  expect(who.content).toMatch(/vivier, disponibilité (déclarée, à confirmer|inconnue)/);
});
it('répond par les constats du dossier, et dit quand rien ne répond', async () => {
  b = await bench();
  const c = await b.as('Roussel'),
    a = await b.affair('012'),
    said = async (q: string) => (await ask(c, q, a.id)) as { content: string; sources: any[] };
  expect((await said('Quand est la soutenance ?')).content).toMatch(/auditionnés le \p{L}+ \d{1,2} \p{L}+ 20\d\d/u);
  expect((await said('Combien de techniciens utilisent l’application ?')).content).toContain('620 techniciens');
  expect((await said('Où sont hébergées les données ?')).content).toContain('Union européenne');
  expect((await said('Le client a-t-il déjà un prestataire ?')).content).toContain('Un concurrent est en place');
  // Un mot absent du dossier ne ramène pas des passages sans rapport.
  for (const [q, word] of [
    ['Le client autorise-t-il la sous-traitance ?', 'sous-traitance'],
    ['Y a-t-il une visite obligatoire ?', 'visite'],
  ]) {
    const r = await said(q!);
    expect(r.content, q).toContain(`ne traite de « ${word} »`);
    expect(r.sources, q).toEqual([]);
  }
  const none = await said('Sommes-nous certifiés SecNumCloud ?');
  expect(none.content).toContain('« SecNumCloud »');
  expect(none.content).toMatch(/^Aucune offre/);
});
it('signale les chiffres d’un modèle que ses lectures ne confirment pas', async () => {
  const f = fakeClaude((body) =>
    !/Tu es l'assistant/.test(body.system[0].text)
      ? { json: { avis: [] } }
      : body.messages.length === 1
        ? { tools: [{ name: 'lire_exigences', input: { categorie: 'sla' } }] }
        : { text: 'Le rétablissement est attendu en 4 heures. La pénalité atteint 75 000 € au 3 mars 2031 [42].' },
  );
  b = await bench({ ai: new AiGateway('sk-ant-essai', false, f.options) });
  const c = await b.as('Roussel'),
    a = await b.affair('012'),
    r = await ask(c, 'Quels engagements ?', a.id);
  expect(r.checks).toEqual(['3 mars 2031', '75 000 €', 'le renvoi [42]']);
  expect(r.content).not.toContain('[42]');
  expect((await c.get<any>(`/assistant/conversations/${r.threadId}`)).messages[1].checks).toEqual(r.checks);
});
it('ne donne pas à un contributeur ce que l’application lui refuse', async () => {
  b = await bench();
  const a = await b.affair('012'),
    hidden = await b.affair('014'),
    c = await b.as('Perrin');
  expect((await refusal(ask(c, 'Que demande le client ?', hidden.id))).status).toBe(404);
  const price = await ask(c, 'Quel est le montant du chiffrage ?', a.id);
  expect(price.content).toBe('Le chiffrage de cette affaire ne vous est pas ouvert.');
  const cover = await ask(c, 'Quelles exigences ne savons-nous pas couvrir ?', a.id);
  expect(cover.steps.some((s: any) => !s.ok)).toBe(true);
  expect(cover.content).not.toMatch(/\d+ %\*\* des/);
  expect((await c.get<any>(`/assistant?affaire=${a.id}`)).suggestions[0]).toBe('Quelles sont mes tâches cette semaine ?');
});
it('laisse le modèle lire l’application avec les droits de la personne, et ne garde que les sources citées', async () => {
  const f = fakeClaude((body) => {
    if (!/Tu es l'assistant/.test(body.system[0].text)) return { json: { avis: [] } };
    const n = body.messages.length;
    if (n === 1)
      return {
        tools: [
          { name: 'chercher', input: { question: 'fonctionnement hors connexion' } },
          { name: 'lire_indicateurs', input: {} },
          { name: 'lire_pilotage', input: { vue: 'global' } },
          {
            name: 'proposer_tache',
            input: { titre: 'Préparer la démonstration hors réseau', raison: 'Le critère hors connexion pèse dix points.', exigences: [] },
          },
        ],
      };
    return { text: 'Le client demande huit heures sans réseau [1]. Une tâche est prête.' };
  });
  b = await bench({ ai: new AiGateway('sk-ant-essai', false, f.options) });
  const a = await b.affair('012'),
    c = await b.as('Roussel'),
    r = await ask(c, 'Que faut-il préparer pour le hors réseau ?', a.id),
    back = f.calls[1]!.body.messages.at(-1).content;
  expect(r).toMatchObject({
    content: 'Le client demande huit heures sans réseau [1]. Une tâche est prête.',
    engine: 'claude-sonnet-5-6',
    note: null,
  });
  expect(r.sources).toHaveLength(1);
  expect(back[2]).toMatchObject({ is_error: true });
  expect(back[2].content).toContain('pas ouverte');
  expect(back[3].content).toContain('proposée');
  const p = (await c.get<any>(`/affaires/${a.id}/agents`)).proposals[0];
  expect(p).toMatchObject({ agent: 'assistant', kind: 'tache', status: 'proposee' });
  await c.post(`/affaires/${a.id}/agents/propositions/${p.id}/decision`, { accept: true });
  expect((await c.get<any>(`/affaires/${a.id}/taches`)).tasks.some((t: any) => t.title === 'Préparer la démonstration hors réseau')).toBe(true);
  const t = await c.get<any>(`/assistant/conversations/${r.threadId}`);
  expect(t.messages.map((m: any) => m.role)).toEqual(['personne', 'assistant']);
  expect((await refusal((await b.as('Vasseur')).get(`/assistant/conversations/${r.threadId}`))).status).toBe(404);
  const next = await ask(c, 'Et pour la sécurité ?', a.id, r.threadId);
  expect(next.threadId).toBe(r.threadId);
  expect(f.calls.at(-1)!.body.messages[0].content[0].text).toBe('Que faut-il préparer pour le hors réseau ?');
});
