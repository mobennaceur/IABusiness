/** Réglages d'une étape et d'un passage : tout ce qui se décide dans un workflow, sans écrire de code. */
import { ArrowUp, ChevronRight, Copy, Flag, Plus, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AGENT_KEYS, AGENTS } from '@shared/agents.ts';
import { PRIORITIES, STAGES, type Priority } from '@shared/domain.ts';
import {
  ACTION_KINDS,
  FACTS,
  factSpec,
  GATES,
  gateId,
  gateSpec,
  linksFrom,
  readCondition,
  stepOf,
  type Assignee,
  type Condition,
  type FactKey,
  type GateKey,
  type GateRule,
  type Op,
  type StepAction,
  type Test,
  type WorkflowGraph,
  type WorkflowLink,
  type WorkflowStep,
} from '@shared/workflow.ts';
import { useApi, useSession } from '../lib/hooks.tsx';
import { Button, Checkbox, cx, Field, IconButton, Input, Menu, NumberInput, Segmented, Select, Switch, Textarea } from '../ui/index.tsx';
import { ACTION_ICONS } from './Canvas.tsx';
import type { Names } from './names.tsx';

/** Repli d'une rubrique : son nombre se lit sans l'ouvrir. */
export function Fold({
  title,
  count,
  open: start = false,
  children,
  actions,
}: {
  title: string;
  count?: number;
  open?: boolean;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const [open, set] = useState(start);
  return (
    <section className="border-b border-filet last:border-b-0">
      <div className="flex items-center gap-2 py-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => set(!open)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-bold"
        >
          <ChevronRight size={15} className={cx('shrink-0 text-gris transition-transform', open && 'rotate-90')} aria-hidden />
          {title}
          {!!count && <span className="chiffres font-normal text-gris">{count}</span>}
        </button>
        {open && actions}
      </div>
      {open && <div className="pb-4">{children}</div>}
    </section>
  );
}
function AssigneeSelect({
  id,
  value,
  onChange,
  names,
  empty,
  label,
}: {
  id?: string;
  label?: string;
  value: Assignee | null;
  onChange(a: Assignee | null): void;
  names: Names;
  empty?: string;
}) {
  return (
    <select id={id} aria-label={label} className="champ" value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as Assignee | null)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {names.choices.map(([group, list]) => (
        <optgroup key={group} label={group}>
          {list.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
type Change = (patch: Partial<WorkflowStep>, label: string) => void;

export function StepPanel({
  g,
  s,
  names,
  change,
  locked,
  onLink,
  onStart,
  onCopy,
  onRemove,
  onAdd,
}: {
  g: WorkflowGraph;
  s: WorkflowStep;
  names: Names;
  change: Change;
  locked: boolean;
  onLink(id: string): void;
  onStart(): void;
  onCopy(): void;
  onRemove(): void;
  onAdd(): void;
}) {
  const end = s.phase === 'cloture',
    out = linksFrom(g, s.key),
    actions = s.onEnter.length + s.onLeave.length + s.onLate.length;
  return (
    <fieldset disabled={locked} className="contents">
      <div key={s.key}>
        <div className="space-y-3.5 pb-4">
          <Field label="Nom de l’étape">
            {(id) => <Input id={id} value={s.label} maxLength={60} onChange={(e) => change({ label: e.target.value }, 'Nom de l’étape')} />}
          </Field>
          <Field label="Phase" hint="Elle rattache l’étape aux écrans et aux indicateurs de l’application.">
            {(id) => (
              <Select
                id={id}
                value={s.phase}
                onChange={(e) => change({ phase: e.target.value as 'analyse' }, 'Phase')}
                options={Object.entries(STAGES).map(([k, v]) => [k, v.label] as [string, string])}
              />
            )}
          </Field>
          <Field label="Ce qui s’y fait" optional>
            {(id) => (
              <Textarea
                id={id}
                rows={2}
                maxLength={400}
                className="min-h-0"
                value={s.description ?? ''}
                onChange={(e) => change({ description: e.target.value }, 'Description')}
              />
            )}
          </Field>
          <Field label="Porteur">
            {(id) => <AssigneeSelect id={id} value={s.owner} names={names} onChange={(a) => a && change({ owner: a }, 'Porteur')} />}
          </Field>
          {!end && <Delay s={s} change={change} />}
        </div>
        {!end && (
          <Fold title="Conditions de sortie" count={s.gates.length} open>
            <Gates s={s} change={change} />
          </Fold>
        )}
        {!end && (
          <Fold title="Validations" count={s.approvals.length} open={s.approvals.length > 0}>
            <p className="mb-3 text-xs text-gris">
              L’affaire ne quitte l’étape qu’après l’accord de chacun. Les demandes partent dès que les conditions sont remplies.
            </p>
            <div className="space-y-3">
              {s.approvals.map((a, i) => (
                <div key={i} className="flex items-start gap-1.5 rounded-md bg-fond p-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Input
                      aria-label="Intitulé de la validation"
                      placeholder="Intitulé"
                      value={a.label}
                      maxLength={80}
                      onChange={(e) =>
                        change({ approvals: s.approvals.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) }, 'Validation')
                      }
                    />
                    <AssigneeSelect
                      label="Valideur"
                      value={a.by}
                      names={names}
                      onChange={(by) => by && change({ approvals: s.approvals.map((x, k) => (k === i ? { ...x, by } : x)) }, 'Valideur')}
                    />
                  </div>
                  <IconButton
                    small
                    icon={X}
                    label="Retirer la validation"
                    onClick={() => change({ approvals: s.approvals.filter((_, k) => k !== i) }, 'Validation retirée')}
                  />
                </div>
              ))}
            </div>
            <Button
              small
              icon={Plus}
              className="mt-3"
              onClick={() => change({ approvals: [...s.approvals, { label: 'Accord à donner', by: s.owner }] }, 'Validation ajoutée')}
            >
              Ajouter une validation
            </Button>
          </Fold>
        )}
        {!end && (
          <Fold title="Actions automatiques" count={actions} open={actions > 0}>
            <div className="space-y-5">
              <Actions title="À l’entrée dans l’étape" list={s.onEnter} names={names} owner={s.owner} set={(l, t) => change({ onEnter: l }, t)} />
              <Actions title="À la sortie" list={s.onLeave} names={names} owner={s.owner} set={(l, t) => change({ onLeave: l }, t)} />
              <Actions
                title="Quand le délai est dépassé"
                list={s.onLate}
                names={names}
                owner={s.owner}
                set={(l, t) => change({ onLate: l }, t)}
                note={!s.delay ? 'Fixez d’abord un délai.' : undefined}
              />
            </div>
          </Fold>
        )}
        {!end && (
          <Fold title="Suite" count={out.length} open>
            <ul className="space-y-1.5">
              {out.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => onLink(l.id)}
                    className="flex w-full items-center gap-2 rounded-md bg-fond px-3 py-2 text-left text-sm hover:bg-voile"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{stepOf(g, l.to)?.label ?? 'Étape supprimée'}</span>
                      <span className="block text-xs text-gris">
                        {l.when?.tests.length ? `Si ${readCondition(l.when, names.lists)}` : out.length > 1 ? 'Sinon' : 'Toujours'}
                      </span>
                    </span>
                    <ChevronRight size={15} className="shrink-0 text-gris" aria-hidden />
                  </button>
                </li>
              ))}
              {!out.length && <li className="text-sm text-gris">Aucune suite : tirez un trait depuis le point sous l’étape vers la suivante.</li>}
            </ul>
            {!locked && (
              <Button small icon={Plus} className="mt-3" onClick={onAdd}>
                Ajouter une étape ensuite
              </Button>
            )}
          </Fold>
        )}
        {!locked && (
          <div className="flex flex-wrap gap-2 pt-4">
            {g.start !== s.key && !end && (
              <Button small icon={Flag} onClick={onStart}>
                Placer au départ
              </Button>
            )}
            {!end && (
              <Button small icon={Copy} onClick={onCopy}>
                Dupliquer
              </Button>
            )}
            <Button small kind="danger" icon={Trash2} onClick={onRemove}>
              Supprimer l’étape
            </Button>
          </div>
        )}
      </div>
    </fieldset>
  );
}
function Delay({ s, change }: { s: WorkflowStep; change: Change }) {
  return (
    <div>
      <Switch checked={!!s.delay} onChange={(on) => change({ delay: on ? { days: 3, from: 'entree' } : null }, 'Délai')} label="Fixer un délai" />
      {s.delay && (
        <div className="mt-2.5 flex items-center gap-2">
          <NumberInput
            aria-label="Nombre de jours ouvrés"
            className="w-16 text-right"
            value={s.delay.days}
            onValue={(n) => n && n >= 1 && change({ delay: { ...s.delay!, days: Math.min(250, Math.round(n)) } }, 'Délai')}
          />
          <Select
            aria-label="Point de départ du délai"
            value={s.delay.from}
            onChange={(e) => change({ delay: { ...s.delay!, from: e.target.value as 'entree' } }, 'Délai')}
            options={{ entree: 'jours ouvrés dans l’étape', remise: 'jours ouvrés avant la remise' }}
          />
        </div>
      )}
    </div>
  );
}
function Gates({ s, change }: { s: WorkflowStep; change: Change }) {
  const put = (i: number, x: Partial<GateRule>) => change({ gates: s.gates.map((g, k) => (k === i ? { ...g, ...x } : g)) }, 'Condition'),
    left = (Object.keys(GATES) as GateKey[]).filter((k) => k !== 'manuel' && !s.gates.some((g) => g.key === k));
  const point = () => {
    const used = s.gates.filter((g) => g.key === 'manuel').map((g) => g.id);
    let n = used.length + 1;
    while (used.includes(`point_${n}`)) n++;
    change({ gates: [...s.gates, { key: 'manuel', id: `point_${n}`, label: '', required: false }] }, 'Point de contrôle ajouté');
  };
  return (
    <>
      <div className="space-y-2.5">
        {s.gates.map((g, i) => {
          const spec = gateSpec(g.key);
          return (
            <div key={gateId(g)} className="rounded-md bg-fond px-3 py-2.5">
              <div className="flex items-start gap-1.5">
                <div className="min-w-0 flex-1">
                  {spec.manual ? (
                    <Input
                      aria-label="Texte du point de contrôle"
                      placeholder="Ce qu’une personne doit vérifier"
                      maxLength={160}
                      value={g.label ?? ''}
                      onChange={(e) => put(i, { label: e.target.value })}
                    />
                  ) : (
                    <>
                      <p className="text-sm font-medium">{spec.label}</p>
                      <p className="text-xs text-gris">{spec.help}</p>
                    </>
                  )}
                </div>
                <IconButton
                  small
                  icon={X}
                  label={`Retirer « ${g.label || spec.label} »`}
                  onClick={() => change({ gates: s.gates.filter((_, k) => k !== i) }, 'Condition retirée')}
                />
              </div>
              {spec.param && (
                <div className="mt-2 flex items-center gap-2 text-sm">
                  <label className="text-xs text-gris" htmlFor={`seuil-${s.key}-${i}`}>
                    {spec.param.label}
                  </label>
                  <NumberInput
                    id={`seuil-${s.key}-${i}`}
                    className="w-16 text-right"
                    value={g.param ?? spec.param.default}
                    onValue={(n) => n !== null && put(i, { param: n })}
                  />
                  <span className="text-xs text-gris">{spec.param.unit}</span>
                </div>
              )}
              <Checkbox
                className="mt-2"
                checked={g.required}
                disabled={spec.hard}
                onChange={(e) => put(i, { required: e.target.checked })}
                label={<span className="text-xs">Sans dérogation possible</span>}
              />
              {spec.hard && <span className="sr-only">Cette condition ne se lève jamais.</span>}
            </div>
          );
        })}
        {!s.gates.length && <p className="text-sm text-gris">Aucune : l’étape se quitte à tout moment.</p>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Select
          aria-label="Ajouter une condition"
          className="w-auto max-w-56 text-sm"
          empty="Ajouter une condition"
          value=""
          onChange={(e) => {
            const k = e.target.value as GateKey;
            if (!k) return;
            const spec = gateSpec(k);
            change(
              { gates: [...s.gates, { key: k, required: !!spec.hard, ...(spec.param ? { param: spec.param.default } : {}) }] },
              'Condition ajoutée',
            );
          }}
          options={left.map((k) => [k, GATES[k].label] as [string, string])}
        />
        <Button small icon={Plus} onClick={point}>
          Point de contrôle
        </Button>
      </div>
      <div className="mt-4">
        <Switch checked={s.auto} onChange={(v) => change({ auto: v }, 'Passage automatique')} label="Passer à la suite sans intervention" />
        <p className="mt-1 text-xs text-gris">Dès que les conditions et les validations sont réunies.</p>
      </div>
    </>
  );
}
const blank = (kind: StepAction['kind'], owner: Assignee): StepAction =>
  kind === 'tache'
    ? { kind, title: '', assignee: owner, priority: 'P3', dueDays: 3 }
    : kind === 'agent'
      ? { kind, agent: 'analyse' }
      : kind === 'notification'
        ? { kind, to: [owner], title: '' }
        : { kind, event: 'affaire.etape' };
function Actions({
  title,
  list,
  set,
  names,
  owner,
  note,
}: {
  title: string;
  list: StepAction[];
  set(l: StepAction[], label: string): void;
  names: Names;
  owner: Assignee;
  note?: string;
}) {
  const [open, setOpen] = useState<number | null>(null),
    put = (i: number, x: Partial<StepAction>) =>
      set(
        list.map((a, k) => (k === i ? ({ ...a, ...x } as StepAction) : a)),
        'Action modifiée',
      );
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold">{title}</h4>
        <Menu
          small
          kind="discret"
          label="Ajouter"
          items={(Object.keys(ACTION_KINDS) as StepAction['kind'][]).map((k) => ({
            label: ACTION_KINDS[k].label,
            hint: ACTION_KINDS[k].help,
            icon: ACTION_ICONS[k],
            run: () => {
              set([...list, blank(k, owner)], 'Action ajoutée');
              setOpen(list.length);
            },
          }))}
        />
      </div>
      {note && list.length > 0 && <p className="mb-2 text-xs text-attention-texte">{note}</p>}
      {!list.length ? (
        <p className="text-xs text-gris">Aucune.</p>
      ) : (
        <ul className="space-y-1.5">
          {list.map((a, i) => {
            const Icon = ACTION_ICONS[a.kind];
            return (
              <li key={i} className="rounded-md bg-fond">
                <div className="flex items-center gap-1 pr-1">
                  <button
                    type="button"
                    aria-expanded={open === i}
                    onClick={() => setOpen(open === i ? null : i)}
                    className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left"
                  >
                    <Icon size={14} strokeWidth={1.9} className="shrink-0 text-accent" aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-2xs text-gris">{ACTION_KINDS[a.kind].label}</span>
                      <span className="block truncate text-sm">{names.action(a)}</span>
                    </span>
                  </button>
                  <IconButton
                    small
                    icon={X}
                    label={`Retirer « ${names.action(a)} »`}
                    onClick={() => {
                      set(
                        list.filter((_, k) => k !== i),
                        'Action retirée',
                      );
                      setOpen(null);
                    }}
                  />
                </div>
                {open === i && (
                  <div className="space-y-2.5 px-3 pb-3">
                    <ActionForm a={a} put={(x) => put(i, x)} names={names} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
function ActionForm({ a, put, names }: { a: StepAction; put(x: any): void; names: Names }) {
  const { refs } = useSession();
  if (a.kind === 'tache')
    return (
      <>
        <Field label="Tâche">{(id) => <Input id={id} value={a.title} maxLength={160} onChange={(e) => put({ title: e.target.value })} />}</Field>
        <Field label="Consigne" optional>
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              className="min-h-0"
              value={a.description ?? ''}
              onChange={(e) => put({ description: e.target.value || undefined })}
            />
          )}
        </Field>
        <Field label="Responsable">
          {(id) => <AssigneeSelect id={id} value={a.assignee} names={names} empty="À désigner" onChange={(assignee) => put({ assignee })} />}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Échéance" hint="Jours ouvrés">
            {(id) => (
              <NumberInput id={id} value={a.dueDays} onValue={(n) => n !== null && n >= 0 && put({ dueDays: Math.min(120, Math.round(n)) })} />
            )}
          </Field>
          <Field label="Priorité">
            {(id) => <Select id={id} value={a.priority} onChange={(e) => put({ priority: e.target.value as Priority })} options={PRIORITIES} />}
          </Field>
        </div>
        <Field label="Activité" optional>
          {(id) => (
            <Select
              id={id}
              empty="Aucune"
              value={a.activityId ?? ''}
              onChange={(e) => put({ activityId: e.target.value || null })}
              options={refs.activities.map((x) => [x.id, x.name] as [string, string])}
            />
          )}
        </Field>
        <Field label="Livrable attendu" optional>
          {(id) => <Input id={id} value={a.deliverable ?? ''} onChange={(e) => put({ deliverable: e.target.value || undefined })} />}
        </Field>
      </>
    );
  if (a.kind === 'agent')
    return (
      <>
        <Field label="Agent" hint={AGENTS[a.agent as 'analyse']?.job}>
          {(id) => (
            <Select
              id={id}
              value={a.agent}
              onChange={(e) => put({ agent: e.target.value })}
              options={AGENT_KEYS.map((k) => [k, AGENTS[k].name] as [string, string])}
            />
          )}
        </Field>
        <Field label="Consigne" optional>
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              className="min-h-0"
              value={a.instruction ?? ''}
              onChange={(e) => put({ instruction: e.target.value || undefined })}
            />
          )}
        </Field>
      </>
    );
  if (a.kind === 'webhook') return <CallForm a={a} put={put} />;
  return (
    <>
      <Field label="Message">{(id) => <Input id={id} value={a.title} maxLength={160} onChange={(e) => put({ title: e.target.value })} />}</Field>
      <Field label="Précision" optional>
        {(id) => <Textarea id={id} rows={2} className="min-h-0" value={a.body ?? ''} onChange={(e) => put({ body: e.target.value || undefined })} />}
      </Field>
      <Field label="Destinataires">
        {(id) => (
          <div>
            <ul className="mb-1.5 flex flex-wrap gap-1.5">
              {a.to.map((t) => (
                <li key={t} className="inline-flex items-center gap-1 rounded-sm bg-white py-0.5 pr-1 pl-2 text-xs">
                  {names.who(t)}
                  <button
                    type="button"
                    aria-label={`Retirer ${names.who(t)}`}
                    className="rounded-sm px-0.5 hover:text-critique"
                    onClick={() => put({ to: a.to.filter((x) => x !== t) })}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <AssigneeSelect
              id={id}
              value={null}
              empty="Ajouter un destinataire"
              names={names}
              onChange={(t) => t && !a.to.includes(t) && put({ to: [...a.to, t] })}
            />
          </div>
        )}
      </Field>
      <Checkbox checked={!!a.email} onChange={(e) => put({ email: e.target.checked || undefined })} label="Envoyer aussi par courriel" />
    </>
  );
}

function CallForm({ a, put }: { a: Extract<StepAction, { kind: 'webhook' }>; put(x: any): void }) {
  const q = useApi<{ id: string; name: string; kind: string; status: string }[]>('/workflows/cibles', { staleTime: 60_000 }),
    list = q.data ?? [],
    picked = list.find((x) => x.id === a.connectionId),
    ready = a.connectionId ? picked?.status === 'operationnelle' : list.some((x) => x.kind === 'webhook' && x.status === 'operationnelle');
  return (
    <>
      <Field label="Événement" hint="Lettres minuscules, chiffres et points. Le système qui reçoit l’appel s’y repère.">
        {(id) => <Input id={id} value={a.event} onChange={(e) => put({ event: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '_') })} />}
      </Field>
      <Field label="Destination">
        {(id) => (
          <Select
            id={id}
            empty="Tous les webhooks sortants"
            value={a.connectionId ?? ''}
            onChange={(e) => put({ connectionId: e.target.value || undefined })}
            options={list.map((x) => [x.id, x.name] as [string, string])}
          />
        )}
      </Field>
      {q.data && !ready && (
        <p className="text-xs text-attention-texte">
          {a.connectionId
            ? 'Cette connexion n’est pas opérationnelle : l’appel échouera, et la trace de l’affaire le dira.'
            : 'Aucun webhook sortant n’est opérationnel : l’appel échouera, et la trace de l’affaire le dira.'}
        </p>
      )}
    </>
  );
}

/* ---------- Passage ---------- */
export function LinkPanel({
  g,
  l,
  names,
  change,
  locked,
  onStep,
  onRemove,
  onInsert,
  onFirst,
}: {
  g: WorkflowGraph;
  l: WorkflowLink;
  names: Names;
  change(p: Partial<WorkflowLink>, label: string): void;
  locked: boolean;
  onStep(k: string): void;
  onRemove(): void;
  onInsert(): void;
  onFirst(): void;
}) {
  const from = stepOf(g, l.from),
    siblings = linksFrom(g, l.from),
    cond = l.when,
    tests = cond?.tests ?? [],
    set = (c: Condition | null, t = 'Condition du passage') => change({ when: c }, t),
    rank = siblings.filter((x) => x.when?.tests.length).findIndex((x) => x.id === l.id);
  return (
    <fieldset disabled={locked} className="contents">
      <div key={l.id} className="space-y-4">
        <div className="space-y-3">
          <div>
            <p className="text-xs text-gris">Depuis</p>
            <button type="button" className="lien text-sm font-medium" onClick={() => onStep(l.from)}>
              {from?.label}
            </button>
          </div>
          <Field label="Vers">
            {(id) => (
              <Select
                id={id}
                value={l.to}
                onChange={(e) => change({ to: e.target.value }, 'Étape suivante')}
                options={g.steps
                  .filter((s) => s.key !== l.from && (s.key === l.to || !siblings.some((x) => x.to === s.key)))
                  .map((s) => [s.key, s.label] as [string, string])}
              />
            )}
          </Field>
        </div>
        <Segmented<'defaut' | 'condition'>
          label="Quand suivre ce passage"
          value={cond === null ? 'defaut' : 'condition'}
          onChange={(v) =>
            set(v === 'defaut' ? null : { mode: 'toutes', tests: tests.length ? tests : [{ fact: 'type_offre', op: 'parmi', value: [] }] })
          }
          options={[
            ['defaut', siblings.length > 1 ? 'Sinon' : 'Toujours'],
            ['condition', 'Sous condition'],
          ]}
        />
        {cond === null ? (
          <p className="text-sm text-gris">Suivi quand aucun autre passage de cette étape ne s’applique. Chaque étape en a exactement un.</p>
        ) : (
          <div className="space-y-3">
            {tests.length > 1 && (
              <Field label="Il faut que">
                {(id) => (
                  <Select
                    id={id}
                    value={cond.mode}
                    onChange={(e) => set({ ...cond, mode: e.target.value as 'une' })}
                    options={{ toutes: 'toutes les conditions soient remplies', une: 'au moins une condition soit remplie' }}
                  />
                )}
              </Field>
            )}
            {tests.map((t, i) => (
              <TestForm
                key={i}
                t={t}
                names={names}
                set={(x) => set({ ...cond, tests: tests.map((y, k) => (k === i ? x : y)) })}
                remove={() => set({ ...cond, tests: tests.filter((_, k) => k !== i) }, 'Condition retirée')}
              />
            ))}
            <Button
              small
              icon={Plus}
              onClick={() => set({ ...cond, tests: [...tests, { fact: 'montant', op: 'min', value: 100000 }] }, 'Condition ajoutée')}
            >
              Ajouter une condition
            </Button>
            {tests.length > 0 && <p className="rounded-md bg-voile px-3 py-2 text-sm">Suivi si {readCondition(cond, names.lists)}.</p>}
            {rank > 0 && (
              <div className="flex items-start gap-2 text-xs text-gris">
                <p className="flex-1">Les passages conditionnels s’examinent dans l’ordre : celui-ci vient en position {rank + 1}.</p>
                <Button small icon={ArrowUp} onClick={onFirst}>
                  Examiner avant
                </Button>
              </div>
            )}
          </div>
        )}
        <Field label="Libellé sur le schéma" optional hint="À défaut, la condition s’affiche.">
          {(id) => (
            <Input
              id={id}
              value={l.label ?? ''}
              maxLength={60}
              onChange={(e) => change({ label: e.target.value || undefined }, 'Libellé du passage')}
            />
          )}
        </Field>
        {!locked && (
          <div className="flex flex-wrap gap-2 border-t border-filet pt-4">
            <Button small icon={Plus} onClick={onInsert}>
              Insérer une étape
            </Button>
            <Button small kind="danger" icon={Trash2} onClick={onRemove}>
              Supprimer le passage
            </Button>
          </div>
        )}
      </div>
    </fieldset>
  );
}
const OPS: Record<string, [Op, string][]> = {
  choix: [
    ['parmi', 'est'],
    ['hors', 'n’est pas'],
  ],
  liste: [
    ['parmi', 'comprend'],
    ['hors', 'ne comprend pas'],
  ],
  nombre: [
    ['min', 'au moins'],
    ['max', 'au plus'],
  ],
  oui_non: [
    ['vrai', 'oui'],
    ['faux', 'non'],
  ],
};
/** Valeurs proposées pour un fait : celles de l'application, ou les divisions et activités de l'entreprise. */
export function useFactOptions() {
  const { refs } = useSession();
  return (k: FactKey): [string, string][] => {
    const s = factSpec(k);
    return s.source === 'divisions'
      ? refs.divisions.map((d) => [d.id, d.name])
      : s.source === 'activites'
        ? refs.activities.map((d) => [d.id, d.name])
        : Object.entries(s.options ?? {}).map(([a, b]) => [a, String(b)]);
  };
}
function TestForm({ t, set, remove, names: _n }: { t: Test; set(t: Test): void; remove(): void; names: Names }) {
  const options = useFactOptions(),
    s = factSpec(t.fact),
    ops = OPS[s.kind]!,
    list = Array.isArray(t.value) ? t.value : [];
  const fact = (k: FactKey) => {
    const n = factSpec(k).kind;
    set(n === 'nombre' ? { fact: k, op: 'min', value: 0 } : n === 'oui_non' ? { fact: k, op: 'vrai' } : { fact: k, op: 'parmi', value: [] });
  };
  return (
    <div className="rounded-md bg-fond p-3">
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1 space-y-2">
          <Select
            aria-label="Information testée"
            value={t.fact}
            onChange={(e) => fact(e.target.value as FactKey)}
            options={(Object.keys(FACTS) as FactKey[]).map((k) => [k, FACTS[k].label] as [string, string])}
          />
          <div className="flex items-center gap-2">
            <Select
              aria-label="Comparaison"
              className="w-auto min-w-28"
              value={t.op}
              onChange={(e) => set({ ...t, op: e.target.value as Op })}
              options={ops}
            />
            {s.kind === 'nombre' && (
              <>
                <NumberInput aria-label="Valeur" value={t.value as number} onValue={(n) => set({ ...t, value: n ?? undefined })} />
                <span className="shrink-0 text-xs text-gris">{s.unit}</span>
              </>
            )}
          </div>
        </div>
        <IconButton small icon={X} label="Retirer la condition" onClick={remove} />
      </div>
      {(s.kind === 'choix' || s.kind === 'liste') && (
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {options(t.fact).map(([v, l]) => (
            <Checkbox
              key={v}
              checked={list.includes(v)}
              onChange={() => set({ ...t, value: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] })}
              label={l.split(',')[0]}
            />
          ))}
        </div>
      )}
    </div>
  );
}
