/** Compétences de l'entreprise : qui les porte, à quel niveau, et ce que les affaires ouvertes demandent. */
import { GraduationCap, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { plural } from '@shared/format.ts';
import { ExportMenu } from '../boards/parts.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import {
  Avatar,
  Body,
  Button,
  Card,
  Checkbox,
  cx,
  Drawer,
  Empty,
  Field,
  Filter,
  IconButton,
  Input,
  Loader,
  Modal,
  PageHeader,
  Scroll,
  SearchBox,
  Segmented,
  Select,
  Swatch,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';

const LEVELS = ['', 'Notions', 'Autonome', 'Confirmé', 'Référent'];
/** Niveau de 1 à 4, en barres pleines : il se lit sans la couleur. */
export const Level = ({ value, label }: { value: number; label?: boolean }) => (
  <span className="inline-flex items-center gap-2" title={LEVELS[value]}>
    <span aria-hidden className="inline-flex gap-0.5">
      {[1, 2, 3, 4].map((n) => (
        <span key={n} className={cx('h-3 w-1.5 rounded-[1px]', n <= value ? (value >= 3 ? 'bg-accent' : 'bg-bleu') : 'bg-pilule')} />
      ))}
    </span>
    {label ? <span className="w-16 text-xs text-gris">{LEVELS[value]}</span> : <span className="sr-only">{LEVELS[value]}</span>}
  </span>
);
export function Skills() {
  const { me, refs } = useSession(),
    q = useApi<any>('/competences'),
    [view, setView] = useState<'liste' | 'matrice'>('liste'),
    [f, set] = useState({ q: '', activity: '', gap: false, old: false }),
    [edit, setEdit] = useState<any>(null),
    [rate, setRate] = useState<any>(null);
  const rows = useMemo(
      () =>
        (q.data?.skills ?? []).filter(
          (s: any) =>
            (f.old ? !s.active : s.active) &&
            (!f.activity || s.activityId === f.activity) &&
            (!f.gap || s.people.filter((x: any) => x.level >= 2).length < 2) &&
            `${s.name} ${s.category} ${s.description ?? ''} ${s.people.map((x: any) => x.name).join(' ')}`
              .toLowerCase()
              .includes(f.q.trim().toLowerCase()),
        ),
      [q.data, f],
    ),
    groups = [...Map.groupBy(rows as any[], (s) => s.category as string)];
  const self = q.data?.people.find((x: any) => x.id === me.id) ?? { id: me.id, firstName: me.firstName, lastName: me.lastName };
  return (
    <>
      <PageHeader
        title="Compétences"
        intro="Le référentiel sert à proposer des responsables, à signaler ce qui manque à une réponse et à choisir qui mobiliser."
        actions={
          <>
            <ExportMenu document="competences" />
            <Button icon={Pencil} onClick={() => setRate(self)}>
              Mes compétences
            </Button>
            {q.data?.canManage && (
              <Button kind="primaire" icon={Plus} onClick={() => setEdit({})}>
                Ajouter une compétence
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<'liste' | 'matrice'>
            label="Vue"
            value={view}
            onChange={setView}
            options={[
              ['liste', 'Par compétence'],
              ['matrice', 'Matrice'],
            ]}
            className="mr-2"
          />
          <SearchBox value={f.q} onChange={(x) => set({ ...f, q: x })} placeholder="Compétence ou personne" className="w-60" />
          <Filter
            aria-label="Activité"
            empty="Toutes les activités"
            value={f.activity}
            onChange={(e) => set({ ...f, activity: e.target.value })}
            options={refs.activities.map((a) => [a.id, a.name] as [string, string])}
          />
          <Checkbox
            label="Portées par moins de deux personnes"
            checked={f.gap}
            onChange={(e) => set({ ...f, gap: e.target.checked })}
            className="ml-1"
          />
          {q.data?.canManage && q.data.skills.some((s: any) => !s.active) && (
            <Checkbox label="Retirées" checked={f.old} onChange={(e) => set({ ...f, old: e.target.checked })} />
          )}
        </div>
      </PageHeader>
      <Body>
        <Loader query={q} lines={10}>
          {(d) =>
            !rows.length ? (
              <Empty icon={GraduationCap} title="Aucune compétence ne correspond">
                Élargissez la recherche ou retirez un filtre.
              </Empty>
            ) : view === 'matrice' ? (
              <Matrix
                rows={rows}
                people={d.people.filter(
                  (x: any) => !f.activity || x.activityId === f.activity || rows.some((s: any) => s.people.some((y: any) => y.userId === x.id)),
                )}
                onRate={setRate}
              />
            ) : (
              <>
                <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-gris">
                  Niveaux
                  {[1, 2, 3, 4].map((n) => (
                    <span key={n} className="inline-flex items-center gap-1.5">
                      <Level value={n} />
                      {LEVELS[n]}
                    </span>
                  ))}
                </p>
                {groups.map(([name, list]) => (
                  <Card key={name} title={name} count={list.length}>
                    <Scroll>
                      <table className="grille min-w-[46rem]">
                        <thead>
                          <tr>
                            <th className="w-[26%]">Compétence</th>
                            <th>Collaborateurs</th>
                            <th className="w-40">Vivier</th>
                            <th className="w-36">Couverture</th>
                            {d.canManage && (
                              <th className="w-px">
                                <span className="sr-only">Actions</span>
                              </th>
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {list.map((s: any) => {
                            const sure = s.people.filter((x: any) => x.level >= 2).length;
                            return (
                              <tr key={s.id}>
                                <td>
                                  <span className="flex items-center gap-2 font-medium">
                                    <Swatch color={s.color} />
                                    {s.name}
                                  </span>
                                  {s.description && <span className="block text-xs text-gris">{s.description}</span>}
                                </td>
                                <td>
                                  {s.people.length ? (
                                    <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
                                      {s.people.map((x: any) => {
                                        const u = refs.people.find((y) => y.id === x.userId);
                                        return (
                                          <li key={x.userId} className="inline-flex items-center gap-1.5">
                                            {u && <Avatar person={u} size="xs" />}
                                            <Link to={`/equipe?personne=${x.userId}`} className="hover:text-accent">
                                              {x.name}
                                            </Link>
                                            <Level value={x.level} />
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  ) : (
                                    <span className="text-gris-clair">Personne</span>
                                  )}
                                </td>
                                <td>
                                  {s.consultants.length ? (
                                    <span title={s.consultants.map((x: any) => x.name).join(', ')}>{plural(s.consultants.length, 'consultant')}</span>
                                  ) : (
                                    <span className="text-gris-clair">Aucun</span>
                                  )}
                                </td>
                                <td>
                                  <Tag tone={sure >= 2 ? 'succes' : sure === 1 ? 'attention' : 'critique'}>
                                    {sure >= 2
                                      ? 'Couverte'
                                      : sure === 1
                                        ? 'Une seule personne'
                                        : s.people.length
                                          ? 'Notions seulement'
                                          : s.consultants.length
                                            ? 'Vivier seulement'
                                            : 'Absente'}
                                  </Tag>
                                </td>
                                {d.canManage && (
                                  <td>
                                    <IconButton small icon={Pencil} label={`Modifier ${s.name}`} onClick={() => setEdit(s)} />
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </Scroll>
                  </Card>
                ))}
                <p className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-gris">
                  Niveaux :
                  {[1, 2, 3, 4].map((n) => (
                    <span key={n} className="inline-flex items-center gap-1.5">
                      <Level value={n} />
                      {LEVELS[n]}
                    </span>
                  ))}
                  . Une compétence est couverte quand deux personnes sont au moins autonomes.
                </p>
              </>
            )
          }
        </Loader>
      </Body>
      {edit && (
        <EditSkill
          s={edit}
          categories={[...new Set((q.data?.skills ?? []).map((s: any) => s.category as string))] as string[]}
          onClose={() => setEdit(null)}
        />
      )}
      {rate && <RateDrawer person={rate} onClose={() => setRate(null)} />}
    </>
  );
}
/** Croisement personnes et compétences. Les en-têtes restent visibles pendant le défilement. */
function Matrix({ rows, people, onRate }: { rows: any[]; people: any[]; onRate(p: any): void }) {
  return (
    <Card flush as="div">
      <div className="max-h-[calc(100dvh-15rem)] overflow-auto">
        <table className="border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-20 min-w-52 border-b border-filet bg-white px-4 py-3 text-left text-xs font-bold">Compétence</th>
              {people.map((u) => (
                <th key={u.id} scope="col" className="sticky top-0 z-10 border-b border-filet bg-white px-1.5 pt-3 pb-2 align-bottom font-normal">
                  <button
                    type="button"
                    onClick={() => onRate(u)}
                    title={`${u.firstName} ${u.lastName}, ${u.jobTitle ?? ''}`}
                    className="flex w-14 flex-col items-center gap-1 rounded-sm py-1 hover:bg-fond"
                  >
                    <Avatar person={u} size="sm" />
                    <span className="w-full truncate text-center text-2xs text-gris">{u.lastName}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => (
              <tr key={s.id} className="group">
                <th
                  scope="row"
                  className={cx(
                    'sticky left-0 z-10 border-b border-filet/80 bg-white px-4 py-2 text-left font-medium whitespace-nowrap group-hover:bg-fond',
                    rows[i - 1]?.category !== s.category && 'border-t border-t-brume',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Swatch color={s.color} />
                    {s.name}
                  </span>
                </th>
                {people.map((u) => {
                  const l = s.people.find((x: any) => x.userId === u.id)?.level ?? 0;
                  return (
                    <td
                      key={u.id}
                      className={cx(
                        'border-b border-filet/80 px-1.5 text-center group-hover:bg-fond',
                        rows[i - 1]?.category !== s.category && 'border-t border-t-brume',
                      )}
                    >
                      {l ? (
                        <span
                          className={cx(
                            'chiffres inline-flex h-6 w-9 items-center justify-center rounded-xs text-xs font-medium',
                            l === 4
                              ? 'bg-accent text-white'
                              : l === 3
                                ? 'bg-[#6d60dd] text-white'
                                : l === 2
                                  ? 'bg-[#c9c3f4] text-[#1f1470]'
                                  : 'bg-voile text-accent',
                          )}
                          title={`${u.firstName} ${u.lastName}, ${s.name} : ${LEVELS[l]}`}
                        >
                          {l}
                        </span>
                      ) : (
                        <span className="sr-only">Non renseigné</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-filet px-4 py-2.5 text-xs text-gris">
        {[1, 2, 3, 4].map((n) => (
          <span key={n}>
            <b className="font-medium text-encre">{n}</b> {LEVELS[n]}
          </span>
        ))}
        <span>Cliquez sur une personne pour voir ou modifier ses niveaux.</span>
      </p>
    </Card>
  );
}
/** Compétences d'une personne. Chacun tient les siennes ; un responsable, celles de son équipe. */
export function RateDrawer({ person, onClose }: { person: any; onClose(): void }) {
  const { me, refs, can } = useSession(),
    q = useApi<any>('/competences'),
    start = useMemo(
      () =>
        Object.fromEntries(
          (q.data?.skills ?? []).flatMap((s: any) => {
            const l = s.people.find((x: any) => x.userId === person.id)?.level;
            return l ? [[s.id, l]] : [];
          }),
        ) as Record<string, number>,
      [q.data, person.id],
    ),
    [v, set] = useState<Record<string, number> | null>(null),
    [w, setW] = useState(''),
    now = v ?? start,
    act = useAct(
      () =>
        api.put(`/personnes/${person.id}/competences`, {
          skills: Object.entries(now)
            .filter(([, l]) => l > 0)
            .map(([skillId, level]) => ({ skillId, level })),
        }),
      { done: 'Compétences enregistrées', refresh: ['/competences', '/annuaire'], onDone: onClose },
    );
  const mine = person.id === me.id,
    edit =
      mine ||
      can('staffing.gerer', 'admin.utilisateurs') ||
      refs.activities.some((a) => a.leadId === me.id && a.id === (person.activityId ?? refs.people.find((x) => x.id === person.id)?.activityId)),
    list = (q.data?.skills ?? []).filter(
      (s: any) => s.active && (edit || now[s.id]) && `${s.name} ${s.category}`.toLowerCase().includes(w.trim().toLowerCase()),
    );
  return (
    <Drawer
      open
      onClose={onClose}
      label="Compétences"
      title={
        <div className="flex items-center gap-3">
          <Avatar person={person} size="lg" />
          <div>
            <h2 className="text-lg">{mine ? 'Mes compétences' : `${person.firstName} ${person.lastName}`}</h2>
            <p className="text-sm text-gris">{plural(Object.values(now).filter(Boolean).length, 'compétence')}</p>
          </div>
        </div>
      }
      footer={
        edit && (
          <>
            <Button onClick={onClose}>Annuler</Button>
            <Button kind="primaire" busy={act.isPending} disabled={!v} onClick={() => act.mutate()}>
              Enregistrer
            </Button>
          </>
        )
      }
    >
      <Loader query={q}>
        {() => (
          <>
            <SearchBox value={w} onChange={setW} placeholder="Chercher une compétence" className="mb-4" />
            {[...Map.groupBy(list as any[], (s) => s.category as string)].map(([name, l]) => (
              <section key={name} className="mb-5">
                <h3 className="mb-1 text-sm">{name}</h3>
                <ul className="divide-y divide-filet">
                  {l.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                      <span>{s.name}</span>
                      {edit ? (
                        <Select
                          aria-label={`Niveau en ${s.name}`}
                          className={cx('w-36 text-sm', !now[s.id] && 'text-gris')}
                          value={String(now[s.id] ?? 0)}
                          onChange={(e) => set({ ...now, [s.id]: +e.target.value })}
                          options={[['0', 'Non renseigné'], ...LEVELS.slice(1).map((x, i) => [String(i + 1), x] as [string, string])]}
                        />
                      ) : (
                        <Level value={now[s.id]!} label />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {!list.length && <p className="text-sm text-gris">Aucune compétence.</p>}
          </>
        )}
      </Loader>
    </Drawer>
  );
}
function EditSkill({ s, categories, onClose }: { s: any; categories: string[]; onClose(): void }) {
  const { refs } = useSession(),
    ask = useAsk(),
    [v, set] = useState({
      name: s.name ?? '',
      category: s.category ?? '',
      description: s.description ?? '',
      activityId: s.activityId ?? '',
      active: s.active ?? true,
    }),
    body = {
      name: v.name.trim(),
      category: v.category.trim() || 'Autres',
      description: v.description.trim() || null,
      activityId: v.activityId || null,
      active: v.active,
    },
    act = useAct(() => (s.id ? api.patch(`/competences/${s.id}`, body) : api.post('/competences', body)), {
      done: s.id ? 'Compétence modifiée' : 'Compétence ajoutée',
      onDone: onClose,
    }),
    drop = useAct(() => api.del(`/competences/${s.id}`), { done: 'Compétence supprimée', onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title={s.id ? 'Modifier la compétence' : 'Ajouter une compétence'}
      footer={
        <>
          {s.id && !s.people?.length && (
            <Button
              kind="danger"
              icon={Trash2}
              className="mr-auto"
              onClick={async () => {
                if ((await ask({ title: `Supprimer « ${s.name} »`, action: 'Supprimer', danger: true })) !== null) drop.mutate();
              }}
            >
              Supprimer
            </Button>
          )}
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 2} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nom" hint="Écrivez-le comme dans un cahier des charges : il sert à reconnaître une demande.">
          {(id) => <Input id={id} value={v.name} maxLength={80} onChange={(e) => set({ ...v, name: e.target.value })} />}
        </Field>
        <Field label="Catégorie">
          {(id) => (
            <>
              <Input
                id={id}
                list="categories-competences"
                value={v.category}
                maxLength={60}
                onChange={(e) => set({ ...v, category: e.target.value })}
              />
              <datalist id="categories-competences">
                {categories.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Activité" optional>
          {(id) => (
            <Select
              id={id}
              empty="Aucune"
              value={v.activityId}
              onChange={(e) => set({ ...v, activityId: e.target.value })}
              options={refs.activities.map((a) => [a.id, a.name] as [string, string])}
            />
          )}
        </Field>
        <Field label="Précision" optional>
          {(id) => <Textarea id={id} rows={2} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} />}
        </Field>
        {s.id && (
          <Checkbox
            checked={v.active}
            onChange={(e) => set({ ...v, active: e.target.checked })}
            label="Au référentiel"
            hint="Retirée, elle n’est plus proposée. Les niveaux déjà donnés sont gardés."
          />
        )}
      </div>
    </Modal>
  );
}
