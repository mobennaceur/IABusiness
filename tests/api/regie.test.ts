/** Scénario 2 : régie avec plusieurs profils, disponibilité vérifiée, shortlist, validation, prix par profil. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { approve, audit, biz, RULES, to } from '../parcours.ts';

let b: Bench, c: Client, id: string, missions: any[];
const rows = (m: any) => c.get<any[]>(`/affaires/${id}/missions/${m.id}/candidatures`);
beforeAll(async () => {
  b = await bench();
  c = await b.as('Kessler');
  id = (await b.affair('013')).id;
  missions = await c.get(`/affaires/${id}/missions`);
});
afterAll(() => b.close());

it('lit deux missions distinctes dans la demande, avec leur plafond de TJM', () => {
  expect(missions).toHaveLength(2);
  expect(missions.map((m) => m.rateCeiling).sort()).toEqual([650, 900]);
  expect(missions.reduce((n, m) => n + m.headcount, 0)).toBe(3);
});
it('explique chaque score et tient compte du TJM', async () => {
  for (const m of missions) {
    const list = await rows(m),
      weights = await c.get<any>('/staffing/ponderation');
    expect(list.length).toBeGreaterThan(8);
    expect(weights.tjm).toBeGreaterThan(0);
    for (const x of list) {
      expect(x.breakdown.criteria.map((k: any) => k.criterion ?? k.key ?? k.id)).toContain('tjm');
      const total = x.breakdown.criteria.reduce((n: number, k: any) => n + k.weight, 0);
      expect(total).toBeGreaterThan(0);
      const required = m.skills.filter((k: any) => k.required).map((k: any) => k.name);
      if (x.breakdown.missing.some((k: string) => required.includes(k)))
        expect(x.score, `${x.lastName} : compétence obligatoire absente`).toBeLessThanOrEqual(60);
      if (x.breakdown.rateGap > 0)
        expect(`${x.gaps.map((g: any) => g.text ?? g).join(' ')} ${x.breakdown.warnings.join(' ')}`).toMatch(/TJM|plafond/i);
    }
  }
});
it('ne présente jamais une disponibilité supposée comme confirmée et bloque sa soumission', async () => {
  const [m] = missions,
    list = await rows(m),
    unsure = list.find((x) => x.availability !== 'confirmee' && x.status === 'evalue');
  expect(unsure.breakdown.warnings.join(' ')).toMatch(/disponibilit/i);
  await c.patch(`/affaires/${id}/candidatures/${unsure.id}`, { status: 'shortlist' });
  const r = await refusal(c.post(`/affaires/${id}/staffing/soumission`));
  expect(r.status).toBe(409);
  expect(r.message).toContain(`${unsure.firstName} ${unsure.lastName}`);
  expect(
    (
      await refusal(
        c.post(`/consultants/${unsure.consultantId}/disponibilite`, {
          availability: 'confirmee',
          availableFrom: biz(20),
          note: 'Confirmée au téléphone',
        }),
      )
    ).status,
    'un commercial ne confirme pas une disponibilité',
  ).toBe(403);
  expect((await refusal(c.patch(`/affaires/${id}/candidatures/${unsure.id}`, { status: 'refuse', note: null }))).status).toBe(400);
  await c.patch(`/affaires/${id}/candidatures/${unsure.id}`, { status: 'evalue' });
});
it('exige une confirmation nominative par une personne habilitée', async () => {
  const lead = await b.as('Lacaze');
  for (const m of missions) {
    const list = await rows(m),
      kept = list.filter((x) => ['shortlist', 'valide'].includes(x.status)).length;
    for (const x of list.filter((y) => y.status === 'evalue' && !y.breakdown.missing?.length).slice(0, m.headcount - kept))
      await c.patch(`/affaires/${id}/candidatures/${x.id}`, { status: 'shortlist' });
    for (const x of (await rows(m)).filter((y) => y.status === 'shortlist' && y.availability !== 'confirmee')) {
      expect(
        (await refusal(lead.post(`/consultants/${x.consultantId}/disponibilite`, { availability: 'confirmee', availableFrom: biz(20), note: '' })))
          .status,
      ).toBe(400);
      await lead.post(`/consultants/${x.consultantId}/disponibilite`, {
        availability: 'confirmee',
        availableFrom: biz(20),
        note: 'Confirmée auprès de l’intéressé et de son responsable',
      });
    }
    expect((await rows(m)).filter((x) => x.status === 'shortlist').length).toBeGreaterThanOrEqual(m.headcount);
  }
  const k = await b.db.one<any>(
    `select availability, availability_by, availability_note from consultants where availability_note like 'Confirmée auprès%' limit 1`,
  );
  if (k) expect(k.availabilityBy).toBeTruthy();
});
it('fait valider les profils, puis fige leur sélection pendant le circuit', async () => {
  await c.post(`/affaires/${id}/staffing/soumission`);
  const one = (await rows(missions[0])).find((x) => x.status === 'en_validation');
  expect((await refusal(c.patch(`/affaires/${id}/candidatures/${one.id}`, { status: 'refuse', note: 'Changement d’avis' }))).status).toBe(409);
  const steps = await approve(b, id);
  expect(steps.length).toBeGreaterThan(0);
  expect(steps.map((s) => s.by)).not.toContain('Kessler');
  expect((await rows(missions[0])).filter((x) => x.status === 'valide').length).toBeGreaterThanOrEqual(missions[0].headcount);
});
it('chiffre chaque profil retenu au TJM négocié ou connu, sans en fixer un lui-même', async () => {
  expect((await c.get<any>(`/affaires/${id}`)).gates.filter((x: any) => !x.ok)).toEqual([]);
  await to(c, id, 'audit');
  await audit(b, c, id, 'Delattre');
  await to(c, id, 'chiffrage');
  await c.post(`/affaires/${id}/chiffrages`, RULES);
  await b.idle();
  const v = (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0],
    full = await c.get<any>(`/affaires/${id}/chiffrages/${v.id}`),
    valid = (await Promise.all(missions.map(rows))).flat().filter((x) => x.status === 'valide'),
    rates = valid.map((x) => x.proposedRate ?? x.dailyRate);
  const people = full.lines.filter(
    (l: any) => l.dailyRate !== null && valid.some((x) => l.title.includes(x.lastName) || l.description.includes(x.lastName)),
  );
  expect(people.length).toBe(valid.length);
  for (const l of people) expect(rates).toContain(l.dailyRate);
});
