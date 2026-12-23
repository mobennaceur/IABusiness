import type { Category, Confidence, Nature, Obligation, Priority, ServiceType, ConsultationType } from '@shared/domain.ts';
import type { PassageKind } from '../documents/parse.ts';
import type { Topic } from './lexicon.ts';

export interface SourcePassage { id: string; versionId: string; document: string; page: number | null; section: string | null; kind: PassageKind; text: string }

export type FindingValue =
  | { kind: 'date'; role: 'remise' | 'questions' | 'soutenance' | 'demarrage' | 'mise_en_service'; day: string; time?: string }
  | { kind: 'sla'; metric: 'disponibilite' | 'prise_en_charge' | 'retablissement' | 'rto' | 'rpo'; scope: string; value: number; unit: '%' | 'min' | 'h' | 'ho' | 'jo' | 'j' }
  | { kind: 'plage'; label: string; full: boolean }
  | { kind: 'volume'; driver: string; label: string; value: number }
  | { kind: 'montant'; value: number }
  | { kind: 'critere'; items: { label: string; weight: number }[] };

export interface DraftFinding {
  category: Category; nature: Nature; obligation: Obligation; title: string; statement: string; priority: Priority;
  weight: number | null; topics: Topic[]; value: FindingValue | null; confidence: Confidence;
  passageId: string | null; excerpt: string | null; question?: string;
}
export interface BriefSection { title: string; items: { text: string; refs: number[] }[] }
export interface AffairHints { /** Organisation nommée dans le dossier, à confirmer : ce n'est qu'une suggestion de fiche client. */ clientName?: string; dueDay?: string; dueTime?: string; questionsDay?: string; defenseDay?: string; budget?: number; reference?: string; serviceType?: ServiceType; consultationType?: ConsultationType; name?: string }
export interface AnalysisResult { findings: DraftFinding[]; brief: BriefSection[]; hints: AffairHints }
export interface AnalysisContext { serviceType: ServiceType; consultationType: ConsultationType; clientName: string; affairName: string }
