/** Scénario 4 : validation hiérarchique du prix, refus motivé, correction, nouvelle validation si le prix change. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { planSteps } from '../../src/api/modules/approvals.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { approve } from '../parcours.ts';

let b: Bench, c: Client, id: string, url: string, v: any;
const pending = async () =>
  b.db.q<any>(
    `select s.id, s.label, s.position, s.resolver, s.approver_ids from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1 and a.status = 'en_cours' and s.status = 'a_decider' order by s.position`,
    [id],
  );
const name = (uid: string) => b.people.find((p) => p.id === uid)!.lastName as string;
const latest = async () => (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0];
beforeAll(async () => {
  b = await bench();
  c = await b.as('Roussel');
  id = (await b.affair('010')).id;
  v = await latest();
  url = `/affaires/${id}/chiffrages`;
});
afterAll(() => b.close());

it('fait décider les étapes dans l’ordre, par les seules personnes désignées', async () => {
  const steps = await pending();
  expect(steps.length).toBeGreaterThan(0);
  expect(new Set(steps.map((s) => s.position)).size).toBe(1);
  const later = await b.db.one<any>(
    `select s.id, s.approver_ids from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1 and a.status = 'en_cours' and s.status = 'en_attente' order by s.position limit 1`,
    [id],
  );
  expect((await refusal((await b.as(name(later!.approverIds[0]))).post(`/validations/${later!.id}/decision`, { decision: 'approuve' }))).status).toBe(
    409,
  );
  const stranger = b.people.find((p) => p.lastName === 'Aumont' && !steps[0].approverIds.includes(p.id));
  if (stranger)
    expect((await refusal((await b.as('Aumont')).post(`/validations/${steps[0].id}/decision`, { decision: 'approuve' }))).status).toBe(404);
});
it('refuse une décision négative sans motif, puis renvoie le chiffrage à corriger', async () => {
  const [s] = await pending(),
    who = await b.as(name(s.approverIds[0]));
  expect((await refusal(who.post(`/validations/${s.id}/decision`, { decision: 'a_corriger' }))).status).toBe(400);
  await who.post(`/validations/${s.id}/decision`, {
    decision: 'a_corriger',
    comment: 'La charge de recette est sous-évaluée au regard des deux interfaces.',
  });
  expect(await pending()).toEqual([]);
  const again = await latest();
  expect(['a_corriger', 'brouillon', 'refuse']).toContain(again.status);
  expect((await c.get<any[]>('/notifications')).some((n) => /à corriger|correction/i.test(`${n.title} ${n.body}`))).toBe(true);
  expect((await refusal(who.post(`/validations/${s.id}/decision`, { decision: 'approuve' }))).status).toBe(409);
});
it('garde la version relue intacte et corrige dans une nouvelle', async () => {
  const old = await latest(),
    full = await c.get<any>(`${url}/${old.id}`);
  expect((await refusal(c.patch(`${url}/${v.id}/lignes/${full.lines[0].id}`, { baseDays: 1, lowDays: 1, highDays: 1 }))).status).toBe(409);
  if (old.status !== 'brouillon') await c.post(`${url}/${old.id}/copie`, { note: 'Charge de recette revue' });
  const draft = await latest(),
    d = await c.get<any>(`${url}/${draft.id}`),
    line = d.lines.find((l: any) => /recette|test/i.test(l.title)) ?? d.lines.find((l: any) => l.baseDays > 3);
  expect(draft.version).toBeGreaterThan(v.version);
  expect(draft.status).toBe('brouillon');
  await c.patch(`${url}/${draft.id}/lignes/${line.id}`, {
    lowDays: line.lowDays,
    baseDays: line.baseDays + 4,
    highDays: Math.max(line.highDays, line.baseDays + 8),
  });
  const cmp = await c.get<any>(`${url}/${draft.id}/comparaison?avec=${v.id}`);
  expect(cmp.rows?.length ?? cmp.lines?.length ?? cmp.changes?.length).toBeGreaterThan(0);
  await c.post(`${url}/${draft.id}/soumission`, { note: 'Recette revue avec le responsable qualité.' });
  const steps = await approve(b, id),
    full2 = await c.get<any>(`${url}/${draft.id}`);
  expect(full2.status).toBe('approuve');
  expect(steps.map((s) => s.label).join(' ; ')).toMatch(/responsables d’activité.*directeur de division.*commerciale/s);
});
it('impose un nouveau circuit si le prix approuvé bouge de plus de 5 %, et tolère une correction mineure expliquée', async () => {
  const ok = await latest();
  await c.post(`${url}/${ok.id}/copie`, {});
  const draft = await latest(),
    d = await c.get<any>(`${url}/${draft.id}`),
    line = d.lines.find((l: any) => l.baseDays > 5 && l.dailyRate),
    set = (extra: number) =>
      c.patch(`${url}/${draft.id}/lignes/${line.id}`, { lowDays: line.lowDays, baseDays: line.baseDays + extra, highDays: line.highDays + extra });
  await set(60);
  expect((await c.get<any>(`${url}/${draft.id}`)).change).toMatchObject({ minor: false });
  expect((await refusal(c.post(`${url}/${draft.id}/adoption`, { reason: 'Correction de la charge de reprise.' }))).status).toBe(409);
  await set(0.5);
  expect((await c.get<any>(`${url}/${draft.id}`)).change.minor).toBe(true);
  expect((await refusal(c.post(`${url}/${draft.id}/adoption`, { reason: 'court' }))).status).toBe(400);
  await c.post(`${url}/${draft.id}/adoption`, { reason: 'Arrondi de la charge de recette après relecture.' });
  expect((await latest()).status).toBe('approuve');
  expect((await c.get<any[]>(url)).filter((x) => x.status === 'approuve')).toHaveLength(1);
});
it('exige un motif et un auteur pour un TJM hors grille', async () => {
  await c.post(`${url}/${(await latest()).id}/copie`, {});
  const draft = await latest(),
    d = await c.get<any>(`${url}/${draft.id}`),
    l = d.lines.find((x: any) => x.dailyRate),
    one = `${url}/${draft.id}/lignes/${l.id}`;
  expect((await refusal(c.patch(one, { dailyRate: l.dailyRate + 37 }))).status).toBe(400);
  await c.patch(one, { dailyRate: l.dailyRate + 37, rateReason: 'Tarif négocié avec le client pour ce lot' });
  const after = (await c.get<any>(`${url}/${draft.id}`)).lines.find((x: any) => x.id === l.id);
  expect(after.rateSource).toMatch(/Camille Roussel.*Tarif négocié/);
});
it('fait relire par un directeur les charges d’une activité sans responsable, ou dont le responsable est le demandeur', async () => {
  const acts = await b.db.q<any>(
      `select a.id, a.name, a.lead_id, d.director_id from activities a join divisions d on d.id = a.division_id where a.lead_id is not null order by a.position`,
    ),
    [orphan, own] = [acts[0]!, acts.find((x) => x.directorId !== acts[0]!.directorId && x.leadId !== acts[0]!.leadId)!];
  await b.db.update('activities', orphan.id, { leadId: null });
  const policy = await b.db.one<any>(`select * from approval_policies where name = 'Chiffrage standard'`),
    steps = await planSteps(
      b.db,
      policy,
      { amount: 100_000, activityIds: [orphan.id, own.id], divisionId: null, serviceType: 'forfait', ownerId: null } as any,
      own.leadId,
    ).catch((e) => e),
    first = Array.isArray(steps) ? steps.filter((s) => s.resolver === 'responsable_activite') : steps;
  expect(first).toHaveLength(2);
  expect(first.find((s: any) => s.label.includes(orphan.name))).toMatchObject({ approverIds: [orphan.directorId] });
  expect(first.find((s: any) => s.label.includes(own.name))).toMatchObject({ approverIds: [own.directorId] });
  await b.db.update('activities', orphan.id, { leadId: orphan.leadId });
});
it('choisit le circuit d’après le montant, la marge et le risque', async () => {
  const admin = await b.as('Noël'),
    sim = (x: object) =>
      admin.post<any>('/admin/circuits/simulation', {
        objectType: 'chiffrage',
        amount: 300_000,
        marginRate: 0.35,
        serviceType: 'forfait',
        divisionId: null,
        riskLevel: 'faible',
        ...x,
      });
  const small = await sim({}),
    big = await sim({ amount: 1_500_000 }),
    thin = await sim({ marginRate: 0.2 }),
    risky = await sim({ riskLevel: 'eleve' });
  expect(big.steps.length).toBeGreaterThan(small.steps.length);
  expect([thin.id, risky.id]).toEqual([big.id, big.id]);
  expect(big.steps.map((s: any) => s.resolver)).toContain('autorite_financiere');
});
