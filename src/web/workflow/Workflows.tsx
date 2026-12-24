/** Bibliothèque des workflows de l'entreprise. L'éditeur s'ouvre sur l'un d'eux. */
import { Archive, Copy, FileUp, Plus, Star, Upload } from 'lucide-react';
import { lazy, useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { CONSULTATION_TYPES, SERVICE_TYPES } from '@shared/domain.ts';
import { euros, listFr, plural } from '@shared/format.ts';
import { standardGraph, type Applies, type WorkflowGraph } from '@shared/workflow.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession, useToast } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Card,
  cx,
  Empty,
  Field,
  FileDrop,
  Input,
  Loader,
  Menu,
  Modal,
  PageHeader,
  Person,
  Segmented,
  Select,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { PHASE_ICONS } from './Canvas.tsx';

const Editor = lazy(() => import('./Editor.tsx').then((m) => ({ default: m.WorkflowEditor })));
export function Workflows() {
  return (
    <Routes>
      <Route index element={<Library />} />
      <Route path=":id" element={<Editor />} />
    </Routes>
  );
}
/** Consultations auxquelles le workflow s'applique de lui-même. */
export function useApplies() {
  const { refs } = useSession();
  return (a: Applies): string => {
    const p = [
      a.serviceTypes?.length ? listFr(a.serviceTypes.map((x) => SERVICE_TYPES[x as 'mco'].toLowerCase())) : '',
      a.consultationTypes?.length ? listFr(a.consultationTypes.map((x) => (CONSULTATION_TYPES[x as 'RFP'] ?? x).split(',')[0]!)) : '',
      a.divisionIds?.length ? listFr(a.divisionIds.map((x) => refs.divisions.find((d) => d.id === x)?.name ?? 'division supprimée')) : '',
      a.minAmount ? `à partir de ${euros(a.minAmount)}` : '',
    ].filter(Boolean);
    return p.join(', ');
  };
}

function Library() {
  const { can } = useSession(),
    q = useApi<any[]>('/workflows'),
    [add, setAdd] = useState(false),
    [view, setView] = useState<'actifs' | 'archives'>('actifs'),
    edit = can('admin.workflows');
  return (
    <>
      <PageHeader
        title="Workflows"
        intro="Le parcours que suit une affaire : étapes, conditions, validations, délais, tâches et agents. Une affaire en cours garde la version avec laquelle elle a commencé."
        actions={
          edit && (
            <Button kind="primaire" icon={Plus} onClick={() => setAdd(true)}>
              Créer un workflow
            </Button>
          )
        }
      />
      <Body>
        <Loader query={q}>
          {(rows: any[]) => {
            const old = rows.filter((w) => w.archivedAt),
              list = view === 'archives' ? old : rows.filter((w) => !w.archivedAt);
            return (
              <>
                {old.length > 0 && (
                  <Segmented<'actifs' | 'archives'>
                    label="Workflows"
                    value={view}
                    onChange={setView}
                    options={[
                      ['actifs', `Actifs ${rows.length - old.length}`],
                      ['archives', `Archivés ${old.length}`],
                    ]}
                  />
                )}
                <div className="grid gap-5 lg:grid-cols-2">
                  {list.map((w) => (
                    <Tile key={w.id} w={w} edit={edit} />
                  ))}
                </div>
                {!list.length && <Empty title="Aucun workflow archivé" />}
              </>
            );
          }}
        </Loader>
      </Body>
      {add && <Create list={q.data ?? []} onClose={() => setAdd(false)} />}
    </>
  );
}
function Tile({ w, edit }: { w: any; edit: boolean }) {
  const ask = useAsk(),
    say = useApplies(),
    detail = useApi<any>(`/workflows/${w.id}`, { staleTime: 60_000 }),
    act = useAct((b: object) => api.patch(`/workflows/${w.id}`, b), { done: 'Workflow mis à jour' }),
    go = useNavigate(),
    copy = useAct(() => api.post<any>('/workflows', { name: `${w.name}, copie`.slice(0, 80), description: w.description, from: w.id }), {
      done: 'Copie créée',
      onDone: (r) => go(`/workflows/${r.id}`),
    });
  const g: WorkflowGraph | undefined = detail.data?.versions.find((v: any) => v.status === 'publiee')?.graph ?? detail.data?.versions[0]?.graph,
    branches = g ? g.links.filter((l) => l.when?.tests.length).length : 0,
    agents = g ? g.steps.reduce((n, s) => n + [...s.onEnter, ...s.onLeave, ...s.onLate].filter((a) => a.kind === 'agent').length, 0) : 0,
    approvals = g ? g.steps.reduce((n, s) => n + s.approvals.length, 0) : 0,
    rule = say(w.applies);
  return (
    <Card
      className={cx('flex flex-col', w.archivedAt && 'opacity-75')}
      title={
        <Link to={`/workflows/${w.id}`} className="text-accent hover:underline">
          {w.name}
        </Link>
      }
      actions={
        <>
          {w.isDefault && <Tag tone="succes">Par défaut</Tag>}
          {w.draft && <Tag tone="attention">Version {w.draft.number} en préparation</Tag>}
          {edit && (
            <Menu
              small
              kind="discret"
              label="Actions"
              items={[
                { label: 'Ouvrir l’éditeur', run: () => go(`/workflows/${w.id}`) },
                { label: 'Dupliquer', icon: Copy, run: () => copy.mutate() },
                !w.isDefault && w.live && !w.archivedAt && { label: 'Utiliser par défaut', icon: Star, run: () => act.mutate({ isDefault: true }) },
                !w.isDefault && {
                  label: w.archivedAt ? 'Remettre en service' : 'Archiver',
                  icon: Archive,
                  run: async () => {
                    if (
                      w.archivedAt ||
                      (await ask({
                        title: `Archiver « ${w.name} »`,
                        action: 'Archiver',
                        body: w.running
                          ? `${plural(w.running, 'affaire en cours le suit', 'affaires en cours le suivent')} et le garderont. Il ne sera plus proposé aux nouvelles.`
                          : 'Il ne sera plus proposé aux nouvelles affaires.',
                      })) !== null
                    )
                      act.mutate({ archived: !w.archivedAt });
                  },
                },
              ]}
            />
          )}
        </>
      }
    >
      <p className="text-sm text-gris">{w.description}</p>
      {g && (
        <ol className="mt-4 flex flex-wrap items-center gap-y-2" aria-label="Étapes">
          {g.steps.map((s, i) => {
            const Icon = PHASE_ICONS[s.phase];
            return (
              <li key={s.key} className="flex items-center" title={s.label}>
                {i > 0 && <span aria-hidden className="h-px w-2.5 bg-brume" />}
                <span className="flex size-7 items-center justify-center rounded-full bg-voile text-accent">
                  <Icon size={14} strokeWidth={1.9} aria-hidden />
                  <span className="sr-only">{s.label}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {g && (
          <>
            <div>
              <dt className="inline text-gris">Étapes </dt>
              <dd className="chiffres inline font-medium">{g.steps.length}</dd>
            </div>
            <div>
              <dt className="inline text-gris">Branches </dt>
              <dd className="chiffres inline font-medium">{branches}</dd>
            </div>
            <div>
              <dt className="inline text-gris">Validations </dt>
              <dd className="chiffres inline font-medium">{approvals}</dd>
            </div>
            <div>
              <dt className="inline text-gris">Agents </dt>
              <dd className="chiffres inline font-medium">{agents}</dd>
            </div>
          </>
        )}
        <div>
          <dt className="inline text-gris">Affaires en cours </dt>
          <dd className="chiffres inline font-medium">{w.running}</dd>
        </div>
      </dl>
      <p className="mt-auto pt-4 text-xs text-gris">
        {w.isDefault
          ? 'Suivi par toute affaire qu’aucun autre workflow ne vise.'
          : rule
            ? `S’applique d’office : ${rule}.`
            : 'Choisi à la main, à la création d’une affaire.'}
        {w.live ? ` Version ${w.live.number}, publiée le ${formatDay(w.live.publishedAt)}.` : ' Pas encore publié.'}
      </p>
      {w.author && (
        <p className="mt-1.5 text-xs text-gris">
          <Person person={w.author} small />
        </p>
      )}
    </Card>
  );
}
function Create({ list, onClose }: { list: any[]; onClose(): void }) {
  const go = useNavigate(),
    toast = useToast(),
    [v, set] = useState({ name: '', description: '', from: list.find((w) => w.isDefault)?.id ?? '' }),
    [how, setHow] = useState<'copie' | 'fichier'>('copie'),
    [graph, setGraph] = useState<{ g: WorkflowGraph; file: string } | null>(null);
  const act = useAct(
    () =>
      api.post<any>('/workflows', {
        name: v.name.trim(),
        description: v.description.trim() || null,
        ...(how === 'fichier' ? { graph: graph!.g } : v.from ? { from: v.from } : { graph: standardGraph() }),
      }),
    { done: 'Workflow créé', onDone: (r) => go(`/workflows/${r.id}`) },
  );
  const read = async (f: File[]) => {
    try {
      const j = JSON.parse(await f[0]!.text()),
        g = j.graph ?? j;
      if (!Array.isArray(g.steps) || !Array.isArray(g.links)) throw new Error('étapes ou passages absents');
      setGraph({ g, file: f[0]!.name });
      if (!v.name && j.name) set({ ...v, name: j.name, description: j.description ?? '' });
    } catch (e: any) {
      toast({ tone: 'erreur', text: `Ce fichier n’est pas un workflow exporté : ${e.message}` });
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Créer un workflow"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={v.name.trim().length < 3 || (how === 'fichier' && !graph)}
            onClick={() => act.mutate()}
          >
            Créer et ouvrir l’éditeur
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nom">{(id) => <Input id={id} value={v.name} maxLength={80} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field label="Usage" optional>
          {(id) => <Textarea id={id} rows={2} value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} />}
        </Field>
        <Segmented<'copie' | 'fichier'>
          label="Point de départ"
          value={how}
          onChange={setHow}
          options={[
            ['copie', 'Partir d’un workflow'],
            ['fichier', 'Importer un fichier'],
          ]}
        />
        {how === 'copie' ? (
          <Field label="Modèle de départ" hint="Il est copié : le modèle ne change pas.">
            {(id) => (
              <Select
                id={id}
                value={v.from}
                onChange={(e) => set({ ...v, from: e.target.value })}
                options={list.filter((w) => !w.archivedAt).map((w) => [w.id, w.name] as [string, string])}
              />
            )}
          </Field>
        ) : graph ? (
          <p className="flex items-center gap-2 text-sm">
            <FileUp size={16} className="text-accent" aria-hidden />
            {graph.file}, {plural(graph.g.steps.length, 'étape')}
            <Button small kind="discret" icon={Upload} onClick={() => setGraph(null)}>
              Changer
            </Button>
          </p>
        ) : (
          <FileDrop onFiles={(f) => void read(f)} accept=".json">
            Fichier .json exporté depuis l’éditeur
          </FileDrop>
        )}
      </div>
    </Modal>
  );
}
