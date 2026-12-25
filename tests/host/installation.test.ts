/** Chargement de la démonstration : interrompu, il reprend de zéro ; terminé, il n'est jamais rejoué. */
import { afterAll, expect, it } from 'vitest';
import { openPglite } from '../../src/api/kernel/drivers.ts';
import { AiGateway } from '../../src/api/modules/ai/gateway.ts';
import { boot, disposable, VERSION } from '../../src/hosts/install.ts';
import { addDays, today } from '../../src/shared/dates.ts';
import { aged } from '../../src/shared/showcase.ts';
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
  const partial = (await driver.query(`select count(*)::int as n from affairs`)).rows[0]!.n as number;
  const b = await start();
  b.runner.stop();
  const n = (await b.core.root.one<any>(`select count(*)::int as n from affairs`))!.n,
    users = (await b.core.root.one<any>(`select count(*)::int as n, count(distinct email)::int as distincts from users`))!;
  expect(b.fresh).toBe(true);
  expect(n).toBeGreaterThan(partial);
  expect(n).toBeGreaterThan(10);
  expect(users.n).toBe(users.distincts);
  expect(await b.core.root.one(`select 1 from settings where key = 'chargement_demonstration'`)).toBeUndefined();
  // Rien de ce que raconte la démonstration n'est daté de demain, et le chargement ne passe pas pour un usage.
  const late = (await b.core.root.one<any>(
    `select (select count(*)::int from users where last_login_at > now()) as connexions, (select count(*)::int from platform_log where at > now()) as journal, (select count(*)::int from notifications where created_at > now()) as avis, (select count(*)::int from usage_counters u join tenants t on t.id = u.tenant_id where t.kind = 'demonstration' and metric = 'connexions') as comptees`,
  ))!;
  expect(late).toEqual({ connexions: 0, journal: 0, avis: 0, comptees: 0 });
  const log = await b.core.root.q<any>(`select seq::int, at, prev_hash, hash from platform_log order by seq`);
  expect(log.length).toBeGreaterThan(20);
  expect(Date.now() - Date.parse(log[0].at)).toBeGreaterThan(100 * 86_400_000);
  expect(log.every((x, i) => x.seq === i + 1 && x.prevHash === (log[i - 1]?.hash ?? null))).toBe(true);
  const again = await start();
  again.runner.stop();
  expect(again.fresh).toBe(false);
  expect((await again.core.root.one<any>(`select count(*)::int as n from affairs`))!.n).toBe(n);
  // Une démonstration qui a vieilli se reconstruit d'elle-même tant que personne n'y a rien enregistré ; ensuite, l'écran le propose.
  const shown = async () => ((await (await again.api.request('http://adjugo.local/api/etat')).json()) as any).demo,
    built = (on: string) =>
      again.core.root.q(`update platform_settings set value = value || jsonb_build_object('on', $1::text) where key = 'demonstration'`, [on]);
  expect(await shown()).toEqual({ on: today(), version: VERSION, aged: false });
  expect(await disposable(driver)).toBe(false);
  expect(await disposable(driver, 'suivante')).toBe(true);
  await built(addDays(today(), -5));
  expect((await shown()).aged).toBe(true);
  expect(await disposable(driver)).toBe(true);
  await again.touch();
  expect((await shown()).aged).toBe(true);
  expect(await disposable(driver)).toBe(false);
  expect(await disposable(driver, 'suivante')).toBe(false);
}, 120_000);
it('ne prend jamais pour jetable une base vide ou construite avant que son âge soit noté', async () => {
  const blank = await openPglite();
  expect(await disposable(blank)).toBe(false);
  await blank.close();
  expect([
    aged(null, VERSION),
    aged({ version: VERSION, on: today(), touched: true }, VERSION),
    aged({ version: VERSION, on: addDays(today(), -4), touched: false }, VERSION),
    aged({ version: 'autre', on: today(), touched: false }, VERSION),
  ]).toEqual([true, false, false, true]);
});
