/** Rapprochement entre les exigences d'un client et ce que l'entreprise sait faire : preuves citées, niveaux, écarts. Calcul pur, sans modèle d'IA. */
import { round } from '@shared/format.ts';
import type { CoverageLevel, CoveredRequirement, RequirementGap } from '@shared/offers.ts';
import { cosine, isBlank, type Vector } from './semantic.ts';
import { containment, stems, truncate } from './text.ts';

export interface Requirement { id: string; code: string; title: string; statement: string; category: string; obligation: string; priority: string; topics: string[]; vector: Vector }
export interface Proof { ref: string; place: string; page: number | null; text: string; source: 'pdf' | 'fiche'; vector: Vector; stems: Set<string>; topics: string[] }
/** Rubriques où une offre décrit la situation du client avant elle : ce ne sont pas des preuves de savoir-faire. */
const BEFORE = /sollicite|probl[ée]matique|vous reconna|sympt[oô]me|situations? de d[ée]part|constats? fr[ée]quent/i;
/** Un passage prouve quelque chose s'il décrit une prestation : ni une situation subie, ni un en-tête de page, ni un titre seul. */
export const isEvidence = (place: string | null, text: string): boolean => !BEFORE.test(place ?? '') && text.trim().length >= 32 && !/^[^.;:!?]{0,80}\|[^.;:!?|]{0,80}$/.test(text.trim());
export const WORDS = 0.35, TOPIC = 0.12;
/** Seuils réglés en relisant des couples exigence et preuve : au-dessus du premier, neuf preuves sur dix répondent ; entre les deux, un peu plus d'une sur deux. */
export const COVERED = 0.86, PARTIAL = 0.7;
/** `best` : la meilleure preuve trouvée dans tout le catalogue. Une preuve nettement plus faible que la meilleure n'est au mieux qu'une approche. */
export const levelOf = (score: number, best = score): CoverageLevel | null => (score >= COVERED && score >= best * 0.8 ? 'couverte' : score >= PARTIAL && score >= best * 0.65 ? 'partielle' : null);
const own = new WeakMap<Requirement, string[]>();
const words = (r: Requirement) => own.get(r) ?? own.set(r, stems(`${r.title} ${r.statement}`)).get(r)!;
/** Force d'une preuve : proximité de sens, mots repris, sujet partagé. */
export function strength(r: Requirement, p: Proof): number {
  const near = isBlank(r.vector) || isBlank(p.vector) ? 0 : Math.max(cosine(r.vector, p.vector), 0), shared = r.topics.length && p.topics.length ? r.topics.slice(0, 3).filter((t) => p.topics.includes(t)).length / Math.min(r.topics.length, 3) : 0;
  // Une réalisation passée appuie une réponse ; elle ne vaut pas une prestation décrite.
  return (near + containment(words(r), p.stems) * WORDS + shared * TOPIC) * (p.ref.startsWith('fiche/cases') ? 0.85 : 1);
}
export const weightOf = (r: { obligation: string; priority?: string }): number => (r.obligation === 'obligatoire' ? 3 : r.obligation === 'souhaite' ? 1.5 : 1) * (r.priority === 'P1' ? 1.5 : 1);
export interface OfferSide { offerId: string; proofs: Proof[]; topics: Set<string>; serviceTypes: string[]; sectors: string[] }
export interface OfferMatch { offerId: string; score: number; covered: CoveredRequirement[]; gaps: RequirementGap[]; reasons: string[]; domain: number }
const excerpt = (r: Requirement, text: string): string => { const s = text.split(/(?<=[.!?;])\s+|\n/).map((x) => x.trim()).filter((x) => x.length > 12), w = words(r); return truncate(s.map((x) => [x, containment(w, new Set(stems(x)))] as const).sort((a, b) => b[1] - a[1])[0]?.[0] ?? text, 260); };
const brief = (r: Requirement): RequirementGap => ({ findingId: r.id, code: r.code, title: r.title, obligation: r.obligation });

type Top = { score: number; proof: Proof | null };
/** Compare toutes les offres à toutes les exigences. Chacune n'est jugée que sur son domaine : une offre de sécurité ne perd rien à ne pas parler de formation. */
export function matchOffers(sides: OfferSide[], all: Requirement[], ctx: { serviceType: string; sector: string | null }): OfferMatch[] {
  const tops = sides.map((o) => all.map((r): Top => { let score = 0, proof: Proof | null = null; for (const p of o.proofs) { const s = strength(r, p); if (s > score) { score = s; proof = p; } } return { score, proof }; })), best = all.map((_, i) => Math.max(0, ...tops.map((t) => t[i]!.score)));
  return sides.map((o, k) => judge(o, all, tops[k]!, best, ctx));
}
function judge(o: OfferSide, all: Requirement[], tops: Top[], bests: number[], ctx: { serviceType: string; sector: string | null }): OfferMatch {
  const covered: CoveredRequirement[] = [], gaps: RequirementGap[] = [], total = all.reduce((n, r) => n + weightOf(r), 0) || 1;
  let got = 0, domain = 0, size = 0;
  for (const [i, r] of all.entries()) {
    const { score: top, proof: best } = tops[i]!, level = levelOf(top, bests[i]!), mine = !!level || r.topics.slice(0, 2).some((t) => o.topics.has(t)), w = weightOf(r);
    if (mine) { domain += w; size++; }
    if (level && best) { got += level === 'couverte' ? w : w / 2; covered.push({ ...brief(r), level, near: round(top, 2), evidence: { place: best.place, page: best.page, excerpt: excerpt(r, best.text), source: best.source } }); } else if (mine) gaps.push(brief(r));
  }
  // Une seule exigence couverte sur une ne vaut pas dix sur dix : le dénominateur garde une réserve.
  const depth = got / (domain + 5), reach = Math.min(1, got / total / 0.3), type = !o.serviceTypes.length || o.serviceTypes.includes(ctx.serviceType), sector = !!ctx.sector && o.sectors.some((s) => s.toLowerCase() === ctx.sector!.toLowerCase());
  const full = covered.filter((c) => c.level === 'couverte').length, must = covered.filter((c) => c.obligation === 'obligatoire').length, inPdf = covered.filter((c) => c.evidence.source === 'pdf').length;
  const reasons = [`${full} exigence${full > 1 ? 's' : ''} couverte${full > 1 ? 's' : ''} et ${covered.length - full} approchée${covered.length - full > 1 ? 's' : ''}, sur ${size} de son domaine`, ...(must ? [`dont ${must} obligatoire${must > 1 ? 's' : ''}`] : []), ...(inPdf ? [`${inPdf} preuve${inPdf > 1 ? 's' : ''} tirée${inPdf > 1 ? 's' : ''} du PDF de référence`] : []), type ? 'adaptée à ce type de prestation' : 'conçue pour un autre type de prestation', ...(sector ? ['éprouvée dans ce secteur'] : [])];
  return { offerId: o.offerId, score: Math.round(100 * Math.min(1, depth * 0.35 + reach * 0.5 + (type ? 0.1 : 0) + (sector ? 0.05 : 0))), covered: covered.sort((a, b) => Number(b.obligation === 'obligatoire') - Number(a.obligation === 'obligatoire') || b.near - a.near), gaps: gaps.sort((a, b) => Number(b.obligation === 'obligatoire') - Number(a.obligation === 'obligatoire')), reasons, domain: size };
}
