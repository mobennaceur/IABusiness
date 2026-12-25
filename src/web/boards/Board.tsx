/** Accueil : le tableau de bord du niveau de la personne. Qui en a plusieurs passe de l'un à l'autre sans perdre ses filtres. */
import { formatDateTime } from '@shared/dates.ts';
import { useSession } from '../lib/hooks.tsx';
import { Body, PageHeader, Segmented } from '../ui/index.tsx';
import { Direction, DIRECTION_DEFINITIONS } from './Direction.tsx';
import { Equipe, EQUIPE_DEFINITIONS } from './Equipe.tsx';
import { Definitions, ExportMenu, FilterButton, PeriodMenu, useBoardFilters } from './parts.tsx';
import { Travail, TRAVAIL_DEFINITIONS } from './Travail.tsx';

type View = 'direction' | 'commercial' | 'equipe' | 'travail';
const LABEL: Record<View, string> = { direction: 'Direction', commercial: 'Mon portefeuille', equipe: 'Activités', travail: 'Mon travail' };
export function Board() {
  const { me, can } = useSession(),
    f = useBoardFilters(),
    p = new URLSearchParams(location.hash.split('?')[1] ?? ''),
    views: View[] = [
      ...(can('pilotage.global') || (can('pilotage.division') && me.divisions.length)
        ? (['direction'] as const)
        : can('affaire.creer') && can('pilotage.personnel')
          ? (['commercial'] as const)
          : []),
      ...(can('pilotage.global') || (can('pilotage.division') && me.divisions.length) || (can('pilotage.activite') && me.leads.length)
        ? (['equipe'] as const)
        : []),
      'travail',
    ],
    asked = p.get('vue') as View | null,
    view = asked && views.includes(asked) ? asked : views[0]!,
    hour = new Date().getHours();
  const wide = view === 'direction' || view === 'commercial',
    definitions = { direction: DIRECTION_DEFINITIONS, commercial: DIRECTION_DEFINITIONS, equipe: EQUIPE_DEFINITIONS, travail: TRAVAIL_DEFINITIONS }[
      view
    ];
  return (
    <>
      <PageHeader
        title={`${me.firstName} ${me.lastName}`}
        intro={
          me.lastLoginAt && !me.host.demo
            ? `Dernière connexion le ${formatDateTime(me.lastLoginAt)}`
            : `${hour < 18 ? 'Bonjour' : 'Bonsoir'}. ${{ direction: 'Voici l’état du portefeuille.', commercial: 'Voici l’état des affaires que vous portez.', equipe: 'Voici ce que les appels d’offres demandent à vos équipes.', travail: 'Voici ce qui vous attend.' }[view]}`
        }
        actions={
          <>
            {wide && <PeriodMenu f={f} />}
            {view === 'direction' && <FilterButton f={f} />}
            {view === 'commercial' && <FilterButton f={f} only={['activite', 'client', 'type']} />}
            {view === 'equipe' && <FilterButton f={f} only={['commercial', 'client', 'type']} />}
            <ExportMenu document={view} query={view === 'travail' ? '' : f.query} />
            <Definitions items={definitions} />
          </>
        }
      >
        {views.length > 1 && (
          <Segmented
            label="Niveau"
            value={view}
            onChange={(v) => f.put({ vue: v === views[0] ? null : v })}
            options={views.map((v) => [v, LABEL[v]] as [View, string])}
          />
        )}
      </PageHeader>
      <Body>{wide ? <Direction key={view} f={f} own={view === 'commercial'} /> : view === 'equipe' ? <Equipe f={f} /> : <Travail />}</Body>
    </>
  );
}
