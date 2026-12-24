/** Workflows que l'entreprise de démonstration a ajoutés au parcours livré. Ils passent par l'API : ce sont des graphes contrôlés et publiés comme les autres. */
import type { Stage } from '@shared/domain.ts';
import { standardGraph, type GateRule, type StepAction, type WorkflowGraph, type WorkflowStep } from '@shared/workflow.ts';
import type { Client } from '../../api/client.ts';

const base = new Map(standardGraph().steps.map((s) => [s.key, s]));
/** Une étape livrée, placée à cette ligne et cette colonne, avec ses réglages propres. */
const step = (from: Stage, at: [number, number], more: Partial<WorkflowStep> = {}): WorkflowStep => ({
  ...structuredClone(base.get(from)!),
  ...more,
  x: at[1] * 272,
  y: at[0] * 140,
});
const point = (id: string, label: string, required = false): GateRule => ({ key: 'manuel', id, label, required }),
  agent = (key: string, instruction?: string): StepAction => ({ kind: 'agent', agent: key, ...(instruction ? { instruction } : {}) });
const link = (from: string, to: string, when: WorkflowGraph['links'][number]['when'] = null, label?: string) => ({
  id: `${from}_${to}`,
  from,
  to,
  when,
  ...(label ? { label } : {}),
});

/** Une demande d'information se répond en quelques jours, sans prix ni audit. */
const express = (): WorkflowGraph => ({
  start: 'qualification',
  steps: [
    step('qualification', [0, 0], { delay: { days: 2, from: 'entree' } }),
    step('analyse', [1, 0], { gates: [{ key: 'analyse', required: true }], onEnter: [agent('analyse')] }),
    step('contribution', [2, 0], {
      gates: [
        { key: 'plan', required: true },
        { key: 'contributions', required: false },
      ],
      delay: { days: 5, from: 'remise' },
    }),
    step('proposition', [3, 0], { gates: [{ key: 'deck', required: true }] }),
    step('remise', [4, 0]),
    step('resultat', [5, 0]),
    step('rex', [6, 0]),
    step('cloture', [7, 0]),
  ],
  links: [
    link('qualification', 'analyse'),
    link('analyse', 'contribution'),
    link('contribution', 'proposition'),
    link('proposition', 'remise'),
    link('remise', 'resultat'),
    link('resultat', 'rex'),
    link('rex', 'cloture'),
  ],
});
/** Au-delà d'un million d'euros : un comité décide de répondre, les agents préparent chaque étape, une relecture précède la remise. */
const strategic = (): WorkflowGraph => ({
  start: 'qualification',
  steps: [
    step('qualification', [0, 1], {
      gates: [
        { key: 'echeance', required: false },
        { key: 'documents', required: false },
        point('contact', 'Le client a été appelé, le besoin est reformulé par écrit'),
      ],
      delay: { days: 2, from: 'entree' },
      onEnter: [{ kind: 'tache', title: 'Appeler le client et reformuler le besoin', assignee: 'commercial', priority: 'P2', dueDays: 1 }],
      onLate: [{ kind: 'notification', to: ['direction_commerciale'], title: 'Une consultation stratégique reste à qualifier' }],
    }),
    step('qualification', [1, 1], {
      key: 'comite',
      label: 'Comité d’engagement',
      description: 'La direction décide de répondre, au vu de l’analyse et des chances de succès.',
      owner: 'direction_commerciale',
      gates: [{ key: 'go', required: true }],
      approvals: [
        { label: 'Accord de la direction commerciale', by: 'direction_commerciale' },
        { label: 'Accord de l’autorité financière', by: 'autorite_financiere' },
      ],
      delay: { days: 3, from: 'entree' },
      onEnter: [
        agent('analyse'),
        {
          kind: 'notification',
          to: ['direction_commerciale', 'autorite_financiere'],
          title: 'Comité d’engagement à tenir',
          body: 'Une consultation de plus d’un million d’euros attend votre décision.',
          email: true,
        },
      ],
      onLate: [{ kind: 'notification', to: ['direction_commerciale'], title: 'Comité d’engagement en retard', email: true }],
    }),
    step('analyse', [2, 1], {
      gates: [...base.get('analyse')!.gates, { key: 'offres', required: false }],
      delay: { days: 4, from: 'entree' },
      onEnter: [agent('exigences'), agent('offres')],
    }),
    step('contribution', [3, 0], {
      gates: [...base.get('contribution')!.gates, { key: 'score_couverture', required: false, param: 60 }],
      delay: { days: 8, from: 'remise' },
      onEnter: [agent('plan'), agent('competences')],
      onLate: [
        agent('suivi'),
        { kind: 'notification', to: ['responsable_activite', 'commercial'], title: 'Les contributions ont dépassé leur délai' },
      ],
    }),
    step('staffing', [3, 2]),
    step('audit', [4, 1], {
      gates: [...base.get('audit')!.gates, { key: 'score_audit', required: false, param: 75 }, { key: 'propositions_ia', required: false }],
      onEnter: [agent('conformite', 'Vérifier en priorité les engagements de service et les conditions éliminatoires.')],
    }),
    step('chiffrage', [5, 0], {
      onEnter: [{ kind: 'tache', title: 'Relire les hypothèses du chiffrage', assignee: 'autorite_financiere', priority: 'P2', dueDays: 3 }],
    }),
    step('validation', [6, 0]),
    step('proposition', [7, 1]),
    step('proposition', [8, 1], {
      key: 'relecture',
      label: 'Relecture finale',
      description: 'Une personne qui n’a pas écrit la réponse la relit en entier.',
      owner: 'directeur_division',
      gates: [
        point('relecteur', 'Relecture par une personne extérieure à la rédaction', true),
        point('signataire', 'Le signataire est habilité et présent le jour de la remise'),
      ],
      approvals: [{ label: 'Accord du directeur de division', by: 'directeur_division' }],
      delay: { days: 2, from: 'remise' },
      onLate: [{ kind: 'notification', to: ['directeur_division', 'commercial'], title: 'Relecture finale en retard', email: true }],
    }),
    step('remise', [9, 1], {
      onLeave: [
        { kind: 'notification', to: ['direction_commerciale', 'directeur_division'], title: 'Offre stratégique remise au client' },
        { kind: 'webhook', event: 'affaire.remise' },
      ],
    }),
    step('resultat', [10, 1]),
    step('rex', [11, 1], {
      delay: { days: 10, from: 'entree' },
      onEnter: [{ kind: 'tache', title: 'Réunir l’équipe pour le retour d’expérience', assignee: 'commercial', priority: 'P3', dueDays: 7 }],
    }),
    step('cloture', [12, 1]),
  ],
  links: [
    link('qualification', 'comite'),
    link('comite', 'analyse'),
    link('analyse', 'staffing', { mode: 'toutes', tests: [{ fact: 'type_offre', op: 'parmi', value: ['regie'] }] }, 'Régie'),
    link('analyse', 'contribution'),
    link('contribution', 'audit'),
    link('staffing', 'audit'),
    link('audit', 'proposition', { mode: 'toutes', tests: [{ fact: 'type_consultation', op: 'parmi', value: ['RFI'] }] }, 'RFI, sans prix'),
    link('audit', 'chiffrage'),
    link('chiffrage', 'validation'),
    link('validation', 'proposition'),
    link('proposition', 'relecture'),
    link('relecture', 'remise'),
    link('remise', 'resultat'),
    link('resultat', 'rex'),
    link('rex', 'cloture'),
  ],
});
/** Modification en cours, pas encore publiée : un avis du délégué à la protection des données avant la remise. */
function revised(): WorkflowGraph {
  const g = strategic(),
    s = g.steps.find((x) => x.key === 'relecture')!;
  s.gates.push(point('rgpd', 'Avis rendu sur les traitements de données personnelles'));
  return g;
}

async function publish(c: Client, w: { name: string; description: string; graph: WorkflowGraph; applies: object; note: string }): Promise<string> {
  const { id } = await c.post<{ id: string }>('/workflows', { name: w.name, description: w.description, graph: w.graph });
  await c.patch(`/workflows/${id}`, { applies: w.applies });
  await c.post(`/workflows/${id}/publication`, { note: w.note });
  return id;
}
export const installExpress = (admin: Client) =>
  publish(admin, {
    name: 'Demande d’information',
    description: 'Réponse courte à une RFI, sans prix ni audit.',
    graph: express(),
    applies: { consultationTypes: ['RFI'] },
    note: 'Première version',
  });
export async function installStrategic(admin: Client): Promise<void> {
  const id = await publish(admin, {
    name: 'Consultation stratégique',
    description: 'Au-delà d’un million d’euros : comité d’engagement, agents à chaque étape, relecture finale.',
    graph: strategic(),
    applies: { minAmount: 1_000_000 },
    note: 'Validée par la direction commerciale',
  });
  await admin.put(`/workflows/${id}/brouillon`, { graph: revised(), note: 'Ajout de l’avis sur les données personnelles' });
}
