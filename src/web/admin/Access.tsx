/** Comptes, licences, rôles et sessions de l'entreprise. */
import { Copy, KeyRound, Pencil, Plus, RotateCcw, Send, Trash2, Unlink, UserPlus, UserX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatDateTime } from '@shared/dates.ts';
import { PERMISSION_GROUPS, PERMISSIONS, type Permission } from '@shared/permissions.ts';
import { cents, listFr, ofName, plural } from '@shared/format.ts';
import { Sso } from '../connectors/Sso.tsx';
import { api } from '../lib/api.ts';
import { device } from '../lib/device.ts';
import { useAct, useApi, useSession, useToast } from '../lib/hooks.tsx';
import {
  Avatar,
  Button,
  Card,
  Checkbox,
  Empty,
  Field,
  Filter,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  Scroll,
  SearchBox,
  Select,
  Switch,
  Tag,
  useAsk,
} from '../ui/index.tsx';

const FILTERS = {
  actifs: 'Comptes actifs',
  licence: 'Avec licence',
  sans_licence: 'Sans licence',
  sans_double: 'Sans second facteur',
  jamais: 'Jamais connectés',
  fermes: 'Désactivés',
} as const;
type FilterKey = keyof typeof FILTERS;
const KEEP: Record<FilterKey, (u: any) => boolean> = {
  actifs: (u) => u.active,
  licence: (u) => u.active && u.licensed,
  sans_licence: (u) => u.active && !u.licensed,
  sans_double: (u) => u.active && !u.secondFactor && !u.sso,
  jamais: (u) => u.active && !u.lastLoginAt,
  fermes: (u) => !u.active,
};
export function Users() {
  const { me, can, has } = useSession(),
    q = useApi<any[]>('/admin/utilisateurs'),
    seats = useApi<any>('/abonnement/estimation?licences=1'),
    sessions = useApi<any[]>('/admin/sessions'),
    [w, set] = useState(''),
    [only, setOnly] = useState<FilterKey>('actifs'),
    [edit, setEdit] = useState<any>(null),
    [secret, setSecret] = useState<Handed | null>(null),
    ask = useAsk(),
    toast = useToast(),
    name = (u: any) => `${u.firstName} ${u.lastName}`;
  const reset = useAct((u: any) => api.post<any>(`/admin/utilisateurs/${u.id}/mot-de-passe`), {
      onDone: (r, u) => setSecret({ name: name(u), password: r.password }),
    }),
    invite = useAct((u: any) => api.post<any>(`/admin/utilisateurs/${u.id}/invitation`), {
      onDone: (r, u) =>
        r.sent ? toast({ tone: 'succes', text: `Lien envoyé à ${u.email}` }) : setSecret({ name: name(u), link: r.link, directory: r.directory }),
    }),
    toggle = useAct((u: any) => api.patch(`/admin/utilisateurs/${u.id}`, { active: !u.active }), {
      done: (_r, u) => (u.active ? 'Compte désactivé, sessions fermées' : 'Compte réactivé'),
    }),
    licence = useAct((u: any) => api.patch(`/admin/utilisateurs/${u.id}`, { licensed: !u.licensed }), {
      done: (_r, u) => (u.licensed ? 'Licence retirée' : 'Licence attribuée'),
      refresh: ['/admin/utilisateurs', '/abonnement/estimation', '/abonnement'],
    }),
    unlink = useAct((u: any) => api.del(`/admin/utilisateurs/${u.id}/connexion-unique`), { done: 'Lien avec l’annuaire rompu' }),
    close = useAct((id: string) => api.del(`/admin/sessions/${id}`), { done: 'Session fermée' });
  const flip = async (u: any) => {
    const f = seats.data,
      extra = f?.add?.netCents ?? 0;
    const body = u.licensed
      ? `${name(u)} ne pourra plus ouvrir l’application. Son travail reste en place. La période en cours reste due ; la facture suivante compte une licence de moins.`
      : `${name(u)} pourra ouvrir l’application. ${extra > 0 ? `${cents(extra)} HT pour ${f.add.days > 1 ? `les ${f.add.days} jours qui restent` : 'le jour qui reste'}, puis ` : ''}${cents(f?.unitCents ?? 1500)} HT par mois.`;
    if (
      (await ask({
        title: u.licensed ? `Retirer la licence ${ofName(name(u))}` : `Attribuer une licence à ${name(u)}`,
        action: u.licensed ? 'Retirer' : 'Attribuer',
        danger: u.licensed,
        body,
      })) !== null
    )
      licence.mutate(u);
  };
  return (
    <div className="space-y-5">
      <Card
        title="Comptes"
        count={q.data?.filter((u) => u.active).length}
        actions={
          <Button kind="primaire" icon={UserPlus} onClick={() => setEdit({})}>
            Créer un compte
          </Button>
        }
        intro={
          seats.data ? (
            <>
              {plural(seats.data.seats, 'licence active', 'licences actives')}, soit{' '}
              <span className="chiffres font-medium text-encre">{cents(seats.data.monthlyCents)} HT</span> par mois.
              {can('admin.abonnement') && (
                <>
                  {' '}
                  <Link to="/abonnement" className="lien">
                    Voir l’abonnement
                  </Link>
                </>
              )}
            </>
          ) : undefined
        }
      >
        <div className="mb-4 flex flex-wrap gap-2">
          <SearchBox value={w} onChange={set} placeholder="Nom, rôle ou division" className="w-64" />
          <Filter aria-label="Afficher" value={only} onChange={(e) => setOnly((e.target.value || 'actifs') as FilterKey)} options={FILTERS} />
        </div>
        <Loader query={q} lines={8}>
          {(all: any[]) => {
            const rows = all.filter(
              (u) =>
                KEEP[only](u) &&
                `${u.firstName} ${u.lastName} ${u.email} ${u.division ?? ''} ${u.activity ?? ''} ${u.roles.map((r: any) => r.name).join(' ')}`
                  .toLowerCase()
                  .includes(w.trim().toLowerCase()),
            );
            return rows.length ? (
              <Scroll>
                <table className="grille min-w-[50rem]">
                  <thead>
                    <tr>
                      <th>Personne</th>
                      <th>Rôles</th>
                      <th>Rattachement</th>
                      <th>Accès</th>
                      <th>Licence</th>
                      <th className="w-24" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((u) => (
                      <tr key={u.id}>
                        <td data-titre>
                          <span className="flex items-center gap-2.5">
                            <Avatar person={{ ...u, roles: u.roles.map((r: any) => r.key) }} presence={u.active} />
                            <span className="min-w-0">
                              <span className="block font-medium">
                                {u.firstName} {u.lastName}
                              </span>
                              <span className="block max-w-60 truncate text-xs text-gris" title={u.email}>
                                {u.email}
                              </span>
                            </span>
                          </span>
                        </td>
                        <td className="max-w-56">
                          {listFr(u.roles.map((r: any) => r.name)) || <span className="text-critique">Aucun rôle</span>}
                          {u.jobTitle && <span className="block text-xs text-gris">{u.jobTitle}</span>}
                        </td>
                        <td>
                          {u.division ?? <span className="text-gris-clair">Aucun</span>}
                          {u.activity && <span className="block text-xs text-gris">{u.activity}</span>}
                        </td>
                        <td>
                          {!u.active ? (
                            <Tag>Désactivé</Tag>
                          ) : u.locked ? (
                            <Tag tone="critique">Verrouillé</Tag>
                          ) : u.sso ? (
                            <Tag tone="succes">Annuaire</Tag>
                          ) : u.secondFactor ? (
                            <Tag tone="succes">Second facteur</Tag>
                          ) : u.hasPassword ? (
                            <Tag>Mot de passe</Tag>
                          ) : me.tenant.kind === 'demonstration' ? (
                            <Tag>Sans mot de passe</Tag>
                          ) : (
                            <Tag tone="attention">Invité</Tag>
                          )}
                          <span className="chiffres mt-1 block text-xs text-gris">
                            {u.lastLoginAt ? `Vu le ${formatDateTime(u.lastLoginAt)}` : 'Jamais connecté'}
                            {u.sessions > 1 ? `, ${u.sessions} sessions` : ''}
                          </span>
                        </td>
                        <td>
                          <Switch
                            hidden
                            label={`Licence ${ofName(name(u))}`}
                            checked={u.licensed && u.active}
                            disabled={!u.active || u.id === me.id || licence.isPending}
                            onChange={() => void flip(u)}
                          />
                        </td>
                        <td className="text-right">
                          <Menu
                            small
                            label="Gérer"
                            items={[
                              { label: 'Modifier', icon: Pencil, run: () => setEdit(u) },
                              u.active && {
                                label: u.hasPassword ? 'Envoyer un lien de mot de passe' : 'Renvoyer l’invitation',
                                icon: Send,
                                run: () => invite.mutate(u),
                              },
                              u.active && {
                                label: 'Mot de passe provisoire',
                                icon: KeyRound,
                                run: async () => {
                                  if (
                                    (await ask({
                                      title: `Réinitialiser le mot de passe ${ofName(name(u))}`,
                                      action: 'Réinitialiser',
                                      body: 'Ses sessions seront fermées et son second facteur retiré. Le mot de passe provisoire ne s’affichera qu’une fois.',
                                    })) !== null
                                  )
                                    reset.mutate(u);
                                },
                              },
                              u.sso &&
                                has('sso') && {
                                  label: 'Rompre le lien avec l’annuaire',
                                  icon: Unlink,
                                  run: async () => {
                                    if (
                                      (await ask({
                                        title: `Rompre le lien ${ofName(name(u))} avec l’annuaire`,
                                        action: 'Rompre',
                                        body: 'À sa prochaine connexion, le compte sera rapproché de nouveau par son adresse.',
                                      })) !== null
                                    )
                                      unlink.mutate(u);
                                  },
                                },
                              u.id !== me.id && {
                                label: u.active ? 'Désactiver le compte' : 'Réactiver le compte',
                                icon: u.active ? UserX : RotateCcw,
                                danger: u.active,
                                run: async () => {
                                  if (
                                    !u.active ||
                                    (await ask({
                                      title: `Désactiver ${name(u)}`,
                                      action: 'Désactiver',
                                      danger: true,
                                      body: 'La personne ne pourra plus se connecter et sa licence se libère. Ses contributions et décisions restent dans les affaires ; ses tâches ouvertes sont à réaffecter.',
                                    })) !== null
                                  )
                                    toggle.mutate(u);
                                },
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            ) : (
              <Empty title="Aucun compte ne correspond" />
            );
          }}
        </Loader>
      </Card>
      <Card title="Sessions ouvertes" count={sessions.data?.length} intro="Fermer une session oblige la personne à se reconnecter.">
        <Loader query={sessions}>
          {(rows: any[]) => (
            <Scroll>
              <table className="grille min-w-[40rem]">
                <thead>
                  <tr>
                    <th>Personne</th>
                    <th>Ouverte le</th>
                    <th>Dernière activité</th>
                    <th>Appareil</th>
                    <th className="w-24" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id}>
                      <td data-titre className="font-medium">
                        {s.person.firstName} {s.person.lastName}
                        {s.current && <span className="font-normal text-gris"> (cette session)</span>}
                      </td>
                      <td className="chiffres">{formatDateTime(s.createdAt)}</td>
                      <td className="chiffres">{formatDateTime(s.lastSeenAt)}</td>
                      <td className="text-xs text-gris">
                        {device(s.userAgent)}
                        {s.ip && <span className="chiffres block">{s.ip}</span>}
                      </td>
                      <td className="text-right">
                        {!s.current && (
                          <Button small onClick={() => close.mutate(s.id)}>
                            Fermer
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
      </Card>
      {edit && (
        <UserModal
          u={edit}
          unit={seats.data?.unitCents ?? 1500}
          onClose={() => setEdit(null)}
          onCreated={(x) => {
            setEdit(null);
            if (x.sent) toast({ tone: 'succes', text: `Invitation envoyée à ${x.email}` });
            else setSecret(x);
          }}
        />
      )}
      {secret &&
        (secret.directory ? (
          <Secret
            title={`Page de connexion ${ofName(secret.name)}`}
            value={secret.link!}
            headline="Connexion par l’annuaire"
            note="Aucun serveur d’envoi n’est réglé : transmettez cette adresse vous-même. La personne entre avec son compte d’entreprise."
            onClose={() => setSecret(null)}
          />
        ) : secret.link ? (
          <Secret
            title={`Lien d’accès ${ofName(secret.name)}`}
            value={secret.link}
            note="Aucun serveur d’envoi n’est réglé : transmettez ce lien vous-même. Il sert une fois et expire dans sept jours."
            onClose={() => setSecret(null)}
          />
        ) : (
          <Secret title={`Mot de passe provisoire ${ofName(secret.name)}`} value={secret.password!} onClose={() => setSecret(null)} />
        ))}
    </div>
  );
}
/** Règle d'accès de l'entreprise : le second facteur, au choix de chacun ou imposé, puis la connexion par l'annuaire. */
export const Authentication = () => {
  const { has } = useSession();
  return (
    <div className="space-y-5">
      <Rule />
      {has('sso') && <Sso />}
    </div>
  );
};
function Rule() {
  const { me, can } = useSession(),
    all = useApi<Record<string, any>>('/admin/reglages'),
    people = useApi<any[]>(can('admin.utilisateurs') ? '/admin/utilisateurs' : null),
    ask = useAsk(),
    on = all.data?.acces?.secondFacteur === 'obligatoire',
    concerned = (people.data ?? []).filter((u) => u.active && u.licensed && !u.sso),
    ready = concerned.filter((u) => u.secondFactor).length,
    left = concerned.length - ready;
  const act = useAct((v: 'libre' | 'obligatoire') => api.put('/admin/reglages/acces', { secondFacteur: v }), {
    done: (_r, v) => (v === 'obligatoire' ? 'Double authentification imposée' : 'Double authentification au choix de chacun'),
  });
  return (
    <Card
      title="Double authentification"
      intro="Après le mot de passe, un code à six chiffres vient du téléphone. Les comptes de l’annuaire suivent la règle de l’annuaire."
    >
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <p className="text-sm">
          {people.data && (
            <>
              {ready
                ? `${plural(ready, 'compte l’a activée', 'comptes l’ont activée')} sur ${concerned.length}. `
                : `Aucun des ${concerned.length} comptes ne l’a activée. `}
            </>
          )}
          {on
            ? left
              ? `${plural(left, 'personne la mettra', 'personnes la mettront')} en place à la prochaine page ouverte.`
              : 'Personne n’entre sans elle.'
            : 'Imposée, elle s’active avant tout autre écran.'}
        </p>
        <Switch
          label="Imposer à toute l’entreprise"
          checked={on}
          disabled={!all.data || act.isPending || me.host.demo}
          onChange={async (v) => {
            if (
              !v ||
              (await ask({
                title: 'Imposer la double authentification',
                action: 'Imposer',
                body:
                  [
                    left ? `${plural(left, 'personne devra', 'personnes devront')} l’activer avant de continuer.` : '',
                    me.secondFactor ? '' : 'Vous en faites partie : l’écran de mise en place s’ouvre aussitôt.',
                  ]
                    .filter(Boolean)
                    .join(' ') || 'Elle sera demandée à chaque nouveau compte.',
              })) !== null
            )
              act.mutate(v ? 'obligatoire' : 'libre');
          }}
        />
      </div>
      {me.host.demo && (
        <p className="mt-3 text-sm text-gris">
          Les comptes de démonstration n’ont pas de mot de passe : ce réglage prend son sens sur une installation réelle.
        </p>
      )}
    </Card>
  );
}
interface Handed {
  name: string;
  email?: string;
  password?: string;
  link?: string;
  sent?: boolean;
  directory?: boolean;
}
export function Secret({
  title,
  value,
  onClose,
  headline = 'Affiché une seule fois',
  note = 'Transmettez-le par un canal sûr. La personne le changera depuis son compte.',
}: {
  title: string;
  value: string;
  onClose(): void;
  headline?: string;
  note?: string;
}) {
  const toast = useToast();
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <Button kind="primaire" onClick={onClose}>
          J’ai noté
        </Button>
      }
    >
      <Notice tone="attention" title={headline}>
        {note}
      </Notice>
      <p className="mt-4 flex items-center gap-2">
        <code className="min-w-0 flex-1 rounded-sm bg-fond px-3 py-2 text-base break-all">{value}</code>
        <Button
          icon={Copy}
          onClick={() =>
            navigator.clipboard.writeText(value).then(
              () => toast({ tone: 'succes', text: 'Copié' }),
              () => toast({ tone: 'erreur', text: 'La copie a été refusée par le navigateur' }),
            )
          }
        >
          Copier
        </Button>
      </p>
    </Modal>
  );
}
function UserModal({ u, unit, onClose, onCreated }: { u: any; unit: number; onClose(): void; onCreated(x: Handed): void }) {
  const { refs, me } = useSession(),
    roles = useApi<any[]>('/admin/roles'),
    self = u.id === me.id,
    [v, set] = useState({
      email: u.email ?? '',
      firstName: u.firstName ?? '',
      lastName: u.lastName ?? '',
      jobTitle: u.jobTitle ?? '',
      divisionId: u.divisionId ?? '',
      activityId: u.activityId ?? '',
      roleIds: (u.roles ?? []).map((r: any) => r.id) as string[],
      licensed: true,
      invite: true,
    });
  const act = useAct(
    () => {
      const { licensed, invite, ...x } = v,
        b: any = { ...x, jobTitle: v.jobTitle || null, divisionId: v.divisionId || null, activityId: v.activityId || null };
      if (self) delete b.roleIds;
      return u.id ? api.patch<any>(`/admin/utilisateurs/${u.id}`, b) : api.post<any>('/admin/utilisateurs', { ...b, licensed, invite });
    },
    {
      done: u.id ? 'Compte modifié' : 'Compte créé',
      onDone: (r) => (u.id ? onClose() : onCreated({ name: `${v.firstName} ${v.lastName}`, email: v.email, ...r })),
    },
  );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={u.id ? 'Modifier le compte' : 'Créer un compte'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={!v.email || !v.firstName.trim() || !v.lastName.trim() || !v.roleIds.length}
            onClick={() => act.mutate()}
          >
            {u.id ? 'Enregistrer' : 'Créer le compte'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prénom">{(id) => <Input id={id} value={v.firstName} onChange={(e) => set({ ...v, firstName: e.target.value })} />}</Field>
        <Field label="Nom">{(id) => <Input id={id} value={v.lastName} onChange={(e) => set({ ...v, lastName: e.target.value })} />}</Field>
        <Field label="Adresse électronique">
          {(id) => <Input id={id} type="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} />}
        </Field>
        <Field label="Fonction" optional>
          {(id) => <Input id={id} value={v.jobTitle} onChange={(e) => set({ ...v, jobTitle: e.target.value })} />}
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
        <Field label="Activité" optional>
          {(id) => (
            <Select
              id={id}
              empty="Aucune"
              value={v.activityId}
              onChange={(e) => set({ ...v, activityId: e.target.value })}
              options={refs.activities.map((d) => [d.id, d.name])}
            />
          )}
        </Field>
        <fieldset className="sm:col-span-2" disabled={self}>
          <legend className="mb-2 text-sm font-medium">Rôles</legend>
          {self && <p className="mb-2 text-xs text-gris">Vous ne pouvez pas changer vos propres rôles.</p>}
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {(roles.data ?? []).map((r) => (
              <Checkbox
                key={r.id}
                label={r.name}
                hint={r.description}
                checked={v.roleIds.includes(r.id)}
                onChange={(e) => set({ ...v, roleIds: e.target.checked ? [...v.roleIds, r.id] : v.roleIds.filter((x) => x !== r.id) })}
              />
            ))}
          </div>
        </fieldset>
        {!u.id && (
          <fieldset className="space-y-3 border-t border-filet pt-4 sm:col-span-2">
            <legend className="sr-only">Accès</legend>
            <Checkbox
              label="Attribuer une licence"
              hint={`${cents(unit)} HT par mois. Sans licence, le compte existe mais ne peut pas ouvrir l’application.`}
              checked={v.licensed}
              onChange={(e) => set({ ...v, licensed: e.target.checked })}
            />
            <Checkbox
              label="Envoyer un lien pour choisir son mot de passe"
              hint="Sinon, un mot de passe provisoire s’affiche une fois."
              checked={v.invite}
              onChange={(e) => set({ ...v, invite: e.target.checked })}
            />
          </fieldset>
        )}
      </div>
    </Modal>
  );
}
export function Roles() {
  const q = useApi<any[]>('/admin/roles'),
    [edit, setEdit] = useState<any>(null),
    ask = useAsk(),
    origin = useAct((id: string) => api.post(`/admin/roles/${id}/origine`), { done: 'Rôle rétabli' }),
    drop = useAct((id: string) => api.del(`/admin/roles/${id}`), { done: 'Rôle supprimé' });
  return (
    <Card
      title="Rôles et permissions"
      intro="Un rôle ouvre des permissions. Pour agir sur une affaire, il faut en plus un lien avec elle : la porter, en être membre, y contribuer, ou disposer d’une portée plus large."
      actions={
        <Button kind="primaire" icon={Plus} onClick={() => setEdit({ permissions: [] })}>
          Créer un rôle
        </Button>
      }
    >
      <Loader query={q}>
        {(rows: any[]) => (
          <Scroll matrice>
            <table className="grille min-w-[54rem]">
              <thead>
                <tr>
                  <th className="w-60">Permission</th>
                  {rows.map((r) => (
                    <th key={r.id} className="w-24 px-1! text-center! align-bottom!">
                      <span className="block text-encre">{r.name}</span>
                      <span className="chiffres font-normal">{plural(r.users, 'compte')}</span>
                    </th>
                  ))}
                </tr>
                <tr>
                  <th />
                  {rows.map((r) => (
                    <th key={r.id} className="px-0! py-1! text-center!">
                      <Menu
                        small
                        kind="discret"
                        label="Gérer"
                        items={[
                          { label: 'Modifier', icon: Pencil, run: () => setEdit(r) },
                          r.system
                            ? {
                                label: 'Rétablir les droits livrés',
                                icon: RotateCcw,
                                run: async () => {
                                  if (
                                    (await ask({
                                      title: `Rétablir « ${r.name} »`,
                                      action: 'Rétablir',
                                      body: 'Les permissions reviennent à celles livrées avec l’application.',
                                    })) !== null
                                  )
                                    origin.mutate(r.id);
                                },
                              }
                            : { label: 'Supprimer', icon: Trash2, danger: true, disabled: r.users > 0, run: () => drop.mutate(r.id) },
                        ]}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              {PERMISSION_GROUPS.map((g) => (
                <tbody key={g.prefix}>
                  <tr>
                    <th colSpan={rows.length + 1} scope="colgroup" className="bg-fond text-sm! font-bold! text-encre!">
                      {g.label}
                    </th>
                  </tr>
                  {(Object.keys(PERMISSIONS) as Permission[])
                    .filter((p) => p.startsWith(g.prefix))
                    .map((p) => (
                      <tr key={p}>
                        <td className="py-1.5!">{PERMISSIONS[p]}</td>
                        {rows.map((r) => (
                          <td key={r.id} className="py-1.5! text-center">
                            {r.permissions.includes(p) ? (
                              <span className="inline-block size-2.5 rounded-full bg-accent" role="img" aria-label="Accordée" />
                            ) : (
                              <span className="sr-only">Non accordée</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              ))}
            </table>
          </Scroll>
        )}
      </Loader>
      {edit && <RoleModal r={edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}
function RoleModal({ r, onClose }: { r: any; onClose(): void }) {
  const [v, set] = useState({ name: r.name ?? '', description: r.description ?? '', permissions: [...r.permissions] as Permission[] }),
    act = useAct(() => (r.id ? api.patch(`/admin/roles/${r.id}`, v) : api.post('/admin/roles', v)), {
      done: r.id ? 'Rôle modifié' : 'Rôle créé',
      onDone: onClose,
    }),
    toggle = (p: Permission, on: boolean) => set({ ...v, permissions: on ? [...v.permissions, p] : v.permissions.filter((x) => x !== p) });
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={r.id ? `Modifier « ${r.name} »` : 'Créer un rôle'}
      footer={
        <>
          <span className="flex-1 self-center text-sm text-gris">{plural(v.permissions.length, 'permission')}</span>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 3 || !v.permissions.length} onClick={() => act.mutate()}>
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
      </div>
      <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {PERMISSION_GROUPS.map((g) => {
          const list = (Object.keys(PERMISSIONS) as Permission[]).filter((p) => p.startsWith(g.prefix));
          return (
            <fieldset key={g.prefix}>
              <legend className="mb-1.5 text-sm font-bold">{g.label}</legend>
              <div className="space-y-1.5">
                {list.map((p) => (
                  <Checkbox key={p} label={PERMISSIONS[p]} checked={v.permissions.includes(p)} onChange={(e) => toggle(p, e.target.checked)} />
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
    </Modal>
  );
}
