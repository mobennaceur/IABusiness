/** Démonstration gardée par ce navigateur : dire qu'elle a vieilli, la reconstruire avec l'accord de la personne. */
import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { formatDay } from '@shared/dates.ts';
import type { PublicState } from '../entry/Entry.tsx';
import { platform, setToken, wipeLocal } from '../lib/api.ts';
import { useApi, useToast } from '../lib/hooks.tsx';
import { forgetOrigin } from '../shell/origin.ts';
import { Button, Notice, useAsk } from '../ui/index.tsx';

/** Efface la base de ce navigateur et en reconstruit une neuve. Rien ne part sans confirmation. La page se recharge aussitôt la base effacée : l'écran de préparation prend le relais. */
export function useRebuild(): { run(): Promise<void>; busy: boolean } {
  const ask = useAsk(),
    toast = useToast(),
    [busy, set] = useState(false);
  return {
    busy,
    async run() {
      if (
        (await ask({
          title: 'Repartir d’une démonstration neuve',
          action: 'Effacer et recommencer',
          danger: true,
          body: 'Vos affaires, vos réglages et vos changements dans ce navigateur sont effacés. Le jeu fictif est reconstruit à la date du jour, en une vingtaine de secondes.',
        })) === null
      )
        return;
      set(true);
      try {
        await wipeLocal();
        setToken(null);
        platform.setToken(null);
        forgetOrigin();
        location.hash = '#/';
        location.reload();
      } catch (e: any) {
        set(false);
        toast({ tone: 'erreur', text: e.message });
      }
    },
  };
}
export function AgedDemo({ className }: { className?: string }) {
  const state = useApi<PublicState>('/etat', { staleTime: Infinity }).data,
    d = state?.demo,
    again = useRebuild(),
    older = d?.version !== state?.version;
  if (!d?.aged) return null;
  return (
    <Notice
      tone="attention"
      className={className}
      title={older ? 'Cette démonstration vient d’une version antérieure' : `Cette démonstration date du ${formatDay(d.on, 'plein')}`}
      actions={
        <Button small icon={RotateCcw} busy={again.busy} onClick={() => void again.run()}>
          Reconstruire
        </Button>
      }
    >
      {older
        ? 'Ses données ne montrent pas les dernières évolutions de l’application.'
        : 'Ses échéances ont été posées ce jour-là et vieillissent avec elle.'}{' '}
      La reconstruire la remet à ce jour et efface ce que vous avez enregistré dans ce navigateur.
    </Notice>
  );
}
