/**
 * Montants, coûts et TJM retirés d'un contenu renvoyé tel quel : journal d'une affaire, contexte d'une demande de validation.
 * Le tri se fait sur le nom des champs et sur le texte, si bien qu'une écriture ajoutée plus tard reste couverte.
 */
import type { Permission } from '@shared/permissions.ts';

export interface Sees {
  price: boolean;
  costs: boolean;
  rates: boolean;
}
export const seesOf = (can: (p: Permission) => boolean): Sees => ({
  price: can('chiffrage.voir'),
  costs: can('chiffrage.voir') && can('chiffrage.couts.voir'),
  rates: can('staffing.tjm.voir'),
});

const COST = /co[uû]t|cost|margin|marge/i,
  RATE = /tjm|(?:daily|average)_?rate|rate_?ceiling|plafond/i,
  PRICE = /amount|montant|sell|price|prix|budget|total|remise|provision/i;
const MONEY = /\d[\d\s\u00A0\u202F.,]*(?:k|M)?\s?€/g,
  MARGIN = /marge de [^,.;]*/gi;
const text = (s: string, see: Sees): string => {
  const t = see.costs ? s : s.replace(MARGIN, 'marge masquée');
  return see.price ? t : t.replace(MONEY, 'montant masqué');
};

export function redact<T>(v: T, see: Sees): T {
  if (see.price && see.costs && see.rates) return v;
  if (typeof v === 'string') return text(v, see) as T;
  if (Array.isArray(v))
    return v
      .filter((x) => typeof x !== 'string' || ((see.costs || !/\bmarge\b/i.test(x)) && (see.price || !/€/.test(x))))
      .map((x) => redact(x, see)) as T;
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => (see.costs || !COST.test(k)) && (see.rates || !RATE.test(k)) && (see.price || !PRICE.test(k)))
      .map(([k, x]) => [k, redact(x, see)]),
  ) as T;
}

/** Permission nécessaire pour lire une écriture qui porte sur un objet réservé. */
const RESERVED: Record<string, Permission> = {
  chiffrage: 'chiffrage.voir',
  proposition: 'deck.voir',
  mission: 'staffing.voir',
  candidature: 'staffing.voir',
  consultant: 'staffing.voir',
  matching: 'staffing.voir',
  staffing: 'staffing.voir',
};
export const readable = (objectType: string, can: (p: Permission) => boolean): boolean => !RESERVED[objectType] || can(RESERVED[objectType]);
