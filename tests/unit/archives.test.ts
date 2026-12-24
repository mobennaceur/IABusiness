import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { unpack } from '@engine/documents/archive.ts';
import { unread } from '@engine/documents/parse.ts';

const zip = async (files: Record<string, string | Uint8Array>, o: JSZip.JSZipGeneratorOptions = {}) => {
  const z = new JSZip();
  for (const [k, v] of Object.entries(files)) z.file(k, v);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', ...o } as never) as unknown as Promise<Uint8Array>;
};
const text = (b: Uint8Array) => new TextDecoder().decode(b),
  names = (r: { files: { name: string }[] }) => r.files.map((f) => f.name).sort();

describe('archives d’un dossier de consultation', () => {
  it('sort les pièces à plat, sans les fichiers des systèmes, et nomme ce qui est laissé', async () => {
    const r = await unpack(
      await zip({
        'DCE/CCTP.txt': 'Le titulaire assure l’astreinte.',
        'DCE/annexes/BPU.csv': 'a;b',
        '__MACOSX/._CCTP.txt': 'x',
        'DCE/.DS_Store': 'x',
        'DCE/~$CCTP.docx': 'x',
        'DCE/plan.dwg': 'x',
        'DCE/ancien.doc': 'x',
      }),
      unread,
    );
    expect(names(r)).toEqual(['BPU.csv', 'CCTP.txt']);
    expect(text(r.files.find((f) => f.name === 'CCTP.txt')!.bytes)).toContain('astreinte');
    expect(r.left).toEqual([
      { name: 'plan.dwg', message: expect.stringContaining('.dwg') },
      { name: 'ancien.doc', message: expect.stringContaining('.docx') },
    ]);
  });
  it('ouvre une archive par lot et distingue deux pièces du même nom', async () => {
    const r = await unpack(await zip({ 'Lot 1/CCTP.txt': 'un', 'Lot 2.zip': await zip({ 'CCTP.txt': 'deux', 'BPU.csv': 'x;y' }) }), unread);
    expect(names(r)).toEqual(['BPU.csv', 'Lot 1 - CCTP.txt', 'Lot 2 - CCTP.txt']);
  });
  it('lit les noms accentués écrits par Windows sans UTF-8', async () => {
    // « Règlement.txt » en page de codes 850 : 0x8A vaut è.
    const raw = Uint8Array.from([0x52, 0x8a, 0x67, 0x6c, 0x65, 0x6d, 0x65, 0x6e, 0x74, 0x2e, 0x74, 0x78, 0x74]),
      z = await zip({ 'Rxglement.txt': 'ok' });
    for (let i = 0; i < z.length - raw.length; i++) if (z[i] === 0x52 && z[i + 1] === 0x78 && z[i + 2] === 0x67) z.set(raw, i);
    expect(names(await unpack(z, unread))).toEqual(['Règlement.txt']);
    expect(names(await unpack(await zip({ 'Mémoire Noël.txt': 'ok' }), unread))).toEqual(['Mémoire Noël.txt']);
  });
  it('laisse une pièce au-delà de 40 Mo, même si l’archive annonce moins', async () => {
    const big = new Uint8Array(41 * 1024 * 1024),
      z = await zip({ 'CCTP.txt': 'ok', 'gros.txt': big });
    const r = await unpack(z, unread);
    expect(names(r)).toEqual(['CCTP.txt']);
    expect(r.left).toEqual([{ name: 'gros.txt', message: 'plus de 40 Mo' }]);
    // La taille annoncée est ramenée à 10 octets dans les deux en-têtes : la lecture compte ce qui sort réellement.
    const size = [0x00, 0x00, 0x90, 0x02];
    for (let i = 0; i < z.length - 4; i++) if (size.every((x, k) => z[i + k] === x)) z.set([10, 0, 0, 0], i);
    const lying = await unpack(z, unread);
    expect(names(lying)).toEqual(['CCTP.txt']);
    expect(lying.left).toHaveLength(1);
  });
  it('refuse une archive illisible, vide ou sans document', async () => {
    await expect(unpack(new Uint8Array([1, 2, 3]), unread)).rejects.toThrow('illisible');
    await expect(unpack(await zip({}), unread)).rejects.toThrow('vide');
    await expect(unpack(await zip({ 'x.exe': 'MZ' }), unread)).rejects.toThrow('Aucun document lisible');
  });
});
