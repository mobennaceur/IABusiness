/** Recherche par le sens : lecture du lexique, signatures, et qualité mesurée sur des questions écrites avec d'autres mots. */
import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { cosine, isBlank, localEmbedder, readLexicon, signature, type Embedder, type Vector } from '../../src/engine/semantic.ts';
import { containment, stems } from '../../src/engine/text.ts';
import { HELD_OUT, NOISE, PAIRS, TENDER } from '../fixtures/recherche.ts';

let e: Embedder;
beforeAll(async () => {
  e = localEmbedder(await readLexicon(new Uint8Array(await readFile('public/langue/fr.bin'))));
});
const near = async (a: string, b: string) => {
  const [x, y] = await e.embed([a, b]);
  return cosine(x!, y!);
};
it('rapproche ce qui veut dire la même chose et écarte le reste', async () => {
  expect(await near('sauvegarde quotidienne des données', 'copie journalière des fichiers')).toBeGreaterThan(0.45);
  expect(await near('sauvegarde quotidienne des données', 'la visite du site est obligatoire')).toBeLessThan(0.25);
  expect(await near('exploitation de clusters OpenShift', 'administration OpenShift')).toBeGreaterThan(
    await near('exploitation de clusters OpenShift', 'administration Salesforce'),
  );
  expect(isBlank((await e.embed(['', 'de la']))[0]!)).toBe(true);
});
/** Part des questions dont le passage attendu sort dans les premiers rangs, parmi tous les passages. */
async function measure(set: [string, string][]): Promise<Record<'mots' | 'sens' | 'ensemble', number[]>> {
  const docs = [...set.map((p) => p[1]), ...NOISE, ...[...PAIRS, ...HELD_OUT, ...TENDER].filter((p) => !set.includes(p)).map((p) => p[1])],
    v = await e.embed(docs),
    q = await e.embed(set.map((p) => p[0])),
    own = docs.map((d) => new Set(stems(d))),
    words = set.map((p) => stems(p[0]));
  const at = (score: (i: number, d: number) => number) => {
    const r = set.map((_, i) => {
      const mine = score(i, i);
      return 1 + docs.filter((__, d) => d !== i && score(i, d) >= mine).length;
    });
    return [1, 3, 5].map((k) => Math.round((r.filter((x) => x <= k).length / r.length) * 100));
  };
  return {
    mots: at((i, d) => containment(words[i]!, own[d]!)),
    sens: at((i, d) => cosine(q[i]!, v[d]!)),
    ensemble: at((i, d) => cosine(q[i]!, v[d]!) + containment(words[i]!, own[d]!) * 0.35),
  };
}
it('retrouve le bon passage parmi cent, bien mieux que par les mots', async () => {
  const seen = await measure(PAIRS),
    plain = await measure(HELD_OUT),
    tender = await measure(TENDER);
  if (process.env.MESURE) process.stderr.write(`${JSON.stringify({ reglage: seen, questions_familieres: plain, exigences: tender })}\n`);
  expect(seen.ensemble[2]).toBeGreaterThanOrEqual(75);
  expect(tender.ensemble[2]).toBeGreaterThanOrEqual(60);
  expect(tender.ensemble[2]!).toBeGreaterThan(tender.mots[2]! + 20);
  expect(plain.ensemble[2]!).toBeGreaterThan(plain.mots[2]! + 10);
});
it('garde les voisins exacts quand la base ne compare que des empreintes', async () => {
  const docs = [...PAIRS.map((p) => p[1]), ...NOISE],
    v = await e.embed(docs),
    s = v.map(signature),
    far = (a: string, b: string) => {
      let n = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
      return n;
    };
  expect(s[0]).toMatch(/^[01]{256}$/);
  let kept = 0;
  const q: Vector[] = await e.embed(PAIRS.map((p) => p[0]));
  for (const x of q) {
    const sx = signature(x),
      exact = v
        .map((y, i) => [i, cosine(x, y)] as const)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([i]) => i),
      quick = new Set(
        s
          .map((y, i) => [i, far(sx, y)] as const)
          .sort((a, b) => a[1] - b[1])
          .slice(0, 20)
          .map(([i]) => i),
      );
    kept += exact.filter((i) => quick.has(i)).length;
  }
  expect(kept / (q.length * 5)).toBeGreaterThan(0.85);
});
