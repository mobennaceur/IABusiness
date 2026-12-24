/** Rapprochement entre une mission et des profils. Score pondéré, chaque critère porte son explication ; rien n'est masqué dans un total. */
import { AVAILABILITIES, MATCH_CRITERIA, SENIORITIES, type Availability, type MatchCriterion, type Seniority } from '@shared/domain.ts';
import { businessDaysBetween, formatDay, type Day } from '@shared/dates.ts';
import { euros, listFr } from '@shared/format.ts';
import { bareSkill } from './missions.ts';
import { containment, jaccard, matcher, normalize, stems } from './text.ts';

export interface SkillNeed {
  name: string;
  required: boolean;
  weight?: number;
}
export interface MissionNeed {
  title: string;
  context: string;
  skills: SkillNeed[];
  functionalSkills: string[];
  seniority: Seniority | null;
  minYears: number | null;
  certifications: string[];
  languages: { name: string; level?: string }[];
  city: string | null;
  remotePolicy: string | null;
  startOn: Day | null;
  durationMonths: number | null;
  rateCeiling: number | null;
}
export interface Candidate {
  id: string;
  firstName: string;
  lastName: string;
  title: string;
  seniority: Seniority;
  years: number;
  city: string | null;
  mobility: string[];
  remote: boolean;
  dailyRate: number | null;
  languages: { name: string; level: string }[];
  certifications: string[];
  skills: { name: string; years?: number; level?: number }[];
  experiences: { role: string; sector: string; client?: string; months: number; description: string; skills?: string[] }[];
  availability: Availability;
  availableFrom: Day | null;
}
export interface CriterionScore {
  criterion: MatchCriterion;
  score: number;
  weight: number;
  detail: string;
}
export interface MatchResult {
  candidateId: string;
  score: number;
  breakdown: CriterionScore[];
  strengths: string[];
  gaps: string[];
  matched: string[];
  missing: string[];
  relevant: string[];
  rateGap: number | null;
  warnings: string[];
}
export type Weights = Record<MatchCriterion, number>;
export const DEFAULT_WEIGHTS: Weights = Object.fromEntries(Object.entries(MATCH_CRITERIA).map(([k, v]) => [k, v.weight])) as Weights;

/** Équivalences et proximités : un terme voisin compte partiellement, et l'écart est dit. */
const ALIASES: string[][] = [
  ['kubernetes', 'k8s', 'eks', 'aks', 'gke'],
  ['aws', 'amazon web services'],
  ['azure', 'microsoft azure'],
  ['gitlab ci', 'gitlab', 'gitlab-ci', 'gitlab ci/cd', 'ci/cd gitlab'],
  ['postgresql', 'postgres'],
  ['oracle database', 'oracle', 'oracle db'],
  ['.net', 'c#', 'dotnet', 'c# .net', '.net c#'],
  ['vmware', 'vsphere', 'vmware vsphere', 'esxi'],
  ['javascript', 'js'],
  ['typescript', 'ts'],
  ['react', 'reactjs', 'react.js'],
  ['node.js', 'nodejs', 'node'],
  ['power bi', 'powerbi'],
  ['argocd', 'argo cd'],
  ['securite cloud', 'cloud security'],
  ['architecture reseau', 'reseau', 'reseaux'],
];
const NEAR: string[][] = [
  ['kubernetes', 'openshift'],
  ['terraform', 'ansible', 'pulumi', 'cloudformation'],
  ['gitlab ci', 'jenkins', 'github actions', 'azure devops'],
  ['aws', 'azure', 'oci', 'google cloud'],
  ['prometheus', 'grafana', 'datadog', 'dynatrace'],
  ['react', 'angular', 'vue'],
  ['oracle database', 'postgresql', 'sql server'],
  ['vmware', 'proxmox', 'hyper-v'],
  ['databricks', 'snowflake', 'spark'],
  ['typescript', 'javascript'],
  ['react', 'react native'],
  ['java', 'kotlin'],
];
/** Une compétence plus large comprend l'autre : qui développe en TypeScript connaît JavaScript, l'inverse n'est pas acquis. */
const COVERS: Record<string, string[]> = { typescript: ['javascript'] };
/** Mots trop généraux pour rapprocher deux compétences à eux seuls. */
const COMMON = new Set([
  'cloud',
  'service',
  'services',
  'data',
  'base',
  'bases',
  'donnees',
  'web',
  'gestion',
  'projet',
  'management',
  'architecture',
  'architecte',
  'securite',
  'reseau',
  'reseaux',
  'systeme',
  'systemes',
  'server',
  'native',
  'platform',
  'plateforme',
  'administration',
  'developpement',
  'outil',
  'outils',
  'de',
  'et',
  'du',
  'des',
  'la',
  'le',
]);
const tokens = (s: string) => new Set(s.split(/[^a-z0-9+#.]+/).filter((x) => x && !/^\d+(?:\.\d+)*[a-z]?$/.test(x)));
const canon = (s: string): string => {
  const n = normalize(bareSkill(s));
  return ALIASES.find((a) => a.includes(n))?.[0] ?? n;
};
/** Mots d'activité : « développement Java » demande Java, « administration Linux » demande Linux. */
const ACTIVITY = new Set([
  'developpement',
  'developpeur',
  'administration',
  'administrateur',
  'programmation',
  'integration',
  'exploitation',
  'conception',
  'ingenierie',
  'gestion',
  'outil',
  'outils',
  'cloud',
  'base',
  'bases',
  'donnees',
  'database',
  'production',
  'scripting',
  'scripts',
  'script',
  'microsoft',
  'apache',
  'google',
  'de',
  'du',
  'des',
  'la',
  'le',
  'et',
  'en',
  'sur',
]);
export function skillFit(need: string, owned: string[]): { score: number; via?: string } {
  // « Java/J2EE » : l'un ou l'autre suffit, sauf si l'ensemble est lui-même le nom d'une compétence (« CI/CD »).
  const plain =
    bareSkill(need)
      .replace(/\s*\([^)]*\)/g, '')
      .trim() || need;
  if (plain !== bareSkill(need)) return skillFit(plain, owned);
  const forms = bareSkill(need)
    .split(/\s?\/\s?|\s+ou\s+/)
    .filter((x) => x.trim().length > 2);
  if (forms.length > 1 && !owned.some((o) => canon(o) === canon(need)))
    return forms.map((x) => skillFit(x, owned)).reduce((a, b) => (b.score > a.score ? b : a));
  const n = canon(need),
    mine = owned.map((o) => ({ o, c: canon(o) }));
  if (mine.some((m) => m.c === n)) return { score: 1 };
  const wide = mine.find((m) => COVERS[m.c]?.includes(n));
  if (wide) return { score: 0.9, via: wide.o };
  // Comparaison mot à mot : « Java » n'est pas dans « JavaScript ». Une compétence plus précise que la demande la couvre ; une compétence plus générale reste à vérifier.
  const all0 = tokens(n),
    core0 = new Set([...all0].filter((x) => !ACTIVITY.has(x))),
    need0 = core0.size && [...core0].some((x) => !COMMON.has(x)) ? core0 : all0,
    known = (a: Set<string>, b: Set<string>) => [...a].every((x) => b.has(x)) && [...a].some((x) => !COMMON.has(x)),
    pair = (c: string) => NEAR.some((g) => g.includes(n) && g.includes(c));
  const finer = need0.size ? mine.find((m) => !pair(m.c) && known(need0, tokens(m.c))) : undefined;
  if (finer) return { score: 0.9, via: finer.o };
  const broader = mine.find((m) => {
    const t = tokens(m.c);
    return t.size > 0 && known(t, need0);
  });
  if (broader) return { score: 0.45, via: broader.o };
  const groups = NEAR.filter((g) => g.includes(n)),
    near = mine.find((m) => groups.some((g) => g.includes(m.c)));
  return near ? { score: 0.45, via: near.o } : { score: 0 };
}
const LEVELS: Seniority[] = ['junior', 'confirme', 'senior', 'expert'];
const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** Une compétence obligatoire absente, ou seulement approchée, ne se compense pas par un bon tarif : elle plafonne le score. */
const CAPS = [60, 45, 30],
  NEAR_CAP = 70;
/** Ni un démarrage manqué de plus de deux mois, ni un TJM dépassant le plafond de plus de 20 % : le client écarterait le profil. */
const LATE_CAP = 60,
  RATE_CAP = 60;

export function match(m: MissionNeed, c: Candidate, weights: Weights, now: Day): MatchResult {
  const strengths: string[] = [],
    gaps: string[] = [],
    warnings: string[] = [],
    parts: CriterionScore[] = [],
    matched: string[] = [],
    missing: string[] = [];
  let cap = 100,
    why = '';
  const limit = (max: number, reason: string) => {
    if (max < cap) {
      cap = max;
      why = reason;
    }
  };
  const add = (criterion: MatchCriterion, score: number, detail: string) =>
    parts.push({ criterion, score: clamp(score), weight: weights[criterion] ?? 0, detail });
  const owned = c.skills.map((s) => s.name).concat(c.experiences.flatMap((e) => e.skills ?? []));

  if (m.skills.length) {
    let sum = 0,
      max = 0;
    const near: string[] = [],
      absent: string[] = [],
      close: string[] = [];
    for (const s of m.skills) {
      const w = (s.weight ?? 1) * (s.required ? 2 : 1),
        f = skillFit(s.name, owned),
        known = c.skills.find((k) => canon(k.name) === canon(s.name));
      const depth = f.score === 1 && known?.years !== undefined ? clamp(0.7 + known.years * 0.075) : f.score;
      sum += w * depth;
      max += w;
      if (f.score >= 0.9) matched.push(s.name);
      else {
        if (f.via) near.push(`${s.name} (pratique ${f.via})`);
        else missing.push(s.name);
        if (s.required) {
          if (f.via) {
            close.push(s.name);
            gaps.push(`${s.name} : pratique proche avec ${f.via}, à vérifier`);
          } else absent.push(s.name);
        }
      }
    }
    if (close.length) {
      cap = NEAR_CAP;
      why = `${listFr(close)} ${close.length > 1 ? 'ne sont couverts' : 'n’est couvert'} que par une pratique proche`;
    }
    if (absent.length) {
      cap = CAPS[Math.min(absent.length, CAPS.length) - 1]!;
      why = absent.length > 1 ? 'plusieurs compétences obligatoires manquent' : 'une compétence obligatoire manque';
      gaps.unshift(absent.length > 1 ? `Compétences obligatoires absentes : ${listFr(absent)}` : `Compétence obligatoire absente : ${absent[0]}`);
    }
    add(
      'competences',
      sum / max,
      `${matched.length} sur ${m.skills.length} compétences${matched.length ? ` : ${listFr(matched)}` : ''}${near.length ? `. Proches : ${listFr(near)}` : ''}${missing.length ? `. Absentes : ${listFr(missing)}` : ''}`,
    );
    const req = m.skills.filter((s) => s.required);
    if (req.length && req.every((s) => matched.includes(s.name)))
      strengths.push(`Toutes les compétences obligatoires : ${listFr(req.map((s) => s.name))}`);
  } else add('competences', 0.5, 'Aucune compétence renseignée sur la mission');

  const needText = new Set(stems(`${m.title} ${m.context} ${m.functionalSkills.join(' ')}`)),
    sectorNeed = normalize(`${m.context} ${m.functionalSkills.join(' ')}`);
  const exps = c.experiences
    .map((e) => {
      const sector = e.sector && sectorNeed.includes(normalize(e.sector).slice(0, 6)) ? 0.35 : 0,
        close = containment(stems(`${e.role} ${e.description}`), needText),
        tech = m.skills.length
          ? m.skills.filter((s) => skillFit(s.name, e.skills ?? []).score >= 0.9 || matcher(normalize(s.name)).test(normalize(e.description)))
              .length / m.skills.length
          : 0;
      return { e, s: clamp(sector + close * 0.7 + tech * 0.55 + Math.min(0.1, e.months / 240)), sector: sector > 0 };
    })
    .sort((a, b) => b.s - a.s);
  const relevant = exps
    .filter((x) => x.s > 0.3)
    .slice(0, 3)
    .map((x) => `${x.e.role}, ${x.e.sector.toLowerCase()} (${x.e.months} mois)`);
  add(
    'experiences',
    exps.length ? exps[0]!.s * 0.7 + (exps[1]?.s ?? 0) * 0.3 : 0,
    relevant.length
      ? `Proches du besoin : ${relevant.join(' ; ')}`
      : exps.length
        ? 'Aucune expérience proche identifiée'
        : 'Aucune expérience renseignée sur ce profil',
  );
  if (exps[0] && exps[0].s > 0.6) strengths.push(`Expérience directement comparable : ${relevant[0]}`);
  if (/bancaire|banque|sante|assurance|transport|industrie|public/.test(sectorNeed)) {
    if (exps.some((x) => x.sector)) strengths.push(`Connaît le secteur : ${exps.find((x) => x.sector)!.e.sector.toLowerCase()}`);
    else gaps.push('Pas d’expérience identifiée dans le secteur du client');
  }

  if (m.minYears !== null || m.seniority) {
    const y = m.minYears === null ? 1 : c.years >= m.minYears ? 1 : c.years / m.minYears,
      l = m.seniority ? LEVELS.indexOf(c.seniority) - LEVELS.indexOf(m.seniority) : 0;
    add(
      'seniorite',
      y * (l >= 0 ? 1 : l === -1 ? 0.7 : 0.4),
      `${c.years} ans, ${SENIORITIES[c.seniority].toLowerCase()}${m.minYears !== null ? `, pour ${m.minYears} ans demandés` : ''}`,
    );
    if (m.minYears !== null && c.years < m.minYears) gaps.push(`${c.years} ans d’expérience pour ${m.minYears} demandés`);
  } else add('seniorite', 1, `${c.years} ans, ${SENIORITIES[c.seniority].toLowerCase()}`);

  // La disponibilité supposée ne vaut jamais une disponibilité confirmée.
  const factor = c.availability === 'confirmee' ? 1 : c.availability === 'declaree' ? 0.55 : 0.15;
  add(
    'disponibilite',
    factor,
    c.availability === 'confirmee'
      ? `Confirmée${c.availableFrom ? ` à partir du ${formatDay(c.availableFrom)}` : ''}`
      : c.availability === 'declaree'
        ? `Supposée${c.availableFrom ? ` à partir du ${formatDay(c.availableFrom)}` : ''}, non vérifiée`
        : 'Aucune information',
  );
  if (c.availability !== 'confirmee')
    warnings.push(`Disponibilité ${AVAILABILITIES[c.availability].label.toLowerCase()} : à confirmer avant toute présentation`);
  if (m.startOn) {
    if (!c.availableFrom) add('demarrage', 0.2, 'Date de disponibilité inconnue');
    else {
      const lag = businessDaysBetween(m.startOn, c.availableFrom);
      add(
        'demarrage',
        lag <= 0 ? 1 : lag <= 10 ? 0.75 : lag <= 22 ? 0.45 : 0.1,
        lag <= 0 ? `Disponible avant le ${formatDay(m.startOn)}` : `Disponible ${lag} jours ouvrés après le démarrage souhaité`,
      );
      if (lag > 44) limit(LATE_CAP, 'la disponibilité arrive plus de deux mois après le démarrage');
      if (lag > 0) gaps.push(`Disponible le ${formatDay(c.availableFrom)}, soit ${lag} jours ouvrés après le démarrage`);
    }
  } else add('demarrage', c.availableFrom && c.availableFrom <= now ? 1 : 0.6, 'Date de démarrage non précisée par le client');

  let rateGap: number | null = null;
  if (c.dailyRate === null) {
    add('tjm', 0, 'TJM non renseigné');
    warnings.push('TJM absent du dossier : profil non proposable en l’état');
  } else if (m.rateCeiling) {
    rateGap = c.dailyRate - m.rateCeiling;
    const r = rateGap / m.rateCeiling;
    add(
      'tjm',
      r <= 0 ? 1 : r <= 0.05 ? 0.6 : r <= 0.1 ? 0.35 : r <= 0.2 ? 0.12 : 0,
      r <= 0
        ? `${euros(c.dailyRate)}, soit ${euros(-rateGap)} sous le plafond de ${euros(m.rateCeiling)}`
        : `${euros(c.dailyRate)}, soit ${euros(rateGap)} au-dessus du plafond de ${euros(m.rateCeiling)}`,
    );
    if (r > 0.2) limit(RATE_CAP, 'le TJM dépasse le plafond du client de plus de 20 %');
    if (r > 0) gaps.push(`TJM supérieur de ${euros(rateGap)} au plafond`);
    else if (-r > 0.05) strengths.push(`TJM inférieur de ${euros(-rateGap)} au plafond`);
  } else add('tjm', 0.7, `${euros(c.dailyRate)}, plafond non communiqué`);

  if (m.city) {
    const city = normalize(m.city),
      here = c.city && normalize(c.city) === city,
      mobile = c.mobility.some((x) => normalize(x) === city || /france|national/.test(normalize(x))),
      full = /^(100 ?%|total|complet)/.test(normalize(m.remotePolicy ?? ''));
    add(
      'localisation',
      here ? 1 : mobile ? 0.75 : full && c.remote ? 0.9 : 0.15,
      here
        ? `Basé à ${c.city}`
        : mobile
          ? `Basé à ${c.city ?? 'non précisé'}, mobile sur ${m.city}`
          : `Basé à ${c.city ?? 'non précisé'}, sans mobilité déclarée sur ${m.city}`,
    );
    if (!here && !mobile && !full) gaps.push(`Pas de mobilité déclarée sur ${m.city}`);
  } else add('localisation', 0.8, 'Lieu non précisé');
  if (m.certifications.length) {
    const got = m.certifications.filter((x) =>
      c.certifications.some((y) => jaccard(stems(x), stems(y)) > 0.6 || normalize(y).includes(normalize(x))),
    );
    add('certifications', got.length / m.certifications.length, got.length ? `Détenues : ${listFr(got)}` : `Absentes : ${listFr(m.certifications)}`);
    if (got.length) strengths.push(`Certification ${listFr(got)}`);
    else gaps.push(`Certification absente : ${listFr(m.certifications)}`);
  } else add('certifications', 1, 'Aucune certification exigée');
  if (m.languages.length) {
    const got = m.languages.filter((x) =>
      c.languages.some((y) => normalize(y.name) === normalize(x.name) && !/notion|scolaire/.test(normalize(y.level))),
    );
    add(
      'langues',
      got.length / m.languages.length,
      got.length === m.languages.length
        ? listFr(got.map((x) => c.languages.find((y) => normalize(y.name) === normalize(x.name))!).map((x) => `${x.name} ${x.level.toLowerCase()}`))
        : `Niveau insuffisant ou absent : ${listFr(m.languages.filter((x) => !got.includes(x)).map((x) => x.name))}`,
    );
    if (got.length < m.languages.length) gaps.push(`Langue à vérifier : ${listFr(m.languages.filter((x) => !got.includes(x)).map((x) => x.name))}`);
  } else add('langues', 1, 'Aucune langue exigée');

  const total = parts.reduce((n, p) => n + p.weight, 0) || 1;
  const raw = Math.round((parts.reduce((n, p) => n + p.score * p.weight, 0) / total) * 100);
  if (raw > cap) warnings.unshift(`Score plafonné à ${cap} au lieu de ${raw} : ${why}`);
  return {
    candidateId: c.id,
    score: Math.min(raw, cap),
    breakdown: parts,
    strengths: strengths.slice(0, 5),
    gaps,
    matched,
    missing,
    relevant,
    rateGap,
    warnings,
  };
}
