import { CalendarCheck, CircleAlert, CirclePause, CirclePlay, CircleX, Pencil, Send, TriangleAlert, Trophy, Undo2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { awayFromParis, formatDateTime, formatDay, parisToIso, timeOf, today } from '@shared/dates.ts';
import { CONFIDENTIALITIES, OUTCOMES } from '@shared/domain.ts';
import { euros, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import {
  Button,
  cx,
  Empty,
  Fact,
  Field,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  NumberInput,
  PeoplePicker,
  Person,
  Section,
  Segmented,
  Select,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { AffairFields, bodyOf, formOf } from './form.tsx';
import { Brief } from './Brief.tsx';
import { Lessons } from './Lessons.tsx';
import { Elsewhere } from './Shared.tsx';
import { Gates, StepApproval } from './Stage.tsx';

export function Summary() {
  const { a, base, can } = useAffair(),
    { can: may } = useSession(),
    ask = useAsk(),
    brief = useApi<any>(`${base}/synthese`),
    [modal, setModal] = useState<null | 'modifier' | 'membres' | 'remise' | 'resultat' | 'decision' | 'retour'>(null),
    close = () => setModal(null),
    edit = can('affaire.modifier'),
    limited = a.reach === 'contribution';
  const state = useAct((b: { state: string; reason: string }) => api.post(`/affaires/${a.id}/etat`, b), { done: 'État de l’affaire mis à jour' });
  const setState = async (to: string, title: string, action: string, danger = false, body?: string) => {
    const reason = await ask({ title, action, danger, body, reason: { label: 'Motif', hint: 'Inscrit au journal de l’affaire.' } });
    if (reason) state.mutate({ state: to, reason });
  };
  const alerts = a.submittedAt ? [] : a.health.alerts;
  return (
    <Wrap>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23.5rem]">
        <div className="space-y-5">
          {alerts.length > 0 && <Alerts rows={alerts} base={base} />}
          {a.stage === 'qualification' && a.state === 'active' && <Decision a={a} edit={edit} onDecide={() => setModal('decision')} />}
          <Section
            title="Synthèse exécutive"
            actions={
              brief.data?.version > 0 && (
                <span className="text-xs text-gris">
                  Version {brief.data.version}, {formatDay(brief.data.createdAt)}
                </span>
              )
            }
          >
            <Loader query={brief}>{(b) => <Brief brief={b} />}</Loader>
          </Section>
          {a.summary && !brief.data?.content?.length && (
            <Section title="Résumé de la demande">
              <p className="max-w-[76ch]">{a.summary}</p>
            </Section>
          )}
          {!limited && <Lessons />}
        </div>
        <aside className="space-y-5">
          {(a.gates.length > 0 || a.stepApprovals?.length > 0) && (
            <Section title={`Pour quitter « ${a.stepLabel} »`} intro={a.stepDoing ? `${a.stepDoing.replace(/\.$/, '')}.` : undefined}>
              {a.stepDueOn && (
                <p className={cx('mb-2 text-sm', a.stepDueOn < today() ? 'font-medium text-critique' : 'text-gris')}>
                  Étape à terminer pour le {formatDay(a.stepDueOn, 'long')}.
                </p>
              )}
              <Gates gates={a.gates} base={base} here="synthese" edit={edit} />
              <StepApproval a={a} can={can} />
              {edit && a.stage === 'remise' && !a.submittedAt && (
                <Button kind="primaire" icon={Send} className="mt-3" onClick={() => setModal('remise')}>
                  Enregistrer la remise
                </Button>
              )}
              {edit && a.stage === 'resultat' && (
                <Button kind="primaire" icon={Trophy} className="mt-3" onClick={() => setModal('resultat')}>
                  Enregistrer le résultat
                </Button>
              )}
            </Section>
          )}
          <Section
            title="Dossier"
            actions={
              edit &&
              a.stage !== 'cloture' && (
                <>
                  <Button small icon={Pencil} onClick={() => setModal('modifier')}>
                    Modifier
                  </Button>
                  <Menu
                    small
                    label="Plus"
                    items={[
                      a.previous.length > 0 &&
                        !a.submittedAt &&
                        a.state === 'active' && { label: 'Revenir à une étape précédente', icon: Undo2, run: () => setModal('retour') },
                      a.state === 'active' &&
                        a.stage !== 'rex' && {
                          label: 'Suspendre l’affaire',
                          icon: CirclePause,
                          run: () => setState('suspendue', 'Suspendre l’affaire', 'Suspendre'),
                        },
                      a.state === 'suspendue' && {
                        label: 'Réactiver l’affaire',
                        icon: CirclePlay,
                        run: () => setState('active', 'Réactiver l’affaire', 'Réactiver'),
                      },
                      a.state !== 'abandonnee' &&
                        !a.submittedAt && {
                          label: 'Abandonner l’affaire',
                          icon: CircleX,
                          danger: true,
                          hint: 'Passe directement au retour d’expérience',
                          run: () =>
                            setState(
                              'abandonnee',
                              'Abandonner l’affaire',
                              'Abandonner',
                              true,
                              'L’offre ne sera pas remise. L’affaire passe au retour d’expérience, qui reste à remplir.',
                            ),
                        },
                    ]}
                  />
                </>
              )
            }
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Fact label="Commercial">
                <Person person={a.owner} small />
              </Fact>
              <Fact label="Division">{a.division?.name}</Fact>
              <Fact label="Référence client">{a.consultationRef}</Fact>
              {!limited && <Fact label="Budget estimé">{a.estimatedBudget ? euros(a.estimatedBudget) : null}</Fact>}
              {may('chiffrage.voir') && <Fact label="Prix chiffré">{a.amount ? euros(a.amount.sell) : null}</Fact>}
              <Fact label="Publication">{a.publishedOn ? formatDay(a.publishedOn) : null}</Fact>
              <Fact label="Réception">{a.receivedOn ? formatDay(a.receivedOn) : null}</Fact>
              <Fact label="Limite des questions">{a.questionsDueOn ? formatDay(a.questionsDueOn) : null}</Fact>
              <Fact label="Remise">{a.dueAt ? `${formatDateTime(a.dueAt)}${awayFromParis(a.dueAt) ? ', heure de Paris' : ''}` : null}</Fact>
              <Fact label="Soutenance">{a.defenseOn ? formatDay(a.defenseOn) : null}</Fact>
              <Fact label="Confidentialité">{CONFIDENTIALITIES[a.confidentiality as 'standard']}</Fact>
              {a.submittedAt && (
                <Fact label="Offre remise" className="col-span-2">
                  {formatDateTime(a.submittedAt)}, {a.submissionChannel}
                </Fact>
              )}
              {a.outcome && (
                <Fact label="Résultat" className="col-span-2">
                  {OUTCOMES[a.outcome as 'gagnee']}
                  {a.outcomeOn ? `, ${formatDay(a.outcomeOn)}` : ''}
                  {a.awardedAmount ? `, ${euros(a.awardedAmount)}` : ''}
                  {a.outcomeNote && <span className="block font-normal text-gris">{a.outcomeNote}</span>}
                </Fact>
              )}
            </dl>
          </Section>
          <Section
            title="Équipe"
            actions={
              edit &&
              a.stage !== 'cloture' && (
                <Button small icon={UserPlus} onClick={() => setModal('membres')}>
                  Membres
                </Button>
              )
            }
          >
            <ul className="divide-y divide-filet">
              {a.contributors.map((p: any) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Person person={p} presence sub={p.activity ?? p.jobTitle} />
                  <span className="chiffres text-xs whitespace-nowrap text-gris">
                    {p.done} sur {plural(p.tasks, 'tâche')}
                  </span>
                </li>
              ))}
              {a.members
                .filter((m: any) => !a.contributors.some((c: any) => c.id === m.id))
                .map((p: any) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <Person person={p} presence sub={p.jobTitle} />
                    <span className="text-xs text-gris">membre</span>
                  </li>
                ))}
              {!a.contributors.length && !a.members.length && (
                <li className="py-2 text-sm text-gris">L’équipe se constitue avec le plan de travail.</li>
              )}
            </ul>
          </Section>
          <Elsewhere />
          <Section
            title="Parcours"
            actions={
              <Button small kind="discret" to={`${base}/workflow`}>
                Voir le workflow
              </Button>
            }
          >
            <ol className="space-y-2.5 border-l-2 border-voile pl-4">
              {[...a.history].reverse().map((h: any) => (
                <li key={h.id} className="relative text-sm">
                  <span
                    aria-hidden
                    className={cx('absolute top-1.5 -left-[21px] size-2 rounded-full', h.waived?.length ? 'bg-attention' : 'bg-brume')}
                  />
                  <span className="font-medium">{h.stepLabel}</span>{' '}
                  <span className="chiffres text-xs text-gris">
                    {formatDay(h.at)}
                    {h.actor ? `, ${h.actor.firstName} ${h.actor.lastName}` : ''}
                  </span>
                  {h.reason && <span className="block text-xs text-gris">{h.reason}</span>}
                  {h.waived?.length > 0 && (
                    <span className="mt-0.5 block">
                      <Tag tone="attention">Dérogation : {h.waived.map((w: any) => w.label.toLowerCase()).join(', ')}</Tag>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </Section>
        </aside>
      </div>
      {modal === 'modifier' && <EditModal a={a} onClose={close} />}
      {modal === 'membres' && <MembersModal a={a} onClose={close} />}
      {modal === 'remise' && <SubmitModal a={a} onClose={close} />}
      {modal === 'resultat' && <OutcomeModal a={a} onClose={close} />}
      {modal === 'decision' && <DecisionModal a={a} onClose={close} />}
      {modal === 'retour' && <BackModal a={a} onClose={close} />}
    </Wrap>
  );
}
/** Alertes du contrôle automatique, les plus graves d'abord ; au-delà de quatre, le reste se déplie. */
function Alerts({ rows, base }: { rows: any[]; base: string }) {
  const [all, set] = useState(false),
    sorted = [...rows].sort((x, y) => +(y.level === 'risque') - +(x.level === 'risque')),
    shown = all ? sorted : sorted.slice(0, 4);
  return (
    <Section
      title="Alertes"
      count={rows.length}
      actions={
        rows.length > 4 && (
          <Button small kind="discret" onClick={() => set(!all)}>
            {all ? 'Réduire' : `Voir les ${rows.length}`}
          </Button>
        )
      }
    >
      <ul className="divide-y divide-filet">
        {shown.map((x, i) => (
          <li key={i} className="flex items-start gap-3 py-2.5 text-sm">
            {x.level === 'risque' ? (
              <CircleAlert size={17} className="mt-0.5 shrink-0 text-critique" aria-label="Risque" />
            ) : (
              <TriangleAlert size={17} className="mt-0.5 shrink-0 text-attention" aria-label="À surveiller" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{x.title}</span>
              <span className="block text-xs text-gris">{x.detail}</span>
            </span>
            {x.tab && x.tab !== 'synthese' && (
              <Link className="lien text-xs font-medium" to={`${base}/${x.tab}${x.objectId && x.tab === 'taches' ? `?tache=${x.objectId}` : ''}`}>
                Voir
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
function Decision({ a, edit, onDecide }: { a: any; edit: boolean; onDecide(): void }) {
  return (
    <Section title="Décision de répondre">
      {a.goDecision ? (
        <Notice
          tone="succes"
          title="Décision favorable"
          actions={
            edit && (
              <Button small onClick={onDecide}>
                Revoir la décision
              </Button>
            )
          }
        >
          {a.goReason}
        </Notice>
      ) : (
        <Empty
          icon={CalendarCheck}
          title="Aucune décision n’est enregistrée"
          action={
            edit && (
              <Button kind="primaire" onClick={onDecide}>
                Prendre la décision
              </Button>
            )
          }
        >
          Appuyez-vous sur l’adéquation au métier du cabinet, la charge disponible, le délai et les conditions éliminatoires relevées par l’analyse.
          Une décision de ne pas répondre clôt le travail et ouvre un retour d’expérience court.
        </Empty>
      )}
    </Section>
  );
}
function DecisionModal({ a, onClose }: { a: any; onClose(): void }) {
  const [v, set] = useState({ decision: 'go' as 'go' | 'no_go', reason: a.goReason ?? '' }),
    act = useAct(() => api.post(`/affaires/${a.id}/decision`, v), {
      done: v.decision === 'go' ? 'Décision de répondre enregistrée' : 'Décision de ne pas répondre enregistrée',
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Répondre à cette consultation ?"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind={v.decision === 'go' ? 'primaire' : 'danger'}
            busy={act.isPending}
            disabled={v.reason.trim().length < 5}
            onClick={() => act.mutate()}
          >
            {v.decision === 'go' ? 'Répondre' : 'Ne pas répondre'}
          </Button>
        </>
      }
    >
      <Segmented
        label="Décision"
        value={v.decision}
        onChange={(decision) => set({ ...v, decision })}
        options={[
          ['go', 'Répondre'],
          ['no_go', 'Ne pas répondre'],
        ]}
      />
      <Field className="mt-4" label="Motif" hint={v.decision === 'no_go' ? 'L’affaire passera directement au retour d’expérience.' : undefined}>
        {(id) => <Textarea id={id} autoFocus value={v.reason} onChange={(e) => set({ ...v, reason: e.target.value })} />}
      </Field>
    </Modal>
  );
}
function EditModal({ a, onClose }: { a: any; onClose(): void }) {
  const { can } = useSession(),
    [f, set] = useState(() => formOf(a)),
    act = useAct(
      () => {
        const next: any = bodyOf(f),
          old: any = bodyOf(formOf(a));
        return api.patch(
          `/affaires/${a.id}`,
          Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(old[k]))),
        );
      },
      { done: 'Affaire modifiée', onDone: onClose },
    );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title="Modifier l’affaire"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={f.name.trim().length < 3 || !f.clientId} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <AffairFields f={f} set={set} editOwner={can('affaire.modifier.toutes')} />
    </Modal>
  );
}
function MembersModal({ a, onClose }: { a: any; onClose(): void }) {
  const [ids, set] = useState<string[]>(a.members.map((m: any) => m.id)),
    act = useAct(() => api.put(`/affaires/${a.id}/membres`, { userIds: ids }), { done: 'Équipe mise à jour', onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title="Membres de l’affaire"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-gris">
        Un membre voit toute l’affaire dans la limite de son rôle. Les personnes à qui une tâche est confiée n’ont pas besoin d’être membres : elles
        voient leur contribution.
      </p>
      <PeoplePicker value={ids} onChange={set} />
    </Modal>
  );
}
function SubmitModal({ a, onClose }: { a: any; onClose(): void }) {
  const [v, set] = useState({ at: `${today()}T${timeOf(new Date().toISOString())}`, channel: '' }),
    at = v.at ? parisToIso(v.at.slice(0, 10), v.at.slice(11, 16)) : null,
    act = useAct(() => api.post(`/affaires/${a.id}/remise`, { at, channel: v.channel }), { done: 'Remise enregistrée', onDone: onClose }),
    late = at && a.dueAt && at > a.dueAt;
  return (
    <Modal
      open
      onClose={onClose}
      title="Enregistrer la remise de l’offre"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!at || v.channel.trim().length < 3} onClick={() => act.mutate()}>
            Enregistrer la remise
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-gris">Adjugo ne dépose pas l’offre à votre place : enregistrez ici le dépôt déjà fait.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date et heure du dépôt" hint="Heure de Paris.">
          {(id) => <Input id={id} type="datetime-local" value={v.at} onChange={(e) => set({ ...v, at: e.target.value })} />}
        </Field>
        <Field label="Canal" hint="Plateforme, courriel, dépôt sur place">
          {(id) => <Input id={id} value={v.channel} onChange={(e) => set({ ...v, channel: e.target.value })} />}
        </Field>
      </div>
      {late && (
        <div className="mt-3">
          <Notice tone="attention" title="Dépôt après la date limite">
            La remise sera enregistrée comme hors délai.
          </Notice>
        </div>
      )}
    </Modal>
  );
}
function OutcomeModal({ a, onClose }: { a: any; onClose(): void }) {
  const [v, set] = useState({ outcome: 'gagnee', on: today(), note: '', awardedAmount: a.amount?.sell ?? (null as number | null) }),
    act = useAct(() => api.post(`/affaires/${a.id}/resultat`, { ...v, awardedAmount: v.outcome === 'gagnee' ? v.awardedAmount : null }), {
      done: 'Résultat enregistré',
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Résultat de la consultation"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Décision du client">
          {(id) => (
            <Select
              id={id}
              value={v.outcome}
              onChange={(e) => set({ ...v, outcome: e.target.value })}
              options={{ gagnee: 'Offre retenue', perdue: 'Offre non retenue', sans_suite: 'Consultation sans suite' }}
            />
          )}
        </Field>
        <Field label="Date de la décision">
          {(id) => <Input id={id} type="date" max={today()} value={v.on} onChange={(e) => set({ ...v, on: e.target.value })} />}
        </Field>
        {v.outcome === 'gagnee' && (
          <Field label="Montant attribué" optional>
            {(id) => <NumberInput id={id} value={v.awardedAmount} onValue={(x) => set({ ...v, awardedAmount: x })} />}
          </Field>
        )}
        <Field label="Commentaire" optional className="sm:col-span-2" hint="Les motifs détaillés se renseignent dans le retour d’expérience.">
          {(id) => <Textarea id={id} value={v.note} onChange={(e) => set({ ...v, note: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
function BackModal({ a, onClose }: { a: any; onClose(): void }) {
  const label = (k: string) => a.flow.find((s: any) => s.key === k)?.label ?? k,
    [v, set] = useState({ to: a.previous.at(-1) as string, reason: '' }),
    act = useAct(() => api.post(`/affaires/${a.id}/etape`, v), { done: `Retour à l’étape « ${label(v.to)} »`, onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title="Revenir à une étape précédente"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.reason.trim().length < 5} onClick={() => act.mutate()}>
            Revenir à cette étape
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-gris">Les contenus validés sont conservés. Les jalons situés après l’étape choisie redeviennent à franchir.</p>
      <div className="space-y-3">
        <Field label="Étape">
          {(id) => (
            <Select
              id={id}
              value={v.to}
              onChange={(e) => set({ ...v, to: e.target.value })}
              options={a.previous.map((s: string) => [s, label(s)] as [string, string])}
            />
          )}
        </Field>
        <Field label="Motif">{(id) => <Textarea id={id} value={v.reason} onChange={(e) => set({ ...v, reason: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}
