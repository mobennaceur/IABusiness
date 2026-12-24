/** Refus de saisie : en français, avec le nom du champ tel qu'on le lit à l'écran. */
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FIELDS, fieldPath } from '@shared/fields.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());

it('dit ce qui manque ou ce qui dépasse, avec le nom du champ', async () => {
  const r = await b.as('Roussel'),
    admin = await b.as('Noël'),
    lead = await b.as('Lacaze'),
    id = (await b.affair('012')).id,
    said = async (p: Promise<unknown>) => {
      const e = await refusal(p);
      expect(e.status).toBe(400);
      return e.message.replace(/\u00a0/g, ' ');
    };
  expect(
    await said(r.post(`/affaires/${id}/taches`, { title: 'Contrôle', rationale: 'Vérifier les refus de saisie.', effortDays: -3, progress: 300 })),
  ).toBe('Charge : 0 au moins ; avancement : 100 au plus.');
  expect(await said(r.post(`/affaires/${id}/etape`, { to: 'nulle part' }))).toBe('L’étape suivante est « Audit ».');
  expect(
    await said(
      lead.post('/consultants', {
        firstName: 'Ada',
        lastName: 'Test',
        jobTitle: 'Ingénieure',
        seniority: 'senior',
        years: 8,
        languages: [{ name: 'x'.repeat(60), level: 'courant' }],
      }),
    ),
  ).toMatch(/langues, n° 1, nom : 40 caractères au plus/i);
  expect(await said(admin.post('/admin/referentiels/divisions', { code: 'A' }))).toBe('Code : 2 caractères au moins ; nom : à renseigner.');
  expect(await said(admin.put('/admin/reglages/seuils', { revalidationPct: 80 }))).toMatch(
    /^Écart qui relance une validation : 50 au plus ; .* ; et 3 autres\.$/,
  );
  for (const body of [{}, { name: 'A' }, { name: 12, clientId: false }, 'texte', [1]])
    expect(await said(r.post('/affaires', body as any))).not.toMatch(/expected|invalid|too |required|string|number|undefined/i);
});
it('connaît le nom de chaque champ que l’interface peut envoyer', async () => {
  const doc = JSON.parse(await readFile(new URL('../../docs/api/openapi.json', import.meta.url), 'utf8')),
    names = new Set<string>();
  const walk = (s: any): void => {
    if (!s || typeof s !== 'object') return;
    for (const k of ['anyOf', 'oneOf', 'allOf']) for (const x of s[k] ?? []) walk(x);
    for (const [k, v] of Object.entries(s.properties ?? {})) {
      names.add(k);
      walk(v);
    }
    walk(s.items);
    walk(s.additionalProperties);
  };
  for (const methods of Object.values<any>(doc.paths))
    for (const o of Object.values<any>(methods)) walk(o.requestBody?.content?.['application/json']?.schema);
  expect(names.size).toBeGreaterThan(150);
  expect([...names].filter((n) => !FIELDS[n])).toEqual([]);
  expect(fieldPath(['languages', 0, 'name'])).toBe('langues, n° 1, nom');
});
