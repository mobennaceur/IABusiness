import { Building2, Check, Globe, Mail, Pencil, Phone, Plus, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router';
import { formatDay } from '@shared/dates.ts';
import { KNOWLEDGE_KINDS, type KnowledgeKind } from '@shared/domain.ts';
import { pct, withArticle } from '@shared/format.ts';
import { ClientLogo } from '../affair/Affair.tsx';
import { ClientModal } from '../affair/form.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi, useSession } from '../lib/hooks.tsx';
import { axisOf } from '../timeline/Rail.tsx';
import {
  Body,
  Button,
  Empty,
  Fact,
  Field,
  FileDrop,
  IconButton,
  Input,
  Loader,
  Modal,
  Notice,
  PageHeader,
  Scroll,
  SearchBox,
  Section,
  Tag,
} from '../ui/index.tsx';
import { AffairTable } from './Portfolio.tsx';

export const Clients = () => (
  <Routes>
    <Route index element={<List />} />
    <Route path=":id" element={<Client />} />
  </Routes>
);
function List() {
  const { can } = useSession(),
    q = useApi<any[]>('/clients'),
    [w, set] = useState(''),
    [add, setAdd] = useState(false),
    go = useNavigate();
  return (
    <>
      <PageHeader
        title="Clients"
        intro="Référentiel utilisé par les affaires : identité, interlocuteurs, historique et logo validé."
        actions={
          can('client.gerer') && (
            <Button kind="primaire" icon={Plus} onClick={() => setAdd(true)}>
              Créer un client
            </Button>
          )
        }
      >
        <SearchBox value={w} onChange={set} placeholder="Nom, secteur ou ville" className="w-72" />
      </PageHeader>
      <Body>
        <Loader query={q}>
          {(all: any[]) => {
            const rows = all.filter((c) => `${c.name} ${c.sector ?? ''} ${c.city ?? ''}`.toLowerCase().includes(w.trim().toLowerCase()));
            return rows.length ? (
              <Scroll>
                <table className="grille min-w-[44rem]">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Secteur</th>
                      <th>Ville</th>
                      <th className="num">Affaires</th>
                      <th className="num">Gagnées</th>
                      <th>Dernière affaire</th>
                      <th>Logo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.id} className="ouvrable cursor-pointer" onClick={() => go(`/clients/${c.id}`)}>
                        <td>
                          <Link to={`/clients/${c.id}`} className="font-medium hover:text-accent hover:underline">
                            {c.name}
                          </Link>
                          {c.sizeLabel && <span className="block text-xs text-gris">{c.sizeLabel}</span>}
                        </td>
                        <td>{c.sector}</td>
                        <td>{c.city}</td>
                        <td className="num">{c.affairs || ''}</td>
                        <td className="num">{c.decided ? `${c.won} sur ${c.decided}` : ''}</td>
                        <td className="chiffres">{c.lastAffairAt ? formatDay(c.lastAffairAt) : ''}</td>
                        <td>
                          {c.logoStatus === 'valide' ? (
                            <Tag tone="succes">Validé</Tag>
                          ) : c.logoStatus === 'a_valider' ? (
                            <Tag tone="attention">À valider</Tag>
                          ) : (
                            <span className="text-xs text-gris-clair">Absent</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            ) : (
              <Empty icon={Building2} title="Aucun client ne correspond" />
            );
          }}
        </Loader>
      </Body>
      <ClientModal
        open={add}
        onClose={() => setAdd(false)}
        onCreated={(id) => {
          setAdd(false);
          go(`/clients/${id}`);
        }}
      />
    </>
  );
}
function Client() {
  const { id } = useParams(),
    { can } = useSession(),
    q = useApi<any>(`/clients/${id}`),
    [modal, setModal] = useState<null | 'fiche' | 'logo' | 'contact'>(null),
    manage = can('client.gerer'),
    decide = useAct((accept: boolean) => api.post(`/clients/${id}/logo/validation`, { accept }), {
      done: (_r, x) => (x ? 'Logo validé. Il sera utilisé dans les propositions.' : 'Logo retiré'),
    }),
    drop = useAct((k: string) => api.del(`/clients/${id}/contacts/${k}`), { done: 'Contact retiré' });
  return (
    <Loader query={q}>
      {(c) => {
        const decided = c.affairs.filter((a: any) => ['gagnee', 'perdue'].includes(a.outcome)),
          won = decided.filter((a: any) => a.outcome === 'gagnee').length;
        return (
          <>
            <PageHeader
              title={
                <span className="flex items-center gap-3">
                  <ClientLogo client={c} />
                  {c.name}
                </span>
              }
              intro={c.description}
              actions={
                manage && (
                  <>
                    <Button icon={Upload} onClick={() => setModal('logo')}>
                      {c.logoStatus === 'absent' ? 'Ajouter le logo' : 'Remplacer le logo'}
                    </Button>
                    <Button icon={Pencil} onClick={() => setModal('fiche')}>
                      Modifier
                    </Button>
                  </>
                )
              }
            />
            <Body className="space-y-8">
              {c.logoStatus === 'a_valider' && (
                <Notice
                  tone="attention"
                  title="Logo en attente de validation"
                  actions={
                    can('client.logo.valider') && (
                      <>
                        <Button small icon={Check} kind="primaire" onClick={() => decide.mutate(true)}>
                          Valider
                        </Button>
                        <Button small icon={X} onClick={() => decide.mutate(false)}>
                          Retirer
                        </Button>
                      </>
                    )
                  }
                >
                  Provenance déclarée : {c.logoSource}. <PendingLogo id={c.id} name={c.name} />
                </Notice>
              )}
              <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
                <Section title="Affaires" count={c.affairs.length}>
                  {c.affairs.length ? (
                    <AffairTable rows={c.affairs} axis={axisOf(c.affairs)} seePrice={can('chiffrage.voir')} />
                  ) : (
                    <Empty
                      title="Aucune affaire visible avec ce client"
                      action={
                        can('affaire.creer') && (
                          <Button to="/affaires/nouvelle" icon={Plus}>
                            Créer une affaire
                          </Button>
                        )
                      }
                    />
                  )}
                </Section>
                <aside className="space-y-8">
                  <Section title="Fiche">
                    <dl className="grid grid-cols-2 gap-3 border-t border-filet pt-3">
                      <Fact label="Secteur">{c.sector}</Fact>
                      <Fact label="Effectif">{c.sizeLabel}</Fact>
                      <Fact label="Ville">{c.city}</Fact>
                      <Fact label="Taux de réussite">{decided.length ? `${pct(won / decided.length)} sur ${decided.length}` : null}</Fact>
                      {c.website && (
                        <Fact label="Site officiel" className="col-span-2">
                          <a href={c.website} target="_blank" rel="noopener noreferrer" className="lien inline-flex items-center gap-1">
                            <Globe size={13} aria-hidden />
                            {c.website.replace(/^https?:\/\//, '')}
                          </a>
                        </Fact>
                      )}
                    </dl>
                  </Section>
                  <Section
                    title="Interlocuteurs"
                    actions={
                      manage && (
                        <Button small icon={Plus} onClick={() => setModal('contact')}>
                          Ajouter
                        </Button>
                      )
                    }
                  >
                    <ul className="liste">
                      {c.contacts.map((k: any) => (
                        <li key={k.id} className="flex items-start justify-between gap-2 border-b border-filet py-2 text-sm">
                          <div>
                            <p className="font-medium">{k.name}</p>
                            {k.role && <p className="text-xs text-gris">{k.role}</p>}
                            {k.email && (
                              <p className="flex items-center gap-1 text-xs">
                                <Mail size={11} aria-hidden />
                                <a className="lien" href={`mailto:${k.email}`}>
                                  {k.email}
                                </a>
                              </p>
                            )}
                            {k.phone && (
                              <p className="flex items-center gap-1 text-xs">
                                <Phone size={11} aria-hidden />
                                {k.phone}
                              </p>
                            )}
                          </div>
                          {manage && <IconButton small icon={Trash2} label={`Retirer ${k.name}`} onClick={() => drop.mutate(k.id)} />}
                        </li>
                      ))}
                      {!c.contacts.length && <li className="py-2 text-sm text-gris">Aucun interlocuteur enregistré.</li>}
                    </ul>
                  </Section>
                  {c.lessons.length > 0 && (
                    <Section title="Enseignements">
                      <ul className="space-y-2.5 text-sm">
                        {c.lessons.slice(0, 6).map((k: any) => (
                          <li key={k.id}>
                            <span className="block text-xs text-gris">{KNOWLEDGE_KINDS[k.kind as KnowledgeKind]}</span>
                            {k.title}
                          </li>
                        ))}
                      </ul>
                    </Section>
                  )}
                </aside>
              </div>
            </Body>
            {modal === 'fiche' && <ClientModal open client={c} onClose={() => setModal(null)} onCreated={() => setModal(null)} />}
            {modal === 'logo' && <LogoModal id={c.id} name={c.name} website={c.website} onClose={() => setModal(null)} />}
            {modal === 'contact' && <ContactModal id={c.id} onClose={() => setModal(null)} />}
          </>
        );
      }}
    </Loader>
  );
}
function PendingLogo({ id, name }: { id: string; name: string }) {
  const q = useApi<string>(`/clients/${id}/logo#attente`, {
    queryFn: async () => {
      const { blob } = await api.blob(`/clients/${id}/logo`);
      return new Promise<string>((ok) => {
        const r = new FileReader();
        r.onload = () => ok(r.result as string);
        r.readAsDataURL(blob);
      });
    },
  } as any);
  return q.data ? <img src={q.data} alt={`Logo proposé pour ${name}`} className="mt-2 h-14 rounded-sm bg-white p-1.5 ring-1 ring-filet" /> : null;
}
function LogoModal({ id, name, website, onClose }: { id: string; name: string; website: string | null; onClose(): void }) {
  const [source, set] = useState(''),
    [file, setFile] = useState<File | null>(null),
    act = useAct(
      () => {
        const b = new FormData();
        b.append('fichier', file!);
        b.append('source', source);
        return api.upload(`/clients/${id}/logo`, b);
      },
      { done: 'Logo déposé, en attente de validation', onDone: onClose },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Logo ${withArticle(name, 'de')}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={!file || source.trim().length < 5} onClick={() => act.mutate()}>
            Déposer
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-gris">
        Téléchargez le logo depuis une source officielle :{' '}
        {website ? (
          <a href={website} target="_blank" rel="noopener noreferrer" className="lien">
            le site du client
          </a>
        ) : (
          'le site du client'
        )}
        , sa rubrique presse ou la charte qu’il vous a transmise. Il n’apparaît dans les propositions qu’après validation.
      </p>
      <FileDrop accept=".png,.svg,.jpg,.jpeg,.webp" onFiles={(f) => setFile(f[0]!)}>
        {file ? <span className="font-medium text-encre">{file.name}</span> : 'PNG, SVG, JPG ou WEBP, 2 Mo au plus'}
      </FileDrop>
      <Field label="Provenance" className="mt-3" hint="Adresse de la page ou document d’où vient ce fichier.">
        {(x) => <Input id={x} value={source} onChange={(e) => set(e.target.value)} />}
      </Field>
    </Modal>
  );
}
function ContactModal({ id, onClose }: { id: string; onClose(): void }) {
  const [v, set] = useState({ name: '', role: '', email: '', phone: '' }),
    act = useAct(() => api.post(`/clients/${id}/contacts`, { name: v.name, role: v.role || null, email: v.email || null, phone: v.phone || null }), {
      done: 'Interlocuteur ajouté',
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Ajouter un interlocuteur"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 2} onClick={() => act.mutate()}>
            Ajouter
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nom">{(x) => <Input id={x} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field label="Fonction" optional>
          {(x) => <Input id={x} value={v.role} onChange={(e) => set({ ...v, role: e.target.value })} />}
        </Field>
        <Field label="Adresse électronique" optional>
          {(x) => <Input id={x} type="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} />}
        </Field>
        <Field label="Téléphone" optional>
          {(x) => <Input id={x} value={v.phone} onChange={(e) => set({ ...v, phone: e.target.value })} />}
        </Field>
      </div>
    </Modal>
  );
}
