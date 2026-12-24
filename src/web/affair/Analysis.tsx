import { Check, ChevronDown, Download, FileSearch, ListPlus, MessageCircleQuestion, Pencil, Play, Plus, Quote, ScanText, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import {
  CATEGORIES,
  CATEGORY_GROUPS,
  CONFIDENCES,
  NATURES,
  OBLIGATIONS,
  PRIORITIES,
  REVIEW_STATUSES,
  type Category,
  type Nature,
} from '@shared/domain.ts';
import { num, plural } from '@shared/format.ts';
import { ReportsMenu } from '../boards/parts.tsx';
import { api } from '../lib/api.ts';
import { running, useAct, useApi, useDownload } from '../lib/hooks.tsx';
import {
  Button,
  Card,
  cx,
  Empty,
  Field,
  IconButton,
  Input,
  Loader,
  Modal,
  Notice,
  NumberInput,
  OnCard,
  Priority,
  SearchBox,
  Section,
  Segmented,
  Filters,
  Select,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { Brief, OriginTag } from './Brief.tsx';
import { Reader } from './Documents.tsx';
import { EngineModal } from './Engine.tsx';

/** La nature d'un constat se lit au premier regard : seul un fait porte la valeur d'exigence du client. */
const NATURE_TONE: Record<Nature, 'succes' | 'info' | 'attention' | 'neutre' | 'critique'> = {
  fait: 'succes',
  deduction: 'info',
  hypothese: 'attention',
  recommandation: 'neutre',
  a_confirmer: 'critique',
};
export const NatureTag = ({ nature }: { nature: Nature }) => (
  <Tag tone={NATURE_TONE[nature]} title={NATURES[nature].help}>
    {NATURES[nature].label}
  </Tag>
);
type View = 'referentiel' | 'synthese' | 'questions';
export function Analysis() {
  const { a, base, can, jobs, open } = useAffair(),
    [p, setP] = useSearchParams(),
    runs = useApi<any[]>(`${base}/analyses`),
    list = useApi<any[]>(`${base}/constats`),
    brief = useApi<any>(`${base}/synthese`),
    questions = useApi<any[]>(`${base}/questions`),
    save = useDownload(),
    [ask, setAsk] = useState(false),
    [add, setAdd] = useState(false),
    job = running(jobs, 'analyse');
  const view = (p.get('vue') as View) || 'referentiel',
    last = runs.data?.[0],
    start = useAct((engine: string) => api.post(`${base}/analyses`, { engine }), { done: 'Analyse lancée', onDone: () => setAsk(false) }),
    limited = a.reach === 'contribution',
    pending = (questions.data ?? []).filter((q) => q.status === 'a_poser').length;
  return (
    <Wrap>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Segmented
          label="Contenu de l’analyse"
          value={view}
          onChange={(v) => setP(v === 'referentiel' ? {} : { vue: v }, { replace: true })}
          options={[
            [
              'referentiel',
              <>
                Référentiel <span className="chiffres font-normal opacity-90">{list.data?.length ?? ''}</span>
              </>,
            ],
            ['synthese', 'Synthèse'],
            ['questions', <>Questions au client {pending > 0 && <span className="chiffres font-normal opacity-90">{pending} à poser</span>}</>],
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {view === 'referentiel' && !!list.data?.length && (can('analyse.revoir') || can('affaire.modifier')) && (
            <ReportsMenu
              base={base}
              documents={['analyse', 'conformite']}
              extra={[{ label: 'Référentiel des exigences, Excel', run: () => void save(`${base}/exports/exigences`) }]}
            />
          )}
          {can('analyse.lancer') && open && (
            <Button kind={last ? 'secondaire' : 'primaire'} icon={Play} busy={!!job} onClick={() => setAsk(true)}>
              {last ? 'Relancer l’analyse' : 'Lancer l’analyse'}
            </Button>
          )}
        </div>
      </div>
      {last?.status === 'echec' && (
        <Notice tone="critique" title="La dernière analyse n’a pas abouti">
          {last.error}
        </Notice>
      )}
      {last && last.status === 'terminee' && view === 'referentiel' && (
        <p className="text-xs text-gris">
          Dernière analyse le {formatDay(last.finishedAt ?? last.createdAt)} par{' '}
          {last.engine === 'regles' || !last.model ? 'le moteur de règles' : `Claude (${last.model})`} : {num(last.stats?.passages)} passages lus,{' '}
          {plural(last.stats?.constats ?? 0, 'constat')}
          {last.stats?.conserves ? `, ${plural(last.stats.conserves, 'constat déjà revu conservé', 'constats déjà revus conservés')}` : ''}
          {last.stats?.modifies ? `, ${plural(last.stats.modifies, 'constat modifié', 'constats modifiés')} par le client` : ''}
          {last.stats?.reecrits ? `, ${plural(last.stats.reecrits, 'constat ramené', 'constats ramenés')} aux mots du dossier` : ''}
          {last.stats?.extraitsRefuses ? `, ${plural(last.stats.extraitsRefuses, 'extrait introuvable', 'extraits introuvables')}` : ''}
          {last.stats?.disparus ? `, ${plural(last.stats.disparus, 'extrait absent', 'extraits absents')} de la dernière version du dossier` : ''}.
          Une déduction, une hypothèse ou un point à confirmer porte son étiquette ; sans étiquette, c’est un fait relevé dans le dossier.
        </p>
      )}
      {last?.status === 'terminee' && last.stats?.repli && (
        <Notice tone="attention" title="Analyse faite par les règles">
          {last.stats.repli}
        </Notice>
      )}
      {last?.status === 'terminee' && view === 'referentiel' && last.stats?.nonExploitees > 0 && <Leftover stats={last.stats} />}
      {view === 'synthese' && (
        <Loader query={brief}>
          {(b) => (
            <Card title="Synthèse exécutive">
              <Brief brief={b} />
            </Card>
          )}
        </Loader>
      )}
      {view === 'questions' && <Loader query={questions}>{(q) => <Questions rows={q} />}</Loader>}
      {view === 'referentiel' && (
        <Loader query={list}>
          {(rows: any[]) =>
            rows.length ? (
              <Register rows={rows} readOnly={limited || !can('analyse.revoir')} />
            ) : (
              <Empty
                icon={FileSearch}
                title={job ? 'Analyse en cours' : 'Le dossier n’a pas encore été analysé'}
                action={
                  !job &&
                  can('analyse.lancer') &&
                  open && (
                    <span className="flex flex-wrap gap-2">
                      {a.counts.documents ? (
                        <Button kind="primaire" icon={Play} onClick={() => setAsk(true)}>
                          Lancer l’analyse
                        </Button>
                      ) : (
                        <Button kind="primaire" to={`${base}/documents`}>
                          Importer le dossier
                        </Button>
                      )}
                      {can('analyse.revoir') && (
                        <Button icon={Plus} onClick={() => setAdd(true)}>
                          Saisir une exigence
                        </Button>
                      )}
                    </span>
                  )
                }
              >
                {job
                  ? 'Les constats apparaîtront à la fin de la lecture.'
                  : 'L’analyse relève les exigences, les engagements de service, les critères de notation, les volumes, les dates et les conditions éliminatoires. Chaque constat est rattaché à la phrase dont il est tiré.'}
              </Empty>
            )
          }
        </Loader>
      )}
      {add && <EditFinding onClose={() => setAdd(false)} />}
      {ask && (
        <EngineModal
          title={last ? 'Relancer l’analyse' : 'Analyser le dossier'}
          action="Lancer l’analyse"
          busy={start.isPending}
          onClose={() => setAsk(false)}
          onRun={(e) => start.mutate(e)}
          what={{
            claude:
              'Claude lit l’intégralité des pièces, relève les exigences, croise les documents et signale ambiguïtés et contradictions. Chaque extrait cité est recherché dans la source : s’il ne s’y trouve pas, le constat est marqué comme non vérifié.',
            regles:
              'Le moteur de règles repère les formulations d’obligation, les niveaux de service, les volumes, les dates, les critères et les contradictions chiffrées. Il ne reformule rien et ne coûte rien, mais il ne comprend pas l’implicite.',
          }}
        >
          {last && (
            <Notice>
              Les constats que vous avez retenus, corrigés ou écartés sont conservés. Si le client a changé une valeur, le constat repasse à revoir et
              garde son ancienne lecture.
            </Notice>
          )}
        </EngineModal>
      )}
    </Wrap>
  );
}
/** Lignes de tableau dont l'analyse n'a rien tiré : à parcourir avant de considérer le référentiel comme complet. */
function Leftover({ stats }: { stats: any }) {
  const { base } = useAffair(),
    [read, setRead] = useState<any>(null),
    docs = useApi<any[]>(read ? `${base}/documents` : null),
    doc = read && docs.data?.find((d) => d.versionId === read.versionId),
    n = stats.nonExploitees as number;
  return (
    <details className="carte px-5 py-3 text-sm">
      <summary className="font-medium">
        {plural(n, 'ligne de tableau sans constat', 'lignes de tableau sans constat')}
        <span className="font-normal text-gris"> à parcourir : l’analyse n’en a tiré ni exigence, ni valeur.</span>
      </summary>
      <ul className="mt-2 divide-y divide-filet">
        {(stats.lignes as any[]).map((x, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
            <span className="min-w-0 flex-1">{x.text}</span>
            <button type="button" className="text-xs text-accent hover:underline" onClick={() => setRead(x)}>
              {x.document}
              {x.page ? `, p. ${x.page}` : ''}
            </button>
          </li>
        ))}
      </ul>
      {n > stats.lignes.length && <p className="pt-2 text-xs text-gris">Les {stats.lignes.length} premières sont affichées.</p>}
      {read && doc && <Reader doc={doc} focus={read.passageId} onClose={() => setRead(null)} />}
    </details>
  );
}
/** Un énoncé court se confond avec son intitulé : inutile de l'écrire deux fois. */
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''),
  repeats = (title: string, statement: string) => flat(title) === flat(statement) || (title.endsWith('…') && flat(statement).startsWith(flat(title)));
/** Un intitulé coupé cède la place à l'énoncé complet. */
const heading = (f: any) => (f.title.endsWith('…') && repeats(f.title, f.statement) ? f.statement : f.title);
const STATUS_TONE = { propose: 'attention', accepte: 'succes', corrige: 'info', rejete: 'neutre' } as const;
function Register({ rows, readOnly }: { rows: any[]; readOnly: boolean }) {
  const { base } = useAffair(),
    [p, setP] = useSearchParams(),
    [sel, setSel] = useState<Set<string>>(new Set()),
    [shut, setShut] = useState<Set<string>>(new Set()),
    [add, setAdd] = useState(false),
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
  const review = useAct((b: { ids: string[]; status: string; note?: string }) => api.post(`${base}/constats/revue`, b), {
    done: (r: any, b) =>
      `${plural(r.updated, 'constat')} ${b.status === 'accepte' ? (r.updated > 1 ? 'retenus' : 'retenu') : b.status === 'rejete' ? (r.updated > 1 ? 'écartés' : 'écarté') : 'à revoir'}`,
    onDone: () => setSel(new Set()),
  });
  const shown = useMemo(
    () =>
      rows.filter((f) => {
        const w = g('q').toLowerCase();
        return (
          (!g('groupe') || CATEGORIES[f.category as Category].group === g('groupe')) &&
          (!g('categorie') || f.category === g('categorie')) &&
          (!g('nature') || f.nature === g('nature')) &&
          (!g('obligation') || f.obligation === g('obligation')) &&
          (!g('revue') || f.status === g('revue')) &&
          (g('revue') || f.status !== 'rejete') &&
          (!w || `${f.code} ${f.title} ${f.statement}`.toLowerCase().includes(w))
        );
      }),
    [rows, p],
  );
  const current = rows.find((f) => f.code === g('constat') || f.id === g('constat')),
    groups = Object.entries(CATEGORY_GROUPS).map(
      ([k, l]) => [k, l, rows.filter((f) => f.status !== 'rejete' && CATEGORIES[f.category as Category].group === k).length] as const,
    ),
    toReview = rows.filter((f) => f.status === 'propose'),
    changed = toReview.filter((f) => f.superseded),
    safe = toReview.filter((f) => f.sourceVerified && f.nature === 'fait' && f.category !== 'eliminatoire'),
    cats = [...new Set(shown.map((f) => f.category as Category))].sort(
      (x, y) => Object.keys(CATEGORIES).indexOf(x) - Object.keys(CATEGORIES).indexOf(y),
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Groupe"
          value={g('groupe')}
          onChange={(v) =>
            setP(
              (x) => {
                if (v) x.set('groupe', v);
                else x.delete('groupe');
                x.delete('categorie');
                return x;
              },
              { replace: true },
            )
          }
          options={[
            ['', 'Tout'],
            ...groups.map(
              ([k, l, n]) =>
                [
                  k,
                  <>
                    {l} <span className="chiffres font-normal opacity-90">{n}</span>
                  </>,
                ] as [string, React.ReactNode],
            ),
          ]}
        />
        <Filters
          title="Filtrer les constats"
          value={g}
          onChange={(v) =>
            setP(
              (x) => {
                for (const [k, w] of Object.entries(v))
                  if (w) x.set(k, w);
                  else x.delete(k);
                return x;
              },
              { replace: true },
            )
          }
          items={[
            {
              key: 'categorie',
              label: 'Catégorie',
              options: (Object.keys(CATEGORIES) as Category[])
                .filter((k) => !g('groupe') || CATEGORIES[k].group === g('groupe'))
                .map((k) => [k, CATEGORIES[k].label]),
            },
            { key: 'nature', label: 'Nature', options: Object.entries(NATURES).map(([k, v]) => [k, v.label]) },
            { key: 'obligation', label: 'Obligation', options: OBLIGATIONS },
            { key: 'revue', label: 'Revue', empty: 'Tous, sauf écartés', options: REVIEW_STATUSES },
          ]}
        />
        <SearchBox value={g('q')} onChange={(v) => set('q', v)} placeholder="Chercher un constat" className="w-48" />
        {!readOnly && (
          <Button icon={Plus} onClick={() => setAdd(true)}>
            Ajouter
          </Button>
        )}
      </div>
      {!readOnly && toReview.length > 0 && !sel.size && (
        <Notice
          tone="attention"
          title={`${plural(toReview.length, 'constat')} à revoir${changed.length ? `, dont ${plural(changed.length, 'modifié')} par le client` : ''}`}
          actions={
            <>
              <Button small onClick={() => set('revue', 'propose')}>
                Les afficher
              </Button>
              {safe.length > 0 && (
                <Button
                  small
                  onClick={async () => {
                    if (
                      (await ask({
                        title: `Retenir ${plural(safe.length, 'fait vérifié', 'faits vérifiés')}`,
                        action: 'Retenir',
                        body: 'Sont concernés les faits dont l’extrait a été retrouvé dans le dossier. Les conditions éliminatoires, déductions, hypothèses et points à confirmer restent à revoir un par un.',
                      })) !== null
                    )
                      review.mutate({ ids: safe.map((f) => f.id), status: 'accepte' });
                  }}
                >
                  Retenir les faits vérifiés
                </Button>
              )}
            </>
          }
        >
          Le plan, l’audit et le chiffrage tiennent compte de tout constat qui n’est pas écarté. Écartez ce que le client ne demande pas, corrigez ce
          qui est mal lu.
        </Notice>
      )}
      {sel.size > 0 && (
        <div className="sur-sombre sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-md bg-barre px-4 py-2.5 text-white shadow-flottant">
          <span className="flex-1 text-sm font-medium">{plural(sel.size, 'constat sélectionné', 'constats sélectionnés')}</span>
          <Button small kind="sombre" icon={Check} onClick={() => review.mutate({ ids: [...sel], status: 'accepte' })}>
            Retenir
          </Button>
          <Button
            small
            kind="sombre"
            icon={X}
            onClick={async () => {
              const note = await ask({
                title: 'Écarter ces constats',
                action: 'Écarter',
                reason: { label: 'Motif', hint: 'Il reste consultable avec le constat.' },
              });
              if (note) review.mutate({ ids: [...sel], status: 'rejete', note });
            }}
          >
            Écarter
          </Button>
          <Button small kind="sombre" onClick={() => setSel(new Set())}>
            Annuler
          </Button>
        </div>
      )}
      <div className={cx('grid items-start gap-5', current && 'xl:grid-cols-[minmax(0,1fr)_26rem]')}>
        <div className="space-y-5">
          {cats.length > 1 && (
            <p className="flex justify-end">
              <button
                type="button"
                className="text-xs font-medium text-accent hover:underline"
                onClick={() => setShut(shut.size ? new Set() : new Set(cats))}
              >
                {shut.size ? 'Tout déplier' : 'Tout replier'}
              </button>
            </p>
          )}
          {cats.map((k) => {
            const list = shown.filter((f) => f.category === k),
              all = list.every((f) => sel.has(f.id)),
              closed = shut.has(k),
              must = list.filter((f) => f.obligation === 'obligatoire').length,
              usual = must / list.length >= 0.6;
            return (
              <Card key={k} flush className="overflow-hidden">
                <h2 className={cx('flex items-center gap-2.5 px-5 pt-4', closed ? 'pb-4' : 'pb-2')}>
                  {!readOnly && (
                    <input
                      type="checkbox"
                      aria-label={`Tout sélectionner dans ${CATEGORIES[k].label}`}
                      className="size-4"
                      checked={all}
                      onChange={() =>
                        setSel((s) => {
                          const n = new Set(s);
                          for (const f of list)
                            if (all) n.delete(f.id);
                            else n.add(f.id);
                          return n;
                        })
                      }
                    />
                  )}
                  <button
                    type="button"
                    aria-expanded={!closed}
                    onClick={() =>
                      setShut((x) => {
                        const n = new Set(x);
                        if (!n.delete(k)) n.add(k);
                        return n;
                      })
                    }
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left hover:text-accent"
                  >
                    {CATEGORIES[k].label}
                    <span className="chiffres text-sm font-normal text-gris">
                      {list.length}
                      {usual ? (must === list.length ? (must > 1 ? ', tous obligatoires' : ', obligatoire') : ', obligatoires sauf mention') : ''}
                    </span>
                    <ChevronDown size={16} className={cx('ml-auto shrink-0 text-gris transition-transform', closed && '-rotate-90')} aria-hidden />
                  </button>
                </h2>
                {!closed && (
                  <ul className="divide-y divide-filet pb-1">
                    {list.map((f) => (
                      <li key={f.id} className={cx('flex items-start gap-2.5 px-5 py-2.5', current?.id === f.id ? 'bg-voile' : 'hover:bg-fond')}>
                        {!readOnly && (
                          <input
                            type="checkbox"
                            aria-label={`Sélectionner ${f.code}`}
                            className="mt-1 size-4 shrink-0"
                            checked={sel.has(f.id)}
                            onChange={() =>
                              setSel((s) => {
                                const n = new Set(s);
                                if (!n.delete(f.id)) n.add(f.id);
                                return n;
                              })
                            }
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => set('constat', current?.id === f.id ? '' : f.code)}
                          aria-expanded={current?.id === f.id}
                          className="grid min-w-0 flex-1 grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2 text-left md:grid-cols-[2.75rem_minmax(0,1fr)_auto]"
                        >
                          <span className="chiffres pt-0.5 text-xs text-gris">{f.code}</span>
                          <span className="min-w-0">
                            <span className="block font-medium">{heading(f)}</span>
                            {!repeats(f.title, f.statement) && <span className="line-clamp-2 text-sm text-gris">{f.statement}</span>}
                          </span>
                          <span className="col-start-2 mt-1 flex flex-wrap content-start items-start gap-1 md:col-start-3 md:mt-0 md:max-w-64 md:justify-end">
                            {usual
                              ? f.obligation !== 'obligatoire' && <Tag>{OBLIGATIONS[f.obligation as 'obligatoire']}</Tag>
                              : f.obligation === 'obligatoire' && <Tag>Obligatoire</Tag>}
                            {f.weight ? <Tag tone="info">{num(f.weight)} %</Tag> : null}
                            {f.nature !== 'fait' && <NatureTag nature={f.nature} />}
                            {f.superseded && f.status === 'propose' ? (
                              <Tag tone={f.superseded.gone && f.category === 'contradiction' ? 'info' : 'critique'}>
                                {f.superseded.gone
                                  ? f.category === 'contradiction'
                                    ? 'Contradiction levée'
                                    : 'Absent du nouveau dossier'
                                  : 'Modifié par le client'}
                              </Tag>
                            ) : (
                              f.status !== 'accepte' && <Tag tone={STATUS_TONE[f.status as 'propose']}>{REVIEW_STATUSES[f.status as 'propose']}</Tag>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            );
          })}
          {!shown.length && <Empty title="Aucun constat ne correspond à ces filtres" />}
        </div>
        {current && <Detail key={current.id} f={current} readOnly={readOnly} onClose={() => set('constat', '')} onReview={(b) => review.mutate(b)} />}
      </div>
      {add && <EditFinding onClose={() => setAdd(false)} />}
    </div>
  );
}
function Detail({
  f,
  readOnly,
  onClose,
  onReview,
}: {
  f: any;
  readOnly: boolean;
  onClose(): void;
  onReview(b: { ids: string[]; status: string; note?: string }): void;
}) {
  const { base } = useAffair(),
    ask = useAsk(),
    [edit, setEdit] = useState(false),
    [read, setRead] = useState(false),
    box = useRef<HTMLElement>(null),
    docs = useApi<any[]>(read ? `${base}/documents` : null),
    doc = docs.data?.find((d) => d.versionId === f.sourceVersionId),
    question = useAct(() => api.post(`${base}/questions`, { findingId: f.id, text: `${f.title}. ${f.statement}`.slice(0, 900) }), {
      done: 'Question ajoutée à la liste',
    });
  useEffect(() => {
    if (window.innerWidth < 1280) box.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <aside
      ref={box}
      aria-label={`Constat ${f.code}`}
      className="carte h-fit px-5 py-4 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-5.5rem)] xl:overflow-y-auto"
    >
      <OnCard>
        <div className="flex items-start justify-between gap-2">
          <span className="chiffres text-xs text-gris">
            {f.code}, {CATEGORIES[f.category as Category].label.toLowerCase()}
          </span>
          <IconButton small icon={X} label="Fermer" className="-mt-1.5 -mr-1.5" onClick={onClose} />
        </div>
        <h3 className="mt-1 text-lg">{heading(f)}</h3>
        {!repeats(f.title, f.statement) && <p className="mt-1.5 text-sm leading-6">{f.statement}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <NatureTag nature={f.nature} />
          <Tag>{OBLIGATIONS[f.obligation as 'obligatoire']}</Tag>
          <Tag tone={STATUS_TONE[f.status as 'propose']}>{REVIEW_STATUSES[f.status as 'propose']}</Tag>
          <OriginTag origin={f.origin} full />
        </div>
        <p className="mt-1.5 text-xs text-gris">
          {NATURES[f.nature as Nature].help}. Confiance {CONFIDENCES[f.confidence as 'haute'].toLowerCase()}.
        </p>
        <div className="mt-4 rounded-md bg-fond p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium">
            <Quote size={13} className="text-brume" aria-hidden />
            {f.sourceDocument ?? (f.sourceReserved ? 'Source réservée à l’équipe de l’affaire' : 'Sans extrait source')}
          </p>
          {f.sourceDocument && (
            <p className="text-xs text-gris">{[f.sourcePage ? `page ${f.sourcePage}` : null, f.sourceSection].filter(Boolean).join(', ')}</p>
          )}
          {f.sourceExcerpt ? (
            <blockquote className="mt-2 text-sm leading-6">« {f.sourceExcerpt} »</blockquote>
          ) : (
            <p className="mt-1 text-xs text-gris">
              {f.sourceReserved
                ? 'Le document d’origine est à diffusion restreinte. Demandez au commercial ce qu’il vous faut en savoir.'
                : f.origin === 'humain'
                  ? `Ajouté par ${f.reviewer ? `${f.reviewer.firstName} ${f.reviewer.lastName}` : 'une personne'}.`
                  : 'Ce constat ne provient pas d’une phrase du dossier : il ne vaut pas exigence du client.'}
            </p>
          )}
          {f.sourceExcerpt && (
            <p className={cx('mt-2 text-xs font-medium', f.sourceVerified ? 'text-succes' : 'text-critique')}>
              {f.sourceVerified ? 'Extrait retrouvé dans la source' : 'Extrait non retrouvé dans la source : à vérifier'}
            </p>
          )}
          {f.sourceVersionId && (
            <Button small className="mt-2" icon={ScanText} busy={read && !docs.data} onClick={() => setRead(true)}>
              Lire dans le document
            </Button>
          )}
        </div>
        {f.superseded && (
          <div className="mt-3 rounded-sm bg-attention-fond p-3 text-sm">
            <p className="font-medium">
              {f.superseded.gone
                ? f.category === 'contradiction'
                  ? 'Les documents ne se contredisent plus sur ce point'
                  : 'L’extrait ne figure plus dans la dernière version du dossier'
                : 'Le client a changé cette demande'}
            </p>
            {f.superseded.gone ? (
              <p className="mt-1">
                {f.category === 'contradiction'
                  ? 'Vérifiez la valeur retenue par le client, puis écartez ce constat.'
                  : 'La demande a peut-être été retirée ou réécrite. Écartez le constat si elle n’a plus cours.'}
              </p>
            ) : (
              <>
                <p className="mt-1">
                  Lecture précédente,{' '}
                  {({ accepte: 'retenue', corrige: 'corrigée', rejete: 'écartée' } as Record<string, string>)[f.superseded.status] ?? 'non revue'}
                  {f.superseded.reviewer ? ` par ${f.superseded.reviewer.firstName} ${f.superseded.reviewer.lastName}` : ''} :
                </p>
                <p className="mt-0.5">« {f.superseded.statement} »</p>
              </>
            )}
            <p className="mt-1 text-xs text-gris">
              Constaté le {formatDay(f.superseded.at)}
              {f.superseded.document ? `, ${f.superseded.document}` : ''}.
            </p>
          </div>
        )}
        {f.original && (
          <details className="mt-3 text-sm">
            <summary className="font-medium text-accent">Version d’origine</summary>
            <p className="mt-1 font-medium">{f.original.title}</p>
            <p className="text-gris">{f.original.statement}</p>
          </details>
        )}
        {f.reviewNote && (
          <p className="mt-3 text-sm">
            <span className="font-medium">Note de revue.</span> {f.reviewNote}
          </p>
        )}
        <div className="mt-4">
          <p className="text-xs font-medium text-gris">Tâches rattachées</p>
          {f.tasks.length ? (
            <ul className="mt-1 space-y-1 text-sm">
              {f.tasks.map((t: any) => (
                <li key={t.id}>
                  <Link to={`${base}/taches?tache=${t.id}`} className="hover:text-accent">
                    <span className="chiffres text-gris">{t.code}</span> {t.title}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-0.5 text-sm text-gris">
              {f.obligation === 'obligatoire' ? 'Aucune : cette exigence n’est couverte par personne.' : 'Aucune.'}
            </p>
          )}
        </div>
        {!readOnly && (
          <div className="mt-4 flex flex-wrap gap-1.5 border-t border-filet pt-3">
            {!['accepte', 'corrige'].includes(f.status) && (
              <Button small kind="primaire" icon={Check} onClick={() => onReview({ ids: [f.id], status: 'accepte' })}>
                Retenir
              </Button>
            )}
            <Button small icon={Pencil} onClick={() => setEdit(true)}>
              Corriger
            </Button>
            {f.status !== 'rejete' && (
              <Button
                small
                icon={X}
                onClick={async () => {
                  const note = await ask({ title: `Écarter ${f.code}`, action: 'Écarter', reason: { label: 'Motif' } });
                  if (note) onReview({ ids: [f.id], status: 'rejete', note });
                }}
              >
                Écarter
              </Button>
            )}
            <Button small icon={MessageCircleQuestion} busy={question.isPending} onClick={() => question.mutate()}>
              Interroger le client
            </Button>
          </div>
        )}
        {edit && <EditFinding f={f} onClose={() => setEdit(false)} />}
        {read && doc && <Reader doc={doc} focus={f.sourcePassageId} onClose={() => setRead(false)} />}
      </OnCard>
    </aside>
  );
}
function EditFinding({ f, onClose }: { f?: any; onClose(): void }) {
  const { base } = useAffair(),
    [v, set] = useState({
      category: f?.category ?? 'fonctionnel',
      nature: f?.nature ?? 'fait',
      obligation: f?.obligation ?? 'obligatoire',
      title: f?.title ?? '',
      statement: f?.statement ?? '',
      priority: f?.priority ?? 'P3',
      weight: f?.weight ?? (null as number | null),
      reviewNote: f?.reviewNote ?? '',
      excerpt: '',
    }),
    prove = v.nature === 'fait' && !f?.sourceVerified,
    said = ['fait', 'deduction'].includes(v.nature);
  const { excerpt, ...rest } = v,
    sent = { ...rest, ...(prove && excerpt.trim() ? { excerpt: excerpt.trim() } : {}) };
  const act = useAct(() => (f ? api.patch(`${base}/constats/${f.id}`, sent) : api.post(`${base}/constats`, sent)), {
    done: f ? 'Constat corrigé. La version d’origine reste consultable.' : 'Constat ajouté',
    onDone: onClose,
  });
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={f ? `Corriger ${f.code}` : 'Ajouter un constat'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={v.title.trim().length < 3 || v.statement.trim().length < 3}
            onClick={() => act.mutate()}
          >
            {f ? 'Enregistrer la correction' : 'Ajouter'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Intitulé" className="sm:col-span-3">
          {(id) => <Input id={id} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} />}
        </Field>
        <Field label="Énoncé" className="sm:col-span-3">
          {(id) => <Textarea id={id} rows={4} value={v.statement} onChange={(e) => set({ ...v, statement: e.target.value })} />}
        </Field>
        {prove && (
          <Field
            label="Extrait du dossier"
            className="sm:col-span-3"
            optional={!f || f.origin === 'humain'}
            hint={
              !f || f.origin === 'humain'
                ? 'La phrase est recherchée dans les pièces et rattachée à sa page. Sans extrait, dites dans la note d’où vient l’information.'
                : 'Pour devenir un fait, ce constat doit citer la phrase du dossier qui le prouve.'
            }
          >
            {(id) => <Textarea id={id} rows={2} value={v.excerpt} onChange={(e) => set({ ...v, excerpt: e.target.value })} />}
          </Field>
        )}
        <Field label="Catégorie">
          {(id) => (
            <Select
              id={id}
              value={v.category}
              onChange={(e) => set({ ...v, category: e.target.value })}
              options={Object.entries(CATEGORIES).map(([k, c]) => [k, c.label])}
            />
          )}
        </Field>
        <Field label="Nature" hint={NATURES[v.nature as Nature].help}>
          {(id) => (
            <Select
              id={id}
              value={v.nature}
              onChange={(e) =>
                set({
                  ...v,
                  nature: e.target.value,
                  obligation: ['fait', 'deduction'].includes(e.target.value) || v.obligation !== 'obligatoire' ? v.obligation : 'information',
                })
              }
              options={Object.entries(NATURES).map(([k, c]) => [k, c.label])}
            />
          )}
        </Field>
        <Field label="Obligation" hint={said ? undefined : 'Seul ce que dit le dossier peut être obligatoire.'}>
          {(id) => (
            <Select
              id={id}
              value={v.obligation}
              onChange={(e) => set({ ...v, obligation: e.target.value })}
              options={Object.entries(OBLIGATIONS).filter(([k]) => said || k !== 'obligatoire')}
            />
          )}
        </Field>
        <Field label="Priorité">
          {(id) => <Select id={id} value={v.priority} onChange={(e) => set({ ...v, priority: e.target.value })} options={PRIORITIES} />}
        </Field>
        {v.category === 'critere' && (
          <Field label="Pondération, en %" optional>
            {(id) => <NumberInput id={id} value={v.weight} onValue={(x) => set({ ...v, weight: x })} />}
          </Field>
        )}
        <Field label="Note de revue" optional className="sm:col-span-3">
          {(id) => <Input id={id} value={v.reviewNote} onChange={(e) => set({ ...v, reviewNote: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
const Q_STATUS: Record<string, { label: string; tone: 'attention' | 'info' | 'succes' | 'neutre' }> = {
  a_poser: { label: 'À poser', tone: 'attention' },
  posee: { label: 'Posée', tone: 'info' },
  repondue: { label: 'Répondue', tone: 'succes' },
  abandonnee: { label: 'Abandonnée', tone: 'neutre' },
};
function Questions({ rows }: { rows: any[] }) {
  const { a, base, can, open } = useAffair(),
    get = useDownload(),
    edit = can('analyse.revoir') && open,
    [item, setItem] = useState<any>(null),
    save = useAct((x: { id: string; b: any }) => api.patch(`${base}/questions/${x.id}`, x.b), { done: 'Question mise à jour' }),
    left = rows.filter((q) => q.status === 'a_poser');
  return (
    <Section
      title="Questions au client"
      count={rows.length}
      intro={
        a.questionsDueOn
          ? `Les questions sont recevables jusqu’au ${formatDay(a.questionsDueOn)}.`
          : 'La date limite des questions n’est pas renseignée.'
      }
      actions={
        <>
          {edit && (
            <Button icon={ListPlus} onClick={() => setItem({})}>
              Ajouter
            </Button>
          )}
          {rows.some((q) => ['a_poser', 'posee'].includes(q.status)) && (can('analyse.revoir') || can('affaire.modifier')) && (
            <Button icon={Download} onClick={() => get(`${base}/exports/questions`)}>
              Exporter vers Word
            </Button>
          )}
          {edit && left.length > 1 && (
            <Button
              onClick={() => {
                for (const q of left) save.mutate({ id: q.id, b: { status: 'posee' } });
              }}
            >
              Marquer toutes comme posées
            </Button>
          )}
        </>
      }
    >
      {rows.length ? (
        <ul className="divide-y divide-filet">
          {rows.map((q) => (
            <li key={q.id} className="grid gap-x-5 gap-y-1 py-3 md:grid-cols-[minmax(0,1fr)_17rem]">
              <div>
                <p className="max-w-[82ch]">{q.text}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gris">
                  {q.priority && <Priority value={q.priority} />}
                  {q.findingCode && (
                    <Link className="text-accent hover:underline" to={`${base}/analyse?constat=${q.findingCode}`}>
                      {q.findingCode}
                    </Link>
                  )}
                  <OriginTag origin={q.origin} />
                  {q.askedOn && <span className="chiffres">posée le {formatDay(q.askedOn, 'court')}</span>}
                </p>
                {q.answer && (
                  <p className="mt-1.5 max-w-[82ch] rounded-sm bg-succes-fond px-3 py-2 text-sm">
                    <span className="font-medium">Réponse du client{q.answeredOn ? `, ${formatDay(q.answeredOn, 'court')}` : ''}.</span> {q.answer}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-start gap-1.5 md:justify-end">
                <Tag tone={Q_STATUS[q.status]!.tone}>{Q_STATUS[q.status]!.label}</Tag>
                {edit && q.status === 'a_poser' && (
                  <Button small onClick={() => save.mutate({ id: q.id, b: { status: 'posee' } })}>
                    Marquer posée
                  </Button>
                )}
                {edit && (
                  <Button small kind="discret" onClick={() => setItem(q)}>
                    {q.status === 'posee' ? 'Saisir la réponse' : 'Modifier'}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Aucune question">
          Les ambiguïtés, contradictions et informations manquantes relevées par l’analyse génèrent ici une question à transmettre au client.
        </Empty>
      )}
      {item && <QuestionModal q={item} onClose={() => setItem(null)} />}
    </Section>
  );
}
function QuestionModal({ q, onClose }: { q: any; onClose(): void }) {
  const { base } = useAffair(),
    [v, set] = useState({ text: q.text ?? '', answer: q.answer ?? '', status: q.status ?? 'a_poser' }),
    act = useAct(
      () =>
        q.id
          ? api.patch(`${base}/questions/${q.id}`, {
              text: v.text,
              answer: v.answer.trim() || null,
              status: v.answer.trim() && v.status === 'posee' ? 'repondue' : v.status,
            })
          : api.post(`${base}/questions`, { text: v.text }),
      { done: q.id ? 'Question enregistrée' : 'Question ajoutée', onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={q.id ? 'Question au client' : 'Ajouter une question'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.text.trim().length < 8} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Question">{(id) => <Textarea id={id} rows={4} value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} />}</Field>
        {q.id && (
          <>
            <Field label="Réponse du client" optional>
              {(id) => <Textarea id={id} rows={4} value={v.answer} onChange={(e) => set({ ...v, answer: e.target.value })} />}
            </Field>
            <Field label="Suivi">
              {(id) => (
                <Select
                  id={id}
                  value={v.status}
                  onChange={(e) => set({ ...v, status: e.target.value })}
                  options={Object.entries(Q_STATUS).map(([k, x]) => [k, x.label])}
                />
              )}
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
