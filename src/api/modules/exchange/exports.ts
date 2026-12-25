/** Exports : les données d'un écran, mises en rapport. Tout passe par les routes de lecture : un export ne montre jamais plus que l'écran. */
import { z } from 'zod';
import {
  AVAILABILITIES,
  CATEGORIES,
  CONFIDENCES,
  CONSULTATION_TYPES,
  DELIVERABLE_STATUSES,
  KNOWLEDGE_KINDS,
  NATURES,
  OBLIGATIONS,
  OUTCOMES,
  PRIORITIES,
  REVIEW_STATUSES,
  SENIORITIES,
  SERVICE_TYPES,
  STAGES,
  TASK_STATUSES,
  type Category,
} from '@shared/domain.ts';
import { EXPORT_RIGHT, EXPORTS, EXPORT_KEYS, FORMATS, type ExportKey, type Format } from '@shared/exports.ts';
import { dayOf, formatDay, today } from '@shared/dates.ts';
import { euros, fullName, num, plural } from '@shared/format.ts';
import type { TemplateAnalysis } from '@engine/deck/template.ts';
import { loadFonts } from '@engine/pdf.ts';
import { reportCsv, reportDocx, reportPdf, reportPptx, reportXlsx, SERIES, type Block, type Cell, type Report } from '@engine/report.ts';
import { measured, VERDICTS } from '@engine/capabilities.ts';
import { CAPABILITIES, RESPONSES, SKILL_STATES } from '@shared/offers.ts';
import { AppError, notFound } from '../../kernel/errors.ts';
import { journal } from '../../kernel/journal.ts';
import { file, route, type Ctx, type Route } from '../../kernel/route.ts';
import { meter } from '../../kernel/tenancy.ts';
import { firm } from '../common.ts';
import { templateBytes } from '../decks.ts';

type C = Ctx<any, any>;
type Made = Pick<Report, 'title' | 'subtitle' | 'blocks' | 'confidentiality'> & { name: string };
const d = (x: string | null | undefined): string => (x ? formatDay(dayOf(x), 'num') : ''),
  pct = (x: number | null | undefined): string => (x === null || x === undefined ? 'Sans objet' : `${Math.round(x * 100)} %`),
  money = (x: number | null | undefined): string => (x === null || x === undefined ? 'Sans objet' : euros(x)),
  h1 = (text: string): Block => ({ t: 'h1', text }),
  h2 = (text: string): Block => ({ t: 'h2', text }),
  p = (text: string): Block => ({ t: 'p', text }),
  counted = <T>(list: T[], key: (x: T) => string) =>
    [...Map.groupBy(list, key)].map(([label, l]) => ({ label, value: l.length })).sort((a, b) => b.value - a.value);
/** Libellés des états calculés de couverture, de réponse et de compétence. */
const COVERED_LABEL: Record<string, string> = { ...CAPABILITIES, ...RESPONSES, ...SKILL_STATES };
const LEVELS: Record<string, string> = { bloquant: 'Bloquant', important: 'Important', utile: 'Utile' },
  promised = (list: any[]): Cell[][] =>
    list.map((x) => [
      `${x.code}, ${x.title}`,
      `${measured(x)} : ${x.asked}`,
      x.best ? `${x.best.text}, ${x.best.offer}` : 'Aucun',
      VERDICTS[x.verdict as keyof typeof VERDICTS].label,
    ]);
const proof = (r: any): string[] => [
  ...new Set<string>([
    ...r.proofs.map((x: any) => `Offre « ${x.offer} », ${x.place}${x.page ? `, p. ${x.page}` : ''}${x.note ? ` (${x.note})` : ''}`),
    ...r.against.map((x: any) => `En dessous de la demande : ${x.note} (« ${x.offer} »)`),
    ...(r.people.length ? [r.people.slice(0, 3).join(', ')] : []),
  ]),
];
/** Phrase d'une synthèse rédigée par un modèle, que les constats du dossier n'appuient pas. */
const DOUBTS = { source: 'à vérifier : aucun constat du dossier ne l’appuie', chiffre: 'à vérifier : chiffre absent des constats cités' } as const;
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
  monthOf = (m: string) => `${MONTHS[+m.slice(5) - 1]} ${m.slice(2, 4)}`;
const table = (head: string[], rows: Cell[][], o: Partial<Extract<Block, { t: 'table' }>> = {}): Block => ({ t: 'table', head, rows, ...o });

async function analyse(c: C, id: string): Promise<Made> {
  const a = await c.call('GET', `/affaires/${id}`),
    findings: any[] = (await c.call('GET', `/affaires/${id}/constats`)).filter((f: any) => f.status !== 'rejete'),
    i = await c.call('GET', `/affaires/${id}/indicateurs`),
    brief = await c.call('GET', `/affaires/${id}/synthese`).catch(quiet),
    questions: any[] = (await c.call('GET', `/affaires/${id}/questions`).catch(quiet)) ?? [],
    group = (g: string) => findings.filter((f) => CATEGORIES[f.category as Category].group === g),
    needs = group('exigence').concat(group('reponse')),
    watch = group('vigilance');
  const f = i.forecast,
    blocks: Block[] = [
      h1('Synthèse'),
      {
        t: 'facts',
        items: [
          { label: 'Remise', value: a.dueAt ? formatDay(dayOf(a.dueAt)) : 'Non fixée' },
          { label: 'Prestation', value: SERVICE_TYPES[a.serviceType as keyof typeof SERVICE_TYPES], hint: a.consultationType },
          {
            label: 'Exigences',
            value: String(needs.length),
            hint: plural(needs.filter((x) => x.obligation === 'obligatoire').length, 'obligatoire'),
          },
          { label: 'Capacité démontrée', value: i.coverage.capability === null ? 'Sans objet' : `${i.coverage.capability} %` },
          {
            label: 'Chances estimées',
            value: f ? pct(f.probability) : 'Non calculées',
            hint: f ? `entre ${pct(f.low)} et ${pct(f.high)}` : undefined,
          },
        ],
      },
    ];
  for (const s of (brief?.content ?? []) as { title: string; items: { text: string; doubt?: 'source' | 'chiffre' }[] }[])
    if (s.items.length) blocks.push(h2(s.title), { t: 'list', items: s.items.map((x) => `${x.text}${x.doubt ? ` [${DOUBTS[x.doubt]}]` : ''}`) });
  blocks.push(
    h1('Exigences'),
    { t: 'bars', title: 'Répartition par nature', items: counted(needs, (x) => CATEGORIES[x.category as Category].label) },
    table(
      ['Code', 'Exigence', 'Nature', 'Obligation', 'Priorité', 'Source'],
      needs.map((x) => [
        x.code,
        x.title,
        CATEGORIES[x.category as Category].label,
        OBLIGATIONS[x.obligation as keyof typeof OBLIGATIONS],
        PRIORITIES[x.priority as keyof typeof PRIORITIES],
        [x.sourceDocument, x.sourcePage && `p. ${x.sourcePage}`].filter(Boolean).join(', '),
      ]),
      {
        title: 'Exigences relevées',
        widths: [7, 38, 17, 12, 9, 20],
        slide: [1, 2, 5],
        pick: {
          title: 'Conditions à tenir',
          rows: needs
            .filter((x) => x.category === 'eliminatoire' || x.priority === 'P1')
            .slice(0, 9)
            .map((x) => [
              x.code,
              x.title,
              CATEGORIES[x.category as Category].label,
              '',
              '',
              [x.sourceDocument, x.sourcePage && `p. ${x.sourcePage}`].filter(Boolean).join(', '),
            ]),
        },
      },
    ),
  );
  if (i.coverage.rows.length)
    blocks.push(
      h1('Couverture'),
      {
        t: 'ring',
        title: 'Capacités démontrées',
        items: counted(i.coverage.rows as any[], (r) => COVERED_LABEL[r.capability] ?? r.capability).map((x, k) => ({
          ...x,
          color: SERIES[k % SERIES.length]!,
        })),
        center: `${i.coverage.capability} %`,
      },
      table(
        ['Exigence', 'Capacité', 'Éléments de preuve', 'Réponse'],
        (i.coverage.rows as any[]).map((r) => [
          `${r.code}, ${r.title}`,
          COVERED_LABEL[r.capability] ?? r.capability,
          proof(r).slice(0, 3).join(' ; ') || 'Aucun',
          COVERED_LABEL[r.response] ?? r.response,
        ]),
        {
          title: 'Détail par exigence',
          widths: [40, 16, 30, 14],
          slide: [0, 3],
          pick: {
            title: 'Exigences sans preuve',
            rows: (i.coverage.rows as any[])
              .filter((r) => r.capability === 'aucune' && r.obligation === 'obligatoire')
              .slice(0, 10)
              .map((r) => [`${r.code}, ${r.title}`, '', '', COVERED_LABEL[r.response] ?? r.response]),
          },
        },
      ),
    );
  if (i.skills.length)
    blocks.push(
      h1('Compétences'),
      table(
        ['Compétence', 'Demandée par', 'Personnes', 'État'],
        (i.skills as any[]).map((s) => [
          s.name,
          s.codes.join(', '),
          s.holders
            .slice(0, 4)
            .map((x: any) => x.name)
            .join(', ') || 'Personne',
          COVERED_LABEL[s.state] ?? s.state,
        ]),
        { title: 'Compétences demandées', widths: [26, 18, 38, 18] },
      ),
    );
  if (i.commitments.length)
    blocks.push(
      h1('Engagements'),
      table(['Engagement demandé', 'Demandé', 'Meilleur engagement publié', 'Verdict'], promised(i.commitments), {
        title: 'Engagements demandés et capacités publiées',
        widths: [34, 20, 26, 20],
        pick: { title: 'Engagements à traiter', rows: promised((i.commitments as any[]).filter((x) => x.verdict !== 'tenu').slice(0, 9)) },
      }),
    );
  blocks.push(
    h1('Points à lever'),
    table(
      ['Point', 'Gravité', 'Détail'],
      [
        ...(i.missing as any[]).map((m): Cell[] => [m.title, LEVELS[m.level]!, m.detail]),
        ...watch.map((x): Cell[] => [x.title, CATEGORIES[x.category as Category].label, x.statement]),
      ],
      {
        title: 'Informations manquantes et vigilance',
        widths: [30, 16, 54],
        pick: { title: 'Informations manquantes', rows: (i.missing as any[]).slice(0, 7).map((m) => [m.title, LEVELS[m.level]!, m.detail]) },
      },
    ),
  );
  if (questions.length)
    blocks.push(
      table(
        ['Question', 'Origine', 'Réponse du client'],
        questions.map((q) => [q.text, q.findingCode ?? '', q.answer ?? (q.status === 'a_poser' ? 'À poser' : 'En attente')]),
        {
          title: 'Questions au client',
          widths: [60, 10, 30],
          slide: [0, 2],
          pick: {
            title: 'Questions au client',
            rows: questions
              .filter((q) => !q.answer)
              .slice(0, 7)
              .map((q) => [q.text, '', q.status === 'a_poser' ? 'À poser' : 'En attente']),
          },
        },
      ),
    );
  if (f)
    blocks.push(
      h1('Chances de succès'),
      {
        t: 'bars',
        title: 'Ce qui pèse, en points',
        items: (f.contributions as any[])
          .filter((x) => x.points)
          .map((x) => ({
            label: x.label,
            value: Math.abs(x.points),
            text: `${x.points > 0 ? '+' : '−'}${Math.abs(x.points)}`,
            color: x.points > 0 ? '#1e9960' : '#f30253',
            group: x.points > 0 ? 'Favorable' : 'Défavorable',
          })),
      },
      p(
        `Estimation issue de ${plural(f.sample, 'consultation passée', 'consultations passées')}, fiabilité ${CONFIDENCES[f.reliability as keyof typeof CONFIDENCES].toLowerCase()}. ${f.missing.length ? `Éléments absents du calcul : ${f.missing.map((m: any) => m.label.toLowerCase()).join(', ')}.` : ''}`,
      ),
    );
  return {
    name: `${a.reference} Analyse`,
    title: `Analyse de la consultation, ${a.name}`,
    subtitle: `${a.client.name}${a.consultationRef ? `, consultation ${a.consultationRef}` : ''}. Référence ${a.reference}`,
    confidentiality: a.confidentiality === 'restreinte' ? 'Diffusion restreinte' : undefined,
    blocks,
  };
}
async function conformite(c: C, id: string): Promise<Made> {
  const a = await c.call('GET', `/affaires/${id}`),
    findings = new Map<string, any>((await c.call('GET', `/affaires/${id}/constats`)).map((f: any) => [f.id, f])),
    i = await c.call('GET', `/affaires/${id}/indicateurs`),
    rows = i.coverage.rows as any[];
  return {
    name: `${a.reference} Matrice de conformite`,
    title: 'Matrice de conformité',
    subtitle: `${a.client.name}, ${a.name}`,
    blocks: [
      {
        t: 'facts',
        items: [
          { label: 'Exigences', value: String(rows.length) },
          { label: 'Capacité démontrée', value: i.coverage.capability === null ? 'Sans objet' : `${i.coverage.capability} %` },
          { label: 'Réponses rédigées', value: i.coverage.response === null ? 'Sans objet' : `${i.coverage.response} %` },
        ],
      },
      table(
        [
          'Code',
          'Exigence',
          'Texte du dossier',
          'Source',
          'Nature',
          'Obligation',
          'Capacité',
          'Éléments de preuve',
          'Livrable',
          'État de la réponse',
          'Relecture',
        ],
        rows.map((r) => {
          const f = findings.get(r.id);
          return [
            r.code,
            r.title,
            f?.sourceExcerpt ?? f?.statement ?? '',
            [f?.sourceDocument, f?.sourcePage && `p. ${f.sourcePage}`].filter(Boolean).join(', '),
            f ? NATURES[f.nature as keyof typeof NATURES].label : '',
            OBLIGATIONS[r.obligation as keyof typeof OBLIGATIONS],
            COVERED_LABEL[r.capability] ?? r.capability,
            proof(r).join(' ; '),
            r.deliverables.map((x: any) => `${x.task}, ${x.title}`).join(' ; '),
            COVERED_LABEL[r.response] ?? r.response,
            f ? REVIEW_STATUSES[f.status as keyof typeof REVIEW_STATUSES] : '',
          ];
        }),
        { title: 'Matrice de conformité', widths: [6, 20, 28, 14, 8, 10, 10, 20, 16, 10, 9] },
      ),
    ],
  };
}
const planRows = (tasks: any[], edges: any[]) => {
  const code = new Map(tasks.map((t) => [t.id, t.code]));
  return tasks
    .filter((t) => t.status !== 'annulee')
    .map((t): Cell[] => [
      t.code,
      t.title,
      t.assignee ? fullName(t.assignee) : 'À affecter',
      t.activity?.name ?? '',
      PRIORITIES[t.priority as keyof typeof PRIORITIES],
      TASK_STATUSES[t.status as keyof typeof TASK_STATUSES],
      d(t.startOn),
      d(t.dueOn),
      t.effortDays,
      `${t.progress} %`,
      edges
        .filter((e) => e.taskId === t.id)
        .map((e) => code.get(e.dependsOnId))
        .filter(Boolean)
        .join(', '),
      t.deliverables.map((x: any) => `${x.title} (${DELIVERABLE_STATUSES[x.status as keyof typeof DELIVERABLE_STATUSES].toLowerCase()})`).join(' ; '),
    ]);
};
async function plan(c: C, id: string): Promise<Made> {
  const a = await c.call('GET', `/affaires/${id}`),
    { tasks, edges } = await c.call('GET', `/affaires/${id}/taches`),
    live = (tasks as any[]).filter((t) => t.status !== 'annulee'),
    done = live.filter((t) => t.status === 'validee').length;
  return {
    name: `${a.reference} Plan de travail`,
    title: 'Plan de travail',
    subtitle: `${a.client.name}, ${a.name}`,
    blocks: [
      {
        t: 'facts',
        items: [
          { label: 'Tâches', value: String(live.length), hint: plural(done, 'validée') },
          { label: 'En retard', value: String(live.filter((t) => t.late).length) },
          { label: 'Chemin critique', value: String(live.filter((t) => t.critical).length), hint: 'tâches' },
          { label: 'Remise', value: a.dueAt ? formatDay(dayOf(a.dueAt)) : 'Non fixée' },
        ],
      },
      {
        t: 'bars',
        title: 'Tâches par personne',
        items: counted(
          live.filter((t) => t.status !== 'validee'),
          (t) => (t.assignee ? fullName(t.assignee) : 'À affecter'),
        ),
      },
      table(
        ['Code', 'Tâche', 'Responsable', 'Activité', 'Priorité', 'Statut', 'Début', 'Échéance', 'Charge (j)', 'Avancement', 'Dépend de', 'Livrables'],
        planRows(live, edges),
        { title: 'Plan de travail', widths: [6, 28, 15, 14, 8, 9, 9, 9, 7, 9, 9, 22], slide: [1, 2, 5, 7, 9] },
      ),
    ],
  };
}
async function dossier(c: C, id: string): Promise<Made> {
  const a = await c.call('GET', `/affaires/${id}`),
    { tasks } = await c.call('GET', `/affaires/${id}/taches`),
    i = await c.call('GET', `/affaires/${id}/indicateurs`).catch(quiet),
    live = (tasks as any[]).filter((t) => t.status !== 'annulee'),
    late = live.filter((t) => t.late || t.status === 'bloquee'),
    /* Une tâche en retard se lit dans son tableau : l'alerte qui la nomme y ajoute seulement ce qu'elle retient. */ alerts = (
      (a.health.alerts as any[]) ?? []
    ).filter((x) => !late.some((t) => t.id === x.objectId)),
    holding = new Set(((a.health.alerts as any[]) ?? []).filter((x) => x.kind === 'blocage').map((x) => x.objectId)),
    situation = (t: any): string => {
      const why = t.blockedReason ?? (t.late ? 'En retard' : 'Bloquée');
      return holding.has(t.id) ? `${why.replace(/[.\s]+$/, '')}. D’autres tâches l’attendent.` : why;
    },
    next = live.filter((t) => !['validee', 'a_valider'].includes(t.status)).slice(0, 10),
    steps = (a.flow as any[]) ?? [],
    at = steps.findIndex((s) => s.key === a.step);
  return {
    name: `${a.reference} Point d avancement`,
    title: `Point d’avancement, ${a.name}`,
    subtitle: `${a.client.name}, ${a.reference}`,
    confidentiality: a.confidentiality === 'restreinte' ? 'Diffusion restreinte' : undefined,
    blocks: [
      h1('Situation'),
      {
        t: 'facts',
        items: [
          { label: 'Étape', value: a.stepLabel },
          { label: 'Avancement', value: `${a.health.progress} %` },
          { label: 'Remise', value: a.dueAt ? formatDay(dayOf(a.dueAt)) : 'Non fixée' },
          { label: 'Capacité démontrée', value: i?.coverage.capability === null || !i ? 'Sans objet' : `${i.coverage.capability} %` },
          { label: 'Chances estimées', value: i?.forecast ? pct(i.forecast.probability) : 'Non calculées' },
          { label: 'En retard ou bloquées', value: String(late.length), hint: 'tâches' },
        ],
      },
      h2('Étapes de la réponse'),
      {
        t: 'steps',
        items: [
          {
            title: 'Franchies',
            text:
              steps
                .slice(0, Math.max(0, at))
                .map((s) => s.label)
                .join(', ') || 'Aucune',
          },
          { title: 'En cours', text: a.stepLabel },
          {
            title: 'À venir',
            text:
              steps
                .slice(at + 1)
                .map((s) => s.label)
                .join(', ') || 'Aucune',
          },
        ],
      },
      h1('Vigilance'),
      ...(alerts.length ? [h2('Alertes'), { t: 'list', items: alerts.map((x: any) => `${x.title}. ${x.detail}`) } as Block] : []),
      ...(late.length
        ? [
            table(
              ['Tâche', 'Responsable', 'Échéance', 'Situation'],
              late.map((t) => [`${t.code}, ${t.title}`, t.assignee ? fullName(t.assignee) : 'À affecter', d(t.dueOn), situation(t)]),
              { title: 'Tâches en retard ou bloquées', widths: [36, 20, 14, 30] },
            ),
          ]
        : [p('Aucune tâche en retard ni bloquée.')]),
      ...(i?.missing.length
        ? [
            table(
              ['Point', 'Gravité'],
              i.missing.map((m: any) => [m.title, LEVELS[m.level]!]),
              { title: 'Informations à obtenir', widths: [4, 1] },
            ),
          ]
        : []),
      h1('Suite'),
      table(
        ['Tâche', 'Responsable', 'Échéance'],
        next.map((t) => [`${t.code}, ${t.title}`, t.assignee ? fullName(t.assignee) : 'À affecter', d(t.dueOn)]),
        { title: 'Prochaines échéances', widths: [50, 25, 15] },
      ),
    ],
  };
}
async function direction(c: C, own = false): Promise<Made> {
  const r = await c.call('GET', own ? '/pilotage/commercial' : '/pilotage/direction', undefined, c.query.filtres),
    k = r.kpis,
    f = r.forecast,
    who = `${c.user.firstName} ${c.user.lastName}`;
  return {
    name: own ? `Portefeuille de ${who} ${r.to}` : `Direction ${r.to}`,
    title: own ? 'Tableau de bord commercial' : 'Tableau de bord de direction',
    subtitle: `${own ? who : r.label}, du ${formatDay(r.from)} au ${formatDay(r.to)}`,
    blocks: [
      h1('Activité'),
      {
        t: 'facts',
        items: [
          { label: 'Affaires en cours', value: String(k.open), hint: `${k.risk} à risque` },
          { label: 'Opportunités identifiées', value: String(r.identified.count) },
          { label: 'Offres remises', value: String(k.sent) },
          { label: 'Taux de réussite', value: pct(k.rate), hint: `${plural(k.won, 'gagnée')}, ${plural(k.lost, 'perdue')}` },
          ...(r.seePrice
            ? [
                { label: 'Montant gagné', value: money(k.amountWon) },
                { label: 'Montant en cours', value: money(f.worth), hint: plural(f.priced, 'affaire chiffrée', 'affaires chiffrées') },
              ]
            : []),
        ],
      },
      {
        t: 'ring',
        title: 'Répartition par statut',
        items: r.status
          .filter((s: any) => s.count)
          .map((s: any, i: number) => ({ label: s.label, value: s.count, color: SERIES[i % SERIES.length] })),
      },
      {
        t: 'columns',
        title: 'Remises et résultats par mois',
        labels: r.months.map((m: any) => monthOf(m.month)),
        series: [
          { name: 'Remises', color: SERIES[0]!, values: r.months.map((m: any) => m.sent) },
          { name: 'Gagnées', color: SERIES[3]!, values: r.months.map((m: any) => m.won) },
          { name: 'Perdues', color: SERIES[4]!, values: r.months.map((m: any) => m.lost) },
        ],
      },
      h1('Prévisions'),
      {
        t: 'facts',
        items: [
          { label: 'Affaires estimées', value: String(f.estimated) },
          { label: 'Gains attendus', value: num(f.expected), hint: 'affaires' },
          ...(r.seePrice ? [{ label: 'Montant pondéré', value: money(f.weighted), hint: 'montant multiplié par les chances' }] : []),
        ],
      },
      table(
        ['Affaire', 'Client', 'Étape', 'Remise', 'Chances', ...(r.seePrice ? ['Montant', 'Pondéré'] : [])],
        f.rows.map((x: any) => [
          `${x.reference}, ${x.name}`,
          x.client,
          x.stepLabel ?? STAGES[x.stage as keyof typeof STAGES].label,
          d(x.dueAt),
          pct(x.probability),
          ...(r.seePrice ? [x.worth, x.weighted] : []),
        ]),
        {
          title: 'Affaires en cours et chances',
          widths: [34, 20, 14, 11, 9, 13, 13],
          formats: { 5: 'euro', 6: 'euro' },
          slide: r.seePrice ? [0, 1, 3, 4, 5, 6] : undefined,
        },
      ),
      h1('Vigilance'),
      table(
        ['Affaire', 'Client', 'Responsable', 'Remise', 'Situation'],
        r.attention.map((x: any) => [`${x.reference}, ${x.name}`, x.client, x.owner, d(x.dueAt), x.summary]),
        { title: 'Affaires à surveiller', widths: [28, 18, 16, 10, 28] },
      ),
      table(
        ['Activité', 'Affaires', 'Contributions ouvertes', 'En retard', 'Jours restants'],
        r.byActivity.map((x: any) => [x.label, x.affairs, x.tasks, x.late, x.days]),
        { title: 'Expertises mobilisées', widths: [36, 14, 20, 14, 16] },
      ),
    ],
  };
}
async function equipe(c: C): Promise<Made> {
  const r = await c.call('GET', '/pilotage/equipe', undefined, c.query.filtres),
    k = r.counts,
    names = r.activities.filter((a: any) => r.scope.includes(a.id)).map((a: any) => a.name);
  return {
    name: `Activite ${today()}`,
    title: 'Tableau de bord d’activité',
    subtitle: names.length > 3 ? plural(names.length, 'activité') : names.join(', '),
    blocks: [
      h1('Affaires à traiter'),
      {
        t: 'facts',
        items: [
          { label: 'Affaires', value: String(k.affairs) },
          { label: 'Contributions ouvertes', value: String(k.open), hint: plural(k.days, 'jour restant', 'jours restants') },
          { label: 'En retard', value: String(k.late) },
          { label: 'Bloquées', value: String(k.blocked) },
          { label: 'À valider', value: String(k.toValidate) },
          { label: 'Offres publiées', value: String(k.offers) },
        ],
      },
      table(
        ['Affaire', 'Client', 'Remise', 'Contributions', 'En retard', 'Avancement'],
        r.affairs.map((a: any) => [`${a.reference}, ${a.name}`, a.client, d(a.dueAt), `${a.done} sur ${a.tasks}`, a.late, `${a.progress} %`]),
        { title: 'Affaires qui mobilisent l’activité', widths: [36, 20, 12, 12, 10, 10] },
      ),
      h1('Équipe'),
      {
        t: 'bars',
        title: 'Charge sur trois semaines, en jours',
        items: r.people.map((x: any) => ({ label: fullName(x), value: x.days, text: `${num(x.days)} j, ${pct(x.rate)}` })),
      },
      table(
        ['Personne', 'Tâches', 'En retard', 'Charge', 'Compétences'],
        r.people.map((x: any) => [
          fullName(x),
          x.open,
          x.late,
          pct(x.rate),
          x.skills
            .slice(0, 5)
            .map((s: any) => s.name)
            .join(', '),
        ]),
        { title: 'Charge et compétences', widths: [22, 10, 10, 10, 48] },
      ),
      table(
        ['Compétence', 'Affaires', 'Dans l’équipe', 'Ailleurs'],
        r.skills.map((s: any) => [
          s.name,
          s.affairs.join(', '),
          s.holders.map((x: any) => x.name).join(', ') || 'Personne',
          Math.max(0, s.others - s.holders.length),
        ]),
        { title: 'Compétences demandées par les affaires', widths: [24, 28, 38, 10] },
      ),
      h1('Offres'),
      table(
        ['Offre', 'Activité', 'Version', 'Proposée sur', 'Retenue'],
        r.offers.map((o: any) => [o.name, o.activity, o.publishedAt ? `V${o.number}` : 'Brouillon', o.suggested, o.kept]),
        { title: 'Offres mobilisables', widths: [42, 24, 12, 12, 10] },
      ),
      h1('Retards et blocages'),
      table(
        ['Tâche', 'Affaire', 'Responsable', 'Échéance', 'Situation'],
        r.tasks
          .filter((t: any) => t.late || t.status === 'bloquee')
          .map((t: any) => [
            `${t.code}, ${t.title}`,
            `${t.reference}, ${t.client}`,
            t.assignee ? fullName(t.assignee) : 'À affecter',
            d(t.dueOn),
            t.blockedReason ?? 'En retard',
          ]),
        { title: 'Contributions en retard ou bloquées', widths: [36, 14, 18, 12, 20] },
      ),
    ],
  };
}
async function travail(c: C): Promise<Made> {
  const r = await c.call('GET', '/pilotage/travail'),
    k = r.counts;
  return {
    name: `Mes taches ${today()}`,
    title: 'Mes tâches',
    subtitle: `${c.user.firstName} ${c.user.lastName}, ${formatDay(today())}`,
    blocks: [
      {
        t: 'facts',
        items: [
          { label: 'Ouvertes', value: String(k.open), hint: plural(k.days, 'jour restant', 'jours restants') },
          { label: 'En retard', value: String(k.late) },
          { label: 'Sous sept jours', value: String(k.week) },
          { label: 'Bloquées', value: String(k.blocked) },
          { label: 'En attente d’une autre', value: String(k.waiting) },
          { label: 'Validées', value: String(k.done) },
        ],
      },
      ...(r.alerts.length ? [h2('Alertes'), { t: 'list', items: r.alerts.map((a: any) => `${a.title}. ${a.detail}`) } as Block] : []),
      table(
        ['Code', 'Tâche', 'Affaire', 'Priorité', 'Statut', 'Échéance', 'Avancement', 'Attend', 'Attendue par'],
        r.tasks.map((t: any) => [
          t.code,
          t.title,
          `${t.reference}, ${t.client}`,
          PRIORITIES[t.priority as keyof typeof PRIORITIES],
          TASK_STATUSES[t.status as keyof typeof TASK_STATUSES],
          d(t.dueOn),
          `${t.progress} %`,
          t.waitingFor.map((w: any) => w.code).join(', '),
          t.awaitedBy.map((w: any) => w.code).join(', '),
        ]),
        { title: 'Tâches', widths: [6, 28, 20, 9, 10, 10, 9, 8, 9] },
      ),
    ],
  };
}
async function portefeuille(c: C): Promise<Made> {
  const rows: any[] = await c.call('GET', '/affaires', undefined, { etat: c.query.filtres.etat ?? 'toutes' });
  return {
    name: `Portefeuille ${today()}`,
    title: 'Portefeuille d’affaires',
    subtitle: `Situation au ${formatDay(today())}`,
    blocks: [
      { t: 'bars', title: 'Affaires par étape', items: counted(rows, (a) => a.stepLabel) },
      table(
        [
          'Référence',
          'Affaire',
          'Client',
          'Prestation',
          'Consultation',
          'Responsable',
          'Division',
          'Étape',
          'Reçue le',
          'Remise',
          'Avancement',
          'Montant HT',
          'Résultat',
        ],
        rows.map((a) => [
          a.reference,
          a.name,
          a.client.name,
          SERVICE_TYPES[a.serviceType as keyof typeof SERVICE_TYPES],
          a.consultationType,
          fullName(a.owner),
          a.division?.name ?? '',
          a.stepLabel,
          d(a.receivedOn),
          d(a.dueAt),
          `${a.health.progress} %`,
          a.amount?.sell ?? null,
          a.outcome ? OUTCOMES[a.outcome as keyof typeof OUTCOMES] : '',
        ]),
        { title: 'Affaires', widths: [11, 22, 16, 9, 9, 13, 13, 11, 9, 9, 8, 11, 9], formats: { 11: 'euro' }, slide: [1, 2, 7, 9, 12] },
      ),
    ],
  };
}
async function offres(c: C): Promise<Made> {
  const rows: any[] = (await c.call('GET', '/offres')).filter((o: any) => o.live),
    full = await Promise.all(rows.map((o) => c.call('GET', `/offres/${o.id}`))),
    live = full.map((o) => ({ o, v: o.versions.find((v: any) => v.status === 'publiee') })).filter((x) => x.v);
  return {
    name: `Catalogue d offres ${today()}`,
    title: 'Catalogue d’offres',
    subtitle: `${plural(live.length, 'offre publiée', 'offres publiées')}, situation au ${formatDay(today())}`,
    blocks: [
      table(
        ['Référence', 'Offre', 'Activité', 'Responsable', 'Prestations', 'Compétences', 'Document de référence', 'Publiée le'],
        live.map(({ o, v }) => [
          o.reference,
          v.name,
          o.activity,
          o.owner ? fullName(o.owner) : '',
          v.serviceTypes.map((s: string) => SERVICE_TYPES[s as keyof typeof SERVICE_TYPES] ?? s).join(', '),
          v.skills.join(', '),
          v.pdfName,
          d(v.publishedAt),
        ]),
        { title: 'Catalogue', widths: [9, 26, 16, 14, 12, 26, 20, 9], slide: [1, 2, 3, 5] },
      ),
      ...live.flatMap(({ o, v }): Block[] => [
        h1(v.name),
        p(`${o.activity}${o.owner ? `, ${fullName(o.owner)}` : ''}. Version ${v.number}, publiée le ${d(v.publishedAt)}.`),
        p(v.positioning),
        ...(v.needs.length ? [h2('Besoins couverts'), { t: 'list', items: v.needs } as Block] : []),
        ...(v.strengths.length ? [h2('Éléments différenciants'), { t: 'list', items: v.strengths } as Block] : []),
        ...(v.deliverables.length ? [h2('Livrables'), { t: 'list', items: v.deliverables } as Block] : []),
      ]),
    ],
  };
}
async function competences(c: C): Promise<Made> {
  const r = await c.call('GET', '/competences'),
    rows = (r.skills as any[]).flatMap((s): Cell[][] =>
      (s.people.length ? s.people : [null]).map((x: any) => [
        s.name,
        s.category,
        s.activity ?? '',
        x ? (x.name ?? fullName(r.people.find((q: any) => q.id === x.id) ?? { firstName: '', lastName: '' })) : 'Personne',
        x ? r.levels[x.level] : '',
      ]),
    );
  return {
    name: `Competences ${today()}`,
    title: 'Compétences des équipes',
    subtitle: `Situation au ${formatDay(today())}`,
    blocks: [
      {
        t: 'bars',
        title: 'Personnes par compétence',
        items: (r.skills as any[])
          .map((s) => ({ label: s.name, value: s.people.length }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 24),
      },
      table(['Compétence', 'Famille', 'Activité', 'Collaborateur', 'Niveau'], rows, {
        title: 'Compétences et niveaux',
        widths: [26, 18, 24, 22, 12],
      }),
    ],
  };
}
async function consultants(c: C): Promise<Made> {
  const rows: any[] = await c.call('GET', '/consultants'),
    rate = c.user.permissions.has('staffing.tjm.voir');
  return {
    name: `Vivier ${today()}`,
    title: 'Vivier de consultants',
    subtitle: `Situation au ${formatDay(today())}`,
    blocks: [
      table(
        [
          'Nom',
          'Prénom',
          'Intitulé',
          'Séniorité',
          'Années d’expérience',
          'Ville',
          ...(rate ? ['TJM'] : []),
          'Compétences',
          'Certifications',
          'Langues',
          'Disponibilité',
          'Disponible le',
        ],
        rows.map((k) => [
          k.lastName,
          k.firstName,
          k.title,
          SENIORITIES[k.seniority as keyof typeof SENIORITIES],
          k.years,
          k.city,
          ...(rate ? [k.dailyRate] : []),
          k.skills.map((s: any) => s.name).join(', '),
          k.certifications.join(', '),
          k.languages.map((l: any) => `${l.name} ${l.level}`).join(', '),
          AVAILABILITIES[k.availability as keyof typeof AVAILABILITIES].label,
          d(k.availableFrom),
        ]),
        { title: 'Consultants' },
      ),
    ],
  };
}
async function clients(c: C): Promise<Made> {
  const rows: any[] = await c.call('GET', '/clients');
  return {
    name: `Clients ${today()}`,
    title: 'Clients',
    subtitle: `Situation au ${formatDay(today())}`,
    blocks: [
      table(
        ['Nom', 'Secteur', 'Taille', 'Ville', 'Site web', 'Affaires', 'Gagnées', 'Décidées'],
        rows.map((k) => [k.name, k.sector, k.sizeLabel, k.city, k.website, k.affairs, k.won, k.decided]),
        { title: 'Clients', widths: [26, 16, 14, 12, 20, 8, 8, 8] },
      ),
    ],
  };
}
async function connaissances(c: C): Promise<Made> {
  const rows: any[] = (await c.call('GET', '/connaissance')).filter((k: any) => k.status === 'publie');
  return {
    name: `Base de connaissance ${today()}`,
    title: 'Base de connaissance',
    subtitle: `${plural(rows.length, 'enseignement publié', 'enseignements publiés')}`,
    blocks: [
      table(
        ['Titre', 'Nature', 'Contenu', 'Étiquettes', 'Source'],
        rows.map((k) => [k.title, KNOWLEDGE_KINDS[k.kind as keyof typeof KNOWLEDGE_KINDS], k.body, k.tags.join(', '), k.sourceLabel]),
        { title: 'Enseignements', widths: [22, 12, 46, 14, 18] },
      ),
    ],
  };
}
async function historique(c: C): Promise<Made> {
  const rows = await c.db.q<any>(`select * from past_deals order by decided_on desc nulls last`),
    priced = c.user.permissions.has('chiffrage.voir');
  return {
    name: `Consultations passees ${today()}`,
    title: 'Consultations passées',
    blocks: [
      table(
        [
          'Intitulé',
          'Client',
          'Résultat',
          'Secteur',
          'Prestation',
          'Type',
          ...(priced ? ['Montant', 'Budget du client'] : []),
          'Reçue le',
          'Remise le',
          'Décidée le',
          'Commentaire',
        ],
        rows.map((k) => [
          k.label,
          k.clientName,
          OUTCOMES[k.outcome as keyof typeof OUTCOMES],
          k.sector,
          k.serviceType ? SERVICE_TYPES[k.serviceType as keyof typeof SERVICE_TYPES] : '',
          k.consultationType ? CONSULTATION_TYPES[k.consultationType as keyof typeof CONSULTATION_TYPES] : '',
          ...(priced ? [k.amount, k.budget] : []),
          d(k.receivedOn),
          d(k.submittedOn),
          d(k.decidedOn),
          k.note,
        ]),
        { title: 'Consultations passées' },
      ),
    ],
  };
}
/** Une partie fermée à la personne disparaît du rapport, sans l'empêcher. */
const quiet = (e: unknown) => {
  if (e instanceof AppError && [403, 404].includes(e.status)) return null;
  throw e;
};
const BUILDERS: Record<ExportKey, (c: C, id: string) => Promise<Made>> = {
  analyse,
  conformite,
  plan,
  dossier,
  direction: (c) => direction(c),
  commercial: (c) => direction(c, true),
  equipe,
  travail,
  portefeuille,
  offres,
  competences,
  consultants,
  clients,
  connaissances,
  historique,
};

export async function produce(c: C, key: ExportKey, format: Format, affairId = ''): Promise<{ bytes: Uint8Array; name: string; mime: string }> {
  const made = await BUILDERS[key](c, affairId),
    r: Report = { ...made, firm: (await firm(c.db)).name, author: `${c.user.firstName} ${c.user.lastName}`, date: today() };
  const slides = async () => {
    const t = await c.db.one<any>(`select * from deck_templates order by is_default desc limit 1`);
    return reportPptx(r, { template: await templateBytes(c.host, c.db, t), analysis: t.analysis as TemplateAnalysis });
  };
  const bytes =
    format === 'pdf'
      ? await reportPdf(r, await loadFonts((n) => c.core.asset(n)))
      : format === 'docx'
        ? await reportDocx(r)
        : format === 'xlsx'
          ? await reportXlsx(r)
          : format === 'pptx'
            ? await slides()
            : reportCsv(r);
  return { bytes, name: `${made.name}.${format}`.replace(/[/\\:*?"<>|]/g, ' '), mime: FORMATS[format].mime };
}
const query = z
  .object({
    format: z.enum(Object.keys(FORMATS) as [Format, ...Format[]]).default('pdf'),
    du: z.string().optional(),
    au: z.string().optional(),
    division: z.string().optional(),
    activite: z.string().optional(),
    commercial: z.string().optional(),
    client: z.string().optional(),
    type: z.string().optional(),
    etat: z.string().optional(),
  })
  .transform(({ format, ...filtres }) => ({
    format,
    filtres: Object.fromEntries(Object.entries(filtres).filter(([, v]) => v)) as Record<string, string>,
  }));
const tag = 'Import et export';
async function answer(c: C, key: string, affair: boolean): Promise<Response> {
  const def = EXPORTS[key as ExportKey];
  if (!def || !!def.affair !== affair) throw notFound('Export');
  if (!def.own && !c.user.permissions.has(EXPORT_RIGHT)) throw new AppError(403, 'interdit', 'Votre profil n’ouvre pas l’export des données.');
  if (affair) {
    if (def.affair !== 'lecture' && !(def.affair as string[]).some((x) => c.can(x as never)))
      throw new AppError(403, 'interdit', 'Cet export demande des droits sur l’affaire que vous n’avez pas.');
  } else if (!def.permission!.some((x) => c.user.permissions.has(x))) throw new AppError(403, 'interdit', 'Votre profil n’ouvre pas cet export.');
  const { format } = c.query as z.output<typeof query>;
  if (!def.formats.includes(format))
    throw new AppError(400, 'invalide', `« ${def.label} » s’exporte en ${def.formats.map((f) => FORMATS[f].label).join(', ')}.`);
  const out = await produce(c, key as ExportKey, format, c.affair?.id);
  await c.db.tx(async (t) => {
    await journal(
      t,
      c.user,
      {
        action: 'exporter',
        objectType: 'donnees',
        affairId: c.affair?.id ?? null,
        summary: `Export « ${def.label} » en ${FORMATS[format].label}`,
        details: { format, taille: out.bytes.length },
      },
      c.requestId,
    );
    await meter(t, 'exports');
  });
  return file(out.bytes, out.name, out.mime);
}
export const exportRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/exports',
    tag,
    summary: 'Documents que l’on peut produire',
    access: 'connecte',
    handler: (c) =>
      EXPORT_KEYS.filter(
        (k) =>
          !EXPORTS[k].affair &&
          (EXPORTS[k].own || c.user.permissions.has(EXPORT_RIGHT)) &&
          EXPORTS[k].permission!.some((p) => c.user.permissions.has(p)),
      ).map((key) => ({ key, ...EXPORTS[key] })),
  }),
  route({
    method: 'GET',
    path: '/exports/:document',
    tag,
    summary:
      'Produire un document : direction, commercial, equipe, travail, portefeuille, offres, competences, consultants, clients, connaissances, historique',
    access: 'connecte',
    query,
    handler: (c) => answer(c, c.params.document!, false),
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/rapports/:document',
    tag,
    summary: 'Produire un document d’une affaire : analyse, conformite, plan, dossier',
    access: { affaire: 'lecture' },
    query,
    handler: (c) => answer(c, c.params.document!, true),
  }),
];
