import { ArrowLeftRight, Calculator, Copy, Download, FileUp, Lock, Pencil, Plus, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import {
  CONFIDENCES,
  ESTIMATE_STATUSES,
  FACTORS,
  LINE_NATURES,
  SENIORITIES,
  WORK_FAMILIES,
  type EstimateStatus,
  type FactorKey,
  type LineNature,
  type Seniority,
} from '@shared/domain.ts';
import { days, euros, lineAmount, num, pct, plural, workload } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { running, useAct, useApi, useDownload } from '../lib/hooks.tsx';
import { Histogram } from '../charts/index.tsx';
import {
  Button,
  Card,
  Checkbox,
  cx,
  Empty,
  Field,
  FileDrop,
  IconButton,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  NumberInput,
  Scroll,
  Section,
  Segmented,
  Filter,
  Select,
  Swatch,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { OriginTag } from './Brief.tsx';
import { EngineModal } from './Engine.tsx';
import { Comments } from './TaskDrawer.tsx';

export const EST_TONE: Record<EstimateStatus, 'neutre' | 'info' | 'attention' | 'succes' | 'critique'> = {
  brouillon: 'info',
  soumis: 'attention',
  approuve: 'succes',
  refuse: 'critique',
  a_corriger: 'attention',
  remplace: 'neutre',
};
type Tab = 'lignes' | 'complexite' | 'volumes' | 'prudence' | 'hypotheses' | 'versions';
export function Pricing() {
  const { a, base, can, jobs, open } = useAffair(),
    [own, setOwn] = useState(false),
    [p, setP] = useSearchParams(),
    list = useApi<any[]>(`${base}/chiffrages`),
    id = p.get('version') ?? list.data?.[0]?.id ?? null,
    q = useApi<any>(id ? `${base}/chiffrages/${id}` : null),
    [gen, setGen] = useState<null | { lots?: string[] }>(null),
    job = running(jobs, 'chiffrage'),
    early = a.stage === 'qualification',
    build = can('chiffrage.modifier') && open && a.reach === 'pilotage' && !early;
  const run = useAct((engine: string) => api.post(`${base}/chiffrages`, { engine, ...(gen?.lots ? { versionId: id, lots: gen.lots } : {}) }), {
    done: 'Calcul lancé',
    onDone: () => {
      setGen(null);
      setP({}, { replace: true });
    },
  });
  const modal = gen && (
    <EngineModal
      title={gen.lots ? `Régénérer « ${gen.lots.join(', ')} »` : list.data?.length ? 'Établir une nouvelle version' : 'Établir le chiffrage'}
      action={gen.lots ? 'Régénérer' : 'Chiffrer'}
      busy={run.isPending}
      onClose={() => setGen(null)}
      onRun={(e) => run.mutate(e)}
      what={{
        claude:
          'Le moteur construit les lignes à partir des abaques, du catalogue de services et des volumes du dossier. Claude vérifie ensuite la couverture, ajuste les charges avec une justification et propose les hypothèses. Il ne fixe jamais un TJM ni un coût.',
        regles:
          'Lignes construites à partir des abaques, du catalogue de services et des volumes relevés dans le dossier. Une donnée absente bloque la ligne : elle n’est ni devinée ni remplacée par une moyenne.',
      }}
    >
      <Notice>
        {gen.lots
          ? 'Seules les lignes de ce lot qui n’ont pas été modifiées à la main sont remplacées.'
          : 'Les TJM viennent de la grille applicable à ce client. Les versions existantes restent intactes.'}
      </Notice>
    </EngineModal>
  );
  if (list.data && !list.data.length)
    return (
      <Wrap>
        <Empty
          icon={Calculator}
          title={job ? 'Chiffrage en cours de calcul' : 'Aucun chiffrage'}
          action={
            !job &&
            build && (
              <span className="flex flex-wrap gap-2">
                <Button kind="primaire" icon={Calculator} onClick={() => setGen({})}>
                  Établir le chiffrage
                </Button>
                <Button icon={FileUp} onClick={() => setOwn(true)}>
                  Partir d’un classeur Excel
                </Button>
              </span>
            )
          }
        >
          {job
            ? 'Il s’affichera dès que les charges, les facteurs et les simulations seront calculés.'
            : early
              ? 'Il s’établit à partir des exigences du dossier : prenez d’abord la décision de répondre, puis analysez le dossier.'
              : 'Chaque ligne porte sa charge basse, probable et haute, le profil, le TJM de la grille, les exigences couvertes et ses hypothèses. L’audit doit être clos avant la soumission.'}
        </Empty>
        {modal}
        {own && (
          <ImportModal
            url={`${base}/chiffrages`}
            own
            onClose={() => setOwn(false)}
            onDone={(x) => {
              setOwn(false);
              setP({ version: x }, { replace: true });
            }}
          />
        )}
      </Wrap>
    );
  return (
    <Wrap className="space-y-5">
      <Loader query={list}>
        {(versions) => (
          <Loader query={q}>
            {(v) => (
              <Version
                key={v.id}
                v={v}
                versions={versions}
                busy={!!job}
                build={build}
                onGenerate={(lots) => setGen({ lots })}
                onPick={(x) => setP(x === versions[0]?.id ? {} : { version: x }, { replace: true })}
              />
            )}
          </Loader>
        )}
      </Loader>
      {modal}
    </Wrap>
  );
}
function Version({
  v,
  versions,
  busy,
  build,
  onGenerate,
  onPick,
}: {
  v: any;
  versions: any[];
  busy: boolean;
  build: boolean;
  onGenerate(lots?: string[]): void;
  onPick(id: string): void;
}) {
  const { a, base } = useAffair(),
    ask = useAsk(),
    get = useDownload(),
    [tab, setTab] = useState<Tab>('lignes'),
    [up, setUp] = useState(false),
    url = `${base}/chiffrages/${v.id}`,
    t = v.totals,
    regie = a.serviceType === 'regie',
    hasDrivers = v.params.length > 0,
    bad = v.lines.filter((l: any) => l.missing || (l.days > 0 && l.dailyRate === null)),
    draft = v.status === 'brouillon',
    soon = ['qualification', 'analyse', 'contribution', 'staffing', 'audit'].includes(a.stage),
    /* Un total repris d'un historique n'a ni ligne, ni facteur, ni hypothèse : rien à détailler. */ bare =
      !draft && !v.lines.length && !v.assumptions.length,
    missingDrivers = v.params.filter((x: any) => x.value === null).length;
  const submit = useAct((note: string) => api.post(`${url}/soumission`, note ? { note } : {}), { done: 'Chiffrage soumis au circuit de validation' }),
    adopt = useAct((reason: string) => api.post(`${url}/adoption`, { reason }), { done: 'Correction adoptée. Les valideurs sont informés.' }),
    copy = useAct((note: string) => api.post<any>(`${url}/copie`, note ? { note } : {}), {
      done: (r) => `Version ${r.version} ouverte`,
      onDone: (r) => onPick(r.id),
    });
  const figure = (label: string, value: React.ReactNode, sub?: React.ReactNode) => (
    <div>
      <p className="text-xs text-gris">{label}</p>
      <p className="chiffres text-xl font-bold">{value}</p>
      {sub && <p className="chiffres text-xs text-gris">{sub}</p>}
    </div>
  );
  return (
    <>
      <Card as="div">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Version"
              className="w-auto font-medium"
              value={v.id}
              onChange={(e) => onPick(e.target.value)}
              options={versions.map((x) => [
                x.id,
                `Version ${x.version}, ${ESTIMATE_STATUSES[x.status as 'brouillon'].toLowerCase()}, ${euros(x.totals.sell)}`,
              ])}
            />
            <Tag tone={EST_TONE[v.status as 'brouillon']}>{ESTIMATE_STATUSES[v.status as 'brouillon']}</Tag>
            <OriginTag origin={v.origin} />
            <span className="text-xs text-gris">
              {v.author ? `${v.author.firstName} ${v.author.lastName}, ` : ''}
              {formatDay(v.createdAt)}. {v.rateCardName ?? 'Aucune grille applicable'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {build && (
              <Menu
                label="Actions"
                items={[
                  draft && { label: 'Régénérer tout le chiffrage', icon: RefreshCw, hint: 'Ouvre une nouvelle version', run: () => onGenerate() },
                  !draft && { label: 'Établir une nouvelle version', icon: RefreshCw, hint: 'À partir du dossier', run: () => onGenerate() },
                  {
                    label: 'Dupliquer cette version',
                    icon: Copy,
                    run: async () => {
                      const n = await ask({
                        title: `Reprendre la version ${v.version}`,
                        action: 'Ouvrir une nouvelle version',
                        body: 'Une nouvelle version en brouillon reprend toutes les lignes. Celle-ci reste intacte.',
                        reason: { label: 'Objet de la reprise', min: 0 },
                      });
                      if (n !== null) copy.mutate(n);
                    },
                  },
                  { label: 'Reprendre un classeur Excel', icon: FileUp, run: () => setUp(true) },
                ]}
              />
            )}
            <Button icon={Download} onClick={() => get(`${url}/export`)}>
              Exporter vers Excel
            </Button>
            {build && !draft && !versions.some((x) => x.status === 'brouillon') && ['approuve', 'refuse', 'a_corriger'].includes(v.status) && (
              <Button icon={Pencil} busy={copy.isPending} onClick={() => copy.mutate('')}>
                Modifier dans une nouvelle version
              </Button>
            )}
            {build && draft && v.change?.minor && (
              <Button
                busy={adopt.isPending}
                disabled={bad.length > 0}
                onClick={async () => {
                  const r = await ask({
                    title: 'Adopter la correction',
                    action: 'Adopter',
                    body: `L’écart avec la version ${v.change.approvedVersion} est de ${num(v.change.amountPct)} % : aucun nouveau circuit n’est nécessaire. Les valideurs de la version approuvée seront informés.`,
                    reason: { label: 'Objet de la correction', min: 10 },
                  });
                  if (r) adopt.mutate(r);
                }}
              >
                Adopter la correction
              </Button>
            )}
            {build && draft && (
              <Button
                kind="primaire"
                icon={Send}
                busy={submit.isPending || busy}
                disabled={bad.length > 0 || soon}
                title={soon ? 'La soumission s’ouvre à l’étape Chiffrage, une fois l’audit clos.' : undefined}
                onClick={async () => {
                  const n = await ask({
                    title: `Soumettre la version ${v.version}`,
                    action: 'Soumettre',
                    body: (
                      <>
                        {euros(t.sell)} pour {days(t.days)}. La version sera figée pendant la validation.
                        {v.change && !v.change.minor && ` Révision de la version ${v.change.approvedVersion} : ${v.change.why}.`}
                      </>
                    ),
                    reason: { label: 'Message aux valideurs', min: 0 },
                  });
                  if (n !== null) submit.mutate(n);
                }}
              >
                Soumettre à validation
              </Button>
            )}
          </div>
        </div>
        {v.note && <p className="max-w-[90ch] mt-3 text-sm text-gris">{v.note}</p>}
        <section
          aria-label="Synthèse du prix"
          className="mt-4 grid grid-cols-2 gap-x-8 gap-y-4 border-t border-filet pt-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <div className="col-span-2 sm:col-span-1">
            <p className="text-xs text-gris">Prix de vente HT</p>
            <p className="chiffres text-2xl leading-7 font-bold">{euros(t.sell)}</p>
            {v.horizonMonths > 1 && !!t.monthly && <p className="chiffres mt-0.5 text-xs text-gris">sur {v.horizonMonths} mois</p>}
          </div>
          {figure('Charge des lignes', days(t.days), t.adjustmentDays ? `plus ${days(t.adjustmentDays)} de provision` : undefined)}
          {figure('TJM moyen', euros(t.averageRate))}
          {t.monthly
            ? figure('Récurrent mensuel', euros(t.monthly), t.transition ? `prise en charge ${euros(t.transition)}` : undefined)
            : figure('Lignes', num(t.lines))}
          {v.costsVisible &&
            figure(
              'Marge',
              t.marginRate === null ? 'Inconnue' : pct(t.marginRate, 1),
              t.margin !== null ? euros(t.margin) : 'Coût absent de la grille',
            )}
          {!bare &&
            figure(
              'Risque',
              <span className={cx(v.risk.level === 'eleve' && 'text-critique', v.risk.level === 'moyen' && 'text-attention-texte')}>
                {({ faible: 'Faible', moyen: 'Moyen', eleve: 'Élevé' } as any)[v.risk.level]}
              </span>,
              `complexité ${num(v.risk.complexity)} sur 5`,
            )}
        </section>
      </Card>
      {bad.length > 0 && (
        <Notice
          tone="critique"
          title={`${plural(bad.length, 'ligne')} à compléter avant soumission`}
          actions={
            missingDrivers > 0 && (
              <Button small onClick={() => setTab('volumes')}>
                Renseigner les volumes
              </Button>
            )
          }
        >
          {bad
            .slice(0, 3)
            .map((l: any) => `${l.title} : ${(l.missing ?? 'TJM absent de la grille').replace(/\.$/, '')}`)
            .join('. ')}
          .{bad.length > 3 && ` ${plural(bad.length - 3, 'autre ligne', 'autres lignes')}.`}
        </Notice>
      )}
      {draft && v.change && !v.change.minor && (
        <Notice tone="attention" title="Une nouvelle validation sera nécessaire">
          Par rapport à la version {v.change.approvedVersion} approuvée, {v.change.why}.
        </Notice>
      )}
      {draft && v.outdated?.length > 0 && (
        <Notice
          tone="attention"
          title={`Le client a modifié ${plural(v.outdated.length, 'exigence')} depuis ce calcul`}
          actions={
            <>
              <Button small to={`${base}/analyse?constat=${v.outdated[0].code}`}>
                Voir l’analyse
              </Button>
              {build && (
                <Button small onClick={() => onGenerate()}>
                  Recalculer
                </Button>
              )}
            </>
          }
        >
          {v.outdated
            .slice(0, 4)
            .map((f: any) => f.title)
            .join('. ')}
          .{v.outdated.length > 4 && ` ${plural(v.outdated.length - 4, 'autre')}.`} Le prix affiché ne les reprend pas encore.
        </Notice>
      )}
      {draft && v.belowMargin && (
        <Notice tone="attention" title={`Marge de ${pct(t.marginRate, 1)}, sous le seuil de ${pct(v.minMargin)} du cabinet`}>
          La soumission reste possible : le circuit de validation tient compte de ce taux.
        </Notice>
      )}
      {bare ? (
        <Card as="div">
          <Empty title="Prix repris sans son détail">
            Seuls le total, la charge et la durée figurent dans l’historique de cette affaire.{' '}
            {versions.length > 1 ? 'Choisissez une autre version pour en lire les lignes.' : 'Ils servent aux statistiques et à la prévision.'}
          </Empty>
        </Card>
      ) : (
        <>
          <Segmented
            label="Contenu du chiffrage"
            className="flex-wrap"
            value={tab}
            onChange={(x) => setTab(x)}
            options={[
              ['lignes', regie ? 'Profils' : 'Lignes'],
              ...(hasDrivers
                ? [
                    [
                      'volumes',
                      <>
                        Volumes
                        {missingDrivers ? (
                          <span className="rounded-full bg-critique px-1.5 text-[11px] leading-4 text-white">{missingDrivers}</span>
                        ) : null}
                      </>,
                    ] as [Tab, React.ReactNode],
                  ]
                : []),
              ...(!regie ? [['complexite', 'Complexité'] as [Tab, React.ReactNode], ['prudence', 'Prudence'] as [Tab, React.ReactNode]] : []),
              [
                'hypotheses',
                <>
                  Hypothèses <span className="chiffres font-normal opacity-90">{v.assumptions.length}</span>
                </>,
              ],
              ...(versions.length > 1 ? [['versions', 'Comparaison'] as [Tab, React.ReactNode]] : []),
            ]}
          />
          {tab === 'lignes' && <Lines v={v} url={url} build={build && draft} onGenerate={onGenerate} />}
          {tab === 'complexite' && <Factors key={v.updatedAt} v={v} url={url} />}
          {tab === 'volumes' && <Drivers key={v.updatedAt} v={v} url={url} />}
          {tab === 'prudence' && <Prudence key={v.updatedAt} v={v} url={url} />}
          {tab === 'hypotheses' && <Assumptions v={v} url={url} />}
          {tab === 'versions' && <CompareVersions v={v} versions={versions} url={url} />}
        </>
      )}
      <Comments type="chiffrage" id={v.id} />
      {up && (
        <ImportModal
          url={url}
          onClose={() => setUp(false)}
          onDone={(id) => {
            setUp(false);
            onPick(id);
          }}
        />
      )}
    </>
  );
}
function Lines({ v, url, build, onGenerate }: { v: any; url: string; build: boolean; onGenerate(lots?: string[]): void }) {
  const { base } = useAffair(),
    ask = useAsk(),
    [open, setOpen] = useState<string | null>(null),
    [edit, setEdit] = useState<any>(null),
    lots = [...Map.groupBy(v.lines as any[], (l) => l.lot as string)],
    drop = useAct((id: string) => api.del(`${url}/lignes/${id}`), { done: 'Ligne retirée. Elle reste disponible sous le tableau.' }),
    back = useAct((id: string) => api.patch(url, { restoreLines: [id] }), { done: 'Ligne remise au chiffrage' }),
    bare = (l: any) => !l.findings.length && !l.assumptions.length && l.family !== 'mission',
    lock = useAct((l: any) => api.patch(`${url}/lignes/${l.id}`, { locked: !l.locked }), {
      done: (_r, l) => (l.locked ? 'Ligne déverrouillée' : 'Ligne protégée de la régénération'),
    }),
    horizon = v.horizonMonths,
    amount = (l: any) => (l.dailyRate === null ? null : lineAmount(l, horizon)),
    adj = v.totals.adjustment,
    acts = v.lines.some((l: any) => l.canEdit);
  return (
    <Section
      title="Détail"
      actions={
        <>
          {v.canSteer && <Horizon v={v} url={url} />}
          {build && (
            <Button icon={Plus} onClick={() => setEdit({})}>
              Ajouter une ligne
            </Button>
          )}
        </>
      }
    >
      <Scroll>
        <table className="grille min-w-[54rem]">
          <thead>
            <tr>
              <th>Prestation</th>
              <th>Profil</th>
              <th className="num" title="Charge probable, entre la basse et la haute">
                Estimée
              </th>
              <th className="num">Facteurs</th>
              <th className="num">Retenue</th>
              <th className="num">TJM</th>
              <th className="num">Montant</th>
              {acts && (
                <th className="w-20">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          {lots.map(([lot, lines]) => {
            const sum = lines.reduce((n, l) => n + (amount(l) ?? 0), 0),
              d = lines.reduce((n, l) => n + l.days * (l.nature === 'recurrent' ? horizon : 1), 0);
            return (
              <tbody key={lot}>
                <tr className="[&>*]:border-b-brume/60! [&>*]:bg-fond [&>*]:align-middle!">
                  <th colSpan={4} scope="colgroup" className="text-sm! font-bold! text-encre!">
                    <span className="flex items-center gap-2">
                      {lot || 'Sans lot'}
                      {build && lines.some((l) => l.origin !== 'humain' && !l.locked) && (
                        <Button small kind="discret" icon={RefreshCw} onClick={() => onGenerate([lot])}>
                          Régénérer
                        </Button>
                      )}
                    </span>
                  </th>
                  <td className="num font-bold">{days(d)}</td>
                  <td />
                  <td className="num font-bold">{euros(sum)}</td>
                  {acts && <td />}
                </tr>
                {lines.map((l) => (
                  <Fragment key={l.id}>
                    <tr className={cx(l.missing && 'bg-critique-fond/60')}>
                      <td className="max-w-96">
                        <button
                          type="button"
                          aria-expanded={open === l.id}
                          onClick={() => setOpen(open === l.id ? null : l.id)}
                          className="text-left font-medium hover:text-accent"
                        >
                          {l.title}
                        </button>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gris">
                          {l.nature !== 'ponctuel' && (
                            <span>
                              {LINE_NATURES[l.nature as LineNature]}
                              {l.nature === 'recurrent' ? ', par mois' : ''}
                            </span>
                          )}
                          {l.quantity !== null && l.driver && <span className="chiffres">{workload(l.quantity, l.driver)}</span>}
                          {l.confidence !== 'haute' && <span>confiance {CONFIDENCES[l.confidence as 'basse'].toLowerCase()}</span>}
                          <OriginTag origin={l.origin} />
                          {l.locked && <Lock size={11} aria-label="Protégée de la régénération" />}
                        </span>
                        {l.missing && <span className="block text-xs font-medium text-critique">{l.missing}</span>}
                        {bare(l) && (
                          <span className="block text-xs text-attention-texte">
                            Ni exigence ni hypothèse : un valideur demandera d’où vient cette charge
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="inline-flex items-center gap-1.5">
                          {l.activityColor && <Swatch color={l.activityColor} />}
                          {l.profileName ?? 'À définir'}
                        </span>
                        <span className="block text-xs text-gris">{SENIORITIES[l.seniority as Seniority]}</span>
                      </td>
                      <td className="num">
                        {num(l.baseDays)}
                        <span className="block text-xs text-gris">
                          {num(l.lowDays)} à {num(l.highDays)}
                        </span>
                      </td>
                      <td className="num">{l.factorPct ? `${l.factorPct > 0 ? '+' : ''}${num(l.factorPct)} %` : ''}</td>
                      <td className="num font-medium">{num(l.days)}</td>
                      <td className="num" title={l.rateSource ?? undefined}>
                        {l.dailyRate ? euros(l.dailyRate) : <span className="text-critique">Absent</span>}
                        {l.rateSource?.startsWith('Saisi') && <span className="block text-xs text-attention-texte">hors grille</span>}
                      </td>
                      <td className="num font-medium">{amount(l) === null ? '' : euros(amount(l))}</td>
                      {acts && (
                        <td>
                          {l.canEdit && (
                            <span className="flex justify-end">
                              <IconButton small icon={Pencil} label={`Modifier ${l.title}`} onClick={() => setEdit(l)} />
                              <IconButton
                                small
                                icon={Trash2}
                                label={`Retirer ${l.title}`}
                                onClick={async () => {
                                  if (
                                    (await ask({
                                      title: 'Retirer la ligne',
                                      action: 'Retirer',
                                      danger: true,
                                      body: `« ${l.title} », ${days(l.days)}. Un recalcul ne la ramènera pas ; vous pourrez la remettre depuis le bas du tableau.`,
                                    })) !== null
                                  )
                                    drop.mutate(l.id);
                                }}
                              />
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                    {open === l.id && (
                      <tr>
                        <td colSpan={acts ? 8 : 7} className="bg-fond">
                          <div className="grid gap-5 py-1 text-sm lg:grid-cols-3">
                            <div>
                              <p className="max-w-[60ch]">{l.description}</p>
                              <p className="chiffres mt-2 text-xs text-gris">
                                {[l.phase && `Phase : ${l.phase}`, l.headcount !== 1 && `Effectif : ${num(l.headcount)}`].filter(Boolean).join('. ')}
                              </p>
                              {l.deliverables.length > 0 && <p className="mt-1 text-xs text-gris">Livrables : {l.deliverables.join(', ')}</p>}
                              {l.dependsOn.length > 0 && <p className="mt-1 text-xs text-gris">Après : {l.dependsOn.join(', ')}</p>}
                              {l.canEdit && (
                                <Button small className="mt-2" icon={Lock} onClick={() => lock.mutate(l)}>
                                  {l.locked ? 'Autoriser la régénération' : 'Protéger de la régénération'}
                                </Button>
                              )}
                            </div>
                            <div>
                              {l.assumptions.length > 0 && (
                                <>
                                  <p className="text-xs font-medium text-gris">Base de calcul et hypothèses</p>
                                  <ul className="mt-0.5 list-disc space-y-0.5 pl-4 marker:text-brume">
                                    {l.assumptions.map((x: string) => (
                                      <li key={x}>{x}</li>
                                    ))}
                                  </ul>
                                </>
                              )}
                              {l.risks.length > 0 && (
                                <>
                                  <p className="mt-2 text-xs font-medium text-gris">Risques</p>
                                  <ul className="mt-0.5 list-disc space-y-0.5 pl-4 marker:text-brume">
                                    {l.risks.map((x: string) => (
                                      <li key={x}>{x}</li>
                                    ))}
                                  </ul>
                                </>
                              )}
                            </div>
                            <div>
                              {l.factors.length > 0 && (
                                <>
                                  <p className="text-xs font-medium text-gris">Facteurs appliqués</p>
                                  <ul className="chiffres mt-0.5 space-y-0.5">
                                    {l.factors.map((x: any) => (
                                      <li key={x.key} className="flex justify-between gap-3">
                                        <span>{FACTORS[x.key as FactorKey].label}</span>
                                        <span>
                                          {x.pct > 0 ? '+' : ''}
                                          {num(x.pct)} %
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </>
                              )}
                              <p className="mt-2 text-xs text-gris">TJM : {l.rateSource ?? 'absent de la grille'}</p>
                              {l.findings.length > 0 && (
                                <p className="mt-2 text-xs">
                                  Exigences :{' '}
                                  {l.findings.map((f: any, i: number) => (
                                    <Fragment key={f.id}>
                                      {i > 0 && ', '}
                                      <Link title={f.title} className="text-accent hover:underline" to={`${base}/analyse?constat=${f.code}`}>
                                        {f.code}
                                      </Link>
                                    </Fragment>
                                  ))}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            );
          })}
          <tbody>
            {adj !== 0 && adj !== null && (
              <tr>
                <td colSpan={4} className="text-right">
                  Provision pour aléas
                  {v.adjustment ? `, ${v.adjustment.mode === 'montant' ? 'montant fixé' : `niveau ${v.adjustment.mode.toUpperCase()}`}` : ''}
                </td>
                <td className="num">{num(v.totals.adjustmentDays)}</td>
                <td />
                <td className="num">{euros(adj)}</td>
                {acts && <td />}
              </tr>
            )}
            <tr>
              <td colSpan={4} className="border-b-0! text-right text-base! font-bold">
                Total HT{horizon > 1 && v.totals.monthly ? ` sur ${horizon} mois` : ''}
              </td>
              <td className="num border-b-0! text-base! font-bold">{num(v.totals.days + (v.totals.adjustmentDays ?? 0))}</td>
              <td className="border-b-0!" />
              <td className="num border-b-0! text-base! font-bold">{euros(v.totals.sell)}</td>
              {acts && <td className="border-b-0!" />}
            </tr>
          </tbody>
        </table>
      </Scroll>
      {v.dropped.length > 0 && (
        <details className="mt-3">
          <summary className="py-1 text-sm font-medium text-accent">
            {plural(v.dropped.length, 'ligne retirée', 'lignes retirées')} de cette version
          </summary>
          <ul className="liste">
            {v.dropped.map((l: any) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-filet py-2 text-sm">
                <span>
                  {l.title}
                  <span className="block text-xs text-gris">{l.lot}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="chiffres text-gris">
                    {days(l.days)}
                    {l.nature === 'recurrent' ? ' par mois' : ''}, {euros(l.amount)}
                  </span>
                  {v.canSteer && (
                    <Button small busy={back.isPending && back.variables === l.id} onClick={() => back.mutate(l.id)}>
                      Remettre
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {edit && <LineModal l={edit} v={v} url={url} onClose={() => setEdit(null)} />}
    </Section>
  );
}
function Horizon({ v, url }: { v: any; url: string }) {
  const [m, set] = useState<number | null>(v.horizonMonths),
    act = useAct((b: any) => api.patch(url, b), { done: 'Chiffrage recalculé' }),
    recurring = v.lines.some((l: any) => l.nature === 'recurrent');
  return (
    <>
      {recurring && (
        <label className="flex items-center gap-1.5 text-sm">
          Durée
          <NumberInput
            aria-label="Durée en mois"
            className="w-16"
            value={m}
            onValue={set}
            onBlur={() => m && m !== v.horizonMonths && act.mutate({ horizonMonths: Math.round(m) })}
          />
          mois
        </label>
      )}
      {v.cards.length > 1 && (
        <Filter
          aria-label="Grille tarifaire"
          value={v.rateCardId ?? ''}
          onChange={(e) => act.mutate({ rateCardId: e.target.value })}
          options={v.cards.map((c: any) => [c.id, c.name])}
        />
      )}
    </>
  );
}
function LineModal({ l, v, url, onClose }: { l: any; v: any; url: string; onClose(): void }) {
  const lots = [...new Set((v.lines as any[]).map((x) => x.lot))],
    [f, set] = useState({
      phase: l.phase ?? '',
      headcount: (l.headcount ?? 1) as number | null,
      dependsOn: (l.dependsOn ?? []) as string[],
      lot: l.lot ?? lots[0] ?? '',
      family: l.family ?? 'fonctionnel',
      title: l.title ?? '',
      description: l.description ?? '',
      nature: l.nature ?? 'ponctuel',
      profileId: l.profileId ?? '',
      seniority: l.seniority ?? 'confirme',
      lowDays: (l.lowDays ?? null) as number | null,
      baseDays: (l.baseDays ?? null) as number | null,
      highDays: (l.highDays ?? null) as number | null,
      confidence: l.confidence ?? 'moyenne',
      assumptions: (l.assumptions ?? []).join('\n'),
      risks: (l.risks ?? []).join('\n'),
      deliverables: (l.deliverables ?? []).join('\n'),
      dailyRate: (l.dailyRate ?? null) as number | null,
      rateReason: '',
    }),
    prof = v.profiles.find((x: any) => x.id === f.profileId),
    grid = prof?.rates?.[f.seniority] ?? null,
    off = f.dailyRate !== null && f.dailyRate !== grid,
    okOrder = (f.lowDays ?? 0) <= (f.baseDays ?? 0) && (f.baseDays ?? 0) <= (f.highDays ?? 0);
  const rows = (s: string) =>
    s
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
  const act = useAct(
      () => {
        const b: any = {
          phase: f.phase,
          headcount: f.headcount || 1,
          dependsOn: f.dependsOn,
          lot: f.lot,
          family: f.family,
          title: f.title,
          description: f.description,
          nature: f.nature,
          profileId: f.profileId || null,
          seniority: f.seniority,
          lowDays: f.lowDays ?? 0,
          baseDays: f.baseDays ?? 0,
          highDays: f.highDays ?? 0,
          confidence: f.confidence,
          assumptions: rows(f.assumptions),
          risks: rows(f.risks),
          deliverables: rows(f.deliverables),
          dailyRate: off ? f.dailyRate : null,
          ...(off ? { rateReason: f.rateReason } : {}),
        };
        if (l.id && off && f.dailyRate === l.dailyRate && f.profileId === l.profileId && f.seniority === l.seniority) {
          delete b.dailyRate;
          delete b.rateReason;
          delete b.profileId;
          delete b.seniority;
        }
        return l.id ? api.patch(`${url}/lignes/${l.id}`, b) : api.post(`${url}/lignes`, b);
      },
      { done: l.id ? 'Ligne modifiée' : 'Ligne ajoutée', onDone: onClose },
    ),
    kept = l.id && f.dailyRate === l.dailyRate && f.profileId === (l.profileId ?? '') && f.seniority === l.seniority;
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={l.id ? 'Modifier la ligne' : 'Ajouter une ligne'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={
              f.title.trim().length < 4 || f.description.trim().length < 10 || !f.lot || !okOrder || (off && !kept && f.rateReason.trim().length < 5)
            }
            onClick={() => act.mutate()}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Prestation" className="sm:col-span-2">
          {(id) => <Input id={id} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} />}
        </Field>
        <Field label="Lot">
          {(id) => (
            <>
              <Input id={id} list="lots" value={f.lot} onChange={(e) => set({ ...f, lot: e.target.value })} />
              <datalist id="lots">
                {lots.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Travail à réaliser" className="sm:col-span-3">
          {(id) => <Textarea id={id} value={f.description} onChange={(e) => set({ ...f, description: e.target.value })} />}
        </Field>
        <Field label="Famille" hint="Détermine les facteurs de complexité appliqués.">
          {(id) => <Select id={id} value={f.family} onChange={(e) => set({ ...f, family: e.target.value })} options={WORK_FAMILIES} />}
        </Field>
        <Field label="Nature">
          {(id) => <Select id={id} value={f.nature} onChange={(e) => set({ ...f, nature: e.target.value })} options={LINE_NATURES} />}
        </Field>
        <Field label="Confiance">
          {(id) => <Select id={id} value={f.confidence} onChange={(e) => set({ ...f, confidence: e.target.value })} options={CONFIDENCES} />}
        </Field>
        <Field label="Phase" optional>
          {(id) => (
            <>
              <Input id={id} list="phases" value={f.phase} onChange={(e) => set({ ...f, phase: e.target.value })} />
              <datalist id="phases">
                {[...new Set((v.lines as any[]).map((x) => x.phase).filter(Boolean))].map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Effectif" hint="Nombre de personnes sur la prestation.">
          {(id) => <NumberInput id={id} value={f.headcount} onValue={(x) => set({ ...f, headcount: x })} />}
        </Field>
        <Field label="Commence après" optional>
          {(id) => (
            <Select
              id={id}
              value=""
              empty={f.dependsOn.length ? 'Ajouter une prestation' : 'Aucune prestation'}
              onChange={(e) => e.target.value && set({ ...f, dependsOn: [...f.dependsOn, e.target.value] })}
              options={(v.lines as any[]).filter((x) => x.id !== l.id && !f.dependsOn.includes(x.title)).map((x) => [x.title, x.title])}
            />
          )}
        </Field>
        {f.dependsOn.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 sm:col-span-3">
            {f.dependsOn.map((x) => (
              <li key={x} className="inline-flex items-center gap-1 rounded-sm bg-voile py-0.5 pr-0.5 pl-2 text-xs">
                {x}
                <IconButton small icon={X} label={`Retirer « ${x} »`} onClick={() => set({ ...f, dependsOn: f.dependsOn.filter((y) => y !== x) })} />
              </li>
            ))}
          </ul>
        )}
        <Field label="Charge basse, en jours">{(id) => <NumberInput id={id} value={f.lowDays} onValue={(x) => set({ ...f, lowDays: x })} />}</Field>
        <Field label="Charge probable" error={!okOrder && f.highDays !== null ? 'Elle doit se situer entre la basse et la haute.' : null}>
          {(id) => <NumberInput id={id} value={f.baseDays} onValue={(x) => set({ ...f, baseDays: x })} />}
        </Field>
        <Field label="Charge haute">{(id) => <NumberInput id={id} value={f.highDays} onValue={(x) => set({ ...f, highDays: x })} />}</Field>
        <Field label="Profil">
          {(id) => (
            <Select
              id={id}
              empty="Choisir un profil"
              value={f.profileId}
              onChange={(e) =>
                set({
                  ...f,
                  profileId: e.target.value,
                  dailyRate: v.profiles.find((x: any) => x.id === e.target.value)?.rates?.[f.seniority] ?? null,
                })
              }
              options={v.profiles.map((x: any) => [x.id, x.name])}
            />
          )}
        </Field>
        <Field label="Séniorité">
          {(id) => (
            <Select
              id={id}
              value={f.seniority}
              onChange={(e) => set({ ...f, seniority: e.target.value, dailyRate: prof?.rates?.[e.target.value] ?? null })}
              options={SENIORITIES}
            />
          )}
        </Field>
        <Field
          label="TJM"
          hint={grid ? `Grille : ${euros(grid)}` : f.profileId ? 'Absent de la grille pour ce profil et cette séniorité.' : 'Choisissez un profil.'}
        >
          {(id) => <NumberInput id={id} value={f.dailyRate} onValue={(x) => set({ ...f, dailyRate: x })} />}
        </Field>
        {off && !kept && (
          <Field
            label="Origine de ce TJM"
            className="sm:col-span-3"
            hint="Il diffère de la grille : votre nom et cette origine accompagneront la ligne."
          >
            {(id) => <Input id={id} value={f.rateReason} onChange={(e) => set({ ...f, rateReason: e.target.value })} />}
          </Field>
        )}
        <Field
          label="Hypothèses"
          className="sm:col-span-3"
          hint="Une par ligne. Sans hypothèse ni exigence rattachée, la ligne est signalée aux valideurs."
        >
          {(id) => <Textarea id={id} value={f.assumptions} onChange={(e) => set({ ...f, assumptions: e.target.value })} />}
        </Field>
        <div className="grid gap-3 sm:col-span-3 sm:grid-cols-2">
          <Field label="Livrables" optional hint="Un par ligne.">
            {(id) => <Textarea id={id} value={f.deliverables} onChange={(e) => set({ ...f, deliverables: e.target.value })} />}
          </Field>
          <Field label="Risques" optional hint="Un par ligne.">
            {(id) => <Textarea id={id} value={f.risks} onChange={(e) => set({ ...f, risks: e.target.value })} />}
          </Field>
        </div>
      </div>
    </Modal>
  );
}
const LEVELS = ['', 'Favorable', 'Neutre', 'Sensible', 'Forte', 'Critique'];
function Factors({ v, url }: { v: any; url: string }) {
  const { base } = useAffair(),
    [list, set] = useState<any[]>(v.factors),
    dirty = JSON.stringify(list) !== JSON.stringify(v.factors),
    act = useAct(
      () =>
        api.put(`${url}/facteurs`, {
          factors: list.map((f) => ({ key: f.key, level: f.level, justification: f.justification, applied: f.applied })),
        }),
      { done: 'Facteurs enregistrés, chiffrage recalculé' },
    ),
    up = (k: string, b: any) => set(list.map((f) => (f.key === k ? { ...f, ...b } : f))),
    sorted = [...list].sort((x, y) => +(y.applied && y.level > 2) - +(x.applied && x.level > 2) || y.level - x.level),
    weak = list.some((f) => f.applied && f.level !== 2 && f.justification.trim().length < 15);
  return (
    <Section
      title="Facteurs de complexité"
      intro={`Chaque facteur agit seulement sur les familles de travaux qu’il concerne. Un niveau différent de « neutre » demande une justification. L’effet cumulé sur une ligne est plafonné à ${num(v.scale.cap)} %.`}
      actions={
        v.canSteer &&
        dirty && (
          <>
            <Button onClick={() => set(v.factors)}>Annuler</Button>
            <Button kind="primaire" busy={act.isPending} disabled={weak} onClick={() => act.mutate()}>
              Enregistrer et recalculer
            </Button>
          </>
        )
      }
    >
      {(() => {
        const row = (f: any) => {
            const e = v.scale.scale[f.level] ?? 0;
            return (
              <li
                key={f.key}
                className={cx('grid gap-x-6 gap-y-2 border-b border-filet py-3 lg:grid-cols-[17rem_15rem_minmax(0,1fr)]', !f.applied && 'opacity-70')}
              >
                <div>
                  <p className="font-medium">{f.label}</p>
                  <p className="text-xs text-gris">{f.question}</p>
                  <p className="mt-1 text-xs text-gris">
                    Agit sur : {f.families.map((x: string) => WORK_FAMILIES[x as 'service'].toLowerCase()).join(', ')}
                  </p>
                </div>
                <div>
                  {v.canSteer ? (
                    <div role="radiogroup" aria-label={`Niveau de ${f.label}`} className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          role="radio"
                          aria-checked={f.level === n}
                          aria-label={`${n}, ${LEVELS[n]}`}
                          onClick={() => up(f.key, { level: n, applied: n !== 2 ? true : f.applied })}
                          className={cx(
                            'chiffres size-8 rounded-sm border text-sm font-bold',
                            f.level === n ? 'border-encre bg-encre text-white' : 'border-filet text-gris hover:bg-voile',
                          )}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="chiffres text-lg font-bold">{f.level} sur 5</p>
                  )}
                  <p className="mt-1 text-xs">
                    <span className="font-medium">{LEVELS[f.level]}</span>
                    {f.applied && e ? (
                      <span className="chiffres">
                        , {e > 0 ? '+' : ''}
                        {num(e)} % sur les lignes concernées
                      </span>
                    ) : (
                      ', sans effet'
                    )}
                  </p>
                  {v.canSteer && (
                    <Checkbox className="mt-1.5" label="Appliquer" checked={f.applied} onChange={(x) => up(f.key, { applied: x.target.checked })} />
                  )}
                </div>
                <div>
                  {v.canSteer ? (
                    <Textarea
                      aria-label={`Justification de ${f.label}`}
                      rows={2}
                      className="min-h-14"
                      value={f.justification}
                      onChange={(x) => up(f.key, { justification: x.target.value })}
                      aria-invalid={(f.applied && f.level !== 2 && f.justification.trim().length < 15) || undefined}
                    />
                  ) : (
                    <p className="max-w-[72ch] text-sm">{f.justification}</p>
                  )}
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <OriginTag origin={f.origin} />
                    {f.findings.map((x: any) => (
                      <Link key={x.id} title={x.title} className="chiffres text-accent hover:underline" to={`${base}/analyse?constat=${x.code}`}>
                        {x.code}
                      </Link>
                    ))}
                  </p>
                </div>
              </li>
            );
          },
          live = sorted.filter((f) => f.level !== 2),
          rest = sorted.filter((f) => f.level === 2);
        return (
          <>
            {live.length > 0 && <ul className="liste">{live.map(row)}</ul>}
            {rest.length > 0 && (
              <details className="group/n" open={!live.length || undefined}>
                <summary className="border-b border-filet py-3 text-sm font-medium text-accent">
                  {plural(rest.length, 'facteur neutre', 'facteurs neutres')}, sans effet sur le prix
                </summary>
                <ul>{rest.map(row)}</ul>
              </details>
            )}
          </>
        );
      })()}
    </Section>
  );
}
const PSTAT: Record<string, { label: string; tone: 'succes' | 'attention' | 'critique' }> = {
  dossier: { label: 'Du dossier', tone: 'succes' },
  hypothese: { label: 'Hypothèse', tone: 'attention' },
  absent: { label: 'Absent', tone: 'critique' },
};
function Drivers({ v, url }: { v: any; url: string }) {
  const [list, set] = useState<any[]>(v.params),
    dirty = JSON.stringify(list) !== JSON.stringify(v.params),
    act = useAct(
      () =>
        api.put(`${url}/inducteurs`, {
          params: list.map((x) => ({
            key: x.key,
            value: x.value,
            status: x.value === null ? 'absent' : x.status === 'absent' ? 'hypothese' : x.status,
            note: x.note,
          })),
        }),
      {
        done: (r) =>
          [
            r.updated ? plural(r.updated, 'ligne recalculée', 'lignes recalculées') : 'Volumes enregistrés',
            r.added.length ? plural(r.added.length, 'ligne ajoutée', 'lignes ajoutées') : null,
            r.kept.length ? `${plural(r.kept.length, 'ligne protégée', 'lignes protégées')} à revoir : ${r.kept.slice(0, 2).join(', ')}` : null,
            r.removed.length
              ? `${plural(r.removed.length, 'ligne retirée', 'lignes retirées')} laissée${r.removed.length > 1 ? 's' : ''} de côté`
              : null,
          ]
            .filter(Boolean)
            .join('. '),
      },
    ),
    up = (k: string, b: any) => set(list.map((x) => (x.key === k ? { ...x, ...b } : x))),
    old = new Map<string, any>(v.params.map((x: any) => [x.key, x])),
    bare = list.some((x) => x.value !== null && x.value !== old.get(x.key).value && (x.note ?? '').trim().length < 8);
  return (
    <Section
      title="Volumes du service"
      intro="Chaque volume règle la charge des lignes du catalogue qui en dépendent. Celui que le dossier ne donne pas reste vide : saisissez-le comme hypothèse, avec sa provenance. Les lignes que vous avez protégées ou retirées ne bougent pas."
      actions={
        v.canSteer &&
        dirty && (
          <>
            <Button onClick={() => set(v.params)}>Annuler</Button>
            <Button kind="primaire" busy={act.isPending} disabled={bare} onClick={() => act.mutate()}>
              Enregistrer et recalculer
            </Button>
          </>
        )
      }
    >
      <Scroll>
        <table className="grille min-w-[46rem]">
          <thead>
            <tr>
              <th>Volume</th>
              <th className="num w-36">Valeur</th>
              <th className="w-32">Provenance</th>
              <th>Source ou justification</th>
            </tr>
          </thead>
          <tbody>
            {list.map((x) => {
              const st = PSTAT[x.value === null ? 'absent' : x.status === 'absent' ? 'hypothese' : x.status]!,
                changed = x.value !== old.get(x.key).value;
              return (
                <tr key={x.key}>
                  <td className="font-medium">{x.label}</td>
                  <td className="num">
                    {v.canSteer ? (
                      <NumberInput
                        aria-label={x.label}
                        value={x.value}
                        onValue={(n) =>
                          up(x.key, { value: n, ...(n !== old.get(x.key).value ? { status: 'hypothese' } : { status: old.get(x.key).status }) })
                        }
                      />
                    ) : x.value === null ? (
                      ''
                    ) : (
                      num(x.value)
                    )}
                    <span className="block text-xs text-gris">{x.unit}</span>
                  </td>
                  <td>
                    <Tag tone={st.tone}>{st.label}</Tag>
                  </td>
                  <td>
                    {v.canSteer && (changed || x.status === 'hypothese') && x.value !== null ? (
                      <Input
                        aria-label={`Provenance de ${x.label}`}
                        placeholder="D’où vient cette valeur ?"
                        value={x.note ?? ''}
                        aria-invalid={(changed && (x.note ?? '').trim().length < 8) || undefined}
                        onChange={(e) => up(x.key, { note: e.target.value })}
                      />
                    ) : (
                      (x.note ?? (x.source ? `« ${x.source} »` : ''))
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Scroll>
    </Section>
  );
}
function Prudence({ v, url }: { v: any; url: string }) {
  const d = v.dispersion,
    base = v.totals.days,
    now = base + (v.totals.adjustmentDays ?? 0),
    [mode, setMode] = useState<string>(v.adjustment?.mode ?? 'aucun'),
    [amount, setAmount] = useState<number | null>(v.adjustment?.mode === 'montant' ? v.adjustment.amount : null),
    [reason, setReason] = useState(v.adjustment?.reason ?? ''),
    act = useAct(
      () => api.patch(url, { adjustment: mode === 'aucun' ? null : { mode, amount: mode === 'montant' ? (amount ?? 0) : 0, days: 0, reason } }),
      { done: 'Niveau de prudence enregistré' },
    ),
    changed =
      mode !== (v.adjustment?.mode ?? 'aucun') || reason !== (v.adjustment?.reason ?? '') || (mode === 'montant' && amount !== v.adjustment?.amount);
  if (!d?.bins?.length) return <Empty title="La simulation demande au moins une ligne chiffrée" />;
  return (
    <Section
      title="Prudence"
      intro="Quatre mille tirages combinent les charges basse, probable et haute de chaque ligne. P80 signifie que la charge réelle reste sous cette valeur dans 80 % des tirages."
    >
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Histogram
          bins={d.bins}
          current={now}
          format={(n) => `${num(Math.round(n))} j`}
          marks={[
            { at: base, label: 'Lignes', on: !v.adjustment },
            { at: d.p50, label: 'P50', on: v.adjustment?.mode === 'p50' },
            { at: d.p80, label: 'P80', on: v.adjustment?.mode === 'p80' },
            { at: d.p90, label: 'P90', on: v.adjustment?.mode === 'p90' },
          ]}
        />
        <div className="space-y-3">
          {v.canSteer ? (
            <>
              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-sm font-medium">Niveau retenu</legend>
                {(
                  [
                    ['aucun', 'Aucune provision', `${num(Math.round(base))} j, total des lignes`],
                    ['p50', 'P50, une chance sur deux', `${num(Math.round(d.p50))} j`],
                    ['p80', 'P80, prudent', `${num(Math.round(d.p80))} j`],
                    ['p90', 'P90, très prudent', `${num(Math.round(d.p90))} j`],
                    ['montant', 'Montant fixé par la direction', 'en plus ou en moins'],
                  ] as const
                ).map(([k, l, s]) => (
                  <label key={k} className="flex items-start gap-2 text-sm">
                    <input type="radio" name="prudence" className="mt-0.5 size-4 accent-accent" checked={mode === k} onChange={() => setMode(k)} />
                    <span>
                      {l}
                      <span className="chiffres block text-xs text-gris">{s}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {mode === 'montant' && (
                <Field label="Montant, en euros" hint="Négatif pour une remise.">
                  {(id) => <NumberInput id={id} value={amount} onValue={setAmount} />}
                </Field>
              )}
              {mode !== 'aucun' && (
                <Field label="Justification">{(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
              )}
              <Button
                kind="primaire"
                busy={act.isPending}
                disabled={!changed || (mode !== 'aucun' && reason.trim().length < 8) || (mode === 'montant' && !amount)}
                onClick={() => act.mutate()}
              >
                Appliquer
              </Button>
            </>
          ) : v.adjustment ? (
            <div className="text-sm">
              <p className="font-medium">
                {v.adjustment.mode === 'montant' ? 'Montant fixé' : `Niveau ${v.adjustment.mode.toUpperCase()}`} : {euros(v.adjustment.amount)},{' '}
                {days(v.adjustment.days)}
              </p>
              <p className="mt-1 text-gris">{v.adjustment.reason}</p>
              <p className="mt-1 text-xs text-gris">Par {v.adjustment.by}</p>
            </div>
          ) : (
            <p className="text-sm text-gris">Aucune provision n’est appliquée.</p>
          )}
        </div>
      </div>
    </Section>
  );
}
function Assumptions({ v, url }: { v: any; url: string }) {
  const { base } = useAffair(),
    found = useApi<any[]>(`${base}/constats`),
    [add, setAdd] = useState(''),
    act = useAct((assumptions: any[]) => api.patch(url, { assumptions }), { done: 'Hypothèses enregistrées', onDone: () => setAdd('') }),
    code = new Map((found.data ?? []).map((f) => [f.id, f.code])),
    change = (i: number, b: any) => act.mutate(v.assumptions.map((x: any, k: number) => (k === i ? { ...x, ...b } : x)));
  return (
    <Section
      title="Hypothèses"
      count={v.assumptions.length}
      intro="Seules les hypothèses validées, ou écrites par une personne, sont reprises dans la page de prix de la proposition."
    >
      {v.assumptions.length > 0 && (
        <ul className="liste">
          {v.assumptions.map((x: any, i: number) => (
            <li key={i} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-filet py-2.5">
              <p className="min-w-0 flex-1 basis-80">
                {x.text}{' '}
                {x.findingId && code.get(x.findingId) && (
                  <Link className="chiffres text-xs text-accent hover:underline" to={`${base}/analyse?constat=${code.get(x.findingId)}`}>
                    {code.get(x.findingId)}
                  </Link>
                )}
              </p>
              <span className="flex items-center gap-1.5">
                <OriginTag origin={x.origin} />
                <Tag tone={x.status === 'validee' ? 'succes' : 'attention'}>{x.status === 'validee' ? 'Validée' : 'À valider'}</Tag>
                {v.canSteer && (
                  <>
                    {x.status !== 'validee' && (
                      <Button small onClick={() => change(i, { status: 'validee' })}>
                        Valider
                      </Button>
                    )}
                    <IconButton
                      small
                      icon={Trash2}
                      label="Retirer l’hypothèse"
                      onClick={() => act.mutate(v.assumptions.filter((_: any, k: number) => k !== i))}
                    />
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {v.canSteer && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (add.trim().length > 2) act.mutate([...v.assumptions, { text: add.trim(), origin: 'humain', status: 'validee', findingId: null }]);
          }}
        >
          <Input aria-label="Nouvelle hypothèse" placeholder="Ajouter une hypothèse" value={add} onChange={(e) => setAdd(e.target.value)} />
          <Button type="submit" icon={Plus} disabled={add.trim().length < 3}>
            Ajouter
          </Button>
        </form>
      )}
    </Section>
  );
}
function CompareVersions({ v, versions, url }: { v: any; versions: any[]; url: string }) {
  const others = versions.filter((x) => x.id !== v.id),
    [w, set] = useState<string>(v.baseVersionId && others.some((x) => x.id === v.baseVersionId) ? v.baseVersionId : others[0]?.id),
    q = useApi<any>(w ? `${url}/comparaison?avec=${w}` : null),
    LAB: any = { ajoutee: ['Ajoutée', 'succes'], retiree: ['Retirée', 'critique'], modifiee: ['Modifiée', 'info'] };
  const cell = (x: any) =>
    x
      ? `${num(x.days)} j, ${x.profile ?? 'sans profil'} ${SENIORITIES[x.seniority as Seniority].toLowerCase()}, ${x.dailyRate ? euros(x.dailyRate) : 'TJM absent'}`
      : '';
  return (
    <Section
      title="Comparaison de versions"
      actions={
        <label className="flex items-center gap-2 text-sm">
          Comparer avec
          <Select
            className="w-auto"
            value={w}
            onChange={(e) => set(e.target.value)}
            options={others.map((x) => [x.id, `Version ${x.version}, ${euros(x.totals.sell)}`])}
          />
        </label>
      }
    >
      <Loader query={q}>
        {(d) => {
          const gap = d.to.totals.sell - d.from.totals.sell;
          return (
            <>
              <p className="mb-3 text-sm">
                <ArrowLeftRight size={14} className="mr-1.5 inline text-brume" aria-hidden />
                De la version {d.from.version} à la version {d.to.version} :{' '}
                <span className="chiffres font-medium">
                  {gap > 0 ? '+' : ''}
                  {euros(gap)}
                </span>
                , <span className="chiffres">{num(d.to.totals.days - d.from.totals.days)} j</span>
                {d.factors.length > 0 &&
                  `. Facteurs modifiés : ${d.factors.map((f: any) => `${f.label.toLowerCase()} de ${f.before} à ${f.after}`).join(', ')}`}
                .
              </p>
              {d.rows.length ? (
                <Scroll matrice>
                  <table className="grille min-w-[52rem]">
                    <thead>
                      <tr>
                        <th>Prestation</th>
                        <th>Changement</th>
                        <th>Version {d.from.version}</th>
                        <th>Version {d.to.version}</th>
                        <th className="num">Écart</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.rows.map((r: any) => (
                        <tr key={r.lot + r.title}>
                          <td>
                            <span className="font-medium">{r.title}</span>
                            <span className="block text-xs text-gris">{r.lot}</span>
                          </td>
                          <td>
                            <Tag tone={LAB[r.change][1]}>{LAB[r.change][0]}</Tag>
                          </td>
                          <td>{cell(r.before)}</td>
                          <td>{cell(r.after)}</td>
                          <td className="num font-medium">
                            {r.delta > 0 ? '+' : ''}
                            {euros(r.delta)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scroll>
              ) : (
                <Empty title="Les lignes sont identiques" />
              )}
            </>
          );
        }}
      </Loader>
    </Section>
  );
}
function ImportModal({
  url,
  own,
  onClose,
  onDone,
}: {
  url: string;
  /** Le classeur ne vient pas de Adjugo : ses colonnes sont reconnues à leur intitulé. */ own?: boolean;
  onClose(): void;
  onDone(id: string): void;
}) {
  const [res, set] = useState<any>(null),
    act = useAct(
      (f: File[]) => {
        const b = new FormData();
        b.append('fichier', f[0]!);
        return api.upload<any>(`${url}/import`, b);
      },
      { onDone: set },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={own ? 'Partir d’un classeur Excel' : 'Reprendre un classeur Excel'}
      footer={
        res && (
          <Button kind="primaire" onClick={() => onDone(res.id)}>
            Ouvrir la version {res.version}
          </Button>
        )
      }
    >
      {res ? (
        <div className="space-y-3">
          <Notice tone="succes" title={`Version ${res.version} créée`}>
            {plural(res.changed, 'ligne modifiée', 'lignes modifiées')}, {plural(res.added, 'ligne ajoutée', 'lignes ajoutées')},{' '}
            {plural(res.removed, 'ligne retirée', 'lignes retirées')}.
          </Notice>
          {res.warnings?.length > 0 && (
            <Notice tone="attention" title="À vérifier">
              <ul className="list-disc pl-4">
                {res.warnings.map((x: string) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
      ) : (
        <>
          <p className="mb-3 text-sm text-gris">
            {own
              ? 'Un tableau avec un intitulé et une charge en jours suffit. Le lot, le profil, le TJM, les charges basse et haute, les hypothèses sont repris quand leurs colonnes sont reconnues. Les lignes restent à relier aux exigences.'
              : 'Exportez ce chiffrage, modifiez les charges, profils, durée ou libellés dans Excel, puis déposez le fichier ici. Un classeur du cabinet, au format libre, est accepté aussi. Une nouvelle version est créée. Un TJM différent de la grille est signalé et attribué à votre nom.'}
          </p>
          <FileDrop accept=".xlsx" busy={act.isPending} onFiles={(f) => act.mutate(f)} />
        </>
      )}
    </Modal>
  );
}
