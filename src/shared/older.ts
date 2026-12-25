/** Fonctions que Safari n'a qu'à partir de la version 17.4, et Firefox de la 121. À importer en premier par chaque point d'entrée du navigateur. */
Map.groupBy ??= function <K, T>(items: Iterable<T>, keyOf: (item: T, index: number) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  let i = 0;
  for (const x of items) {
    const k = keyOf(x, i++),
      list = out.get(k);
    if (list) list.push(x);
    else out.set(k, [x]);
  }
  return out;
};
/** Appelée par le lecteur de PDF. */
Promise.withResolvers ??= function <T>(): PromiseWithResolvers<T> {
  let resolve!: PromiseWithResolvers<T>['resolve'], reject!: PromiseWithResolvers<T>['reject'];
  const promise = new Promise<T>((ok, ko) => {
    resolve = ok;
    reject = ko;
  });
  return { promise, resolve, reject };
};
export {};
