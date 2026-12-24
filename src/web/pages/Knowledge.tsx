/** Base de connaissance : ce que l'entreprise a appris, cherché par le sens, relu avant d'être réutilisé. */
import { Archive, BookOpen, Check, FileUp, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { KNOWLEDGE_KINDS, SERVICE_TYPES, type KnowledgeKind } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { ExportMenu } from '../boards/parts.tsx';
import { api, qs } from '../lib/api.ts';
import { useAct, useApi, useDebounced, useSession } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Card,
  Checkbox,
  Empty,
  Field,
  Filter,
  IconButton,
  Input,
  Loader,
  Modal,
  PageHeader,
  SearchBox,
  Segmented,
  Select,
  Tag,
  TagsInput,
  Textarea,
  type Tone,
} from '../ui/index.tsx';

export const KIND_TONE: Record<KnowledgeKind, Tone> = {
  bonne_pratique: 'succes',
  erreur: 'critique',
  risque: 'attention',
  hypothese: 'info',
  estimation: 'info',
  methode: 'neutre',
  coordination: 'neutre',
  reference: 'neutre',
  facteur_succes: 'succes',
};
type State = 'publie' | 'propose' | 'archive';
export function Knowledge() {
  const { can } = useSession(),
    manage = can('connaissance.gerer'),
    [p, setP] = useSearchParams(),
    [text, setText] = useState(p.get('q') ?? ''),
    word = useDebounced(text.trim(), 300),
    kind = p.get('type') ?? '',
    state = (manage ? (p.get('statut') ?? 'publie') : 'publie') as State,
    q = useApi<any[]>(`/connaissance${qs({ q: state === 'publie' ? word : '', type: kind, statut: state })}`, { placeholderData: (x: any) => x }),
    waiting = useApi<any[]>(manage ? '/connaissance?statut=propose' : null),
    [edit, setEdit] = useState<any>(null),
    [pick, setPick] = useState<string[]>([]),
    set = (k: string, v: string) => {
      setPick([]);
      setP(
        (x) => {
          if (v) x.set(k, v);
          else x.delete(k);
          return x;
        },
        { replace: true },
      );
    };
  const patch = useAct(
    (x: { ids: string[]; status: State }) => Promise.all(x.ids.map((id) => api.patch(`/connaissance/${id}`, { status: x.status }))),
    {
      done: (_r, x) =>
        `${plural(x.ids.length, 'enseignement')} ${{ publie: 'publié', propose: 'à relire', archive: 'archivé' }[x.status]}${x.ids.length > 1 && x.status !== 'propose' ? 's' : ''}`,
      refresh: ['/connaissance'],
      onDone: () => setPick([]),
    },
  );
  const rows = (q.data ?? []).filter((k) => state === 'publie' || !word || `${k.title} ${k.body}`.toLowerCase().includes(word.toLowerCase()));
  return (
    <>
      <PageHeader
        title="Connaissances"
        intro="Enseignements des retours d’expérience, références et réponses types. Les agents s’en servent et citent leur source."
        actions={
          <>
            <ExportMenu document="connaissances" />
            {manage && (
              <>
                <Button icon={FileUp} to="/echanges/importer?nature=documents">
                  Reprendre des réponses passées
                </Button>
                <Button kind="primaire" icon={Plus} onClick={() => setEdit({})}>
                  Ajouter
                </Button>
              </>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox
            value={text}
            onChange={setText}
            placeholder="Décrire une situation : reprise de données, astreinte, bascule de nuit"
            className="w-full max-w-lg"
          />
          <Filter
            aria-label="Nature"
            empty="Toutes les natures"
            value={kind}
            onChange={(e) => set('type', e.target.value)}
            options={KNOWLEDGE_KINDS}
          />
          {manage && (
            <Segmented<State>
              label="État"
              value={state}
              onChange={(v) => set('statut', v === 'publie' ? '' : v)}
              options={[
                ['publie', 'Publiés'],
                [
                  'propose',
                  <>
                    À relire <span className="chiffres">{waiting.data?.length ?? ''}</span>
                  </>,
                ],
                ['archive', 'Archivés'],
              ]}
            />
          )}
        </div>
      </PageHeader>
      <Body>
        <Loader query={q} lines={8}>
          {() =>
            rows.length ? (
              <Card
                as="div"
                title={
                  <span className="text-sm font-normal text-gris">
                    {plural(rows.length, 'enseignement')}
                    {word && state === 'publie' ? ', du plus proche au plus éloigné de votre recherche' : ''}
                  </span>
                }
                actions={
                  state === 'propose' && (
                    <>
                      <Checkbox
                        label="Tout"
                        checked={pick.length === rows.length}
                        onChange={() => setPick(pick.length === rows.length ? [] : rows.map((k) => k.id))}
                      />
                      <Button
                        small
                        icon={Trash2}
                        disabled={!pick.length || patch.isPending}
                        onClick={() => patch.mutate({ ids: pick, status: 'archive' })}
                      >
                        Écarter
                      </Button>
                      <Button
                        small
                        kind="primaire"
                        icon={Check}
                        disabled={!pick.length}
                        busy={patch.isPending}
                        onClick={() => patch.mutate({ ids: pick, status: 'publie' })}
                      >
                        Publier {pick.length || ''}
                      </Button>
                    </>
                  )
                }
              >
                <ul className="liste">
                  {rows.map((k) => (
                    <li key={k.id} className="flex items-start gap-3 border-b border-filet py-3.5 first:pt-1">
                      {state === 'propose' && (
                        <input
                          type="checkbox"
                          aria-label={`Choisir « ${k.title} »`}
                          className="mt-1 size-4 shrink-0"
                          checked={pick.includes(k.id)}
                          onChange={() => setPick(pick.includes(k.id) ? pick.filter((x) => x !== k.id) : [...pick, k.id])}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h2 className="text-sm">{k.title}</h2>
                          <Tag tone={KIND_TONE[k.kind as KnowledgeKind]}>{KNOWLEDGE_KINDS[k.kind as KnowledgeKind]}</Tag>
                          {k.uses > 0 && <span className="chiffres text-xs text-gris">repris sur {plural(k.uses, 'affaire')}</span>}
                        </div>
                        {k.body && k.body.replace(/\.$/, '') !== k.title && <Long text={k.body} />}
                        <p className="mt-1.5 text-xs text-gris">
                          {k.affairId ? (
                            <Link to={`/affaires/${k.affairId}/rex`} className="lien">
                              {k.sourceLabel}
                            </Link>
                          ) : (
                            k.sourceLabel
                          )}
                          {k.context?.sector ? `, ${k.context.sector.toLowerCase()}` : ''}
                          {k.context?.serviceType ? `, ${SERVICE_TYPES[k.context.serviceType as 'mco'].toLowerCase()}` : ''}
                          {k.context?.technologies?.length ? `, ${k.context.technologies.slice(0, 4).join(', ')}` : ''}
                          {k.createdAt ? `. ${formatDay(k.createdAt)}` : ''}
                        </p>
                      </div>
                      {manage && (
                        <span className="flex shrink-0">
                          <IconButton small icon={Pencil} label={`Modifier « ${k.title} »`} onClick={() => setEdit(k)} />
                          {state !== 'propose' && (
                            <IconButton
                              small
                              icon={state === 'archive' ? RotateCcw : Archive}
                              label={state === 'archive' ? `Republier « ${k.title} »` : `Archiver « ${k.title} »`}
                              onClick={() => patch.mutate({ ids: [k.id], status: state === 'archive' ? 'publie' : 'archive' })}
                            />
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              <Empty
                icon={BookOpen}
                title={
                  state === 'propose'
                    ? 'Rien à relire'
                    : word
                      ? 'Aucun enseignement proche'
                      : state === 'archive'
                        ? 'Aucun enseignement archivé'
                        : 'La base est vide'
                }
              >
                {state === 'propose'
                  ? 'Les parties tirées de documents importés et les propositions des agents arrivent ici avant publication.'
                  : word
                    ? 'Essayez avec le besoin, la technologie ou le type d’incident plutôt qu’un nom de client.'
                    : 'Elle se remplit à chaque retour d’expérience validé, ou en reprenant d’anciennes réponses.'}
              </Empty>
            )
          }
        </Loader>
      </Body>
      {edit && <EditModal k={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
/** Un passage repris d'un document peut être long : il s'ouvre à la demande. */
function Long({ text }: { text: string }) {
  const [open, set] = useState(false),
    long = text.length > 320;
  return (
    <p className="mt-1 max-w-[95ch] text-sm leading-6 whitespace-pre-line">
      {open || !long ? text : `${text.slice(0, 280).trimEnd()}… `}
      {long && (
        <button type="button" className="lien text-sm" aria-expanded={open} onClick={() => set(!open)}>
          {open ? ' Réduire' : 'Lire la suite'}
        </button>
      )}
    </p>
  );
}
function EditModal({ k, onClose }: { k: any; onClose(): void }) {
  const [v, set] = useState({
      kind: k.kind ?? 'bonne_pratique',
      title: k.title ?? '',
      body: k.body ?? '',
      sourceLabel: k.sourceLabel ?? '',
      tags: (k.tags ?? []) as string[],
    }),
    act = useAct(
      (publish: boolean) =>
        k.id
          ? api.patch(`/connaissance/${k.id}`, { kind: v.kind, title: v.title.trim(), body: v.body.trim(), ...(publish ? { status: 'publie' } : {}) })
          : api.post('/connaissance', { ...v, title: v.title.trim(), body: v.body.trim() }),
      { done: (_r, p) => (k.id ? (p ? 'Enseignement publié' : 'Enseignement modifié') : 'Enseignement ajouté'), onDone: onClose },
    ),
    ready = v.title.trim().length >= 5 && v.body.trim().length >= 10 && (!!k.id || v.sourceLabel.trim().length >= 3);
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={k.id ? 'Modifier l’enseignement' : 'Ajouter un enseignement'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          {k.status === 'propose' && (
            <Button busy={act.isPending && act.variables === false} disabled={!ready} onClick={() => act.mutate(false)}>
              Enregistrer sans publier
            </Button>
          )}
          <Button kind="primaire" busy={act.isPending} disabled={!ready} onClick={() => act.mutate(k.status === 'propose')}>
            {k.status === 'propose' ? 'Publier' : 'Enregistrer'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nature" className="max-w-xs">
          {(id) => <Select id={id} value={v.kind} onChange={(e) => set({ ...v, kind: e.target.value })} options={KNOWLEDGE_KINDS} />}
        </Field>
        <Field label="Enseignement en une phrase">
          {(id) => <Input id={id} maxLength={140} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} />}
        </Field>
        <Field label="Explication" hint="Le fait, la cause, ce qu’il faut faire autrement.">
          {(id) => <Textarea id={id} rows={8} maxLength={4000} value={v.body} onChange={(e) => set({ ...v, body: e.target.value })} />}
        </Field>
        {!k.id && (
          <>
            <Field label="Source" hint="Projet, atelier ou personne d’où vient l’enseignement.">
              {(id) => <Input id={id} maxLength={160} value={v.sourceLabel} onChange={(e) => set({ ...v, sourceLabel: e.target.value })} />}
            </Field>
            <Field label="Mots-clés" optional>
              {(id) => <TagsInput id={id} value={v.tags} onChange={(tags) => set({ ...v, tags })} />}
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
