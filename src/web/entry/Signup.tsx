import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { cents, plural } from '@shared/format.ts';
import { api, setToken } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import { Button, Checkbox, Field, Input, Notice, Skeleton } from '../ui/index.tsx';
import { EntryCard, PublicFrame, type PublicState } from './Entry.tsx';

/** Demande d'un essai en ligne. L'espace ne s'ouvre qu'une fois l'adresse confirmée par le lien reçu. */
export function Signup({ state }: { state: PublicState }) {
  const [v, set] = useState({ company: '', firstName: '', lastName: '', email: '', sector: '', accept: false }),
    [done, setDone] = useState(false),
    act = useAct(() => api.post('/inscription', { ...v, sector: v.sector || null }), { silent: true, onDone: () => setDone(true) }),
    field = (k: 'company' | 'firstName' | 'lastName' | 'email' | 'sector') => (id: string) => (
      <Input
        id={id}
        type={k === 'email' ? 'email' : 'text'}
        required={k !== 'sector'}
        autoComplete={{ company: 'organization', firstName: 'given-name', lastName: 'family-name', email: 'email', sector: 'off' }[k]}
        value={v[k]}
        onChange={(e) => set({ ...v, [k]: e.target.value })}
      />
    );
  return (
    <PublicFrame state={state} narrow>
      <EntryCard
        title="Ouvrir un essai"
        intro={
          done
            ? undefined
            : `${state.trialDays ? `${plural(state.trialDays, 'jour')}, toutes` : 'Toutes'} les fonctions, sans moyen de paiement.${state.licenceCents ? ` Ensuite ${cents(state.licenceCents)} hors taxes par utilisateur et par mois, si vous commandez.` : ''}`
        }
      >
        {done ? (
          <Notice tone="succes" title="Vérifiez votre boîte de réception">
            Un lien vient de partir vers {v.email}. Il confirme votre adresse et ouvre votre espace. Il est valable vingt-quatre heures.
          </Notice>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              act.mutate();
            }}
          >
            <Field label="Entreprise">{field('company')}</Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Prénom">{field('firstName')}</Field>
              <Field label="Nom">{field('lastName')}</Field>
            </div>
            <Field label="Adresse professionnelle">{field('email')}</Field>
            <Field label="Secteur" optional>
              {field('sector')}
            </Field>
            <Checkbox
              checked={v.accept}
              onChange={(e) => set({ ...v, accept: e.target.checked })}
              label="J’accepte les conditions d’utilisation et le traitement de ces informations pour ouvrir l’espace."
            />
            {act.error && <Notice tone="critique">{act.error.message}</Notice>}
            <Button kind="primaire" type="submit" className="w-full" busy={act.isPending} disabled={!v.accept}>
              Demander un essai
            </Button>
          </form>
        )}
        <p className="mt-4 text-sm">
          <Link to="/connexion" className="text-accent hover:underline">
            J’ai déjà un compte
          </Link>
        </p>
      </EntryCard>
    </PublicFrame>
  );
}
/** Arrivée depuis le lien : la personne choisit son mot de passe, l'espace s'ouvre et elle y entre. */
export function ConfirmSignup({ onDone }: { onDone(): void }) {
  const { jeton } = useParams(),
    go = useNavigate(),
    q = useApi<any>(`/inscription/${jeton}`, { retry: false }),
    [v, set] = useState({ next: '', again: '' }),
    act = useAct(() => api.post(`/inscription/${jeton}`, { password: v.next }), {
      silent: true,
      onDone: (r) => {
        if (r?.token) setToken(r.token);
        go('/', { replace: true });
        onDone();
      },
    });
  if (q.isPending)
    return (
      <PublicFrame narrow>
        <Skeleton lines={5} />
      </PublicFrame>
    );
  if (q.error)
    return (
      <PublicFrame narrow>
        <EntryCard title="Ce lien ne fonctionne plus">
          <Notice tone="attention">{q.error.message}</Notice>
          <p className="mt-4 text-sm">
            <Link to="/inscription" className="text-accent hover:underline">
              Refaire une demande
            </Link>
          </p>
        </EntryCard>
      </PublicFrame>
    );
  return (
    <PublicFrame narrow>
      <EntryCard
        title={`Bienvenue ${q.data.firstName}`}
        intro={`Votre adresse ${q.data.email} est confirmée. Choisissez votre mot de passe pour ouvrir l’espace de ${q.data.company}.`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            act.mutate();
          }}
        >
          <input type="hidden" autoComplete="username" value={q.data.email} readOnly />
          <Field label="Mot de passe" hint="Douze caractères au moins. Une phrase se retient mieux qu’une suite de signes.">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                required
                autoFocus
                value={v.next}
                onChange={(e) => set({ ...v, next: e.target.value })}
              />
            )}
          </Field>
          <Field label="Mot de passe, une seconde fois" error={v.again && v.again !== v.next ? 'Les deux saisies diffèrent.' : null}>
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                required
                value={v.again}
                onChange={(e) => set({ ...v, again: e.target.value })}
              />
            )}
          </Field>
          {act.error && <Notice tone="critique">{act.error.message}</Notice>}
          <Button kind="primaire" type="submit" className="w-full" busy={act.isPending} disabled={v.next.length < 12 || v.next !== v.again}>
            {act.isPending ? 'Ouverture de votre espace' : 'Ouvrir mon espace'}
          </Button>
        </form>
      </EntryCard>
    </PublicFrame>
  );
}
