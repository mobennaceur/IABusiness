import { ArrowRight, Loader2, Lock } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useOutletContext, useParams } from 'react-router';
import { countdown, formatDay, formatTime, parisToIso, timeOf } from '@shared/dates.ts';
import { CONSULTATION_TYPES, SERVICE_TYPES, STAGES, type Stage } from '@shared/domain.ts';
import type { Permission } from '@shared/permissions.ts';
import { api } from '../lib/api.ts';
import { JOB_LABELS, useAct, useApi, useJobs, type JobInfo } from '../lib/hooks.tsx';
import { pointsOf } from '../timeline/points.ts';
import { Rail } from '../timeline/Rail.tsx';
import { Guard } from '../shell/Guard.tsx';
import { Button, Body, cx, Empty, Health, Notice, Pie, Priority, Skeleton, TabsNav } from '../ui/index.tsx';
import { Result } from '../pages/Portfolio.tsx';
import { StageModal } from './Stage.tsx';

export interface AffairContext { a: any; base: string; can(p: Permission): boolean; jobs: JobInfo[]; open: boolean }
export const useAffair = () => useOutletContext<AffairContext>();
const tab = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const Summary = tab(() => import('./Summary.tsx'), 'Summary'), Documents = tab(() => import('./Documents.tsx'), 'Documents'), Analysis = tab(() => import('./Analysis.tsx'), 'Analysis'), Tasks = tab(() => import('./Tasks.tsx'), 'Tasks'), Timeline = tab(() => import('./Timeline.tsx'), 'Timeline'), Missions = tab(() => import('./Missions.tsx'), 'Missions'), Audit = tab(() => import('./Audit.tsx'), 'Audit'), Pricing = tab(() => import('./Pricing.tsx'), 'Pricing'), Approval = tab(() => import('./Approval.tsx'), 'Approval'), Deck = tab(() => import('./Deck.tsx'), 'Deck'), Rex = tab(() => import('./Rex.tsx'), 'Rex'), Journal = tab(() => import('./Journal.tsx'), 'Journal');

export function Affair() {
  const { id = '' } = useParams(), q = useApi<any>(`/affaires/${id}`, { refetchInterval: 45_000 });
  if (q.error && !q.data) return <Body>{q.error.status === 404 ? <Empty title="Cette affaire est introuvable, ou hors de votre périmètre" action={<Button to="/mes-affaires">Voir mes affaires</Button>}>Une affaire n’est visible que de son équipe, de la hiérarchie habilitée et des personnes à qui une tâche est confiée. Si vous devriez y accéder, demandez au commercial de vous ajouter comme membre.</Empty> : <Notice tone="critique" title="L’affaire n’a pas pu être chargée" actions={<Button small onClick={() => void q.refetch()}>Réessayer</Button>}>{q.error.message}</Notice>}</Body>;
  return q.data ? <Frame key={q.data.id} a={q.data} /> : <Body><Skeleton lines={8} /></Body>;
}
/** Le client a déplacé une échéance, ou l'affaire a été saisie avec une autre date : la date du dossier se reprend d'un geste, elle ne s'impose pas. */
function DateGap({ a, g, can }: { a: any; g: any; can: boolean }) {
  const due = g.field === 'dueAt', say = (day: string, time: string | null) => `${formatDay(day, 'long')}${time ? ` à ${formatTime(time)}` : ''}`, act = useAct(() => api.patch(`/affaires/${a.id}`, { [g.field]: due ? parisToIso(g.day, g.time ?? (a.dueAt ? timeOf(a.dueAt) : '12:00')) : g.day }), { done: 'Date reprise du dossier' });
  return <Notice tone="attention" title={`Le dossier donne une autre date pour ${g.label} : ${say(g.day, g.time)}`} actions={can && <Button small busy={act.isPending} onClick={() => act.mutate(undefined)}>Reprendre cette date</Button>}>{g.affair ? `L’affaire indique le ${say(g.affair, due ? timeOf(g.affair) : null)}.` : 'L’affaire n’en indique aucune.'} Constat {g.code}{g.document ? `, ${g.document}` : ''}. Les échéances du plan se calculent sur la date de l’affaire.</Notice>;
}
/** À défaut de logo validé, les initiales du client : jamais une image prise ailleurs. */
const monogram = (name: string) => { const w = name.split(/[\s’'-]+/).filter((x) => /^\p{Lu}/u.test(x)); return ((w[0]?.[0] ?? name[0] ?? '') + (w.length > 1 ? w.at(-1)![0] : '')).toUpperCase(); };
export function ClientLogo({ client, size = 44 }: { client: any; size?: number }) {
  const ok = client.logoStatus === 'valide' && client.logoDocumentId, { data: src } = useApi<string>(ok ? `/clients/${client.id}/logo#${client.logoDocumentId}` : null, { queryFn: async () => { const { blob } = await api.blob(`/clients/${client.id}/logo`); return new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.readAsDataURL(blob); }); }, staleTime: Infinity });
  return <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-sm bg-white ring-1 ring-filet" style={{ height: size, minWidth: size * 1.3, maxWidth: size * 3.6 }}>{src ? <img src={src} alt={`Logo ${client.name}`} className="max-h-full max-w-full object-contain px-2 py-1" style={{ height: size }} /> : <span aria-hidden className="etroit font-bold text-brume" style={{ fontSize: size * 0.4 }}>{monogram(client.name)}</span>}</span>;
}
function Frame({ a }: { a: any }) {
  const base = `/affaires/${a.id}`, set = new Set<string>(a.can), can = (p: Permission) => set.has(p), limited = a.reach === 'contribution', jobs = useJobs(a.id), tasks = useApi<any>(`/affaires/${a.id}/taches`), live = jobs.find((j) => ['en_attente', 'en_cours'].includes(j.status)), [move, setMove] = useState(false), { pathname } = useLocation();
  const missing = a.gates.filter((g: any) => !g.ok).length, open = a.stage !== 'cloture' && a.state === 'active', steer = can('affaire.modifier') || can('affaire.deroger'), regie = a.flow.includes('staffing'), priced = a.flow.includes('chiffrage'), alert = (k: string) => a.health.alerts.some((x: any) => x.tab === k && x.level === 'risque');
  const mine = (tasks.data?.tasks ?? []).filter((t: any) => t.mine && ['a_faire', 'en_cours', 'bloquee'].includes(t.status)).length;
  const tabs = [
    { to: `${base}/synthese`, label: 'Synthèse' }, { to: `${base}/documents`, label: 'Documents', count: a.counts.documents }, { to: `${base}/analyse`, label: 'Analyse', count: a.counts.toReview, alert: false },
    { to: `${base}/taches`, label: 'Tâches', count: mine, alert: alert('taches') }, { to: `${base}/timeline`, label: 'Timeline' },
    ...((regie || a.serviceType === 'hybride') && can('staffing.voir') ? [{ to: `${base}/staffing`, label: 'Staffing' }] : []), ...(!limited && (can('audit.lancer') || can('audit.decider') || can('chiffrage.voir')) ? [{ to: `${base}/audit`, label: 'Audit qualité' }] : []),
    ...(priced && can('chiffrage.voir') ? [{ to: `${base}/chiffrage`, label: 'Chiffrage' }] : []), ...(!limited ? [{ to: `${base}/validation`, label: 'Validation' }] : []), ...(can('deck.voir') ? [{ to: `${base}/proposition`, label: 'Proposition' }] : []), ...(!limited ? [{ to: `${base}/rex`, label: 'REX' }, { to: `${base}/journal`, label: 'Journal' }] : []),
  ];
  return <div className="flex min-h-full flex-col">
    <header className="border-b border-filet bg-fond px-5 pt-4 lg:px-8">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <span className="max-sm:hidden"><ClientLogo client={a.client} /></span>
        <div className="min-w-0 flex-1 basis-72">
          <p className="flex flex-wrap items-center gap-x-3 text-sm text-gris"><span className="font-semibold text-nuit">{a.client.name}</span><span className="chiffres">{a.reference}</span><span>{SERVICE_TYPES[a.serviceType as 'mco']}, {CONSULTATION_TYPES[a.consultationType as 'RFP'].split(',')[0]}</span>{a.dueAt && !a.submittedAt && <span className="chiffres">Remise le {formatDay(a.dueAt)}, <span className="font-semibold text-nuit">{countdown(a.dueAt)}</span></span>}{a.confidentiality === 'restreinte' && <span className="inline-flex items-center gap-1"><Lock size={12} aria-hidden />Diffusion restreinte</span>}</p>
          <h1 className="mt-0.5 flex items-center gap-2"><Priority value={a.priority} />{a.name}</h1>
          <div className="mt-1 flex flex-wrap items-start gap-x-6 gap-y-0.5 text-sm">{a.outcome || a.state !== 'active' ? <Result a={a} /> : <Health level={a.health.level} summary={a.health.summary} inline />}{a.health.total > 0 && <span className="inline-flex items-center gap-1.5"><Pie value={a.health.progress} /><span className="chiffres">{a.health.done} tâches validées sur {a.health.total}</span></span>}</div>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:w-auto sm:flex-col sm:items-end">
          <span className="flex flex-wrap items-baseline gap-x-2 sm:flex-col sm:items-end sm:gap-1"><span className="text-xs text-gris max-sm:order-1">Étape {a.flow.indexOf(a.stage) + 1} sur {a.flow.length}</span><span className="etroit text-lg leading-5 font-bold">{STAGES[a.stage as Stage].label}</span></span>
          {steer && a.next && open && <Button small kind={missing ? 'secondaire' : 'primaire'} icon={ArrowRight} onClick={() => setMove(true)}>{missing ? `${missing} condition${missing > 1 ? 's' : ''} avant ${STAGES[a.next as Stage].label.toLowerCase()}` : `Passer à ${STAGES[a.next as Stage].label.toLowerCase()}`}</Button>}
        </div>
      </div>
      {!pathname.endsWith('/timeline') && <div className="mt-3"><Rail points={pointsOf(a, tasks.data?.tasks)} compact /></div>}
      {live && <p role="status" className="mb-1 flex items-center gap-2 text-xs text-acier"><Loader2 size={13} className="animate-[tourner_800ms_linear_infinite]" aria-hidden /><span className="font-semibold">{JOB_LABELS[live.type] ?? 'Travail en cours'}</span><span className="chiffres">{live.step ?? 'En attente'}{live.progress ? `, ${Math.round(live.progress)} %` : ''}</span></p>}
      <TabsNav label="Rubriques de l’affaire" items={tabs} />
    </header>
    {a.state === 'suspendue' && <div className="px-5 pt-4 lg:px-8"><Notice tone="attention" title="Affaire suspendue">Le parcours est figé. Réactivez l’affaire depuis la synthèse pour continuer.</Notice></div>}
    {a.dateGaps?.length > 0 && <div className="space-y-2 px-5 pt-4 lg:px-8">{a.dateGaps.map((g: any) => <DateGap key={g.field} a={a} g={g} can={can('affaire.modifier')} />)}</div>}
    <div className="min-h-0 flex-1"><Guard at={pathname}><Suspense fallback={<Body><Skeleton lines={8} /></Body>}><Routes><Route element={<Outlet context={{ a, base, can, jobs, open } satisfies AffairContext} />}>
      <Route index element={<Navigate to={limited ? 'taches' : 'synthese'} replace />} /><Route path="synthese" element={<Summary />} /><Route path="documents" element={<Documents />} /><Route path="analyse" element={<Analysis />} /><Route path="taches" element={<Tasks />} /><Route path="timeline" element={<Timeline />} /><Route path="staffing" element={<Missions />} /><Route path="audit" element={<Audit />} /><Route path="chiffrage" element={<Pricing />} /><Route path="validation" element={<Approval />} /><Route path="proposition" element={<Deck />} /><Route path="rex" element={<Rex />} /><Route path="journal" element={<Journal />} /><Route path="*" element={<Navigate to={`/affaires/${a.id}/${limited ? 'taches' : 'synthese'}`} replace />} />
    </Route></Routes></Suspense></Guard></div>
    {move && <StageModal a={a} can={can} onClose={() => setMove(false)} />}
  </div>;
}
export const Wrap = ({ children, className }: { children: React.ReactNode; className?: string }) => <Body className={cx('max-w-[110rem]', className)}>{children}</Body>;
