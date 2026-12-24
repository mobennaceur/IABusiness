import { Check, Undo2, X } from 'lucide-react';
import { KNOWLEDGE_KINDS, type KnowledgeKind } from '@shared/domain.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import { KIND_TONE } from '../pages/Knowledge.tsx';
import { Button, cx, Loader, Section, Tag, useAsk } from '../ui/index.tsx';
import { useAffair } from './Affair.tsx';
import { OriginTag } from './Brief.tsx';

const same = (a: string, b: string) => a.replace(/[.…:\s]+$/, '').toLowerCase() === b.replace(/[.…:\s]+$/, '').toLowerCase();
const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** Enseignements d'affaires comparables : ce qui rapproche, ce qui limite, et la décision de l'équipe. */
export function Lessons() {
  const { base, can } = useAffair(),
    ask = useAsk(),
    q = useApi<any[]>(`${base}/connaissance`),
    act = useAct(
      (x: { id: string; decision: string; reason?: string }) =>
        api.post(`${base}/connaissance/${x.id}`, { decision: x.decision, ...(x.reason ? { reason: x.reason } : {}) }),
      {
        done: (_r, x) =>
          x.decision === 'retenue' ? 'Enseignement retenu pour cette affaire' : x.decision === 'ecartee' ? 'Enseignement écarté' : 'Décision annulée',
      },
    ),
    edit = can('analyse.revoir') || can('affaire.modifier');
  return (
    <Loader query={q} lines={3}>
      {(rows: any[]) => {
        if (!rows.length) return null;
        const groups = [...Map.groupBy(rows, (u) => `${u.sourceLabel}|${u.fit.reasons.join()}|${u.fit.limits.join()}`).values()];
        return (
          <Section
            title="Enseignements d’affaires comparables"
            count={rows.length}
            intro="Proposés à la fin de l’analyse selon la nature de l’offre, le secteur, les technologies et les sujets traités."
          >
            {groups.map((list) => {
              const u0 = list[0]!;
              return (
                <div key={u0.id} className="mb-5 last:mb-0">
                  <div className="pb-1">
                    <p className="text-sm font-bold">{u0.sourceLabel}</p>
                    <p className="max-w-[86ch] text-xs text-gris">
                      {cap(u0.fit.reasons.join(', '))}.{u0.fit.limits.length > 0 && ` À relativiser : ${u0.fit.limits.join(', ')}.`}
                    </p>
                    {u0.fit.by === 'claude' && (
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-gris">
                        <OriginTag origin="claude" />
                        rapprochement rédigé par Claude, à apprécier
                      </p>
                    )}
                  </div>
                  <ul className="liste">
                    {list.map((u) => (
                      <li
                        key={u.id}
                        className={cx(
                          'grid gap-x-6 gap-y-1.5 border-b border-filet py-2.5 md:grid-cols-[minmax(0,1fr)_auto]',
                          u.decision === 'ecartee' && 'text-gris',
                        )}
                      >
                        <div>
                          <p className="max-w-[76ch] text-sm">
                            <span className={cx('font-medium', u.decision === 'ecartee' && 'line-through decoration-gris-clair')}>
                              {same(u.title, u.body) || u.title.endsWith('…') ? u.body : u.title}
                            </span>
                            {!same(u.title, u.body) &&
                              !u.title.endsWith('…') &&
                              ` ${u.body.startsWith(u.title) ? u.body.slice(u.title.length).replace(/^[.:\s]+/, '') : u.body}`}
                          </p>
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gris">
                            <Tag tone={KIND_TONE[u.kind as KnowledgeKind]}>{KNOWLEDGE_KINDS[u.kind as KnowledgeKind]}</Tag>
                            {u.reason && <span>Écarté : {u.reason}</span>}
                          </p>
                        </div>
                        {edit && (
                          <div className="flex items-start gap-1.5">
                            {u.decision === 'suggeree' ? (
                              <>
                                <Button small icon={Check} onClick={() => act.mutate({ id: u.id, decision: 'retenue' })}>
                                  Retenir
                                </Button>
                                <Button
                                  small
                                  kind="discret"
                                  icon={X}
                                  onClick={async () => {
                                    const reason = await ask({
                                      title: 'Écarter cet enseignement',
                                      action: 'Écarter',
                                      reason: { label: 'Pourquoi ne s’applique-t-il pas ?' },
                                    });
                                    if (reason) act.mutate({ id: u.id, decision: 'ecartee', reason });
                                  }}
                                >
                                  Écarter
                                </Button>
                              </>
                            ) : (
                              <span className="flex items-center gap-1">
                                <Tag tone={u.decision === 'retenue' ? 'succes' : 'neutre'}>{u.decision === 'retenue' ? 'Retenu' : 'Écarté'}</Tag>
                                <Button small kind="discret" icon={Undo2} onClick={() => act.mutate({ id: u.id, decision: 'suggeree' })}>
                                  Annuler
                                </Button>
                              </span>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </Section>
        );
      }}
    </Loader>
  );
}
