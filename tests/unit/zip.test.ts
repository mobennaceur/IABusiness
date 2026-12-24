/** Archives ZIP écrites et relues au fil de l'eau, comparées à une autre bibliothèque. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { crc32, entryBytes, join, linesOf, readEntry, zipEntries, ZipWriter, type Source } from '../../src/engine/zip.ts';

const text = (s: string) => new TextEncoder().encode(s),
  of = (b: Uint8Array): Source & { most: number } => ({
    size: b.length,
    most: 0,
    async read(at, n) {
      this.most = Math.max(this.most, n);
      return b.subarray(at, at + n);
    },
  });
const write = async (fill: (z: ZipWriter) => Promise<void>) => {
  const parts: Uint8Array[] = [],
    z = new ZipWriter(async (c) => {
      parts.push(c.slice());
    });
  await fill(z);
  await z.close();
  return join(parts);
};
async function* rows(n: number) {
  for (let i = 0; i < n; i++) yield text(`{"id":${i},"nom":"Étude n° ${i}"}\n`);
}
const sample = () =>
  write(async (z) => {
    await z.file('adjugo.json', text('{"version":3}'));
    await z.stream('donnees/affaires.jsonl', rows(20_000));
    await z.file(
      'fichiers/pièce à jour.bin',
      Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7) % 251),
    );
    await z.file('vide', new Uint8Array(0));
  });

it('calcule la somme de contrôle de référence, d’un trait ou par morceaux', () => {
  expect(crc32(text('123456789'))).toBe(0xcbf43926);
  expect(crc32(text('6789'), crc32(text('12345')))).toBe(0xcbf43926);
});
it('écrit une archive que d’autres outils ouvrent', async () => {
  const bytes = await sample(),
    zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  expect(Object.keys(zip.files)).toEqual(['adjugo.json', 'donnees/affaires.jsonl', 'fichiers/pièce à jour.bin', 'vide']);
  expect((await zip.file('donnees/affaires.jsonl')!.async('string')).split('\n')).toHaveLength(20_001);
  const dir = mkdtempSync(path(tmpdir(), 'zip-'));
  try {
    writeFileSync(path(dir, 'a.zip'), bytes);
    expect(
      execFileSync('python3', [
        '-I',
        '-c',
        'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),len(z.namelist()))',
        path(dir, 'a.zip'),
      ])
        .toString()
        .trim(),
    ).toBe('None 4');
  } finally {
    rmSync(dir, { recursive: true });
  }
});
it('relit sans charger l’archive entière', async () => {
  const src = of(await sample()),
    all = await zipEntries(src);
  let n = 0,
    last = '';
  for await (const l of linesOf(readEntry(src, all.get('donnees/affaires.jsonl')!))) {
    n++;
    last = l;
  }
  expect(n).toBe(20_000);
  expect(JSON.parse(last)).toEqual({ id: 19_999, nom: 'Étude n° 19999' });
  expect(src.most).toBeLessThanOrEqual(1 << 20);
  const bin = await entryBytes(src, all.get('fichiers/pièce à jour.bin')!, 1e6);
  expect(bin[299_999]).toBe((299_999 * 7) % 251);
  expect((await entryBytes(src, all.get('vide')!, 10)).length).toBe(0);
  await expect(entryBytes(src, all.get('fichiers/pièce à jour.bin')!, 1000)).rejects.toThrow('trop volumineux');
});
it('refuse une archive coupée ou altérée', async () => {
  const bytes = await sample();
  await expect(zipEntries(of(bytes.subarray(0, bytes.length - 40)))).rejects.toThrow('incomplète');
  await expect(zipEntries(of(text('ceci n’est pas une archive')))).rejects.toThrow('incomplète');
  const src = of(bytes.slice()),
    e = (await zipEntries(src)).get('fichiers/pièce à jour.bin')!,
    bad = bytes.slice();
  bad[e.at + 30 + 26 + 5000]! ^= 1;
  await expect(entryBytes(of(bad), e, 1e6)).rejects.toThrow('somme de contrôle');
});
it('passe aux grandes positions au-delà de 4 Go', async () => {
  // Un trou de cinq gigaoctets au milieu de l'archive, sans l'écrire : seuls les octets utiles sont gardés, à leur place.
  const kept: { at: number; b: Uint8Array }[] = [],
    HOLE = 5 * 2 ** 30;
  let at = 0;
  const z = new ZipWriter(async (c) => {
    kept.push({ at, b: c.slice() });
    at += c.length;
  });
  await z.file('debut', text('premier'));
  at += HOLE;
  (z as any).at += HOLE;
  await z.file('loin', text('après quatre gigaoctets'));
  await z.close();
  const src: Source = {
      size: at,
      async read(from, n) {
        const out = new Uint8Array(n);
        for (const k of kept) {
          const a = Math.max(from, k.at),
            e = Math.min(from + n, k.at + k.b.length);
          if (a < e) out.set(k.b.subarray(a - k.at, e - k.at), a - from);
        }
        return out;
      },
    },
    all = await zipEntries(src);
  expect([...all.keys()]).toEqual(['debut', 'loin']);
  expect(new TextDecoder().decode(await entryBytes(src, all.get('loin')!, 100))).toBe('après quatre gigaoctets');
});
