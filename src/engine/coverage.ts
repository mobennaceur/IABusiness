/** Rapprochement entre les exigences d'un client et ce que l'entreprise sait faire : preuves citées, niveaux, écarts. Calcul pur, sans modèle d'IA. */
import { round } from '@shared/format.ts';
import type { CoverageLevel, CoveredRequirement, RequirementGap, Verdict } from '@shared/offers.ts';
import { durations } from './analysis/values.ts';
import { facetsOf, readAgainst, type Facets, type Reading } from './facets.ts';
import { cosine, isBlank, type Vector } from './semantic.ts';
import { containment, normalize, stems, truncate } from './text.ts';

export interface Requirement {
  id: string;
  code: string;
  title: string;
  statement: string;
  category: string;
  obligation: string;
  priority: string;
  topics: string[];
  vector: Vector;
  /** Certifications et technologies nommées par le client. */ certifications?: string[];
  technologies?: string[];
  /** Nom du client : ses mots ne sont pas des demandes. */ client?: string;
}
export interface Proof {
  ref: string;
  place: string;
  page: number | null;
  text: string;
  source: 'pdf' | 'fiche';
  vector: Vector;
  stems: Set<string>;
  topics: string[];
  certifications?: string[];
}
/** Niveau de service demandé, face à celui que l'offre écrit. */
export interface Pledge {
  verdict: Verdict;
  what: string;
  asked: string;
  best: string | null;
  evidence: CoveredRequirement['evidence'] | null;
}
/** Rubriques où une offre décrit la situation du client avant elle : ce ne sont pas des preuves de savoir-faire. */
const BEFORE = /sollicite|probl[ée]matique|vous reconna|sympt[oô]me|situations? de d[ée]part|constats? fr[ée]quent/i;
/** Un passage prouve quelque chose s'il décrit une prestation : ni une situation subie, ni un en-tête de page, ni un titre seul. */
export const isEvidence = (place: string | null, text: string): boolean =>
  !BEFORE.test(place ?? '') && text.trim().length >= 32 && !/^[^.;:!?]{0,80}\|[^.;:!?|]{0,80}$/.test(text.trim());
export const WORDS = 0.35,
  TOPIC = 0.12;
/** Seuils réglés en relisant des couples exigence et preuve : au-dessus du premier, neuf preuves sur dix répondent ; entre les deux, un peu plus d'une sur deux. */
export const COVERED = 0.86,
  PARTIAL = 0.7;
/** Un peu moins proche, mais chaque part de la demande se lit dans le passage : la preuve est complète. */
const CONFIRMED = 0.72;
/** `best` : la meilleure preuve trouvée dans tout le catalogue. Une preuve nettement plus faible que la meilleure n'est au mieux qu'une approche. */
export const levelOf = (score: number, best = score): CoverageLevel | null =>
  score >= COVERED && score >= best * 0.8 ? 'couverte' : score >= PARTIAL && score >= best * 0.65 ? 'partielle' : null;
const own = new WeakMap<Requirement, string[]>();
const words = (r: Requirement) => own.get(r) ?? own.set(r, stems(`${r.title} ${r.statement}`)).get(r)!;
const asked = new WeakMap<Requirement, Facets>(),
  norms = new WeakMap<Proof, string>(),
  partsOf = (r: Requirement) => asked.get(r) ?? asked.set(r, facetsOf(r.title, r.client)).get(r)!;
/** Ce que le passage dit de chaque part de l'exigence. */
const reading = (r: Requirement, p: Proof): Reading =>
  readAgainst(partsOf(r), { norm: norms.get(p) ?? norms.set(p, normalize(p.text)).get(p)!, stems: p.stems });
const readingOf = (r: Requirement, text: string): Reading => readAgainst(partsOf(r), { norm: normalize(text), stems: new Set(stems(text)) });
/** Force d'une preuve : proximité de sens, mots repris, sujet partagé. */
export function strength(r: Requirement, p: Proof): number {
  const near = isBlank(r.vector) || isBlank(p.vector) ? 0 : Math.max(cosine(r.vector, p.vector), 0),
    shared = r.topics.length && p.topics.length ? r.topics.slice(0, 3).filter((t) => p.topics.includes(t)).length / Math.min(r.topics.length, 3) : 0;
  // Une réalisation passée appuie une réponse ; elle ne vaut pas une prestation décrite.
  return (near + containment(words(r), p.stems) * WORDS + shared * TOPIC) * (p.ref.startsWith('fiche/cases') ? 0.85 : 1);
}
export const weightOf = (r: { obligation: string; priority?: string }): number =>
  (r.obligation === 'obligatoire' ? 3 : r.obligation === 'souhaite' ? 1.5 : 1) * (r.priority === 'P1' ? 1.5 : 1);
export interface OfferSide {
  offerId: string;
  proofs: Proof[];
  topics: Set<string>;
  serviceTypes: string[];
  sectors: string[];
  /** Technologies citées quelque part dans l'offre. */ technologies?: Set<string>;
}
export interface Context {
  serviceType: string;
  sector: string | null;
  /** Verdict sur un engagement chiffré ; nul quand l'exigence n'en porte pas. */ pledge?(offerId: string, r: Requirement): Pledge | null;
}
export interface OfferMatch {
  offerId: string;
  score: number;
  covered: CoveredRequirement[];
  gaps: RequirementGap[];
  reasons: string[];
  domain: number;
}
/** La phrase qui répond au plus de parts ; sa voisine s'ajoute quand elle complète la réponse. L'extrait reste d'un seul tenant : il se retrouve dans le PDF. */
function excerpt(r: Requirement, text: string): string {
  const s = text
      .split(/(?<=[.!?;])\s+|\n/)
      .map((x) => x.trim())
      .filter((x) => x.length > 12),
    w = words(r);
  if (s.length < 2) return truncate(s[0] ?? text, 260);
  // Un intitulé seul (« Prise en charge. ») ne dit rien : il se lit avec la phrase qui le suit.
  if (s[0]!.length < 40 && text.includes(`${s[0]} ${s[1]}`) && `${s[0]} ${s[1]}`.length <= 260) s.splice(0, 2, `${s[0]} ${s[1]}`);
  if (s.length < 2) return truncate(s[0]!, 260);
  const rate = (x: string) => {
      const g = readingOf(r, x);
      return g.share * 2 + g.found * 0.5 + containment(w, new Set(stems(x)));
    },
    top = s.map((x, i) => ({ x, i, n: rate(x) })).sort((a, b) => b.n - a.n)[0]!,
    left = readingOf(r, top.x).missing.length;
  const pair = left
    ? [
        [top.i - 1, top.i],
        [top.i, top.i + 1],
      ]
        .filter(([a, b]) => s[a!] && s[b!])
        .map(([a, b]) => `${s[a!]} ${s[b!]}`)
        .find((x) => x.length <= 260 && text.includes(x) && readingOf(r, x).missing.length < left)
    : undefined;
  return truncate(pair ?? top.x, 260);
}
const brief = (r: Requirement): RequirementGap => ({ findingId: r.id, code: r.code, title: r.title, obligation: r.obligation });

type Top = { score: number; proof: Proof | null };
/** Compare toutes les offres à toutes les exigences. Chacune n'est jugée que sur son domaine : une offre de sécurité ne perd rien à ne pas parler de formation. */
export function matchOffers(sides: OfferSide[], all: Requirement[], ctx: Context): OfferMatch[] {
  // Une certification ne se démontre que par un passage qui la nomme, si proche soit le reste.
  const speaks = (r: Requirement, p: Proof) =>
    !r.certifications?.length ||
    (r.certifications.some((c) => p.certifications?.includes(c)) &&
      (held(r) ? p.ref !== 'fiche/competences' && ofBody(r, p) : r.category === 'competence' || p.ref !== 'fiche/competences'));
  // Une preuve partage avec l'exigence un sujet, ou un mot que le catalogue n'emploie pas partout. « Rester utilisable sur téléphone » n'est pas prouvé par une liste de fonctions.
  const pool = sides.flatMap((o) => o.proofs),
    seen = new Map<string, number>();
  for (const p of pool) for (const w of p.stems) seen.set(w, (seen.get(w) ?? 0) + 1);
  const common = Math.max(3, pool.length * 0.12),
    telling = (r: Requirement, p: Proof) =>
      r.topics.some((t) => p.topics.includes(t)) || words(r).some((w) => p.stems.has(w) && (seen.get(w) ?? 0) <= common);
  const tops = sides.map((o) =>
      all.map((r): Top => {
        let score = 0,
          lead = 0,
          proof: Proof | null = null;
        for (const p of o.proofs) {
          if (!speaks(r, p) || !telling(r, p)) continue;
          const s = strength(r, p);
          if (s < PARTIAL) {
            if (s > score && !proof) score = s;
            continue;
          }
          const said = reading(r, p),
            rank = said.touched ? s + 0.3 * said.share : 0;
          if (rank > lead) {
            lead = rank;
            score = s;
            proof = p;
          }
        }
        return { score, proof };
      }),
    ),
    best = all.map((_, i) => Math.max(0, ...tops.map((t) => t[i]!.score)));
  return sides.map((o, k) => judge(o, all, tops[k]!, best, ctx));
}
/** Une société, un hébergeur ou une plateforme se certifie ; deux auditeurs certifiés n'y changent rien. */
const PERSON =
    /(?<![a-z])(?:auditeurs?|consultants?|ingenieurs?|experts?|delegues?|chefs? de projet|architectes?|administrateurs?|intervenants?|profils?|collaborateurs?|personnes?|developpeurs?)(?![a-z])/,
  BODY =
    /(?<![a-z])(?:hebergeurs?|hebergement|prestataires?|titulaires?|candidats?|soumissionnaires?|societes?|entreprises?|cabinets?|plateformes?|solution|centres? de donnees|datacenters?)(?![a-z])/;
const held = (r: Requirement) => {
  const t = normalize(r.title);
  return BODY.test(t) && !PERSON.test(t);
};
/** La phrase qui nomme la certification parle de la société, pas des personnes. */
const ofBody = (r: Requirement, p: Proof) =>
  p.text.split(/(?<=[.;!?])\s+|\n/).some((x) => {
    const n = normalize(x);
    return (
      !PERSON.test(n) &&
      r.certifications!.some((c) =>
        n.includes(
          normalize(c)
            .split(/[\s/]+/)
            .at(-1)!,
        ),
      )
    );
  });
/** Dire qu'on aide un client à se certifier n'est pas dire qu'on l'est. */
const HOLDS = /\b(?:certifie|habilite|agree|qualifie|labellise|titulaire|detien|dispos)/;
/** Ce qui retient une preuve : certification manquante ou seulement évoquée, technologie absente de l'offre, part de la demande dont le passage ne dit rien. */
function reserve(o: OfferSide, r: Requirement, p: Proof): string | null {
  const absent = (r.certifications ?? []).filter((c) => !p.certifications?.includes(c));
  if (absent.length) return `${absent.join(', ')} non cité`;
  if (r.certifications?.length && !HOLDS.test(normalize(p.text))) return 'Certification évoquée, sans dire que nous la détenons';
  const known = o.technologies,
    far = known ? (r.technologies ?? []).filter((t) => !known.has(t)) : [];
  if (far.length) return `${far.slice(0, 3).join(', ')} : absent de cette offre`;
  const { missing } = reading(r, p);
  return missing.length ? `Reste à prouver : ${truncate(missing.slice(0, 3).join(' ; '), 120)}` : null;
}
function judge(o: OfferSide, all: Requirement[], tops: Top[], bests: number[], ctx: Context): OfferMatch {
  const covered: CoveredRequirement[] = [],
    gaps: RequirementGap[] = [],
    total = all.reduce((n, r) => n + weightOf(r), 0) || 1;
  let got = 0,
    domain = 0,
    size = 0;
  for (const [i, r] of all.entries()) {
    const { score: top, proof: best } = tops[i]!,
      near = levelOf(top, bests[i]!),
      pledge = ctx.pledge?.(o.offerId, r) ?? null,
      mine = !!near || (!!pledge && pledge.verdict !== 'non_documente') || r.topics.slice(0, 2).some((t) => o.topics.has(t)),
      w = weightOf(r);
    let level = near,
      note: string | null = null,
      evidence = best && { place: best.place, page: best.page, excerpt: excerpt(r, best.text), source: best.source };
    // Un engagement chiffré se juge sur le chiffre : un texte voisin qui promet moins est une preuve contraire.
    if (pledge?.verdict === 'insuffisant') {
      level = null;
      note = `${pledge.what} : le client demande ${pledge.asked}, cette offre va au mieux à ${pledge.best}`;
    } else if (pledge?.verdict === 'tenu' && pledge.evidence) {
      level = 'couverte';
      evidence = pledge.evidence;
    } else if (pledge && level) {
      level = 'partielle';
      note = `${pledge.what} : le client demande ${pledge.asked}, ${pledge.verdict === 'a_verifier' ? `cette offre écrit ${pledge.best} sur une autre base de calcul` : best && durations(normalize(best.text)).length ? 'le délai écrit dans cette offre vise un autre cas' : 'niveau non chiffré dans cette offre'}`;
    } else if (level && best) {
      note = reserve(o, r, best);
      if (note) level = 'partielle';
      else if (level === 'partielle') {
        if (top >= CONFIRMED && reading(r, best).found >= 2) level = 'couverte';
        else note = 'Passage proche, à confirmer à la lecture';
      }
    }
    if (mine) {
      domain += w;
      size++;
    }
    if (level && evidence) {
      got += level === 'couverte' ? w : w / 2;
      covered.push({ ...brief(r), level, near: round(top, 2), evidence, ...(note ? { note } : {}) });
    } else if (mine) gaps.push({ ...brief(r), ...(note ? { note } : {}) });
  }
  // Une seule exigence couverte sur une ne vaut pas dix sur dix : le dénominateur garde une réserve.
  const depth = got / (domain + 5),
    reach = Math.min(1, got / total / 0.3),
    type = !o.serviceTypes.length || o.serviceTypes.includes(ctx.serviceType),
    sector = !!ctx.sector && o.sectors.some((s) => s.toLowerCase() === ctx.sector!.toLowerCase());
  const full = covered.filter((c) => c.level === 'couverte').length,
    must = covered.filter((c) => c.obligation === 'obligatoire').length,
    inPdf = covered.filter((c) => c.evidence.source === 'pdf').length;
  const reasons = [
    `${full} exigence${full > 1 ? 's' : ''} couverte${full > 1 ? 's' : ''} et ${covered.length - full} approchée${covered.length - full > 1 ? 's' : ''}, sur ${size} de son domaine`,
    ...(must ? [`dont ${must} obligatoire${must > 1 ? 's' : ''}`] : []),
    ...(inPdf ? [`${inPdf} preuve${inPdf > 1 ? 's' : ''} tirée${inPdf > 1 ? 's' : ''} du PDF de référence`] : []),
    type ? 'adaptée à ce type de prestation' : 'conçue pour un autre type de prestation',
    ...(sector ? ['éprouvée dans ce secteur'] : []),
  ];
  return {
    offerId: o.offerId,
    score: Math.round(100 * Math.min(1, depth * 0.35 + reach * 0.5 + (type ? 0.1 : 0) + (sector ? 0.05 : 0))),
    covered: covered.sort((a, b) => Number(b.obligation === 'obligatoire') - Number(a.obligation === 'obligatoire') || b.near - a.near),
    gaps: gaps.sort((a, b) => Number(b.obligation === 'obligatoire') - Number(a.obligation === 'obligatoire')),
    reasons,
    domain: size,
  };
}
