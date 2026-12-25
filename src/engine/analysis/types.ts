import type { Category, Confidence, Nature, Obligation, Priority, ServiceType, ConsultationType } from '@shared/domain.ts';
import type { PassageKind } from '../documents/parse.ts';
import type { Topic } from './lexicon.ts';

export interface SourcePassage {
  id: string;
  versionId: string;
  document: string;
  page: number | null;
  section: string | null;
  kind: PassageKind;
  text: string;
}

export type FindingValue =
  | {
      kind: 'date';
      role:
        | 'candidature'
        | 'intention'
        | 'remise'
        | 'questions'
        | 'reponses'
        | 'visite'
        | 'soutenance'
        | 'notification'
        | 'demarrage'
        | 'mise_en_service'
        | 'jalon';
      day: string;
      time?: string;
    }
  | {
      kind: 'sla';
      metric: 'disponibilite' | 'prise_en_charge' | 'retablissement' | 'rto' | 'rpo';
      scope: string;
      value: number;
      unit: '%' | 'min' | 'h' | 'ho' | 'jo' | 'j';
    }
  | { kind: 'plage'; label: string; full: boolean; /** Heures couvertes par semaine. */ hours?: number }
  | {
      kind: 'volume';
      /** Inducteur de charge connu, ou « autre: … » pour une quantité que le chiffrage ne sait pas employer. */ driver: string;
      label: string;
      value: number;
      min?: number;
      /** Unité écrite dans le dossier : « To », « par an ». */ unit?: string;
    }
  | { kind: 'montant'; /** Hors taxes. */ value: number; min?: number; yearly?: boolean }
  | { kind: 'duree'; months: number; renewal: number; open?: boolean }
  | {
      kind: 'critere';
      items: { label: string; weight: number }[];
      /** Critère dont celui-ci détaille la note : son poids y est compris, et ne s'ajoute pas aux autres. */ within?: string;
    };
/** Ce qu'un critère vaut dans la note, en toutes lettres. Vide quand le dossier ne le dit pas. */
export const markOf = (f: { weight?: number | null; value?: FindingValue | null }): string => {
  const own = f.value?.kind === 'critere' ? f.value.items[0] : undefined,
    n = f.weight ?? own?.weight;
  return n ? `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n)} %` : '';
};
export const isSubCriterion = (f: { value?: FindingValue | null }): boolean => f.value?.kind === 'critere' && !!f.value.within;

export interface DraftFinding {
  category: Category;
  nature: Nature;
  obligation: Obligation;
  title: string;
  statement: string;
  priority: Priority;
  weight: number | null;
  topics: Topic[];
  value: FindingValue | null;
  confidence: Confidence;
  passageId: string | null;
  excerpt: string | null;
  question?: string;
}
/** `doubt` : phrase d'un modèle qui ne cite aucun constat, ou dont un chiffre ne figure dans aucun de ceux qu'elle cite. */
export interface BriefSection {
  title: string;
  items: { text: string; refs: number[]; doubt?: 'source' | 'chiffre' }[];
}
export interface AffairHints {
  /** Organisation nommée dans le dossier, à confirmer : ce n'est qu'une suggestion de fiche client. */ clientName?: string;
  dueDay?: string;
  dueTime?: string;
  /** Procédure en deux temps : les candidatures se déposent avant les offres. */ applicationDay?: string;
  applicationTime?: string;
  questionsDay?: string;
  defenseDay?: string;
  budget?: number;
  reference?: string;
  serviceType?: ServiceType;
  consultationType?: ConsultationType;
  name?: string;
}
export interface AnalysisResult {
  findings: DraftFinding[];
  brief: BriefSection[];
  hints: AffairHints;
  /** Lignes de tableau dont aucune règle n'a rien tiré : à relire dans le document. */ missed?: {
    passageId: string;
    versionId: string;
    document: string;
    page: number | null;
    section: string | null;
    text: string;
  }[];
}
export interface AnalysisContext {
  serviceType: ServiceType;
  consultationType: ConsultationType;
  clientName: string;
  affairName: string;
}
