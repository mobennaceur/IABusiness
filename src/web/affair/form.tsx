import { Plus } from 'lucide-react';
import { useState } from 'react';
import { dayOf, parisToIso, today } from '@shared/dates.ts';
import { CONFIDENTIALITIES, CONSULTATION_TYPES, PRIORITIES, SERVICE_TYPES } from '@shared/domain.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import { Button, Card, Field, Input, Modal, NumberInput, PersonSelect, Segmented, Select, Textarea } from '../ui/index.tsx';

export interface AffairForm {
  name: string;
  clientId: string;
  consultationRef: string;
  consultationType: string;
  serviceType: string;
  ownerId: string;
  divisionId: string;
  estimatedBudget: number | null;
  publishedOn: string;
  receivedOn: string;
  questionsDueOn: string;
  dueDay: string;
  dueTime: string;
  defenseOn: string;
  priority: string;
  confidentiality: string;
  summary: string;
}
const time = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '12:00';
export const formOf = (a: any = {}): AffairForm => ({
  name: a.name ?? '',
  clientId: a.clientId ?? '',
  consultationRef: a.consultationRef ?? '',
  consultationType: a.consultationType ?? 'RFP',
  serviceType: a.serviceType ?? 'forfait',
  ownerId: a.ownerId ?? '',
  divisionId: a.divisionId ?? '',
  estimatedBudget: a.estimatedBudget ?? null,
  publishedOn: a.publishedOn ?? '',
  receivedOn: a.receivedOn ?? '',
  questionsDueOn: a.questionsDueOn ?? '',
  dueDay: a.dueAt ? dayOf(a.dueAt) : '',
  dueTime: time(a.dueAt),
  defenseOn: a.defenseOn ?? '',
  priority: a.priority ?? 'P3',
  confidentiality: a.confidentiality ?? 'standard',
  summary: a.summary ?? '',
});
export const bodyOf = (f: AffairForm) => ({
  name: f.name.trim(),
  clientId: f.clientId,
  consultationRef: f.consultationRef || null,
  consultationType: f.consultationType,
  serviceType: f.serviceType,
  ...(f.ownerId ? { ownerId: f.ownerId } : {}),
  divisionId: f.divisionId || null,
  estimatedBudget: f.estimatedBudget || null,
  publishedOn: f.publishedOn || null,
  receivedOn: f.receivedOn || null,
  questionsDueOn: f.questionsDueOn || null,
  dueAt: f.dueDay ? parisToIso(f.dueDay, f.dueTime || '12:00') : null,
  defenseOn: f.defenseOn || null,
  priority: f.priority,
  confidentiality: f.confidentiality,
  summary: f.summary || null,
});
type Source = { excerpt: string; document?: string } | undefined;
const Src = ({ s }: { s: Source }) =>
  s ? (
    <>
      Relevé dans « {s.document} » : « {s.excerpt.length > 110 ? `${s.excerpt.slice(0, 107)}…` : s.excerpt} »
    </>
  ) : null;
export function AffairFields({
  f,
  set,
  sources = {},
  editOwner,
  suggest,
  extra,
}: {
  f: AffairForm;
  set(v: AffairForm): void;
  sources?: Record<string, Source>;
  editOwner?: boolean;
  suggest?: string;
  /** Champ de plus, à la fin du pilotage. */ extra?: React.ReactNode;
}) {
  const { refs, can } = useSession(),
    clients = useApi<any[]>('/clients'),
    [add, setAdd] = useState(false),
    up = (p: Partial<AffairForm>) => set({ ...f, ...p });
  return (
    <div className="space-y-5">
      <Card as="div">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-md font-bold sm:col-span-2">Consultation</legend>
          <Field label="Nom de l’affaire" className="sm:col-span-2">
            {(id) => (
              <Input
                id={id}
                value={f.name}
                maxLength={160}
                onChange={(e) => up({ name: e.target.value })}
                placeholder="Objet de la prestation, tel que le client le nomme"
              />
            )}
          </Field>
          <Field
            label="Client"
            hint={
              suggest && !f.clientId && can('client.gerer') ? (
                <button type="button" className="lien font-medium" onClick={() => setAdd(true)}>
                  Créer la fiche de « {suggest} », nommé dans le dossier
                </button>
              ) : undefined
            }
          >
            {(id) => (
              <div className="flex gap-1.5">
                <Select
                  id={id}
                  empty="Choisir un client"
                  value={f.clientId}
                  onChange={(e) => up({ clientId: e.target.value })}
                  options={(clients.data ?? []).map((c) => [c.id, c.name])}
                />
                {can('client.gerer') && (
                  <Button icon={Plus} onClick={() => setAdd(true)}>
                    Créer
                  </Button>
                )}
              </div>
            )}
          </Field>
          <Field label="Référence de la consultation" optional hint={<Src s={sources.reference} />}>
            {(id) => <Input id={id} value={f.consultationRef} onChange={(e) => up({ consultationRef: e.target.value })} />}
          </Field>
          <Field label="Nature de la demande">
            {(id) => (
              <Select id={id} value={f.consultationType} onChange={(e) => up({ consultationType: e.target.value })} options={CONSULTATION_TYPES} />
            )}
          </Field>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Type d’offre</span>
            <Segmented
              label="Type d’offre"
              value={f.serviceType as 'forfait'}
              onChange={(v) => up({ serviceType: v })}
              options={Object.entries(SERVICE_TYPES) as ['forfait', string][]}
            />
            <p className="mt-1 text-xs text-gris">
              {
                (
                  {
                    forfait: 'Engagement de résultat : contributions par expertise, audit, chiffrage par lots.',
                    regie: 'Mise à disposition de profils : missions, matching, shortlist, prix par profil.',
                    mco: 'Service récurrent : catalogue de services, engagements, prix mensuel et prise en charge.',
                    hybride: 'Réalisation au forfait, exploitation récurrente et missions en régie dans la même offre.',
                  } as any
                )[f.serviceType]
              }
            </p>
          </div>
          <Field label="Résumé" optional className="sm:col-span-2">
            {(id) => <Textarea id={id} rows={3} value={f.summary} onChange={(e) => up({ summary: e.target.value })} />}
          </Field>
        </fieldset>
      </Card>
      <Card as="div">
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-3 text-md font-bold sm:col-span-3">Calendrier</legend>
          <Field label="Publication" optional>
            {(id) => <Input id={id} type="date" value={f.publishedOn} onChange={(e) => up({ publishedOn: e.target.value })} />}
          </Field>
          <Field label="Réception" optional>
            {(id) => <Input id={id} type="date" max={today()} value={f.receivedOn} onChange={(e) => up({ receivedOn: e.target.value })} />}
          </Field>
          <Field label="Limite des questions" optional hint={<Src s={sources.questions} />}>
            {(id) => <Input id={id} type="date" value={f.questionsDueOn} onChange={(e) => up({ questionsDueOn: e.target.value })} />}
          </Field>
          <Field label="Remise de l’offre" hint={sources.remise ? <Src s={sources.remise} /> : 'Heure de Paris.'}>
            {(id) => (
              <div className="flex gap-1.5">
                <Input id={id} type="date" value={f.dueDay} onChange={(e) => up({ dueDay: e.target.value })} />
                <Input
                  aria-label="Heure de remise"
                  type="time"
                  className="w-28"
                  value={f.dueTime}
                  onChange={(e) => up({ dueTime: e.target.value })}
                />
              </div>
            )}
          </Field>
          <Field label="Soutenance" optional hint={<Src s={sources.soutenance} />}>
            {(id) => <Input id={id} type="date" value={f.defenseOn} onChange={(e) => up({ defenseOn: e.target.value })} />}
          </Field>
          <Field label="Budget annoncé ou estimé" optional hint={<Src s={sources.budget} />}>
            {(id) => (
              <div className="relative">
                <NumberInput id={id} value={f.estimatedBudget} onValue={(v) => up({ estimatedBudget: v })} className="pr-7" />
                <span className="absolute top-1/2 right-2.5 -translate-y-1/2 text-gris">€</span>
              </div>
            )}
          </Field>
        </fieldset>
      </Card>
      <Card as="div">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-md font-bold sm:col-span-2">Pilotage</legend>
          {editOwner && (
            <Field label="Commercial responsable">
              {(id) => <PersonSelect id={id} value={f.ownerId} onChange={(v) => up({ ownerId: v ?? '' })} />}
            </Field>
          )}
          <Field label="Division">
            {(id) => (
              <Select
                id={id}
                empty="Division du commercial"
                value={f.divisionId}
                onChange={(e) => up({ divisionId: e.target.value })}
                options={refs.divisions.map((d) => [d.id, d.name])}
              />
            )}
          </Field>
          <Field label="Priorité">
            {(id) => (
              <Select
                id={id}
                value={f.priority}
                onChange={(e) => up({ priority: e.target.value })}
                options={Object.entries(PRIORITIES).map(([k, l]) => [k, `${k.slice(1)}, ${l.toLowerCase()}`])}
              />
            )}
          </Field>
          <Field
            label="Confidentialité"
            hint={
              f.confidentiality === 'restreinte'
                ? 'Visible des seuls membres et des directions habilitées.'
                : 'Visible selon les droits de chaque rôle.'
            }
          >
            {(id) => (
              <Select id={id} value={f.confidentiality} onChange={(e) => up({ confidentiality: e.target.value })} options={CONFIDENTIALITIES} />
            )}
          </Field>
          {extra}
        </fieldset>
      </Card>
      <ClientModal
        key={suggest ?? 'vide'}
        suggest={suggest}
        open={add}
        onClose={() => setAdd(false)}
        onCreated={(id) => {
          up({ clientId: id });
          setAdd(false);
        }}
      />
    </div>
  );
}
export function ClientModal({
  open,
  onClose,
  onCreated,
  client,
  suggest,
}: {
  open: boolean;
  onClose(): void;
  onCreated(id: string): void;
  client?: any;
  suggest?: string;
}) {
  const blank = { name: suggest ?? '', sector: '', city: '', website: '', sizeLabel: '', description: '' },
    [v, set] = useState<any>(client ? { ...blank, ...Object.fromEntries(Object.keys(blank).map((k) => [k, client[k] ?? ''])) } : blank),
    body = () => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (x as string).trim() || null]));
  const act = useAct(() => (client ? api.patch(`/clients/${client.id}`, body()) : api.post('/clients', body())), {
    done: client ? 'Fiche client mise à jour' : 'Client créé',
    onDone: (r) => {
      if (!client) set(blank);
      onCreated(r?.id ?? client?.id);
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={client ? 'Modifier la fiche client' : 'Créer un client'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 2} onClick={() => act.mutate()}>
            {client ? 'Enregistrer' : 'Créer le client'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Raison sociale" className="sm:col-span-2">
          {(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}
        </Field>
        <Field label="Secteur" optional>
          {(id) => <Input id={id} value={v.sector} onChange={(e) => set({ ...v, sector: e.target.value })} />}
        </Field>
        <Field label="Ville" optional>
          {(id) => <Input id={id} value={v.city} onChange={(e) => set({ ...v, city: e.target.value })} />}
        </Field>
        <Field label="Effectif" optional>
          {(id) => <Input id={id} value={v.sizeLabel} onChange={(e) => set({ ...v, sizeLabel: e.target.value })} />}
        </Field>
        <Field label="Site officiel" optional hint="Adresse complète, avec https://">
          {(id) => <Input id={id} type="url" value={v.website} onChange={(e) => set({ ...v, website: e.target.value })} />}
        </Field>
        <Field label="Présentation" optional className="sm:col-span-2">
          {(id) => <Textarea id={id} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
