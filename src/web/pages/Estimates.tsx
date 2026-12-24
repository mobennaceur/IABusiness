import { Calculator } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { countdown, formatDay } from '@shared/dates.ts';
import { ESTIMATE_STATUSES, SERVICE_TYPES, STAGES, type EstimateStatus, type Stage } from '@shared/domain.ts';
import { euros, eurosCompact } from '@shared/format.ts';
import { useApi } from '../lib/hooks.tsx';
import { EST_TONE } from '../affair/Pricing.tsx';
import { Body, cx, Empty, Loader, PageHeader, Person, Scroll, Segmented, Tag } from '../ui/index.tsx';

/** Chiffrages de toutes les affaires visibles, rangés par ce qu'ils attendent. */
export function Estimates() {
  const [p, setP] = useSearchParams(),
    view = p.get('vue') || 'en_cours',
    q = useApi<any[]>('/affaires?etat=en_cours'),
    go = useNavigate(),
    all = useMemo(() => (q.data ?? []).filter((a) => a.consultationType !== 'RFI'), [q.data]),
    is: Record<string, (a: any) => boolean> = {
      en_cours: (a) => !a.submittedAt && !!a.amount,
      a_faire: (a) => !a.amount && !a.submittedAt,
      valides: (a) => a.amount?.status === 'approuve',
    },
    rows = all.filter(is[view]!),
    total = rows.reduce((n, a) => n + (a.amount?.sell ?? 0), 0);
  return (
    <>
      <PageHeader
        title="Chiffrages"
        intro={total ? `${eurosCompact(total)} dans cette liste.` : 'Prix des affaires en cours, de l’ébauche à l’approbation.'}
      >
        <Segmented
          label="Chiffrages"
          value={view}
          onChange={(v) => setP({ vue: v }, { replace: true })}
          options={[
            ['en_cours', `En cours, ${all.filter(is.en_cours!).length}`],
            ['a_faire', `À établir, ${all.filter(is.a_faire!).length}`],
            ['valides', `Approuvés, ${all.filter(is.valides!).length}`],
          ]}
        />
      </PageHeader>
      <Body>
        <Loader query={q}>
          {() =>
            rows.length ? (
              <Scroll>
                <table className="grille min-w-[50rem]">
                  <thead>
                    <tr>
                      <th>Affaire</th>
                      <th>Type</th>
                      <th>Étape</th>
                      <th>Remise</th>
                      <th>Commercial</th>
                      <th>Statut</th>
                      <th className="num">Prix HT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((a) => (
                      <tr key={a.id} className="ouvrable cursor-pointer" onClick={() => go(`/affaires/${a.id}/chiffrage`)}>
                        <td>
                          <Link to={`/affaires/${a.id}/chiffrage`} className="font-medium hover:text-accent hover:underline">
                            {a.name}
                          </Link>
                          <span className="chiffres block text-xs text-gris">
                            {a.client.name}, {a.reference}
                          </span>
                        </td>
                        <td>{SERVICE_TYPES[a.serviceType as 'mco']}</td>
                        <td>{STAGES[a.stage as Stage].label}</td>
                        <td>
                          <span className="chiffres">{a.dueAt ? formatDay(a.dueAt, 'court') : ''}</span>
                          <span className={cx('chiffres block text-xs', a.health.level === 'risque' ? 'font-medium text-critique' : 'text-gris')}>
                            {a.submittedAt ? 'Remise faite' : countdown(a.dueAt)}
                          </span>
                        </td>
                        <td>
                          <Person person={a.owner} small />
                        </td>
                        <td>
                          {a.amount ? (
                            <Tag tone={EST_TONE[a.amount.status as EstimateStatus]}>{ESTIMATE_STATUSES[a.amount.status as EstimateStatus]}</Tag>
                          ) : (
                            <Tag>À établir</Tag>
                          )}
                        </td>
                        <td className="num text-base! font-bold">{a.amount ? euros(a.amount.sell) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            ) : (
              <Empty
                icon={Calculator}
                title={view === 'a_faire' ? 'Toutes les affaires en cours ont un chiffrage' : 'Aucun chiffrage dans cette liste'}
              />
            )
          }
        </Loader>
      </Body>
    </>
  );
}
