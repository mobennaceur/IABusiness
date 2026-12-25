/** Pages ouvertes sans compte : connexion, invitation, mot de passe oublié, inscription, espace de démonstration. */
import type { ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { Wordmark } from '../shell/Mark.tsx';
import { cx, OnCard } from '../ui/index.tsx';
import { DemoEntry } from './Demo.tsx';
import { Choose, Forgot, SignIn } from './SignIn.tsx';
import { ConfirmSignup, Signup } from './Signup.tsx';

export interface PublicState {
  mode: 'navigateur' | 'serveur';
  version: string;
  showcase: boolean;
  /** Démonstration gardée par ce navigateur. */ demo: { on: string | null; version: string | null; aged: boolean } | null;
  signup: boolean;
  initialised: boolean;
  licenceCents: number | null;
  trialDays: number | null;
  mail: boolean;
  accounts: any[];
}
export function Entry({ state, onDone }: { state: PublicState; onDone(): void }) {
  const local = state.mode === 'navigateur';
  return (
    <Routes>
      <Route path="connexion/:slug?" element={<SignIn state={state} onDone={onDone} />} />
      <Route path="oubli" element={<Forgot state={state} />} />
      <Route path="invitation/:jeton" element={<Choose onDone={onDone} />} />
      <Route path="mot-de-passe/:jeton" element={<Choose onDone={onDone} />} />
      <Route path="inscription" element={state.signup ? <Signup state={state} /> : <Navigate to="/connexion" replace />} />
      <Route path="inscription/:jeton" element={<ConfirmSignup onDone={onDone} />} />
      {state.showcase && <Route path="decouvrir" element={<DemoEntry state={state} onDone={onDone} />} />}
      <Route path="*" element={local && state.showcase ? <DemoEntry state={state} onDone={onDone} /> : <SignIn state={state} onDone={onDone} />} />
    </Routes>
  );
}
/** Cadre public : l'en-tête de l'application, sans la barre latérale. */
export function PublicFrame({ state, children, narrow }: { state?: PublicState; children: ReactNode; narrow?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <header className="flex h-14 shrink-0 items-center justify-between bg-white px-4 shadow-[0_1px_4px_rgb(28_27_43/0.07)] sm:px-6">
        <Link to="/" aria-label="Adjugo, accueil">
          <Wordmark />
        </Link>
        <nav aria-label="Accès" className="flex items-center gap-1 text-sm">
          {state?.showcase && state.mode === 'serveur' && (
            <Link to="/decouvrir" className="rounded-sm px-3 py-1.5 text-gris hover:text-encre">
              Démonstration
            </Link>
          )}
          {state?.signup && (
            <Link to="/inscription" className="rounded-sm px-3 py-1.5 text-gris hover:text-encre">
              Ouvrir un essai
            </Link>
          )}
          {state?.mode === 'serveur' && (
            <Link to="/connexion" className="rounded-sm px-3 py-1.5 font-medium text-accent hover:bg-voile">
              Se connecter
            </Link>
          )}
        </nav>
      </header>
      <main
        id="contenu"
        tabIndex={-1}
        className={cx('mx-auto w-full flex-1 px-4 py-8 outline-none sm:px-6', narrow ? 'flex max-w-md flex-col justify-center' : 'max-w-6xl')}
      >
        {children}
      </main>
      <footer className="px-6 pb-5 text-center text-xs text-gris">Adjugo{state ? `, version ${state.version}` : ''}</footer>
    </div>
  );
}
export const EntryCard = ({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) => (
  <section className="carte px-6 py-6 sm:px-8 sm:py-7">
    <OnCard>
      <h1>{title}</h1>
      {intro && <p className="mt-1.5 text-sm text-pretty text-gris">{intro}</p>}
      <div className="mt-5">{children}</div>
    </OnCard>
  </section>
);
