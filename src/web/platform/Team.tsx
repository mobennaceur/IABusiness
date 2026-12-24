/** Équipe d'exploitation et journal de la plateforme. */
import { KeyRound, RotateCcw, UserPlus, UserX } from 'lucide-react';
import { useState } from 'react';
import { formatDateTime } from '@shared/dates.ts';
import { PLATFORM_ROLES, type PlatformRole } from '@shared/saas.ts';
import { Secret } from '../admin/Access.tsx';
import { useAct } from '../lib/hooks.tsx';
import {
  Avatar,
  Body,
  Button,
  Card,
  cx,
  Empty,
  Field,
  Filter,
  Input,
  Loader,
  Menu,
  Modal,
  PageHeader,
  Scroll,
  Select,
  Tag,
  useAsk,
} from '../ui/index.tsx';
import { desk, useDesk, useOperator } from './lib.tsx';

const ROLES = Object.entries(PLATFORM_ROLES).map(([k, r]) => [k, r.name] as [string, string]);
export function Team() {
  const q = useDesk<any[]>('/plateforme/equipe'),
    { me } = useOperator(),
    [add, setAdd] = useState(false),
    [secret, setSecret] = useState<string | null>(null),
    patch = useAct((x: { id: string; b: any }) => desk.patch(`/plateforme/equipe/${x.id}`, x.b), { done: 'Compte modifié' }),
    renew = useAct((u: any) => desk.post<any>(`/plateforme/equipe/${u.id}/mot-de-passe`), { onDone: (r) => setSecret(r.password) }),
    ask = useAsk();
  return (
    <>
      <PageHeader
        title="Équipe"
        intro="Ces comptes administrent le service. Ils n’ouvrent aucun dossier d’entreprise."
        actions={
          <Button kind="primaire" icon={UserPlus} onClick={() => setAdd(true)}>
            Ajouter un administrateur
          </Button>
        }
      />
      <Body>
        <Loader query={q} lines={5}>
          {(rows: any[]) => (
            <Card as="div">
              <Scroll>
                <table className="grille min-w-[48rem]">
                  <thead>
                    <tr>
                      <th>Personne</th>
                      <th className="w-48">Rôle</th>
                      <th>Double authentification</th>
                      <th>Dernière connexion</th>
                      <th className="w-32" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((u) => (
                      <tr key={u.id} className={cx(!u.active && 'opacity-60')}>
                        <td data-titre>
                          <span className="flex items-center gap-3">
                            <Avatar person={u} size="sm" />
                            <span>
                              <span className="font-medium">
                                {u.firstName} {u.lastName}
                              </span>
                              <span className="block text-xs text-gris">{u.email}</span>
                            </span>
                          </span>
                        </td>
                        <td>
                          {u.id === me.id ? (
                            PLATFORM_ROLES[u.role as PlatformRole].name
                          ) : (
                            <Select
                              aria-label={`Rôle, ${u.firstName} ${u.lastName}`}
                              disabled={!u.active}
                              value={u.role}
                              onChange={(e) => patch.mutate({ id: u.id, b: { role: e.target.value } })}
                              options={ROLES}
                            />
                          )}
                        </td>
                        <td>
                          <Tag tone={u.secondFactor ? 'succes' : 'attention'}>{u.secondFactor ? 'Active' : 'Inactive'}</Tag>
                        </td>
                        <td className="chiffres text-gris">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Jamais'}</td>
                        <td className="text-right">
                          {u.id !== me.id && (
                            <Menu
                              small
                              label="Gérer"
                              items={[
                                u.active && {
                                  label: 'Rendre l’accès',
                                  icon: KeyRound,
                                  run: async () => {
                                    if (
                                      (await ask({
                                        title: `Rendre l’accès à ${u.firstName} ${u.lastName}`,
                                        action: 'Réinitialiser',
                                        body: 'Un mot de passe provisoire s’affichera une fois. Ses sessions seront fermées et son second facteur retiré.',
                                      })) !== null
                                    )
                                      renew.mutate(u);
                                  },
                                },
                                {
                                  label: u.active ? 'Désactiver le compte' : 'Réactiver le compte',
                                  icon: u.active ? UserX : RotateCcw,
                                  danger: u.active,
                                  run: () => patch.mutate({ id: u.id, b: { active: !u.active } }),
                                },
                              ]}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            </Card>
          )}
        </Loader>
        <Card title="Ce que chaque rôle peut faire">
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {Object.values(PLATFORM_ROLES).map((r) => (
              <div key={r.name}>
                <dt className="text-sm font-medium">{r.name}</dt>
                <dd className="text-sm text-gris">{r.description}.</dd>
              </div>
            ))}
          </dl>
        </Card>
      </Body>
      {add && (
        <Add
          onClose={() => setAdd(false)}
          onDone={(p) => {
            setAdd(false);
            setSecret(p);
          }}
        />
      )}
      {secret && <Secret title="Mot de passe provisoire" value={secret} onClose={() => setSecret(null)} />}
    </>
  );
}
function Add({ onClose, onDone }: { onClose(): void; onDone(p: string): void }) {
  const [v, set] = useState({ email: '', firstName: '', lastName: '', role: 'support' }),
    act = useAct(() => desk.post<any>('/plateforme/equipe', v), { done: 'Compte créé', onDone: (r) => onDone(r.password) });
  return (
    <Modal
      open
      onClose={onClose}
      title="Ajouter un administrateur"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!v.email || !v.firstName.trim() || !v.lastName.trim()} onClick={() => act.mutate()}>
            Créer le compte
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prénom">{(id) => <Input id={id} value={v.firstName} onChange={(e) => set({ ...v, firstName: e.target.value })} />}</Field>
        <Field label="Nom">{(id) => <Input id={id} value={v.lastName} onChange={(e) => set({ ...v, lastName: e.target.value })} />}</Field>
        <Field label="Adresse électronique" className="sm:col-span-2">
          {(id) => <Input id={id} type="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} />}
        </Field>
        <Field label="Rôle" className="sm:col-span-2" hint={PLATFORM_ROLES[v.role as PlatformRole].description}>
          {(id) => <Select id={id} value={v.role} onChange={(e) => set({ ...v, role: e.target.value })} options={ROLES} />}
        </Field>
      </div>
    </Modal>
  );
}
export function Journal() {
  const { can } = useOperator(),
    firms = useDesk<any[]>(can('organisations.voir') ? '/plateforme/organisations' : null),
    [firm, setFirm] = useState(''),
    [stack, setStack] = useState<number[]>([]),
    q = useDesk<any[]>(
      `/plateforme/journal?${new URLSearchParams({ ...(firm ? { entreprise: firm } : {}), ...(stack.length ? { avant: String(stack.at(-1)) } : {}) })}`,
    );
  return (
    <>
      <PageHeader title="Journal" intro="Chaque action de l’exploitation, enchaînée par empreinte : une modification après coup se détecte.">
        <Filter
          aria-label="Entreprise"
          empty="Toutes les entreprises"
          value={firm}
          onChange={(e) => {
            setFirm(e.target.value);
            setStack([]);
          }}
          options={(firms.data ?? []).map((t) => [t.id, t.name] as [string, string])}
        />
      </PageHeader>
      <Body>
        <Loader query={q} lines={9}>
          {(rows: any[]) =>
            rows.length ? (
              <Card as="div">
                <ul className="liste">
                  {rows.map((l) => (
                    <li key={l.seq} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-filet py-3 text-sm">
                      <span className="chiffres w-40 text-xs text-gris">{formatDateTime(l.at)}</span>
                      <span className="min-w-0 flex-[1_1_20rem]">
                        <span className="font-medium">{l.summary}</span>
                        <span className="block text-xs text-gris">
                          {l.actorLabel}
                          {l.tenantName ? `, ${l.tenantName}` : ''}
                        </span>
                      </span>
                      <code className="text-2xs text-gris-clair">{l.hash}</code>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex justify-end gap-2">
                  {stack.length > 0 && (
                    <Button small onClick={() => setStack(stack.slice(0, -1))}>
                      Plus récentes
                    </Button>
                  )}
                  {rows.length === 200 && (
                    <Button small onClick={() => setStack([...stack, rows.at(-1).seq])}>
                      Plus anciennes
                    </Button>
                  )}
                </div>
              </Card>
            ) : (
              <Empty title="Aucune entrée" />
            )
          }
        </Loader>
      </Body>
    </>
  );
}
