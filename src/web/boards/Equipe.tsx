/** Responsables d'activité : ce qui les attend, qui fait quoi, ce qui coince, ce qu'ils peuvent mettre en avant. */
import { FileCheck2, Layers, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { countdown, formatDay } from '@shared/dates.ts';
import { num, plural } from '@shared/format.ts';
import { Ring } from '../charts/index.tsx';
import { useApi, useSession } from '../lib/hooks.tsx';
import { Avatar, Button, Card, cx, Empty, Loader, Meter, RoleMark, Row, Scroll, SearchBox, Swatch, Tag } from '../ui/index.tsx';
import { type BoardFilters, type Pick, TaskRows, TasksDetail } from './parts.tsx';

export function Equipe({ f }: { f: BoardFilters }) {
  const q = useApi<any>(`/pilotage/equipe${f.query}`, { placeholderData: (x: any) => x });
  return (
    <Loader query={q} lines={10}>
      {(d) => <Content d={d} f={f} />}
    </Loader>
  );
}
const LOAD = (rate: number) =>
  rate > 1
    ? { tone: 'bg-critique', text: 'text-critique', label: 'Surcharge' }
    : rate > 0.8
      ? { tone: 'bg-attention', text: 'text-attention-texte', label: 'Chargé' }
      : { tone: 'bg-bleu', text: 'text-gris', label: '' };
function Content({ d, f }: { d: any; f: BoardFilters }) {
  const { can, me } = useSession(),
    c = d.counts,
    [pick, set] = useState<Pick | null>(null),
    [text, setText] = useState(''),
    open = (title: string, test: (t: any) => boolean, note?: string) => set({ title, note, rows: d.tasks.filter(test) }),
    all = c.open + c.done,
    one = d.scope.length === 1 ? d.activities.find((a: any) => a.id === d.scope[0]) : null,
    trouble = d.tasks.filter((t: any) => t.late || t.status === 'bloquee'),
    skills = d.skills.filter((s: any) => s.name.toLowerCase().includes(text.trim().toLowerCase())),
    alone = d.skills.filter((s: any) => !s.holders.length).length,
    mine = me.leads.length > 0;
  return (
    <div className="space-y-5">
      {d.activities.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Activité">
          {[{ id: null, name: mine && !can('pilotage.global') ? 'Mes activités' : 'Toutes les activités', color: null }, ...d.activities].map(
            (a: any) => {
              const on = (f.chosen.activite ?? null) === a.id;
              return (
                <button
                  key={a.id ?? 'toutes'}
                  type="button"
                  aria-pressed={on}
                  onClick={() => f.put({ activite: a.id })}
                  className={cx(
                    'inline-flex min-h-8 items-center gap-2 rounded-sm px-3 text-sm transition-colors',
                    on ? 'bg-barre-actif font-medium text-white' : 'bg-white text-encre shadow-carte hover:text-accent',
                  )}
                >
                  {a.color && <Swatch color={a.color} className={on ? 'ring-1 ring-white' : ''} />}
                  {a.name}
                </button>
              );
            },
          )}
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-[1.25fr_1.15fr_1fr]">
        <Card title="Avancement des contributions">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <Ring
              value={all ? c.done / all : null}
              label="Validées"
              text={all ? `${Math.round((c.done / all) * 100)} %` : 'n.d.'}
              title={`${plural(c.done, 'contribution validée', 'contributions validées')} sur ${all}`}
            />
            <div className="min-w-44 flex-1">
              <Row label="Ouvertes" onPick={() => open('Contributions ouvertes', (t) => t.status !== 'validee')}>
                {num(c.open)}
              </Row>
              <Row label="En retard" onPick={() => open('Contributions en retard', (t) => t.late)}>
                {c.late ? <span className="font-medium text-critique">{num(c.late)}</span> : '0'}
              </Row>
              <Row label="Bloquées" onPick={() => open('Contributions bloquées', (t) => t.status === 'bloquee')}>
                {c.blocked ? <span className="font-medium text-critique">{num(c.blocked)}</span> : '0'}
              </Row>
              <Row label="À valider" onPick={() => open('Contributions à valider', (t) => t.status === 'a_valider')}>
                {num(c.toValidate)}
              </Row>
              <Row label="Sans responsable" onPick={() => open('Contributions sans responsable', (t) => !t.assignee && t.status !== 'validee')}>
                {num(c.unassigned)}
              </Row>
              <Row
                label="Générées, à relire"
                onPick={() => open('Tâches générées à relire', (t) => t.review === 'a_revoir', 'Tâches proposées par l’IA et pas encore relues')}
              >
                {num(c.toReview)}
              </Row>
            </div>
          </div>
        </Card>
        <Card title="Charge des trois prochaines semaines">
          {d.people.length ? (
            <ul className="space-y-2.5">
              {d.people.slice(0, 7).map((p: any) => {
                const l = LOAD(p.rate);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() =>
                        set({
                          title: `Tâches de ${p.firstName} ${p.lastName}`,
                          rows: d.tasks.filter((t: any) => p.tasks.includes(t.id)),
                          note: p.elsewhere > 0 ? `${plural(p.elsewhere, 'autre tâche', 'autres tâches')} hors de ce périmètre` : undefined,
                        })
                      }
                      className="grid w-full grid-cols-[1.5rem_minmax(0,1fr)_3.75rem] items-center gap-3 rounded-sm text-left hover:text-accent"
                    >
                      <Avatar person={p} size="sm" presence />
                      <span className="min-w-0">
                        <span className="block truncate text-sm">
                          {p.firstName} {p.lastName}
                        </span>
                        <Meter value={p.rate * 100} tone={l.tone} className="mt-1" label={`Charge ${Math.round(p.rate * 100)} %`} />
                      </span>
                      <span className={cx('chiffres text-right text-sm font-medium', l.text)}>{Math.round(p.rate * 100)} %</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-gris">Aucune personne rattachée.</p>
          )}
          {d.people.length > 7 && (
            <p className="mt-3 text-xs text-gris">{plural(d.people.length - 7, 'autre personne', 'autres personnes')} plus bas.</p>
          )}
        </Card>
        <Card title="Repères" className="lg:max-xl:col-span-2">
          <Row label="Appels d’offres concernés">{num(c.affairs)}</Row>
          <Row label="Jours de travail restants">{num(c.days)}</Row>
          <Row label="Personnes en surcharge">{num(c.overloaded)}</Row>
          <Row label="Compétences demandées absentes de l’équipe">{num(alone)}</Row>
          <Row label="Offres publiées">
            <Link to="/offres" className="hover:text-accent">
              {num(c.offers)}
            </Link>
          </Row>
        </Card>
      </div>
      <Card title="Appels d’offres qui demandent une intervention" count={d.affairs.length}>
        {d.affairs.length ? (
          <Scroll>
            <table className="grille min-w-[50rem]">
              <thead>
                <tr>
                  <th>Affaire</th>
                  <th>Remise</th>
                  <th className="w-44">Contributions</th>
                  <th>Prochaine échéance</th>
                  <th className="num">Jours restants</th>
                  <th>À traiter</th>
                </tr>
              </thead>
              <tbody>
                {d.affairs.map((a: any) => (
                  <tr key={a.id}>
                    <td>
                      <Link to={`/affaires/${a.id}`} className="font-medium text-accent hover:underline">
                        {a.name}
                      </Link>
                      <span className="block text-xs text-gris">
                        {a.client}, {a.reference}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      {a.dueAt ? formatDay(a.dueAt, 'court') : 'À fixer'}
                      {a.dueAt && <span className="block text-xs text-gris">{countdown(a.dueAt)}</span>}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => set({ title: a.name, rows: d.tasks.filter((t: any) => t.affairId === a.id) })}
                        className="w-full text-left hover:text-accent"
                      >
                        <Meter value={a.progress} />
                        <span className="chiffres mt-1 block text-xs text-gris">
                          {a.done} sur {a.tasks}, {a.progress} %
                        </span>
                      </button>
                    </td>
                    <td className="whitespace-nowrap">{a.next ? formatDay(a.next, 'court') : 'Aucune'}</td>
                    <td className="num">{num(a.days)}</td>
                    <td>
                      <span className="flex flex-wrap gap-1.5">
                        {a.late > 0 && <Tag tone="critique">{plural(a.late, 'retard')}</Tag>}
                        {a.blocked > 0 && <Tag tone="critique">{plural(a.blocked, 'blocage')}</Tag>}
                        {a.toValidate > 0 && <Tag tone="attention">{a.toValidate} à valider</Tag>}
                        {!a.late && !a.blocked && !a.toValidate && (
                          <span className="text-sm text-gris">{a.done === a.tasks ? 'Terminé' : 'Rien à signaler'}</span>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        ) : (
          <Empty title="Aucun appel d’offres ne mobilise cette activité" icon={FileCheck2}>
            Une affaire apparaît ici dès qu’une tâche est confiée à l’activité.
          </Empty>
        )}
      </Card>
      {trouble.length > 0 && (
        <Card title="Retards et points de blocage" count={trouble.length}>
          <TaskRows rows={trouble} />
        </Card>
      )}
      <Card title="Équipe et contributeurs" count={d.people.length}>
        <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
          {d.people.map((p: any) => {
            const l = LOAD(p.rate);
            return (
              <li key={p.id} className="flex gap-3.5">
                <Avatar person={p} size="lg" presence />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {p.firstName} {p.lastName}
                  </p>
                  <p className="truncate text-xs text-gris">
                    <RoleMark person={p} />
                    {p.jobTitle}
                    {p.presence === 'absent' && p.awayUntil ? `, de retour le ${formatDay(p.awayUntil, 'court')}` : ''}
                  </p>
                  <p className="chiffres mt-1 text-xs">
                    <span className={cx('font-medium', l.text)}>{Math.round(p.rate * 100)} %</span>
                    <span className="text-gris">
                      {' '}
                      de charge, {plural(p.open, 'tâche')}
                      {p.late ? `, ${p.late} en retard` : ''}
                      {p.blocked ? `, ${plural(p.blocked, 'bloquée')}` : ''}
                    </span>
                  </p>
                  <p className="mt-1.5 flex flex-wrap gap-1">
                    {p.skills.slice(0, 4).map((s: any) => (
                      <Tag key={s.name}>{s.name}</Tag>
                    ))}
                    {p.skills.length > 4 && <span className="text-xs text-gris">+{p.skills.length - 4}</span>}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card
          title="Compétences mobilisées"
          count={d.skills.length}
          actions={d.skills.length > 6 && <SearchBox value={text} onChange={setText} placeholder="Compétence" className="w-40" />}
        >
          {d.skills.length ? (
            <div className="max-h-96 overflow-y-auto" tabIndex={0} role="group" aria-label="Liste défilante">
              <table className="grille">
                <thead>
                  <tr>
                    <th>Compétence</th>
                    <th>Demandée par</th>
                    <th>Dans l’équipe</th>
                  </tr>
                </thead>
                <tbody>
                  {skills.map((s: any) => (
                    <tr key={s.name}>
                      <td className="font-medium">
                        {s.name}
                        {s.required && <span className="block text-xs font-normal text-gris">Exigée</span>}
                      </td>
                      <td className="text-gris">
                        {s.affairs.slice(0, 3).join(', ')}
                        {s.affairs.length > 3 && ` et ${plural(s.affairs.length - 3, 'autre')}`}
                      </td>
                      <td>
                        {s.holders.length ? (
                          <span className="flex flex-wrap gap-x-3 gap-y-1">
                            {s.holders.map((h: any) => (
                              <span key={h.id} className="text-sm">
                                {h.name}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="text-attention-texte">Personne{s.others ? `, ${plural(s.others, 'personne')} ailleurs` : ''}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!skills.length && <p className="text-sm text-gris">Aucune compétence ne correspond.</p>}
            </div>
          ) : (
            <Empty title="Aucune compétence demandée pour l’instant" icon={Search} />
          )}
        </Card>
        <Card
          title={one ? `Offres, ${one.name}` : 'Offres et expertises disponibles'}
          count={d.offers.length}
          actions={
            can('offre.gerer', 'offre.gerer.toutes') && (
              <Button small to="/offres">
                Gérer les offres
              </Button>
            )
          }
        >
          {d.offers.length ? (
            <div className="max-h-96 overflow-y-auto" tabIndex={0} role="group" aria-label="Liste défilante">
              <table className="grille">
                <thead>
                  <tr>
                    <th>Offre</th>
                    <th>Version</th>
                    <th className="num">Recommandée sur</th>
                    <th className="num">Retenue</th>
                  </tr>
                </thead>
                <tbody>
                  {d.offers.map((o: any) => (
                    <tr key={o.id}>
                      <td>
                        <Link to={`/offres/${o.id}`} className="font-medium text-accent hover:underline">
                          {o.name}
                        </Link>
                        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-gris">
                          <Swatch color={o.color} />
                          {o.activity}
                        </span>
                      </td>
                      <td>
                        {o.publishedAt ? `V${o.number}` : <Tag tone="attention">Brouillon</Tag>}
                        {o.publishedAt && o.open && <span className="block text-xs text-gris">Nouvelle version en cours</span>}
                      </td>
                      <td className="num">{num(o.suggested)}</td>
                      <td className="num">{num(o.kept)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Aucune offre pour cette activité"
              icon={Layers}
              action={
                can('offre.gerer', 'offre.gerer.toutes') && (
                  <Button small kind="primaire" to="/offres?creer=oui">
                    Créer une offre
                  </Button>
                )
              }
            >
              Les agents IA s’appuient sur les offres publiées pour recommander une réponse.
            </Empty>
          )}
        </Card>
      </div>
      <TasksDetail pick={pick} onClose={() => set(null)} />
    </div>
  );
}
export const EQUIPE_DEFINITIONS: [string, string][] = [
  ['Contribution', 'Tâche confiée à l’activité sur une affaire en cours. Les jalons et les tâches annulées ne comptent pas.'],
  [
    'Charge',
    'Jours de travail restants sur les trois prochaines semaines, divisés par les jours ouvrés de la période. Toutes les affaires de la personne entrent dans le calcul, même hors de l’activité.',
  ],
  ['En retard', 'Échéance passée, tâche ni validée ni en attente de validation.'],
  [
    'Compétence mobilisée',
    'Compétence demandée par le dossier d’une affaire qui mobilise l’activité. Une personne compte à partir du niveau Autonome.',
  ],
  ['Recommandée sur', 'Affaires en cours pour lesquelles l’agent de recherche d’offres a proposé cette offre.'],
];
