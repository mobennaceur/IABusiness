/** Espace des offres : catalogue publié, offres d'un responsable d'activité, versions à valider. */
import { Check, FileText, FileX2, Layers, Plus } from 'lucide-react';
import { lazy, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router';
import { SERVICE_TYPES, type ServiceType } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { OFFER_VERSION_STATUSES, type OfferVersionStatus } from '@shared/offers.ts';
import { ExportMenu } from '../boards/parts.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import {
  Body,
  Button,
  Count,
  cx,
  Empty,
  Field,
  Filter,
  Input,
  Loader,
  Modal,
  PageHeader,
  Person,
  SearchBox,
  Segmented,
  Select,
  Swatch,
  Tag,
  type Tone,
} from '../ui/index.tsx';

const Sheet = lazy(() => import('./Sheet.tsx').then((m) => ({ default: m.OfferSheet }))),
  Editor = lazy(() => import('./Editor.tsx').then((m) => ({ default: m.OfferEditor })));
export function Offers() {
  return (
    <Routes>
      <Route index element={<Catalogue />} />
      <Route path="nouvelle" element={<Navigate to="/offres?creer=oui" replace />} />
      <Route path=":id" element={<Sheet />} />
      <Route path=":id/edition" element={<Editor />} />
    </Routes>
  );
}
export const VERSION_TONE: Record<OfferVersionStatus, Tone> = {
  brouillon: 'neutre',
  soumise: 'attention',
  publiee: 'succes',
  remplacee: 'neutre',
  refusee: 'critique',
};
type View = 'catalogue' | 'miennes' | 'a_valider' | 'archives';

function Catalogue() {
  const { can, refs } = useSession(),
    [p, set] = useSearchParams(),
    manage = can('offre.gerer', 'offre.gerer.toutes'),
    judge = can('offre.valider'),
    view = (p.get('vue') ?? 'catalogue') as View,
    [f, setF] = useState({ activity: '', type: '', q: '' }),
    [add, setAdd] = useState(p.has('creer')),
    q = useApi<any[]>(`/offres?vue=${view}`),
    wait = useApi<any[]>(judge ? '/offres?vue=a_valider' : null, { staleTime: 30_000 }).data?.length ?? 0;
  const rows = useMemo(
    () =>
      (q.data ?? []).filter((o) => {
        const v = view === 'catalogue' ? (o.live ?? o.open) : (o.open ?? o.live);
        return (
          (!f.activity || o.activityId === f.activity) &&
          (!f.type || (o.live?.serviceTypes ?? []).includes(f.type)) &&
          `${v?.name} ${v?.pitch ?? ''} ${v?.positioning ?? ''} ${(v?.skills ?? []).join(' ')} ${o.reference} ${o.activity}`
            .toLowerCase()
            .includes(f.q.trim().toLowerCase())
        );
      }),
    [q.data, f, view],
  );
  const views: [View, React.ReactNode][] = [
    ['catalogue', 'Catalogue'],
    ...(manage ? [['miennes', 'Mon périmètre'] as [View, string]] : []),
    ...(judge
      ? [
          [
            'a_valider',
            <>
              À valider <Count value={wait} tone="marque" />
            </>,
          ] as [View, React.ReactNode],
        ]
      : []),
    ...(manage || judge ? [['archives', 'Archives'] as [View, string]] : []),
  ];
  return (
    <>
      <PageHeader
        title="Catalogue d’offres"
        intro="Ce que l’entreprise sait vendre, décrit par chaque responsable d’activité. Les agents s’en servent pour comparer, recommander et rédiger, preuves à l’appui."
        actions={
          <>
            <ExportMenu document="offres" />
            {manage && (
              <Button kind="primaire" icon={Plus} onClick={() => setAdd(true)}>
                Créer une offre
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {views.length > 1 && (
            <Segmented<View>
              label="Vue"
              value={view}
              onChange={(v) => set(v === 'catalogue' ? {} : { vue: v }, { replace: true })}
              options={views}
              className="mr-2"
            />
          )}
          <SearchBox value={f.q} onChange={(x) => setF({ ...f, q: x })} placeholder="Nom, compétence, besoin" className="w-60" />
          <Filter
            aria-label="Activité"
            empty="Toutes les activités"
            value={f.activity}
            onChange={(e) => setF({ ...f, activity: e.target.value })}
            options={refs.activities.map((a) => [a.id, a.name] as [string, string])}
          />
          {view === 'catalogue' && (
            <Filter
              aria-label="Type d’offre"
              empty="Tous les types"
              value={f.type}
              onChange={(e) => setF({ ...f, type: e.target.value })}
              options={SERVICE_TYPES}
            />
          )}
          {q.data && <span className="chiffres text-xs text-gris">{plural(rows.length, 'offre')}</span>}
        </div>
      </PageHeader>
      <Body>
        <Loader query={q}>
          {() =>
            rows.length ? (
              <div className="grid items-stretch gap-5 md:grid-cols-2 2xl:grid-cols-3">
                {rows.map((o) => (
                  <Tile key={o.id} o={o} view={view} />
                ))}
              </div>
            ) : (
              <Empty
                icon={Layers}
                title={
                  view === 'a_valider'
                    ? 'Aucune offre à valider'
                    : view === 'archives'
                      ? 'Aucune offre archivée'
                      : q.data!.length
                        ? 'Aucune offre ne correspond'
                        : 'Le catalogue est vide'
                }
                action={
                  !q.data!.length &&
                  manage &&
                  view !== 'a_valider' &&
                  view !== 'archives' && (
                    <Button kind="primaire" icon={Plus} onClick={() => setAdd(true)}>
                      Créer une offre
                    </Button>
                  )
                }
              >
                {q.data!.length
                  ? 'Élargissez la recherche ou retirez un filtre.'
                  : view === 'a_valider'
                    ? 'Une version soumise par un responsable d’activité s’affiche ici, avec ce qui a changé.'
                    : 'Une offre décrit ce que vous savez faire, pour qui, avec quelles preuves. Son PDF de référence est obligatoire pour la publier.'}
              </Empty>
            )
          }
        </Loader>
      </Body>
      {add && manage && (
        <Create
          onClose={() => {
            setAdd(false);
            if (p.has('creer')) set({}, { replace: true });
          }}
        />
      )}
    </>
  );
}
function Tile({ o, view }: { o: any; view: View }) {
  const v = view === 'catalogue' ? (o.live ?? o.open) : (o.open ?? o.live),
    live = o.live,
    edit = o.editable && o.open && o.open.status !== 'soumise';
  return (
    <article
      className={cx('carte relative flex flex-col px-5 pt-4 pb-4 transition-shadow hover:shadow-flottant', o.status === 'archivee' && 'opacity-75')}
    >
      <p className="flex items-center gap-1.5 text-xs text-gris">
        <Swatch color={o.color} />
        {o.activity}
        <span className="chiffres ml-auto">{o.reference}</span>
      </p>
      <h2 className="mt-1.5 text-md leading-snug">
        <Link to={edit && !live ? `/offres/${o.id}/edition` : `/offres/${o.id}`} className="text-accent after:absolute after:inset-0 hover:underline">
          {v.name}
        </Link>
      </h2>
      <p className="mt-1.5 line-clamp-3 text-sm text-gris">{v.pitch || v.positioning || 'Fiche en cours de rédaction.'}</p>
      {v.skills.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {v.skills.slice(0, 4).map((s: string) => (
            <li key={s}>
              <Tag>{s}</Tag>
            </li>
          ))}
          {v.skills.length > 4 && <li className="chiffres self-center text-xs text-gris">+{v.skills.length - 4}</li>}
        </ul>
      )}
      <div className="mt-auto pt-4">
        <p className="mb-3 flex flex-wrap gap-1.5">
          {live && <Tag tone="succes">Version {live.number} publiée</Tag>}
          {o.open && (
            <Tag tone={VERSION_TONE[o.open.status as OfferVersionStatus]}>
              Version {o.open.number} : {OFFER_VERSION_STATUSES[o.open.status as OfferVersionStatus].toLowerCase()}
            </Tag>
          )}
          {o.status === 'archivee' && <Tag>Archivée</Tag>}
        </p>
        <div className="flex items-center justify-between gap-3 border-t border-filet pt-3 text-xs text-gris">
          <Person person={o.owner} small />
          <span className="flex items-center gap-3">
            {live?.pdfName || o.open?.pdf ? (
              <span className="inline-flex items-center gap-1" title={live?.pdfName}>
                <FileText size={13} className="text-critique" aria-hidden />
                PDF{live?.pdfPages ? `, ${live.pdfPages} p.` : ''}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-attention-texte">
                <FileX2 size={13} aria-hidden />
                PDF à déposer
              </span>
            )}
            {o.uses > 0 && (
              <span className="inline-flex items-center gap-1" title={`${plural(o.wins, 'gagnée')}`}>
                <Check size={13} aria-hidden />
                {plural(o.uses, 'affaire')}
              </span>
            )}
          </span>
        </div>
      </div>
    </article>
  );
}
function Create({ onClose }: { onClose(): void }) {
  const { me, refs, can } = useSession(),
    go = useNavigate(),
    all = can('offre.gerer.toutes'),
    own = refs.activities.filter(
      (a) => all || a.leadId === me.id || a.id === me.activityId || refs.divisions.some((d) => d.id === a.divisionId && d.directorId === me.id),
    ),
    [v, set] = useState({ name: '', activityId: own[0]?.id ?? '' }),
    act = useAct(() => api.post<any>('/offres', { activityId: v.activityId, content: { name: v.name.trim() } }), {
      done: 'Offre créée en brouillon',
      onDone: (r) => go(`/offres/${r.id}/edition`),
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Créer une offre"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 3 || !v.activityId} onClick={() => act.mutate()}>
            Créer et rédiger la fiche
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nom de l’offre" hint="Celui que vos commerciaux emploient.">
          {(id) => <Input id={id} value={v.name} maxLength={120} onChange={(e) => set({ ...v, name: e.target.value })} />}
        </Field>
        <Field label="Activité" hint="Son responsable en devient le porteur.">
          {(id) => (
            <Select
              id={id}
              value={v.activityId}
              onChange={(e) => set({ ...v, activityId: e.target.value })}
              options={own.map((a) => [a.id, a.name] as [string, string])}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}
export const typesText = (l: string[]) => l.map((t) => SERVICE_TYPES[t as ServiceType]).join(', ');
