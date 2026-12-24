/** Extraction de missions par règles : une section par profil, puis lecture des champs « Intitulé : valeur ». */
import type { Seniority } from '@shared/domain.ts';
import { diffDays, findDates } from '@shared/dates.ts';
import { capitalize } from '@shared/format.ts';
import type { SourcePassage } from './analysis/types.ts';
import { LANGUAGES } from './analysis/lexicon.ts';
import { certificationsIn, systemsIn, technologiesIn, toNumber } from './analysis/rules.ts';
import { WORD_NUM } from './analysis/values.ts';
import { normalize, sentences, truncate } from './text.ts';

export interface MissionDraft {
  title: string; headcount: number; context: string; responsibilities: string[]; skills: { name: string; required: boolean }[]; functionalSkills: string[]; seniority: Seniority | null; minYears: number | null; certifications: string[];
  languages: { name: string; level?: string }[]; city: string | null; remotePolicy: string | null; startOn: string | null; durationMonths: number | null; rateCeiling: number | null; constraints: string[];
}
const items = (s: string) => s.split(/\s*[,;]\s*|\s+et\s+/).map((x) => x.replace(/\.$/, '').trim()).filter((x) => x.length > 1 && x.length < 60);
const N = `(\\d+|${Object.keys(WORD_NUM).sort((a, b) => b.length - a.length).join('|')})`, ROLE = '(?:ingenieurs?|consultants?|developpeurs?|profils?|architectes?|chefs? de projets?|administrateurs?|analystes?|experts?|techniciens?|postes?|intervenants?|integrateurs?|testeurs?|formateurs?|urbanistes?|designers?|graphistes?|auditeurs?|coachs?|business analysts?|product owners?|scrum masters?|tech leads?|devops|data (?:engineers?|scientists?|analysts?)|dba)';
/** « Maîtrise de Kubernetes », « bonne connaissance de Terraform » : la compétence est Kubernetes, Terraform. */
const LEAD_SKILL = /^(?:(?:très )?(?:bonnes?|solides?|excellentes?|parfaites?|fortes?)\s)?(?:ma[iî]trise|connaissances?|pratique|exp[ée]riences?|expertise|comp[ée]tences?|usage|utilisation|savoir-faire|notions?|langages?|outils?|technologies?|environnements?)(?:\s(?:avancée?s?|approfondies?|solides?|opérationnelles?|confirmée?s?|significatives?|courante|techniques?))*\s(?:(?:en|de la|des|du|de|sur|avec|dans|le|la|les)\s|(?:de l|d|l)[’'])*/i;
export const bareSkill = (s: string): string => { const b = s.trim().replace(LEAD_SKILL, '').trim(); return b.length > 1 ? b : s.trim(); };
/** Nombre de personnes demandées. L'équipe déjà en place chez le client ne compte pas. */
function headcountIn(n: string, title: string): number {
  const said = n.match(new RegExp(String.raw`(?:nombre (?:de |d')(?:profils?|postes?|consultants?|personnes|intervenants?|ressources?|etp)(?: [a-z]+)?|effectif(?: demande| attendu)?|postes? a pourvoir)\s*:\s*${N}\b`))?.[1] ?? n.match(new RegExp(String.raw`\b(?:mission mobilise|besoin (?:porte sur|est de)|recherch\w+|demand\w+|mobiliser)\s+${N}\s+(?:personnes|equivalents? temps plein|etp|ressources?|collaborateurs?)\b`))?.[1];
  if (said) return Math.max(1, Math.min(30, toNumber(said)));
  const text = `${normalize(title)} \n ${n}`, seen: number[] = [];
  for (const m of text.matchAll(new RegExp(String.raw`\b${N}(?:\s*\(\s*\d+\s*\))?\s+(?:[a-z]+ )?${ROLE}\b`, 'g'))) {
    if (/\b(?:equipes?|composee?s?|parmi|compte|aux cotes|encadr\w+|manage\w*|anime\w*|deja|actuelle\w*|reunit|avec)\b[^.;\n]{0,40}$/.test(text.slice(Math.max(0, m.index - 60), m.index))) continue;
    const k = toNumber(m[1]!), rest = text.slice(m.index + m[0].length, m.index + m[0].length + 70);
    if (k < 1 || k > 30) continue;
    // « 8 développeurs de la régie ; 2 développeurs sont demandés » : la demande l'emporte sur l'équipe en place.
    if (/^[^.;\n]{0,45}\b(?:demandee?s?|attendue?s?|recherchee?s?|souhaitee?s?|requis|a pourvoir|a fournir)\b/.test(rest) || /\b(?:recherch\w+|besoin de|mission porte sur|demand\w+|souhait\w+|fournir|proposer)\b[^.;\n]{0,30}$/.test(text.slice(Math.max(0, m.index - 50), m.index))) return k;
    if (!/^ (?:de la|du|de l'|des|internes?|en place)\b/.test(rest)) seen.push(k);
  }
  return seen[0] ?? 1;
}
/** Durée de mission en mois. Une fourchette est lue sur sa borne basse, la seule qui engage le client. La mention « durée » passe avant « pour 12 mois », puis « 12 mois renouvelables ». */
function durationIn(lines: string[]): { months: number; upTo: number | null } | null {
  const span = String.raw`\b${N}\s*(?:(?:a|-|–|et|ou)\s*${N}\s*)?(mois|ans?|annees?)\b`, // « Au moins 5 ans d'expérience. Durée : 12 mois. », « 18 mois, dont 3 mois de période d'essai » : on n'écarte que la proposition concernée.
    sure = lines.flatMap((l) => l.split(/(?<=[.;])\s+|,\s+(?=dont\b|apres\b|avec\b)/)).filter((l) => !/experience|anciennete|garantie|preavis|periode d'essai/.test(l));
  const read = (list: string[], re: RegExp) => { for (const l of list) { const m = l.match(re); if (m) { const k = m[3] === 'mois' ? 1 : 12; return { months: toNumber(m[1]!) * k, upTo: m[2] ? toNumber(m[2]) * k : null }; } } return null; };
  return read(sure.filter((l) => /duree|\bdure(?:ra)?\b|mission (?:de|d'une)|pour une periode|prevue? pour|engagement/.test(l)), new RegExp(span))
    ?? read(sure, new RegExp(String.raw`(?:pour|pendant|durant|sur)\s+(?:environ |au moins |au minimum )?${span}`))
    ?? read(sure, new RegExp(String.raw`${span}\s*,?\s*(?:fermes?|renouvelables?|reconductibles?|\(|$)`));
}
/** « Durée : du 1er mars 2027 au 31 août 2027 » : deux dates valent une durée. */
function spanOf(lines: string[]): { months: number; upTo: number | null } | null {
  for (const l of lines) { const d = findDates(l), n = normalize(l); if (d.length === 2 && /duree|periode|mission/.test(n) && /\bdu\s*$/.test(n.slice(0, d[0]!.index)) && d[1]!.day > d[0]!.day) return { months: Math.max(1, Math.round(diffDays(d[0]!.day, d[1]!.day) / 30.44)), upTo: null }; }
  return null;
}
/** Autres profils cités dans la même demande : une mission par profil, pour que chacun ait ses candidats et son prix. */
function alsoAsked(n: string, count: number): string[] {
  const all = [...n.matchAll(new RegExp(String.raw`\b${N}(?:\s*\(\s*\d+\s*\))?\s+((?:[a-z]+ )?${ROLE})\b`, 'g'))].filter((m) => !/\b(?:equipes?|composee?s?|parmi|compte|aux cotes|encadr\w+|deja|actuelle\w*|avec|rejoint)\b[^.;\n]{0,40}$/.test(n.slice(Math.max(0, m.index - 60), m.index)) && !/^ (?:de la|du|de l'|des|internes?|en place)\b/.test(n.slice(m.index + m[0].length)) && toNumber(m[1]!) <= 30), kinds = new Map(all.map((m) => [m[2]!.replace(/s\b/g, ''), `${m[1]} ${m[2]}`]));
  return kinds.size > 1 && /\b(?:recherch\w+|demand\w+|besoin|attendu\w*)\b/.test(n) ? [`La demande cite plusieurs profils (${[...kinds.values()].slice(0, 3).join(', ')}) : créez une mission pour chacun. ${count > 1 ? `${count} postes sont comptés ici.` : 'Un seul poste est compté ici.'}`] : [];
}
/** Années d'expérience exigées : « 8 à 10 ans » demande au moins 8 ans. L'âge de l'entreprise n'en est pas. */
function yearsIn(lines: string[]): number | null {
  for (const l of lines) for (const s of l.split(/(?<=[.;])\s/)) {
    if (!/experience|seniorite|anciennete|pratique|minimum|confirme/.test(s) || /\b(?:existe|fondee?|creee?) (?:depuis|en|il y a)|depuis (?:plus de )?\d+ ans/.test(s)) continue;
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
    const all = [...l.matchAll(/(\d[\d ]*(?:[.,]\d+)?)\s*(?:€|euros?)?\s*(?:(?:a|et|-|–)\s*(\d[\d ]*(?:[.,]\d+)?))?\s*(?:€|euros?)(\s*(?:ht|hors taxes?)?\s*(?:par jour|\/ ?j(?:our)?\b))?/g)], m = all.find((x) => x[3]) ?? all[0], v = m ? toNumber((m[2] ?? m[1]!).trim()) : null;
    if (v !== null && v >= 100 && v <= 3000 && (daily || /par jour|\/ ?j(?:our)?\b/.test(l))) return v;
  }
  return null;
}
const PLACE = /(?:\bbas[ée]e?s?|\bsitu[ée]e?s?|\blocaux|\bsite|\bagence|\bse déroule|\bposte)\s(?:(?:du client|de la mission)\s)?(?:à|de|d[’'])\s?([A-ZÀ-Ý][\p{L}’'-]+(?:[ -](?:sur|la|le|les|de|en|[A-ZÀ-Ý])[\p{L}’'-]*)*)/u;
const SECTORS = ['bancaire', 'banque', 'assurance', 'santé', 'transport', 'industrie', 'énergie', 'secteur public', 'télécom', 'distribution', 'agroalimentaire'];

const PROFILE_HEAD = /^(?:profils?|postes?|intitules?(?: (?:du |de )\s?(?:poste|profil|mission))?|fonctions?|roles?|metiers?)\b/, PROFILE_FIELD = /^(?:nombre|nb|quantite|effectif|competences?|technologies|experience|seniorite|niveau|tjm|taux|tarif|budget|demarrage|debut|duree|lieu|site|localisation|presence|teletravail|langues?|certifications?)\b/;
/** « Nous cherchons un chef de projet MOA confirmé pour 6 mois » : le métier cité donne son nom à la mission. */
function roleIn(body: SourcePassage[]): string | null {
  for (const p of body) { const m = p.text.match(new RegExp(String.raw`\b(?:une?|des|\d{1,2})\s+((?:${ROLE.slice(3, -1)})(?:\s(?!pour\b|à\b|afin\b|et\b|ou\b|qui\b|dès\b|sur\b|dans\b|avec\b|au\b|chez\b)[\p{L}/+#.-]+){0,3})`, 'iu')); if (m) return capitalize(m[1]!.replace(/[.,;:]+$/, '')); }
  return null;
}
export function extractMissions(passages: SourcePassage[]): MissionDraft[] {
  const heads = passages.map((p, i) => ({ p, i })).filter(({ p }) => p.kind === 'titre' && /\b(mission|profil|poste|lot)\b\s*(n[°o]\s*)?\d|^\d*\s*(mission|profil|poste)\b/i.test(p.text)), common = heads.length ? passages.slice(0, heads[0]!.i) : passages, tail = heads.length ? passages.slice(heads.at(-1)!.i + 1) : [];
  // Un tableau d'un profil par ligne : chaque ligne est une mission, chaque colonne un de ses champs.
  const sheet = passages.filter((p) => p.kind === 'tableau').map((p) => ({ p, cells: p.text.split(' | ').map((c) => { const k = c.indexOf(' : '); return { head: k > 0 ? c.slice(0, k) : '', value: k > 0 ? c.slice(k + 3).trim() : c.trim() }; }) })).filter(({ cells }) => PROFILE_HEAD.test(normalize(cells[0]?.head ?? '')) && cells.filter((c) => PROFILE_FIELD.test(normalize(c.head))).length > 1 && cells[0]!.value.length > 2);
  const stop = tail.findIndex((p) => p.kind === 'titre'), extra = stop >= 0 ? tail.slice(stop) : [];
  const context = common.filter((p) => p.kind === 'texte' && !/^(consultation|demande)/i.test(p.text)).map((p) => p.text).join(' ');
  const blocks = !heads.length && sheet.length ? sheet.map(({ p, cells }) => ({ title: cells[0]!.value, body: cells.slice(1).map((c): SourcePassage => ({ ...p, kind: 'texte', text: `${/^(?:nombre|nb|quantite|effectif|postes?)\b/.test(normalize(c.head)) ? 'Nombre de postes' : /^competences?$/.test(normalize(c.head)) ? 'Compétences obligatoires' : c.head} : ${c.value}` })) })) : heads.length ? heads.map((h, k) => ({ title: h.p.text.replace(/^[\d.\s]*/, '').replace(/^(mission|profil|poste|lot)\s*(n[°o]\s*)?\d+\s*[.:,-]?\s*/i, '').trim(), body: passages.slice(h.i + 1, heads[k + 1]?.i ?? (stop >= 0 ? h.i + 1 + stop : undefined)) })) : [{ title: '', body: passages.filter((p) => p.kind !== 'titre') }];
  const shared = extra.filter((p) => p.kind !== 'titre').flatMap((p) => sentences(p.text)).filter((s) => /\b(doivent|doit|toute|obligatoire|écart|exig)/i.test(s));
  return blocks.map(({ title, body }): MissionDraft => {
    const text = body.map((p) => p.text).join('\n'), n = normalize(text), field = (re: RegExp) => body.map((p) => p.text).find((t) => re.test(normalize(t).split(':')[0] ?? ''))?.split(/\s*:\s*/).slice(1).join(' : ').replace(/\.$/, '') ?? null;
    const functional = field(/competences? (fonctionnelles?|metiers?)|connaissances? (fonctionnelles?|metiers?)/), req = field(/competences? (obligatoires?|requises?|techniques?|cles)/), nice = field(/competences? (appreciees?|souhaitees?|complementaires?)|(serait|seraient) un plus/), skills = [...items(req ?? '').map((x) => ({ name: bareSkill(x), required: true })), ...items(nice ?? '').map((x) => ({ name: bareSkill(x), required: false }))];
    if (!skills.length) skills.push(...[...technologiesIn(n), ...systemsIn(n)].map((name) => ({ name, required: true })));
    const lines = body.map((p) => normalize(p.text)), dur = durationIn(lines) ?? spanOf(body.map((p) => p.text)), place0 = body.map((p) => p.text.match(PLACE)?.[1]).find(Boolean) ?? body.map((p) => p.text.match(/[\s,]à\s([A-ZÀ-Ý][\p{L}’'-]+(?:-[\p{L}’'-]+)*(?:\s[A-ZÀ-Ý][\p{L}’'-]+)?)(?=[,.;]|\s(?:et|ou|avec|pour)\s|$)/u)?.[1]).find(Boolean) ?? null, start = body.flatMap((p) => (/demarrage|debut|a partir|des le/.test(normalize(p.text)) ? findDates(p.text) : []))[0], place = field(/^(lieu|localisation|site|ville)/), all = normalize(`${context} ${text}`), min = yearsIn(lines);
    const first = body.find((p) => p.kind === 'texte')?.text ?? '', head = title || roleIn(body) || truncate(capitalize(passages.find((p) => (p.kind === 'titre' || p.text.length < 100) && !/^(?:bonjour|bonsoir|madame|monsieur|objet|chere?s?|a l'attention)\b/.test(normalize(p.text)))?.text ?? 'Mission'), 80);
    return {
      title: head, headcount: headcountIn(n, head), context: truncate(`${context} ${first}`.trim(), 900),
      responsibilities: body.filter((p) => p.kind === 'texte').flatMap((p) => sentences(p.text)).slice(0, 6), skills: skills.filter((s, i, a) => a.findIndex((x) => normalize(x.name) === normalize(s.name)) === i), functionalSkills: [...items(functional ?? '').map(bareSkill), ...SECTORS.filter((s) => normalize(text).includes(normalize(s))).map((s) => `Secteur ${s}`)],
      seniority: min === null ? null : min >= 12 ? 'expert' : min >= 8 ? 'senior' : min >= 3 ? 'confirme' : 'junior', minYears: min, certifications: certificationsIn(n), languages: LANGUAGES.filter(([re, l]) => l !== 'Français' && re.test(n)).map(([, name]) => ({ name, level: n.match(new RegExp(`${normalize(name)}[^.;]{0,30}?\\b(courant|bilingue|professionnel|technique|intermediaire|lu|c1|c2|b2)\\b`))?.[1] })),
      city: place ? place.split(/,|\(/)[0]!.trim() : place0, remotePolicy: place?.split(',').slice(1).join(',').trim() || (all.match(/\d+ jours? (?:de teletravail|sur site)[^.]*/)?.[0] ?? null), startOn: start?.day ?? null, durationMonths: dur?.months ?? null, rateCeiling: ceilingIn(lines), constraints: [...(dur?.upTo ? [`Durée de ${dur.months} à ${dur.upTo} mois dans le dossier : ${dur.months} mois retenus.`] : []), ...(heads.length ? [] : alsoAsked(n, headcountIn(n, head))), ...shared].slice(0, 6),
    };
  });
}
