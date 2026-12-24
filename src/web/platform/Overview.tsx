/** Vue d'ensemble du service : ce qui rapporte, ce qui attend, ce qui casse. */
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CircleCheck,
  FileClock,
  Hourglass,
  PlayCircle,
  ReceiptText,
  ServerCrash,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { formatDay, monthLabel } from '@shared/dates.ts';
import { cents, eurosCompact, num, plural, listFr } from '@shared/format.ts';
import { useAct } from '../lib/hooks.tsx';
import { Columns, DataView } from '../charts/index.tsx';
import { Link } from 'react-router';
import { Body, Button, Card, Kpi, Loader, Notice, PageHeader } from '../ui/index.tsx';
import { desk, useDesk, useOperator } from './lib.tsx';

export function Overview() {
  const q = useDesk<any>('/plateforme/synthese', { refetchInterval: 60_000 }),
    { can, local } = useOperator();
  const cycle = useAct(() => desk.post<any>('/plateforme/facturation/cycle'), {
    done: (r) => (r.notes.length ? `${plural(r.notes.length, 'opération')} sur ${plural(r.tenants, 'entreprise')}` : 'Cycle passé, rien à facturer'),
  });
  return (
    <>
      <PageHeader
        title="Vue d’ensemble"
        intro="L’exploitant voit l’état du service et la facturation. Le contenu des dossiers des entreprises ne lui est pas ouvert."
        actions={
          can('facturation.gerer') && (
            <Button icon={PlayCircle} busy={cycle.isPending} onClick={() => cycle.mutate()}>
              Lancer le cycle de facturation
            </Button>
          )
        }
      />
      <Body>
        <Loader query={q} lines={10}>
          {(d) => {
            const todo = [
                d.issuerMissing.length > 0 && {
                  icon: FileClock,
                  text: `Aucune facture ne part tant que l’identité de l’émetteur est incomplète : ${listFr(d.issuerMissing)}.`,
                  to: '/plateforme/reglages',
                  urgent: true,
                },
                d.late.n > 0 && {
                  icon: ReceiptText,
                  text: `${plural(d.late.n, 'facture en retard', 'factures en retard')}, pour ${cents(d.late.cents)} TTC.`,
                  to: '/plateforme/factures?statut=retard',
                  urgent: true,
                },
                d.late.refused > 0 && {
                  icon: ReceiptText,
                  text: `${plural(d.late.refused, 'prélèvement refusé', 'prélèvements refusés')} par la banque. Le client est prévenu.`,
                  to: '/plateforme/factures?statut=refus',
                },
                d.late.over > 0 && {
                  icon: Wallet,
                  text: `${cents(d.late.overCents)} reçus en trop sur ${plural(d.late.over, 'facture')} : à rembourser, ou déduits de la prochaine.`,
                  to: '/plateforme/factures?statut=trop_percu',
                },
                d.late.waiting > 0 &&
                  !d.issuerMissing.length && {
                    icon: FileClock,
                    text: `${plural(d.late.waiting, 'facture attend', 'factures attendent')} les coordonnées d’un client.`,
                    to: '/plateforme/factures?statut=brouillon',
                  },
                d.late.drafts > 0 && {
                  icon: FileClock,
                  text: `${plural(d.late.drafts, 'facture libre', 'factures libres')} à émettre.`,
                  to: '/plateforme/factures?statut=brouillon',
                },
                d.trialsEnding > 0 && {
                  icon: Hourglass,
                  text: `${plural(d.trialsEnding, 'essai se termine', 'essais se terminent')} dans les sept jours.`,
                  to: '/plateforme/organisations?statut=essai',
                },
                d.errors.open > 0 && {
                  icon: ServerCrash,
                  text: `${plural(d.errors.open, 'erreur ouverte', 'erreurs ouvertes')}, ${plural(d.errors.today, 'occurrence')} en 24 heures.`,
                  to: '/plateforme/supervision/erreurs',
                  urgent: d.errors.today > 0,
                },
                d.jobs.failed > 0 && {
                  icon: AlertTriangle,
                  text: `${plural(d.jobs.failed, 'travail en échec', 'travaux en échec')} cette semaine.`,
                  to: '/plateforme/supervision/travaux?statut=echec',
                },
                d.jobs.oldestSeconds > 600 && {
                  icon: AlertTriangle,
                  text: `Le plus ancien travail attend depuis ${num(d.jobs.oldestSeconds / 60, 0)} minutes : vérifiez le processus de fond.`,
                  to: '/plateforme/supervision/travaux?statut=en_attente',
                  urgent: true,
                },
              ].filter((x) => !!x),
              labels = d.trend.map((t: any) => monthLabel(`${t.month}-01`));
            return (
              <>
                {local && (
                  <Notice title="Console de démonstration">
                    Les entreprises clientes de cette console sont fictives, sauf Cabinet Orvelane, celle de la démonstration. Le moteur qui calcule
                    licences, prorata, factures et relances est celui du produit.
                  </Notice>
                )}
                <Card as="div">
                  <div className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
                    <Kpi
                      icon={Building2}
                      label="Entreprises actives"
                      value={d.active}
                      sub={`${plural(d.trial, 'essai')}, ${plural(d.suspended, 'suspendue')}`}
                    />
                    <Kpi icon={UsersRound} label="Licences actives" value={num(d.seats, 0)} sub="Essais compris" />
                    <Kpi icon={Wallet} label="Revenu mensuel" value={cents(d.mrrCents).replace(/,00/, '')} sub="Hors taxes, abonnements en cours" />
                    <Kpi
                      icon={ReceiptText}
                      label="À encaisser en retard"
                      value={cents(d.late.cents).replace(/,00/, '')}
                      sub={plural(d.late.n, 'facture')}
                      tone={d.late.n ? 'text-critique' : undefined}
                    />
                  </div>
                </Card>
                <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                  <Card title="Facturé par mois, hors taxes">
                    <DataView
                      labels={labels}
                      head="Mois"
                      series={[{ name: 'Facturé', color: 'var(--color-serie-1)', values: d.trend.map((t: any) => t.netCents / 100) }]}
                      format={(n) => cents(n * 100)}
                    >
                      <Columns
                        title="Montant facturé par mois"
                        labels={labels}
                        series={[{ name: 'Facturé', color: 'var(--color-serie-1)', values: d.trend.map((t: any) => t.netCents / 100) }]}
                        format={eurosCompact}
                      />
                    </DataView>
                  </Card>
                  <Card title="À traiter" count={todo.length || undefined}>
                    {todo.length ? (
                      <ul className="liste">
                        {todo.map((t, i) => (
                          <li key={i} className="border-b border-filet">
                            <Link to={t.to} className="group -mx-2 flex items-start gap-3 rounded-sm px-2 py-3 text-sm hover:bg-fond">
                              <t.icon
                                size={17}
                                strokeWidth={1.9}
                                className={`mt-0.5 shrink-0 ${t.urgent ? 'text-critique' : 'text-attention-texte'}`}
                                aria-hidden
                              />
                              <span className="min-w-0 flex-1">{t.text}</span>
                              <ArrowRight size={15} className="mt-0.5 shrink-0 text-gris group-hover:text-accent" aria-hidden />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="flex items-center gap-2 text-sm text-succes">
                        <CircleCheck size={17} aria-hidden />
                        Rien n’attend de votre côté.
                      </p>
                    )}
                    <p className="mt-4 border-t border-filet pt-3 text-xs text-gris">
                      {d.cycle
                        ? d.cycle.finishedAt
                          ? `Dernier cycle de facturation le ${formatDay(d.cycle.day, 'plein')}. Il passe seul une fois par jour.`
                          : `Cycle de facturation du ${formatDay(d.cycle.day, 'plein')} en cours : ${plural(d.cycle.tenants, 'entreprise traitée', 'entreprises traitées')}. Interrompu, il reprend seul.`
                        : 'Le cycle de facturation n’est pas encore passé.'}
                    </p>
                  </Card>
                </div>
              </>
            );
          }}
        </Loader>
      </Body>
    </>
  );
}
