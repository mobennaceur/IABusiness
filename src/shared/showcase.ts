/** Âge de la démonstration gardée par un navigateur. Ses échéances partent du jour où elle est construite : après quelques jours, ou une nouvelle version, elle ne montre plus fidèlement l'application. */
import { diffDays, today, type Day } from './dates.ts';

export interface Showing {
  /** Version qui l'a construite. */ version: string;
  on: Day;
  /** Une personne y a enregistré quelque chose : elle ne se remplace plus sans son accord. */ touched: boolean;
}
/** La première remise de la démonstration tombe six jours après sa construction. */
export const LASTS = 5;
export const aged = (s: Showing | null | undefined, version: string, day: Day = today()): boolean =>
  !s || s.version !== version || diffDays(s.on, day) >= LASTS;
