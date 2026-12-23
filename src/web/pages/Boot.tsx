import { useState } from 'react';
import { Button } from '../ui/index.tsx';
import { Mark } from '../shell/Mark.tsx';

/** Préparation du moteur local. Le jeu de démonstration est joué par l'API elle-même : cela prend quelques secondes à la première ouverture. */
export function Boot({ percent, step, error, busy }: { percent: number; step: string; error: string | null; /** La base est tenue par un autre onglet : l'effacer n'aurait pas de sens. */ busy: boolean }) {
  const [sure, setSure] = useState(false), wipe = () => { const go = () => location.reload(); for (const n of ['/pglite/bidops-1']) { const r = indexedDB.deleteDatabase(n); r.onsuccess = go; r.onerror = go; r.onblocked = go; } };
  return <main className="sur-nuit flex min-h-dvh items-center justify-center bg-nuit px-6 text-white">
    <div className="w-full max-w-md">
      <Mark size={44} />
      <h1 className="mt-5 text-2xl">BidOps</h1>
      {error ? <div role="alert">{!busy && <p className="mt-3 text-brume">L’application n’a pas pu démarrer dans ce navigateur.</p>}<p className="mt-2 rounded-sm bg-white/10 px-3 py-2 text-sm">{error}</p>
        {sure && <p className="mt-4 text-sm font-semibold">Les affaires, documents et chiffrages créés dans ce navigateur seront perdus. Le jeu de démonstration sera reconstruit.</p>}
        <div className="mt-4 flex flex-wrap gap-2"><Button kind="nuit" onClick={() => location.reload()}>Réessayer</Button>{!busy && (sure ? <Button kind="danger" onClick={wipe}>Effacer définitivement</Button> : <Button kind="nuit" onClick={() => setSure(true)}>Effacer les données locales</Button>)}</div></div> : <>
        <p className="mt-2 text-brume" role="status">{step}</p>
        <div className="mt-4 h-3 overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Préparation"><svg viewBox="0 0 300 12" preserveAspectRatio="none" className="h-full w-full">{Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${i * 25} 0h18l6 6-6 6h-18l6-6z`} fill={(i + 1) / 12 <= percent / 100 + 0.02 ? 'var(--color-brume)' : 'rgb(255 255 255 / 0.12)'} />)}</svg></div>
        <p className="mt-4 text-xs text-brume/80">Première ouverture : le jeu de démonstration est construit dans votre navigateur. Les ouvertures suivantes prennent deux à trois secondes.</p>
      </>}
    </div>
  </main>;
}
