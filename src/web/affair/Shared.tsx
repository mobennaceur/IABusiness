/** Dossier SharePoint ou OneDrive de l'affaire : voir ce qui s'y trouve, reprendre des pièces, y déposer les nôtres. */
import { ExternalLink, FolderPlus, FolderUp, Import } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatDateTime } from '@shared/dates.ts';
import { fileSize, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import { Button, Checkbox, Loader, Modal, Notice, Scroll, Section, Tag, type Tone } from '../ui/index.tsx';
import { useAffair } from './Affair.tsx';

const STATES: Record<string, [string, Tone]> = {
  nouveau: ['À reprendre', 'info'],
  modifie: ['Modifié depuis', 'attention'],
  importe: ['Repris', 'succes'],
  depose: ['Déposé d’ici', 'neutre'],
};
/** Lien vers un objet tenu ailleurs. */
export const Outside = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="lien inline-flex items-center gap-1.5 text-sm">
    {children}
    <ExternalLink size={13} className="shrink-0" aria-hidden />
  </a>
);
export function SharedFolder({ docs }: { docs: any[] }) {
  const { base, can, open } = useAffair(),
    { can: may, has } = useSession(),
    mine = can('document.importer') && open && has('connecteurs');
  const uses = useApi<Record<string, string>>(mine ? '/connecteurs/usages' : null, { staleTime: 300_000 }),
    name = uses.data?.fichiers,
    q = useApi<any>(name ? `${base}/dossier-partage` : null, { retry: false, staleTime: 30_000 }),
    [pick, setPick] = useState<string[]>([]),
    [send, setSend] = useState(false),
    [left, setLeft] = useState<{ name: string; message: string }[]>([]);
  const make = useAct(() => api.post<any>(`${base}/dossier-partage`), { done: 'Dossier créé' }),
    take = useAct(() => api.post<any>(`${base}/dossier-partage/import`, { ids: pick }), {
      done: (r) => (r.done.length ? plural(r.done.length, 'pièce reprise', 'pièces reprises') : null),
      onDone: (r) => {
        setPick([]);
        setLeft(r.left);
      },
    });
  if (!mine || !uses.data) return null;
  if (!name)
    return may('admin.integrations') ? (
      <Section title="Dossier partagé">
        <p className="max-w-[76ch] text-sm text-gris">
          Aucun espace n’est relié. Une connexion Microsoft 365 ouvre un dossier SharePoint ou OneDrive par affaire, d’où les pièces se reprennent et
          où les réponses se déposent.{' '}
          <Link to="/connecteurs" className="lien">
            Ouvrir les connecteurs
          </Link>
        </p>
      </Section>
    ) : null;
  return (
    <Section
      title="Dossier partagé"
      intro={`Relié à ${name}. Une pièce reprise devient un document de l’affaire, lu et versionné.`}
      actions={
        q.data && (
          <>
            {q.data.folder?.url && <Outside href={q.data.folder.url}>Ouvrir le dossier</Outside>}
            {q.data.folder && pick.length > 0 && (
              <Button small kind="primaire" icon={Import} busy={take.isPending} onClick={() => take.mutate()}>
                Reprendre {plural(pick.length, 'pièce')}
              </Button>
            )}
            {docs.length > 0 && (
              <Button small icon={FolderUp} onClick={() => setSend(true)}>
                Déposer des documents
              </Button>
            )}
          </>
        )
      }
    >
      <Loader query={q} lines={3}>
        {(d) => (
          <>
            {left.length > 0 && (
              <Notice
                className="mb-3"
                tone="attention"
                title={`${plural(left.length, 'pièce laissée', 'pièces laissées')} de côté`}
                actions={
                  <Button small onClick={() => setLeft([])}>
                    Masquer
                  </Button>
                }
              >
                <ul className="list-disc pl-4">
                  {left.map((x) => (
                    <li key={x.name}>
                      <span className="font-medium">{x.name}</span> : {x.message}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            {!d.folder ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <p className="text-gris">Cette affaire n’a pas encore de dossier. Il se crée aussi à la prochaine synchronisation.</p>
                <Button small icon={FolderPlus} busy={make.isPending} onClick={() => make.mutate()}>
                  Créer le dossier
                </Button>
              </div>
            ) : d.files.length ? (
              <Scroll>
                <table className="grille min-w-[40rem]">
                  <thead>
                    <tr>
                      <th className="w-8">
                        <span className="sr-only">Choisir</span>
                      </th>
                      <th>Fichier</th>
                      <th>Modifié</th>
                      <th className="num">Taille</th>
                      <th>État</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.files.map((f: any) => {
                      const free = f.state === 'nouveau' || f.state === 'modifie',
                        [label, tone] = STATES[f.state]!;
                      return (
                        <tr key={f.id}>
                          <td>
                            {free && (
                              <input
                                type="checkbox"
                                className="size-4"
                                aria-label={`Choisir ${f.name}`}
                                checked={pick.includes(f.id)}
                                onChange={() => setPick(pick.includes(f.id) ? pick.filter((x) => x !== f.id) : [...pick, f.id])}
                              />
                            )}
                          </td>
                          <td data-titre>{f.url ? <Outside href={f.url}>{f.name}</Outside> : f.name}</td>
                          <td className="chiffres text-gris">
                            {f.changedAt ? formatDateTime(f.changedAt) : ''}
                            {f.changedBy && <span className="block text-xs">{f.changedBy}</span>}
                          </td>
                          <td className="num">{fileSize(f.size)}</td>
                          <td>
                            <Tag tone={tone}>{label}</Tag>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Scroll>
            ) : (
              <p className="text-sm text-gris">
                Le dossier « {d.folder.name} » est vide. Il se trouve dans {d.folder.place}.
              </p>
            )}
          </>
        )}
      </Loader>
      {send && <Deposit docs={docs} name={name} onClose={() => setSend(false)} />}
    </Section>
  );
}
function Deposit({ docs, name, onClose }: { docs: any[]; name: string; onClose(): void }) {
  const { base } = useAffair(),
    [ids, set] = useState<string[]>([]),
    act = useAct(() => api.post<any>(`${base}/dossier-partage/depot`, { documentIds: ids }), {
      done: (r) => plural(r.done.length, 'document déposé', 'documents déposés'),
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Déposer dans le dossier partagé"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" icon={FolderUp} busy={act.isPending} disabled={!ids.length} onClick={() => act.mutate()}>
            Déposer {ids.length > 0 && plural(ids.length, 'document')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-gris">
        La version en cours de chaque document part vers {name}. Un fichier du même nom y prend une nouvelle version.
      </p>
      <div className="max-h-80 space-y-2 overflow-auto">
        {docs.map((d) => (
          <Checkbox
            key={d.id}
            label={d.name}
            hint={`${d.fileName}, ${fileSize(d.size)}`}
            checked={ids.includes(d.id)}
            onChange={() => set(ids.includes(d.id) ? ids.filter((x) => x !== d.id) : [...ids, d.id])}
          />
        ))}
      </div>
    </Modal>
  );
}
/** Objets liés chez d'autres outils : opportunité du CRM, dossier partagé, tâches. */
export function Elsewhere() {
  const { base } = useAffair(),
    { has } = useSession(),
    q = useApi<any[]>(has('connecteurs') ? `${base}/liens` : null, { staleTime: 60_000 }),
    rows = q.data ?? [],
    deals = rows.filter((l) => l.objectType === 'affaire'),
    folders = rows.filter((l) => l.objectType === 'dossier'),
    tasks = Map.groupBy(
      rows.filter((l) => l.objectType === 'tache'),
      (l) => l.connection as string,
    );
  if (!deals.length && !folders.length && !tasks.size) return null;
  return (
    <Section title="Dans vos autres outils">
      <ul className="space-y-2.5 text-sm">
        {deals.map((l) => (
          <li key={l.externalId}>
            <Outside href={l.externalUrl}>{l.data?.nom ?? 'Opportunité'}</Outside>
            <span className="block text-xs text-gris">
              {l.connection}
              {l.data?.etape ? `, étape « ${l.data.etape} »` : ''}, lu le {formatDateTime(l.syncedAt)}
            </span>
          </li>
        ))}
        {folders.map((l) => (
          <li key={l.externalId}>
            <Outside href={l.externalUrl}>Dossier partagé</Outside>
            <span className="block text-xs text-gris">{l.connection}</span>
          </li>
        ))}
        {[...tasks].map(([name, list]) => (
          <li key={name}>
            <Link to={`${base}/taches`} className="lien">
              {plural(list.length, 'tâche suivie', 'tâches suivies')}
            </Link>
            <span className="block text-xs text-gris">{name}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
/** Le ticket ou la tâche correspondante, chez Jira ou Planner. */
export function TaskLink({ id }: { id: string }) {
  const { base } = useAffair(),
    { has } = useSession(),
    q = useApi<any[]>(has('connecteurs') ? `${base}/liens` : null, { staleTime: 60_000 }),
    rows = (q.data ?? []).filter((l) => l.objectType === 'tache' && l.objectId === id);
  return rows.length ? (
    <p className="flex flex-wrap gap-x-4 gap-y-1">
      {rows.map((l) => (
        <Outside key={l.externalId} href={l.externalUrl}>
          Ouvrir dans {l.connection}
        </Outside>
      ))}
    </p>
  ) : null;
}
