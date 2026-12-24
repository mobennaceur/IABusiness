import {
  ArrowDown,
  ArrowUp,
  Download,
  FilePlus2,
  History,
  LayoutGrid,
  Lock,
  Pencil,
  Presentation,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { SECTIONS, SERVICE_TYPES, type Section as DeckSection } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { SLIDE_KINDS, type SlideKind } from '@engine/deck/model.ts';
import { api } from '../lib/api.ts';
import { running, useAct, useApi, useDownload, useSession } from '../lib/hooks.tsx';
import {
  Button,
  cx,
  Empty,
  Field,
  IconButton,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  Section,
  Segmented,
  Filter,
  Select,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { OriginTag } from './Brief.tsx';
import { EngineModal } from './Engine.tsx';
import { BLANK, clean, SlideForm } from './SlideEditor.tsx';
import { SlideView } from './SlideView.tsx';
import { Comments } from './TaskDrawer.tsx';

const D: Record<string, { label: string; tone: 'info' | 'attention' | 'succes' | 'neutre' }> = {
  brouillon: { label: 'Brouillon', tone: 'info' },
  soumis: { label: 'En validation', tone: 'attention' },
  valide: { label: 'Validée', tone: 'succes' },
  remplace: { label: 'Remplacée', tone: 'neutre' },
};
export function Deck() {
  const { a, base, can, jobs, open } = useAffair(),
    [p, setP] = useSearchParams(),
    q = useApi<any>(`${base}/propositions`),
    [make, setMake] = useState(false),
    job = running(jobs, 'proposition'),
    edit = can('deck.modifier') && open,
    id = p.get('version') ?? q.data?.decks[0]?.id,
    early = ['qualification', 'analyse', 'contribution', 'staffing', 'audit'].includes(a.stage);
  return (
    <Wrap className="space-y-6">
      <Loader query={q}>
        {({ decks, ready }) =>
          decks.length ? (
            <DeckView
              key={id}
              id={id}
              decks={decks}
              ready={ready}
              edit={edit}
              busy={!!job}
              onMake={() => setMake(true)}
              onPick={(x) => setP(x === decks[0].id ? {} : { version: x }, { replace: true })}
            />
          ) : (
            <Empty
              icon={Presentation}
              title={job ? 'Composition en cours' : 'La proposition n’est pas encore composée'}
              action={
                !job &&
                edit &&
                !early && (
                  <Button kind="primaire" icon={Presentation} onClick={() => setMake(true)}>
                    Composer la proposition
                  </Button>
                )
              }
            >
              {job ? (
                'L’aperçu s’affichera dès que les diapositives seront mises en page.'
              ) : (
                <>
                  Les diapositives reprennent les contributions validées ({ready.contributions} à ce jour
                  {ready.pending ? `, ${ready.pending} encore en cours` : ''})
                  {ready.priced ? `, et le prix du chiffrage approuvé${ready.estimate ? '' : ' (en attente)'}` : ''}.{' '}
                  {early && 'La composition s’ouvre une fois l’audit clos.'}
                </>
              )}
            </Empty>
          )
        }
      </Loader>
      {make && q.data && (
        <Compose
          ready={q.data.ready}
          again={q.data.decks.length > 0}
          onClose={() => setMake(false)}
          onDone={() => {
            setMake(false);
            setP({}, { replace: true });
          }}
        />
      )}
    </Wrap>
  );
}
function Compose({ ready, again, onClose, onDone }: { ready: any; again: boolean; onClose(): void; onDone(): void }) {
  const { a, base } = useAffair(),
    { can: may } = useSession(),
    list = useApi<any[]>('/modeles'),
    [templateId, setT] = useState(''),
    [dividers, setD] = useState<'auto' | 'oui' | 'non'>('auto'),
    run = useAct((engine: string) => api.post(`${base}/propositions`, { engine, templateId: templateId || null, dividers }), {
      done: 'Composition lancée',
      onDone,
    }),
    fit = (t: any) =>
      t.clientId === a.clientId
        ? 'modèle du client'
        : t.serviceType === a.serviceType
          ? `modèle ${SERVICE_TYPES[a.serviceType as 'mco']}`
          : t.isDefault
            ? 'modèle par défaut'
            : '';
  return (
    <EngineModal
      title={again ? 'Composer une nouvelle version' : 'Composer la proposition'}
      action="Composer"
      busy={run.isPending}
      onClose={onClose}
      onRun={(e) => run.mutate(e)}
      what={{
        claude:
          'Claude choisit la forme de chaque diapositive, resserre les textes et vérifie que chaque chiffre vient d’une contribution validée. Le prix est repris du chiffrage approuvé sans passer par lui.',
        regles:
          'Le moteur de règles met en page les contributions validées : schéma pour les étapes et les couches, tableau pour les engagements, points pour le reste. Aucun texte n’est réécrit.',
      }}
    >
      <div className="space-y-3">
        {!ready.contributions && (
          <Notice tone="attention" title="Aucune contribution validée">
            La proposition serait presque vide.
          </Notice>
        )}
        {ready.pending > 0 && (
          <Notice tone="attention">
            {plural(ready.pending, 'contribution')} non validée{ready.pending > 1 ? 's' : ''} :{' '}
            {ready.pending > 1 ? 'elles ne seront pas reprises' : 'elle ne sera pas reprise'}.
          </Notice>
        )}
        {ready.priced && !ready.estimate && <Notice tone="attention">Aucun chiffrage approuvé : la page de prix sera ajoutée plus tard.</Notice>}
        <Field
          label="Modèle PowerPoint"
          hint={
            may('modele.gerer') ? (
              <>
                Les modèles se gèrent dans{' '}
                <Link className="lien" to="/administration/modeles">
                  l’administration
                </Link>
                .
              </>
            ) : undefined
          }
        >
          {(id) => (
            <Select
              id={id}
              empty="Choix automatique"
              value={templateId}
              onChange={(e) => setT(e.target.value)}
              options={(list.data ?? []).filter((t) => t.active).map((t) => [t.id, `${t.name}${fit(t) ? `, ${fit(t)}` : ''}`])}
            />
          )}
        </Field>
        <Field label="Intercalaires">
          {(id) => (
            <Select
              id={id}
              value={dividers}
              onChange={(e) => setD(e.target.value as 'auto')}
              options={{ auto: 'Selon la longueur', oui: 'Entre chaque rubrique', non: 'Aucun' }}
            />
          )}
        </Field>
      </div>
    </EngineModal>
  );
}
function DeckView({
  id,
  decks,
  ready,
  edit,
  busy,
  onMake,
  onPick,
}: {
  id: string;
  decks: any[];
  ready: any;
  edit: boolean;
  busy: boolean;
  onMake(): void;
  onPick(id: string): void;
}) {
  const { a, base } = useAffair(),
    url = `${base}/propositions/${id}`,
    q = useApi<any>(url),
    t = useApi<any>(q.data?.templateId ? `/modeles/${q.data.templateId}/apercu` : null, { staleTime: 600_000 }),
    list = useApi<any[]>('/modeles'),
    [at, setAt] = useState(0),
    [form, setForm] = useState<any>(null),
    [grid, setGrid] = useState(false),
    ask = useAsk(),
    get = useDownload(),
    [regen, setRegen] = useState<any>(null),
    [hist, setHist] = useState<any>(null),
    [add, setAdd] = useState(false);
  const submit = useAct(() => api.post(`${url}/soumission`), { done: 'Proposition soumise à validation' }),
    price = useAct(() => api.post(`${url}/prix`), { done: 'Prix repris du chiffrage approuvé' }),
    order = useAct((ids: string[]) => api.put(`${url}/ordre`, { ids })),
    drop = useAct((s: string) => api.del(`${url}/diapositives/${s}`), {
      done: 'Diapositive retirée',
      onDone: () => setAt((x) => Math.max(0, x - 1)),
    }),
    reopen = useAct((reason: string) => api.post<any>(`${url}/reouverture`, { reason }), {
      done: 'Nouvelle version ouverte',
      onDone: (r) => onPick(r.id),
    }),
    theme = useAct((templateId: string) => api.patch(url, { templateId }), { done: 'Modèle appliqué' });
  const d = q.data,
    n = d?.slides.length ?? 0,
    i = Math.min(at, Math.max(0, n - 1)),
    s = d?.slides[i],
    footer = `${a.client.name}${a.consultationRef ? `, consultation ${a.consultationRef}` : ''}`,
    edits = edit && d?.canEdit,
    priced = s && (s.kind === 'prix' || (s.section === 'chiffrage' && s.sources.some((x: any) => x.type === 'chiffrage'))),
    blocking = (d?.issues ?? []).filter((x: any) => x.level === 'bloquant'),
    stale =
      ready.priced &&
      ready.estimateId &&
      d &&
      ['brouillon', 'valide'].includes(d.status) &&
      !a.submittedAt &&
      d.estimateVersionId !== ready.estimateId;
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,dialog')) return;
      if (['ArrowRight', 'PageDown'].includes(e.key)) setAt((x) => Math.min(n - 1, x + 1));
      if (['ArrowLeft', 'PageUp'].includes(e.key)) setAt((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [n]);
  const move = (dir: number) => {
    const ids = d.slides.map((x: any) => x.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    order.mutate(ids);
    setAt(i + dir);
  };
  const parts = useMemo(() => {
    const m = new Map<string, number>();
    (d?.slides ?? []).forEach((x: any, k: number) => {
      if (x.section && !m.has(x.section)) m.set(x.section, k);
    });
    return [...m];
  }, [d]);
  return (
    <Loader query={q}>
      {() => (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Version"
                className="w-auto font-medium"
                value={id}
                onChange={(e) => onPick(e.target.value)}
                options={decks.map((x) => [x.id, `Version ${x.version}, ${D[x.status]!.label.toLowerCase()}`])}
              />
              <Tag tone={D[d.status]!.tone}>{D[d.status]!.label}</Tag>
              <OriginTag origin={d.origin} />
              <span className="text-xs text-gris">
                {plural(n, 'diapositive')}, {d.templateName}
                {d.estimate
                  ? `, prix de la version ${d.estimate.version} (${({ approuve: 'approuvée', remplace: 'remplacée' } as any)[d.estimate.status] ?? 'non approuvée'})`
                  : ''}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {edit && (
                <Menu
                  label="Actions"
                  items={[
                    {
                      label: 'Composer une nouvelle version',
                      icon: RefreshCw,
                      hint: 'À partir des contributions validées',
                      disabled: busy,
                      run: onMake,
                    },
                    edits &&
                      ready.priced && { label: 'Reprendre le prix approuvé', icon: Undo2, disabled: !ready.estimate, run: () => price.mutate() },
                    ...(edits
                      ? (list.data ?? [])
                          .filter((x) => x.active && x.id !== d.templateId)
                          .slice(0, 5)
                          .map((x) => ({ label: `Appliquer « ${x.name} »`, run: () => theme.mutate(x.id) }))
                      : []),
                  ]}
                />
              )}
              <Button icon={Download} onClick={() => get(`${url}/fichier`)}>
                Télécharger le PowerPoint
              </Button>
              {edit && d.status === 'valide' && !a.submittedAt && (
                <Button
                  icon={Pencil}
                  onClick={async () => {
                    const r = await ask({
                      title: 'Rouvrir la proposition',
                      action: 'Ouvrir une nouvelle version',
                      body: 'La version validée reste intacte et archivée. La nouvelle version devra être validée à son tour.',
                      reason: { label: 'Motif', min: 8 },
                    });
                    if (r) reopen.mutate(r);
                  }}
                >
                  Rouvrir
                </Button>
              )}
              {edits && (
                <Button
                  kind="primaire"
                  icon={Send}
                  busy={submit.isPending}
                  disabled={blocking.length > 0 || a.stage !== 'proposition'}
                  onClick={() => submit.mutate()}
                >
                  Soumettre à validation
                </Button>
              )}
            </div>
          </div>
          {stale && (
            <Notice
              tone="attention"
              title="Le chiffrage a changé"
              actions={
                edits && (
                  <Button small onClick={() => price.mutate()}>
                    Reprendre le prix
                  </Button>
                )
              }
            >
              Cette version n’affiche pas le dernier prix approuvé.
            </Notice>
          )}
          {d.hidden > 0 && (
            <Notice>
              {plural(d.hidden, 'diapositive de prix n’est pas affichée', 'diapositives de prix ne sont pas affichées')} : votre profil ne donne pas
              accès au chiffrage.
            </Notice>
          )}
          {edits && a.stage !== 'proposition' && <Notice>La soumission s’ouvre à l’étape Proposition, une fois le chiffrage approuvé.</Notice>}
          {d.issues.length > 0 && (
            <details open={blocking.length > 0} className="rounded-md bg-fond px-4 py-2.5">
              <summary className="flex items-center gap-2 text-sm font-medium">
                <TriangleAlert size={15} className={blocking.length ? 'text-critique' : 'text-attention'} aria-hidden />
                {blocking.length
                  ? `${plural(blocking.length, 'point bloquant', 'points bloquants')} avant soumission`
                  : `${plural(d.issues.length, 'point')} à vérifier`}
              </summary>
              <ul className="mt-2 space-y-1 text-sm">
                {d.issues.map((x: any, k: number) => (
                  <li key={k}>
                    <button
                      type="button"
                      className="text-left hover:text-accent"
                      onClick={() =>
                        setAt(
                          Math.max(
                            0,
                            d.slides.findIndex((y: any) => y.id === x.slideId),
                          ),
                        )
                      }
                    >
                      <span className={cx('font-medium', x.level === 'bloquant' && 'text-critique')}>{x.title}.</span> {x.message}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {t.data && s && (
            <div className="grid gap-6 xl:grid-cols-[15rem_minmax(0,1fr)]">
              <div className="hidden max-h-[calc(100dvh-14rem)] overflow-y-auto p-1 pl-0 xl:block">
                <ol className="space-y-2.5">
                  {d.slides.map((x: any, k: number) => (
                    <li key={x.id} className="relative flex items-start gap-1.5">
                      <span className="chiffres w-5 shrink-0 pt-0.5 text-right text-[11px] text-gris">{k + 1}</span>
                      <span
                        className={cx(
                          'block flex-1 overflow-hidden rounded-[3px] ring-1',
                          k === i ? 'ring-3 ring-accent' : 'ring-filet hover:ring-brume',
                        )}
                      >
                        <SlideView scene={d.scenes[k]} template={t.data} number={k + 1} footer={footer} logo={d.logo} />
                      </span>
                      <button
                        type="button"
                        aria-current={k === i}
                        aria-label={`Diapositive ${k + 1}, ${x.title}`}
                        onClick={() => setAt(k)}
                        className="absolute inset-0"
                      />
                    </li>
                  ))}
                </ol>
              </div>
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Segmented
                    label="Affichage"
                    value={grid ? 'grille' : 'une'}
                    onChange={(v) => setGrid(v === 'grille')}
                    options={[
                      ['une', 'Diapositive'],
                      [
                        'grille',
                        <>
                          <LayoutGrid size={14} aria-hidden />
                          Ensemble
                        </>,
                      ],
                    ]}
                  />
                  <Filter
                    aria-label="Rubrique"
                    empty="Aller à une rubrique"
                    value=""
                    onChange={(e) => setAt(+e.target.value)}
                    options={parts.map(([k, x]) => [String(x), SECTIONS[k as DeckSection] ?? k])}
                  />
                  <span className="flex-1" />
                  {!grid && edits && (
                    <>
                      <IconButton small icon={ArrowUp} label="Avancer la diapositive" disabled={i === 0} onClick={() => move(-1)} />
                      <IconButton small icon={ArrowDown} label="Reculer la diapositive" disabled={i === n - 1} onClick={() => move(1)} />
                      <Button small icon={FilePlus2} onClick={() => setAdd(true)}>
                        Ajouter
                      </Button>
                      {s.kind !== 'sommaire' && (!priced || s.kind === 'prix') && (
                        <Button small icon={Pencil} onClick={() => setForm(s)}>
                          Modifier
                        </Button>
                      )}
                      {!['prix', 'couverture', 'sommaire', 'cloture'].includes(s.kind) && s.section !== 'chiffrage' && (
                        <Button small icon={Sparkles} onClick={() => setRegen(s)}>
                          Régénérer
                        </Button>
                      )}
                      {s.history.length > 0 && (
                        <Button small icon={History} onClick={() => setHist(s)}>
                          Révisions
                        </Button>
                      )}
                      {!priced && (
                        <IconButton
                          small
                          icon={Trash2}
                          label="Retirer la diapositive"
                          onClick={async () => {
                            if (
                              (await ask({
                                title: `Retirer la diapositive ${i + 1}`,
                                action: 'Retirer',
                                danger: true,
                                body: `« ${s.title} » est retirée de cette version. Son contenu reste dans le journal.`,
                              })) !== null
                            )
                              drop.mutate(s.id);
                          }}
                        />
                      )}
                    </>
                  )}
                </div>
                {grid ? (
                  <ol className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                    {d.slides.map((x: any, k: number) => (
                      <li key={x.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setAt(k);
                            setGrid(false);
                          }}
                          className="block w-full overflow-hidden rounded-[3px] text-left ring-1 ring-filet hover:ring-2 hover:ring-accent"
                        >
                          <SlideView scene={d.scenes[k]} template={t.data} number={k + 1} footer={footer} logo={d.logo} />
                        </button>
                        <p className="mt-1 truncate text-xs text-gris">
                          <span className="chiffres">{k + 1}</span> {x.title}
                        </p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <>
                    <div className="overflow-hidden rounded-[3px] ring-1 ring-filet">
                      <SlideView scene={d.scenes[i]} template={t.data} number={i + 1} footer={footer} logo={d.logo} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-gris">
                      <span className="flex items-center gap-2">
                        <OriginTag origin={s.origin} />
                        {SLIDE_KINDS[s.kind as SlideKind]}
                        {s.sources.length > 0 && <>. Source : {s.sources.map((x: any) => x.label).join(', ')}</>}
                        {priced && (
                          <span className="inline-flex items-center gap-1">
                            <Lock size={11} aria-hidden />
                            montants issus du chiffrage approuvé
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        <Button small disabled={i === 0} onClick={() => setAt(i - 1)}>
                          Précédente
                        </Button>
                        <span className="chiffres px-1">
                          {i + 1} sur {n}
                        </span>
                        <Button small disabled={i === n - 1} onClick={() => setAt(i + 1)}>
                          Suivante
                        </Button>
                      </span>
                    </div>
                    {s.notes && (
                      <p className="mt-3 text-sm">
                        <span className="font-medium">Notes.</span> {s.notes}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          <Comments type="proposition" id={id} />
          {form && <EditSlide s={form} url={url} onClose={() => setForm(null)} />}
          {add && (
            <AddSlide
              after={i}
              section={s?.section ?? null}
              url={url}
              onClose={() => setAdd(false)}
              onDone={() => {
                setAdd(false);
                setAt(i + 1);
              }}
            />
          )}
          {regen && <Regenerate s={regen} url={url} onClose={() => setRegen(null)} />}
          {hist && <Revisions s={hist} url={url} onClose={() => setHist(null)} />}
        </>
      )}
    </Loader>
  );
}
function EditSlide({ s, url, onClose }: { s: any; url: string; onClose(): void }) {
  const [title, setTitle] = useState(s.title),
    [content, setContent] = useState(s.content),
    [notes, setNotes] = useState(s.notes ?? ''),
    act = useAct(() => api.patch(`${url}/diapositives/${s.id}`, { title, content: clean(content), notes: notes.trim() || null }), {
      done: 'Diapositive modifiée',
      onDone: onClose,
    });
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={`Modifier la diapositive ${s.position + 1}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={title.trim().length < 2} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Titre" hint={`${title.length} caractères. Un titre court, sans phrase complète, se lit mieux en comité.`}>
          {(id) => <Input id={id} maxLength={90} value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <SlideForm value={content} onChange={setContent} />
        <Field label="Notes de l’orateur" optional hint="Visibles dans Adjugo, absentes des diapositives.">
          {(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}
function AddSlide({ after, section, url, onClose, onDone }: { after: number; section: string | null; url: string; onClose(): void; onDone(): void }) {
  const [kind, setKind] = useState('points'),
    [title, setTitle] = useState(''),
    [part, setPart] = useState(section ?? ''),
    [content, setContent] = useState<any>(BLANK.points!()),
    act = useAct(() => api.post(`${url}/diapositives`, { after, section: part || null, title, content: clean(content) }), {
      done: 'Diapositive ajoutée',
      onDone,
    });
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={`Ajouter une diapositive après la ${after + 1}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={title.trim().length < 2} onClick={() => act.mutate()}>
            Ajouter
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Titre" className="sm:col-span-3">
            {(id) => <Input id={id} maxLength={70} value={title} onChange={(e) => setTitle(e.target.value)} />}
          </Field>
          <Field label="Forme">
            {(id) => (
              <Select
                id={id}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setContent(BLANK[e.target.value]!());
                }}
                options={Object.keys(BLANK).map((k) => [k, SLIDE_KINDS[k as SlideKind]])}
              />
            )}
          </Field>
          <Field label="Rubrique" className="sm:col-span-2">
            {(id) => <Select id={id} empty="Aucune" value={part} onChange={(e) => setPart(e.target.value)} options={SECTIONS} />}
          </Field>
        </div>
        <SlideForm value={content} onChange={setContent} />
      </div>
    </Modal>
  );
}
function Regenerate({ s, url, onClose }: { s: any; url: string; onClose(): void }) {
  const { can: may } = useSession(),
    ai = useApi<any>('/ia/etat'),
    [v, set] = useState({ instructions: '', kind: '' }),
    act = useAct(() => api.post<any>(`${url}/diapositives/${s.id}/regeneration`, { instructions: v.instructions, kind: v.kind || null }), {
      done: (r) => (r.origin === 'claude' ? 'Diapositive réécrite par Claude' : 'Diapositive reprise de la contribution d’origine'),
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Régénérer la diapositive ${s.position + 1}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Régénérer
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm">Seule cette diapositive change. La révision actuelle reste disponible dans l’historique.</p>
      {ai.data?.ready ? (
        <div className="space-y-3">
          <Field label="Consignes" optional hint="Par exemple : resserrer à quatre points, mettre en avant le délai de reprise.">
            {(id) => <Textarea id={id} value={v.instructions} onChange={(e) => set({ ...v, instructions: e.target.value })} />}
          </Field>
          <Field label="Forme souhaitée" optional>
            {(id) => (
              <Select
                id={id}
                empty="Au choix de Claude"
                value={v.kind}
                onChange={(e) => set({ ...v, kind: e.target.value })}
                options={['points', 'colonnes', 'chiffres', 'couches', 'etapes', 'equipe', 'tableau'].map((k) => [k, SLIDE_KINDS[k as SlideKind]])}
              />
            )}
          </Field>
        </div>
      ) : (
        <Notice>
          Claude n’est pas disponible : la diapositive sera reprise à l’identique de la contribution validée d’où elle vient.{' '}
          {may('admin.ia') && (
            <Link className="lien" to="/administration/ia">
              Réglages de l’IA
            </Link>
          )}
        </Notice>
      )}
    </Modal>
  );
}
function Revisions({ s, url, onClose }: { s: any; url: string; onClose(): void }) {
  const act = useAct((revision: number) => api.post(`${url}/diapositives/${s.id}/restauration`, { revision }), {
    done: 'Révision restaurée',
    onDone: onClose,
  });
  return (
    <Modal open onClose={onClose} title={`Révisions de la diapositive ${s.position + 1}`}>
      <Section title="Révision en cours">
        <p className="text-sm">
          <span className="font-medium">{s.title}</span>
          <span className="chiffres block text-xs text-gris">
            Révision {s.revision}, {formatDateTime(s.updatedAt)}
            {s.editor ? `, ${s.editor.firstName} ${s.editor.lastName}` : ''}
          </span>
        </p>
      </Section>
      <ul className="liste mt-4">
        {[...s.history].reverse().map((h: any) => (
          <li key={h.revision} className="flex items-center justify-between gap-3 border-b border-filet py-2 text-sm">
            <span>
              <span className="font-medium">{h.title}</span>
              <span className="chiffres block text-xs text-gris">
                Révision {h.revision}, {formatDay(h.at)}
                {h.by ? `, ${h.by}` : ''}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <OriginTag origin={h.origin} />
              <Button small busy={act.isPending} onClick={() => act.mutate(h.revision)}>
                Restaurer
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
