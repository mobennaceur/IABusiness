import { ArrowRight, Check, ClipboardPlus, Lock, Pencil, RotateCcw, ScanSearch, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { AUDIT_AXES, RECO_STATUSES, SEVERITIES, type AuditAxis, type RecoStatus, type Severity } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { running, useAct, useApi } from '../lib/hooks.tsx';
import { Button, Card, Checkbox, cx, Empty, Field, Loader, Modal, Notice, Section, Segmented, Filter, Tag, Textarea, useAsk } from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { OriginTag } from './Brief.tsx';
import { EngineModal } from './Engine.tsx';

const SEV: Record<Severity, 'critique' | 'attention' | 'neutre'> = { bloquante: 'critique', majeure: 'attention', mineure: 'neutre' },
  RECO: Record<RecoStatus, 'attention' | 'info' | 'neutre' | 'succes'> = {
    ouverte: 'attention',
    acceptee: 'info',
    modifiee: 'info',
    refusee: 'neutre',
    traitee: 'succes',
  };
export const scoreTone = (n: number) => (n >= 80 ? 'var(--color-succes)' : n >= 60 ? 'var(--color-attention-texte)' : 'var(--color-critique)');
const word = (n: number) =>
  n >= 85
    ? 'Prêt pour le chiffrage final'
    : n >= 70
      ? 'Corrections ciblées attendues'
      : n >= 50
        ? 'À consolider avant le chiffrage'
        : 'Réponse à reprendre';
export function Audit() {
  const { a, base, can, jobs, open } = useAffair(),
    q = useApi<any>(`${base}/audits`),
    [launch, setLaunch] = useState(false),
    [p, setP] = useSearchParams(),
    g = (k: string) => p.get(k) ?? '',
    set = (k: string, v: string) =>
      setP(
        (x) => {
          if (v) x.set(k, v);
          else x.delete(k);
          return x;
        },
        { replace: true },
      ),
    job = running(jobs, 'audit'),
    early = ['qualification', 'analyse'].includes(a.stage),
    stale = a.gates?.find((x: any) => x.key === 'audit_a_jour' && !x.ok);
  const start = useAct((engine: string) => api.post(`${base}/audits`, { engine }), { done: 'Audit lancé', onDone: () => setLaunch(false) }),
    close = useAct((id: string) => api.post<any>(`${base}/audits/${id}/cloture`), { done: (r) => `Audit clos, score ${r.score}` });
  return (
    <Wrap className="space-y-5">
      <Loader query={q}>
        {({ audits, findings, live }) => {
          const last = audits[0];
          if (!last)
            return (
              <Empty
                icon={ScanSearch}
                title={job ? 'Audit en cours' : 'Le dossier n’a pas encore été audité'}
                action={
                  !job &&
                  can('audit.lancer') &&
                  open &&
                  !early && (
                    <Button kind="primaire" icon={ScanSearch} onClick={() => setLaunch(true)}>
                      Lancer l’audit
                    </Button>
                  )
                }
              >
                {early && 'Il se lance quand les contributions sont rédigées. '}L’audit précède le prix final. Il confronte chaque contribution au
                dossier du client : chiffres, délais, contraintes, exigences couvertes, critères notés, formulations interchangeables.
              </Empty>
            );
          const undecided = findings.filter((f: any) => f.status === 'ouverte'),
            blocking = findings.filter((f: any) => f.severity === 'bloquante' && ['ouverte', 'acceptee', 'modifiee'].includes(f.status)),
            closed = last.status === 'clos',
            shown = findings.filter(
              (f: any) =>
                (!g('axe') || f.axis === g('axe')) &&
                (!g('gravite') || f.severity === g('gravite')) &&
                (g('etat') === 'tout' || (g('etat') ? f.status === g('etat') : closed || (f.status !== 'refusee' && f.status !== 'traitee'))),
            );
          return (
            <>
              <Card as="div">
                <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[17rem_minmax(0,1fr)_auto]">
                  <div>
                    <p className="text-sm text-gris">Maturité de la réponse</p>
                    <p className="chiffres mt-1 text-[3.25rem] leading-none font-bold" style={{ color: scoreTone(live?.score ?? last.score) }}>
                      {Math.round(live?.score ?? last.score)}
                      <span className="text-lg font-medium text-gris"> sur 100</span>
                    </p>
                    <p className="mt-1.5 font-medium">{word(live?.score ?? last.score)}</p>
                    <p className="mt-1 text-xs text-gris">
                      Audit {last.number} du {formatDay(last.finishedAt ?? last.createdAt)},{' '}
                      {last.engine === 'regles' || !last.model ? 'moteur de règles' : `règles et Claude (${last.model})`}
                      {live && Math.round(live.score) !== Math.round(last.score) ? `. Score initial ${Math.round(last.score)}` : ''}
                    </p>
                  </div>
                  <ul className="grid content-start gap-x-8 gap-y-3 sm:grid-cols-2">
                    {(Object.keys(AUDIT_AXES) as AuditAxis[]).map((k) => {
                      const v = Math.round((live?.axes ?? last.axes)[k] ?? 0);
                      return (
                        <li key={k}>
                          <button
                            type="button"
                            aria-pressed={g('axe') === k}
                            onClick={() => set('axe', g('axe') === k ? '' : k)}
                            className={cx('w-full rounded-sm px-2 py-1 text-left hover:bg-fond', g('axe') === k && 'bg-voile')}
                          >
                            <span className="flex items-baseline justify-between text-sm">
                              <span className="font-medium">{AUDIT_AXES[k].label}</span>
                              <span className="chiffres font-bold">{v}</span>
                            </span>
                            <span className="mt-1 block h-1.5 rounded-full bg-voile">
                              <span
                                className="block h-full rounded-full transition-[width] duration-500"
                                style={{ width: `${v}%`, background: scoreTone(v) }}
                              />
                            </span>
                            <span className="mt-0.5 block text-[11px] text-gris">Poids {AUDIT_AXES[k].weight} %</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex flex-col items-stretch gap-2">
                    {can('audit.lancer') && open && (
                      <Button icon={ScanSearch} busy={!!job} onClick={() => setLaunch(true)}>
                        Relancer l’audit
                      </Button>
                    )}
                    {can('audit.lancer') && !closed && last.status === 'termine' && (
                      <Button
                        kind={!undecided.length && !blocking.length ? 'primaire' : 'secondaire'}
                        icon={Lock}
                        busy={close.isPending}
                        disabled={!!undecided.length || !!blocking.length}
                        onClick={() => close.mutate(last.id)}
                      >
                        Clore l’audit
                      </Button>
                    )}
                    {!closed && (undecided.length > 0 || blocking.length > 0) && (
                      <p className="max-w-48 text-xs text-gris">
                        {undecided.length
                          ? `${plural(undecided.length, 'recommandation')} à décider avant de clore.`
                          : `${plural(blocking.length, 'anomalie bloquante', 'anomalies bloquantes')} à lever avant de clore.`}
                      </p>
                    )}
                    {closed && a.next === 'chiffrage' && (
                      <Button to={`${base}/chiffrage`} icon={ArrowRight}>
                        Ouvrir le chiffrage
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
              {last.stats?.repli && (
                <Notice tone="attention" title="Audit fait par les règles">
                  {last.stats.repli}
                </Notice>
              )}
              {closed &&
                (stale ? (
                  <Notice tone="attention" title="L’audit clos ne couvre plus tout le dossier">
                    {stale.detail}. Relancez-le pour contrôler ces textes avant la remise.
                  </Notice>
                ) : (
                  <Notice tone="succes" title={`Audit clos le ${formatDay(last.closedAt)}`}>
                    Toute contribution validée après cette date demande un nouvel audit.
                  </Notice>
                ))}
              <Section
                title="Recommandations"
                count={shown.length}
                actions={
                  <>
                    <Filter
                      aria-label="Gravité"
                      empty="Toutes les gravités"
                      value={g('gravite')}
                      onChange={(e) => set('gravite', e.target.value)}
                      options={SEVERITIES}
                    />
                    <Filter
                      aria-label="Suivi"
                      empty={closed ? 'Toutes' : 'Restant à traiter'}
                      value={g('etat')}
                      onChange={(e) => set('etat', e.target.value)}
                      options={{ ...RECO_STATUSES, tout: 'Toutes' }}
                    />
                  </>
                }
              >
                {shown.length ? (
                  <ul className="liste">
                    {shown.map((f: any) => (
                      <Finding key={f.id} f={f} audit={last} locked={closed || !can('audit.decider')} />
                    ))}
                  </ul>
                ) : (
                  <Empty title={findings.length ? 'Aucune recommandation ne correspond à ce filtre' : 'Aucune anomalie relevée'} />
                )}
              </Section>
              {audits.length > 1 && (
                <Section title="Audits précédents">
                  <ul className="flex flex-wrap gap-4 text-sm">
                    {audits.slice(1).map((x: any) => (
                      <li key={x.id}>
                        <span className="font-medium">Audit {x.number}</span>{' '}
                        <span className="chiffres text-gris">
                          {formatDay(x.createdAt)}, score {Math.round(x.score ?? 0)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
            </>
          );
        }}
      </Loader>
      {launch && (
        <EngineModal
          title="Lancer un audit qualité"
          action="Auditer le dossier"
          busy={start.isPending}
          onClose={() => setLaunch(false)}
          onRun={(e) => start.mutate(e)}
          what={{
            claude:
              'Les contrôles déterministes s’exécutent d’abord. Claude relit ensuite les contributions face au dossier : cohérence de fond, promesses non tenables, passages sans preuve. Chaque remarque cite le passage visé.',
            regles:
              'Contrôles déterministes : quantités et délais contradictoires, contraintes du client enfreintes, exigences obligatoires sans réponse, critères notés oubliés, formulations génériques, passages répétés entre contributions.',
          }}
        />
      )}
    </Wrap>
  );
}
function Finding({ f, audit, locked }: { f: any; audit: any; locked: boolean }) {
  const { base, can } = useAffair(),
    ask = useAsk(),
    chief = can('affaire.deroger'),
    hard = f.severity === 'bloquante',
    [open, set] = useState<null | 'accepter' | 'refuser'>(null),
    act = useAct((b: any) => api.post<any>(`${base}/audits/${audit.id}/recommandations/${f.id}`, b), {
      done: (r, b) =>
        r?.asked
          ? 'Demande transmise à la direction'
          : (
              {
                acceptee: 'Recommandation acceptée',
                modifiee: 'Recommandation acceptée avec modification',
                refusee: 'Recommandation refusée',
                traitee: 'Anomalie marquée comme traitée',
                ouverte: 'Décision annulée',
              } as any
            )[b.status],
      onDone: () => set(null),
    });
  return (
    <li className="grid gap-x-6 gap-y-3 border-b border-filet py-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div>
        <p className="flex flex-wrap items-center gap-1.5">
          <Tag tone={SEV[f.severity as Severity]}>{SEVERITIES[f.severity as Severity]}</Tag>
          <span className="text-xs text-gris">{AUDIT_AXES[f.axis as AuditAxis].label}</span>
          <OriginTag origin={f.origin} />
        </p>
        <h3 className="mt-1.5 max-w-[80ch]">{f.problem}</h3>
        <p className="text-xs text-gris">{f.objectLabel}</p>
        {f.passage && <blockquote className="mt-2 max-w-[80ch] rounded-sm bg-fond px-3 py-2 text-sm">« {f.passage} »</blockquote>}
        <p className="mt-2 max-w-[80ch] text-sm">
          <span className="font-medium">Proposition.</span> {f.decisionText ?? f.suggestion}
        </p>
        {f.rationale && <p className="mt-1 max-w-[80ch] text-xs text-gris">{f.rationale}</p>}
        {f.decisionNote && (
          <p className="mt-2 text-sm">
            <span className="font-medium">{f.status === 'ouverte' ? 'En attente d’une direction.' : 'Motif.'}</span> {f.decisionNote}
          </p>
        )}
      </div>
      <div className="flex flex-col items-start gap-1.5">
        <Tag tone={RECO[f.status as RecoStatus]}>{RECO_STATUSES[f.status as RecoStatus]}</Tag>
        {f.decider && (
          <span className="text-xs text-gris">
            {f.decider.firstName} {f.decider.lastName}, {formatDay(f.decidedAt, 'court')}
          </span>
        )}
        {f.taskId && (
          <Link className="lien text-sm" to={`${base}/taches?tache=${f.taskId}`}>
            Tâche {f.taskCode}
          </Link>
        )}
        {!locked && f.status === 'ouverte' && (
          <div className="flex flex-wrap gap-1.5">
            <Button small icon={Check} onClick={() => set('accepter')}>
              Accepter
            </Button>
            <Button small icon={X} onClick={() => set('refuser')}>
              {hard && !chief ? 'Demander un refus' : 'Refuser'}
            </Button>
          </div>
        )}
        {!locked && ['acceptee', 'modifiee'].includes(f.status) && (
          <Button
            small
            kind="primaire"
            icon={Check}
            busy={act.isPending}
            onClick={async () => {
              const note =
                hard && chief
                  ? await ask({
                      title: 'Lever l’anomalie bloquante',
                      action: 'Marquer comme traitée',
                      body: 'Le contrôle est rejoué sur la version en cours. S’il relève encore l’anomalie, votre justification permet de la lever, et elle reste inscrite au journal.',
                      reason: { label: 'Justification, si l’anomalie subsiste', min: 0, hint: 'Huit caractères au moins si elle doit compter.' },
                    })
                  : '';
              if (note !== null) act.mutate({ status: 'traitee', ...(note ? { note } : {}) });
            }}
          >
            Marquer comme traitée
          </Button>
        )}
        {!locked && f.status !== 'ouverte' && (
          <Button small kind="discret" icon={RotateCcw} onClick={() => act.mutate({ status: 'ouverte' })}>
            Revenir sur la décision
          </Button>
        )}
      </div>
      {open && <Decide f={f} mode={open} busy={act.isPending} onClose={() => set(null)} onSend={(b) => act.mutate(b)} />}
    </li>
  );
}
function Decide({ f, mode, busy, onClose, onSend }: { f: any; mode: 'accepter' | 'refuser'; busy: boolean; onClose(): void; onSend(b: any): void }) {
  const { base, can } = useAffair(),
    up = f.severity === 'bloquante' && !can('affaire.deroger'),
    [how, setHow] = useState<'telle' | 'modifiee'>('telle'),
    [text, setText] = useState(f.suggestion as string),
    [note, setNote] = useState(''),
    [task, setTask] = useState(true),
    ai = useApi<any>('/ia/etat'),
    again = useAct(() => api.post<any>(`${base}/reformulation`, { text: f.passage, remark: f.problem }), {
      onDone: (r) => {
        setText(r.text ?? r.content ?? text);
        setHow('modifiee');
      },
    });
  if (mode === 'refuser')
    return (
      <Modal
        open
        onClose={onClose}
        title={up ? 'Demander le refus à une direction' : 'Refuser la recommandation'}
        footer={
          <>
            <Button onClick={onClose}>Annuler</Button>
            <Button
              kind={up ? 'primaire' : 'danger'}
              busy={busy}
              disabled={note.trim().length < 8}
              onClick={() => onSend({ status: 'refusee', note, ...(up ? { ask: true } : {}) })}
            >
              {up ? 'Transmettre la demande' : 'Refuser'}
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm">{f.problem}</p>
        <Field
          label="Justification"
          hint={
            up
              ? 'Le refus d’une anomalie bloquante relève d’une direction. Elle reçoit votre justification et décide.'
              : f.severity === 'bloquante'
                ? 'Conservée avec la recommandation et au journal de l’affaire.'
                : 'Conservée avec la recommandation.'
          }
        >
          {(id) => <Textarea id={id} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </Modal>
    );
  return (
    <Modal
      open
      onClose={onClose}
      title="Accepter la recommandation"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={busy}
            disabled={how === 'modifiee' && text.trim().length < 5}
            onClick={() =>
              onSend({
                status: how === 'telle' ? 'acceptee' : 'modifiee',
                ...(how === 'modifiee' ? { text } : {}),
                ...(note ? { note } : {}),
                createTask: task,
              })
            }
          >
            Accepter
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm">{f.problem}</p>
      <Segmented
        label="Suite à donner"
        value={how}
        onChange={(v) => setHow(v)}
        options={[
          ['telle', 'Telle quelle'],
          [
            'modifiee',
            <>
              <Pencil size={13} aria-hidden />
              Avec modification
            </>,
          ],
        ]}
      />
      <div className="mt-3 space-y-3">
        {how === 'modifiee' ? (
          <Field label="Correction attendue">{(id) => <Textarea id={id} rows={4} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        ) : (
          <p className="rounded-sm bg-fond px-3 py-2 text-sm">{f.suggestion}</p>
        )}
        {ai.data?.ready && f.passage && (
          <Button small icon={Sparkles} busy={again.isPending} onClick={() => again.mutate()}>
            Proposer une réécriture du passage
          </Button>
        )}
        <Checkbox
          label={
            <span className="inline-flex items-center gap-1.5">
              <ClipboardPlus size={14} aria-hidden />
              Créer la tâche de correction
            </span>
          }
          hint="Confiée au responsable de la contribution visée, avant l’audit suivant."
          checked={task}
          onChange={(e) => setTask(e.target.checked)}
        />
        <Field label="Commentaire" optional>
          {(id) => <Textarea id={id} className="min-h-12" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}
