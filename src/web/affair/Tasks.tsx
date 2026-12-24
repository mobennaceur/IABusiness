import { CalendarSync, Check, LayoutList, MessageSquare, Network, Plus, Sparkles, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { PHASES, SECTIONS, TASK_STATUSES, type Phase, type TaskStatus } from '@shared/domain.ts';
import { days, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { running, useAct, useApi, useSession } from '../lib/hooks.tsx';
import {
  Button,
  cx,
  Empty,
  Field,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  NumberInput,
  PersonCell,
  PersonSelect,
  Pie,
  Priority,
  Scroll,
  SearchBox,
  Segmented,
  Filter,
  Select,
  Swatch,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { WorkflowGraph } from '../workflow/Graph.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { EngineModal } from './Engine.tsx';
import { TaskDrawer } from './TaskDrawer.tsx';

export const TASK_TONE: Record<TaskStatus, 'neutre' | 'info' | 'critique' | 'attention' | 'succes'> = {
  a_faire: 'neutre',
  en_cours: 'info',
  bloquee: 'critique',
  a_valider: 'attention',
  validee: 'succes',
  annulee: 'neutre',
};
export const TaskStatusTag = ({ status, late }: { status: TaskStatus; late?: boolean }) => (
  <span className="inline-flex flex-wrap gap-1">
    <Tag tone={TASK_TONE[status]}>{TASK_STATUSES[status]}</Tag>
    {late && status !== 'bloquee' && <Tag tone="critique">En retard</Tag>}
  </span>
);
const GROUPS = { phase: 'Phase', activite: 'Activité', personne: 'Responsable', statut: 'Statut' };
/** Les deux vues partagent les filtres, la tâche ouverte et l'adresse : passer de l'une à l'autre ne fait rien perdre. */
export function Tasks() {
  const { a, base, can, jobs, open } = useAffair(),
    { me } = useSession(),
    [p, setP] = useSearchParams(),
    q = useApi<any>(`${base}/taches`),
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
    ask = useAsk();
  const [plan, setPlan] = useState<null | 'creer' | 'completer'>(null),
    [add, setAdd] = useState<any>(null),
    job = running(jobs, 'plan'),
    view = (g('vue') || 'detail') as 'detail' | 'workflow';
  const run = useAct((b: { engine: string; mode: string }) => api.post(`${base}/plan`, b), {
      done: 'Génération du plan lancée',
      onDone: () => setPlan(null),
    }),
    shift = useAct(() => api.post<any>(`${base}/plan/recaler`), {
      done: (r) =>
        r.feasible
          ? 'Planning recalé sur la date de remise'
          : `Planning recalé, mais il manque ${plural(r.length - r.window, 'jour ouvré', 'jours ouvrés')}`,
    });
  const tasks: any[] = q.data?.tasks ?? [];
  const shown = useMemo(() => {
    const w = g('q').toLowerCase();
    return tasks.filter(
      (t) =>
        (!g('qui') || (g('qui') === 'moi' ? t.mine : t.assignee?.id === g('qui'))) &&
        (!g('activite') || (g('activite') === 'aucune' ? !t.activity : t.activity?.id === g('activite'))) &&
        (!g('statut') ||
          (g('statut') === 'retard'
            ? t.late
            : g('statut') === 'a_revoir'
              ? t.review === 'a_revoir'
              : g('statut') === 'ouvertes'
                ? !['validee', 'annulee'].includes(t.status)
                : t.status === g('statut'))) &&
        (g('statut') === 'annulee' || t.status !== 'annulee') &&
        (!w || `${t.code} ${t.title} ${t.family ?? ''}`.toLowerCase().includes(w)),
    );
  }, [tasks, p]);
  const acts = [...new Map(tasks.filter((t) => t.activity).map((t) => [t.activity.id, t.activity])).values()],
    people = [...new Map(tasks.filter((t) => t.assignee).map((t) => [t.assignee.id, t.assignee])).values()].sort((x: any, y: any) =>
      x.lastName.localeCompare(y.lastName),
    ),
    filtered = ['qui', 'activite', 'statut', 'q'].some((k) => p.get(k));
  const shownTask = g('tache') ? tasks.find((t) => t.id === g('tache') || t.code === g('tache')) : null,
    steer = can('analyse.lancer') && open,
    late = tasks.filter((t) => t.late).length,
    raw = tasks.filter((t) => t.review === 'a_revoir' && t.status !== 'annulee' && (can('tache.affecter') || me.leads.includes(t.activity?.id))),
    marks = shown.filter((t) => t.kind === 'jalon').length,
    m = q.data?.projection;
  const keep = useAct(() => api.post<any>(`${base}/plan/relecture`, { ids: raw.map((t) => t.id), decision: 'garder' }), {
    done: (r) => `${plural(r.done, 'tâche gardée', 'tâches gardées')}. Leurs responsables sont prévenus.`,
    onDone: () => {
      if (g('statut') === 'a_revoir') set('statut', '');
    },
  });
  return (
    <Wrap className="space-y-4">
      <Loader query={q}>
        {() =>
          !tasks.length ? (
            <Empty
              icon={Network}
              title={job ? 'Le plan de travail se construit' : 'Le plan de travail n’est pas encore établi'}
              action={
                !job &&
                steer &&
                (a.stage === 'qualification' ? (
                  <Button to={base}>Prendre la décision de répondre</Button>
                ) : (
                  <Button kind="primaire" icon={Wand2} onClick={() => setPlan('creer')}>
                    Générer le plan de travail
                  </Button>
                ))
              }
            >
              {job
                ? 'Il s’affichera dès que le calage sur la date de remise sera terminé.'
                : a.stage === 'qualification'
                  ? 'Il s’établit une fois la décision prise, à partir des exigences relevées dans le dossier.'
                  : 'Les tâches viennent des constats du dossier, hors ceux que vous avez écartés. Chacune couvre des exigences et reçoit une activité, un responsable, des dépendances, une charge et des critères d’acceptation.'}
            </Empty>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label="Vue"
                  value={view}
                  onChange={(v) => set('vue', v === 'detail' ? '' : v)}
                  options={[
                    [
                      'detail',
                      <>
                        <LayoutList size={15} aria-hidden />
                        Détail
                      </>,
                    ],
                    [
                      'workflow',
                      <>
                        <Network size={15} aria-hidden />
                        Workflow
                      </>,
                    ],
                  ]}
                />
                <Filter
                  aria-label="Personne"
                  className="max-w-36"
                  empty="Tout le monde"
                  value={g('qui')}
                  onChange={(e) => set('qui', e.target.value)}
                  options={[
                    ...(tasks.some((t) => t.mine) ? [['moi', 'Mes tâches'] as [string, string]] : []),
                    ...people.map((x: any) => [x.id, `${x.lastName} ${x.firstName}`] as [string, string]),
                  ]}
                />
                <Filter
                  aria-label="Activité"
                  className="max-w-40"
                  empty="Toutes les activités"
                  value={g('activite')}
                  onChange={(e) => set('activite', e.target.value)}
                  options={[...acts.map((x: any) => [x.id, x.name] as [string, string]), ['aucune', 'Pilotage de l’offre']]}
                />
                <Filter
                  aria-label="Statut"
                  empty="Tous les statuts"
                  value={g('statut')}
                  onChange={(e) => set('statut', e.target.value)}
                  options={{ ouvertes: 'À terminer', retard: 'En retard', ...(raw.length ? { a_revoir: 'À relire' } : {}), ...TASK_STATUSES }}
                />
                <SearchBox value={g('q')} onChange={(v) => set('q', v)} placeholder="Chercher" className="w-32" />
                {view === 'detail' && (
                  <Filter
                    aria-label="Regrouper par"
                    className="max-w-32"
                    value={g('par') || 'phase'}
                    onChange={(e) => set('par', e.target.value === 'phase' ? '' : e.target.value)}
                    options={Object.entries(GROUPS).map(([k, l]) => [k, `Par ${l.toLowerCase()}`])}
                  />
                )}
                {filtered && (
                  <Button
                    small
                    kind="discret"
                    onClick={() =>
                      setP(
                        (x) => {
                          for (const k of ['qui', 'activite', 'statut', 'q']) x.delete(k);
                          return x;
                        },
                        { replace: true },
                      )
                    }
                  >
                    Effacer
                  </Button>
                )}
                <div className="ml-auto flex gap-2">
                  {(can('tache.creer') || can('tache.affecter.activite')) && open && (
                    <Button icon={Plus} onClick={() => setAdd({})}>
                      Ajouter
                    </Button>
                  )}
                  {steer && (
                    <Menu
                      label="Plan"
                      items={[
                        can('tache.affecter') && {
                          label: 'Recaler sur la date de remise',
                          icon: CalendarSync,
                          hint: 'Replace les tâches restantes',
                          run: async () => {
                            if (
                              (await ask({
                                title: 'Recaler le planning',
                                action: 'Recaler',
                                body: 'Les dates des tâches non terminées seront recalculées à partir d’aujourd’hui, selon leurs dépendances et leur charge.',
                              })) !== null
                            )
                              shift.mutate();
                          },
                        },
                        {
                          label: 'Compléter depuis l’analyse',
                          icon: Sparkles,
                          hint: 'Ajoute les tâches manquantes',
                          run: () => setPlan('completer'),
                        },
                        {
                          label: 'Régénérer le plan',
                          icon: Wand2,
                          hint: 'Recalcule les tâches que personne n’a touchées',
                          run: () => setPlan('creer'),
                        },
                      ]}
                    />
                  )}
                </div>
              </div>
              <p className="text-sm text-gris">
                {filtered
                  ? `${plural(shown.length, 'élément affiché', 'éléments affichés')} sur ${tasks.filter((t) => t.status !== 'annulee').length}`
                  : [plural(shown.length - marks, 'tâche'), marks && plural(marks, 'jalon')].filter(Boolean).join(' et ')}
                .{' '}
                {m?.finish && !a.submittedAt && (
                  <>
                    Fin au plus tôt le <span className="chiffres font-medium text-encre">{formatDay(m.finish)}</span>,{' '}
                    {m.margin === null ? (
                      ''
                    ) : m.margin < 0 ? (
                      <span className="font-medium text-critique">{plural(-m.margin, 'jour ouvré', 'jours ouvrés')} de trop</span>
                    ) : m.margin === 0 ? (
                      <span className="font-medium text-attention-texte">sans marge avant la remise</span>
                    ) : (
                      `${plural(m.margin, 'jour ouvré', 'jours ouvrés')} de marge avant la remise`
                    )}
                    .{' '}
                  </>
                )}
                {late > 0 && <span className="font-medium text-critique">{plural(late, 'tâche')} en retard.</span>}
              </p>
              {raw.length > 0 && open && (
                <Notice
                  tone="info"
                  title={`${plural(raw.length, 'tâche générée attend', 'tâches générées attendent')} votre relecture`}
                  actions={
                    <span className="flex flex-wrap gap-2">
                      {g('statut') !== 'a_revoir' && (
                        <Button small onClick={() => set('statut', 'a_revoir')}>
                          Les relire
                        </Button>
                      )}
                      <Button small kind="primaire" icon={Check} busy={keep.isPending} onClick={() => keep.mutate()}>
                        {raw.length > 1 ? 'Tout garder' : 'Garder'}
                      </Button>
                    </span>
                  }
                >
                  Ouvrez-en une pour la corriger, la confier à quelqu’un d’autre ou la retirer. D’ici là, son responsable n’est pas prévenu et rien ne
                  part vers votre outil de projet.
                </Notice>
              )}
              {view === 'workflow' ? (
                <WorkflowGraph
                  data={q.data}
                  affair={a}
                  visible={new Set(shown.map((t) => t.id))}
                  selected={shownTask?.id ?? null}
                  onPick={(id) => set('tache', id)}
                />
              ) : (
                <List
                  tasks={shown}
                  by={(g('par') || 'phase') as keyof typeof GROUPS}
                  onPick={(id) => set('tache', id)}
                  me={me.id}
                  edges={q.data.edges}
                  all={tasks}
                />
              )}
            </>
          )
        }
      </Loader>
      {shownTask && (
        <TaskDrawer
          key={shownTask.id}
          id={shownTask.id}
          data={q.data}
          onClose={() => set('tache', '')}
          onPick={(id) => set('tache', id)}
          onSub={(t) => setAdd({ parentId: t.id, activityId: t.activity?.id ?? null, parent: t })}
        />
      )}
      {plan && (
        <EngineModal
          title={plan === 'creer' ? (tasks.length ? 'Régénérer le plan de travail' : 'Générer le plan de travail') : 'Compléter le plan'}
          action={plan === 'creer' ? 'Générer' : 'Compléter'}
          busy={run.isPending}
          onClose={() => setPlan(null)}
          onRun={(engine) => run.mutate({ engine, mode: plan })}
          what={{
            claude:
              'Claude adapte le découpage au dossier : tâches propres à ce client, justification, charge, dépendances et critères d’acceptation. Une tâche sans exigence ni justification est rejetée.',
            regles:
              'Le moteur de règles compose le plan à partir des constats qui n’ont pas été écartés et des modules de travail du référentiel. Une activité sans exigence correspondante ne reçoit pas de tâche.',
          }}
        >
          {tasks.length > 0 && (
            <Notice>
              {plan === 'creer'
                ? 'Toute tâche commencée, modifiée, réattribuée, commentée ou saisie à la main est conservée. Les nouvelles exigences qui la concernent lui sont rattachées.'
                : 'Aucune tâche existante n’est modifiée.'}
            </Notice>
          )}
        </EngineModal>
      )}
      {add && <TaskModal init={add} tasks={tasks} onClose={() => setAdd(null)} />}
    </Wrap>
  );
}
function List({
  tasks,
  by,
  onPick,
  me,
  edges,
  all,
}: {
  tasks: any[];
  by: keyof typeof GROUPS;
  onPick(id: string): void;
  me: string;
  edges: { taskId: string; dependsOnId: string }[];
  all: any[];
}) {
  const { base, open } = useAffair(),
    { refs } = useSession(),
    give = useAct((x: { id: string; to: string }) => api.patch(`${base}/taches/${x.id}`, { assigneeId: x.to }), { done: 'Tâche réaffectée' });
  const key = (t: any): [string, string] =>
    by === 'phase'
      ? [t.phase, PHASES[t.phase as Phase]]
      : by === 'activite'
        ? [t.activity?.name ?? '', t.activity?.name ?? 'Pilotage de l’offre']
        : by === 'personne'
          ? [t.assignee?.id ?? '', t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}` : 'Sans responsable']
          : [t.status, TASK_STATUSES[t.status as TaskStatus]];
  const order = by === 'phase' ? Object.keys(PHASES) : by === 'statut' ? ['bloquee', 'a_valider', 'en_cours', 'a_faire', 'validee', 'annulee'] : null,
    roots = tasks.filter((t) => !t.parentId || !tasks.some((x) => x.id === t.parentId)),
    groups = [...Map.groupBy(roots, (t) => key(t)[0]).entries()].sort((x, y) =>
      order ? order.indexOf(x[0]) - order.indexOf(y[0]) : key(x[1][0])[1].localeCompare(key(y[1][0])[1]),
    );
  /** Ce que la tâche attend, en clair : le code suffit dans la liste, l'intitulé se lit au survol et à la lecture d'écran. */
  const byId = new Map(all.map((t) => [t.id, t])),
    before = Map.groupBy(edges, (e) => e.taskId);
  const row = (t: any, sub = false): React.ReactNode => {
    const lead = t.activity && refs.activities.some((x) => x.id === t.activity.id && x.leadId === me);
    return (
      <tr
        key={t.id}
        className="ouvrable cursor-pointer"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('select,button,a')) onPick(t.id);
        }}
      >
        <td className="chiffres w-12 text-xs text-gris">{t.code}</td>
        <td className={cx(sub && 'pl-8!')}>
          <button
            type="button"
            onClick={() => onPick(t.id)}
            className={cx('text-left font-medium hover:text-accent', t.kind === 'jalon' && 'text-encre italic')}
          >
            {t.title}
          </button>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs text-gris">
            {t.activity ? (
              <span className="inline-flex items-center gap-1">
                <Swatch color={t.activity.color} />
                {t.activity.name}
              </span>
            ) : t.kind === 'jalon' ? (
              'Point de validation'
            ) : (
              'Pilotage de l’offre'
            )}
            {t.findings.length > 0 && <span>{plural(t.findings.length, 'exigence')}</span>}
            {t.deliverables.length > 0 && (
              <span>
                {t.deliverables.filter((d: any) => d.status === 'valide').length} livrable{t.deliverables.length > 1 ? 's' : ''} validé
                {t.deliverables.length > 1 ? 's' : ''} sur {t.deliverables.length}
              </span>
            )}
            {t.comments > 0 && (
              <span className="inline-flex items-center gap-0.5">
                <MessageSquare size={11} aria-hidden />
                {t.comments}
                <span className="sr-only"> commentaires</span>
              </span>
            )}
            {t.blocking && <span className="font-medium text-critique">retient d’autres tâches</span>}
            {t.critical && t.status !== 'validee' && <span className="font-medium text-encre">chemin critique</span>}
          </span>
        </td>
        <td className="w-10">
          <Priority value={t.priority} />
        </td>
        <td className="w-48">
          <PersonCell
            person={t.assignee}
            activityId={t.activity?.id}
            editable={t.canWrite && open && (lead || (!t.limited && t.canValidate)) && t.status !== 'validee' && !t.gate}
            onChange={(to) => give.mutate({ id: t.id, to })}
          />
        </td>
        <td className="chiffres w-28 whitespace-nowrap">
          {t.startOn && t.startOn !== t.dueOn ? `${formatDay(t.startOn, 'court')} au ` : ''}
          <span className={cx(t.late && 'font-bold text-critique')}>{formatDay(t.dueOn, 'court')}</span>
        </td>
        <td className="chiffres w-24 text-xs text-gris">
          {(before.get(t.id) ?? [])
            .map((e) => byId.get(e.dependsOnId))
            .filter(Boolean)
            .map((x, i) => (
              <span key={x.id} title={x.title} className={cx(x.status !== 'validee' && 'font-medium text-encre')}>
                {i > 0 && ', '}
                {x.code}
                <span className="sr-only"> {x.title}</span>
              </span>
            ))}
        </td>
        <td className="num w-16">{t.effortDays ? days(t.effortDays) : ''}</td>
        <td className="w-14">
          <Pie value={t.status === 'validee' ? 100 : t.progress} tone={t.status === 'validee' ? 'var(--color-succes)' : undefined} />
        </td>
        <td className="w-32">{t.review === 'a_revoir' ? <Tag tone="info">À relire</Tag> : <TaskStatusTag status={t.status} late={t.late} />}</td>
      </tr>
    );
  };
  if (!tasks.length) return <Empty title="Aucune tâche ne correspond à ces filtres" />;
  return (
    <Scroll>
      <table className="grille min-w-[62rem]">
        <thead>
          <tr>
            <th>N°</th>
            <th>Tâche</th>
            <th>
              <span className="sr-only">Priorité</span>
            </th>
            <th>Responsable</th>
            <th>Dates</th>
            <th>Après</th>
            <th className="num">Charge</th>
            <th>
              <span className="sr-only">Avancement</span>
            </th>
            <th>Statut</th>
          </tr>
        </thead>
        {groups.map(([k, list]) => {
          const all = list.flatMap((t) => [t, ...tasks.filter((x) => x.parentId === t.id)]),
            done = all.filter((t) => t.status === 'validee').length;
          return (
            <tbody key={k}>
              <tr>
                <th colSpan={9} scope="colgroup" className="bg-fond text-sm! font-bold! text-encre!">
                  {key(list[0])[1]}{' '}
                  <span className="chiffres font-normal text-gris">
                    {done} sur {all.length}
                  </span>
                </th>
              </tr>
              {list.map((t) => [row(t), ...tasks.filter((x) => x.parentId === t.id).map((x) => row(x, true))])}
            </tbody>
          );
        })}
      </table>
    </Scroll>
  );
}
export function TaskModal({ init, tasks, onClose }: { init: any; tasks: any[]; onClose(): void }) {
  const { base } = useAffair(),
    { refs, me, can } = useSession(),
    found = useApi<any[]>(`${base}/constats`),
    only = !can('tache.creer') && me.leads.length ? me.leads : null;
  const [v, set] = useState({
    title: '',
    description: '',
    rationale: '',
    phase: init.parent?.phase ?? 'production',
    activityId: init.activityId ?? only?.[0] ?? null,
    assigneeId: null as string | null,
    priority: 'P3',
    startOn: '',
    dueOn: init.parent?.dueOn ?? '',
    effortDays: null as number | null,
    acceptance: '',
    deliverable: '',
    section: '',
    findingIds: [] as string[],
    dependsOn: [] as string[],
    parentId: init.parentId ?? null,
  });
  const act = useAct(
    () =>
      api.post(`${base}/taches`, {
        title: v.title,
        description: v.description,
        rationale: v.rationale,
        phase: v.phase,
        activityId: v.activityId,
        assigneeId: v.assigneeId,
        parentId: v.parentId,
        priority: v.priority,
        startOn: v.startOn || null,
        dueOn: v.dueOn || null,
        effortDays: v.effortDays,
        findingIds: v.findingIds,
        dependsOn: v.dependsOn,
        acceptance: v.acceptance
          .split('\n')
          .map((x) => x.trim())
          .filter((x) => x.length > 1)
          .map((text) => ({ text, done: false })),
        deliverables: v.deliverable.trim() ? [{ title: v.deliverable.trim(), section: v.section || null }] : [],
      }),
    { done: (r: any) => `Tâche ${r.code} créée`, onDone: onClose },
  );
  const req = (found.data ?? []).filter((f) => f.obligation !== 'information' && f.status !== 'rejete');
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={init.parent ? `Ajouter une sous-tâche à ${init.parent.code}` : 'Ajouter une tâche'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={v.title.trim().length < 4 || v.rationale.trim().length < 10}
            onClick={() => act.mutate()}
          >
            Créer la tâche
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Intitulé" className="sm:col-span-2" hint="Un verbe et un résultat propre à ce dossier.">
          {(id) => <Input id={id} autoFocus value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} />}
        </Field>
        <Field label="Pourquoi cette tâche" className="sm:col-span-2" hint="Exigence, risque ou critère auquel elle répond.">
          {(id) => <Input id={id} value={v.rationale} onChange={(e) => set({ ...v, rationale: e.target.value })} />}
        </Field>
        <Field label="Description" optional className="sm:col-span-2">
          {(id) => <Textarea id={id} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} />}
        </Field>
        <Field label="Activité">
          {(id) => (
            <Select
              id={id}
              empty={only ? undefined : 'Pilotage de l’offre'}
              value={v.activityId ?? ''}
              onChange={(e) => set({ ...v, activityId: e.target.value || null, assigneeId: null })}
              options={refs.activities.filter((x) => !only || only.includes(x.id)).map((x) => [x.id, x.name])}
            />
          )}
        </Field>
        <Field label="Responsable" hint={!v.assigneeId ? 'À défaut, le responsable de l’activité.' : undefined}>
          {(id) => (
            <PersonSelect
              id={id}
              value={v.assigneeId}
              activityId={v.activityId}
              onChange={(x) => set({ ...v, assigneeId: x })}
              empty="Responsable de l’activité"
            />
          )}
        </Field>
        {!init.parent && (
          <Field label="Phase">
            {(id) => <Select id={id} value={v.phase} onChange={(e) => set({ ...v, phase: e.target.value })} options={PHASES} />}
          </Field>
        )}
        <Field label="Priorité">
          {(id) => (
            <Select
              id={id}
              value={v.priority}
              onChange={(e) => set({ ...v, priority: e.target.value })}
              options={{ P1: '1, critique', P2: '2, haute', P3: '3, normale', P4: '4, basse' }}
            />
          )}
        </Field>
        <Field label="Début" optional>
          {(id) => <Input id={id} type="date" value={v.startOn} onChange={(e) => set({ ...v, startOn: e.target.value })} />}
        </Field>
        <Field label="Échéance" optional>
          {(id) => <Input id={id} type="date" value={v.dueOn} onChange={(e) => set({ ...v, dueOn: e.target.value })} />}
        </Field>
        <Field label="Charge estimée, en jours" optional>
          {(id) => <NumberInput id={id} value={v.effortDays} onValue={(x) => set({ ...v, effortDays: x })} />}
        </Field>
        <Field label="Dépend de" optional>
          {(id) => (
            <MultiSelect
              id={id}
              value={v.dependsOn}
              onChange={(x) => set({ ...v, dependsOn: x })}
              options={tasks.filter((t) => t.status !== 'annulee' && t.id !== init.parentId).map((t) => [t.id, `${t.code} ${t.title}`])}
              placeholder="Choisir une tâche"
            />
          )}
        </Field>
        <Field label="Exigences couvertes" optional className="sm:col-span-2">
          {(id) => (
            <MultiSelect
              id={id}
              value={v.findingIds}
              onChange={(x) => set({ ...v, findingIds: x })}
              options={req.map((f) => [f.id, `${f.code} ${f.title}`])}
              placeholder="Rattacher une exigence"
            />
          )}
        </Field>
        <Field label="Livrable attendu" optional>
          {(id) => <Input id={id} value={v.deliverable} onChange={(e) => set({ ...v, deliverable: e.target.value })} />}
        </Field>
        <Field label="Rubrique de la proposition" optional hint="Le livrable validé alimentera cette rubrique.">
          {(id) => <Select id={id} empty="Aucune" value={v.section} onChange={(e) => set({ ...v, section: e.target.value })} options={SECTIONS} />}
        </Field>
        <Field label="Critères d’acceptation" optional className="sm:col-span-2" hint="Un critère par ligne.">
          {(id) => <Textarea id={id} value={v.acceptance} onChange={(e) => set({ ...v, acceptance: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
export function MultiSelect({
  value,
  onChange,
  options,
  placeholder,
  id,
}: {
  value: string[];
  onChange(v: string[]): void;
  options: [string, string][];
  placeholder: string;
  id?: string;
}) {
  const names = new Map(options);
  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-1.5 flex flex-wrap gap-1">
          {value.map((x) => (
            <li key={x} className="inline-flex max-w-full items-center gap-1 rounded-sm bg-voile py-0.5 pr-1 pl-1.5 text-xs">
              <span className="truncate">{names.get(x) ?? x}</span>
              <button
                type="button"
                aria-label={`Retirer ${names.get(x) ?? ''}`}
                className="font-bold hover:text-critique"
                onClick={() => onChange(value.filter((y) => y !== x))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <Select
        id={id}
        empty={placeholder}
        value=""
        onChange={(e) => e.target.value && onChange([...value, e.target.value])}
        options={options.filter(([k]) => !value.includes(k))}
      />
    </div>
  );
}
