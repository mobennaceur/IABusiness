/** Connexion unique : l'annuaire de l'entreprise ouvre la session. Le mot de passe local ne se ferme qu'une fois cette voie éprouvée. */
import { Copy, ExternalLink, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDateTime } from '@shared/dates.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useToast } from '../lib/hooks.tsx';
import { Button, Card, Checkbox, Field, Input, Loader, Notice, Select, Switch, Tag, TagsInput } from '../ui/index.tsx';

const STEPS = [
  [
    'Déclarer l’application chez votre fournisseur',
    'Microsoft Entra, Google Workspace, Okta ou tout service conforme à OpenID Connect. Type : application web avec secret.',
  ],
  ['Autoriser l’adresse de retour', 'Copiez l’adresse ci-contre dans les adresses de redirection autorisées, sans la modifier.'],
  ['Reporter l’émetteur, l’identifiant et le secret', 'Pour Entra : https://login.microsoftonline.com/identifiant-de-votre-annuaire/v2.0'],
  [
    'Essayer avec un compte, puis fermer le mot de passe',
    'Ouvrez l’adresse de connexion dans une fenêtre privée. Gardez un administrateur connecté pendant l’essai.',
  ],
] as const;
export function Sso() {
  const q = useApi<any>('/admin/connexion-unique'),
    roles = useApi<any[]>('/admin/roles');
  return (
    <Loader query={q} lines={8}>
      {(s) => (
        <Form
          key={s.testedAt ?? 'jamais'}
          s={s}
          roles={(roles.data ?? []).filter((r) => !r.permissions.some((p: string) => p.startsWith('admin.')))}
        />
      )}
    </Loader>
  );
}
function Form({ s, roles }: { s: any; roles: any[] }) {
  const start = {
      active: !!s.active,
      issuer: s.issuer ?? '',
      clientId: s.clientId ?? '',
      secret: '',
      domains: (s.domains ?? []) as string[],
      create: !!s.create,
      roleId: s.roleId ?? '',
      licensed: !!s.licensed,
      required: !!s.required,
    },
    [v, set] = useState(start),
    toast = useToast(),
    changed = JSON.stringify(v) !== JSON.stringify(start),
    off = !s.ready;
  useEffect(() => set(start), [JSON.stringify(start)]);
  const save = useAct(() => api.put('/admin/connexion-unique', { ...v, secret: v.secret || undefined, roleId: v.roleId || null }), {
      done: v.active ? 'Connexion unique active' : 'Réglages enregistrés',
    }),
    copy = (t: string) => void navigator.clipboard.writeText(t).then(() => toast({ tone: 'succes', text: 'Adresse copiée' }));
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        {off && (
          <Notice tone="attention" title="La connexion unique ne peut pas s’activer ici">
            {s.reason}
          </Notice>
        )}
        <Card
          title="Connexion unique"
          actions={
            <>
              <Tag tone={s.active ? 'succes' : 'neutre'}>{s.active ? 'Active' : 'Coupée'}</Tag>
              <Switch label="Active" checked={v.active} disabled={off} onChange={(x) => set({ ...v, active: x, required: x && v.required })} />
            </>
          }
          intro={
            s.testedAt
              ? `Fournisseur vérifié le ${formatDateTime(s.testedAt)}.`
              : 'Vos collaborateurs entrent avec leur compte d’entreprise. L’activation vérifie d’abord que le fournisseur répond.'
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Émetteur" className="sm:col-span-2" hint="Adresse de base du fournisseur OpenID Connect.">
              {(id) => (
                <Input
                  id={id}
                  type="url"
                  disabled={off}
                  value={v.issuer}
                  placeholder="https://login.microsoftonline.com/…/v2.0"
                  onChange={(e) => set({ ...v, issuer: e.target.value })}
                />
              )}
            </Field>
            <Field label="Identifiant de l’application">
              {(id) => (
                <Input id={id} disabled={off} autoComplete="off" value={v.clientId} onChange={(e) => set({ ...v, clientId: e.target.value })} />
              )}
            </Field>
            <Field label="Secret de l’application">
              {(id) => (
                <Input
                  id={id}
                  disabled={off}
                  type="password"
                  autoComplete="new-password"
                  value={v.secret}
                  placeholder={s.hasSecret ? 'Enregistré. Saisir pour remplacer' : ''}
                  onChange={(e) => set({ ...v, secret: e.target.value })}
                />
              )}
            </Field>
            <Field
              label="Domaines de courriel acceptés"
              className="sm:col-span-2"
              hint="Un compte d’un autre domaine est refusé, même s’il existe dans l’annuaire."
            >
              {(id) => (
                <TagsInput
                  id={id}
                  value={v.domains}
                  placeholder="entreprise.fr, puis Entrée"
                  onChange={(l) => set({ ...v, domains: l.map((x) => x.trim().toLowerCase()) })}
                />
              )}
            </Field>
          </div>
        </Card>
        <Card title="Première connexion">
          <div className="space-y-4">
            <Checkbox
              label="Ouvrir un compte à la première connexion"
              hint="Sans cette option, une personne entre seulement si son compte existe déjà ici, à la même adresse."
              disabled={off}
              checked={v.create}
              onChange={() => set({ ...v, create: !v.create })}
            />
            {v.create && (
              <div className="grid gap-4 pl-6.5 sm:grid-cols-2">
                <Field label="Rôle donné">
                  {(id) => (
                    <Select
                      id={id}
                      empty="Choisir un rôle"
                      value={v.roleId}
                      onChange={(e) => set({ ...v, roleId: e.target.value })}
                      options={roles.map((r) => [r.id, r.name])}
                    />
                  )}
                </Field>
                <div className="self-end pb-1.5">
                  <Checkbox label="Attribuer une licence" checked={v.licensed} onChange={() => set({ ...v, licensed: !v.licensed })} />
                </div>
              </div>
            )}
          </div>
        </Card>
        <Card title="Mot de passe local">
          <Checkbox
            label="Fermer la connexion par mot de passe"
            hint="Les administrateurs gardent leur mot de passe : ils peuvent entrer si l’annuaire ne répond plus."
            disabled={off || !v.active}
            checked={v.required}
            onChange={() => set({ ...v, required: !v.required })}
          />
        </Card>
        <div className="flex justify-end">
          <Button kind="primaire" icon={Save} busy={save.isPending} disabled={off || !changed} onClick={() => save.mutate()}>
            Enregistrer
          </Button>
        </div>
      </div>
      <Card title="Mise en place">
        <ol className="space-y-4">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span
                className="chiffres flex size-6 shrink-0 items-center justify-center rounded-full bg-voile text-xs font-bold text-accent"
                aria-hidden
              >
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{t}</p>
                <p className="mt-0.5 text-sm break-words text-gris">{d}</p>
              </div>
            </li>
          ))}
        </ol>
        <dl className="mt-5 space-y-4 border-t border-filet pt-4">
          {[
            ['Adresse de retour', s.redirect],
            ['Adresse de connexion', s.entry],
          ]
            .map(([l, x]) => [l, off ? x.replace(/^https?:\/\/[^/]+/, 'https://votre-adresse') : x])
            .map(([l, a]) => (
              <div key={l}>
                <dt className="text-xs text-gris">{l}</dt>
                <dd className="mt-1 flex items-start gap-2">
                  <code className="min-w-0 flex-1 rounded-sm bg-fond px-2.5 py-1.5 text-xs break-all">{a}</code>
                  <Button small icon={Copy} aria-label={`Copier l’${l!.toLowerCase()}`} onClick={() => copy(a)} />
                </dd>
              </div>
            ))}
        </dl>
        <a
          className="lien mt-5 inline-flex items-center gap-1.5 text-sm"
          href="https://learn.microsoft.com/fr-fr/entra/identity-platform/v2-protocols-oidc"
          target="_blank"
          rel="noreferrer"
        >
          OpenID Connect avec Entra
          <ExternalLink size={14} aria-hidden />
        </a>
      </Card>
    </div>
  );
}
