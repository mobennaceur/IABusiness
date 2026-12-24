const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
/** Identifiant non devinable : 100 bits d'aléa précédés d'un préfixe lisible. */
export const newId = (prefix: string): string => `${prefix}_${Array.from(random(20), (b) => ALPHABET[b & 31]).join('')}`;
export const newToken = (): string => Array.from(random(43), (b) => ALPHABET[b & 31]).join('');
const hex = (buf: ArrayBuffer | Uint8Array) =>
  Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const bytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
export async function sha256(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  return hex(await crypto.subtle.digest('SHA-256', data as BufferSource));
}
const ITERATIONS = 210_000;
async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: salt as BufferSource, iterations }, key, 256));
}
export async function hashPassword(password: string): Promise<string> {
  const salt = random(16);
  return `pbkdf2-sha512$${ITERATIONS}$${hex(salt)}$${await derive(password, salt, ITERATIONS)}`;
}
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [algo, iterations, salt, expected] = (stored ?? '').split('$');
  // Un calcul équivalent est fait même sans compte, pour ne pas révéler par la durée qu'une adresse existe.
  const actual = await derive(password, salt ? bytes(salt) : random(16), +(iterations ?? ITERATIONS) || ITERATIONS);
  if (algo !== 'pbkdf2-sha512' || !expected || expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
