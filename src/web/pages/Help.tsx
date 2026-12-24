/** Aide : des réponses courtes, filtrées selon les droits de la personne, et l'écran où agir. */
import { ArrowRight, ChevronDown, Compass, FileCode2, Keyboard } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { BRAND } from '@shared/brand.ts';
import { ARTICLES, TOPICS, type Article, type Topic } from '../help/articles.ts';
import { useSession } from '../lib/hooks.tsx';
import { Body, Button, Card, cx, Empty, PageHeader, SearchBox } from '../ui/index.tsx';

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function Help() {
  const { can, me } = useSession(),
    [p, set] = useSearchParams(),
    [w, setW] = useState(''),
    open = p.get('sujet'),
    mine = useMemo(() => ARTICLES.filter((a) => !a.need || can(...a.need)), [can]);
  const words = plain(w)
      .split(/\s+/)
      .filter((x) => x.length > 1),
    found = words.length
      ? mine.filter((a) => {
          const t = plain(`${a.title} ${a.steps.join(' ')} ${a.note ?? ''} ${a.words ?? ''}`);
          return words.every((x) => t.includes(x));
        })
      : mine,
    groups = (Object.keys(TOPICS) as Topic[]).map((t) => [t, found.filter((a) => a.topic === t)] as const).filter(([, l]) => l.length),
    pick = (k: string) => set(open === k ? {} : { sujet: k }, { replace: true });
  return (
    <>
      <PageHeader title="Aide" intro="Les réponses dépendent de vos droits : vous ne voyez que ce que vous pouvez faire.">
        <SearchBox value={w} onChange={setW} placeholder="Que cherchez-vous à faire ?" className="max-w-lg" />
      </PageHeader>
      <Body>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-5">
            {groups.map(([t, list]) => (
              <Card key={t} title={TOPICS[t]} count={list.length} flush>
                <ul className="liste border-t border-filet">
                  {list.map((a) => (
                    <Entry key={a.key} a={a} open={open === a.key || found.length === 1} pick={() => pick(a.key)} />
                  ))}
                </ul>
              </Card>
            ))}
            {!found.length && (
              <Empty title="Aucune réponse pour ces mots" action={<Button onClick={() => setW('')}>Voir toute l’aide</Button>}>
                Essayez avec le nom d’un écran ou d’un document. L’assistant, en bas à droite, répond aussi sur le contenu de vos affaires.
              </Empty>
            )}
          </div>
          <div className="space-y-5">
            {me.host.demo && (
              <Card title="Découvrir en suivant quelqu’un">
                <p className="mb-3 text-sm text-gris">Six parcours montrent chacun un métier, sur les vrais écrans.</p>
                <Button icon={Compass} to="/demonstration">
                  Voir les parcours
                </Button>
              </Card>
            )}
            <Card title="Clavier">
              <dl className="space-y-2 text-sm">
                {[
                  ['Ctrl + K', 'Chercher'],
                  ['Échap', 'Fermer un panneau'],
                  ['Tab', 'Passer au champ suivant'],
                  ...(can('admin.workflows')
                    ? [
                        ['Ctrl + Z', 'Annuler, dans l’éditeur de workflow'],
                        ['Suppr', 'Retirer l’étape choisie'],
                      ]
                    : []),
                ].map(([k, l]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3">
                    <dt>
                      <kbd className="rounded-sm bg-voile px-1.5 py-0.5 font-sans text-xs font-medium">{k}</kbd>
                    </dt>
                    <dd className="text-right text-gris">{l}</dd>
                  </div>
                ))}
              </dl>
            </Card>
            <Card title="Pour les développeurs">
              <p className="mb-3 text-sm text-gris">
                Toutes les fonctions passent par la même API, décrite au format OpenAPI. Une clé se crée dans l’administration.
              </p>
              <a
                className="lien inline-flex items-center gap-1.5 text-sm"
                href="https://github.com/mobennaceur/IABusiness/tree/main/docs"
                target="_blank"
                rel="noreferrer"
              >
                <FileCode2 size={15} aria-hidden />
                Documentation technique
              </a>
            </Card>
            <p className="flex items-center gap-2 px-1 text-xs text-gris">
              <Keyboard size={14} aria-hidden />
              {BRAND.name} {me.host.version}
            </p>
          </div>
        </div>
      </Body>
    </>
  );
}
function Entry({ a, open, pick }: { a: Article; open: boolean; pick(): void }) {
  return (
    <li className="border-b border-filet">
      <button
        type="button"
        aria-expanded={open}
        onClick={pick}
        className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left text-sm font-medium hover:bg-fond"
      >
        {a.title}
        <ChevronDown size={16} className={cx('shrink-0 text-gris transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="px-5 pb-5">
          <ol className="max-w-[80ch] list-decimal space-y-2 pl-5 text-sm leading-6 marker:text-gris">
            {a.steps.map((s) => (
              <li key={s} className="pl-1">
                {s}
              </li>
            ))}
          </ol>
          {a.note && <p className="mt-3 max-w-[80ch] text-sm text-gris">{a.note}</p>}
          {a.to && (
            <Button className="mt-4" icon={ArrowRight} to={a.to}>
              {a.open}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
