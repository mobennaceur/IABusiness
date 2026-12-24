/** Adresses vers lesquelles l'application peut appeler. La forme se contrôle ici ; l'hôte serveur vérifie en plus l'adresse réellement atteinte. */
import { invalid } from './errors.ts';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
/** Adresse saisie par un administrateur : chiffrée, sans identifiant, hors des plages réservées aux machines elles-mêmes. */
export function outboundUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw invalid('Adresse illisible : elle doit commencer par https://.');
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOOPBACK.has(u.hostname))) throw invalid('L’adresse doit commencer par https://.');
  if (u.username || u.password) throw invalid('L’adresse ne doit pas contenir d’identifiant.');
  if (/^169\.254\.|^\[fe80:|^0\.|^metadata\./i.test(u.hostname)) throw invalid('Cette adresse n’est pas celle d’un service.');
  u.hash = '';
  return u.toString().replace(/\/$/, '');
}
