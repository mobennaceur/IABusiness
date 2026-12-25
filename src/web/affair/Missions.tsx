import {
  CalendarCheck2,
  Check,
  FilePlus2,
  Pencil,
  RefreshCw,
  Scale,
  Send,
  Star,
  StarOff,
  Trash2,
  TriangleAlert,
  UserRoundX,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import {
  AVAILABILITIES,
  CANDIDACY_STATUSES,
  MATCH_CRITERIA,
  SENIORITIES,
  type Availability,
  type CandidacyStatus,
  type MatchCriterion,
  type Seniority,
} from '@shared/domain.ts';
import { euros, fullName, listFr, ofName, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useToast } from '../lib/hooks.tsx';
import {
  Button,
  cx,
  Empty,
  Fact,
  Field,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  NumberInput,
  Scroll,
  Section,
  Select,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { OriginTag } from './Brief.tsx';
import { EngineModal } from './Engine.tsx';

const AVAIL: Record<Availability, 'succes' | 'attention' | 'critique'> = { confirmee: 'succes', declaree: 'attention', inconnue: 'critique' },
  CAND: Record<CandidacyStatus, 'neutre' | 'info' | 'attention' | 'succes'> = {
    evalue: 'neutre',
    shortlist: 'info',
    en_validation: 'attention',
    valide: 'succes',
    refuse: 'neutre',
  };
/** La disponibilité dit toujours d'où elle vient : supposée n'est pas confirmée. */
export const AvailabilityTag = ({ k }: { k: any }) => (
  <Tag tone={AVAIL[k.availability as Availability]} title={k.availabilityNote ?? AVAILABILITIES[k.availability as Availability].help}>
    {AVAILABILITIES[k.availability as Availability].label}
    {k.availableFrom ? `, ${formatDay(k.availableFrom, 'court')}` : ''}
  </Tag>
);
export function Missions() {
  const { base, can, open } = useAffair(),
    q = useApi<any[]>(`${base}/missions`),
    [p, setP] = useSearchParams(),
    [extract, setExtract] = useState(false),
    [text, setText] = useState(''),
    [edit, setEdit] = useState<any>(null),
    manage = can('staffing.gerer') && open;
  const run = useAct((engine: string) => api.post<any>(`${base}/missions/extraction`, { engine, ...(text.trim() ? { text } : {}) }), {
      done: (r) => `${plural(r.created, 'mission extraite', 'missions extraites')}`,
      onDone: () => {
        setExtract(false);
        setText('');
      },
    }),
    ask = useAsk(),
    toast = useToast(),
    submit = useAct((note: string) => api.post(`${base}/staffing/soumission`, note ? { note } : {}), {
      done: 'Shortlist soumise à validation',
      silent: true,
    });
  /** Une disponibilité postérieure au démarrage n'est pas bloquante, mais elle s'explique aux valideurs. */
  const send = async (note = ''): Promise<void> => {
    try {
      await submit.mutateAsync(note);
    } catch (e: any) {
      const why =
        e.details?.motif && !note
          ? await ask({
              title: 'Un profil arrive après le démarrage',
              action: 'Soumettre avec cette explication',
              body: e.message.replace(/ Expliquez l’écart.*/, ''),
              reason: {
                label: 'Explication pour les valideurs',
                min: 8,
                hint: 'Accord du client, recouvrement avec un autre intervenant, démarrage décalé.',
              },
            })
          : null;
      if (why) return send(why);
      if (!e.details?.motif || note) toast({ tone: 'erreur', text: e.message });
    }
  };
  return (
    <Wrap className="space-y-6">
      <Loader query={q}>
        {(list: any[]) => {
          const m = list.find((x) => x.id === p.get('mission')) ?? list[0];
          return (
            <>
              <Section
                title="Missions demandées"
                count={list.length}
                actions={
                  manage && (
                    <>
                      <Button icon={Wand2} onClick={() => setExtract(true)}>
                        Extraire du dossier
                      </Button>
                      <Button icon={FilePlus2} onClick={() => setEdit({})}>
                        Saisir
                      </Button>
                      {list.length > 0 && (
                        <Button
                          kind={list.every((x) => x.kept >= x.headcount) ? 'primaire' : 'secondaire'}
                          icon={Send}
                          busy={submit.isPending}
                          disabled={!list.some((x) => x.kept)}
                          onClick={() => void send()}
                        >
                          Soumettre la shortlist
                        </Button>
                      )}
                    </>
                  )
                }
              >
                {list.length ? (
                  <div role="tablist" aria-label="Missions" className="flex flex-wrap gap-2">
                    {list.map((x) => (
                      <button
                        key={x.id}
                        type="button"
                        role="tab"
                        aria-selected={m?.id === x.id}
                        onClick={() => setP({ mission: x.id }, { replace: true })}
                        className={cx(
                          'min-w-52 rounded-md border px-3 py-2 text-left',
                          m?.id === x.id ? 'border-accent bg-voile' : 'border-filet hover:border-brume',
                        )}
                      >
                        <span className="block font-medium">{x.title}</span>
                        <span className="chiffres text-xs text-gris">
                          {plural(x.headcount, 'poste')}
                          {x.startOn ? `, au ${formatDay(x.startOn, 'court')}` : ''},{' '}
                          {x.kept >= x.headcount ? (
                            <span className="font-medium text-succes">couvert{x.headcount > 1 && 's'}</span>
                          ) : x.kept ? (
                            `${plural(x.kept, 'retenu')}`
                          ) : (
                            'aucun retenu'
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <Empty
                    title="Aucune mission décrite"
                    action={
                      manage && (
                        <Button kind="primaire" icon={Wand2} onClick={() => setExtract(true)}>
                          Extraire du dossier
                        </Button>
                      )
                    }
                  >
                    L’extraction relève les compétences, l’ancienneté, les certifications, le lieu, la date de démarrage et le plafond de TJM de
                    chaque profil demandé.
                  </Empty>
                )}
              </Section>
              {m && <Mission key={m.id} m={m} manage={manage} onEdit={() => setEdit(m)} />}
            </>
          );
        }}
      </Loader>
      {extract && (
        <EngineModal
          title="Extraire les missions"
          action="Extraire"
          busy={run.isPending}
          onClose={() => setExtract(false)}
          onRun={(e) => run.mutate(e)}
          what={{
            claude:
              'Claude lit la demande et décrit chaque mission : responsabilités, compétences obligatoires ou souhaitées, contraintes. Ce qui n’est pas écrit reste vide.',
            regles:
              'Le moteur de règles relève les profils par leurs titres, puis les compétences, années, certifications, dates et plafonds écrits dans le texte.',
          }}
        >
          <Field
            label="Texte de la demande"
            optional
            hint="À coller si la demande est arrivée par courriel. Sinon, les documents importés sont utilisés."
          >
            {(id) => <Textarea id={id} rows={5} value={text} onChange={(e) => setText(e.target.value)} />}
          </Field>
        </EngineModal>
      )}
      {edit && <MissionModal m={edit} onClose={() => setEdit(null)} />}
    </Wrap>
  );
}
function Mission({ m, manage, onEdit }: { m: any; manage: boolean; onEdit(): void }) {
  const { base } = useAffair(),
    ask = useAsk(),
    url = `${base}/missions/${m.id}`,
    q = useApi<any[]>(`${url}/candidatures`),
    [pick, setPick] = useState<string[]>([]),
    [compare, setCompare] = useState(false),
    [all, setAll] = useState(false),
    [open, setOpen] = useState<string | null>(null),
    rate = useAct(() => api.post<any>(`${url}/matching`), { done: (r) => `${plural(r.evaluated, 'profil évalué', 'profils évalués')}` }),
    drop = useAct(() => api.del(url), { done: 'Mission supprimée' });
  return (
    <>
      <Section
        title={m.title}
        actions={
          manage && (
            <>
              <Button small icon={Pencil} onClick={onEdit}>
                Corriger
              </Button>
              <Menu
                small
                label="Plus"
                items={[
                  {
                    label: 'Supprimer la mission',
                    icon: Trash2,
                    danger: true,
                    run: async () => {
                      if (
                        (await ask({
                          title: `Supprimer « ${m.title} »`,
                          action: 'Supprimer',
                          danger: true,
                          body: 'Les évaluations de profils de cette mission seront aussi supprimées.',
                        })) !== null
                      )
                        drop.mutate();
                    },
                  },
                ]}
              />
            </>
          )
        }
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-filet pt-3 sm:grid-cols-3 lg:grid-cols-6">
          <Fact label="Postes">{m.headcount}</Fact>
          <Fact label="Ancienneté">
            {[m.minYears ? plural(m.minYears, 'an') : null, m.seniority ? SENIORITIES[m.seniority as Seniority].toLowerCase() : null]
              .filter(Boolean)
              .join(', ') || null}
          </Fact>
          <Fact label="Démarrage">{m.startOn ? formatDay(m.startOn) : null}</Fact>
          <Fact label="Durée">{m.durationMonths ? plural(m.durationMonths, 'mois', 'mois') : null}</Fact>
          <Fact label="Lieu">{[m.city, m.remotePolicy].filter(Boolean).join(', ') || null}</Fact>
          <Fact label="Plafond de TJM">{m.rateCeiling ? euros(m.rateCeiling) : 'Non communiqué'}</Fact>
          <Fact label="Compétences" className="col-span-2 sm:col-span-3 lg:col-span-4">
            <span className="flex flex-wrap gap-1">
              {m.skills.map((s: any) => (
                <Tag key={s.name} tone={s.required ? 'sombre' : 'neutre'} title={s.required ? 'Obligatoire' : 'Souhaitée'}>
                  {s.name}
                </Tag>
              ))}
              {m.functionalSkills.map((s: string) => (
                <Tag key={s}>{s}</Tag>
              ))}
            </span>
          </Fact>
          <Fact label="Certifications et langues" className="col-span-2">
            {[...m.certifications, ...m.languages.map((l: any) => `${l.name}${l.level ? ` ${l.level}` : ''}`)].join(', ') || null}
          </Fact>
        </dl>
        {m.responsibilities.length > 0 && (
          <div className="mt-3">
            <p className="text-xs text-gris">Responsabilités</p>
            <ul className="mt-0.5 max-w-[90ch] list-disc space-y-0.5 pl-5 text-sm marker:text-brume">
              {m.responsibilities.map((x: string) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {m.constraints.length > 0 && (
          <div className="mt-3">
            <p className="text-xs text-gris">Contraintes</p>
            <ul className="mt-0.5 max-w-[90ch] list-disc space-y-0.5 pl-5 text-sm marker:text-brume">
              {m.constraints.map((c: string) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-2">
          <OriginTag origin={m.origin} />
        </div>
      </Section>
      <Section
        title="Profils évalués"
        count={q.data?.length}
        intro={
          m.matchedAt
            ? `Évalués le ${formatDay(m.matchedAt)} sur tout le vivier actif. Le score se lit critère par critère : ouvrez un profil pour voir ce qui le compose.`
            : undefined
        }
        actions={
          <>
            {pick.length > 1 && (
              <Button icon={Scale} kind="primaire" onClick={() => setCompare(true)}>
                Comparer {pick.length} profils
              </Button>
            )}
            {manage && (
              <Button icon={RefreshCw} busy={rate.isPending} onClick={() => rate.mutate()}>
                {m.matchedAt ? 'Réévaluer' : 'Évaluer le vivier'}
              </Button>
            )}
          </>
        }
      >
        <Loader query={q}>
          {(rows: any[]) => {
            const far = rows.filter((c) => c.status === 'evalue' && lacking(c, m).length > 0),
              list = all || far.length < 3 || far.length === rows.length ? rows : rows.filter((c) => !far.includes(c));
            return rows.length ? (
              <>
                <Scroll>
                  <table className="grille min-w-[62rem]">
                    <thead>
                      <tr>
                        <th className="w-8">
                          <span className="sr-only">Comparer</span>
                        </th>
                        <th className="num w-16">Score</th>
                        <th>Profil</th>
                        <th>Compétences</th>
                        <th>Disponibilité</th>
                        <th className="num">TJM</th>
                        <th>Points à lever</th>
                        <th>Suite</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((c) => (
                        <Row
                          key={c.id}
                          c={c}
                          m={m}
                          manage={manage}
                          picked={pick.includes(c.id)}
                          onPick={(on) => setPick((x) => (on ? [...x, c.id].slice(-4) : x.filter((y) => y !== c.id)))}
                          open={open === c.id}
                          onOpen={() => setOpen(open === c.id ? null : c.id)}
                        />
                      ))}
                    </tbody>
                  </table>
                </Scroll>
                {list.length < rows.length ? (
                  <Button className="mt-3" kind="discret" onClick={() => setAll(true)}>
                    Afficher les {far.length} profils auxquels manque une compétence obligatoire
                  </Button>
                ) : (
                  all &&
                  far.length > 2 && (
                    <Button className="mt-3" kind="discret" onClick={() => setAll(false)}>
                      Masquer les profils auxquels manque une compétence obligatoire
                    </Button>
                  )
                )}
              </>
            ) : (
              <Empty
                title="Le vivier n’a pas encore été évalué"
                action={
                  manage && (
                    <Button kind="primaire" busy={rate.isPending} onClick={() => rate.mutate()}>
                      Évaluer le vivier
                    </Button>
                  )
                }
              >
                Neuf critères pondérés, dont le TJM. Une disponibilité supposée pèse moins qu’une disponibilité confirmée et reste signalée.
              </Empty>
            );
          }}
        </Loader>
      </Section>
      {compare && q.data && <Compare rows={q.data.filter((c) => pick.includes(c.id))} m={m} onClose={() => setCompare(false)} />}
    </>
  );
}
/** Compétences obligatoires que le profil n'a pas. */
const lacking = (c: any, m: any): string[] => c.breakdown.missing.filter((x: string) => m.skills.some((s: any) => s.required && s.name === x));
const scoreInk = (n: number) => (n >= 75 ? 'text-succes' : n >= 55 ? 'text-encre' : 'text-gris');
function Row({
  c,
  m,
  manage,
  picked,
  onPick,
  open,
  onOpen,
}: {
  c: any;
  m: any;
  manage: boolean;
  picked: boolean;
  onPick(on: boolean): void;
  open: boolean;
  onOpen(): void;
}) {
  const { base, can } = useAffair(),
    ask = useAsk(),
    [confirm, setConfirm] = useState(false),
    act = useAct((b: any) => api.patch(`${base}/candidatures/${c.id}`, b), {
      done: (_r, b) =>
        b.status === 'shortlist'
          ? 'Profil ajouté à la shortlist'
          : b.status === 'refuse'
            ? c.status === 'valide'
              ? 'Profil retiré du dispositif'
              : 'Profil écarté'
            : b.status === 'evalue'
              ? 'Profil retiré de la shortlist'
              : 'Conditions enregistrées',
    }),
    b = c.breakdown,
    lack = lacking(c, m),
    soft = b.missing.filter((x: string) => !lack.includes(x)),
    other = c.gaps.filter((g: string) => !/^Compétences? obligatoires? absente/.test(g)),
    locked = ['en_validation', 'valide'].includes(c.status),
    rate = c.proposedRate ?? c.dailyRate;
  return (
    <>
      <tr className={cx(c.status === 'refuse' && 'text-gris')}>
        <td>
          <input
            type="checkbox"
            aria-label={`Comparer ${c.firstName} ${c.lastName}`}
            className="size-4 accent-accent"
            checked={picked}
            onChange={(e) => onPick(e.target.checked)}
          />
        </td>
        <td className={cx('num text-lg! font-bold', scoreInk(c.score))}>{c.score}</td>
        <td>
          <button type="button" aria-expanded={open} onClick={onOpen} className="text-left font-medium hover:text-accent hover:underline">
            {c.firstName} {c.lastName}
          </button>
          <span className="block text-xs text-gris">
            {c.title}, {plural(c.years, 'an')}
            {c.city ? `, ${c.city}` : ''}
          </span>
        </td>
        <td>
          <span className="chiffres font-medium">
            {b.matched.length} sur {m.skills.length}
          </span>
          {lack.length > 0 && <span className="block text-xs font-medium text-critique">Manque {listFr(lack)}</span>}
          {soft.length > 0 && <span className="block text-xs text-gris">Sans {soft.join(', ')}</span>}
        </td>
        <td>
          <AvailabilityTag k={c} />
          {can('staffing.disponibilite') && c.availability !== 'confirmee' && !locked && (
            <button type="button" className="lien mt-1 block text-xs font-medium" onClick={() => setConfirm(true)}>
              Confirmer
            </button>
          )}
        </td>
        <td className="num">
          {c.rateHidden ? (
            <span className="text-gris-clair">Masqué</span>
          ) : rate ? (
            <>
              <span className="font-medium">{euros(rate)}</span>
              {m.rateCeiling && (
                <span className={cx('block text-xs', rate > m.rateCeiling ? 'font-medium text-critique' : 'text-gris')}>
                  {rate > m.rateCeiling
                    ? `+${euros(rate - m.rateCeiling)}`
                    : rate === m.rateCeiling
                      ? 'au plafond'
                      : `${euros(rate - m.rateCeiling)}`}
                </span>
              )}
            </>
          ) : (
            <span className="text-critique">Absent</span>
          )}
        </td>
        <td className="max-w-64 text-xs">
          {other.length ? other.slice(0, 2).join('. ') : lack.length ? '' : 'Aucun'}
          {other.length > 2 && `, et ${other.length - 2} de plus`}
        </td>
        <td>
          <Tag tone={CAND[c.status as 'evalue']}>{CANDIDACY_STATUSES[c.status as 'evalue']}</Tag>
          {manage && !locked && (
            <div className="mt-1.5 flex gap-1">
              {c.status !== 'shortlist' ? (
                <Button small icon={Star} onClick={() => act.mutate({ status: 'shortlist' })}>
                  Retenir
                </Button>
              ) : (
                <Button small icon={StarOff} onClick={() => act.mutate({ status: 'evalue' })}>
                  Retirer
                </Button>
              )}
              {c.status !== 'refuse' && (
                <Button
                  small
                  kind="discret"
                  icon={UserRoundX}
                  aria-label={`Écarter ${c.firstName} ${c.lastName}`}
                  onClick={async () => {
                    const note = await ask({
                      title: `Écarter ${c.firstName} ${c.lastName}`,
                      action: 'Écarter',
                      reason: { label: 'Motif', hint: 'Visible de l’équipe de l’affaire.' },
                    });
                    if (note) act.mutate({ status: 'refuse', note });
                  }}
                />
              )}
            </div>
          )}
          {manage && c.status === 'valide' && (
            <Button
              small
              kind="discret"
              icon={UserRoundX}
              className="mt-1.5"
              onClick={async () => {
                const note = await ask({
                  title: `Retirer ${c.firstName} ${c.lastName}`,
                  action: 'Retirer du dispositif',
                  danger: true,
                  body: 'Son accord est annulé. Le poste redevient à pourvoir, et le chiffrage comme la proposition devront être repris.',
                  reason: { label: 'Motif', min: 5, hint: 'Visible de l’équipe de l’affaire.' },
                });
                if (note) act.mutate({ status: 'refuse', note });
              }}
            >
              Retirer
            </Button>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={8} className="bg-fond">
            <div className="grid gap-6 py-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Breakdown parts={b.criteria} />
              <div className="space-y-3 text-sm">
                {b.warnings.map((w: string) => (
                  <p key={w} className="flex items-start gap-1.5 font-medium text-attention-texte">
                    <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
                    {w}
                  </p>
                ))}
                {c.strengths.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-gris">Forces</p>
                    <ul className="mt-0.5 space-y-0.5">
                      {c.strengths.map((x: string) => (
                        <li key={x} className="flex gap-1.5">
                          <Check size={14} className="mt-0.5 shrink-0 text-succes" aria-hidden />
                          {x}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {c.gaps.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-gris">Écarts</p>
                    <ul className="mt-0.5 list-disc space-y-0.5 pl-4 marker:text-brume">
                      {c.gaps.map((x: string) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {c.note && (
                  <p>
                    <span className="font-medium">Note.</span> {c.note}
                  </p>
                )}
                <p className="text-xs text-gris">
                  Disponibilité : {c.availabilityNote ?? AVAILABILITIES[c.availability as Availability].help}
                  {c.availabilityAt ? `, le ${formatDay(c.availabilityAt)}` : ''}. Dossier{' '}
                  {(
                    { local: 'du vivier interne', saisie: 'saisi à la main', import: 'importé', plateforme: 'de la plateforme de compétences' } as any
                  )[c.source] ?? c.source}
                  .
                </p>
                {manage && !locked && !c.rateHidden && <RateField c={c} onSave={(proposedRate) => act.mutate({ proposedRate })} />}
              </div>
            </div>
          </td>
        </tr>
      )}
      {confirm && <ConfirmAvailability k={{ ...c, id: c.consultantId }} onClose={() => setConfirm(false)} />}
    </>
  );
}
const Breakdown = ({ parts }: { parts: any[] }) => (
  <table className="w-full text-xs">
    <caption className="sr-only">Détail du score</caption>
    <tbody>
      {parts.map((x) => (
        <tr key={x.criterion}>
          <th scope="row" className="w-32 border-0! py-1! text-left font-medium text-encre!">
            {MATCH_CRITERIA[x.criterion as MatchCriterion].label}
          </th>
          <td className="w-28 border-0! py-1!">
            <span className="flex items-center gap-1.5">
              <span className="block h-1.5 flex-1 rounded-full bg-white">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${x.score * 100}%` }} />
              </span>
              <span className="chiffres w-6 text-right">{Math.round(x.score * 100)}</span>
            </span>
          </td>
          <td className="chiffres w-14 border-0! py-1! text-gris">poids {x.weight}</td>
          <td className="border-0! py-1!">{x.detail}</td>
        </tr>
      ))}
    </tbody>
  </table>
);
function RateField({ c, onSave }: { c: any; onSave(v: number | null): void }) {
  const [v, set] = useState<number | null>(c.proposedRate ?? c.dailyRate);
  return (
    <div className="flex items-end gap-2">
      <Field label="TJM proposé au client" hint={c.dailyRate ? `TJM du dossier : ${euros(c.dailyRate)}` : undefined}>
        {(id) => <NumberInput id={id} className="w-32" value={v} onValue={set} />}
      </Field>
      <Button small className="mb-5" disabled={v === (c.proposedRate ?? c.dailyRate)} onClick={() => onSave(v)}>
        Enregistrer
      </Button>
    </div>
  );
}
export function ConfirmAvailability({ k, onClose }: { k: any; onClose(): void }) {
  const [v, set] = useState({ availability: 'confirmee', availableFrom: k.availableFrom ?? '', note: '' }),
    act = useAct(() => api.post(`/consultants/${k.id}/disponibilite`, { ...v, availableFrom: v.availableFrom || null }), {
      done: 'Disponibilité enregistrée',
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Disponibilité ${ofName(fullName(k))}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            icon={CalendarCheck2}
            busy={act.isPending}
            disabled={v.note.trim().length < 5 || (v.availability === 'confirmee' && !v.availableFrom)}
            onClick={() => act.mutate()}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Statut" hint={AVAILABILITIES[v.availability as Availability].help}>
          {(id) => (
            <Select
              id={id}
              value={v.availability}
              onChange={(e) => set({ ...v, availability: e.target.value })}
              options={Object.entries(AVAILABILITIES).map(([x, l]) => [x, l.label])}
            />
          )}
        </Field>
        <Field label="Disponible à partir du">
          {(id) => <Input id={id} type="date" value={v.availableFrom} onChange={(e) => set({ ...v, availableFrom: e.target.value })} />}
        </Field>
        <Field label="Vérifiée auprès de" hint="Nom et date de l’échange : cette note accompagne la disponibilité partout où elle s’affiche.">
          {(id) => <Input id={id} value={v.note} onChange={(e) => set({ ...v, note: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
function Compare({ rows, m, onClose }: { rows: any[]; m: any; onClose(): void }) {
  const crit = rows[0]?.breakdown.criteria.map((x: any) => x.criterion) ?? [],
    best = (k: string) => Math.max(...rows.map((r) => r.breakdown.criteria.find((x: any) => x.criterion === k)?.score ?? 0));
  return (
    <Modal wide open onClose={onClose} title={`Comparaison pour « ${m.title} »`}>
      <Scroll matrice>
        <table className="grille" style={{ minWidth: `${12 + rows.length * 14}rem` }}>
          <thead>
            <tr>
              <th className="w-36">Critère</th>
              {rows.map((r) => (
                <th key={r.id} className="text-sm! text-encre!">
                  <span className="block font-bold">
                    {r.firstName} {r.lastName}
                  </span>
                  <span className="font-normal text-gris">{r.title}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Score</th>
              {rows.map((r) => (
                <td key={r.id} className={cx('text-xl! font-bold', scoreInk(r.score))}>
                  {r.score}
                </td>
              ))}
            </tr>
            {crit.map((k: MatchCriterion) => (
              <tr key={k}>
                <th scope="row">{MATCH_CRITERIA[k].label}</th>
                {rows.map((r) => {
                  const x = r.breakdown.criteria.find((y: any) => y.criterion === k);
                  return (
                    <td key={r.id} className="text-xs">
                      <span className={cx('chiffres mr-1.5 font-bold', x.score === best(k) && x.score > 0.5 && 'text-succes')}>
                        {Math.round(x.score * 100)}
                      </span>
                      {x.detail}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <th scope="row">Points à lever</th>
              {rows.map((r) => (
                <td key={r.id} className="text-xs">
                  {r.gaps.length ? (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {r.gaps.map((g: string) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  ) : (
                    'Aucun'
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </Scroll>
    </Modal>
  );
}
const listOf = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
function MissionModal({ m, onClose }: { m: any; onClose(): void }) {
  const { base } = useAffair(),
    [v, set] = useState({
      title: m.title ?? '',
      headcount: (m.headcount ?? 1) as number | null,
      context: m.context ?? '',
      required: (m.skills ?? [])
        .filter((s: any) => s.required)
        .map((s: any) => s.name)
        .join(', '),
      wished: (m.skills ?? [])
        .filter((s: any) => !s.required)
        .map((s: any) => s.name)
        .join(', '),
      functional: (m.functionalSkills ?? []).join(', '),
      certifications: (m.certifications ?? []).join(', '),
      languages: (m.languages ?? []).map((l: any) => l.name + (l.level ? ` (${l.level})` : '')).join(', '),
      seniority: m.seniority ?? '',
      minYears: (m.minYears ?? null) as number | null,
      city: m.city ?? '',
      remotePolicy: m.remotePolicy ?? '',
      startOn: m.startOn ?? '',
      durationMonths: (m.durationMonths ?? null) as number | null,
      rateCeiling: (m.rateCeiling ?? null) as number | null,
      constraints: (m.constraints ?? []).join('\n'),
      responsibilities: (m.responsibilities ?? []).join('\n'),
    });
  const act = useAct(
    () => {
      const b = {
        responsibilities: v.responsibilities
          .split('\n')
          .map((x: string) => x.trim())
          .filter(Boolean),
        title: v.title,
        headcount: v.headcount ?? 1,
        context: v.context,
        skills: [...listOf(v.required).map((name) => ({ name, required: true })), ...listOf(v.wished).map((name) => ({ name, required: false }))],
        functionalSkills: listOf(v.functional),
        certifications: listOf(v.certifications),
        languages: listOf(v.languages).map((x) => {
          const r = x.match(/^(.+?)\s*\((.+)\)$/);
          return r ? { name: r[1]!, level: r[2]! } : { name: x };
        }),
        seniority: v.seniority || null,
        minYears: v.minYears,
        city: v.city || null,
        remotePolicy: v.remotePolicy || null,
        startOn: v.startOn || null,
        durationMonths: v.durationMonths,
        rateCeiling: v.rateCeiling,
        constraints: v.constraints
          .split('\n')
          .map((x: string) => x.trim())
          .filter(Boolean),
      };
      return m.id ? api.patch(`${base}/missions/${m.id}`, b) : api.post(`${base}/missions`, b);
    },
    { done: m.id ? 'Mission corrigée' : 'Mission ajoutée', onDone: onClose },
  );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={m.id ? 'Corriger la mission' : 'Saisir une mission'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.title.trim().length < 3} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      {m.matchedAt && (
        <div className="mb-3">
          <Notice>Le vivier sera réévalué avec ces critères. Les profils retenus ou écartés gardent leur statut.</Notice>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Intitulé" className="sm:col-span-2">
          {(id) => <Input id={id} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} />}
        </Field>
        <Field label="Postes">{(id) => <NumberInput id={id} value={v.headcount} onValue={(x) => set({ ...v, headcount: x })} />}</Field>
        <Field label="Contexte" optional className="sm:col-span-3">
          {(id) => <Textarea id={id} rows={2} value={v.context} onChange={(e) => set({ ...v, context: e.target.value })} />}
        </Field>
        <Field label="Responsabilités" optional className="sm:col-span-3" hint="Une par ligne.">
          {(id) => <Textarea id={id} rows={3} value={v.responsibilities} onChange={(e) => set({ ...v, responsibilities: e.target.value })} />}
        </Field>
        <Field label="Compétences obligatoires" className="sm:col-span-3" hint="Séparées par des virgules.">
          {(id) => <Input id={id} value={v.required} onChange={(e) => set({ ...v, required: e.target.value })} />}
        </Field>
        <Field label="Compétences souhaitées" optional className="sm:col-span-2">
          {(id) => <Input id={id} value={v.wished} onChange={(e) => set({ ...v, wished: e.target.value })} />}
        </Field>
        <Field label="Métier ou secteur" optional>
          {(id) => <Input id={id} value={v.functional} onChange={(e) => set({ ...v, functional: e.target.value })} />}
        </Field>
        <Field label="Séniorité" optional>
          {(id) => (
            <Select
              id={id}
              empty="Non précisée"
              value={v.seniority}
              onChange={(e) => set({ ...v, seniority: e.target.value })}
              options={SENIORITIES}
            />
          )}
        </Field>
        <Field label="Années d’expérience" optional>
          {(id) => <NumberInput id={id} value={v.minYears} onValue={(x) => set({ ...v, minYears: x })} />}
        </Field>
        <Field label="Plafond de TJM" optional>
          {(id) => <NumberInput id={id} value={v.rateCeiling} onValue={(x) => set({ ...v, rateCeiling: x })} />}
        </Field>
        <Field label="Démarrage" optional>
          {(id) => <Input id={id} type="date" value={v.startOn} onChange={(e) => set({ ...v, startOn: e.target.value })} />}
        </Field>
        <Field label="Durée, en mois" optional>
          {(id) => <NumberInput id={id} value={v.durationMonths} onValue={(x) => set({ ...v, durationMonths: x })} />}
        </Field>
        <Field label="Ville" optional>
          {(id) => <Input id={id} value={v.city} onChange={(e) => set({ ...v, city: e.target.value })} />}
        </Field>
        <Field label="Présence sur site" optional>
          {(id) => <Input id={id} value={v.remotePolicy} onChange={(e) => set({ ...v, remotePolicy: e.target.value })} />}
        </Field>
        <Field label="Certifications" optional>
          {(id) => <Input id={id} value={v.certifications} onChange={(e) => set({ ...v, certifications: e.target.value })} />}
        </Field>
        <Field label="Langues" optional hint="Anglais (courant)">
          {(id) => <Input id={id} value={v.languages} onChange={(e) => set({ ...v, languages: e.target.value })} />}
        </Field>
        <Field label="Contraintes" optional className="sm:col-span-3" hint="Une par ligne.">
          {(id) => <Textarea id={id} rows={2} value={v.constraints} onChange={(e) => set({ ...v, constraints: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
