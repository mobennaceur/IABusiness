/** Extraction de missions par règles : une section par profil, puis lecture des champs « Intitulé : valeur ». */
import type { Seniority } from '@shared/domain.ts';
import { diffDays, findDates } from '@shared/dates.ts';
import { capitalize } from '@shared/format.ts';
import type { SourcePassage } from './analysis/types.ts';
import { CHATTER, DESIRED, LANGUAGES, MAIL_HEADER } from './analysis/lexicon.ts';
import { rankOf } from './analysis/chapters.ts';
import { certificationsIn, systemsIn, technologiesIn, toNumber } from './analysis/rules.ts';
import { WORD_NUM } from './analysis/values.ts';
import { normalize, sentences, tidy, truncate } from './text.ts';

export interface MissionDraft {
  title: string;
  headcount: number;
  context: string;
  responsibilities: string[];
  skills: { name: string; required: boolean }[];
  functionalSkills: string[];
  seniority: Seniority | null;
  minYears: number | null;
  certifications: string[];
  languages: { name: string; level?: string }[];
  city: string | null;
  remotePolicy: string | null;
  startOn: string | null;
  durationMonths: number | null;
  rateCeiling: number | null;
  constraints: string[];
}
const items = (s: string) =>
  s
    .split(/\s*[,;]\s*|\s+et\s+/)
    .map((x) => x.replace(/\.$/, '').trim())
    .filter((x) => x.length > 1 && x.length < 60);
const N = `(\\d+|${Object.keys(WORD_NUM)
    .sort((a, b) => b.length - a.length)
    .join('|')})`,
  ROLE = String.raw`(?:ingenieurs?|consultants?|developpeurs?|profils?|architectes?|chefs? de projets?|administrateurs?|analystes?|experts?|techniciens?|postes?|intervenants?|integrateurs?|testeurs?|formateurs?|urbanistes?|designers?|graphistes?|auditeurs?|coachs?|recetteurs?|responsables? (?:applicati[a-z]+|d'application|de (?:domaine|production|recette|test|projet|lot|service)|technique|fonctionnel)s?|directeurs? de (?:projets?|programmes?)|coordinateurs?|coordonnateurs?|gestionnaires? (?:applicati[a-z]+|d'applications?|de (?:configurations?|changements?|incidents?|parc|parametrage|projets?|sinistres|dossiers|contrats))|pilotes? (?:d'exploitation|de (?:production|projets?|lots?|services?))|superviseurs?|exploitants? (?:informatiques?|applicatifs?)|assistants? (?:a |de )?(?:maitrise d'ouvrage|moa)|amoa|charges? (?:de (?:recette|projets?|deploiement|support)|d'(?:exploitation|etudes))|redacteurs? techniques?|ergonomes?|webmasters?|pmo|(?:service delivery|delivery|release|change|incident|product|project) managers?|business analysts?|product owners?|scrum masters?|tech leads?|leads? (?:tech|dev|qa|developpeurs?)|devops|sre\b|data (?:engineers?|scientists?|analysts?|stewards?)|dba)`;
/** « Maîtrise de Kubernetes », « bonne connaissance de Terraform » : la compétence est Kubernetes, Terraform. */
const LEAD_SKILL =
  /^(?:(?:très )?(?:bonnes?|solides?|excellentes?|parfaites?|fortes?)\s)?(?:ma[iî]trise|connaissances?|pratique|exp[ée]riences?|expertise|comp[ée]tences?|usage|utilisation|savoir-faire|notions?|langages?|outils?|technologies?|environnements?)(?:\s(?:avancée?s?|approfondies?|solides?|opérationnelles?|confirmée?s?|significatives?|courante|techniques?))*\s(?:(?:en|de la|des|du|de|sur|avec|dans|le|la|les)\s|(?:de l|d|l)[’'])*/i;
export const bareSkill = (s: string): string => {
  const b = s.trim().replace(LEAD_SKILL, '').trim();
  return b.length > 1 ? b : s.trim();
};
/** Nombre de personnes demandées. L'équipe déjà en place chez le client ne compte pas. */
function headcountIn(n: string, title: string): number {
  const said =
    n.match(
      new RegExp(
        String.raw`(?:nombre (?:de |d')(?:profils?|postes?|consultants?|personnes|intervenants?|ressources?|etp)(?: [a-z]+)?|effectif(?: demande| attendu)?|postes? a pourvoir)\s*:\s*${N}\b`,
      ),
    )?.[1] ??
    n.match(
      new RegExp(
        String.raw`\b(?:mission mobilise|besoin (?:porte sur|est de)|recherch\w+|demand\w+|mobiliser)\s+${N}\s+(?:personnes|equivalents? temps plein|etp|ressources?|collaborateurs?)\b`,
      ),
    )?.[1];
  if (said) return Math.max(1, Math.min(30, toNumber(said)));
  const text = `${normalize(title)} \n ${n}`,
    seen: number[] = [];
  for (const m of text.matchAll(new RegExp(String.raw`\b${N}(?:\s*\(\s*\d+\s*\))?\s+(?:[a-z]+ )?${ROLE}\b`, 'g'))) {
    if (
      /\b(?:equipes?|composee?s?|parmi|compte|aux cotes|encadr\w+|manage\w*|anime\w*|deja|actuelle\w*|reunit|avec)\b[^.;\n]{0,40}$/.test(
        text.slice(Math.max(0, m.index - 60), m.index),
      )
    )
      continue;
    const k = toNumber(m[1]!),
      rest = text.slice(m.index + m[0].length, m.index + m[0].length + 70);
    if (k < 1 || k > 30) continue;
    // « 8 développeurs de la régie ; 2 développeurs sont demandés » : la demande l'emporte sur l'équipe en place.
    if (
      /^[^.;\n]{0,45}\b(?:demandee?s?|attendue?s?|recherchee?s?|souhaitee?s?|requis|a pourvoir|a fournir)\b/.test(rest) ||
      /\b(?:recherch\w+|besoin de|mission porte sur|demand\w+|souhait\w+|fournir|proposer)\b[^.;\n]{0,30}$/.test(
        text.slice(Math.max(0, m.index - 50), m.index),
      )
    )
      return k;
    if (!/^ (?:de la|du|de l'|des|internes?|en place)\b/.test(rest)) seen.push(k);
  }
  return seen[0] ?? 1;
}
/** Durée de mission en mois. Une fourchette est lue sur sa borne basse, la seule qui engage le client. La mention « durée » passe avant « pour 12 mois », puis « 12 mois renouvelables ». */
function durationIn(lines: string[]): { months: number; upTo: number | null } | null {
  const span = String.raw`\b${N}\s*(?:(?:a|-|–|et|ou)\s*${N}\s*)?(mois|ans?|annees?)\b`, // « Au moins 5 ans d'expérience. Durée : 12 mois. », « 18 mois, dont 3 mois de période d'essai » : on n'écarte que la proposition concernée.
    sure = lines
      .flatMap((l) => l.split(/(?<=[.;])\s+|,\s+(?=dont\b|apres\b|avec\b)/))
      .filter((l) => !/experience|anciennete|garantie|preavis|periode d'essai/.test(l));
  const read = (list: string[], re: RegExp) => {
    for (const l of list) {
      const m = l.match(re);
      if (m) {
        const k = m[3] === 'mois' ? 1 : 12;
        return { months: toNumber(m[1]!) * k, upTo: m[2] ? toNumber(m[2]) * k : null };
      }
    }
    return null;
  };
  return (
    read(
      sure.filter((l) => /duree|\bdure(?:ra)?\b|mission (?:de|d'une)|pour une periode|prevue? pour|engagement/.test(l)),
      new RegExp(span),
    ) ??
    read(sure, new RegExp(String.raw`(?:pour|pendant|durant|sur)\s+(?:environ |au moins |au minimum )?${span}`)) ??
    read(sure, new RegExp(String.raw`${span}\s*,?\s*(?:fermes?|renouvelables?|reconductibles?|a partir d|a compter d|des le|\(|$)`))
  );
}
/** « Durée : du 1er mars 2027 au 31 août 2027 » : deux dates valent une durée. */
function spanOf(lines: string[]): { months: number; upTo: number | null } | null {
  for (const l of lines) {
    const d = findDates(l),
      n = normalize(l);
    if (d.length === 2 && /duree|periode|mission/.test(n) && /\bdu\s*$/.test(n.slice(0, d[0]!.index)) && d[1]!.day > d[0]!.day)
      return { months: Math.max(1, Math.round(diffDays(d[0]!.day, d[1]!.day) / 30.44)), upTo: null };
  }
  return null;
}
/** Autres profils cités dans la même demande : une mission par profil, pour que chacun ait ses candidats et son prix. */
function alsoAsked(n: string, count: number): string[] {
  const all = [...n.matchAll(new RegExp(String.raw`\b${N}(?:\s*\(\s*\d+\s*\))?\s+((?:[a-z]+ )?${ROLE})\b`, 'g'))].filter(
      (m) =>
        !/\b(?:equipes?|composee?s?|parmi|compte|aux cotes|encadr\w+|deja|actuelle\w*|avec|rejoint)\b[^.;\n]{0,40}$/.test(
          n.slice(Math.max(0, m.index - 60), m.index),
        ) &&
        !/^ (?:de la|du|de l'|des|internes?|en place)\b/.test(n.slice(m.index + m[0].length)) &&
        toNumber(m[1]!) <= 30,
    ),
    kinds = new Map(all.map((m) => [m[2]!.replace(/s\b/g, ''), `${m[1]} ${m[2]}`]));
  return kinds.size > 1 && /\b(?:recherch\w+|demand\w+|besoin|attendu\w*)\b/.test(n)
    ? [
        `La demande cite plusieurs profils (${[...kinds.values()].slice(0, 3).join(', ')}) : créez une mission pour chacun. ${count > 1 ? `${count} postes sont comptés ici.` : 'Un seul poste est compté ici.'}`,
      ]
    : [];
}
/** Années d'expérience exigées : « 8 à 10 ans » demande au moins 8 ans. L'âge de l'entreprise n'en est pas. */
function yearsIn(lines: string[]): number | null {
  for (const l of lines)
    for (const s of l.split(/(?<=[.;])\s/)) {
      if (
        !/experience|seniorite|anciennete|pratique|minimum|confirme/.test(s) ||
        /\b(?:existe|fondee?|creee?) (?:depuis|en|il y a)|depuis (?:plus de )?\d+ ans/.test(s)
      )
        continue;
      const m = s.match(new RegExp(String.raw`\b${N}\s*(?:(?:a|-|–|et)\s*${N}\s*)?(?:ans?|annees?)\b`));
      if (m) return toNumber(m[1]!);
    }
  return null;
}
/** Plafond de TJM : la borne haute quand le client donne une fourchette. */
function ceilingIn(lines: string[]): number | null {
  for (const l of lines) {
    const daily = /\btjm\b|taux journalier|tarif journalier|prix (?:plafond|maximum|journalier)|plafond (?:journalier|tarifaire)/.test(l);
    if (!daily && !/plafond|budget|tarif|prix/.test(l)) continue;
    // « 120 000 € pour la mission, soit 600 € par jour » : le montant par jour passe avant les autres.
    const all = [
        ...l.matchAll(
          /(\d[\d ]*(?:[.,]\d+)?)\s*(?:€|euros?)?\s*(?:(?:a|et|-|–)\s*(\d[\d ]*(?:[.,]\d+)?))?\s*(?:€|euros?)(\s*(?:ht|hors taxes?)?\s*(?:par jour|\/ ?j(?:our)?\b))?/g,
        ),
      ],
      m = all.find((x) => x[3]) ?? all[0],
      v = m ? toNumber((m[2] ?? m[1]!).trim()) : null;
    if (v !== null && v >= 100 && v <= 3000 && (daily || /par jour|\/ ?j(?:our)?\b/.test(l))) return v;
  }
  return null;
}
const PLACE =
  /(?:\bbas[ée]e?s?|\bsitu[ée]e?s?|\blocaux|\bsite|\bagence|\bse déroule|\bposte)\s(?:(?:du client|de la mission|[a-zà-ÿ]{5,16})\s)?(?:à|de|d[’'])\s?([A-ZÀ-Ý][\p{L}’'-]+(?:[ -](?:sur|la|le|les|de|en|[A-ZÀ-Ý])[\p{L}’'-]*)*)/u;
const SECTORS = [
  'bancaire',
  'banque',
  'assurance',
  'santé',
  'transport',
  'industrie',
  'énergie',
  'secteur public',
  'télécom',
  'distribution',
  'agroalimentaire',
];

const PROFILE_HEAD = /^(?:profils?|postes?|intitules?(?: (?:du |de )\s?(?:poste|profil|mission))?|fonctions?|roles?|metiers?)\b/,
  PROFILE_FIELD =
    /^(?:nombre|nb|quantite|effectif|competences?|technologies|experience|seniorite|niveau|tjm|taux|tarif|budget|demarrage|debut|duree|lieu|site|localisation|presence|teletravail|langues?|certifications?)\b/;
/** « Nous cherchons un chef de projet MOA confirmé pour 6 mois » : le métier cité donne son nom à la mission. */
function roleIn(body: SourcePassage[]): string | null {
  for (const p of body) {
    const m = p.text.match(
      new RegExp(
        String.raw`\b(?:une?|des|\d{1,2})\s+((?:${ROLE.slice(3, -1)})(?:\s(?!pour\b|à\b|afin\b|et\b|ou\b|qui\b|dès\b|sur\b|dans\b|avec\b|au\b|chez\b)[\p{L}/+#.-]+){0,3})`,
        'iu',
      ),
    );
    if (m) return capitalize(m[1]!.replace(/[.,;:]+$/, ''));
  }
  return null;
}
/** Intitulé de métier : « 2) Deux développeurs Java / Angular », « 1. Product owner ». « Postes de travail » ou « Équipe projet » n'en sont pas. */
const JOB_HEAD = new RegExp(
    String.raw`^(?:(?:profil|poste|mission|lot) ?(?:n° ?)?\d* ?[:–-] ?)?(?:${N} |une? |des |le |la |l')?(?:[a-z]+ )?${ROLE.replace('profils?|', '').replace('|postes?', '')}\b`,
  ),
  numberless = (t: string) => t.replace(/^\s*(?:\d{1,2}(?:[.-]\d{1,2})*\s?[.)–:-]?|[a-hA-H]\s?[.)–:-])\s+/, '');
/** « Deux développeurs Java / Angular » → « Développeur Java / Angular » : l'effectif est lu à part. */
function jobTitle(head: string): string {
  const t = numberless(head)
    .replace(
      new RegExp(
        String.raw`^(?:${Object.keys(WORD_NUM)
          .filter((w) => w.length > 1)
          .join('|')}|\d{1,2})\s+`,
        'i',
      ),
      '',
    )
    .replace(/^(?:une?|des|les?|la)\s+/i, '')
    .replace(/\s*[,(–-]?\s*(?:à|a)\s(?:mi-temps|temps partiel|temps plein|plein temps)\)?$/i, '')
    .trim();
  return capitalize(
    /s$/.test(t.split(' ')[0]!) && new RegExp(String.raw`^${ROLE}$`).test(normalize(t.split(' ')[0]!)) ? t.replace(/^(\S+?)s(?=\s|$)/, '$1') : t,
  );
}
/** « 1) Chef de projet », « 2) Développeur », « 3) Gestionnaire de paie » : un titre qui continue la même numérotation, avec un corps de même nature, est un profil lui aussi, même si son métier nous est inconnu. */
const STEP = /^\s*(?:(?:profil|poste|besoin|mission)\s*)?(?:n°\s*)?(\d{1,2}|[a-hA-H])\s?[.)–:-]\s+\S/,
  stepOf = (t: string): number | null => {
    const m = t.match(STEP)?.[1];
    return !m ? null : /\d/.test(m) ? +m : m.toLowerCase().charCodeAt(0) - 96;
  };
const PROFILE_BODY =
  /\b(?:tjm|teletravail|sur site|ans d'experience|annees d'experience|experience|mi-temps|temps plein|temps partiel|demarrage|duree|a partir du|competences?|nombre de postes?|localisation|lieu)\b/;
function withSiblings(passages: SourcePassage[], jobs: { p: SourcePassage; i: number }[]): { p: SourcePassage; i: number }[] {
  const known = new Map(jobs.map((j) => [stepOf(j.p.text), j]));
  if (known.has(null) || jobs.length < 2) return jobs;
  const rank = rankOf(jobs[0]!.p.text),
    titles = passages.map((p, i) => ({ p, i })).filter(({ p }) => p.kind === 'titre'),
    out = [...jobs];
  for (const [k, t] of titles.entries()) {
    const n = stepOf(t.p.text);
    if (n === null || out.some((x) => x.i === t.i) || rankOf(t.p.text) !== rank || !out.some((x) => Math.abs(stepOf(x.p.text)! - n) === 1)) continue;
    const body = passages
      .slice(t.i + 1, titles[k + 1]?.i)
      .map((p) => normalize(p.text))
      .join(' ');
    if (PROFILE_BODY.test(body) && t.p.text.length < 90) out.push(t);
  }
  return out.sort((a, b) => a.i - b.i);
}
/** Ce qu'une rubrique d'une mission annonce : elle reste dans la mission, là où « Ce que nous attendons dans votre retour » en sort. */
const OWN_PART =
  /^(?:competences?|responsabilites?|contexte|missions?|taches?|activites?|lieu|localisation|duree|conditions?|environnement|livrables?|tjm|tarif|demarrage|experience|description|objectifs?|certifications?|langues?|savoir)/;
/** Rythme et présence, tels qu'écrits : « trois jours sur site par semaine et le reste en télétravail », « télétravail complet possible ». */
const PRESENCE = /télétravail|\bà distance\b|\bsur (?:site|place)\b|\bsur (?:notre|le) site\b|\bdans nos locaux\b|\bprésentiel\b/i;
function presenceIn(body: SourcePassage[]): string | null {
  for (const p of body)
    for (const s of sentences(p.text)) {
      if (!PRESENCE.test(s) || /^(?:lieu|localisation|site|ville)\s?:/i.test(s)) continue;
      const parts = s.replace(/[.\s]+$/, '').split(/,\s+/),
        from = parts.findIndex((x) => PRESENCE.test(x));
      return truncate(capitalize(parts.slice(from).join(', ')), 110);
    }
  return null;
}
/** « L'anglais n'est pas nécessaire » : une langue citée pour dire qu'on s'en passe. */
const NEEDLESS =
  /\b(?:n'est|ne sont|pas|aucune?|sans)\b[^.;]{0,20}\b(?:necessaires?|requise?s?|exigee?s?|demandee?s?|obligatoires?|indispensables?|utiles?|anglais|allemand)\b/;
/** Temps partiel : la charge vendue n'est pas celle d'un poste à temps plein. */
const PART_TIME =
  /\bmi-temps\b|\btemps partiel\b|(?<!\b(?:sur site|sur place|présence|présentiel|télétravail|à distance|bureau|locaux)[^.;]{0,30})(?:\bà raison de |\b)(\d(?:[.,]\d)?|un|deux|trois|quatre) jours? par semaine(?! (?:sur site|sur place|en présentiel|de présence|de télétravail|à distance))/gi;
/** Conditions d'une mission : elles ont leur propre champ, ce ne sont pas des responsabilités. */
const TERMS =
  /\b(?:tjm|budget|tarif|demarrage|debut|duree|teletravail|sur site|basee? a|experience|ans de|certifications?|anglais|francais|€|a partir du|nombre de)\b|^(?:lieu|competences?|langues?|profils?|technologies)\b/;
/** Niveau écrit en toutes lettres : « des profils seniors ». Il l'emporte sur celui que donnent les années d'expérience. */
const LEVELS: [Seniority, RegExp][] = [
  ['expert', /\bexperts?\b(?! (?:comptable|judiciaire))/],
  ['senior', /\bseniors?\b/],
  ['confirme', /\bconfirme(?:e|s|es)?\b/],
  ['junior', /\b(?:juniors?|debutante?s?)\b/],
];
export function extractMissions(source: SourcePassage[]): MissionDraft[] {
  const all = source.map(tidy);
  // « Profil A - Chef de projet MOE », seul sur sa ligne dans un courriel, ouvre une mission au même titre qu'un vrai titre.
  const opens = (p: SourcePassage): SourcePassage =>
    p.kind === 'texte' &&
    p.text.length < 110 &&
    !/[.;]$/.test(p.text) &&
    /^(?:profil|poste|mission|besoin)\s+(?:n°\s*)?(?:[a-z]|\d{1,2})\s*[-–:.)]\s*\S/i.test(p.text)
      ? { ...p, kind: 'titre' }
      : p;
  const passages = all
    .map(opens)
    .filter((p) => p.kind !== 'texte' || !(MAIL_HEADER.test(normalize(p.text)) || (CHATTER.test(normalize(p.text)) && p.text.length < 160)));
  const named = passages
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.kind === 'titre' && /\b(mission|profil|poste|lot)\b\s*(n[°o]\s*)?\d|^\d*\s*(mission|profil|poste|besoin)\b/i.test(p.text)),
    jobs = passages
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.kind === 'titre' && p.text.length < 90 && JOB_HEAD.test(normalize(numberless(p.text)))),
    series = withSiblings(passages, jobs),
    heads = named.length > 1 || named.some(({ p }) => /\d|\s[A-Za-z]\s?[-–:]/.test(p.text)) ? named : series.length ? series : named,
    common = heads.length ? passages.slice(0, heads[0]!.i) : passages,
    tail = heads.length ? passages.slice(heads.at(-1)!.i + 1) : [];
  // Un tableau d'un profil par ligne : chaque ligne est une mission, chaque colonne un de ses champs.
  const sheet = passages
    .filter((p) => p.kind === 'tableau')
    .map((p) => ({
      p,
      cells: p.text.split(' | ').map((c) => {
        const k = c.indexOf(' : ');
        return { head: k > 0 ? c.slice(0, k) : '', value: k > 0 ? c.slice(k + 3).trim() : c.trim() };
      }),
    }))
    .filter(
      ({ cells }) =>
        PROFILE_HEAD.test(normalize(cells[0]?.head ?? '')) &&
        cells.filter((c) => PROFILE_FIELD.test(normalize(c.head))).length > 1 &&
        cells[0]!.value.length > 2,
    );
  // La dernière mission s'arrête au premier titre qui n'est pas une de ses rubriques.
  const rank = heads.length ? rankOf(heads.at(-1)!.p.text) : 0,
    marks = tail.findIndex(
      (p, i) => p.kind === 'texte' && i > 1 && tail[i - 1]!.kind === 'liste' && tail.slice(0, i).filter((x) => x.kind === 'liste').length > 1,
    ),
    ends = tail.findIndex((p) => p.kind === 'titre' && (rankOf(p.text) <= rank || !OWN_PART.test(normalize(numberless(p.text))))),
    stop = marks >= 0 && (ends < 0 || marks < ends) ? marks : ends,
    extra = stop >= 0 ? tail.slice(stop) : [];
  const context = common
    .filter((p) => p.kind === 'texte' && !/^(consultation|demande|objet)\b/i.test(p.text))
    .map((p) => p.text)
    .join(' ');
  const blocks =
    !heads.length && sheet.length
      ? sheet.map(({ p, cells }) => ({
          title: cells[0]!.value,
          body: cells.slice(1).map((c): SourcePassage => ({
            ...p,
            kind: 'texte',
            text: `${/^(?:nombre|nb|quantite|effectif|postes?)\b/.test(normalize(c.head)) ? 'Nombre de postes' : /^competences?$/.test(normalize(c.head)) ? 'Compétences obligatoires' : c.head} : ${c.value}`,
          })),
        }))
      : heads.length
        ? heads.map((h, k) => ({
            title: jobTitle(
              h.p.text
                .replace(/^[\d.\s]*(?=(?:mission|profil|poste|lot|besoin)\b)/i, '')
                .replace(/^(mission|profil|poste|lot|besoin)\s*(n[°o]\s*)?(?:\d+\s*[.:,–)-]?|[a-z]\s?[.:,–)-])\s*/i, ''),
            ),
            head: h.p.text,
            body: passages.slice(h.i + 1, heads[k + 1]?.i ?? (stop >= 0 ? h.i + 1 + stop : undefined)),
          }))
        : [{ title: '', body: passages.filter((p) => p.kind !== 'titre') }];
  const shared = extra
    .filter((p) => p.kind !== 'titre')
    .flatMap((p) => sentences(p.text))
    .filter((s) =>
      /\b(doivent|doit|toute|obligatoire|écart|exig)|^(?:pas|aucune?)\s(?:de\s|d[’'])?(?:sous-trait|portage|indépendant|freelance)/i.test(s),
    );
  // « Pour le DevOps, l'idéal serait… », plus bas dans le message : le complément rejoint sa mission.
  const about = (title: string) => {
    const w = normalize(title)
      .split(/[^a-z0-9+#.]+/)
      .filter((x) => x.length > 3);
    return extra.filter((p) => {
      const m = normalize(p.text).match(
        /^(?:pour|concernant|s'agissant d[ue]) (?:le |la |les |l'|ce |cette |notre )?\s?([a-z][a-z +#.-]{2,40}?)[,:]/,
      )?.[1];
      return !!m && w.some((x) => m.split(' ').some((y) => y.replace(/s$/, '') === x.replace(/s$/, '')));
    });
  };
  return blocks.map(({ title, body: own, ...rest }): MissionDraft => {
    const body = [...own, ...(heads.length ? about(title) : [])],
      headText = 'head' in rest ? String(rest.head) : '';
    const text = body.map((p) => p.text).join('\n'),
      n = normalize(text),
      field = (re: RegExp) =>
        body
          .map((p) => p.text)
          .find((t) => re.test(normalize(t).split(':')[0] ?? ''))
          ?.split(/\s*:\s*/)
          .slice(1)
          .join(' : ')
          .replace(/\.$/, '') ?? null;
    const functional = field(/competences? (fonctionnelles?|metiers?)|connaissances? (fonctionnelles?|metiers?)/),
      req = field(/competences? (obligatoires?|requises?|techniques?|cles)/),
      nice = field(/competences? (appreciees?|souhaitees?|complementaires?)|(serait|seraient) un plus/),
      skills = [
        ...items(req ?? '').map((x) => ({ name: bareSkill(x), required: true })),
        ...items(nice ?? '').map((x) => ({ name: bareSkill(x), required: false })),
      ];
    // Une technologie n'est exigée que si la proposition qui la cite ne la dit pas seulement appréciée.
    if (!skills.length)
      for (const s of body.flatMap((p) => sentences(p.text)).flatMap((x) => x.split(/\s*;\s+|,\s+(?=mais\s)/))) {
        const c = normalize(s),
          required = !DESIRED.test(c);
        for (const name of [...technologiesIn(c), ...systemsIn(c)]) {
          const old = skills.find((k) => k.name === name);
          if (!old) skills.push({ name, required });
          else old.required ||= required;
        }
      }
    // « Red Hat, Ansible, Control-M », « maîtrise de Jira et de Confluence » : une puce faite de noms propres, ou qui dit savoir faire, liste des compétences que le lexique ne connaît pas toutes.
    if (!req)
      for (const p of own.filter((x) => x.kind === 'liste')) {
        const t = p.text.replace(/[.;\s]+$/, ''),
          knows = LEAD_SKILL.test(t) && !/exp[ée]rience/i.test(t.split(' ')[0]!),
          parts = items(t.replace(LEAD_SKILL, '')).map((x) => x.replace(/^(?:de la |de l[’']|du |des |de |d[’'])/i, '')),
          required = !DESIRED.test(normalize(t));
        if (
          PRESENCE.test(t) ||
          /\d{2,}|€|\bjours?\b|\bmois\b/.test(t) ||
          !(knows || (parts.length > 1 && parts.every((x) => /^[A-Z0-9]/.test(x) && x.split(' ').length < 4)))
        )
          continue;
        for (const name of parts.filter((x) => x.length < 40 && x.split(' ').length < 6))
          if (!skills.some((k) => normalize(k.name) === normalize(name) || normalize(name).includes(normalize(k.name))))
            skills.push({ name: capitalize(name), required });
      }
    if (headText)
      for (const name of technologiesIn(normalize(headText))) if (!skills.some((k) => k.name === name)) skills.push({ name, required: true });
    const lines = body.map((p) => normalize(p.text)),
      dur = durationIn(lines) ?? spanOf(body.map((p) => p.text)),
      place0 =
        body.map((p) => p.text.match(PLACE)?.[1]).find(Boolean) ??
        body
          .filter((p) => PRESENCE.test(p.text))
          .map((p) => p.text.match(/^([A-ZÀ-Ý][\p{L}’'-]+(?:\s[A-ZÀ-Ý][\p{L}’'-]+)*)\s*[,(–-]\s*\S/u)?.[1])
          .find((x) => x && !/^(?:présence|télétravail|lieu|site)/i.test(x)) ??
        body
          .map(
            (p) =>
              p.text.match(/[\s,]à\s([A-ZÀ-Ý][\p{L}’'-]+(?:-[\p{L}’'-]+)*(?:\s[A-ZÀ-Ý][\p{L}’'-]+)?)(?=[,.;]|\s(?:et|ou|avec|pour|par)\s|$)/u)?.[1],
          )
          .find(Boolean) ??
        null,
      start = body.flatMap((p) => (/demarrage|debut|a partir|des le/.test(normalize(p.text)) ? findDates(p.text) : []))[0],
      place = field(/^(lieu|localisation|site|ville)/),
      wide = normalize(`${context} ${text}`),
      min = yearsIn(lines),
      partly = [...new Set([...`${headText}. ${text}`.matchAll(PART_TIME)].map((m) => m[0].toLowerCase()))].slice(0, 2).join(', '),
      level =
        LEVELS.find(
          ([, re]) =>
            re.test(normalize(headText || title)) ||
            lines.some((l) =>
              sentences(l).some(
                (x) => /\b(?:profils?|consultants?|candidats?|personnes?|niveau|seniorite|recherch\w+|faut|veut|voulons)\b/.test(x) && re.test(x),
              ),
            ),
        )?.[0] ?? null;
    const first = body.find((p) => p.kind === 'texte')?.text ?? '',
      head =
        title ||
        roleIn(body) ||
        truncate(
          capitalize(
            passages.find(
              (p) =>
                (p.kind === 'titre' || p.text.length < 100) &&
                !/^(?:bonjour|bonsoir|madame|monsieur|objet|chere?s?|a l'attention)\b/.test(normalize(p.text)),
            )?.text ?? 'Mission',
          ),
          80,
        );
    const duties = body.filter((p) => p.kind === 'texte').flatMap((p) => sentences(p.text)),
      real = duties.filter((x) => !TERMS.test(normalize(x))),
      mine = shared.filter((x) => {
        const who = normalize(x).match(new RegExp(String.raw`^(?:les?|la|l') ?(${ROLE.slice(3, -1)})\b`))?.[1];
        return !who || /^(?:consultant|intervenant|profil)/.test(who) || normalize(head).includes(who.replace(/s$/, ''));
      });
    return {
      title: head,
      headcount: headcountIn(n, headText ? numberless(headText) : head),
      context: truncate(`${context} ${first}`.trim(), 900),
      responsibilities: (real.length ? real : duties).slice(0, 6),
      skills: skills.filter((s, i, a) => a.findIndex((x) => normalize(x.name) === normalize(s.name)) === i),
      functionalSkills: [
        ...items(functional ?? '').map(bareSkill),
        ...SECTORS.filter((s) => normalize(text).includes(normalize(s))).map((s) => `Secteur ${s}`),
      ],
      seniority: level ?? (min === null ? null : min >= 12 ? 'expert' : min >= 8 ? 'senior' : min >= 3 ? 'confirme' : 'junior'),
      minYears: min,
      certifications: certificationsIn(n),
      languages: LANGUAGES.filter(
        ([re, l]) =>
          l !== 'Français' &&
          body.some((p) =>
            sentences(p.text)
              .map(normalize)
              .some((x) => re.test(x) && !NEEDLESS.test(x)),
          ),
      ).map(([, name]) => ({
        name,
        level: n.match(new RegExp(`${normalize(name)}[^.;]{0,30}?\\b(courant|bilingue|professionnel|technique|intermediaire|lu|c1|c2|b2)\\b`))?.[1],
      })),
      city: place ? place.split(/,|\(/)[0]!.trim() : place0,
      remotePolicy:
        [place?.split(',').slice(1).join(',').trim()].find((x) => x && PRESENCE.test(x)) ||
        presenceIn(body) ||
        (wide.match(/\d+ jours? (?:de teletravail|sur site)[^.]*/)?.[0] ?? null),
      startOn: start?.day ?? null,
      durationMonths: dur?.months ?? null,
      rateCeiling: ceilingIn(lines),
      constraints: [
        ...(partly ? [capitalize(partly)] : []),
        ...(dur?.upTo ? [`Durée de ${dur.months} à ${dur.upTo} mois dans le dossier : ${dur.months} mois retenus.`] : []),
        ...(heads.length ? [] : alsoAsked(n, headcountIn(n, head))),
        ...mine,
      ].slice(0, 6),
    };
  });
}
