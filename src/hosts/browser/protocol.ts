/** Messages échangés entre l'interface et l'hôte embarqué dans le navigateur. */
export type ToHost =
  | { t: 'appel'; id: number; method: string; url: string; headers: [string, string][]; body: ArrayBuffer | null }
  | { t: 'etat' }
  | { t: 'effacer'; id: number };
export type FromHost =
  | { t: 'reponse'; id: number; status: number; headers: [string, string][]; body: ArrayBuffer | null }
  | { t: 'progression'; percent: number; step: string }
  | { t: 'pret' }
  | { t: 'panne'; message: string; occupee?: boolean };
export const DATABASE = 'adjugo-1';
