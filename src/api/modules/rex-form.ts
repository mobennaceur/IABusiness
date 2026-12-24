/** Questionnaire du retour d'expérience. Les champs requis conditionnent la clôture de l'affaire. */
import type { KnowledgeKind } from '@shared/domain.ts';
import { truncate } from '@engine/text.ts';

export interface RexField {
  key: string;
  label: string;
  help: string;
  required: boolean;
  kind: 'texte' | 'note' | 'liste';
  /** Nature de l'enseignement tiré de la réponse. Le motif prend la sienne du résultat, la note accompagne l'écart de charges. */ knowledge?: KnowledgeKind;
}
export const REX_FIELDS: RexField[] = [
  { key: 'motif', label: 'Motif du résultat', help: 'Raison donnée par le client ou établie en débriefing', required: true, kind: 'texte' },
  {
    key: 'pertinence_chiffrage',
    label: 'Pertinence du chiffrage',
    help: 'De 1, très éloigné du marché ou du réel, à 5, juste',
    required: true,
    kind: 'note',
  },
  {
    key: 'ecart_charges',
    label: 'Écart entre charges estimées et réelles',
    help: 'Sur la réponse, et sur la réalisation si elle a commencé',
    required: true,
    kind: 'texte',
    knowledge: 'estimation',
  },
  { key: 'difficultes', label: 'Difficultés rencontrées', help: 'Une par ligne', required: true, kind: 'liste', knowledge: 'risque' },
  {
    key: 'coordination',
    label: 'Coordination entre divisions et activités',
    help: 'Ce qui a ralenti ou facilité le travail collectif',
    required: true,
    kind: 'texte',
    knowledge: 'coordination',
  },
  { key: 'points_forts', label: 'Points forts de l’offre', help: 'Une ligne par point', required: true, kind: 'liste', knowledge: 'facteur_succes' },
  { key: 'points_faibles', label: 'Points faibles de l’offre', help: 'Une ligne par point', required: true, kind: 'liste', knowledge: 'erreur' },
  {
    key: 'erreurs',
    label: 'Erreurs à éviter',
    help: 'Formulées pour une équipe qui n’a pas vécu ce dossier',
    required: true,
    kind: 'liste',
    knowledge: 'erreur',
  },
  {
    key: 'bonnes_pratiques',
    label: 'Bonnes pratiques à reprendre',
    help: 'Une ligne par pratique',
    required: true,
    kind: 'liste',
    knowledge: 'bonne_pratique',
  },
  {
    key: 'recommandations',
    label: 'Recommandations pour les prochaines offres',
    help: 'Une ligne par recommandation',
    required: true,
    kind: 'liste',
    knowledge: 'methode',
  },
  {
    key: 'hypotheses',
    label: 'Hypothèses réutilisables',
    help: 'Hypothèses de chiffrage qui se sont vérifiées',
    required: false,
    kind: 'liste',
    knowledge: 'hypothese',
  },
];
export const lines = (v: unknown): string[] =>
  String(v ?? '')
    .split('\n')
    .map((x) => x.replace(/^[-•*]\s*/, '').trim())
    .filter((x) => x.length > 2);
/** « Aucun écart », « rien à signaler » : une réponse au questionnaire, sans enseignement à réutiliser. */
export const isEmptyAnswer = (line: string): boolean =>
  /^(aucune? (écart|risque|erreur|difficulté|remarque|incident|retard|point|problème)s?|rien à signaler|néant|sans objet|ras|n\/?a)(?![\p{L}\d])/iu.test(
    line.trim(),
  );
export interface Lesson {
  kind: KnowledgeKind;
  title: string;
  body: string;
}
/** Première phrase, sauf pour un motif : « Offre classée deuxième. » dit le résultat, la phrase la plus longue en donne la raison. Un intitulé suivi d'un deux-points (« Réponse : trois jours de moins ») ne dit rien seul : la suite reste avec lui. */
const headOf = (text: string, reason: boolean): string => {
  if (reason) return text.split(/(?<=[.:])\s+/).reduce((a, b) => (b.length > a.length ? b : a));
  const first = text.split(/(?<=[.!?])\s+/)[0]!,
    before = first.split(/\s*:\s/)[0]!;
  return before.trim().split(/\s+/).length > 3 ? before : first;
};
/** Enseignements réutilisables d'un questionnaire. Un motif n'enseigne quelque chose que si le client a tranché. */
export function lessonsOf(answers: Record<string, unknown>, outcome: string | null): Lesson[] {
  const grade = Number(answers.pertinence_chiffrage);
  return REX_FIELDS.flatMap((f) => {
    const kind = f.key === 'motif' ? ({ gagnee: 'facteur_succes', perdue: 'erreur' } as Record<string, KnowledgeKind>)[outcome ?? ''] : f.knowledge;
    if (!kind) return [];
    const texts = f.kind === 'liste' ? lines(answers[f.key]) : [String(answers[f.key] ?? '').trim()].filter((x) => x.length > 20);
    return texts
      .filter((x) => !isEmptyAnswer(x))
      .map((text) => ({
        kind,
        title: truncate(headOf(text, f.key === 'motif').replace(/[.:]$/, ''), 110),
        body: f.key === 'ecart_charges' && grade >= 1 ? `${text.replace(/([^.!?])$/, '$1.')} Chiffrage noté ${grade} sur 5.` : text,
      }));
  });
}
export function missingAnswers(a: Record<string, unknown>): string[] {
  return REX_FIELDS.filter((f) => f.required && (f.kind === 'note' ? !(Number(a[f.key]) >= 1) : String(a[f.key] ?? '').trim().length < 3)).map((f) =>
    f.label.toLowerCase(),
  );
}
