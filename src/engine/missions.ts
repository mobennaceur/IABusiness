/** Extraction de missions par règles : une section par profil, puis lecture des champs « Intitulé : valeur ». */
import type { Seniority } from '@shared/domain.ts';
import { findDates } from '@shared/dates.ts';
import type { SourcePassage } from './analysis/types.ts';
import { LANGUAGES } from './analysis/lexicon.ts';
import { certificationsIn, technologiesIn, toNumber } from './analysis/rules.ts';
import { normalize, sentences, truncate } from './text.ts';

export interface MissionDraft {
  title: string; headcount: number; context: string; responsibilities: string[]; skills: { name: string; required: boolean }[]; functionalSkills: string[]; seniority: Seniority | null; minYears: number | null; certifications: string[];
  languages: { name: string; level?: string }[]; city: string | null; remotePolicy: string | null; startOn: string | null; durationMonths: number | null; rateCeiling: number | null; constraints: string[];
}
const items = (s: string) => s.split(/\s*[,;]\s*|\s+et\s+/).map((x) => x.replace(/\.$/, '').trim()).filter((x) => x.length > 1 && x.length < 60);
const SECTORS = ['bancaire', 'banque', 'assurance', 'santé', 'transport', 'industrie', 'énergie', 'secteur public', 'télécom', 'distribution', 'agroalimentaire'];

export function extractMissions(passages: SourcePassage[]): MissionDraft[] {
  const heads = passages.map((p, i) => ({ p, i })).filter(({ p }) => p.kind === 'titre' && /\b(mission|profil|poste|lot)\b\s*(n[°o]\s*)?\d|^\d*\s*(mission|profil|poste)\b/i.test(p.text)), common = heads.length ? passages.slice(0, heads[0]!.i) : passages, tail = heads.length ? passages.slice(heads.at(-1)!.i + 1) : [];
  const stop = tail.findIndex((p) => p.kind === 'titre'), extra = stop >= 0 ? tail.slice(stop) : [];
  const context = common.filter((p) => p.kind === 'texte' && !/^(consultation|demande)/i.test(p.text)).map((p) => p.text).join(' ');
  const blocks = heads.length ? heads.map((h, k) => ({ title: h.p.text.replace(/^[\d.\s]*/, '').replace(/^(mission|profil|poste|lot)\s*(n[°o]\s*)?\d+\s*[.:,-]?\s*/i, '').trim(), body: passages.slice(h.i + 1, heads[k + 1]?.i ?? (stop >= 0 ? h.i + 1 + stop : undefined)) })) : [{ title: '', body: passages.filter((p) => p.kind !== 'titre') }];
  const shared = extra.filter((p) => p.kind !== 'titre').flatMap((p) => sentences(p.text)).filter((s) => /\b(doivent|doit|toute|obligatoire|écart|exig)/i.test(s));
  return blocks.map(({ title, body }): MissionDraft => {
    const text = body.map((p) => p.text).join('\n'), n = normalize(text), field = (re: RegExp) => body.map((p) => p.text).find((t) => re.test(normalize(t).split(':')[0] ?? ''))?.split(/\s*:\s*/).slice(1).join(' : ').replace(/\.$/, '') ?? null;
    const req = field(/competences? (obligatoires?|requises?|techniques?|cles)/), nice = field(/competences? (appreciees?|souhaitees?|complementaires?)|(serait|seraient) un plus/), skills = [...items(req ?? '').map((name) => ({ name, required: true })), ...items(nice ?? '').map((name) => ({ name, required: false }))];
    if (!skills.length) skills.push(...technologiesIn(n).map((name) => ({ name, required: true })));
    const years = n.match(/(\d{1,2})\s*ans?( d'experience| minimum| au moins)?/), rate = n.match(/(?:tjm|taux journalier)[^\d]{0,40}(\d[\d ]*(?:[.,]\d+)?)/), dur = n.match(/(\d{1,2})\s*mois/), start = body.flatMap((p) => (/demarrage|debut|a partir|des le/.test(normalize(p.text)) ? findDates(p.text) : []))[0], place = field(/^(lieu|localisation|site|ville)/), all = normalize(`${context} ${text}`), min = years ? +years[1]! : null;
    const first = body.find((p) => p.kind === 'texte')?.text ?? '', head = title || truncate(normalize(passages.find((p) => p.kind === 'titre' || p.text.length < 100)?.text ?? 'Mission'), 80);
    return {
      title: head, headcount: Math.max(1, +(n.match(/nombre de (?:profils?|postes?|consultants?)\s*:\s*(\d+)/)?.[1] ?? '0') || toNumber(n.match(/\b(deux|trois|quatre|cinq|\d+)\s+(?:ingenieurs?|consultants?|developpeurs?|profils?|architectes?)/)?.[1] ?? '1') || 1), context: truncate(`${context} ${first}`.trim(), 900),
      responsibilities: body.filter((p) => p.kind === 'texte').flatMap((p) => sentences(p.text)).slice(0, 6), skills: skills.filter((s, i, a) => a.findIndex((x) => normalize(x.name) === normalize(s.name)) === i), functionalSkills: SECTORS.filter((s) => normalize(text).includes(normalize(s))).map((s) => `Secteur ${s}`),
      seniority: min === null ? null : min >= 12 ? 'expert' : min >= 8 ? 'senior' : min >= 3 ? 'confirme' : 'junior', minYears: min, certifications: certificationsIn(n), languages: LANGUAGES.filter(([re, l]) => l !== 'Français' && re.test(n)).map(([, name]) => ({ name, level: n.includes('courant') ? 'courant' : undefined })),
      city: place ? place.split(/,|\(/)[0]!.trim() : null, remotePolicy: place?.split(',').slice(1).join(',').trim() || (all.match(/\d+ jours? (?:de teletravail|sur site)[^.]*/)?.[0] ?? null), startOn: start?.day ?? null, durationMonths: dur ? +dur[1]! : null, rateCeiling: rate ? toNumber(rate[1]!.trim()) : null, constraints: shared.slice(0, 6),
    };
  });
}
