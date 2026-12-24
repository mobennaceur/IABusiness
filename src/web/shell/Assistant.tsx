import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, History, Loader2, Plus, SendHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { formatDateTime } from '@shared/dates.ts';
import { listFr } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useApi, useSession } from '../lib/hooks.tsx';
import { Button, cx, Drawer, IconButton, Notice, Tag } from '../ui/index.tsx';
import { Markdown } from '../ui/markdown.tsx';

interface Message {
  id: string;
  role: 'personne' | 'assistant';
  content: string;
  sources?: any[];
  steps?: { label: string; ok: boolean }[];
  links?: { label: string; to: string }[];
  engine?: string;
  checks?: string[];
  note?: string | null;
}
/** Où mène une source citée, quand la personne peut l'ouvrir. */
export const sourceLink = (s: any): string | null =>
  s.kind === 'offre'
    ? '/offres'
    : s.kind === 'connaissance'
      ? '/connaissances'
      : s.kind === 'consultant'
        ? '/staffing'
        : !s.affairId
          ? null
          : s.kind === 'document'
            ? `/affaires/${s.affairId}/documents`
            : s.kind === 'exigence'
              ? `/affaires/${s.affairId}/analyse`
              : s.kind === 'calcul'
                ? `/affaires/${s.affairId}/indicateurs`
                : `/affaires/${s.affairId}/taches`;
export const SourceList = ({ sources, from = 1 }: { sources: any[]; from?: number }) => (
  <ol className="space-y-1.5 text-xs">
    {sources.map((s, i) => {
      const to = sourceLink(s),
        body = (
          <>
            <span className="font-medium text-encre">{s.label}</span>
            {[s.place, s.page && `p. ${s.page}`].filter(Boolean).length > 0 && (
              <span className="text-gris">, {[s.place, s.page && `p. ${s.page}`].filter(Boolean).join(', ')}</span>
            )}
            {s.excerpt && <span className="mt-0.5 line-clamp-2 block text-gris">{s.excerpt}</span>}
          </>
        );
      return (
        <li key={i} className="flex gap-2">
          <span className="chiffres mt-px flex size-[1.125rem] shrink-0 items-center justify-center rounded-full bg-voile text-2xs font-medium text-accent">
            {from + i}
          </span>
          {to ? (
            <Link to={to} className="min-w-0 hover:text-accent">
              {body}
            </Link>
          ) : (
            <span className="min-w-0">{body}</span>
          )}
        </li>
      );
    })}
  </ol>
);

/** Assistant contextuel : il sait sur quelle affaire on se trouve et répond dans la limite des droits de la personne. */
export function Assistant() {
  const { can, has, me } = useSession(),
    where = useLocation(),
    q = useQueryClient(),
    [open, set] = useState(false),
    affairId = where.pathname.match(/^\/affaires\/(aff_\w+)/)?.[1] ?? null,
    [thread, setThread] = useState<string | null>(null),
    [list, setList] = useState<Message[]>([]),
    [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [past, setPast] = useState(false),
    end = useRef<HTMLDivElement>(null),
    field = useRef<HTMLTextAreaElement>(null);
  const state = useApi<any>(open ? `/assistant${affairId ? `?affaire=${affairId}` : ''}` : null);
  useEffect(() => {
    if (list.length) end.current?.scrollIntoView({ block: 'end' });
  }, [list, busy]);
  useEffect(() => {
    if (open && !past) setTimeout(() => field.current?.focus(), 60);
  }, [open, past]);
  if (!has('agents') || !can('agent.utiliser')) return null;
  const ask = async (question: string) => {
    const said = question.trim();
    if (said.length < 2 || busy) return;
    setText('');
    setPast(false);
    setList((l) => [...l, { id: `q${l.length}`, role: 'personne', content: said }]);
    setBusy(true);
    try {
      const r = await api.post<any>('/assistant/messages', { question: said, threadId: thread, affairId });
      setThread(r.threadId);
      setList((l) => [...l, { id: `r${l.length}`, role: 'assistant', ...r }]);
      void q.invalidateQueries({ predicate: (x) => /^\/(assistant|agents|affaires\/[^/]+\/agents)/.test(String(x.queryKey[0])) });
    } catch (e: any) {
      setList((l) => [...l, { id: `r${l.length}`, role: 'assistant', content: `La question n’a pas abouti. ${e.message}` }]);
    }
    setBusy(false);
  };
  const reopen = async (id: string) => {
      const t = await api.get<any>(`/assistant/conversations/${id}`);
      setThread(id);
      setList(t.messages);
      setPast(false);
    },
    fresh = () => {
      setThread(null);
      setList([]);
      setPast(false);
    };
  return (
    <>
      <button
        type="button"
        onClick={() => set(true)}
        aria-label="Ouvrir l’assistant"
        title="Assistant"
        className="sans-impression fixed right-5 bottom-5 z-30 flex size-12 items-center justify-center rounded-full bg-marque text-white shadow-flottant transition-colors hover:bg-marque-fonce"
      >
        <Sparkles size={21} strokeWidth={1.9} aria-hidden />
      </button>
      <Drawer
        open={open}
        onClose={() => set(false)}
        label="Assistant"
        title={
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-full bg-marque text-white">
              <Sparkles size={17} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg">Assistant</h2>
              <p className="truncate text-xs text-gris">
                {state.data
                  ? state.data.model
                    ? `Modèle ${state.data.model}`
                    : 'Recherche et calculs de l’application, sans modèle de langage'
                  : ' '}
              </p>
            </div>
            <IconButton icon={Plus} label="Nouvelle conversation" small onClick={fresh} />
            <IconButton
              icon={past ? ChevronDown : History}
              label={past ? 'Revenir à la conversation' : 'Conversations précédentes'}
              small
              aria-pressed={past}
              onClick={() => setPast(!past)}
            />
          </div>
        }
        footer={
          <form
            className="flex w-full items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
          >
            <textarea
              ref={field}
              rows={2}
              aria-label="Votre question"
              placeholder={affairId ? 'Posez une question sur cette affaire' : 'Posez une question sur vos affaires, vos offres ou vos connaissances'}
              className="champ min-h-0 flex-1 resize-none py-2"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void ask(text);
                }
              }}
            />
            <Button kind="primaire" type="submit" icon={SendHorizontal} disabled={text.trim().length < 2} busy={busy}>
              Envoyer
            </Button>
          </form>
        }
      >
        {past ? (
          <ul className="divide-y divide-filet">
            {(state.data?.threads ?? []).map((t: any) => (
              <li key={t.id} className="flex items-center gap-2 py-1">
                <button type="button" onClick={() => void reopen(t.id)} className="min-w-0 flex-1 rounded-sm px-2 py-2 text-left hover:bg-fond">
                  <span className="block truncate text-sm font-medium">{t.title}</span>
                  <span className="chiffres block text-xs text-gris">
                    {formatDateTime(t.updatedAt)}
                    {t.reference ? `, ${t.reference}` : ''}
                  </span>
                </button>
                <IconButton
                  icon={Trash2}
                  label="Supprimer la conversation"
                  small
                  onClick={async () => {
                    await api.del(`/assistant/conversations/${t.id}`);
                    if (t.id === thread) fresh();
                    void state.refetch();
                  }}
                />
              </li>
            ))}
            {!state.data?.threads?.length && <li className="py-3 text-sm text-gris">Aucune conversation enregistrée.</li>}
          </ul>
        ) : (
          <div className="space-y-5 py-1">
            {!list.length && (
              <div className="space-y-4">
                <p className="text-sm text-gris">
                  Bonjour {me.firstName}. Je lis les mêmes données que vous, ni plus ni moins, et je cite mes sources.{' '}
                  {affairId ? 'Vos questions portent sur l’affaire ouverte.' : ''}
                </p>
                <div className="flex flex-col items-start gap-2">
                  {(state.data?.suggestions ?? []).map((s: string) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void ask(s)}
                      className="rounded-md bg-voile px-3.5 py-2 text-left text-sm text-accent hover:bg-[#e2eafb]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                {state.data && !state.data.model && (
                  <Notice title="Aucun modèle de langage n’est relié">
                    {state.data.reason} Les réponses viennent de la recherche documentaire et des calculs de l’application. Un administrateur peut
                    relier un modèle dans Administration, Modèles d’IA.
                  </Notice>
                )}
              </div>
            )}
            {list.map((m) =>
              m.role === 'personne' ? (
                <div key={m.id} className="ml-auto w-fit max-w-[85%] rounded-md bg-accent px-3.5 py-2 text-sm whitespace-pre-line text-white">
                  {m.content}
                </div>
              ) : (
                <div key={m.id} className="space-y-3">
                  <Markdown text={m.content} />
                  {!!m.links?.length && (
                    <div className="flex flex-wrap gap-2">
                      {m.links.map((l) => (
                        <Button key={l.to} small to={l.to} onClick={() => set(false)}>
                          {l.label}
                        </Button>
                      ))}
                    </div>
                  )}
                  {!!m.sources?.length && (
                    <details className="rounded-md bg-fond px-3.5 py-2.5" open={m.sources.length < 4}>
                      <summary className="text-xs font-medium">Sources ({m.sources.length})</summary>
                      <div className="mt-2.5">
                        <SourceList sources={m.sources} />
                      </div>
                    </details>
                  )}
                  {!!m.steps?.length && (
                    <details className="text-xs text-gris">
                      <summary>Ce que j’ai consulté</summary>
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                        {m.steps.map((s, i) => (
                          <li key={i} className={cx(!s.ok && 'text-attention-texte')}>
                            {s.label}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {!!m.checks?.length && (
                    <Notice tone="attention" title="À vérifier">
                      Aucune lecture faite pour cette réponse ne confirme : {listFr(m.checks)}.
                    </Notice>
                  )}
                  {m.note && m.engine === 'regles' && state.data?.model && (
                    <p className="text-xs text-gris">{m.note} La réponse vient de la recherche et des calculs de l’application.</p>
                  )}
                  {m.engine && (
                    <Tag tone={m.engine === 'regles' ? 'neutre' : 'info'}>
                      {m.engine === 'regles' ? 'Recherche et calculs de l’application' : `Rédigé par ${m.engine}`}
                    </Tag>
                  )}
                </div>
              ),
            )}
            {busy && (
              <p role="status" className="flex items-center gap-2 text-sm text-gris">
                <Loader2 size={15} className="animate-[tourner_800ms_linear_infinite]" aria-hidden />
                Lecture des données
              </p>
            )}
            <div ref={end} />
          </div>
        )}
      </Drawer>
    </>
  );
}
