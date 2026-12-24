/** Comptes ouverts depuis l'annuaire de l'entreprise : on choisit les personnes, leur rôle et leur rattachement, puis chacune reçoit son invitation. */
import { Copy, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession, useToast } from '../lib/hooks.tsx';
import { Button, Checkbox, Drawer, Field, Loader, Notice, SearchBox, Select, Tag } from '../ui/index.tsx';

export function DirectoryDrawer({ id, onClose }: { id: string; onClose(): void }) {
  const { refs } = useSession(),
    toast = useToast(),
    q = useApi<any[]>(`/connecteurs/${id}/annuaire`, { retry: false, staleTime: 60_000 }),
    roles = useApi<any[]>('/admin/roles'),
    [w, setW] = useState(''),
    [pick, setPick] = useState<string[]>([]),
    [v, set] = useState({ roleId: '', divisionId: '', activityId: '', licensed: true }),
    [out, setOut] = useState<any>(null);
  const open = useAct(
    () =>
      api.post<any>(`/connecteurs/${id}/annuaire`, {
        people: (q.data ?? [])
          .filter((p) => pick.includes(p.id))
          .map((p) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, email: p.email, jobTitle: p.jobTitle })),
        roleIds: [v.roleId],
        divisionId: v.divisionId || null,
        activityId: v.activityId || null,
        licensed: v.licensed,
      }),
    {
      done: (r) => plural(r.created.length, 'compte ouvert', 'comptes ouverts'),
      onDone: (r) => {
        setOut(r);
        setPick([]);
      },
    },
  );
  const text = (o: any) =>
    o.created
      .filter((c: any) => c.link)
      .map((c: any) => `${c.email} : ${c.link}`)
      .join('\n');
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      label="Comptes depuis l’annuaire"
      title="Ouvrir des comptes depuis l’annuaire"
      footer={
        out ? (
          <Button kind="primaire" onClick={onClose}>
            Terminer
          </Button>
        ) : (
          <>
            <span className="mr-auto self-center text-sm text-gris">{plural(pick.length, 'personne choisie', 'personnes choisies')}</span>
            <Button onClick={onClose}>Annuler</Button>
            <Button kind="primaire" icon={UserPlus} busy={open.isPending} disabled={!pick.length || !v.roleId} onClick={() => open.mutate()}>
              Ouvrir les comptes
            </Button>
          </>
        )
      }
    >
      {out ? (
        <div className="space-y-4">
          {out.created.length > 0 && (
            <Notice
              tone="succes"
              title={plural(out.created.length, 'compte ouvert', 'comptes ouverts')}
              actions={
                text(out) ? (
                  <Button
                    small
                    icon={Copy}
                    onClick={() => void navigator.clipboard.writeText(text(out)).then(() => toast({ tone: 'succes', text: 'Liens copiés' }))}
                  >
                    Copier les liens
                  </Button>
                ) : undefined
              }
            >
              {text(out)
                ? 'L’envoi de courriels n’est pas réglé : transmettez à chacun son lien d’activation.'
                : 'Chaque personne reçoit un courriel pour activer son compte.'}
            </Notice>
          )}
          {out.left.length > 0 && (
            <Notice tone="attention" title={plural(out.left.length, 'personne laissée de côté', 'personnes laissées de côté')}>
              <ul className="space-y-1">
                {out.left.map((l: any) => (
                  <li key={l.email}>
                    {l.email} : {l.message}
                  </li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
      ) : (
        <Loader query={q} lines={8}>
          {(people: any[]) => {
            const list = people.filter((p) =>
                `${p.firstName} ${p.lastName} ${p.email} ${p.jobTitle ?? ''} ${p.department ?? ''}`.toLowerCase().includes(w.toLowerCase()),
              ),
              free = list.filter((p) => !p.account);
            return (
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Rôle">
                    {(i) => (
                      <Select
                        id={i}
                        empty="Choisir un rôle"
                        value={v.roleId}
                        onChange={(e) => set({ ...v, roleId: e.target.value })}
                        options={(roles.data ?? []).map((r) => [r.id, r.name])}
                      />
                    )}
                  </Field>
                  <Field label="Division" optional>
                    {(i) => (
                      <Select
                        id={i}
                        empty="Aucune"
                        value={v.divisionId}
                        onChange={(e) => set({ ...v, divisionId: e.target.value })}
                        options={refs.divisions.map((d) => [d.id, d.name])}
                      />
                    )}
                  </Field>
                  <Field label="Activité" optional>
                    {(i) => (
                      <Select
                        id={i}
                        empty="Aucune"
                        value={v.activityId}
                        onChange={(e) => set({ ...v, activityId: e.target.value })}
                        options={refs.activities.map((a) => [a.id, a.name])}
                      />
                    )}
                  </Field>
                  <div className="self-end pb-1.5">
                    <Checkbox
                      label="Attribuer une licence"
                      hint="Sans licence, le compte ne sert qu’à consulter ses notifications."
                      checked={v.licensed}
                      onChange={() => set({ ...v, licensed: !v.licensed })}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SearchBox value={w} onChange={setW} placeholder="Nom, courriel ou service" className="w-72 max-w-full" />
                  {free.length > 0 && (
                    <Button small onClick={() => setPick(free.every((p) => pick.includes(p.id)) ? [] : free.map((p) => p.id))}>
                      {free.every((p) => pick.includes(p.id)) ? 'Tout décocher' : `Choisir les ${free.length}`}
                    </Button>
                  )}
                </div>
                <ul className="liste">
                  {list.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 border-b border-filet py-2.5">
                      <Checkbox
                        className="min-w-0 flex-1"
                        disabled={!!p.account}
                        checked={pick.includes(p.id)}
                        onChange={() => setPick(pick.includes(p.id) ? pick.filter((x) => x !== p.id) : [...pick, p.id])}
                        label={
                          <span className="font-medium">
                            {p.firstName} {p.lastName}
                          </span>
                        }
                        hint={[p.jobTitle, p.department, p.email].filter(Boolean).join(', ')}
                      />
                      {p.account && <Tag tone={p.account.active ? 'succes' : 'neutre'}>{p.account.active ? 'A un compte' : 'Compte fermé'}</Tag>}
                    </li>
                  ))}
                </ul>
                {!list.length && <p className="text-sm text-gris">Personne ne correspond.</p>}
              </div>
            );
          }}
        </Loader>
      )}
    </Drawer>
  );
}
