/** Fiche d'une offre : ce qu'elle promet, ses preuves, son PDF de référence, ses versions et les affaires où elle sert. */
import { Archive, Check, FilePenLine, FileText, GitCompareArrows, History, Paperclip, Undo2, UserRoundCog } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { OUTCOMES } from '@shared/domain.ts';
import { fileSize, listFr, plural } from '@shared/format.ts';
import { OFFER_FIELDS, OFFER_VERSION_STATUSES, type OfferContent, type OfferField, type OfferVersionStatus } from '@shared/offers.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDownload } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Card,
  cx,
  Field,
  Loader,
  Menu,
  Meter,
  Modal,
  Notice,
  PageHeader,
  Person,
  PersonSelect,
  Row,
  Swatch,
  Tag,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { PdfDrawer, type PdfTarget } from '../ui/pdf.tsx';
import { typesText, VERSION_TONE } from './Offers.tsx';

export function OfferSheet() {
  const { id = '' } = useParams(),
    q = useApi<any>(`/offres/${id}`);
  return (
    <Loader page query={q} lines={10}>
      {(o) => <Offer o={o} />}
    </Loader>
  );
}
function Offer({ o }: { o: any }) {
  const go = useNavigate(),
    ask = useAsk(),
    get = useDownload(),
    [p, set] = useSearchParams(),
    asked = o.versions.find((v: any) => v.id === p.get('version')),
    live = o.versions.find((v: any) => v.status === 'publiee'),
    open = o.versions.find((v: any) => ['brouillon', 'soumise', 'refusee'].includes(v.status)),
    v = asked ?? (o.canDecide ? open : live) ?? o.versions[0],
    [pdf, setPdf] = useState<PdfTarget | null>(null),
    [back, setBack] = useState(false),
    [owner, setOwner] = useState(false),
    [diff, setDiff] = useState(false);
  const act = useAct(
      (x: { path: string; body?: unknown; method?: 'patch'; text: string; then?: () => void }) =>
        x.method === 'patch' ? api.patch(`/offres/${o.id}${x.path}`, x.body) : api.post(`/offres/${o.id}${x.path}`, x.body ?? {}),
      { done: (_r, x) => x.text, onDone: (_r, x) => x.then?.() },
    ),
    see = () => setPdf({ path: `/offres/${o.id}/versions/${v.id}/pdf`, title: v.pdfName });
  const before = open && live && v.id === open.id ? live : null;
  return (
    <>
      <PageHeader
        back={
          <Link to="/offres" className="lien">
            Catalogue d’offres
          </Link>
        }
        title={v.name}
        intro={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <Swatch color={o.color} />
              {o.activity}
            </span>
            <span className="chiffres">{o.reference}</span>
            <Tag tone={VERSION_TONE[v.status as OfferVersionStatus]}>
              Version {v.number}, {OFFER_VERSION_STATUSES[v.status as OfferVersionStatus].toLowerCase()}
            </Tag>
            {o.status === 'archivee' && <Tag>Archivée</Tag>}
          </span>
        }
        actions={
          <>
            {v.pdf && (
              <Button icon={FileText} onClick={see}>
                PDF de référence
              </Button>
            )}
            {o.editable &&
              (open ? (
                open.status !== 'soumise' ? (
                  <Button kind="primaire" icon={FilePenLine} to={`/offres/${o.id}/edition`}>
                    Modifier la version {open.number}
                  </Button>
                ) : (
                  <Button
                    icon={Undo2}
                    busy={act.isPending}
                    onClick={() => act.mutate({ path: '/retrait', text: 'Demande retirée, la version est de nouveau modifiable' })}
                  >
                    Reprendre la version soumise
                  </Button>
                )
              ) : (
                <Button
                  kind="primaire"
                  icon={FilePenLine}
                  busy={act.isPending}
                  onClick={() => act.mutate({ path: '/version', text: 'Nouvelle version ouverte', then: () => go(`/offres/${o.id}/edition`) })}
                >
                  Ouvrir une nouvelle version
                </Button>
              ))}
            {o.editable && (
              <Menu
                label="Plus"
                items={[
                  { label: 'Changer de porteur', icon: UserRoundCog, run: () => setOwner(true) },
                  {
                    label: o.status === 'archivee' ? 'Remettre au catalogue' : 'Archiver l’offre',
                    icon: Archive,
                    run: async () => {
                      if (
                        o.status === 'archivee' ||
                        (await ask({
                          title: `Archiver « ${v.name} »`,
                          action: 'Archiver',
                          body: 'Elle n’est plus proposée aux nouvelles affaires et sort de la recherche. Les affaires qui l’ont retenue la gardent.',
                        })) !== null
                      )
                        act.mutate({
                          path: '',
                          method: 'patch',
                          body: { archived: o.status !== 'archivee' },
                          text: o.status === 'archivee' ? 'Offre remise au catalogue' : 'Offre archivée',
                        });
                    },
                  },
                ]}
              />
            )}
          </>
        }
      />
      <Body>
        {o.canDecide && v.id === open.id && (
          <Notice
            tone="attention"
            title={`Version ${open.number} à valider`}
            actions={
              <>
                <Button small onClick={() => setBack(true)}>
                  Renvoyer à l’auteur
                </Button>
                <Button
                  small
                  kind="primaire"
                  icon={Check}
                  busy={act.isPending}
                  onClick={() => act.mutate({ path: '/decision', body: { decision: 'publier' }, text: `Version ${open.number} publiée` })}
                >
                  Publier
                </Button>
              </>
            }
          >
            {open.submitter ? `Soumise par ${open.submitter.firstName} ${open.submitter.lastName} le ${formatDay(open.submittedAt)}. ` : ''}
            {open.note}
            {before && (
              <>
                {' '}
                <button type="button" className="lien font-medium" onClick={() => setDiff(true)}>
                  Voir ce qui change
                </button>
              </>
            )}
          </Notice>
        )}
        {open?.status === 'refusee' && o.editable && (
          <Notice
            tone="critique"
            title={`La version ${open.number} est à corriger`}
            actions={
              <Button small to={`/offres/${o.id}/edition`}>
                Corriger
              </Button>
            }
          >
            {open.decisionNote}
          </Notice>
        )}
        {live && open && v.id === live.id && open.status !== 'refusee' && (o.editable || o.canDecide) && (
          <Notice
            actions={
              <Button small onClick={() => set({ version: open.id })}>
                Voir la version {open.number}
              </Button>
            }
          >
            Une version {open.number} est {open.status === 'soumise' ? 'en attente de validation' : 'en préparation'}. Les affaires s’appuient
            toujours sur la version {live.number}.
          </Notice>
        )}
        {asked && live && asked.id !== live.id && (
          <Notice
            actions={
              <Button small onClick={() => set({})}>
                Voir la version publiée
              </Button>
            }
          >
            Vous consultez la version {asked.number}, {OFFER_VERSION_STATUSES[asked.status as OfferVersionStatus].toLowerCase()}.
          </Notice>
        )}
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="space-y-5">
            <Card>
              <p className="max-w-[80ch] text-md leading-relaxed font-medium text-balance">{v.pitch || 'Présentation commerciale à rédiger.'}</p>
              {v.positioning && (
                <div className="mt-4 max-w-[80ch] space-y-2 text-sm leading-6 text-pretty">
                  {v.positioning.split(/\n+/).map((t: string, i: number) => (
                    <p key={i}>{t}</p>
                  ))}
                </div>
              )}
            </Card>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Card title={OFFER_FIELDS.problems.label}>
                <Points list={v.problems} />
              </Card>
              <Card title={OFFER_FIELDS.needs.label}>
                <Points list={v.needs} />
              </Card>
            </div>
            <Card title={OFFER_FIELDS.services.label}>
              <Parts list={v.services} columns />
            </Card>
            {v.structure.length > 0 && (
              <Card title={OFFER_FIELDS.structure.label}>
                <Parts list={v.structure} columns />
              </Card>
            )}
            <Card title={OFFER_FIELDS.method.label}>
              <Parts list={v.method} steps />
            </Card>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Card title={OFFER_FIELDS.deliverables.label}>
                <Points list={v.deliverables} />
              </Card>
              <Card title={OFFER_FIELDS.strengths.label}>
                <Points list={v.strengths} />
              </Card>
            </div>
            {v.cases.length > 0 && (
              <Card title={OFFER_FIELDS.cases.label}>
                <ul className="liste">
                  {v.cases.map((x: any, i: number) => (
                    <li key={i} className="border-b border-filet py-3 first:pt-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {x.title}
                        {x.year && <span className="chiffres font-normal text-gris">{x.year}</span>}
                        <Tag tone={x.citable ? 'succes' : 'attention'}>{x.citable ? 'Client citable' : 'À anonymiser'}</Tag>
                      </p>
                      {x.client && <p className="text-xs text-gris">{x.client}</p>}
                      <p className="mt-1 max-w-[80ch] text-sm text-gris">{x.context}</p>
                      {x.result && <p className="mt-1 max-w-[80ch] text-sm">{x.result}</p>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
          <aside className="space-y-5">
            <Card title="Document de référence">
              {v.pdf ? (
                <>
                  <button
                    type="button"
                    onClick={see}
                    className="flex w-full items-center gap-3 rounded-md bg-fond px-4 py-3 text-left hover:bg-voile"
                  >
                    <FileText size={26} strokeWidth={1.5} className="shrink-0 text-critique" aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{v.pdfName}</span>
                      <span className="chiffres block text-xs text-gris">
                        {plural(v.pdfPages ?? 0, 'page')}, {fileSize(v.pdfSize)}
                      </span>
                    </span>
                  </button>
                  <p className="mt-2 text-xs text-gris">Lu en entier par les agents : ils en citent la page.</p>
                  {v.pdfError && (
                    <Notice tone="attention" className="mt-3">
                      {v.pdfError}
                    </Notice>
                  )}
                </>
              ) : (
                <p className="text-sm text-attention-texte">Aucun PDF déposé. L’offre ne peut pas être publiée.</p>
              )}
              {v.files.length > 0 && (
                <ul className="mt-3 space-y-1">
                  {v.files.map((f: any) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        className="flex items-center gap-2 text-sm text-accent hover:underline"
                        onClick={() => void get(`/offres/${o.id}/fichiers/${f.id}`)}
                      >
                        <Paperclip size={14} aria-hidden />
                        {f.name}
                        <span className="text-xs text-gris">{fileSize(f.size)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Repères">
              <div className="mb-3 flex items-center gap-3">
                <Person person={o.owner} sub="Porteur de l’offre" />
              </div>
              <Row label="Types de prestation">{typesText(v.serviceTypes) || 'Tous'}</Row>
              <Row label="Secteurs">{v.sectors.length ? listFr(v.sectors) : 'Tous'}</Row>
              <Row label="Affaires qui l’ont retenue">{o.uses}</Row>
              <Row label="Dont gagnées">{o.wins}</Row>
              {v.publishedAt && <Row label="Publiée le">{formatDay(v.publishedAt)}</Row>}
              <div className="mt-2">
                <p className="flex justify-between text-sm">
                  <span>Fiche remplie</span>
                  <span className="chiffres text-gris">{v.complete} %</span>
                </p>
                <Meter value={v.complete} className="mt-1.5" />
              </div>
            </Card>
            <Card title={OFFER_FIELDS.skills.label}>
              <Chips list={v.skills} />
              {v.expertises.length > 0 && (
                <>
                  <p className="mt-4 mb-1.5 text-xs text-gris">{OFFER_FIELDS.expertises.label}</p>
                  <Chips list={v.expertises} />
                </>
              )}
            </Card>
            {o.usage.length > 0 && (
              <Card title="Affaires">
                <ul className="liste">
                  {o.usage.map((u: any) => (
                    <li key={u.affairId} className="border-b border-filet py-2 text-sm">
                      <Link to={`/affaires/${u.affairId}/offres`} className="text-accent hover:underline">
                        {u.name}
                      </Link>
                      <span className="block text-xs text-gris">
                        {u.client}
                        {u.outcome ? `, ${OUTCOMES[u.outcome as 'gagnee'].toLowerCase()}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <Card
              title="Versions"
              actions={
                before || (open && live) ? (
                  <Button small kind="discret" icon={GitCompareArrows} onClick={() => setDiff(true)}>
                    Comparer
                  </Button>
                ) : undefined
              }
            >
              <ol className="space-y-2.5">
                {o.versions.map((x: any) => (
                  <li key={x.id} className="flex items-start gap-2.5 text-sm">
                    <History size={15} className="mt-0.5 shrink-0 text-gris" aria-hidden />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => set(x.id === live?.id ? {} : { version: x.id })}
                        className={cx('font-medium hover:text-accent', x.id === v.id && 'text-accent')}
                      >
                        Version {x.number}
                      </button>{' '}
                      <span className="text-xs text-gris">{OFFER_VERSION_STATUSES[x.status as OfferVersionStatus].toLowerCase()}</span>
                      <p className="text-xs text-gris">{x.note ?? 'Sans commentaire'}</p>
                      <p className="text-xs text-gris">
                        {x.author ? `${x.author.firstName} ${x.author.lastName}, ` : ''}
                        {formatDay(x.publishedAt ?? x.updatedAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          </aside>
        </div>
      </Body>
      {pdf && <PdfDrawer target={pdf} onClose={() => setPdf(null)} />}
      {back && <Refuse o={o} onClose={() => setBack(false)} />}
      {owner && <Owner o={o} onClose={() => setOwner(false)} />}
      {diff && open && live && (
        <Modal wide open onClose={() => setDiff(false)} title={`De la version ${live.number} à la version ${open.number}`}>
          <Changes a={live} b={open} />
        </Modal>
      )}
    </>
  );
}
const Points = ({ list }: { list: string[] }) =>
  list.length ? (
    <ul className="space-y-2 text-sm">
      {list.map((x, i) => (
        <li key={i} className="flex gap-2.5">
          <Check size={15} strokeWidth={2.2} className="mt-0.5 shrink-0 text-succes" aria-hidden />
          <span>{x}</span>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-gris">Non renseigné.</p>
  );
const Chips = ({ list }: { list: string[] }) =>
  list.length ? (
    <ul className="flex flex-wrap gap-1.5">
      {list.map((x) => (
        <li key={x}>
          <Tag>{x}</Tag>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-gris">Non renseigné.</p>
  );
function Parts({ list, steps, columns }: { list: { title: string; text: string }[]; steps?: boolean; columns?: boolean }) {
  if (!list.length) return <p className="text-sm text-gris">Non renseigné.</p>;
  return steps ? (
    <ol className="space-y-0">
      {list.map((s, i) => (
        <li
          key={i}
          className="relative flex gap-3.5 pb-4 before:absolute before:top-7 before:bottom-0 before:left-[0.8125rem] before:w-px before:bg-brume last:pb-0 last:before:hidden"
        >
          <span className="chiffres flex size-[1.6875rem] shrink-0 items-center justify-center rounded-full bg-voile text-xs font-bold text-accent">
            {i + 1}
          </span>
          <div className="min-w-0 pt-0.5 text-sm">
            <p className="font-medium">{s.title}</p>
            {s.text && <p className="mt-0.5 max-w-[76ch] text-gris">{s.text}</p>}
          </div>
        </li>
      ))}
    </ol>
  ) : (
    <dl className={cx('gap-x-10 gap-y-4', columns && 'grid md:grid-cols-2')}>
      {list.map((s, i) => (
        <div key={i} className="text-sm">
          <dt className="font-medium">{s.title}</dt>
          {s.text && <dd className="mt-0.5 text-gris">{s.text}</dd>}
        </div>
      ))}
    </dl>
  );
}
/** Écarts entre deux versions, rubrique par rubrique : ce qui est ajouté, retiré ou réécrit. */
function Changes({ a, b }: { a: any; b: any }) {
  const text = (x: any): string => (typeof x === 'string' ? x : [x.title, x.text ?? x.context, x.result].filter(Boolean).join(' : ')),
    rows = (Object.keys(OFFER_FIELDS) as OfferField[])
      .map((k) => {
        const u = a[k as keyof OfferContent],
          w = b[k as keyof OfferContent];
        if (JSON.stringify(u) === JSON.stringify(w)) return null;
        if (typeof u === 'string') return { k, gone: u ? [u] : [], come: w ? [w] : [] };
        const l = u.map(text),
          m = w.map(text);
        return { k, gone: l.filter((x: string) => !m.includes(x)), come: m.filter((x: string) => !l.includes(x)) };
      })
      .filter((x) => !!x),
    doc = a.pdfName !== b.pdfName || a.pdfSize !== b.pdfSize;
  const block = (list: string[], tone: string, label: string): ReactNode =>
    list.map((x, i) => (
      <p key={`${label}${i}`} className={cx('rounded-md px-3 py-2 text-sm', tone)}>
        <span className="mr-2 text-xs font-medium">{label}</span>
        {x}
      </p>
    ));
  return (
    <div className="space-y-5">
      {rows.map((r) => (
        <section key={r!.k}>
          <h3 className="mb-2">{OFFER_FIELDS[r!.k].label}</h3>
          <div className="space-y-1.5">
            {block(r!.gone, 'bg-critique-fond', 'Retiré')}
            {block(r!.come, 'bg-succes-fond', 'Ajouté')}
            {!r!.gone.length && !r!.come.length && <p className="text-sm text-gris">Ordre modifié.</p>}
          </div>
        </section>
      ))}
      {doc && (
        <section>
          <h3 className="mb-1">PDF de référence</h3>
          <p className="text-sm">
            « {a.pdfName ?? 'aucun'} » est remplacé par « {b.pdfName ?? 'aucun'} ».
          </p>
        </section>
      )}
      {!rows.length && !doc && <p className="text-sm text-gris">Aucune différence.</p>}
    </div>
  );
}
function Refuse({ o, onClose }: { o: any; onClose(): void }) {
  const [note, set] = useState(''),
    act = useAct(() => api.post(`/offres/${o.id}/decision`, { decision: 'refuser', note: note.trim() }), {
      done: 'Offre renvoyée à son auteur',
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Renvoyer à l’auteur"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={note.trim().length < 5} onClick={() => act.mutate()}>
            Renvoyer
          </Button>
        </>
      }
    >
      <Field label="Ce qui est à corriger" hint="L’auteur le reçoit par notification.">
        {(id) => <Textarea id={id} rows={4} value={note} onChange={(e) => set(e.target.value)} />}
      </Field>
    </Modal>
  );
}
function Owner({ o, onClose }: { o: any; onClose(): void }) {
  const [who, set] = useState<string | null>(o.owner?.id ?? null),
    act = useAct(() => api.patch(`/offres/${o.id}`, { ownerId: who }), { done: 'Porteur changé', onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title="Changer de porteur"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!who} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <Field label="Porteur de l’offre" hint="Il reçoit les demandes de correction et apparaît sur la fiche.">
        {(id) => <PersonSelect id={id} value={who} activityId={o.activityId} onChange={set} />}
      </Field>
    </Modal>
  );
}
