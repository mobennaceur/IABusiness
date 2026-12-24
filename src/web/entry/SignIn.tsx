import { Building2, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, setToken } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import { Button, Field, Input, Notice, Skeleton } from '../ui/index.tsx';
import { EntryCard, PublicFrame, type PublicState } from './Entry.tsx';

/** Connexion par mot de passe, code de vérification, choix de l'entreprise, ou annuaire de l'entreprise. */
export function SignIn({ state, onDone }: { state: PublicState; onDone(): void }) {
  const { slug } = useParams(),
    [p] = useSearchParams(),
    [v, set] = useState({ email: '', password: '', code: '' }),
    [tenant, setTenant] = useState<string | undefined>(),
    [choices, setChoices] = useState<{ id: string; name: string }[] | null>(null),
    [second, setSecond] = useState(false),
    firm = useApi<any>(slug ? `/session/entreprises/${encodeURIComponent(slug)}` : null, { retry: false }),
    [company, setCompany] = useState(false);
  const enter = useAct(
    (t: string | undefined) =>
      api.post('/session', { email: v.email, password: v.password, ...(t ? { tenant: t } : {}), ...(v.code ? { code: v.code } : {}) }),
    {
      silent: true,
      onDone: (r, t) => {
        if (r?.choose) {
          setChoices(r.choose);
          return;
        }
        if (r?.secondFactor) {
          setTenant(t);
          setSecond(true);
          return;
        }
        if (r?.token) setToken(r.token);
        onDone();
      },
    },
  );
  const away =
      p.get('erreur') ??
      (p.get('motif') === 'licence' ? 'Aucune licence n’est attribuée à votre compte. Demandez-la à l’administrateur de votre entreprise.' : null),
    viaDirectory = (enter.error as any)?.code === 'connexion_unique' ? (enter.error as any).details?.tenant : null;
  return (
    <PublicFrame state={state} narrow>
      <EntryCard
        title={firm.data ? firm.data.tenant : 'Se connecter'}
        intro={firm.data ? 'Accès réservé aux personnes de cette entreprise.' : undefined}
      >
        {away && (
          <Notice tone="critique" className="mb-4">
            {away}
          </Notice>
        )}
        {slug && firm.error && (
          <Notice tone="attention" className="mb-4">
            Cette entreprise n’a pas ouvert la connexion par annuaire.
          </Notice>
        )}
        {choices ? (
          <div>
            <p className="mb-3 text-sm">Votre adresse ouvre plusieurs entreprises. Laquelle ?</p>
            <div className="space-y-2">
              {choices.map((c) => (
                <Button
                  key={c.id}
                  icon={Building2}
                  className="w-full justify-start!"
                  onClick={() => {
                    setChoices(null);
                    enter.mutate(c.id);
                  }}
                >
                  {c.name}
                </Button>
              ))}
            </div>
          </div>
        ) : company ? (
          <Company onBack={() => setCompany(false)} />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              enter.mutate(tenant);
            }}
          >
            {firm.data && (
              <>
                <Unique slug={firm.data.slug} name={firm.data.tenant} />
                <p className="text-center text-xs text-gris">ou avec un mot de passe</p>
              </>
            )}
            {second ? (
              <Field label="Code de vérification" hint="Six chiffres de votre application, ou un code de secours.">
                {(id) => (
                  <Input
                    id={id}
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    autoFocus
                    required
                    value={v.code}
                    onChange={(e) => set({ ...v, code: e.target.value })}
                  />
                )}
              </Field>
            ) : (
              <>
                <Field label="Adresse électronique">
                  {(id) => (
                    <Input
                      id={id}
                      type="email"
                      autoComplete="username"
                      required
                      value={v.email}
                      onChange={(e) => set({ ...v, email: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Mot de passe">
                  {(id) => (
                    <Input
                      id={id}
                      type="password"
                      autoComplete="current-password"
                      required
                      value={v.password}
                      onChange={(e) => set({ ...v, password: e.target.value })}
                    />
                  )}
                </Field>
              </>
            )}
            {enter.error && (
              <Notice tone="critique" actions={viaDirectory && <Unique slug={viaDirectory} name="" small />}>
                {enter.error.message}
              </Notice>
            )}
            <Button kind="primaire" type="submit" busy={enter.isPending} className="w-full">
              {second ? 'Vérifier le code' : 'Se connecter'}
            </Button>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              {second ? (
                <button
                  type="button"
                  className="text-accent hover:underline"
                  onClick={() => {
                    setSecond(false);
                    set({ ...v, code: '' });
                  }}
                >
                  Changer de compte
                </button>
              ) : (
                <>
                  <Link to="/oubli" className="text-accent hover:underline">
                    Mot de passe oublié
                  </Link>
                  {!slug && (
                    <button type="button" className="text-accent hover:underline" onClick={() => setCompany(true)}>
                      Connexion par l’annuaire de l’entreprise
                    </button>
                  )}
                </>
              )}
            </div>
          </form>
        )}
      </EntryCard>
      {!state.initialised && (
        <Notice className="mt-4" title="Première installation">
          Aucun compte n’existe encore. Le premier compte d’exploitation se crée avec les variables ADJUGO_ADMIN_EMAIL et ADJUGO_ADMIN_PASSWORD, au
          démarrage du serveur.
        </Notice>
      )}
    </PublicFrame>
  );
}
function Unique({ slug, name, small }: { slug: string; name: string; small?: boolean }) {
  const go = useAct(() => api.post('/session/unique', { tenant: slug }), {
    onDone: (r) => {
      location.href = r.url;
    },
  });
  return (
    <Button small={small} icon={KeyRound} busy={go.isPending} className={small ? '' : 'w-full'} onClick={() => go.mutate()}>
      {name ? `Continuer avec l’annuaire de ${name}` : 'Passer par l’annuaire'}
    </Button>
  );
}
function Company({ onBack }: { onBack(): void }) {
  const [slug, set] = useState(''),
    go = useAct(() => api.post('/session/unique', { tenant: slug.trim().toLowerCase() }), {
      silent: true,
      onDone: (r) => {
        location.href = r.url;
      },
    });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        go.mutate();
      }}
    >
      <Field label="Adresse courte de l’entreprise" hint="Donnée par votre administrateur, par exemple « orvelane ».">
        {(id) => <Input id={id} autoFocus required value={slug} onChange={(e) => set(e.target.value)} />}
      </Field>
      {go.error && <Notice tone="critique">{go.error.message}</Notice>}
      <Button kind="primaire" type="submit" busy={go.isPending} className="w-full">
        Continuer
      </Button>
      <button type="button" className="text-sm text-accent hover:underline" onClick={onBack}>
        Revenir au mot de passe
      </button>
    </form>
  );
}
export function Forgot({ state }: { state: PublicState }) {
  const [email, set] = useState(''),
    [sent, setSent] = useState<boolean | null>(null),
    act = useAct(() => api.post('/session/oubli', { email }), { onDone: (r) => setSent(!!r?.sent) });
  return (
    <PublicFrame state={state} narrow>
      <EntryCard title="Mot de passe oublié">
        {sent === null ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              act.mutate();
            }}
          >
            <Field label="Adresse électronique" hint="Si un compte existe, un lien valable une heure lui est envoyé.">
              {(id) => <Input id={id} type="email" required autoFocus value={email} onChange={(e) => set(e.target.value)} />}
            </Field>
            <Button kind="primaire" type="submit" busy={act.isPending} className="w-full">
              Recevoir un lien
            </Button>
          </form>
        ) : sent ? (
          <Notice tone="succes" title="Vérifiez votre boîte de réception">
            Le lien arrive en quelques minutes si l’adresse correspond à un compte.
          </Notice>
        ) : (
          <Notice tone="attention" title="Aucun envoi de courriel n’est configuré">
            Demandez un nouveau lien à l’administrateur de votre entreprise.
          </Notice>
        )}
        <p className="mt-4 text-sm">
          <Link to="/connexion" className="text-accent hover:underline">
            Revenir à la connexion
          </Link>
        </p>
      </EntryCard>
    </PublicFrame>
  );
}
/** Invitation ou réinitialisation : la personne choisit son mot de passe et entre. */
export function Choose({ onDone }: { onDone(): void }) {
  const { jeton } = useParams(),
    go = useNavigate(),
    l = useApi<any>(`/session/liens/${jeton}`, { retry: false }),
    [v, set] = useState({ next: '', again: '', code: '' }),
    act = useAct(() => api.post(`/session/liens/${jeton}`, { password: v.next, ...(v.code.trim() ? { code: v.code } : {}) }), {
      silent: true,
      onDone: (r) => {
        if (r?.token) setToken(r.token);
        go('/', { replace: true });
        onDone();
      },
    });
  if (l.isPending)
    return (
      <PublicFrame narrow>
        <Skeleton lines={5} />
      </PublicFrame>
    );
  if (l.error)
    return (
      <PublicFrame narrow>
        <EntryCard title={(l.error as any).code === 'lien' ? 'Ce lien ne fonctionne plus' : 'Accès fermé pour l’instant'}>
          <Notice
            tone="attention"
            actions={(l.error as any).code === 'connexion_unique' && <Unique slug={(l.error as any).details?.tenant} name="" small />}
          >
            {l.error.message}
          </Notice>
          <p className="mt-4 text-sm">
            <Link to="/connexion" className="text-accent hover:underline">
              Aller à la connexion
            </Link>
          </p>
        </EntryCard>
      </PublicFrame>
    );
  const invited = l.data.kind === 'invitation';
  return (
    <PublicFrame narrow>
      <EntryCard
        title={invited ? `Bienvenue ${l.data.firstName}` : 'Nouveau mot de passe'}
        intro={
          invited
            ? `${l.data.tenant} vous ouvre un accès, avec l’adresse ${l.data.email}. Choisissez votre mot de passe.`
            : `Compte ${l.data.email}, ${l.data.tenant}.`
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            act.mutate();
          }}
        >
          <input type="hidden" autoComplete="username" value={l.data.email} readOnly />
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
          {l.data.secondFactor && (
            <Field label="Code de vérification" hint="Six chiffres de votre application, ou un code de secours.">
              {(id) => <Input id={id} autoComplete="one-time-code" required value={v.code} onChange={(e) => set({ ...v, code: e.target.value })} />}
            </Field>
          )}
          {act.error && <Notice tone="critique">{act.error.message}</Notice>}
          <Button
            kind="primaire"
            type="submit"
            className="w-full"
            busy={act.isPending}
            disabled={v.next.length < 12 || v.next !== v.again || (l.data.secondFactor && !v.code.trim())}
          >
            Enregistrer et entrer
          </Button>
        </form>
      </EntryCard>
    </PublicFrame>
  );
}
/** Première connexion avec un mot de passe attribué par quelqu'un d'autre : rien ne s'ouvre avant qu'il soit remplacé. */
export function FirstPassword({ name, onDone, onLeave }: { name: string; onDone(): void; onLeave(): void }) {
  const [v, set] = useState({ current: '', next: '', again: '' }),
    act = useAct(() => api.put('/moi/mot-de-passe', { current: v.current, next: v.next }), { silent: true, onDone });
  return (
    <PublicFrame narrow>
      <EntryCard
        title="Choisissez votre mot de passe"
        intro={`Bonjour ${name}. Votre mot de passe actuel a été attribué par un administrateur : remplacez-le pour entrer.`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            act.mutate();
          }}
        >
          <Field label="Mot de passe provisoire">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="current-password"
                required
                value={v.current}
                onChange={(e) => set({ ...v, current: e.target.value })}
              />
            )}
          </Field>
          <Field label="Nouveau mot de passe" hint="Douze caractères au moins.">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                required
                value={v.next}
                onChange={(e) => set({ ...v, next: e.target.value })}
              />
            )}
          </Field>
          <Field label="Nouveau mot de passe, une seconde fois" error={v.again && v.again !== v.next ? 'Les deux saisies diffèrent.' : null}>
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button onClick={onLeave}>Se déconnecter</Button>
            <Button kind="primaire" type="submit" busy={act.isPending} disabled={!v.current || v.next.length < 12 || v.again !== v.next}>
              Enregistrer et entrer
            </Button>
          </div>
        </form>
      </EntryCard>
    </PublicFrame>
  );
}
