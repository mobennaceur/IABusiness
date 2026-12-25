/** Indicateurs d'une affaire : chances de succès expliquées, couverture prouvée, compétences, engagements comparés, informations manquantes. */
import { AlertTriangle, CircleAlert, Info, RefreshCw, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { CATEGORIES, OBLIGATIONS, type Category } from '@shared/domain.ts';
import { num, pct, plural } from '@shared/format.ts';
import { measured, CAPABILITIES, RESPONSES, SKILL_STATES, VERDICTS, type Verdict } from '@shared/offers.ts';
import { ReportsMenu } from '../boards/parts.tsx';
import { Curves, Ring } from '../charts/index.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import {
  Button,
  Card,
  cx,
  Empty,
  Field,
  Filter,
  Loader,
  Modal,
  NumberInput,
  Scroll,
  SearchBox,
  Select,
  Tag,
  Textarea,
  type Tone,
} from '../ui/index.tsx';
import { PdfDrawer, type PdfTarget } from '../ui/pdf.tsx';
import { useAffair, Wrap } from './Affair.tsx';

const LEVEL: Record<string, { icon: LucideIcon; tone: string; label: string }> = {
  bloquant: { icon: CircleAlert, tone: 'text-critique', label: 'Bloquant' },
  important: { icon: AlertTriangle, tone: 'text-attention', label: 'Important' },
  utile: { icon: Info, tone: 'text-bleu', label: 'Utile' },
};
const CAP_TONE: Record<string, Tone> = { couverte: 'succes', partielle: 'attention', aucune: 'critique' },
  RESP_TONE: Record<string, Tone> = { validee: 'succes', redigee: 'info', prevue: 'neutre', absente: 'critique' },
  SKILL_TONE: Record<string, Tone> = { couverte: 'succes', a_confirmer: 'attention', approchee: 'attention', manquante: 'critique' },
  VERDICT_TONE: Record<string, Tone> = { tenu: 'succes', insuffisant: 'critique', non_documente: 'attention' };
/** Où se trouve la preuve : une page du PDF, ou une rubrique de la fiche. */
const placeOf = (p: { place: string; page: number | null }) =>
  p.page ? `PDF, page ${p.page}` : `fiche, ${p.place.replace(/^PDF, /, '').toLowerCase()}`;
export function Indicators() {
  const { base, can } = useAffair(),
    q = useApi<any>(`${base}/indicateurs`),
    [context, setContext] = useState(false),
    [row, setRow] = useState<any>(null),
    again = useAct(() => api.post(`${base}/prevision`), { done: 'Prévision recalculée' });
  return (
    <Wrap>
      <Loader query={q} lines={10}>
        {(d) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-[80ch] text-sm text-gris">
                Calculés sur les données de l’affaire, du catalogue d’offres, des compétences et de l’historique de l’entreprise. Chaque valeur
                renvoie à ce qui la fonde.
              </p>
              <div className="flex flex-wrap gap-2">
                {can('affaire.modifier') && d.forecast && (
                  <Button icon={SlidersHorizontal} onClick={() => setContext(true)}>
                    Contexte concurrentiel
                  </Button>
                )}
                <ReportsMenu base={base} documents={['analyse', 'conformite']} />
              </div>
            </div>
            <div className={cx('grid gap-5 lg:grid-cols-2', d.forecast ? 'xl:grid-cols-[1fr_1.25fr_1.25fr]' : '')}>
              {d.forecast && (
                <>
                  <Card
                    title="Chances de succès"
                    actions={
                      can('analyse.lancer', 'analyse.revoir') && (
                        <Button small icon={RefreshCw} busy={again.isPending} onClick={() => again.mutate()}>
                          Recalculer
                        </Button>
                      )
                    }
                  >
                    <div className="flex flex-col items-center gap-3 py-1">
                      <Ring value={d.forecast.probability} label="Estimation" text={pct(d.forecast.probability)} />
                      <p className="text-center text-sm">
                        Entre <b className="chiffres">{pct(d.forecast.low)}</b> et <b className="chiffres">{pct(d.forecast.high)}</b>
                        <span className="block text-xs text-gris">
                          Fiabilité {d.forecast.reliability}, {plural(d.forecast.sample, 'affaire close', 'affaires closes')} dans l’historique
                        </span>
                      </p>
                    </div>
                    {d.history.length > 1 && (
                      <Curves
                        title="Évolution de la prévision"
                        height={110}
                        labels={d.history.map((h: any) => formatDateTime(h.createdAt))}
                        short={(_, i) => formatDay(d.history[i].createdAt, 'jm')}
                        series={[{ name: 'Chances', color: 'var(--color-accent)', values: d.history.map((h: any) => h.probability) }]}
                        format={(n) => pct(n)}
                      />
                    )}
                  </Card>
                  <Card title="Ce qui pèse dans l’estimation">
                    <Factors rows={d.forecast.contributions} start={d.forecast.start} total={d.forecast.probability} />
                    {d.forecast.missing.length > 0 && (
                      <div className="mt-4">
                        <p className="text-xs font-medium text-gris">Pas encore pris en compte</p>
                        <ul className="mt-1.5 space-y-1.5 text-sm">
                          {d.forecast.missing.map((m: any) => (
                            <li key={m.key}>
                              {m.label}
                              <span className="block text-xs text-gris">{m.hint}.</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </Card>
                </>
              )}
              <Card title="Avant de valider la réponse" count={d.missing.length || undefined} className={d.forecast ? 'lg:max-xl:col-span-2' : ''}>
                {d.missing.length ? (
                  <ul className="divide-y divide-filet">
                    {d.missing.map((m: any) => {
                      const L = LEVEL[m.level]!;
                      return (
                        <li key={m.key} className="flex items-start gap-3 py-2.5">
                          <L.icon size={17} strokeWidth={1.9} className={cx('mt-0.5 shrink-0', L.tone)} aria-label={L.label} />
                          <span className="min-w-0 flex-1 text-sm">
                            <span className="block font-medium">{m.title}</span>
                            <span className="block text-xs text-gris">{m.detail}</span>
                          </span>
                          <Link
                            to={`${base}/${m.tab}${m.objectId && m.tab === 'taches' ? `?tache=${m.objectId}` : ''}`}
                            className="lien text-xs font-medium whitespace-nowrap"
                          >
                            Traiter
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-gris">Aucune information ne manque.</p>
                )}
              </Card>
            </div>
            <Coverage d={d.coverage} open={setRow} />
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
              <Card
                title="Compétences demandées"
                count={d.skills.length}
                intro="Rapprochées des collaborateurs et du vivier. Une disponibilité déclarée se confirme auprès de la personne."
              >
                {d.skills.length ? (
                  <table className="grille">
                    <thead>
                      <tr>
                        <th>Compétence</th>
                        <th>Personnes</th>
                        <th>État</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.skills.map((s: any) => (
                        <tr key={s.name}>
                          <td className="font-medium">
                            {s.name}
                            <span className="block text-xs font-normal text-gris">
                              {s.required ? 'Exigée' : 'Souhaitée'}
                              {s.codes.length > 0 && (
                                <>
                                  ,{' '}
                                  {s.codes.slice(0, 3).map((c: string, i: number) => (
                                    <span key={c}>
                                      {i > 0 && ', '}
                                      <Link to={`${base}/analyse?constat=${c}`} className="text-accent hover:underline">
                                        {c}
                                      </Link>
                                    </span>
                                  ))}
                                </>
                              )}
                            </span>
                          </td>
                          <td>
                            {s.holders.length ? (
                              <ul className="space-y-0.5">
                                {s.holders.slice(0, 4).map((h: any) => (
                                  <li key={h.id}>
                                    {h.name}
                                    {h.via && <span className="text-xs text-gris"> par {h.via}</span>}
                                    {h.kind === 'consultant' && (
                                      <span className="text-xs text-gris">
                                        , vivier,{' '}
                                        {
                                          {
                                            interne: 'interne',
                                            confirmee: 'disponibilité confirmée',
                                            declaree: 'disponibilité déclarée',
                                            inconnue: 'disponibilité inconnue',
                                          }[h.availability as 'inconnue']
                                        }
                                      </span>
                                    )}
                                  </li>
                                ))}
                                {s.holders.length > 4 && (
                                  <li className="text-xs text-gris">{plural(s.holders.length - 4, 'autre personne', 'autres personnes')}</li>
                                )}
                              </ul>
                            ) : (
                              <span className="text-critique">Personne</span>
                            )}
                          </td>
                          <td>
                            <Tag tone={SKILL_TONE[s.state]}>{SKILL_STATES[s.state as 'couverte']}</Tag>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-sm text-gris">Le dossier ne nomme aucune compétence.</p>
                )}
              </Card>
              <Card
                title="Engagements demandés et capacités"
                count={d.commitments.length}
                intro="Valeur demandée par le client, meilleure valeur publiée dans une offre."
              >
                {d.commitments.length ? (
                  <Scroll>
                    <table className="grille">
                      <thead>
                        <tr>
                          <th>Engagement</th>
                          <th>Demandé</th>
                          <th>Au mieux chez nous</th>
                          <th>Verdict</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.commitments.map((x: any) => (
                          <tr key={`${x.findingId}|${x.metric}|${x.scope}`}>
                            <td>
                              {x.title}
                              <Link to={`${base}/analyse?constat=${x.code}`} className="block text-xs text-accent hover:underline">
                                {x.code}
                              </Link>
                            </td>
                            <td>
                              <span className="font-medium whitespace-nowrap">{x.asked}</span>
                              <span className="block text-xs text-gris">{measured(x)}</span>
                            </td>
                            <td>
                              {x.best ? (
                                <>
                                  <span className="font-medium whitespace-nowrap">{x.best.text}</span>
                                  <Link to={`/offres/${x.best.offerId}`} title={x.best.excerpt} className="block text-xs text-gris hover:text-accent">
                                    {x.best.offer}
                                    {x.best.page ? `, p. ${x.best.page}` : ''}
                                  </Link>
                                </>
                              ) : (
                                <span className="text-gris">Aucun</span>
                              )}
                            </td>
                            <td>
                              <Tag tone={VERDICT_TONE[x.verdict] ?? 'neutre'} title={VERDICTS[x.verdict as Verdict].help}>
                                {VERDICTS[x.verdict as Verdict].label}
                              </Tag>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Scroll>
                ) : (
                  <p className="text-sm text-gris">Le dossier ne chiffre aucun engagement de service.</p>
                )}
              </Card>
            </div>
            {context && <Context signals={d.signals} onClose={() => setContext(false)} />}
            {row && <Proofs r={row} onClose={() => setRow(null)} />}
          </>
        )}
      </Loader>
    </Wrap>
  );
}
/** Contribution de chaque critère, en points de probabilité : à droite ce qui aide, à gauche ce qui dessert. */
function Factors({
  rows,
  start,
  total,
}: {
  rows: { key: string; label: string; points: number; learned: boolean; basis?: number }[];
  start: number;
  total: number;
}) {
  const list = rows.filter((r) => r.points !== 0),
    top = Math.max(1, ...list.map((r) => Math.abs(r.points))),
    flat = rows.filter((r) => r.points === 0);
  if (!list.length) return <p className="text-sm text-gris">Aucun critère ne se détache.</p>;
  return (
    <>
      <p className="mb-2 flex justify-between gap-3 text-sm text-gris">
        <span>Point de départ, sans critère qui penche</span>
        <span className="chiffres">{pct(start)}</span>
      </p>
      <ul className="space-y-1.5">
        {list.map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_2rem] items-center gap-3 text-sm">
            <span className="min-w-0 leading-5">
              {r.label}
              {r.basis !== undefined && r.basis < 3 && (
                <span className="block text-xs text-attention-texte">sur {plural(r.basis, 'affaire seulement', 'affaires seulement')}</span>
              )}
            </span>
            <span aria-hidden className="relative block h-3">
              <span className="absolute inset-y-0 left-1/2 w-px bg-brume" />
              <span
                className={cx('absolute inset-y-0.5 rounded-xs', r.points > 0 ? 'left-1/2 bg-succes-vif' : 'right-1/2 bg-marque')}
                style={{ width: `${(Math.abs(r.points) / top) * 48}%` }}
              />
            </span>
            <span className={cx('chiffres text-right font-medium', r.points > 0 ? 'text-succes' : 'text-marque-fonce')}>
              {r.points > 0 ? '+' : '−'}
              {Math.abs(r.points)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex justify-between gap-3 border-t border-filet pt-2 text-sm font-medium">
        <span>Estimation</span>
        <span className="chiffres">{pct(total)}</span>
      </p>
      <p className="mt-2 text-xs text-gris">
        En points de probabilité. Les parts s’additionnent du point de départ à l’estimation.
        {flat.length > 0 ? ` Sans effet ici : ${flat.map((r) => r.label.toLowerCase()).join(', ')}.` : ''}
      </p>
    </>
  );
}
function Coverage({ d, open }: { d: any; open(r: any): void }) {
  const { base } = useAffair(),
    [f, set] = useState({ capability: '', response: '', obligation: 'obligatoire', q: '' }),
    [all, setAll] = useState(false),
    count = (k: 'capability' | 'response', v: string) => d.rows.filter((r: any) => r[k] === v).length;
  const rows = useMemo(
    () =>
      d.rows.filter(
        (r: any) =>
          (!f.capability || r.capability === f.capability) &&
          (!f.response || r.response === f.response) &&
          (!f.obligation || r.obligation === f.obligation) &&
          `${r.code} ${r.title}`.toLowerCase().includes(f.q.trim().toLowerCase()),
      ),
    [d.rows, f],
  );
  if (!d.total)
    return (
      <Card title="Couverture des exigences">
        <Empty title="Aucune exigence à couvrir" action={<Button to={`${base}/analyse`}>Ouvrir l’analyse</Button>}>
          L’analyse du dossier relève les exigences ; elles sont ensuite comparées au catalogue d’offres et au plan.
        </Empty>
      </Card>
    );
  const bar = (k: 'capability' | 'response', labels: Record<string, string>, tones: Record<string, string>) => (
    <>
      <span className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {Object.keys(labels).map((v) => count(k, v) > 0 && <span key={v} style={{ flexGrow: count(k, v), background: tones[v] }} />)}
      </span>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
        {Object.entries(labels).map(([v, l]) => (
          <li key={v}>
            <button
              type="button"
              aria-pressed={f[k] === v}
              onClick={() => set({ ...f, [k]: f[k] === v ? '' : v })}
              className={cx('inline-flex items-center gap-1.5 text-xs hover:text-accent', f[k] === v ? 'font-medium text-accent' : 'text-gris')}
            >
              <span className="size-2 rounded-full" style={{ background: tones[v] }} />
              {l} <span className="chiffres">{count(k, v)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <Card title="Couverture des exigences" count={d.total}>
      <div className="grid gap-x-12 gap-y-6 pb-5 lg:grid-cols-2">
        <div>
          <p className="text-xs font-medium text-bleu-fonce">Capacité démontrée</p>
          <p className="chiffres text-2xl font-bold">{d.capability} %</p>
          <p className="text-xs text-gris">Ce que nos offres publiées et nos compétences prouvent</p>
          {bar('capability', CAPABILITIES, {
            couverte: 'var(--color-succes-vif)',
            partielle: 'var(--color-serie-3)',
            aucune: 'var(--color-serie-fond)',
          })}
        </div>
        <div>
          <p className="text-xs font-medium text-bleu-fonce">Réponse</p>
          <p className="chiffres text-2xl font-bold">{d.response} %</p>
          <p className="text-xs text-gris">Ce que les livrables de l’affaire traitent ou traiteront</p>
          {bar('response', RESPONSES, {
            validee: 'var(--color-succes-vif)',
            redigee: 'var(--color-bleu)',
            prevue: 'var(--color-serie-fond)',
            absente: 'var(--color-marque)',
          })}
        </div>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <SearchBox value={f.q} onChange={(q) => set({ ...f, q })} placeholder="Chercher une exigence" className="w-56" />
        <Filter
          aria-label="Obligation"
          empty="Obligatoire ou non"
          value={f.obligation}
          onChange={(e) => set({ ...f, obligation: e.target.value })}
          options={OBLIGATIONS}
        />
        <Filter
          aria-label="Capacité"
          empty="Toutes les capacités"
          value={f.capability}
          onChange={(e) => set({ ...f, capability: e.target.value })}
          options={CAPABILITIES}
        />
        <Filter
          aria-label="Réponse"
          empty="Toutes les réponses"
          value={f.response}
          onChange={(e) => set({ ...f, response: e.target.value })}
          options={RESPONSES}
        />
        <span className="chiffres text-xs text-gris">{plural(rows.length, 'exigence')}</span>
      </div>
      <Scroll>
        <table className="grille min-w-[46rem]">
          <thead>
            <tr>
              <th className="w-14">Code</th>
              <th>Exigence</th>
              <th className="w-[30%]">Meilleure preuve</th>
              <th>Capacité</th>
              <th>Réponse</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, all ? undefined : 12).map((r: any) => (
              <tr key={r.id} className="ouvrable">
                <td>
                  <Link to={`${base}/analyse?constat=${r.code}`} className="text-accent hover:underline">
                    {r.code}
                  </Link>
                </td>
                <td>
                  <button type="button" onClick={() => open(r)} className="text-left font-medium hover:text-accent">
                    {r.title}
                  </button>
                  <span className="block text-xs text-gris">
                    {CATEGORIES[r.category as Category].label}
                    {r.obligation !== 'obligatoire' ? `, ${OBLIGATIONS[r.obligation as 'souhaite'].toLowerCase()}` : ''}
                  </span>
                </td>
                <td>
                  {r.proofs[0] ? (
                    <button type="button" onClick={() => open(r)} className="line-clamp-2 text-left text-gris hover:text-accent">
                      {r.proofs[0].offer}, {placeOf(r.proofs[0])}
                      {r.proofs[0].note && <span className="block text-xs text-attention-texte">{r.proofs[0].note}</span>}
                    </button>
                  ) : r.against.length ? (
                    <button type="button" onClick={() => open(r)} className="text-left text-critique hover:text-accent">
                      {r.against[0].note}
                    </button>
                  ) : r.people.length ? (
                    <span className="text-gris">
                      {r.people
                        .slice(0, 2)
                        .map((p: any) => p.name ?? p)
                        .join(', ')}
                    </span>
                  ) : (
                    <span className="text-gris-clair">Aucune</span>
                  )}
                </td>
                <td>
                  <Tag tone={CAP_TONE[r.capability]}>{CAPABILITIES[r.capability as 'aucune']}</Tag>
                </td>
                <td>
                  <Tag tone={RESP_TONE[r.response]}>{RESPONSES[r.response as 'absente']}</Tag>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      {rows.length > 12 && (
        <Button small kind="discret" className="mt-2" onClick={() => setAll(!all)}>
          {all ? 'Réduire la liste' : `Voir les ${num(rows.length)} exigences`}
        </Button>
      )}
      {!rows.length && <p className="py-2 text-sm text-gris">Aucune exigence ne correspond.</p>}
    </Card>
  );
}
function Proofs({ r, onClose }: { r: any; onClose(): void }) {
  const { base } = useAffair(),
    [pdf, setPdf] = useState<PdfTarget | null>(null);
  return (
    <>
      <Modal
        wide
        open
        onClose={onClose}
        title={`${r.code}, ${r.title}`}
        footer={
          <>
            <Button to={`${base}/analyse?constat=${r.code}`}>Voir l’exigence</Button>
            <Button kind="primaire" onClick={onClose}>
              Fermer
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <section>
            <h3 className="mb-2 flex items-center gap-2">
              Ce qui le prouve <Tag tone={CAP_TONE[r.capability]}>{CAPABILITIES[r.capability as 'aucune']}</Tag>
            </h3>
            {r.proofs.length ? (
              <ul className="space-y-3">
                {r.proofs.map((p: any, i: number) => (
                  <li key={i} className="rounded-md bg-fond px-4 py-3">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <Link to={`/offres/${p.offerId}`} className="font-medium text-accent hover:underline">
                        {p.offer}
                      </Link>
                      {p.retained && <Tag tone="succes">Offre retenue</Tag>}
                      {p.page ? (
                        <button
                          type="button"
                          className="lien text-xs"
                          onClick={() =>
                            setPdf({ path: `/offres/${p.offerId}/versions/${p.versionId}/pdf`, title: p.offer, page: p.page, excerpt: p.excerpt })
                          }
                        >
                          {placeOf(p)}
                        </button>
                      ) : (
                        <span className="text-xs text-gris">{placeOf(p)}</span>
                      )}
                    </p>
                    <p className="mt-1.5 text-sm leading-6">« {p.excerpt} »</p>
                    {p.note && <p className="mt-1 text-xs text-attention-texte">{p.note}.</p>}
                  </li>
                ))}
              </ul>
            ) : r.against.length ? (
              <ul className="space-y-2 text-sm">
                {r.against.map((x: any) => (
                  <li key={x.offerId}>
                    <Link to={`/offres/${x.offerId}`} className="font-medium text-accent hover:underline">
                      {x.offer}
                    </Link>{' '}
                    traite ce point en dessous de la demande : {x.note}.
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gris">
                Aucune offre publiée ne traite ce point.{' '}
                {r.obligation === 'obligatoire' ? 'Il faut une preuve ailleurs, ou une réserve dans la réponse.' : ''}
              </p>
            )}
          </section>
          {r.people.length > 0 && (
            <section>
              <h3 className="mb-1.5">Personnes qui portent la compétence</h3>
              <p className="text-sm">{r.people.map((p: any) => p.name ?? p).join(', ')}</p>
            </section>
          )}
          <section>
            <h3 className="mb-1.5 flex items-center gap-2">
              Où nous y répondons <Tag tone={RESP_TONE[r.response]}>{RESPONSES[r.response as 'absente']}</Tag>
            </h3>
            {r.deliverables.length ? (
              <ul className="space-y-1 text-sm">
                {r.deliverables.map((x: any) => (
                  <li key={x.id}>
                    <Link to={`${base}/taches?tache=${x.taskId}`} className="hover:text-accent">
                      <span className="chiffres text-gris">{x.task}</span> {x.title}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gris">Aucun livrable ne traite cette exigence.</p>
            )}
          </section>
        </div>
      </Modal>
      {pdf && <PdfDrawer target={pdf} onClose={() => setPdf(null)} />}
    </>
  );
}
function Context({ signals, onClose }: { signals: any; onClose(): void }) {
  const { base } = useAffair(),
    [v, set] = useState({
      incumbent: signals.incumbent ?? '',
      rivals: signals.rivals ?? (null as number | null),
      relation: signals.relation === undefined || signals.relation === null ? '' : String(signals.relation),
      note: signals.note ?? '',
    }),
    act = useAct(
      () =>
        api.put(`${base}/contexte`, {
          incumbent: v.incumbent || null,
          rivals: v.rivals,
          relation: v.relation === '' ? null : +v.relation,
          note: v.note || null,
        }),
      { done: 'Contexte enregistré, prévision recalculée', onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title="Contexte concurrentiel"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer et recalculer
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">
        Ce que le dossier ne dit pas. Laissez vide ce que vous ignorez : l’estimation s’en passe et élargit sa marge.
      </p>
      <div className="space-y-4">
        <Field label="Prestataire en place">
          {(id) => (
            <Select
              id={id}
              empty="Inconnu"
              value={v.incumbent}
              onChange={(e) => set({ ...v, incumbent: e.target.value })}
              options={{ nous: 'Nous', concurrent: 'Un concurrent', aucun: 'Aucun, nouveau besoin' }}
            />
          )}
        </Field>
        <Field label="Concurrents attendus" optional>
          {(id) => (
            <NumberInput
              id={id}
              value={v.rivals}
              onValue={(n) => set({ ...v, rivals: n === null ? null : Math.max(0, Math.min(50, Math.round(n))) })}
            />
          )}
        </Field>
        <Field label="Relation avec le client">
          {(id) => (
            <Select
              id={id}
              empty="Inconnue"
              value={v.relation}
              onChange={(e) => set({ ...v, relation: e.target.value })}
              options={{ 0: 'Aucun contact', 1: 'Quelques échanges', 2: 'Relation suivie', 3: 'Client de confiance' }}
            />
          )}
        </Field>
        <Field label="Note" optional>
          {(id) => <Textarea id={id} value={v.note} onChange={(e) => set({ ...v, note: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
