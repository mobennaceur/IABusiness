/** Mise en place du second facteur : mot de passe, code QR, vérification, codes de secours. Sert au profil et à l'entrée d'un compte à qui l'entreprise l'impose. */
import { useState } from 'react';
import { renderSVG } from 'uqr';
import { api } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { Button, Field, Input, Notice } from '../ui/index.tsx';
import { EntryCard, PublicFrame } from './Entry.tsx';

interface Calls {
  prepare(password: string): Promise<any>;
  confirm(code: string): Promise<any>;
}
const FIRM: Calls = {
  prepare: (password) => api.post('/moi/second-facteur', { password }),
  confirm: (code) => api.post('/moi/second-facteur/confirmation', { code }),
};
export function SecondFactorSteps({
  onDone,
  onCancel,
  cancel,
  calls = FIRM,
}: {
  onDone(): void;
  onCancel(): void;
  cancel: string;
  /** Appels d'un compte d'exploitation, à la place de ceux d'une entreprise. */ calls?: Calls;
}) {
  const [password, setPassword] = useState(''),
    [code, setCode] = useState(''),
    [s, setS] = useState<{ secret: string; uri: string } | null>(null),
    [codes, setCodes] = useState<string[] | null>(null);
  const start = useAct(() => calls.prepare(password), { silent: true, onDone: setS }),
    confirm = useAct(() => calls.confirm(code), { silent: true, onDone: (r) => setCodes(r.codes) });
  if (codes)
    return (
      <div>
        <Notice tone="attention" title="Codes de secours, affichés une seule fois">
          Chacun remplace une fois le code de votre application, par exemple si vous perdez votre téléphone.
        </Notice>
        <ul className="chiffres mt-4 grid grid-cols-2 gap-2 font-medium">
          {codes.map((c) => (
            <li key={c} className="rounded-sm bg-fond px-3 py-1.5 text-center text-base">
              {c}
            </li>
          ))}
        </ul>
        <div className="mt-6 flex justify-end">
          <Button kind="primaire" onClick={onDone}>
            J’ai noté mes codes
          </Button>
        </div>
      </div>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (s) confirm.mutate();
        else start.mutate();
      }}
    >
      {s ? (
        <div className="grid items-center gap-5 sm:grid-cols-[11rem_1fr]">
          <div
            role="img"
            aria-label="Code QR à lire avec l’application"
            className="mx-auto w-44"
            dangerouslySetInnerHTML={{ __html: renderSVG(s.uri, { border: 1 }) }}
          />
          <div className="space-y-4">
            <p className="text-sm">
              Lisez ce code avec votre application, ou saisissez la clé :{' '}
              <code className="mt-1 block rounded-sm bg-fond px-2.5 py-1.5 text-sm break-all">{s.secret.match(/.{1,4}/g)!.join(' ')}</code>
            </p>
            <Field label="Code à six chiffres" error={confirm.error?.message}>
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={7}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              )}
            </Field>
          </div>
        </div>
      ) : (
        <Field label="Votre mot de passe" hint="Pour confirmer que c’est bien vous." error={start.error?.message}>
          {(id) => (
            <Input id={id} type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          )}
        </Field>
      )}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button onClick={onCancel}>{cancel}</Button>
        {s ? (
          <Button type="submit" kind="primaire" busy={confirm.isPending} disabled={code.replace(/\s/g, '').length !== 6}>
            Vérifier et activer
          </Button>
        ) : (
          <Button type="submit" kind="primaire" busy={start.isPending} disabled={!password}>
            Continuer
          </Button>
        )}
      </div>
    </form>
  );
}
/** Page d'entrée d'un compte à qui l'entreprise impose un second facteur. */
export const Enrol = ({ name, onDone, onLeave }: { name: string; onDone(): void; onLeave(): void }) => (
  <PublicFrame narrow>
    <EntryCard
      title={`Protégez votre compte, ${name}`}
      intro="Votre entreprise demande une double authentification. Après le mot de passe, un code à six chiffres vient de votre téléphone, avec Microsoft Authenticator, Google Authenticator ou 1Password."
    >
      <SecondFactorSteps onDone={onDone} onCancel={onLeave} cancel="Se déconnecter" />
    </EntryCard>
  </PublicFrame>
);
