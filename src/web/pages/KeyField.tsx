import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.ts';
import { useAct, useSession } from '../lib/hooks.tsx';
import { Button, Field, Input, Notice } from '../ui/index.tsx';

/** Clé d'API Claude. En version navigateur, elle reste en mémoire et disparaît à la fermeture. Sur un serveur, elle vient de l'environnement. */
export function KeyField({ status }: { status: any }) {
  const { me } = useSession(),
    [key, set] = useState(''),
    act = useAct((k: string | null) => api.put('/ia/cle', { key: k }), {
      done: (_r, k) => (k ? 'Clé enregistrée pour cette session' : 'Clé effacée'),
      refresh: ['/ia', '/admin/ia'],
      onDone: () => set(''),
    });
  if (me.host.mode === 'serveur')
    return (
      <Notice tone="attention" title="Claude n’est pas disponible">
        {status?.reason ?? 'La clé d’API se renseigne sur le serveur, dans la variable ANTHROPIC_API_KEY.'}
      </Notice>
    );
  if (status?.ready)
    return (
      <Notice
        tone="succes"
        title="Claude est prêt"
        actions={
          <Button small onClick={() => act.mutate(null)}>
            Effacer la clé
          </Button>
        }
      >
        La clé est gardée en mémoire dans ce navigateur, le temps de la session.
      </Notice>
    );
  return (
    <div className="rounded-md bg-fond px-4 py-3">
      <p className="text-sm">{status?.reason}</p>
      <form
        className="mt-3 grid items-start gap-x-2 sm:grid-cols-[minmax(0,1fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) act.mutate(key.trim());
        }}
      >
        <Field
          label="Clé d’API Claude"
          hint="Gardée en mémoire seulement : jamais écrite, effacée à la fermeture du navigateur. Les appels partent vers api.anthropic.com et sont facturés sur ce compte."
        >
          {(id) => <Input id={id} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => set(e.target.value)} />}
        </Field>
        <Button type="submit" icon={KeyRound} busy={act.isPending} disabled={key.trim().length < 20} className="max-sm:mt-3 sm:mt-6">
          Utiliser
        </Button>
      </form>
    </div>
  );
}
