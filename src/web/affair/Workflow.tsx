/** Parcours d'une affaire : où elle en est, ce qui l'attend, ce que le workflow a fait de lui-même. */
import { ArrowLeft, Bot, Check, CircleX, GitBranch, PencilRuler, Repeat2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import { gateSpec, linksFrom, readCondition, stepOf, type GateKey, type WorkflowGraph } from '@shared/workflow.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import { Button, Card, cx, Field, Loader, Modal, Notice, Person, Select, Tag, Textarea } from '../ui/index.tsx';
import { WorkflowCanvas, type Selection } from '../workflow/Canvas.tsx';
import { Checks, EditTools, useEditing, Workbench } from '../workflow/Editor.tsx';
import { useNames } from '../workflow/names.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { Gates, StepApproval } from './Stage.tsx';

const EVENTS: Record<string, string> = {
  entree: 'Étape',
  passage: 'Passage automatique',
  tache: 'Tâche',
  agent: 'Agent',
  notification: 'Notification',
  webhook: 'Système externe',
  retard: 'Délai',
};
export function AffairWorkflow() {
  const { a, base, can, open } = useAffair(),
    { has, can: may } = useSession(),
    names = useNames(),
    q = useApi<any>(`${base}/workflow`),
    [sel, setSel] = useState<Selection>(null),
    [swap, setSwap] = useState(false),
    [adapt, setAdapt] = useState(false),
    edit = can('affaire.modifier') && open && has('workflows');
  return (
    <Loader query={q} lines={10}>
      {(d) => {
        const g = d.graph as WorkflowGraph,
          visited = d.visited as any[],
          done = [...new Set(visited.map((v) => v.step as string))].filter((k) => k !== d.current),
          shown = stepOf(g, sel?.kind === 'step' ? sel.id : d.current)!,
          here = shown.key === d.current,
          now = stepOf(g, d.current)!,
          pass = visited.filter((v) => v.step === shown.key);
        if (adapt) return <Adapt graph={g} current={d.current} onClose={() => setAdapt(false)} />;
        return (
          <Wrap>
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              <Card
                flush
                title={a.workflow?.name ?? 'Workflow'}
                intro={
                  a.workflow?.own
                    ? 'Parcours adapté à cette seule affaire.'
                    : `Version ${a.workflow?.number ?? 1}. L’affaire la garde, même si une version plus récente est publiée.`
                }
                actions={
                  <>
                    {may('admin.workflows') && a.workflow && !a.workflow.own && (
                      <Button small to={`/workflows/${a.workflow.id}`} icon={GitBranch}>
                        Ouvrir le modèle
                      </Button>
                    )}
                    {edit && (
                      <>
                        <Button small icon={PencilRuler} onClick={() => setAdapt(true)}>
                          Adapter à cette affaire
                        </Button>
                        <Button small icon={Repeat2} onClick={() => setSwap(true)}>
                          Changer de workflow
                        </Button>
                      </>
                    )}
                  </>
                }
              >
                <WorkflowCanvas
                  className="h-[30rem] border-t border-filet bg-fond xl:h-[calc(100dvh-14rem)] xl:min-h-[40rem]"
                  graph={g}
                  names={names}
                  selected={sel}
                  onSelect={(s) => setSel(s?.kind === 'step' ? s : null)}
                  track={{ current: d.current, done, path: [...done, ...d.planned] }}
                />
              </Card>
              <div className="space-y-5">
                <Card
                  title={shown.label}
                  actions={
                    here ? (
                      <Tag tone="info">Étape en cours</Tag>
                    ) : done.includes(shown.key) ? (
                      <Tag tone="succes">Franchie</Tag>
                    ) : d.planned.includes(shown.key) ? (
                      <Tag>À venir</Tag>
                    ) : (
                      <Tag>Hors du parcours prévu</Tag>
                    )
                  }
                >
                  <p className="text-sm text-gris">{shown.description}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-gris">Porteur</dt>
                      <dd className="font-medium">{names.who(shown.owner)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gris">Délai</dt>
                      <dd className={cx('font-medium', here && d.stepLateAt && 'text-critique')}>
                        {shown.delay
                          ? shown.delay.from === 'remise'
                            ? `${plural(shown.delay.days, 'jour ouvré', 'jours ouvrés')} avant la remise`
                            : plural(shown.delay.days, 'jour ouvré', 'jours ouvrés')
                          : 'Libre'}
                        {here && d.stepDueOn && (
                          <span className="block text-xs font-normal">
                            {d.stepLateAt ? 'Dépassé depuis le ' : 'Jusqu’au '}
                            {formatDay(d.stepDueOn)}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gris">Passage</dt>
                      <dd className="font-medium">{shown.auto ? 'Automatique' : 'Décidé par une personne'}</dd>
                    </div>
                  </dl>
                  {here && open ? (
                    <div className="mt-5 space-y-5">
                      <section>
                        <h3 className="mb-1.5">Conditions de sortie</h3>
                        <Gates gates={a.gates} base={base} here="workflow" edit={can('affaire.modifier')} />
                      </section>
                      {now.approvals.length > 0 && <StepApproval a={a} can={can} />}
                      <section>
                        <h3 className="mb-1.5">Suites possibles</h3>
                        <ul className="space-y-1.5 text-sm">
                          {d.exits.map((x: any) => (
                            <li key={x.to} className={cx('flex items-start gap-2 rounded-md px-3 py-2', x.to === d.next ? 'bg-voile' : 'bg-fond')}>
                              {x.to === d.next ? (
                                <Check size={16} strokeWidth={2.4} className="mt-0.5 shrink-0 text-accent" aria-label="Suite retenue" />
                              ) : (
                                <span className="w-4 shrink-0" />
                              )}
                              <span>
                                <span className="font-medium">{x.label}</span>
                                <span className="block text-xs text-gris">
                                  {x.why === 'par défaut' ? (d.exits.length > 1 ? 'Sinon' : 'Toujours') : `Si ${x.why}`}
                                </span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3 text-sm">
                      {pass.map((v, i) => (
                        <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <Person person={v.actor} small />
                          <span className="chiffres text-xs text-gris">{formatDateTime(v.at)}</span>
                          {v.reason && <span className="basis-full text-gris">Motif : {v.reason}</span>}
                        </div>
                      ))}
                      <StepSummary g={g} k={shown.key} names={names} />
                    </div>
                  )}
                </Card>
                <Card title="Déroulé" intro="Entrées dans les étapes et actions menées par le workflow.">
                  {d.events.length ? (
                    <ol className="liste">
                      {d.events.map((e: any) => (
                        <li key={e.id} className="flex items-start gap-3 border-b border-filet py-2.5 text-sm">
                          {!e.ok ? (
                            <CircleX size={16} className="mt-0.5 shrink-0 text-critique" aria-label="En échec" />
                          ) : e.kind === 'agent' ? (
                            <Bot size={16} strokeWidth={1.9} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                          ) : (
                            <Check size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-succes" aria-hidden />
                          )}
                          <span className="min-w-0 flex-1">
                            {e.label}
                            <span className="chiffres block text-xs text-gris">
                              {EVENTS[e.kind] ?? 'Workflow'}, {stepOf(g, e.step)?.label ?? e.step}, {formatDateTime(e.at)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-sm text-gris">Aucune action automatique sur cette affaire.</p>
                  )}
                </Card>
              </div>
            </div>
            {swap && <Swap current={d.current} onClose={() => setSwap(false)} />}
          </Wrap>
        );
      }}
    </Loader>
  );
}
/** Ce qu'une étape demandera, ou a demandé. */
function StepSummary({ g, k, names }: { g: WorkflowGraph; k: string; names: ReturnType<typeof useNames> }) {
  const s = stepOf(g, k)!,
    out = linksFrom(g, k),
    actions = [
      ...s.onEnter.map((a) => ['À l’entrée', a] as const),
      ...s.onLeave.map((a) => ['À la sortie', a] as const),
      ...s.onLate.map((a) => ['En cas de retard', a] as const),
    ];
  return (
    <>
      {s.gates.length > 0 && (
        <div>
          <p className="text-xs font-medium text-gris">Conditions de sortie</p>
          <p>{s.gates.map((x) => x.label || gateSpec(x.key as GateKey).label).join(', ')}</p>
        </div>
      )}
      {s.approvals.length > 0 && (
        <div>
          <p className="text-xs font-medium text-gris">Validations</p>
          <p>{s.approvals.map((x) => `${x.label} (${names.who(x.by).toLowerCase()})`).join(', ')}</p>
        </div>
      )}
      {actions.length > 0 && (
        <div>
          <p className="text-xs font-medium text-gris">Actions automatiques</p>
          <ul>
            {actions.map(([when, x], i) => (
              <li key={i}>
                {when} : {names.action(x)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {out.length > 0 && (
        <div>
          <p className="text-xs font-medium text-gris">Suite</p>
          <p>
            {out
              .map(
                (l) =>
                  `${stepOf(g, l.to)?.label}${l.when?.tests.length ? ` si ${readCondition(l.when, names.lists)}` : out.length > 1 ? ' sinon' : ''}`,
              )
              .join(' ; ')}
          </p>
        </div>
      )}
    </>
  );
}
function Swap({ current, onClose }: { current: string; onClose(): void }) {
  const { a, base } = useAffair(),
    list = useApi<any[]>('/workflows'),
    [v, set] = useState({ workflowId: '', step: '', reason: '' }),
    target = useApi<any>(v.workflowId ? `/workflows/${v.workflowId}` : null),
    g: WorkflowGraph | undefined = target.data?.versions.find((x: any) => x.status === 'publiee')?.graph,
    steps = (g?.steps ?? []).filter((s) => s.phase === a.stage),
    same = steps.some((s) => s.key === current);
  const act = useAct(() => api.put(`${base}/workflow`, { workflowId: v.workflowId, ...(v.step ? { step: v.step } : {}), reason: v.reason.trim() }), {
    done: 'Workflow changé',
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Changer de workflow"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={!v.workflowId || v.reason.trim().length < 5 || !!(g && !steps.length)}
            onClick={() => act.mutate()}
          >
            Changer de workflow
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">
        L’affaire reste dans la même phase : changer de parcours ne la fait ni avancer ni reculer. Le motif entre au journal.
      </p>
      <div className="space-y-4">
        <Field label="Workflow">
          {(id) => (
            <Select
              id={id}
              empty="Choisir"
              value={v.workflowId}
              onChange={(e) => set({ ...v, workflowId: e.target.value, step: '' })}
              options={(list.data ?? [])
                .filter((w) => w.live && !w.archivedAt && w.id !== a.workflow?.id)
                .map((w) => [w.id, w.name] as [string, string])}
            />
          )}
        </Field>
        {g && !steps.length && <Notice tone="attention">Ce workflow n’a aucune étape de la phase en cours : il ne peut pas être repris ici.</Notice>}
        {g && steps.length > 1 && (
          <Field label="Reprendre à l’étape">
            {(id) => (
              <Select
                id={id}
                empty={same ? 'La même étape' : 'La première de la phase'}
                value={v.step}
                onChange={(e) => set({ ...v, step: e.target.value })}
                options={steps.map((s) => [s.key, s.label] as [string, string])}
              />
            )}
          </Field>
        )}
        <Field label="Motif">{(id) => <Textarea id={id} rows={2} value={v.reason} onChange={(e) => set({ ...v, reason: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}
/** Copie du parcours, modifiable pour cette affaire seulement. */
function Adapt({ graph, current, onClose }: { graph: WorkflowGraph; current: string; onClose(): void }) {
  const { a, base } = useAffair(),
    e = useEditing(graph, false),
    [confirm, set] = useState(false),
    [reason, setReason] = useState(''),
    here = stepOf(e.graph, current),
    lost = !here || here.phase !== a.stage,
    act = useAct(() => api.post(`${base}/workflow/personnalisation`, { graph: e.graph, reason: reason.trim() }), {
      done: 'Parcours adapté à cette affaire',
      onDone: onClose,
    });
  return (
    <Wrap>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Adapter le parcours de cette affaire</h2>
          <p className="text-sm text-gris">
            Le modèle et les autres affaires ne changent pas. Retirer une condition obligatoire demande l’accord d’une direction.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EditTools e={e} />
          <Button icon={ArrowLeft} onClick={onClose}>
            Abandonner
          </Button>
          <Button kind="primaire" icon={Check} disabled={e.graph === graph || e.bad.length > 0 || lost} onClick={() => set(true)}>
            Appliquer à l’affaire
          </Button>
        </div>
      </div>
      {lost && (
        <Notice tone="critique">L’étape en cours, « {stepOf(graph, current)?.label} », doit rester dans le parcours et garder sa phase.</Notice>
      )}
      <Workbench
        e={e}
        className="lg:grid-rows-[38rem]"
        settings={
          <div>
            <h2 className="mb-3">Contrôle</h2>
            {e.issues.length ? (
              <Checks
                list={e.issues}
                onPick={(i) => e.setSel(i.step ? { kind: 'step', id: i.step } : i.link ? { kind: 'link', id: i.link } : null)}
              />
            ) : (
              <p className="flex items-center gap-2 text-sm text-succes">
                <Check size={16} strokeWidth={2.4} aria-hidden />
                Le parcours est complet.
              </p>
            )}
            <p className="mt-4 text-sm text-gris">
              Cliquez sur une étape ou un passage pour le régler. L’affaire est à l’étape « {here?.label ?? 'supprimée'} ».
            </p>
            <p className="mt-3 text-sm">
              <Link className="lien" to="/aide">
                Comprendre les workflows
              </Link>
            </p>
          </div>
        }
      />
      {confirm && (
        <Modal
          open
          onClose={() => set(false)}
          title="Appliquer à l’affaire"
          footer={
            <>
              <Button onClick={() => set(false)}>Annuler</Button>
              <Button kind="primaire" busy={act.isPending} disabled={reason.trim().length < 5} onClick={() => act.mutate()}>
                Appliquer
              </Button>
            </>
          }
        >
          <Field label="Motif" hint="Il entre au journal de l’affaire, avec les conditions retirées s’il y en a.">
            {(id) => <Textarea id={id} rows={3} value={reason} onChange={(x) => setReason(x.target.value)} />}
          </Field>
        </Modal>
      )}
    </Wrap>
  );
}
