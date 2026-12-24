/** Jalons d'une affaire, tirés du dossier et du plan de travail. */
import { businessDaysBetween, dayOf, today, type Day } from '@shared/dates.ts';

export type PointState = 'fait' | 'retard' | 'encours' | 'avenir';
export interface Point {
  key: string;
  day: Day;
  label: string;
  short: string;
  state: PointState;
  note?: string;
  kind: 'dossier' | 'controle' | 'remise' | 'suite';
}
/** Le rail d'en-tête n'a pas la place des libellés complets. */
const SHORT: Record<string, string> = {
  reception: 'Réception',
  decision: 'Décision',
  questions: 'Questions',
  revue: 'Revue',
  audit: 'Audit',
  validation: 'Prix',
  proposition: 'Proposition',
  remise: 'Remise',
  soutenance: 'Soutenance',
  resultat: 'Résultat',
};
const GATES: Record<string, { label: string; kind: Point['kind'] }> = {
  revue: { label: 'Revue de solution', kind: 'controle' },
  audit: { label: 'Audit qualité', kind: 'controle' },
  validation: { label: 'Validation du prix', kind: 'controle' },
  proposition: { label: 'Proposition validée', kind: 'controle' },
};

export function pointsOf(a: any, tasks?: any[]): Point[] {
  const now = today(),
    out: Point[] = [],
    push = (key: string, day: string | null | undefined, label: string, kind: Point['kind'], done: boolean, note?: string) => {
      if (day) {
        const d = dayOf(day);
        out.push({
          key,
          day: d,
          label,
          short: SHORT[key] ?? label,
          kind,
          note,
          state: done ? 'fait' : d < now ? 'retard' : d === now ? 'encours' : 'avenir',
        });
      }
    };
  const start = a.receivedOn ?? a.publishedOn ?? dayOf(a.createdAt);
  push('reception', start, 'Réception', 'dossier', true);
  if (a.goAt && businessDaysBetween(start, dayOf(a.goAt)) >= 1)
    push('decision', a.goAt, a.goDecision === 'no_go' ? 'Décision de ne pas répondre' : 'Décision de répondre', 'dossier', true);
  if (a.questionsDueOn) push('questions', a.questionsDueOn, 'Limite des questions', 'dossier', dayOf(a.questionsDueOn) < now);
  for (const t of tasks ?? [])
    if (t.gate && GATES[t.gate] && t.status !== 'annulee')
      push(
        t.gate,
        t.status === 'validee' ? (t.completedAt ?? t.dueOn) : t.dueOn,
        GATES[t.gate]!.label,
        GATES[t.gate]!.kind,
        t.status === 'validee',
        t.projected && t.projected.end > (t.dueOn ?? '') && t.status !== 'validee' ? `au plus tôt le ${t.projected.end}` : undefined,
      );
  push('remise', a.submittedAt ?? a.dueAt, a.submittedAt ? 'Offre remise' : 'Remise', 'remise', !!a.submittedAt);
  push('soutenance', a.defenseOn, 'Soutenance', 'suite', !!a.defenseOn && a.defenseOn < now && !!a.submittedAt);
  if (a.outcomeOn && a.outcome !== 'abandonnee') push('resultat', a.outcomeOn, 'Résultat', 'suite', true);
  return out.sort((x, y) => x.day.localeCompare(y.day) || ORDER.indexOf(x.key) - ORDER.indexOf(y.key));
}
const ORDER = ['reception', 'decision', 'questions', 'revue', 'audit', 'validation', 'proposition', 'remise', 'soutenance', 'resultat'];
