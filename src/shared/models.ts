/** Modèles de langage : usages comptés, libellés et prix. */
export const PURPOSES = {
  analyse: 'Analyse documentaire',
  taches: 'Plan de travail',
  audit: 'Audit qualité',
  chiffrage: 'Aide au chiffrage',
  redaction: 'Rédaction et deck',
  matching: 'Lecture des missions',
  connaissance: 'Réutilisation des REX',
  agents: 'Missions d’agents',
  assistant: 'Assistant',
} as const;
export type Purpose = keyof typeof PURPOSES;
/** Libellé de chaque appel compté, vecteurs compris. */
export const CALLS: Record<string, string> = { ...PURPOSES, recherche: 'Recherche par le sens' };
/** Prix publics des modèles Claude, en dollars par million de jetons lus puis produits (tarif relevé en décembre 2026). Ils servent de plancher au calcul de la dépense faite avec la clé du serveur. */
export const MODEL_PRICES: Record<string, [number, number]> = {
  'claude-fable-5-2': [8, 40],
  'claude-opus-5-6': [4, 20],
  'claude-sonnet-5-6': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};
