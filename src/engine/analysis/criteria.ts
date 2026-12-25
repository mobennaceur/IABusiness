/** Critères de notation : tableau, liste ou phrase, en pourcentage, en points ou en coefficient. Un sous-critère reste rangé sous son critère, où il est déjà compté. */
import { capitalize } from '@shared/format.ts';
import { jaccard, normalize, stems } from '../text.ts';
import type { SourcePassage } from './types.ts';

export interface Criterion {
  label: string;
  weight: number;
  /** Noté en points ou en coefficient : ramené à cent une fois le barème connu. */ points: boolean;
  p: SourcePassage;
  /** Phrase ou ligne qui porte le poids. */ s: string;
  /** Critère que la phrase dit détailler : « la valeur technique se décompose ainsi ». */ of?: string;
  written?: number;
  parent?: string;
}
/** Poids écrit sur une ligne de tableau : « 40 % », « 40 points », « Pondération : 40 ». */
function scoreIn(row: string): [string | undefined, boolean] {
  const pc = row.match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
  if (pc) return [pc[1], false];
  const pt =
    row.match(/(\d{1,3}(?:[.,]\d+)?)\s*(?:points?|pts?)\b/i) ??
    row.match(
      /(?:^| \| )(?:points?|note|pondération|ponderation|poids|coefficient|coef\.?|barème|bareme)[^:|]{0,20} : (\d{1,3}(?:[.,]\d+)?)(?= \||$)/i,
    );
  return [pt?.[1], !!pt];
}
/** « Les offres sont jugées sur la qualité technique » : seul ce qui est jugé nomme le critère. */
const JUDGED =
  /^.*?(?:jugée?s?|notée?s?|évaluée?s?|appréciée?s?|classée?s?|sélectionnée?s?|examinée?s?|départagée?s?|choisie?s?|choisirons|jugerons|attribuée?s?|retenue?s?|(?:retiendrons|comparerons|classerons|sélectionnerons)(?:\s(?:les?|la|vos)\s\p{L}+)?)\s+(?:sur|selon|d['’]après|au regard d(?:e|es|u)|en fonction d(?:e|es|u)|à partir d(?:e|es|u))\s+(?:les |des )?(?:critères\s+(?:suivants\s*)?:?\s*)?/iu;
/** « Le prix compte pour », « Critère 1 - Prix », « valeur technique pondérée à », « méthode sur » : le nom du critère, seul. */
const criterionLabel = (s: string): string =>
  s
    .replace(/^[\s,;]+/, '')
    .replace(/^(.{4,70}?),\s(?:appréciée?s?|jugée?s?|évaluée?s?|notée?s?|mesurée?s?|analysée?s?|calculée?s?)\s.*$/iu, '$1')
    .replace(/^\d{1,2}(?:\.\d+)*\s*[.)–-]\s*(?=\p{L})/u, '')
    .replace(/[\s,]*(?:\(?dont\)?|se décomposant (?:en|comme suit)|détaillée? comme suit)\s*:?\s*$/iu, '')
    .replace(JUDGED, '')
    .replace(/^(?:et|puis|ainsi que)\s+/i, '')
    .replace(/^crit[èe]re\s*(?:n°\s*)?\d+\s*[-–:.]?\s*/i, '')
    .replace(/^((?:les?|la|l['’])\s*(?=\p{L}{3})[^,;:]{3,50}?\set\s)(?:l['’]|la\s|le\s|les\s)/iu, '$1')
    .replace(/^(?:les?|la|l['’])\s*(?=\p{L}{3})/iu, '')
    .replace(
      /\s+(?:compte(?:nt|ra|ront)?|(?:est|sont|sera|seront)?\s*(?:pondérée?s?|notée?s?|évaluée?s?)|représentent?|valent|vaut|interviennent|intervient)(?:\s+(?:pour|à|sur|à hauteur de))?$/i,
      '',
    )
    .replace(/\s+(?:pour|à|sur|:)$/i, '')
    .trim();
/** Critères et poids d'une phrase : « prix (35 points) », « Prix : 40 points », « Critère 2 - Valeur technique : coefficient 6 ». */
function scoresIn(source: string): [string, string, boolean][] {
  const s = source.replace(/[\s:;,.]+$/, '');
  // « On compte 50 % sur la technique, 30 % sur le tarif et 20 % sur la disponibilité » : le poids vient avant son critère.
  const before = [
    ...s.matchAll(
      /(\d{1,3}(?:[.,]\d+)?)\s*(%|points?\b)\s+(?:sur|pour|au titre d(?:e|u|es)|portent sur|concernent)\s+(.{3,90}?)(?=\s*(?:[,;]|(?:,\s*)?(?:et|puis|enfin))\s+(?:enfin\s+|et\s+)?\d{1,3}(?:[.,]\d+)?\s*(?:%|points?)|$)/giu,
    ),
  ];
  if (before.length > 1) return before.map((m): [string, string, boolean] => [criterionLabel(m[3]!), m[1]!, m[2] !== '%']);
  const one = s.match(/^([^:]{3,80}?)\s*:\s*(?:(coef\p{L}*\.?)\s*(?:de\s*)?)?(\d{1,3}(?:[.,]\d+)?)\s*(%|points?\b|pts?\b)?\s*\.?$/iu);
  const found: [string, string, boolean][] =
    one && (one[2] || one[4])
      ? [[one[1]!, one[3]!, one[4] !== '%']]
      : [
          ...s
            .replace(/^[^:]*:\s*/, '')
            .matchAll(/([A-Za-zÀ-ÿ’' -]{4,90}?)\s*(?:\(|:|,)?\s*(?:(coef[a-z]*\.?)\s*(?:de\s*)?)?(\d{1,3}(?:[.,]\d+)?)\s*(%|points?\b|pts?\b)?/gi),
        ].flatMap((m) => (m[2] || m[4] ? [[m[1]!, m[3]!, m[4] !== '%'] as [string, string, boolean]] : []));
  return found.map(([l, w, p]): [string, string, boolean] => [criterionLabel(l), w, p]).filter(([l]) => l.length > 2 && l.length < 80);
}
const DETAILS =
  /^(?:l['’]|la |le |les )?(.{3,80}?)\s+(?:se décompose|se répartit|se divise|se compose|est (?:détaillée?|décomposée?|répartie?|appréciée?|notée?|évaluée?|jugée?)|comprend|regroupe)\b[^:]{0,60}:/i;
const ABOUT = /\bcriteres? (?:suivants|ponderes|de jugement|d'attribution|de notation|de selection)|\bnotee?s? sur \d{2,3} points/,
  JUDGE = /\b(?:jug|not[ée]|compt|crit|pond|appreci|evalu|class|choisi|select|depart|retiend|reten)\w*/;
/** Critères d'une phrase ou d'une ligne. Hors d'un chapitre de notation, il faut que la phrase parle de juger et que ses poids fassent cent. */
export function criteriaIn(s: string, p: SourcePassage, chapter: boolean): Criterion[] {
  const norm = normalize(s),
    pairs =
      p.kind === 'tableau' && !s.includes(' | ') && s.includes(' : ')
        ? [[criterionLabel(s.slice(0, s.indexOf(' : '))), ...scoreIn(s)] as const]
        : s.includes(' | ')
          ? [[criterionLabel(s.split(' | ')[0]!.replace(/^[^:]+ : /, '')), ...scoreIn(s)] as const]
          : scoresIn(s);
  const list = pairs.flatMap(([label, w, points]): Criterion[] =>
    w && label.trim().length > 2 && !/^(?:sous-)?total\b/i.test(label.trim())
      ? [{ label: capitalize(label.trim()), weight: +w.replace(',', '.'), points: !!points, p, s }]
      : [],
  );
  const of = s.match(DETAILS)?.[1];
  if (of) for (const c of list) c.of = of;
  return chapter || ABOUT.test(norm) || (list.length > 1 && JUDGE.test(norm) && Math.abs(list.reduce((n, c) => n + c.weight, 0) - 100) < 0.6)
    ? list
    : [];
}
const sum = (l: Criterion[]) => l.reduce((n, c) => n + c.weight, 0),
  full = (l: Criterion[]) => Math.abs(sum(l) - 100) < 0.6;
/** Ramène un barème à cent, et range les sous-critères sous leur critère : ils y sont déjà comptés. */
export function nested(list: Criterion[]): { main: Criterion[]; under: Criterion[] } {
  const main: Criterion[] = [],
    under: Criterion[] = [],
    groups: Criterion[][] = [];
  for (const c of list) {
    const last = groups.at(-1)?.at(-1);
    if (
      last &&
      (last.p.id === c.p.id
        ? last.of === c.of
        : last.p.kind === c.p.kind &&
          last.p.section === c.p.section &&
          last.p.versionId === c.p.versionId &&
          !c.of &&
          !last.of &&
          !(c.p.kind === 'texte' && full(groups.at(-1)!)))
    )
      groups.at(-1)!.push(c);
    else groups.push([c]);
  }
  for (const g of groups) {
    // Une grille déjà complète, ou une phrase qui dit détailler un critère : ce groupe n'ajoute pas de critères, il en décrit un.
    const named =
      g[0]!.of &&
      main
        .map((m) => ({ m, near: jaccard(stems(m.label), stems(g[0]!.of!)) }))
        .filter((x) => x.near > 0.2 || normalize(x.m.label).startsWith(normalize(g[0]!.of!)))
        .sort((a, b) => b.near - a.near)[0]?.m;
    const total = sum(g),
      parent = named || (full(main) ? main.find((m) => Math.abs(m.weight - total) < 0.05 && g.length > 1) : undefined);
    if (parent) {
      for (const c of g)
        under.push({
          ...c,
          parent: parent.label,
          weight: Math.abs(total - parent.weight) < 0.05 ? c.weight : Math.round((c.weight * parent.weight * 10) / total) / 10,
        });
      continue;
    }
    if (full(main) && full(g)) continue; // la même grille, répétée ailleurs dans le dossier
    for (const c of g)
      if (/^dont\s/i.test(c.label) && main.length)
        under.push({ ...c, label: capitalize(c.label.replace(/^dont\s+(?:les? |la |l['’])?/i, '')), parent: main.at(-1)!.label });
      else main.push({ ...c });
  }
  // Sans « dont », un critère suivi de lignes dont la somme égale son poids est détaillé par elles.
  if (sum(main) > 100.5)
    for (let i = 0; i < main.length && sum(main) > 100.5; i++) {
      let n = 0,
        j = i + 1;
      while (j < main.length && n < main[i]!.weight - 0.05) n += main[j++]!.weight;
      if (j - i > 2 && Math.abs(n - main[i]!.weight) < 0.05)
        under.push(...main.splice(i + 1, j - i - 1).map((c) => ({ ...c, parent: main[i]!.label })));
    }
  const total = sum(main);
  if (total > 0 && main.every((c) => c.points) && Math.abs(total - 100) > 0.05)
    for (const c of [...main, ...under]) {
      c.written = c.weight;
      c.weight = Math.round((c.weight * 1000) / total) / 10;
    }
  return { main, under };
}
