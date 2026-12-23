/** Lecture prudente des formats Office : archive ZIP de fichiers XML. */
import { DOMParser, type Document as XDoc, type Element as XEl, type Node as XNode } from '@xmldom/xmldom';
import JSZip from 'jszip';

export type { XDoc, XEl, XNode };
const MAX_ENTRIES = 6000, MAX_BYTES = 400_000_000;

export async function openZip(bytes: Uint8Array): Promise<JSZip> {
  const zip = await JSZip.loadAsync(bytes).catch(() => { throw new Error('Fichier illisible : archive endommagée ou format différent de l’extension.'); });
  const files = Object.values(zip.files);
  const total = files.reduce((n, f) => n + (((f as any)._data?.uncompressedSize as number) ?? 0), 0);
  if (files.length > MAX_ENTRIES || total > MAX_BYTES) throw new Error('Fichier refusé : contenu décompressé trop volumineux.');
  return zip;
}
export function parseXml(text: string): XDoc {
  // Aucune entité externe n'est résolue par xmldom ; une DTD n'a pas sa place dans un fichier Office.
  if (/<!DOCTYPE/i.test(text)) throw new Error('Fichier refusé : déclaration DOCTYPE inattendue.');
  return new DOMParser({ onError: (level, msg) => { if (level === 'fatalError') throw new Error(`XML illisible : ${msg}`); } }).parseFromString(text.replace(/^\uFEFF/, ''), 'text/xml');
}
export async function readXml(zip: JSZip, path: string): Promise<XDoc | null> {
  const f = zip.file(path.replace(/^\//, ''));
  return f ? parseXml(await f.async('string')) : null;
}
export const kids = (n: XNode | null | undefined, name?: string): XEl[] => {
  const out: XEl[] = [];
  for (let c = n?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || c.nodeName === name)) out.push(c as XEl);
  return out;
};
export const kid = (n: XNode | null | undefined, name: string): XEl | undefined => kids(n, name)[0];
export const dig = (n: XNode | null | undefined, ...path: string[]): XEl | undefined => path.reduce<XNode | undefined>((c, p) => kid(c, p), n ?? undefined) as XEl | undefined;
export const all = (n: XDoc | XEl | null | undefined, name: string): XEl[] => (n ? Array.from(n.getElementsByTagName(name)) as XEl[] : []);
export const attr = (n: XEl | undefined, name: string): string | null => n?.getAttribute(name) || null;

export interface Rel { id: string; type: string; target: string; external: boolean }
export function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) p === '..' ? parts.pop() : p !== '.' && parts.push(p);
  return parts.join('/');
}
export const relsPath = (part: string): string => part.replace(/([^/]+)$/, '_rels/$1.rels');
export async function readRels(zip: JSZip, part: string): Promise<Map<string, Rel>> {
  const doc = await readXml(zip, relsPath(part)), out = new Map<string, Rel>();
  for (const r of all(doc, 'Relationship')) {
    const id = attr(r, 'Id')!, target = attr(r, 'Target') ?? '', external = attr(r, 'TargetMode') === 'External';
    out.set(id, { id, type: (attr(r, 'Type') ?? '').split('/').pop()!, target: external ? target : resolvePath(part, target), external });
  }
  return out;
}
/** Archive finale sans entrées de dossier : certains services de coédition les refusent. */
export async function packZip(zip: JSZip, mimeType: string): Promise<Uint8Array> {
  for (const [name, f] of Object.entries(zip.files)) if (f.dir) delete zip.files[name];
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType });
}
