/** Métiers demandés dans les dossiers : reconnaître l'intitulé d'un profil, et en tirer un nom court. */
import { capitalize } from '@shared/format.ts';
import { normalize } from '../text.ts';
import { TECHNOLOGIES } from './lexicon.ts';
import { WORD_NUM } from './values.ts';

/** Un nombre, en chiffres ou en lettres. */
export const N = `(\\d+|${Object.keys(WORD_NUM)
  .sort((a, b) => b.length - a.length)
  .join('|')})`;
export const ROLE = String.raw`(?:ingenieurs?|consultants?|developpeurs?|profils?|architectes?|chefs? de projets?|administrateurs?|analystes?|experts?|techniciens?|postes?|intervenants?|integrateurs?|testeurs?|formateurs?|urbanistes?|designers?|graphistes?|auditeurs?|coachs?|recetteurs?|responsables? (?:applicati[a-z]+|d'application|de (?:domaine|production|recette|test|projet|lot|service)|technique|fonctionnel)s?|directeurs? de (?:projets?|programmes?)|coordinateurs?|coordonnateurs?|gestionnaires? (?:applicati[a-z]+|d'applications?|de (?:configurations?|changements?|incidents?|parc|parametrage|projets?|sinistres|dossiers|contrats))|pilotes? (?:d'exploitation|de (?:production|projets?|lots?|services?))|superviseurs?|exploitants? (?:informatiques?|applicatifs?)|assistants? (?:a |de )?(?:maitrise d'ouvrage|moa)|amoa|charges? (?:de (?:recette|projets?|deploiement|support)|d'(?:exploitation|etudes))|redacteurs? techniques?|ergonomes?|webmasters?|pmo|(?:service delivery|delivery|release|change|incident|product|project) managers?|business analysts?|product owners?|scrum masters?|tech leads?|leads? (?:tech|dev|qa|developpeurs?)|devops|sre\b|data (?:engineers?|scientists?|analysts?|stewards?)|dba)`;
/** Intitulé de métier : « 2) Deux développeurs Java / Angular », « 1. Product owner ». « Postes de travail » ou « Équipe projet » n'en sont pas. */
export const JOB_HEAD = new RegExp(
  String.raw`^(?:(?:profil|poste|mission|lot) ?(?:n° ?)?\d* ?[:–-] ?)?(?:${N} |une? |des |le |la |l')?(?:[a-z]+ )?${ROLE.replace('profils?|', '').replace('|postes?', '')}\b`,
);
/** Titre sans son numéro d'ordre : « 2) Deux développeurs » → « Deux développeurs ». */
export const numberless = (t: string) => t.replace(/^\s*(?:\d{1,2}(?:[.-]\d{1,2})*\s?[.)–:-]?|[a-hA-H]\s?[.)–:-])\s+/, '');
/** « CHEF(FE) DE PROJET », « ingénieur·e » : la forme double ne cache pas le métier. */
export const isJobHead = (t: string): boolean =>
  t.length < 90 && JOB_HEAD.test(normalize(numberless(t)).replace(/\((?:e|fe|ne|euse|trice|ice|s|es)s?\)|[·.](?:e|fe|ne|euse|trice|ice)s?\b/g, ''));
/** « Deux développeurs Java / Angular » → « Développeur Java / Angular » : l'effectif est lu à part. */
export function jobTitle(head: string): string {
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
/** Les capitales s'écrivent souvent sans accents : le titre les retrouve. */
const ACCENTS: Record<string, string> = {
  ingenieur: 'ingénieur',
  developpeur: 'développeur',
  devops: 'DevOps',
  reseau: 'réseau',
  systeme: 'système',
  securite: 'sécurité',
  donnees: 'données',
  integrateur: 'intégrateur',
  metier: 'métier',
  operationnel: 'opérationnel',
};
/** Un titre en capitales reprend une casse courante, sans perdre celle des technologies : « DÉVELOPPEURS JAVA (2 postes) » → « Développeur Java ». */
export function jobName(head: string): string {
  let t = numberless(head)
    .replace(/^(?:profil|poste|mission|lot|besoin)\s*(?:n[°o]\s*)?(?:\d+\s*[.:,–)-]?|[a-z]\s?[.:,–)-])\s*/i, '')
    .replace(/\s*\((?:\d|x\s?\d|un|une|deux|trois|poste|avec|h\s?\/\s?f)[^)]*\)/gi, '')
    .trim();
  if (t === t.toUpperCase()) {
    t = t
      .toLowerCase()
      .replace(
        /(?<!\p{L})(?:ingenieur|developpeur|devops|reseau|systeme|securite|donnees|integrateur|metier|operationnel)(?=e?s?(?!\p{L}))/gu,
        (w) => ACCENTS[w] ?? w,
      );
    for (const [re, name] of TECHNOLOGIES) {
      const m = normalize(t).match(re);
      if (m?.index !== undefined && t.length === normalize(t).length) t = t.slice(0, m.index) + name + t.slice(m.index + m[0].length);
    }
  }
  return jobTitle(t);
}
