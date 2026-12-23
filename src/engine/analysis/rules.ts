/**
 * Analyse par règles, sans modèle de langage. Elle ne « comprend » pas un dossier : elle repère des obligations, des valeurs chiffrées,
 * des dates, des contradictions et des manques, toujours rattachés à un passage. Elle sert seule quand aucun modèle n'est configuré,
 * et de contrôle de complétude quand Claude mène l'analyse.
 */
import type { Category, Priority, ServiceType } from '@shared/domain.ts';
import { findDates, formatDay } from '@shared/dates.ts';
import { capitalize, euros, lcFirst, listFr } from '@shared/format.ts';
import { has, jaccard, normalize, sentences, stems, truncate } from '../text.ts';
import { CATEGORY_TERMS, CERTIFICATIONS, DESIRED, ELIMINATORY, MANDATORY, SECTION_HINTS, SYSTEMS, TECHNOLOGIES, TOPICS, VAGUE, VOLUME_NOUNS, type Topic } from './lexicon.ts';
import type { AffairHints, AnalysisContext, AnalysisResult, BriefSection, DraftFinding, FindingValue, SourcePassage } from './types.ts';

export const topicsOf = (norm: string): Topic[] => (Object.keys(TOPICS) as Topic[]).map((t) => ({ t, n: has(norm, TOPICS[t].terms).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.t);
const found = (list: [RegExp, string][], norm: string): string[] => list.filter(([re]) => re.test(norm)).map(([, l]) => l);
export const systemsIn = (norm: string): string[] => found(SYSTEMS, norm);
export const technologiesIn = (norm: string): string[] => found(TECHNOLOGIES, norm);
export const certificationsIn = (norm: string): string[] => { const c = found(CERTIFICATIONS, norm); return c.includes('AWS Solutions Architect Professional') ? c.filter((x) => x !== 'AWS Solutions Architect') : c; };

const NUM = String.raw`(\d{1,3}(?:[ .\u00A0]\d{3})+|\d+(?:[.,]\d+)?)`;
const WORD_NUM: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12 };
export const toNumber = (s: string): number => (s in WORD_NUM ? WORD_NUM[s]! : +s.replace(/[ \u00A0]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));

/** Durées : « 30 minutes », « 8 heures ouvrées », « 3 jours ouvrés ». */
function duration(norm: string): { value: number; unit: 'min' | 'h' | 'ho' | 'jo' | 'j' } | null {
  const m = norm.match(new RegExp(String.raw`\b${NUM}\s*(minutes?|mn|min|heures?|h|jours?)\b(?:\s*(ouvrees?|ouvres?))?`));
  if (!m) return null;
  const u = m[2]!, open = !!m[3];
  return { value: toNumber(m[1]!), unit: u.startsWith('m') ? 'min' : u.startsWith('h') ? (open ? 'ho' : 'h') : open ? 'jo' : 'j' };
}
export const UNIT_LABEL: Record<string, string> = { '%': ' %', min: ' min', h: ' h', ho: ' h ouvrées', jo: ' j ouvrés', j: ' j' };
const scopeOf = (norm: string): string => (/\bp1\b|bloquant|critique/.test(norm) ? 'bloquant' : /\bp2\b|majeur/.test(norm) ? 'majeur' : /\bp3\b|mineur|localisee/.test(norm) ? 'mineur' : 'global');

export function slaValues(norm: string): FindingValue[] {
  const out: FindingValue[] = [], cells = norm.split(' | '), scope = scopeOf(cells[0] ?? norm), d = duration(norm);
  const add = (metric: 'disponibilite' | 'prise_en_charge' | 'retablissement' | 'rto' | 'rpo', s: string, v: { value: number; unit: any } | null) => { if (v) out.push({ kind: 'sla', metric, scope: s, ...v }); };
  const pc = norm.match(/(?:disponibilite)[^|%]*?(?:\|[^|%]*?)?(\d{2}(?:[.,]\d+)?)\s*%/);
  if (pc) out.push({ kind: 'sla', metric: 'disponibilite', scope: 'global', value: toNumber(pc[1]!), unit: '%' });
  if (cells.length > 2 && cells.some((c) => /^(prise en (compte|charge)|gti)\s*:/.test(c))) {
    for (const c of cells) {
      if (/^(prise en (compte|charge)|gti)\s*:/.test(c)) add('prise_en_charge', scope, duration(c));
      if (/^(retablissement|resolution|gtr)\s*:/.test(c)) add('retablissement', scope, duration(c));
    }
    return out;
  }
  const rto = norm.match(/(rto|reprise d'activite|sinistre)[^.]*/), rpo = norm.match(/(rpo|perte de donnees)[^.]*/);
  if (rto) {
    const zone = norm.match(/(?:\brto\b\)?|retablissement)[^.]*?(\d+\s*(?:minutes?|heures?|h)\b)/);
    add('rto', 'sinistre', duration(zone?.[1] ?? rto[0]));
  }
  if (rpo) add('rpo', 'sinistre', duration(norm.match(/(?:rpo\)?|perte de donnees)[^.]*?(\d+\s*(?:minutes?|heures?|h)\b)/)?.[1] ?? ''));
  if (!rto && !rpo) {
    if (/pris(e)? en (charge|compte)|\bgti\b/.test(norm) && !/a la charge/.test(norm)) add('prise_en_charge', scopeOf(norm), d);
    else if (/\bretabli(e|s|es|ssement)?\b|resolution|\bresolue?s?\b|\bgtr\b/.test(norm)) add('retablissement', scopeOf(norm), d);
  }
  return out;
}
function coverage(norm: string): FindingValue | null {
  if (/24 ?(h|heures)? ?(sur|\/) ?24|24\/7|24x7/.test(norm)) return { kind: 'plage', label: '24 h sur 24', full: true };
  const m = norm.match(/de (\d{1,2}) ?h(?:eures)?(?: ?\d{2})? a (\d{1,2}) ?h(?:eures)?/);
  if (!m || !/(jours? sur 7|lundi|semaine|plage|support|ouvre)/.test(norm)) return null;
  const when = /7 jours sur 7|7j\/7/.test(norm) ? '7 jours sur 7' : norm.match(/du lundi au (vendredi|samedi|dimanche)/)?.[0] ?? '';
  return { kind: 'plage', label: `${m[1]} h à ${m[2]} h${when ? `, ${when}` : ''}`, full: false };
}
export function volumesIn(text: string): { driver: string; label: string; value: number }[] {
  const norm = normalize(text), out: { driver: string; label: string; value: number }[] = [];
  for (const m of norm.matchAll(new RegExp(String.raw`(?<![\d.,/-])(${NUM}|${Object.keys(WORD_NUM).slice(2).join('|')})\s+(millions? |milliers? )?(?:de |d')?([a-z][a-z' ]+)`, 'g'))) {
    const rest = m[4]!.replace(/^(de |d')/, ''), hit = VOLUME_NOUNS.find(([re]) => re.test(rest));
    if (!hit) continue;
    const value = toNumber(m[1]!) * (m[3]?.startsWith('million') ? 1e6 : m[3]?.startsWith('millier') ? 1e3 : 1);
    if (value > 0 && !out.some((o) => o.driver === hit[1])) out.push({ driver: hit[1], label: hit[2], value });
  }
  return out;
}

const PEOPLE = /(\d[\d ]*?)\s+(techniciens?|agents?|utilisateurs?|collaborateurs?|salaries?|employes?|personnes|conseillers?|operateurs?|gestionnaires?|enseignants?|soignants?|vendeurs?|chauffeurs?|conducteurs?|responsables?)\b/, PEOPLE_FR: Record<string, string> = { salaries: 'salariés', salarie: 'salarié', employes: 'employés', employe: 'employé', operateurs: 'opérateurs', operateur: 'opérateur' };
/** Personnes à former : l'effectif cité par l'exigence d'accompagnement elle-même. La population servie par la solution n'est pas la population à former. */
export function traineesOf(all: { id: string; statement: string; topics: string[]; obligation: string; value: FindingValue | null }[]): { value: number; label: string; id: string; statement: string } | null {
  const change = all.filter((f) => f.topics.includes('changement') && f.obligation === 'obligatoire').map((f) => ({ f, n: normalize(f.statement) }));
  for (const { f, n } of change) { const m = n.match(PEOPLE); if (m) { const value = toNumber(m[1]!); return { value, label: `${new Intl.NumberFormat('fr-FR').format(value)} ${PEOPLE_FR[m[2]!] ?? m[2]}`, id: f.id, statement: f.statement }; } }
  const users = all.find((f) => f.value?.kind === 'volume' && f.value.driver === 'utilisateurs');
  if (users?.value?.kind !== 'volume') return null;
  const noun = normalize(users.statement).match(PEOPLE)?.[2]?.replace(/s$/, '');
  return noun && change.some(({ n }) => n.includes(noun)) ? { value: users.value.value, label: `${new Intl.NumberFormat('fr-FR').format(users.value.value)} ${PEOPLE_FR[`${noun}s`] ?? `${noun}s`}`, id: users.id, statement: users.statement } : null;
}

const LEAD = /^(?:l['’]|le |la |les |un |une |des |ce |cette |ces |chaque |tout |toute |toutes |tous )/i;
/** Sujets qui n'apportent rien à l'intitulé : l'action suffit. */
const GENERIC = /^(?:l['’]|la |le |les |cette |ce )?(?:future |nouvelle )?(?:solution|application(?: mobile)?|prestataire|titulaire|candidat|soumissionnaire|système|plateforme|outil|portail(?: web)?|technicien|utilisateur|fournisseur|elle|il)s?$/i;
const FUTURE: [RegExp, string][] = [[/^(?:présentera|présente)\s/i, 'Présenter '], [/^(?:fournira|fournit|remettra|remet)\s/i, 'Fournir '], [/^(?:assurera|assure)\s/i, 'Assurer '], [/^(?:organisera|organise)\s/i, 'Organiser '], [/^(?:désignera|désigne)\s/i, 'Désigner '], [/^(?:réalisera|réalise)\s/i, 'Réaliser ']];
/** Intitulé court tiré de la phrase source : on garde l'action attendue, sans le « doit ». */
export function headline(text: string): string {
  let s = text.replace(/\s+/g, ' ').trim();
  if (s.includes(' | ')) {
    const cells = s.split(' | ').map((c) => c.replace(/^[^:|]{2,40} : /, ''));
    return truncate(cells.slice(0, 3).join(', '), 96);
  }
  s = s.replace(/\s+(?:est|sont)\s+(?:attendue?s?|exigée?s?)\s*:/i, ' :').replace(/^Il serait (?:apprécié|souhaitable|préférable|souhaité) que .{3,40}? (?:propose|offre|permette|intègre|dispose de|comporte)\s+(?:une?\s|des\s|la\s|le\s|les\s)?/i, '');
  const cut = s.match(/^(.{2,90}?)\s+(?:doit|doivent|devra|devront)\s+(?:obligatoirement\s+|également\s+)?(.+)$/i);
  if (cut) {
    const negative = /\s(?:ne|n['’])$/i.test(cut[1]!), subject = cut[1]!.replace(/\s+(?:ne|n['’])$/i, ''), rest = cut[2]!, bare = capitalize(subject.replace(LEAD, ''));
    const allow = rest.match(/^permettre (?:au |à la |à l['’]|aux |de |d['’])\s*(?:[^,]{0,40}?\s(?:de |d['’])\s?)?(.*)$/i);
    if (negative) s = `${bare} : ne ${rest}`;
    else if (allow && allow[1]!.length > 12) s = allow[1]!;
    else if (/^être\s/i.test(rest)) s = `${bare} : ${rest.replace(/^être\s+/i, '').replace(/^(?:d['’](?=au moins|au plus)|de (?=\d))/i, '')}`;
    else if (/^pouvoir\s/i.test(rest)) s = rest.replace(/^pouvoir\s+/i, '');
    else s = GENERIC.test(subject) || rest.length > 70 ? rest : `${bare} : ${rest}`;
  } else {
    const will = s.match(/^(.{3,60}?)\s+(?:sera|seront)\s+(.+)$/i);
    if (will) s = `${capitalize(will[1]!.replace(LEAD, ''))} : ${will[2]!}`;
    else {
      const before = s;
      s = s.replace(/^(?:le prestataire|le titulaire|le candidat)\s+/i, '');
      for (const [re, to] of FUTURE) s = s.replace(re, to);
      s = s.replace(/^(?:Le projet|La mission|La démarche)\s+vise\s+à\s+/i, '').replace(/\s+(?:est|sont)\s+(?:exigée?s?|obligatoires?|requise?s?|attendue?s?|à la charge d[ue] (?:prestataire|titulaire|candidat))(?=[\s.,;]|$)/i, '');
      // L'article ne tombe que si la phrase a été réduite à un groupe nominal ou à une action.
      if (s !== before || !/\s(?:est|sont|a|ont|[a-zà-ÿ]{3,}(?:e|ent|it|ait))\s/i.test(s)) s = s.replace(LEAD, '');
    }
  }
  const head = s.indexOf(' : '), from = head > 0 && head < 60 ? head + 3 : 0;
  const first = s.slice(0, from) + s.slice(from).split(/(?:[;:.](?:\s|$)|,\s+(?:puis|avec|classées?|ainsi|afin|dont|et|sans|sous|à|hors|annexes)\s)/)[0]!;
  return capitalize(truncate((first.length > 18 ? first : s).replace(/[.;,:\s]+$/, ''), 96));
}

/** Une interdiction engage autant qu'une demande : « aucun accès direct ne sera accepté ». */
const PROHIBITED = /\b(aucune?|nul|nulle)\b[^.]*\b(accepte|autorise|tolere|admis|permis)|\b(interdite?s?|proscrite?s?|exclue?s?)\b|\bne (peut|peuvent|pourra|pourront|pouvant) (pas|en aucun cas|quitter|etre)/;
function classify(norm: string, hint: Category | null): Category {
  if (/\breferences?\b[^.]*(de |d')/.test(norm) && /fournir|presenter|presentation|joindre/.test(norm)) return 'organisation';
  let best: Category = hint && hint !== 'contexte' && hint !== 'critere' && hint !== 'objectif' ? hint : 'fonctionnel', top = 0;
  for (const [cat, terms] of Object.entries(CATEGORY_TERMS) as [Category, [string, number][]][]) {
    let score = hint === cat ? 2.5 : 0;
    for (const [t, w] of terms) if (has(norm, [t]).length) score += w;
    if (score > top) { top = score; best = cat; }
  }
  // Afficher un taux de disponibilité est une fonction ; s'y engager est un niveau de service.
  if (best === 'sla' && !/\d/.test(norm) && /\b(portail|application|tableaux? de bord|ecran|presenter|afficher)\b/.test(norm)) return 'fonctionnel';
  return best;
}

interface Raw { f: DraftFinding; norm: string; doc: string }

export function analyzeByRules(passages: SourcePassage[], ctx: AnalysisContext): AnalysisResult {
  const out: Raw[] = [];
  const add = (p: SourcePassage | null, excerpt: string | null, f: Partial<DraftFinding> & Pick<DraftFinding, 'category' | 'title' | 'statement'>) => {
    const norm = normalize(f.statement);
    out.push({ norm, doc: p?.document ?? '', f: { nature: 'fait', obligation: 'information', priority: 'P3', weight: null, topics: topicsOf(norm), value: null, confidence: 'haute', passageId: p?.id ?? null, excerpt, ...f } });
    return out.length - 1;
  };
  const slaSeen: { v: Extract<FindingValue, { kind: 'sla' }>; p: SourcePassage; s: string }[] = [];
  const dates: { role: string; day: string; time?: string; p: SourcePassage; s: string }[] = [];
  const volumes: { driver: string; label: string; value: number; p: SourcePassage; s: string }[] = [];
  const criteria: { label: string; weight: number; p: SourcePassage }[] = [];
  let lead: { section: string | null; mandatory: boolean } = { section: null, mandatory: false }, chapter = '';
  const hintOf = (t: string) => SECTION_HINTS.find(([re]) => re.test(t))?.[1] ?? null;

  for (const p of passages) {
    if (p.kind === 'titre') { lead = { section: p.section, mandatory: false }; if (!/^\d+\.\d/.test(p.text)) chapter = normalize(p.text); continue; }
    if (p.kind === 'tableau' && !/\d/.test(p.text) && !p.text.includes(' : ')) continue; // ligne d'en-tête
    const sec = normalize(p.section ?? ''), hint = hintOf(sec) ?? hintOf(chapter);
    const units = p.kind === 'texte' ? sentences(p.text) : [p.text];
    for (const s of units) {
      const norm = normalize(s);
      if (norm.length < 12) continue;
      const inList = p.kind === 'liste' && lead.section === p.section && lead.mandatory;
      const eliminatory = ELIMINATORY.test(norm), desired = DESIRED.test(norm) && !/\b(doit|doivent|devra|devront)\b/.test(norm) || /competences? appreciees?/.test(norm);
      const mandatory = !desired && (MANDATORY.test(norm) || PROHIBITED.test(norm) || inList || (p.kind === 'liste' && /livrables? attendus|services? attendus/.test(sec)) || (p.kind === 'tableau' && hint === 'sla') || /competences? obligatoires?|experience minimale|certification attendue/.test(norm));
      if (p.kind !== 'liste') lead = { section: p.section, mandatory: /:$/.test(s) && (mandatory || /suivant/.test(norm)) };

      // Dates porteuses d'un rôle
      for (const d of findDates(s)) {
        const before = normalize(s.slice(0, d.index)), clause = before.slice(Math.max(before.lastIndexOf('. '), before.lastIndexOf(', '), 0)).slice(-150) || before, zone = `${clause} ${normalize(s.slice(d.index, d.index + d.text.length + 40))}`;
        const role = /question/.test(clause) ? 'questions' : /(remise|remettre|recue|transmettre|attendues pour|depot|depose|offres sont|reponses?|candidatures?)/.test(zone) ? 'remise' : /(auditionn|soutenance|audition|presentation orale)/.test(before) ? 'soutenance'
          : /(demarre|demarrage|debut)/.test(before) ? 'demarrage' : /(mise en (service|production)|generalisation)/.test(before) ? 'mise_en_service' : null;
        if (role) dates.push({ role, day: d.day, time: d.time, p, s });
      }
      // Critères de notation
      if (hint === 'critere' || /criteres? (suivants|de jugement|d'attribution|de notation)/.test(norm)) {
        const pairs = s.includes(' | ')
          ? [[s.split(' | ')[0]!.replace(/^[^:]+ : /, ''), s.match(/(\d{1,3}(?:[.,]\d+)?)\s*%/)?.[1]] as const]
          : [...s.replace(/^[^:]*:\s*/, '').matchAll(/([A-Za-zÀ-ÿ’' -]{4,60}?)\s*(?:\(|:|,)?\s*(\d{1,3}(?:[.,]\d+)?)\s*%/g)].map((m) => [m[1]!.replace(/^[\s,;]+/, ''), m[2]] as const);
        for (const [label, w] of pairs) if (w && label.trim().length > 2) criteria.push({ label: capitalize(label.trim()), weight: +w.replace(',', '.'), p });
        if (pairs.some(([, w]) => w)) continue;
      }
      // Valeurs de service et volumes
      const slas = slaValues(norm).filter((v): v is Extract<FindingValue, { kind: 'sla' }> => v.kind === 'sla');
      for (const v of slas) slaSeen.push({ v, p, s });
      for (const v of volumesIn(s)) if (!(v.driver === 'utilisateurs' && v.value < 15) && !(p.kind === 'tableau' && /\| .* \|/.test(s) && v.driver !== 'incidents_mois')) volumes.push({ ...v, p, s });

      if (eliminatory) { add(p, s, { category: 'eliminatoire', obligation: 'obligatoire', priority: 'P1', title: headline(s), statement: s }); continue; }
      const budget = norm.match(new RegExp(String.raw`(budget|enveloppe|montant maximum|montant estime)[^.]*?${NUM}\s*(k€|m€|€|euros)`));
      if (budget) { const v = toNumber(budget[2]!) * (budget[3] === 'k€' ? 1e3 : budget[3] === 'm€' ? 1e6 : 1); add(p, s, { category: 'budget', title: `Budget indiqué : ${euros(v)}`, statement: s, value: { kind: 'montant', value: v } }); continue; }
      if (mandatory || desired) {
        const category = classify(norm, hint), plage = category === 'sla' ? coverage(norm) : null;
        const priority: Priority = desired ? 'P4' : category === 'sla' || category === 'reglementaire' ? 'P2' : 'P3';
        const value = slas[0] ?? plage;
        const title = p.kind === 'tableau' && slas.length ? truncate(s.split(' | ').map((c) => c.replace(/^(Indicateur|Priorité|Engagement) : /, '')).slice(0, 3).join(', '), 100) : headline(s);
        add(p, s, { category, obligation: desired ? 'souhaite' : 'obligatoire', priority, title, statement: s, value, confidence: MANDATORY.test(norm) || PROHIBITED.test(norm) || desired ? 'haute' : 'moyenne' });
        continue;
      }
      if (/(vise a|objectif (est|du)|ambition|afin de reduire|a pour but)/.test(norm) || (hint === 'objectif' && p.kind === 'liste')) add(p, s, { category: 'objectif', title: headline(s.replace(/^Le projet vise à\s+/i, '')), statement: s });
      else if (slas.length || /penalit/.test(norm)) add(p, s, { category: 'sla', obligation: 'obligatoire', priority: 'P2', title: headline(s), statement: s, value: slas[0] ?? null });
      else if (hint === 'contexte' && p.kind === 'texte' && out.filter((x) => x.f.category === 'contexte').length < 8) add(p, s, { category: 'contexte', title: truncate(headline(s), 80), statement: s });
      else if (/(tjm|taux journalier)[^.]*\d/.test(norm)) { const m = norm.match(new RegExp(`${NUM}\\s*€`)); add(p, s, { category: 'budget', title: headline(s), statement: s, obligation: 'obligatoire', priority: 'P2', value: m ? { kind: 'montant', value: toNumber(m[1]!) } : null }); }
      else if (/(contrat est conclu|duree du (contrat|marche)|demarre le|pour \d+ mois)/.test(norm)) add(p, s, { category: 'planning', title: headline(s), statement: s });
      else if (/certif/.test(norm) && certificationsIn(norm).length) add(p, s, { category: 'competence', obligation: 'obligatoire', title: headline(s), statement: s });
    }
  }

  // Dédoublonnage : une exigence répétée est gardée une fois, à sa première occurrence.
  const kept: Raw[] = [];
  for (const r of out) {
    const st = stems(r.f.statement);
    const twin = kept.find((k) => k.f.category === r.f.category && Math.abs(k.norm.length - r.norm.length) < 60 && jaccard(stems(k.f.statement), st) > 0.82 && JSON.stringify(k.f.value) === JSON.stringify(r.f.value));
    if (!twin) kept.push(r);
  }
  const findings = kept.map((k) => k.f);
  const push = (f: DraftFinding) => findings.push(f) - 1;
  const base = (p: SourcePassage | null, excerpt: string | null): Pick<DraftFinding, 'obligation' | 'weight' | 'value' | 'passageId' | 'excerpt'> => ({ obligation: 'information', weight: null, value: null, passageId: p?.id ?? null, excerpt });

  // Volumétrie
  const byDriver = Map.groupBy(volumes, (v) => v.driver);
  for (const [driver, list] of byDriver) {
    const v = list[0]!;
    if (driver === 'utilisateurs' && list.length > 1) list.sort((a, b) => b.value - a.value);
    push({ ...base(v.p, v.s), category: 'volumetrie', nature: 'fait', title: `${v.label} : ${new Intl.NumberFormat('fr-FR').format(v.value)}`, statement: v.s, priority: 'P3', topics: topicsOf(normalize(v.s)), value: { kind: 'volume', driver, label: v.label, value: v.value }, confidence: 'haute' });
  }
  // Critères
  const hints: AffairHints = {};
  if (criteria.length) {
    const sum = criteria.reduce((n, c) => n + c.weight, 0);
    for (const c of criteria) push({ ...base(c.p, c.p.text), category: 'critere', nature: 'fait', title: c.label, statement: `${c.label} : ${c.weight} % de la note`, priority: c.weight >= 30 ? 'P1' : c.weight >= 15 ? 'P2' : 'P3', weight: c.weight, topics: topicsOf(normalize(c.p.text)), confidence: 'haute', value: { kind: 'critere', items: [{ label: c.label, weight: c.weight }] } });
    if (Math.abs(sum - 100) > 0.5) push({ ...base(criteria[0]!.p, criteria[0]!.p.text), category: 'contradiction', nature: 'a_confirmer', title: `Pondération des critères : total de ${sum} %`, statement: `Les critères relevés totalisent ${sum} % au lieu de 100 %. Un critère manque ou une pondération est erronée.`, priority: 'P2', topics: [], confidence: 'moyenne', question: `Le total des pondérations relevées est de ${sum} %. Pouvez-vous confirmer la grille de notation complète ?` });
  }
  // Dates
  const ROLE: Record<string, string> = { remise: 'Remise des offres', questions: 'Limite des questions', soutenance: 'Soutenance', demarrage: 'Démarrage', mise_en_service: 'Mise en service' };
  for (const [role, list] of Map.groupBy(dates, (d) => d.role)) {
    const d = list[0]!;
    push({ ...base(d.p, d.s), category: 'planning', nature: 'fait', obligation: 'obligatoire', title: `${ROLE[role]} : ${formatDay(d.day, 'long')}${d.time ? ` à ${d.time.replace(':', ' h ')}` : ''}`, statement: d.s, priority: role === 'remise' ? 'P1' : 'P2', topics: [], value: { kind: 'date', role: role as any, day: d.day, time: d.time }, confidence: 'haute' });
    if (role === 'remise') { hints.dueDay = d.day; hints.dueTime = d.time; } else if (role === 'questions') hints.questionsDay = d.day; else if (role === 'soutenance') hints.defenseDay = d.day;
    // La phrase a déjà pu être relevée comme exigence de planning : la date qualifiée la remplace.
    for (let i = findings.length - 2; i >= 0; i--) if (findings[i]!.category === 'planning' && findings[i]!.statement === d.s && findings[i]!.value?.kind !== 'date') findings.splice(i, 1);
    const other = list.find((x) => x.day !== d.day && x.p.versionId !== d.p.versionId);
    if (other) push({ ...base(other.p, other.s), category: 'contradiction', nature: 'a_confirmer', title: `${ROLE[role]} : deux dates différentes`, statement: `${d.p.document} indique le ${formatDay(d.day)} ; ${other.p.document} indique le ${formatDay(other.day)}.`, priority: 'P1', topics: [], confidence: 'haute', question: `Deux dates sont indiquées pour « ${ROLE[role]!.toLowerCase()} » : ${formatDay(d.day)} et ${formatDay(other.day)}. Laquelle fait foi ?` });
  }
  // Contradictions entre valeurs de service
  const METRIC: Record<string, string> = { disponibilite: 'Disponibilité', prise_en_charge: 'Prise en charge', retablissement: 'Rétablissement', rto: 'Délai de reprise (RTO)', rpo: 'Perte de données (RPO)' };
  const minutes = (v: { value: number; unit: string }) => v.value * (v.unit === 'min' ? 1 : v.unit === 'h' ? 60 : v.unit === 'ho' ? 60.1 : v.unit === 'jo' ? 480.1 : v.unit === 'j' ? 1440 : 1);
  for (const [, list] of Map.groupBy(slaSeen, (x) => `${x.v.metric}|${x.v.scope}`)) {
    const a = list[0]!, b = list.find((x) => Math.abs(minutes(x.v) - minutes(a.v)) > 1e-6 && x.p.id !== a.p.id);
    if (!b) continue;
    const label = `${METRIC[a.v.metric]}${a.v.scope === 'global' || a.v.scope === 'sinistre' ? '' : `, incident ${a.v.scope}`}`, fmt = (x: typeof a) => `${String(x.v.value).replace('.', ',')}${UNIT_LABEL[x.v.unit]}`;
    push({ ...base(b.p, b.s), category: 'contradiction', nature: 'a_confirmer', title: `${label} : ${fmt(a)} ou ${fmt(b)}`, statement: `« ${a.p.document} » demande ${fmt(a)}, « ${b.p.document} » demande ${fmt(b)}. L’écart change le dimensionnement et le prix.`, priority: 'P1', topics: topicsOf(normalize(b.s)), confidence: 'haute', value: b.v, question: `${label} : ${a.p.document} indique ${fmt(a)} et ${b.p.document} indique ${fmt(b)}. Quelle valeur est contractuelle ?` });
  }
  for (const [, list] of byDriver) {
    const a = list[0]!, b = list.find((x) => x.driver !== 'utilisateurs' && x.p.versionId !== a.p.versionId && Math.abs(x.value - a.value) / a.value > 0.02);
    if (b) push({ ...base(b.p, b.s), category: 'contradiction', nature: 'a_confirmer', title: `${a.label} : ${a.value} ou ${b.value}`, statement: `« ${a.p.document} » mentionne ${a.value}, « ${b.p.document} » mentionne ${b.value}.`, priority: 'P2', topics: [], confidence: 'moyenne', question: `Le nombre indiqué pour « ${a.label.toLowerCase()} » diffère entre ${a.p.document} (${a.value}) et ${b.p.document} (${b.value}). Quel volume retenir ?` });
  }
  // Ambiguïtés
  for (const k of kept) for (const v of VAGUE) {
    const m = k.norm.match(v.re);
    if (!m || k.f.category === 'contexte' || (v.what.includes('Temps réel') && duration(k.norm))) continue;
    push({ category: 'ambiguite', nature: 'a_confirmer', obligation: 'information', title: `${v.what} : ${truncate(k.f.title, 70)}`, statement: `La formulation « ${m[0]} » ne permet pas de s’engager. ${v.ask}`, priority: k.f.priority === 'P1' ? 'P1' : 'P2', weight: null, topics: k.f.topics, value: null, confidence: 'moyenne', passageId: k.f.passageId, excerpt: k.f.excerpt, question: `Le dossier indique : « ${truncate(k.f.statement, 180)} ». ${v.ask}` });
    break;
  }
  // Manques et risques
  const text = normalize(passages.map((p) => p.text).join(' \n '));
  for (const m of missingFor(ctx.serviceType, text, byDriver)) push({ category: 'manquant', nature: 'a_confirmer', obligation: 'information', title: m.title, statement: m.why, priority: m.priority, weight: null, topics: m.topics ?? [], value: null, confidence: 'moyenne', passageId: null, excerpt: null, question: m.ask });
  for (const r of risksFrom(kept.map((k) => k.f), hints, text, passages)) push(r);

  hints.budget = (findings.find((f) => f.category === 'budget' && f.value?.kind === 'montant' && f.value.value > 5000)?.value as any)?.value;
  hints.reference = passages.map((p) => p.text.match(/\b(?:[Cc]onsultation|[Mm]arch[ée]|[Dd]ossier|[Dd]emande|[Rr][ée]f[ée]rence|AO)\s*(?:n°|:)?\s*([A-Z]{2,}[A-Z0-9-]*\d[\w-]*)/)?.[1] ?? p.text.match(/\b(RF[IPQ]-[A-Z0-9-]+)/)?.[1]).find(Boolean);
  hints.consultationType = /demande d'information|\brfi\b|sourcing/.test(text) ? 'RFI' : /demande de prix|\brfq\b/.test(text) ? 'RFQ' : 'RFP';
  hints.serviceType = guessService(text);
  hints.name = passages.find((p) => p.text.length > 8 && p.text.length < 120)?.text;
  return { findings, brief: briefFrom(findings, ctx), hints };
}

function guessService(t: string): ServiceType {
  const n = (re: RegExp) => (t.match(re) ?? []).length;
  const regie = n(/\btjm\b|regie|assistance technique|intervenants?|profils?\b|jours sur site/g), mco = n(/\bmco\b|infogerance|maintien en condition|redevance|astreinte|prestataire sortant|niveaux 2 et 3/g), forfait = n(/forfait|dpgf|conception|realisation|recette/g);
  return regie > Math.max(mco, forfait) ? 'regie' : mco > forfait ? 'mco' : 'forfait';
}

interface Gap { title: string; why: string; ask: string; priority: Priority; topics?: Topic[] }
function missingFor(type: ServiceType, t: string, vol: Map<string, unknown>): Gap[] {
  const out: Gap[] = [], need = (ok: boolean, title: string, why: string, ask: string, priority: Priority = 'P2', topics?: Topic[]) => { if (!ok) out.push({ title, why, ask, priority, topics }); };
  if (type === 'forfait' || type === 'hybride') {
    need(/budget|enveloppe|montant maximum/.test(t), 'Budget non indiqué', 'Sans enveloppe, l’ambition de la solution ne peut pas être calée sur les moyens du client.', 'Une enveloppe budgétaire ou un ordre de grandeur peut-il être communiqué ?', 'P3');
    if (/\bmobile|smartphone|terminaux/.test(t)) need(/android|ios\b|iphone|flotte de|modeles? de terminaux/.test(t), 'Parc de terminaux mobiles non décrit', 'Le système, la version et la gestion du parc déterminent la charge de développement et de recette mobile.', 'Quels terminaux équipent les utilisateurs (système, version, gestion de flotte), et leur fourniture est-elle à la charge du candidat ?', 'P1', ['mobile']);
    if (/historique|reprise|migration/.test(t)) need(/qualite des donnees|format des donnees|dictionnaire|schema de la base/.test(t), 'Qualité et format des données à reprendre', 'L’état des données source est le premier facteur d’écart sur une reprise.', 'Dans quel format l’historique sera-t-il fourni, et un échantillon est-il disponible avant la remise ?', 'P2', ['reprise', 'data']);
    need(/propriete intellectuelle|cession des droits/.test(t), 'Propriété intellectuelle non précisée', 'Le régime des droits sur les développements conditionne la réutilisation de composants.', 'Quel régime de propriété intellectuelle s’applique aux développements spécifiques ?', 'P4');
    need(/temps de reponse|utilisateurs simultanes|montee en charge/.test(t), 'Exigences de performance absentes', 'Sans cible de temps de réponse ni de charge simultanée, l’architecture ne peut pas être dimensionnée.', 'Quels temps de réponse et quel nombre d’utilisateurs simultanés faut-il garantir ?', 'P2', ['performance']);
  }
  if (type === 'mco' || type === 'hybride') {
    need(vol.has('applications'), 'Nombre d’applications absent', 'Le nombre d’applications est l’inducteur principal du chiffrage MCO.', 'Combien d’applications entrent dans le périmètre, et lesquelles sont critiques ?', 'P1', ['support']);
    need(vol.has('incidents_mois'), 'Volume d’incidents absent', 'Sans volume constaté, la charge de support repose sur une hypothèse.', 'Quel est le volume mensuel d’incidents par priorité sur les douze derniers mois ?', 'P1', ['support']);
    need(vol.has('demandes_mois'), 'Volume de demandes de service absent', 'Les demandes représentent une part importante de la charge récurrente.', 'Quel est le volume mensuel de demandes de service et de changements, même estimé ?', 'P1', ['support']);
    need(vol.has('environnements'), 'Nombre d’environnements absent', 'Chaque environnement ajoute des tâches d’exploitation et de déploiement.', 'Combien d’environnements sont maintenus pour chaque application ?', 'P2', ['exploitation']);
    need(/obsolescence|version cible|montee de version/.test(t), 'Politique d’obsolescence non précisée', 'Les montées de version peuvent représenter une charge majeure, incluse ou non dans la redevance.', 'Les montées de version majeures sont-elles incluses dans la redevance ou traitées à la demande ?', 'P2', ['exploitation']);
    need(/indexation|syntec|revision des prix/.test(t), 'Révision des prix non précisée', 'Sur un contrat pluriannuel, l’absence d’indexation pèse sur la marge.', 'Quelle formule de révision des prix s’applique au contrat ?', 'P3');
    need(/reprise du personnel|l\.? ?1224/.test(t), 'Reprise éventuelle de personnel', 'Un transfert de contrats de travail modifierait le modèle économique.', 'Une reprise de personnel du prestataire sortant est-elle prévue ?', 'P3', ['transition']);
  }
  if (type === 'regie') {
    need(/tjm|taux journalier|budget/.test(t), 'Plafond tarifaire absent', 'Sans plafond, le tri des profils ne peut pas intégrer le budget.', 'Quel est le TJM maximal accepté pour chaque profil ?', 'P1');
    need(/demarrage|demarre/.test(t), 'Date de démarrage absente', 'La disponibilité des consultants se vérifie par rapport à cette date.', 'Quelle est la date de démarrage souhaitée ?', 'P1');
    need(/lieu|sur site|teletravail|localis/.test(t), 'Lieu et part de télétravail absents', 'La localisation écarte ou retient des profils.', 'Quel est le lieu de la mission, et combien de jours de présence sont attendus ?', 'P2');
    need(/astreinte|horaires|heures ouvrees/.test(t), 'Astreinte éventuelle non précisée', 'Une astreinte modifie le coût et l’acceptation par le consultant.', 'La mission comporte-t-elle des astreintes ou des horaires décalés ?', 'P3');
  }
  need(/critere|ponderation|jugement|attribution/.test(t) || type === 'regie', 'Critères de notation absents', 'Sans grille de notation, l’effort rédactionnel ne peut pas être orienté.', 'Quels sont les critères de jugement et leur pondération ?', 'P2');
  return out;
}

function risksFrom(f: DraftFinding[], h: AffairHints, t: string, passages: SourcePassage[]): DraftFinding[] {
  const out: DraftFinding[] = [], add = (src: DraftFinding | undefined, title: string, statement: string, priority: Priority, topics: Topic[] = []) => out.push({ category: 'risque', nature: 'deduction', obligation: 'information', title, statement, priority, weight: null, topics, value: null, confidence: 'moyenne', passageId: src?.passageId ?? null, excerpt: src?.excerpt ?? null });
  const by = (re: RegExp): DraftFinding | undefined => {
    const hit = f.find((x) => re.test(normalize(x.statement)));
    if (hit) return hit;
    for (const p of passages) for (const s of sentences(p.text)) if (re.test(normalize(s))) return { passageId: p.id, excerpt: s } as DraftFinding;
    return undefined;
  };
  const cert = f.find((x) => x.category !== 'contexte' && certificationsIn(normalize(x.statement)).some((c) => /ISO|HDS|SecNum/.test(c)));
  if (cert) add(cert, `Certification exigée : ${listFr(certificationsIn(normalize(cert.statement)).filter((c) => /ISO|HDS|SecNum/.test(c)))}`, 'L’offre n’est recevable que si le cabinet ou son hébergeur détient la certification à la date de remise. La preuve est à joindre.', 'P1', ['conformite']);
  const refs = by(/(references? de projets|trois references|deux references)/);
  if (refs) add(refs, 'Références à réunir', 'Les références demandées portent sur un secteur et une période précis. Leur disponibilité et l’accord des clients cités sont à vérifier dès le lancement.', 'P2');
  const pages = by(/(ne doit pas depasser|limitees? a) \d+ pages/);
  if (pages) add(pages, 'Volume de réponse plafonné', 'Le nombre de pages est limité. Le plan du mémoire se répartit selon la pondération des critères.', 'P3');
  const pen = f.find((x) => /penalit/.test(normalize(x.statement)));
  if (pen) add(pen, 'Exposition aux pénalités', 'Les engagements de service sont assortis de pénalités. L’exposition maximale est à chiffrer et à couvrir dans le prix ou à encadrer par une réserve.', 'P2', ['support']);
  const depend = by(/documentation[^.]*incomplete|prestataire sortant/);
  if (depend) add(depend, 'Prise en charge dépendante du sortant', 'La qualité de la reprise dépend du prestataire en place et d’une documentation signalée comme incomplète. Prévoir une phase de découverte et des hypothèses explicites.', 'P1', ['transition']);
  if (/24 ?(heures)? ?(sur|\/) ?24|24\/7/.test(t)) add(by(/24 ?(heures)? ?(sur|\/) ?24|24\/7/), 'Couverture continue à organiser', 'Une couverture 24 h sur 24 suppose une équipe d’astreinte ou un relais externe, à vérifier avant tout engagement.', 'P2', ['support']);
  if (!h.dueDay) out.push({ category: 'manquant', nature: 'a_confirmer', obligation: 'information', title: 'Date limite de remise non trouvée', statement: 'Aucune date de remise n’a été relevée dans les documents importés.', priority: 'P1', weight: null, topics: [], value: null, confidence: 'moyenne', passageId: null, excerpt: null, question: 'Quelle est la date limite de remise des offres ?' });
  return out;
}

/** Synthèse exécutive composée à partir des constats, chaque ligne renvoyant à ses sources. */
export function briefFrom(f: DraftFinding[], ctx: AnalysisContext): BriefSection[] {
  const idx = (test: (x: DraftFinding) => boolean, max: number) => f.map((x, i) => ({ x, i })).filter(({ x }) => test(x)).slice(0, max);
  const order = { P1: 0, P2: 1, P3: 2, P4: 3 }, sorted = (l: { x: DraftFinding; i: number }[]) => l.sort((a, b) => order[a.x.priority] - order[b.x.priority]);
  const section = (title: string, items: BriefSection['items']): BriefSection[] => (items.length ? [{ title, items }] : []);
  const lines = (l: { x: DraftFinding; i: number }[], full = false) => l.map(({ x, i }) => ({ text: full ? x.statement : x.title, refs: [i] }));
  const dates = idx((x) => x.category === 'planning' && x.value?.kind === 'date', 5), vol = idx((x) => x.category === 'volumetrie', 8), crit = idx((x) => x.category === 'critere', 8);
  const must = f.filter((x) => x.obligation === 'obligatoire').length;
  return [
    ...section('Le besoin', [...lines(idx((x) => x.category === 'objectif', 4), true), ...lines(idx((x) => x.category === 'contexte', 2), true)]),
    ...section('Le périmètre', vol.length ? [{ text: `Volumes relevés : ${listFr(vol.map(({ x }) => lcFirst(x.title.replace(' : ', ' '))))}.`, refs: vol.map((v) => v.i) }, { text: `${must} exigences obligatoires relevées pour ${ctx.clientName}.`, refs: [] }] : [{ text: `${must} exigences obligatoires relevées pour ${ctx.clientName}.`, refs: [] }]),
    ...section('Le calendrier', lines(dates)),
    ...section('Ce qui sera noté', crit.length ? [{ text: listFr(crit.sort((a, b) => (b.x.weight ?? 0) - (a.x.weight ?? 0)).map(({ x }) => `${lcFirst(x.title)} (${x.weight} %)`)).replace(/^./, (c) => c.toUpperCase()) + '.', refs: crit.map((c) => c.i) }] : []),
    ...section('Ce qui peut éliminer l’offre', lines(idx((x) => x.category === 'eliminatoire', 6), true)),
    ...section('À clarifier avant de s’engager', lines(sorted(idx((x) => x.category === 'contradiction' || (x.category === 'manquant' && x.priority !== 'P4') || x.category === 'ambiguite', 40)).slice(0, 7))),
    ...section('Risques à traiter', lines(sorted(idx((x) => x.category === 'risque', 12)).slice(0, 5), true)),
  ];
}
