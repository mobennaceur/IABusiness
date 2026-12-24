import { Copy, Download, FileUp, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatDay, today } from '@shared/dates.ts';
import { LINE_NATURES, SENIORITIES, SERVICE_TYPES, WORK_FAMILIES, type LineNature, type Seniority, type WorkFamily } from '@shared/domain.ts';
import { num, pct, plural } from '@shared/format.ts';
import { SlideView } from '../affair/SlideView.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDownload, useSession } from '../lib/hooks.tsx';
import {
  Button,
  Checkbox,
  cx,
  Drawer,
  Empty,
  Field,
  FileDrop,
  IconButton,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  NumberInput,
  PersonSelect,
  Scroll,
  SearchBox,
  Section,
  Segmented,
  Select,
  Swatch,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';

interface F {
  key: string;
  label: string;
  type?: 'texte' | 'long' | 'nombre' | 'choix' | 'personne' | 'case' | 'couleur';
  options?: [string, string][];
  optional?: boolean;
  hint?: string;
  wide?: boolean;
}
const snake = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
/** Fiche générique d'un référentiel. Les contrôles définitifs sont ceux de l'API. */
function RefModal({ name, title, row, fields, onClose }: { name: string; title: string; row: any; fields: F[]; onClose(): void }) {
  const [v, set] = useState<any>(() => ({
      active: true,
      ...Object.fromEntries(
        fields.map((f) => [
          f.key,
          row[f.key] ??
            (f.type === 'nombre' ? null : f.type === 'case' ? true : f.type === 'couleur' ? 1 : (!f.optional && f.options?.[0]?.[0]) || ''),
        ]),
      ),
    })),
    ask = useAsk();
  const act = useAct(
      () => {
        const b = Object.fromEntries(fields.map((f) => [f.key, f.optional && (v[f.key] === '' || v[f.key] === undefined) ? null : v[f.key]]));
        return row.id ? api.patch(`/admin/referentiels/${name}/${row.id}`, b) : api.post(`/admin/referentiels/${name}`, b);
      },
      { done: row.id ? 'Entrée modifiée' : 'Entrée ajoutée', onDone: onClose },
    ),
    drop = useAct(() => api.del(`/admin/referentiels/${name}/${row.id}`), { done: 'Entrée retirée', onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${row.id ? 'Modifier' : 'Ajouter'} ${title}`}
      footer={
        <>
          {row.id && (
            <Button
              kind="danger"
              icon={Trash2}
              className="mr-auto"
              onClick={async () => {
                if (
                  (await ask({
                    title: 'Retirer cette entrée',
                    action: 'Retirer',
                    danger: true,
                    body: 'Une entrée déjà utilisée ne peut pas être retirée : désactivez-la.',
                  })) !== null
                )
                  drop.mutate();
              }}
            >
              Retirer
            </Button>
          )}
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) =>
          f.type === 'case' ? (
            <Checkbox
              key={f.key}
              className="sm:col-span-2"
              label={f.label}
              checked={!!v[f.key]}
              onChange={(e) => set({ ...v, [f.key]: e.target.checked })}
            />
          ) : (
            <Field key={f.key} label={f.label} hint={f.hint} optional={f.optional} className={cx((f.wide || f.type === 'long') && 'sm:col-span-2')}>
              {(id) =>
                f.type === 'long' ? (
                  <Textarea id={id} value={v[f.key] ?? ''} onChange={(e) => set({ ...v, [f.key]: e.target.value })} />
                ) : f.type === 'nombre' ? (
                  <NumberInput id={id} value={v[f.key]} onValue={(x) => set({ ...v, [f.key]: x })} />
                ) : f.type === 'choix' ? (
                  <Select
                    id={id}
                    empty={f.optional ? 'Aucun' : undefined}
                    value={v[f.key] ?? ''}
                    onChange={(e) => set({ ...v, [f.key]: e.target.value })}
                    options={f.options!}
                  />
                ) : f.type === 'personne' ? (
                  <PersonSelect id={id} value={v[f.key]} onChange={(x) => set({ ...v, [f.key]: x })} empty="Non désigné" />
                ) : f.type === 'couleur' ? (
                  <span id={id} role="radiogroup" className="flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={v[f.key] === n}
                        aria-label={`Couleur ${n}`}
                        onClick={() => set({ ...v, [f.key]: n })}
                        className={cx('size-8 rounded-sm', v[f.key] === n && 'ring-2 ring-encre ring-offset-2')}
                        style={{ background: `var(--color-act-${n})` }}
                      />
                    ))}
                  </span>
                ) : (
                  <Input
                    id={id}
                    value={v[f.key] ?? ''}
                    disabled={f.key === 'key' && !!row.id}
                    onChange={(e) =>
                      set({
                        ...v,
                        [f.key]: e.target.value,
                        ...(f.key === fields.find((x) => ['name', 'label'].includes(x.key))?.key && !row.id && fields.some((x) => x.key === 'key')
                          ? { key: snake(e.target.value) }
                          : {}),
                      })
                    }
                  />
                )
              }
            </Field>
          ),
        )}
      </div>
    </Modal>
  );
}
const Off = ({ on }: { on: boolean }) => (on ? null : <Tag>Désactivé</Tag>);
export function Organisation() {
  const d = useApi<any[]>('/admin/referentiels/divisions'),
    a = useApi<any[]>('/admin/referentiels/activites'),
    [edit, setEdit] = useState<{ name: string; row: any } | null>(null);
  return (
    <div className="space-y-5">
      <Section
        title="Divisions"
        intro="Le directeur de la division de l’affaire intervient dans les circuits de validation."
        actions={
          <Button icon={Plus} onClick={() => setEdit({ name: 'divisions', row: {} })}>
            Ajouter
          </Button>
        }
      >
        <Loader query={d}>
          {(rows: any[]) => (
            <Scroll>
              <table className="grille">
                <thead>
                  <tr>
                    <th>Division</th>
                    <th>Code</th>
                    <th>Directeur</th>
                    <th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.id}>
                      <td className="font-medium">
                        {x.name} <Off on={x.active} />
                      </td>
                      <td>{x.code}</td>
                      <td>{x.director ? `${x.director.firstName} ${x.director.lastName}` : <span className="text-critique">Non désigné</span>}</td>
                      <td>
                        <IconButton small icon={Pencil} label={`Modifier ${x.name}`} onClick={() => setEdit({ name: 'divisions', row: x })} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          )}
        </Loader>
      </Section>
      <Section
        title="Activités"
        intro="Chaque activité a un responsable : il reçoit les tâches générées, les répartit, valide les contributions et chiffre ses lignes."
        actions={
          <Button icon={Plus} onClick={() => setEdit({ name: 'activites', row: {} })}>
            Ajouter
          </Button>
        }
      >
        <Loader query={a}>
          {(rows: any[]) => (
            <Scroll>
              <table className="grille">
                <thead>
                  <tr>
                    <th>Activité</th>
                    <th>Division</th>
                    <th>Responsable</th>
                    <th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Swatch color={x.color} />
                          {x.name}
                        </span>{' '}
                        <Off on={x.active} />
                        {x.description && <span className="block text-xs text-gris">{x.description}</span>}
                      </td>
                      <td>{x.divisionName}</td>
                      <td>{x.lead ? `${x.lead.firstName} ${x.lead.lastName}` : <span className="text-critique">Non désigné</span>}</td>
                      <td>
                        <IconButton small icon={Pencil} label={`Modifier ${x.name}`} onClick={() => setEdit({ name: 'activites', row: x })} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          )}
        </Loader>
      </Section>
      {edit && (
        <RefModal
          {...edit}
          title={edit.name === 'divisions' ? 'une division' : 'une activité'}
          onClose={() => setEdit(null)}
          fields={
            edit.name === 'divisions'
              ? [
                  { key: 'name', label: 'Nom', wide: true },
                  { key: 'code', label: 'Code court' },
                  {
                    key: 'directorId',
                    label: 'Directeur',
                    type: 'personne',
                    optional: true,
                    hint: 'Les validations en attente passent à la personne choisie.',
                  },
                  { key: 'active', label: 'Active', type: 'case' },
                ]
              : [
                  { key: 'name', label: 'Nom', wide: true },
                  { key: 'key', label: 'Clé technique', hint: 'Fixée à la création.' },
                  { key: 'divisionId', label: 'Division', type: 'choix', optional: true, options: (d.data ?? []).map((x) => [x.id, x.name]) },
                  {
                    key: 'leadId',
                    label: 'Responsable',
                    type: 'personne',
                    optional: true,
                    wide: true,
                    hint: 'Les validations en attente passent à la personne choisie. Les tâches déjà confiées restent à leur responsable.',
                  },
                  { key: 'description', label: 'Description', type: 'long', optional: true },
                  { key: 'color', label: 'Couleur dans les vues', type: 'couleur', wide: true },
                  { key: 'active', label: 'Active', type: 'case' },
                ]
          }
        />
      )}
    </div>
  );
}
const DRIVERS: Record<string, string> = {
  applications: 'Applications',
  applications_critiques: 'Applications critiques',
  applications_standard: 'Applications non critiques',
  serveurs: 'Serveurs',
  environnements: 'Environnements',
  bases_oracle: 'Bases Oracle',
  bases_sqlserver: 'Bases SQL Server',
  incidents_mois: 'Incidents par mois',
  demandes_mois: 'Demandes par mois',
  sites: 'Sites',
  astreinte: 'Astreinte',
  plage_service: 'Heures au-delà de la plage standard',
  forfait: 'Forfait fixe',
  presence_site: 'Présence sur site',
};
export function Estimating() {
  const [tab, setTab] = useState<'abaques' | 'services' | 'profils'>('abaques'),
    q = useApi<any[]>(`/admin/referentiels/${tab}`),
    prof = useApi<any[]>('/admin/referentiels/profils'),
    { refs } = useSession(),
    [edit, setEdit] = useState<any>(null),
    [w, set] = useState(''),
    name = new Map((prof.data ?? []).map((p) => [p.key, p.name])),
    po = (prof.data ?? []).map((p) => [p.key, p.name] as [string, string]),
    sen = Object.entries(SENIORITIES) as [string, string][],
    range = (x: any) => `${num(x.low)} à ${num(x.high)} j`;
  const fields: Record<string, F[]> = {
    abaques: [
      { key: 'label', label: 'Libellé', wide: true },
      { key: 'key', label: 'Clé technique' },
      { key: 'family', label: 'Famille', type: 'choix', options: Object.entries(WORK_FAMILIES) },
      { key: 'unit', label: 'Unité', hint: 'Par exemple : par interface' },
      { key: 'low', label: 'Charge basse, en jours', type: 'nombre' },
      { key: 'likely', label: 'Charge probable', type: 'nombre' },
      { key: 'high', label: 'Charge haute', type: 'nombre' },
      { key: 'profileKey', label: 'Profil', type: 'choix', options: po },
      { key: 'seniority', label: 'Séniorité', type: 'choix', options: sen },
      { key: 'source', label: 'Origine de la valeur', wide: true, hint: 'Projets mesurés, période, auteur.' },
      { key: 'note', label: 'Note', type: 'long', optional: true },
      { key: 'active', label: 'Utilisé dans les chiffrages', type: 'case' },
    ],
    services: [
      { key: 'code', label: 'Code' },
      { key: 'name', label: 'Service' },
      { key: 'category', label: 'Rubrique' },
      { key: 'nature', label: 'Nature', type: 'choix', options: Object.entries(LINE_NATURES) },
      { key: 'description', label: 'Contenu', type: 'long' },
      { key: 'driver', label: 'Volume déterminant', type: 'choix', options: Object.entries(DRIVERS) },
      { key: 'low', label: 'Charge basse par unité', type: 'nombre' },
      { key: 'likely', label: 'Charge probable', type: 'nombre' },
      { key: 'high', label: 'Charge haute', type: 'nombre' },
      { key: 'profileKey', label: 'Profil', type: 'choix', options: po },
      { key: 'seniority', label: 'Séniorité', type: 'choix', options: sen },
      { key: 'slaNote', label: 'Engagement associé', optional: true, wide: true },
      { key: 'source', label: 'Origine de la charge', wide: true },
      { key: 'active', label: 'Proposé dans les chiffrages', type: 'case' },
    ],
    profils: [
      { key: 'name', label: 'Nom', wide: true },
      { key: 'key', label: 'Clé technique' },
      { key: 'activityId', label: 'Activité', type: 'choix', optional: true, options: refs.activities.map((a) => [a.id, a.name]) },
      { key: 'description', label: 'Description', type: 'long', optional: true },
      { key: 'active', label: 'Actif', type: 'case' },
    ],
  };
  return (
    <Section
      title={tab === 'abaques' ? 'Abaques de charge' : tab === 'services' ? 'Catalogue de services récurrents' : 'Profils'}
      count={q.data?.length}
      intro={
        tab === 'abaques'
          ? 'Charges unitaires des travaux au forfait. Chaque valeur cite son origine.'
          : tab === 'services'
            ? 'Services de MCO, avec le volume qui détermine leur charge mensuelle.'
            : 'Profils utilisés par les grilles tarifaires et les chiffrages.'
      }
      actions={
        <>
          <Segmented
            label="Référentiel"
            value={tab}
            onChange={(v) => setTab(v)}
            options={[
              ['abaques', 'Abaques'],
              ['services', 'Services'],
              ['profils', 'Profils'],
            ]}
          />
          <Button kind="primaire" icon={Plus} onClick={() => setEdit({})}>
            Ajouter
          </Button>
        </>
      }
    >
      <SearchBox value={w} onChange={set} placeholder="Libellé ou code" className="mb-3 w-60" />
      <Loader query={q}>
        {(all: any[]) => {
          const rows = all.filter((x) =>
            JSON.stringify([x.label, x.name, x.code, x.category, x.source]).toLowerCase().includes(w.trim().toLowerCase()),
          );
          return (
            <Scroll>
              <table className="grille min-w-[50rem]">
                <thead>
                  <tr>
                    {tab === 'profils' ? (
                      <>
                        <th>Profil</th>
                        <th>Activité</th>
                      </>
                    ) : (
                      <>
                        <th>{tab === 'abaques' ? 'Travaux' : 'Service'}</th>
                        <th>{tab === 'abaques' ? 'Famille' : 'Nature'}</th>
                        <th>Profil</th>
                        <th className="num">Probable</th>
                        <th className="num">Fourchette</th>
                        <th>Origine</th>
                      </>
                    )}
                    <th className="w-12" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.id}>
                      {tab === 'profils' ? (
                        <>
                          <td className="font-medium">
                            {x.name} <Off on={x.active} />
                          </td>
                          <td>{x.activityName}</td>
                        </>
                      ) : (
                        <>
                          <td className="max-w-80">
                            <span className="font-medium">{x.label ?? x.name}</span> <Off on={x.active} />
                            <span className="block text-xs text-gris">
                              {tab === 'abaques' ? x.unit : `${x.code}, ${x.category}, selon : ${(DRIVERS[x.driver] ?? x.driver).toLowerCase()}`}
                            </span>
                          </td>
                          <td>{tab === 'abaques' ? WORK_FAMILIES[x.family as WorkFamily] : LINE_NATURES[x.nature as LineNature]}</td>
                          <td>
                            {name.get(x.profileKey) ?? x.profileKey}
                            <span className="block text-xs text-gris">{SENIORITIES[x.seniority as Seniority]}</span>
                          </td>
                          <td className="num font-medium">{num(x.likely)} j</td>
                          <td className="num text-gris">{range(x)}</td>
                          <td className="max-w-56 text-xs text-gris">{x.source}</td>
                        </>
                      )}
                      <td>
                        <IconButton small icon={Pencil} label={`Modifier ${x.label ?? x.name}`} onClick={() => setEdit(x)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          );
        }}
      </Loader>
      {edit && (
        <RefModal
          name={tab}
          title={tab === 'abaques' ? 'un abaque' : tab === 'services' ? 'un service' : 'un profil'}
          row={edit}
          fields={fields[tab]!}
          onClose={() => setEdit(null)}
        />
      )}
    </Section>
  );
}
export function RateCards() {
  const q = useApi<any[]>('/admin/grilles'),
    [edit, setEdit] = useState<any>(null);
  return (
    <Section
      title="Grilles tarifaires"
      intro="La grille du client prime, puis celle de la division, puis la grille générale. Les chiffrages déjà établis gardent leurs tarifs."
      actions={
        <Button kind="primaire" icon={Plus} onClick={() => setEdit({ rates: [] })}>
          Créer une grille
        </Button>
      }
    >
      <Loader query={q}>
        {(rows: any[]) =>
          rows.length ? (
            <Scroll>
              <table className="grille min-w-[46rem]">
                <thead>
                  <tr>
                    <th>Grille</th>
                    <th>S’applique à</th>
                    <th>Validité</th>
                    <th className="num">Tarifs</th>
                    <th className="num">Chiffrages</th>
                    <th>Origine</th>
                    <th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((g) => {
                    const end = g.validTo && g.validTo < today();
                    return (
                      <tr key={g.id}>
                        <td className="font-medium">
                          {g.name} <Off on={g.active} />
                        </td>
                        <td>{g.clientName ?? g.divisionName ?? 'Toutes les affaires'}</td>
                        <td className="chiffres">
                          Du {formatDay(g.validFrom)}
                          {g.validTo ? <span className={cx(end && 'text-critique')}> au {formatDay(g.validTo)}</span> : ''}
                        </td>
                        <td className="num">{g.rates.length}</td>
                        <td className="num">{g.uses || ''}</td>
                        <td className="max-w-56 text-xs text-gris">{g.source}</td>
                        <td>
                          <span className="flex">
                            <IconButton small icon={Pencil} label={`Modifier ${g.name}`} onClick={() => setEdit(g)} />
                            <IconButton
                              small
                              icon={Copy}
                              label={`Dupliquer ${g.name}`}
                              onClick={() => setEdit({ ...g, id: undefined, name: `${g.name}, copie`, validFrom: today(), validTo: null })}
                            />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Scroll>
          ) : (
            <Empty
              title="Aucune grille tarifaire"
              action={
                <Button kind="primaire" icon={Plus} onClick={() => setEdit({ rates: [] })}>
                  Créer une grille
                </Button>
              }
            >
              Sans grille, aucun chiffrage ne peut être soumis : l’application n’invente ni TJM ni coût.
            </Empty>
          )
        }
      </Loader>
      {edit && <RateModal g={edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}
function RateModal({ g, onClose }: { g: any; onClose(): void }) {
  const { refs } = useSession(),
    prof = useApi<any[]>('/admin/referentiels/profils'),
    clients = useApi<any[]>('/clients'),
    [v, set] = useState({
      name: g.name ?? '',
      source: g.source ?? '',
      scope: g.clientId ? `c:${g.clientId}` : g.divisionId ? `d:${g.divisionId}` : '',
      validFrom: g.validFrom ?? today(),
      validTo: g.validTo ?? '',
      active: g.active ?? true,
    }),
    [rates, setRates] = useState<Record<string, { r: number | null; c: number | null }>>(() =>
      Object.fromEntries(g.rates.map((x: any) => [`${x.profileId}|${x.seniority}`, { r: x.dailyRate, c: x.dailyCost }])),
    ),
    levels = Object.keys(SENIORITIES) as Seniority[],
    cell = (k: string) => rates[k] ?? { r: null, c: null },
    up = (k: string, b: any) => setRates({ ...rates, [k]: { ...cell(k), ...b } }),
    n = Object.values(rates).filter((x) => x.r).length;
  const act = useAct(
    () =>
      api.put(`/admin/grilles/${g.id ?? 'nouvelle'}`, {
        name: v.name,
        source: v.source,
        clientId: v.scope.startsWith('c:') ? v.scope.slice(2) : null,
        divisionId: v.scope.startsWith('d:') ? v.scope.slice(2) : null,
        validFrom: v.validFrom,
        validTo: v.validTo || null,
        active: v.active,
        rates: Object.entries(rates)
          .filter(([, x]) => x.r)
          .map(([k, x]) => ({ profileId: k.split('|')[0], seniority: k.split('|')[1], dailyRate: x.r, dailyCost: x.c })),
      }),
    { done: 'Grille enregistrée', onDone: onClose },
  );
  return (
    <Drawer
      wide
      open
      onClose={onClose}
      label="Grille tarifaire"
      title={<h2>{g.id ? `Modifier « ${g.name} »` : 'Créer une grille tarifaire'}</h2>}
      footer={
        <>
          <span className="flex-1 self-center text-sm text-gris">{plural(n, 'tarif')}</span>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 3 || v.source.trim().length < 5} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nom">{(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field label="S’applique à">
          {(id) => (
            <Select
              id={id}
              value={v.scope}
              onChange={(e) => set({ ...v, scope: e.target.value })}
              options={[
                ['', 'Toutes les affaires'],
                ...refs.divisions.map((d) => [`d:${d.id}`, `Division ${d.name}`] as [string, string]),
                ...(clients.data ?? []).map((c) => [`c:${c.id}`, `Client ${c.name}`] as [string, string]),
              ]}
            />
          )}
        </Field>
        <Field label="Valable du">
          {(id) => <Input id={id} type="date" value={v.validFrom} onChange={(e) => set({ ...v, validFrom: e.target.value })} />}
        </Field>
        <Field label="Au" optional>
          {(id) => <Input id={id} type="date" value={v.validTo} onChange={(e) => set({ ...v, validTo: e.target.value })} />}
        </Field>
        <Field label="Origine des tarifs" className="sm:col-span-2" hint="Décision, contrat cadre ou document de référence.">
          {(id) => <Input id={id} value={v.source} onChange={(e) => set({ ...v, source: e.target.value })} />}
        </Field>
        <Checkbox label="Grille active" checked={v.active} onChange={(e) => set({ ...v, active: e.target.checked })} />
      </div>
      <p className="mt-5 mb-2 text-sm text-gris">
        TJM de vente, puis coût journalier. Sans coût, la marge de la ligne reste inconnue et le chiffrage le signale.
      </p>
      <Loader query={prof}>
        {(rows: any[]) => (
          <Scroll>
            <table className="grille min-w-[42rem]">
              <thead>
                <tr>
                  <th>Profil</th>
                  {levels.map((l) => (
                    <th key={l}>{SENIORITIES[l]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((p) => p.active)
                  .map((p) => (
                    <tr key={p.id}>
                      <td className="font-medium">{p.name}</td>
                      {levels.map((l) => {
                        const k = `${p.id}|${l}`,
                          x = cell(k),
                          m = x.r && x.c ? (x.r - x.c) / x.r : null;
                        return (
                          <td key={l} className="px-1.5!">
                            <NumberInput
                              aria-label={`TJM ${p.name} ${SENIORITIES[l]}`}
                              placeholder="TJM"
                              className="h-7 py-0"
                              value={x.r}
                              onValue={(n) => up(k, { r: n })}
                            />
                            <NumberInput
                              aria-label={`Coût ${p.name} ${SENIORITIES[l]}`}
                              placeholder="Coût"
                              className="mt-1 h-7 py-0 text-gris"
                              value={x.c}
                              onValue={(n) => up(k, { c: n })}
                            />
                            {m !== null && (
                              <span className={cx('chiffres block text-right text-[11px]', m < 0 ? 'text-critique' : 'text-gris')}>
                                marge {pct(m)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
          </Scroll>
        )}
      </Loader>
    </Drawer>
  );
}
export function Templates() {
  const q = useApi<any[]>('/modeles'),
    [add, setAdd] = useState(false),
    [edit, setEdit] = useState<any>(null),
    get = useDownload(),
    patch = useAct((x: { id: string; b: any }) => api.patch(`/modeles/${x.id}`, x.b), { done: 'Modèle mis à jour' });
  return (
    <Section
      title="Modèles PowerPoint"
      intro="Thème, dispositions, polices et logos sont lus dans le fichier. Les propositions sont composées sur ses propres dispositions."
      actions={
        <Button kind="primaire" icon={FileUp} onClick={() => setAdd(true)}>
          Importer un modèle
        </Button>
      }
    >
      <Loader query={q}>
        {(rows: any[]) => (
          <ul className="grid gap-8 lg:grid-cols-2">
            {rows.map((t) => (
              <li key={t.id} className={cx(!t.active && 'opacity-60')}>
                <TemplatePreview t={t} />
                <div className="mt-2.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-bold">
                      {t.name}
                      {t.isDefault && <Tag tone="succes">Par défaut</Tag>}
                      {!t.active && <Tag>Désactivé</Tag>}
                    </p>
                    <p className="text-xs text-gris">
                      {t.fonts.major === t.fonts.minor ? t.fonts.major : `${t.fonts.major} et ${t.fonts.minor}`},{' '}
                      {plural(t.layouts.length, 'disposition')}
                      {t.serviceType ? `, ${SERVICE_TYPES[t.serviceType as 'mco'].toLowerCase()}` : ''}
                      {t.clientName ? `, ${t.clientName}` : ''}
                    </p>
                    <p className="mt-1 flex gap-1" aria-label="Couleurs du thème">
                      {['dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((k) => (
                        <span
                          key={k}
                          title={`#${t.colors[k]}`}
                          className="size-4 rounded-[2px] ring-1 ring-filet"
                          style={{ background: `#${t.colors[k]}` }}
                        />
                      ))}
                    </p>
                  </div>
                  <Menu
                    small
                    label="Actions"
                    items={[
                      { label: 'Régler les dispositions', icon: Pencil, run: () => setEdit(t) },
                      !t.isDefault && {
                        label: 'Utiliser par défaut',
                        icon: Star,
                        run: () => patch.mutate({ id: t.id, b: { isDefault: true, active: true } }),
                      },
                      { label: 'Télécharger', icon: Download, run: () => get(`/modeles/${t.id}/fichier`) },
                      !t.isDefault && {
                        label: t.active ? 'Désactiver' : 'Réactiver',
                        run: () => patch.mutate({ id: t.id, b: { active: !t.active } }),
                      },
                    ]}
                  />
                </div>
                {t.warnings.length > 0 && (
                  <div className="mt-2">
                    <Notice tone="attention">
                      <ul className="list-disc pl-4">
                        {t.warnings.map((x: string) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </Notice>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Loader>
      {add && <AddTemplate onClose={() => setAdd(false)} />}
      {edit && <TemplateModal t={edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}
const SAMPLE: Record<string, { title: string; subtitle?: string }> = {
  couverture: { title: 'Titre de la proposition', subtitle: 'Client et consultation' },
  intercalaire: { title: 'Titre de rubrique' },
  contenu: { title: 'Titre de diapositive' },
  cloture: { title: 'Merci de votre attention' },
};
function TemplatePreview({ t }: { t: any }) {
  const q = useApi<any>(`/modeles/${t.id}/apercu`, { staleTime: 600_000 });
  return q.data ? (
    <div className="grid grid-cols-2 gap-1.5">
      {(['couverture', 'contenu', 'intercalaire', 'cloture'] as const).map((r) => (
        <div key={r} className="overflow-hidden rounded-[3px] ring-1 ring-filet">
          <SlideView
            scene={{ role: r, title: SAMPLE[r]!.title, subtitle: SAMPLE[r]!.subtitle, elements: [], dense: false, section: null }}
            template={q.data}
            number={1}
            footer="Pied de page"
            logo={null}
          />
        </div>
      ))}
    </div>
  ) : (
    <div className="aspect-video animate-[pulser_1.4s_ease-in-out_infinite] rounded-[3px] bg-voile" />
  );
}
function AddTemplate({ onClose }: { onClose(): void }) {
  const clients = useApi<any[]>('/clients'),
    [file, setFile] = useState<File | null>(null),
    [v, set] = useState({ nom: '', type: '', client: '' }),
    act = useAct(
      () => {
        const b = new FormData();
        b.append('fichier', file!);
        for (const [k, x] of Object.entries(v)) if (x) b.append(k, x);
        return api.upload<any>('/modeles', b);
      },
      { done: 'Modèle importé', onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title="Importer un modèle PowerPoint"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!file} onClick={() => act.mutate()}>
            Importer
          </Button>
        </>
      }
    >
      <FileDrop
        accept=".pptx"
        onFiles={(f) => {
          setFile(f[0]!);
          if (!v.nom) set({ ...v, nom: f[0]!.name.replace(/\.pptx$/i, '') });
        }}
      >
        {file ? <span className="font-medium text-encre">{file.name}</span> : 'Fichier .pptx. Un .potx s’enregistre en .pptx depuis PowerPoint.'}
      </FileDrop>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Nom" className="sm:col-span-2">
          {(id) => <Input id={id} value={v.nom} onChange={(e) => set({ ...v, nom: e.target.value })} />}
        </Field>
        <Field label="Réservé à un type d’offre" optional>
          {(id) => <Select id={id} empty="Tous" value={v.type} onChange={(e) => set({ ...v, type: e.target.value })} options={SERVICE_TYPES} />}
        </Field>
        <Field label="Réservé à un client" optional>
          {(id) => (
            <Select
              id={id}
              empty="Tous"
              value={v.client}
              onChange={(e) => set({ ...v, client: e.target.value })}
              options={(clients.data ?? []).map((c) => [c.id, c.name])}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}
function TemplateModal({ t, onClose }: { t: any; onClose(): void }) {
  const clients = useApi<any[]>('/clients'),
    [v, set] = useState({
      name: t.name,
      description: t.description ?? '',
      serviceType: t.serviceType ?? '',
      clientId: t.clientId ?? '',
      roles: { ...t.roles },
    }),
    act = useAct(
      () =>
        api.patch(`/modeles/${t.id}`, {
          name: v.name,
          description: v.description || null,
          serviceType: v.serviceType || null,
          clientId: v.clientId || null,
          roles: v.roles,
        }),
      { done: 'Modèle mis à jour', onDone: onClose },
    );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={`Régler « ${t.name} »`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nom">{(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field label="Description" optional>
          {(id) => <Input id={id} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} />}
        </Field>
        <Field label="Type d’offre" optional>
          {(id) => (
            <Select id={id} empty="Tous" value={v.serviceType} onChange={(e) => set({ ...v, serviceType: e.target.value })} options={SERVICE_TYPES} />
          )}
        </Field>
        <Field label="Client" optional>
          {(id) => (
            <Select
              id={id}
              empty="Tous"
              value={v.clientId}
              onChange={(e) => set({ ...v, clientId: e.target.value })}
              options={(clients.data ?? []).map((c) => [c.id, c.name])}
            />
          )}
        </Field>
      </div>
      <h3 className="mt-5 mb-1.5">Disposition utilisée pour chaque usage</h3>
      <p className="mb-3 text-sm text-gris">
        Le choix automatique se fonde sur le nom et les zones de chaque disposition. Corrigez-le si votre modèle nomme les siennes autrement.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ['couverture', 'Couverture'],
            ['intercalaire', 'Intercalaire'],
            ['contenu', 'Contenu'],
            ['cloture', 'Clôture'],
          ] as const
        ).map(([k, l]) => (
          <Field key={k} label={l}>
            {(id) => (
              <Select
                id={id}
                value={v.roles[k]}
                onChange={(e) => set({ ...v, roles: { ...v.roles, [k]: e.target.value } })}
                options={t.layouts.map((x: any) => [x.path, `${x.name}${x.title ? '' : ' (sans titre)'}`])}
              />
            )}
          </Field>
        ))}
      </div>
    </Modal>
  );
}
