/** Mon profil : ce que les autres voient de moi, ma disponibilité, la sécurité de mon compte et mes courriels. */
import { Camera, Download, KeyRound, LogOut, MonitorSmartphone, Save, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { formatDateTime, formatDay, today } from '@shared/dates.ts';
import { MAIL_RHYTHMS, MAIL_TOPICS, mailChoice, type MailRhythm, type MailTopic } from '@shared/letters.ts';
import { PERMISSION_GROUPS, PERMISSIONS, type Permission } from '@shared/permissions.ts';
import { PRESENCES, type PresenceStatus } from '@shared/saas.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDownload, useSession } from '../lib/hooks.tsx';
import { device } from '../lib/device.ts';
import { SecondFactorSteps } from '../entry/SecondFactor.tsx';
import {
  Avatar,
  Body,
  Button,
  Card,
  Checkbox,
  Fact,
  Field,
  Input,
  Loader,
  Modal,
  Notice,
  PageHeader,
  Segmented,
  Select,
  TabsNav,
  Tag,
} from '../ui/index.tsx';

const TABS = [
  { to: '/profil', label: 'Profil', end: true },
  { to: '/profil/securite', label: 'Sécurité' },
  { to: '/profil/courriels', label: 'Courriels' },
  { to: '/profil/droits', label: 'Mes droits' },
];
export function Profile() {
  const at = useParams()['*'] ?? '';
  return (
    <>
      <PageHeader title="Mon profil">
        <TabsNav items={TABS} label="Mon profil" />
      </PageHeader>
      <Body className="max-w-5xl space-y-5">
        {at === 'securite' ? (
          <Security />
        ) : at === 'courriels' ? (
          <Mails />
        ) : at === 'droits' ? (
          <Rights />
        ) : (
          <>
            <Identity />
            <Presence />
            <MyData />
          </>
        )}
      </Body>
    </>
  );
}
/** Une photo prise au téléphone pèse plusieurs mégaoctets : elle est recadrée au carré et réduite avant l'envoi. */
async function square(f: File): Promise<File> {
  const img = await createImageBitmap(f),
    side = Math.min(img.width, img.height),
    size = Math.min(512, side),
    c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) throw new Error('Cette image ne peut pas être préparée.');
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}
function Identity() {
  const { me } = useSession(),
    pick = useRef<HTMLInputElement>(null),
    [phone, setPhone] = useState(me.phone ?? ''),
    send = useAct(
      async (f: File) => {
        let img: File;
        try {
          img = await square(f);
        } catch {
          throw new Error('Image illisible : PNG, JPEG ou WebP attendu.');
        }
        const b = new FormData();
        b.append('fichier', img);
        return api.upload('/moi/photo', b);
      },
      { done: 'Photo enregistrée', refresh: [/.*/] },
    ),
    drop = useAct(() => api.del('/moi/photo'), { done: 'Photo retirée', refresh: [/.*/] }),
    save = useAct(() => api.patch('/moi', { phone: phone.trim() || null }), { done: 'Coordonnées enregistrées' });
  return (
    <Card title="Identité" intro="Le nom, la fonction et le rattachement se modifient par un administrateur.">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
        <div className="flex items-center gap-4">
          <Avatar person={{ ...me, roles: me.roles.map((r) => r.key) }} size="xl" presence />
          <div className="space-y-2">
            <input
              ref={pick}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Choisir une photo"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) send.mutate(f);
                e.target.value = '';
              }}
            />
            <Button small icon={Camera} busy={send.isPending} onClick={() => pick.current?.click()}>
              {me.photo ? 'Changer la photo' : 'Ajouter une photo'}
            </Button>
            {me.photo ? (
              <Button small kind="discret" icon={Trash2} busy={drop.isPending} onClick={() => drop.mutate()}>
                Retirer
              </Button>
            ) : (
              <p className="max-w-[22ch] text-xs text-gris">Sans photo, vos initiales sont affichées.</p>
            )}
          </div>
        </div>
        <dl className="grid min-w-0 flex-[1_1_20rem] grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <Fact label="Nom">
            {me.firstName} {me.lastName}
          </Fact>
          <Fact label="Fonction">{me.jobTitle}</Fact>
          <Fact label="Adresse" className="max-sm:col-span-2">
            <span className="wrap-anywhere">
              {me.email.split('@')[0]}
              <wbr />@{me.email.split('@')[1]}
            </span>
          </Fact>
          <Fact label="Division">{me.division}</Fact>
          <Fact label="Activité">{me.activity}</Fact>
          <Fact label="Dernière connexion">{me.lastLoginAt ? formatDateTime(me.lastLoginAt) : null}</Fact>
        </dl>
      </div>
      <form
        className="mt-6 flex max-w-md items-end gap-2 border-t border-filet pt-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Téléphone" optional className="flex-1">
          {(id) => <Input id={id} type="tel" autoComplete="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />}
        </Field>
        <Button type="submit" icon={Save} busy={save.isPending} disabled={phone === (me.phone ?? '')}>
          Enregistrer
        </Button>
      </form>
    </Card>
  );
}
function Presence() {
  const { me } = useSession(),
    start = { presence: me.presence, presenceNote: me.presenceNote ?? '', awayFrom: me.awayFrom ?? '', awayUntil: me.awayUntil ?? '' },
    [v, set] = useState(start),
    away = v.presence === 'absent',
    changed = JSON.stringify(v) !== JSON.stringify(start);
  const save = useAct(
    () =>
      api.patch('/moi', {
        presence: v.presence,
        presenceNote: v.presenceNote.trim() || null,
        awayFrom: away ? v.awayFrom || today() : null,
        awayUntil: away ? v.awayUntil || null : null,
      }),
    { done: 'Disponibilité enregistrée', refresh: [/.*/] },
  );
  return (
    <Card title="Disponibilité" intro="Visible de toute l’équipe. Une absence datée entre dans le calcul de charge et dans le calendrier.">
      <div className="space-y-4">
        <Segmented<PresenceStatus>
          label="Disponibilité"
          value={v.presence}
          onChange={(presence) => set({ ...v, presence })}
          options={Object.entries(PRESENCES) as [PresenceStatus, string][]}
        />
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem_11rem]">
          <Field label="Précision" optional>
            {(id) => (
              <Input
                id={id}
                maxLength={140}
                placeholder={away ? 'Congés, formation' : 'En soutenance jusqu’à 16 h'}
                value={v.presenceNote}
                onChange={(e) => set({ ...v, presenceNote: e.target.value })}
              />
            )}
          </Field>
          {away && (
            <>
              <Field label="Du">
                {(id) => <Input id={id} type="date" value={v.awayFrom || today()} onChange={(e) => set({ ...v, awayFrom: e.target.value })} />}
              </Field>
              <Field label="Au inclus">
                {(id) => (
                  <Input
                    id={id}
                    type="date"
                    min={v.awayFrom || today()}
                    value={v.awayUntil}
                    onChange={(e) => set({ ...v, awayUntil: e.target.value })}
                  />
                )}
              </Field>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button kind="primaire" icon={Save} busy={save.isPending} disabled={!changed} onClick={() => save.mutate()}>
            Enregistrer
          </Button>
          {away && !v.awayUntil && <span className="text-sm text-gris">Sans date de retour, l’absence dure jusqu’à ce que vous la leviez.</span>}
          {me.presence === 'absent' && me.awayUntil && !changed && (
            <span className="text-sm text-gris">Retour après le {formatDay(me.awayUntil, 'plein')}.</span>
          )}
        </div>
      </div>
    </Card>
  );
}

function MyData() {
  const get = useDownload();
  return (
    <Card title="Mes données" intro="Compte, compétences, tâches, contributions, décisions, sessions et journal, dans un fichier JSON.">
      <Button icon={Download} onClick={() => void get('/moi/donnees')}>
        Télécharger mes données
      </Button>
    </Card>
  );
}

/* ---------- Sécurité ---------- */
function Security() {
  const { me } = useSession(),
    sessions = useApi<any[]>('/moi/sessions'),
    go = useNavigate(),
    [v, set] = useState({ current: '', next: '', again: '' }),
    [open, setOpen] = useState(false),
    [off, setOff] = useState(false);
  const change = useAct(() => api.put('/moi/mot-de-passe', { current: v.current, next: v.next }), {
      done: 'Mot de passe changé, autres sessions fermées',
      onDone: () => set({ current: '', next: '', again: '' }),
    }),
    close = useAct((k: string) => api.del(`/moi/sessions/${k}`), { done: 'Session fermée' });
  if (me.host.demo)
    return (
      <Notice
        title="Sécurité du compte"
        actions={
          <Button small onClick={() => go('/aide')}>
            Ouvrir l’aide
          </Button>
        }
      >
        Les comptes de démonstration n’ont ni mot de passe ni double authentification : on y entre en choisissant un nom. Sur une installation réelle,
        cette page sert à changer son mot de passe, à activer un second facteur et à fermer ses sessions.
      </Notice>
    );
  return (
    <>
      <Card title="Mot de passe" intro="Douze caractères au moins. Le changer ferme vos autres sessions.">
        <form
          className="grid gap-4 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            change.mutate();
          }}
        >
          <Field label="Mot de passe actuel">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="current-password"
                required
                value={v.current}
                onChange={(e) => set({ ...v, current: e.target.value })}
              />
            )}
          </Field>
          <Field label="Nouveau mot de passe" error={v.next && v.next.length < 12 ? `${12 - v.next.length} caractères de plus` : null}>
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={v.next}
                onChange={(e) => set({ ...v, next: e.target.value })}
              />
            )}
          </Field>
          <Field label="Confirmation" error={v.again && v.again !== v.next ? 'Les deux saisies diffèrent' : null}>
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                required
                value={v.again}
                onChange={(e) => set({ ...v, again: e.target.value })}
              />
            )}
          </Field>
          <div className="sm:col-span-3">
            <Button
              type="submit"
              kind="primaire"
              icon={KeyRound}
              busy={change.isPending}
              disabled={!v.current || v.next.length < 12 || v.next !== v.again}
            >
              Changer le mot de passe
            </Button>
          </div>
        </form>
      </Card>
      <Card
        title="Double authentification"
        actions={<Tag tone={me.secondFactor ? 'succes' : 'attention'}>{me.secondFactor ? 'Active' : 'Inactive'}</Tag>}
      >
        <p className="mb-4 max-w-[80ch] text-sm text-gris">
          Après le mot de passe, un code à six chiffres est demandé. Il vient d’une application comme Microsoft Authenticator, Google Authenticator ou
          1Password.
        </p>
        {me.secondFactor && me.factorImposed ? (
          <p className="text-sm text-gris">
            Votre entreprise l’impose. Pour changer de téléphone, demandez une réinitialisation à votre administrateur.
          </p>
        ) : me.secondFactor ? (
          <Button icon={ShieldOff} onClick={() => setOff(true)}>
            Retirer
          </Button>
        ) : (
          <Button kind="primaire" icon={ShieldCheck} onClick={() => setOpen(true)}>
            Activer
          </Button>
        )}
      </Card>
      <Card title="Sessions ouvertes" intro="Fermez toute session que vous ne reconnaissez pas, puis changez votre mot de passe.">
        <Loader query={sessions} lines={3}>
          {(rows: any[]) => (
            <ul className="liste">
              {rows.map((s) => (
                <li key={s.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-filet py-3 text-sm">
                  <MonitorSmartphone size={18} className="shrink-0 text-gris" aria-hidden />
                  <span className="min-w-0 flex-[1_1_16rem]">
                    <span className="font-medium">{device(s.userAgent)}</span>
                    {s.current && (
                      <Tag tone="succes" className="ml-2">
                        Cette session
                      </Tag>
                    )}
                    <span className="block text-xs text-gris">
                      Ouverte le {formatDateTime(s.createdAt)}
                      {s.ip ? `, depuis ${s.ip}` : ''}. Dernière activité le {formatDateTime(s.lastSeenAt)}.
                    </span>
                  </span>
                  {!s.current && (
                    <Button small icon={LogOut} onClick={() => close.mutate(s.key)}>
                      Fermer
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Loader>
      </Card>
      {open && <SecondFactor onClose={() => setOpen(false)} />}
      {off && <RemoveFactor onClose={() => setOff(false)} />}
    </>
  );
}
const SecondFactor = ({ onClose }: { onClose(): void }) => (
  <Modal open onClose={onClose} title="Activer la double authentification">
    <SecondFactorSteps onDone={onClose} onCancel={onClose} cancel="Annuler" />
  </Modal>
);
function RemoveFactor({ onClose }: { onClose(): void }) {
  const [password, set] = useState(''),
    act = useAct(() => api.del('/moi/second-facteur', { password }), { done: 'Double authentification retirée', silent: true, onDone: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title="Retirer la double authentification"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="danger" busy={act.isPending} disabled={!password} onClick={() => act.mutate()}>
            Retirer
          </Button>
        </>
      }
    >
      <Field label="Votre mot de passe" hint="Le mot de passe seul suffira ensuite pour entrer." error={act.error?.message}>
        {(id) => <Input id={id} type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => set(e.target.value)} />}
      </Field>
    </Modal>
  );
}

/* ---------- Courriels et droits ---------- */
function Mails() {
  const { me } = useSession(),
    start = mailChoice(me.preferences),
    [v, set] = useState(start),
    changed = JSON.stringify(v) !== JSON.stringify(start),
    save = useAct(() => api.patch('/moi', { preferences: { courriels: v } }), { done: 'Choix enregistré' }),
    on = v.rythme !== 'aucun';
  return (
    <Card
      title="Rappels par courriel"
      intro="Toutes les notifications restent dans l’application. Vous pouvez aussi recevoir par courriel celles que vous n’avez pas lues, réunies en un seul message."
    >
      {!me.host.mail && (
        <Notice tone="attention" className="mb-5" title="Aucun envoi pour l’instant">
          {me.host.mode === 'navigateur'
            ? 'Cet espace tourne dans votre navigateur et n’envoie rien. Votre choix est enregistré, il prend effet sur une installation serveur.'
            : 'L’administrateur n’a pas encore configuré l’envoi de courriels. Votre choix prendra effet dès que ce sera fait.'}
        </Notice>
      )}
      <Field label="Rythme" className="max-w-sm">
        {(id) => <Select id={id} value={v.rythme} onChange={(e) => set({ ...v, rythme: e.target.value as MailRhythm })} options={MAIL_RHYTHMS} />}
      </Field>
      <fieldset disabled={!on} className="mt-5">
        <legend className="mb-2.5 text-sm font-medium">Sujets</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(MAIL_TOPICS) as MailTopic[]).map((k) => (
            <Checkbox
              key={k}
              label={MAIL_TOPICS[k].label}
              hint={MAIL_TOPICS[k].help}
              checked={v.sujets.includes(k)}
              onChange={() => set({ ...v, sujets: v.sujets.includes(k) ? v.sujets.filter((x) => x !== k) : [...v.sujets, k] })}
            />
          ))}
        </div>
      </fieldset>
      <div className="mt-6">
        <Button kind="primaire" icon={Save} busy={save.isPending} disabled={!changed || (on && !v.sujets.length)} onClick={() => save.mutate()}>
          Enregistrer
        </Button>
      </div>
    </Card>
  );
}
function Rights() {
  const { me } = useSession(),
    mine = new Set<string>(me.permissions);
  return (
    <Card
      title="Mes droits"
      intro="Ils viennent de vos rôles. Sur une affaire, il faut en plus y être rattaché ou disposer d’une portée plus large."
      actions={
        <span className="flex flex-wrap gap-1.5">
          {me.roles.map((r) => (
            <Tag key={r.key} tone="info">
              {r.name}
            </Tag>
          ))}
        </span>
      }
    >
      <div className="columns-1 gap-8 sm:columns-2 lg:columns-3">
        {PERMISSION_GROUPS.map(({ label, prefix }) => {
          const own = (Object.keys(PERMISSIONS) as Permission[]).filter((k) => k.startsWith(prefix) && mine.has(k));
          return own.length ? (
            <section key={label} className="mb-5 break-inside-avoid">
              <h3 className="mb-1.5">{label}</h3>
              <ul className="space-y-1 text-sm text-gris">
                {own.map((k) => (
                  <li key={k}>{PERMISSIONS[k]}</li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
      </div>
    </Card>
  );
}
