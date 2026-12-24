/** Sortie réseau : une adresse saisie par une entreprise n'ouvre jamais le réseau interne, même par une redirection. */
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, expect, it } from 'vitest';
import { openaiCompatible } from '../../src/api/modules/ai/providers.ts';
import { guardedFetch, isInternal } from '../../src/hosts/node/net.ts';

const servers: Server[] = [],
  listen = (h: RequestListener) =>
    new Promise<number>((ok) => {
      const s = createServer(h);
      servers.push(s);
      s.listen(0, '127.0.0.1', () => ok((s.address() as AddressInfo).port));
    });
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'servi',
    (e: any) => e.code ?? e.cause?.code ?? e.message,
  );
afterAll(() => servers.forEach((s) => s.close()));

it('reconnaît une adresse interne, y compris sous ses écritures IPv6', () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '169.254.169.254',
    '192.168.1.1',
    '172.20.0.1',
    '100.64.0.9',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::7f00:1',
    '64:ff9b::7f00:1',
    '64:ff9b:1::a00:1',
    '2002:7f00:1::',
    '2001:0:7f00:1::',
    'fd12::1',
    'fe80::1',
  ])
    expect(isInternal(ip), ip).toBe(true);
  for (const ip of ['93.184.215.14', '8.8.8.8', '2606:2800:21f:cb07::1', '2a00:1450:4007:80c::200e']) expect(isInternal(ip), ip).toBe(false);
});
it('refuse l’appel direct, le nom qui mène à l’interne et la redirection vers une adresse en chiffres', async () => {
  let touched = 0;
  const inside = await listen((_q, r) => {
      touched++;
      r.end('secret');
    }),
    front = await listen((_q, r) => {
      r.writeHead(307, { location: `http://127.0.0.1:${inside}/` });
      r.end();
    });
  expect(await code(guardedFetch([])(`http://127.0.0.1:${inside}/`))).toBe('EADRESSE');
  expect(await code(guardedFetch([])(`http://localhost:${inside}/`))).toBe('EADRESSE');
  expect(await code(guardedFetch(['localhost'])(`http://localhost:${front}/`))).toBe('EADRESSE');
  expect(touched).toBe(0);
  expect(await (await guardedFetch(['localhost'])(`http://localhost:${inside}/`)).text()).toBe('secret'); // hôte ouvert par l'exploitant
});
it('ne suit aucune redirection avec la clé d’un modèle', async () => {
  let key: string | undefined,
    hits = 0;
  const other = await listen((q, r) => {
      hits++;
      key = q.headers['api-key'] as string;
      r.end('{}');
    }),
    front = await listen((_q, r) => {
      r.writeHead(307, { location: `http://localhost:${other}/` });
      r.end();
    });
  await expect(
    openaiCompatible({
      key: 'cle-secrete',
      baseURL: `http://localhost:${front}`,
      fetch: guardedFetch(['localhost']),
      name: 'Modèle',
      azure: '2024-10-21',
    }).call({ model: 'm', system: '', messages: [], maxTokens: 10, effort: 'low' }),
  ).rejects.toBeTruthy();
  expect(hits).toBe(0);
  expect(key).toBeUndefined();
});
