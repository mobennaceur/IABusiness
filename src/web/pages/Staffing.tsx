import { CalendarCheck2, Download, FileUp, Pencil, Plug, Plus, SlidersHorizontal, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { AVAILABILITIES, MATCH_CRITERIA, SENIORITIES, type Seniority } from '@shared/domain.ts';
import { euros, num, plural } from '@shared/format.ts';
import { AvailabilityTag, ConfirmAvailability } from '../affair/Missions.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDebounced, useDownload, useSession } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Checkbox,
  Drawer,
  Empty,
  Fact,
  Field,
  FileDrop,
  IconButton,
  Input,
  Loader,
  Modal,
  Notice,
  NumberInput,
  PageHeader,
  Scroll,
  SearchBox,
  Section,
  Segmented,
  Filter,
  Select,
  Tag,
  Textarea,
} from '../ui/index.tsx';

export function Staffing() {
  const { can } = useSession(),
    [p, setP] = useSearchParams(),
    view = p.get('vue') || 'missions',
    manage = can('staffing.disponibilite'),
    [modal, setModal] = useState<null | 'poids' | 'import' | 'ajout'>(null);
  return (
    <>
      <PageHeader
        title="Vivier et missions"
        intro={
          view === 'vivier'
            ? 'Consultants du vivier. Une disponibilité supposée reste signalée tant que personne ne l’a vérifiée.'
            : 'Missions à pourvoir sur les affaires en régie en cours.'
        }
        actions={
          view === 'vivier' && manage ? (
            <>
              <Button icon={FileUp} onClick={() => setModal('import')}>
                Importer
              </Button>
              <Button icon={UserPlus} kind="primaire" onClick={() => setModal('ajout')}>
                Ajouter un consultant
              </Button>
            </>
          ) : (
            view === 'missions' &&
            can('admin.referentiels') && (
              <Button icon={SlidersHorizontal} onClick={() => setModal('poids')}>
                Pondération du matching
              </Button>
            )
          )
        }
      >
        <Segmented
          label="Vue"
          value={view}
          onChange={(v) => setP({ vue: v }, { replace: true })}
          options={[
            ['missions', 'Missions'],
            ['vivier', 'Vivier'],
          ]}
        />
      </PageHeader>
      <Body>{view === 'vivier' ? <Pool manage={manage} /> : <OpenMissions />}</Body>
      {modal === 'poids' && <Weights onClose={() => setModal(null)} />}
      {modal === 'import' && <ImportPool onClose={() => setModal(null)} />}
      {modal === 'ajout' && <ConsultantModal k={null} onClose={() => setModal(null)} />}
    </>
  );
}
function OpenMissions() {
  const q = useApi<any[]>('/missions'),
    go = useNavigate();
  return (
    <Loader query={q}>
      {(rows: any[]) =>
        rows.length ? (
          <Scroll>
            <table className="grille min-w-[48rem]">
              <thead>
                <tr>
                  <th>Mission</th>
                  <th>Affaire</th>
                  <th>Démarrage</th>
                  <th>Lieu</th>
                  <th className="num">Plafond de TJM</th>
                  <th className="num">Profils évalués</th>
                  <th>Couverture</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => {
                  const url = `/affaires/${m.affair.id}/staffing?mission=${m.id}`;
                  return (
                    <tr key={m.id} className="ouvrable cursor-pointer" onClick={() => go(url)}>
                      <td>
                        <Link to={url} className="font-medium hover:text-accent hover:underline">
                          {m.title}
                        </Link>
                        <span className="block text-xs text-gris">{plural(m.headcount, 'poste')}</span>
                      </td>
                      <td>
                        {m.affair.client}
                        <span className="block text-xs text-gris">{m.affair.name}</span>
                      </td>
                      <td className="chiffres">{m.startOn ? formatDay(m.startOn) : ''}</td>
                      <td>{m.city}</td>
                      <td className="num">{m.rateCeiling ? euros(m.rateCeiling) : ''}</td>
                      <td className="num">{m.evaluated || ''}</td>
                      <td>
                        <Tag tone={m.kept >= m.headcount ? 'succes' : 'attention'}>
                          {m.kept >= m.headcount ? 'Couverte' : `${m.kept} retenu${m.kept > 1 ? 's' : ''} sur ${m.headcount}`}
                        </Tag>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Scroll>
        ) : (
          <Empty title="Aucune mission ouverte">Les missions sont extraites du dossier de chaque affaire en régie, puis suivies ici.</Empty>
        )
      }
    </Loader>
  );
}
function Pool({ manage }: { manage: boolean }) {
  const [text, set] = useState(''),
    w = useDebounced(text.trim(), 250),
    q = useApi<any[]>(`/consultants${w ? `?q=${encodeURIComponent(w)}` : ''}`),
    [open, setOpen] = useState<any>(null),
    [edit, setEdit] = useState<any>(null),
    [confirm, setConfirm] = useState<any>(null),
    [only, setOnly] = useState('');
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox value={text} onChange={set} placeholder="Compétence, nom, ville, certification" className="w-80" />
        <Filter
          aria-label="Disponibilité"
          empty="Toutes les disponibilités"
          value={only}
          onChange={(e) => setOnly(e.target.value)}
          options={Object.entries(AVAILABILITIES).map(([k, a]) => [k, a.label])}
        />
      </div>
      <Loader query={q}>
        {(all: any[]) => {
          const rows = all.filter((k) => !only || k.availability === only);
          return rows.length ? (
            <Scroll>
              <table className="grille min-w-[56rem]">
                <thead>
                  <tr>
                    <th>Consultant</th>
                    <th>Compétences</th>
                    <th>Lieu</th>
                    <th>Disponibilité</th>
                    <th className="num">TJM</th>
                    <th>Origine</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((k) => (
                    <tr
                      key={k.id}
                      className="ouvrable cursor-pointer"
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest('button')) setOpen(k);
                      }}
                    >
                      <td>
                        <button type="button" className="text-left font-medium hover:text-accent hover:underline" onClick={() => setOpen(k)}>
                          {k.firstName} {k.lastName}
                        </button>
                        <span className="block text-xs text-gris">
                          {k.title}, {plural(k.years, 'an')}
                          {k.engaged ? `. Retenu sur ${plural(k.engaged, 'mission')}` : ''}
                        </span>
                      </td>
                      <td className="max-w-80">
                        <span className="flex flex-wrap gap-1">
                          {k.skills.slice(0, 5).map((s: any) => (
                            <Tag key={s.name}>{s.name}</Tag>
                          ))}
                          {k.skills.length > 5 && <span className="text-xs text-gris">et {plural(k.skills.length - 5, 'autre')}</span>}
                        </span>
                      </td>
                      <td>
                        {k.city}
                        <span className="block text-xs text-gris">
                          {k.mobility.length ? `mobile : ${k.mobility.join(', ')}` : k.remote ? 'télétravail' : ''}
                        </span>
                      </td>
                      <td>
                        <AvailabilityTag k={k} />
                        {manage && k.availability !== 'confirmee' && (
                          <button type="button" className="lien mt-1 block text-xs font-medium" onClick={() => setConfirm(k)}>
                            Confirmer
                          </button>
                        )}
                      </td>
                      <td className="num">
                        {k.rateHidden ? (
                          <span className="text-gris-clair">Masqué</span>
                        ) : k.dailyRate ? (
                          euros(k.dailyRate)
                        ) : (
                          <span className="text-critique">Absent</span>
                        )}
                      </td>
                      <td className="text-xs text-gris">
                        {({ local: 'Vivier interne', saisie: 'Saisie', import: 'Import', plateforme: 'Plateforme' } as any)[k.source] ?? k.source}
                        <span className="chiffres block">{formatDay(k.updatedAt, 'court')}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          ) : (
            <Empty title={text ? 'Aucun consultant ne correspond' : 'Le vivier est vide'}>
              {!text && 'Importez un fichier Excel ou CSV, ou connectez la plateforme de dossiers de compétences.'}
            </Empty>
          );
        }}
      </Loader>
      {open && (
        <Profile
          k={open}
          manage={manage}
          onClose={() => setOpen(null)}
          onEdit={() => {
            setEdit(open);
            setOpen(null);
          }}
          onConfirm={() => {
            setConfirm(open);
            setOpen(null);
          }}
        />
      )}
      {edit && <ConsultantModal k={edit} onClose={() => setEdit(null)} />}
      {confirm && <ConfirmAvailability k={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}
function Profile({ k, manage, onClose, onEdit, onConfirm }: { k: any; manage: boolean; onClose(): void; onEdit(): void; onConfirm(): void }) {
  const get = useDownload();
  return (
    <Drawer
      open
      onClose={onClose}
      label={`${k.firstName} ${k.lastName}`}
      title={
        <>
          <h2>
            {k.firstName} {k.lastName}
          </h2>
          <p className="text-sm text-gris">{k.title}</p>
        </>
      }
      footer={
        manage && (
          <>
            <Button icon={Download} onClick={() => void get(`/consultants/${k.id}/donnees`)}>
              Exporter ses données
            </Button>
            <Button icon={Pencil} onClick={onEdit}>
              Modifier
            </Button>
            <Button kind="primaire" icon={CalendarCheck2} onClick={onConfirm}>
              Mettre à jour la disponibilité
            </Button>
          </>
        )
      }
    >
      <div className="space-y-6">
        <dl className="grid grid-cols-2 gap-4">
          <Fact label="Séniorité">
            {SENIORITIES[k.seniority as Seniority]}, {plural(k.years, 'an')}
          </Fact>
          <Fact label="TJM">{k.rateHidden ? 'Masqué' : k.dailyRate ? euros(k.dailyRate) : null}</Fact>
          <Fact label="Localisation">{k.city}</Fact>
          <Fact label="Mobilité">{k.mobility.join(', ') || null}</Fact>
          <Fact label="Disponibilité" className="col-span-2">
            <AvailabilityTag k={k} />
            <span className="mt-1 block text-xs font-normal text-gris">
              {k.availabilityNote ?? AVAILABILITIES[k.availability as 'inconnue'].help}
              {k.confirmer ? `. ${k.confirmer.firstName} ${k.confirmer.lastName}, ${formatDay(k.availabilityAt)}` : ''}
            </span>
          </Fact>
        </dl>
        <Section title="Compétences">
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {k.skills.map((s: any) => (
              <li key={s.name} className="flex justify-between gap-2">
                <span>{s.name}</span>
                <span className="chiffres text-gris">{s.years ? plural(s.years, 'an') : ''}</span>
              </li>
            ))}
          </ul>
        </Section>
        {k.experiences.length > 0 && (
          <Section title="Expériences">
            <ul className="space-y-3 text-sm">
              {k.experiences.map((e: any, i: number) => (
                <li key={i}>
                  <p className="font-medium">
                    {e.role}, {e.sector.toLowerCase()} <span className="chiffres font-normal text-gris">{plural(e.months, 'mois', 'mois')}</span>
                  </p>
                  <p>{e.description}</p>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="Certifications et langues">
          <p className="text-sm">{[...k.certifications, ...k.languages.map((l: any) => `${l.name} (${l.level})`)].join(', ') || 'Aucune'}</p>
        </Section>
      </div>
    </Drawer>
  );
}
function ConsultantModal({ k, onClose }: { k: any | null; onClose(): void }) {
  const [v, set] = useState({
      firstName: k?.firstName ?? '',
      lastName: k?.lastName ?? '',
      title: k?.title ?? '',
      seniority: k?.seniority ?? 'confirme',
      years: (k?.years ?? null) as number | null,
      city: k?.city ?? '',
      mobility: (k?.mobility ?? []).join(', '),
      remote: k?.remote ?? true,
      dailyRate: (k?.dailyRate ?? null) as number | null,
      skills: (k?.skills ?? []).map((s: any) => `${s.name}${s.years ? ` : ${s.years}` : ''}`).join('\n'),
      certifications: (k?.certifications ?? []).join(', '),
      languages: (k?.languages ?? []).map((l: any) => `${l.name} (${l.level})`).join(', '),
      availableFrom: k?.availableFrom ?? '',
      experiences: (k?.experiences ?? []).map((e: any) => ({
        role: e.role,
        sector: e.sector,
        months: e.months as number | null,
        description: e.description,
        skills: (e.skills ?? []).join(', '),
      })) as { role: string; sector: string; months: number | null; description: string; skills: string }[],
    }),
    split = (s: string) =>
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
  const act = useAct(
    () => {
      const b = {
        firstName: v.firstName,
        lastName: v.lastName,
        title: v.title,
        seniority: v.seniority,
        years: Math.round(v.years ?? 0),
        city: v.city || null,
        mobility: split(v.mobility),
        remote: v.remote,
        dailyRate: v.dailyRate,
        skills: v.skills
          .split('\n')
          .map((x: string) => x.trim())
          .filter(Boolean)
          .map((x: string) => {
            const m = x.match(/^(.+?)\s*[:,]\s*(\d+)/);
            return m ? { name: m[1]!, years: +m[2]! } : { name: x };
          }),
        certifications: split(v.certifications),
        languages: split(v.languages).map((x) => {
          const m = x.match(/^(.+?)\s*\((.+)\)$/);
          return { name: m?.[1] ?? x, level: m?.[2] ?? 'Non précisé' };
        }),
        availableFrom: v.availableFrom || null,
        experiences: v.experiences
          .filter((e) => e.role.trim())
          .map((e) => ({
            role: e.role.trim(),
            sector: e.sector.trim(),
            months: e.months ?? 0,
            description: e.description.trim(),
            skills: split(e.skills),
          })),
      };
      return k ? api.patch(`/consultants/${k.id}`, b) : api.post('/consultants', b);
    },
    { done: k ? 'Consultant modifié' : 'Consultant ajouté', onDone: onClose },
  );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={k ? `Modifier ${k.firstName} ${k.lastName}` : 'Ajouter un consultant'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={!v.firstName.trim() || !v.lastName.trim() || v.title.trim().length < 2}
            onClick={() => act.mutate()}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Prénom">{(id) => <Input id={id} value={v.firstName} onChange={(e) => set({ ...v, firstName: e.target.value })} />}</Field>
        <Field label="Nom">{(id) => <Input id={id} value={v.lastName} onChange={(e) => set({ ...v, lastName: e.target.value })} />}</Field>
        <Field label="Intitulé">{(id) => <Input id={id} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} />}</Field>
        <Field label="Séniorité">
          {(id) => <Select id={id} value={v.seniority} onChange={(e) => set({ ...v, seniority: e.target.value })} options={SENIORITIES} />}
        </Field>
        <Field label="Années d’expérience">{(id) => <NumberInput id={id} value={v.years} onValue={(x) => set({ ...v, years: x })} />}</Field>
        <Field label="TJM" optional hint="Laissez vide s’il n’est pas connu.">
          {(id) => <NumberInput id={id} value={v.dailyRate} onValue={(x) => set({ ...v, dailyRate: x })} />}
        </Field>
        <Field label="Ville" optional>
          {(id) => <Input id={id} value={v.city} onChange={(e) => set({ ...v, city: e.target.value })} />}
        </Field>
        <Field label="Mobilité" optional>
          {(id) => <Input id={id} value={v.mobility} onChange={(e) => set({ ...v, mobility: e.target.value })} />}
        </Field>
        <Field label="Disponible à partir du" optional hint="Déclaration, à confirmer ensuite.">
          {(id) => <Input id={id} type="date" value={v.availableFrom} onChange={(e) => set({ ...v, availableFrom: e.target.value })} />}
        </Field>
        <Field label="Compétences" className="sm:col-span-3" hint="Une par ligne, avec les années : « Terraform : 4 ».">
          {(id) => <Textarea id={id} rows={5} value={v.skills} onChange={(e) => set({ ...v, skills: e.target.value })} />}
        </Field>
        <Field label="Certifications" optional className="sm:col-span-2">
          {(id) => <Input id={id} value={v.certifications} onChange={(e) => set({ ...v, certifications: e.target.value })} />}
        </Field>
        <Field label="Langues" optional hint="Anglais (courant)">
          {(id) => <Input id={id} value={v.languages} onChange={(e) => set({ ...v, languages: e.target.value })} />}
        </Field>
        <Checkbox label="Accepte le télétravail" checked={v.remote} onChange={(e) => set({ ...v, remote: e.target.checked })} />
        <fieldset className="sm:col-span-3">
          <legend className="mb-1 text-sm font-medium">
            Expériences <span className="font-normal text-gris">(facultatif)</span>
          </legend>
          <p className="mb-2 text-xs text-gris">Le matching compare leur secteur et leurs compétences à la mission.</p>
          <ul className="space-y-3">
            {v.experiences.map((e, i) => {
              const put = (x: object) => set({ ...v, experiences: v.experiences.map((y, n) => (n === i ? { ...y, ...x } : y)) });
              return (
                <li key={i} className="grid gap-2 rounded-sm bg-fond p-3 sm:grid-cols-[minmax(0,1fr)_12rem_7rem_2.25rem]">
                  <Input
                    aria-label={`Rôle de l’expérience ${i + 1}`}
                    placeholder="Rôle"
                    value={e.role}
                    onChange={(x) => put({ role: x.target.value })}
                  />
                  <Input
                    aria-label={`Secteur de l’expérience ${i + 1}`}
                    placeholder="Secteur"
                    value={e.sector}
                    onChange={(x) => put({ sector: x.target.value })}
                  />
                  <NumberInput
                    aria-label={`Durée de l’expérience ${i + 1}, en mois`}
                    placeholder="Mois"
                    value={e.months}
                    onValue={(x) => put({ months: x })}
                  />
                  <IconButton
                    icon={Trash2}
                    label={`Retirer l’expérience ${e.role || i + 1}`}
                    onClick={() => set({ ...v, experiences: v.experiences.filter((_, n) => n !== i) })}
                  />
                  <Textarea
                    aria-label={`Description de l’expérience ${i + 1}`}
                    placeholder="Travail réalisé"
                    rows={2}
                    className="min-h-12 sm:col-span-4"
                    value={e.description}
                    onChange={(x) => put({ description: x.target.value })}
                  />
                  <Input
                    aria-label={`Compétences de l’expérience ${i + 1}`}
                    placeholder="Compétences, séparées par des virgules"
                    className="sm:col-span-4"
                    value={e.skills}
                    onChange={(x) => put({ skills: x.target.value })}
                  />
                </li>
              );
            })}
          </ul>
          <Button
            small
            className="mt-2"
            icon={Plus}
            onClick={() => set({ ...v, experiences: [...v.experiences, { role: '', sector: '', months: null, description: '', skills: '' }] })}
          >
            Ajouter une expérience
          </Button>
        </fieldset>
      </div>
    </Modal>
  );
}
function ImportPool({ onClose }: { onClose(): void }) {
  const [res, set] = useState<any>(null),
    up = useAct(
      (f: File[]) => {
        const b = new FormData();
        b.append('fichier', f[0]!);
        return api.upload<any>('/consultants/import', b);
      },
      { onDone: set },
    ),
    sync = useAct(() => api.post<any>('/consultants/synchronisation'), { onDone: set });
  return (
    <Modal open onClose={onClose} title="Alimenter le vivier">
      <Section title="Depuis un fichier">
        <p className="mb-2 text-sm text-gris">
          Excel ou CSV, avec une ligne d’en-têtes : Nom, Prénom, Intitulé, Années, Ville, TJM, Compétences, Certifications, Langues, Expériences,
          Disponible le. Une disponibilité importée est toujours marquée comme supposée.
        </p>
        <FileDrop accept=".xlsx,.csv" busy={up.isPending} onFiles={(f) => up.mutate(f)} />
      </Section>
      <Section title="Depuis la plateforme de dossiers de compétences" className="mt-6">
        <p className="mb-2 text-sm text-gris">La connexion se règle dans Connecteurs. Rien n’est simulé tant qu’elle n’est pas établie.</p>
        <Button icon={Plug} busy={sync.isPending} onClick={() => sync.mutate()}>
          Synchroniser maintenant
        </Button>
      </Section>
      {res && (
        <div className="mt-5">
          <Notice
            tone={res.errors?.length ? 'attention' : 'succes'}
            title={`${plural(res.created, 'consultant créé', 'consultants créés')}, ${plural(res.updated, 'mis à jour', 'mis à jour')}`}
          >
            {res.errors?.length > 0 && (
              <ul className="list-disc pl-4">
                {res.errors.slice(0, 8).map((x: string) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </Notice>
        </div>
      )}
    </Modal>
  );
}
function Weights({ onClose }: { onClose(): void }) {
  const q = useApi<any>('/staffing/ponderation'),
    [v, set] = useState<Record<string, number> | null>(null),
    w: Record<string, number> = v ?? q.data ?? {},
    total = Object.values(w).reduce((a, b) => a + b, 0) || 1,
    act = useAct(() => api.put('/staffing/ponderation', w), { done: 'Pondération enregistrée', onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title="Pondération du matching"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!v} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">
        S’applique aux prochaines évaluations. Chaque score garde la pondération avec laquelle il a été calculé.
      </p>
      <Loader query={q}>
        {() => (
          <ul className="space-y-2.5">
            {Object.entries(MATCH_CRITERIA).map(([k, c]) => (
              <li key={k} className="grid grid-cols-[9rem_minmax(0,1fr)_3rem_3.5rem] items-center gap-3 text-sm">
                <label htmlFor={`poids-${k}`}>{c.label}</label>
                <input
                  id={`poids-${k}`}
                  type="range"
                  min={0}
                  max={50}
                  style={{ '--part': (w[k] ?? 0) / 50 } as React.CSSProperties}
                  value={w[k] ?? 0}
                  onChange={(e) => set({ ...w, [k]: +e.target.value })}
                />
                <span className="chiffres text-right font-medium">{w[k]}</span>
                <span className="chiffres text-right text-xs text-gris">{num(Math.round(((w[k] ?? 0) / total) * 100))} %</span>
              </li>
            ))}
          </ul>
        )}
      </Loader>
    </Modal>
  );
}
