/** Lecture prudente des formats Office : archive ZIP de fichiers XML. */
import { DOMParser, type Document as XDoc, type Element as XEl, type Node as XNode } from '@xmldom/xmldom';
import JSZip from 'jszip';

export type { XDoc, XEl, XNode };

/* ---------- Ce qu'un fichier peut demander à la machine ---------- */
/** Les tailles annoncées dans une archive ne sont pas crues : tout se compte à la sortie, avant d'allouer la suite. */
const MAX_ENTRIES = 6000,
  MAX_PART = 64 * 1024 * 1024,
  MAX_ZIP = 256 * 1024 * 1024;
/** Mémoire de l'arbre XML d'une pièce. Assez pour un modèle ou un petit fichier, lu dans le processus principal ; un document entier demande davantage, dans un processus à part. */
const TREE = 96 * 1024 * 1024;
export const TREE_DOCUMENT = 480 * 1024 * 1024;
interface Budget {
  bytes: number;
  tree: number;
}
const budgets = new WeakMap<JSZip, Budget>();
const TOO_BIG = 'Fichier refusé : contenu décompressé trop volumineux.',
  TOO_HEAVY = 'Fichier refusé : sa structure est trop lourde pour être lue. Scindez-le, ou enregistrez-le en PDF.';

/** Décompresse une entrée en comptant les octets produits. Rend null au-delà de la limite. */
export const inflate = (f: JSZip.JSZipObject, max: number): Promise<Uint8Array | null> =>
  new Promise((ok, ko) => {
    const parts: Uint8Array[] = [];
    let n = 0,
      over = false;
    const s = (
      f as unknown as { internalStream(t: 'uint8array'): { on(e: string, fn: (x: any) => void): unknown; resume(): unknown; pause(): unknown } }
    ).internalStream('uint8array');
    s.on('data', (x: Uint8Array) => {
      if (over) return;
      n += x.length;
      if (n > max) {
        over = true;
        parts.length = 0;
        s.pause();
        ok(null);
        return;
      }
      parts.push(x);
    });
    s.on('error', (e) => ko(e));
    s.on('end', () => {
      if (over) return;
      const out = new Uint8Array(n);
      let at = 0;
      for (const p of parts) {
        out.set(p, at);
        at += p.length;
      }
      ok(out);
    });
    s.resume();
  });

export async function openZip(bytes: Uint8Array, tree = TREE): Promise<JSZip> {
  const zip = await JSZip.loadAsync(bytes).catch(() => {
      throw new Error('Fichier illisible : archive endommagée ou format différent de l’extension.');
    }),
    files = Object.values(zip.files);
  if (files.length > MAX_ENTRIES || files.reduce((n, f) => n + (((f as any)._data?.uncompressedSize as number) ?? 0), 0) > 2 * MAX_ZIP)
    throw new Error(TOO_BIG);
  budgets.set(zip, { bytes: MAX_ZIP, tree });
  return zip;
}
export async function readPart(zip: JSZip, path: string): Promise<Uint8Array | null> {
  const f = zip.file(path.replace(/^\//, '')),
    left = budgets.get(zip) ?? { bytes: MAX_ZIP, tree: TREE };
  if (!f) return null;
  const b = await inflate(f, Math.min(MAX_PART, left.bytes));
  if (!b) throw new Error(TOO_BIG);
  left.bytes -= b.length;
  return b;
}
export const readText = async (zip: JSZip, path: string): Promise<string | null> => {
  const b = await readPart(zip, path);
  return b && new TextDecoder().decode(b);
};

const count = (text: string, c: string): number => {
  let n = 0;
  for (let i = text.indexOf(c); i !== -1; i = text.indexOf(c, i + 1)) n++;
  return n;
};
/** Mémoire que prendrait l'arbre, d'après les mesures : 800 octets par élément, 270 par attribut et par texte. */
const weight = (text: string): number => {
  const closed = count(text, '</');
  return (count(text, '<') - closed) * 1070 + count(text, '=') * 270 + text.length * 2;
};
export function parseXml(text: string, tree = TREE): XDoc {
  // Aucune entité externe n'est résolue par xmldom ; une DTD n'a pas sa place dans un fichier Office.
  if (/<!DOCTYPE/i.test(text)) throw new Error('Fichier refusé : déclaration DOCTYPE inattendue.');
  if (weight(text) > tree) throw new Error(TOO_HEAVY);
  return new DOMParser({
    onError: (level, msg) => {
      if (level === 'fatalError') throw new Error(`XML illisible : ${msg}`);
    },
  }).parseFromString(text.replace(/^\uFEFF/, ''), 'text/xml');
}
/** `lighten` retire du texte ce que la lecture n'emploie pas, avant de construire l'arbre. */
export async function readXml(zip: JSZip, path: string, lighten: (xml: string) => string = (x) => x): Promise<XDoc | null> {
  const text = await readText(zip, path);
  return text === null ? null : parseXml(lighten(text), budgets.get(zip)?.tree);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s: string): string =>
  s.includes('&')
    ? s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => {
        if (e[0] !== '#') return ENTITIES[e] ?? m;
        const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
      })
    : s;
const wanted = new Map<string, RegExp>();
const attrIn =
  (tag: string) =>
  (name: string): string | null => {
    let r = wanted.get(name);
    if (!r) wanted.set(name, (r = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)));
    const m = tag.match(r);
    return m ? plain(m[1] ?? m[2] ?? '') : null;
  };
/** Lecture au fil du texte, sans arbre : une feuille de plusieurs centaines de milliers de cellules ne coûte que ses valeurs. Les préfixes de balise sont ignorés. */
export function scan(
  xml: string,
  on: { open(name: string, attr: (name: string) => string | null): void; close(name: string): void; text(s: string): void },
): void {
  for (let i = 0; ;) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) return;
    if (lt > i) on.text(plain(xml.slice(i, lt)));
    const next = xml[lt + 1],
      end = xml.startsWith('<!--', lt) ? '-->' : xml.startsWith('<![CDATA[', lt) ? ']]>' : next === '?' ? '?>' : '>',
      at = xml.indexOf(end, lt + 1);
    if (at < 0) return;
    i = at + end.length;
    if (end === ']]>') {
      on.text(xml.slice(lt + 9, at));
      continue;
    }
    if (next === '!') {
      if (/^<!DOCTYPE/i.test(xml.slice(lt, lt + 10))) throw new Error('Fichier refusé : déclaration DOCTYPE inattendue.');
      continue;
    }
    if (next === '?') continue;
    const tag = xml.slice(lt + (next === '/' ? 2 : 1), at),
      name = tag.match(/^[^\s/>]+/)?.[0].replace(/^.*:/, '') ?? '';
    if (next === '/') {
      on.close(name);
      continue;
    }
    on.open(name, attrIn(tag));
    if (tag.endsWith('/')) on.close(name);
  }
}

export const kids = (n: XNode | null | undefined, name?: string): XEl[] => {
  const out: XEl[] = [];
  for (let c = n?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || c.nodeName === name)) out.push(c as XEl);
  return out;
};
export const kid = (n: XNode | null | undefined, name: string): XEl | undefined => kids(n, name)[0];
export const dig = (n: XNode | null | undefined, ...path: string[]): XEl | undefined =>
  path.reduce<XNode | undefined>((c, p) => kid(c, p), n ?? undefined) as XEl | undefined;
export const all = (n: XDoc | XEl | null | undefined, name: string): XEl[] => (n ? (Array.from(n.getElementsByTagName(name)) as XEl[]) : []);
export const attr = (n: XEl | undefined, name: string): string | null => n?.getAttribute(name) || null;

export interface Rel {
  id: string;
  type: string;
  target: string;
  external: boolean;
}
export function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) p === '..' ? parts.pop() : p !== '.' && parts.push(p);
  return parts.join('/');
}
export const relsPath = (part: string): string => part.replace(/([^/]+)$/, '_rels/$1.rels');
export async function readRels(zip: JSZip, part: string): Promise<Map<string, Rel>> {
  const doc = await readXml(zip, relsPath(part)),
    out = new Map<string, Rel>();
  for (const r of all(doc, 'Relationship')) {
    const id = attr(r, 'Id')!,
      target = attr(r, 'Target') ?? '',
      external = attr(r, 'TargetMode') === 'External';
    out.set(id, { id, type: (attr(r, 'Type') ?? '').split('/').pop()!, target: external ? target : resolvePath(part, target), external });
  }
  return out;
}
/** Archive finale sans entrées de dossier : certains services de coédition les refusent. */
export async function packZip(zip: JSZip, mimeType: string): Promise<Uint8Array> {
  for (const [name, f] of Object.entries(zip.files)) if (f.dir) delete zip.files[name];
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType });
}
