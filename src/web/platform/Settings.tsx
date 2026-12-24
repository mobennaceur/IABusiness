/** Réglages généraux du service : émetteur des factures, règles, prix, fonctions, limites, paiement, inscription. */
import { CircleAlert, CircleCheck, CreditCard, Save, Unplug } from 'lucide-react';
import { useState } from 'react';
import { formatDateTime } from '@shared/dates.ts';
import { cents, listFr } from '@shared/format.ts';
import { FEATURES, QUOTAS, type Feature, type Quotas } from '@shared/saas.ts';
import { useAct } from '../lib/hooks.tsx';
import { COUNTRIES } from '../pages/Subscription.tsx';
import { Body, Button, Card, Checkbox, Field, Input, Loader, Notice, NumberInput, PageHeader, Select, Switch, Tag, useAsk } from '../ui/index.tsx';
import { desk, useDesk, useOperator } from './lib.tsx';

export function Settings() {
  const q = useDesk<any>('/plateforme/reglages');
  return (
    <>
      <PageHeader
        title="Réglages"
        intro="Ils valent pour toutes les entreprises. Une entreprise peut recevoir ses propres fonctions et limites depuis sa fiche."
      />
      <Body>
        <Loader query={q} lines={10}>
          {(d) => (
            <div className="grid items-start gap-5 xl:grid-cols-2">
              <div className="space-y-5">
                <Issuer v={d.emetteur ?? {}} />
                <Rules v={d.facturation} />
              </div>
              <div className="space-y-5">
                <Price plans={d.plans} />
                <Payments d={d} />
                <Opening d={d} />
                <Features v={d.fonctions ?? {}} />
                <Limits v={d.quotas ?? {}} />
              </div>
            </div>
          )}
        </Loader>
      </Body>
    </>
  );
}
const useSave = (key: string, done: string) => useAct((v: Record<string, unknown>) => desk.patch(`/plateforme/reglages/${key}`, v), { done });
const ISSUER: [string, string, boolean?][] = [
  ['legalName', 'Raison sociale', true],
  ['legalForm', 'Forme juridique'],
  ['capital', 'Capital'],
  ['registration', 'SIREN'],
  ['registry', 'Ville d’immatriculation'],
  ['vatNumber', 'Numéro de TVA'],
  ['addressLine1', 'Adresse', true],
  ['postalCode', 'Code postal'],
  ['city', 'Ville'],
  ['email', 'Courriel de contact'],
  ['iban', 'IBAN'],
  ['bic', 'BIC'],
];
function Issuer({ v: start }: { v: any }) {
  const { can } = useOperator(),
    blank = { ...Object.fromEntries(ISSUER.map(([k]) => [k, start[k] ?? ''])), country: start.country ?? 'FR' } as Record<string, string>,
    [v, set] = useState(blank),
    save = useSave('emetteur', 'Identité enregistrée');
  return (
    <Card
      title="Émetteur des factures"
      intro="Sans raison sociale, SIREN et adresse, aucune facture ne peut être émise. Un numéro de TVA laissé vide est déduit du SIREN."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {ISSUER.map(([k, l, wide]) => (
          <Field key={k} label={l} className={wide ? 'sm:col-span-2' : undefined}>
            {(id) => <Input id={id} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />}
          </Field>
        ))}
        <Field label="Pays">
          {(id) => <Select id={id} value={v.country} onChange={(e) => set({ ...v, country: e.target.value })} options={COUNTRIES} />}
        </Field>
      </div>
      <Notice className="mt-5" title="Facturation électronique">
        Chaque facture est un PDF qui contient aussi ses données au format Factur-X, profil EN 16931. L’émission sous cette forme est obligatoire pour
        les PME au 1er septembre 2027, et depuis le 1er septembre 2026 pour les entreprises plus grandes. La transmission passe par une plateforme
        agréée que vous choisissez : Adjugo ne la fait pas à votre place.
      </Notice>
      {can('facturation.gerer') && <Done busy={save.isPending} off={JSON.stringify(v) === JSON.stringify(blank)} run={() => save.mutate(v)} />}
    </Card>
  );
}
const Done = ({ busy, off, run }: { busy: boolean; off: boolean; run(): void }) => (
  <div className="mt-5 flex justify-end">
    <Button kind="primaire" icon={Save} busy={busy} disabled={off} onClick={run}>
      Enregistrer
    </Button>
  </div>
);
function Rules({ v: start }: { v: any }) {
  const { can } = useOperator(),
    [v, set] = useState({ ...start, reminders: (start.reminderDays ?? []).join(', ') }),
    save = useSave('facturation', 'Règles enregistrées'),
    n = (k: string, label: string, hint?: string, nullable?: boolean) => (
      <Field label={label} hint={hint}>
        {(id) => <NumberInput id={id} min={0} value={v[k]} onValue={(x) => set({ ...v, [k]: x ?? (nullable ? null : 0) })} />}
      </Field>
    ),
    days = String(v.reminders)
      .split(/[,; ]+/)
      .map(Number)
      .filter((x) => x > 0),
    next = {
      vatRate: v.vatRate,
      paymentDays: v.paymentDays,
      lateRate: v.lateRate,
      numberPrefix: v.numberPrefix,
      reminderDays: days,
      suspendAfterDays: v.suspendAfterDays,
      retentionDays: v.retentionDays,
      trialDays: v.trialDays,
    };
  return (
    <Card title="Règles de facturation">
      <div className="grid gap-4 sm:grid-cols-2">
        {n('vatRate', 'TVA, en %')}
        {n('paymentDays', 'Délai de paiement, en jours')}
        {n('lateRate', 'Pénalités de retard, en % par an', 'Vide : taux de la Banque centrale européenne majoré de dix points.', true)}
        <Field label="Préfixe des numéros" hint="Suivi de l’année et d’un rang continu.">
          {(id) => <Input id={id} maxLength={4} value={v.numberPrefix} onChange={(e) => set({ ...v, numberPrefix: e.target.value.toUpperCase() })} />}
        </Field>
        <Field label="Relances, en jours de retard" hint="Une à cinq relances, séparées par une virgule.">
          {(id) => <Input id={id} value={v.reminders} onChange={(e) => set({ ...v, reminders: e.target.value })} />}
        </Field>
        {n('suspendAfterDays', 'Accès en lecture après, en jours')}
        {n('retentionDays', 'Conservation après résiliation, en jours')}
        {n('trialDays', 'Durée de l’essai, en jours')}
      </div>
      {can('facturation.gerer') && (
        <Done
          busy={save.isPending}
          off={
            !days.length ||
            JSON.stringify(next) ===
              JSON.stringify({
                vatRate: start.vatRate,
                paymentDays: start.paymentDays,
                lateRate: start.lateRate,
                numberPrefix: start.numberPrefix,
                reminderDays: start.reminderDays,
                suspendAfterDays: start.suspendAfterDays,
                retentionDays: start.retentionDays,
                trialDays: start.trialDays,
              })
          }
          run={() => save.mutate(next)}
        />
      )}
    </Card>
  );
}
function Price({ plans }: { plans: any[] }) {
  const { can } = useOperator(),
    plan = plans[0],
    [v, set] = useState<number | null>(plan ? plan.unitAmountCents / 100 : null),
    [all, setAll] = useState(false),
    ask = useAsk(),
    save = useAct(() => desk.patch(`/plateforme/offres/${plan.id}`, { unitAmountCents: Math.round((v ?? 0) * 100), apply: all }), {
      done: 'Prix enregistré',
    });
  if (!plan) return null;
  return (
    <Card title="Prix d’une licence" intro={`Actuellement ${cents(plan.unitAmountCents)} hors taxes par utilisateur actif et par mois.`}>
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Nouveau prix, hors taxes">{(id) => <NumberInput id={id} className="w-36" min={0} step="0.01" value={v} onValue={set} />}</Field>
        <Checkbox
          className="pb-2"
          label="Appliquer aux abonnements en cours"
          hint="À leur prochaine échéance."
          checked={all}
          onChange={() => setAll(!all)}
        />
      </div>
      {can('facturation.gerer') && (
        <Done
          busy={save.isPending}
          off={v === null || Math.round(v * 100) === plan.unitAmountCents}
          run={async () => {
            if (
              (await ask({
                title: `Passer la licence à ${cents(Math.round((v ?? 0) * 100))}`,
                action: 'Changer le prix',
                body: all
                  ? 'Tous les abonnements en cours paieront ce prix à leur prochaine échéance. Prévenez vos clients avant.'
                  : 'Seuls les nouveaux abonnements paieront ce prix.',
              })) !== null
            )
              save.mutate();
          }}
        />
      )}
    </Card>
  );
}
function Payments({ d }: { d: any }) {
  const { can } = useOperator(),
    ask = useAsk(),
    p = d.paiement,
    [v, set] = useState({ secret: '', webhook: '' }),
    save = useAct(() => desk.put<any>('/plateforme/paiement/stripe', v), {
      done: (r) => `Compte « ${r.account} » relié${r.live ? '' : ', en mode test'}`,
      onDone: () => set({ secret: '', webhook: '' }),
    }),
    off = useAct(() => desk.del('/plateforme/paiement/stripe'), { done: 'Stripe débranché' }),
    closed = !d.coffre;
  return (
    <Card title="Paiement en ligne" actions={<Tag tone={p?.ready ? 'succes' : 'neutre'}>{p?.ready ? 'Actif' : 'Inactif'}</Tag>}>
      <p className="mb-4 text-sm text-gris">
        Avec un compte Stripe, les entreprises règlent par carte ou prélèvement et leurs factures suivantes sont encaissées seules. Sans lui, elles
        paient par virement.
      </p>
      {d.local ? (
        <Notice title="Sans effet dans cette démonstration">
          Aucun serveur n’y garde de secret. Sur une installation, la clé Stripe se saisit ici et reste chiffrée.
        </Notice>
      ) : closed ? (
        <Notice tone="attention" title="Le coffre des secrets est fermé">
          Définissez ADJUGO_SECRET_KEY sur le serveur, puis redémarrez-le. La clé Stripe y sera chiffrée.
        </Notice>
      ) : (
        can('facturation.gerer') &&
        (p?.ready ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">Stripe relié{p.updatedAt ? ` le ${formatDateTime(p.updatedAt)}` : ''}</span>
            <Button
              kind="danger"
              icon={Unplug}
              onClick={async () => {
                if (
                  (await ask({
                    title: 'Débrancher Stripe',
                    action: 'Débrancher',
                    danger: true,
                    body: 'Les factures suivantes ne seront plus prélevées. Les règlements déjà reçus restent enregistrés.',
                  })) !== null
                )
                  off.mutate();
              }}
            >
              Débrancher
            </Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <Field label="Clé secrète" hint="Commence par sk_ ou rk_. Tableau de bord Stripe, Développeurs, Clés d’API.">
              {(id) => (
                <Input id={id} type="password" autoComplete="off" value={v.secret} onChange={(e) => set({ ...v, secret: e.target.value.trim() })} />
              )}
            </Field>
            <Field
              label="Secret de signature"
              hint={
                <>
                  Commence par whsec_. Déclarez d’abord l’adresse <code className="break-all">{p?.hook ?? `${d.origin}/api/paiement/stripe`}</code>{' '}
                  dans les webhooks Stripe.
                </>
              }
            >
              {(id) => (
                <Input id={id} type="password" autoComplete="off" value={v.webhook} onChange={(e) => set({ ...v, webhook: e.target.value.trim() })} />
              )}
            </Field>
            <div className="flex justify-end">
              <Button type="submit" kind="primaire" icon={CreditCard} busy={save.isPending} disabled={!v.secret || !v.webhook}>
                Vérifier et relier
              </Button>
            </div>
          </form>
        ))
      )}
    </Card>
  );
}
const Line = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <li className="flex items-start gap-2.5 text-sm">
    {ok ? (
      <CircleCheck size={17} className="mt-0.5 shrink-0 text-succes" aria-label="En ordre" />
    ) : (
      <CircleAlert size={17} className="mt-0.5 shrink-0 text-attention-texte" aria-label="À régler" />
    )}
    <span>{children}</span>
  </li>
);
function Opening({ d }: { d: any }) {
  const { can } = useOperator(),
    save = useSave('inscription', 'Réglage enregistré');
  return (
    <Card
      title="Service"
      intro={d.local ? 'État de la démonstration, qui tourne dans ce navigateur. Un serveur installé affiche ici le sien.' : undefined}
    >
      <ul className="space-y-2.5">
        <Line ok={d.coffre}>
          {d.coffre ? 'Coffre des secrets ouvert' : 'Coffre des secrets fermé : connecteurs et paiement ne peuvent pas s’activer'}
        </Line>
        <Line ok={d.courriel.ready}>
          {d.courriel.ready
            ? `Courriels envoyés depuis ${d.courriel.from}`
            : 'Aucun serveur d’envoi : invitations et relances se transmettent à la main'}
        </Line>
        <Line ok={!/localhost|127\.0\.0\.1|\.local\b/.test(d.origin)}>Adresse publique : {d.origin}</Line>
      </ul>
      <div className="mt-5 flex items-start justify-between gap-4 border-t border-filet pt-4">
        <span className="text-sm">
          <span className="font-medium">Inscription en ligne</span>
          <span className="block text-xs text-gris">
            Une entreprise ouvre elle-même son essai depuis la page d’accueil. L’adresse est vérifiée par courriel.
          </span>
        </span>
        <Switch
          hidden
          label="Inscription en ligne"
          checked={!!d.inscription?.open}
          disabled={!can('reglages.gerer') || !d.courriel.ready}
          onChange={(open) => save.mutate({ open })}
        />
      </div>
    </Card>
  );
}
function Features({ v }: { v: Record<string, boolean> }) {
  const { can } = useOperator(),
    save = useSave('fonctions', 'Fonction enregistrée'),
    off = (Object.keys(FEATURES) as Feature[]).filter((k) => v[k] === false);
  return (
    <Card
      title="Fonctions ouvertes à tous"
      intro={off.length ? `Coupées : ${listFr(off.map((k) => FEATURES[k].label.toLowerCase()))}.` : 'Toutes sont ouvertes.'}
    >
      <ul className="space-y-3.5">
        {(Object.keys(FEATURES) as Feature[]).map((k) => (
          <li key={k} className="flex items-start justify-between gap-4">
            <span className="text-sm">
              <span className="font-medium">{FEATURES[k].label}</span>
              <span className="block text-xs text-gris">{FEATURES[k].help}</span>
            </span>
            <Switch
              hidden
              label={FEATURES[k].label}
              checked={v[k] !== false}
              disabled={!can('reglages.gerer')}
              onChange={(on) => save.mutate({ [k]: on })}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}
function Limits({ v: start }: { v: Partial<Quotas> }) {
  const { can } = useOperator(),
    [v, set] = useState<Partial<Quotas>>(start),
    save = useSave('quotas', 'Limites enregistrées');
  return (
    <Card title="Limites par défaut" intro="Vide : sans limite.">
      <div className="grid gap-4 sm:grid-cols-2">
        {(Object.keys(QUOTAS) as (keyof Quotas)[]).map((k) => (
          <Field key={k} label={QUOTAS[k].label} hint={`En ${QUOTAS[k].unit}`}>
            {(id) => <NumberInput id={id} min={0} value={v[k] ?? null} onValue={(x) => set({ ...v, [k]: x })} />}
          </Field>
        ))}
      </div>
      {can('reglages.gerer') && <Done busy={save.isPending} off={JSON.stringify(v) === JSON.stringify(start)} run={() => save.mutate(v)} />}
    </Card>
  );
}
