/** Lecture isolée : un fichier piégé ne coûte que le processus qui l'ouvre. */
import { afterAll, expect, it } from 'vitest';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { inPlace } from '../../src/engine/reader.ts';
import { isolatedReader } from '../../src/hosts/node/reading.ts';

const SCRIPT = resolve('src/hosts/node/reader.ts'),
  exec = ['--import', 'tsx'],
  open: { close(): void }[] = [];
const reader = (o: object) => {
  const r = isolatedReader(SCRIPT, { exec, lanes: 1, ...o });
  open.push(r);
  return r;
};
const word = async (body: string) => {
  const z = new JSZip();
  z.file('word/document.xml', `<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
};
const line = (s: string) => `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${s}</w:t></w:r></w:p>`;
const sheet = async (rows: string) => {
  const z = new JSZip();
  z.file('xl/workbook.xml', '<workbook xmlns:r="r"><sheets><sheet name="Prix" sheetId="1" r:id="rId1"/></sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  z.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData>${rows}</sheetData></worksheet>`);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
};
afterAll(() => open.forEach((r) => r.close()));

it('rend le même résultat que la lecture sur place', async () => {
  const bytes = await word(line('Le titulaire assure la supervision des serveurs.') + line('Il rétablit le service en quatre heures.')),
    r = reader({});
  expect(await r.document('cctp.docx', bytes)).toEqual(await inPlace.document('cctp.docx', bytes));
  await expect(r.document('faux.pdf', bytes)).rejects.toThrow('n’est pas un PDF');
}, 60_000);
it('survit à un fichier qui épuise la mémoire, puis lit le suivant', async () => {
  const heavy = await word(line('Le titulaire assure la supervision.').repeat(60_000)),
    small = await word(line('Le titulaire assure la supervision.')),
    r = reader({ heap: 96 }),
    [first, second] = await Promise.allSettled([r.document('lourd.docx', heavy), r.document('court.docx', small)]);
  expect(first).toMatchObject({ status: 'rejected' });
  expect((first as PromiseRejectedResult).reason.message).toContain('trop de mémoire');
  expect(second).toMatchObject({ status: 'fulfilled', value: { passages: [{ text: 'Le titulaire assure la supervision.' }] } });
}, 120_000);
it('arrête une lecture qui ne finit pas', async () => {
  await expect(reader({ seconds: 0.05 }).document('long.docx', await word(line('Texte.').repeat(40_000)))).rejects.toThrow('dure trop longtemps');
}, 60_000);

it('refuse une cellule, une ligne ou un arbre démesurés avant de les allouer', async () => {
  await expect(inPlace.workbook(await sheet('<row r="900000000"><c r="A900000000"><v>1</v></c></row>'))).rejects.toThrow(/100.000 lignes/);
  await expect(inPlace.workbook(await sheet('<row r="1"><c r="ZZZZZZ1"><v>1</v></c></row>'))).rejects.toThrow('colonne qui n’existe pas');
  await expect(inPlace.document('gonfle.docx', await word('<w:p/>'.repeat(1_000_000)))).rejects.toThrow('trop lourde');
  await expect(
    inPlace.document(
      'entite.docx',
      await (async () => {
        const z = new JSZip();
        z.file('word/document.xml', '<!DOCTYPE x [<!ENTITY a "a">]><w:document/>');
        return z.generateAsync({ type: 'uint8array' });
      })(),
    ),
  ).rejects.toThrow('DOCTYPE');
  const bomb = new JSZip();
  bomb.file('word/document.xml', new Uint8Array(70 * 1024 * 1024));
  await expect(
    inPlace.document('bombe.docx', await bomb.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } })),
  ).rejects.toThrow('trop volumineux');
}, 60_000);
it('lit une feuille au fil du texte : préfixes, textes partagés, cellules vides mises en forme', async () => {
  expect(
    (
      await inPlace.workbook(
        await sheet(
          '<x:row r="2"><x:c r="B2" t="inlineStr"><x:is><x:t>Poste &amp; lot</x:t><x:rPh><x:t>furigana</x:t></x:rPh></x:is></x:c><x:c r="C2"><x:v>12.5</x:v></x:c><x:c r="XFD2" s="3"/></x:row><row r="3"><c r="A3" t="b"><v>1</v></c><c r="B3" t="str"><f>A1&amp;"x"</f><v>oui</v></c></row>',
        ),
      )
    )[0]!.rows,
  ).toEqual([[], [null, 'Poste & lot', 12.5], [true, 'oui']]);
});
