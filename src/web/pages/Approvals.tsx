import { Check, CircleDashed, CornerUpLeft, Undo2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { businessDaysBetween, countdown, dayOf, formatDateTime, today } from '@shared/dates.ts';
import { APPROVAL_OBJECTS, APPROVAL_STATUSES, SERVICE_TYPES, type ApprovalStatus } from '@shared/domain.ts';
import { euros, pct, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import { Body, Button, cx, Empty, Loader, PageHeader, Segmented, Tag, useAsk } from '../ui/index.tsx';

const TONE: Record<ApprovalStatus, 'attention' | 'succes' | 'critique' | 'neutre'> = {
  en_cours: 'attention',
  approuve: 'succes',
  refuse: 'critique',
  a_corriger: 'attention',
  annule: 'neutre',
};
const TAB = { chiffrage: 'chiffrage', staffing: 'staffing', proposition: 'proposition', etape: 'synthese' } as const;
const OPEN: Record<string, string> = { chiffrage: 'le chiffrage', staffing: 'la shortlist', proposition: 'la proposition', etape: 'l’affaire' },
  FREED: Record<string, string> = {
    chiffrage: 'le chiffrage redevient modifiable',
    staffing: 'la shortlist redevient modifiable',
    proposition: 'la proposition redevient modifiable',
    etape: 'l’étape attend une nouvelle demande',
  };
const name = (p: any) => (p ? `${p.firstName} ${p.lastName}` : '');
export function Approvals() {
  const [p, setP] = useSearchParams(),
    target = p.get('demande'),
    view = (p.get('vue') as 'a_decider') || 'a_decider',
    q = useApi<any[]>(`/validations?vue=${view}`),
    other = useApi<any[]>(target && q.data && !q.data.some((a) => a.id === target) ? '/validations?vue=traitees' : null),
    extra = other.data?.find((a) => a.id === target);
  return (
    <>
      <PageHeader
        title="Validations"
        intro="Chaque circuit est choisi par des règles : montant, marge, risque, type d’offre. Personne n’approuve sa propre demande."
      >
        <Segmented
          label="Demandes"
          value={view}
          onChange={(v) => setP({ vue: v }, { replace: true })}
          options={[
            ['a_decider', 'À décider'],
            ['demandees', 'Mes demandes'],
            ['traitees', 'Décidées par moi'],
          ]}
        />
      </PageHeader>
      <Body className="max-w-[96rem]">
        <Loader query={q}>
          {(rows: any[]) =>
            rows.length || extra ? (
              <ul className="space-y-6">
                {[...(extra ? [extra] : []), ...rows].map((a) => (
                  <li key={a.id}>
                    <Approval a={a} focus={a.id === target} showAffair />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty
                icon={Check}
                title={
                  view === 'a_decider'
                    ? 'Aucune décision en attente'
                    : view === 'demandees'
                      ? 'Vous n’avez soumis aucune demande'
                      : 'Vous n’avez encore rien décidé'
                }
              >
                {view === 'a_decider'
                  ? 'Vous serez prévenu dès qu’un chiffrage, une shortlist, une proposition ou une étape vous sera soumis.'
                  : undefined}
              </Empty>
            )
          }
        </Loader>
      </Body>
    </>
  );
}
/** Une demande : ce qui est soumis, pourquoi ce circuit, qui a décidé quoi, et la décision à prendre. */
export function Approval({
  a,
  focus,
  showAffair,
  canWithdraw,
}: {
  a: any;
  focus?: boolean;
  showAffair?: boolean;
  /** Droit de retirer la demande sans l'avoir faite. */ canWithdraw?: boolean;
}) {
  const { me } = useSession(),
    ask = useAsk(),
    box = useRef<HTMLElement>(null),
    mine = a.steps.find((s: any) => s.status === 'a_decider' && s.approverIds.includes(me.id)),
    url = `/affaires/${a.affair.id}/${TAB[a.objectType as 'chiffrage']}${a.objectType === 'chiffrage' ? `?version=${a.objectId}` : ''}`;
  const act = useAct((b: { decision: string; comment?: string }) => api.post(`/validations/${mine.id}/decision`, b), {
    done: (_r, b) => (b.decision === 'approuve' ? 'Demande approuvée' : b.decision === 'refuse' ? 'Demande refusée' : 'Correction demandée'),
  });
  const undo = useAct((reason: string) => api.post(`/affaires/${a.affair.id}/validations/${a.id}/retrait`, { reason }), {
      done: () => 'Demande retirée',
    }),
    own = a.status === 'en_cours' && (a.requester?.id === me.id || canWithdraw);
  useEffect(() => {
    if (focus) box.current?.scrollIntoView({ block: 'start' });
  }, [focus]);
  const no = async (decision: 'refuse' | 'a_corriger') => {
    const comment = await ask({
      title: decision === 'refuse' ? 'Refuser la demande' : 'Demander une correction',
      action: decision === 'refuse' ? 'Refuser' : 'Demander la correction',
      danger: decision === 'refuse',
      reason: { label: 'Motif', hint: 'Transmis au demandeur, conservé dans l’historique.' },
    });
    if (comment) act.mutate({ decision, comment });
  };
  return (
    <article ref={box} className={cx('rounded-md border bg-white', focus ? 'border-accent' : 'border-filet')}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 lg:px-5">
        <div className="min-w-0">
          <p className="text-xs text-gris">
            {APPROVAL_OBJECTS[a.objectType as 'chiffrage']}, circuit « {a.policyName} »
          </p>
          <h2 className="mt-0.5">
            {showAffair ? (
              <Link to={`/affaires/${a.affair.id}/synthese`} className="hover:text-accent hover:underline">
                {a.affair.name}
              </Link>
            ) : (
              a.context.resume
            )}
          </h2>
          <p className="mt-0.5 text-sm text-gris">
            {showAffair && `${a.affair.client}, ${SERVICE_TYPES[a.affair.serviceType as 'mco'].toLowerCase()}, remise ${countdown(a.affair.dueAt)}. `}
            Soumis par {name(a.requester)} le {formatDateTime(a.startedAt)}
          </p>
        </div>
        <Tag tone={TONE[a.status as 'en_cours']}>{APPROVAL_STATUSES[a.status as 'en_cours']}</Tag>
      </header>
      <div className="grid gap-x-8 gap-y-4 px-4 py-4 lg:grid-cols-[18rem_minmax(0,1fr)] lg:px-5">
        <div>
          {showAffair && a.context.amount ? <p className="chiffres text-2xl font-bold">{euros(a.context.amount)}</p> : null}
          <dl className="mt-1 space-y-1 text-sm">
            {showAffair && (
              <div>
                <dt className="sr-only">Objet</dt>
                <dd>{String(a.context.resume).replace(`${euros(a.context.amount)}, `, '')}</dd>
              </div>
            )}
            {a.context.marginRate !== undefined && a.context.marginRate !== null && (
              <div className="flex gap-2">
                <dt className="text-gris">Marge</dt>
                <dd className="chiffres font-medium">{pct(a.context.marginRate, 1)}</dd>
              </div>
            )}
            {a.context.riskLevel && (
              <div className="flex gap-2">
                <dt className="text-gris">Risque</dt>
                <dd className="font-medium">{({ faible: 'faible', moyen: 'moyen', eleve: 'élevé' } as any)[a.context.riskLevel]}</dd>
              </div>
            )}
            <div>
              <dt className="text-gris">Pourquoi ce circuit</dt>
              <dd>{(a.context.motifs ?? []).join(' ; ')}</dd>
            </div>
          </dl>
          <Link to={url} className="lien mt-2 inline-block text-sm font-medium">
            Ouvrir {OPEN[a.objectType]}
          </Link>
        </div>
        <ol>
          {a.steps.map((s: any, i: number) => {
            const done = ['approuve', 'refuse', 'a_corriger'].includes(s.status),
              live = s.status === 'a_decider',
              wait = live && s.openedAt ? businessDaysBetween(dayOf(s.openedAt), today()) : 0,
              Icon = s.status === 'approuve' ? Check : s.status === 'refuse' ? X : s.status === 'a_corriger' ? CornerUpLeft : CircleDashed;
            return (
              <li key={s.id} className="relative flex gap-3 pb-3 last:pb-0">
                {i < a.steps.length - 1 && <span aria-hidden className="absolute top-6 bottom-0 left-[11px] w-px bg-filet" />}
                <span
                  className={cx(
                    'z-1 flex size-6 shrink-0 items-center justify-center rounded-full',
                    s.status === 'approuve'
                      ? 'bg-succes text-white'
                      : s.status === 'refuse'
                        ? 'bg-critique text-white'
                        : s.status === 'a_corriger'
                          ? 'bg-attention text-white'
                          : live
                            ? 'bg-accent text-white'
                            : 'bg-voile text-gris',
                  )}
                >
                  <Icon size={13} strokeWidth={2.5} aria-hidden />
                </span>
                <div className="min-w-0 text-sm">
                  <p className={cx('font-medium', s.status === 'sans_objet' && 'text-gris line-through')}>{s.label}</p>
                  <p className="text-xs text-gris">
                    {done
                      ? `${name(s.decidedBy)}, ${formatDateTime(s.decidedAt)}`
                      : s.status === 'sans_objet'
                        ? 'Sans objet'
                        : `${(s.approvers ?? []).map(name).join(' ou ')}${live ? (wait ? `, saisi il y a ${plural(wait, 'jour ouvré', 'jours ouvrés')}` : ', saisi aujourd’hui') : ', après l’étape précédente'}`}
                  </p>
                  {s.comment && <p className="mt-0.5 max-w-[70ch]">« {s.comment} »</p>}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      {mine && a.status === 'en_cours' && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-filet bg-fond px-4 py-3 lg:px-5">
          <p className="flex-1 text-sm">Votre décision est attendue sur « {mine.label} ».</p>
          <Button kind="danger" icon={X} disabled={act.isPending} onClick={() => no('refuse')}>
            Refuser
          </Button>
          <Button icon={CornerUpLeft} disabled={act.isPending} onClick={() => no('a_corriger')}>
            Demander une correction
          </Button>
          <Button
            kind="primaire"
            icon={Check}
            busy={act.isPending}
            onClick={async () => {
              const comment = await ask({
                title: 'Approuver la demande',
                action: 'Approuver',
                body: `Vous approuvez ${a.context.resume.replace(/^Version/, 'la version')}.`,
                reason: { label: 'Commentaire', min: 0 },
              });
              if (comment !== null) act.mutate({ decision: 'approuve', ...(comment ? { comment } : {}) });
            }}
          >
            Approuver
          </Button>
        </footer>
      )}
      {!mine && own && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-filet px-4 py-3 lg:px-5">
          <p className="flex-1 text-sm text-gris">Tant que la décision n’est pas rendue, la demande peut être retirée pour être corrigée.</p>
          <Button
            icon={Undo2}
            busy={undo.isPending}
            onClick={async () => {
              const reason = await ask({
                title: 'Retirer la demande',
                action: 'Retirer la demande',
                body: `Le circuit s’arrête et ${FREED[a.objectType]}. Une nouvelle soumission repart de la première étape.`,
                reason: { label: 'Motif', hint: 'Transmis aux valideurs déjà saisis.' },
              });
              if (reason) undo.mutate(reason);
            }}
          >
            Retirer la demande
          </Button>
        </footer>
      )}
    </article>
  );
}
