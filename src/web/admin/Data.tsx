/** Données de l'entreprise : sauvegarde et restauration, conservation, demandes des personnes, destinataires et registre. */
import { Archive, Download, FileUp, RotateCcw, Save, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { fileSize, listFr, num, plural } from '@shared/format.ts';
import { RETENTION, type Retention } from '@shared/privacy.ts';
import { api, wipeLocal } from '../lib/api.ts';
import { useAct, useApi, useDownload, useSession } from '../lib/hooks.tsx';
import {
  Button,
  Card,
  Checkbox,
  Field,
  FileDrop,
  IconButton,
  Input,
  Loader,
  Meter,
  Modal,
  Notice,
  NumberInput,
  Scroll,
  SearchBox,
  Segmented,
  Tag,
  useAsk,
} from '../ui/index.tsx';

type View = 'sauvegarde' | 'conservation' | 'personnes' | 'registre';
export function Data() {
  const [p, set] = useSearchParams(),
    view = (p.get('vue') ?? 'sauvegarde') as View,
    q = useApi<any>(view === 'sauvegarde' ? null : '/admin/confidentialite');
  return (
    <div className="space-y-5">
      <Segmented<View>
        label="Rubrique"
        value={view}
        onChange={(v) => set({ vue: v }, { replace: true })}
        options={[
          ['sauvegarde', 'Sauvegarde'],
          ['conservation', 'Conservation'],
          ['personnes', 'Personnes'],
          ['registre', 'Destinataires et registre'],
        ]}
      />
      {view === 'sauvegarde' ? (
        <Backup />
      ) : (
        <Loader query={q} lines={8}>
          {(d) =>
            view === 'conservation' ? <Keep key={JSON.stringify(d.retention)} d={d} /> : view === 'personnes' ? <People d={d} /> : <Register d={d} />
          }
        </Loader>
      )}
    </div>
  );
}
/** Une archive prête se garde un jour. Elle se construit en tâche de fond : on peut quitter la page. */
function Backup() {
  const { me } = useSession(),
    get = useDownload(),
    ask = useAsk(),
    local = me.host.mode === 'navigateur',
    q = useApi<any[]>('/admin/sauvegardes', {
      refetchInterval: (x: any) => ((x.state.data ?? []).some((t: any) => ['en_attente', 'en_cours'].includes(t.status)) ? 1200 : false),
    }),
    [file, setFile] = useState<File | null>(null);
  const make = useAct(() => api.post<any>('/admin/sauvegardes'), { done: 'Sauvegarde en préparation' }),
    drop = useAct((id: string) => api.del(`/admin/sauvegardes/${id}`), { done: 'Sauvegarde effacée' }),
    rows = (q.data ?? []).filter((t) => t.kind === 'sauvegarde'),
    busy = rows.some((t) => ['en_attente', 'en_cours'].includes(t.status)),
    last = (q.data ?? []).find((t) => t.kind === 'restauration' && t.status !== 'reception');
  // Sur un serveur, le navigateur écrit le fichier directement sur le disque : son poids n'occupe pas la mémoire de la page.
  const fetchIt = (t: any) => {
    if (local) return void get(`/admin/sauvegardes/${t.id}/fichier`);
    const a = document.createElement('a');
    a.href = `/api/admin/sauvegardes/${t.id}/fichier`;
    a.download = t.name;
    a.click();
  };
  return (
    <>
      <Card
        title="Sauvegarde"
        intro="Tout le contenu de votre entreprise dans une archive ZIP : affaires, documents, offres, réglages et journal. Les clés et secrets des connecteurs n’y figurent pas."
        actions={
          <Button kind="primaire" icon={Archive} busy={make.isPending} disabled={busy} onClick={() => make.mutate()}>
            Préparer une sauvegarde
          </Button>
        }
      >
        {rows.length > 0 && (
          <ul className="liste mb-3">
            {rows.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-filet py-3 text-sm">
                <span className="min-w-0 flex-[1_1_16rem]">
                  <span className="font-medium">Sauvegarde du {formatDateTime(t.createdAt)}</span>
                  <span className="block text-xs text-gris">
                    {t.status === 'pret'
                      ? `${fileSize(t.size)}, ${plural(t.stats.affaires ?? 0, 'affaire')}, ${plural(t.stats.fichiers ?? 0, 'fichier')}. Disponible jusqu’au ${formatDateTime(t.expiresAt)}.${t.stats.absents ? ` ${plural(t.stats.absents, 'fichier manquait', 'fichiers manquaient')} dans le stockage.` : ''}`
                      : t.status === 'echec'
                        ? t.error
                        : (t.step ?? 'En attente')}
                  </span>
                  {busyState(t) && <Meter label="Avancement" value={t.progress} />}
                </span>
                {t.status === 'pret' && (
                  <Button small icon={Download} onClick={() => fetchIt(t)}>
                    Télécharger
                  </Button>
                )}
                {t.status === 'echec' && <Tag tone="critique">Échec</Tag>}
                {!busyState(t) && <IconButton small icon={Trash2} label="Effacer cette sauvegarde" onClick={() => drop.mutate(t.id)} />}
              </li>
            ))}
          </ul>
        )}
        <p className="max-w-[80ch] text-xs text-gris">
          Une archive n’est pas chiffrée et contient des données confidentielles : rangez-la en lieu sûr. Elle s’efface d’ici au bout de vingt-quatre
          heures.{local ? '' : ' Elle complète la sauvegarde de la base, faite par l’exploitant du serveur.'}
        </p>
      </Card>
      <Card
        title="Restauration"
        intro="Remplace toutes les données de l’entreprise par celles d’une archive. Son contenu vous est montré avant, et rien n’est modifié si elle est refusée."
      >
        <FileDrop accept=".zip" label="Choisir une sauvegarde" onFiles={(l) => setFile(l[0]!)}>
          Archive .zip produite par Adjugo
        </FileDrop>
        {last && (
          <p className="mt-3 text-sm text-gris">
            {last.status === 'termine'
              ? `Dernière restauration le ${formatDateTime(last.finishedAt)} : ${plural(last.stats.lignes ?? 0, 'ligne')}, ${plural(last.stats.fichiers ?? 0, 'fichier')}.${toRedo(last.stats)}`
              : last.status === 'echec'
                ? `La restauration du ${formatDateTime(last.createdAt)} n’a rien modifié : ${last.error}`
                : 'Une restauration est en cours.'}
          </p>
        )}
      </Card>
      {local && (
        <Card title="Repartir de la démonstration" intro="Efface tout ce que contient ce navigateur et reconstruit le jeu fictif.">
          <Button
            kind="danger"
            icon={RotateCcw}
            onClick={async () => {
              if (
                (await ask({
                  title: 'Effacer et recommencer',
                  action: 'Effacer',
                  danger: true,
                  body: 'Toutes les données de ce navigateur seront effacées et le jeu de démonstration sera reconstruit.',
                })) !== null
              ) {
                await wipeLocal();
                location.reload();
              }
            }}
          >
            Effacer les données locales
          </Button>
        </Card>
      )}
      {file && <Restore file={file} onClose={() => setFile(null)} />}
    </>
  );
}
const busyState = (t: any): boolean => ['en_attente', 'en_cours'].includes(t.status);
/** Ce que la restauration a laissé sans secret, à saisir de nouveau. */
const toRedo = (s: any): string => {
  const r = s?.aReconfigurer ?? {},
    names = [...(r.connecteurs ?? []), ...(r.modeles ?? []), ...(r.annuaire ? ['la connexion unique'] : [])];
  return names.length ? ` À reconfigurer : ${listFr(names)}.` : '';
};
/** Envoi par morceaux, contrôle de l'archive, confirmation, puis suivi jusqu'au bout. */
function Restore({ file, onClose }: { file: File; onClose(): void }) {
  const { me } = useSession(),
    [sent, setSent] = useState(0),
    [id, setId] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null),
    [ready, setReady] = useState(false),
    [go, setGo] = useState(false),
    [name, setName] = useState('');
  useEffect(() => {
    let on = true;
    void (async () => {
      try {
        const t = await api.post<any>('/admin/restaurations', { name: file.name.slice(-200), size: file.size });
        if (!on) return void api.del(`/admin/sauvegardes/${t.id}`).catch(() => {});
        setId(t.id);
        for (let i = 0; i * t.part < file.size; i++) {
          const f = new FormData();
          f.append('morceau', new File([file.slice(i * t.part, (i + 1) * t.part)], 'morceau'));
          // Une coupure passagère ne fait pas recommencer : le même morceau repart, trois fois au plus.
          for (let k = 0; ; k++) {
            if (!on) return;
            try {
              setSent((await api.upload<any>(`/admin/restaurations/${t.id}/morceaux/${i}`, f, 'PUT')).received);
              break;
            } catch (e: any) {
              if (e.status !== 0 || k === 2) throw e;
              await new Promise((ok) => setTimeout(ok, 1500 * (k + 1)));
            }
          }
        }
        if (on) setReady(true);
      } catch (e: any) {
        if (on) setError(e.message);
      }
    })();
    return () => {
      on = false;
    };
  }, [file]);
  const seen = useApi<any>(ready && id && !go ? `/admin/restaurations/${id}/controle` : null, { retry: false }),
    run = useAct(() => api.post(`/admin/restaurations/${id}/lancement`, { confirmation: name }), { silent: true, onDone: () => setGo(true) }),
    state = useApi<any>(go && id ? `/admin/sauvegardes/${id}` : null, { refetchInterval: 1000 }),
    s = state.data,
    over = s?.status === 'termine',
    failed = over ? null : (error ?? (go ? null : seen.error?.message) ?? (s?.status === 'echec' ? s.error : null)),
    c = seen.data;
  const leave = () => {
      if (id && !go) void api.del(`/admin/sauvegardes/${id}`).catch(() => {});
      onClose();
    },
    running = go && !over && !failed;
  return (
    <Modal
      open
      onClose={() => {
        if (over) location.reload();
        else if (!running) leave();
      }}
      title={over ? 'Données restaurées' : 'Restaurer une sauvegarde'}
      footer={
        over ? (
          <Button kind="primaire" onClick={() => location.reload()}>
            Reprendre
          </Button>
        ) : (
          <>
            <Button disabled={running} onClick={leave}>
              {failed ? 'Fermer' : 'Annuler'}
            </Button>
            {!failed && (
              <Button
                kind="danger"
                icon={FileUp}
                busy={run.isPending || running}
                disabled={!c || !!c.blocked || name.trim() !== me.tenant.name}
                onClick={() => run.mutate()}
              >
                Remplacer mes données
              </Button>
            )}
          </>
        )
      }
    >
      {failed ? (
        <Notice tone="critique" title="Rien n’a été modifié">
          {failed}
        </Notice>
      ) : over ? (
        <p className="text-sm">
          {plural(s.stats.lignes, 'ligne')} et {plural(s.stats.fichiers, 'fichier')} repris. Les autres personnes doivent se reconnecter, et les clés
          d’API sont à recréer.{toRedo(s.stats)}
        </p>
      ) : go ? (
        <div className="space-y-2 text-sm">
          <Meter label="Avancement" value={s?.progress ?? 0} />
          <p>{s?.step ?? 'En attente'}</p>
          <p className="text-gris">Les écritures sont suspendues pour toute l’entreprise pendant le remplacement.</p>
        </div>
      ) : !c ? (
        <div className="space-y-2 text-sm">
          <Meter label="Envoi" value={(sent / file.size) * 100} />
          <p className="chiffres">{ready ? 'Lecture de l’archive' : `${fileSize(sent)} sur ${fileSize(file.size)}`}</p>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <p>
            Sauvegarde de <b>{c.firm}</b>, faite le {formatDateTime(c.at)}
            {c.author ? ` par ${c.author}` : ''}.
          </p>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {(
              [
                ['Affaires', c.affairs],
                ['Fichiers', c.files],
                ['Comptes', c.accounts],
                ['Licences', c.seats],
              ] as const
            ).map(([l, n]) => (
              <div key={l}>
                <dt className="text-xs text-gris">{l}</dt>
                <dd className="chiffres text-base font-bold">{num(n, 0)}</dd>
              </div>
            ))}
          </dl>
          {c.blocked ? (
            <Notice tone="critique" title="Cette archive ne peut pas être restaurée">
              {c.blocked}
            </Notice>
          ) : (
            <>
              {!c.keepsMe && (
                <Notice tone="attention" title="Votre compte n’y figure pas">
                  Vous serez déconnecté. Administrateurs de cette archive : {listFr(c.admins.slice(0, 4).map((a: any) => `${a.name} (${a.email})`))}.
                  Leur mot de passe d’alors s’applique.
                </Notice>
              )}
              {c.seats > c.seatsNow && (
                <Notice tone="attention">
                  Le nombre de licences passe de {c.seatsNow} à {c.seats}. Les nouvelles se facturent au prorata.
                </Notice>
              )}
              <p>
                Tout le contenu actuel est remplacé. Le journal, lui, continue. Préparez d’abord une sauvegarde si vous voulez pouvoir revenir en
                arrière.
              </p>
              <Field label={`Recopiez « ${me.tenant.name} »`} error={run.error?.message}>
                {(k) => <Input id={k} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}
              </Field>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
function Keep({ d }: { d: any }) {
  const [v, set] = useState<Retention>(d.retention),
    [pick, setPick] = useState<string[]>([]),
    [sure, setSure] = useState<string | null>(null),
    save = useAct(() => api.put('/admin/reglages/conservation', v), { done: 'Durées enregistrées' }),
    sweep = useAct(() => api.post<any>('/admin/confidentialite/menage'), {
      done: (r) => (r.erased ? plural(r.erased, 'trace effacée', 'traces effacées') : 'Rien n’était arrivé à échéance'),
    }),
    drop = useAct(() => api.post<any>('/admin/confidentialite/affaires', { ids: pick, confirmation: sure }), {
      done: (r) => plural(r.deleted, 'affaire supprimée', 'affaires supprimées'),
      onDone: () => {
        setPick([]);
        setSure(null);
      },
    }),
    erase = useAct((ids: string[]) => api.post<any>('/consultants/effacement', { ids }), {
      done: (r) => plural(r.deleted + r.masked, 'profil effacé', 'profils effacés'),
    }),
    ask = useAsk();
  return (
    <>
      <Card
        title="Durées de conservation"
        actions={
          <Button
            kind="primaire"
            icon={Save}
            busy={save.isPending}
            disabled={JSON.stringify(v) === JSON.stringify(d.retention)}
            onClick={() => save.mutate()}
          >
            Enregistrer
          </Button>
        }
        intro="Les traces techniques s’effacent seules. Une affaire ou un profil ne disparaît que si une personne le décide."
      >
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {(Object.keys(RETENTION) as (keyof Retention)[]).map((k) => (
            <Field key={k} label={`${RETENTION[k].label}, en ${RETENTION[k].unit}`} hint={`${RETENTION[k].help}.`}>
              {(id) => <NumberInput id={id} className="w-32" min={6} value={v[k]} onValue={(n) => set({ ...v, [k]: n ?? v[k] })} />}
            </Field>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-filet pt-4">
          <Button small busy={sweep.isPending} onClick={() => sweep.mutate()}>
            Effacer maintenant les traces échues
          </Button>
          <span className="text-xs text-gris">
            {d.swept ? `Dernier passage le ${formatDay(d.swept.le, 'plein')}.` : 'Aucun passage pour l’instant.'}
          </span>
        </div>
      </Card>
      <Card
        title="Affaires au terme de leur conservation"
        count={d.due.affairs.length || undefined}
        actions={
          pick.length > 0 && (
            <Button small kind="danger" icon={Trash2} onClick={() => setSure('')}>
              Supprimer {pick.length}
            </Button>
          )
        }
      >
        {d.due.affairs.length ? (
          <ul className="liste">
            {d.due.affairs.map((a: any) => (
              <li key={a.id} className="border-b border-filet py-3">
                <Checkbox
                  checked={pick.includes(a.id)}
                  onChange={() => setPick(pick.includes(a.id) ? pick.filter((x) => x !== a.id) : [...pick, a.id])}
                  label={<span className="font-medium">{a.name}</span>}
                  hint={[a.client, a.reference, `close le ${formatDay(a.closedAt)}`].filter(Boolean).join(', ')}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gris">Aucune affaire close depuis plus de {d.retention.affairesMois} mois.</p>
        )}
      </Card>
      <Card title="Profils du vivier sans mise à jour" count={d.due.consultants.length || undefined}>
        {d.due.consultants.length ? (
          <ul className="liste">
            {d.due.consultants.map((k: any) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-filet py-2.5 text-sm">
                <span>
                  <span className="font-medium">
                    {k.firstName} {k.lastName}
                  </span>
                  <span className="block text-xs text-gris">
                    {k.title}, mis à jour le {formatDay(k.updatedAt)}
                  </span>
                </span>
                <Button
                  small
                  icon={UserX}
                  onClick={async () => {
                    if (
                      (await ask({
                        title: `Effacer ${k.firstName} ${k.lastName}`,
                        action: 'Effacer',
                        danger: true,
                        body: 'Le profil et ses expériences sont supprimés du vivier. Si une mission passée l’avait retenu, il y reste sans identité.',
                      })) !== null
                    )
                      erase.mutate([k.id]);
                  }}
                >
                  Effacer
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gris">Tous les profils ont été mis à jour depuis moins de {d.retention.vivierMois} mois.</p>
        )}
      </Card>
      {sure !== null && (
        <Modal
          open
          onClose={() => setSure(null)}
          title={`Supprimer ${plural(pick.length, 'affaire')}`}
          footer={
            <>
              <Button onClick={() => setSure(null)}>Annuler</Button>
              <Button kind="danger" busy={drop.isPending} disabled={sure.trim().toUpperCase() !== 'SUPPRIMER'} onClick={() => drop.mutate()}>
                Supprimer définitivement
              </Button>
            </>
          }
        >
          <p className="mb-4 text-sm">
            Dossiers, analyses, tâches, chiffrages et propositions sont effacés, fichiers compris. Le journal garde la référence de l’affaire et le
            nom de la personne qui l’a supprimée. Les enseignements publiés restent dans la base de connaissance.
          </p>
          <Field label="Écrivez SUPPRIMER">
            {(id) => <Input id={id} autoComplete="off" value={sure} onChange={(e) => setSure(e.target.value)} />}
          </Field>
        </Modal>
      )}
    </>
  );
}
function People({ d }: { d: any }) {
  const [w, setW] = useState(''),
    get = useDownload(),
    { me, can } = useSession(),
    [who, setWho] = useState<any>(null),
    [name, setName] = useState(''),
    act = useAct(() => api.post(`/admin/utilisateurs/${who.id}/anonymisation`, { confirmation: name }), {
      done: 'Compte anonymisé',
      silent: true,
      onDone: () => {
        setWho(null);
        setName('');
      },
    }),
    rows = d.people.filter((u: any) => `${u.firstName} ${u.lastName} ${u.email}`.toLowerCase().includes(w.toLowerCase()));
  return (
    <>
      <Card
        title="Demandes d’accès et d’effacement"
        intro="L’export réunit tout ce qui se rapporte à une personne : compte, compétences, tâches, contributions, décisions, sessions et journal. L’anonymisation retire son identité et garde son travail."
        actions={<SearchBox value={w} onChange={setW} placeholder="Nom ou courriel" className="w-60" />}
      >
        <Scroll>
          <table className="grille min-w-[40rem]">
            <thead>
              <tr>
                <th>Personne</th>
                <th>Compte</th>
                <th className="w-64" />
              </tr>
            </thead>
            <tbody>
              {rows.map((u: any) => (
                <tr key={u.id}>
                  <td data-titre className="font-medium">
                    {u.firstName} {u.lastName}
                    <span className="block text-xs font-normal text-gris">{u.email}</span>
                  </td>
                  <td>{u.active ? <Tag tone="succes">Actif</Tag> : <Tag>Fermé</Tag>}</td>
                  <td className="text-right">
                    <span className="inline-flex gap-1.5">
                      <Button small icon={Download} onClick={() => void get(`/admin/utilisateurs/${u.id}/donnees`)}>
                        Exporter
                      </Button>
                      <Button
                        small
                        icon={UserX}
                        disabled={u.active || u.id === me.id}
                        title={u.active ? 'Désactivez d’abord ce compte' : undefined}
                        onClick={() => setWho(u)}
                      >
                        Anonymiser
                      </Button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      </Card>
      {can('admin.utilisateurs') && (
        <p className="px-1 text-sm text-gris">
          Un compte se désactive depuis{' '}
          <a className="lien" href="#/administration/utilisateurs">
            Utilisateurs
          </a>
          . Chaque personne peut aussi télécharger ses propres données depuis son profil.
        </p>
      )}
      {who && (
        <Modal
          open
          onClose={() => setWho(null)}
          title={`Anonymiser ${who.firstName} ${who.lastName}`}
          footer={
            <>
              <Button onClick={() => setWho(null)}>Annuler</Button>
              <Button
                kind="danger"
                busy={act.isPending}
                disabled={name.trim().toLowerCase() !== who.lastName.toLowerCase()}
                onClick={() => act.mutate()}
              >
                Anonymiser
              </Button>
            </>
          }
        >
          <p className="mb-4 text-sm">
            Nom, adresse, téléphone, photo, compétences, sessions et notifications sont effacés. Ses contributions restent, signées « Ancien
            collaborateur ». Le journal, qui ne peut pas être modifié, garde le nom inscrit au moment des faits. Cette opération ne s’annule pas.
          </p>
          <Field label={`Recopiez « ${who.lastName} »`} error={act.error?.message}>
            {(id) => <Input id={id} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
        </Modal>
      )}
    </>
  );
}
function Register({ d }: { d: any }) {
  return (
    <>
      <Card title="À qui des données sont transmises" intro="Liste tirée des réglages en vigueur : modèles d’IA, connecteurs et serveur d’envoi.">
        {d.recipients.length ? (
          <ul className="liste">
            {d.recipients.map((r: any, i: number) => (
              <li key={i} className="border-b border-filet py-3 text-sm">
                <p className="font-medium">
                  {r.name}
                  <span className="font-normal text-gris">, {r.role}</span>
                </p>
                <p className="text-gris">{r.what}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-sm">
            <ShieldCheck size={17} className="shrink-0 text-succes" aria-hidden />
            Aucune donnée ne sort de cette installation.
          </p>
        )}
      </Card>
      <Card
        title="Registre des traitements"
        intro="Modèle à compléter par votre délégué à la protection des données. Les bases légales sont des propositions ; les durées suivent vos réglages."
      >
        <ul className="liste">
          {d.register.map((r: any) => (
            <li key={r.key} className="border-b border-filet py-4 first:pt-1">
              <h3>{r.name}</h3>
              <dl className="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                {[
                  ['Finalité', r.purpose],
                  ['Base légale proposée', r.basis],
                  ['Personnes concernées', r.people],
                  ['Données', r.data],
                  ['Conservation', r.keep],
                  [
                    'Destinataires',
                    listFr([
                      'Services internes habilités',
                      ...(r.key === 'ia' ? d.recipients.filter((x: any) => x.role === 'Modèle d’IA').map((x: any) => x.name) : []),
                    ]),
                  ],
                ].map(([l, t]) => (
                  <div key={l}>
                    <dt className="text-xs text-gris">{l}</dt>
                    <dd>{t}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
