/** Accès de la console : sa propre session, ses propres droits. Rien ici ne lit le contenu d'une entreprise. */
import { useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { PlatformPermission, PlatformRole } from '@shared/saas.ts';
import { ApiError, platform } from '../lib/api.ts';
import { useToast } from '../lib/hooks.tsx';

export const desk = platform.api;
export interface Operator {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: PlatformRole;
  roleName: string;
  permissions: PlatformPermission[];
  mustChangePassword: boolean;
  secondFactor: boolean;
}
export const OperatorContext = createContext<{ me: Operator; local: boolean; leave(): void }>(null as never);
export const useOperator = () => {
  const c = useContext(OperatorContext);
  return { ...c, can: (...p: PlatformPermission[]) => p.some((x) => c.me.permissions.includes(x)) };
};
export const useDesk = <T = any,>(path: string | null, o: Partial<UseQueryOptions<T, ApiError>> = {}) =>
  useQuery<T, ApiError>({ queryKey: [`console ${path}`], queryFn: () => desk.get<T>(path!), enabled: !!path, ...o });
export const useDeskDownload = () => {
  const toast = useToast();
  return async (p: string) => {
    try {
      const n = await desk.download(p);
      toast({ tone: 'succes', text: `« ${n} » téléchargé` });
    } catch (e: any) {
      toast({ tone: 'erreur', text: e.message });
    }
  };
};
