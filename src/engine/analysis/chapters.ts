/**
 * Où se trouve un passage : la chaîne de ses titres, du plus général au plus proche, et ce que ce lieu dit de lui.
 * « III.5 Continuité d'activité » reste dans « III – Prestations attendues » : ce qui s'y lit au présent engage le candidat.
 * « VII.1 Calendrier », dans « VII – Modalités de la consultation », relève au contraire de la procédure.
 */
import type { Category } from '@shared/domain.ts';
import { normalize } from '../text.ts';
import { SECTION_HINTS, WORK_CHAPTER } from './lexicon.ts';
import type { SourcePassage } from './types.ts';

/** Du travail attendu, le déroulement de la consultation, ou la situation de départ. Rien quand aucun titre ne le dit. */
export type Place = 'travail' | 'procedure' | 'contexte';

/** Rang d'un titre, lu sur sa numérotation : plus il est petit, plus le titre couvre de texte. */
export function rankOf(title: string): number {
  // « PROFIL 2 - INGENIEUR DEVOPS (x2) » : la parenthèse n'ôte rien au titre en capitales.
  const t = normalize(title),
    letters = title.replace(/\s*\([^()]*\)\s*$/, '').replace(/[^\p{L}]/gu, '');
  if (/^(?:partie|livre|tome|volet|titre|annexe|piece|fascicule)\b(?! d(?:e|u|es)\b)/.test(t)) return 1;
  const deep = t.match(/^(?:article |chapitre |section )?(?:\d{1,2}|[ivx]{1,5}|[a-z])((?:[.-]\d{1,2})+)\b/);
  if (deep) return 2 + deep[1]!.split(/[.-]/).length - 1;
  if (/^[a-z]\) /.test(t)) return 5;
  if (
    /^(?:article|chapitre|section|lot) (?:n° ?)?(?:\d|[ivx]+\b)/.test(t) ||
    /^(?:\d{1,2}|[ivx]{1,5}|[a-h])\s?[.):–-]\s*\S/.test(t) ||
    /^\d{1,2} \S/.test(t)
  )
    return 2;
  return letters.length > 7 && letters === letters.toUpperCase() ? 1.5 : 6;
}

/** Le nom d'une pièce (« Partie II – Cahier des clauses techniques ») situe un chapitre sans donner son sujet. */
const PIECE = /cahier des (?:clauses|charges)|reglement (?:de|particulier de) (?:la )?consultation|acte d'engagement|\b(?:cctp|ccap|ccp)\b/;
/** Titre sans sa numérotation : « II.3 Hors périmètre » → « hors périmètre ». Une lettre ou un chiffre romain isolé demande un signe derrière lui. */
const bare = (norm: string): string =>
  norm.replace(
    /^(?:(?:article|chapitre|section) )?(?:(?:\d{1,2}|[ivx]{1,5}|[a-z])(?:[.-]\d{1,2})+\s?[.):–-]?|\d{1,2}\s?[.):–-]?|(?:[ivx]{1,5}|[a-h])\s?[.):–-])\s+/,
    '',
  );
export const hintOf = (norm: string): Category | null => {
  const t = bare(norm);
  return PIECE.test(t) ? null : (SECTION_HINTS.find(([re]) => re.test(t))?.[1] ?? null);
};

const TENDER = "(?:consultation|procedure|appel d'offres|mise en concurrence)",
  REPLY = '(?:plis?|offres?|reponses?|candidatures?|propositions?|memoires?)';
const PROCEDURAL = new RegExp(
  `(?:reglement|deroulement|modalites|organisation|objet|conditions|calendrier|cadre|forme)\\b[^.]{0,24}\\b${TENDER}|\\bjugement\\b|\\bcriteres?\\b|\\bnegociations?\\b|\\bcandidatures?\\b|\\brecevabilite\\b|^votre (?:reponse|offre|proposition|dossier)$|^reponses?$|comment repondre|modalites de (?:reponse|remise)|(?:contenu|presentation|composition|remise|depot|transmission|envoi|format|examen|classement|selection|evaluation|analyse)\\b.{0,12}\\b${REPLY}\\b|dossier (?:a remettre|de reponse)|comment (?:nous )?(?:choisi|juge|repond)|(?:attend\\w*|demand\\w*) dans (?:votre|la) (?:retour|reponse)|attribution du (?:marche|contrat)|^(?:et )?(?:la suite|ensuite|et apres)(?: d(?:u|e la|es) .*)?$|^(?:les |nos )?prochaines etapes$|processus de (?:selection|choix)|comment (?:ca|cela) se passe`,
);
const TECHNICAL =
  /clauses techniques|cahier des charges|specifications?|\b(?:maintenance|supports?|exploitation|securite|hebergement|reversibilite|transition|gouvernance|recette|garantie|documentation|sauvegardes?|supervision|niveaux? de service|conduite du projet|pilotage|fin du (?:marche|contrat)|astreintes?|volumetrie|volumes?)\b/;
/** Un chapitre sur la solution, ses échanges ou son hébergement décrit du travail attendu. */
const BUILT = new Set<Category>(['fonctionnel', 'technique', 'architecture', 'securite', 'reglementaire']);
export const placeOf = (norm: string): Place | null => {
  const h = hintOf(norm);
  return PROCEDURAL.test(norm) || PROCEDURAL.test(bare(norm))
    ? 'procedure'
    : h === 'contexte' || h === 'objectif'
      ? 'contexte'
      : WORK_CHAPTER.test(norm) || TECHNICAL.test(norm) || (h !== null && BUILT.has(h))
        ? 'travail'
        : null;
};

/** Nature d'un document, lue sur son nom puis sur ses premières lignes : un cahier des charges demande, un règlement organise. */
export function natureOf(name: string, opening: readonly string[]): Place | null {
  const said = (t: string): Place | null => {
    const rc = /reglement (?:de|particulier de) (?:la )?consultation|(?:^|[^a-z])rc(?:[^a-z]|$)/.test(t),
      work =
        /cahier des (?:clauses techniques|charges)|expression d(?:e|u|es) besoins?|specifications?|(?:^|[^a-z])(?:cctp|cdc|cdcf|ccp)(?:[^a-z]|$)/.test(
          t,
        );
    return rc === work ? null : rc ? 'procedure' : 'travail';
  };
  return said(normalize(name).replace(/[_-]/g, ' ')) ?? said(opening.map(normalize).join(' | '));
}

/** Suit les titres au fil des passages. Un nouveau document repart d'un plan vide. */
export class Outline {
  private open: { rank: number; norm: string; raw: string }[] = [];
  private doc: string | null = null;
  private nature: Place | null = null;
  constructor(private readonly passages: readonly SourcePassage[]) {}
  /** Avance jusqu'à ce passage. Un titre s'ajoute au plan ; un texte dont le titre manque au plan l'y remet. */
  at(p: SourcePassage): this {
    if (p.versionId !== this.doc) {
      this.doc = p.versionId;
      this.open = [];
      this.nature = natureOf(
        p.document,
        this.passages
          .filter((x) => x.versionId === p.versionId)
          .slice(0, 14)
          .filter((x) => x.text.length < 160)
          .map((x) => x.text),
      );
    }
    const title = p.kind === 'titre' ? p.text : p.section;
    if (title && normalize(title) !== this.open.at(-1)?.norm) {
      const rank = rankOf(title);
      this.open = [...this.open.filter((x) => x.rank < rank), { rank, norm: normalize(title), raw: title }];
    }
    return this;
  }
  /** Titres ouverts, du plus proche au plus général. */
  get trail(): string[] {
    return this.open.map((x) => x.norm).reverse();
  }
  /** Les mêmes, tels qu'écrits. */
  get titles(): string[] {
    return this.open.map((x) => x.raw).reverse();
  }
  get hint(): Category | null {
    for (const t of this.trail) {
      const h = hintOf(t);
      if (h) return h;
    }
    return null;
  }
  get place(): Place | null {
    for (const t of this.trail) {
      const w = placeOf(t);
      if (w) return w;
    }
    return this.nature;
  }
}
