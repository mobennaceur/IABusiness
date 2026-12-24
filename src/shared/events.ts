/** Événements qu'un connecteur peut recevoir. Chacun se déduit d'une inscription au journal : ce qui n'est pas journalisé ne part pas. */
export interface EventDef {
  label: string;
  help: string;
  /** Action et objet du journal qui le déclenchent. */ from: [action: string | string[], object: string][];
}
export const EVENTS = {
  'affaire.creee': { label: 'Affaire créée', help: 'Une consultation devient une affaire', from: [['creer', 'affaire']] },
  'affaire.modifiee': {
    label: 'Affaire modifiée',
    help: 'Échéance, montant, responsable ou description',
    from: [[['modifier', 'membres', 'etat'], 'affaire']],
  },
  'affaire.etape': {
    label: 'Changement d’étape',
    help: 'Passage d’une étape du workflow à une autre',
    from: [[['etape', 'deroger', 'decision'], 'affaire']],
  },
  'affaire.remise': { label: 'Offre remise', help: 'La réponse est déposée chez le client', from: [['remettre', 'affaire']] },
  'affaire.resultat': { label: 'Résultat connu', help: 'Gagnée, perdue ou sans suite', from: [['resultat', 'affaire']] },
  'document.ajoute': { label: 'Document ajouté', help: 'Nouveau document ou nouvelle version', from: [['importer', 'document']] },
  'analyse.prete': { label: 'Analyse disponible', help: 'Les exigences sont extraites et attendent une relecture', from: [['analyser', 'analyse']] },
  'tache.creee': {
    label: 'Tâche créée',
    help: 'À la main, par le plan ou par un workflow',
    from: [
      ['creer', 'tache'],
      ['planifier', 'plan'],
    ],
  },
  'tache.affectee': { label: 'Tâche affectée', help: 'Une tâche change de responsable', from: [['affecter', 'tache']] },
  'tache.avancement': { label: 'Avancement d’une tâche', help: 'Début, blocage, remise ou validation', from: [[['statut', 'valider'], 'tache']] },
  'tache.relancee': { label: 'Relance envoyée', help: 'Un responsable relance un contributeur', from: [['relancer', 'tache']] },
  'livrable.soumis': { label: 'Livrable soumis', help: 'Une contribution attend sa validation', from: [['soumettre', 'livrable']] },
  'livrable.decide': { label: 'Livrable validé ou renvoyé', help: 'Décision sur une contribution', from: [[['valider', 'renvoyer'], 'livrable']] },
  'validation.demandee': {
    label: 'Validation demandée',
    help: 'Un chiffrage, des profils, une proposition ou une étape attend une décision',
    from: ['chiffrage', 'staffing', 'proposition', 'etape'].map((o): [string, string] => ['soumettre', o]),
  },
  'validation.decidee': {
    label: 'Validation rendue',
    help: 'Accord, refus ou demande de correction',
    from: ['chiffrage', 'staffing', 'proposition', 'etape'].map((o): [string[], string] => [['approuve', 'refuse', 'a_corriger'], o]),
  },
  'offre.publiee': { label: 'Offre publiée', help: 'Une version entre au catalogue', from: [['publier', 'offre']] },
} satisfies Record<string, EventDef>;
export type EventKey = keyof typeof EVENTS;
export const EVENT_KEYS = Object.keys(EVENTS) as EventKey[];
/** Événement correspondant à une inscription au journal, s'il y en a un. */
export function eventOf(action: string, object: string): EventKey | null {
  for (const key of EVENT_KEYS)
    for (const [a, o] of (EVENTS[key] as EventDef).from) if (o === object && (Array.isArray(a) ? a.includes(action) : a === action)) return key;
  return null;
}
