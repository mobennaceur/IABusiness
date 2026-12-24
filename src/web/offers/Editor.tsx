/** Rédaction d'une version d'offre. Elle s'enregistre au fil de la saisie ; rien ne sort du brouillon avant la validation d'une seconde personne. */
import { ArrowDown, ArrowUp, Check, FileText, Paperclip, Plus, Send, Trash2, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { formatTime, timeOf } from '@shared/dates.ts';
import { SERVICE_TYPES } from '@shared/domain.ts';
import { fileSize, plural } from '@shared/format.ts';
import { completeness, missingForReview, OFFER_FIELDS, type OfferCase, type OfferContent, type OfferField, type Section2 } from '@shared/offers.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Card,
  Checkbox,
  cx,
  Field,
  FileDrop,
  IconButton,
  Input,
  Loader,
  Meter,
  Modal,
  Notice,
  NumberInput,
  PageHeader,
  TagsInput,
  Textarea,
  useAsk,
} from '../ui/index.tsx';
import { PdfDrawer } from '../ui/pdf.tsx';

const KEYS = Object.keys(OFFER_FIELDS) as OfferField[];
const GROUPS: [string, string, OfferField[]][] = [
  ['Présentation', 'Ce que l’offre fait et comment un commercial la présente.', ['name', 'positioning', 'pitch']],
  ['Le client', 'Ces rubriques servent à reconnaître l’offre dans un cahier des charges.', ['problems', 'needs', 'serviceTypes', 'sectors']],
  ['La prestation', 'Ce qui est vendu, dans quel ordre, et ce que le client reçoit.', ['services', 'structure', 'method', 'deliverables']],
  ['Les preuves', 'Ce qui permet d’affirmer que vous savez le faire.', ['skills', 'expertises', 'strengths', 'cases']],
];
/** Ne part que ce qui est complet : une rubrique sans titre reste à l'écran et le dit. */
const clean = (v: OfferContent): OfferContent => ({
  ...v,
  structure: v.structure.filter((x) => x.title.trim()),
  method: v.method.filter((x) => x.title.trim()),
  services: v.services.filter((x) => x.title.trim()),
  cases: v.cases.filter((x) => x.title.trim()),
});

export function OfferEditor() {
  const { id = '' } = useParams(),
    q = useApi<any>(`/offres/${id}`, { refetchOnWindowFocus: false });
  return (
    <Loader page query={q} lines={10}>
      {(o) => {
        const open = o.versions.find((v: any) => ['brouillon', 'refusee'].includes(v.status));
        return o.editable && open ? (
          <Form key={open.id} o={o} v={open} refetch={async () => (await q.refetch()).data} />
        ) : (
          <Navigate to={`/offres/${id}`} replace />
        );
      }}
    </Loader>
  );
}
function Form({ o, v: open, refetch }: { o: any; v: any; refetch(): Promise<any> }) {
  const go = useNavigate(),
    ask = useAsk(),
    [v, setV] = useState<OfferContent>(() => Object.fromEntries(KEYS.map((k) => [k, open[k]])) as unknown as OfferContent),
    [note, setNote] = useState<string>(open.number > 1 ? (open.note ?? '') : (open.note ?? '')),
    [send, setSend] = useState(false),
    [pdf, setPdf] = useState(false);
  const [state, setState] = useState<{ s: 'a_jour' | 'attente' | 'erreur'; at?: string; error?: string }>({ s: 'a_jour' }),
    seen = useRef<string>(open.updatedAt),
    latest = useRef(v),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    busy = useRef<Promise<boolean> | null>(null);
  const save = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (busy.current) await busy.current;
    const run = (async () => {
      try {
        const r = await api.patch<any>(`/offres/${o.id}/brouillon`, { ...clean(latest.current), seen: seen.current });
        seen.current = r.updatedAt;
        setState({ s: 'a_jour', at: r.updatedAt });
        return true;
      } catch (e: any) {
        setState({ s: 'erreur', error: e.message });
        return false;
      }
    })();
    busy.current = run;
    const ok = await run;
    busy.current = null;
    return ok;
  }, [o.id]);
  const put = <K extends OfferField>(k: K, x: OfferContent[K]) => {
    const next = { ...latest.current, [k]: x };
    latest.current = next;
    setV(next);
    setState((s) => ({ ...s, s: 'attente' }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1000);
  };
  // Quitter la page pendant l'attente n'efface rien : ce qui restait part tout de suite.
  useEffect(
    () => () => {
      if (timer.current) void save();
    },
    [save],
  );
  const fresh = async () => {
    const d = await refetch(),
      mine = d?.versions.find((x: any) => x.id === open.id);
    if (mine) seen.current = mine.updatedAt;
  };
  const drop = useAct(
    async (f: File) => {
      if (timer.current) await save();
      const b = new FormData();
      b.append('fichier', f);
      return api.upload<any>(`/offres/${o.id}/brouillon/pdf`, b, 'PUT');
    },
    { done: (r) => r.warning ?? `PDF lu, ${plural(r.pages, 'page')}`, refresh: ['/offres?'], onDone: () => void fresh() },
  );
  const attach = useAct(
      (f: File) => {
        const b = new FormData();
        b.append('fichier', f);
        return api.upload(`/offres/${o.id}/brouillon/fichiers`, b);
      },
      { done: 'Document joint', onDone: () => void fresh() },
    ),
    detach = useAct((f: string) => api.del(`/offres/${o.id}/brouillon/fichiers/${f}`), { done: 'Document retiré', onDone: () => void fresh() });
  const quit = useAct(() => api.del(`/offres/${o.id}/brouillon`), {
      done: open.number === 1 ? 'Offre supprimée' : 'Version abandonnée',
      onDone: () => go(open.number === 1 ? '/offres?vue=miennes' : `/offres/${o.id}`),
    }),
    submit = useAct(() => api.post(`/offres/${o.id}/soumission`, { note: note.trim() || undefined }), {
      done: 'Version soumise à validation',
      onDone: () => go(`/offres/${o.id}`),
    });
  const ready = clean(v),
    missing = missingForReview(ready, open.pdf),
    done = completeness(ready, open.pdf);
  return (
    <>
      <PageHeader
        back={
          <>
            <Link to="/offres" className="lien">
              Catalogue d’offres
            </Link>
          </>
        }
        title={v.name || 'Offre sans nom'}
        intro={
          <span role="status" className={cx(state.s === 'erreur' && 'text-critique')}>
            Version {open.number}.{' '}
            {state.s === 'attente'
              ? 'Enregistrement'
              : state.s === 'erreur'
                ? 'Non enregistrée'
                : state.at
                  ? `Enregistrée à ${formatTime(timeOf(state.at))}`
                  : 'Brouillon'}
          </span>
        }
        actions={
          <>
            <Button to={`/offres/${o.id}`}>Voir la fiche</Button>
            <Button
              kind="danger"
              icon={Trash2}
              onClick={async () => {
                if (
                  (await ask({
                    title: open.number === 1 ? 'Supprimer cette offre' : `Abandonner la version ${open.number}`,
                    action: open.number === 1 ? 'Supprimer' : 'Abandonner',
                    danger: true,
                    body:
                      open.number === 1
                        ? 'Elle n’a jamais été publiée : la fiche et son PDF sont effacés.'
                        : 'Vos modifications sont effacées. La version publiée reste en service.',
                  })) !== null
                ) {
                  if (timer.current) {
                    clearTimeout(timer.current);
                    timer.current = null;
                  }
                  quit.mutate();
                }
              }}
            >
              {open.number === 1 ? 'Supprimer' : 'Abandonner'}
            </Button>
            <Button
              kind="primaire"
              icon={Send}
              onClick={async () => {
                if (!timer.current && state.s !== 'erreur' ? true : await save()) setSend(true);
              }}
            >
              Soumettre
            </Button>
          </>
        }
      />
      <Body>
        {state.s === 'erreur' && (
          <Notice
            tone="critique"
            title="Les dernières modifications ne sont pas enregistrées"
            actions={
              <Button small onClick={() => void save()}>
                Réessayer
              </Button>
            }
          >
            {state.error}
          </Notice>
        )}
        {open.status === 'refusee' && (
          <Notice tone="attention" title="À corriger avant de soumettre de nouveau">
            {open.decisionNote}
          </Notice>
        )}
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="space-y-5">
            {GROUPS.map(([title, help, keys]) => (
              <Card key={title} title={title} intro={help}>
                <div className="space-y-6">
                  {keys.map((k) => (
                    <div key={k} id={`champ-${k}`} className="scroll-mt-4">
                      <Entry k={k} v={v} put={put} />
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
          <aside className="space-y-5 xl:sticky xl:top-4">
            <Card title="PDF de référence" className={cx(!open.pdf && 'ring-1 ring-attention')}>
              <p className="mb-3 text-sm text-gris">
                Obligatoire pour publier. Les agents le lisent en entier et citent la page qui répond à une exigence.
              </p>
              {open.pdf && (
                <button
                  type="button"
                  onClick={() => setPdf(true)}
                  className="mb-3 flex w-full items-center gap-3 rounded-md bg-fond px-3 py-2.5 text-left hover:bg-voile"
                >
                  <FileText size={24} strokeWidth={1.5} className="shrink-0 text-critique" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{open.pdfName}</span>
                    <span className="chiffres block text-xs text-gris">
                      {plural(open.pdfPages ?? 0, 'page')}, {fileSize(open.pdfSize)}
                    </span>
                  </span>
                </button>
              )}
              {open.pdfError && (
                <Notice tone="attention" className="mb-3">
                  {open.pdfError}
                </Notice>
              )}
              <FileDrop
                compact
                accept=".pdf"
                busy={drop.isPending}
                label={open.pdf ? 'Remplacer le PDF' : 'Déposer le PDF'}
                onFiles={(f) => drop.mutate(f[0]!)}
              >
                40 Mo au plus
              </FileDrop>
            </Card>
            <Card title="Avant de soumettre">
              <p className="flex justify-between text-sm">
                <span>Fiche remplie</span>
                <b className="chiffres">{done} %</b>
              </p>
              <Meter value={done} className="mt-1.5" />
              {missing.length ? (
                <ul className="mt-4 space-y-2 text-sm">
                  {missing.map((m) => {
                    const k = KEYS.find((x) => m.startsWith(OFFER_FIELDS[x].label.toLowerCase()));
                    return (
                      <li key={m} className="flex items-start gap-2">
                        <TriangleAlert size={15} className="mt-0.5 shrink-0 text-attention" aria-hidden />
                        <button
                          type="button"
                          className="text-left hover:text-accent"
                          onClick={() => k && document.getElementById(`champ-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                        >
                          Il manque {m}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-4 flex items-center gap-2 text-sm text-succes">
                  <Check size={16} strokeWidth={2.4} aria-hidden />
                  Tout ce qui est exigé est présent.
                </p>
              )}
            </Card>
            <Card title="Documents complémentaires" count={open.files.length || undefined}>
              {open.files.length > 0 && (
                <ul className="mb-3 space-y-1">
                  {open.files.map((f: any) => (
                    <li key={f.id} className="flex items-center gap-2 text-sm">
                      <Paperclip size={14} className="shrink-0 text-gris" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{f.name}</span>
                      <span className="text-xs text-gris">{fileSize(f.size)}</span>
                      <IconButton small icon={X} label={`Retirer ${f.name}`} onClick={() => detach.mutate(f.id)} />
                    </li>
                  ))}
                </ul>
              )}
              <FileDrop
                compact
                accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg"
                busy={attach.isPending}
                label="Joindre un document"
                onFiles={(f) => attach.mutate(f[0]!)}
              >
                Plaquette, modèle, annexe technique
              </FileDrop>
            </Card>
          </aside>
        </div>
      </Body>
      {pdf && <PdfDrawer target={{ path: `/offres/${o.id}/versions/${open.id}/pdf`, title: open.pdfName }} onClose={() => setPdf(false)} />}
      {send && (
        <Modal
          open
          onClose={() => setSend(false)}
          title="Soumettre à validation"
          footer={
            <>
              <Button onClick={() => setSend(false)}>{missing.length ? 'Compléter la fiche' : 'Annuler'}</Button>
              {!missing.length && (
                <Button kind="primaire" icon={Send} busy={submit.isPending} onClick={() => submit.mutate()}>
                  Soumettre la version {open.number}
                </Button>
              )}
            </>
          }
        >
          {missing.length ? (
            <>
              <p className="text-sm">La version ne peut pas encore être soumise. Il manque :</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm marker:text-brume">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="mb-4 text-sm text-gris">
                Une autre personne la relit et la publie. Les affaires et les agents ne s’en servent qu’ensuite.
              </p>
              <Field label={open.number > 1 ? 'Ce qui change' : 'Message au valideur'} optional>
                {(id) => <Textarea id={id} rows={3} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
function Entry({ k, v, put }: { k: OfferField; v: OfferContent; put<K extends OfferField>(k: K, x: OfferContent[K]): void }) {
  const s = OFFER_FIELDS[k],
    hint = (
      <>
        {s.help}
        {s.need && s.kind === 'texte' ? ` ${(v[k] as string).trim().length} caractères, ${s.need} au moins.` : ''}
      </>
    );
  if (s.kind === 'types')
    return (
      <div>
        <p className="mb-1 text-sm font-medium">{s.label}</p>
        <p className="mb-2 text-xs text-gris">{s.help}</p>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {Object.entries(SERVICE_TYPES).map(([t, l]) => (
            <Checkbox
              key={t}
              label={l}
              checked={v.serviceTypes.includes(t)}
              onChange={() => put('serviceTypes', v.serviceTypes.includes(t) ? v.serviceTypes.filter((x) => x !== t) : [...v.serviceTypes, t])}
            />
          ))}
        </div>
      </div>
    );
  if (s.kind === 'sections')
    return <Sections label={s.label} help={s.help} list={v[k] as Section2[]} set={(l) => put(k as 'method', l)} numbered={k === 'method'} />;
  if (s.kind === 'cas') return <Cases list={v.cases} set={(l) => put('cases', l)} />;
  return (
    <Field label={s.label} hint={hint} optional={!s.need}>
      {(id) =>
        s.kind === 'ligne' ? (
          <Input id={id} value={v[k] as string} maxLength={120} onChange={(e) => put(k as 'name', e.target.value)} />
        ) : s.kind === 'texte' ? (
          <Textarea id={id} rows={k === 'positioning' ? 6 : 3} value={v[k] as string} onChange={(e) => put(k as 'pitch', e.target.value)} />
        ) : ['skills', 'expertises', 'sectors'].includes(k) ? (
          <TagsInput id={id} value={v[k] as string[]} placeholder="Ajouter, puis Entrée" onChange={(l) => put(k as 'skills', l)} />
        ) : (
          <Lines id={id} value={v[k] as string[]} onChange={(l) => put(k as 'needs', l)} />
        )
      }
    </Field>
  );
}
/** Une idée par ligne. Les lignes vides se gardent à l'écran, et ne partent pas. */
function Lines({ id, value, onChange }: { id: string; value: string[]; onChange(l: string[]): void }) {
  const [text, set] = useState(value.join('\n'));
  return (
    <Textarea
      id={id}
      rows={Math.max(3, Math.min(10, text.split('\n').length + 1))}
      value={text}
      onChange={(e) => {
        set(e.target.value);
        onChange(
          e.target.value
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}
const move = <T,>(l: T[], i: number, d: number): T[] => {
  const n = [...l],
    [x] = n.splice(i, 1);
  n.splice(i + d, 0, x!);
  return n;
};
function Sections({
  label,
  help,
  list,
  set,
  numbered,
}: {
  label: string;
  help: string;
  list: Section2[];
  set(l: Section2[]): void;
  numbered?: boolean;
}) {
  return (
    <div>
      <p className="mb-1 text-sm font-medium">{label}</p>
      <p className="mb-2.5 text-xs text-gris">{help}</p>
      <ol className="space-y-2.5">
        {list.map((x, i) => (
          <li key={i} className="flex items-start gap-2 rounded-md bg-fond p-3">
            {numbered && (
              <span className="chiffres mt-2 flex size-5 shrink-0 items-center justify-center rounded-full bg-voile text-2xs font-bold text-accent">
                {i + 1}
              </span>
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <Input
                aria-label="Titre"
                placeholder="Titre"
                value={x.title}
                maxLength={160}
                onChange={(e) => set(list.map((y, k) => (k === i ? { ...y, title: e.target.value } : y)))}
              />
              {x.text.trim() && !x.title.trim() && (
                <p className="text-xs text-attention-texte">Donnez un titre : sans lui, ce passage n’est pas enregistré.</p>
              )}
              <Textarea
                aria-label="Contenu"
                rows={2}
                className="min-h-0"
                value={x.text}
                onChange={(e) => set(list.map((y, k) => (k === i ? { ...y, text: e.target.value } : y)))}
              />
            </div>
            <div className="flex flex-col">
              <IconButton small icon={ArrowUp} label="Monter" disabled={!i} onClick={() => set(move(list, i, -1))} />
              <IconButton small icon={ArrowDown} label="Descendre" disabled={i === list.length - 1} onClick={() => set(move(list, i, 1))} />
              <IconButton small icon={X} label="Retirer" onClick={() => set(list.filter((_, k) => k !== i))} />
            </div>
          </li>
        ))}
      </ol>
      <Button small icon={Plus} className="mt-2.5" onClick={() => set([...list, { title: '', text: '' }])}>
        {numbered ? 'Ajouter une étape' : 'Ajouter une rubrique'}
      </Button>
    </div>
  );
}
function Cases({ list, set }: { list: OfferCase[]; set(l: OfferCase[]): void }) {
  const put = (i: number, x: Partial<OfferCase>) => set(list.map((y, k) => (k === i ? { ...y, ...x } : y)));
  return (
    <div>
      <p className="mb-1 text-sm font-medium">
        {OFFER_FIELDS.cases.label} <span className="font-normal text-gris">(facultatif)</span>
      </p>
      <p className="mb-2.5 text-xs text-gris">{OFFER_FIELDS.cases.help} Une référence non citable reste utilisée sans nommer le client.</p>
      <ul className="space-y-2.5">
        {list.map((x, i) => (
          <li key={i} className="rounded-md bg-fond p-3">
            <div className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem]">
                <Input
                  aria-label="Intitulé de la référence"
                  placeholder="Intitulé"
                  maxLength={160}
                  value={x.title}
                  onChange={(e) => put(i, { title: e.target.value })}
                />
                <Input
                  aria-label="Client"
                  placeholder="Client"
                  value={x.client ?? ''}
                  onChange={(e) => put(i, { client: e.target.value || undefined })}
                />
                <NumberInput
                  aria-label="Année"
                  placeholder="Année"
                  value={x.year ?? null}
                  onValue={(n) => put(i, { year: n === null ? null : Math.round(n) })}
                />
                <Textarea
                  aria-label="Contexte"
                  placeholder="Contexte et ce qui a été fait"
                  rows={2}
                  className="min-h-0 sm:col-span-3"
                  value={x.context}
                  onChange={(e) => put(i, { context: e.target.value })}
                />
                <Textarea
                  aria-label="Résultat"
                  placeholder="Résultat obtenu, chiffré si possible"
                  rows={2}
                  className="min-h-0 sm:col-span-3"
                  value={x.result ?? ''}
                  onChange={(e) => put(i, { result: e.target.value || undefined })}
                />
              </div>
              <IconButton small icon={X} label="Retirer la référence" onClick={() => set(list.filter((_, k) => k !== i))} />
            </div>
            <Checkbox
              className="mt-2"
              checked={x.citable}
              onChange={(e) => put(i, { citable: e.target.checked })}
              label="Le client accepte d’être cité"
            />
          </li>
        ))}
      </ul>
      <Button small icon={Plus} className="mt-2.5" onClick={() => set([...list, { title: '', context: '', citable: false }])}>
        Ajouter une référence
      </Button>
    </div>
  );
}
