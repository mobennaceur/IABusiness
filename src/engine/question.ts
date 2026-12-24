/** Lecture d'une question en français : ce qu'elle cherche vraiment, et quels textes y répondent. Calcul pur, sans modèle d'IA. */
import { normalize } from './text.ts';

/** Mots de la question qui ne désignent rien à chercher : tournures, verbes d'usage, noms présents dans tout dossier. */
const PLAIN = new Set(
  'a afin ai aie ait alors apres as au aucun aucune aujourd aussi autorise autorisee autorisees autorisent autorises autre autres aux avant avec avez avoir avons ayant beaucoup bien bon c ca candidat candidats car ce cela ces cet cette ceux chaque chez ci client clients combien comme comment concerne concernant connaissez contre d dans de deja demande demandee demandes demandent demander depuis des dire dis dit dois doit doivent donc donne donner dont dossier du elle elles en encore entre fournir fournis joindre produire remettre rendre es est et etaient etait etant ete etes etre eu exige exigent existe faire fais fait faites falloir faudra faut fois font h hui il ils impose imposee imposes indique information informations j je jusqu l la le les leur leurs lieu lors m ma mais me meme memes mes mis mise moi moins mon n ne ni non nos notre nous on ont ou oui par parle parler pas passe pendant peu peut peuvent peux plus plutot point possible pour pourquoi pourra pourrait pouvez pouvons precis precise prendre pres prestataire prestataires prevoir prevu prevue prevues prevus projet propos puis qu quand que quel quelle quelles quelqu quels question questions qui quoi rapport reponse repondre s sa sais sait sans savoir savez savons se selon sera serait seront ses si soit sommes son sont sous souhaite souhaitent soyez suis sur t ta te tel telle tes titulaire titulaires toi ton toujours tous tout toute toutes tres trouve trouver tu un une utile utilise utilisee utilisees utilisent utiliser utilises va vers veut veulent via voici voir vont vos votre voulez vous y the is'.split(
    ' ',
  ),
);
const INVERSION = /-(?:t-)?(?:il|elle|on|ils|elles|nous|vous|je|tu|ce|la|le|les|y|en)\b/gi,
  PLURAL = (w: string) => w.replace(/(?<=\p{L}{3})[sx]$/u, '');
export interface Keyword {
  /** Tel que la personne l'a écrit. */ text: string;
  norm: string;
  /** Nom propre, sigle ou référence : s'il manque, aucun texte voisin ne répond à la question. */ named: boolean;
}
export function keywords(question: string): Keyword[] {
  const out: Keyword[] = [],
    text = question.replace(INVERSION, ' ').replace(/\b(?:qu|d|l|n|s|c|j|m|t)['’]/gi, ' ');
  for (const m of text.matchAll(/[\p{L}\d]+(?:[-/.&][\p{L}\d]+)*/gu)) {
    const norm = normalize(m[0]);
    if (norm.length < 2 || PLAIN.has(norm) || out.some((k) => k.norm === norm)) continue;
    const first = !text.slice(0, m.index).trim();
    out.push({ text: m[0], norm, named: /\d/.test(m[0]) || /\p{Lu}.*\p{Lu}/u.test(m[0]) || (!first && /^\p{Lu}/u.test(m[0])) });
  }
  return out;
}
/** Même mot à l'accord et à la dérivation près : « hébergées » et « hébergement », pas « visite » et « visent ». */
export function sameWord(a: string, b: string): boolean {
  const x = PLURAL(a),
    y = PLURAL(b);
  if (x === y) return true;
  const n = Math.min(x.length, y.length);
  if (n < 6 || /\d/.test(x + y)) return false;
  let k = 0;
  while (k < n && x[k] === y[k]) k++;
  return k >= Math.max(5, n - 2);
}
const parts = new Map<string, RegExp>();
/** « Sous-traitance » se reconnaît dans « sous-traitant », « S/4HANA » dans « S4 HANA ». */
function compound(norm: string): RegExp {
  let re = parts.get(norm);
  if (!re) {
    const p = norm.split(/[-/.&]|(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)/).filter(Boolean),
      last = p.at(-1)!;
    re = new RegExp(
      `(?<![a-z0-9])${[...p.slice(0, -1), last.length > 6 ? last.slice(0, Math.max(5, last.length - 4)) : last].join("[-/.&\\s']?")}${last.length > 6 ? '' : '(?:s|x)?(?![a-z0-9])'}`,
    );
    if (parts.size > 500) parts.clear();
    parts.set(norm, re);
  }
  return re;
}
export interface Said {
  norm: string;
  words: Set<string>;
}
export const saidIn = (text: string): Said => {
  const norm = normalize(text);
  return { norm, words: new Set(norm.split(/[^a-z0-9]+/).filter((w) => w.length > 1)) };
};
export const mentions = (k: Keyword, t: Said): boolean =>
  /[-/.&]|\d[a-z]|[a-z]\d/.test(k.norm) ? compound(k.norm).test(t.norm) : t.words.has(k.norm) || [...t.words].some((w) => sameWord(k.norm, w));
export interface Ranked<T> {
  item: T;
  /** Part de la question à laquelle le texte répond, de 0 à 1, les mots rares comptant plus. */ score: number;
  found: Keyword[];
}
/** Classe des textes selon les mots de la question qu'ils contiennent. Rend aussi les mots qu'aucun ne contient. */
export function answering<T>(keys: Keyword[], rows: { text: string; item: T }[]): { ranked: Ranked<T>[]; absent: Keyword[] } {
  const all = rows.map((r) => ({ item: r.item, said: saidIn(r.text) })),
    hits = keys.map((k) => new Set(all.flatMap((r, i) => (mentions(k, r.said) ? [i] : [])))),
    weight = hits.map((h) => 1 / (1 + Math.log1p(h.size))),
    total = weight.reduce((a, b) => a + b, 0) || 1;
  return {
    ranked: all
      .map((r, i): Ranked<T> => ({
        item: r.item,
        score: weight.reduce((n, w, k) => n + (hits[k]!.has(i) ? w : 0), 0) / total,
        found: keys.filter((_, k) => hits[k]!.has(i)),
      }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score),
    absent: keys.filter((_, k) => !hits[k]!.size),
  };
}
/** La question porte sur l'entreprise qui répond, pas sur le client. */
export const aboutUs = (question: string): boolean =>
  /\b(?:avons|sommes|savons|pouvons|disposons|possedons|maitrisons|proposons)-nous\b|\bnous (?:avons|sommes|savons|pouvons|disposons|possedons)\b|\b(?:notre|nos) (?:entreprise|cabinet|societe|offres?|references?|equipes?|certifications?|catalogue|savoir-faire)\b|\ba-t-on (?:deja|une|des)\b/.test(
    normalize(question),
  );
/** Date demandée : échéance de la procédure ou jalon du projet. */
export function dateAsked(question: string): string | null {
  const n = normalize(question);
  if (
    !/\bquand\b|\bquelle date\b|\bdates?\b|\ba quelle heure\b|\bjusqu'a quand\b|\bquel jour\b|\bechances?\b|\bdelai (?:de remise|pour repondre)\b/.test(
      n,
    )
  )
    return null;
  return /soutenance|audition|oral/.test(n)
    ? 'soutenance'
    : /visite/.test(n)
      ? 'visite'
      : /question/.test(n)
        ? 'questions'
        : /candidature/.test(n)
          ? 'candidature'
          : /notifi|attribu|choix du (?:titulaire|prestataire|candidat)|\bdecision\b/.test(n)
            ? 'notification'
            : /intention de (?:repondre|soumissionner)/.test(n)
              ? 'intention'
              : /mise en (?:service|production)|mise en ligne/.test(n)
                ? 'mise_en_service'
                : /demarr|debut|commence|lancement/.test(n)
                  ? 'demarrage'
                  : /remise|remettre|depot|deposer|offre|repondre|rendre|limite/.test(n)
                    ? 'remise'
                    : null;
}
export const durationAsked = (question: string): boolean =>
  /\b(?:duree|combien de temps|combien de (?:mois|annees|ans))\b[^?]{0,40}\b(?:marche|contrat|mission|accord|prestations?|engagement|projet)\b/.test(
    normalize(question),
  );
/** « Combien de techniciens » : ce qui est compté. */
export function countAsked(question: string): Keyword | null {
  const n = normalize(question),
    at = n.match(/\bcombien (?:de |d')|\b(?:nombre|volume) (?:de |d'|des )/);
  return at ? (keywords(question).find((k) => n.indexOf(k.norm, at.index! + at[0].length - 1) >= 0) ?? null) : null;
}
/** Le texte chiffre-t-il ce qui est compté : « 620 techniciens », « 2,4 millions de comptes rendus », « Serveurs : 86 » ? */
export function quantifies(k: Keyword, text: string): boolean {
  const n = normalize(text),
    near = [...n.matchAll(/\d[\d ]*(?:[.,]\d+)?\s*(?:millions?|milliers?)?\s*(?:de |d'|des )?((?:[a-z'-]+\s?){1,3})/g)].some((m) =>
      m[1]!.split(/[\s']+/).some((w) => sameWord(k.norm, w)),
    ),
    after = [...n.matchAll(/([a-z'-]+(?: [a-z'-]+){0,3}) ?: ?(?:environ |au moins |de l'ordre de )?\d/g)].some((m) =>
      m[1]!.split(/[\s']+/).some((w) => sameWord(k.norm, w)),
    );
  return near || after;
}
