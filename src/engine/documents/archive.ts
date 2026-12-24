/** Archive ZIP d'un dossier de consultation : ses fichiers à plat, et ce qui a été laissé de côté avec sa raison. Les portails d'achat livrent presque toujours le dossier sous cette forme. */
import JSZip from 'jszip';
import { extension } from './parse.ts';

export interface Unpacked { files: { name: string; bytes: Uint8Array }[]; left: { name: string; message: string }[] }
const MAX_FILES = 300, MAX_FILE = 40 * 1024 * 1024, MAX_TOTAL = 250 * 1024 * 1024;
/** Une archive par lot dans l'archive du dossier : courant. Au-delà, ce n'est plus un dossier de consultation. */
const DEPTH = 2;
/** Fichiers ajoutés par les systèmes, sans intérêt pour personne. */
const NOISE = /(^|\/)(__MACOSX\/|\.|~\$|Thumbs\.db$|desktop\.ini$)/i;
/** Noms écrits par l'explorateur de Windows en Europe de l'Ouest (page de codes 850), quand l'archive n'annonce pas d'UTF-8. */
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00AD±‗¾¶§÷¸°¨·¹³²■\u00A0';
const nameOf = (b: Uint8Array | string[] | Buffer): string => {
  const bytes = Uint8Array.from(b as Uint8Array);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return Array.from(bytes, (x) => (x < 128 ? String.fromCharCode(x) : CP850[x - 128]!)).join(''); }
};
export const isArchive = (name: string): boolean => extension(name) === 'zip';

/** Décompresse une entrée en comptant les octets produits : la taille annoncée dans l'archive peut mentir. */
const read = (f: JSZip.JSZipObject, max: number): Promise<Uint8Array | null> => new Promise((ok, ko) => {
  const parts: Uint8Array[] = []; let n = 0, over = false;
  const s = (f as unknown as { internalStream(t: 'uint8array'): { on(e: string, fn: (x: any) => void): unknown; resume(): unknown; pause(): unknown } }).internalStream('uint8array');
  s.on('data', (x: Uint8Array) => { if (over) return; n += x.length; if (n > max) { over = true; parts.length = 0; s.pause(); ok(null); return; } parts.push(x); });
  s.on('error', (e) => ko(e));
  s.on('end', () => { if (over) return; const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } ok(out); });
  s.resume();
});

/** `accepts` dit pourquoi un fichier n'est pas repris, ou rien s'il l'est. */
export async function unpack(bytes: Uint8Array, accepts: (name: string) => string | null): Promise<Unpacked> {
  const out: Unpacked = { files: [], left: [] }, budget = { files: MAX_FILES, bytes: MAX_TOTAL };
  await open(bytes, '', 1);
  // Deux lots portent souvent un « CCTP.pdf » chacun : le dossier entre alors dans le nom.
  const seen = new Map<string, number>(), base = (p: string) => p.split('/').pop()!;
  for (const f of out.files) seen.set(base(f.name).toLowerCase(), (seen.get(base(f.name).toLowerCase()) ?? 0) + 1);
  for (const f of out.files) f.name = (seen.get(base(f.name).toLowerCase())! > 1 ? f.name.split('/').filter(Boolean).join(' - ') : base(f.name)).slice(-180);
  if (!out.files.length) throw new Error(out.left.length ? `Aucun document lisible dans cette archive : ${out.left.slice(0, 4).map((x) => `${x.name} (${x.message})`).join(', ')}.` : 'Cette archive est vide.');
  return out;

  async function open(data: Uint8Array, prefix: string, depth: number): Promise<void> {
    const zip = await JSZip.loadAsync(data, { decodeFileName: nameOf }).catch((e) => { throw new Error(/encrypt/i.test(String(e?.message)) ? 'Archive protégée par un mot de passe : décompressez-la, puis déposez ses fichiers.' : 'Archive illisible ou endommagée.'); });
    for (const f of Object.values(zip.files)) {
      const path = `${prefix}${f.name}`, shown = f.name.split('/').pop()!;
      if (f.dir || NOISE.test(f.name)) continue;
      if (--budget.files < 0) throw new Error(`Archive refusée : plus de ${MAX_FILES} fichiers.`);
      const nested = isArchive(f.name), why = nested ? (depth >= DEPTH ? 'archive dans une archive' : null) : accepts(f.name);
      if (why) { out.left.push({ name: shown, message: why }); continue; }
      const content = await read(f, Math.min(MAX_FILE, budget.bytes)).catch(() => undefined);
      if (content === null && budget.bytes < MAX_FILE) throw new Error('Archive refusée : contenu décompressé trop volumineux.');
      if (!content) { out.left.push({ name: shown, message: content === null ? 'plus de 40 Mo' : 'fichier endommagé dans l’archive' }); continue; }
      budget.bytes -= content.length;
      if (nested) await open(content, `${path.replace(/\.zip$/i, '')}/`, depth + 1).catch((e) => { out.left.push({ name: shown, message: (e as Error).message }); });
      else out.files.push({ name: path, bytes: content });
    }
  }
}
