/** Ordre alphabétique français. Le moteur de base embarqué dans le navigateur ne connaît que l'ordre binaire, qui range « Énergies » après « Zone ». */
const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
export const alphabetical = <T extends Record<string, any>>(rows: T[], ...keys: (keyof T & string)[]): T[] =>
  rows.sort((a, b) => {
    for (const k of keys) {
      const d = collator.compare(String(a[k] ?? ''), String(b[k] ?? ''));
      if (d) return d;
    }
    return 0;
  });
