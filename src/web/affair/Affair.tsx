import { ArrowLeft, ArrowRight, Check, ChevronDown, Loader2, Lock } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation, useOutletContext, useParams } from 'react-router';
import { countdown, formatDay, formatTime, parisToIso, timeOf } from '@shared/dates.ts';
import { CONSULTATION_TYPES, SERVICE_TYPES, type Stage } from '@shared/domain.ts';
import { lcFirst, plural } from '@shared/format.ts';
import type { Permission } from '@shared/permissions.ts';
import { api } from '../lib/api.ts';
import { ExportMenu } from '../boards/parts.tsx';
import { JOB_LABELS, useAct, useApi, useJobs, useSession, type JobInfo } from '../lib/hooks.tsx';
import { Guard } from '../shell/Guard.tsx';
import { WIDE } from '../shell/nav.ts';
import { origin } from '../shell/origin.ts';
import { Body, Button, Card, cx, Empty, Health, MenuList, Meter, Notice, Priority, Skeleton, TabsNav, useFloat, type TabItem } from '../ui/index.tsx';
import { Result } from '../pages/Portfolio.tsx';
import { StageModal } from './Stage.tsx';

export interface AffairContext {
  a: any;
  base: string;
  can(...p: Permission[]): boolean;
  jobs: JobInfo[];
  open: boolean;
}
export const useAffair = () => useOutletContext<AffairContext>();
const tab = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const Summary = tab(() => import('./Summary.tsx'), 'Summary'),
  Documents = tab(() => import('./Documents.tsx'), 'Documents'),
  Analysis = tab(() => import('./Analysis.tsx'), 'Analysis'),
  Tasks = tab(() => import('./Tasks.tsx'), 'Tasks'),
  Timeline = tab(() => import('./Timeline.tsx'), 'Timeline'),
  Missions = tab(() => import('./Missions.tsx'), 'Missions'),
  Audit = tab(() => import('./Audit.tsx'), 'Audit'),
  Pricing = tab(() => import('./Pricing.tsx'), 'Pricing'),
  Approval = tab(() => import('./Approval.tsx'), 'Approval'),
  Deck = tab(() => import('./Deck.tsx'), 'Deck'),
  Rex = tab(() => import('./Rex.tsx'), 'Rex'),
  Journal = tab(() => import('./Journal.tsx'), 'Journal'),
  Indicators = tab(() => import('./Indicators.tsx'), 'Indicators'),
  AffairOffers = tab(() => import('./Offers.tsx'), 'AffairOffers'),
  AffairAgents = tab(() => import('./Agents.tsx'), 'AffairAgents'),
  AffairWorkflow = tab(() => import('./Workflow.tsx'), 'AffairWorkflow');

export function Affair() {
  const { id = '' } = useParams(),
    q = useApi<any>(`/affaires/${id}`, { refetchInterval: 45_000 });
  if (q.error && !q.data)
    return (
      <Body className="pt-6">
        {q.error.status === 404 ? (
          <Empty title="Cette affaire est introuvable, ou hors de votre périmètre" action={<Button to="/mes-affaires">Voir mes affaires</Button>}>
            Une affaire n’est visible que de son équipe, de la hiérarchie habilitée et des personnes à qui une tâche est confiée. Si vous devriez y
            accéder, demandez au commercial de vous ajouter comme membre.
          </Empty>
        ) : (
          <Notice
            tone="critique"
            title="L’affaire n’a pas pu être chargée"
            actions={
              <Button small onClick={() => void q.refetch()}>
                Réessayer
              </Button>
            }
          >
            {q.error.message}
          </Notice>
        )}
      </Body>
    );
  return q.data ? (
    <Frame key={q.data.id} a={q.data} />
  ) : (
    <Body className="pt-6">
      <Skeleton lines={8} />
    </Body>
  );
}
/** Le client a déplacé une échéance, ou l'affaire a été saisie avec une autre date : la date du dossier se reprend d'un geste, elle ne s'impose pas. */
function DateGap({ a, g, can }: { a: any; g: any; can: boolean }) {
  const due = g.field === 'dueAt',
    say = (day: string, time: string | null) => `${formatDay(day, 'long')}${time ? ` à ${formatTime(time)}` : ''}`,
    act = useAct(
      () => api.patch(`/affaires/${a.id}`, { [g.field]: due ? parisToIso(g.day, g.time ?? (a.dueAt ? timeOf(a.dueAt) : '12:00')) : g.day }),
      { done: 'Date reprise du dossier' },
    );
  return (
    <Notice
      tone="attention"
      title={`Le dossier donne une autre date pour ${g.label} : ${say(g.day, g.time)}`}
      actions={
        can && (
          <Button small busy={act.isPending} onClick={() => act.mutate(undefined)}>
            Reprendre cette date
          </Button>
        )
      }
    >
      {g.affair ? `L’affaire indique le ${say(g.affair, due ? timeOf(g.affair) : null)}.` : 'L’affaire n’en indique aucune.'} Constat {g.code}
      {g.document ? `, ${g.document}` : ''}. Les échéances du plan se calculent sur la date de l’affaire.
    </Notice>
  );
}
/** À défaut de logo validé, les initiales du client : jamais une image prise ailleurs. */
const monogram = (name: string) => {
  const w = name.split(/[\s’'-]+/).filter((x) => /^\p{Lu}/u.test(x));
  return ((w[0]?.[0] ?? name[0] ?? '') + (w.length > 1 ? w.at(-1)![0] : '')).toUpperCase();
};
export function ClientLogo({ client, size = 44 }: { client: any; size?: number }) {
  const ok = client.logoStatus === 'valide' && client.logoDocumentId,
    { data: src } = useApi<string>(ok ? `/clients/${client.id}/logo#${client.logoDocumentId}` : null, {
      queryFn: async () => {
        const { blob } = await api.blob(`/clients/${client.id}/logo`);
        return new Promise<string>((done) => {
          const r = new FileReader();
          r.onload = () => done(r.result as string);
          r.readAsDataURL(blob);
        });
      },
      staleTime: Infinity,
    });
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-sm bg-white shadow-carte"
      style={{ height: size, minWidth: size * 1.3, maxWidth: size * 3.6 }}
    >
      {src ? (
        <img src={src} alt={`Logo ${client.name}`} className="max-h-full max-w-full object-contain px-2 py-1" style={{ height: size }} />
      ) : (
        <span aria-hidden className="font-bold text-brume" style={{ fontSize: size * 0.4 }}>
          {monogram(client.name)}
        </span>
      )}
    </span>
  );
}
/** Étapes du workflow de l'affaire : franchies, en cours, à venir. Chacune ouvre la rubrique où elle se travaille ; le schéma complet est dans l'onglet Workflow. */
const STEP_TAB: Record<Stage, string> = {
  qualification: 'synthese',
  analyse: 'analyse',
  contribution: 'taches',
  staffing: 'staffing',
  audit: 'audit',
  chiffrage: 'chiffrage',
  validation: 'validation',
  proposition: 'proposition',
  remise: 'synthese',
  resultat: 'synthese',
  rex: 'rex',
  cloture: 'journal',
};
function Stepper({ a, base, tabs }: { a: any; base: string; tabs: string[] }) {
  const at = a.flow.findIndex((s: any) => s.key === a.step),
    closed = a.stage === 'cloture';
  return (
    <>
      <ol className="isolate flex max-lg:hidden" aria-label="Étapes de l’affaire">
        {a.flow.map((s: any, i: number) => {
          const done = i < at || closed,
            now = i === at && !closed;
          return (
            <li key={s.key} aria-current={now ? 'step' : undefined} className="group relative min-w-0 flex-1 px-1 text-center">
              <span
                aria-hidden
                className={cx(
                  'absolute top-[0.6875rem] right-1/2 left-[-50%] h-0.5',
                  i === 0 && 'hidden',
                  done || now ? 'bg-succes-vif' : 'bg-pilule',
                )}
              />
              <Link
                to={`${base}/${tabs.includes(STEP_TAB[s.phase as Stage]) ? STEP_TAB[s.phase as Stage] : 'workflow'}`}
                title={`${s.label}. ${s.description}`}
                className="relative z-10 block"
              >
                <span
                  className={cx(
                    'relative mx-auto flex size-6 items-center justify-center rounded-full text-xs font-medium',
                    done ? 'bg-succes-vif text-white' : now ? 'bg-accent text-white ring-4 ring-voile' : 'bg-pilule text-gris',
                  )}
                >
                  {done ? <Check size={13} strokeWidth={3} aria-hidden /> : i + 1}
                </span>
                <span className={cx('mt-1.5 block truncate text-xs', now ? 'font-medium text-accent' : done ? 'text-encre' : 'text-gris')}>
                  {s.label}
                </span>
                <span className="sr-only">{done ? ', franchie' : now ? ', en cours' : ', à venir'}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      <div className="lg:hidden">
        <p className="flex items-baseline justify-between gap-3 text-sm">
          <span className="font-medium text-accent">{a.stepLabel}</span>
          <span className="chiffres text-xs text-gris">
            Étape {at + 1} sur {a.flow.length}
          </span>
        </p>
        <span aria-hidden className="mt-2 flex gap-1">
          {a.flow.map((s: any, i: number) => (
            <span key={s.key} className={cx('h-1 flex-1 rounded-full', i < at || closed ? 'bg-succes-vif' : i === at ? 'bg-accent' : 'bg-pilule')} />
          ))}
        </span>
      </div>
    </>
  );
}
/** Rubriques ; les moins consultées tiennent dans un menu, qui prend le nom de celle qui est ouverte. */
function Tabs({ main, more }: { main: TabItem[]; more: TabItem[] }) {
  const { pathname } = useLocation(),
    [open, set] = useState(false),
    box = useFloat(open, () => set(false)),
    here = more.find((t) => pathname.startsWith(t.to));
  return (
    <div className="flex items-stretch">
      <TabsNav label="Rubriques de l’affaire" items={main} className="min-w-0 flex-1" />
      {more.length > 0 && (
        <div ref={box} className="relative shrink-0">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => set(!open)}
            className={cx(
              'relative inline-flex h-10 items-center gap-1.5 px-3 text-sm after:absolute after:inset-x-3 after:bottom-0 after:h-0.5',
              here ? 'font-medium text-encre after:bg-marque' : 'text-gris after:bg-transparent hover:text-encre',
            )}
          >
            {here?.label ?? 'Plus'}
            <ChevronDown size={14} aria-hidden />
          </button>
          {open && <MoreMenu items={more} close={() => set(false)} />}
        </div>
      )}
    </div>
  );
}
function MoreMenu({ items, close }: { items: TabItem[]; close(): void }) {
  return (
    <MenuList
      close={close}
      items={items.map((t) => ({
        label: t.label,
        run: () => {
          location.hash = t.to;
        },
      }))}
    />
  );
}
function Frame({ a }: { a: any }) {
  const { has, can: canAny } = useSession(),
    base = `/affaires/${a.id}`,
    set = new Set<string>(a.can),
    can = (...p: Permission[]) => p.some((x) => set.has(x)),
    limited = a.reach === 'contribution',
    jobs = useJobs(a.id),
    tasks = useApi<any>(`/affaires/${a.id}/taches`),
    live = jobs.find((j) => ['en_attente', 'en_cours'].includes(j.status)),
    [move, setMove] = useState(false),
    { pathname } = useLocation(),
    back = origin(canAny(...WIDE));
  const missing = a.gates.filter((g: any) => !g.ok).length,
    open = a.stage !== 'cloture' && a.state === 'active',
    steer = can('affaire.modifier', 'affaire.deroger'),
    phases = a.flow.map((s: any) => s.phase),
    next = a.flow.find((s: any) => s.key === a.next),
    alert = (k: string) => a.health.alerts.some((x: any) => x.tab === k && x.level === 'risque');
  const mine = (tasks.data?.tasks ?? []).filter((t: any) => t.mine && ['a_faire', 'en_cours', 'bloquee'].includes(t.status)).length;
  const main: TabItem[] = [
      { to: `${base}/synthese`, label: 'Synthèse' },
      { to: `${base}/documents`, label: 'Documents' },
      { to: `${base}/analyse`, label: 'Analyse', count: a.counts.toReview },
      ...(!limited ? [{ to: `${base}/indicateurs`, label: 'Indicateurs' }] : []),
      { to: `${base}/taches`, label: 'Tâches', count: mine, alert: alert('taches') },
      ...(has('offres') && !limited ? [{ to: `${base}/offres`, label: 'Offres' }] : []),
      ...(has('agents') && !limited && can('agent.utiliser') ? [{ to: `${base}/agents`, label: 'Agents' }] : []),
      ...((phases.includes('staffing') || a.serviceType === 'hybride') && can('staffing.voir')
        ? [{ to: `${base}/staffing`, label: 'Staffing' }]
        : []),
      ...(!limited && can('audit.lancer', 'audit.decider', 'chiffrage.voir') ? [{ to: `${base}/audit`, label: 'Audit' }] : []),
      ...(phases.includes('chiffrage') && can('chiffrage.voir') ? [{ to: `${base}/chiffrage`, label: 'Chiffrage' }] : []),
      ...(can('deck.voir') ? [{ to: `${base}/proposition`, label: 'Proposition' }] : []),
    ],
    more: TabItem[] = [
      { to: `${base}/calendrier`, label: 'Calendrier' },
      { to: `${base}/workflow`, label: 'Workflow' },
      ...(!limited
        ? [
            { to: `${base}/validation`, label: 'Validations' },
            { to: `${base}/rex`, label: 'Retour d’expérience' },
            { to: `${base}/journal`, label: 'Journal' },
          ]
        : []),
    ];
  return (
    <div className="flex min-h-full flex-col">
      <header className="px-4 pt-3.5 sm:px-6">
        <Link to={back.to} className="mb-1.5 inline-flex min-h-6 items-center gap-1 text-xs text-gris hover:text-accent">
          <ArrowLeft size={13} aria-hidden />
          {back.label}
        </Link>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <span className="max-sm:hidden">
            <ClientLogo client={a.client} size={46} />
          </span>
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="flex items-start gap-2.5">
              <span className="flex h-[1lh] items-center">
                <Priority value={a.priority} />
              </span>
              <span className="min-w-0">{a.name}</span>
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-gris">
              <span className="font-medium text-encre">{a.client.name}</span>
              <span className="chiffres">{a.reference}</span>
              <span>
                {SERVICE_TYPES[a.serviceType as 'mco']}, {CONSULTATION_TYPES[a.consultationType as 'RFP'].split(',')[0]}
              </span>
              {a.confidentiality === 'restreinte' && (
                <span className="inline-flex items-center gap-1 text-attention-texte">
                  <Lock size={12} aria-hidden />
                  Diffusion restreinte
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu document="dossier" path={`/affaires/${a.id}/rapports/dossier`} />
            {steer && next && open && (
              <Button
                kind={missing ? 'secondaire' : 'primaire'}
                icon={ArrowRight}
                onClick={() => setMove(true)}
              >{`Passer à « ${next.label} »${missing ? `, ${plural(missing, 'condition')} à lever` : ''}`}</Button>
            )}
          </div>
        </div>
        <Card flush as="div" className="mt-4">
          <div className="grid gap-x-8 gap-y-4 px-5 pt-4 pb-4 sm:grid-cols-2 xl:grid-cols-[1.1fr_1.6fr_1fr]">
            <div>
              <p className="text-xs text-gris">{a.submittedAt ? 'Offre remise' : 'Remise de l’offre'}</p>
              <p className="chiffres mt-0.5 text-sm font-medium">
                {a.submittedAt
                  ? formatDay(a.submittedAt, 'long')
                  : a.dueAt
                    ? `${formatDay(a.dueAt, 'long')}, ${formatTime(timeOf(a.dueAt))}`
                    : 'Date à fixer'}
                {a.dueAt && !a.submittedAt && (
                  <span className={cx('ml-2', a.health.workdaysLeft <= 2 ? 'text-critique' : 'text-accent')}>{lcFirst(countdown(a.dueAt))}</span>
                )}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-gris">Situation</p>
              <div className="mt-0.5 text-sm">
                {a.outcome || a.state !== 'active' ? <Result a={a} /> : <Health level={a.health.level} summary={a.health.summary} inline />}
              </div>
            </div>
            {a.health.total > 0 && (
              <div className="sm:max-xl:col-span-2">
                <p className="flex justify-between text-xs text-gris">
                  <span>Tâches validées</span>
                  <span className="chiffres">
                    {a.health.done} sur {a.health.total}
                  </span>
                </p>
                <Meter value={a.health.progress} className="mt-2" />
              </div>
            )}
          </div>
          <div className="px-4 pb-3">
            <Stepper a={a} base={base} tabs={[...main, ...more].map((x) => x.to.slice(base.length + 1))} />
          </div>
          {live && (
            <p role="status" className="flex items-center gap-2 px-5 pb-2 text-xs text-accent">
              <Loader2 size={13} className="animate-[tourner_800ms_linear_infinite]" aria-hidden />
              <span className="font-medium">{JOB_LABELS[live.type] ?? 'Travail en cours'}</span>
              <span className="chiffres">
                {live.step ?? 'En attente'}
                {live.progress ? `, ${Math.round(live.progress)} %` : ''}
              </span>
            </p>
          )}
          <div className="border-t border-filet px-2">
            <Tabs main={main} more={more} />
          </div>
        </Card>
      </header>
      {a.state === 'suspendue' && (
        <div className="px-4 pt-4 sm:px-6">
          <Notice tone="attention" title="Affaire suspendue">
            Le parcours est figé. Réactivez l’affaire depuis la synthèse pour continuer.
          </Notice>
        </div>
      )}
      {a.dateGaps?.length > 0 && (
        <div className="space-y-2 px-4 pt-4 sm:px-6">
          {a.dateGaps.map((g: any) => (
            <DateGap key={g.field} a={a} g={g} can={can('affaire.modifier')} />
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 pt-5">
        <Guard at={pathname}>
          <Suspense
            fallback={
              <Body>
                <Skeleton lines={8} />
              </Body>
            }
          >
            <Routes>
              <Route element={<Outlet context={{ a, base, can, jobs, open } satisfies AffairContext} />}>
                <Route index element={<Navigate to={limited ? 'taches' : 'synthese'} replace />} />
                <Route path="synthese" element={<Summary />} />
                <Route path="documents" element={<Documents />} />
                <Route path="analyse" element={<Analysis />} />
                <Route path="indicateurs" element={<Indicators />} />
                <Route path="taches" element={<Tasks />} />
                <Route path="offres" element={<AffairOffers />} />
                <Route path="agents" element={<AffairAgents />} />
                <Route path="calendrier" element={<Timeline />} />
                <Route path="workflow" element={<AffairWorkflow />} />
                <Route path="staffing" element={<Missions />} />
                <Route path="audit" element={<Audit />} />
                <Route path="chiffrage" element={<Pricing />} />
                <Route path="validation" element={<Approval />} />
                <Route path="proposition" element={<Deck />} />
                <Route path="rex" element={<Rex />} />
                <Route path="journal" element={<Journal />} />
                <Route path="timeline" element={<Navigate to={`${base}/calendrier`} replace />} />
                <Route path="*" element={<Navigate to={`/affaires/${a.id}/${limited ? 'taches' : 'synthese'}`} replace />} />
              </Route>
            </Routes>
          </Suspense>
        </Guard>
      </div>
      {move && <StageModal a={a} can={can} onClose={() => setMove(false)} />}
    </div>
  );
}
export const Wrap = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <Body className={className ?? 'space-y-5'}>{children}</Body>
);
