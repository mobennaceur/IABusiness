/** Tables d'une entreprise, lues dans la base : sauvegarde, restauration et suppression suivent le schéma sans liste à tenir à la main. */
import type { Db } from './db.ts';

export interface TenantTable {
  name: string;
  /** Se désigne elle-même sans pouvoir l'omettre : à remplir en une seule instruction. */ self: boolean;
  /** Colonnes qui ferment une boucle, entre tables ou dans la table même : remplies une fois tout le monde en place. */ late: string[];
}
/** Ordre dans lequel remplir les tables : chacune vient après celles qu'elle désigne. L'ordre inverse sert à les vider. */
export async function tenantTables(root: Db, skip: string[] = []): Promise<TenantTable[]> {
  const names = (
    await root.q<{ name: string }>(
      `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_policy p on p.polrelid = c.oid and p.polname = 'cloison' where n.nspname = 'public' order by c.relname`,
    )
  )
    .map((t) => t.name)
    .filter((t) => !skip.includes(t));
  const links = await root.q<{ child: string; col: string; parent: string; optional: boolean }>(
    `select c.relname as child, a.attname as col, p.relname as parent, not a.attnotnull as optional from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid join lateral unnest(k.conkey) x(n) on true join pg_attribute a on a.attrelid = c.oid and a.attnum = x.n where k.contype = 'f' and array_length(k.conkey, 1) = 2 and a.attname <> 'tenant_id'`,
  );
  const out: TenantTable[] = [],
    left = new Set(names);
  while (left.size) {
    const open = (t: string) => links.filter((l) => l.child === t && l.parent !== t && left.has(l.parent)),
      own = (t: string) => links.filter((l) => l.child === t && l.parent === t),
      put = (t: string, late: string[]) => {
        out.push({
          name: t,
          self: own(t).some((l) => !l.optional),
          late: [
            ...new Set([
              ...late,
              ...own(t)
                .filter((l) => l.optional)
                .map((l) => l.col),
            ]),
          ],
        });
        left.delete(t);
      };
    const ready = [...left].filter((t) => !open(t).length);
    if (ready.length) {
      for (const t of ready) put(t, []);
      continue;
    }
    const cut = [...left].filter((t) => open(t).every((l) => l.optional)).sort((a, b) => open(a).length - open(b).length)[0];
    if (!cut) throw new Error(`Boucle obligatoire entre tables : ${[...left].join(', ')}`);
    put(
      cut,
      open(cut).map((l) => l.col),
    );
  }
  return out;
}

/** Vide une entreprise de son contenu. Ses factures, que la loi demande de garder, restent chez l'exploitant. */
export async function emptyTenant(root: Db, tenant: string): Promise<number> {
  return root.tx(async (t) => {
    await t.q(`select set_config('app.reprise', 'oui', true)`);
    let n = 0;
    const tables = await tenantTables(t);
    for (const x of tables) for (const c of x.late) await t.q(`update ${x.name} set ${c} = null where tenant_id = $1 and ${c} is not null`, [tenant]);
    for (const x of tables.reverse())
      n += (await t.one<{ n: number }>(`with gone as (delete from ${x.name} where tenant_id = $1 returning 1) select count(*)::int as n from gone`, [
        tenant,
      ]))!.n;
    return n;
  });
}
/** Efface une entreprise de démonstration, factures fictives comprises. */
export async function dropShowcase(root: Db, tenant: string): Promise<void> {
  await emptyTenant(root, tenant);
  await root.tx(async (t) => {
    await t.q(`select set_config('app.reprise', 'oui', true)`);
    for (const x of ['invoice_files', 'payments', 'invoice_lines', 'invoices'])
      await t.q(`delete from ${x} where tenant_id = $1 and exists (select 1 from tenants where id = $1 and kind = 'demonstration')`, [tenant]);
    await t.q(`delete from tenants where id = $1 and kind = 'demonstration'`, [tenant]);
  });
}
