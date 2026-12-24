/** Workflows de bout en bout : édition, publication, étapes propres à l'entreprise, automatismes, validations, délais, adaptation à une affaire. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { today } from '../../src/shared/dates.ts';
import { standardGraph, type WorkflowGraph, type WorkflowStep } from '../../src/shared/workflow.ts';
import { chaseLate } from '../../src/api/modules/workflow-engine.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, admin: Client, seller: Client, id: string, workflow: string;
const legal = (): WorkflowGraph => {
  const g = standardGraph(),
    base: Omit<WorkflowStep, 'key' | 'phase' | 'label'> = {
      owner: 'commercial',
      delay: null,
      gates: [],
      approvals: [],
      auto: false,
      onEnter: [],
      onLeave: [],
      onLate: [],
      x: 0,
      y: 0,
    };
  g.steps.push({
    ...base,
    key: 'cadrage',
    phase: 'qualification',
    label: 'Cadrage juridique',
    description: 'Relire les clauses avant d’engager l’équipe.',
    delay: { days: 2, from: 'entree' },
    gates: [
      { key: 'manuel', required: true, id: 'clauses', label: 'Clauses de pénalités relues' },
      { key: 'taches_etape', required: true },
    ],
    approvals: [{ label: 'Accord de la direction', by: 'direction_commerciale' }],
    auto: true,
    onEnter: [
      { kind: 'tache', title: 'Relire le CCAP', assignee: 'commercial', priority: 'P2', dueDays: 1, deliverable: 'Note juridique' },
      { kind: 'notification', to: ['directeur_division'], title: 'Cadrage juridique ouvert' },
    ],
    onLate: [{ kind: 'notification', to: ['direction_commerciale'], title: 'Cadrage juridique en retard' }],
  });
  g.links.push(
    {
      id: 'qualification_cadrage',
      from: 'qualification',
      to: 'cadrage',
      when: { mode: 'toutes', tests: [{ fact: 'type_offre', op: 'parmi', value: ['mco'] }] },
    },
    { id: 'cadrage_analyse', from: 'cadrage', to: 'analyse', when: null },
  );
  return g;
};
beforeAll(async () => {
  b = await bench();
  admin = await b.as('Noël');
  seller = await b.as('Roussel');
});
afterAll(() => b?.close());
const state = () => seller.get<any>(`/affaires/${id}`);

it('installe un workflow par défaut et y rattache toutes les affaires', async () => {
  const [w] = await admin.get<any[]>('/workflows');
  expect(w).toMatchObject({ isDefault: true, standard: true, live: { number: 1, steps: 12 } });
  expect(await b.db.one(`select count(*)::int as n from affairs where workflow_version_id is null or step is null`)).toEqual({ n: 0 });
});
it('édite en brouillon, refuse de publier un graphe incomplet, puis publie une version figée', async () => {
  const made = await admin.post<any>('/workflows', { name: 'Marchés de maintenance' });
  workflow = made.id;
  const broken = legal();
  broken.links = broken.links.filter((l) => l.id !== 'cadrage_analyse');
  const draft = await admin.put<any>(`/workflows/${workflow}/brouillon`, { graph: broken });
  expect(draft.issues.some((i: any) => i.message.includes('Cadrage juridique'))).toBe(true);
  expect((await refusal(admin.post(`/workflows/${workflow}/publication`))).message).toContain('ne peut pas être publié');
  expect((await refusal(admin.put(`/workflows/${workflow}/brouillon`, { graph: legal(), seen: '2020-01-01T00:00:00Z' }))).message).toContain(
    'modifié entre-temps',
  );
  await admin.put(`/workflows/${workflow}/brouillon`, { graph: legal(), seen: draft.updatedAt });
  await admin.post(`/workflows/${workflow}/publication`, { note: 'Cadrage juridique pour la maintenance' });
  await admin.patch(`/workflows/${workflow}`, { applies: { serviceTypes: ['mco'] } });
  await expect(b.db.q(`update workflow_versions set graph = '{}' where workflow_id = $1`, [workflow])).rejects.toThrow(/ne se modifie pas/);
  const g = legal();
  g.steps[0]!.owner = 'user:usr_inconnu0000000000000';
  expect((await refusal(admin.put(`/workflows/${workflow}/brouillon`, { graph: g }))).message).toContain('Personnes');
  expect((await refusal(seller.post('/workflows', { name: 'Non' }))).status).toBe(403);
});
it('simule un parcours selon la consultation', async () => {
  const run = async (facts: object) => (await admin.post<any>('/workflows/simulation', { graph: legal(), facts })).path.map((x: any) => x.key);
  expect(await run({ type_offre: 'mco', type_consultation: 'RFP' })).toContain('cadrage');
  expect(await run({ type_offre: 'forfait', type_consultation: 'RFP' })).not.toContain('cadrage');
});
it('choisit le workflow d’après la consultation, et insère l’étape de l’entreprise', async () => {
  const client = (await seller.get<any[]>('/clients'))[0].id,
    make = (serviceType: string) =>
      seller.post<any>('/affaires', {
        name: `Affaire ${serviceType}`,
        clientId: client,
        consultationType: 'RFP',
        serviceType,
        dueAt: new Date(Date.now() + 40 * 864e5).toISOString(),
      });
  const other = await make('forfait');
  expect((await seller.get<any>(`/affaires/${other.id}`)).workflow.standard).toBe(true);
  id = (await make('mco')).id;
  const a = await state();
  expect(a.workflow.name).toBe('Marchés de maintenance');
  expect(a.flow.map((s: any) => s.key).slice(0, 3)).toEqual(['qualification', 'cadrage', 'analyse']);
  expect(a.next).toBe('cadrage');
});
it('exécute les actions à l’entrée : tâche affectée et datée, livrable, notification, délai', async () => {
  await seller.post(`/affaires/${id}/decision`, { decision: 'go', reason: 'Marché stratégique' });
  const gates = (await state()).gates.filter((g: any) => !g.ok);
  if (gates.length) {
    const boss = await b.as('Vasseur');
    await boss.post(`/affaires/${id}/etape`, { to: 'cadrage', waive: gates.map((g: any) => g.key), reason: 'Dossier attendu demain matin' });
  } else await seller.post(`/affaires/${id}/etape`, { to: 'cadrage' });
  const a = await state();
  expect(a).toMatchObject({ stage: 'qualification', step: 'cadrage', stepLabel: 'Cadrage juridique', stepAuto: true });
  expect(a.stepDueOn > today()).toBe(true);
  const task = await b.db.one<any>(
    `select t.*, d.title as deliverable from tasks t left join deliverables d on d.task_id = t.id where t.affair_id = $1`,
    [id],
  );
  expect(task).toMatchObject({ title: 'Relire le CCAP', origin: 'workflow', assigneeId: a.ownerId, deliverable: 'Note juridique', priority: 'P2' });
  const w = await seller.get<any>(`/affaires/${id}/workflow`);
  expect(w.current).toBe('cadrage');
  expect(w.events.map((e: any) => e.kind)).toEqual(expect.arrayContaining(['entree', 'tache', 'notification']));
  expect(w.events.every((e: any) => e.ok)).toBe(true);
});
it('tient l’étape fermée tant que point de contrôle, tâche et validation manquent, puis passe seule', async () => {
  expect((await state()).gates.map((g: any) => [g.key, g.ok, g.waivable])).toEqual([
    ['manuel:clauses', false, false],
    ['taches_etape', false, false],
    ['validations', false, false],
  ]);
  expect(
    (
      await refusal(
        (await b.as('Vasseur')).post(`/affaires/${id}/etape`, {
          to: 'analyse',
          waive: ['validations', 'manuel:clauses', 'taches_etape'],
          reason: 'Passage forcé pour essai',
        }),
      )
    ).message,
  ).toContain('Conditions non remplies');
  await seller.post(`/affaires/${id}/points`, { key: 'clauses', done: true });
  expect((await state()).step).toBe('cadrage');
  expect((await refusal(seller.post(`/affaires/${id}/points`, { key: 'autre', done: true }))).status).toBe(404);
  const r = await seller.post<any>(`/affaires/${id}/etape/validation`, { note: 'Pénalités plafonnées à 10 %' });
  expect((await refusal(seller.post(`/affaires/${id}/etape/validation`))).message).toContain('déjà en attente');
  const boss = await b.as('Vasseur'),
    ask = (await boss.get<any[]>('/validations')).find((x) => x.id === r.id);
  expect(ask).toMatchObject({ objectType: 'etape', policyName: 'Étape « Cadrage juridique »' });
  await boss.post(`/validations/${ask.steps[0].id}/decision`, { decision: 'approuve' });
  expect((await state()).step).toBe('cadrage');
  // Dernière condition : la tâche. Son annulation ou sa validation suffit, et le passage suit dans la même écriture.
  const t = await b.db.one<any>(`select id from tasks where affair_id = $1`, [id]);
  await seller.post(`/affaires/${id}/taches/${t!.id}/statut`, { status: 'annulee', reason: 'Relecture faite par le cabinet' });
  const a = await state();
  expect([a.step, a.stage]).toEqual(['analyse', 'analyse']);
  expect(a.history.at(-1)).toMatchObject({ toStep: 'analyse', actor: null });
});
it('revient en arrière avec un motif, et ne double pas les tâches', async () => {
  expect((await refusal(seller.post(`/affaires/${id}/etape`, { to: 'cadrage' }))).message).toContain('motif');
  await seller.post(`/affaires/${id}/etape`, { to: 'cadrage', reason: 'Nouvelle version du CCAP reçue' });
  const n = async () =>
    (await b.db.one<any>(`select count(*)::int as n from tasks where affair_id = $1 and status not in ('validee', 'annulee')`, [id]))!.n;
  expect(await n()).toBe(1);
  expect((await state()).gates.find((g: any) => g.key === 'validations').detail).toBe('À demander');
});
it('envoie la demande de validation dès que tout le reste est rempli, une seule fois, au nom de qui porte l’affaire', async () => {
  const live = async () =>
      b.db.q<any>(
        `select a.id, a.status, a.started_by from approvals a where a.affair_id = $1 and a.object_type = 'etape' and a.status in ('en_cours', 'annule') order by a.started_at`,
        [id],
      ),
    before = await live();
  const [t] = await b.db.q<any>(`select id from tasks where affair_id = $1 and status not in ('validee', 'annulee')`, [id]);
  await seller.post(`/affaires/${id}/taches/${t!.id}/statut`, { status: 'annulee', reason: 'Relecture déjà faite' });
  const [sent, ...more] = (await live()).slice(before.length),
    a = await state();
  expect(more).toEqual([]);
  expect(sent).toMatchObject({ status: 'en_cours', startedBy: a.ownerId });
  expect(a.step).toBe('cadrage');
  expect(a.gates.find((g: any) => g.key === 'validations').detail).toBe('En attente de décision');
  expect(
    await b.db.one<any>(`select actor_id, summary from audit_log where action = 'soumettre' and affair_id = $1 order by seq desc limit 1`, [id]),
  ).toMatchObject({ actorId: null });
  expect(
    await b.db.one(`select 1 from notifications where user_id = $1 and title like 'Validation demandée pour%' and affair_id = $2`, [a.ownerId, id]),
  ).toBeTruthy();
  // Retirée, elle ne repart pas d'elle-même : la personne qui l'a retirée la redemande.
  await seller.post(`/affaires/${id}/validations/${sent.id}/retrait`, { reason: 'Clause à relire encore' });
  await seller.post(`/affaires/${id}/points`, { key: 'clauses', done: false });
  await seller.post(`/affaires/${id}/points`, { key: 'clauses', done: true });
  expect((await live()).filter((x) => x.status === 'en_cours')).toEqual([]);
  const again = await seller.post<any>(`/affaires/${id}/etape/validation`);
  expect((await live()).at(-1)).toMatchObject({ id: again.id, status: 'en_cours' });
  await seller.post(`/affaires/${id}/validations/${again.id}/retrait`, { reason: 'Fin de l’essai' });
});
it('inscrit au journal les tâches que le workflow crée', async () => {
  expect(
    await b.db.one<any>(
      `select l.summary from audit_log l join tasks t on t.id = l.object_id where l.object_type = 'tache' and l.action = 'creer' and t.affair_id = $1 and t.origin = 'workflow' limit 1`,
      [id],
    ),
  ).toMatchObject({ summary: expect.stringContaining('créée par le workflow') });
});
it('signale une fois une étape en retard et lance les actions prévues', async () => {
  await b.db.update('affairs', id, { stepDueOn: '2026-01-05' });
  expect(await chaseLate(b.host, b.db)).toBe(1);
  expect(await chaseLate(b.host, b.db)).toBe(0);
  const boss = (await b.db.one<any>(`select id from users where last_name = 'Vasseur'`))!;
  expect(await b.db.one(`select 1 as ok from notifications where user_id = $1 and title = 'Cadrage juridique en retard'`, [boss.id])).toEqual({
    ok: 1,
  });
});
it('n’applique une nouvelle version qu’aux affaires suivantes, et change celle d’une affaire sur demande motivée', async () => {
  const g = legal();
  g.steps.find((s) => s.key === 'cadrage')!.label = 'Revue des clauses';
  await admin.put(`/workflows/${workflow}/brouillon`, { graph: g });
  await admin.post(`/workflows/${workflow}/publication`);
  let a = await state();
  expect(a.stepLabel).toBe('Cadrage juridique');
  expect(a.workflow).toMatchObject({ number: 1, outdated: true });
  await seller.put(`/affaires/${id}/workflow`, { workflowId: workflow, reason: 'Passer à la version en cours' });
  a = await state();
  expect(a.stepLabel).toBe('Revue des clauses');
  expect(a.workflow).toMatchObject({ number: 2, outdated: false });
});
it('adapte le workflow à une seule affaire, sans laisser retirer un contrôle obligatoire en silence', async () => {
  const { graph } = await seller.get<any>(`/affaires/${id}/workflow`),
    light = structuredClone(graph);
  light.steps.find((s: any) => s.key === 'audit').gates = [];
  const bare = await refusal(seller.post(`/affaires/${id}/workflow/personnalisation`, { graph: light, reason: 'Réponse courte' }));
  expect(bare.status).toBe(403);
  expect(bare.message).toContain('audit qualité clos');
  const more = structuredClone(graph);
  more.steps
    .find((s: any) => s.key === 'proposition')
    .gates.push({ key: 'manuel', required: true, id: 'relecture', label: 'Relecture à voix haute' });
  await seller.post(`/affaires/${id}/workflow/personnalisation`, { graph: more, reason: 'Client exigeant sur la forme' });
  expect((await state()).workflow).toMatchObject({ own: true, name: expect.stringContaining('Parcours de AFF-') });
  expect((await admin.get<any[]>('/workflows')).some((w) => w.name.startsWith('Parcours de'))).toBe(false);
});
it('refuse à un commercial de contourner l’accord sur le prix par une étape où l’affaire ne passera pas', async () => {
  const a = await b.affair('010'),
    roussel = await b.as('Roussel'),
    { graph } = await roussel.get<any>(`/affaires/${a.id}/workflow`),
    at = (k: string) => graph.steps.find((s: any) => s.key === k),
    moved = [...at('validation').gates, ...at('proposition').gates];
  expect(a.stage).toBe('validation');
  at('validation').gates = [];
  at('proposition').gates = [];
  graph.steps.push({
    ...at('resultat'),
    key: 'controle_annexe',
    label: 'Contrôle annexe',
    gates: [...moved, { key: 'resultat', required: true }],
    approvals: [],
    onEnter: [],
    onLeave: [],
    onLate: [],
  });
  graph.links.push(
    { id: 'jamais', from: 'remise', to: 'controle_annexe', when: { mode: 'toutes', tests: [{ fact: 'montant', op: 'min', value: 1e15 }] } },
    { id: 'suite', from: 'controle_annexe', to: 'rex', when: null },
  );
  const r = await refusal(roussel.post(`/affaires/${a.id}/workflow/personnalisation`, { graph, reason: 'Client exigeant sur la forme' }));
  expect(r.status).toBe(403);
  expect(r.message).toContain('chiffrage approuvé');
  const boss = await b.as('Delattre');
  expect((await boss.get<any>('/moi')).permissions).toContain('affaire.deroger');
  expect((await refusal(roussel.patch(`/affaires/${a.id}`, { consultationType: 'RFI' }))).status).toBeGreaterThanOrEqual(403);
});
