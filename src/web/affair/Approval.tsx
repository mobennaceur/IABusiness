import { useApi } from '../lib/hooks.tsx';
import { Approval as Card } from '../pages/Approvals.tsx';
import { Button, Empty, Loader, Section } from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';

export function Approval() {
  const { a, base, can } = useAffair(),
    q = useApi<any[]>(`${base}/validations`);
  return (
    <Wrap>
      <Section
        title="Circuits de validation"
        intro="Le circuit est choisi à la soumission selon le montant, la marge, le risque et le type d’offre. Une modification après approbation relance un circuit."
      >
        <Loader query={q}>
          {(rows: any[]) =>
            rows.length ? (
              <ul className="space-y-5">
                {rows.map((x) => (
                  <li key={x.id}>
                    <Card
                      a={x}
                      canWithdraw={
                        a.reach === 'pilotage' &&
                        can(
                          ({ chiffrage: 'chiffrage.modifier', staffing: 'staffing.gerer', proposition: 'deck.modifier' } as const)[
                            x.objectType as 'chiffrage'
                          ],
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty
                title="Rien n’a encore été soumis"
                action={
                  can('chiffrage.voir') &&
                  a.flow.some((s: any) => s.phase === 'chiffrage') && <Button to={`${base}/chiffrage`}>Ouvrir le chiffrage</Button>
                }
              >
                La shortlist, le chiffrage puis la proposition passent ici, chacun avec ses valideurs, ses délais et ses commentaires.
              </Empty>
            )
          }
        </Loader>
      </Section>
    </Wrap>
  );
}
