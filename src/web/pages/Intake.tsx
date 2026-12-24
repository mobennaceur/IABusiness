/** Réceptions : consultations déposées par un connecteur. Une personne décide de les ouvrir ou de les écarter. */
import { Archive, ArrowRight, Download, ExternalLink, FileText, Inbox, Plug, Undo2 } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CONNECTORS, INTAKE_STATUSES } from '@shared/connectors.ts';
import { countdown, formatDateTime, formatDay, formatTime, timeOf } from '@shared/dates.ts';
import { euros, fileSize, lcFirst, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDownload, useSession } from '../lib/hooks.tsx';
import { Body, Button, Card, cx, Empty, Fact, Loader, Notice, PageHeader, Person, Segmented, Tag, useAsk } from '../ui/index.tsx';

type Status = keyof typeof INTAKE_STATUSES;
const sourceName = (r: any) =>
  r.source === 'exemple' ? 'Exemple de la démonstration' : (r.connection ?? CONNECTORS[r.source as 'webhook']?.name ?? r.source);
export function Intake() {
  const { can } = useSession(),
    [p, set] = useSearchParams(),
    status = (p.get('statut') ?? 'a_traiter') as Status,
    q = useApi<any[]>('/receptions', { refetchInterval: 60_000 }),
    get = useDownload(),
    ask = useAsk(),
    rows = (q.data ?? []).filter((r) => r.status === status),
    open = rows.find((r) => r.id === p.get('reception')) ?? rows[0],
    count = (k: Status) => (q.data ?? []).filter((r) => r.status === k).length;
  // Une notification peut mener à une réception déjà traitée : l'onglet suit son statut.
  const asked = q.data?.find((r) => r.id === p.get('reception'));
  useEffect(() => {
    if (asked && asked.status !== status) set({ statut: asked.status, reception: asked.id }, { replace: true });
  }, [asked, status, set]);
  const drop = useAct((x: { id: string; note: string }) => api.post(`/receptions/${x.id}/ecarter`, { note: x.note }), { done: 'Réception écartée' }),
    back = useAct((id: string) => api.post(`/receptions/${id}/reprise`), { done: 'Réception remise dans la liste' });
  return (
    <>
      <PageHeader
        title="Réceptions"
        intro="Consultations arrivées par courriel, SharePoint, CRM ou appel d’API. Rien n’entre dans le portefeuille sans décision."
        actions={
          can('admin.integrations') && (
            <Button icon={Plug} to="/connecteurs">
              Connecteurs
            </Button>
          )
        }
      >
        <Segmented<Status>
          label="Statut"
          value={status}
          onChange={(v) => set(v === 'a_traiter' ? {} : { statut: v }, { replace: true })}
          options={(Object.keys(INTAKE_STATUSES) as Status[]).map((k) => [
            k,
            <>
              {INTAKE_STATUSES[k]} <span className="chiffres">{count(k)}</span>
            </>,
          ])}
        />
      </PageHeader>
      <Body>
        <Loader query={q} lines={8}>
          {() =>
            !rows.length ? (
              <Empty
                icon={Inbox}
                title={status === 'a_traiter' ? 'Aucune consultation à traiter' : 'Rien ici'}
                action={
                  status === 'a_traiter' && (
                    <>
                      <Button to="/affaires/nouvelle">Créer une affaire à la main</Button>
                      {can('admin.integrations') && <Button to="/connecteurs">Relier une source</Button>}
                    </>
                  )
                }
              >
                {status === 'a_traiter'
                  ? 'Un connecteur peut surveiller une boîte aux lettres, un dossier SharePoint ou les opportunités de votre CRM, et déposer ici ce qu’il trouve.'
                  : 'Les réceptions traitées restent consultables.'}
              </Empty>
            ) : (
              <div className="grid items-start gap-5 lg:grid-cols-[23rem_minmax(0,1fr)]">
                <Card flush as="div" className="overflow-hidden">
                  <ul className="divide-y divide-filet">
                    {rows.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          aria-pressed={r.id === open?.id}
                          onClick={() => set({ ...(status === 'a_traiter' ? {} : { statut: status }), reception: r.id }, { replace: true })}
                          className={cx('block w-full px-5 py-3.5 text-left', r.id === open?.id ? 'bg-voile' : 'hover:bg-fond')}
                        >
                          <span className="flex items-baseline justify-between gap-3">
                            <span className="truncate text-xs text-gris">{r.clientName ?? 'Client à préciser'}</span>
                            <span className="chiffres shrink-0 text-xs text-gris">{formatDay(r.receivedAt)}</span>
                          </span>
                          <span className="mt-0.5 block text-sm font-medium">{r.title}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gris">
                            {r.dueAt && <span className={cx(status === 'a_traiter' && 'text-accent')}>Remise {lcFirst(countdown(r.dueAt))}</span>}
                            <span>{plural(r.files.length, 'pièce')}</span>
                            {r.amount && <span className="chiffres">{euros(r.amount)}</span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
                {open && (
                  <Card key={open.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm text-gris">{open.clientName ?? 'Client à préciser'}</p>
                        <h2 className="text-lg">{open.title}</h2>
                      </div>
                      <Tag tone={open.source === 'exemple' ? 'neutre' : 'info'}>{sourceName(open)}</Tag>
                    </div>
                    {open.summary && <p className="mt-3 max-w-[78ch] text-sm leading-6 whitespace-pre-line">{open.summary}</p>}
                    <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
                      <Fact label="Reçue le">{formatDateTime(open.receivedAt)}</Fact>
                      <Fact label="Expéditeur">{open.sender}</Fact>
                      <Fact label="Remise">{open.dueAt ? `${formatDay(open.dueAt)}, ${formatTime(timeOf(open.dueAt))}` : null}</Fact>
                      <Fact label="Montant annoncé">{open.amount ? euros(open.amount) : null}</Fact>
                    </dl>
                    <section className="mt-6">
                      <h3 className="mb-2">
                        Pièces reçues <span className="chiffres text-sm font-normal text-gris">{open.files.length}</span>
                      </h3>
                      {open.files.length ? (
                        <ul className="grid gap-2 sm:grid-cols-2">
                          {open.files.map((f: any) => (
                            <li key={f.rank}>
                              <button
                                type="button"
                                onClick={() => void get(`/receptions/${open.id}/fichiers/${f.rank}`)}
                                className="flex w-full items-center gap-3 rounded-md bg-fond px-3.5 py-2.5 text-left hover:bg-voile"
                              >
                                <FileText size={20} strokeWidth={1.6} className="shrink-0 text-accent" aria-hidden />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-medium">{f.name}</span>
                                  <span className="chiffres text-xs text-gris">{fileSize(f.size)}</span>
                                </span>
                                <Download size={15} className="shrink-0 text-gris" aria-hidden />
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-gris">Aucune pièce jointe.</p>
                      )}
                      {open.ignored.length > 0 && (
                        <p className="mt-2 text-xs text-gris">Non gardées, type de fichier refusé : {open.ignored.join(', ')}.</p>
                      )}
                    </section>
                    {open.source === 'exemple' && (
                      <Notice className="mt-5">
                        Cette consultation est fictive. Elle montre ce qu’un connecteur dépose ; aucune boîte aux lettres n’est reliée ici.
                      </Notice>
                    )}
                    <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-filet pt-4">
                      {open.status === 'a_traiter' ? (
                        <>
                          <Button kind="primaire" icon={ArrowRight} to={`/affaires/nouvelle?reception=${open.id}`}>
                            Créer l’affaire
                          </Button>
                          <Button
                            icon={Archive}
                            onClick={async () => {
                              const note = await ask({
                                title: 'Écarter cette consultation',
                                action: 'Écarter',
                                body: <p className="text-gris">{open.title}</p>,
                                reason: { label: 'Motif', min: 3 },
                              });
                              if (note) drop.mutate({ id: open.id, note });
                            }}
                          >
                            Écarter
                          </Button>
                        </>
                      ) : (
                        <>
                          <p className="mr-auto text-sm">
                            {open.status === 'convertie' ? (
                              <>
                                Affaire{' '}
                                <Link to={`/affaires/${open.affairId}`} className="lien font-medium">
                                  {open.reference}
                                </Link>{' '}
                                créée
                              </>
                            ) : (
                              'Écartée'
                            )}
                            {open.decisionNote ? ` : ${open.decisionNote}` : ''}
                          </p>
                          {open.decider && (
                            <span className="flex items-center gap-2 text-xs text-gris">
                              <Person person={open.decider} small />
                              {formatDateTime(open.decidedAt)}
                            </span>
                          )}
                          {open.status === 'ecartee' && (
                            <Button icon={Undo2} onClick={() => back.mutate(open.id)}>
                              Remettre dans la liste
                            </Button>
                          )}
                        </>
                      )}
                      {open.externalUrl && (
                        <a
                          href={open.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-auto inline-flex items-center gap-1.5 text-sm text-accent hover:underline"
                        >
                          Voir l’original
                          <ExternalLink size={14} aria-hidden />
                        </a>
                      )}
                    </div>
                  </Card>
                )}
              </div>
            )
          }
        </Loader>
      </Body>
    </>
  );
}
