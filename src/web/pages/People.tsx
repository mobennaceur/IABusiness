/** Annuaire de l'équipe : qui fait quoi, qui est disponible, qui est chargé. */
import { Mail, Phone, UsersRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { num, pct, plural } from '@shared/format.ts';
import { PRESENCES, type PresenceStatus } from '@shared/saas.ts';
import { ExportMenu } from '../boards/parts.tsx';
import { useApi, useSession } from '../lib/hooks.tsx';
import {
  Avatar,
  Body,
  Button,
  cx,
  Drawer,
  Empty,
  Fact,
  Filter,
  Loader,
  Meter,
  PageHeader,
  PRESENCE_TONE,
  roleIcon,
  RoleMark,
  SearchBox,
  Segmented,
  Swatch,
  Tag,
} from '../ui/index.tsx';
import { Level, RateDrawer } from './Skills.tsx';

const loadTone = (r: number) => (r > 1 ? 'bg-critique' : r > 0.8 ? 'bg-attention' : 'bg-bleu'),
  loadText = (r: number) => (r > 1 ? 'Surcharge' : r > 0.8 ? 'Chargé' : r > 0.3 ? 'Charge normale' : 'Disponible');
export function People() {
  const { me, refs, can } = useSession(),
    [p, set] = useSearchParams(),
    q = useApi<any[]>('/annuaire'),
    [f, setF] = useState({ q: '', activity: '', role: '', presence: '' }),
    [by, setBy] = useState<'activite' | 'division'>('activite'),
    [rate, setRate] = useState<any>(null),
    open = q.data?.find((x) => x.id === p.get('personne'));
  const rows = useMemo(
      () =>
        (q.data ?? []).filter(
          (x) =>
            (!f.activity || x.activityId === f.activity) &&
            (!f.role || x.roles.some((r: any) => r.key === f.role)) &&
            (!f.presence || x.presence === f.presence) &&
            `${x.firstName} ${x.lastName} ${x.jobTitle ?? ''} ${x.activity ?? ''} ${x.skills.map((s: any) => s.name).join(' ')}`
              .toLowerCase()
              .includes(f.q.trim().toLowerCase()),
        ),
      [q.data, f],
    ),
    groups = [...Map.groupBy(rows, (x) => (by === 'activite' ? x.activity : x.division) ?? 'Direction et fonctions transverses')];
  const mayRate = (x: any) =>
    x.id === me.id || can('staffing.gerer', 'admin.utilisateurs') || refs.activities.some((a) => a.leadId === me.id && a.id === x.activityId);
  return (
    <>
      <PageHeader
        title="Équipe"
        intro="Fonction, rôle, disponibilité et charge de chacun. La charge compte les tâches ouvertes des trois prochaines semaines."
        actions={<ExportMenu document="competences" />}
      >
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={f.q} onChange={(x) => setF({ ...f, q: x })} placeholder="Nom, fonction ou compétence" className="w-64" />
          <Filter
            aria-label="Activité"
            empty="Toutes les activités"
            value={f.activity}
            onChange={(e) => setF({ ...f, activity: e.target.value })}
            options={refs.activities.map((a) => [a.id, a.name] as [string, string])}
          />
          <Filter
            aria-label="Rôle"
            empty="Tous les rôles"
            value={f.role}
            onChange={(e) => setF({ ...f, role: e.target.value })}
            options={refs.roles.map((r) => [r.key, r.name] as [string, string])}
          />
          <Filter
            aria-label="Disponibilité"
            empty="Toutes les disponibilités"
            value={f.presence}
            onChange={(e) => setF({ ...f, presence: e.target.value })}
            options={PRESENCES}
          />
          <Segmented<'activite' | 'division'>
            label="Regrouper"
            value={by}
            onChange={setBy}
            options={[
              ['activite', 'Par activité'],
              ['division', 'Par division'],
            ]}
          />
        </div>
      </PageHeader>
      <Body>
        <Loader query={q} lines={10}>
          {() =>
            groups.length ? (
              <>
                {groups.map(([name, list]) => (
                  <section key={name}>
                    <h2 className="mb-2.5 flex items-center gap-2 text-sm">
                      <Swatch color={by === 'activite' ? list[0].color : null} />
                      {name}
                      <span className="chiffres font-normal text-gris">{list.length}</span>
                    </h2>
                    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                      {list.map((x) => (
                        <li key={x.id}>
                          <PersonCard x={x} onOpen={() => set({ personne: x.id }, { replace: true })} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </>
            ) : (
              <Empty icon={UsersRound} title="Personne ne correspond">
                Élargissez la recherche ou retirez un filtre.
              </Empty>
            )
          }
        </Loader>
      </Body>
      {open && (
        <Drawer
          open
          onClose={() => set({}, { replace: true })}
          label={`${open.firstName} ${open.lastName}`}
          title={
            <div className="flex items-center gap-4">
              <Avatar person={{ ...open, roles: open.roles.map((r: any) => r.key) }} size="xl" presence />
              <div className="min-w-0">
                <h2 className="text-lg">
                  {open.firstName} {open.lastName}
                </h2>
                <p className="text-sm text-gris">{open.jobTitle}</p>
                <p className="mt-1 flex items-center gap-1.5 text-sm">
                  <span aria-hidden className="size-2 rounded-full" style={{ background: PRESENCE_TONE[open.presence as PresenceStatus] }} />
                  {PRESENCES[open.presence as PresenceStatus]}
                  {open.presence === 'absent' && open.awayUntil ? `, retour après le ${formatDay(open.awayUntil)}` : ''}
                </p>
                {open.presenceNote && <p className="text-xs text-gris">{open.presenceNote}</p>}
              </div>
            </div>
          }
          footer={mayRate(open) && <Button onClick={() => setRate(open)}>Modifier les compétences</Button>}
        >
          <div className="space-y-6">
            <ul className="flex flex-wrap gap-2">
              {open.email && (
                <li>
                  <a
                    href={`mailto:${open.email}`}
                    className="inline-flex min-h-[1.875rem] items-center gap-2 rounded-sm border border-filet px-3 text-sm hover:bg-fond"
                  >
                    <Mail size={14} className="text-gris" aria-hidden />
                    {open.email}
                  </a>
                </li>
              )}
              {open.phone && (
                <li>
                  <a
                    href={`tel:${open.phone.replace(/\s/g, '')}`}
                    className="inline-flex min-h-[1.875rem] items-center gap-2 rounded-sm border border-filet px-3 text-sm hover:bg-fond"
                  >
                    <Phone size={14} className="text-gris" aria-hidden />
                    {open.phone}
                  </a>
                </li>
              )}
            </ul>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
              <Fact label="Division">{open.division}</Fact>
              <Fact label="Activité">
                {open.activity && (
                  <span className="inline-flex items-center gap-1.5">
                    <Swatch color={open.color} />
                    {open.activity}
                  </span>
                )}
              </Fact>
              <Fact label="Rôles dans l’application" className="col-span-2">
                {open.roles.length ? (
                  <span className="flex flex-wrap gap-1.5">
                    {open.roles.map((r: any) => {
                      const I = roleIcon([r.key]);
                      return (
                        <Tag key={r.key} tone="info" icon={I}>
                          {r.name}
                        </Tag>
                      );
                    })}
                  </span>
                ) : null}
              </Fact>
            </dl>
            <section>
              <h3 className="mb-2">Charge</h3>
              <div className="flex items-baseline justify-between text-sm">
                <span>{loadText(open.load.rate)}</span>
                <b className="chiffres">{pct(open.load.rate)}</b>
              </div>
              <Meter value={open.load.rate * 100} tone={loadTone(open.load.rate)} className="mt-1.5" label="Charge" />
              <p className="mt-1.5 text-xs text-gris">
                {plural(open.load.open, 'tâche ouverte', 'tâches ouvertes')}, {num(open.load.days)} j à produire en trois semaines
                {open.load.late ? `, ${plural(open.load.late, 'en retard', 'en retard')}` : ''}.
              </p>
            </section>
            <section>
              <h3 className="mb-2">
                Compétences <span className="chiffres text-sm font-normal text-gris">{open.skills.length}</span>
              </h3>
              {open.skills.length ? (
                <ul className="divide-y divide-filet">
                  {open.skills.map((s: any) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      {s.name}
                      <Level value={s.level} label />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-gris">Aucune compétence renseignée.</p>
              )}
            </section>
          </div>
        </Drawer>
      )}
      {rate && <RateDrawer person={rate} onClose={() => setRate(null)} />}
    </>
  );
}
function PersonCard({ x, onOpen }: { x: any; onOpen(): void }) {
  return (
    <button type="button" onClick={onOpen} className="carte flex h-full w-full flex-col px-4 py-4 text-left transition-shadow hover:shadow-flottant">
      <span className="flex w-full items-start gap-3">
        <Avatar person={{ ...x, roles: x.roles.map((r: any) => r.key) }} size="lg" presence />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            {x.firstName} {x.lastName}
          </span>
          <span className="block truncate text-xs text-gris">
            <RoleMark person={{ ...x, roles: x.roles.map((r: any) => r.key) }} />
            {x.jobTitle}
          </span>
          <span
            className={cx(
              'mt-0.5 block truncate text-xs',
              x.presence === 'disponible' ? 'text-succes' : x.presence === 'occupe' ? 'text-attention-texte' : 'text-gris',
            )}
          >
            {PRESENCES[x.presence as PresenceStatus]}
            {x.presenceNote ? `, ${x.presenceNote.toLowerCase()}` : ''}
          </span>
        </span>
      </span>
      {x.skills.length > 0 && (
        <span className="mt-3 flex flex-wrap gap-1">
          {x.skills.slice(0, 3).map((s: any) => (
            <Tag key={s.id}>{s.name}</Tag>
          ))}
          {x.skills.length > 3 && <span className="chiffres self-center text-xs text-gris">+{x.skills.length - 3}</span>}
        </span>
      )}
      <span className="mt-auto w-full pt-4">
        <span className="flex justify-between text-xs text-gris">
          <span>{x.load.open ? plural(x.load.open, 'tâche ouverte', 'tâches ouvertes') : 'Aucune tâche ouverte'}</span>
          <span className="chiffres">{pct(x.load.rate)}</span>
        </span>
        <Meter value={x.load.rate * 100} tone={loadTone(x.load.rate)} className="mt-1.5" label="Charge" />
      </span>
    </button>
  );
}
