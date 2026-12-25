/** Fiche d'offre d'un responsable d'activité : ses rubriques, ce qui est exigé pour la publier, et son score de complétude. */
export type OfferStatus = 'brouillon' | 'active' | 'archivee';
export const OFFER_STATUSES: Record<OfferStatus, string> = { brouillon: 'Jamais publiée', active: 'Active', archivee: 'Archivée' };
export type OfferVersionStatus = 'brouillon' | 'soumise' | 'publiee' | 'remplacee' | 'refusee';
export const OFFER_VERSION_STATUSES: Record<OfferVersionStatus, string> = {
  brouillon: 'Brouillon',
  soumise: 'À valider',
  publiee: 'Publiée',
  remplacee: 'Remplacée',
  refusee: 'À corriger',
};
export interface Section2 {
  title: string;
  text: string;
}
export interface OfferCase {
  title: string;
  client?: string;
  context: string;
  result?: string;
  year?: number | null;
  /** Le client a donné son accord pour être cité. */ citable: boolean;
}
export interface OfferContent {
  name: string;
  positioning: string;
  pitch: string;
  structure: Section2[];
  problems: string[];
  needs: string[];
  method: Section2[];
  services: Section2[];
  skills: string[];
  expertises: string[];
  cases: OfferCase[];
  deliverables: string[];
  strengths: string[];
  serviceTypes: string[];
  sectors: string[];
}
export const EMPTY_OFFER: OfferContent = {
  name: '',
  positioning: '',
  pitch: '',
  structure: [],
  problems: [],
  needs: [],
  method: [],
  services: [],
  skills: [],
  expertises: [],
  cases: [],
  deliverables: [],
  strengths: [],
  serviceTypes: [],
  sectors: [],
};
export type OfferField = keyof OfferContent;
export interface FieldSpec {
  label: string;
  help: string;
  kind: 'ligne' | 'texte' | 'liste' | 'sections' | 'cas' | 'types';
  /** Exigée pour soumettre. */ need?: number;
  weight: number;
}
export const OFFER_FIELDS: Record<OfferField, FieldSpec> = {
  name: { label: 'Nom de l’offre', help: 'Celui que vos commerciaux emploient.', kind: 'ligne', need: 3, weight: 1 },
  positioning: {
    label: 'Description et positionnement',
    help: 'Ce que l’offre fait, pour qui, et dans quelles limites.',
    kind: 'texte',
    need: 80,
    weight: 3,
  },
  pitch: { label: 'Présentation commerciale', help: 'Les quelques phrases qu’un commercial dirait à un client.', kind: 'texte', weight: 2 },
  structure: { label: 'Structure de l’offre', help: 'Ses volets ou ses niveaux.', kind: 'sections', weight: 1 },
  problems: { label: 'Problématiques traitées', help: 'Une situation par ligne, avec les mots du client.', kind: 'liste', need: 1, weight: 3 },
  needs: {
    label: 'Besoins clients ciblés',
    help: 'Ce que le client demande, tel qu’il l’écrit dans un cahier des charges.',
    kind: 'liste',
    need: 1,
    weight: 3,
  },
  method: { label: 'Méthodologie d’intervention', help: 'Les étapes, dans l’ordre.', kind: 'sections', need: 1, weight: 2 },
  services: { label: 'Prestations proposées', help: 'Ce qui est vendu.', kind: 'sections', need: 1, weight: 3 },
  skills: { label: 'Compétences nécessaires', help: 'Elles sont rapprochées du vivier pour repérer les manques.', kind: 'liste', need: 1, weight: 3 },
  expertises: { label: 'Expertises associées', help: 'Certifications, partenariats, domaines reconnus.', kind: 'liste', weight: 1 },
  cases: { label: 'Références et cas d’usage', help: 'Indiquez si le client accepte d’être cité.', kind: 'cas', weight: 2 },
  deliverables: { label: 'Livrables', help: 'Ce que le client reçoit.', kind: 'liste', need: 1, weight: 2 },
  strengths: { label: 'Points différenciants', help: 'Des faits vérifiables plutôt que des adjectifs.', kind: 'liste', weight: 2 },
  serviceTypes: { label: 'Types de prestation', help: 'Forfait, régie, maintenance, hybride.', kind: 'types', weight: 1 },
  sectors: { label: 'Secteurs', help: 'Secteurs où l’offre est éprouvée. Vide : tous.', kind: 'liste', weight: 1 },
};
const size = (v: unknown): number =>
  typeof v === 'string'
    ? v.trim().length
    : Array.isArray(v)
      ? v.filter((x) => (typeof x === 'string' ? x.trim() : x?.title?.trim() || x?.text?.trim())).length
      : 0;
/** Rubriques à remplir avant de soumettre, PDF compris. */
export function missingForReview(o: OfferContent, pdf: boolean): string[] {
  const out = (Object.keys(OFFER_FIELDS) as OfferField[])
    .filter((k) => OFFER_FIELDS[k].need && size(o[k]) < OFFER_FIELDS[k].need!)
    .map((k) =>
      OFFER_FIELDS[k].kind === 'texte' && size(o[k])
        ? `${OFFER_FIELDS[k].label.toLowerCase()} (${OFFER_FIELDS[k].need} caractères au moins)`
        : OFFER_FIELDS[k].label.toLowerCase(),
    );
  return pdf ? out : [...out, 'le PDF de référence'];
}
/** Part de la fiche remplie, chaque rubrique pesant selon son utilité pour le rapprochement. Le PDF en vaut un cinquième. */
export function completeness(o: OfferContent, pdf: boolean): number {
  const keys = Object.keys(OFFER_FIELDS) as OfferField[],
    total = keys.reduce((n, k) => n + OFFER_FIELDS[k].weight, 0),
    got = keys.reduce((n, k) => n + (size(o[k]) >= (OFFER_FIELDS[k].need ?? 1) ? OFFER_FIELDS[k].weight : 0), 0);
  return Math.round((got / total) * 80 + (pdf ? 20 : 0));
}
export type CoverageLevel = 'couverte' | 'partielle';
export interface CoveredRequirement {
  findingId: string;
  code: string;
  title: string;
  obligation: string;
  level: CoverageLevel;
  near: number;
  evidence: { place: string; page: number | null; excerpt: string; source: 'pdf' | 'fiche' };
  /** Ce qui retient d'en dire plus. */ note?: string;
}
export interface RequirementGap {
  findingId: string;
  code: string;
  title: string;
  obligation: string;
  /** Preuve contraire : l'offre traite le point en dessous de la demande. */ note?: string;
}
/** Ce que l'entreprise sait démontrer pour une exigence, ce que la réponse en dit, et l'état d'une compétence demandée. */
export const CAPABILITIES = { couverte: 'Couverte', partielle: 'En partie', aucune: 'Aucune preuve' } as const;
export const RESPONSES = { validee: 'Validée', redigee: 'Rédigée', prevue: 'Prévue', absente: 'Aucune' } as const;
export const SKILL_STATES = {
  couverte: 'Couverte',
  a_confirmer: 'Disponibilité à confirmer',
  approchee: 'Compétence proche',
  manquante: 'Manquante',
} as const;
/** Engagement demandé par le client, comparé au meilleur engagement publié. */
export type Verdict = 'tenu' | 'a_verifier' | 'insuffisant' | 'non_documente';
export const VERDICTS: Record<Verdict, { label: string; help: string }> = {
  tenu: { label: 'Tenu', help: 'Une offre publiée s’engage au moins à ce niveau' },
  a_verifier: { label: 'À vérifier', help: 'Les deux engagements ne se comptent pas sur la même base, heures ouvrées ou non' },
  insuffisant: { label: 'Insuffisant', help: 'Le meilleur engagement publié reste en dessous de la demande' },
  non_documente: { label: 'Non documenté', help: 'Aucune offre publiée ne prend d’engagement sur ce point' },
};
/** Engagements de service comparés : ce que l’on mesure, et sur quoi. */
export const METRIC_LABEL: Record<string, string> = {
  disponibilite: 'Disponibilité',
  prise_en_charge: 'Prise en charge',
  retablissement: 'Rétablissement',
  rto: 'Délai de reprise (RTO)',
  rpo: 'Perte de données admise (RPO)',
  plage: 'Plage de service',
  garantie: 'Garantie',
};
export const SCOPE_LABEL: Record<string, string> = {
  bloquant: 'incident bloquant',
  majeur: 'incident majeur',
  mineur: 'incident mineur',
  demande: 'demande',
  sinistre: 'après sinistre',
  vulnerabilite: 'vulnérabilité',
  global: '',
};
/** Ce que mesure l’engagement, en clair : « Perte de données admise (RPO) », « Rétablissement, incident majeur ». Une même exigence peut en porter plusieurs. */
export const measured = (x: { metric: string; scope: string }): string =>
  `${METRIC_LABEL[x.metric] ?? x.metric}${SCOPE_LABEL[x.scope] && !['rto', 'rpo'].includes(x.metric) ? `, ${SCOPE_LABEL[x.scope]}` : ''}`;
