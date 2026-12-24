/**
 * Documentation tirée du code : routes, description OpenAPI, matrice des permissions, dictionnaire des tables.
 * `npm run docs:api` la réécrit ; `npm run docs:api -- --verifier` échoue si elle n'est plus à jour.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { ROUTES } from '../src/api/app.ts';
import { accessText, openapi } from '../src/api/openapi.ts';
import { DEFAULT_ROLES, PERMISSIONS, PERMISSION_GROUPS } from '../src/shared/permissions.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  check = process.argv.includes('--verifier'),
  stale: string[] = [];
const { version } = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')) as { version: string };
async function put(path: string, text: string): Promise<void> {
  const full = join(ROOT, 'docs', path),
    old = await readFile(full, 'utf8').catch(() => '');
  if (old === text) return;
  if (check) {
    stale.push(path);
    return;
  }
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, text);
  console.log(`docs/${path}`);
}
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const NOTE = '> Page produite par `npm run docs:api` à partir du code. Ne pas la modifier à la main.\n';

/* ---------- API ---------- */
await put('api/openapi.json', `${JSON.stringify(openapi(ROUTES, version), null, 1)}\n`);
const tags = [...new Set(ROUTES.map((r) => r.tag))];
await put(
  'api/routes.md',
  `# Routes de l'API\n\n${NOTE}\n${ROUTES.length} routes, préfixe \`/api\`. Le détail des paramètres et des corps se trouve dans [openapi.json](openapi.json), servi aussi par l'application sur \`GET /api/openapi.json\`.\n\n${tags
    .map(
      (t) =>
        `## ${t}\n\n| Méthode | Chemin | Rôle | Accès |\n|---|---|---|---|\n${ROUTES.filter((r) => r.tag === t)
          .map((r) => `| ${r.method} | \`${r.path}\` | ${cell(r.summary)} | ${cell(accessText(r.access))} |`)
          .join('\n')}\n`,
    )
    .join('\n')}`,
);

/* ---------- Permissions ---------- */
const roles = Object.values(DEFAULT_ROLES);
await put(
  'annexes/matrice-des-permissions.md',
  `# Matrice des permissions\n\n${NOTE}\nRôles livrés. Un administrateur peut les modifier ou en créer d'autres ; une permission ne vaut dans une affaire que si la personne y est liée (voir [permissions.md](../permissions.md)).\n\n${PERMISSION_GROUPS.map(
    (g) =>
      `## ${g.label}\n\n| Permission | ${roles.map((r) => r.name).join(' | ')} |\n|---|${roles.map(() => ':-:').join('|')}|\n${Object.entries(
        PERMISSIONS,
      )
        .filter(([k]) => k.startsWith(g.prefix))
        .map(([k, label]) => `| ${cell(label)} (\`${k}\`) | ${roles.map((r) => ((r.permissions as string[]).includes(k) ? '●' : '')).join(' | ')} |`)
        .join('\n')}\n`,
  ).join('\n')}`,
);

/* ---------- Tables ---------- */
const db = new PGlite(),
  dir = join(ROOT, 'src/db/migrations');
for (const f of (await readdir(dir)).filter((x) => x.endsWith('.sql')).sort()) await db.exec(await readFile(join(dir, f), 'utf8'));
const { rows: columns } = await db.query<{ t: string; c: string; type: string; nullable: boolean; def: string | null }>(
  `select c.relname as t, a.attname as c, format_type(a.atttypid, a.atttypmod) as type, not a.attnotnull as nullable, pg_get_expr(d.adbin, d.adrelid) as def from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped order by c.oid, a.attnum`,
);
const { rows: keys } = await db.query<{ t: string; type: string; def: string }>(
  `select c.relname as t, k.contype as type, pg_get_constraintdef(k.oid) as def from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and k.contype in ('p', 'f', 'u', 'c') order by c.oid, k.contype, k.conname`,
);
await db.close();
const tables = [...new Set(columns.map((c) => c.t))];
const linkOf = (t: string, c: string) => {
  const f = keys.find((k) => k.t === t && k.type === 'f' && k.def.startsWith(`FOREIGN KEY (${c}) `)),
    m = f?.def.match(/REFERENCES (\w+)\(\w+\)(?: ON DELETE (CASCADE|SET NULL))?/);
  return m ? `→ ${m[1]}${m[2] === 'CASCADE' ? ', supprimé avec elle' : m[2] ? ', vidé à sa suppression' : ''}` : '';
};
const valuesOf = (t: string, c: string) => {
  const k = keys.find((x) => x.t === t && x.type === 'c' && new RegExp(`\\(${c} = ANY`).test(x.def));
  return k ? [...k.def.matchAll(/'([^']+)'/g)].map((m) => `\`${m[1]}\``).join(', ') : '';
};
await put(
  'annexes/tables.md',
  `# Dictionnaire des tables\n\n${NOTE}\n${tables.length} tables. Les schémas de relations et les règles de gestion sont dans [modele-de-donnees.md](../modele-de-donnees.md).\n\n${tables
    .map((t) => {
      const pk =
          keys
            .find((k) => k.t === t && k.type === 'p')
            ?.def.match(/\((.+)\)/)?.[1]
            ?.split(', ') ?? [],
        uniques = keys.filter((k) => k.t === t && k.type === 'u').map((k) => k.def.replace('UNIQUE ', ''));
      return `## ${t}\n\n| Colonne | Type | Obligatoire | Précisions |\n|---|---|:-:|---|\n${columns
        .filter((c) => c.t === t)
        .map(
          (c) =>
            `| \`${c.c}\` | ${c.type.replace('timestamp with time zone', 'timestamptz').replace('double precision', 'double')} | ${c.nullable ? '' : 'oui'} | ${[pk.includes(c.c) ? 'clé primaire' : '', linkOf(t, c.c), valuesOf(t, c.c)].filter(Boolean).join(' ; ')} |`,
        )
        .join('\n')}\n${uniques.length ? `\nUnicité : ${uniques.join(' ; ')}.\n` : ''}`;
    })
    .join('\n')}`,
);

if (stale.length) {
  console.error(`Documentation à régénérer (npm run docs:api) : ${stale.join(', ')}`);
  process.exit(1);
}
if (check) console.log('Documentation à jour.');
