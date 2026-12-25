/** Formulaires avec fichiers : ce qui part arrive intact, quel que soit le navigateur ou l'outil qui l'a écrit. */
import { expect, it } from 'vitest';
import { formBytes, readForm } from '@shared/form.ts';

const NAMES = [
  'simple.pdf',
  'Cahier d’exploitation.pdf',
  'Coût en €.xlsx',
  'œuvre…été.docx',
  'A\u202f; B, C : D.pdf',
  'avec "guillemets".pdf',
  'ligne\ncoupée.txt',
  '日本語.pdf',
  'antislash\\.txt',
  '100 %.csv',
  '',
];
const bytes = (n: number, seed = 7) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed * (i >> 3)) & 255),
  text = (s: string) => new TextEncoder().encode(s);
const full = (names = NAMES) => {
  const f = new FormData();
  f.append('nature', 'cahier_charges');
  names.forEach((n, i) => f.append('fichiers', new File([bytes(i * 37)], n, { type: i % 2 ? 'application/pdf' : '' })));
  f.append('note', 'Première ligne\r\nDeuxième « ligne » à 10 €');
  f.append('étiquette "clé"', 'oui');
  return f;
};
const read = (type: string | null, b: Uint8Array) => {
  const f = readForm(type, b);
  if (!f) throw new Error('illisible');
  return {
    nature: f.text('nature'),
    note: f.text('note'),
    key: f.text('étiquette "clé"'),
    files: f.pieces('fichiers').map((p) => [p.name, p.type, [...p.bytes]]),
  };
};
const wanted = (names = NAMES) => ({
  nature: 'cahier_charges',
  note: 'Première ligne\r\nDeuxième « ligne » à 10 €',
  key: 'oui',
  files: names.map((n, i) => [n.replace('\n', '\r\n'), i % 2 ? 'application/pdf' : 'application/octet-stream', [...bytes(i * 37)]]),
});

it('relit ce qu’il a écrit, noms accentués et typographiques compris', async () => {
  const b = await formBytes(full());
  expect(read(b.type, b.bytes)).toEqual(wanted());
});
it('lit un formulaire écrit par la plateforme, et la plateforme lit le sien', async () => {
  // Node écrit autrement un nom vide ou coupé par un retour à la ligne : ces deux-là restent propres à notre écriture.
  const usual = NAMES.filter((n) => n && !n.includes('\n')),
    q = new Request('http://a.b/', { method: 'POST', body: full(usual) });
  expect(read(q.headers.get('content-type'), new Uint8Array(await q.arrayBuffer()))).toEqual(wanted(usual));
  const b = await formBytes(full()),
    g = await new Response(b.bytes, { headers: { 'content-type': b.type } }).formData(),
    files = g.getAll('fichiers') as File[];
  expect(files.map((f) => f.size)).toEqual(NAMES.map((_, i) => i * 37));
  expect(files.slice(0, 5).map((f) => f.name)).toEqual(NAMES.slice(0, 5));
  expect(g.get('note')).toBe('Première ligne\r\nDeuxième « ligne » à 10 €');
});
it('lit les écritures des autres outils : préambule, limite entre guillemets, guillemet échappé, nom codé', () => {
  const raw = (...l: string[]) => text(l.join('\r\n'));
  const f = readForm(
    'Multipart/Form-Data; charset=utf-8; boundary="a b:1"',
    raw(
      'à ignorer',
      '--a b:1  ',
      'Content-Type: application/pdf',
      'content-disposition: form-data; name="f"; filename="un \\"mot\\".pdf"',
      '',
      'contenu',
      '--a b:1',
      "Content-Disposition: form-data; filename*=UTF-8''Co%C3%BBt%20%E2%82%AC.pdf; name=f",
      '',
      '',
      '--a b:1',
      'Content-Disposition: form-data; name=seul',
      '',
      'x',
      '--a b:1--',
      'épilogue',
    ),
  )!;
  expect(f.pieces('f').map((p) => [p.name, p.type, new TextDecoder().decode(p.bytes)])).toEqual([
    ['un "mot".pdf', 'application/pdf', 'contenu'],
    ['Coût €.pdf', 'application/octet-stream', ''],
  ]);
  expect([f.text('seul'), f.text('absent'), f.piece('seul'), f.piece('absent')]).toEqual(['x', '', null, null]);
});
it('garde un contenu qui ressemble à la limite', () => {
  const inner = '\r\n--limit\r\n\r\n--limi\r\n--LIMITE\r\n',
    b = text(`--limite\r\nContent-Disposition: form-data; name="f"; filename="x.bin"\r\n\r\n${inner}\r\n--limite--\r\n`);
  expect(new TextDecoder().decode(readForm('multipart/form-data; boundary=limite', b)!.piece('f')!.bytes)).toBe(inner);
});
it('refuse ce qui n’est pas un formulaire complet', async () => {
  const b = await formBytes(full()),
    type = 'multipart/form-data; boundary=x';
  for (const [t, body] of [
    [null, b.bytes],
    ['application/json', text('{}')],
    ['multipart/form-data', b.bytes],
    [type, text('')],
    [type, text('--x')],
    [type, text('--x\r\nContent-Disposition: form-data; name="f"\r\n\r\ncoupé')],
    [type, text('--x\r\nContent-Type: text/plain\r\n\r\nsans nom\r\n--x--')],
    [b.type, b.bytes.slice(0, -10)],
    ['multipart/form-data; boundary=autre', b.bytes],
  ] as const)
    expect(readForm(t, body)).toBeNull();
});
it('reste rapide sur un gros envoi, même hostile', () => {
  const edge = 'b'.repeat(60),
    head = text(`--${edge}\r\nContent-Disposition: form-data; name="f"; filename="g"\r\n\r\n`),
    tail = text(`\r\n--${edge}--`),
    unit = text(`\r\n--${edge.slice(0, 59)}`),
    n = 8 * 1024 * 1024,
    b = new Uint8Array(head.length + n + tail.length);
  b.set(head);
  for (let i = 0; i < n; i++) b[head.length + i] = unit[i % unit.length]!;
  b.set(tail, head.length + n);
  const t = performance.now();
  expect(readForm(`multipart/form-data; boundary=${edge}`, b)!.piece('f')!.bytes.length).toBe(n);
  expect(performance.now() - t).toBeLessThan(3000);
});
