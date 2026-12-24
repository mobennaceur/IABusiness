import { Fragment, useState } from 'react';
import { formatDateTime } from '@shared/dates.ts';
import { useApi } from '../lib/hooks.tsx';
import { Button, Empty, Loader, Scroll, SearchBox, Section } from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';

export function Journal() {
  const { base } = useAffair(),
    q = useApi<any[]>(`${base}/journal`),
    [w, set] = useState(''),
    [open, setOpen] = useState<number | null>(null);
  return (
    <Wrap>
      <Section
        title="Journal de l’affaire"
        intro="Chaque entrée est chaînée à la précédente par une empreinte : une modification après coup se détecte."
        actions={<SearchBox value={w} onChange={set} placeholder="Chercher dans le journal" className="w-64" />}
      >
        <Loader query={q}>
          {(rows: any[]) => {
            const list = rows.filter((r) => `${r.summary} ${r.actorLabel}`.toLowerCase().includes(w.trim().toLowerCase()));
            return list.length ? <Entries rows={list} open={open} onOpen={setOpen} /> : <Empty title="Aucune entrée ne correspond" />;
          }}
        </Loader>
      </Section>
    </Wrap>
  );
}
export function Entries({
  rows,
  open,
  onOpen,
  extra,
}: {
  rows: any[];
  open: number | null;
  onOpen(n: number | null): void;
  extra?: (r: any) => React.ReactNode;
}) {
  return (
    <Scroll>
      <table className="grille min-w-[44rem]">
        <thead>
          <tr>
            <th className="num w-14">N°</th>
            <th className="w-44">Date</th>
            <th className="w-44">Auteur</th>
            <th>Événement</th>
            <th className="w-20">
              <span className="sr-only">Détail</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.seq}>
              <tr>
                <td className="num text-xs text-gris">{r.seq}</td>
                <td className="chiffres whitespace-nowrap">{formatDateTime(r.at)}</td>
                <td>{r.actorLabel}</td>
                <td>
                  {r.summary}
                  {extra?.(r)}
                </td>
                <td>
                  {r.details && (
                    <Button small kind="discret" aria-expanded={open === r.seq} onClick={() => onOpen(open === r.seq ? null : r.seq)}>
                      {open === r.seq ? 'Masquer' : 'Détail'}
                    </Button>
                  )}
                </td>
              </tr>
              {open === r.seq && (
                <tr>
                  <td colSpan={5} className="bg-fond">
                    <Details d={r.details} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}
const show = (v: unknown): string =>
  v === null || v === undefined || v === ''
    ? 'vide'
    : typeof v === 'boolean'
      ? v
        ? 'oui'
        : 'non'
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);
function Details({ d }: { d: any }) {
  if (d?.avant && d?.apres && typeof d.avant === 'object' && !Array.isArray(d.avant))
    return (
      <dl className="grid gap-y-1 text-xs">
        {Object.keys({ ...d.avant, ...d.apres }).map((k) => (
          <div key={k} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3">
            <dt className="text-gris">{k}</dt>
            <dd className="break-words">
              {show(d.avant[k])} <span className="text-gris">devient</span> <span className="font-medium">{show(d.apres[k])}</span>
            </dd>
          </div>
        ))}
      </dl>
    );
  return (
    <pre className="overflow-x-auto font-sans text-xs whitespace-pre-wrap">
      {typeof d === 'object'
        ? Object.entries(d)
            .map(([k, v]) => `${k} : ${show(v)}`)
            .join('\n')
        : show(d)}
    </pre>
  );
}
