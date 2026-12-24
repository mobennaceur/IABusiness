/** Import et export. Un fichier importé est d'abord lu et contrôlé ligne à ligne ; rien ne s'écrit avant une décision explicite. */
import {
  ArrowRight,
  CircleCheck,
  CopyX,
  Download,
  FileSpreadsheet,
  FileText,
  FileWarning,
  History as Past,
  ListChecks,
  Presentation,
  Table2,
  Trash2,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router';
import { formatDateTime } from '@shared/dates.ts';
import { EXPORTS, EXPORT_KEYS, FORMATS, type ExportDef, type Format } from '@shared/exports.ts';
import { listFr, num, plural } from '@shared/format.ts';
import {
  DUPLICATE_MODES,
  IMPORTS,
  IMPORT_KINDS,
  LINE_STATES,
  type Column,
  type DuplicateMode,
  type ImportKind,
  type LineReport,
  type LineState,
} from '@shared/imports.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDownload, useSession } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Card,
  cx,
  Empty,
  Field,
  FileDrop,
  Loader,
  Notice,
  PageHeader,
  Person,
  Scroll,
  Select,
  TabsNav,
  Tag,
  useAsk,
  type Tone,
} from '../ui/index.tsx';

export function Exchange() {
  const { can } = useSession(),
    brings = can('donnees.importer'),
    takes = can('donnees.exporter');
  if (!brings && !takes)
    return (
      <>
        <PageHeader title="Import et export" />
        <Body>
          <Empty title="Cette page ne vous est pas ouverte">
            Les exports d’une affaire ou d’un tableau de bord restent accessibles depuis chaque page.
          </Empty>
        </Body>
      </>
    );
  const tabs = [
    brings && { to: '/echanges/importer', label: 'Importer' },
    takes && { to: '/echanges/exporter', label: 'Exporter' },
    brings && { to: '/echanges/historique', label: 'Historique' },
  ].filter((x) => !!x);
  const frame = (x: React.ReactNode) => (
    <>
      <PageHeader
        title="Import et export"
        intro="Excel, CSV, Word, PowerPoint et PDF. Chaque import passe par un contrôle, chaque export s’inscrit au journal."
      >
        <TabsNav items={tabs} label="Import et export" />
      </PageHeader>
      {x}
    </>
  );
  return (
    <Routes>
      <Route index element={<Navigate to={brings ? '/echanges/importer' : '/echanges/exporter'} replace />} />
      {brings && (
        <>
          <Route path="importer" element={frame(<Bring />)} />
          <Route path="imports/:id" element={<Review />} />
          <Route path="historique" element={frame(<Done />)} />
        </>
      )}
      {takes && <Route path="exporter" element={frame(<Take />)} />}
      <Route path="*" element={<Navigate to="/echanges" replace />} />
    </Routes>
  );
}

/* ---------- Importer ---------- */
const TYPES: Record<Column['type'], string> = {
  texte: 'Texte',
  long: 'Texte long',
  nombre: 'Nombre',
  date: 'Date',
  courriel: 'Courriel',
  liste: 'Valeurs séparées par « ; »',
  ouinon: 'Oui ou non',
  choix: 'Une valeur parmi',
};
type Nature = ImportKind | 'documents';
function Bring() {
  const { can, has } = useSession(),
    [p, set] = useSearchParams(),
    go = useNavigate(),
    get = useDownload(),
    kinds = IMPORT_KINDS.filter((k) => can(IMPORTS[k].permission) && (!IMPORTS[k].feature || has(IMPORTS[k].feature!))),
    natures: Nature[] = [...kinds, ...(can('connaissance.gerer') ? (['documents'] as const) : [])];
  const at = (natures.includes(p.get('nature') as Nature) ? p.get('nature') : natures[0]) as Nature | undefined,
    [affair, setAffair] = useState(p.get('affaire') ?? ''),
    [pieces, setPieces] = useState<File[]>([]),
    affairs = useApi<any[]>(at === 'plan' ? '/affaires?etat=en_cours' : null);
  const read = useAct(
    (f: File) => {
      const b = new FormData();
      b.append('nature', at!);
      b.append('fichier', f);
      if (at === 'plan') b.append('affaire', affair);
      if (at === 'offres') for (const x of pieces) b.append('pieces', x);
      return api.upload<any>('/imports', b);
    },
    { onDone: (r) => go(`/echanges/imports/${r.id}`) },
  );
  if (!at)
    return (
      <Body>
        <Empty title="Aucune donnée à importer avec votre rôle" />
      </Body>
    );
  const def = at === 'documents' ? null : IMPORTS[at],
    label = (n: Nature) => (n === 'documents' ? 'Réponses passées et documents' : IMPORTS[n].label);
  return (
    <Body>
      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Card flush as="div" className="overflow-hidden py-1.5">
          <p className="px-5 pt-2 pb-1.5 text-xs text-gris">Données à importer</p>
          <ul>
            {natures.map((n) => (
              <li key={n}>
                <button
                  type="button"
                  aria-pressed={n === at}
                  onClick={() => set({ nature: n }, { replace: true })}
                  className={cx('w-full px-5 py-2 text-left text-sm', n === at ? 'bg-voile font-bold' : 'hover:bg-fond')}
                >
                  {label(n)}
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {!def ? (
          <Documents />
        ) : (
          <div className="space-y-5">
            <Card
              title={def.label}
              intro={`${def.help}. Deux lignes sont considérées comme la même fiche quand elles ont ${withPossessive(def.identity)}.`}
              actions={
                <Button icon={Download} onClick={() => void get(`/imports/modeles/${at}`)}>
                  Modèle Excel
                </Button>
              }
            >
              {at === 'plan' && (
                <Field label="Affaire à compléter" className="mb-4 max-w-md">
                  {(id) => (
                    <Select
                      id={id}
                      empty="Choisir une affaire"
                      value={affair}
                      onChange={(e) => setAffair(e.target.value)}
                      options={(affairs.data ?? []).map((a) => [a.id, `${a.reference}, ${a.name}`])}
                    />
                  )}
                </Field>
              )}
              <div className={cx('grid gap-4', at === 'offres' && 'md:grid-cols-2')}>
                <FileDrop
                  accept=".xlsx,.csv,.docx,.pptx"
                  busy={read.isPending}
                  label="Déposer le tableau"
                  onFiles={(f) => (at === 'plan' && !affair ? undefined : read.mutate(f[0]!))}
                >
                  {at === 'plan' && !affair
                    ? 'Choisissez d’abord l’affaire.'
                    : 'Excel, CSV, Word ou PowerPoint. 20 Mo et 5 000 lignes au plus. Le fichier est lu et contrôlé ; rien n’est encore écrit.'}
                </FileDrop>
                {at === 'offres' && (
                  <FileDrop
                    multiple
                    accept=".pdf"
                    label={pieces.length ? plural(pieces.length, 'PDF joint', 'PDF joints') : 'Joindre les PDF de référence'}
                    onFiles={(f) => setPieces([...pieces, ...f])}
                  >
                    {pieces.length
                      ? listFr(pieces.map((x) => x.name))
                      : 'À choisir avant le tableau. Leur nom doit figurer dans la colonne « PDF ». Sans PDF, une offre reste en brouillon.'}
                  </FileDrop>
                )}
              </div>
            </Card>
            <Card
              title="Colonnes reconnues"
              count={def.columns.length}
              intro="L’ordre des colonnes est libre et leurs intitulés courants sont reconnus. Vous pourrez corriger la correspondance à l’étape suivante."
            >
              <Scroll>
                <table className="grille min-w-[40rem]">
                  <thead>
                    <tr>
                      <th>Colonne</th>
                      <th>Contenu</th>
                      <th>Exemple</th>
                    </tr>
                  </thead>
                  <tbody>
                    {def.columns.map((c) => (
                      <tr key={c.key}>
                        <td data-titre className="font-medium whitespace-nowrap">
                          {c.label}
                          {c.required && (
                            <Tag tone="info" className="ml-2">
                              Obligatoire
                            </Tag>
                          )}
                        </td>
                        <td>
                          {TYPES[c.type]}
                          {c.options
                            ? ` : ${Object.values(c.options)
                                .map((o) => o.label)
                                .join(', ')}`
                            : ''}
                          {c.help && <span className="block text-xs text-gris">{c.help}</span>}
                        </td>
                        <td className="text-gris">{c.example}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            </Card>
          </div>
        )}
      </div>
    </Body>
  );
}
const withPossessive = (s: string) =>
  /^même/.test(s)
    ? s
        .replace(/^même/, 'le même')
        .replace('le même référence', 'la même référence')
        .replace('le même personne', 'la même personne')
        .replace('le même adresse', 'la même adresse')
    : s;
function Documents() {
  const [out, setOut] = useState<any[] | null>(null),
    act = useAct(
      (f: File[]) => {
        const b = new FormData();
        for (const x of f) b.append('fichiers', x);
        return api.upload<any[]>('/connaissance/documents', b);
      },
      { onDone: setOut },
    ),
    n = (out ?? []).reduce((a, x) => a + x.created, 0);
  return (
    <div className="space-y-5">
      <Card
        title="Réponses passées et documents métier"
        intro="Chaque document est découpé par titre. Les parties assez développées arrivent dans la base de connaissance comme propositions : une personne choisit celles qui méritent d’être réutilisées."
      >
        <FileDrop multiple accept=".pdf,.docx,.pptx,.txt,.md" busy={act.isPending} label="Déposer des documents" onFiles={(f) => act.mutate(f)}>
          PDF, Word, PowerPoint ou texte. 40 Mo par fichier, dix à la fois.
        </FileDrop>
      </Card>
      {out && (
        <Card
          title="Résultat"
          actions={
            n > 0 && (
              <Button icon={ArrowRight} to="/connaissances?statut=propose">
                Relire les {n} propositions
              </Button>
            )
          }
        >
          <ul className="liste">
            {out.map((x) => (
              <li key={x.name} className="flex flex-wrap items-center justify-between gap-3 border-b border-filet py-2.5 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <FileText size={16} className="shrink-0 text-gris" aria-hidden />
                  <span className="truncate font-medium">{x.name}</span>
                </span>
                <span className={x.message ? 'text-attention-texte' : 'text-gris'}>
                  {x.message ?? plural(x.created, 'partie proposée', 'parties proposées')}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="Vous avez reçu une consultation">
        <p className="mb-3 text-sm text-gris">
          Les pièces d’un appel d’offres se déposent à la création de l’affaire : elles y sont lues, analysées et reliées à leur source.
        </p>
        <Button icon={ArrowRight} to="/affaires/nouvelle">
          Créer l’affaire
        </Button>
      </Card>
    </div>
  );
}

/* ---------- Contrôler puis écrire ---------- */
const STATE: Record<LineState, { tone: Tone; icon: LucideIcon }> = {
  nouvelle: { tone: 'succes', icon: CircleCheck },
  existante: { tone: 'info', icon: ListChecks },
  doublon: { tone: 'attention', icon: CopyX },
  erreur: { tone: 'critique', icon: FileWarning },
};
function Review() {
  const { id = '' } = useParams(),
    q = useApi<any>(`/imports/${id}`, { refetchOnWindowFocus: false });
  return (
    <Loader page query={q} lines={9}>
      {(s) => (s.status === 'a_verifier' ? <Checking key={s.id} s={s} refetch={() => void q.refetch()} /> : <Written s={s} />)}
    </Loader>
  );
}
const shownValue = (v: unknown): string =>
  v === null || v === undefined || v === '' ? '' : typeof v === 'number' ? num(v, 2) : String(v).slice(0, 60);
function Checking({ s: first, refetch }: { s: any; refetch(): void }) {
  const [s, setS] = useState(first),
    [mode, setMode] = useState<DuplicateMode>('ignorer'),
    [only, setOnly] = useState<LineState | ''>(''),
    go = useNavigate(),
    ask = useAsk(),
    get = useDownload(),
    kind = s.kind as ImportKind,
    def = IMPORTS[kind],
    r = s.review,
    lines = (r.lines as LineReport[]).filter((l) => !only || l.state === only);
  const map = useAct((m: Record<string, number | null>) => api.put<any>(`/imports/${s.id}/correspondance`, { mapping: m }), { onDone: setS }),
    apply = useAct(() => api.post<any>(`/imports/${s.id}/application`, { duplicates: mode }), { onDone: refetch, refresh: ['/imports'] }),
    quit = useAct(() => api.del(`/imports/${s.id}`), { done: 'Import abandonné', onDone: () => go(`/echanges/importer?nature=${kind}`) });
  const change = (key: string, v: string) => {
    const at = v === '' ? null : Number(v),
      m: Record<string, number | null> = { ...s.mapping };
    if (at !== null) for (const k of Object.keys(m)) if (m[k] === at) m[k] = null;
    m[key] = at;
    map.mutate(m);
  };
  const same = r.counts.existante ?? 0,
    bad = (r.counts.erreur ?? 0) + (r.counts.doublon ?? 0),
    writes = (r.counts.nouvelle ?? 0) + (mode === 'ignorer' ? 0 : same),
    spare = (s.headers as string[]).filter((_, i) => !Object.values(s.mapping).includes(i)).filter(Boolean);
  return (
    <>
      <PageHeader
        back={
          <Link to={`/echanges/importer?nature=${kind}`} className="lien">
            Importer
          </Link>
        }
        title={def.label}
        intro={`${s.fileName}${s.sheet && s.sheet !== s.fileName ? `, feuille « ${s.sheet} »` : ''}. ${plural(s.total, 'ligne lue', 'lignes lues')}. Rien n’est encore écrit.`}
        actions={
          <>
            <Button
              icon={Trash2}
              onClick={() =>
                void ask({ title: 'Abandonner cet import', action: 'Abandonner', body: 'Le fichier est oublié. Aucune donnée n’a été écrite.' }).then(
                  (x) => {
                    if (x !== null) quit.mutate();
                  },
                )
              }
            >
              Abandonner
            </Button>
            <Button kind="primaire" icon={Upload} busy={apply.isPending} disabled={!writes || r.missing.length > 0} onClick={() => apply.mutate()}>
              {writes ? `Importer ${plural(writes, 'ligne')}` : 'Rien à importer'}
            </Button>
          </>
        }
      />
      <Body>
        <div className="grid items-start gap-5 xl:grid-cols-[25rem_minmax(0,1fr)]">
          <div className="space-y-5">
            <Card title="Correspondance des colonnes" intro="Colonne de votre fichier qui alimente chaque champ.">
              <ul className="space-y-3">
                {def.columns.map((c) => {
                  const at = s.mapping[c.key],
                    lack = c.required && at === undefined,
                    eg =
                      at === undefined
                        ? ''
                        : s.sample
                            .map((q: any[]) => shownValue(q[at]))
                            .filter(Boolean)
                            .slice(0, 2)
                            .join(', ');
                  return (
                    <li key={c.key}>
                      <Field
                        label={c.label}
                        optional={!c.required}
                        error={lack ? 'Champ obligatoire : désignez sa colonne.' : null}
                        hint={eg ? `Lu : ${eg}` : undefined}
                      >
                        {(i) => (
                          <Select
                            id={i}
                            empty="Aucune colonne"
                            disabled={map.isPending}
                            value={at === undefined ? '' : String(at)}
                            onChange={(e) => change(c.key, e.target.value)}
                            options={(s.headers as string[]).map((h, n) => [String(n), h || `Colonne ${n + 1}`])}
                          />
                        )}
                      </Field>
                    </li>
                  );
                })}
              </ul>
              {spare.length > 0 && <p className="mt-4 text-xs text-gris">Colonnes non reprises : {spare.join(', ')}.</p>}
            </Card>
          </div>
          <div className="space-y-5">
            {r.missing.length > 0 && (
              <Notice tone="critique" title="Le contrôle ne peut pas se terminer">
                Désignez {r.missing.length > 1 ? 'les colonnes' : 'la colonne'} : {listFr(r.missing)}.
              </Notice>
            )}
            {same > 0 && (
              <Card title={`${plural(same, 'ligne')} déjà présente${same > 1 ? 's' : ''}`}>
                <fieldset className="space-y-2">
                  <legend className="sr-only">Lignes déjà présentes</legend>
                  {(Object.keys(DUPLICATE_MODES) as DuplicateMode[]).map((m) => (
                    <label key={m} className="flex items-start gap-2.5 text-sm">
                      <input type="radio" name="doublons" className="mt-0.5 size-4" checked={mode === m} onChange={() => setMode(m)} />
                      <span>
                        {DUPLICATE_MODES[m]}
                        {m === 'remplacer' && (
                          <span className="block text-xs text-gris">
                            Les champs présents dans le fichier prennent la place des vôtres. Un champ vide du fichier n’efface rien.
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </fieldset>
              </Card>
            )}
            <Card
              title="Contrôle ligne à ligne"
              actions={
                bad > 0 && (
                  <Button small icon={Download} onClick={() => void get(`/imports/${s.id}/rejets`)}>
                    Lignes à corriger
                  </Button>
                )
              }
            >
              <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrer par état">
                {(Object.keys(LINE_STATES) as LineState[])
                  .filter((k) => r.counts[k] > 0)
                  .map((k) => {
                    const I = STATE[k].icon;
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={only === k}
                        onClick={() => setOnly(only === k ? '' : k)}
                        className={cx(
                          'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm',
                          only === k ? 'bg-accent text-white' : 'bg-fond hover:bg-voile',
                        )}
                      >
                        <I size={15} aria-hidden />
                        {LINE_STATES[k]}
                        <b className="chiffres">{r.counts[k]}</b>
                      </button>
                    );
                  })}
              </div>
              <Scroll>
                <table className="grille min-w-[34rem]">
                  <thead>
                    <tr>
                      <th className="w-16">Ligne</th>
                      <th>Contenu</th>
                      <th className="w-44">État</th>
                      <th>Remarque</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.line}>
                        <td className="chiffres text-gris">{l.line}</td>
                        <td data-titre className="font-medium">
                          {l.label || 'Ligne sans intitulé'}
                        </td>
                        <td>
                          <Tag tone={STATE[l.state].tone}>{LINE_STATES[l.state]}</Tag>
                        </td>
                        <td className={cx('text-xs', l.state === 'erreur' ? 'text-critique' : 'text-gris')}>{l.messages.join('. ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
              {s.total > r.lines.length && (
                <p className="mt-3 text-xs text-gris">
                  Les {r.lines.length} premières lignes sont affichées, en commençant par celles à corriger. Les {num(s.total, 0)} lignes sont
                  contrôlées.
                </p>
              )}
            </Card>
          </div>
        </div>
      </Body>
    </>
  );
}
const RESULTS: [string, string, Tone][] = [
  ['created', 'Créées', 'succes'],
  ['updated', 'Mises à jour', 'info'],
  ['ignored', 'Laissées', 'neutre'],
  ['failed', 'Refusées', 'critique'],
];
/** Où retrouver ce qui vient d'être importé. */
const WHERE: Record<ImportKind, [string, string]> = {
  competences: ['/competences', 'Voir les compétences'],
  evaluations: ['/competences', 'Voir les compétences'],
  collaborateurs: ['/administration/utilisateurs', 'Voir les comptes'],
  consultants: ['/staffing', 'Voir le vivier'],
  offres: ['/offres?vue=miennes', 'Voir les offres'],
  clients: ['/clients', 'Voir les clients'],
  historique: ['/statistiques', 'Voir les statistiques'],
  connaissances: ['/connaissances', 'Voir les connaissances'],
  plan: ['', 'Voir l’affaire'],
};
function Written({ s }: { s: any }) {
  const kind = s.kind as ImportKind,
    get = useDownload(),
    [to, text] = WHERE[kind],
    bad = s.review.lines as LineReport[];
  return (
    <>
      <PageHeader
        back={
          <Link to="/echanges/historique" className="lien">
            Historique
          </Link>
        }
        title={IMPORTS[kind].label}
        intro={`${s.fileName}, importé le ${formatDateTime(s.appliedAt)}.`}
        actions={
          <>
            <Button to={`/echanges/importer?nature=${kind}`}>Importer un autre fichier</Button>
            <Button kind="primaire" icon={ArrowRight} to={kind === 'plan' ? `/affaires/${s.affairId}/plan` : to}>
              {text}
            </Button>
          </>
        }
      />
      <Body>
        <Card title="Résultat">
          <dl className="flex flex-wrap gap-x-12 gap-y-4">
            {RESULTS.map(([k, l]) => (
              <div key={k}>
                <dt className="text-sm text-gris">{l}</dt>
                <dd className="chiffres text-2xl font-bold">{num(s.counts?.[k] ?? 0, 0)}</dd>
              </div>
            ))}
          </dl>
        </Card>
        {bad.length > 0 && (
          <Card
            title="Lignes refusées"
            count={bad.length}
            intro="Le fichier à corriger reprend ces lignes avec leur motif : complétez-le, puis importez-le de nouveau."
            actions={
              <Button small icon={Download} onClick={() => void get(`/imports/${s.id}/rejets`)}>
                Fichier à corriger
              </Button>
            }
          >
            <Scroll>
              <table className="grille min-w-[28rem]">
                <thead>
                  <tr>
                    <th className="w-20">Ligne</th>
                    <th>Motif</th>
                  </tr>
                </thead>
                <tbody>
                  {bad.slice(0, 200).map((l) => (
                    <tr key={l.line}>
                      <td className="chiffres text-gris">{l.line}</td>
                      <td data-titre>{l.messages.join('. ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          </Card>
        )}
      </Body>
    </>
  );
}
const STATUS: Record<string, [string, Tone]> = { a_verifier: ['À vérifier', 'attention'], importe: ['Importé', 'succes'] };
function Done() {
  const q = useApi<any[]>('/imports');
  return (
    <Body>
      <Loader query={q} lines={6}>
        {(rows) =>
          rows.length ? (
            <Card as="div">
              <Scroll>
                <table className="grille min-w-[50rem]">
                  <thead>
                    <tr>
                      <th>Fichier</th>
                      <th>Données</th>
                      <th>État</th>
                      <th>Résultat</th>
                      <th>Par</th>
                      <th>Le</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((i: any) => (
                      <tr key={i.id}>
                        <td data-titre>
                          <Link to={`/echanges/imports/${i.id}`} className="lien font-medium">
                            {i.fileName}
                          </Link>
                        </td>
                        <td>
                          {IMPORTS[i.kind as ImportKind]?.label}
                          {i.reference && <span className="block text-xs text-gris">{i.reference}</span>}
                        </td>
                        <td>
                          <Tag tone={STATUS[i.status]?.[1]}>{STATUS[i.status]?.[0] ?? i.status}</Tag>
                        </td>
                        <td className="chiffres text-gris">
                          {i.status === 'importe'
                            ? RESULTS.filter(([k]) => i.counts?.[k] > 0)
                                .map(([k, l]) => `${i.counts[k]} ${l.toLowerCase()}`)
                                .join(', ')
                            : ''}
                        </td>
                        <td>{i.author ? <Person person={i.author} small /> : 'Système'}</td>
                        <td className="chiffres whitespace-nowrap">{formatDateTime(i.appliedAt ?? i.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            </Card>
          ) : (
            <Empty icon={Past} title="Aucun import pour l’instant" action={<Button to="/echanges/importer">Importer un fichier</Button>}>
              Chaque import garde ici son fichier, son auteur et son résultat.
            </Empty>
          )
        }
      </Loader>
    </Body>
  );
}

/* ---------- Exporter ---------- */
const FORMAT_ICONS: Record<Format, LucideIcon> = { pdf: FileText, docx: FileText, xlsx: FileSpreadsheet, pptx: Presentation, csv: Table2 };
function Take() {
  const q = useApi<any[]>('/exports'),
    affairs = useApi<any[]>('/affaires?etat=en_cours'),
    [affair, setAffair] = useState('');
  return (
    <Body>
      <Loader query={q} lines={8}>
        {(list) => (
          <Card title="Pilotage et référentiels" intro="Les documents reprennent ce que votre rôle vous permet de voir, à l’instant de l’export.">
            <ul className="liste">
              {list.map((x: any) => (
                <Line key={x.key} def={x} path={`/exports/${x.key}`} />
              ))}
            </ul>
          </Card>
        )}
      </Loader>
      <Card
        title="Documents d’une affaire"
        actions={
          <Select
            aria-label="Affaire"
            className="w-80 max-w-full"
            empty="Choisir une affaire"
            value={affair}
            onChange={(e) => setAffair(e.target.value)}
            options={(affairs.data ?? []).map((a) => [a.id, `${a.reference}, ${a.name}`])}
          />
        }
      >
        <ul className="liste">
          {EXPORT_KEYS.filter((k) => EXPORTS[k].affair).map((k) => (
            <Line key={k} def={EXPORTS[k]} path={`/affaires/${affair}/rapports/${k}`} off={!affair} />
          ))}
        </ul>
      </Card>
    </Body>
  );
}
function Line({ def, path, off }: { def: ExportDef; path: string; off?: boolean }) {
  const get = useDownload(),
    [busy, setBusy] = useState<Format | null>(null),
    take = async (f: Format) => {
      setBusy(f);
      await get(`${path}?format=${f}`);
      setBusy(null);
    };
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-b border-filet py-3.5 first:pt-1">
      <div className="min-w-0 flex-[1_1_18rem]">
        <p className="text-sm font-medium">{def.label}</p>
        <p className="text-xs text-gris">{def.help}</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {def.formats.map((f) => (
          <Button
            key={f}
            small
            icon={FORMAT_ICONS[f]}
            busy={busy === f}
            disabled={off || (busy !== null && busy !== f)}
            title={off ? 'Choisissez d’abord une affaire' : undefined}
            onClick={() => void take(f)}
          >
            {FORMATS[f].label}
          </Button>
        ))}
      </div>
    </li>
  );
}
