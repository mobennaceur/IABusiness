/** Extraction de missions par règles : une section par profil, puis lecture des champs « Intitulé : valeur ». */
import type { Seniority } from '@shared/domain.ts';
import { diffDays, findDates, formatDay } from '@shared/dates.ts';
import { capitalize } from '@shared/format.ts';
import type { SourcePassage } from './analysis/types.ts';
import { CHATTER, DESIRED, LANGUAGES, MAIL_HEADER, SCRIPTING, WISHED } from './analysis/lexicon.ts';
import { rankOf } from './analysis/chapters.ts';
import { isJobHead, jobName, N, numberless, ROLE } from './analysis/jobs.ts';
import { certificationsIn, systemsIn, technologiesIn, toNumber } from './analysis/rules.ts';
import { dailyIn } from './analysis/values.ts';
import { isInfinitive } from './analysis/voice.ts';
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
  const times = normalize(title).match(/\(\s?x ?(\d{1,2})\s?\)|\bx ?(\d{1,2})$|\((\d{1,2}) ?x\s?\)/);
  if (times) return Math.max(1, Math.min(30, +(times[1] ?? times[2] ?? times[3])!));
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
      sure.filter((l) => /duree|\bdure(?:ra)?\b|mission (?:est |sera )?(?:de|d'une)\b|pour une periode|prevue? pour|engagement/.test(l)),
      new RegExp(span),
    ) ??
    read(sure, new RegExp(String.raw`(?:pour|pendant|durant|sur)\s+(?:environ |au moins |au minimum )?${span}`)) ??
    read(sure, new RegExp(String.raw`${span}\s*,?\s*(?:fermes?|renouvelables?|reconductibles?|a partir d|a compter d|des le|\(|$)`))
  );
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
        !/experience|seniorite|anciennete|pratique|minimum|confirme|\bau moins \d+ ans dans\b/.test(s) ||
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
  const said = lines
    .flatMap((l) => l.split(/(?<=[.;])\s+/))
    .map((l) => dailyIn(l))
    .find((x) => x)?.value;
  if (said) return said;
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
    if (
      v !== null &&
      v >= 100 &&
      v <= 3000 &&
      (daily || /par jour|\/ ?j(?:our)?\b/.test(l) || (v >= 250 && /\btarifs?\b/.test(l) && /\bmax\w*\b|\bplafond/.test(l)))
    )
      return v;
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
/** « Les magasins belges et néerlandais » : un pays, pas une langue à parler. */
const ABROAD =
  /\b(?:magasins?|sites?|clients?|equipes?|filiales?|agences?|marches?|usines?|societes?|collegues?|bureaux|entrepots?|partenaires?|interlocuteurs?|pays) (?:[a-z]+s? (?:et |, ))?(?:neerlandais|allemand|anglais|espagnol|italien|portugais|polonais|chinois|arabe)e?s?\b/g;
/** Temps partiel : la charge vendue n'est pas celle d'un poste à temps plein. */
const PART_TIME =
  /\bmi-temps\b|\btemps partiel\b(?:\s(?:possible|envisageable|accepté)(?:,\s\d jours? par semaine (?:au )?minimum)?)?|(?<!\b(?:sur site|sur place|présence|présentiel|télétravail|à distance|bureau|locaux)[^.;]{0,30})(?:\bà raison de |\b)(\d(?:[.,]\d)?|un|deux|trois|quatre) jours? par semaine(?! (?:sur site|sur place|en présentiel|de présence|de télétravail|à distance|à (?!raison|partir|compter)))/gi;
/** Conditions d'une mission : elles ont leur propre champ, ce ne sont pas des responsabilités. */
const TERMS =
  /\b(?:tjm|budget|tarif|demarrage|debut|arrivee|prise de poste|duree|teletravail|sur site|basee? a|experience|ans de|certifications?|anglais|francais|€|a partir du|nombre de)\b|^(?:lieu|competences?|langues?|profils?|technologies)\b/;
/** Niveau écrit en toutes lettres : « des profils seniors ». Il l'emporte sur celui que donnent les années d'expérience. */
const LEVELS: [Seniority, RegExp][] = [
  ['expert', /\bexperts?\b(?! (?:comptable|judiciaire))/],
  ['senior', /\bseniors?\b/],
  ['confirme', /\bconfirme(?:e|s|es)?\b/],
  ['junior', /\b(?:juniors?|debutante?s?)\b/],
];
/** « Compétences appréciées » : les puces qui suivent, jusqu'à la rubrique suivante, sont souhaitées. */
function wishedIn(body: SourcePassage[]): Set<SourcePassage> {
  const out = new Set<SourcePassage>();
  let wish = false;
  for (const p of body) {
    if (p.kind !== 'liste') wish = WISHED.test(normalize(p.text).replace(/\s*:$/, ''));
    else if (wish) out.add(p);
  }
  return out;
}
/** « Adobe Commerce, Shopify Plus ou équivalent » cite des exemples ; « pour les deux autres, on peut discuter » laisse le choix. */
const EXAMPLES = /\bou (?:un |une )?(?:equivalents?|similaires?|autres?)\b|\bpar exemple\b/,
  NEGOTIABLE = /\bpour (?:le|la|les) (?:deux |trois )?autres?\b[^.;]{0,20}\bon peut (?:discuter|former|voir)\b/,
  FIRM = /\b(?:obligatoires?|indispensables?|imperati\w+|exigee?s?|non negociable)\b/;
/** « Power BI pas nécessaire » : cité pour dire qu'on s'en passe. */
const NEEDLESS_SKILL = /\b(?:pas|non) (?:necessaires?|requise?s?|exigee?s?|demandee?s?|utiles?)\b|\binutiles?\b/;
/** Technologies, outils et savoir-faire d'un profil, exigés ou seulement appréciés. */
function skillsIn(body: SourcePassage[], own: SourcePassage[], head: string, field: (re: RegExp) => string | null): MissionDraft['skills'] {
  const req = field(
      /competences? (obligatoires?|requises?|techniques?|cles|attendues?|exigees?|indispensables?)|^(?:imperati(?:f|fs|ves?)|indispensables?|obligatoires?|exigee?s?|incontournables?)$/,
    ),
    nice = field(
      /competences? (appreciees?|souhaitees?|complementaires?)|(serait|seraient) un plus|^(?:appreciee?s?|souhaitee?s?|(?:les |un )?plus|bonus|atouts?)$/,
    ),
    wished = wishedIn(body),
    named = (c: string) => [...technologiesIn(c), ...systemsIn(c), ...SCRIPTING.filter(([re]) => re.test(c)).map(([, x]) => x)];
  const out = [
      ...items(req ?? '').map((x) => ({ name: bareSkill(x), required: true })),
      ...items(nice ?? '').map((x) => ({ name: bareSkill(x), required: false })),
    ],
    put = (name: string, required: boolean) => {
      const old = out.find((k) => normalize(k.name) === normalize(name));
      if (!old) out.push({ name, required });
      else old.required ||= required;
    };
  // Une technologie n'est exigée que si la proposition qui la cite ne la dit pas seulement appréciée, ni donnée en exemple.
  const listed = out.length > 0;
  for (const p of body)
    for (const c of sentences(p.text)
      .flatMap((x) => x.split(/\s*;\s+|,\s+(?=mais\s)/))
      .map((x) => normalize(x))) {
      const firm = NEGOTIABLE.test(c)
        ? new Set(
            c
              .split(/,\s+/)
              .filter((x) => FIRM.test(x))
              .flatMap(named),
          )
        : null;
      if (NEEDLESS_SKILL.test(c)) continue;
      const liked = wished.has(p) || DESIRED.test(c) || EXAMPLES.test(c);
      // Une rubrique dit déjà ce qui est exigé : les phrases n'y ajoutent que des souhaits.
      for (const name of named(c))
        if (!listed || (liked && !out.some((k) => normalize(k.name).includes(normalize(name))))) put(name, !liked && !(firm && !firm.has(name)));
    }
  // « Red Hat, Ansible, Control-M », « maîtrise de Jira et de Confluence » : une puce faite de noms propres, ou qui dit savoir faire, liste des compétences que le lexique ne connaît pas toutes.
  if (!req)
    for (const p of own.filter((x) => x.kind === 'liste')) {
      const t = p.text.replace(/[.;\s]+$/, ''),
        knows = LEAD_SKILL.test(t) && !/exp[ée]rience/i.test(t.split(' ')[0]!),
        parts = items(t.replace(LEAD_SKILL, '')).map((x) => x.replace(/^(?:de la |de l[’']|du |des |de |d[’'])/i, '')),
        required = !wished.has(p) && !DESIRED.test(normalize(t));
      if (
        PRESENCE.test(t) ||
        /\d{2,}|€|\bjours?\b|\bmois\b/.test(t) ||
        !(knows || (parts.length > 1 && parts.every((x) => /^[A-Z0-9]/.test(x) && x.split(' ').length < 4)))
      )
        continue;
      for (const name of parts.filter((x) => x.length < 40 && x.split(' ').length < 6))
        if (!out.some((k) => normalize(name).includes(normalize(k.name)))) put(capitalize(name), required);
    }
  for (const name of technologiesIn(normalize(head))) put(name, true);
  return out.filter((x, i, all) => all.findIndex((y) => normalize(y.name) === normalize(x.name)) === i);
}
/** « Siège de Vauclarens », « Entrepôt de Saint-Loup-des-Haies » : la ville se lit derrière le bâtiment. */
const BUILDING =
  /^(?:le\s|la\s|l[’'])?(?:siège|entrepôt|agence|site|bureaux?|locaux|usine|dépôt|campus|plateau)(?:\s(?:social|principale?|centrale?|technique))?\s(?:de\s|d[’']|du\s|à\s)/iu;
const TOWN = /^([A-ZÀ-Ý][\p{L}’'-]+(?:\s[A-ZÀ-Ý][\p{L}’'-]+)*)\s*(?:[,(–-]\s*\S|$)/u;
function cityIn(body: SourcePassage[], place: string | null): string | null {
  if (place) return place.split(/,|\(/)[0]!.trim().replace(BUILDING, '');
  const lines = body.map((p) => p.text),
    present = body.filter((p) => PRESENCE.test(p.text)).map((p) => p.text);
  return (
    lines.map((t) => t.match(PLACE)?.[1]).find(Boolean) ??
    present.map((t) => t.replace(BUILDING, '').match(TOWN)?.[1]).find((x) => x && !/^(?:présence|télétravail|lieu|site)/i.test(x)) ??
    lines
      .map(
        (t) =>
          t
            .replace(
              /(?:rattach\p{L}*(?:\([^)]*\))?|rend\p{L}* compte|rapport\p{L}*|confi\p{L}*|adress\p{L}*|écri\p{L}*|appart\p{L}*|grâce)\s(?:directement\s)?à\s/giu,
              ' ',
            )
            .match(/[\s,]à\s([A-ZÀ-Ý][\p{L}’'-]+(?:-[\p{L}’'-]+)*(?:\s[A-ZÀ-Ý][\p{L}’'-]+)?)(?=[,.;]|\s(?:et|ou|avec|pour|par)\s|$)/u)?.[1],
      )
      .find(Boolean) ??
    null
  );
}
/** « Du 5 avril au 29 octobre 2027 », « dispo au plus tard le 1er mars », « jusqu'au 31 décembre 2027 » : le début et la fin, tels que les phrases les donnent. */
function datesIn(body: SourcePassage[], near: string[]): { start: string | null; end: string | null } {
  let start: string | null = null,
    end: string | null = null;
  for (const p of body)
    for (const s of sentences(p.text)) {
      const n = normalize(s),
        d = findDates(s, near);
      if (!d.length) continue;
      if (d.length === 1 && d[0]!.until && /\bdu\s*$/.test(n.slice(0, d[0]!.index)) && !/entretiens?|soutenance|audition|visite/.test(n)) {
        start ??= d[0]!.day;
        end ??= d[0]!.until;
        continue;
      }
      if (d.length === 2 && /\bdu\s*$/.test(n.slice(0, d[0]!.index)) && /\bau\s*$/.test(n.slice(0, d[1]!.index)) && d[1]!.day > d[0]!.day) {
        start ??= d[0]!.day;
        end ??= d[1]!.day;
        continue;
      }
      for (const x of d) {
        const before = n.slice(Math.max(0, x.index - 60), x.index);
        if (/\b(?:jusqu'au|jusqu'a la fin d\w+|fin (?:prevue )?(?:le|au|:)|se termine le|s'acheve le)\s*$/.test(before)) end ??= x.day;
        else if (/demarrage|\bdebut|a partir|\bdes le|arrivee|dispo\w*|prise de poste|a compter d/.test(n)) start ??= x.day;
      }
    }
  return { start, end };
}
/** Conditions propres à un poste, qui ne sont ni une compétence ni une tâche. */
const CONDITION =
  /\bastreintes?\b|\bpermis (?:b|de conduire)\b|\bvehicule\b|\bdeplacements?\b|\btest technique\b|\bhabilitations?\b|\bcasier judiciaire\b|\bhoraires? (?:decales?|postes?)\b|\bvacations?\b/;
/** Lignes d'intendance d'une fiche : qui parle, à qui s'adresser, ou un intertitre laissé seul. */
const ASIDE = /^(?:manager|responsable|contact|message|de la part|a l'attention|interlocuteur|seniorite|niveau|contexte)\b|:$/;
/** Ce que la personne fera : les puces à l'infinitif d'abord, puis les phrases qui décrivent le poste. */
function dutiesIn(body: SourcePassage[]): string[] {
  const doing = body
      .filter(
        (p) =>
          p.kind === 'liste' &&
          isInfinitive(
            normalize(p.text)
              .replace(/^(?:s'\s?|se |en |y )/, '')
              .split(/[^a-z]/)[0]!,
          ),
      )
      .map((p) => capitalize(p.text.replace(/[.;\s]+$/, ''))),
    said = body
      .filter((p) => p.kind === 'texte')
      .flatMap((p) => sentences(p.text))
      .filter((x) => !ASIDE.test(normalize(x)) && !WISHED.test(normalize(x))),
    real = said.filter((x) => {
      const n = normalize(x);
      return (
        !TERMS.test(n) &&
        !CONDITION.test(n) &&
        !DESIRED.test(n) &&
        !/^(?:indispensable|imperatif|apprecie|souhaite|ideal|\d+ (?:mois|ans?)\b|c'\s?est |si c'|ce serait |situation |la stack\b|ces (?:technos?|competences?|outils)\b|on n'|un profil |pour (?:le|la|les) (?:senior|confirme|junior))|\bau moins \d+ ans\b|\b\d+ ans minimum\b|\b(?:pas|non) (?:necessaire|requis|exige)|\btemps partiel\b|\bmission (?:est|sera|dure)\b|\b(?:est|sont) (?:exigee?s?|obligatoires?|indispensables?|requise?s?)\b|\bobligatoires?\b[.,]/.test(
          n,
        )
      );
    });
  return [...doing, ...real];
}

type Head = { p: SourcePassage; i: number };
/** « Profil 2 : ingénieur DevOps (2 postes) », « PROFIL 2 - INGENIEUR DEVOPS » : le deuxième, dans les deux cas. */
const orderIn = (t: string): string | null => normalize(t).match(/^(?:profil|poste|mission|besoin|lot) ?(?:n° ?)?(\d{1,2}|[a-h])\b/)?.[1] ?? null;
/** Une liste de profils annoncée en tête, puis une fiche pour chacun : la fiche fait la mission, l'annonce complète son effectif. */
function folded(heads: Head[]): { heads: Head[]; told: Map<Head, string>; listed: Set<number> } {
  const listed = heads.filter((h) => heads.some((x) => Math.abs(x.i - h.i) === 1)),
    full = heads.filter((h) => !listed.includes(h)),
    same = (a: string, b: string) => (orderIn(a) !== null && orderIn(a) === orderIn(b)) || normalize(jobName(a)) === normalize(jobName(b));
  const pairs = listed.map((h) => [h, full.find((x) => same(h.p.text, x.p.text))] as const);
  if (!listed.length || pairs.some(([, x]) => !x)) return { heads, told: new Map(), listed: new Set() };
  return { heads: full, told: new Map(pairs.map(([h, x]) => [x!, h.p.text])), listed: new Set(listed.map((h) => h.i)) };
}
/** Le chapitre qui vaut pour tous les profils : « Conditions communes », « Modalités générales ». Une fiche qui dit autre chose l'emporte. */
const COMMON_TERMS =
  /\bconditions?\b|\bmodalites\b|\bcommun(?:e|s|es)?\b|\b(?:tous|toutes) les (?:profils|postes|missions|besoins)\b|\bgenerales\b|\binformations? pratiques?\b/;
/** « Le mot de Karim sur les profils 2 et 3 » : ce qui suit complète les fiches qu'il cite. */
const ON_PROFILES = /\b(?:profils?|postes?|missions?|besoins?) (?:n° ?)?((?:\d{1,2}|[a-h])(?: ?(?:,|et|&) ?(?:\d{1,2}|[a-h]))+)\b/;
/** « Le senior a 8 ans d'expérience », « pour les confirmés, 4 ans minimum » : une même fiche distingue plusieurs personnes. */
const BY_LEVEL =
  /\b(?:le|la|les|un|une|deux|trois|quatre) (?:plus )?(?:seniors?|confirmee?s?|juniors?|experts?|experimentee?s?|premiers?|premieres?|seconde?s?|autres)\b/;
const byLevel = (body: SourcePassage[], what: RegExp): string[] => {
  const l = body.flatMap((p) => sentences(p.text)).filter((s) => BY_LEVEL.test(normalize(s)) && what.test(normalize(s)) && s.length < 220);
  return l.length > 1 || (l.length === 1 && [...normalize(l[0]!).matchAll(new RegExp(what.source, 'g'))].length > 1)
    ? l.map((s) => capitalize(s.replace(/[.;\s]+$/, '')))
    : [];
};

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
      .filter((p) => p.kind !== 'texte' || !(MAIL_HEADER.test(normalize(p.text)) || (CHATTER.test(normalize(p.text)) && p.text.length < 160))),
    near = [...new Set(passages.flatMap((p) => findDates(p.text)).map((d) => d.day))];
  const named = passages
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.kind === 'titre' && /\b(mission|profil|poste|lot)\b\s*(n[°o]\s*)?\d|^\d*\s*(mission|profil|poste|besoin)\b/i.test(p.text)),
    jobs = passages.map((p, i) => ({ p, i })).filter(({ p }) => p.kind === 'titre' && isJobHead(p.text)),
    series = withSiblings(passages, jobs),
    { heads, told, listed } = folded(
      named.length > 1 || named.some(({ p }) => /\d|\s[A-Za-z]\s?[-–:]/.test(p.text)) ? named : series.length ? series : named,
    ),
    common = heads.length ? passages.slice(0, heads[0]!.i).filter((_p, i) => !listed.has(i)) : passages,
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
  const terms = heads.length ? [...common, ...extra].filter((p) => p.kind !== 'titre' && COMMON_TERMS.test(normalize(p.section ?? ''))) : [],
    asides: { who: string[]; body: SourcePassage[] }[] = [];
  /** Le corps d'une fiche, sans ce qu'un intertitre adresse à d'autres fiches. */
  const bodyOf = (from: number, to: number | undefined): SourcePassage[] => {
    const out: SourcePassage[] = [];
    let aside: SourcePassage[] | null = null;
    for (const p of passages.slice(from, to)) {
      if (p.kind === 'titre') {
        const who = normalize(p.text).match(ON_PROFILES)?.[1];
        aside = who ? [] : null;
        if (who) {
          asides.push({ who: who.split(/[^a-z\d]+|\bet\b/).filter(Boolean), body: aside! });
          continue;
        }
      }
      (aside ?? out).push(p);
    }
    return out;
  };
  for (const [k, p] of extra.entries()) {
    const who = p.kind === 'titre' ? normalize(p.text).match(ON_PROFILES)?.[1] : undefined;
    if (who) {
      const next = extra.findIndex((x, j) => j > k && x.kind === 'titre');
      asides.push({ who: who.split(/[^a-z\d]+|\bet\b/).filter(Boolean), body: extra.slice(k + 1, next < 0 ? undefined : next) });
    }
  }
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
            title: jobName(h.p.text.replace(/^[\d.\s]*(?=(?:mission|profil|poste|lot|besoin)\b)/i, '')),
            head: h.p.text,
            order: orderIn(h.p.text),
            told: told.get(h) ?? '',
            body: bodyOf(h.i + 1, heads[k + 1]?.i ?? (stop >= 0 ? h.i + 1 + stop : undefined)),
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
    const order = 'order' in rest ? rest.order : null,
      body = [
        ...own,
        ...asides.filter((a) => order !== null && a.who.includes(String(order))).flatMap((a) => a.body),
        ...(heads.length ? about(title) : []),
      ],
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
    const lines = body.map((p) => normalize(p.text)),
      { start, end } = datesIn(body, near),
      months = start && end && end > start ? Math.max(1, Math.round(diffDays(start, end) / 30.44)) : null,
      dur = durationIn(lines) ?? (months ? { months, upTo: null } : null) ?? durationIn(terms.map((p) => normalize(p.text))),
      PLACED = /^(lieu|localisation|site|ville|base)/,
      place = field(PLACED),
      wide = normalize(`${context} ${text}`);
    // Deux niveaux dans la même fiche : le moins exigeant ouvre la recherche, chaque exigence reste écrite dans les conditions.
    const levels = byLevel(body, /\b\d{1,2} ans?\b/),
      rates = byLevel(body, /\b\d{3,4} ?(?:€|euros?)/),
      min = levels.length ? Math.min(...levels.map((s) => yearsIn([`experience : ${normalize(s)}`]) ?? 99)) : yearsIn(lines),
      shifted = body
        .flatMap((p) => sentences(p.text))
        .filter(
          (s) => /\bdemarrage|\bdebut/.test(normalize(s)) && /\b(?:un poste|le premier|le second|les deux autres|l'autre)\b/.test(normalize(s)),
        );
    const partly =
      [...new Set([...`${headText}. ${text}`.matchAll(PART_TIME)].map((m) => m[0].toLowerCase()))].slice(0, 2).join(', ') ||
      (text.match(/(?<!\p{L})à\s\d{2}\s?%(?:\s\([^)]{4,60}\))?(?!\s(?:de|du|des)\s)/u)?.[0] ?? '');
    const level =
      LEVELS.find(
        ([, re]) =>
          re.test(normalize(headText || title)) ||
          lines.some((l) =>
            sentences(l).some(
              (x) =>
                !/\bpeut (?:se discuter|convenir|s'envisager|etre etudie)|\benvisageable|\bacceptee?s?\b|\bplus junior\b/.test(x) &&
                /\b(?:profils?|consultants?|candidats?|personnes?|niveau|seniorite|(?:re)?cherch\w+|faut|veut|voulons)\b/.test(x) &&
                re.test(x),
            ),
          ),
      )?.[0] ?? null;
    const first = body.find((p) => p.kind === 'texte' && !ASIDE.test(normalize(p.text)))?.text ?? '',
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
    const added = asides
      .filter((a) => order !== null && a.who.includes(String(order)))
      .flatMap((a) => a.body.flatMap((p) => sentences(p.text)))
      .filter((x) => {
        const k = normalize(x),
          who = k.match(new RegExp(ROLE.slice(3, -1)))?.[0];
        return (DESIRED.test(k) || FIRM.test(k)) && (!who || normalize(head).includes(who.replace(/s$/, '')));
      })
      .map((x) => capitalize(x.replace(/[.;\s]+$/, '')));
    const mine = shared
      .filter((x) => !/:\s*$/.test(x))
      .filter((x) => {
        const who = normalize(x).match(new RegExp(String.raw`^(?:les?|la|l') ?(${ROLE.slice(3, -1)})\b`))?.[1];
        return !who || /^(?:consultant|intervenant|profil)/.test(who) || normalize(head).includes(who.replace(/s$/, ''));
      });
    const conditions = body
        .flatMap((p) => (p.kind === 'liste' ? [p.text] : sentences(p.text)))
        .filter((x) => CONDITION.test(normalize(x)) && x.length < 220)
        .map((x) => capitalize(x.replace(/[.;\s]+$/, ''))),
      functional = field(/competences? (fonctionnelles?|metiers?)|connaissances? (fonctionnelles?|metiers?)/);
    // Une langue ou une certification seulement appréciée ne barre pas la route à un candidat : elle rejoint les compétences souhaitées.
    const wished = wishedIn(body),
      clauses = body.flatMap((p) =>
        sentences(p.text)
          .flatMap((x) => x.split(/\s*;\s+/))
          .map((x) => ({ n: normalize(x), wish: wished.has(p) || DESIRED.test(normalize(x)) || /^apprecie/.test(normalize(x)) })),
      ),
      firm = clauses.filter((x) => !x.wish),
      soft = clauses.filter((x) => x.wish),
      speaks = (list: typeof clauses) =>
        LANGUAGES.filter(([re, l]) => l !== 'Français' && list.some((x) => re.test(x.n.replace(ABROAD, ' ')) && !NEEDLESS.test(x.n))).map(
          ([, name]) => name,
        );
    const languages = speaks(firm),
      certifications = certificationsIn(firm.map((x) => x.n).join('\n')),
      extras = [
        ...speaks(soft).filter((x) => !languages.includes(x)),
        ...certificationsIn(soft.map((x) => x.n).join('\n')).filter((x) => !certifications.includes(x)),
      ],
      skills = skillsIn([...own, ...(heads.length ? about(title) : [])], own, headText, field);
    return {
      title: head,
      headcount: Math.max(
        headcountIn(n, headText ? numberless(headText) : head),
        'told' in rest && rest.told
          ? headcountIn(
              '',
              numberless(String(rest.told)).replace(/^(?:profil|poste|mission|besoin|lot)\s*(?:n°\s*)?(?:\d{1,2}|[a-h])\s*[-–:.)]\s*/i, ''),
            )
          : 1,
      ),
      context: truncate(`${context} ${first}`.trim(), 900),
      responsibilities: dutiesIn([...own, ...(heads.length ? about(title) : [])]).slice(0, 6),
      skills: [
        ...skills,
        ...extras.filter((x) => !skills.some((k) => normalize(k.name) === normalize(x))).map((name) => ({ name, required: false })),
      ],
      functionalSkills: [
        ...items(functional ?? '').map(bareSkill),
        ...SECTORS.filter((s) => normalize(text).includes(normalize(s))).map((s) => `Secteur ${s}`),
      ],
      seniority:
        (levels.length ? null : level) ?? (min === null ? null : min >= 12 ? 'expert' : min >= 8 ? 'senior' : min >= 3 ? 'confirme' : 'junior'),
      minYears: min,
      certifications,
      languages: languages.map((name) => ({
        name,
        level: n.match(new RegExp(`${normalize(name)}[^.;]{0,30}?\\b(courant|bilingue|professionnel|technique|intermediaire|lu|c1|c2|b2)\\b`))?.[1],
      })),
      city: cityIn(
        body,
        place ??
          terms
            .map((p) => p.text)
            .find((t) => PLACED.test(normalize(t).split(':')[0] ?? '') && /:/.test(t))
            ?.split(/\s*:\s*/)
            .slice(1)
            .join(' : ') ??
          null,
      ),
      remotePolicy:
        [place?.split(',').slice(1).join(',').trim()].find((x) => x && PRESENCE.test(x)) ||
        presenceIn(body) ||
        presenceIn(terms) ||
        (wide.match(/\d+ jours? (?:de teletravail|sur site)[^.]*/)?.[0] ?? null),
      startOn: start ?? datesIn(terms, near).start,
      durationMonths: dur?.months ?? null,
      rateCeiling: ceilingIn(lines) ?? ceilingIn(terms.map((p) => normalize(p.text))),
      constraints: [
        ...new Set([
          ...(partly ? [capitalize(partly)] : []),
          ...(dur?.upTo ? [`Durée de ${dur.months} à ${dur.upTo} mois dans le dossier : ${dur.months} mois retenus.`] : []),
          ...(end ? [`Fin de mission : ${formatDay(end)}`] : []),
          ...levels,
          ...rates,
          ...added,
          ...shifted.map((s) => capitalize(s.replace(/[.;\s]+$/, ''))),
          ...conditions,
          ...(heads.length ? [] : alsoAsked(n, headcountIn(n, head))),
          ...mine,
        ]),
      ].slice(0, 10),
    };
  });
}
