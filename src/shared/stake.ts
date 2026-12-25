/** Montant en jeu d'une affaire. La même règle sert au portefeuille, au tableau de bord, aux statistiques et aux exports. */
export interface Priced {
  amount?: { sell: number; status: string } | null;
  estimatedBudget?: number | null;
}
export interface Stake {
  value: number;
  basis: string;
}
const BASIS: Record<string, string> = { approuve: 'prix approuvé', soumis: 'prix en validation', brouillon: 'chiffrage en cours' };
/** Le prix de l'affaire si elle est chiffrée, sinon le budget annoncé par le client. Sans l'un ni l'autre, l'affaire compte sans montant. */
export const stakeOf = (a: Priced): Stake | null =>
  a.amount
    ? { value: a.amount.sell, basis: BASIS[a.amount.status] ?? 'chiffrage à revoir' }
    : a.estimatedBudget
      ? { value: a.estimatedBudget, basis: 'budget du client' }
      : null;
/** Ce qui s'écrit à la place d'un montant : une demande d'information n'en appelle pas, les autres attendent leur chiffrage. */
export const unpriced = (consultationType?: string | null): string => (consultationType === 'RFI' ? 'Sans prix' : 'À chiffrer');
/** Une affaire reste en jeu tant que le client n'a pas tranché. */
export const inPlay = (a: { state: string; outcome?: string | null; stage: string }): boolean =>
  a.state === 'active' && !a.outcome && !['rex', 'cloture'].includes(a.stage);
export const sumStakes = (rows: Priced[]): { value: number; known: number } =>
  rows.reduce<{ value: number; known: number }>(
    (n, a) => {
      const s = stakeOf(a);
      return s ? { value: n.value + s.value, known: n.known + 1 } : n;
    },
    { value: 0, known: 0 },
  );
