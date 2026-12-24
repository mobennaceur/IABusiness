import {
  ArrowLeftRight,
  Bot,
  Briefcase,
  Building2,
  Calculator,
  CheckCheck,
  Compass,
  CreditCard,
  FilePlus2,
  FolderKanban,
  GraduationCap,
  Inbox,
  Layers,
  Library,
  ListChecks,
  Plug,
  Settings2,
  UserSearch,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@shared/permissions.ts';
import { settingsOnly, useApi, useSession } from '../lib/hooks.tsx';

export interface NavEntry {
  to: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  badge?: 'Nouveau';
  tone?: 'bleu' | 'marque';
}
/** Droits qui ouvrent le portefeuille. */
export const WIDE: Permission[] = ['affaire.voir.toutes', 'affaire.voir.division', 'affaire.voir.activite', 'affaire.creer'];
export interface NavGroup {
  label: string;
  items: NavEntry[];
}
/** Onglets de l'en-tête : les vues transverses, une par question. */
export function useTabs(): { to: string; label: string; end?: boolean }[] {
  const { me } = useSession();
  return settingsOnly(me)
    ? [
        { to: '/', label: 'Administration', end: true },
        { to: '/equipe', label: 'Équipe' },
      ]
    : [
        { to: '/', label: 'Tableau de bord', end: true },
        { to: '/calendrier', label: 'Calendrier' },
        { to: '/statistiques', label: 'Statistiques' },
        { to: '/equipe', label: 'Équipe' },
      ];
}
export function useNav(): NavGroup[] {
  const { me, can, has } = useSession(),
    work = !settingsOnly(me),
    intake = work && can('affaire.creer') && has('connecteurs'),
    waiting = useApi<any[]>(intake ? '/receptions?statut=a_traiter' : null, { staleTime: 60_000 }).data?.length ?? 0,
    admin = me.permissions.some((p) => p.startsWith('admin.') && p !== 'admin.abonnement') || can('modele.gerer');
  const groups: { label: string; items: (NavEntry | false)[] }[] = [
    {
      label: 'Appels d’offres',
      items: [
        intake && { to: '/receptions', label: 'Réceptions', icon: Inbox, count: waiting },
        work && { to: '/mes-affaires', label: 'Mes affaires', icon: Briefcase },
        work && can(...WIDE) && { to: '/portefeuille', label: 'Portefeuille', icon: FolderKanban },
        can('affaire.creer') && { to: '/affaires/nouvelle', label: 'Nouvelle affaire', icon: FilePlus2 },
        work && { to: '/taches', label: 'Tâches', icon: ListChecks, count: me.counters.tasks },
        (can('chiffrage.valider', 'deck.valider', 'chiffrage.modifier', 'staffing.gerer') || me.counters.approvals > 0) && {
          to: '/validations',
          label: 'Validations',
          icon: CheckCheck,
          count: me.counters.approvals,
          tone: 'marque',
        },
        can('chiffrage.voir') && { to: '/chiffrages', label: 'Chiffrages', icon: Calculator },
      ],
    },
    {
      label: 'Ressources',
      items: [
        work && has('agents') && { to: '/agents', label: 'Agents IA', icon: Bot, badge: 'Nouveau' },
        has('offres') && can('offre.voir') && { to: '/offres', label: 'Catalogue d’offres', icon: Layers },
        can('connaissance.voir') && { to: '/connaissances', label: 'Connaissances', icon: Library },
        { to: '/competences', label: 'Compétences', icon: GraduationCap },
        has('staffing') && can('staffing.voir') && { to: '/staffing', label: 'Vivier et missions', icon: UserSearch },
        can('client.voir') && { to: '/clients', label: 'Clients', icon: Building2 },
      ],
    },
    {
      label: 'Configuration',
      items: [
        can('admin.workflows') && { to: '/workflows', label: 'Workflows', icon: Workflow, badge: 'Nouveau' },
        can('admin.integrations') && { to: '/connecteurs', label: 'Connecteurs', icon: Plug },
        can('donnees.importer', 'donnees.exporter') && { to: '/echanges', label: 'Import et export', icon: ArrowLeftRight },
        admin && { to: '/administration', label: 'Administration', icon: Settings2 },
        can('admin.abonnement') && { to: '/abonnement', label: 'Abonnement', icon: CreditCard },
        me.host.demo && { to: '/demonstration', label: 'Démonstration', icon: Compass },
      ],
    },
  ];
  return groups.map((g) => ({ label: g.label, items: g.items.filter((x): x is NavEntry => !!x) })).filter((g) => g.items.length);
}
