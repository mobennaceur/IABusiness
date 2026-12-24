/** Prépare une fois la base de démonstration, puis chaque fichier de test repart d'une copie neuve. */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { AiGateway } from '../src/api/modules/ai/gateway.ts';
import { openPglite, openPostgres } from '../src/api/kernel/drivers.ts';
import { boot } from '../src/hosts/install.ts';

export const CACHE = 'node_modules/.cache/adjugo',
  IMAGE = `${CACHE}/demo.tar`,
  TEMPLATE = 'adjugo_modele_de_test';
export const asset = async (n: string) => new Uint8Array(await readFile(`public/${n}`));
export const migrations = async () =>
  Object.fromEntries(
    await Promise.all(
      (await readdir('src/db/migrations'))
        .filter((f) => f.endsWith('.sql'))
        .map(async (f) => [f.replace(/\.sql$/, ''), await readFile(`src/db/migrations/${f}`, 'utf8')] as const),
    ),
  );
/** Adresse d'un serveur PostgreSQL de test. Absente, les tests tournent sur PostgreSQL embarqué (PGlite). */
export const PG = process.env.ADJUGO_TEST_PG;

export default async function setup() {
  await mkdir(CACHE, { recursive: true });
  if (PG) {
    const root = await openPostgres(PG);
    await root.exec(`drop database if exists ${TEMPLATE} with (force)`);
    await root.exec(`create database ${TEMPLATE}`);
    await root.close();
  }
  const driver = PG ? await openPostgres(PG.replace(/\/[^/]*$/, `/${TEMPLATE}`)) : await openPglite();
  const { core, runner } = await boot({
    mode: 'serveur',
    showcase: true,
    driver,
    migrations: await migrations(),
    ai: new AiGateway(null, false),
    asset,
  });
  await runner.idle();
  runner.stop();
  if (!PG) await writeFile(IMAGE, new Uint8Array(await (await (driver as any).raw.dumpDataDir('none')).arrayBuffer()));
  await core.root.close();
}
