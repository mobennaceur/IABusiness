/** Couverture des exigences : ce qui prouve, ce qui prouve le contraire, ce qui ne prouve rien. */
import { describe, expect, it } from 'vitest';
import { certificationsIn, technologiesIn, topicsOf } from '../../src/engine/analysis/rules.ts';
import { commitmentsIn, compareCommitments, measured, warranty } from '../../src/engine/capabilities.ts';
import { matchOffers, type OfferSide, type Pledge, type Proof, type Requirement } from '../../src/engine/coverage.ts';
import { normalize, stems } from '../../src/engine/text.ts';

/** Vecteurs volontairement identiques : seules les règles peuvent départager les preuves. */
const same = () => {
  const v = new Int8Array(8);
  v.fill(60);
  return v;
};
const need = (title: string, o: Partial<Requirement> = {}): Requirement => {
  const n = normalize(title);
  return {
    id: title,
    code: 'E1',
    title,
    statement: title,
    category: 'technique',
    obligation: 'obligatoire',
    priority: 'P2',
    topics: topicsOf(n),
    vector: same(),
    certifications: certificationsIn(n),
    technologies: technologiesIn(n),
    ...o,
  };
};
const proof = (text: string, ref = 'pdf/1'): Proof => ({
  ref,
  place: 'PDF',
  page: 1,
  text,
  source: ref.startsWith('pdf') ? 'pdf' : 'fiche',
  vector: same(),
  stems: new Set(stems(text)),
  topics: topicsOf(normalize(text)),
  certifications: certificationsIn(normalize(text)),
});
const offer = (...proofs: Proof[]): OfferSide => ({
  offerId: 'o1',
  proofs,
  topics: new Set(topicsOf(normalize(proofs.map((p) => p.text).join('. ')))),
  serviceTypes: [],
  sectors: [],
  technologies: new Set(technologiesIn(normalize(proofs.map((p) => p.text).join('. ')))),
});
const pledges =
  (text: string) =>
  (_: string, r: Requirement): Pledge | null => {
    const [c] = compareCommitments([{ ...r, value: null }], commitmentsIn(text, { offerId: 'o1', offer: 'Offre', place: 'PDF', page: 1 }));
    return c
      ? {
          verdict: c.verdict,
          what: measured(c),
          asked: c.asked,
          best: c.best?.text ?? null,
          evidence: c.best ? { place: 'PDF', page: 1, excerpt: c.best.excerpt, source: 'pdf' } : null,
        }
      : null;
  };
const judge = (r: Requirement, o: OfferSide, pledge?: (id: string, r: Requirement) => Pledge | null) => {
  const [m] = matchOffers([o], [r], { serviceType: 'mco', sector: null, pledge });
  return { level: m!.covered[0]?.level ?? null, note: m!.covered[0]?.note ?? m!.gaps[0]?.note ?? null };
};

describe('engagements chiffrés', () => {
  const asked = need('La garantie du logiciel est de 12 mois');
  it('ne tient pas une demande pour couverte par un texte voisin qui promet moins', () => {
    const text = 'La garantie du logiciel est de trois mois, corrections comprises.';
    expect(judge(asked, offer(proof(text)), pledges(text))).toEqual({
      level: null,
      note: 'Garantie : le client demande 12 mois, cette offre va au mieux à 3 mois',
    });
  });
  it('la tient pour couverte quand l’offre s’engage au moins autant', () => {
    const text = 'La garantie du logiciel dure 24 mois.';
    expect(judge(asked, offer(proof(text)), pledges(text)).level).toBe('couverte');
  });
  it('dit « en partie » quand l’offre traite le sujet sans le chiffrer', () => {
    const text = 'Le logiciel livré bénéficie d’une garantie, corrections comprises.';
    const r = judge(asked, offer(proof(text)), pledges(text));
    expect(r.level).toBe('partielle');
    expect(r.note).toContain('non chiffré');
  });
  it('lit une durée de garantie, sans confondre avec la garantie bancaire ou la retenue de garantie', () => {
    expect([
      warranty(normalize('Garantie d’un an après réception')),
      warranty(normalize('Une garantie bancaire de 12 mois')),
      warranty(normalize('La retenue de garantie est libérée à 12 mois')),
      warranty(normalize('Garantie de temps de rétablissement de 4 heures')),
    ]).toEqual([12, null, null, null]);
  });
});
describe('certifications et technologies', () => {
  it('n’accepte qu’un passage qui nomme la certification, et dit laquelle manque', () => {
    const r = need('L’hébergeur est certifié ISO 27001 et HDS', { category: 'reglementaire' });
    expect(judge(r, offer(proof('L’hébergement est assuré en France par un partenaire de confiance, surveillé en continu.'))).level).toBeNull();
    expect(judge(r, offer(proof('Les données de santé sont confiées à un hébergeur certifié HDS.')))).toEqual({
      level: 'partielle',
      note: 'ISO 27001 non cité',
    });
    expect(judge(r, offer(proof('Notre hébergeur est certifié ISO 27001 et HDS depuis plusieurs années.'))).level).toBe('couverte');
  });
  it('ne prend pas une aide à la certification pour une certification détenue', () => {
    expect(
      judge(
        need('Le titulaire est certifié ISO 27001', { category: 'eliminatoire' }),
        offer(proof('Nous préparons nos clients à la conformité ISO 27001, de l’analyse de risque à l’audit.')),
      ),
    ).toEqual({ level: 'partielle', note: 'Certification évoquée, sans dire que nous la détenons' });
  });
  it('ne lit pas une liste de compétences comme la certification d’un hébergeur', () => {
    const list = proof('Cybersécurité, ISO 27001, IAM, SIEM', 'fiche/competences');
    expect(judge(need('L’hébergeur est certifié ISO 27001', { category: 'reglementaire' }), offer(list)).level).toBeNull();
    expect(judge(need('Un auditeur certifié ISO 27001 est présent', { category: 'competence' }), offer(list)).level).not.toBeNull();
  });
  it('ne tient pas une société pour certifiée parce que deux auditeurs le sont', () => {
    const r = need('L’hébergeur est certifié ISO 27001', { category: 'competence' });
    expect(judge(r, offer(proof('Deux auditeurs ISO 27001 et un délégué à la protection des données certifié interviennent.'))).level).toBeNull();
    expect(judge(r, offer(proof('Nos consultants interviennent sur site. L’hébergement est certifié ISO 27001.'))).level).toBe('couverte');
  });
  it('retient « en partie » quand la technologie demandée n’est citée nulle part dans l’offre', () => {
    const r = need('Migrer les bases Oracle vers PostgreSQL');
    expect(judge(r, offer(proof('La migration des bases de données est répétée à blanc avant la bascule.'))).note).toContain('absent de cette offre');
    expect(judge(r, offer(proof('La migration des bases Oracle vers PostgreSQL est répétée à blanc avant la bascule.'))).level).toBe('couverte');
  });
});
it('dit ce qui reste à prouver quand le passage ne traite qu’une part de la demande', () => {
  expect(
    judge(
      need('Organiser un comité de pilotage mensuel et un comité opérationnel hebdomadaire'),
      offer(proof('Un comité de pilotage se tient chaque mois, compte rendu sous deux jours.')),
    ),
  ).toEqual({ level: 'partielle', note: 'Reste à prouver : comité opérationnel hebdomadaire' });
});
it('demande un sujet ou un mot en commun, même quand les textes se ressemblent', () => {
  expect(
    judge(
      need('Rester lisible au soleil', { topics: [] }),
      offer(proof('Dépôt de pièces, messagerie, journal des actions et exports vers un tableur.')),
    ).level,
  ).toBeNull();
});
