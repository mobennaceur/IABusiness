/** Porte de la démonstration : un parcours guidé, ou un profil à essayer. Les limites sont dites avant d'entrer. */
import { ArrowRight, Clock, ServerCog } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, platform, setToken } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { AgedDemo } from '../demo/Rebuild.tsx';
import { TOURS } from '../demo/tours.ts';
import { useTour } from '../demo/Tour.tsx';
import { Avatar, Button, Card, cx, MenuList, ROLE_ICONS, Tag, useFloat } from '../ui/index.tsx';
import { PublicFrame, type PublicState } from './Entry.tsx';

export const PROFILES: { key: string; title: string; does: string; first: string }[] = [
  { key: 'commercial', title: 'Commercial', does: 'Porte l’affaire, du dossier reçu à la remise', first: 'Roussel' },
  { key: 'responsable_activite', title: 'Responsable d’activité', does: 'Publie ses offres, répartit et valide les contributions', first: 'Lacaze' },
  { key: 'contributeur', title: 'Contributeur', does: 'Rédige les livrables qui lui sont confiés', first: 'Leclerc' },
  { key: 'directeur_division', title: 'Directeur de division', does: 'Arbitre les priorités, valide les chiffrages', first: 'Marchetti' },
  { key: 'direction_commerciale', title: 'Direction commerciale', does: 'Suit le portefeuille, les prévisions et les validations', first: 'Vasseur' },
  { key: 'autorite_financiere', title: 'Autorité financière', does: 'Se prononce au-delà des seuils de prix', first: 'Garnier' },
  { key: 'administrateur', title: 'Administrateur', does: 'Règle workflows, connecteurs, comptes et modèles d’IA', first: 'Noël' },
];
export function DemoEntry({ state, onDone }: { state: PublicState; onDone(): void }) {
  const tour = useTour(),
    go = useNavigate(),
    local = state.mode === 'navigateur',
    enter = useAct((userId: string) => api.post('/session/demonstration', { userId }), {
      onDone: (r) => {
        if (r?.token) setToken(r.token);
        go('/', { replace: true });
        onDone();
      },
    }),
    console_ = useAct(() => platform.api.post('/plateforme/session/demonstration'), {
      onDone: (r) => {
        platform.setToken(r.token);
        go('/plateforme');
      },
    });
  return (
    <PublicFrame state={state}>
      <div className="mb-6 max-w-3xl">
        <h1 className="text-2xl">Espace de démonstration</h1>
        <p className="mt-2 text-md text-pretty text-gris">
          Adjugo lit les dossiers de consultation, en tire les exigences et un plan de travail, propose les offres et les personnes à mobiliser, puis
          suit la réponse jusqu’à la remise. Vous entrez ici dans une entreprise fictive de 250 personnes, avec ses appels d’offres en cours, son
          historique et son catalogue d’offres.
        </p>
        <p className="mt-2 text-sm text-pretty text-gris sm:hidden">
          Adjugo est une application pour ordinateur. Sur un téléphone, la démonstration s’ouvre, mais plusieurs écrans y sont à l’étroit.
        </p>
      </div>
      <AgedDemo className="mb-5" />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card title="Suivre un parcours guidé" flush>
          <ul className="pb-2">
            {TOURS.filter((t) => local || t.key !== 'plateforme').map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  disabled={tour.busy}
                  onClick={() => tour.start(t.key)}
                  className="group flex w-full items-start gap-4 px-5 py-3.5 text-left transition-colors hover:bg-fond disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-accent group-hover:underline">{t.title}</span>
                    <span className="mt-0.5 block text-sm text-pretty text-gris">{t.intro}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-gris">
                      <Tag>{t.role}</Tag>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} aria-hidden />
                        {t.minutes} min
                      </span>
                    </span>
                  </span>
                  <ArrowRight size={17} className="mt-1 shrink-0 text-brume transition-colors group-hover:text-accent" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-5">
          <Card title="Entrer avec un profil" flush>
            <ul className="pb-2">
              {PROFILES.map((p) => (
                <Profile
                  key={p.key}
                  p={p}
                  accounts={state.accounts.filter((a) => a.roleKey === p.key)}
                  busy={enter.isPending}
                  enter={(id) => enter.mutate(id)}
                />
              ))}
              {local && (
                <li>
                  <button
                    type="button"
                    disabled={console_.isPending}
                    onClick={() => console_.mutate()}
                    className="group flex w-full items-center gap-3.5 px-5 py-2.5 text-left hover:bg-fond"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-barre text-white">
                      <ServerCog size={17} strokeWidth={1.8} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium group-hover:text-accent">Exploitant de la plateforme</span>
                      <span className="block text-xs text-gris">Entreprises clientes, licences, factures, supervision</span>
                    </span>
                  </button>
                </li>
              )}
            </ul>
          </Card>
          <Card title="Ce que cette démonstration fait vraiment">
            <ul className="list-disc space-y-1.5 pl-4 text-sm text-gris marker:text-brume">
              {local && (
                <li>
                  L’application entière tourne dans votre navigateur, base de données comprise. Vos changements y restent : ne déposez rien de
                  confidentiel.
                </li>
              )}
              <li>Lecture des documents, exigences, plan, couverture, prévision, exports et facturation sont calculés pour de bon.</li>
              <li>Sans clé d’API, les agents suivent des règles écrites. Une clé Claude les fait raisonner et rédiger.</li>
              <li>Les connecteurs demandent un compte chez l’éditeur{local ? ' et la version serveur, seule à pouvoir garder un secret' : ''}.</li>
            </ul>
          </Card>
        </div>
      </div>
    </PublicFrame>
  );
}
function Profile({ p, accounts, busy, enter }: { p: (typeof PROFILES)[number]; accounts: any[]; busy: boolean; enter(id: string): void }) {
  const [open, set] = useState(false),
    box = useFloat(open, () => set(false)),
    list = [...accounts].sort((a, b) => +(b.lastName === p.first) - +(a.lastName === p.first) || a.lastName.localeCompare(b.lastName, 'fr')),
    main = list[0],
    Icon = ROLE_ICONS[p.key]!;
  if (!main) return null;
  return (
    <li ref={box as never} className="relative flex items-center pr-4 hover:bg-fond">
      <button
        type="button"
        disabled={busy}
        onClick={() => enter(main.id)}
        className="group flex min-w-0 flex-1 items-center gap-3.5 py-2.5 pl-5 text-left"
      >
        <span className="relative">
          <Avatar person={{ ...main, roles: [p.key] }} size="md" />
          <span className="absolute -right-1.5 -bottom-1 flex size-4.5 items-center justify-center rounded-full bg-white text-accent">
            <Icon size={11} strokeWidth={2.2} aria-hidden />
          </span>
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium group-hover:text-accent">{p.title}</span>
          <span className="block truncate text-xs text-gris">
            {main.firstName} {main.lastName}. {p.does}
          </span>
        </span>
      </button>
      {list.length > 1 && (
        <Button
          small
          kind="discret"
          aria-expanded={open}
          aria-label={`Autres comptes, ${p.title}`}
          onClick={() => set(!open)}
          className={cx('shrink-0', open && 'bg-voile')}
        >
          {list.length - 1} de plus
        </Button>
      )}
      {open && (
        <MenuList
          close={() => set(false)}
          className="top-full mt-0 max-h-72 overflow-y-auto"
          items={list.slice(1).map((a) => ({ label: `${a.firstName} ${a.lastName}`, hint: a.jobTitle, run: () => enter(a.id) }))}
        />
      )}
    </li>
  );
}
