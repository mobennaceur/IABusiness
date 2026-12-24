import { LayoutList, Lock, Kanban, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { countdown, formatDay } from '@shared/dates.ts';
import { AFFAIR_STATES, HEALTH_LEVELS, OPEN_STAGES, OUTCOMES, SERVICE_TYPES, STAGES, type Stage } from '@shared/domain.ts';
import { euros, eurosCompact, plural } from '@shared/format.ts';
import { inPlay, stakeOf, sumStakes } from '@shared/stake.ts';
import { useApi, useLocal, useSession } from '../lib/hooks.tsx';
import { axisOf, MiniRail, type Axis } from '../timeline/Rail.tsx';
import {
  Avatar,
  Body,
  Button,
  cx,
  Empty,
  Health,
  Loader,
  outcomeTone,
  PageHeader,
  Priority,
  Scroll,
  SearchBox,
  Segmented,
  Filters,
  Tag,
} from '../ui/index.tsx';

/** Avancement dans le parcours : une encoche par étape, l'étape en cours nommée. */
export function StageTrack({ a }: { a: any }) {
  const flow = a.flow as { key: string; label: string }[],
    at = flow.findIndex((s) => s.key === a.step),
    last = a.stage === 'cloture';
  return (
    <span className="block">
      <span>{a.stepLabel}</span>
      <span aria-hidden className="mt-1.5 flex gap-0.5">
        {flow.slice(0, -1).map((s, i) => (
          <span
            key={s.key}
            title={s.label}
            className={cx('h-1 flex-1 rounded-full', last || i < at ? 'bg-succes-vif' : i === at ? 'bg-accent' : 'bg-pilule')}
          />
        ))}
      </span>
      <span className="sr-only">
        Étape {at + 1} sur {flow.length}
      </span>
    </span>
  );
}
export const Result = ({ a }: { a: any }) =>
  a.state !== 'active' && !a.outcome ? (
    <Tag tone="attention">{AFFAIR_STATES[a.state as 'suspendue']}</Tag>
  ) : a.outcome ? (
    <Tag tone={outcomeTone(a.outcome)}>{OUTCOMES[a.outcome as 'gagnee']}</Tag>
  ) : null;
const lower = (t: string) => t.replace(/^[A-Z](?=[a-zé])/, (x) => x.toLowerCase());
function NameCell({ a, showOwner }: { a: any; showOwner: boolean }) {
  return (
    <td data-titre>
      <span className="flex items-start gap-2.5">
        <span className="flex h-[1lh] items-center">
          <Priority value={a.priority} />
        </span>
        <span className="min-w-0">
          <Link to={`/affaires/${a.id}`} className="font-medium text-accent hover:underline">
            {a.name}
          </Link>
          {a.confidentiality === 'restreinte' && <Lock size={12} className="ml-1.5 inline text-gris" aria-label="Diffusion restreinte" />}
          <span className="mt-0.5 block text-xs text-gris">
            {a.client.name}
            {showOwner && `, ${a.owner.firstName} ${a.owner.lastName}`}
          </span>
          <span className="chiffres block text-xs text-gris-clair">
            {a.reference}, {lower(SERVICE_TYPES[a.serviceType as 'mco'])}
          </span>
        </span>
      </span>
    </td>
  );
}
/** Affaires terminées : ni calendrier ni parcours, mais la date de remise, celle de la décision et le montant obtenu. */
function DoneTable({ rows, showOwner, seePrice }: { rows: any[]; showOwner: boolean; seePrice: boolean }) {
  const go = useNavigate();
  return (
    <Scroll>
      <table className="grille min-w-[48rem] table-fixed">
        <thead>
          <tr>
            <th>Affaire</th>
            <th className="w-[9.5rem]">Remise</th>
            <th className="w-[9.5rem]">Décision</th>
            <th className="w-[8rem]">Résultat</th>
            {seePrice && <th className="num w-[9rem]">Montant</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const stake = stakeOf(a),
              won = a.outcome === 'gagnee' && a.awardedAmount !== null;
            return (
              <tr
                key={a.id}
                className="ouvrable cursor-pointer"
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('a')) go(`/affaires/${a.id}`);
                }}
              >
                <NameCell a={a} showOwner={showOwner} />
                <td className="chiffres whitespace-nowrap">
                  {a.submittedAt ? (
                    <>
                      {formatDay(a.submittedAt)}
                      {a.dueAt && a.submittedAt > a.dueAt && <span className="block text-xs text-critique">après l’heure limite</span>}
                    </>
                  ) : (
                    <span className="text-gris">Sans remise</span>
                  )}
                </td>
                <td className="chiffres whitespace-nowrap">
                  {a.outcomeOn ? formatDay(a.outcomeOn) : <span className="text-gris">Non renseignée</span>}
                </td>
                <td>
                  <Result a={a} />
                </td>
                {seePrice && (
                  <td className="num">
                    {won ? (
                      <>
                        <span className="font-medium">{euros(a.awardedAmount)}</span>
                        <span className="block text-xs text-gris">montant attribué</span>
                      </>
                    ) : stake ? (
                      <>
                        <span className="font-medium">{euros(stake.value)}</span>
                        <span className="block text-xs text-gris">{stake.basis}</span>
                      </>
                    ) : (
                      <span className="text-gris">Sans prix</span>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Scroll>
  );
}
export function AffairTable({ rows, axis, showOwner = true, seePrice }: { rows: any[]; axis: Axis; showOwner?: boolean; seePrice: boolean }) {
  const go = useNavigate();
  if (rows.length && rows.every((a) => a.stage === 'cloture')) return <DoneTable rows={rows} showOwner={showOwner} seePrice={seePrice} />;
  return (
    <Scroll>
      <table className="grille min-w-[56rem] table-fixed">
        <thead>
          <tr>
            <th>Affaire</th>
            <th className="w-[8.25rem]">Étape</th>
            <th data-nom="Calendrier" className="w-[18%]">
              <span className="flex items-baseline justify-between gap-2">
                <span>Calendrier</span>
                <span className="chiffres truncate font-normal text-gris">
                  {formatDay(axis.from, 'jm')} à {formatDay(axis.to, 'jm')}
                </span>
              </span>
            </th>
            <th className="w-[5.25rem]">Remise</th>
            <th className="w-[21%]">Situation</th>
            {seePrice && <th className="num w-[7.75rem]">Montant</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const stake = stakeOf(a);
            return (
              <tr
                key={a.id}
                className="ouvrable cursor-pointer"
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('a')) go(`/affaires/${a.id}`);
                }}
              >
                <NameCell a={a} showOwner={showOwner} />
                <td>
                  <StageTrack a={a} />
                </td>
                <td className="py-0.5!">
                  <MiniRail affair={a} axis={axis} />
                </td>
                <td className="whitespace-nowrap">
                  <span className="chiffres font-medium">{a.dueAt ? formatDay(a.dueAt, 'court') : 'À fixer'}</span>
                  <span
                    className={cx(
                      'chiffres block text-xs',
                      !a.submittedAt && a.health.workdaysLeft !== null && a.health.workdaysLeft <= 2 ? 'font-medium text-critique' : 'text-gris',
                    )}
                  >
                    {a.submittedAt ? 'Remise faite' : a.dueAt ? countdown(a.dueAt) : ''}
                  </span>
                </td>
                <td>{a.outcome || a.state !== 'active' ? <Result a={a} /> : <Health level={a.health.level} summary={a.health.summary} />}</td>
                {seePrice && (
                  <td className="num">
                    {stake ? (
                      <>
                        <span className="font-medium">{euros(stake.value)}</span>
                        <span className="block text-xs text-gris">{stake.basis}</span>
                      </>
                    ) : (
                      <span className="text-gris">{a.consultationType === 'RFI' ? 'Sans prix' : 'À chiffrer'}</span>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Scroll>
  );
}
export function Mine() {
  const { can } = useSession(),
    [state, setState] = useLocal('mes-affaires', 'en_cours'),
    q = useApi<any[]>(`/affaires?portee=miennes&etat=${state}`),
    [text, setText] = useState('');
  return (
    <>
      <PageHeader
        title="Mes affaires"
        intro="Celles que vous portez et celles où une contribution vous est confiée."
        actions={
          can('affaire.creer') && (
            <Button kind="primaire" icon={Plus} to="/affaires/nouvelle">
              Nouvelle affaire
            </Button>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="État"
            value={state}
            onChange={setState}
            options={[
              ['en_cours', 'En cours'],
              ['terminees', 'Terminées'],
              ['toutes', 'Toutes'],
            ]}
          />
          <SearchBox value={text} onChange={setText} placeholder="Affaire, client ou référence" className="w-64" />
        </div>
      </PageHeader>
      <Body>
        <Loader query={q}>
          {(all: any[]) => {
            const rows = filter(all, text);
            return rows.length ? (
              <AffairTable rows={rows} axis={axisOf(rows)} seePrice={can('chiffrage.voir')} />
            ) : all.length ? (
              <Empty title="Aucune affaire ne correspond à ce filtre" />
            ) : (
              <Empty
                title={state === 'terminees' ? 'Aucune affaire terminée' : 'Aucune affaire en cours'}
                action={
                  can('affaire.creer') && (
                    <Button kind="primaire" icon={Plus} to="/affaires/nouvelle">
                      Créer une affaire
                    </Button>
                  )
                }
              >
                {can('affaire.creer')
                  ? 'Déposez un dossier de consultation : les dates, le client et la nature de l’offre sont relevés dans le texte.'
                  : 'Une affaire apparaît ici dès qu’une tâche vous est confiée.'}
              </Empty>
            );
          }}
        </Loader>
      </Body>
    </>
  );
}
const filter = (rows: any[], text: string) => {
  const w = text.trim().toLowerCase();
  return w ? rows.filter((a) => `${a.name} ${a.client.name} ${a.reference} ${a.consultationRef ?? ''}`.toLowerCase().includes(w)) : rows;
};
export function Portfolio() {
  const { can, refs } = useSession(),
    [p, setP] = useSearchParams(),
    view = p.get('vue') || 'liste',
    set = (k: string, v: string) =>
      setP(
        (x) => {
          if (v) x.set(k, v);
          else x.delete(k);
          return x;
        },
        { replace: true },
      ),
    g = (k: string) => p.get(k) ?? '';
  const q = useApi<any[]>(`/affaires?etat=${g('etat') || 'en_cours'}`),
    seePrice = can('chiffrage.voir');
  const rows = useMemo(
    () =>
      filter(q.data ?? [], g('q')).filter(
        (a) =>
          (!g('division') || a.divisionId === g('division')) &&
          (!g('type') || a.serviceType === g('type')) &&
          (!g('etape') || a.stage === g('etape')) &&
          (!g('situation') || a.health.level === g('situation')) &&
          (!g('commercial') || a.ownerId === g('commercial')),
      ),
    [q.data, p],
  );
  const owners = useMemo(
      () =>
        [...new Map((q.data ?? []).map((a) => [a.ownerId, `${a.owner.firstName} ${a.owner.lastName}`])).entries()].sort((x, y) =>
          x[1].localeCompare(y[1]),
        ),
      [q.data],
    ),
    live = rows.filter(inPlay),
    stake = sumStakes(live),
    risky = rows.filter((a) => a.health.level === 'risque').length;
  return (
    <>
      <PageHeader
        title="Portefeuille"
        intro={
          q.data
            ? `${plural(rows.length, 'affaire')}${seePrice && stake.value ? `, ${eurosCompact(stake.value)} en jeu${live.length === rows.length ? '' : ` sur ${plural(live.length, 'affaire en cours', 'affaires en cours')}`}` : ''}${risky ? `, ${plural(risky, 'remise menacée', 'remises menacées')}` : ''}.`
            : ' '
        }
        actions={
          <Segmented
            label="Présentation"
            value={view as 'liste'}
            onChange={(v) => set('vue', v === 'liste' ? '' : v)}
            options={[
              [
                'liste',
                <>
                  <LayoutList size={15} />
                  Liste
                </>,
              ],
              [
                'etapes',
                <>
                  <Kanban size={15} />
                  Par étape
                </>,
              ],
            ]}
          />
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="État"
            value={(g('etat') || 'en_cours') as 'en_cours'}
            onChange={(v) => set('etat', v === 'en_cours' ? '' : v)}
            options={[
              ['en_cours', 'En cours'],
              ['terminees', 'Terminées'],
              ['toutes', 'Toutes'],
            ]}
          />
          <Filters
            title="Filtrer le portefeuille"
            value={g}
            onChange={(v) =>
              setP(
                (x) => {
                  for (const [k, w] of Object.entries(v))
                    if (w) x.set(k, w);
                    else x.delete(k);
                  return x;
                },
                { replace: true },
              )
            }
            items={[
              refs.divisions.length > 1 && { key: 'division', label: 'Division', options: refs.divisions.map((d) => [d.id, d.name]) },
              { key: 'type', label: 'Type d’offre', options: SERVICE_TYPES },
              { key: 'etape', label: 'Étape', options: Object.entries(STAGES).map(([k, s]) => [k, s.label]) },
              { key: 'situation', label: 'Situation', options: HEALTH_LEVELS },
              { key: 'commercial', label: 'Commercial', options: owners },
            ]}
          />
          <SearchBox value={g('q')} onChange={(v) => set('q', v)} placeholder="Affaire, client ou référence" className="w-64" />
        </div>
      </PageHeader>
      <Body>
        {
          <Loader query={q}>
            {() =>
              rows.length ? (
                view === 'etapes' ? (
                  <Columns rows={rows} seePrice={seePrice} />
                ) : (
                  <AffairTable rows={rows} axis={axisOf(rows)} seePrice={seePrice} />
                )
              ) : (
                <Empty title="Aucune affaire ne correspond">
                  Élargissez les filtres. Une affaire restreinte n’apparaît qu’à ses membres et aux directions habilitées.
                </Empty>
              )
            }
          </Loader>
        }
      </Body>
    </>
  );
}
function Columns({ rows, seePrice }: { rows: any[]; seePrice: boolean }) {
  const stages = ([...OPEN_STAGES, 'resultat', 'rex', 'cloture'] as Stage[]).filter(
    (s) => rows.some((a) => a.stage === s) || ['analyse', 'contribution', 'chiffrage', 'validation', 'proposition'].includes(s),
  );
  return (
    <div className="overflow-x-auto pb-3" tabIndex={0} role="group" aria-label="Affaires par étape, liste défilante">
      <div className="flex min-w-max items-start gap-3.5">
        {stages.map((s) => {
          const list = rows.filter((a) => a.stage === s),
            sum = sumStakes(list).value;
          return (
            <section key={s} className="w-[14.25rem]">
              <header className="flex items-baseline justify-between px-1 pb-2">
                <h2 className="text-sm">
                  {STAGES[s].label} <span className="chiffres font-normal text-gris">{list.length || ''}</span>
                </h2>
                {seePrice && sum > 0 && <span className="chiffres text-xs text-gris">{eurosCompact(sum)}</span>}
              </header>
              <ul className="space-y-3">
                {list.map((a) => {
                  const stake = seePrice ? stakeOf(a) : null;
                  return (
                    <li key={a.id}>
                      <Link to={`/affaires/${a.id}`} className="group carte block px-4 py-3 transition-shadow hover:shadow-flottant">
                        <span className="flex items-start gap-2 text-sm">
                          <span className="flex h-[1lh] items-center">
                            <Priority value={a.priority} />
                          </span>
                          <span className="font-medium group-hover:text-accent">{a.name}</span>
                        </span>
                        <span className="mt-1 block text-xs text-gris">{a.client.name}</span>
                        {a.outcome ? (
                          <span className="mt-2 block">
                            <Result a={a} />
                          </span>
                        ) : (
                          <span className="mt-2 block text-xs">
                            <Health level={a.health.level} summary={a.health.summary} label={false} />
                          </span>
                        )}
                        <span className="mt-3 flex items-end justify-between gap-2 text-xs">
                          <span className="chiffres text-gris">
                            {a.dueAt ? (
                              <>
                                {formatDay(a.dueAt, 'court')}
                                <span className="block">{a.submittedAt ? 'Remise faite' : countdown(a.dueAt)}</span>
                              </>
                            ) : (
                              'Date à fixer'
                            )}
                          </span>
                          <span className="flex items-end gap-2.5">
                            {stake && (
                              <span className="chiffres text-right font-medium" title={stake.basis}>
                                {eurosCompact(stake.value)}
                              </span>
                            )}
                            <Avatar person={a.owner} size="sm" />
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
                {!list.length && <li className="rounded-md border border-dashed border-brume/70 px-4 py-3 text-xs text-gris">Aucune affaire</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
