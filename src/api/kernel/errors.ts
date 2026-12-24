export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}
export const notFound = (what = 'Élément'): AppError => new AppError(404, 'introuvable', `${what} introuvable, ou hors de votre périmètre.`);
export const forbidden = (message = 'Votre profil n’autorise pas cette action.'): AppError => new AppError(403, 'interdit', message);
export const invalid = (message: string, details?: unknown): AppError => new AppError(400, 'invalide', message, details);
export const conflict = (message: string, details?: unknown): AppError => new AppError(409, 'conflit', message, details);
export const unavailable = (message: string): AppError => new AppError(503, 'indisponible', message);
