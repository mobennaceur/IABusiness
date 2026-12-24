/** Moteurs déterministes : dates, planification, chiffrage, matching, textes. */
import { describe, expect, it } from 'vitest';
import { match, DEFAULT_WEIGHTS, skillFit, type Candidate, type MissionNeed } from '@engine/matching.ts';
import { CycleError, project, schedule } from '@engine/planning/schedule.ts';
import { factorEffect, FACTOR_CAP, totalize } from '@engine/pricing/build.ts';
import { simulate } from '@engine/pricing/simulate.ts';
import {
  addBusinessDays,
  awayFromParis,
  businessDaysBetween,
  dayOf,
  findDates,
  formatDateTime,
  formatDay,
  formatTime,
  holidays,
  isBusinessDay,
  parisToIso,
} from '@shared/dates.ts';
import { phrase, withArticle, workload } from '@shared/format.ts';
import { typo } from '../../src/web/jsx/jsx-runtime.ts';

describe('Dates', () => {
  it('connaît les jours fériés français, fixes et mobiles', () => {
    const h = holidays(2027);
    for (const d of ['2027-01-01', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-08', '2027-05-17', '2027-07-14', '2027-12-25'])
      expect(h.has(d), d).toBe(true);
    expect(h.size).toBe(11);
  });
  it('compte en jours ouvrés', () => {
    expect(isBusinessDay('2027-05-06')).toBe(false);
    expect(addBusinessDays('2027-05-05', 1)).toBe('2027-05-07');
    expect(addBusinessDays('2027-01-04', -1)).toBe('2026-12-31');
    expect(businessDaysBetween('2026-12-24', '2026-12-28')).toBe(1);
  });
  it('reconnaît les formes courantes d’une date et de son heure', () => {
    const f = (t: string) => findDates(t).map((d) => [d.day, d.time ?? null]);
    expect(f('au plus tard le lundi 4 janvier 2027 à 17h00')).toEqual([['2027-01-04', '17:00']]);
    expect(f('le 1er février 2027 à 9 h 30')).toEqual([['2027-02-01', '09:30']]);
    expect(f('avant le 22/01/2027, 12:00')[0]![0]).toBe('2027-01-22');
    expect(f('version 12.04.21 du 31 février 2027')).toEqual([]);
  });
  it('convertit l’heure de Paris, été comme hiver', () => {
    expect(parisToIso('2027-01-22', '12:00')).toBe('2027-01-22T11:00:00.000Z');
    expect(parisToIso('2027-07-22', '12:00')).toBe('2027-07-22T10:00:00.000Z');
  });
  it('donne l’heure de Paris, où que se trouve la machine', () => {
    const was = process.env.TZ,
      noon = '2027-01-04T11:00:00.000Z',
      late = '2027-07-14T22:30:00.000Z';
    try {
      for (const zone of ['Europe/Paris', 'Africa/Abidjan', 'Africa/Algiers', 'America/Toronto', 'Asia/Tokyo']) {
        process.env.TZ = zone;
        expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
        expect(formatDateTime(noon).replace(/\u00a0/g, ' '), zone).toBe('4 janv. 2027 à 12 h');
        expect(dayOf(late), zone).toBe('2027-07-15');
        expect(parisToIso('2027-01-04', '12:00'), zone).toBe(noon);
        expect(awayFromParis(noon), zone).toBe(!['Europe/Paris', 'Africa/Algiers'].includes(zone));
      }
    } finally {
      if (was === undefined) delete process.env.TZ;
      else process.env.TZ = was;
    }
  });
  it('écrit les dates et les heures à la française', () => {
    expect(formatDay('2027-02-01', 'long')).toBe('lundi 1er février 2027');
    expect(formatTime('17:00').replace(/\u00a0/g, ' ')).toBe('17 h');
    expect(formatTime('09:05').replace(/\u00a0/g, ' ')).toBe('9 h 05');
  });
});
describe('Écriture', () => {
  it('pose les espaces insécables sans toucher au reste', () => {
    const v = typo('Prix : 12 % « à revoir » ? 4 janv. 2027');
    expect(v).toContain('Prix\u00a0:');
    expect(v).toContain('12\u00a0%');
    expect(v).toContain('«\u00a0à revoir\u00a0»\u00a0?');
    expect(v).toContain('4\u00a0janv.\u00a02027');
    expect(typo('https://a.fr/x?y=1')).toBe('https://a.fr/x?y=1');
  });
  it('accorde articles et volumes', () => {
    expect(withArticle('Régie des Transports de Vauclair', 'de')).toBe('de la Régie des Transports de Vauclair');
    expect(phrase('Sites : 5')).toBe('5 sites');
    expect(workload(5, 'fonction')).toMatch(/5/);
  });
});
describe('Planification', () => {
  const items = [
      { id: 'a', duration: 2 },
      { id: 'b', duration: 5 },
      { id: 'c', duration: 1 },
      { id: 'd', duration: 2 },
    ],
    edges = [
      { taskId: 'b', dependsOnId: 'a' },
      { taskId: 'c', dependsOnId: 'a' },
      { taskId: 'd', dependsOnId: 'b' },
      { taskId: 'd', dependsOnId: 'c' },
    ];
  it('trouve le chemin critique et respecte les dépendances', () => {
    const s = schedule(items, edges, '2027-01-04', '2027-01-29'),
      t = s.tasks;
    expect(['a', 'b', 'd'].map((k) => t.get(k)!.critical)).toEqual([true, true, true]);
    expect(t.get('c')!.critical).toBe(false);
    expect(t.get('b')!.start > t.get('a')!.end).toBe(true);
    expect(t.get('d')!.start > t.get('b')!.end).toBe(true);
    expect(s.feasible).toBe(true);
  });
  it('resserre les durées quand le délai est court, et dit quand cela ne suffit plus', () => {
    const tight = schedule(items, edges, '2027-01-04', '2027-01-07');
    expect(tight.ratio).toBeLessThan(1);
    expect(tight.feasible).toBe(true);
    expect(schedule(items, edges, '2027-01-04', '2027-01-05').feasible).toBe(false);
  });
  it('refuse une boucle de dépendances', () => {
    expect(() => schedule(items, [...edges, { taskId: 'a', dependsOnId: 'd' }], '2027-01-04', '2027-01-29')).toThrow(CycleError);
  });
  it('projette la fin réelle quand une tâche prend du retard', () => {
    const live = (id: string, status: string, startOn: string, dueOn: string) =>
        ({ id, status, kind: 'tache', gate: null, startOn, dueOn, progress: 0, effortDays: 2 }) as any,
      now = '2027-01-15';
    const ok = project(
        [live('a', 'validee', '2027-01-04', '2027-01-05'), live('b', 'en_cours', '2027-01-14', '2027-01-18')],
        [{ taskId: 'b', dependsOnId: 'a' }],
        now,
        '2027-01-29',
      ),
      late = project(
        [live('a', 'a_faire', '2027-01-04', '2027-01-05'), live('b', 'a_faire', '2027-01-06', '2027-01-20')],
        [{ taskId: 'b', dependsOnId: 'a' }],
        now,
        '2027-01-20',
      );
    expect(ok.margin!).toBeGreaterThan(0);
    expect(late.finish > ok.finish).toBe(true);
    expect(late.margin!).toBeLessThan(ok.margin!);
  });
});
describe('Chiffrage', () => {
  const line = (o: object) =>
    ({
      nature: 'ponctuel',
      days: 10,
      lowDays: 8,
      baseDays: 10,
      highDays: 14,
      dailyRate: 700,
      dailyCost: 450,
      missing: null,
      lot: 'Lot 1',
      headcount: 1,
      family: 'fonctionnel',
      ...o,
    }) as any;
  it('additionne ponctuel, transition et récurrent sur la durée, puis la marge', () => {
    const t = totalize(
      [line({}), line({ nature: 'transition', days: 5, lot: 'Prise en charge' }), line({ nature: 'recurrent', days: 2, lot: 'Service' })],
      12,
    );
    expect(t).toMatchObject({ oneOff: 7000, transition: 3500, monthly: 1400, recurring: 16_800, sell: 27_300 });
    expect(t.marginRate).toBeCloseTo((700 - 450) / 700, 4);
  });
  it('ne compte pas une ligne sans tarif et la signale', () => {
    const t = totalize([line({}), line({ dailyRate: null, missing: 'TJM absent' })], 12);
    expect(t.sell).toBe(7000);
    expect(t.incomplete).toBe(1);
  });
  it('n’affiche pas de marge quand un coût manque', () => {
    expect(totalize([line({}), line({ dailyCost: null })], 12).marginRate).toBeNull();
  });
  it('plafonne l’effet cumulé des facteurs de complexité', () => {
    const f = ['fonctionnelle', 'technique', 'integration', 'existant', 'securite', 'dependances', 'incertitude'].map((key) => ({
      key,
      level: 5,
      applied: true,
      justification: '',
      findingIds: [],
      origin: 'humain',
    })) as any;
    expect(factorEffect('fonctionnel', f).pct).toBeLessThanOrEqual(FACTOR_CAP);
    expect(
      factorEffect(
        'fonctionnel',
        f.map((x: any) => ({ ...x, applied: false })),
      ).pct,
    ).toBe(0);
  });
  it('simule de façon reproductible et ordonnée', () => {
    const r = [
        { low: 8, likely: 10, high: 20 },
        { low: 3, likely: 5, high: 6 },
      ],
      a = simulate(r)!,
      b = simulate(r)!;
    expect(a).toEqual(b);
    expect(a.p10 < a.p50 && a.p50 < a.p80 && a.p80 < a.p90).toBe(true);
    expect(a.p50).toBeGreaterThan(14);
  });
});
describe('Matching', () => {
  const need: MissionNeed = {
    title: 'Architecte AWS',
    context: 'Banque',
    functionalSkills: [],
    skills: [
      { name: 'AWS', required: true },
      { name: 'Terraform', required: true },
      { name: 'Python', required: false },
    ],
    seniority: 'senior',
    minYears: 8,
    certifications: [],
    languages: [],
    city: 'Lyon',
    remotePolicy: null,
    startOn: '2027-02-01',
    rateCeiling: 900,
  } as any;
  const who = (o: object = {}): Candidate =>
      ({
        id: 'x',
        years: 10,
        seniority: 'senior',
        city: 'Lyon',
        mobility: [],
        remote: true,
        dailyRate: 850,
        languages: [],
        certifications: [],
        skills: [
          { name: 'AWS', years: 6 },
          { name: 'Terraform', years: 4 },
          { name: 'Python', years: 3 },
        ],
        experiences: [],
        availability: 'confirmee',
        availableFrom: '2027-01-15',
        ...o,
      }) as any,
    run = (o?: object) => match(need, who(o), DEFAULT_WEIGHTS, '2027-01-04');
  it('classe un profil disponible et au bon tarif au-dessus du même profil trop cher ou non confirmé', () => {
    const ref = run().score;
    expect(run({ dailyRate: 1100 }).score).toBeLessThan(ref);
    expect(run({ availability: 'declaree' }).score).toBeLessThan(ref);
  });
  it('plafonne le score quand une compétence obligatoire manque', () => {
    const one = run({ skills: [{ name: 'AWS', years: 6 }] }),
      two = run({ skills: [{ name: 'Excel', years: 9 }] });
    expect(one.score).toBeLessThanOrEqual(60);
    expect(two.score).toBeLessThanOrEqual(45);
    expect(two.gaps[0]).toMatch(/obligatoires absentes/);
  });
  it('plafonne à 70 un profil qui n’approche une compétence obligatoire que par une pratique voisine', () => {
    const r = run({
      skills: [
        { name: 'Azure', years: 9 },
        { name: 'Terraform', years: 9 },
        { name: 'Python', years: 9 },
      ],
    });
    expect(r.score).toBeLessThanOrEqual(70);
    expect(r.gaps.join(' ')).toMatch(/AWS : pratique proche avec Azure/);
    expect(run().score).toBeGreaterThan(r.score);
  });
  it('avertit sans deviner quand la disponibilité ou le TJM manque', () => {
    const r = run({ availability: 'inconnue', availableFrom: null, dailyRate: null });
    expect(r.warnings.join(' ')).toMatch(/Disponibilité.*à confirmer/);
    expect(r.warnings.join(' ')).toMatch(/TJM absent/);
    expect(r.rateGap).toBeNull();
  });
  it('reconnaît les synonymes et distingue une pratique voisine', () => {
    expect(skillFit('Kubernetes', ['EKS']).score).toBe(1);
    expect(skillFit('Kubernetes', ['OpenShift'])).toMatchObject({ score: 0.45, via: 'OpenShift' });
    expect(skillFit('Kubernetes', ['Excel']).score).toBe(0);
  });
});
