/** Scénario 6 : l'audit détecte des incohérences introduites dans des contributions, puis conditionne la suite. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { analyse, contribute, gate, openTender, RULES, to } from '../parcours.ts';

let b: Bench, c: Client, id: string, auditId: string, findings: any[];
const SOUND = (t: string) =>
  `${t} pour la Ville de Saint-Aubrac. Le portail famille couvre l’inscription, la réservation et le paiement. Les usagers s’authentifient par FranceConnect, les agents par l’Active Directory de la Ville. L’export comptable part chaque mois vers Ciril Finances.`;
const DEFECTS: [RegExp, string][] = [
  [
    /hébergement/i,
    'Le portail est hébergé en France, dans un centre de données certifié ISO 27001. Un incident bloquant est rétabli en 8 heures. La disponibilité mensuelle est de 99 %.',
  ],
  [
    /fonctionnelle/i,
    'Le portail de la Ville de Saint-Aubrac s’appuie sur Azure pour les échanges de fichiers. Il convient de noter que notre solution robuste constitue un véritable levier au cœur de la transformation, dans un contexte où l’agilité est clé.',
  ],
  [
    /architecture de la réponse/i,
    'L’application du portail famille est déployée sur AWS, région Paris, avec trois environnements : intégration, préproduction et production.',
  ],
  [/méthode/i, 'La mise en service du portail aux familles est prévue le 15 décembre 2028, après une phase pilote dans deux écoles.'],
];
beforeAll(async () => {
  b = await bench();
  ({ c, id } = await openTender(b));
  await analyse(b, c, id);
  await contribute(b, c, id, (d, t) => DEFECTS.find(([re]) => re.test(d.title) || re.test(t.title))?.[1] ?? SOUND(d.title));
  await gate(c, id, 'revue');
  await to(c, id, 'audit');
  auditId = (await c.post<any>(`/affaires/${id}/audits`, RULES)).id;
  await b.idle();
  findings = (await c.get<any>(`/affaires/${id}/audits`)).findings;
});
afterAll(() => b.close());
const hit = (rule: string, re: RegExp) => findings.find((f) => f.rule === rule && re.test(`${f.problem} ${f.passage}`));

it('repère un engagement moins exigeant que le cahier des charges', () => {
  expect(hit('engagement_insuffisant', /8\s?h/)).toMatchObject({ axis: 'technique', severity: 'bloquante' });
  expect(hit('engagement_insuffisant', /99\s?%/)).toBeTruthy();
});
it('repère deux choix techniques incompatibles entre contributeurs', () => {
  expect(hit('choix_divergents', /AWS[\s\S]*Azure|Azure[\s\S]*AWS/)).toBeTruthy();
});
it('repère une date qui dépasse la mise en service demandée', () => {
  expect(hit('planning_hors_delai', /2028/)).toMatchObject({ severity: 'bloquante' });
});
it('repère les formules creuses et cite le passage exact', () => {
  const f = findings.find((x) => x.rule === 'formule_creuse');
  expect(f).toBeTruthy();
  expect(DEFECTS[1]![1]).toContain(f.passage.replace(/…$/, ''));
  expect(f.suggestion.length).toBeGreaterThan(15);
});
it('n’accuse pas un texte qui respecte le dossier', () => {
  expect(
    findings.filter((f) => f.severity === 'bloquante' && /pour la Ville de Saint-Aubrac\. Le portail famille couvre/.test(f.passage ?? '')),
  ).toEqual([]);
});
it('note le dossier sur cinq axes et baisse la note des axes fautifs', async () => {
  const { audits } = await c.get<any>(`/affaires/${id}/audits`),
    { score, axes } = audits[0];
  expect(Object.keys(axes).sort()).toEqual(['conformite', 'metier', 'operationnel', 'redaction', 'technique']);
  expect(score).toBeLessThan(90);
  expect(axes.technique).toBeLessThan(80);
});
it('réserve à une direction le refus d’une anomalie bloquante, et le fait motiver', async () => {
  const f = findings.find((x) => x.severity === 'bloquante'),
    url = `/affaires/${id}/audits/${auditId}/recommandations/${f.id}`,
    boss = await b.as('Marchetti');
  expect((await refusal(c.post(url, { status: 'refusee', note: 'Position assumée par l’équipe.' }))).status).toBe(403);
  expect((await refusal(boss.post(url, { status: 'refusee', note: 'non' }))).status).toBe(400);
});
it('transforme une recommandation acceptée en tâche rattachée au même responsable', async () => {
  const f = findings.find((x) => x.severity === 'bloquante' && x.objectType === 'livrable'),
    { taskId } = await c.post<any>(`/affaires/${id}/audits/${auditId}/recommandations/${f.id}`, { status: 'acceptee', createTask: true }),
    { tasks } = await c.get<any>(`/affaires/${id}/taches`),
    t = tasks.find((x: any) => x.id === taskId);
  expect(t).toMatchObject({ family: 'Correction d’audit', priority: 'P1' });
  expect(t.assigneeId ?? t.assignee?.id).toBeTruthy();
});
it('ne se clôt pas tant qu’une recommandation attend une décision ou qu’une anomalie bloquante reste ouverte', async () => {
  expect((await refusal(c.post(`/affaires/${id}/audits/${auditId}/cloture`))).status).toBe(409);
  const boss = await b.as('Marchetti'),
    url = (f: any) => `/affaires/${id}/audits/${auditId}/recommandations/${f.id}`,
    open = (await c.get<any>(`/affaires/${id}/audits`)).findings.filter((x: any) => x.status === 'ouverte'),
    hard = open.find((x: any) => x.severity === 'bloquante' && x.origin === 'regles');
  // Se dire « traitée » ne suffit pas : le contrôle est rejoué, et l'anomalie est toujours là.
  if (hard) {
    expect((await refusal(c.post(url(hard), { status: 'traitee', note: 'Corrigé par son auteur.' }))).message).toMatch(/relève encore/);
    expect(await c.post<any>(url(hard), { status: 'refusee', note: 'Position assumée par l’équipe.', ask: true })).toMatchObject({ asked: true });
    expect(
      (await b.db.one<any>(`select count(*)::int as n from notifications where title like 'Refus d’une anomalie bloquante demandé%'`))!.n,
    ).toBeGreaterThan(0);
  }
  for (const f of open) await (f.severity === 'bloquante' ? boss : c).post(url(f), { status: 'traitee', note: 'Corrigé par son auteur.' });
  const r = await refusal(c.post(`/affaires/${id}/audits/${auditId}/cloture`));
  expect(r.message).toMatch(/bloquante/);
  expect((await refusal(to(c, id, 'chiffrage'))).status).toBe(409);
});
