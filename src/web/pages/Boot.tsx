import { useState } from 'react';
import { Mark } from '../shell/Mark.tsx';
import { DATABASE } from '../../hosts/browser/protocol.ts';
import { Button } from '../ui/index.tsx';

/** Préparation du moteur local. Le jeu de démonstration est joué par l'API elle-même : cela prend quelques secondes à la première ouverture. */
export function Boot({
  percent,
  step,
  error,
  busy,
}: {
  percent: number;
  step: string;
  error: string | null;
  /** La base est tenue par un autre onglet : l'effacer n'aurait pas de sens. */ busy: boolean;
}) {
  const [sure, setSure] = useState(false),
    wipe = () => {
      const go = () => location.reload();
      const r = indexedDB.deleteDatabase(`/pglite/${DATABASE}`);
      r.onsuccess = go;
      r.onerror = go;
      r.onblocked = go;
    };
  return (
    <main className="flex min-h-dvh items-center justify-center bg-page px-6">
      <div className="carte w-full max-w-md px-8 py-9">
        <span className="flex items-center gap-3">
          <Mark size={40} />
          <h1 className="text-2xl text-marque">Adjugo</h1>
        </span>
        {error ? (
          <div role="alert">
            {!busy && <p className="mt-4 text-gris">L’application n’a pas pu démarrer dans ce navigateur.</p>}
            <p className="mt-3 rounded-md bg-critique-fond px-3.5 py-2.5 text-sm">
              {!busy && step !== 'Démarrage' ? `Arrêt à l’étape « ${step} ». ${error}` : error}
            </p>
            {!busy && (
              <p className="mt-3 text-sm text-pretty text-gris">
                Adjugo est prévu pour un ordinateur, avec une version récente de Chrome, Edge, Firefox ou Safari.
              </p>
            )}
            {sure && (
              <p className="mt-4 text-sm font-medium">
                Les affaires, documents et chiffrages créés dans ce navigateur seront perdus. Le jeu de démonstration sera reconstruit.
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <Button kind="primaire" onClick={() => location.reload()}>
                Réessayer
              </Button>
              {!busy &&
                (sure ? (
                  <Button kind="danger" onClick={wipe}>
                    Effacer définitivement
                  </Button>
                ) : (
                  <Button onClick={() => setSure(true)}>Effacer les données locales</Button>
                ))}
            </div>
          </div>
        ) : (
          <>
            <p className="mt-5 flex justify-between gap-4 text-sm" role="status">
              <span className="truncate">{step}</span>
              <span className="chiffres text-gris">{Math.round(percent)} %</span>
            </p>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-pilule"
              role="progressbar"
              aria-valuenow={Math.round(percent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Préparation"
            >
              <span className="block h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-5 text-xs text-pretty text-gris">
              À la première ouverture, puis quand la démonstration a vieilli, l’application s’installe dans votre navigateur et joue les affaires
              fictives avec ses propres traitements. Comptez vingt à trente secondes. Les autres ouvertures en prennent deux à quatre.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
