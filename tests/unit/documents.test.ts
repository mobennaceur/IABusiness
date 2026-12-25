/** Lecture des documents et analyse par règles, sur un dossier que l'application ne connaît pas et sur des tournures isolées. */
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import * as prompts from '@engine/ai/prompts.ts';
import { strictSchema } from '@engine/ai/schema.ts';
import { analyzeByRules, headline } from '@engine/analysis/rules.ts';
import type { SourcePassage } from '@engine/analysis/types.ts';
import { writeDocx } from '@engine/documents/docx-writer.ts';
import { parseDocument, type Passage } from '@engine/documents/parse.ts';
import { readWorkbook, writeWorkbook } from '@engine/xlsx.ts';
import { saintAubrac } from '../fixtures/saint-aubrac.ts';

const DATES = { questions: '2027-01-04', due: '2027-01-22', defense: '2027-02-08', start: '2027-03-08', live: '2027-08-20' },
  CTX = { serviceType: 'forfait', consultationType: 'RFP', clientName: 'Ville de Saint-Aubrac', affairName: 'Portail famille' } as const;
const source = (l: Passage[], document: string): SourcePassage[] =>
  l.map((x, i) => ({ ...x, id: `${document}-${i}`, versionId: document, document }));
const analyse = (text: string, section = 'Exigences') =>
  analyzeByRules(
    [
      { id: 't', versionId: 'v', document: 'd', page: 1, section, kind: 'titre', text: section },
      ...text.split('\n').map((t, i) => ({ id: `p${i}`, versionId: 'v', document: 'd', page: 1, section, kind: 'texte' as const, text: t })),
    ],
    CTX as any,
  ).findings;
let pdf: Passage[], docx: Passage[];
beforeAll(async () => {
  pdf = (await parseDocument('cctp.pdf', new Uint8Array(await readFile('tests/fixtures/cctp-saint-aubrac.pdf')))).passages;
  const [c] = saintAubrac(DATES);
  docx = (await parseDocument('cctp.docx', await writeDocx(c!.blocks, { title: c!.title, author: 'Ville' }))).passages;
});

describe('Lecture', () => {
  it('reconstruit un tableau de PDF, cellules sur deux lignes comprises', () => {
    const rows = pdf.filter((x) => x.kind === 'tableau').map((x) => x.text);
    expect(rows).toContain(
      'Priorité : Bloquante | Définition : Portail ou paiement indisponible | Prise en charge : 30 minutes | Rétablissement : 4 heures',
    );
  });
  it('lit la même matière dans un PDF et dans un Word', () => {
    const t = (l: Passage[]) => l.filter((x) => x.kind !== 'titre').map((x) => x.text.replace(/\s+/g, ' '));
    const a = t(pdf),
      b = t(docx);
    expect(b.filter((x) => a.includes(x)).length / b.length).toBeGreaterThan(0.9);
  });
  it('garde page et section de chaque passage', () => {
    const x = pdf.find((y) => /FranceConnect/.test(y.text))!;
    expect(x.page).toBe(3);
    expect(x.section).toMatch(/Exigences techniques/);
  });
  it('relit un classeur qu’il a écrit', async () => {
    const s = await readWorkbook(
      await writeWorkbook(
        [
          {
            name: 'Données',
            widths: [10, 10],
            rows: [
              ['Libellé', 'Valeur'],
              ['Été', 12.5],
              ['Vide', null],
              ['=1+1', true],
            ],
          },
        ],
        { title: 't', author: 'a' },
      ),
    );
    expect(s[0]!.name).toBe('Données');
    expect(s[0]!.rows[1]).toEqual(['Été', 12.5]);
    expect(s[0]!.rows[3]![0]).toBe('=1+1');
  });
  it('refuse un fichier dont le contenu dément l’extension', async () => {
    await expect(parseDocument('x.pdf', new TextEncoder().encode('bonjour'))).rejects.toThrow();
    await expect(parseDocument('x.docx', new TextEncoder().encode('bonjour'))).rejects.toThrow();
  });
});
describe('Analyse par règles', () => {
  it('donne les mêmes engagements depuis le PDF et depuis le Word', () => {
    const k = (l: Passage[]) =>
      analyzeByRules(source(l, 'd'), CTX as any)
        .findings.filter((f) => f.value?.kind === 'sla')
        .map((f) => JSON.stringify(f.value))
        .sort();
    expect(k(pdf)).toEqual(k(docx));
    expect(k(pdf).length).toBeGreaterThanOrEqual(4);
  });
  it.each([
    ['Le titulaire formera 60 agents.', 'obligatoire'],
    ['La solution devra fonctionner hors connexion.', 'obligatoire'],
    ['Le prestataire est tenu de fournir un rapport mensuel.', 'obligatoire'],
    ['Aucun accès direct aux bases de données ne sera accepté.', 'obligatoire'],
    ['L’hébergement est à la charge du titulaire.', 'obligatoire'],
    ['Une interface en langue simplifiée serait appréciée.', 'souhaite'],
    ['La Ville notifiera le marché au candidat retenu.', 'information'],
    ['Le logiciel actuel compte 14 modules.', 'information'],
  ])('« %s » : %s', (text, obligation) => {
    const f = analyse(text).filter((x) => x.nature === 'fait');
    if (obligation === 'information') expect(f.every((x) => x.obligation === 'information')).toBe(true);
    else expect(f[0]?.obligation).toBe(obligation);
  });
  it('intitule une exigence par l’action attendue', () => {
    expect(headline('Le titulaire reprendra les données de 5 200 familles.')).toBe('Reprendre les données de 5 200 familles');
    expect(headline('Le candidat joint deux références comparables.')).toBe('Joindre deux références comparables');
    expect(headline('Le prestataire organise un comité mensuel et désigne un interlocuteur unique.')).toBe(
      'Organiser un comité mensuel et désigner un interlocuteur unique',
    );
    expect(headline('Les flux entre l’atelier et la gestion doivent être cloisonnés.')).toBe('Flux entre l’atelier et la gestion : cloisonnés');
  });
  it('signale une contradiction entre deux passages', () => {
    const f = analyse(
      'Le délai de rétablissement (RTO) est de 4 heures.\nLe délai de rétablissement (RTO) est fixé à 8 heures.',
      'Niveaux de service',
    );
    expect(f.some((x) => x.category === 'contradiction' && /4/.test(x.title) && /8/.test(x.title))).toBe(true);
  });
  it('ne crée aucun fait sans extrait présent dans le passage', () => {
    const all = [...source(pdf, 'a'), ...source(docx, 'b')],
      by = new Map(all.map((x) => [x.id, x.text]));
    for (const f of analyzeByRules(all, CTX as any).findings.filter((x) => x.nature === 'fait'))
      expect(by.get(f.passageId!), f.title).toContain(f.excerpt!);
  });
});
describe('Formes de réponse demandées à Claude', () => {
  it('respectent les règles des sorties structurées', () => {
    const wrong: string[] = [],
      walk = (n: any, path: string): void => {
        if (Array.isArray(n)) {
          n.forEach((x, i) => walk(x, `${path}/${i}`));
          return;
        }
        if (!n || typeof n !== 'object') return;
        for (const k of ['oneOf', 'not', 'minimum', 'maximum', 'multipleOf', 'maxItems', 'uniqueItems', 'exclusiveMinimum', 'exclusiveMaximum'])
          if (k in n && typeof n[k] !== 'object') wrong.push(`${path} : ${k}`);
        if ('oneOf' in n) wrong.push(`${path} : oneOf`);
        if (n.anyOf && (n.type || n.properties)) wrong.push(`${path} : anyOf voisine de type`);
        if (n.minItems > 1) wrong.push(`${path} : minItems`);
        if (n.type === 'object' && (n.additionalProperties !== false || Object.keys(n.properties ?? {}).some((p) => !n.required?.includes(p))))
          wrong.push(`${path} : objet ouvert`);
        for (const [k, v] of Object.entries(n)) if (k !== 'enum') walk(v, `${path}/${k}`);
      };
    for (const [k, s] of Object.entries(prompts)) if (k.endsWith('Schema')) walk(strictSchema(s as any), k);
    expect(wrong).toEqual([]);
  });
});

describe('Règlement en PDF, critères numérotés', () => {
  let list: Passage[];
  beforeAll(async () => {
    list = (await parseDocument('reglement.pdf', new Uint8Array(await readFile('tests/fixtures/reglement-valsonne.pdf')))).passages;
  });
  it('une ligne « 2. Prix | 30 % » est une ligne du tableau, pas un titre', () => {
    expect(list.filter((x) => x.kind === 'titre').map((x) => x.text)).toEqual([
      'RÈGLEMENT DE LA CONSULTATION',
      'Article 5 - Jugement des offres',
      'Article 6 - Pénalités',
    ]);
    expect(list.filter((x) => x.kind === 'tableau' && /%/.test(x.text))).toHaveLength(5);
  });
  it('les critères font cent, les sous-critères restent sous le leur, une pénalité est un engagement', () => {
    const r = analyzeByRules(source(list, 'r'), { ...CTX, clientName: '' } as any),
      crit = r.findings.filter((f) => f.category === 'critere');
    expect(crit.filter((f) => f.weight).map((f) => [f.title, f.weight])).toEqual([
      ['Qualité du service', 60],
      ['Prix', 30],
      ['Démarche environnementale', 10],
    ]);
    expect(crit.filter((f) => !f.weight).map((f) => f.title)).toEqual([
      'Qualité du service, dont méthode d’exploitation et outils',
      'Qualité du service, dont équipe proposée et remplacements',
    ]);
    expect(r.findings.filter((f) => /€/.test(f.title)).map((f) => f.category)).toEqual(['sla', 'sla']);
    expect(r.hints.clientName).toBe('Syndicat des eaux de la Valsonne');
  });
});
