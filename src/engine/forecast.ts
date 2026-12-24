/**
 * Chances de succès d'une affaire : régression logistique bayésienne. Des ordres de grandeur métier servent de départ, puis l'historique de l'entreprise les corrige.
 * Avec peu d'affaires closes, la prévision reste proche du départ et son intervalle reste large. Tout est calculé ici, sans modèle de langage.
 */
export type FactorKey =
  | 'couverture'
  | 'eliminatoires'
  | 'client'
  | 'historique_client'
  | 'secteur'
  | 'type_offre'
  | 'references'
  | 'prix'
  | 'taille'
  | 'delai'
  | 'audit'
  | 'sortant'
  | 'concurrence'
  | 'relation';
export interface FactorSpec {
  label: string;
  help: string;
  /** Poids de départ et incertitude, en logarithme de cote. */ mean: number;
  sd: number;
  /** Où renseigner la donnée quand elle manque. */ missing: string;
}
export const FACTORS: Record<FactorKey, FactorSpec> = {
  couverture: {
    label: 'Couverture des exigences',
    help: 'Part des exigences que nos offres savent couvrir, preuve à l’appui',
    mean: 0.5,
    sd: 0.35,
    missing: 'Lancez l’analyse du dossier',
  },
  eliminatoires: {
    label: 'Conditions éliminatoires sans preuve',
    help: 'Chaque condition non démontrée peut écarter l’offre',
    mean: -0.6,
    sd: 0.4,
    missing: 'Lancez l’analyse du dossier',
  },
  client: {
    label: 'Affaires gagnées chez ce client',
    help: 'Part de nos réponses à ce client qui ont été retenues',
    mean: 0.4,
    sd: 0.4,
    missing: '',
  },
  historique_client: {
    label: 'Résultats chez ce client',
    help: 'Taux de réussite chez lui, comparé à la moyenne de l’entreprise',
    mean: 0.6,
    sd: 0.5,
    missing: '',
  },
  secteur: {
    label: 'Résultats dans ce secteur',
    help: 'Taux de réussite dans le secteur, comparé à la moyenne de l’entreprise',
    mean: 0.5,
    sd: 0.4,
    missing: 'Renseignez le secteur du client',
  },
  type_offre: {
    label: 'Résultats sur ce type d’offre',
    help: 'Taux de réussite sur ce type de prestation, comparé à la moyenne',
    mean: 0.5,
    sd: 0.4,
    missing: '',
  },
  references: {
    label: 'Références comparables',
    help: 'Réalisations citables dans le même secteur ou sur les mêmes sujets',
    mean: 0.35,
    sd: 0.3,
    missing: '',
  },
  prix: {
    label: 'Prix rapporté au budget du client',
    help: 'Notre prix comparé au budget annoncé ou estimé',
    mean: -0.45,
    sd: 0.35,
    missing: 'Renseignez le budget et construisez le chiffrage',
  },
  taille: {
    label: 'Écart avec nos affaires habituelles',
    help: 'Une affaire bien plus grosse ou plus petite que celles que nous gagnons',
    mean: -0.35,
    sd: 0.35,
    missing: 'Renseignez le budget estimé',
  },
  delai: {
    label: 'Temps de réponse',
    help: 'Jours ouvrés entre la réception du dossier et la remise',
    mean: 0.25,
    sd: 0.3,
    missing: 'Renseignez la date de remise',
  },
  audit: { label: 'Qualité du dossier', help: 'Score du dernier audit qualité', mean: 0.3, sd: 0.3, missing: 'Lancez l’audit qualité' },
  sortant: {
    label: 'Prestataire en place',
    help: 'Notre entreprise ou un concurrent est déjà en place',
    mean: 0.8,
    sd: 0.45,
    missing: 'Indiquez qui est en place aujourd’hui',
  },
  concurrence: {
    label: 'Nombre de concurrents',
    help: 'Concurrents attendus sur la consultation',
    mean: -0.35,
    sd: 0.3,
    missing: 'Indiquez le nombre de concurrents attendus',
  },
  relation: {
    label: 'Relation avec le décideur',
    help: 'De l’inconnu au contact régulier',
    mean: 0.4,
    sd: 0.35,
    missing: 'Indiquez votre relation avec le décideur',
  },
};
const KEYS = Object.keys(FACTORS) as FactorKey[];
export type Features = Partial<Record<FactorKey, number>>;
export interface Example {
  x: Features;
  won: boolean;
}
export interface Model {
  beta: number[];
  cov: number[][];
  n: number;
  baseRate: number;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z)),
  logit = (p: number) => Math.log(p / (1 - p));
const vector = (x: Features) => [1, ...KEYS.map((k) => x[k] ?? 0)];
/** Inverse d'une matrice définie positive, par Cholesky. */
function invert(a: number[][]): number[][] {
  const n = a.length,
    l = a.map((r) => r.map(() => 0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = a[i]![j]!;
      for (let k = 0; k < j; k++) s -= l[i]![k]! * l[j]![k]!;
      l[i]![j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / l[j]![j]!;
    }
  const inv = a.map((r) => r.map(() => 0));
  for (let c = 0; c < n; c++) {
    const y = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      let s = i === c ? 1 : 0;
      for (let k = 0; k < i; k++) s -= l[i]![k]! * y[k]!;
      y[i] = s / l[i]![i]!;
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = y[i]!;
      for (let k = i + 1; k < n; k++) s -= l[k]![i]! * inv[k]![c]!;
      inv[i]![c] = s / l[i]![i]!;
    }
  }
  return inv;
}
/** Estimation a posteriori par la méthode de Newton. `baseRate` : taux de réussite supposé avant tout historique, réglable par l'entreprise. */
export function train(rows: Example[], baseRate = 0.3): Model {
  const mu = [logit(baseRate), ...KEYS.map((k) => FACTORS[k].mean)],
    tau = [1 / 0.7 ** 2, ...KEYS.map((k) => 1 / FACTORS[k].sd ** 2)],
    d = mu.length,
    xs = rows.map((r) => vector(r.x));
  let beta = [...mu],
    cov: number[][] = [];
  for (let step = 0; step < 40; step++) {
    const g = beta.map((b, i) => -tau[i]! * (b - mu[i]!)),
      h = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => (i === j ? tau[i]! : 0)));
    xs.forEach((x, r) => {
      const p = sigmoid(x.reduce((n, v, i) => n + v * beta[i]!, 0)),
        w = p * (1 - p),
        e = (rows[r]!.won ? 1 : 0) - p;
      for (let i = 0; i < d; i++) {
        if (!x[i]) continue;
        g[i]! += x[i]! * e;
        for (let j = 0; j < d; j++) h[i]![j]! += w * x[i]! * x[j]!;
      }
    });
    cov = invert(h);
    const move = cov.map((r) => r.reduce((n, v, j) => n + v * g[j]!, 0));
    beta = beta.map((b, i) => b + move[i]!);
    if (Math.max(...move.map(Math.abs)) < 1e-7) break;
  }
  return { beta, cov, n: rows.length, baseRate };
}
export interface Contribution {
  key: FactorKey;
  label: string;
  value: number;
  /** Part de l'écart entre le point de départ et la probabilité, en points. */ points: number;
  /** Le poids vient-il surtout de l'historique ? */ learned: boolean;
  /** Nombre d'affaires passées sur lesquelles repose la valeur, quand elle vient d'un taux. */ basis?: number;
}
export interface Forecast {
  probability: number;
  low: number;
  high: number;
  /** Probabilité d'une affaire dont aucun critère ne penche. */ start: number;
  contributions: Contribution[];
  missing: { key: FactorKey; label: string; hint: string }[];
  sample: number;
  reliability: 'faible' | 'moyenne' | 'bonne';
}
/** Arrondit des parts en gardant leur somme : le détail affiché redonne le total affiché. */
function rounded(parts: number[], total: number): number[] {
  const out = parts.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const i of parts
    .map((p, k) => [p - Math.floor(p), k] as const)
    .sort((a, b) => b[0] - a[0])
    .map(([, k]) => k)) {
    if (left <= 0) break;
    out[i]!++;
    left--;
  }
  return out;
}
/** Probabilité, intervalle à 80 %, et part de chaque critère dans l'écart avec le point de départ. Les parts s'additionnent. */
export function predict(m: Model, x: Features, basis: Partial<Record<FactorKey, number>> = {}): Forecast {
  const v = vector(x),
    eta = v.reduce((n, a, i) => n + a * m.beta[i]!, 0),
    va = v.reduce((n, a, i) => n + a * v.reduce((s, b, j) => s + b * m.cov[i]![j]!, 0), 0),
    soft = (z: number) => sigmoid(z / Math.sqrt(1 + (Math.PI * va) / 8)),
    sd = Math.sqrt(va),
    p = soft(eta),
    start = soft(m.beta[0]!),
    pull = eta - m.beta[0]!,
    slope = Math.abs(pull) < 1e-6 ? p * (1 - p) : (p - start) / pull;
  const used = KEYS.map((k, i) => ({ k, i })).filter(({ k }) => x[k] !== undefined && x[k] !== 0),
    share = rounded(
      used.map(({ i }) => v[i + 1]! * m.beta[i + 1]! * slope * 100),
      Math.round(p * 100) - Math.round(start * 100),
    );
  const contributions = used
    .map(({ k, i }, n): Contribution => ({
      key: k,
      label: FACTORS[k].label,
      value: x[k]!,
      points: share[n]!,
      learned: Math.sqrt(m.cov[i + 1]![i + 1]!) < FACTORS[k].sd * 0.75,
      ...(basis[k] !== undefined ? { basis: basis[k] } : {}),
    }))
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  const low = sigmoid(eta - 1.2816 * sd),
    high = sigmoid(eta + 1.2816 * sd);
  return {
    probability: p,
    low,
    high,
    start,
    contributions,
    missing: KEYS.filter((k) => x[k] === undefined && FACTORS[k].missing).map((k) => ({ key: k, label: FACTORS[k].label, hint: FACTORS[k].missing })),
    sample: m.n,
    reliability: m.n >= 40 && high - low < 0.35 ? 'bonne' : m.n >= 15 ? 'moyenne' : 'faible',
  };
}
export interface Quality {
  n: number;
  /** Écart quadratique moyen entre prévision et résultat : 0 est parfait. */ brier: number;
  /** Le même, en annonçant toujours le taux moyen. */ reference: number;
  /** Part de résultats bien annoncés, au seuil de 50 %. */ hits: number;
  bands: { from: number; to: number; n: number; announced: number; real: number }[];
}
/** Mesure honnête : chaque affaire close est prévue par un modèle qui ne l'a pas vue. */
export function measure(rows: Example[], baseRate = 0.3): Quality | null {
  if (rows.length < 8) return null;
  const take = rows.slice(-150),
    out = take.map((r, i) => ({
      p: predict(
        train(
          take.filter((_, j) => j !== i),
          baseRate,
        ),
        r.x,
      ).probability,
      y: r.won ? 1 : 0,
    })),
    won = take.filter((r) => r.won).length;
  const brier = out.reduce((n, o) => n + (o.p - o.y) ** 2, 0) / out.length,
    reference =
      take.reduce((n, r) => {
        const y = r.won ? 1 : 0,
          q = (won - y) / (take.length - 1);
        return n + (q - y) ** 2;
      }, 0) / take.length;
  const bands = [
    [0, 0.25],
    [0.25, 0.5],
    [0.5, 0.75],
    [0.75, 1.01],
  ].map(([from, to]) => {
    const g = out.filter((o) => o.p >= from! && o.p < to!);
    return {
      from: from!,
      to: Math.min(to!, 1),
      n: g.length,
      announced: g.reduce((n, o) => n + o.p, 0) / (g.length || 1),
      real: g.reduce((n, o) => n + o.y, 0) / (g.length || 1),
    };
  });
  return {
    n: out.length,
    brier,
    reference,
    hits: out.filter((o) => o.p >= 0.5 === (o.y === 1)).length / out.length,
    bands: bands.filter((b) => b.n),
  };
}

/* ---------- Des données aux critères ---------- */
/** Ce que l'on sait d'une affaire, close ou en cours. Une donnée absente reste absente : elle ne vaut pas zéro. */
export interface Deal {
  id: string;
  clientKey: string;
  sector: string | null;
  serviceType: string | null;
  amount: number | null;
  budget: number | null;
  on: string;
  won: boolean | null;
  coverage?: number | null;
  exposed?: number | null;
  references?: number | null;
  workdays?: number | null;
  audit?: number | null;
  incumbent?: 'nous' | 'concurrent' | 'aucun' | null;
  rivals?: number | null;
  relation?: number | null;
}
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** Critères centrés : 0 veut dire « ni favorable ni défavorable ». Les taux passés ne regardent que les affaires closes avant celle-ci. */
export function featuresOf(d: Deal, past: Deal[], baseRate: number): Features {
  const before = past.filter((p) => p.won !== null && p.id !== d.id && p.on < d.on),
    all = before.length,
    base = (before.filter((p) => p.won).length + baseRate * 4) / (all + 4);
  const rate = (list: Deal[], weight: number) => (list.filter((p) => p.won).length + base * weight) / (list.length + weight) - base;
  const same = before.filter((p) => p.clientKey === d.clientKey),
    size = d.budget ?? d.amount,
    wins = before
      .filter((p) => p.won && (p.budget ?? p.amount))
      .map((p) => (p.budget ?? p.amount)!)
      .sort((a, b) => a - b),
    usual = wins.length >= 3 ? wins[wins.length >> 1]! : null,
    x: Features = {};
  // Connaître un client chez qui l'on a toujours perdu n'est pas un atout : seule compte la part gagnée.
  x.client = same.length ? same.filter((p) => p.won).length / same.length : 0;
  x.historique_client = same.length ? clamp(rate(same, 1) * 2, -1.2, 1.4) : 0;
  if (d.sector)
    x.secteur = clamp(
      rate(
        before.filter((p) => p.sector === d.sector),
        3,
      ) * 3,
      -1.5,
      1.5,
    );
  if (d.serviceType)
    x.type_offre = clamp(
      rate(
        before.filter((p) => p.serviceType === d.serviceType),
        3,
      ) * 3,
      -1.5,
      1.5,
    );
  if (d.coverage != null) x.couverture = clamp((d.coverage - 0.6) / 0.2, -2.5, 2);
  if (d.exposed != null) x.eliminatoires = clamp(d.exposed, 0, 3);
  if (d.references != null) x.references = clamp(d.references, 0, 3) / 1.5 - 0.7;
  if (d.budget && d.amount) x.prix = clamp((d.amount / d.budget - 1) / 0.15, -2, 3);
  if (size && usual) x.taille = clamp(Math.abs(Math.log10(size / usual)) * 2, 0, 3);
  if (d.workdays != null) x.delai = clamp(Math.log2(Math.max(d.workdays, 1) / 20), -2, 1.5);
  if (d.audit != null) x.audit = clamp((d.audit - 70) / 15, -2.5, 2);
  if (d.incumbent) x.sortant = d.incumbent === 'nous' ? 1 : d.incumbent === 'concurrent' ? -0.8 : 0;
  if (d.rivals != null) x.concurrence = clamp((d.rivals - 3) / 2, -1.5, 2.5);
  if (d.relation != null) x.relation = clamp(d.relation - 1, -1, 2);
  return x;
}
/** Sur combien d'affaires closes repose chaque taux : un seul résultat ne dit presque rien, et cela se montre. */
export function basisOf(d: Deal, past: Deal[]): Partial<Record<FactorKey, number>> {
  const before = past.filter((p) => p.won !== null && p.id !== d.id && p.on < d.on),
    same = before.filter((p) => p.clientKey === d.clientKey).length;
  return {
    client: same,
    historique_client: same,
    ...(d.sector ? { secteur: before.filter((p) => p.sector === d.sector).length } : {}),
    ...(d.serviceType ? { type_offre: before.filter((p) => p.serviceType === d.serviceType).length } : {}),
  };
}
