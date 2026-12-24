import { ArrowDown, ArrowUp, FlaskConical, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { POLICY_OBJECTS, RESOLVERS, SERVICE_TYPES, type PolicyObject, type Resolver } from '@shared/domain.ts';
import { euros, num, pct } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import {
  Button,
  Checkbox,
  Field,
  IconButton,
  Input,
  Loader,
  Modal,
  Notice,
  NumberInput,
  Section,
  Select,
  Switch,
  Tag,
  useAsk,
} from '../ui/index.tsx';

const RISK = { faible: 'Faible', moyen: 'Moyen', eleve: 'Élevé' } as const;
/** Condition d'un circuit, en clair. */
function useWords() {
  const { refs } = useSession();
  const one = (c: any): string[] =>
    [
      c.minAmount !== undefined && `montant d’au moins ${euros(c.minAmount)}`,
      c.maxAmount !== undefined && `montant d’au plus ${euros(c.maxAmount)}`,
      c.serviceTypes?.length && `offre en ${c.serviceTypes.map((s: string) => SERVICE_TYPES[s as 'mco'].toLowerCase()).join(' ou ')}`,
      c.divisionIds?.length && `division ${c.divisionIds.map((d: string) => refs.divisions.find((x) => x.id === d)?.name ?? '').join(' ou ')}`,
      c.riskLevels?.length && `risque ${c.riskLevels.map((r: string) => RISK[r as 'moyen'].toLowerCase()).join(' ou ')}`,
      c.maxMarginRate !== undefined && `marge sous ${pct(c.maxMarginRate)}`,
      c.minComplexity !== undefined && `complexité d’au moins ${num(c.minComplexity)}`,
    ].filter(Boolean) as string[];
  return (c: any): string => {
    const { anyOf, ...all } = c,
      a = one(all),
      b = anyOf ? one(anyOf) : [];
    return !a.length && !b.length
      ? 'Toutes les autres demandes'
      : [a.join(' et '), b.length ? `${a.length ? 'et ' : ''}${b.length > 1 ? 'l’un de ces cas : ' : ''}${b.join(', ')}` : '']
          .filter(Boolean)
          .join(' ')
          .replace(/^./, (x) => x.toUpperCase());
  };
}
export function Circuits() {
  const q = useApi<any[]>('/admin/circuits'),
    [edit, setEdit] = useState<any>(null),
    [test, setTest] = useState(false),
    words = useWords();
  return (
    <Section
      title="Circuits de validation"
      intro="Pour chaque demande, le premier circuit actif dont les conditions sont réunies s’applique. Gardez toujours un circuit sans condition par type de demande."
      actions={
        <>
          <Button icon={FlaskConical} onClick={() => setTest(true)}>
            Tester
          </Button>
          <Button
            kind="primaire"
            icon={Plus}
            onClick={() =>
              setEdit({ conditions: {}, steps: [{ label: '', resolver: 'directeur_division' }], objectType: 'chiffrage', active: true, position: 0 })
            }
          >
            Créer un circuit
          </Button>
        </>
      }
    >
      <Loader query={q}>
        {(rows: any[]) => (
          <div className="space-y-8">
            {(Object.keys(POLICY_OBJECTS) as PolicyObject[]).map((o) => (
              <div key={o}>
                <h3 className="mb-1">{POLICY_OBJECTS[o]}</h3>
                <ol className="liste">
                  {rows
                    .filter((r) => r.objectType === o)
                    .map((r, i) => (
                      <li key={r.id} className="grid gap-x-6 gap-y-2 border-b border-filet py-3 lg:grid-cols-[1.5rem_17rem_minmax(0,1fr)_auto]">
                        <span className="chiffres text-sm text-gris">{i + 1}</span>
                        <div>
                          <p className="font-medium">
                            {r.name} {!r.active && <Tag>Désactivé</Tag>}
                          </p>
                          <p className="text-xs text-gris">{words(r.conditions)}</p>
                        </div>
                        <ol className="flex flex-wrap items-center gap-y-1.5 text-sm">
                          {r.steps.map((s: any, k: number) => (
                            <li key={k} className="flex items-center">
                              <span title={RESOLVERS[s.resolver as Resolver]} className="rounded-sm bg-voile px-2 py-1 text-xs font-medium">
                                {s.label}
                              </span>
                              {k < r.steps.length - 1 && (
                                <svg width="18" height="10" aria-hidden className="mx-0.5">
                                  <path d="M2 5h11M9 1.5 13.5 5 9 8.5" fill="none" stroke="var(--color-brume)" strokeWidth="1.6" />
                                </svg>
                              )}
                            </li>
                          ))}
                        </ol>
                        <IconButton small icon={Pencil} label={`Modifier ${r.name}`} onClick={() => setEdit(r)} />
                      </li>
                    ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </Loader>
      {edit && <CircuitModal c={edit} onClose={() => setEdit(null)} />}
      {test && <TestModal onClose={() => setTest(false)} />}
    </Section>
  );
}
function Conditions({ v, onChange }: { v: any; onChange(v: any): void }) {
  const { refs } = useSession(),
    put = (k: string, x: any) => {
      const n = { ...v };
      if (x === null || x === undefined || (Array.isArray(x) && !x.length)) delete n[k];
      else n[k] = x;
      onChange(n);
    },
    toggle = (k: string, x: string, on: boolean) => put(k, on ? [...(v[k] ?? []), x] : (v[k] ?? []).filter((y: string) => y !== x));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Montant minimal, en euros" optional>
        {(id) => <NumberInput id={id} value={v.minAmount ?? null} onValue={(x) => put('minAmount', x)} />}
      </Field>
      <Field label="Montant maximal, en euros" optional>
        {(id) => <NumberInput id={id} value={v.maxAmount ?? null} onValue={(x) => put('maxAmount', x)} />}
      </Field>
      <Field label="Marge inférieure à, en %" optional>
        {(id) => (
          <NumberInput
            id={id}
            value={v.maxMarginRate === undefined ? null : Math.round(v.maxMarginRate * 1000) / 10}
            onValue={(x) => put('maxMarginRate', x === null ? null : x / 100)}
          />
        )}
      </Field>
      <Field label="Complexité minimale, de 1 à 5" optional>
        {(id) => <NumberInput id={id} value={v.minComplexity ?? null} onValue={(x) => put('minComplexity', x)} />}
      </Field>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Types d’offre</legend>
        <div className="space-y-1">
          {Object.entries(SERVICE_TYPES).map(([k, l]) => (
            <Checkbox key={k} label={l} checked={(v.serviceTypes ?? []).includes(k)} onChange={(e) => toggle('serviceTypes', k, e.target.checked)} />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Niveaux de risque</legend>
        <div className="space-y-1">
          {Object.entries(RISK).map(([k, l]) => (
            <Checkbox key={k} label={l} checked={(v.riskLevels ?? []).includes(k)} onChange={(e) => toggle('riskLevels', k, e.target.checked)} />
          ))}
        </div>
      </fieldset>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm font-medium">Divisions</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {refs.divisions.map((d) => (
            <Checkbox
              key={d.id}
              label={d.name}
              checked={(v.divisionIds ?? []).includes(d.id)}
              onChange={(e) => toggle('divisionIds', d.id, e.target.checked)}
            />
          ))}
        </div>
      </fieldset>
    </div>
  );
}
function CircuitModal({ c, onClose }: { c: any; onClose(): void }) {
  const ask = useAsk(),
    [v, set] = useState({
      name: c.name ?? '',
      objectType: c.objectType,
      position: (c.position ?? 0) as number | null,
      active: c.active,
      steps: c.steps as { label: string; resolver: string }[],
    }),
    [all, setAll] = useState<any>(() => {
      const { anyOf: _a, ...x } = c.conditions;
      return x;
    }),
    [any, setAny] = useState<any>(c.conditions.anyOf ?? null);
  const act = useAct(
      () =>
        api.put(`/admin/circuits/${c.id ?? 'nouveau'}`, {
          ...v,
          position: v.position ?? 0,
          steps: v.steps.map((s) => ({ ...s, label: s.label.trim() || RESOLVERS[s.resolver as Resolver] })),
          conditions: { ...all, ...(any && Object.keys(any).length ? { anyOf: any } : {}) },
        }),
      { done: 'Circuit enregistré. Il s’applique aux prochaines demandes.', onDone: onClose },
    ),
    drop = useAct(() => api.del(`/admin/circuits/${c.id}`), { done: 'Circuit supprimé', onDone: onClose }),
    move = (i: number, d: number) => {
      const s = [...v.steps];
      [s[i], s[i + d]] = [s[i + d]!, s[i]!];
      set({ ...v, steps: s });
    };
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={c.id ? `Modifier « ${c.name} »` : 'Créer un circuit'}
      footer={
        <>
          {c.id && (
            <Button
              kind="danger"
              icon={Trash2}
              className="mr-auto"
              onClick={async () => {
                if (
                  (await ask({
                    title: `Supprimer « ${c.name} »`,
                    action: 'Supprimer',
                    danger: true,
                    body: 'Les validations déjà lancées gardent leur circuit.',
                  })) !== null
                )
                  drop.mutate();
              }}
            >
              Supprimer
            </Button>
          )}
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 3 || !v.steps.length} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Nom">{(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
          <Field label="S’applique à">
            {(id) => <Select id={id} value={v.objectType} onChange={(e) => set({ ...v, objectType: e.target.value })} options={POLICY_OBJECTS} />}
          </Field>
          <Field label="Rang d’examen" hint="Le plus petit est examiné en premier.">
            {(id) => <NumberInput id={id} value={v.position} onValue={(x) => set({ ...v, position: x })} />}
          </Field>
          <Checkbox label="Circuit actif" checked={v.active} onChange={(e) => set({ ...v, active: e.target.checked })} />
        </div>
        <section>
          <h3 className="mb-2">Étapes</h3>
          <ol className="space-y-2">
            {v.steps.map((s, i) => (
              <li key={i} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2">
                <span className="chiffres text-sm text-gris">{i + 1}</span>
                <span className="grid gap-2 sm:grid-cols-2">
                  <Select
                    aria-label={`Valideur de l’étape ${i + 1}`}
                    value={s.resolver}
                    onChange={(e) => set({ ...v, steps: v.steps.map((x, k) => (k === i ? { ...x, resolver: e.target.value } : x)) })}
                    options={RESOLVERS}
                  />
                  <Input
                    aria-label={`Intitulé de l’étape ${i + 1}`}
                    placeholder={RESOLVERS[s.resolver as Resolver]}
                    value={s.label}
                    onChange={(e) => set({ ...v, steps: v.steps.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })}
                  />
                </span>
                <span className="flex">
                  <IconButton small icon={ArrowUp} label="Monter" disabled={!i} onClick={() => move(i, -1)} />
                  <IconButton small icon={ArrowDown} label="Descendre" disabled={i === v.steps.length - 1} onClick={() => move(i, 1)} />
                  <IconButton
                    small
                    icon={Trash2}
                    label="Retirer"
                    disabled={v.steps.length < 2}
                    onClick={() => set({ ...v, steps: v.steps.filter((_, k) => k !== i) })}
                  />
                </span>
              </li>
            ))}
          </ol>
          {v.steps.length < 8 && (
            <Button
              small
              className="mt-2"
              icon={Plus}
              onClick={() => set({ ...v, steps: [...v.steps, { label: '', resolver: 'direction_commerciale' }] })}
            >
              Ajouter une étape
            </Button>
          )}
        </section>
        <section>
          <h3 className="mb-2">Conditions, toutes réunies</h3>
          <Conditions v={all} onChange={setAll} />
        </section>
        <section>
          <Checkbox label="Ajouter des conditions dont une seule suffit" checked={!!any} onChange={(e) => setAny(e.target.checked ? {} : null)} />
          {any && (
            <div className="mt-3 rounded-md bg-fond p-4">
              <Conditions v={any} onChange={setAny} />
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
function TestModal({ onClose }: { onClose(): void }) {
  const { refs } = useSession(),
    [v, set] = useState({
      objectType: 'chiffrage',
      amount: 450000 as number | null,
      margin: 30 as number | null,
      serviceType: 'forfait',
      divisionId: '',
      riskLevel: 'moyen',
    }),
    act = useAct(() =>
      api.post<any>('/admin/circuits/simulation', {
        objectType: v.objectType,
        amount: v.amount,
        marginRate: v.margin === null ? null : v.margin / 100,
        serviceType: v.serviceType,
        divisionId: v.divisionId || null,
        riskLevel: v.riskLevel,
      }),
    ),
    r = act.data;
  return (
    <Modal
      open
      onClose={onClose}
      title="Quel circuit s’appliquerait ?"
      footer={
        <>
          <Button onClick={onClose}>Fermer</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Tester
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Demande">
          {(id) => <Select id={id} value={v.objectType} onChange={(e) => set({ ...v, objectType: e.target.value })} options={POLICY_OBJECTS} />}
        </Field>
        <Field label="Type d’offre">
          {(id) => <Select id={id} value={v.serviceType} onChange={(e) => set({ ...v, serviceType: e.target.value })} options={SERVICE_TYPES} />}
        </Field>
        <Field label="Montant, en euros">{(id) => <NumberInput id={id} value={v.amount} onValue={(x) => set({ ...v, amount: x })} />}</Field>
        <Field label="Marge, en %">{(id) => <NumberInput id={id} value={v.margin} onValue={(x) => set({ ...v, margin: x })} />}</Field>
        <Field label="Risque">
          {(id) => <Select id={id} value={v.riskLevel} onChange={(e) => set({ ...v, riskLevel: e.target.value })} options={RISK} />}
        </Field>
        <Field label="Division" optional>
          {(id) => (
            <Select
              id={id}
              empty="Aucune"
              value={v.divisionId}
              onChange={(e) => set({ ...v, divisionId: e.target.value })}
              options={refs.divisions.map((d) => [d.id, d.name])}
            />
          )}
        </Field>
      </div>
      {r && (
        <div className="mt-4">
          {r.id ? (
            <Notice tone="succes" title={r.name}>
              <p>{r.reasons.join(' ; ')}</p>
              <ol className="mt-1 list-decimal pl-4">
                {r.steps.map((s: any) => (
                  <li key={s.label}>{s.label}</li>
                ))}
              </ol>
            </Notice>
          ) : (
            <Notice tone="critique" title="Aucun circuit ne s’applique">
              La demande serait refusée.
            </Notice>
          )}
        </div>
      )}
    </Modal>
  );
}
export function Settings() {
  const q = useApi<any>('/admin/reglages');
  return (
    <Loader query={q}>
      {(s) => (
        <div className="space-y-5">
          {s.cabinet && <Firm v={s.cabinet} />}
          {s.seuils && <Thresholds v={s.seuils} />}
          {s.offres && <Offers v={s.offres} />}
          {s.facteurs && <Scale v={s.facteurs} />}
          {s.prevision && <Forecast v={s.prevision} />}
        </div>
      )}
    </Loader>
  );
}
const useSave = (key: string) => useAct((b: any) => api.put(`/admin/reglages/${key}`, b), { done: 'Réglages enregistrés' });
function Firm({ v }: { v: any }) {
  const [f, set] = useState(v),
    act = useSave('cabinet');
  return (
    <Section title="Entreprise" intro="Le nom est repris dans les propositions et les exports ; l’activité, sur la page de clôture des propositions.">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Field label="Nom">{(id) => <Input id={id} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} />}</Field>
        <Field label="Activité" optional>
          {(id) => <Input id={id} value={f.tagline} onChange={(e) => set({ ...f, tagline: e.target.value })} />}
        </Field>
        <Button
          className="self-end"
          kind="primaire"
          busy={act.isPending}
          disabled={JSON.stringify(f) === JSON.stringify(v)}
          onClick={() => act.mutate(f)}
        >
          Enregistrer
        </Button>
      </div>
    </Section>
  );
}
function Thresholds({ v }: { v: any }) {
  const [f, set] = useState<any>(v),
    act = useSave('seuils'),
    F: [string, string, string, number?][] = [
      [
        'revalidationPct',
        'Écart de prix imposant une nouvelle validation, en %',
        'En dessous, une correction peut être adoptée sans nouveau circuit.',
      ],
      ['minMarginRate', 'Marge minimale visée, en %', 'Signalée dans le chiffrage lorsqu’elle n’est pas atteinte.', 100],
      ['alertDays', 'Alerte avant la remise, en jours ouvrés', 'L’affaire passe « à surveiller » à partir de ce délai.'],
      ['bufferDays', 'Marge souhaitée avant la remise, en jours ouvrés', 'En dessous, le planning est signalé.'],
      ['approvalReminderDays', 'Relance d’un valideur, en jours ouvrés', 'Après ce délai sans décision.'],
      ['billableDaysPerMonth', 'Jours facturés par mois', 'Pour les missions en régie.'],
    ];
  return (
    <Section
      title="Seuils"
      actions={
        <Button kind="primaire" busy={act.isPending} disabled={JSON.stringify(f) === JSON.stringify(v)} onClick={() => act.mutate(f)}>
          Enregistrer
        </Button>
      }
    >
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {F.map(([k, l, h, m = 1]) => (
          <Field key={k} label={l} hint={h}>
            {(id) => (
              <NumberInput
                id={id}
                className="w-28"
                value={Math.round((f[k] ?? 0) * m * 100) / 100}
                onValue={(x) => set({ ...f, [k]: (x ?? 0) / m })}
              />
            )}
          </Field>
        ))}
      </div>
    </Section>
  );
}
function Offers({ v }: { v: any }) {
  const act = useSave('offres');
  return (
    <Section
      title="Publication des offres"
      intro="Une offre publiée est lue par les agents et proposée dans les réponses. Son PDF de référence est toujours exigé."
    >
      <Switch
        label="Un responsable peut publier seul l’offre qu’il a rédigée"
        checked={v.selfPublish}
        disabled={act.isPending}
        onChange={(selfPublish) => act.mutate({ selfPublish })}
      />
      <p className="mt-2 text-xs text-gris">
        {v.selfPublish
          ? 'La relecture par une deuxième personne devient facultative.'
          : 'Une deuxième personne relit et valide chaque version avant sa publication.'}
      </p>
    </Section>
  );
}
function Forecast({ v }: { v: any }) {
  const [r, set] = useState<number | null>(Math.round(v.baseRate * 100)),
    act = useSave('prevision');
  return (
    <Section
      title="Prévision des chances de gain"
      intro="Point de départ de l’estimation, tant que votre historique est court. Il pèse de moins en moins à mesure que des affaires se terminent."
      actions={
        <Button kind="primaire" busy={act.isPending} disabled={!r || r / 100 === v.baseRate} onClick={() => act.mutate({ baseRate: r! / 100 })}>
          Enregistrer
        </Button>
      }
    >
      <Field label="Part d’affaires gagnées attendue, en %">
        {(id) => <NumberInput id={id} className="w-28" min={2} max={95} value={r} onValue={set} />}
      </Field>
    </Section>
  );
}
function Scale({ v }: { v: any }) {
  const [f, set] = useState<any>(v),
    act = useSave('facteurs'),
    L = ['', 'Favorable', 'Neutre', 'Sensible', 'Forte', 'Critique'];
  return (
    <Section
      title="Effet des facteurs de complexité"
      intro="Pourcentage ajouté à la charge des lignes concernées, selon le niveau retenu."
      actions={
        <Button kind="primaire" busy={act.isPending} disabled={JSON.stringify(f) === JSON.stringify(v)} onClick={() => act.mutate(f)}>
          Enregistrer
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
        {[1, 2, 3, 4, 5].map((n) => (
          <Field key={n} label={`${n}, ${L[n]!.toLowerCase()}`}>
            {(id) => <NumberInput id={id} disabled={n === 2} value={f.scale[n]} onValue={(x) => set({ ...f, scale: { ...f.scale, [n]: x ?? 0 } })} />}
          </Field>
        ))}
        <Field label="Plafond cumulé">{(id) => <NumberInput id={id} value={f.cap} onValue={(x) => set({ ...f, cap: x ?? 0 })} />}</Field>
      </div>
    </Section>
  );
}
