/** Rédaction, relecture et historique d'un livrable. Une version soumise ou validée n'est jamais réécrite : la suivante s'ouvre. */
import { Check, CornerDownLeft, ExternalLink, Paperclip, Pencil, Send, Sparkles, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router';
import { formatDateTime, formatDay, formatTime, timeOf } from '@shared/dates.ts';
import { DELIVERABLE_STATUSES, SECTIONS, type DeliverableStatus, type Section as DeckSection } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import { Button, cx, Field, FileDrop, Loader, Modal, Notice, Segmented, Tag, Textarea, useAsk } from '../ui/index.tsx';
import { Markdown } from '../ui/markdown.tsx';
import { useAffair } from './Affair.tsx';
import { OriginTag } from './Brief.tsx';

export const D_TONE: Record<DeliverableStatus, 'neutre' | 'info' | 'attention' | 'succes' | 'critique'> = {
  attendu: 'neutre',
  brouillon: 'info',
  soumis: 'attention',
  valide: 'succes',
  rejete: 'critique',
};
const PAUSE = 2500,
  named = (p: any) => (p ? `${p.firstName} ${p.lastName}` : 'Une autre personne');
type Quit = RefObject<(() => Promise<boolean>) | null>;

export function Deliverable({ id, t, write, onClose }: { id: string; t: any; write: boolean; onClose(): void }) {
  const { base } = useAffair(),
    q = useApi<any>(`${base}/livrables/${id}`),
    quit: Quit = useRef(null);
  return (
    <Modal
      wide={write ? 'large' : true}
      open
      onClose={onClose}
      guard={async () => (await quit.current?.()) ?? true}
      title={q.data?.title ?? 'Livrable'}
    >
      <Loader query={q}>{(d) => <Editor key={d.id} d={d} t={t} write={write} quit={quit} onClose={onClose} />}</Loader>
    </Modal>
  );
}

function Editor({ d, t, write, quit, onClose }: { d: any; t: any; write: boolean; quit: Quit; onClose(): void }) {
  const { base } = useAffair(),
    { me } = useSession(),
    ask = useAsk(),
    last = d.versions[0],
    url = `${base}/livrables/${d.id}`,
    ai = useApi<any>('/ia/etat'),
    area = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'lire' | 'ecrire'>(write && ['attendu', 'brouillon', 'rejete'].includes(d.status) ? 'ecrire' : 'lire'),
    [text, setText] = useState<string>(last?.content ?? ''),
    [origin, setOrigin] = useState<'humain' | 'claude'>(last?.status === 'brouillon' ? last.origin : 'humain'),
    [file, setFile] = useState<{ id: string; name: string } | null>(last?.documentId ? { id: last.documentId, name: last.documentName } : null),
    [shown, setShown] = useState<any>(null),
    [todo, setTodo] = useState<string[]>([]);
  // Ce que le serveur détient déjà : le texte s'enregistre seul tant qu'il s'agit de mon brouillon ; une version soumise ou validée ne s'ouvre à nouveau que sur un geste.
  const [kept, setKept] = useState({ text, file: file?.id ?? null, base: (last?.version ?? 0) as number, at: null as string | null }),
    dirty = mode === 'ecrire' && (text !== kept.text || (file?.id ?? null) !== kept.file),
    quiet = !last || d.status === 'rejete' || (last.status === 'brouillon' && last.author?.id === me.id),
    behind = !!last && last.version > kept.base && last.author?.id !== me.id;
  const put = async (submit: boolean, o: { auto?: boolean; base?: number } = {}) => {
    const sent = { text, file: file?.id ?? null },
      r = await api.post<any>(`${url}/versions`, { content: text, documentId: sent.file, submit, origin, auto: !!o.auto, base: o.base ?? kept.base });
    setKept({ ...sent, base: r.version, at: r.savedAt });
    return r;
  };
  const save = useAct((b: { submit: boolean; base?: number }) => put(b.submit, b), {
      done: (_r, b) => (b.submit ? 'Livrable soumis à validation' : 'Brouillon enregistré'),
      onDone: (_r, b) => {
        if (b.submit) onClose();
      },
    }),
    auto = useAct(() => put(false, { auto: true }), { silent: true, refresh: [url, `${base}/taches`] }),
    decide = useAct((b: { accept: boolean; note?: string }) => api.post(`${url}/decision`, b), {
      done: (_r, b) => (b.accept ? 'Livrable validé' : 'Livrable renvoyé à son auteur'),
      onDone: onClose,
    });
  const attach = useAct(
      (f: File[]) => {
        const b = new FormData();
        b.append('fichiers', f[0]!);
        b.append('nature', 'livrable');
        return api.upload<any[]>(`${base}/documents`, b);
      },
      { onDone: (r) => setFile({ id: r[0]!.id, name: r[0]!.name }) },
    ),
    draft = useAct((instructions: string) => api.post<any>(`${url}/redaction`, { instructions }), {
      done: 'Premier jet reçu. Relisez-le avant de le soumettre.',
      onDone: (r) => {
        setText(r.content);
        setOrigin('claude');
        setTodo(r.toComplete ?? []);
      },
    });
  const alone = dirty && quiet && !behind,
    sending = save.isPending || auto.isPending;
  useEffect(() => {
    if (!alone || sending) return;
    const w = setTimeout(() => auto.mutate(), PAUSE);
    return () => clearTimeout(w);
  }, [text, file?.id, alone, sending]);
  useEffect(() => {
    if (!dirty) return;
    const hold = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', hold);
    return () => window.removeEventListener('beforeunload', hold);
  }, [dirty]);
  quit.current = async () => {
    if (!dirty) return true;
    if (
      alone &&
      (await auto.mutateAsync().then(
        () => true,
        () => false,
      ))
    )
      return true;
    return (
      (await ask({
        title: 'Fermer sans enregistrer',
        action: 'Fermer sans enregistrer',
        danger: true,
        body: 'Votre texte n’est pas enregistré. Annulez pour revenir à la saisie et l’enregistrer en brouillon.',
      })) !== null
    );
  };
  const insert = (x: string) => {
    const a = area.current,
      i = a?.selectionStart ?? text.length,
      j = a?.selectionEnd ?? i,
      before = text.slice(0, i).trimEnd(),
      next = `${before}${before ? '\n\n' : ''}${x.trim()}\n\n`;
    setText(next + text.slice(j).trimStart());
    requestAnimationFrame(() => {
      a?.focus();
      a?.setSelectionRange(next.length, next.length);
    });
  };
  const review = d.status === 'soumis' && t.canValidate && last?.author?.id !== me.id,
    gaps = (text.match(/\[à compléter[^\]]*\]/gi) ?? []).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gris">
        <Tag tone={D_TONE[d.status as 'valide']}>{DELIVERABLE_STATUSES[d.status as 'valide']}</Tag>
        {d.section && <span>Alimente la rubrique « {SECTIONS[d.section as DeckSection]} »</span>}
        {last && (
          <span className="chiffres">
            Version {last.version}, {formatDateTime(last.createdAt)}, {last.author ? named(last.author) : ''}
          </span>
        )}
        {last && <OriginTag origin={last.origin} full />}
      </div>
      {d.status === 'rejete' && last?.decisionNote && (
        <Notice tone="critique" title={`À reprendre, selon ${last.decider ? named(last.decider) : 'le relecteur'}`}>
          {last.decisionNote}
        </Notice>
      )}
      {todo.length > 0 && (
        <Notice tone="attention" title="À compléter dans ce premier jet">
          <ul className="list-disc pl-4">
            {todo.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Notice>
      )}
      {behind && mode === 'ecrire' && (
        <Notice
          tone="attention"
          title={`${named(last.author)} a enregistré la version ${last.version} pendant que vous écriviez`}
          actions={
            <span className="flex flex-wrap gap-2">
              <Button
                small
                onClick={() => {
                  setShown(last);
                  setMode('lire');
                }}
              >
                Lire cette version
              </Button>
              <Button
                small
                kind="primaire"
                busy={save.isPending}
                disabled={!text.trim() && !file}
                onClick={() => save.mutate({ submit: false, base: last.version })}
              >
                Enregistrer la mienne à la suite
              </Button>
            </span>
          }
        >
          Votre texte est toujours là. Il n’est pas encore enregistré.
        </Notice>
      )}
      {mode === 'ecrire' ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="min-w-0 space-y-4">
            {ai.data?.ready && (
              <Button
                small
                icon={Sparkles}
                busy={draft.isPending}
                onClick={async () => {
                  const i = await ask({
                    title: 'Demander un premier jet à Claude',
                    action: 'Rédiger',
                    body: `Claude s’appuie sur les exigences rattachées à ${t.code} et sur la synthèse. Il signale ce qu’il ne sait pas au lieu de l’inventer.${text.trim() ? ' Votre texte actuel sera remplacé dans l’éditeur, pas dans l’historique.' : ''}`,
                    reason: { label: 'Consignes', min: 0 },
                  });
                  if (i !== null) draft.mutate(i);
                }}
              >
                Premier jet par Claude
              </Button>
            )}
            <Field
              label="Contenu"
              hint="Titres avec « ## », listes avec « - » ou « 1. », tableaux avec « | ». « Intitulé : explication » met l’intitulé en avant dans la proposition."
            >
              {(id) => (
                <Textarea
                  id={id}
                  ref={area}
                  rows={18}
                  className="font-sans leading-6"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                  }}
                />
              )}
            </Field>
            {gaps > 0 && <p className="text-sm font-medium text-attention-texte">{plural(gaps, 'passage')} à compléter dans le texte.</p>}
            <div className="flex flex-wrap items-center gap-2">
              {file ? (
                <span className="inline-flex items-center gap-1.5 rounded-sm bg-voile px-2 py-1 text-sm">
                  <Paperclip size={14} aria-hidden />
                  {file.name}
                  <button type="button" className="font-bold" aria-label="Retirer la pièce jointe" onClick={() => setFile(null)}>
                    ×
                  </button>
                </span>
              ) : (
                <div className="min-w-64 flex-1">
                  <FileDrop compact busy={attach.isPending} onFiles={(f) => attach.mutate(f)}>
                    Pièce jointe facultative : schéma, annexe, tableau
                  </FileDrop>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-filet pt-3">
              <span role="status" className={cx('mr-auto text-xs', auto.isError && dirty ? 'text-critique' : 'text-gris')}>
                {auto.isError && dirty
                  ? auto.error.message
                  : auto.isPending
                    ? 'Enregistrement du brouillon'
                    : dirty
                      ? alone
                        ? 'Enregistrement dans un instant'
                        : 'Modifications non enregistrées'
                      : kept.at
                        ? `Brouillon enregistré à ${formatTime(timeOf(kept.at))}`
                        : ''}
              </span>
              {text.trim() && (
                <Button
                  onClick={() => {
                    setShown(null);
                    setMode('lire');
                  }}
                >
                  Aperçu
                </Button>
              )}
              <Button busy={save.isPending} disabled={behind || (!text.trim() && !file)} onClick={() => save.mutate({ submit: false })}>
                Enregistrer le brouillon
              </Button>
              <Button
                kind="primaire"
                icon={Send}
                busy={save.isPending}
                disabled={behind || (!text.trim() && !file)}
                onClick={() => save.mutate({ submit: true })}
              >
                Soumettre à validation
              </Button>
            </div>
          </div>
          <Support url={url} onInsert={insert} />
        </div>
      ) : (
        <>
          <div className="rounded-md bg-fond px-5 py-4">
            {(shown?.content ?? text).trim() ? (
              <Markdown text={shown?.content ?? text} />
            ) : (
              <p className="text-sm text-gris">{file ? 'Le contenu est dans la pièce jointe.' : 'Rien n’est encore rédigé.'}</p>
            )}
          </div>
          {file && (
            <p className="inline-flex items-center gap-1.5 text-sm">
              <Paperclip size={14} aria-hidden />
              <Link to={`${base}/documents`} className="lien">
                {file.name}
              </Link>
              <ExternalLink size={12} aria-hidden />
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-filet pt-3">
            {shown && (
              <Button
                onClick={() => {
                  setShown(null);
                  if (dirtyText(text, file, kept)) setMode('ecrire');
                }}
              >
                {dirtyText(text, file, kept) ? 'Revenir à mon texte' : 'Revenir à la version en cours'}
              </Button>
            )}
            {write && !review && !shown && (
              <Button icon={Pencil} onClick={() => setMode('ecrire')}>
                {['soumis', 'valide'].includes(d.status) ? 'Préparer une nouvelle version' : 'Rédiger'}
              </Button>
            )}
            {review && !shown && (
              <>
                <Button
                  kind="danger"
                  icon={Undo2}
                  onClick={async () => {
                    const note = await ask({
                      title: 'Renvoyer le livrable',
                      action: 'Renvoyer',
                      reason: { label: 'Que faut-il reprendre ?', hint: 'Votre remarque est transmise à l’auteur.' },
                    });
                    if (note) decide.mutate({ accept: false, note });
                  }}
                >
                  Demander une reprise
                </Button>
                <Button kind="primaire" icon={Check} busy={decide.isPending} onClick={() => decide.mutate({ accept: true })}>
                  Valider le livrable
                </Button>
              </>
            )}
          </div>
        </>
      )}
      {d.versions.length > 0 && (
        <details open={d.versions.length > 1 && mode === 'lire'}>
          <summary className="text-sm font-medium text-accent">Historique, {plural(d.versions.length, 'version')}</summary>
          <ul className="liste mt-2">
            {d.versions.map((v: any) => (
              <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-filet py-2 text-sm">
                <button
                  type="button"
                  className={cx('chiffres font-medium hover:text-accent', shown?.id === v.id && 'text-accent')}
                  onClick={() => {
                    setShown(v);
                    setMode('lire');
                  }}
                >
                  Version {v.version}
                </button>
                <Tag tone={D_TONE[v.status as 'valide'] ?? 'neutre'}>{DELIVERABLE_STATUSES[v.status as 'valide'] ?? v.status}</Tag>
                <OriginTag origin={v.origin} />
                <span className="chiffres text-xs text-gris">
                  {formatDay(v.createdAt)}, {v.author ? named(v.author) : ''}
                </span>
                {v.decisionNote && (
                  <span className="basis-full text-xs text-gris">
                    {v.decider ? `${named(v.decider)} : ` : ''}
                    {v.decisionNote}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
const dirtyText = (text: string, file: { id: string } | null, kept: { text: string; file: string | null }) =>
  text !== kept.text || (file?.id ?? null) !== kept.file;

const KIND: Record<string, string> = { reponse: 'Réponse validée', connaissance: 'Enseignement', offre: 'Offre' };
/** Ce que demande le dossier et ce que le cabinet a déjà écrit, sous les yeux pendant la rédaction. */
function Support({ url, onInsert }: { url: string; onInsert(x: string): void }) {
  const { base } = useAffair(),
    q = useApi<any>(`${url}/appuis`),
    [tab, setTab] = useState<'dossier' | 'ecrit'>('dossier');
  return (
    <aside aria-label="Appuis pour rédiger" className="min-w-0 rounded-md bg-fond p-4">
      <Segmented<'dossier' | 'ecrit'>
        label="Appuis"
        value={tab}
        onChange={setTab}
        options={[
          [
            'dossier',
            <>
              Le dossier <span className="chiffres">{q.data?.findings.length ?? ''}</span>
            </>,
          ],
          [
            'ecrit',
            <>
              Déjà écrit <span className="chiffres">{q.data?.written.length ?? ''}</span>
            </>,
          ],
        ]}
      />
      <div className="mt-3 max-h-[30rem] overflow-y-auto pr-1">
        <Loader query={q} lines={5}>
          {(d) =>
            tab === 'dossier' ? (
              d.findings.length ? (
                <ul className="space-y-4">
                  {d.findings.map((f: any) => (
                    <li key={f.id} className="text-sm">
                      <p className="font-medium">
                        <Link to={`${base}/analyse?constat=${f.code}`} className="hover:text-accent">
                          <span className="chiffres text-gris">{f.code}</span> {f.title}
                        </Link>
                      </p>
                      {f.excerpt ? (
                        <blockquote className="mt-1 text-gris">« {f.excerpt} »</blockquote>
                      ) : (
                        <p className="mt-1 text-gris">{f.statement}</p>
                      )}
                      <p className="mt-0.5 text-xs text-gris">
                        {f.reserved
                          ? 'Extrait réservé à l’équipe de l’affaire'
                          : [f.document, f.section, f.page && `page ${f.page}`].filter(Boolean).join(', ') || 'Saisi par l’équipe'}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-gris">Aucune exigence n’est rattachée à cette tâche. Rattachez-les avec « Modifier ».</p>
              )
            ) : d.written.length ? (
              <ul className="space-y-4">
                {d.written.map((h: any) => (
                  <li key={h.id} className="text-sm">
                    <p className="font-medium">{h.title}</p>
                    <p className="text-xs text-gris">
                      {KIND[h.kind]}
                      {h.affair ? `, ${h.affair.reference}` : ''}
                      {h.place ? `, ${h.place}` : ''}
                    </p>
                    <details className="mt-1">
                      <summary className="line-clamp-3 cursor-pointer text-gris">{h.text}</summary>
                      <p className="mt-2 whitespace-pre-wrap">{h.text}</p>
                    </details>
                    <Button small className="mt-1.5" icon={CornerDownLeft} onClick={() => onInsert(h.text)}>
                      Reprendre ce passage
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gris">Aucune réponse, aucun enseignement ni offre ne s’en approche.</p>
            )
          }
        </Loader>
      </div>
      {tab === 'ecrit' && !!q.data?.written.length && (
        <p className="mt-3 text-xs text-gris">
          Un passage repris vient d’un autre contexte : retirez les noms, les chiffres et les engagements qui ne concernent pas ce client.
        </p>
      )}
    </aside>
  );
}
