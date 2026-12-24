/** Clés d'API, journal d'audit et travaux en arrière-plan. */
import { Download, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { num } from '@shared/format.ts';
import { Entries } from '../affair/Journal.tsx';
import { api, qs } from '../lib/api.ts';
import { JOB_LABELS, useAct, useApi, useDebounced, useDownload, useSession } from '../lib/hooks.tsx';
import {
  Button,
  Empty,
  Field,
  Input,
  Loader,
  Modal,
  Notice,
  NumberInput,
  PersonSelect,
  Scroll,
  SearchBox,
  Section,
  Filter,
  Tag,
  useAsk,
  type Tone,
} from '../ui/index.tsx';
import { Secret } from './Access.tsx';

/** Clés d'accès à l'API : chacune agit avec les droits d'un compte. */
export function Keys() {
  const { me } = useSession(),
    keys = useApi<any[]>('/admin/cles'),
    [add, setAdd] = useState(false),
    [secret, setSecret] = useState<string | null>(null),
    ask = useAsk(),
    revoke = useAct((id: string) => api.del(`/admin/cles/${id}`), { done: 'Clé révoquée' });
  return (
    <div className="space-y-5">
      <Section
        title="Clés d’accès à l’API"
        intro="Une clé agit avec les droits du compte auquel elle est rattachée : préférez un compte dédié. Toutes les fonctions de l’application passent par cette même API."
        actions={
          <Button kind="primaire" icon={KeyRound} onClick={() => setAdd(true)}>
            Créer une clé
          </Button>
        }
      >
        <Loader query={keys}>
          {(rows: any[]) =>
            rows.length ? (
              <Scroll>
                <table className="grille min-w-[44rem]">
                  <thead>
                    <tr>
                      <th>Clé</th>
                      <th>Compte</th>
                      <th>Expire le</th>
                      <th>Dernier usage</th>
                      <th>État</th>
                      <th className="w-24" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((k) => {
                      const over = k.expiresAt && k.expiresAt < new Date().toISOString();
                      return (
                        <tr key={k.id}>
                          <td data-titre className="font-medium">
                            {k.name}
                            <span className="block text-xs font-normal text-gris">{k.prefix}…</span>
                          </td>
                          <td>
                            {k.person.firstName} {k.person.lastName}
                          </td>
                          <td className="chiffres">{k.expiresAt ? formatDay(k.expiresAt) : ''}</td>
                          <td className="chiffres">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : 'Jamais'}</td>
                          <td>{k.revokedAt ? <Tag>Révoquée</Tag> : over ? <Tag tone="attention">Expirée</Tag> : <Tag tone="succes">Active</Tag>}</td>
                          <td>
                            {!k.revokedAt && (
                              <Button
                                small
                                onClick={async () => {
                                  if (
                                    (await ask({
                                      title: `Révoquer « ${k.name} »`,
                                      action: 'Révoquer',
                                      danger: true,
                                      body: 'Les appels qui l’utilisent seront refusés immédiatement.',
                                    })) !== null
                                  )
                                    revoke.mutate(k.id);
                                }}
                              >
                                Révoquer
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Scroll>
            ) : (
              <Empty title="Aucune clé">Créez-en une pour relier un script ou une application interne.</Empty>
            )
          }
        </Loader>
      </Section>
      <Section title="Appeler l’API">
        <p className="mb-3 text-sm text-gris">
          {me.host.mode === 'navigateur'
            ? 'Dans la démonstration, l’API vit à l’intérieur du navigateur : elle ne reçoit pas d’appel extérieur. Sur un serveur, chaque appel porte la clé dans son en-tête.'
            : 'Chaque appel porte la clé dans son en-tête. La description complète, au format OpenAPI, se lit avec une clé valide.'}
        </p>
        <pre className="overflow-x-auto rounded-md bg-barre-creux px-4 py-3 text-xs leading-6 text-white">{`curl -H "Authorization: Bearer VOTRE_CLE" ${me.host.mode === 'navigateur' ? 'https://votre-adresse' : location.origin}/api/affaires?etat=en_cours\ncurl -H "Authorization: Bearer VOTRE_CLE" ${me.host.mode === 'navigateur' ? 'https://votre-adresse' : location.origin}/api/openapi.json`}</pre>
      </Section>
      {add && (
        <KeyModal
          onClose={() => setAdd(false)}
          onDone={(k) => {
            setAdd(false);
            setSecret(k);
          }}
        />
      )}
      {secret && (
        <Secret
          title="Clé d’API"
          value={secret}
          note="Conservez-la dans un coffre : elle ne pourra plus être affichée."
          onClose={() => setSecret(null)}
        />
      )}
    </div>
  );
}
function KeyModal({ onClose, onDone }: { onClose(): void; onDone(k: string): void }) {
  const { me } = useSession(),
    [v, set] = useState({ name: '', userId: me.id as string | null, days: 90 as number | null }),
    act = useAct(() => api.post<any>('/admin/cles', { ...v, days: v.days ?? 90 }), { onDone: (r) => onDone(r.key) });
  return (
    <Modal
      open
      onClose={onClose}
      title="Créer une clé d’API"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 3 || !v.userId} onClick={() => act.mutate()}>
            Créer
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Usage" hint="Application ou script qui utilisera la clé.">
          {(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}
        </Field>
        <Field label="Compte" hint="La clé hérite de ses droits. Préférez un compte dédié.">
          {(id) => <PersonSelect id={id} value={v.userId} onChange={(x) => set({ ...v, userId: x })} />}
        </Field>
        <Field label="Durée de validité, en jours">
          {(id) => <NumberInput id={id} className="w-28" value={v.days} onValue={(x) => set({ ...v, days: x })} />}
        </Field>
      </div>
    </Modal>
  );
}
const OBJECTS: Record<string, string> = {
  affaire: 'Affaires',
  document: 'Documents',
  analyse: 'Analyses',
  constat: 'Constats',
  tache: 'Tâches',
  livrable: 'Livrables',
  chiffrage: 'Chiffrages',
  audit: 'Audits',
  recommandation: 'Recommandations',
  proposition: 'Propositions',
  client: 'Clients',
  consultant: 'Consultants',
  mission: 'Missions',
  candidature: 'Candidatures',
  utilisateur: 'Comptes',
  role: 'Rôles',
  session: 'Sessions',
  circuit: 'Circuits',
  grille: 'Grilles',
  reglage: 'Réglages',
  connecteur: 'Connecteurs',
  cle_api: 'Clés d’API',
  modele: 'Modèles',
  connaissance: 'Connaissance',
  rex: 'REX',
  offre: 'Offres',
  workflow: 'Workflows',
  agent: 'Agents',
  import: 'Imports',
  reception: 'Réceptions',
  abonnement: 'Abonnement',
  donnees: 'Données',
};
export function Log() {
  const [text, setText] = useState(''),
    w = useDebounced(text.trim()),
    [actor, setActor] = useState<string | null>(null),
    [object, setObject] = useState(''),
    [stack, setStack] = useState<number[]>([]),
    q = useApi<any[]>(`/admin/journal${qs({ q: w, acteur: actor, objet: object, avant: stack.at(-1), limite: 100 })}`),
    [open, setOpen] = useState<number | null>(null),
    check = useApi<any>('/admin/journal/integrite', { enabled: false }),
    get = useDownload();
  return (
    <Section
      title="Journal d’audit"
      intro="Connexions, consultations sensibles, modifications et décisions. Les montants n’y sont lisibles que des personnes habilitées aux chiffrages."
      actions={
        <>
          <Button icon={ShieldCheck} busy={check.isFetching} onClick={() => void check.refetch()}>
            Vérifier l’intégrité
          </Button>
          <Button icon={Download} onClick={() => get('/admin/journal/export')}>
            Exporter
          </Button>
        </>
      }
    >
      {check.data && (
        <div className="mb-4">
          <Notice
            tone={check.data.valid ? 'succes' : 'critique'}
            title={check.data.valid ? 'Chaîne intacte' : `Rupture à l’entrée ${check.data.brokenAt}`}
          >
            {num(check.data.entries)} entrées recalculées
            {check.data.valid ? ', aucune modification après coup' : ' : cette entrée ou une précédente a été modifiée hors de l’application'}.
          </Notice>
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchBox
          value={text}
          onChange={(v) => {
            setText(v);
            setStack([]);
          }}
          placeholder="Chercher dans les résumés"
          className="w-64"
        />
        <span className="w-60">
          <PersonSelect
            label="Auteur"
            value={actor}
            onChange={(v) => {
              setActor(v);
              setStack([]);
            }}
            empty="Tous les auteurs"
          />
        </span>
        <Filter
          aria-label="Objet"
          empty="Tous les objets"
          value={object}
          onChange={(e) => {
            setObject(e.target.value);
            setStack([]);
          }}
          options={OBJECTS}
        />
      </div>
      <Loader query={q}>
        {(rows: any[]) =>
          rows.length ? (
            <>
              <Entries
                rows={rows}
                open={open}
                onOpen={setOpen}
                extra={(r) => (
                  <span className="chiffres block text-xs text-gris">
                    {r.reference ? `${r.reference}, ` : ''}empreinte {r.hash}
                  </span>
                )}
              />
              <div className="mt-3 flex justify-end gap-2">
                {stack.length > 0 && (
                  <Button small onClick={() => setStack(stack.slice(0, -1))}>
                    Plus récentes
                  </Button>
                )}
                {rows.length === 100 && (
                  <Button small onClick={() => setStack([...stack, rows.at(-1).seq])}>
                    Plus anciennes
                  </Button>
                )}
              </div>
            </>
          ) : (
            <Empty title="Aucune entrée ne correspond" />
          )
        }
      </Loader>
    </Section>
  );
}
const J_TONE: Record<string, [string, Tone]> = {
  en_attente: ['En attente', 'neutre'],
  en_cours: ['En cours', 'info'],
  termine: ['Terminé', 'succes'],
  echec: ['Échec', 'critique'],
};
export function Jobs() {
  const q = useApi<any[]>('/admin/travaux', { refetchInterval: 5000 }),
    again = useAct((id: string) => api.post(`/admin/travaux/${id}/relance`), { done: 'Travail relancé' });
  return (
    <Section title="Travaux en arrière-plan" intro="Un travail en échec se relance d’ici. Les autres se reprennent seuls après un arrêt.">
      <Loader query={q}>
        {(rows: any[]) => (
          <Scroll>
            <table className="grille min-w-[46rem]">
              <thead>
                <tr>
                  <th>Travail</th>
                  <th>Affaire</th>
                  <th>Demandé par</th>
                  <th>Créé le</th>
                  <th>État</th>
                  <th className="num">Essais</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody>
                {rows.map((j) => (
                  <tr key={j.id}>
                    <td className="font-medium">
                      {JOB_LABELS[j.type] ?? j.type}
                      <span className="block text-xs font-normal text-gris">{j.step}</span>
                    </td>
                    <td className="chiffres">{j.reference}</td>
                    <td>{j.person ? `${j.person.firstName} ${j.person.lastName}` : 'Application'}</td>
                    <td className="chiffres">{formatDateTime(j.createdAt)}</td>
                    <td>
                      <Tag tone={J_TONE[j.status]![1]}>
                        {J_TONE[j.status]![0]}
                        {j.status === 'en_cours' ? `, ${Math.round(j.progress)} %` : ''}
                      </Tag>
                      {j.error && <span className="block max-w-72 text-xs text-critique">{j.error}</span>}
                    </td>
                    <td className="num">
                      {j.attempts} sur {j.maxAttempts}
                    </td>
                    <td>
                      {j.status === 'echec' && (
                        <Button small icon={RefreshCw} onClick={() => again.mutate(j.id)}>
                          Relancer
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        )}
      </Loader>
    </Section>
  );
}
