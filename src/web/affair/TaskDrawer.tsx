import { Ban, Check, FilePen, ListPlus, MessageSquare, OctagonAlert, Pencil, Play, RotateCcw, Send, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { CATEGORIES, DELIVERABLE_STATUSES, PHASES, SECTIONS, type Category, type Phase, type Section as DeckSection } from '@shared/domain.ts';
import { days } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import {
  Button,
  Checkbox,
  Drawer,
  Fact,
  Field,
  IconButton,
  Input,
  Menu,
  Modal,
  Notice,
  NumberInput,
  PeoplePicker,
  Person,
  PersonSelect,
  Priority,
  Section,
  Select,
  Swatch,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { useAffair } from './Affair.tsx';
import { OriginTag } from './Brief.tsx';
import { D_TONE, Deliverable } from './Deliverable.tsx';
import { TaskLink } from './Shared.tsx';
import { MultiSelect, TaskStatusTag } from './Tasks.tsx';

export function TaskDrawer({
  id,
  data,
  onClose,
  onPick,
  onSub,
}: {
  id: string;
  data: any;
  onClose(): void;
  onPick(id: string): void;
  onSub(t: any): void;
}) {
  const { base, can, open } = useAffair(),
    { me } = useSession(),
    ask = useAsk(),
    t = data.tasks.find((x: any) => x.id === id),
    url = `${base}/taches/${id}`,
    [edit, setEdit] = useState(false),
    [doc, setDoc] = useState<string | null>(null);
  const status = useAct((b: { status: string; reason?: string }) => api.post(`${url}/statut`, b), { done: 'Statut mis à jour' }),
    patch = useAct((b: any) => api.patch(url, b)),
    drop = useAct(() => api.del(url), { done: 'Tâche supprimée', onDone: onClose });
  const steer = can('tache.affecter') || (t.activity && me.leads.includes(t.activity.id)),
    live = open && !['validee', 'annulee'].includes(t.status),
    write = t.canWrite && live && !(t.gate && t.gate !== 'revue'),
    before = data.edges
      .filter((e: any) => e.taskId === id)
      .map((e: any) => data.tasks.find((x: any) => x.id === e.dependsOnId))
      .filter(Boolean),
    after = data.edges
      .filter((e: any) => e.dependsOnId === id)
      .map((e: any) => data.tasks.find((x: any) => x.id === e.taskId))
      .filter(Boolean),
    subs = data.tasks.filter((x: any) => x.parentId === id),
    raw = t.review === 'a_revoir' && live && steer,
    judge = useAct((decision: 'garder' | 'supprimer') => api.post(`${base}/plan/relecture`, { ids: [id], decision }), {
      done: (_r, x) => (x === 'garder' ? 'Tâche gardée' : 'Tâche retirée du plan'),
      onDone: (_r, x) => {
        if (x === 'supprimer') onClose();
      },
    }),
    auto = t.gate && t.gate !== 'revue';
  const Rel = ({ list, label }: { list: any[]; label: string }) => (
    <div>
      <p className="text-xs text-gris">{label}</p>
      {list.length ? (
        <ul className="mt-1 space-y-1">
          {list.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => onPick(x.id)} className="flex w-full items-start gap-1.5 text-left text-sm hover:text-accent">
                <span className="chiffres text-gris">{x.code}</span>
                <span className="min-w-0 flex-1">{x.title}</span>
                <TaskStatusTag status={x.status} late={x.late} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-0.5 text-sm">Aucune</p>
      )}
    </div>
  );
  return (
    <>
      <Drawer
        open
        wide
        onClose={onClose}
        label={`Tâche ${t.code}`}
        title={
          <div>
            <p className="flex flex-wrap items-center gap-2 text-xs text-gris">
              <span className="chiffres font-medium">{t.code}</span>
              <Priority value={t.priority} />
              {t.review === 'a_revoir' ? <Tag tone="info">À relire</Tag> : <TaskStatusTag status={t.status} late={t.late} />}
              <OriginTag origin={t.origin} full />
              {t.critical && t.status !== 'validee' && <span className="font-medium text-encre">Chemin critique</span>}
            </p>
            <h2 className="mt-1 text-lg leading-snug">{t.title}</h2>
          </div>
        }
        footer={
          !t.limited && (
            <>
              {write && steer && (
                <Button icon={Pencil} onClick={() => setEdit(true)}>
                  Modifier
                </Button>
              )}
              {write && !raw && t.status === 'a_faire' && (
                <Button kind="primaire" icon={Play} busy={status.isPending} onClick={() => status.mutate({ status: 'en_cours' })}>
                  Commencer
                </Button>
              )}
              {write && t.status === 'bloquee' && (
                <Button kind="primaire" icon={Play} onClick={() => status.mutate({ status: 'en_cours' })}>
                  Lever le blocage
                </Button>
              )}
              {write &&
                ['en_cours'].includes(t.status) &&
                (!t.deliverables.some((d: any) => d.section) ||
                  t.deliverables.every((d: any) => ['soumis', 'valide'].includes(d.status) || !d.section)) && (
                  <Button kind="primaire" icon={Send} onClick={() => status.mutate({ status: 'a_valider' })}>
                    Soumettre à validation
                  </Button>
                )}
              {t.canValidate &&
                live &&
                !auto &&
                ['a_valider', 'en_cours', 'a_faire'].includes(t.status) &&
                (t.status === 'a_valider' || t.gate === 'revue' || (!t.activity && steer)) && (
                  <Button
                    kind={t.status === 'a_valider' ? 'primaire' : 'secondaire'}
                    icon={Check}
                    onClick={() => status.mutate({ status: 'validee' })}
                  >
                    Valider la tâche
                  </Button>
                )}
              {(write || t.status === 'validee') && (
                <Menu
                  label="Plus"
                  items={[
                    write &&
                      t.status !== 'bloquee' && {
                        label: 'Signaler un blocage',
                        icon: OctagonAlert,
                        run: async () => {
                          const reason = await ask({
                            title: `Signaler un blocage sur ${t.code}`,
                            action: 'Signaler',
                            reason: { label: 'Qu’est-ce qui bloque ?', hint: 'Le commercial et les contributeurs sont prévenus.' },
                          });
                          if (reason) status.mutate({ status: 'bloquee', reason });
                        },
                      },
                    write && !t.parentId && (can('tache.creer') || steer) && { label: 'Ajouter une sous-tâche', icon: ListPlus, run: () => onSub(t) },
                    t.status === 'a_valider' &&
                      t.canValidate && { label: 'Renvoyer en production', icon: Undo2, run: () => status.mutate({ status: 'en_cours' }) },
                    t.status === 'validee' &&
                      steer &&
                      open &&
                      !auto && { label: 'Rouvrir la tâche', icon: RotateCcw, run: () => status.mutate({ status: 'en_cours' }) },
                    write &&
                      steer && {
                        label: 'Annuler la tâche',
                        icon: Ban,
                        danger: true,
                        run: async () => {
                          const reason = await ask({
                            title: `Annuler ${t.code}`,
                            action: 'Annuler la tâche',
                            danger: true,
                            reason: { label: 'Motif' },
                          });
                          if (reason) status.mutate({ status: 'annulee', reason });
                        },
                      },
                    write &&
                      steer &&
                      t.status === 'a_faire' &&
                      !t.deliverables.some((d: any) => d.currentVersion) && {
                        label: 'Supprimer la tâche',
                        icon: Trash2,
                        danger: true,
                        run: async () => {
                          if (
                            (await ask({
                              title: `Supprimer ${t.code}`,
                              action: 'Supprimer',
                              danger: true,
                              body: 'Une tâche jamais commencée peut être supprimée. Elle disparaît du plan et de l’avancement.',
                            })) !== null
                          )
                            drop.mutate();
                        },
                      },
                  ]}
                />
              )}
            </>
          )
        }
      >
        <div className="space-y-7">
          {raw && (
            <Notice
              tone="info"
              title="Tâche générée, à relire"
              actions={
                <span className="flex flex-wrap gap-2">
                  <Button small kind="primaire" icon={Check} busy={judge.isPending} onClick={() => judge.mutate('garder')}>
                    Garder
                  </Button>
                  <Button small icon={Pencil} onClick={() => setEdit(true)}>
                    Corriger
                  </Button>
                  <Button small kind="danger" icon={Trash2} disabled={judge.isPending} onClick={() => judge.mutate('supprimer')}>
                    Retirer
                  </Button>
                </span>
              }
            >
              La garder prévient {t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}` : 'son responsable'}. La corriger vaut relecture.
            </Notice>
          )}
          {t.blockedReason && (
            <Notice tone="critique" title="Bloquée">
              {t.blockedReason}
            </Notice>
          )}
          {t.limited && <Notice>Cette tâche est liée à la vôtre. Son contenu est réservé à son équipe.</Notice>}
          {auto && t.status !== 'validee' && (
            <Notice>Ce point de validation se franchit de lui-même quand l’étape correspondante est approuvée.</Notice>
          )}
          {!t.limited && (
            <>
              <div className="space-y-2">
                {t.description && <p className="max-w-[72ch] text-sm leading-6">{t.description}</p>}
                <p className="max-w-[72ch] text-sm text-gris">
                  <span className="font-medium">Pourquoi.</span> {t.rationale}
                </p>
                <TaskLink id={t.id} />
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                <Fact label="Responsable" className="col-span-2">
                  {steer && write ? (
                    <PersonSelect value={t.assignee?.id} activityId={t.activity?.id} onChange={(v) => v && patch.mutate({ assigneeId: v })} />
                  ) : (
                    <Person person={t.assignee} small />
                  )}
                </Fact>
                <Fact label="Activité">
                  {t.activity ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Swatch color={t.activity.color} />
                      {t.activity.name}
                    </span>
                  ) : (
                    'Pilotage de l’offre'
                  )}
                </Fact>
                <Fact label="Phase">{PHASES[t.phase as Phase]}</Fact>
                <Fact label="Dates">
                  {t.startOn && t.startOn !== t.dueOn ? `${formatDay(t.startOn, 'court')} au ` : ''}
                  {formatDay(t.dueOn, 'court')}
                  {t.projected && t.status !== 'validee' && t.dueOn && t.projected.end > t.dueOn && (
                    <span className="block text-xs font-normal text-critique">au plus tôt le {formatDay(t.projected.end, 'court')}</span>
                  )}
                </Fact>
                <Fact label="Charge">{t.effortDays ? days(t.effortDays) : null}</Fact>
                <Fact label="Temps passé">
                  {write ? <Spent key={t.spentDays} value={t.spentDays} onSave={(v) => patch.mutate({ spentDays: v })} /> : days(t.spentDays)}
                </Fact>
                <Fact label="Avancement" className="col-span-2">
                  {write ? <Progress key={t.progress} value={t.progress} onSave={(v) => patch.mutate({ progress: v })} /> : `${t.progress} %`}
                </Fact>
                {t.contributors.length > 0 && (
                  <Fact label="Contributeurs" className="col-span-2 sm:col-span-4">
                    <span className="flex flex-wrap gap-3">
                      {t.contributors.map((x: any) => (
                        <Person key={x.id} person={x} small />
                      ))}
                    </span>
                  </Fact>
                )}
              </dl>
              {steer && live && !t.gate && t.status === 'a_faire' && (
                <Fit t={t} url={url} onGive={(to) => patch.mutate({ assigneeId: to })} busy={patch.isPending} />
              )}
              {t.deliverables.length > 0 && (
                <Section title="Livrables">
                  <ul className="liste">
                    {t.deliverables.map((d: any) => (
                      <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-filet py-2.5">
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{d.title}</span>
                          <span className="text-xs text-gris">
                            {d.section ? `Rubrique « ${SECTIONS[d.section as DeckSection]} »` : 'Hors proposition'}
                            {d.currentVersion ? `, version ${d.currentVersion}` : ''}
                          </span>
                        </span>
                        <Tag tone={D_TONE[d.status as 'valide']}>{DELIVERABLE_STATUSES[d.status as 'valide']}</Tag>
                        <Button
                          small
                          kind={d.status === 'soumis' && t.canValidate ? 'primaire' : 'secondaire'}
                          icon={FilePen}
                          onClick={() => setDoc(d.id)}
                        >
                          {d.status === 'soumis' && t.canValidate ? 'Relire' : write && d.status !== 'valide' ? 'Rédiger' : 'Ouvrir'}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              {t.acceptance.length > 0 && (
                <Section title="Critères d’acceptation">
                  <ul className="space-y-1.5">
                    {t.acceptance.map((c: any, i: number) => (
                      <li key={i}>
                        <Checkbox
                          label={c.text}
                          checked={c.done}
                          disabled={!write}
                          onChange={(e) =>
                            patch.mutate({ acceptance: t.acceptance.map((x: any, k: number) => (k === i ? { ...x, done: e.target.checked } : x)) })
                          }
                        />
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              {t.findings.length > 0 && (
                <Section title="Exigences couvertes" count={t.findings.length}>
                  <ul className="space-y-1 text-sm">
                    {t.findings.map((f: any) => (
                      <li key={f.id}>
                        <Link to={`${base}/analyse?constat=${f.code}`} className="group grid grid-cols-[2.75rem_minmax(0,1fr)_auto] gap-2">
                          <span className="chiffres text-gris">{f.code}</span>
                          <span className="group-hover:text-accent">{f.title}</span>
                          <span className="text-xs text-gris">{CATEGORIES[f.category as Category].label}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              {subs.length > 0 && (
                <Section title="Sous-tâches" count={subs.length}>
                  <ul className="space-y-1">
                    {subs.map((x: any) => (
                      <li key={x.id}>
                        <button
                          type="button"
                          onClick={() => onPick(x.id)}
                          className="flex w-full items-center gap-2 text-left text-sm hover:text-accent"
                        >
                          <span className="chiffres text-gris">{x.code}</span>
                          <span className="flex-1">{x.title}</span>
                          <Person person={x.assignee} small />
                          <TaskStatusTag status={x.status} late={x.late} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              <Section title="Dépendances">
                <div className="grid gap-5 sm:grid-cols-2">
                  <Rel list={before} label="Attend" />
                  <Rel list={after} label="Conditionne" />
                </div>
              </Section>
              <Comments type="tache" id={id} />
            </>
          )}
        </div>
      </Drawer>
      {edit && <EditTask t={t} data={data} onClose={() => setEdit(false)} />}
      {doc && <Deliverable id={doc} t={t} write={t.canWrite && open} onClose={() => setDoc(null)} />}
    </>
  );
}
/** Compétences demandées et personnes les mieux placées : la recommandation dit pourquoi, la décision reste à qui répartit. */
function Fit({ t, url, onGive, busy }: { t: any; url: string; onGive(id: string): void; busy: boolean }) {
  const q = useApi<any[]>(`${url}/ressources`),
    list = q.data ?? [];
  if (!t.skills?.length && !list.length) return null;
  return (
    <Section title="À qui la confier">
      {t.skills?.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-gris">Compétences demandées</span>
          {t.skills.map((s: string) => (
            <Tag key={s}>{s}</Tag>
          ))}
        </p>
      )}
      <ul className="mt-2 space-y-2.5">
        {list.map((p) => (
          <li key={p.userId} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{p.name}</span>
              {p.jobTitle && <span className="text-gris">, {p.jobTitle}</span>}
              <span className="block text-xs text-gris">{p.reasons.join(', ')}</span>
            </span>
            {t.assignee?.id === p.userId ? (
              <Tag tone="succes">Responsable</Tag>
            ) : (
              <Button small disabled={busy} onClick={() => onGive(p.userId)}>
                Confier
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
function Spent({ value, onSave }: { value: number; onSave(v: number): void }) {
  const [v, set] = useState<number | null>(value);
  return (
    <span className="flex items-center gap-1">
      <NumberInput
        aria-label="Temps passé en jours"
        className="h-7 w-16 py-0"
        value={v}
        onValue={set}
        onBlur={() => v !== null && v !== value && onSave(v)}
      />
      j
    </span>
  );
}
function Progress({ value, onSave }: { value: number; onSave(v: number): void }) {
  const [v, set] = useState(value);
  return (
    <span className="flex items-center gap-2">
      <input
        type="range"
        min={0}
        max={90}
        step={5}
        aria-label="Avancement"
        className="h-7 min-w-0 flex-1"
        style={{ '--part': v / 90 } as React.CSSProperties}
        value={v}
        onChange={(e) => set(+e.target.value)}
        onPointerUp={() => v !== value && onSave(v)}
        onKeyUp={() => v !== value && onSave(v)}
      />
      <span className="chiffres w-10 text-right">{v} %</span>
    </span>
  );
}
export function Comments({ type, id }: { type: string; id: string }) {
  const { base } = useAffair(),
    url = `${base}/commentaires?type=${type}&id=${id}`,
    q = useApi<any[]>(url),
    [body, set] = useState(''),
    send = useAct(() => api.post(`${base}/commentaires`, { type, id, body }), { onDone: () => set('') });
  return (
    <Section title="Échanges" count={q.data?.length}>
      <ul className="space-y-3">
        {(q.data ?? []).map((c) => (
          <li key={c.id} className="text-sm">
            <p className="flex items-center gap-2">
              <Person person={c.author} small />
              <span className="chiffres text-xs text-gris">{formatDateTime(c.createdAt)}</span>
            </p>
            <p className="mt-1 max-w-[70ch] pl-6.5 whitespace-pre-wrap">{c.body}</p>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) send.mutate();
        }}
      >
        <Textarea
          aria-label="Votre commentaire"
          placeholder="Écrire un commentaire"
          className="min-h-10"
          rows={2}
          value={body}
          onChange={(e) => set(e.target.value)}
        />
        <Button type="submit" icon={MessageSquare} busy={send.isPending} disabled={!body.trim()}>
          Envoyer
        </Button>
      </form>
    </Section>
  );
}
function EditTask({ t, data, onClose }: { t: any; data: any; onClose(): void }) {
  const { base } = useAffair(),
    { refs } = useSession(),
    found = useApi<any[]>(`${base}/constats`),
    deps0 = data.edges.filter((e: any) => e.taskId === t.id).map((e: any) => e.dependsOnId),
    [v, set] = useState({
      title: t.title,
      description: t.description,
      rationale: t.rationale,
      phase: t.phase,
      activityId: t.activity?.id ?? '',
      assigneeId: t.assignee?.id ?? null,
      priority: t.priority,
      startOn: t.startOn ?? '',
      dueOn: t.dueOn ?? '',
      effortDays: t.effortDays as number | null,
      acceptance: t.acceptance.map((x: any) => x.text).join('\n'),
      findingIds: t.findings.map((f: any) => f.id) as string[],
      dependsOn: deps0 as string[],
      contributorIds: t.contributors.map((x: any) => x.id) as string[],
      deliverables: t.deliverables.map((d: any) => ({ id: d.id, title: d.title, section: d.section ?? '', written: d.currentVersion > 0 })) as {
        id?: string;
        title: string;
        section: string;
        written?: boolean;
      }[],
    });
  const act = useAct(
    () => {
      const next: any = {
          title: v.title,
          description: v.description,
          rationale: v.rationale,
          phase: v.phase,
          activityId: v.activityId || null,
          assigneeId: v.assigneeId,
          priority: v.priority,
          startOn: v.startOn || null,
          dueOn: v.dueOn || null,
          effortDays: v.effortDays,
        },
        old: any = {
          title: t.title,
          description: t.description,
          rationale: t.rationale,
          phase: t.phase,
          activityId: t.activity?.id ?? null,
          assigneeId: t.assignee?.id ?? null,
          priority: t.priority,
          startOn: t.startOn,
          dueOn: t.dueOn,
          effortDays: t.effortDays,
        },
        b: any = Object.fromEntries(Object.entries(next).filter(([k, x]) => x !== old[k])),
        same = (x: string[], y: string[]) => x.length === y.length && x.every((i) => y.includes(i));
      const acc = v.acceptance
        .split('\n')
        .map((x: string) => x.trim())
        .filter((x: string) => x.length > 1);
      if (acc.join('\n') !== t.acceptance.map((x: any) => x.text).join('\n'))
        b.acceptance = acc.map((text: string) => ({ text, done: t.acceptance.find((x: any) => x.text === text)?.done ?? false }));
      if (
        !same(
          v.findingIds,
          t.findings.map((f: any) => f.id),
        )
      )
        b.findingIds = v.findingIds;
      if (!same(v.dependsOn, deps0)) b.dependsOn = v.dependsOn;
      if (
        !same(
          v.contributorIds,
          t.contributors.map((x: any) => x.id),
        )
      )
        b.contributorIds = v.contributorIds;
      const made = v.deliverables.filter((d) => d.title.trim()),
        plain = (l: any[]) => JSON.stringify(l.map((d) => [d.id ?? null, d.title.trim(), d.section || null]));
      if (plain(made) !== plain(t.deliverables))
        b.deliverables = made.map((d) => ({ ...(d.id ? { id: d.id } : {}), title: d.title.trim(), section: d.section || null }));
      return api.patch(`${base}/taches/${t.id}`, b);
    },
    { done: 'Tâche modifiée', onDone: onClose },
  );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={`Modifier ${t.code}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.title.trim().length < 4} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Intitulé" className="sm:col-span-2">
          {(id) => <Input id={id} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} />}
        </Field>
        <Field label="Pourquoi cette tâche" className="sm:col-span-2">
          {(id) => <Input id={id} value={v.rationale} onChange={(e) => set({ ...v, rationale: e.target.value })} />}
        </Field>
        <Field label="Description" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={4} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} />}
        </Field>
        <Field label="Activité">
          {(id) => (
            <Select
              id={id}
              empty="Pilotage de l’offre"
              value={v.activityId}
              onChange={(e) => set({ ...v, activityId: e.target.value })}
              options={refs.activities.map((x) => [x.id, x.name])}
            />
          )}
        </Field>
        <Field label="Responsable">
          {(id) => <PersonSelect id={id} value={v.assigneeId} activityId={v.activityId} onChange={(x) => set({ ...v, assigneeId: x })} />}
        </Field>
        <Field label="Phase">
          {(id) => <Select id={id} value={v.phase} onChange={(e) => set({ ...v, phase: e.target.value })} options={PHASES} />}
        </Field>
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
        <Field label="Début">
          {(id) => <Input id={id} type="date" value={v.startOn} onChange={(e) => set({ ...v, startOn: e.target.value })} />}
        </Field>
        <Field label="Échéance">{(id) => <Input id={id} type="date" value={v.dueOn} onChange={(e) => set({ ...v, dueOn: e.target.value })} />}</Field>
        <Field label="Charge estimée, en jours">
          {(id) => <NumberInput id={id} value={v.effortDays} onValue={(x) => set({ ...v, effortDays: x })} />}
        </Field>
        <Field label="Contributeurs">
          {(id) => <PeoplePicker id={id} value={v.contributorIds} onChange={(x) => set({ ...v, contributorIds: x })} />}
        </Field>
        <Field label="Dépend de" className="sm:col-span-2">
          {(id) => (
            <MultiSelect
              id={id}
              value={v.dependsOn}
              onChange={(x) => set({ ...v, dependsOn: x })}
              options={data.tasks.filter((x: any) => x.id !== t.id && x.status !== 'annulee').map((x: any) => [x.id, `${x.code} ${x.title}`])}
              placeholder="Ajouter une dépendance"
            />
          )}
        </Field>
        <Field label="Exigences couvertes" className="sm:col-span-2">
          {(id) => (
            <MultiSelect
              id={id}
              value={v.findingIds}
              onChange={(x) => set({ ...v, findingIds: x })}
              options={(found.data ?? []).filter((f) => f.status !== 'rejete').map((f) => [f.id, `${f.code} ${f.title}`])}
              placeholder="Rattacher une exigence"
            />
          )}
        </Field>
        <Field label="Critères d’acceptation" className="sm:col-span-2" hint="Un critère par ligne.">
          {(id) => <Textarea id={id} rows={4} value={v.acceptance} onChange={(e) => set({ ...v, acceptance: e.target.value })} />}
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-sm font-medium">Livrables</legend>
          <ul className="space-y-2">
            {v.deliverables.map((d, i) => {
              const put = (x: object) => set({ ...v, deliverables: v.deliverables.map((y, k) => (k === i ? { ...y, ...x } : y)) });
              return (
                <li key={d.id ?? i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_16rem_2.25rem]">
                  <Input
                    aria-label={`Intitulé du livrable ${i + 1}`}
                    placeholder="Intitulé"
                    value={d.title}
                    onChange={(e) => put({ title: e.target.value })}
                  />
                  <Select
                    aria-label={`Rubrique du livrable ${i + 1}`}
                    empty="Hors proposition"
                    value={d.section}
                    onChange={(e) => put({ section: e.target.value })}
                    options={SECTIONS}
                  />
                  <IconButton
                    icon={Trash2}
                    label={d.written ? 'Ce livrable a déjà un contenu : il ne se retire pas' : `Retirer ${d.title || 'ce livrable'}`}
                    disabled={d.written}
                    onClick={() => set({ ...v, deliverables: v.deliverables.filter((_, k) => k !== i) })}
                  />
                </li>
              );
            })}
          </ul>
          <Button small className="mt-2" icon={ListPlus} onClick={() => set({ ...v, deliverables: [...v.deliverables, { title: '', section: '' }] })}>
            Ajouter un livrable
          </Button>
        </fieldset>
      </div>
    </Modal>
  );
}
