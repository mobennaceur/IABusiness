/** Noms lisibles de ce qu'un workflow désigne : personnes, rôles, fonctions, activités, divisions, agents. */
import { useMemo } from 'react';
import { AGENTS, type AgentKey } from '@shared/agents.ts';
import { RESOLVERS } from '@shared/domain.ts';
import type { StepAction } from '@shared/workflow.ts';
import { useSession } from '../lib/hooks.tsx';

export const SHORT: Record<string, string> = {
  responsable_activite: 'Responsables d’activité',
  directeur_division: 'Directeur de division',
  direction_commerciale: 'Direction commerciale',
  autorite_financiere: 'Autorité financière',
  commercial: 'Commercial',
};
export function useNames() {
  const { refs } = useSession();
  return useMemo(() => {
    const lists = Object.fromEntries([...refs.divisions, ...refs.activities].map((x) => [x.id, x.name]));
    const who = (a: string | null | undefined): string => {
      if (!a) return 'Personne en particulier';
      if (a.startsWith('role:')) return `Rôle ${refs.roles.find((r) => r.key === a.slice(5))?.name ?? a.slice(5)}`;
      if (a.startsWith('user:')) {
        const p = refs.people.find((x) => x.id === a.slice(5));
        return p ? `${p.firstName} ${p.lastName}` : 'Compte fermé';
      }
      return SHORT[a] ?? a;
    };
    const action = (x: StepAction): string =>
      x.kind === 'tache'
        ? x.title || 'Tâche sans titre'
        : x.kind === 'agent'
          ? (AGENTS[x.agent as AgentKey]?.name ?? 'Agent à choisir')
          : x.kind === 'notification'
            ? `${x.title || 'Sans titre'}${x.to.length ? `, à ${x.to.map(who).join(', ').toLowerCase()}` : ''}`
            : x.event || 'Événement à nommer';
    /** Choix proposés partout où l'on désigne quelqu'un. */
    const choices: [string, [string, string][]][] = [
      ['Selon l’affaire', Object.entries(RESOLVERS)],
      ['Rôles', refs.roles.map((r) => [`role:${r.key}`, r.name])],
      ['Personnes', refs.people.map((p) => [`user:${p.id}`, `${p.lastName} ${p.firstName}`])],
    ];
    return { who, action, lists, choices };
  }, [refs]);
}
export type Names = ReturnType<typeof useNames>;
