import { Download, FileText, History, Lock, PenLine, RefreshCw, ScanText, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { CONFIDENTIALITIES, DOC_KINDS, type DocKind } from '@shared/domain.ts';
import { fileSize, num, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { running, useAct, useApi, useDownload } from '../lib/hooks.tsx';
import {
  Button,
  cx,
  Drawer,
  Empty,
  Field,
  FileDrop,
  IconButton,
  Input,
  Loader,
  Menu,
  Modal,
  Notice,
  Scroll,
  SearchBox,
  Section,
  Select,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';
import { SharedFolder } from './Shared.tsx';

const SOURCES = ['consultation', 'cahier_charges', 'annexe', 'bordereau_prix', 'sla', 'technique', 'echange', 'autre'];
const ONE = '.pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg';
/** Un dossier de consultation arrive souvent en une archive : ses pièces sont versées une à une. */
export const ACCEPT = `${ONE},.zip`;
interface Deposited {
  id: string | null;
  name: string;
  version: number;
  message?: string;
}
export function Documents() {
  const { a, base, can, open, jobs } = useAffair(),
    go = useNavigate(),
    q = useApi<any[]>(`${base}/documents`),
    [read, setRead] = useState<any>(null),
    [edit, setEdit] = useState<any>(null),
    [version, setVersion] = useState<any>(null),
    [paste, setPaste] = useState(false),
    [left, setLeft] = useState<Deposited[]>([]),
    upload = can('document.importer') && open;
  const send = useAct(
    (files: File[]) => {
      const f = new FormData();
      for (const x of files) f.append('fichiers', x);
      return api.upload<Deposited[]>(`${base}/documents`, f);
    },
    {
      done: (r) => {
        const kept = r.filter((x) => x.id),
          again = kept.filter((x) => x.version > 1).length;
        return kept.length
          ? `${plural(kept.length, 'document importé', 'documents importés')}${again ? `, dont ${plural(again, 'nouvelle version', 'nouvelles versions')}` : ''}`
          : 'Aucune nouvelle pièce';
      },
      onDone: (r) => setLeft(r.filter((x) => !x.id)),
    },
  );
  return (
    <Wrap>
      <Loader query={q}>
        {(docs: any[]) => {
          const src = docs.filter((d) => !['livrable', 'proposition', 'chiffrage'].includes(d.kind)),
            out = docs.filter((d) => !src.includes(d)),
            ready = src.length > 0 && src.every((d) => ['lu', 'sans_objet'].includes(d.parseStatus));
          return (
            <>
              <Section
                title="Dossier de consultation"
                count={src.length}
                actions={
                  <>
                    {upload && (
                      <Button icon={PenLine} onClick={() => setPaste(true)}>
                        Saisir un texte
                      </Button>
                    )}
                    {src.length > 0 && can('analyse.lancer') && open && (
                      <Button
                        kind={['qualification', 'analyse'].includes(a.stage) ? 'primaire' : 'secondaire'}
                        icon={ScanText}
                        disabled={!ready}
                        onClick={() => go(`${base}/analyse`)}
                      >
                        {a.counts.toReview || a.stage !== 'qualification' ? 'Ouvrir l’analyse' : 'Analyser le dossier'}
                      </Button>
                    )}
                  </>
                }
                intro="Cahier des charges, règlement, annexes, bordereaux et échanges. Le texte est lu dès l’import et sert de source à l’analyse."
              >
                {upload && (
                  <div className="mb-4">
                    <FileDrop onFiles={(f) => send.mutate(f)} accept={ACCEPT} multiple busy={send.isPending} compact={src.length > 0}>
                      PDF, Word, Excel, PowerPoint, texte, image, ou le dossier entier en ZIP. 40 Mo au plus par fichier.
                    </FileDrop>
                  </div>
                )}
                {left.length > 0 && (
                  <Notice
                    className="mb-4"
                    tone="attention"
                    title={`${plural(left.length, 'fichier laissé', 'fichiers laissés')} de côté`}
                    actions={
                      <Button small onClick={() => setLeft([])}>
                        Masquer
                      </Button>
                    }
                  >
                    <ul className="list-disc pl-4">
                      {left.map((x) => (
                        <li key={x.name}>
                          <span className="font-medium">{x.name}</span> : {(x.message ?? '').charAt(0).toLowerCase() + (x.message ?? '').slice(1)}
                        </li>
                      ))}
                    </ul>
                  </Notice>
                )}
                {src.length ? (
                  <DocTable docs={src} onRead={setRead} onEdit={upload ? setEdit : undefined} onVersion={upload ? setVersion : undefined} />
                ) : (
                  <Empty icon={FileText} title="Aucun document">
                    Déposez le dossier reçu du client, ou saisissez une demande arrivée par courriel ou par téléphone. Un fichier identique à un
                    document déjà présent est refusé.
                  </Empty>
                )}
                {running(jobs, 'document.lire') && (
                  <p className="mt-2 text-xs text-accent" role="status">
                    Lecture en cours
                  </p>
                )}
              </Section>
              {out.length > 0 && (
                <Section title="Documents produits" count={out.length} intro="Pièces jointes aux livrables, chiffrages et propositions archivés.">
                  <DocTable docs={out} onRead={setRead} />
                </Section>
              )}
              <SharedFolder docs={docs} />
            </>
          );
        }}
      </Loader>
      {read && <Reader doc={read} onClose={() => setRead(null)} />}
      {edit && <EditDoc doc={edit} onClose={() => setEdit(null)} />}
      {version && <NewVersion doc={version} onClose={() => setVersion(null)} />}
      {paste && <TypedText onClose={() => setPaste(false)} />}
    </Wrap>
  );
}
function DocTable({ docs, onRead, onEdit, onVersion }: { docs: any[]; onRead(d: any): void; onEdit?(d: any): void; onVersion?(d: any): void }) {
  const { base, can } = useAffair(),
    ask = useAsk(),
    get = useDownload(),
    again = useAct((id: string) => api.post(`${base}/documents/${id}/lecture`), { done: 'Lecture relancée' }),
    drop = useAct((id: string) => api.del(`${base}/documents/${id}`), { done: 'Document retiré' });
  return (
    <Scroll>
      <table className="grille min-w-[52rem]">
        <thead>
          <tr>
            <th>Document</th>
            <th>Nature</th>
            <th>Lecture</th>
            <th className="num">Constats tirés</th>
            <th>Version</th>
            <th>Importé</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td>
                <button
                  type="button"
                  className="text-left font-medium hover:text-accent hover:underline disabled:no-underline"
                  disabled={d.parseStatus !== 'lu'}
                  onClick={() => onRead(d)}
                >
                  {d.name}
                </button>
                {d.confidentiality === 'restreinte' && <Lock size={12} className="ml-1 inline text-gris" aria-label="Restreint" />}
                <span className="block text-xs text-gris">
                  {d.fileName}, {fileSize(d.size)}
                </span>
              </td>
              <td>{DOC_KINDS[d.kind as DocKind]}</td>
              <td>
                {d.parseStatus === 'lu' ? (
                  <span>
                    {d.pageCount ? plural(d.pageCount, 'page') : 'Lu'}
                    <span className="block text-xs text-gris">{num(d.charCount)} caractères</span>
                  </span>
                ) : d.parseStatus === 'echec' ? (
                  <span className="text-critique">
                    Illisible<span className="block max-w-64 text-xs">{d.parseError}</span>
                  </span>
                ) : d.parseStatus === 'sans_objet' ? (
                  <span className="text-gris">Non lu</span>
                ) : (
                  <span className="text-accent">En cours</span>
                )}
              </td>
              <td className="num">{d.citations || ''}</td>
              <td className="chiffres">
                {d.versions.length > 1 ? (
                  <Menu
                    small
                    kind="discret"
                    label={`Version ${d.currentVersion}`}
                    icon={History}
                    items={d.versions.map((v: any) => ({
                      label: `Version ${v.version}`,
                      hint: `${v.fileName}, ${formatDay(v.at)}`,
                      icon: Download,
                      run: () => get(`${base}/documents/${d.id}/fichier?version=${v.version}`),
                    }))}
                  />
                ) : (
                  `Version ${d.currentVersion}`
                )}
              </td>
              <td>
                <span className="chiffres">{formatDay(d.createdAt)}</span>
                {d.author && (
                  <span className="block text-xs text-gris">
                    {d.author.firstName} {d.author.lastName}
                  </span>
                )}
              </td>
              <td className="w-px">
                <div className="flex justify-end">
                  <IconButton small icon={Download} label={`Télécharger ${d.name}`} onClick={() => get(`${base}/documents/${d.id}/fichier`)} />
                  {onEdit && (
                    <Menu
                      small
                      kind="discret"
                      label="Actions"
                      items={[
                        { label: 'Modifier la nature ou la diffusion', run: () => onEdit(d) },
                        { label: 'Déposer une nouvelle version', icon: Upload, run: () => onVersion!(d) },
                        { label: 'Relancer la lecture', icon: RefreshCw, run: () => again.mutate(d.id) },
                        can('document.supprimer') && {
                          label: 'Retirer le document',
                          icon: Trash2,
                          danger: true,
                          run: async () => {
                            if (
                              (await ask({
                                title: `Retirer « ${d.name} »`,
                                action: 'Retirer',
                                danger: true,
                                body: d.citations
                                  ? `${plural(d.citations, 'constat')} de l’analyse ${d.citations > 1 ? 'en proviennent' : 'en provient'}. Leur extrait source reste enregistré.`
                                  : 'Le document n’apparaîtra plus dans le dossier.',
                              })) !== null
                            )
                              drop.mutate(d.id);
                          },
                        },
                      ]}
                    />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}
/** Texte du document, passage par passage : ce que l'analyse a réellement lu. */
export function Reader({ doc, onClose, focus }: { doc: { id: string; name: string }; onClose(): void; focus?: string | null }) {
  const { base } = useAffair(),
    q = useApi<any>(`${base}/documents/${doc.id}/passages`),
    [w, set] = useState('');
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      label={doc.name}
      title={
        <>
          <h2>{doc.name}</h2>
          <p className="text-xs text-gris">Texte tel qu’il a été lu</p>
        </>
      }
    >
      <Loader query={q}>
        {(d) => {
          const word = w.trim().toLowerCase(),
            list = word ? d.passages.filter((p: any) => p.text.toLowerCase().includes(word)) : d.passages;
          let page: number | null = -1;
          return (
            <>
              <SearchBox value={w} onChange={set} placeholder="Chercher dans le texte" className="mb-4" />
              {word && <p className="mb-2 text-xs text-gris">{plural(list.length, 'passage')}</p>}
              <div className="space-y-2.5">
                {list.map((p: any) => {
                  const sep = p.page !== page;
                  page = p.page;
                  return (
                    <div
                      key={p.id}
                      ref={
                        focus === p.id
                          ? (el) => {
                              el?.scrollIntoView({ block: 'center' });
                            }
                          : undefined
                      }
                    >
                      {sep && p.page && <p className="chiffres mt-4 mb-1 border-t border-filet pt-1.5 text-xs text-gris">Page {p.page}</p>}
                      <p
                        className={cx(
                          'text-sm leading-6',
                          p.kind === 'titre' && 'pt-1 text-base font-bold',
                          p.kind === 'liste' && 'list-item list-disc ml-5 marker:text-brume',
                          p.kind === 'tableau' && 'rounded-sm bg-fond px-2 py-1 text-xs',
                          focus === p.id && 'rounded-sm bg-attention-fond px-2 py-1',
                        )}
                      >
                        {p.text}
                      </p>
                    </div>
                  );
                })}
              </div>
            </>
          );
        }}
      </Loader>
    </Drawer>
  );
}
function EditDoc({ doc, onClose }: { doc: any; onClose(): void }) {
  const { base } = useAffair(),
    [v, set] = useState({ name: doc.name, kind: doc.kind, confidentiality: doc.confidentiality }),
    act = useAct(() => api.patch(`${base}/documents/${doc.id}`, v), { done: 'Document mis à jour', onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title="Modifier le document"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nom">{(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field label="Nature">
          {(id) => (
            <Select
              id={id}
              value={v.kind}
              onChange={(e) => set({ ...v, kind: e.target.value })}
              options={SOURCES.map((k) => [k, DOC_KINDS[k as DocKind]])}
            />
          )}
        </Field>
        <Field label="Diffusion" hint="Un document restreint reste invisible des contributeurs externes à l’équipe de l’affaire.">
          {(id) => (
            <Select id={id} value={v.confidentiality} onChange={(e) => set({ ...v, confidentiality: e.target.value })} options={CONFIDENTIALITIES} />
          )}
        </Field>
      </div>
    </Modal>
  );
}
function NewVersion({ doc, onClose }: { doc: any; onClose(): void }) {
  const { base } = useAffair(),
    act = useAct(
      (f: File[]) => {
        const b = new FormData();
        b.append('fichiers', f[0]!);
        b.append('documentId', doc.id);
        return api.upload(`${base}/documents`, b);
      },
      { done: 'Nouvelle version enregistrée', onDone: onClose },
    );
  return (
    <Modal open onClose={onClose} title={`Nouvelle version de « ${doc.name} »`}>
      <Notice>
        Les versions précédentes restent téléchargeables. Relancez ensuite l’analyse : les constats déjà revus sont conservés, et ceux dont le client
        a changé la valeur repassent à revoir avec leur ancienne lecture.
      </Notice>
      <div className="mt-4">
        <FileDrop onFiles={(f) => act.mutate(f)} accept={ONE} busy={act.isPending} />
      </div>
    </Modal>
  );
}
/** Demande arrivée sans fichier : elle devient une pièce du dossier, lue et citée comme les autres. */
export const typedFile = (text: string, name = 'Demande du client'): File =>
  new File([text.trim()], `${name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'Demande du client'}.txt`, { type: 'text/plain' });
function TypedText({ onClose }: { onClose(): void }) {
  const { base } = useAffair(),
    [v, set] = useState({ name: 'Demande du client', text: '' }),
    act = useAct(
      () => {
        const b = new FormData();
        b.append('fichiers', typedFile(v.text, v.name));
        b.append('nature', 'echange');
        return api.upload(`${base}/documents`, b);
      },
      { done: 'Texte ajouté au dossier', onDone: onClose },
    );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title="Saisir un texte"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.text.trim().length < 20 || !v.name.trim()} onClick={() => act.mutate()}>
            Ajouter au dossier
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Nom de la pièce">{(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field
          label="Texte"
          hint="Courriel reçu, compte rendu d’appel. Un paragraphe par demande : l’analyse cite chaque phrase dont elle tire un constat."
        >
          {(id) => <Textarea id={id} rows={12} value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
