/** Espace de démonstration vu de l'intérieur : parcours, limites réelles, données de ce navigateur. */
import { ArrowRight, Check, Clock, CloudOff, DatabaseZap, KeyRound, RotateCcw, Server, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { fileSize } from '@shared/format.ts';
import { wipeLocal } from '../lib/api.ts';
import { useAct, useSession, useToast } from '../lib/hooks.tsx';
import { Body, Button, Card, Empty, Notice, PageHeader, Tag, useAsk } from '../ui/index.tsx';
import { useTour } from './Tour.tsx';
import { TOURS } from './tours.ts';

type State = 'oui' | 'cle' | 'serveur';
/** Ce que chaque fonction fait vraiment ici. Une ligne « Sur serveur » ne montre rien de simulé : l'écran le dit aussi. */
const FACTS: [string, State, string][] = [
  ['Lecture des dossiers PDF, Word, Excel, PowerPoint et archives', 'oui', 'Texte, tableaux et numéros de page extraits dans le navigateur'],
  ['Exigences, plan de travail, couverture, chiffrage, audit', 'oui', 'Moteur de règles, chaque résultat cite sa source'],
  [
    'Agents, assistant et rédaction par un modèle',
    'cle',
    'Sans clé, les agents suivent des règles écrites. Avec une clé Claude, ils raisonnent, rédigent et appellent les mêmes outils',
  ],
  ['Recherche par le sens dans vos dossiers', 'oui', 'Modèle embarqué, sans appel extérieur'],
  ['Chances de succès et facteurs', 'oui', 'Régression calculée sur l’historique fictif livré'],
  ['Éditeur de workflow, validations, délais, relances', 'oui', 'Les délais avancent tant que l’onglet est ouvert'],
  ['Imports et exports PDF, Word, Excel, PowerPoint, CSV', 'oui', 'Fichiers produits sur place'],
  ['Licences, factures, avoirs, relances', 'oui', 'Calcul réel sur des comptes fictifs, aucun règlement'],
  ['Microsoft 365, Teams, Slack, CRM, Jira, webhooks', 'serveur', 'Un navigateur ne peut pas garder un secret ni recevoir un appel'],
  ['Courriels, connexion unique, double authentification', 'serveur', 'Demandent un domaine et un serveur d’envoi'],
  ['Paiement en ligne par Stripe', 'serveur', 'Demande un compte Stripe et une adresse publique'],
  ['Travail à plusieurs sur les mêmes données', 'serveur', 'Ici, chaque navigateur a ses propres données'],
];
const STATE: Record<State, { label: string; tone: 'succes' | 'attention' | 'info'; icon: typeof Check }> = {
  oui: { label: 'Fonctionne ici', tone: 'succes', icon: Check },
  cle: { label: 'Avec une clé', tone: 'info', icon: KeyRound },
  serveur: { label: 'Sur serveur', tone: 'attention', icon: Server },
};
/** Base laissée par la première version publiée, à la même adresse. */
const OLD = 'bidops-1';

export function Demo() {
  const { me } = useSession(),
    tour = useTour(),
    go = useNavigate(),
    local = me.host.mode === 'navigateur';
  if (!me.host.demo)
    return (
      <Body className="pt-6">
        <Empty title="Cet espace n’est pas une démonstration" />
      </Body>
    );
  return (
    <>
      <PageHeader
        title="Démonstration"
        intro="Une entreprise fictive, ses appels d’offres en cours et son historique. Essayez tout : rien ne sort de cet espace."
      />
      <Body>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <div className="space-y-5">
            <Card
              title="Parcours guidés"
              intro="Chaque étape ouvre un écran réel avec le compte de la personne concernée. Vous pouvez quitter et agir à tout moment."
              flush
            >
              <ul className="liste border-t border-filet">
                {TOURS.filter((t) => local || t.key !== 'plateforme').map((t) => (
                  <li key={t.key} className="border-b border-filet">
                    <button
                      type="button"
                      disabled={tour.busy}
                      onClick={() => tour.start(t.key)}
                      className="group flex w-full items-start gap-4 px-5 py-3.5 text-left hover:bg-fond disabled:opacity-60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-accent">{t.title}</span>
                        <span className="mt-0.5 block text-sm text-gris">{t.intro}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3 text-xs text-gris">
                        <Tag className="max-sm:hidden">{t.role}</Tag>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} aria-hidden />
                          {t.minutes} min
                        </span>
                        <ArrowRight size={16} aria-hidden />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Ce qui fonctionne ici, et ce qui demande un serveur">
              <ul className="liste">
                {FACTS.map(([what, s, how]) => {
                  const x = STATE[s];
                  return (
                    <li key={what} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1.5 border-b border-filet py-3 first:pt-1">
                      <span className="min-w-0 flex-[1_1_20rem]">
                        <span className="block text-sm font-medium">{what}</span>
                        <span className="block text-xs text-gris">{how}</span>
                      </span>
                      <Tag tone={x.tone} icon={x.icon}>
                        {x.label}
                      </Tag>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
          <div className="space-y-5">
            <Card title="Changer de profil">
              <p className="mb-3 text-sm text-gris">
                Chaque rôle a son tableau de bord, ses droits et ses tâches. Vous êtes {me.firstName} {me.lastName}, {me.jobTitle?.toLowerCase()}.
              </p>
              <Button onClick={() => go('/profil/droits')}>Voir les droits de ce profil</Button>
              <p className="mt-3 text-xs text-gris">Le menu de votre compte, en haut à droite, permet d’entrer avec un autre profil.</p>
            </Card>
            {local && <Local />}
            <Card title="Passer à votre propre entreprise">
              <p className="text-sm text-gris">
                La même application s’installe sur un serveur, avec PostgreSQL, vos comptes et vos connecteurs. Les données fictives n’y sont pas
                chargées, sauf si l’exploitant ouvre un espace de démonstration.
              </p>
              <a
                className="lien mt-3 inline-block text-sm"
                href="https://github.com/mobennaceur/IABusiness#installation"
                target="_blank"
                rel="noreferrer"
              >
                Lire le guide d’installation
              </a>
            </Card>
          </div>
        </div>
      </Body>
    </>
  );
}
/** Données gardées par ce navigateur : leur place, leur remise à zéro, et ce qu'une ancienne version a laissé. */
function Local() {
  const ask = useAsk(),
    toast = useToast(),
    [used, setUsed] = useState<number | null>(null),
    [old, setOld] = useState(false),
    look = () => {
      void navigator.storage
        ?.estimate?.()
        .then((e) => setUsed(e.usage ?? null))
        .catch(() => {});
      void indexedDB
        .databases?.()
        .then((l) => setOld(l.some((d) => d.name?.includes(OLD))))
        .catch(() => {});
    };
  useEffect(look, []);
  const reset = useAct(() => wipeLocal(), { silent: true, onDone: () => location.reload() });
  const clean = async () => {
    for (const d of await indexedDB.databases())
      if (d.name?.includes(OLD))
        await new Promise<void>((ok, no) => {
          const r = indexedDB.deleteDatabase(d.name!);
          r.onsuccess = () => ok();
          r.onerror = () => no(r.error);
          r.onblocked = () => no(new Error('Fermez les autres onglets de l’ancienne version, puis recommencez.'));
        });
  };
  return (
    <Card title="Données de ce navigateur">
      <p className="flex items-start gap-2.5 text-sm">
        <DatabaseZap size={17} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <span>La base entière est ici, sur cet appareil{used ? ` : ${fileSize(used)}` : ''}. Personne d’autre ne la voit.</span>
      </p>
      <p className="mt-2 flex items-start gap-2.5 text-sm">
        <CloudOff size={17} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <span>Rien n’est envoyé, sauf vers Claude si vous saisissez une clé. Ne déposez pas de document confidentiel.</span>
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          kind="danger"
          icon={RotateCcw}
          busy={reset.isPending}
          onClick={async () => {
            if (
              (await ask({
                title: 'Repartir du jeu de démonstration',
                action: 'Effacer et recommencer',
                danger: true,
                body: 'Vos affaires, vos réglages et vos changements dans ce navigateur sont effacés. Le jeu fictif est reconstruit en une vingtaine de secondes.',
              })) !== null
            )
              reset.mutate();
          }}
        >
          Réinitialiser
        </Button>
      </div>
      {old && (
        <Notice
          className="mt-4"
          title="Une ancienne version a laissé ses données"
          actions={
            <Button
              small
              icon={Trash2}
              onClick={() =>
                void clean()
                  .then(() => {
                    setOld(false);
                    toast({ tone: 'succes', text: 'Anciennes données effacées' });
                    look();
                  })
                  .catch((e) => toast({ tone: 'erreur', text: e.message }))
              }
            >
              Effacer
            </Button>
          }
        >
          Elles occupent de la place et ne servent plus.
        </Notice>
      )}
    </Card>
  );
}
