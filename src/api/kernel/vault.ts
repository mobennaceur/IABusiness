/** Coffre : AES-256-GCM. La clé vient de l'environnement du serveur, jamais de la base ; une sauvegarde volée ne livre donc aucun secret. */
import type { Vault } from './core.ts';
import { AppError } from './errors.ts';

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)), bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function keyOf(secret: string): Promise<{ id: string; key: CryptoKey }> {
  const raw = bytes(secret.trim());
  if (raw.length !== 32) throw new Error('ADJUGO_SECRET_KEY doit contenir 32 octets en base64. Générez-la avec : openssl rand -base64 32');
  const mark = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  return { id: Array.from(mark.slice(0, 4), (x) => x.toString(16).padStart(2, '0')).join(''), key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']) };
}
/** `previous` : ancienne clé, acceptée en lecture pendant un renouvellement. */
export async function openVault(secret: string, previous?: string): Promise<Vault> {
  const current = await keyOf(secret), keys = [current, ...(previous ? [await keyOf(previous)] : [])];
  return {
    ready: true,
    async seal(plain) { const iv = crypto.getRandomValues(new Uint8Array(12)), data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, current.key, new TextEncoder().encode(plain)); return `v1:${current.id}:${b64(iv)}:${b64(new Uint8Array(data))}`; },
    async open(sealed) {
      const [v, id, iv, data] = sealed.split(':'), k = keys.find((x) => x.id === id);
      if (v !== 'v1' || !k || !iv || !data) throw new AppError(409, 'coffre', 'Ce secret a été chiffré avec une autre clé. Saisissez-le à nouveau.');
      try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, k.key, bytes(data))); }
      catch { throw new AppError(409, 'coffre', 'Ce secret est illisible. Saisissez-le à nouveau.'); }
    },
  };
}
