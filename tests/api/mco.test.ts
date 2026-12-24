/** Scénario 3 : maintien en condition opérationnelle, chiffré depuis le catalogue de services. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { normalize } from '../../src/engine/text.ts';
import { readWorkbook, writeWorkbook } from '../../src/engine/xlsx.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { RULES } from '../parcours.ts';

let b: Bench, c: Client, id: string, v: any;
beforeAll(async () => {
  b = await bench();
  c = await b.as('Ferrand');
  id = (await b.affair('009')).id;
  await c.post(`/affaires/${id}/chiffrages`, RULES);
  await b.idle();
  v = await c.get(`/affaires/${id}/chiffrages/${(await c.get<any[]>(`/affaires/${id}/chiffrages`))[0].id}`);
});
afterAll(() => b.close());

it('laisse vide un volume que le dossier ne donne pas', () => {
  const unknown = v.params.find((p: any) => p.key === 'demandes_mois');
  expect(unknown).toMatchObject({ value: null, status: 'absent', source: null });
  for (const p of v.params.filter((x: any) => x.status === 'dossier' && x.source)) expect(p.findingId, p.label).toBeTruthy();
});
it('ne chiffre que des services du catalogue, avec leur volume', async () => {
  const catalog = (await b.db.q<any>(`select name from service_catalog where active`)).map((s) => normalize(s.name)),
    monthly = v.lines.filter((l: any) => l.nature === 'recurrent');
  expect(monthly.length).toBeGreaterThan(5);
  for (const l of monthly)
    expect(
      catalog.some((n) => normalize(l.title).includes(n) || n.includes(normalize(l.title))),
      l.title,
    ).toBe(true);
  for (const l of monthly.filter((x: any) => x.missing)) expect(l.baseDays, `${l.title} : pas de charge sans volume`).toBe(0);
});
it('sépare prise en charge, redevance et engagement sur la durée du contrat', () => {
  expect(v.horizonMonths).toBe(36);
  expect(v.totals.transition).toBeGreaterThan(0);
  expect(v.totals.monthly).toBeGreaterThan(0);
  expect(v.totals.recurring).toBeCloseTo(v.totals.monthly * 36, -2);
});
it('recalcule les lignes dès qu’un volume est renseigné comme hypothèse, et garde sa provenance', async () => {
  const before = v.totals.monthly;
  await c.put(`/affaires/${id}/chiffrages/${v.id}/inducteurs`, {
    params: [{ key: 'demandes_mois', value: 260, status: 'hypothese', note: 'Ratio de trois contrats comparables' }],
  });
  const w = await c.get<any>(`/affaires/${id}/chiffrages/${v.id}`),
    p = w.params.find((x: any) => x.key === 'demandes_mois');
  expect(p).toMatchObject({ value: 260, status: 'hypothese', note: 'Ratio de trois contrats comparables' });
  expect(w.totals.monthly).toBeGreaterThan(before);
});
it('exporte vers Excel, puis crée une version à partir du classeur corrigé sans toucher à l’ancienne', async () => {
  const url = `/affaires/${id}/chiffrages/${v.id}`,
    { bytes, name } = await c.bytes(`${url}/export`),
    send = (x: Uint8Array) => {
      const f = new FormData();
      f.append('fichier', new File([x as BlobPart], name));
      return c.upload<any>(`${url}/import`, f);
    };
  expect(name).toMatch(/\.xlsx$/);
  expect((await refusal(send(bytes))).message).toContain('identique');
  const sheets = await readWorkbook(bytes),
    detail = sheets.find((s) => s.rows.some((r) => r.some((x) => /^Charge probable/.test(String(x ?? '')))))!,
    head = detail.rows.findIndex((r) => r.some((x) => /^Charge probable/.test(String(x ?? '')))),
    col = detail.rows[head]!.findIndex((x) => /^Charge probable/.test(String(x ?? ''))),
    row = detail.rows.findIndex((r, i) => i > head && typeof r[col] === 'number' && r[col] > 1),
    before = await c.get<any>(url);
  detail.rows[row]![col] = (detail.rows[row]![col] as number) + 3;
  const r = await send(
    await writeWorkbook(
      sheets.map((s) => ({ name: s.name, widths: [], rows: s.rows })),
      { title: name, author: 'Test' },
    ),
  );
  expect(r.changed).toBe(1);
  const next = await c.get<any>(`/affaires/${id}/chiffrages/${r.id}`);
  expect(next.version).toBe(before.version + 1);
  expect(next.totals.sell).toBeGreaterThan(before.totals.sell);
  expect((await c.get<any>(url)).totals).toEqual(before.totals);
});
