import { BookOpen, Check, Save } from 'lucide-react';
import { useState } from 'react';
import { formatDay } from '@shared/dates.ts';
import { num, pct, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi } from '../lib/hooks.tsx';
import { Button, cx, Empty, Field, Loader, Notice, Section, Textarea } from '../ui/index.tsx';
import { useAffair, Wrap } from './Affair.tsx';

export function Rex() {
  const { base } = useAffair(),
    q = useApi<any>(`${base}/rex`);
  return (
    <Wrap>
      <Loader query={q}>{(d) => <Form key={d.completedAt ?? 'ouvert'} d={d} />}</Loader>
    </Wrap>
  );
}
function Form({ d }: { d: any }) {
  const { a, base, can } = useAffair(),
    [v, set] = useState<Record<string, any>>(d.answers ?? {}),
    edit = can('rex.saisir') && ['resultat', 'rex'].includes(a.stage),
    early = !['resultat', 'rex', 'cloture'].includes(a.stage),
    save = useAct((complete: boolean) => api.put<any>(`${base}/rex`, { answers: v, complete }), {
      done: (r, c) =>
        c
          ? `Retour d’expérience validé${r?.published ? `, ${plural(r.published, 'enseignement publié', 'enseignements publiés')}` : ''}`
          : 'Retour d’expérience enregistré',
    });
  if (early)
    return (
      <Empty icon={BookOpen} title="Le retour d’expérience s’ouvre après la décision du client">
        Il est obligatoire pour clôturer l’affaire. Les enseignements validés rejoignent la base de connaissance et sont proposés sur les affaires
        comparables.
      </Empty>
    );
  const said = (f: any) => (f.kind === 'note' ? Number(v[f.key]) >= 1 : String(v[f.key] ?? '').trim().length >= 3),
    filled = d.fields.filter(said).length,
    left = d.fields.filter((f: any) => f.required && !said(f)).map((f: any) => f.label.toLowerCase());
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <Section
        title="Retour d’expérience"
        actions={
          edit && (
            <>
              <Button icon={Save} busy={save.isPending} onClick={() => save.mutate(false)}>
                Enregistrer
              </Button>
              <Button kind="primaire" icon={Check} busy={save.isPending} onClick={() => save.mutate(true)}>
                Valider le retour
              </Button>
            </>
          )
        }
        intro={
          d.completedAt
            ? `Validé le ${formatDay(d.completedAt)}${d.author ? ` par ${d.author.firstName} ${d.author.lastName}` : ''}.`
            : 'Répondez pour quelqu’un qui abordera une affaire proche dans deux ans : le fait, la cause, ce qu’il faut faire autrement.'
        }
      >
        <div className="space-y-5">
          {d.fields.map((f: any) => (
            <Field key={f.key} label={f.label} optional={edit && !f.required} hint={edit ? f.help : undefined}>
              {(id) =>
                !edit ? (
                  <div id={id} className="max-w-[76ch] text-sm">
                    {f.kind === 'note' ? (
                      <Rating value={+v[f.key] || 0} />
                    ) : v[f.key] ? (
                      <ul className={cx(f.kind === 'liste' && 'list-disc space-y-1 pl-5 marker:text-brume')}>
                        {String(v[f.key])
                          .split('\n')
                          .filter((x) => x.trim())
                          .map((x, i) => (
                            <li key={i}>{x}</li>
                          ))}
                      </ul>
                    ) : (
                      <span className="text-gris-clair">Non renseigné</span>
                    )}
                  </div>
                ) : f.kind === 'note' ? (
                  <Rating id={id} value={+v[f.key] || 0} onChange={(n) => set({ ...v, [f.key]: n })} />
                ) : (
                  <Textarea
                    id={id}
                    rows={f.kind === 'liste' ? 3 : 2}
                    value={v[f.key] ?? ''}
                    onChange={(e) => set({ ...v, [f.key]: e.target.value })}
                  />
                )
              }
            </Field>
          ))}
        </div>
      </Section>
      <aside className="space-y-5">
        <Section title="Repères de l’affaire">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-gris">Charge de réponse</dt>
              <dd className="font-medium">
                {d.bid.actual || d.bid.estimated ? (
                  <>
                    {num(d.bid.actual)} j passés, {num(d.bid.estimated)} j estimés
                    {d.bid.estimated ? <span className="font-normal text-gris">, {pct(d.bid.actual / d.bid.estimated - 1)} d’écart</span> : ''}
                  </>
                ) : (
                  <span className="font-normal text-gris">Non suivie dans l’application</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gris">Rubriques remplies</dt>
              <dd className="font-medium">
                {filled} sur {d.fields.length}
              </dd>
            </div>
            {d.published > 0 && (
              <div>
                <dt className="text-xs text-gris">Enseignements publiés</dt>
                <dd className="font-medium">{d.published}</dd>
              </div>
            )}
          </dl>
        </Section>
        {!d.completedAt && left.length > 0 && (
          <Notice tone="attention" title="Reste à renseigner">
            <span className="text-sm">{left.join(', ')}.</span>
          </Notice>
        )}
      </aside>
    </div>
  );
}
const WORDS = ['', 'très éloigné', 'éloigné', 'acceptable', 'proche', 'juste'];
function Rating({ value, onChange, id }: { value: number; onChange?(n: number): void; id?: string }) {
  return (
    <span id={id} role={onChange ? 'radiogroup' : undefined} aria-label="Note de 1 à 5" className="inline-flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n}, ${WORDS[n]}`}
            onClick={() => onChange(n)}
            className={cx(
              'chiffres size-9 rounded-sm border text-sm font-bold',
              value === n ? 'border-encre bg-encre text-white' : 'border-brume text-gris hover:bg-voile',
            )}
          >
            {n}
          </button>
        ) : (
          <span key={n} aria-hidden className={cx('size-2.5 rounded-full', n <= value ? 'bg-accent' : 'bg-voile')} />
        ),
      )}
      {value > 0 && (
        <span className="ml-2 text-sm">
          {value} sur 5, {WORDS[value]}
        </span>
      )}
      {!value && !onChange && <span className="ml-1 text-gris-clair">Non renseigné</span>}
    </span>
  );
}
