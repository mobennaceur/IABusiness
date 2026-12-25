/** Audit qualité par règles : couverture, contradictions entre textes et dossier, tenue du planning, qualité rédactionnelle. */
import type { AuditAxis, Severity } from '@shared/domain.ts';
import { AUDIT_AXES } from '@shared/domain.ts';
import { businessDaysBetween, findDates, formatDay, type Day } from '@shared/dates.ts';
import { lcFirst, listFr, num, ofName, plural, withArticle } from '@shared/format.ts';
import { systemsIn, technologiesIn } from '../analysis/rules.ts';
import { isSubCriterion, markOf } from '../analysis/types.ts';
import { slaValues, UNIT_LABEL, volumesIn, weaker, type SlaValue } from '../analysis/values.ts';
import { clientText, isGuess, saidByClient, type Lesson, type PlanFinding } from '../planning/packages.ts';
import { project, type Edge } from '../planning/schedule.ts';
import { containment, jaccard, normalize, sentences, stems, truncate } from '../text.ts';

export interface AuditTask {
  id: string;
  code: string;
  title: string;
  kind: string;
  gate: string | null;
  status: string;
  assigneeId: string | null;
  assigneeName: string | null;
  acceptance: { text: string; done: boolean }[];
  findingIds: string[];
  startOn: Day | null;
  dueOn: Day | null;
  effortDays: number | null;
  progress: number;
}
export interface AuditDeliverable {
  id: string;
  title: string;
  section: string | null;
  status: string;
  required: boolean;
  taskId: string;
  taskCode: string;
  content: string;
}
export interface AuditInput {
  clientName: string;
  serviceType: string;
  today: Day;
  dueDay: Day | null;
  findings: PlanFinding[];
  tasks: AuditTask[];
  edges: Edge[];
  deliverables: AuditDeliverable[];
  settled: Set<string>;
  missions?: {
    id: string;
    title: string;
    headcount: number;
    shortlisted: { name: string; confirmed: boolean; rateGap: number | null; late?: boolean }[];
  }[];
  /** Enseignements d'affaires passées que l'équipe a retenus pour celle-ci. */
  lessons?: Lesson[];
}
export interface AuditFinding {
  axis: AuditAxis;
  rule: string;
  severity: Severity;
  objectType: string | null;
  objectId: string | null;
  objectLabel: string;
  passage: string | null;
  problem: string;
  suggestion: string;
  rationale: string;
}

/** Formulations creuses : le remplacement attendu est toujours un fait. */
const HOLLOW: [RegExp, string, string][] = [
  [/il convient de (noter|souligner|rappeler) que\s*/i, 'Amorce sans contenu', 'Commencer directement par le fait.'],
  [
    /dans un (contexte|monde|environnement) (où|en constante|toujours plus|de plus en plus)[^,.]*,?\s*/i,
    'Introduction applicable à tout sujet',
    'Citer la situation du client : volumes, délais, difficulté constatée.',
  ],
  [/à l['’]ère (de|du|des)[^,.]*,?\s*/i, 'Introduction applicable à tout sujet', 'Citer la situation du client.'],
  [/(véritable|puissant|formidable) (levier|atout|catalyseur)/i, 'Qualificatif sans mesure', 'Indiquer le gain attendu et la manière de le mesurer.'],
  [
    /au c(œ|oe)ur (de|du|des) (la |notre |votre )?(transformation|stratégie|démarche|préoccupations?)/i,
    'Formule convenue',
    'Dire ce qui est fait, par qui, à quel moment.',
  ],
  [
    /forts? de (notre|nos|son|ses|leur)[^,.]*(expérience|expertise|savoir-faire)[^,.]*,?\s*/i,
    'Expérience affirmée sans preuve',
    'Citer une référence : client, année, périmètre, résultat.',
  ],
  [
    /(expertise|expérience|savoir-faire) (reconnue?|éprouvée?|avérée?|solide|unique)/i,
    'Expérience affirmée sans preuve',
    'Citer une référence vérifiable.',
  ],
  [
    /(solution|approche|démarche|méthodologie) (robuste|innovante|éprouvée|holistique|unique|globale et intégrée|clé en main|sur mesure)/i,
    'Qualificatif interchangeable',
    'Remplacer l’adjectif par la caractéristique technique ou organisationnelle qui le justifie.',
  ],
  [/clé en main|best[- ]in[- ]class|état de l['’]art|world[- ]class|next[- ]gen/i, 'Terme promotionnel', 'Décrire précisément ce qui est livré.'],
  [
    /(partenaire|acteur) (de confiance|privilégié|incontournable)/i,
    'Argument applicable à tout fournisseur',
    'Décrire l’engagement qui fonde cette confiance : pénalité, garantie, présence.',
  ],
  [
    /(accompagn\w+|satisfaction) (personnalisée?|optimale?|sur mesure|au quotidien)/i,
    'Promesse vague',
    'Préciser la fréquence, l’interlocuteur et le livrable.',
  ],
  [
    /excellence opérationnelle|synergies?|valeur ajoutée|haute qualité|qualité optimale|meilleures pratiques du marché|en toute sérénité|de manière (optimale|fluide|proactive)/i,
    'Expression creuse',
    'Supprimer, ou remplacer par un indicateur.',
  ],
  [
    /équipes? (passionnée|dédiée et|hautement qualifiée|engagée et)/i,
    'Équipe décrite par des adjectifs',
    'Nommer les profils, leur ancienneté et leur disponibilité.',
  ],
];
const PROMISE =
  /\b(garanti(?:r|e|es|ssons|t)|100 ?%|zéro (?:défaut|interruption|risque|perte)|sans aucun(?:e)? (?:impact|risque|interruption)|quelle que soit|immédiatement|parfaitement|totalement|toujours disponible)\b/i;
const PROOF =
  /\d|grâce à|au moyen de|par (?:une|un|la|le|des)|mesuré|indicateur|pénalité|astreinte|réplication|procédure|test|contrôl|supervis|mois/i;
/** Choix qui s'excluent dans une même offre. */
const EXCLUSIVE: { label: string; options: [RegExp, string][] }[] = [
  {
    label: 'hébergeur',
    options: [
      [/\baws\b|amazon web/, 'AWS'],
      [/\bazure\b(?! (?:ad|active directory|devops|entra))/, 'Azure'],
      [/google cloud|\bgcp\b/, 'Google Cloud'],
      [/\boci\b|oracle cloud/, 'OCI'],
      [/\bovh/, 'OVHcloud'],
    ],
  },
  {
    label: 'cadre de développement mobile',
    options: [
      [/flutter/, 'Flutter'],
      [/react native/, 'React Native'],
      [/developpement natif|kotlin|swift/, 'natif'],
      [/application web progressive|\bpwa\b/, 'application web progressive'],
    ],
  },
  {
    label: 'base de données applicative',
    options: [
      [/postgresql/, 'PostgreSQL'],
      [/mongodb/, 'MongoDB'],
      [/mysql/, 'MySQL'],
    ],
  },
];
/** « Azure a été étudié puis écarté » compare, comme le demande le dossier : ce n'est pas un second choix. */
const REJECTED =
  /\becarte|\betudie|\bcompar|\balternative|\bplutot que\b|\bnon retenu|\brejete|\bau lieu d|\bcontrairement|\bn'est pas retenu|\babandonne/;
/** Une quantité partielle n'est pas une erreur sur le total du client. */
/** Ce qui réduit un ensemble à une partie : « critiques », « prioritaires », « externes ». */
const SUBSET =
  /^(?:critiques?|sensibles?|vitale?s?|vitaux|principa\w+|prioritaires?|secondaires?|essentiel\w*|standards?|courante?s?|externes?|internes?|restante?s?|concernee?s?|pilotes?|majeure?s?|strategiques?|importante?s?|recente?s?|ancien\w*|nouve\w+|metiers?|distante?s?|regionale?s?|regionaux|locale?s?|locaux|actifs?|actives?|simultane\w*|physiques?|virtuel\w*)$/;
const PARTIAL =
  /\b(?:vagues?|puis|premiere?s?|seconde?s?|deuxieme|ensuite|dont|d'abord|pilotes?|par (?:groupes?|lots?|etapes?)|restante?s?|autres|tranches?|chaque|chacun)\b/;
const FORBIDDEN: { when: RegExp; found: RegExp; unless?: RegExp; problem: string; fix: string }[] = [
  {
    when: /aucun acces direct aux bases/,
    found: /acces direct (a|aux) (la )?bases?|connexion directe a la base|lecture directe (de|dans) la base|requetes? directes?/,
    problem: 'Le texte prévoit un accès direct à une base de données, exclu par le dossier.',
    fix: 'Faire passer l’échange par la plateforme d’API du client.',
  },
  {
    when: /territoire francais/,
    found: /francfort|irlande|dublin|pays-bas|stockholm|union europeenne/,
    unless: /^(?!.*(?:francfort|irlande|dublin|pays-bas|stockholm)).*(?:territoire francais|\ben france\b)/,
    problem: 'La localisation proposée sort du territoire français exigé pour les données.',
    fix: 'Retenir une région située en France et en apporter la preuve.',
  },
  {
    when: /niveau 1 reste assure/,
    found: /prenons en charge le niveau 1|centre de services de niveau 1|assurons le niveau 1/,
    problem: 'Le texte prend en charge le niveau 1, conservé par le client.',
    fix: 'Limiter le périmètre aux niveaux 2 et 3 et décrire l’interface avec le niveau 1 du client.',
  },
];
const METRIC: Record<string, string> = {
  disponibilite: 'une disponibilité de',
  prise_en_charge: 'une prise en charge en',
  retablissement: 'un rétablissement en',
  rto: 'un délai de reprise (RTO) de',
  rpo: 'une perte de données (RPO) de',
};

export function auditByRules(a: AuditInput): AuditFinding[] {
  const out: AuditFinding[] = [],
    add = (
      axis: AuditAxis,
      rule: string,
      severity: Severity,
      object: { type: string; id: string; label: string } | null,
      passage: string | null,
      problem: string,
      suggestion: string,
      rationale: string,
    ) =>
      out.push({
        axis,
        rule,
        severity,
        objectType: object?.type ?? null,
        objectId: object?.id ?? null,
        objectLabel: object?.label ?? 'Ensemble du dossier',
        passage: passage && truncate(passage, 420),
        problem,
        suggestion,
        rationale,
      });
  const tasks = a.tasks.filter((t) => t.status !== 'annulee'),
    byTask = new Map(tasks.map((t) => [t.id, t])),
    written = a.deliverables.filter((d) => d.content.trim().length > 40),
    T = (t: AuditTask) => ({ type: 'tache', id: t.id, label: `${t.code} ${t.title}` }),
    D = (d: AuditDeliverable) => ({ type: 'livrable', id: d.id, label: d.title });
  const dossier = clientText(a.findings),
    corpus = normalize(written.map((d) => d.content).join(' \n ')),
    corpusStems = new Set(stems(corpus)),
    required = a.findings.filter((f) => f.obligation === 'obligatoire' && !isGuess(f));
  const covering = new Map<string, AuditTask[]>();
  for (const t of tasks) for (const f of t.findingIds) covering.set(f, [...(covering.get(f) ?? []), t]);

  // Conformité ----------------------------------------------------------------------------
  const orphan = required.filter((f) => f.category !== 'critere' && !covering.has(f.id) && f.value?.kind !== 'date');
  for (const f of orphan.slice(0, 8))
    add(
      'conformite',
      'couverture',
      f.category === 'eliminatoire' ? 'bloquante' : 'majeure',
      { type: 'exigence', id: f.id, label: `${f.code} ${f.title}` },
      f.statement,
      'Exigence obligatoire sans contribution rattachée.',
      `Rattacher ${f.code} à une tâche existante ou créer la contribution manquante.`,
      'Une exigence obligatoire sans réponse expose à une perte de points, voire au rejet de l’offre.',
    );
  for (const f of a.findings.filter((x) => x.category === 'eliminatoire' && covering.has(x.id)))
    if (!covering.get(f.id)!.some((t) => t.status === 'validee'))
      add(
        'conformite',
        'eliminatoire',
        'bloquante',
        { type: 'exigence', id: f.id, label: `${f.code} ${f.title}` },
        f.statement,
        'Condition éliminatoire dont le contrôle n’est pas validé.',
        `Terminer et faire valider : ${covering.get(f.id)![0]!.title}.`,
        'Le non-respect de cette condition entraîne le rejet de l’offre, quelle que soit sa qualité.',
      );
  for (const d of a.deliverables.filter((x) => x.required && byTask.has(x.taskId))) {
    if (d.content.trim().length < 40 && d.section !== null)
      add(
        'conformite',
        'livrable_absent',
        'bloquante',
        D(d),
        null,
        'Contribution attendue et non rédigée.',
        `Rédiger « ${d.title} » (${d.taskCode}).`,
        'La proposition ne peut pas être assemblée sans ce contenu.',
      );
    else if (d.status !== 'valide' && d.content.trim().length >= 40)
      add(
        'conformite',
        'livrable_non_valide',
        'majeure',
        D(d),
        null,
        'Contribution rédigée mais non validée par son responsable.',
        'Soumettre la contribution à validation ou la reprendre.',
        'Seuls les contenus validés alimentent la proposition.',
      );
  }
  for (const d of written) {
    const t = byTask.get(d.taskId),
      own = new Set(
        stems(
          a.deliverables
            .filter((x) => x.taskId === d.taskId)
            .map((x) => x.content)
            .join(' '),
        ),
      );
    if (!t || a.deliverables.find((x) => x.taskId === d.taskId && x.content.trim().length > 40)?.id !== d.id) continue;
    const absent = t.findingIds
      .map((id) => required.find((f) => f.id === id))
      .filter(
        (f): f is PlanFinding =>
          !!f &&
          !['eliminatoire', 'critere', 'planning', 'budget', 'livrable'].includes(f.category) &&
          containment(stems(f.title), own) < 0.34 &&
          containment(stems(f.title), corpusStems) < 0.6,
      );
    if (absent.length)
      add(
        'conformite',
        'exigence_non_traitee',
        absent.length > 2 ? 'majeure' : 'mineure',
        D(d),
        absent
          .map((f) => `${f.code} ${f.title}`)
          .slice(0, 5)
          .join(' ; '),
        `${plural(absent.length, 'exigence rattachée', 'exigences rattachées')} à cette contribution ${absent.length > 1 ? 'ne sont pas abordées' : 'n’est pas abordée'} dans le texte.`,
        `Répondre explicitement à ${listFr(absent.slice(0, 5).map((f) => f.code))}, ou formuler une réserve.`,
        'L’évaluateur cherche une réponse à chaque exigence ; un silence est noté comme une absence.',
      );
  }
  const named = (f: PlanFinding) => (isSubCriterion(f) && f.value?.kind === 'critere' ? f.value.items[0]!.label : f.title);
  for (const c of a.findings.filter((f) => f.category === 'critere' && !/^(prix|coût|montant|(valeur|qualité|note) technique)/i.test(named(f)))) {
    const mark = markOf(c),
      key = stems(named(c)).filter((s) => s.length > 3),
      hit = written.filter((d) => containment(key, new Set(stems(`${d.title} ${d.content}`))) > 0.3);
    if (written.length && !hit.length)
      add(
        'conformite',
        'critere_non_adresse',
        (c.weight ?? 0) >= 15 ? 'majeure' : 'mineure',
        { type: 'exigence', id: c.id, label: `${c.title}${mark ? `, ${mark} de la note` : ''}` },
        null,
        `Le critère « ${named(c)} » ${mark ? `pèse ${mark}` : 'est noté'} et n’est traité explicitement dans aucune contribution.`,
        'Ajouter un développement nommé d’après le critère, avec ses preuves.',
        'Reprendre les mots du critère facilite la notation.',
      );
  }
  for (const f of a.findings.filter((x) => x.category === 'contradiction' && !a.settled.has(x.id)))
    if (
      containment(
        stems(f.title),
        new Set(
          stems(
            written
              .filter((d) => d.section === 'hypotheses')
              .map((d) => d.content)
              .join(' '),
          ),
        ),
      ) < 0.5
    )
      add(
        'conformite',
        'reserve_absente',
        'majeure',
        { type: 'exigence', id: f.id, label: `${f.code} ${f.title}` },
        f.statement,
        'Contradiction du dossier sans question posée, ni hypothèse écrite.',
        'Poser la question au client, ou écrire l’hypothèse retenue dans les réserves.',
        'Sans position écrite, le client pourra opposer la valeur la plus défavorable.',
      );
  const expected = a.findings.filter(
      (f) => f.category === 'livrable' && f.obligation === 'obligatoire' && /plan|dossier|cahier|support|rapport/.test(normalize(f.title)),
    ),
    forgotten = expected.filter((f) => containment(stems(f.title), corpusStems) < 0.75);
  if (written.length && forgotten.length)
    add(
      'conformite',
      'livrables_client',
      forgotten.length > 2 ? 'majeure' : 'mineure',
      null,
      forgotten
        .map((f) => f.title)
        .slice(0, 6)
        .join(' ; '),
      `${plural(forgotten.length, 'livrable demandé', 'livrables demandés')} par le client ${forgotten.length > 1 ? 'ne sont cités' : 'n’est cité'} dans aucune contribution.`,
      `Ajouter à la liste des livrables : ${listFr(forgotten.slice(0, 6).map((f) => lcFirst(f.title)))}.`,
      'La liste des livrables fait partie des engagements vérifiés à la notation.',
    );

  // Cohérence technique --------------------------------------------------------------------
  const asked = new Map<string, { v: SlaValue; f: PlanFinding }>();
  for (const f of saidByClient(a.findings))
    for (const v of slaValues(normalize(f.statement))) {
      const k = `${v.metric}|${v.scope}`,
        cur = asked.get(k);
      if (!cur || weaker(v.metric, v, cur.v) === 'oui') asked.set(k, { v, f });
    }
  for (const d of written)
    for (const s of sentences(d.content)) {
      const n = normalize(s);
      // « Elle a atteint 99,2 % chez un client comparable », « contre 99 % sur l'ancien contrat » : un constat passé, pas un engagement.
      const past =
        /\b(?:a|ont|avait) (?:atteint|ete (?:mesuree?|constatee?|tenue?))\b|\bchez (?:un|une|d'autres|nos|notre) |\bclients? comparables?\b|\bancien (?:contrat|marche)\b/.test(
          n,
        );
      for (const v of past ? [] : slaValues(n)) {
        const q = asked.get(`${v.metric}|${v.scope}`),
          gap = q ? weaker(v.metric, q.v, v) : null,
          says = (x: SlaValue) => `${String(x.value).replace('.', ',')}${UNIT_LABEL[x.unit]}`;
        if (!q || !gap) continue;
        if (gap === 'oui')
          add(
            'technique',
            'engagement_insuffisant',
            'bloquante',
            D(d),
            s,
            `Le texte annonce ${METRIC[v.metric]} ${says(v)} alors que le dossier demande ${says(q.v)} (${q.f.code}).`,
            `Aligner l’engagement sur ${says(q.v)} et décrire le moyen de le tenir, ou formuler une réserve.`,
            'Un engagement inférieur à la demande est une non-conformité ; un écart entre pages fragilise toute l’offre.',
          );
        else
          add(
            'technique',
            'engagement_insuffisant',
            'majeure',
            D(d),
            s,
            `Le texte compte en temps ouvré (${says(v)}) alors que le dossier demande ${says(q.v)} (${q.f.code}) : un incident du vendredi soir ne serait repris que le lundi.`,
            `Écrire l’engagement en ${says(q.v)}, ou faire confirmer par le client que le délai court pendant la plage de service.`,
            'Deux façons de compter le même délai donnent deux engagements différents.',
          );
      }
      for (const r of FORBIDDEN)
        if (r.when.test(dossier) && r.found.test(n) && !r.unless?.test(n) && !REJECTED.test(n) && !/\b(aucun|sans|pas d|jamais)\b/.test(n))
          add(
            'technique',
            'contrainte_violee',
            'bloquante',
            D(d),
            s,
            r.problem,
            r.fix,
            'Cette contrainte est explicite dans le dossier de consultation.',
          );
    }
  for (const g of EXCLUSIVE) {
    const seen = new Map<string, AuditDeliverable>();
    for (const d of written) {
      const kept = sentences(d.content)
        .map(normalize)
        .filter((x) => !REJECTED.test(x))
        .join(' \n ');
      for (const [re, label] of g.options) if (re.test(kept) && !seen.has(label)) seen.set(label, d);
    }
    const own = [...seen.keys()].filter((l) => !g.options.some(([re, x]) => x === l && re.test(dossier)));
    if (seen.size > 1 && own.length) {
      const list = [...seen];
      add(
        'technique',
        'choix_divergents',
        'majeure',
        D(list[1]![1]),
        null,
        `Deux choix d’${g.label === 'hébergeur' ? 'hébergeur' : `un même ${g.label}`} coexistent : ${listFr(list.map(([l, d]) => `${l} dans « ${d.title} »`))}.`.replace(
          'd’un même',
          'd’un même',
        ),
        'Arrêter un seul choix en revue de solution et corriger les textes.',
        'Un évaluateur technique relève ces divergences et doute de la coordination.',
      );
    }
  }
  const integ = written.filter((d) => /integration|flux/.test(normalize(d.title)) || d.section === 'architecture'),
    silent = systemsIn(dossier).filter((s) => integ.length && !systemsIn(normalize(integ.map((d) => d.content).join(' '))).includes(s));
  if (silent.length)
    add(
      'technique',
      'interface_oubliee',
      'majeure',
      D(integ[0]!),
      null,
      `${plural(silent.length, 'système cité', 'systèmes cités')} par le client ${silent.length > 1 ? 'sont absents' : 'est absent'} de la réponse d’intégration : ${listFr(silent)}.`,
      `Décrire le flux avec ${listFr(silent)} : sens, fréquence, mode d’échange, reprise sur erreur.`,
      'Les interfaces entre lots sont la première source de dérive en réalisation.',
    );

  // Cohérence opérationnelle ----------------------------------------------------------------
  const work = tasks.filter((t) => t.kind !== 'jalon'),
    noOwner = work.filter((t) => !t.assigneeId && t.status !== 'validee');
  for (const t of noOwner.slice(0, 5))
    add(
      'operationnel',
      'sans_responsable',
      'majeure',
      T(t),
      null,
      'Contribution sans responsable désigné.',
      'Affecter un responsable.',
      'Une tâche sans responsable n’avance pas.',
    );
  const p = project(
    a.tasks.map((t) => ({ ...t, parentId: null })),
    a.edges,
    a.today,
    a.dueDay,
  );
  for (const id of p.late.slice(0, 6)) {
    const t = byTask.get(id)!;
    add(
      'operationnel',
      'retard',
      p.blocking.includes(id) ? 'bloquante' : 'majeure',
      T(t),
      null,
      `Échéance du ${formatDay(t.dueOn)} dépassée${p.blocking.includes(id) ? ', et d’autres travaux en dépendent' : ''}.`,
      `Obtenir une nouvelle date ${ofName(t.assigneeName ?? 'son responsable')} ou réaffecter la tâche.`,
      'Le retard se reporte sur l’audit, le chiffrage puis la remise.',
    );
  }
  if (p.margin !== null && p.margin < 0 && a.dueDay)
    add(
      'operationnel',
      'planning_intenable',
      'bloquante',
      null,
      null,
      `À ce rythme, le dossier est prêt le ${formatDay(p.finish)}, soit ${plural(-p.margin, 'jour ouvré', 'jours ouvrés')} après la remise du ${formatDay(a.dueDay)}.`,
      'Réduire le périmètre des contributions restantes, renforcer l’équipe ou demander un report au client.',
      'Une offre remise hors délai est écartée.',
    );
  if (a.dueDay) {
    const open = Math.max(1, businessDaysBetween(a.today, a.dueDay));
    for (const [, ts] of Map.groupBy(
      work.filter((t) => t.assigneeId && !['validee', 'a_valider'].includes(t.status)),
      (t) => t.assigneeId!,
    )) {
      const load = ts.reduce((n, t) => n + (t.effortDays ?? 0) * (1 - t.progress / 100), 0);
      if (load > open * 0.7 && load > 2)
        add(
          'operationnel',
          'surcharge',
          'majeure',
          T(ts[0]!),
          null,
          `${ts[0]!.assigneeName} porte encore ${num(load)} jours de contribution pour ${plural(open, 'jour ouvré', 'jours ouvrés')} avant la remise.`,
          'Répartir une partie des tâches sur un autre contributeur.',
          'Au-delà de 70 % du temps disponible, la qualité ou le délai ne tient pas.',
        );
    }
  }
  // Avec un pilote puis une généralisation, c'est la dernière date qui borne le planning.
  const live = a.findings
    .flatMap((f) => (f.value?.kind === 'date' && f.value.role === 'mise_en_service' ? [f.value.day] : []))
    .sort()
    .at(-1);
  if (live)
    for (const d of written.filter((x) => x.section === 'planning'))
      for (const s of sentences(d.content))
        if (/mise en service|generalisation|mise en production/.test(normalize(s)))
          for (const x of findDates(s))
            if (x.day > live)
              add(
                'operationnel',
                'planning_hors_delai',
                'bloquante',
                D(d),
                s,
                `La date annoncée (${formatDay(x.day)}) dépasse la mise en service exigée le ${formatDay(live)}.`,
                'Revoir l’enchaînement des lots ou proposer explicitement un calendrier alternatif.',
                'Le calendrier est une exigence du dossier.',
              );
  for (const m of a.missions ?? []) {
    if (m.shortlisted.length < m.headcount)
      add(
        'operationnel',
        'shortlist_incomplete',
        'bloquante',
        { type: 'mission', id: m.id, label: m.title },
        null,
        `${plural(m.shortlisted.length, 'profil retenu', 'profils retenus')} pour ${plural(m.headcount, 'poste')}.`,
        'Compléter la shortlist avant de chiffrer.',
        'La proposition doit couvrir tous les postes demandés.',
      );
    for (const s of m.shortlisted) {
      if (!s.confirmed)
        add(
          'operationnel',
          'disponibilite_supposee',
          'bloquante',
          { type: 'mission', id: m.id, label: m.title },
          null,
          `La disponibilité ${ofName(s.name)} n’est pas confirmée.`,
          'Obtenir la confirmation du consultant ou de son manager.',
          'Présenter une disponibilité supposée engage le cabinet sur un point non vérifié.',
        );
      if (s.late)
        add(
          'operationnel',
          'disponibilite_tardive',
          'majeure',
          { type: 'mission', id: m.id, label: m.title },
          null,
          `${s.name} n’est disponible qu’après le démarrage de la mission.`,
          'Convenir d’une date avec le client, ou proposer un autre profil.',
          'Le client compte sur un démarrage à la date qu’il a donnée.',
        );
      if ((s.rateGap ?? 0) > 0)
        add(
          'operationnel',
          'tjm_hors_budget',
          'majeure',
          { type: 'mission', id: m.id, label: m.title },
          null,
          `Le TJM ${ofName(s.name)} dépasse le plafond de ${num(s.rateGap)} €.`,
          'Négocier le TJM, proposer un autre profil ou argumenter l’écart.',
          'Le plafond est un critère de sélection du client.',
        );
    }
  }

  // Cohérence métier ------------------------------------------------------------------------
  const framing = written.filter((d) => ['synthese', 'contexte', 'enjeux', 'solution'].includes(d.section ?? '')),
    framingStems = new Set(stems(framing.map((d) => d.content).join(' ')));
  if (framing.length)
    for (const o of a.findings.filter((f) => f.category === 'objectif'))
      if (containment(stems(o.title), framingStems) < 0.5)
        add(
          'metier',
          'objectif_non_traite',
          'majeure',
          { type: 'exigence', id: o.id, label: `${o.code} ${o.title}` },
          o.statement,
          'Objectif du client non repris dans la compréhension ni dans la solution.',
          'Relier un élément de la solution à cet objectif et préciser l’indicateur de résultat.',
          'Le client évalue d’abord si son objectif a été compris.',
        );
  const name = normalize(a.clientName),
    short =
      name
        .split(' ')
        .filter((w) => w.length > 4)
        .at(-1) ?? name;
  for (const d of written.filter((x) => ['synthese', 'contexte'].includes(x.section ?? '')))
    if (!normalize(d.content).includes(short))
      add(
        'metier',
        'client_absent',
        'majeure',
        D(d),
        sentences(d.content)[0] ?? null,
        `Le texte ne cite jamais ${a.clientName}.`,
        `Nommer ${a.clientName} et décrire sa situation avec les chiffres du dossier.`,
        'Un texte sans client identifié passe pour un texte générique.',
      );
  const cites = (s: string, values: Iterable<number>) => {
    const flat = normalize(s).replace(/(\d) (?=\d{3}\b)/g, '$1');
    return [...values].some((x) => new RegExp(`\\b${String(x).replace('.', '[.,]')}\\b`).test(flat));
  };
  const known = new Map<string, Set<number>>();
  for (const f of saidByClient(a.findings))
    for (const v of volumesIn(f.statement)) known.set(v.driver, (known.get(v.driver) ?? new Set()).add(v.value));
  for (const d of written.filter((x) => x.section !== 'references'))
    for (const s of sentences(d.content))
      for (const v of volumesIn(s)) {
        const k = known.get(v.driver);
        if (
          k &&
          !k.has(v.value) &&
          !cites(s, k) &&
          !PARTIAL.test(normalize(s)) &&
          ['utilisateurs', 'applications', 'applications_critiques', 'serveurs', 'sites', 'incidents_mois', 'environnements'].includes(v.driver) &&
          [...k].some((x) => Math.abs(x - v.value) / x < 0.35)
        )
          add(
            'metier',
            'chiffre_errone',
            'majeure',
            D(d),
            s,
            `« ${v.label} : ${num(v.value)} » ne correspond pas au dossier, qui indique ${listFr([...k].map((x) => num(x)))}.`,
            'Corriger la valeur ou expliquer l’écart.',
            'Un chiffre erroné sur le client lui-même décrédibilise l’analyse.',
          );
      }

  // Points que le client a écartés : les proposer ajoute un travail non demandé et non chiffré.
  for (const x of a.findings.filter((f) => f.category === 'exclusion')) {
    const key = stems(x.title.replace(/^[^:]+ : /, '')).filter((w) => w.length > 3);
    if (key.length < 2) continue;
    for (const d of written.filter((y) => !['hypotheses', 'references'].includes(y.section ?? '')))
      for (const s of sentences(d.content))
        if (
          containment(key, new Set(stems(s))) === 1 &&
          !/\b(?:hors|exclu\w*|pas|sans|aucune?|option\w*|ulterieur\w*|reste|client)\b/.test(normalize(s))
        )
          add(
            'metier',
            'hors_perimetre',
            'majeure',
            D(d),
            s,
            `Le texte propose un point que le client a écarté (${x.code} ${x.title}).`,
            'Retirer ce point, ou le présenter comme une option chiffrée à part.',
            'Une prestation non demandée brouille la réponse et n’est pas comprise dans le prix.',
          );
  }
  // Enseignements retenus par l'équipe : ils doivent se voir dans la réponse.
  for (const l of a.lessons ?? [])
    if (
      written.length &&
      containment(
        stems(l.title).filter((w) => w.length > 3),
        corpusStems,
      ) < 0.5
    )
      add(
        'operationnel',
        'enseignement_non_repris',
        'mineure',
        null,
        null,
        `Enseignement retenu et non repris dans les contributions : « ${truncate(l.title, 140)} ».`,
        'Dire dans la contribution concernée ce qui change par rapport à l’affaire passée, ou écarter l’enseignement avec un motif.',
        'Un retour d’expérience retenu puis oublié laisse le même problème se reproduire.',
      );

  // Autres quantités propres au client : « exploite 460 bornes » quand le dossier en compte 640.
  const UNITS = /^(minutes?|heures?|jours?|mois|annees?|semaines?|euros?|pour|fois|points?|etapes?|lots?|iterations?|seances?|sessions?)$/,
    counts = new Map<string, Set<number>>();
  for (const f of a.findings.filter((x) => ['contexte', 'objectif', 'fonctionnel', 'technique', 'volumetrie'].includes(x.category)))
    for (const m of normalize(f.statement).matchAll(/(?<![\d.,])(\d[\d ]*)\s+([a-z]{4,})/g))
      if (!UNITS.test(m[2]!)) counts.set(m[2]!, (counts.get(m[2]!) ?? new Set()).add(+m[1]!.replace(/ /g, '')));
  for (const d of written.filter((x) => x.section !== 'references'))
    for (const s of sentences(d.content))
      for (const m of normalize(s).matchAll(
        /\b(?:exploite|gere|compte|regroupe|dispose de|comprend|emploie|loge|equipe|les|ses|leurs)\s+(\d[\d ]*)\s+([a-z]{4,})(?: ([a-z]{4,}))?/g,
      )) {
        // « Les 7 applications critiques » ne sont pas « les 38 applications » : un sous-ensemble se compare à son propre nombre.
        if (m[3] && SUBSET.test(m[3])) continue;
        const k = counts.get(m[2]!),
          v = +m[1]!.replace(/ /g, '');
        if (
          k?.size === 1 &&
          !k.has(v) &&
          !cites(s, k) &&
          !PARTIAL.test(normalize(s)) &&
          !out.some((x) => x.rule === 'chiffre_errone' && x.passage === s)
        )
          add(
            'metier',
            'chiffre_errone',
            'majeure',
            D(d),
            s,
            `« ${num(v)} ${m[2]} » ne correspond pas au dossier, qui indique ${num([...k][0]!)}.`,
            'Corriger la valeur ou expliquer l’écart.',
            'Un chiffre erroné sur le client lui-même décrédibilise l’analyse.',
          );
      }

  // Rédaction ------------------------------------------------------------------------------
  const seen: { d: AuditDeliverable; s: string; st: string[] }[] = [],
    anchors = [short, ...systemsIn(dossier).map(normalize), ...technologiesIn(dossier).map(normalize)],
    reqStems = new Set(stems(required.map((f) => f.title).join(' ')));
  for (const d of written) {
    const paragraphs = d.content
      .split(/\n+/)
      .map((x) =>
        x
          .replace(/^[#>\s*-]+/, '')
          .replace(/\*\*/g, '')
          .trim(),
      )
      .filter((x) => x.length > 20 && !x.startsWith('|'));
    let hollow = 0;
    for (const para of paragraphs) {
      const list = sentences(para);
      for (const [i, s] of list.entries()) {
        const hits = HOLLOW.filter(([re]) => re.test(s)),
          h = hits[0];
        if (h && hollow < 6) {
          hollow++;
          const cleaned = hits
              .reduce((t, [re]) => t.replace(new RegExp(re.source, 'gi'), ''), s)
              .replace(/\s+([,.])/g, '$1')
              .replace(/^[\s,]+/, '')
              .replace(/\s{2,}/g, ' ')
              .trim(),
            keep = hits.length === 1 && cleaned.length > 45 && cleaned !== s,
            quoted = hits.map(([re]) => `« ${s.match(re)![0].trim().replace(/,$/, '')} »`);
          add(
            'redaction',
            'formule_creuse',
            hits.length > 1 ? 'majeure' : 'mineure',
            D(d),
            s,
            `${hits.length > 1 ? `${hits.length} formules creuses dans la même phrase` : h[1]} : ${listFr(quoted)}.`,
            `${keep ? `Réécrire : « ${cleaned[0]!.toUpperCase()}${cleaned.slice(1)} » ` : 'Supprimer la phrase, ou la remplacer par un fait. '}${h[2]}`,
            'Ces mots n’apportent aucune information et signalent un texte standard.',
          );
        } else if (PROMISE.test(s) && !PROOF.test(s.replace(/100 ?%/, '')) && !PROOF.test(list[i + 1] ?? ''))
          add(
            'redaction',
            'promesse_sans_preuve',
            'majeure',
            D(d),
            s,
            `Promesse sans mécanisme ni mesure : « ${s.match(PROMISE)![0]} ».`,
            'Indiquer comment l’engagement est tenu et comment il est mesuré, ou retirer la promesse.',
            'Une promesse absolue non étayée devient un engagement contractuel.',
          );
        const st = stems(s);
        if (st.length > 7) {
          const twin = seen.find((x) => jaccard(x.st, st) > (x.d.id === d.id ? 0.92 : 0.8));
          if (twin)
            add(
              'redaction',
              'repetition',
              'mineure',
              D(d),
              s,
              twin.d.id === d.id ? 'Phrase répétée dans la même contribution.' : `Phrase déjà présente dans « ${twin.d.title} ».`,
              'La conserver à un seul endroit et renvoyer vers elle.',
              'Les répétitions diluent les arguments et consomment des pages.',
            );
          else seen.push({ d, s, st });
        }
        if (s.split(/\s+/).length > 48)
          add(
            'redaction',
            'phrase_longue',
            'mineure',
            D(d),
            s,
            `Phrase de ${s.split(/\s+/).length} mots.`,
            'La couper en deux ou trois phrases, une idée chacune.',
            'Un évaluateur lit vite ; une phrase longue est mal comprise.',
          );
      }
      const n = normalize(para),
        st = stems(para);
      if (
        para.split(/\s+/).length > 24 &&
        !/\d/.test(para) &&
        !anchors.some((x) => x && n.includes(x)) &&
        containment(st, reqStems) < 0.16 &&
        !HOLLOW.some(([re]) => re.test(para))
      )
        add(
          'redaction',
          'argument_interchangeable',
          'majeure',
          D(d),
          para,
          'Ce paragraphe pourrait figurer dans une offre à n’importe quel client.',
          `Le relier à une exigence, un volume ou une contrainte ${withArticle(a.clientName, 'de')}, ou le supprimer.`,
          'La différenciation se joue sur ce qui n’appartient qu’à ce dossier.',
        );
    }
  }
  const order: Record<Severity, number> = { bloquante: 0, majeure: 1, mineure: 2 };
  return out.sort((x, y) => order[x.severity] - order[y.severity] || AUDIT_AXES[y.axis].weight - AUDIT_AXES[x.axis].weight);
}

/** Chaque anomalie ouverte réduit le score de son axe : 40 % pour une bloquante, 13 % pour une majeure, 3,5 % pour une mineure. */
export function scoreAudit(open: { axis: AuditAxis; severity: Severity }[]): { score: number; axes: Record<AuditAxis, number> } {
  const axes = {} as Record<AuditAxis, number>;
  let score = 0;
  for (const k of Object.keys(AUDIT_AXES) as AuditAxis[]) {
    const f = open.filter((x) => x.axis === k),
      count = (s: Severity) => f.filter((x) => x.severity === s).length;
    axes[k] = Math.round(100 * 0.6 ** count('bloquante') * 0.87 ** count('majeure') * 0.965 ** count('mineure'));
    score += (axes[k] * AUDIT_AXES[k].weight) / 100;
  }
  return { score: Math.round(score), axes };
}
export const maturityLabel = (score: number): string => (score >= 85 ? 'Prêt pour le chiffrage' : score >= 65 ? 'À consolider' : 'À reprendre');
