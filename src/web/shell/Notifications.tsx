import { AlertTriangle, Bell, Bot, CalendarClock, CheckCheck, CreditCard, Inbox, ListChecks, MessageSquareText, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { formatDateTime } from '@shared/dates.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import { Button, Count, cx, useFloat } from '../ui/index.tsx';

const KIND: [RegExp, LucideIcon, string][] = [
  [/valid|approb/, CheckCheck, 'text-accent'],
  [/tache|relance|contribution/, ListChecks, 'text-bleu-fonce'],
  [/retard|alerte|risque|blocage/, AlertTriangle, 'text-attention-texte'],
  [/echeance|jalon|remise/, CalendarClock, 'text-attention-texte'],
  [/reception/, Inbox, 'text-bleu-fonce'],
  [/agent|analyse/, Bot, 'text-accent'],
  [/factur|abonnement/, CreditCard, 'text-succes'],
];
export function Notifications({ count }: { count: number }) {
  const [open, set] = useState(false),
    box = useFloat(open, () => set(false)),
    go = useNavigate(),
    q = useApi<any[]>(open ? '/notifications' : null),
    read = useAct((ids?: string[]) => api.post('/notifications/lecture', ids ? { ids } : {}), { refresh: ['/notifications'], silent: true });
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={count ? `Notifications, ${count} non lues` : 'Notifications'}
        aria-expanded={open}
        onClick={() => set(!open)}
        className="relative inline-flex size-9 items-center justify-center rounded-sm text-encre hover:bg-fond"
      >
        <Bell size={18} strokeWidth={1.8} aria-hidden />
        <span className="absolute -top-0.5 -right-0.5">
          <Count value={count} tone="marque" />
        </span>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1.5 w-[min(26rem,calc(100vw-1.5rem))] rounded-md bg-white shadow-flottant max-sm:fixed max-sm:inset-x-3 max-sm:w-auto">
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
            <h2>Notifications</h2>
            {count > 0 && (
              <Button small kind="discret" onClick={() => read.mutate(undefined)}>
                Tout marquer comme lu
              </Button>
            )}
          </div>
          <ul className="max-h-[62vh] overflow-y-auto pb-2">
            {(q.data ?? []).map((n) => {
              const [, Icon, tone] = KIND.find(([r]) => r.test(n.kind)) ?? [null, MessageSquareText, 'text-gris'];
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => {
                      read.mutate([n.id]);
                      set(false);
                      if (n.link) go(n.link);
                    }}
                    className={cx('flex w-full gap-3 px-5 py-2.5 text-left hover:bg-fond', !n.readAt && 'bg-voile/60')}
                  >
                    <Icon size={16} strokeWidth={1.9} className={cx('mt-0.5 shrink-0', tone)} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cx('block text-sm', !n.readAt && 'font-medium')}>{n.title}</span>
                      {n.body && <span className="block text-xs text-gris">{n.body}</span>}
                      <span className="chiffres mt-0.5 block text-xs text-gris-clair">
                        {formatDateTime(n.createdAt)}
                        {n.client ? `, ${n.client}` : ''}
                      </span>
                    </span>
                    {!n.readAt && (
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-bleu">
                        <span className="sr-only">Non lue</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
            {q.data && !q.data.length && <li className="px-5 py-4 text-sm text-gris">Aucune notification.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
