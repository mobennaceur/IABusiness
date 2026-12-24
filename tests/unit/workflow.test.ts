/** Graphe de workflow : contrôle, passages conditionnels, parcours prévu et réel. */
import { describe, expect, it, test } from 'vitest';
import { stageFlow, type ConsultationType, type ServiceType } from '../../src/shared/domain.ts';
import {
  checkGraph,
  flowOf,
  holds,
  linksFrom,
  nextLink,
  pathFrom,
  readCondition,
  standardGraph,
  weakened,
  type WorkflowGraph,
  type WorkflowStep,
} from '../../src/shared/workflow.ts';
import { arrange, route, STEP } from '../../src/web/workflow/place.ts';

const step = (over: Partial<WorkflowStep> & Pick<WorkflowStep, 'key'>): WorkflowStep => ({
  phase: 'analyse',
  label: over.key,
  owner: 'commercial',
  delay: null,
  gates: [],
  approvals: [],
  auto: false,
  onEnter: [],
  onLeave: [],
  onLate: [],
  x: 0,
  y: 0,
  ...over,
});
const blocking = (g: WorkflowGraph) =>
  checkGraph(g)
    .filter((i) => i.level === 'bloquant')
    .map((i) => i.message)
    .join(' | ');
it('livre un workflow qui reproduit chaque parcours du cahier des charges', () => {
  const g = standardGraph();
  expect(checkGraph(g)).toEqual([]);
  for (const s of ['forfait', 'regie', 'mco', 'hybride'] as ServiceType[])
    for (const c of ['RFI', 'RFP', 'RFQ'] as ConsultationType[])
      expect(pathFrom(g, g.start, { type_offre: s, type_consultation: c }), `${s} ${c}`).toEqual(stageFlow(s, c));
});
it('refuse un graphe qui bloquerait une affaire', () => {
  const g = () => standardGraph();
  let x = g();
  x.links = x.links.filter((l) => l.from !== 'proposition');
  expect(blocking(x)).toContain('n’a pas de suite');
  x = g();
  x.steps.push(step({ key: 'seule', label: 'Seule' }));
  expect(blocking(x)).toContain('« Seule » n’est jamais atteinte');
  x = g();
  x.links.find((l) => l.id === 'proposition_remise')!.to = 'analyse';
  expect(blocking(x)).toMatch(/tournent en rond|jamais atteinte/);
  x = g();
  x.links.push({ id: 'z', from: 'audit', to: 'remise', when: null });
  expect(blocking(x)).toContain('un seul passage par défaut');
  x = g();
  x.links.push({ id: 'z', from: 'audit', to: 'remise', when: { mode: 'toutes', tests: [{ fact: 'montant', op: 'min' }] } });
  expect(blocking(x)).toContain('condition incomplète');
  x = g();
  x.start = 'inconnue';
  expect(blocking(x)).toContain('étape de départ');
});
it('garde les trois règles qui ne se négocient pas', () => {
  let x = standardGraph();
  x.steps.find((s) => s.key === 'rex')!.gates = [];
  expect(blocking(x)).toContain('le retour d’expérience');
  x = standardGraph();
  x.links.push({ id: 'z', from: 'resultat', to: 'cloture', when: { mode: 'toutes', tests: [{ fact: 'resultat', op: 'parmi', value: ['perdue'] }] } });
  expect(blocking(x)).toContain('sans passer par « REX »');
  x = standardGraph();
  x.steps.find((s) => s.key === 'remise')!.gates = [];
  expect(blocking(x)).toContain('la date et le canal de dépôt');
  // Se passer d'audit reste un choix de l'entreprise : il est signalé.
  x = standardGraph();
  x.steps.find((s) => s.key === 'audit')!.gates = [];
  expect(blocking(x)).toBe('');
  expect(
    checkGraph(x)
      .map((i) => i.message)
      .join(),
  ).toContain('sans audit qualité clos');
});
it('évalue les conditions, et suit le passage par défaut quand un fait est inconnu', () => {
  expect(holds({ fact: 'montant', op: 'min', value: 100 }, { montant: 100 })).toBe(true);
  expect(holds({ fact: 'montant', op: 'max', value: 99 }, { montant: 100 })).toBe(false);
  expect(holds({ fact: 'montant', op: 'min', value: 1 }, {})).toBe(false);
  expect(holds({ fact: 'activites', op: 'parmi', value: ['a', 'b'] }, { activites: ['z', 'b'] })).toBe(true);
  expect(holds({ fact: 'activites', op: 'hors', value: ['a'] }, { activites: ['z'] })).toBe(true);
  expect(holds({ fact: 'nouveau_client', op: 'faux' }, { nouveau_client: false })).toBe(true);
  expect(holds({ fact: 'nouveau_client', op: 'faux' }, {})).toBe(false);
  const g = standardGraph();
  g.links.push({
    id: 'gros',
    from: 'validation',
    to: 'remise',
    when: {
      mode: 'une',
      tests: [
        { fact: 'montant', op: 'min', value: 5e5 },
        { fact: 'priorite', op: 'parmi', value: ['P1'] },
      ],
    },
  });
  expect(nextLink(g, 'validation', { montant: 6e5 })!.to).toBe('remise');
  expect(nextLink(g, 'validation', { priorite: 'P1' })!.to).toBe('remise');
  expect(nextLink(g, 'validation', {})!.to).toBe('proposition');
  expect(linksFrom(g, 'validation').at(-1)!.when).toBeNull();
  expect(readCondition(g.links.at(-1)!.when)).toBe(
    'montant chiffré, ou budget estimé à partir de 500 000 € ou priorité : critique'.replace('500 000', '500\u202f000'),
  );
  expect(readCondition(null)).toBe('par défaut');
});
it('montre le parcours réel quand l’affaire a quitté le chemin prévu', () => {
  const g = standardGraph(),
    f = { type_offre: 'forfait', type_consultation: 'RFP' };
  expect(flowOf(g, 'audit', ['qualification', 'analyse', 'contribution', 'audit'], f)).toEqual(stageFlow('forfait', 'RFP'));
  expect(flowOf(g, 'staffing', ['qualification', 'analyse', 'staffing'], f)).toEqual([
    'qualification',
    'analyse',
    'staffing',
    'audit',
    'chiffrage',
    'validation',
    'proposition',
    'remise',
    'resultat',
    'rex',
    'cloture',
  ]);
});

describe('placement du schéma', () => {
  const boxes = (p: Map<string, { x: number; y: number }>) => [...p].map(([key, q]) => ({ key, ...q })),
    over = (a: any, b: any) => Math.abs(a.x - b.x) < STEP.w + 8 && Math.abs(a.y - b.y) < STEP.h + 8;
  const clear = (list: { key: string; x: number; y: number }[], g: WorkflowGraph) => {
    for (const a of list) for (const b of list) if (a.key < b.key) expect(over(a, b), `${a.key} recouvre ${b.key}`).toBe(false);
    for (const l of g.links) {
      const at = (k: string) => list.find((x) => x.key === k)!,
        path = route(
          at(l.from),
          at(l.to),
          list.filter((x) => x.key !== l.from && x.key !== l.to),
        );
      for (let i = 1; i < path.length; i++)
        for (const o of list) {
          if (o.key === l.from || o.key === l.to) continue;
          const [u, v] = [path[i - 1]!, path[i]!],
            hit = Math.max(u.x, v.x) > o.x && Math.min(u.x, v.x) < o.x + STEP.w && Math.max(u.y, v.y) > o.y && Math.min(u.y, v.y) < o.y + STEP.h;
          expect(hit, `${l.id} traverse ${o.key}`).toBe(false);
        }
    }
  };
  test('le workflow livré se lit sans recouvrement, et aucun passage ne traverse une étape', () => {
    const g = standardGraph();
    clear(
      g.steps.map((s) => ({ key: s.key, x: s.x, y: s.y })),
      g,
    );
  });
  test('ranger un schéma en désordre donne le même résultat', () => {
    const g = standardGraph();
    for (const s of g.steps) {
      s.x = 0;
      s.y = 0;
    }
    const p = arrange(g);
    expect(p.size).toBe(g.steps.length);
    clear(boxes(p), g);
    expect(p.get('qualification')!.y).toBe(0);
    expect(p.get('cloture')!.y).toBe(Math.max(...[...p.values()].map((x) => x.y)));
  });
  test('une étape sans passage trouve aussi sa place', () => {
    const g = standardGraph();
    g.steps.push({ ...structuredClone(g.steps[0]!), key: 'isolee' });
    clear(boxes(arrange(g)), g);
  });
});
describe('contrôles perdus d’un workflow à l’autre', () => {
  const g = standardGraph(),
    f = { type_offre: 'forfait', type_consultation: 'RFP', montant: 300_000 },
    from = 'validation',
    at = (x: WorkflowGraph, k: string) => x.steps.find((s) => s.key === k)!,
    lost = (change: (x: WorkflowGraph) => void) => {
      const x = structuredClone(g);
      change(x);
      return weakened(g, from, x, from, f);
    };
  test('un graphe inchangé, ou plus exigeant, ne perd rien', () => {
    expect(lost(() => {})).toEqual([]);
    expect(
      lost((x) => {
        at(x, 'proposition').gates.push({ key: 'manuel', required: true, id: 'relecture', label: 'Relecture' });
      }),
    ).toEqual([]);
  });
  test('un contrôle retiré, rendu facultatif ou reculé se voit', () => {
    expect(
      lost((x) => {
        at(x, 'validation').gates = [];
      }),
    ).toEqual(['Chiffrage approuvé']);
    expect(
      lost((x) => {
        at(x, 'validation').gates[0]!.required = false;
      }),
    ).toEqual(['Chiffrage approuvé']);
    expect(
      lost((x) => {
        at(x, 'resultat').gates.push(...at(x, 'validation').gates);
        at(x, 'validation').gates = [];
      }),
    ).toEqual(['Chiffrage approuvé']);
  });
  test('un contrôle placé là où l’affaire ne passera pas est perdu', () =>
    expect(
      lost((x) => {
        x.steps.push({ ...at(x, 'validation'), key: 'annexe' });
        at(x, 'validation').gates = [];
        x.links.push(
          { id: 'l1', from: 'validation', to: 'annexe', when: { mode: 'toutes', tests: [{ fact: 'montant', op: 'min', value: 1e12 }] } },
          { id: 'l2', from: 'annexe', to: 'proposition', when: null },
        );
      }),
    ).toEqual(['Chiffrage approuvé']));
  test('un seuil abaissé et un accord supprimé comptent aussi', () => {
    const strict = structuredClone(g);
    at(strict, 'proposition').gates.push({ key: 'score_couverture', required: true, param: 80 });
    at(strict, 'proposition').approvals.push({ label: 'Accord du directeur', by: 'directeur_division' });
    const soft = structuredClone(strict);
    at(soft, 'proposition').gates.at(-1)!.param = 20;
    at(soft, 'proposition').approvals = [];
    expect(weakened(strict, from, soft, from, f)).toEqual(['Couverture des exigences', 'Accord du directeur']);
    expect(weakened(soft, from, strict, from, f)).toEqual([]);
  });
  test('une étape que seul un gros montant impose est comptée quand l’affaire y passe aujourd’hui', () => {
    const big = structuredClone(g);
    big.steps.push(step({ key: 'comite', phase: 'validation', gates: [{ key: 'manuel', required: true, id: 'comite', label: 'Comité' }] }));
    big.links.push(
      { id: 'c1', from: 'validation', to: 'comite', when: { mode: 'toutes', tests: [{ fact: 'montant', op: 'min', value: 200_000 }] } },
      { id: 'c2', from: 'comite', to: 'proposition', when: null },
    );
    expect(weakened(big, from, g, from, f)).toEqual(['Comité']);
    expect(weakened(big, from, g, from, { ...f, montant: 50_000 })).toEqual([]);
  });
  test('requalifier une consultation engagée en RFI fait perdre l’accord sur le prix', () =>
    expect(weakened(g, 'audit', g, 'audit', f, { ...f, type_consultation: 'RFI' })).toContain('Chiffrage approuvé'));
});
