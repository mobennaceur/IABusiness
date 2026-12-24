/** Sortie réseau du serveur. Une adresse saisie par une entreprise ne doit pas ouvrir le réseau interne : le contrôle se fait à l'ouverture de chaque connexion, celles des redirections comprises. */
import { lookup } from 'node:dns';
import { BlockList, isIP, isIPv6 } from 'node:net';
import { Agent, buildConnector, fetch as send } from 'undici';

const closed = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  closed.addSubnet(net, bits);
// Les plages IPv6 qui contiennent une adresse IPv4 (traduction NAT64, 6to4, Teredo, compatibilité) mènent au même réseau interne.
for (const [net, bits] of [
  ['::', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2002::', 16],
  ['2001::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  closed.addSubnet(net, bits, 'ipv6');
export const isInternal = (ip: string): boolean => {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  return closed.check(mapped ?? ip, !mapped && isIPv6(ip) ? 'ipv6' : 'ipv4');
};
/** Un service distant ne remplit pas la mémoire du nôtre : au-delà, sa réponse est coupée. Le compte se fait après décompression. */
const MAX_RESPONSE = 100 * 1024 * 1024;
function capped(r: Response): Response {
  if (!r.body) return r;
  let n = 0;
  const gate = new TransformStream<Uint8Array, Uint8Array>({
    transform(x, c) {
      n += x.length;
      if (n > MAX_RESPONSE) c.error(Object.assign(new Error('Réponse trop volumineuse.'), { code: 'ETAILLE' }));
      else c.enqueue(x);
    },
  });
  return new Response(r.body.pipeThrough(gate), { status: r.status, statusText: r.statusText, headers: r.headers });
}
/** `open` : hôtes internes ouverts par l'exploitant, pour un modèle de langage ou un outil hébergé chez lui. */
export function guardedFetch(open: string[]): typeof fetch {
  const allowed = new Set(open.map((h) => h.trim().toLowerCase()).filter(Boolean)),
    refuse = (host: string) =>
      Object.assign(new Error(`Adresse interne refusée : ${host}. L’exploitant peut l’ouvrir avec ADJUGO_HOTES_INTERNES.`), { code: 'EADRESSE' });
  // Une adresse écrite en chiffres ne passe pas par la résolution de noms : elle se contrôle à part, au même endroit.
  const literal = (host: string): string | null => {
    const bare = host.replace(/^\[|\]$/g, '');
    return isIP(bare) && !allowed.has(bare) && isInternal(bare) ? bare : null;
  };
  const connect = buildConnector({
    lookup(host, options, done) {
      lookup(host, { ...options, all: true }, (e, list) => {
        if (e) return done(e, '', 4);
        const found = list as unknown as { address: string; family: number }[];
        if (!allowed.has(host.toLowerCase()) && found.some((x) => isInternal(x.address))) return done(refuse(host), '', 4);
        if ((options as { all?: boolean }).all) (done as unknown as (e: null, l: typeof found) => void)(null, found);
        else done(null, found[0]!.address, found[0]!.family);
      });
    },
  });
  const agent = new Agent({
    connect(options, done) {
      const bad = literal(options.hostname);
      if (bad) done(refuse(bad), null);
      else connect(options, done);
    },
  });
  return ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url),
      bad = literal(url.hostname);
    if (bad) return Promise.reject(refuse(bad));
    return (send(url, { ...(init as object), dispatcher: agent } as never) as unknown as Promise<Response>).then(capped);
  }) as typeof fetch;
}
