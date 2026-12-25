/** Administration de l'entreprise : une rubrique par écran, ouverte selon les droits. */
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { ReactNode } from 'react';
import {
  Bot,
  Building2,
  Database,
  FileType2,
  GitPullRequestArrow,
  Gauge,
  KeyRound,
  ListChecks,
  LogIn,
  ReceiptEuro,
  Ruler,
  ScrollText,
  ShieldCheck,
  Users as UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@shared/permissions.ts';
import type { Feature } from '@shared/saas.ts';
import { useSession } from '../lib/hooks.tsx';
import { Body, Card, cx, Empty, PageHeader, Select } from '../ui/index.tsx';
import { Authentication, Roles, Users } from './Access.tsx';
import { Ai } from './Ai.tsx';
import { Data } from './Data.tsx';
import { Estimating, Organisation, RateCards, Templates } from './References.tsx';
import { Circuits, Settings } from './Rules.tsx';
import { Jobs, Keys, Log } from './System.tsx';

interface Page {
  key: string;
  label: string;
  group: string;
  icon: LucideIcon;
  need: Permission[];
  feature?: Feature;
  view(): ReactNode;
}
const PAGES: Page[] = [
  { key: 'utilisateurs', label: 'Utilisateurs', group: 'Accès', icon: UsersIcon, need: ['admin.utilisateurs'], view: () => <Users /> },
  { key: 'roles', label: 'Rôles et permissions', group: 'Accès', icon: ShieldCheck, need: ['admin.roles'], view: () => <Roles /> },
  { key: 'connexion', label: 'Authentification', group: 'Accès', icon: LogIn, need: ['admin.securite'], view: () => <Authentication /> },
  {
    key: 'organisation',
    label: 'Divisions et activités',
    group: 'Référentiels',
    icon: Building2,
    need: ['admin.organisation'],
    view: () => <Organisation />,
  },
  { key: 'chiffrage', label: 'Abaques et services', group: 'Référentiels', icon: Ruler, need: ['admin.referentiels'], view: () => <Estimating /> },
  { key: 'grilles', label: 'Grilles tarifaires', group: 'Référentiels', icon: ReceiptEuro, need: ['admin.referentiels'], view: () => <RateCards /> },
  { key: 'modeles', label: 'Modèles PowerPoint', group: 'Référentiels', icon: FileType2, need: ['modele.gerer'], view: () => <Templates /> },
  {
    key: 'circuits',
    label: 'Circuits de validation',
    group: 'Règles',
    icon: GitPullRequestArrow,
    need: ['admin.workflows'],
    view: () => <Circuits />,
  },
  {
    key: 'reglages',
    label: 'Seuils et facteurs',
    group: 'Règles',
    icon: Gauge,
    need: ['admin.workflows', 'admin.referentiels', 'admin.organisation'],
    view: () => <Settings />,
  },
  { key: 'ia', label: 'Intelligence artificielle', group: 'Système', icon: Bot, need: ['admin.ia'], view: () => <Ai /> },
  { key: 'cles', label: 'Clés d’API', group: 'Système', icon: KeyRound, need: ['admin.integrations'], feature: 'api', view: () => <Keys /> },
  { key: 'donnees', label: 'Données et RGPD', group: 'Système', icon: Database, need: ['admin.donnees'], view: () => <Data /> },
  { key: 'journal', label: 'Journal', group: 'Système', icon: ScrollText, need: ['admin.journaux'], view: () => <Log /> },
  { key: 'travaux', label: 'Travaux', group: 'Système', icon: ListChecks, need: ['admin.journaux', 'admin.ia'], view: () => <Jobs /> },
];
export function Admin() {
  const { can, has } = useSession(),
    pages = PAGES.filter((p) => can(...p.need) && (!p.feature || has(p.feature))),
    where = useLocation().pathname.split('/')[2] ?? '',
    go = useNavigate(),
    groups = [...Map.groupBy(pages, (p) => p.group)];
  if (!pages.length)
    return (
      <Body className="pt-6">
        <Empty title="Cette rubrique ne vous est pas ouverte" />
      </Body>
    );
  return (
    <>
      <PageHeader title="Administration" intro="Chaque changement est inscrit au journal avec son auteur, l’ancienne et la nouvelle valeur." />
      <Body className="grid items-start gap-5 xl:grid-cols-[14.5rem_minmax(0,1fr)]">
        <Card as="div" flush className="xl:sticky xl:top-20">
          <nav aria-label="Rubriques d’administration">
            <div className="p-3 xl:hidden">
              <Select
                aria-label="Rubrique"
                value={where}
                onChange={(e) => go(`/administration/${e.target.value}`)}
                options={pages.map((p) => [p.key, p.label])}
              />
            </div>
            <div className="hidden py-2.5 xl:block">
              {groups.map(([g, list]) => (
                <div key={g} className="px-2.5 py-1.5">
                  <p className="px-2.5 pb-1 text-xs text-gris">{g}</p>
                  {list.map((p) => (
                    <NavLink
                      key={p.key}
                      to={`/administration/${p.key}`}
                      className={({ isActive }) =>
                        cx(
                          'flex min-h-8 items-center gap-2.5 rounded-sm px-2.5 py-1 text-sm transition-colors',
                          isActive ? 'bg-voile font-medium text-accent' : 'hover:bg-fond',
                        )
                      }
                    >
                      <p.icon size={15} strokeWidth={1.9} aria-hidden className="shrink-0" />
                      {p.label}
                    </NavLink>
                  ))}
                </div>
              ))}
            </div>
          </nav>
        </Card>
        <div className="min-w-0">
          <Routes>
            {pages.map((p) => (
              <Route key={p.key} path={p.key} element={p.view()} />
            ))}
            <Route path="*" element={<Navigate to={`/administration/${pages[0]!.key}`} replace />} />
          </Routes>
        </div>
      </Body>
    </>
  );
}
