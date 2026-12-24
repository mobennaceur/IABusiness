/** Graphe de workflow : contrôle, passages conditionnels, parcours prévu et réel. */
import { expect, it } from 'vitest';
import { stageFlow, type ConsultationType, type ServiceType } from '../../src/shared/domain.ts';
import { checkGraph, flowOf, holds, linksFrom, nextLink, pathFrom, readCondition, standardGraph, type WorkflowGraph, type WorkflowStep } from '../../src/shared/workflow.ts';

const step = (over: Partial<WorkflowStep> & Pick<WorkflowStep, 'key'>): WorkflowStep => ({ phase: 'analyse', label: over.key, owner: 'commercial', delay: null, gates: [], approvals: [], auto: false, onEnter: [], onLeave: [], onLate: [], x: 0, y: 0, ...over });
const blocking = (g: WorkflowGraph) => checkGraph(g).filter((i) => i.level === 'bloquant').map((i) => i.message).join(' | ');
it('livre un workflow qui reproduit chaque parcours du cahier des charges', () => {
  const g = standardGraph(); expect(checkGraph(g)).toEqual([]);
  for (const s of ['forfait', 'regie', 'mco', 'hybride'] as ServiceType[]) for (const c of ['RFI', 'RFP', 'RFQ'] as ConsultationType[]) expect(pathFrom(g, g.start, { type_offre: s, type_consultation: c }), `${s} ${c}`).toEqual(stageFlow(s, c));
});
it('refuse un graphe qui bloquerait une affaire', () => {
  const g = () => standardGraph();
  let x = g(); x.links = x.links.filter((l) => l.from !== 'proposition'); expect(blocking(x)).toContain('n’a pas de suite');
  x = g(); x.steps.push(step({ key: 'seule', label: 'Seule' })); expect(blocking(x)).toContain('« Seule » n’est jamais atteinte');
  x = g(); x.links.find((l) => l.id === 'proposition_remise')!.to = 'analyse'; expect(blocking(x)).toMatch(/tournent en rond|jamais atteinte/);
  x = g(); x.links.push({ id: 'z', from: 'audit', to: 'remise', when: null }); expect(blocking(x)).toContain('un seul passage par défaut');
  x = g(); x.links.push({ id: 'z', from: 'audit', to: 'remise', when: { mode: 'toutes', tests: [{ fact: 'montant', op: 'min' }] } }); expect(blocking(x)).toContain('condition incomplète');
  x = g(); x.start = 'inconnue'; expect(blocking(x)).toContain('étape de départ');
});
it('garde les trois règles qui ne se négocient pas', () => {
  let x = standardGraph(); x.steps.find((s) => s.key === 'rex')!.gates = []; expect(blocking(x)).toContain('le retour d’expérience');
  x = standardGraph(); x.links.push({ id: 'z', from: 'resultat', to: 'cloture', when: { mode: 'toutes', tests: [{ fact: 'resultat', op: 'parmi', value: ['perdue'] }] } }); expect(blocking(x)).toContain('sans passer par « REX »');
  x = standardGraph(); x.steps.find((s) => s.key === 'remise')!.gates = []; expect(blocking(x)).toContain('la date et le canal de dépôt');
  // Se passer d'audit reste un choix de l'entreprise : il est signalé.
  x = standardGraph(); x.steps.find((s) => s.key === 'audit')!.gates = []; expect(blocking(x)).toBe(''); expect(checkGraph(x).map((i) => i.message).join()).toContain('sans audit qualité clos');
});
it('évalue les conditions, et suit le passage par défaut quand un fait est inconnu', () => {
  expect(holds({ fact: 'montant', op: 'min', value: 100 }, { montant: 100 })).toBe(true); expect(holds({ fact: 'montant', op: 'max', value: 99 }, { montant: 100 })).toBe(false); expect(holds({ fact: 'montant', op: 'min', value: 1 }, {})).toBe(false);
  expect(holds({ fact: 'activites', op: 'parmi', value: ['a', 'b'] }, { activites: ['z', 'b'] })).toBe(true); expect(holds({ fact: 'activites', op: 'hors', value: ['a'] }, { activites: ['z'] })).toBe(true); expect(holds({ fact: 'nouveau_client', op: 'faux' }, { nouveau_client: false })).toBe(true); expect(holds({ fact: 'nouveau_client', op: 'faux' }, {})).toBe(false);
  const g = standardGraph(); g.links.push({ id: 'gros', from: 'validation', to: 'remise', when: { mode: 'une', tests: [{ fact: 'montant', op: 'min', value: 5e5 }, { fact: 'priorite', op: 'parmi', value: ['P1'] }] } });
  expect(nextLink(g, 'validation', { montant: 6e5 })!.to).toBe('remise'); expect(nextLink(g, 'validation', { priorite: 'P1' })!.to).toBe('remise'); expect(nextLink(g, 'validation', {})!.to).toBe('proposition'); expect(linksFrom(g, 'validation').at(-1)!.when).toBeNull();
  expect(readCondition(g.links.at(-1)!.when)).toBe('montant chiffré, ou budget estimé à partir de 500 000 € ou priorité : critique'.replace('500 000', '500\u202f000')); expect(readCondition(null)).toBe('par défaut');
});
it('montre le parcours réel quand l’affaire a quitté le chemin prévu', () => {
  const g = standardGraph(), f = { type_offre: 'forfait', type_consultation: 'RFP' };
  expect(flowOf(g, 'audit', ['qualification', 'analyse', 'contribution', 'audit'], f)).toEqual(stageFlow('forfait', 'RFP'));
  expect(flowOf(g, 'staffing', ['qualification', 'analyse', 'staffing'], f)).toEqual(['qualification', 'analyse', 'staffing', 'audit', 'chiffrage', 'validation', 'proposition', 'remise', 'resultat', 'rex', 'cloture']);
});
