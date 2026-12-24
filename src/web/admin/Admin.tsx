import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { Permission } from '@shared/permissions.ts';
import { useSession } from '../lib/hooks.tsx';
import { Body, cx, Empty, PageHeader, Select } from '../ui/index.tsx';
import { Ai, Data, Integrations, Jobs, Log } from './System.tsx';
import { Circuits, Settings } from './Rules.tsx';
import { Estimating, Organisation, RateCards, Templates } from './References.tsx';
import { Roles, Users } from './Access.tsx';

const PAGES: { key: string; label: string; group: string; need: Permission[]; view: () => React.ReactNode }[] = [
  { key: 'utilisateurs', label: 'Utilisateurs', group: 'Accès', need: ['admin.utilisateurs'], view: () => <Users /> },
  { key: 'roles', label: 'Rôles et permissions', group: 'Accès', need: ['admin.roles'], view: () => <Roles /> },
  { key: 'organisation', label: 'Divisions et activités', group: 'Référentiels', need: ['admin.organisation'], view: () => <Organisation /> },
  { key: 'chiffrage', label: 'Abaques et services', group: 'Référentiels', need: ['admin.referentiels'], view: () => <Estimating /> },
  { key: 'grilles', label: 'Grilles tarifaires', group: 'Référentiels', need: ['admin.referentiels'], view: () => <RateCards /> },
  { key: 'modeles', label: 'Modèles PowerPoint', group: 'Référentiels', need: ['modele.gerer'], view: () => <Templates /> },
  { key: 'circuits', label: 'Circuits de validation', group: 'Règles', need: ['admin.workflows'], view: () => <Circuits /> },
  { key: 'reglages', label: 'Seuils et facteurs', group: 'Règles', need: ['admin.workflows', 'admin.referentiels', 'admin.organisation'], view: () => <Settings /> },
  { key: 'ia', label: 'Intelligence artificielle', group: 'Système', need: ['admin.ia'], view: () => <Ai /> },
  { key: 'integrations', label: 'Intégrations et clés', group: 'Système', need: ['admin.integrations'], view: () => <Integrations /> },
  { key: 'journal', label: 'Journal', group: 'Système', need: ['admin.journaux'], view: () => <Log /> },
  { key: 'travaux', label: 'Travaux', group: 'Système', need: ['admin.journaux', 'admin.ia'], view: () => <Jobs /> },
  { key: 'donnees', label: 'Données', group: 'Système', need: ['admin.donnees'], view: () => <Data /> },
];
export function Admin() {
  const { can } = useSession(), pages = PAGES.filter((p) => p.need.some((p) => can(p))), where = useLocation().pathname.split('/')[2] ?? '', go = useNavigate(), groups = [...Map.groupBy(pages, (p) => p.group)];
  if (!pages.length) return <Body><Empty title="Cette rubrique ne vous est pas ouverte" /></Body>;
  return <><PageHeader title="Administration" intro="Chaque changement est inscrit au journal avec son auteur, l’ancienne et la nouvelle valeur." /><div className="flex flex-col lg:flex-row"><nav aria-label="Rubriques d’administration" className="shrink-0 border-filet lg:min-h-[calc(100dvh-10rem)] lg:w-56 lg:border-r lg:py-5"><div className="px-5 pt-4 lg:hidden"><Select aria-label="Rubrique" value={where} onChange={(e) => go(`/administration/${e.target.value}`)} options={pages.map((p) => [p.key, p.label])} /></div><div className="hidden lg:block">{groups.map(([g, list]) => <div key={g} className="mb-4 px-3"><p className="px-2.5 pb-1 text-xs text-gris">{g}</p>{list.map((p) => <NavLink key={p.key} to={`/administration/${p.key}`} className={({ isActive }) => cx('block rounded-sm px-2.5 py-1.5 text-sm', isActive ? 'bg-voile font-bold' : 'hover:bg-fond')}>{p.label}</NavLink>)}</div>)}</div></nav><div className="min-w-0 flex-1"><Body><Routes>{pages.map((p) => <Route key={p.key} path={p.key} element={p.view()} />)}<Route path="*" element={<Navigate to={`/administration/${pages[0]!.key}`} replace />} /></Routes></Body></div></div></>;
}
