/** Offres à mobiliser sur une affaire : ce que chacune couvre, preuve à l'appui, et ce qu'elle laisse de côté. */
import { Check, FileText, Layers, Plus, RefreshCw, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import { Button, Card, cx, Empty, Field, Input, Loader, Meter, Modal, Notice, Person, Select, Swatch, Tag, useAsk } from '../ui/index.tsx';
import { PdfDrawer, type PdfTarget } from '../ui/pdf.tsx';
import { useAffair, Wrap } from './Affair.tsx';

export function AffairOffers() {
  const { a, base, can, open } = useAffair(),
    q = useApi<any>(`${base}/offres`, { refetchInterval: (x) => ((x.state.data as any)?.running ? 1500 : false) }),
    [add, setAdd] = useState(false),
    edit = can('affaire.modifier') && open,
    again = useAct(() => api.post(`${base}/offres/recherche`), { done: 'Recherche relancée sur le catalogue' });
  return (
    <Wrap>
      <Loader query={q} lines={8}>
        {(d) => {
          const kept = d.matches.filter((m: any) => m.decision === 'retenue'),
            rest = d.matches.filter((m: any) => m.decision === 'suggeree'),
            out = d.matches.filter((m: any) => m.decision === 'ecartee');
          return (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="max-w-[78ch] text-sm text-gris">
                  Les {d.mandatory > 0 ? plural(d.mandatory, 'exigence obligatoire', 'exigences obligatoires') : 'exigences'} du dossier sont
                  comparées aux {plural(d.offers, 'offre publiée', 'offres publiées')}, fiche et PDF compris. Une offre retenue sert de source aux
                  agents pour rédiger la réponse.
                </p>
                {edit && (
                  <div className="flex flex-wrap gap-2">
                    <Button icon={Plus} onClick={() => setAdd(true)}>
                      Ajouter une offre
                    </Button>
                    <Button icon={RefreshCw} busy={d.running || again.isPending} onClick={() => again.mutate()}>
                      Relancer la recherche
                    </Button>
                  </div>
                )}
              </div>
              {!d.matches.length ? (
                <Empty
                  icon={Layers}
                  title={d.running ? 'Recherche en cours' : 'Aucune offre rapprochée'}
                  action={!a.counts.documents ? <Button to={`${base}/documents`}>Importer le dossier</Button> : undefined}
                >
                  {d.running
                    ? 'Les résultats s’affichent à la fin de la comparaison.'
                    : 'La recherche se lance à la fin de l’analyse du dossier. Elle ne propose une offre que si un passage y répond.'}
                </Empty>
              ) : (
                <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
                  <div className="space-y-5">
                    {kept.length > 0 && <Group title="Retenues" list={kept} edit={edit} />}
                    {rest.length > 0 && <Group title="Recommandées" list={rest} edit={edit} />}
                    {out.length > 0 && <Group title="Écartées" list={out} edit={edit} dim />}
                  </div>
                  <Card
                    title="Exigences sans offre"
                    count={d.uncovered.length}
                    intro={d.uncovered.length ? 'Obligatoires, et qu’aucune offre publiée ne traite.' : undefined}
                  >
                    {d.uncovered.length ? (
                      <ul className="liste">
                        {d.uncovered.map((u: any) => (
                          <li key={u.findingId} className="border-b border-filet py-2 text-sm">
                            <Link to={`${base}/analyse?constat=${u.code}`} className="hover:text-accent">
                              <span className="chiffres text-gris">{u.code}</span> {u.title}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Notice tone="succes">Chaque exigence obligatoire trouve au moins un appui dans une offre.</Notice>
                    )}
                    {d.uncovered.length > 0 && (
                      <p className="mt-3 text-xs text-gris">
                        Un responsable d’activité peut compléter son catalogue : la recherche se relance à chaque publication.
                      </p>
                    )}
                  </Card>
                </div>
              )}
              {add && <AddOffer taken={d.matches.map((m: any) => m.offerId)} onClose={() => setAdd(false)} />}
            </>
          );
        }}
      </Loader>
    </Wrap>
  );
}
const Group = ({ title, list, edit, dim }: { title: string; list: any[]; edit: boolean; dim?: boolean }) => (
  <section>
    <h2 className="mb-2.5 text-sm text-gris">
      {title} <span className="chiffres font-normal">{list.length}</span>
    </h2>
    <div className="space-y-4">
      {list.map((m) => (
        <Match key={m.id} m={m} edit={edit} dim={dim} />
      ))}
    </div>
  </section>
);
function Match({ m, edit, dim }: { m: any; edit: boolean; dim?: boolean }) {
  const { base } = useAffair(),
    ask = useAsk(),
    [pdf, setPdf] = useState<PdfTarget | null>(null),
    see = (page?: number | null, excerpt?: string) =>
      setPdf({ path: `/offres/${m.offerId}/versions/${m.versionId}/pdf`, title: m.pdfName, page, excerpt }),
    [more, setMore] = useState(false),
    act = useAct((b: { decision: string; note?: string }) => api.patch(`${base}/offres/${m.id}`, b), {
      done: (_r, b) => (b.decision === 'retenue' ? `« ${m.name} » retenue` : b.decision === 'ecartee' ? `« ${m.name} » écartée` : 'Décision annulée'),
    }),
    sure = m.coverage.filter((c: any) => c.level === 'couverte'),
    shown = more ? m.coverage : m.coverage.slice(0, 4);
  return (
    <Card as="div" className={cx(dim && 'opacity-75')}>
      <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="flex flex-wrap items-center gap-2 text-md">
            <Link to={`/offres/${m.offerId}`} className="text-accent hover:underline">
              {m.name}
            </Link>
            {m.decision === 'retenue' && (
              <Tag tone="succes" icon={Check}>
                Retenue
              </Tag>
            )}
            {m.offerStatus !== 'active' && <Tag tone="attention">Offre archivée depuis</Tag>}
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-gris">
            <span className="inline-flex items-center gap-1.5">
              <Swatch color={m.color} />
              {m.activity}
            </span>
            <span>
              {m.reference}, version {m.number}
            </span>
            {m.owner && (
              <span>
                {m.owner.firstName} {m.owner.lastName}
              </span>
            )}
          </p>
        </div>
        <div className="w-36">
          <p className="flex items-baseline justify-between text-xs text-gris">
            <span>Adéquation</span>
            <b className="chiffres text-md text-encre">{m.score} %</b>
          </p>
          <Meter value={m.score} className="mt-1.5" tone={m.score >= 60 ? 'bg-succes-vif' : 'bg-bleu'} label="Adéquation" />
        </div>
        {edit && (
          <div className="flex gap-1.5">
            {m.decision === 'suggeree' ? (
              <>
                <Button small icon={Check} busy={act.isPending} onClick={() => act.mutate({ decision: 'retenue' })}>
                  Retenir
                </Button>
                <Button
                  small
                  icon={X}
                  onClick={async () => {
                    const note = await ask({
                      title: `Écarter « ${m.name} »`,
                      action: 'Écarter',
                      reason: { label: 'Motif', hint: 'Il aide à comprendre la réponse, et à améliorer le catalogue.', min: 3 },
                    });
                    if (note) act.mutate({ decision: 'ecartee', note });
                  }}
                >
                  Écarter
                </Button>
              </>
            ) : (
              <Button small kind="discret" icon={Undo2} onClick={() => act.mutate({ decision: 'suggeree' })}>
                Annuler la décision
              </Button>
            )}
          </div>
        )}
      </div>
      <p className="mt-2.5 max-w-[86ch] text-sm text-pretty">{m.pitch || m.positioning}</p>
      {m.decisionNote && <p className="mt-1.5 text-sm text-gris">Motif : {m.decisionNote}</p>}
      <div className="mt-4 grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div>
          <p className="mb-1.5 text-xs font-medium text-gris">
            Couvre {plural(sure.length, 'exigence')}
            {m.coverage.length > sure.length ? `, et ${m.coverage.length - sure.length} en partie` : ''}
          </p>
          {m.coverage.length ? (
            <ul className="space-y-2.5">
              {shown.map((c: any) => (
                <li key={c.findingId} className="text-sm">
                  <p className="flex items-start gap-2">
                    <Tag tone={c.level === 'couverte' ? 'succes' : 'attention'} className="mt-px">
                      {c.level === 'couverte' ? 'Oui' : 'En partie'}
                    </Tag>
                    <Link to={`${base}/analyse?constat=${c.code}`} className="hover:text-accent">
                      <span className="chiffres text-gris">{c.code}</span> {c.title}
                    </Link>
                  </p>
                  <p className="mt-0.5 pl-[3.25rem] text-xs text-gris">
                    <span className="line-clamp-2">« {c.evidence.excerpt} »</span>
                    {c.evidence.page ? (
                      <button type="button" onClick={() => see(c.evidence.page, c.evidence.excerpt)} className="text-accent hover:underline">
                        {c.evidence.place}, page {c.evidence.page}
                      </button>
                    ) : (
                      c.evidence.place
                    )}
                    {c.note && <span className="block text-attention-texte">{c.note}</span>}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gris">Aucune exigence précise : l’offre a été ajoutée à la main, ou proposée sur le sujet du dossier.</p>
          )}
          {m.coverage.length > 4 && (
            <Button small kind="discret" className="mt-1.5" onClick={() => setMore(!more)}>
              {more ? 'Réduire' : `Voir les ${m.coverage.length}`}
            </Button>
          )}
        </div>
        <div className="space-y-4">
          {m.reasons.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-gris">Pourquoi elle ressort</p>
              <ul className="list-disc space-y-1 pl-4 text-sm marker:text-brume">
                {m.reasons.map((r: string) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          {m.gaps.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-gris">Ce qu’elle laisse de côté dans son domaine</p>
              <ul className="space-y-1 text-sm">
                {[...m.gaps]
                  .sort((x: any, y: any) => Number(!!y.note) - Number(!!x.note))
                  .slice(0, 5)
                  .map((g: any) => (
                    <li key={g.findingId}>
                      <Link to={`${base}/analyse?constat=${g.code}`} className="hover:text-accent">
                        <span className="chiffres text-gris">{g.code}</span> {g.title}
                      </Link>
                      {g.note && <span className="block text-xs text-critique">{g.note}</span>}
                    </li>
                  ))}
                {m.gaps.length > 5 && <li className="text-xs text-gris">et {m.gaps.length - 5} de plus</li>}
              </ul>
            </div>
          )}
          {m.pdfName && (
            <Button small icon={FileText} onClick={() => see()}>
              PDF de référence{m.pdfPages ? `, ${plural(m.pdfPages, 'page')}` : ''}
            </Button>
          )}
        </div>
      </div>
      {pdf && <PdfDrawer target={pdf} onClose={() => setPdf(null)} />}
      {m.decidedAt && m.decider && (
        <p className="mt-3 flex items-center gap-2 text-xs text-gris">
          <Person person={m.decider} small />, le {formatDay(m.decidedAt)}
        </p>
      )}
    </Card>
  );
}
function AddOffer({ taken, onClose }: { taken: string[]; onClose(): void }) {
  const { base } = useAffair(),
    list = useApi<any[]>('/offres'),
    [v, set] = useState({ offerId: '', note: '' }),
    act = useAct(() => api.post(`${base}/offres`, { offerId: v.offerId, ...(v.note.trim() ? { note: v.note.trim() } : {}) }), {
      done: 'Offre ajoutée à l’affaire',
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Ajouter une offre"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!v.offerId} onClick={() => act.mutate()}>
            Ajouter
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gris">Pour une offre que la recherche n’a pas rapprochée du dossier et que vous savez pertinente.</p>
      <div className="space-y-4">
        <Field label="Offre publiée">
          {(id) => (
            <Select
              id={id}
              empty="Choisir"
              value={v.offerId}
              onChange={(e) => set({ ...v, offerId: e.target.value })}
              options={(list.data ?? [])
                .filter((o) => o.live && !taken.includes(o.id))
                .map((o) => [o.id, `${o.live.name}, ${o.activity}`] as [string, string])}
            />
          )}
        </Field>
        <Field label="Pourquoi" optional>
          {(id) => <Input id={id} value={v.note} onChange={(e) => set({ ...v, note: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
