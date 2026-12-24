/**
 * Travaux nécessaires pour construire la réponse. Un lot n'existe que si des constats du dossier l'appellent :
 * sans exigence qui le justifie, il n'est pas créé. Les intitulés reprennent les objets et les valeurs du dossier.
 */
import type { Category, ConsultationType, Nature, Obligation, Phase, Priority, Section, ServiceType } from '@shared/domain.ts';
import { formatDay } from '@shared/dates.ts';
import { lcFirst, listFr, num, phrase, round, withArticle } from '@shared/format.ts';
import { normalize, stems, truncate } from '../text.ts';
import type { Topic } from '../analysis/lexicon.ts';
import { certificationsIn, flowsIn, isExchange, isTakeover, systemsIn, technologiesIn, traineesOf, UNIT_LABEL } from '../analysis/rules.ts';
import { isSubCriterion, markOf, type FindingValue } from '../analysis/types.ts';
import { slaValues, weaker, type SlaValue } from '../analysis/values.ts';

export interface PlanFinding {
  id: string;
  code: string;
  category: Category;
  nature?: Nature;
  obligation: Obligation;
  priority: Priority;
  title: string;
  statement: string;
  topics: Topic[];
  value: FindingValue | null;
  weight: number | null;
  /** Suite donnée en revue. */ status?: string;
}
export interface DraftTask {
  key: string;
  kind: 'tache' | 'jalon';
  gate?: string;
  phase: Phase;
  family: string;
  activity: string | null;
  title: string;
  description: string;
  rationale: string;
  findingIds: string[];
  deliverables: { title: string; section: Section | null }[];
  acceptance: string[];
  after: string[];
  effort: number | null;
  priority: Priority;
}
/** Enseignement d'une affaire passée, retenu pour celle-ci par l'équipe. */
export interface Lesson {
  id: string;
  title: string;
  content: string;
  category?: string | null;
}
export interface PlanInput {
  findings: PlanFinding[];
  serviceType: ServiceType;
  consultationType: ConsultationType;
  clientName: string;
  lessons?: Lesson[];
}

/** Constats rédigés par l'analyse elle-même : ils signalent un manque ou un risque, et ne valent jamais demande du client. */
const NOTES = new Set<string>(['ambiguite', 'contradiction', 'manquant', 'risque']);
/** Une supposition, un conseil ou un point à vérifier n'est pas une demande du client, quelle que soit la catégorie où il est rangé. Une déduction ne le devient que si une personne l'a acceptée. */
export const isGuess = (x: { category: string; nature?: string | null; status?: string | null }): boolean =>
  !NOTES.has(x.category) &&
  (['hypothese', 'recommandation', 'a_confirmer'].includes(x.nature ?? 'fait') ||
    (x.nature === 'deduction' && !['accepte', 'corrige'].includes(x.status ?? '')));
/** Ce que le client demande ou décrit : ni les notes de l'analyse, ni les suppositions, ni ce qu'il écarte. */
export const saidByClient = <T extends { category: string; nature?: string | null; status?: string | null }>(f: T[]): T[] =>
  f.filter((x) => !NOTES.has(x.category) && x.category !== 'exclusion' && !isGuess(x));
export const clientText = (f: { category: string; nature?: string | null; status?: string | null; statement: string }[]): string =>
  normalize(
    saidByClient(f)
      .map((x) => x.statement)
      .join(' \n '),
  );
const FRAME = new Set<string>(['contexte', 'objectif', 'critere', 'volumetrie', 'budget', 'contractuel', 'exclusion']);
/** Une exigence appelle un travail ou un engagement. */
export const isRequirement = (x: { category: string; nature?: string | null }): boolean =>
  !NOTES.has(x.category) && !FRAME.has(x.category) && !isGuess(x);
/** Volume retenu pour un inducteur : le plus exigeant tant que deux documents se contredisent. Écarter l'un des deux constats suffit à trancher. */
export function volumeOf(
  all: PlanFinding[],
  driver: string,
): {
  value: number;
  min?: number;
  id: string;
  title: string;
  statement: string;
  others: number[];
  /** Valeur déduite puis acceptée en revue, et non écrite par le client. */ deduced: boolean;
} | null {
  const list = all
      .flatMap((x) =>
        x.category === 'volumetrie' && !isGuess(x) && x.value?.kind === 'volume' && x.value.driver === driver ? [{ f: x, v: x.value }] : [],
      )
      .sort((a, b) => b.v.value - a.v.value),
    top = list[0];
  return top
    ? {
        value: top.v.value,
        min: top.v.min,
        id: top.f.id,
        title: top.f.title,
        statement: top.f.statement,
        others: list
          .slice(1)
          .map((x) => x.v.value)
          .filter((x) => x !== top.v.value),
        deduced: top.f.nature === 'deduction',
      }
    : null;
}
/** Engagement demandé, le plus strict quand plusieurs valeurs coexistent. */
export function slaOf(all: PlanFinding[], metric: string, scope?: string): SlaValue | null {
  const list = saidByClient(all)
    .filter((f) => f.category !== 'contexte')
    .flatMap((f) => slaValues(normalize(f.statement)))
    .filter((v) => v.metric === metric && (!scope || v.scope === scope));
  return list.reduce<SlaValue | null>((top, v) => (!top || weaker(metric, v, top) === 'oui' ? v : top), null);
}

class Dossier {
  readonly text: string;
  /** Constats exploitables. Les exclusions et les suppositions sont tenues à part : elles n'appellent aucun travail de réponse. */
  readonly all: PlanFinding[];
  readonly guesses: PlanFinding[];
  readonly excluded: PlanFinding[];
  constructor(
    findings: PlanFinding[],
    readonly input: PlanInput,
  ) {
    this.text = clientText(findings);
    this.guesses = findings.filter(isGuess);
    this.excluded = findings.filter((f) => f.category === 'exclusion');
    this.all = findings.filter((f) => !isGuess(f) && f.category !== 'exclusion');
  }
  topic(...t: Topic[]) {
    return this.req().filter((f) => f.topics.some((x) => t.includes(x)));
  }
  lead(...t: Topic[]) {
    return this.req().filter((f) => f.topics.slice(0, 2).some((x) => t.includes(x)));
  }
  req() {
    return this.all.filter(isRequirement);
  }
  cat(...c: Category[]) {
    return this.all.filter((f) => c.includes(f.category));
  }
  match(re: RegExp) {
    return this.all.filter((f) => re.test(normalize(f.statement)));
  }
  volume(d: string) {
    return volumeOf(this.all, d)?.value ?? null;
  }
  sla(metric: string, scope?: string) {
    const v = slaOf(this.all, metric, scope);
    return v ? `${String(v.value).replace('.', ',')}${UNIT_LABEL[v.unit]}` : null;
  }
  coverage() {
    const f = this.all.find((x) => x.value?.kind === 'plage');
    return f?.value?.kind === 'plage' ? f.value.label : null;
  }
  date(role: string) {
    const f = this.all.find((x) => x.value?.kind === 'date' && x.value.role === role);
    return f?.value?.kind === 'date' ? f.value.day : null;
  }
  systems() {
    return systemsIn(this.text);
  }
  technologies() {
    return technologiesIn(this.text);
  }
  certifications() {
    return certificationsIn(this.text).filter((c) => /ISO|HDS|Sec/.test(c));
  }
  criterion(re: RegExp) {
    return this.cat('critere').find((c) => re.test(normalize(`${c.title} ${c.statement}`))) ?? null;
  }
}
interface Package {
  key: string;
  phase: Phase;
  family: string;
  activity: string | null;
  for?: ServiceType[];
  covers(d: Dossier): PlanFinding[];
  min?: number;
  title(d: Dossier, f: PlanFinding[]): string;
  work(d: Dossier, f: PlanFinding[]): string;
  outputs: [string, Section | null][] | ((d: Dossier) => [string, Section | null][]);
  accept(d: Dossier, f: PlanFinding[]): (string | false | null)[];
  after?: string[];
  base?: number;
}
const isAccess = (f: PlanFinding) => /rgaa|accessibilite/.test(normalize(f.statement));
/** Le règlement s'applique dès que le dossier parle de personnes, même s'il ne le cite pas. */
const PRIVACY = /rgpd|donnees (personnelles|a caractere personnel|de sante|relatives a des)|informations de sante|analyse d'impact/;
const BUILD: ServiceType[] = ['forfait', 'hybride'],
  RUN: ServiceType[] = ['mco', 'hybride'];

export const PACKAGES: Package[] = [
  {
    key: 'clarification',
    phase: 'cadrage',
    family: 'Questions au client',
    activity: null,
    covers: (d) => [...d.cat('contradiction', 'ambiguite', 'manquant'), ...d.guesses.filter((f) => f.nature !== 'recommandation')],
    title: (_d, f) => {
      const c = f.filter((x) => x.category === 'contradiction').length;
      return c
        ? `Lever ${c > 1 ? `les ${c} contradictions` : 'la contradiction'} du dossier et poser les questions au client`
        : f.length > 1
          ? `Poser au client les ${f.length} questions ouvertes par le dossier`
          : 'Poser au client la question ouverte par le dossier';
    },
    work: (d, f) =>
      `${f.length > 1 ? `Trier les ${f.length} points relevés` : 'Reprendre le point relevé'}, rédiger les questions à transmettre${d.date('questions') ? ` avant le ${formatDay(d.date('questions'), 'long')}` : ''} et fixer l’hypothèse de travail à retenir si le client ne répond pas.`,
    outputs: [['Questions au client et hypothèses retenues', 'hypotheses']],
    accept: (d, f) => [
      ...f
        .filter((x) => x.category === 'contradiction')
        .slice(0, 3)
        .map((x) => `Position arrêtée sur : ${x.title}`),
      d.excluded.length > 0 &&
        `Limites posées par le client reprises dans les hypothèses : ${listFr(d.excluded.slice(0, 4).map((x) => lcFirst(x.title.replace(/^[^:]+ : /, ''))))}`,
      'Chaque question porte l’hypothèse appliquée en l’absence de réponse',
      d.date('questions') ? `Questions transmises avant le ${formatDay(d.date('questions'))}` : false,
    ],
    base: 0.5,
  },
  {
    key: 'comprehension',
    phase: 'cadrage',
    family: 'Compréhension du besoin',
    activity: 'amoa',
    for: ['forfait', 'hybride', 'mco'],
    covers: (d) => d.cat('objectif', 'contexte'),
    title: (d) => `Reformuler les enjeux ${withArticle(d.input.clientName, 'de')} et les résultats attendus`,
    work: (d) =>
      `Expliquer la situation de départ, ce qu’elle coûte ${withArticle(d.input.clientName, 'a')} et les résultats visés, avec les chiffres du dossier. Ce texte ouvre la proposition et sert de référence aux autres contributeurs.`,
    outputs: [
      ['Compréhension du contexte et des enjeux', 'contexte'],
      ['Objectifs et indicateurs de résultat', 'enjeux'],
    ],
    accept: (_d, f) => [
      'Les chiffres du dossier sont repris et sourcés',
      ...f
        .filter((x) => x.category === 'objectif')
        .slice(0, 2)
        .map((x) => `Objectif traité : ${truncate(x.title, 80)}`),
      'Aucune affirmation sur le client sans source dans le dossier',
    ],
    after: ['clarification'],
    base: 1,
  },
  {
    key: 'mobile',
    phase: 'conception',
    family: 'Application mobile',
    activity: 'mobile',
    for: BUILD,
    min: 2,
    covers: (d) => d.lead('mobile').filter((f) => f.category === 'fonctionnel' || f.category === 'technique'),
    title: (d) =>
      /(sans|hors) connexion|hors ligne/.test(d.text)
        ? 'Concevoir l’application mobile et son fonctionnement sans connexion'
        : 'Concevoir l’application mobile et ses parcours',
    work: (_d, f) =>
      `Décrire les parcours, le choix technique et la gestion des données locales pour : ${listFr(f.slice(0, 4).map((x) => phrase(x.title)))}.`,
    outputs: [['Conception de l’application mobile', 'solution']],
    accept: (d) => [
      /(sans|hors) connexion/.test(d.text) && 'La règle de synchronisation et de résolution des conflits est décrite',
      'Le choix natif ou multiplateforme est justifié par le parc de terminaux',
      'Le comportement en cas de perte ou de vol du terminal est traité',
    ],
    after: ['comprehension'],
    base: 1.5,
  },
  {
    key: 'applicatif',
    phase: 'conception',
    family: 'Applications',
    activity: 'developpement',
    for: BUILD,
    covers: (d) => [
      ...d
        .cat('fonctionnel')
        .filter(
          (f) =>
            !f.topics.slice(0, 1).some((t) => ['mobile', 'data', 'ia', 'changement'].includes(t)) &&
            !/sans connexion/.test(normalize(f.statement)) &&
            !isTakeover(normalize(f.statement)) &&
            !isExchange(f.statement),
        ),
      ...d.cat('reglementaire').filter(isAccess),
    ],
    title: (d) =>
      /portail/.test(d.text)
        ? 'Définir les fonctions et la conception du portail web'
        : 'Définir la réponse fonctionnelle et la conception applicative',
    work: (_d, f) =>
      `Construire la réponse fonctionnelle aux ${f.length} exigences concernées, dont : ${listFr(f.slice(0, 3).map((x) => phrase(x.title)))}. Distinguer ce qui est standard, paramétré ou développé.`,
    outputs: [['Réponse fonctionnelle', 'solution']],
    accept: (_d, f) => [
      `Les ${f.length} exigences ont une réponse explicite : couverte, couverte avec réserve ou non couverte`,
      'Les écarts sont accompagnés d’une solution de contournement',
      f.some(isAccess) && 'La méthode de contrôle de l’accessibilité (RGAA) est décrite, avec le niveau visé',
    ],
    after: ['comprehension'],
    base: 1.5,
  },
  {
    key: 'data',
    phase: 'conception',
    family: 'Données',
    activity: 'data',
    for: BUILD,
    covers: (d) => d.req().filter((f) => f.topics.slice(0, 2).includes('data') && f.category !== 'sla' && !f.topics.slice(0, 1).includes('ia')),
    title: (d) => {
      const n = d.volume('rapports');
      return n ? `Concevoir la plateforme de données et la reprise des ${num(n)} rapports` : 'Définir les tableaux de bord et le modèle de données';
    },
    work: (_d, f) =>
      `Préciser les sources, le modèle de données, la fréquence de mise à jour et les restitutions pour : ${listFr(f.slice(0, 3).map((x) => phrase(x.title)))}.`,
    outputs: [['Architecture de données et restitutions', 'data']],
    accept: () => ['Chaque indicateur demandé a une source identifiée', 'La fréquence d’alimentation est compatible avec l’usage décrit'],
    after: ['comprehension'],
    base: 1.5,
  },
  {
    key: 'ia',
    phase: 'conception',
    family: 'Intelligence artificielle',
    activity: 'data',
    for: BUILD,
    covers: (d) => d.topic('ia').filter((f) => f.obligation === 'obligatoire'),
    title: (_d, f) => `Cadrer le modèle : ${truncate(f[0]!.title.replace(/^(un |premier )?mod[èe]le de /i, '').toLowerCase(), 80)}`,
    work: (_d, f) =>
      `Vérifier que les données disponibles permettent de tenir l’attendu « ${truncate(f[0]!.statement, 160)} », définir la mesure de performance et la manière dont le résultat sera utilisé par les équipes.`,
    outputs: [['Démarche de modélisation et critères de performance', 'data']],
    accept: () => [
      'L’indicateur de performance et son seuil d’acceptation sont définis',
      'Les données nécessaires et leur profondeur sont vérifiées',
      'Le repli en cas de performance insuffisante est décrit',
    ],
    after: ['comprehension', 'data'],
    base: 1,
  },
  {
    key: 'integration',
    phase: 'conception',
    family: 'Architecture applicative',
    activity: 'architecture',
    for: BUILD,
    covers: (d) =>
      [
        ...d.lead('integration').filter((f) => f.category !== 'fonctionnel'),
        ...d.cat('fonctionnel').filter((f) => f.obligation === 'obligatoire' && isExchange(f.statement)),
      ].filter((f, i, l) => l.indexOf(f) === i),
    title: (d) => {
      const s = d.systems().filter((x) => !/Entra|Directory|FranceConnect/.test(x));
      const n = [
        ...s,
        ...d
          .cat('fonctionnel', 'technique')
          .filter((f) => isExchange(f.statement))
          .flatMap((f) => flowsIn(f.statement))
          .filter((x) => !s.some((y) => x.includes(y)))
          .map((x) => `${/^API/.test(x) ? 'l’' : /^passerelle/.test(x) ? 'la ' : 'le '}${x}`),
      ];
      return n.length ? `Définir l’intégration avec ${listFr([...new Set(n)].slice(0, 3))}` : 'Définir l’intégration au système d’information';
    },
    work: (d) =>
      `Décrire les flux par système : sens, fréquence, volume, mode d’échange et reprise sur erreur.${/plateforme d'api|aucun acces direct/.test(d.text) ? ' Tous les échanges passent par la plateforme d’API du client, sans accès direct aux bases.' : ''}`,
    outputs: [['Matrice des flux et principes d’intégration', 'architecture']],
    accept: (d) => [
      'Chaque système cité a un flux décrit et un responsable côté client',
      /aucun acces direct/.test(d.text) && 'Aucun accès direct à une base de données',
      'Le comportement en cas d’indisponibilité d’un système tiers est décrit',
    ],
    after: ['comprehension'],
    base: 1.5,
  },
  {
    key: 'reprise',
    phase: 'conception',
    family: 'Reprise de données',
    activity: 'data',
    for: BUILD,
    covers: (d) => d.req().filter((f) => f.obligation === 'obligatoire' && f.category !== 'sla' && isTakeover(normalize(f.statement))),
    title: (d) => {
      const n = d.volume('enregistrements');
      return n ? `Établir la stratégie de reprise de ${num(n)} enregistrements` : 'Établir la stratégie de reprise de l’historique';
    },
    work: () =>
      'Définir les étapes de reprise : extraction, contrôle de qualité, transformation, chargements à blanc, bascule. Identifier ce qui relève du client.',
    outputs: [['Stratégie de reprise de données', 'data']],
    accept: () => [
      'Le nombre de répétitions à blanc est indiqué',
      'Les règles de rejet et de correction sont définies',
      'Les contrôles de complétude avant et après bascule sont décrits',
    ],
    after: ['integration', 'data'],
    base: 1,
  },
  {
    key: 'architecture',
    phase: 'conception',
    family: 'Architecture technique',
    activity: 'architecture',
    for: BUILD,
    covers: (d) => d.cat('architecture').concat(d.req().filter((f) => f.topics.includes('performance') && f.category === 'technique')),
    title: (d) => {
      const t = d.technologies().filter((x) => /Kubernetes|OpenShift|AWS|Azure|OCI|Google/.test(x));
      return `Concevoir l’architecture cible${t.length ? ` sur ${listFr(t.slice(0, 2))}` : ''}`;
    },
    work: (_d, f) =>
      `Choisir et justifier l’architecture au regard des contraintes : ${listFr(f.slice(0, 3).map((x) => phrase(x.title)))}. Produire une vue logique et une vue de déploiement.`,
    outputs: [['Dossier d’architecture de la réponse', 'architecture']],
    accept: (_d, f) => [
      `Les ${f.length} contraintes d’architecture sont respectées ou font l’objet d’une réserve`,
      'Les choix sont comparés à une alternative',
      'Les limites de responsabilité avec le client sont tracées',
    ],
    after: ['mobile', 'applicatif', 'data', 'integration'],
    base: 2,
  },
  {
    key: 'hebergement',
    phase: 'conception',
    family: 'Infrastructure',
    activity: 'cloud',
    for: BUILD,
    covers: (d) =>
      d
        .lead('cloud', 'conteneurs', 'continuite', 'infra')
        .filter((f) => f.category === 'architecture' || f.category === 'sla' || f.category === 'technique'),
    title: (d) => {
      const rto = d.sla('rto');
      return rto
        ? `Dimensionner l’hébergement et le plan de reprise en ${rto}`
        : `Dimensionner l’hébergement${d.volume('environnements') ? ` et ses ${d.volume('environnements')} environnements` : ''}`;
    },
    work: (d) =>
      `Dimensionner ${d.volume('environnements') ? `les ${d.volume('environnements')} environnements` : 'les environnements'}, choisir les zones d’hébergement et décrire la reprise d’activité${d.sla('rto') ? ` (RTO ${d.sla('rto')}${d.sla('rpo') ? `, RPO ${d.sla('rpo')}` : ''})` : ''}. Estimer les coûts d’exploitation de la plateforme.`,
    outputs: [['Plateforme d’hébergement et reprise d’activité', 'architecture']],
    accept: (d) => [
      d.sla('rto') && `Le scénario de reprise tient en ${d.sla('rto')}, avec les étapes et leur durée`,
      d.sla('rpo') && `La perte de données reste sous ${d.sla('rpo')} : mécanisme de réplication décrit`,
      /union europeenne|territoire francais/.test(d.text) && 'La localisation des données est démontrée',
      'Le coût mensuel de la plateforme est estimé avec ses hypothèses',
    ],
    after: ['architecture'],
    base: 1.5,
  },
  {
    key: 'securite',
    phase: 'conception',
    family: 'Sécurité et conformité',
    activity: 'cybersecurite',
    for: BUILD,
    covers: (d) => d.cat('securite', 'reglementaire').filter((f) => !isAccess(f)),
    title: (d) => {
      const n = [PRIVACY.test(d.text) && 'RGPD', ...d.certifications()].filter(Boolean) as string[];
      return `Construire le dispositif de sécurité${n.length ? ` et la conformité ${listFr(n.slice(0, 3))}` : ''}`;
    },
    work: (_d, f) =>
      `Répondre aux ${f.length} exigences de sécurité et de conformité, dont : ${listFr(f.slice(0, 3).map((x) => phrase(x.title)))}. Préparer la trame du plan d’assurance sécurité.`,
    outputs: [['Dispositif de sécurité et de conformité', 'securite']],
    accept: (d) => [
      d.certifications().length > 0 && `Preuve de certification disponible : ${listFr(d.certifications())}`,
      /intrusion/.test(d.text) && 'Le test d’intrusion est planifié, chiffré et confié à un tiers',
      /analyse d'impact/.test(d.text) && 'L’analyse d’impact est attribuée et planifiée',
      'La matrice exigences et mesures est complète',
    ],
    after: ['architecture'],
    base: 1.5,
  },
  {
    key: 'recette',
    phase: 'production',
    family: 'Recette et qualité',
    activity: 'qualite',
    for: BUILD,
    covers: (d) => d.topic('recette').filter((f) => f.category !== 'architecture' && !/intrusion/.test(normalize(f.statement))),
    title: (d) =>
      /verification de service/.test(d.text) ? 'Définir la recette et la vérification de service régulier' : 'Définir la stratégie de recette',
    work: () =>
      'Préciser les niveaux de test, la répartition avec le client, les jeux de données, les critères de sortie et le traitement des anomalies.',
    outputs: [['Stratégie de recette', 'methode']],
    accept: () => ['Les critères de passage entre phases sont mesurables', 'La charge demandée au client est indiquée'],
    after: ['architecture'],
    base: 1,
  },
  {
    key: 'changement',
    phase: 'production',
    family: 'Accompagnement',
    activity: 'amoa',
    for: BUILD,
    covers: (d) =>
      d
        .topic('changement')
        .filter((f) => f.category !== 'livrable')
        .concat(d.cat('planning').filter((f) => f.topics.includes('deploiement') && f.value?.kind !== 'date')),
    title: (d) => {
      const n = traineesOf(d.all),
        s = d.volume('sites');
      return `Organiser le déploiement et la formation ${n ? `de ${n.label}` : 'des utilisateurs'}${s && s > 1 ? ` sur ${s} sites` : ''}`;
    },
    work: (d) =>
      `Construire le plan de déploiement${/pilote/.test(d.text) ? ', du pilote à la généralisation' : ''} et le dispositif de formation : populations, formats, présence sur site, supports.`,
    outputs: [['Plan de déploiement et d’accompagnement', 'transition']],
    accept: (d) => [
      /pilote/.test(d.text) && 'Les critères de sortie du pilote sont définis',
      'Le nombre de sessions et de formateurs est calculé',
      'Le calendrier tient compte de l’activité des sites',
    ],
    after: ['applicatif', 'mobile'],
    base: 1,
  },
  {
    key: 'support',
    phase: 'production',
    family: 'Service',
    activity: 'exploitation',
    for: BUILD,
    covers: (d) => d.cat('sla'),
    title: (d) => {
      const c = d.coverage();
      return `Définir le support${c ? ` ${c}` : ''} et les engagements de service`;
    },
    work: (d) =>
      `Organiser le support et vérifier la tenue de chaque engagement${d.sla('disponibilite') ? ` (disponibilité ${d.sla('disponibilite')})` : ''}. Chiffrer l’exposition aux pénalités.`,
    outputs: [['Engagements de service et dispositif de support', 'engagements']],
    accept: (d) => [
      d.sla('disponibilite') && `La disponibilité de ${d.sla('disponibilite')} est démontrée par l’architecture`,
      /penalit/.test(d.text) && 'L’exposition maximale aux pénalités est calculée',
      'Chaque indicateur a une méthode de mesure',
    ],
    after: ['hebergement', 'architecture'],
    base: 1,
  },
  {
    key: 'mco-perimetre',
    phase: 'cadrage',
    family: 'Périmètre de service',
    activity: 'exploitation',
    for: RUN,
    covers: (d) => d.cat('volumetrie'),
    title: (d) => {
      const n = d.volume('applications');
      return n ? `Qualifier le périmètre de ${n} applications et ses volumes` : 'Qualifier le périmètre technique et les volumes';
    },
    work: (d) =>
      `Établir l’inventaire de référence, regrouper les composants par technologie et criticité, et signaler les volumes manquants. Volumes connus : ${listFr(
        d
          .cat('volumetrie')
          .slice(0, 6)
          .map((v) => phrase(v.title)),
      )}.`,
    outputs: [['Périmètre et hypothèses de volumétrie', 'hypotheses']],
    accept: () => ['Chaque volume est sourcé, ou marqué comme hypothèse avec sa règle de révision', 'Les composants critiques sont identifiés'],
    after: ['clarification'],
    base: 1,
  },
  {
    key: 'mco-service',
    phase: 'conception',
    family: 'Dispositif d’exploitation',
    activity: 'exploitation',
    for: RUN,
    covers: (d) => d.lead('support', 'supervision', 'exploitation', 'continuite').filter((f) => f.category !== 'sla' && f.category !== 'livrable'),
    title: () => 'Construire le catalogue de services et le dispositif d’exploitation',
    work: (_d, f) =>
      `Décrire pour chaque service attendu le contenu, les intervenants et la preuve de réalisation : ${listFr(f.slice(0, 4).map((x) => phrase(x.title)))}.`,
    outputs: [['Dispositif de service', 'support']],
    accept: () => ['Chaque service demandé est décrit avec ses limites', 'La répartition des niveaux 1, 2 et 3 est sans recouvrement'],
    after: ['mco-perimetre', 'comprehension'],
    base: 2,
  },
  {
    key: 'mco-couverture',
    phase: 'conception',
    family: 'Couverture horaire',
    activity: 'exploitation',
    for: RUN,
    covers: (d) => d.match(/astreinte|24 ?(h|heures)? ?(sur|\/) ?24|plage/),
    title: (d) =>
      /campagne|collecte|saison/.test(d.text)
        ? 'Organiser l’astreinte et la couverture étendue en campagne'
        : 'Organiser la couverture horaire et l’astreinte',
    work: (d) =>
      `Dimensionner l’équipe selon la plage de service${d.coverage() ? ` (${d.coverage()})` : ''}, organiser l’astreinte et vérifier le respect du droit du travail.`,
    outputs: [['Organisation de la couverture et de l’astreinte', 'organisation']],
    accept: () => [
      'Le nombre de personnes en rotation est calculé',
      'Les temps de repos réglementaires sont respectés',
      'Le délai d’intervention est tenu sur toute la plage',
    ],
    after: ['mco-perimetre'],
    base: 1,
  },
  {
    key: 'mco-sla',
    phase: 'conception',
    family: 'Engagements de service',
    activity: 'exploitation',
    for: RUN,
    covers: (d) => d.cat('sla'),
    title: () => 'Vérifier les engagements de service et l’exposition aux pénalités',
    work: (d) =>
      `Confronter chaque engagement au dispositif proposé${d.sla('retablissement', 'bloquant') ? ` (rétablissement P1 en ${d.sla('retablissement', 'bloquant')})` : ''} et calculer l’exposition maximale aux pénalités.`,
    outputs: [['Engagements de service', 'engagements']],
    accept: (d) => [
      'Chaque engagement est accepté, amendé ou réservé',
      /penalit/.test(d.text) && 'L’exposition annuelle maximale est chiffrée',
      'La méthode de mesure est décrite pour chaque indicateur',
    ],
    after: ['mco-service', 'mco-couverture'],
    base: 1,
  },
  {
    key: 'mco-bases',
    phase: 'conception',
    family: 'Bases de données',
    activity: 'exploitation',
    for: RUN,
    covers: (d) => d.lead('bdd').filter((f) => f.obligation === 'obligatoire'),
    title: (d) => {
      const b = d.technologies().filter((t) => /Oracle|SQL|Mongo/.test(t));
      return `Définir l’administration des bases ${b.length ? listFr(b.slice(0, 3)) : 'de données'}`;
    },
    work: (d) =>
      `Décrire les actes d’administration, la surveillance, les sauvegardes et la gestion des versions${d.volume('bases_oracle') ? ` pour ${d.volume('bases_oracle')} bases Oracle${d.volume('bases_sqlserver') ? ` et ${d.volume('bases_sqlserver')} bases SQL Server` : ''}` : ''}.`,
    outputs: [['Administration des bases de données', 'support']],
    accept: () => ['Les actes récurrents et leur fréquence sont listés', 'La politique de versions et de licences est explicite'],
    after: ['mco-perimetre'],
    base: 1,
  },
  {
    key: 'mco-securite',
    phase: 'conception',
    family: 'Sécurité opérationnelle',
    activity: 'cybersecurite',
    for: RUN,
    covers: (d) => d.cat('securite', 'reglementaire'),
    title: () => 'Organiser la gestion des correctifs et des vulnérabilités',
    work: (_d, f) => `Répondre à : ${listFr(f.slice(0, 3).map((x) => phrase(x.title)))}. Préciser le rôle du client et les fenêtres d’intervention.`,
    outputs: [['Sécurité opérationnelle', 'securite']],
    accept: () => ['Les délais d’application sont tenus par le dispositif proposé', 'La procédure d’urgence est décrite'],
    after: ['mco-perimetre'],
    base: 1,
  },
  {
    key: 'mco-transition',
    phase: 'production',
    family: 'Prise en charge',
    activity: 'exploitation',
    for: RUN,
    covers: (d) =>
      d.match(/prise en charge (dure|du service)|prestataire sortant|periode de prise en charge|plan de prise en charge|prise en charge dependante/),
    title: (d) =>
      /sortant/.test(d.text) ? 'Bâtir le plan de prise en charge auprès du prestataire sortant' : 'Bâtir le plan de prise en charge du service',
    work: () =>
      'Définir les étapes : découverte, transfert de connaissances, période d’observation, prise de responsabilité. Prévoir le cas d’un sortant peu coopératif.',
    outputs: [['Plan de prise en charge', 'transition']],
    accept: () => [
      'Les critères de passage en responsabilité sont définis',
      'Les documents à obtenir du sortant sont listés',
      'La charge demandée au client est indiquée',
    ],
    after: ['mco-service'],
    base: 1.5,
  },
  {
    key: 'mco-reversibilite',
    phase: 'production',
    family: 'Réversibilité',
    activity: 'exploitation',
    for: RUN,
    covers: (d) => d.topic('reversibilite'),
    title: () => 'Préparer la réversibilité du service',
    work: () => 'Décrire le contenu, le calendrier et les conditions de la réversibilité, ainsi que la tenue à jour de la documentation.',
    outputs: [['Plan de réversibilité', 'transition']],
    accept: () => ['Le périmètre inclus et le périmètre facturé sont distingués'],
    after: ['mco-transition'],
    base: 0.5,
  },
  {
    key: 'gouvernance',
    phase: 'production',
    family: 'Organisation et gouvernance',
    activity: 'amoa',
    for: ['forfait', 'hybride', 'mco'],
    covers: (d) => d.cat('organisation', 'competence').filter((f) => !f.topics.slice(0, 1).includes('changement')),
    title: (d) =>
      /cv\b|directeur de projet|responsable de service/.test(d.text)
        ? 'Proposer l’équipe, ses CV et la gouvernance'
        : 'Proposer l’organisation et la gouvernance',
    work: (_d, f) => `Constituer l’équipe proposée et les instances de pilotage en réponse à : ${listFr(f.slice(0, 3).map((x) => phrase(x.title)))}.`,
    outputs: (d) => [
      ['Organisation et gouvernance', 'gouvernance'],
      ...(/\bcv\b|directeur de projet|responsable de service/.test(d.text)
        ? ([['Présentation de l’équipe et CV', 'organisation']] as [string, Section][])
        : []),
    ],
    accept: () => [
      'Les profils exigés sont nommés et leur disponibilité vérifiée',
      'Chaque instance a un objet, une fréquence et des participants',
      'Les responsabilités du client et du cabinet sont distinctes',
    ],
    after: ['comprehension'],
    base: 1,
  },
  {
    key: 'planning',
    phase: 'production',
    family: 'Méthode et planning',
    activity: 'amoa',
    for: BUILD,
    covers: (d) => d.cat('planning').filter((f) => f.value?.kind !== 'date' || ['demarrage', 'mise_en_service'].includes(f.value.role)),
    title: (d) =>
      d.date('mise_en_service')
        ? `Établir la méthode et un planning tenant la mise en service du ${formatDay(d.date('mise_en_service'))}`
        : 'Établir la méthode de réalisation et le planning',
    work: () =>
      'Définir le découpage en étapes, les jalons, les dépendances au client et le chemin critique. Vérifier la compatibilité avec la charge estimée.',
    outputs: [
      ['Méthode de réalisation', 'methode'],
      ['Planning détaillé', 'planning'],
    ],
    accept: (d) => [
      d.date('mise_en_service') && `La mise en service du ${formatDay(d.date('mise_en_service'))} est tenue avec une marge explicite`,
      'Les prérequis du client sont datés',
      'Le chemin critique est identifié',
    ],
    after: ['architecture', 'recette', 'changement'],
    base: 1,
  },
  {
    key: 'risques',
    phase: 'production',
    family: 'Risques',
    activity: 'architecture',
    for: ['forfait', 'hybride', 'mco'],
    min: 2,
    covers: (d) => d.cat('risque'),
    title: (_d, f) => `Traiter les ${f.length} risques relevés et leurs mesures`,
    work: (_d, f) => `Évaluer chaque risque, désigner un porteur et définir la mesure : ${listFr(f.slice(0, 4).map((x) => phrase(x.title)))}.`,
    outputs: [['Analyse des risques', 'risques']],
    accept: () => ['Chaque risque a un porteur, une mesure et un effet sur le prix ou les réserves'],
    after: ['architecture', 'mco-service'],
    base: 0.5,
  },
  {
    key: 'references',
    phase: 'production',
    family: 'Références',
    activity: null,
    covers: (d) => d.match(/references? de projets|(trois|deux|\d) references/).filter((f) => f.category !== 'risque'),
    title: (_d, f) => {
      const n = normalize(f[0]!.statement).match(/(au moins )?(deux|trois|quatre|cinq|\d)/)?.[0];
      return `Réunir ${n ?? 'les'} références comparables et l’accord des clients cités`;
    },
    work: (_d, f) =>
      `Sélectionner les références répondant à : « ${truncate(f[0]!.statement, 180)} », puis obtenir l’accord écrit des clients cités.`,
    outputs: [['Fiches de référence', 'references']],
    accept: () => ['Chaque référence respecte la période et le secteur demandés', 'L’accord du client cité est obtenu'],
    base: 0.5,
  },
  {
    key: 'environnement',
    phase: 'production',
    family: 'Engagement environnemental',
    activity: 'amoa',
    covers: (d) => d.cat('critere').filter((f) => /environnement|rse|social/.test(normalize(f.title))),
    title: (d) => {
      const n = markOf(d.criterion(/environnement|rse|social/) ?? {});
      return `Répondre au critère environnemental${n ? ` noté ${n}` : ''}`;
    },
    work: () => 'Présenter des engagements vérifiables sur la conception, l’hébergement et les déplacements, avec leur mode de mesure.',
    outputs: [['Engagement environnemental', 'engagements']],
    accept: () => ['Chaque engagement a un indicateur et une fréquence de mesure'],
    base: 0.5,
  },
  {
    key: 'pieces',
    phase: 'production',
    family: 'Conformité de la réponse',
    activity: null,
    covers: (d) =>
      d
        .cat('eliminatoire')
        .concat(
          d
            .match(/cadre de reponse|dpgf|bordereau|ne doit pas depasser|limitees a|chiffrer separement|charte de confidentialite/)
            .filter((f) => f.category === 'livrable' || f.category === 'securite'),
        ),
    title: (_d, f) => {
      const n = f.filter((x) => x.category === 'eliminatoire').length;
      return n > 1
        ? `Réunir les pièces exigées et vérifier les ${n} conditions éliminatoires`
        : n
          ? 'Réunir les pièces exigées et vérifier la condition éliminatoire'
          : 'Réunir les pièces exigées par le dossier';
    },
    work: (_d, f) =>
      `Contrôler chaque condition de recevabilité : ${f
        .slice(0, 5)
        .map((x) => phrase(x.title))
        .join(' ; ')}.`,
    outputs: [['Contrôle de recevabilité', null]],
    accept: (_d, f) =>
      f
        .filter((x) => x.category === 'eliminatoire')
        .slice(0, 5)
        .map((x) => truncate(x.title, 90)),
    base: 0.5,
  },
  {
    key: 'contrat',
    phase: 'production',
    family: 'Cadre contractuel',
    activity: null,
    covers: (d) => {
      const f = d.cat('contractuel');
      return f.some((x) => x.value?.kind !== 'duree') ? f : [];
    },
    title: (_d, f) =>
      `Examiner les clauses du contrat : ${listFr(
        f
          .filter((x) => x.value?.kind !== 'duree')
          .slice(0, 2)
          .map((x) => truncate(lcFirst(x.title), 48)),
      )}`,
    work: (_d, f) =>
      `Lire chaque clause avec la personne compétente du cabinet et dire si elle est acceptée ou réservée : ${listFr(f.slice(0, 5).map((x) => phrase(x.title)))}. L’effet sur le prix ou sur la trésorerie est à porter dans le chiffrage.`,
    outputs: [['Position sur les clauses du contrat', 'hypotheses']],
    accept: () => [
      'Chaque clause relevée est acceptée ou fait l’objet d’une réserve rédigée',
      'Une clause qui change le prix est signalée au responsable du chiffrage',
    ],
    after: ['clarification'],
    base: 0.5,
  },
  {
    key: 'regie-profil',
    phase: 'cadrage',
    family: 'Qualification du besoin',
    activity: null,
    for: ['regie'],
    covers: (d) => d.cat('competence', 'budget', 'contexte'),
    title: (d) => `Qualifier le besoin ${withArticle(d.input.clientName, 'de')} et les critères de choix`,
    work: () =>
      'Échanger avec le demandeur sur le contexte, les priorités entre compétences, les conditions de travail et le processus de sélection.',
    outputs: [['Fiche de mission validée', 'contexte']],
    accept: () => ['Les compétences indispensables et souhaitées sont hiérarchisées', 'Le plafond tarifaire et la date de démarrage sont confirmés'],
    base: 0.5,
  },
  {
    key: 'regie-sourcing',
    phase: 'conception',
    family: 'Recherche de profils',
    activity: 'cloud',
    for: ['regie'],
    covers: (d) => d.cat('competence').filter((f) => f.obligation === 'obligatoire'),
    title: (d) => {
      const t = d.technologies().slice(0, 3);
      return `Identifier et évaluer les profils ${t.length ? listFr(t) : 'correspondants'}`;
    },
    work: () => 'Lancer le rapprochement avec le vivier, évaluer les écarts de compétences et proposer une shortlist argumentée.',
    outputs: [['Shortlist argumentée', 'organisation']],
    accept: () => ['Chaque profil retenu est comparé aux compétences indispensables', 'Le TJM proposé tient dans le plafond ou l’écart est justifié'],
    after: ['regie-profil'],
    base: 1,
  },
  {
    key: 'regie-disponibilite',
    phase: 'production',
    family: 'Disponibilité',
    activity: 'cloud',
    for: ['regie'],
    covers: (d) => d.match(/disponibilite confirmee|demarrage/),
    title: () => 'Confirmer la disponibilité et l’accord des consultants retenus',
    work: () => 'Vérifier auprès de chaque consultant et de son manager la disponibilité à la date de démarrage, le lieu et les conditions.',
    outputs: [['Confirmations de disponibilité', null]],
    accept: () => ['Disponibilité confirmée et datée pour chaque profil présenté'],
    after: ['regie-sourcing'],
    base: 0.5,
  },
  {
    key: 'regie-dossiers',
    phase: 'production',
    family: 'Dossiers de compétences',
    activity: 'cloud',
    for: ['regie'],
    covers: (d) => d.cat('competence'),
    title: () => 'Adapter les dossiers de compétences aux missions',
    work: () => 'Mettre en avant les expériences proches du besoin, sans rien ajouter qui ne figure dans le parcours du consultant.',
    outputs: [['Dossiers de compétences adaptés', 'references']],
    accept: () => ['Relu et approuvé par le consultant', 'Les certifications exigées sont prouvées'],
    after: ['regie-sourcing'],
    base: 1,
  },
];

const rank: Record<Priority, number> = { P1: 0, P2: 1, P3: 2, P4: 3 };

export function buildPlan(input: PlanInput): DraftTask[] {
  const d = new Dossier(input.findings, input),
    tasks: DraftTask[] = [];
  for (const p of PACKAGES) {
    if (p.for && !p.for.includes(input.serviceType)) continue;
    if (input.serviceType === 'hybride' && p.key === 'support') continue;
    const f = [...new Map(p.covers(d).map((x) => [x.id, x])).values()];
    if (f.length < (p.min ?? 1)) continue;
    const top = Math.min(...f.map((x) => rank[x.priority])),
      effort = Math.min(6, round((p.base ?? 1) + f.filter((x) => x.obligation === 'obligatoire').length * 0.2, 1));
    tasks.push({
      key: p.key,
      kind: 'tache',
      phase: p.phase,
      family: p.family,
      activity: p.activity,
      title: p.title(d, f),
      description: p.work(d, f),
      rationale: `Répond à ${f.length} constat${f.length > 1 ? 's' : ''} du dossier : ${f
        .slice(0, 6)
        .map((x) => x.code)
        .join(', ')}${f.length > 6 ? '…' : ''}.`,
      findingIds: f.map((x) => x.id),
      deliverables: (typeof p.outputs === 'function' ? p.outputs(d) : p.outputs).map(([title, section]) => ({ title, section })),
      acceptance: p.accept(d, f).filter((x): x is string => !!x),
      after: p.after ?? [],
      effort: Math.round(effort * 2) / 2,
      priority: top === 0 && f.some((x) => x.category !== 'contexte') ? 'P1' : top <= 1 ? 'P2' : 'P3',
    });
  }
  // Les enseignements retenus par l'équipe deviennent des critères sur la contribution qu'ils concernent.
  for (const l of input.lessons ?? []) {
    const words = new Set(stems(`${l.title} ${l.content}`)),
      best = tasks
        .map((t) => ({ t, n: stems(`${t.title} ${t.family} ${t.description}`).filter((w) => w.length > 3 && words.has(w)).length }))
        .sort((a, b) => b.n - a.n)[0];
    const home = best && best.n > 1 ? best.t : (tasks.find((t) => t.key === 'clarification') ?? tasks[0]);
    if (home) home.acceptance.push(`Enseignement du REX pris en compte : ${truncate(l.title, 110)}`);
  }
  // Toute exigence obligatoire laissée sans lot rejoint le plus proche, pour ne rien perdre.
  const covered = new Set(tasks.flatMap((t) => t.findingIds));
  for (const f of d.req().filter((x) => x.obligation === 'obligatoire' && !covered.has(x.id))) {
    const byActivity: Record<string, string> = {
      livrable: 'planning',
      sla: 'support',
      technique: 'architecture',
      fonctionnel: 'applicatif',
      competence: 'gouvernance',
      organisation: 'gouvernance',
      planning: 'planning',
      securite: 'securite',
    };
    const home =
      tasks.find((t) => t.key === byActivity[f.category]) ??
      tasks.find((t) => t.key.startsWith('mco-service')) ??
      tasks.find((t) => t.key === 'gouvernance') ??
      tasks.find((t) => t.kind === 'tache');
    home?.findingIds.push(f.id);
  }
  // Un sous-critère détaille la note d'un autre : il oriente l'argumentaire, sans compter comme un critère de plus.
  const noted = d.cat('critere'),
    crit = noted.filter((c) => !isSubCriterion(c)),
    solution = tasks.filter((t) => t.key !== 'clarification' && t.key !== 'pieces' && t.key !== 'references').map((t) => t.key),
    priced = input.consultationType !== 'RFI';
  const gate = (key: string, g: string, title: string, description: string, after: string[], phase: Phase = 'consolidation'): DraftTask => ({
    key,
    kind: 'jalon',
    gate: g,
    phase,
    family: 'Points de validation',
    activity: null,
    title,
    description,
    rationale: 'Étape de contrôle du cycle de vie.',
    findingIds: [],
    deliverables: [],
    acceptance: [],
    after,
    effort: null,
    priority: 'P2',
  });
  const conception = tasks.filter((t) => t.phase === 'conception').map((t) => t.key);
  if (conception.length > 2) {
    tasks.push(
      gate(
        'revue',
        'revue',
        'Revue de solution',
        'Les contributeurs confrontent leurs réponses, règlent les interfaces entre lots et arrêtent les réserves.',
        conception,
        'conception',
      ),
    );
    for (const t of tasks)
      if (t.phase === 'production' && !['references', 'pieces', 'environnement', 'gouvernance'].includes(t.key)) t.after = [...t.after, 'revue'];
  }
  if (crit.length || input.serviceType !== 'regie')
    tasks.push({
      key: 'argumentaire',
      kind: 'tache',
      phase: 'consolidation',
      family: 'Proposition de valeur',
      activity: null,
      title: crit.length
        ? `Construire l’argumentaire sur les ${crit.length} critères notés`
        : 'Construire la synthèse exécutive et la proposition de valeur',
      description: crit.length
        ? `Pour chaque critère, formuler l’argument, sa preuve et la page où il se trouve. Doser l’effort selon la pondération : ${listFr(crit.map((c) => `${lcFirst(c.title)} ${markOf(c)}`.trim()))}.`
        : `Formuler ce qui distingue l’offre pour ${withArticle(input.clientName)}, avec des preuves tirées des contributions.`,
      rationale: crit.length ? `Répond aux critères ${noted.map((c) => c.code).join(', ')}.` : 'Assemble les contributions validées.',
      findingIds: noted.map((c) => c.id),
      deliverables: [{ title: 'Synthèse exécutive', section: 'synthese' }],
      acceptance: [
        ...crit.slice(0, 5).map((c) => `Critère « ${c.title} »${markOf(c) ? ` (${markOf(c)})` : ''} : argument et preuve`),
        'Aucun argument applicable tel quel à un autre client',
      ],
      after: solution.concat('references'),
      effort: 1.5,
      priority: 'P1',
    });
  const content = tasks.filter((t) => t.kind === 'tache').map((t) => t.key);
  tasks.push(
    gate(
      'audit',
      'audit',
      'Audit qualité du dossier',
      'Contrôle de cohérence, de conformité et de rédaction sur l’ensemble des contributions.',
      content,
    ),
  );
  if (priced) {
    tasks.push(
      {
        key: 'chiffrage',
        kind: 'tache',
        phase: 'consolidation',
        family: 'Chiffrage',
        activity: null,
        title:
          input.serviceType === 'regie'
            ? 'Fixer le prix de chaque profil et la marge'
            : input.serviceType === 'mco'
              ? 'Chiffrer la prise en charge, la redevance et les unités d’œuvre'
              : 'Chiffrer les lots et leurs risques',
        description: 'Construire le chiffrage à partir du plan d’activité, justifier les facteurs de complexité et documenter chaque hypothèse.',
        rationale: 'Dernière étape avant validation du prix.',
        findingIds: d
          .cat('budget')
          .map((f) => f.id)
          .concat(d.match(/dpgf|chiffrer separement|bordereau/).map((f) => f.id)),
        deliverables: [],
        acceptance: ['Chaque ligne a un profil, une charge, un TJM issu de la grille et ses hypothèses', 'Les facteurs de complexité sont justifiés'],
        after: ['audit'],
        effort: 2,
        priority: 'P1',
      },
      gate('validation', 'validation', 'Validation du chiffrage', 'Circuit de validation selon le montant, la marge et le niveau de risque.', [
        'chiffrage',
      ]),
    );
  }
  tasks.push(
    {
      key: 'deck',
      kind: 'tache',
      phase: 'remise',
      family: 'Proposition',
      activity: null,
      title: `Composer et relire la proposition pour ${withArticle(input.clientName)}`,
      description: 'Assembler les contenus validés dans le modèle retenu, relire l’ensemble et contrôler la cohérence avec le chiffrage approuvé.',
      rationale: 'Assemble les contributions validées et le prix approuvé.',
      findingIds: [],
      deliverables: [],
      acceptance: ['Aucun écart entre le prix de la proposition et le chiffrage approuvé', 'Relecture par une personne extérieure au dossier'],
      after: priced ? ['validation'] : ['audit'],
      effort: 1.5,
      priority: 'P1',
    },
    gate('proposition', 'proposition', 'Validation de la proposition', 'Accord formel sur la version à remettre.', ['deck'], 'remise'),
    gate('remise', 'remise', 'Remise de l’offre', 'Dépôt sur le canal prévu, avant l’heure limite.', ['proposition'], 'remise'),
  );

  const keys = new Set(tasks.map((t) => t.key));
  for (const t of tasks) t.after = [...new Set(t.after)].filter((k) => keys.has(k) && k !== t.key);
  if (input.serviceType === 'regie')
    for (const t of tasks) if (t.effort !== null) t.effort = Math.min(t.effort, t.key === 'regie-sourcing' ? 1 : 0.5);
  return reduce(tasks);
}
/** Retire les dépendances déjà impliquées par une autre, pour un graphe lisible. */
function reduce(tasks: DraftTask[]): DraftTask[] {
  const by = new Map(tasks.map((t) => [t.key, t])),
    memo = new Map<string, Set<string>>();
  const reach = (k: string, seen = new Set<string>()): Set<string> => {
    const hit = memo.get(k);
    if (hit) return hit;
    if (seen.has(k)) return new Set();
    seen.add(k);
    const out = new Set<string>();
    for (const a of by.get(k)?.after ?? []) {
      out.add(a);
      for (const x of reach(a, seen)) out.add(x);
    }
    memo.set(k, out);
    return out;
  };
  for (const t of tasks) reach(t.key);
  return tasks.map((t) => ({ ...t, after: t.after.filter((a) => !t.after.some((b) => b !== a && memo.get(b)!.has(a))) }));
}
/** Durée ouvrée d'une tâche de réponse : un contributeur y consacre environ 60 % de son temps. */
/** Durée en jours ouvrés d'un effort, à 60 % du temps. Une régie se répond en une à deux semaines : ses points de contrôle se tiennent le jour même. */
export const durationOf = (t: { kind: string; effort: number | null; gate?: string | null }, service?: string): number =>
  t.kind === 'jalon' ? (service === 'regie' && t.gate !== 'remise' ? 0 : 1) : Math.max(1, Math.ceil((t.effort ?? 1) / 0.6 - 1e-9));
