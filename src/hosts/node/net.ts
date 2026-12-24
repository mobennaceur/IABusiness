/** Sortie réseau du serveur. Une adresse saisie par une entreprise ne doit pas ouvrir le réseau interne : l'adresse est contrôlée au moment même de la connexion, redirections comprises. */
import { lookup } from 'node:dns';
import { BlockList, isIP, isIPv6 } from 'node:net';
import { Agent, fetch as send } from 'undici';

const closed = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) closed.addSubnet(net, bits);
for (const [net, bits] of [['::1', 128], ['::', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) closed.addSubnet(net, bits, 'ipv6');
export const isInternal = (ip: string): boolean => { const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1]; return closed.check(mapped ?? ip, !mapped && isIPv6(ip) ? 'ipv6' : 'ipv4'); };
/** `open` : hôtes internes ouverts par l'exploitant, pour un modèle de langage ou un outil hébergé chez lui. */
export function guardedFetch(open: string[]): typeof fetch {
  const allowed = new Set(open.map((h) => h.trim().toLowerCase()).filter(Boolean)), refuse = (host: string) => Object.assign(new Error(`Adresse interne refusée : ${host}. L’exploitant peut l’ouvrir avec ADJUGO_HOTES_INTERNES.`), { code: 'EADRESSE' });
  const agent = new Agent({ connect: { lookup(host, options, done) { lookup(host, { ...options, all: true }, (e, list) => { if (e) return done(e, '', 4); const found = list as unknown as { address: string; family: number }[]; if (!allowed.has(host.toLowerCase()) && found.some((x) => isInternal(x.address))) return done(refuse(host), '', 4); if ((options as { all?: boolean }).all) (done as unknown as (e: null, l: typeof found) => void)(null, found); else done(null, found[0]!.address, found[0]!.family); }); } } });
  return ((input: string | URL | Request, init?: RequestInit) => {
    // Une adresse écrite en chiffres ne passe pas par la résolution de noms : elle se contrôle avant.
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url), bare = url.hostname.replace(/^\[|\]$/g, ''); if (isIP(bare) && !allowed.has(bare) && isInternal(bare)) return Promise.reject(refuse(bare));
    return send(url, { ...(init as object), dispatcher: agent } as never) as unknown as Promise<Response>;
  }) as typeof fetch;
}
