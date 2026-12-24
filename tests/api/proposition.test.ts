/** Prix de la proposition : il vient toujours du chiffrage approuvé, y compris quand celui-ci change après la composition. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, c: Client, id: string, url: string, deck: any, price: any;
const read = async () => {
  deck = await c.get<any>(url);
  price = deck.slides.find((s: any) => s.kind === 'prix');
  return deck;
};
beforeAll(async () => {
  b = await bench();
  c = await b.as('Ferrand');
  id = (await b.affair('009')).id;
  const { decks } = await c.get<any>(`/affaires/${id}/propositions`);
  url = `/affaires/${id}/propositions/${decks[0].id}`;
  await read();
  expect(deck.status, 'proposition de démonstration modifiable').toBe('brouillon');
});
afterAll(() => b.close());

it('n’accepte de prix ni sur une diapositive ajoutée, ni sur une diapositive transformée', async () => {
  const content = { kind: 'prix', lines: [{ label: 'Forfait', amount: 100_000 }], total: 100_000, totalLabel: 'Total HT', notes: [] },
    other = deck.slides.find((s: any) => s.kind === 'points');
  expect((await refusal(c.post(`${url}/diapositives`, { after: 3, section: 'chiffrage', title: 'Prix remisé', content }))).status).toBe(403);
  expect((await refusal(c.patch(`${url}/diapositives/${other.id}`, { content }))).status).toBe(403);
});
it('signale un prix dépassé, bloque la soumission, puis le reprend sans perdre ce qu’une personne a écrit', async () => {
  const one = `${url}/diapositives/${price.id}`,
    added = (
      await c.post<any>(`${url}/diapositives`, {
        after: price.position,
        section: 'chiffrage',
        title: 'Modalités de facturation',
        content: { kind: 'points', items: [{ text: 'Facturation trimestrielle à terme échu' }] },
      })
    ).id;
  await c.patch(one, { title: 'Prix du service' });
  const list = await c.get<any[]>(`/affaires/${id}/chiffrages`),
    ok = list.find((v) => v.status === 'approuve'),
    old = price.content.total;
  await c.post(`/affaires/${id}/chiffrages/${ok.id}/copie`, {});
  const draft = (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0],
    full = await c.get<any>(`/affaires/${id}/chiffrages/${draft.id}`),
    line =
      full.lines.find((l: any) => l.nature !== 'recurrent' && l.baseDays > 3 && l.dailyRate) ??
      full.lines.find((l: any) => l.baseDays > 1 && l.dailyRate);
  await c.patch(`/affaires/${id}/chiffrages/${draft.id}/lignes/${line.id}`, {
    lowDays: line.lowDays,
    baseDays: line.baseDays + 1,
    highDays: line.highDays + 1,
  });
  await c.post(`/affaires/${id}/chiffrages/${draft.id}/adoption`, { reason: 'Un jour de plus sur la prise de connaissance.' });
  const approved = await c.get<any>(`/affaires/${id}/chiffrages/${draft.id}`);
  expect(approved.status).toBe('approuve');
  expect(approved.totals.sell).not.toBe(old);

  expect((await c.get<any>(`/affaires/${id}/propositions`)).ready.estimateId).toBe(draft.id);
  await read();
  expect(deck.issues.some((x: any) => x.level === 'bloquant' && /dernier chiffrage approuvé/.test(x.message))).toBe(true);
  expect((await refusal(c.post(`${url}/soumission`))).status).toBe(409);

  const others = deck.slides.filter((s: any) => s.section !== 'chiffrage').map((s: any) => [s.id, s.revision]);
  await c.post(`${url}/prix`);
  await read();
  expect(price.content.total).toBeCloseTo(approved.totals.sell, 0);
  expect(price.content.lines.reduce((n: number, l: any) => n + l.amount, 0)).toBeCloseTo(price.content.total, 0);
  expect(price.title).toBe('Prix du service');
  expect(price.id).toBe(one.split('/').at(-1));
  expect(price.history.at(-1).content.total).toBe(old);
  expect(deck.slides.some((s: any) => s.id === added)).toBe(true);
  expect(deck.slides.filter((s: any) => s.section !== 'chiffrage').map((s: any) => [s.id, s.revision])).toEqual(others);
  expect(deck.issues.filter((x: any) => x.level === 'bloquant')).toEqual([]);
  expect(new Set(deck.slides.map((s: any) => s.position)).size).toBe(deck.slides.length);
});
it('revient à une révision de la diapositive de prix sans remettre l’ancien montant', async () => {
  const total = price.content.total;
  await c.post(`${url}/diapositives/${price.id}/restauration`, { revision: price.history[0].revision });
  await read();
  expect(price.title).toBe(price.history[0].title);
  expect(price.content.total).toBe(total);
  expect(deck.issues.filter((x: any) => x.level === 'bloquant')).toEqual([]);
});
