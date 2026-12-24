/** Chargement de la démonstration : interrompu, il reprend de zéro ; terminé, il n'est jamais rejoué. */
import { afterAll, expect, it } from 'vitest';
import { openPglite } from '../../src/api/kernel/drivers.ts';
import { AiGateway } from '../../src/api/modules/ai/gateway.ts';
import { boot } from '../../src/hosts/install.ts';
import { asset, migrations } from '../socle.ts';

const driver = await openPglite();
const start = async (report?: (p: number) => void) =>
  boot({ mode: 'navigateur', showcase: true, driver, migrations: await migrations(), ai: new AiGateway(null, true), asset, report });
afterAll(() => driver.close());

it('reconstruit une démonstration complète après un chargement coupé en route', async () => {
  await expect(
    start((p) => {
      if (p >= 40) throw new Error('onglet fermé');
    }),
  ).rejects.toThrow('onglet fermé');
  const partial = (await driver.query(`select count(*)::int as n from affairs where reference like '%-2026-%'`)).rows[0]!.n as number;
  const b = await start();
  b.runner.stop();
  const n = (await b.core.root.one<any>(`select count(*)::int as n from affairs`))!.n,
    users = (await b.core.root.one<any>(`select count(*)::int as n, count(distinct email)::int as distincts from users`))!;
  expect(b.fresh).toBe(true);
  expect(n).toBeGreaterThan(partial);
  expect(n).toBeGreaterThan(10);
  expect(users.n).toBe(users.distincts);
  expect(await b.core.root.one(`select 1 from settings where key = 'chargement_demonstration'`)).toBeUndefined();
  const again = await start();
  again.runner.stop();
  expect(again.fresh).toBe(false);
  expect((await again.core.root.one<any>(`select count(*)::int as n from affairs`))!.n).toBe(n);
}, 120_000);
