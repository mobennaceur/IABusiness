/** Dispersion d'un chiffrage : tirages sur des lois triangulaires, pour situer la charge retenue entre le probable et le prudent. */
export interface Range {
  low: number;
  likely: number;
  high: number;
}
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export interface Simulation {
  p10: number;
  p50: number;
  p80: number;
  p90: number;
  mean: number;
  bins: { from: number; to: number; n: number }[];
}
/** Germe fixe : le même chiffrage donne toujours le même résultat. `correlation` traduit des aléas communs à toutes les lignes. */
export function simulate(ranges: Range[], runs = 4000, correlation = 0.35, seed = 20270101): Simulation | null {
  const rs = ranges.filter((r) => r.likely > 0);
  if (!rs.length) return null;
  const rand = rng(seed),
    out = new Float64Array(runs),
    k = Math.sqrt(correlation),
    q = Math.sqrt(1 - correlation);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const phi = (z: number) => {
    const t = 1 / (1 + 0.2316419 * Math.abs(z)),
      d = 0.3989423 * Math.exp((-z * z) / 2),
      p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z > 0 ? 1 - p : p;
  };
  for (let i = 0; i < runs; i++) {
    const common = normal();
    let sum = 0;
    for (const { low, likely, high } of rs) {
      const u = phi(k * common + q * normal()),
        span = high - low,
        c = span > 0 ? (likely - low) / span : 0;
      sum += span <= 0 ? likely : u < c ? low + Math.sqrt(u * span * (likely - low)) : high - Math.sqrt((1 - u) * span * (high - likely));
    }
    out[i] = sum;
  }
  out.sort();
  const at = (p: number) => out[Math.min(runs - 1, Math.floor(p * runs))]!,
    min = at(0.005),
    max = at(0.995),
    step = (max - min) / 24 || 1;
  const bins = Array.from({ length: 24 }, (_, i) => ({ from: min + i * step, to: min + (i + 1) * step, n: 0 }));
  for (const v of out) bins[Math.max(0, Math.min(23, Math.floor((v - min) / step)))]!.n++;
  return { p10: at(0.1), p50: at(0.5), p80: at(0.8), p90: at(0.9), mean: out.reduce((a, b) => a + b, 0) / runs, bins };
}
