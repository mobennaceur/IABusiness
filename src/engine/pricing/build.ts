/**
 * Plan d'activité chiffrable, tiré des exigences retenues et des référentiels du cabinet.
 * Aucune charge ne sort de nulle part : chaque ligne cite l'abaque ou le service du catalogue utilisé, sa quantité et la source de cette quantité.
 * Une quantité absente du dossier reste vide et bloque la ligne ; elle n'est jamais inventée.
 */
import { FACTORS, type Confidence, type FactorKey, type LineNature, type Seniority, type WorkFamily } from '@shared/domain.ts';
import { diffDays } from '@shared/dates.ts';
import { lcFirst, lineAmount, listFr, num, plural, round } from '@shared/format.ts';
import { certificationsIn, flowsIn, isExchange, isTakeover, systemsIn, technologiesIn, traineesOf } from '../analysis/rules.ts';
import { clientText, isGuess, isRequirement, saidByClient, slaOf, volumeOf, type Lesson, type PlanFinding } from '../planning/packages.ts';
import { clientHours, contractLength, coverage, monthsAfter, slaValues, UNIT_LABEL } from '../analysis/values.ts';
import { normalize, truncate } from '../text.ts';

export interface EffortRef {
  key: string;
  label: string;
  family: WorkFamily;
  unit: string;
  low: number;
  likely: number;
  high: number;
  profileKey: string;
  seniority: Seniority;
  source: string;
}
export interface ServiceItem {
  code: string;
  name: string;
  category: string;
  description: string;
  driver: string;
  nature: LineNature;
  low: number;
  likely: number;
  high: number;
  profileKey: string;
  seniority: Seniority;
  source: string;
}
export interface DraftLine {
  phase: string;
  lot: string;
  family: WorkFamily;
  title: string;
  description: string;
  nature: LineNature;
  profileKey: string;
  seniority: Seniority;
  headcount: number;
  driver: string;
  quantity: number | null;
  low: number;
  likely: number;
  high: number;
  assumptions: string[];
  risks: string[];
  deliverables: string[];
  dependsOn: string[];
  findingIds: string[];
  confidence: Confidence;
  missing: string | null;
  /** D'où vient la ligne : « svc:SUP-01 » pour un service du catalogue, « abaque:interface|SAP » pour un abaque. Un intitulé se réécrit, cette clé reste. */
  source: string | null;
}
export interface FactorRating {
  key: FactorKey;
  level: number;
  justification: string;
  findingIds: string[];
  applied: boolean;
  origin: 'regles' | 'claude' | 'humain';
}
export interface Param {
  key: string;
  label: string;
  unit: string;
  value: number | null;
  status: 'dossier' | 'hypothese' | 'absent';
  source: string | null;
  findingId: string | null;
  note: string | null;
  /** Personne qui a saisi la valeur : une relecture du dossier ne l'efface pas. */ by?: string;
}
export interface Assumption {
  text: string;
  origin: string;
  findingId?: string | null;
  status: 'a_valider' | 'validee';
}
export interface PricingInput {
  findings: PlanFinding[];
  refs: EffortRef[];
  services: ServiceItem[];
  clientName: string;
  lessons?: Lesson[];
}
export interface DraftEstimate {
  lines: DraftLine[];
  factors: FactorRating[];
  params: Param[];
  assumptions: Assumption[];
  horizonMonths: number;
  warnings: string[];
}

/** Effet en % d'un niveau de facteur. Réglable en administration. */
export const FACTOR_SCALE: Record<number, number> = { 1: -5, 2: 0, 3: 6, 4: 12, 5: 20 };
export const FACTOR_CAP = 40;

const vol = volumeOf;
/** Seule une demande ferme du client se chiffre. Un souhait devient une option ; une phrase relevée pour information est à qualifier d'abord. */
const isReq = (f: PlanFinding) => isRequirement(f) && f.obligation === 'obligatoire' && f.category !== 'eliminatoire';
const PRICEABLE = ['fonctionnel', 'technique', 'architecture', 'securite', 'reglementaire'];
/** Plage de service comprise dans les ratios du catalogue : 8 h à 18 h, du lundi au vendredi. */
export const STANDARD_WEEK = 50;
export function complexityOf(f: PlanFinding): 'simple' | 'moyenne' | 'complexe' {
  const t = normalize(f.statement),
    clauses = (t.match(/,| et | puis /g) ?? []).length;
  if (
    /(sans|hors) connexion|synchron|temps reel|parametrable|moteur|optimis|glisser|signature|regles de gestion|workflow|multi-|payer en ligne|paiement|prelevement|relancer? automatique|suivre [^.]* jusqu/.test(
      t,
    ) ||
    clauses >= 5
  )
    return 'complexe';
  if (/\b(export|consulter|afficher|joindre|telecharger|imprimer|rechercher)\b/.test(t) && clauses < 4) return 'simple';
  return 'moyenne';
}

export function buildFixedPrice(input: PricingInput): DraftEstimate {
  const { findings: all } = input,
    req = all.filter(isReq),
    text = clientText(all),
    lines: DraftLine[] = [],
    warnings: string[] = [];
  const ref = new Map(input.refs.map((r) => [r.key, r]));
  const add = (
    key: string,
    { tag, ...l }: Partial<DraftLine> & Pick<DraftLine, 'phase' | 'lot' | 'title' | 'description'> & { tag?: string },
    quantity: number | null,
    qSource: string,
    missing?: string,
  ) => {
    const r = ref.get(key);
    if (!r) {
      warnings.push(`Abaque « ${key} » absent du référentiel : « ${l.title} » n’a pas été chiffré.`);
      return;
    }
    const q = quantity ?? 0;
    lines.push({
      family: r.family,
      nature: 'ponctuel',
      profileKey: r.profileKey,
      seniority: r.seniority,
      headcount: 1,
      driver: r.unit,
      quantity,
      low: round(r.low * q, 1),
      likely: round(r.likely * q, 1),
      high: round(r.high * q, 1),
      risks: [],
      deliverables: [],
      dependsOn: [],
      findingIds: [],
      confidence: 'moyenne',
      missing: quantity === null ? (missing ?? 'Quantité absente du dossier') : null,
      source: `abaque:${key}${tag ? `|${tag}` : ''}`,
      ...l,
      assumptions: [
        `Abaque « ${r.label} » : ${num(r.low)} à ${num(r.high)} j, ${num(r.likely)} j le plus probable, ${r.unit}. ${qSource}`,
        ...(l.assumptions ?? []),
      ],
    });
  };
  // Une reprise de données, un échange entre systèmes et une formation ont leur ligne : ils ne comptent pas comme des fonctions à développer.
  const takeover = req.filter((f) => isTakeover(normalize(f.statement)) && f.category !== 'sla'),
    exchange = req.filter((f) => !takeover.includes(f) && f.category !== 'sla' && isExchange(f.statement));
  const functional = req.filter(
    (f) =>
      f.category === 'fonctionnel' &&
      !takeover.includes(f) &&
      !exchange.includes(f) &&
      f.topics[0] !== 'changement' &&
      !isUpkeep(normalize(f.statement)),
  );
  // Quand le dossier oppose un portail et une application mobile, « l'application doit… » parle de la seconde.
  const twoChannels =
    /\b(?:portail|extranet|site internet|interface web)\b/.test(text) &&
    /application (?:mobile|android|ios)|\bsmartphones?\b|\btablettes?\b/.test(text);
  const isMobile = (f: PlanFinding) =>
    f.topics[0] === 'mobile' ||
    (twoChannels && /^l'(?:application|appli)\b/.test(normalize(f.statement))) ||
    /sans connexion|mobile/.test(normalize(f.statement)) ||
    (/technicien/.test(normalize(f.statement)) && /mobile/.test(text) && !/portail/.test(normalize(f.statement)));
  const data = functional.filter((f) => ['data', 'ia'].includes(f.topics[0] ?? '')),
    mobile = functional.filter((f) => !data.includes(f) && isMobile(f)),
    web = functional.filter((f) => !data.includes(f) && !mobile.includes(f));
  let n = 0;
  const lot = (name: string) => `Lot ${++n}, ${name}`;

  const app = (name: string, list: PlanFinding[], prefix: string) => {
    if (!list.length) return;
    const L = lot(name),
      complex = list.filter((f) => complexityOf(f) === 'complexe'),
      rest = list.filter((f) => !complex.includes(f)),
      title = name.replace(/^./, (c) => c.toUpperCase());
    add(
      'specification',
      {
        tag: name,
        phase: 'Conception',
        lot: L,
        title: `Spécifications détaillées : ${name}`,
        description: `Règles de gestion, parcours et critères d’acceptation des ${list.length} fonctions du lot, validés avec les utilisateurs référents.`,
        findingIds: list.map((f) => f.id),
        deliverables: ['Spécifications fonctionnelles détaillées'],
        confidence: 'haute',
      },
      list.length,
      `${plural(list.length, 'exigence retenue', 'exigences retenues')}.`,
    );
    for (const f of complex) {
      const offline = /(sans|hors) connexion|synchron/.test(normalize(f.statement)) && ref.has('synchro_hors_ligne');
      add(
        offline ? 'synchro_hors_ligne' : `${prefix}_complexe`,
        {
          tag: f.id,
          phase: 'Réalisation',
          lot: L,
          title: f.title,
          description: truncate(f.statement, 260),
          findingIds: [f.id],
          dependsOn: [`Spécifications détaillées : ${name}`],
          confidence: offline ? 'basse' : 'moyenne',
          risks: offline ? ['Conflits de synchronisation entre plusieurs saisies sur le même équipement'] : [],
        },
        1,
        'Fonction classée complexe.',
      );
    }
    const simple = rest.filter((f) => complexityOf(f) === 'simple'),
      medium = rest.filter((f) => !simple.includes(f));
    if (medium.length)
      add(
        `${prefix}_moyenne`,
        {
          tag: name,
          phase: 'Réalisation',
          lot: L,
          title: medium.length === 1 ? medium[0]!.title : `${title} : ${listFr(medium.slice(0, 3).map((f) => truncate(lcFirst(f.title), 46)))}`,
          description: `Développement et tests unitaires de : ${medium.map((f) => lcFirst(f.title)).join(' ; ')}.`,
          findingIds: medium.map((f) => f.id),
          dependsOn: [`Spécifications détaillées : ${name}`],
        },
        medium.length,
        `${plural(medium.length, 'fonction')} de complexité moyenne.`,
      );
    if (simple.length)
      add(
        `${prefix}_simple`,
        {
          tag: name,
          phase: 'Réalisation',
          lot: L,
          title: simple.length === 1 ? simple[0]!.title : `${title} : ${listFr(simple.slice(0, 3).map((f) => truncate(lcFirst(f.title), 46)))}`,
          description: `Développement et tests unitaires de : ${simple.map((f) => lcFirst(f.title)).join(' ; ')}.`,
          findingIds: simple.map((f) => f.id),
          dependsOn: [`Spécifications détaillées : ${name}`],
          confidence: 'haute',
        },
        simple.length,
        `${plural(simple.length, 'fonction simple', 'fonctions simples')}.`,
      );
  };
  app('application mobile', mobile, 'mobile');
  app(/portail/.test(text) ? 'portail web' : 'application', web, 'fonction');
  const access = req.filter((f) => /rgaa|accessibilite/.test(normalize(f.statement)) && f.obligation === 'obligatoire');
  if (access.length && lines.length)
    add(
      'accessibilite',
      {
        phase: 'Réalisation',
        lot: lines.at(-1)!.lot,
        title: `Accessibilité${/\baa\b/.test(text) ? ' au niveau AA du RGAA' : ' numérique'}`,
        description: 'Règles de conception, contrôle à chaque itération, audit de conformité et corrections avant l’ouverture.',
        findingIds: access.map((f) => f.id),
        deliverables: ['Déclaration d’accessibilité'],
      },
      1,
      'Une application à rendre conforme.',
    );

  const dash = data.filter((f) => f.topics[0] === 'data'),
    ia = req.filter((f) => f.topics.includes('ia') && f.obligation === 'obligatoire'),
    reports = vol(all, 'rapports');
  if (dash.length || ia.length || takeover.length) {
    const L = lot('données');
    if (dash.length) {
      const axes = dash
          .map((f) => f.statement)
          .join(' ')
          .match(/sur (.+?)(?:\.|$)/)?.[1]
          ?.split(/,| et /)
          .filter((x) => x.trim().length > 3).length,
        single = dash.filter((f) => /\bun (?:seul )?tableau de bord\b/.test(normalize(f.statement))).length;
      add(
        'tableau_de_bord',
        {
          phase: 'Réalisation',
          lot: L,
          title: 'Modèle de données et tableaux de bord de pilotage',
          description: `Alimentation, modèle et restitutions pour : ${listFr(dash.map((f) => truncate(lcFirst(f.title), 90)))}.`,
          findingIds: dash.map((f) => f.id),
          deliverables: ['Dictionnaire des indicateurs'],
        },
        reports?.value ?? axes ?? (single || null),
        reports
          ? `${reports.title}, relevé dans le dossier.`
          : axes
            ? `${plural(axes, 'domaine de restitution cité', 'domaines de restitution cités')} dans l’exigence.`
            : single
              ? `${plural(single, 'tableau de bord demandé', 'tableaux de bord demandés')} dans le dossier.`
              : '',
        'Nombre de tableaux de bord absent du dossier',
      );
    }
    if (ia.length)
      add(
        'modele_predictif',
        {
          phase: 'Réalisation',
          lot: L,
          title: truncate(ia[0]!.title, 90),
          description: `${truncate(ia[0]!.statement, 240)} Comprend la préparation des données, l’entraînement, l’évaluation et la mise à disposition du résultat.`,
          findingIds: ia.map((f) => f.id),
          confidence: 'basse',
          risks: ['Qualité de l’historique insuffisante pour atteindre la performance visée'],
          assumptions: ['Le seuil de performance est fixé avec le client après une première itération.'],
        },
        1,
        'Un cas d’usage demandé.',
      );
    if (takeover.length) {
      const v = vol(all, 'enregistrements');
      add(
        'reprise_donnees',
        {
          phase: 'Intégration et recette',
          lot: L,
          title: `Reprise de l’historique${v ? ` : ${num(v.value)} enregistrements` : ''}`,
          description:
            'Extraction, contrôle de qualité, transformation, deux répétitions à blanc et chargement définitif, avec rapport de complétude.',
          findingIds: takeover.map((f) => f.id),
          confidence: 'basse',
          risks: ['Hétérogénéité des données source'],
          deliverables: ['Rapport de reprise'],
          assumptions: ['Le client fournit les extractions et corrige les anomalies de fond.'],
        },
        1,
        'Une source de données à reprendre.',
      );
    }
  }
  const IDENTITY = /Entra|Active Directory|FranceConnect/,
    systems = systemsIn(text).filter((s) => !IDENTITY.test(s)),
    src = req.filter((f) => f.topics.includes('integration'));
  // « Échanger avec le dossier patient » : l'échange est demandé, même si le système n'a pas de nom connu.
  const unnamed = src.filter(
    (f) =>
      ['technique', 'fonctionnel'].includes(f.category) &&
      !systemsIn(normalize(f.statement)).some((s) => !IDENTITY.test(s)) &&
      /echang\w+ (?:de donnees )?avec|interface\w* avec|s'interface|connecte\w* (?:a|au)|flux (?:avec|vers|depuis)|transmis\w* (?:a|au|aux|chaque)/.test(
        normalize(f.statement),
      ) &&
      !functional.includes(f),
  );
  const flows = [
    ...new Map(
      exchange.filter((f) => !systemsIn(normalize(f.statement)).length).flatMap((f) => flowsIn(f.statement).map((name) => [name, f] as const)),
    ).entries(),
  ];
  if (systems.length || unnamed.length || flows.length) {
    const L = lot('intégration');
    for (const f of unnamed)
      add(
        'interface',
        {
          tag: f.id,
          phase: 'Réalisation',
          lot: L,
          title: `Échange : ${truncate(lcFirst(f.title), 90)}`,
          description: `Contrat d’échange, transformation, reprise sur erreur et supervision du flux demandé : ${truncate(f.statement, 220)}`,
          findingIds: [f.id],
          confidence: 'basse',
          risks: ['Système tiers non nommé ou non documenté'],
          assumptions: ['Un seul système tiers par exigence, à confirmer avec le client.'],
          deliverables: ['Contrat d’interface'],
        },
        1,
        'Un échange demandé.',
      );
    for (const [name, f] of flows)
      add(
        'interface',
        {
          tag: name,
          phase: 'Réalisation',
          lot: L,
          title: `Interface avec ${/^(?:API)/.test(name) ? `l’${name}` : /^web/.test(name) ? `le ${name}` : /^passerelle/.test(name) ? `la ${name}` : `le ${name}`}`,
          description: `Contrat d’échange, transformation, reprise sur erreur et supervision pour : ${truncate(f.statement, 220)}`,
          findingIds: [f.id],
          risks: ['Conditions d’accès au flux à confirmer avec le client'],
          assumptions: ['Le client fournit l’accès au flux et sa documentation.'],
          deliverables: ['Contrat d’interface'],
        },
        1,
        'Un échange nommé dans le dossier.',
      );
    for (const s of systems)
      add(
        'interface',
        {
          tag: s,
          phase: 'Réalisation',
          lot: L,
          title: `Interface avec ${s}`,
          description: `Contrat d’échange, transformation, reprise sur erreur et supervision des flux avec ${s}${/plateforme d'api/.test(text) ? ', par la plateforme d’API du client' : ''}.`,
          findingIds: src.filter((f) => systemsIn(normalize(f.statement)).includes(s)).map((f) => f.id),
          risks: ['Disponibilité des équipes et des environnements du client'],
          assumptions: ['Un environnement de test du système tiers est mis à disposition par le client.'],
          deliverables: ['Contrat d’interface'],
        },
        1,
        'Un système nommé dans le dossier.',
      );
  }
  const infra = req.filter((f) => ['architecture'].includes(f.category) || f.topics.some((t) => ['cloud', 'conteneurs', 'continuite'].includes(t)));
  if (infra.length) {
    const L = lot('architecture et hébergement'),
      env = vol(all, 'environnements'),
      tech = technologiesIn(text).filter((t) => /Kube|Open|AWS|Azure|OCI|Google/.test(t));
    add(
      'architecture',
      {
        phase: 'Conception',
        lot: L,
        title: `Architecture de la solution${tech.length ? ` sur ${listFr(tech.slice(0, 2))}` : ''}`,
        description: 'Architecture logique, technique et de sécurité, dossier d’architecture, validation avec les équipes du client.',
        findingIds: infra.map((f) => f.id),
        deliverables: ['Dossier d’architecture technique'],
        confidence: 'haute',
      },
      1,
      'Une solution à concevoir.',
    );
    add(
      'environnement',
      {
        phase: 'Réalisation',
        lot: L,
        title: `Construction des environnements${env ? ` (${env.value})` : ''} en infrastructure as code`,
        description: 'Réseau, plateforme, stockage, supervision et chaînes de déploiement, décrits et rejoués par code.',
        findingIds: env ? [env.id] : [],
        dependsOn: ['Architecture de la solution'],
      },
      env?.value ?? null,
      env ? `${env.title}, relevé dans le dossier.` : '',
      'Nombre d’environnements absent du dossier',
    );
    if (/\brto\b|\brpo\b|reprise d'activite/.test(text))
      add(
        'reprise_activite',
        {
          phase: 'Réalisation',
          lot: L,
          title: 'Reprise d’activité : réplication, bascule et exercice',
          description: 'Mise en place de la réplication, automatisation de la bascule, exercice de reprise chronométré avant mise en service.',
          findingIds: req.filter((f) => f.topics.includes('continuite')).map((f) => f.id),
          deliverables: ['Procès-verbal d’exercice de reprise'],
        },
        1,
        'Un plan de reprise demandé.',
      );
  }
  const sec = req.filter((f) => (f.category === 'securite' || f.category === 'reglementaire') && !access.includes(f));
  if (sec.length) {
    const L = lot('sécurité et conformité'),
      sso = sec.filter((f) => /authentification|annuaire|sso|multifacteur/.test(normalize(f.statement))),
      dpia = sec.filter((f) => /rgpd|analyse d'impact|donnees personnelles/.test(normalize(f.statement))),
      pen = sec.filter((f) => /intrusion|pentest/.test(normalize(f.statement))),
      rest = sec.filter((f) => ![...sso, ...dpia, ...pen].includes(f));
    if (sso.length)
      add(
        'identite',
        {
          phase: 'Réalisation',
          lot: L,
          title: /annuaire|entra|active directory|\bsso\b/.test(text)
            ? `Raccordement à l’annuaire${/entra/.test(text) ? ' Entra ID' : ''} et authentification multifacteur`
            : 'Authentification des utilisateurs',
          description: truncate(sso.map((f) => f.statement).join(' '), 260),
          findingIds: sso.map((f) => f.id),
        },
        1,
        'Un dispositif d’authentification à mettre en place.',
      );
    if (rest.length)
      add(
        'mesure_securite',
        {
          phase: 'Réalisation',
          lot: L,
          title: `Mesures de sécurité : ${listFr(rest.slice(0, 2).map((f) => truncate(lcFirst(f.title), 60)))}`,
          description: `Mise en œuvre et preuve de conformité pour : ${rest.map((f) => lcFirst(f.title)).join(' ; ')}.`,
          findingIds: rest.map((f) => f.id),
        },
        rest.length,
        `${plural(rest.length, 'mesure demandée', 'mesures demandées')}.`,
      );
    if (dpia.length)
      add(
        'analyse_impact',
        {
          phase: 'Conception',
          lot: L,
          title: 'Analyse d’impact sur la protection des données',
          description:
            'Description des traitements, évaluation des risques pour les personnes, mesures et avis du délégué à la protection des données du client.',
          findingIds: dpia.map((f) => f.id),
          deliverables: ['Analyse d’impact'],
        },
        1,
        'Un traitement à analyser.',
      );
    if (pen.length)
      add(
        'test_intrusion',
        {
          phase: 'Intégration et recette',
          lot: L,
          title: 'Préparation du test d’intrusion et correction des vulnérabilités',
          description: 'Cadrage avec l’organisme indépendant, assistance pendant les tests, corrections et contre-visite.',
          findingIds: pen.map((f) => f.id),
          assumptions: ['La prestation de l’organisme indépendant est un achat distinct, non compris dans cette ligne.'],
        },
        1,
        'Un test exigé avant la mise en production.',
      );
  }
  const users = traineesOf(all),
    sites = vol(all, 'sites'),
    change = req.filter((f) => f.topics.includes('changement') || f.topics.includes('deploiement'));
  if (change.length) {
    const L = lot('déploiement et accompagnement');
    // « L'attestation de visite du site » ne demande aucun déploiement : il faut un effectif de sites, ou des sites cités par l'exigence d'accompagnement.
    if (
      sites ||
      change.some((f) =>
        /\b(?:sites|agences|etablissements|depots|filiales|implantations)\b|\bsite (?:par site|pilote)\b|\bpar site\b/.test(normalize(f.statement)),
      )
    )
      add(
        'deploiement_site',
        {
          phase: 'Déploiement',
          lot: L,
          title: `Déploiement par site${/pilote/.test(text) ? ', du pilote à la généralisation' : ''}`,
          description: 'Préparation du site, bascule, présence auprès des équipes et bilan avant le site suivant.',
          findingIds: change.map((f) => f.id),
          risks: ['Disponibilité des équipes pendant l’exploitation'],
        },
        sites?.value ?? null,
        sites ? `${sites.title}, relevé dans le dossier.` : '',
        'Nombre de sites absent du dossier',
      );
    if (change.some((f) => f.topics.includes('changement')))
      add(
        'formation',
        {
          phase: 'Déploiement',
          lot: L,
          title: `Formation ${users ? `de ${users.label}` : 'des utilisateurs'}`,
          description: 'Conception des supports, animation des sessions par groupes de douze et évaluation à chaud.',
          findingIds: change.filter((f) => f.topics.includes('changement')).map((f) => f.id),
          deliverables: ['Supports de formation'],
          assumptions: ['Douze participants par session, une demi-journée par session.'],
        },
        users ? Math.ceil(users.value / 12) : null,
        users ? `${users.label.replace(/^./, (c) => c.toUpperCase())}, soit ${plural(Math.ceil(users.value / 12), 'session')}.` : '',
        'Nombre de personnes à former absent du dossier',
      );
  }
  // Lignes proportionnelles : la base est la charge des lignes citées, le taux vient des abaques.
  const build = lines.filter((l) => l.phase === 'Réalisation'),
    sum = (ls: DraftLine[], k: 'low' | 'likely' | 'high') => ls.reduce((t, l) => t + l[k], 0);
  const share = (
    key: string,
    base: DraftLine[],
    what: string,
    l: Pick<DraftLine, 'phase' | 'lot' | 'title' | 'description'> & Partial<DraftLine>,
  ) => {
    const r = ref.get(key),
      b = sum(base, 'likely');
    if (!r || !b) return;
    lines.push({
      family: r.family,
      nature: 'ponctuel',
      profileKey: r.profileKey,
      seniority: r.seniority,
      headcount: 1,
      driver: r.unit,
      quantity: round(b, 1),
      low: round((b * r.low) / 100, 1),
      likely: round((b * r.likely) / 100, 1),
      high: round((b * r.high) / 100, 1),
      risks: [],
      deliverables: [],
      dependsOn: [],
      findingIds: [],
      confidence: 'moyenne',
      missing: null,
      source: `abaque:${key}`,
      ...l,
      assumptions: [
        `Abaque « ${r.label} » : ${num(r.low)} à ${num(r.high)} %, ${num(r.likely)} % retenus, appliqués à ${num(b)} j de ${what}.`,
        ...(l.assumptions ?? []),
      ],
    });
  };
  const T = 'Pilotage et recette';
  share('recette_part', build, 'réalisation', {
    phase: 'Intégration et recette',
    lot: T,
    title: 'Recette d’intégration, de performance et assistance à la recette du client',
    description:
      'Campagnes de tests de bout en bout, tests de charge, tenue du registre d’anomalies et accompagnement de la vérification d’aptitude.',
    deliverables: ['Cahier de recette', 'Procès-verbaux'],
    findingIds: req.filter((f) => f.topics.includes('recette')).map((f) => f.id),
  });
  // La garantie bancaire et la garantie de temps de rétablissement n'appellent pas de corrections.
  const warranty = saidByClient(all).filter(
      (f) =>
        f.category !== 'contexte' &&
        /\bgaranties?\b(?! (?:bancaire|financiere|a premiere demande|de temps|de paiement))/.test(normalize(f.statement)) &&
        !/retenue de garantie/.test(normalize(f.statement)),
    ),
    term = warranty.map((f) => monthsAfter(normalize(f.statement), /garantie/)).find((x) => x);
  if (warranty.length)
    share('garantie_part', build, 'réalisation', {
      phase: 'Garantie',
      lot: T,
      title: `Garantie${term ? ` de ${term} mois` : ''} : correction des anomalies`,
      description: 'Diagnostic, correction et livraison des anomalies relevant de la garantie contractuelle.',
      findingIds: warranty.map((f) => f.id),
    });
  share('pilotage_part', [...lines], 'charge totale', {
    phase: 'Pilotage',
    lot: T,
    title: 'Direction de projet, planification et gestion des risques',
    description: 'Pilotage des lots, suivi des engagements, préparation des comités et gestion des évolutions de périmètre.',
    deliverables: ['Rapports d’avancement', 'Plan d’assurance qualité'],
    findingIds: all.filter((f) => f.topics.includes('gouvernance') && isReq(f)).map((f) => f.id),
  });
  const supported =
    req.some(
      (f) => f.category === 'sla' && slaValues(normalize(f.statement)).some((v) => v.metric === 'prise_en_charge' || v.metric === 'retablissement'),
    ) ||
    /astreinte|support doit/.test(text) ||
    req.some((f) => isUpkeep(normalize(f.statement)));
  if (supported) {
    const s = input.services.find((x) => x.driver === 'incidents_mois'),
      i = vol(all, 'incidents_mois');
    if (s)
      lines.push({
        phase: 'Service',
        lot: 'Service après mise en production',
        family: 'service',
        title: 'Support et traitement des incidents après mise en production',
        description: s.description,
        nature: 'recurrent',
        profileKey: s.profileKey,
        seniority: s.seniority,
        headcount: 1,
        driver: 'par incident et par mois',
        quantity: i?.value ?? null,
        low: round(s.low * (i?.value ?? 0), 2),
        likely: round(s.likely * (i?.value ?? 0), 2),
        high: round(s.high * (i?.value ?? 0), 2),
        assumptions: [`Service ${s.code} du catalogue : ${num(s.likely)} j par incident.`],
        risks: ['Pénalités de service'],
        deliverables: [],
        dependsOn: [],
        findingIds: req.filter((f) => f.category === 'sla').map((f) => f.id),
        confidence: 'basse',
        missing: i ? null : 'Volume d’incidents attendu absent du dossier',
        source: `svc:${s.code}`,
      });
  }
  // Contrôle de couverture : une exigence obligatoire qui n'alimente aucune ligne est signalée, jamais passée sous silence.
  warnings.push(...uncovered(all, lines));
  const run = lines.some((l) => l.nature === 'recurrent') ? runParams(all).filter((p) => ['incidents_mois', 'duree_contrat'].includes(p.key)) : [];
  return {
    lines,
    factors: rateFactors(all, lines),
    params: run,
    assumptions: assumptionsFrom(all, input.lessons),
    horizonMonths: contractOf(all)?.months ?? 12,
    warnings,
  };
}

/** Exigences fermes qu'aucune ligne ne couvre : signalées, jamais passées sous silence. */
export function uncovered(all: PlanFinding[], lines: DraftLine[]): string[] {
  const priced = new Set(lines.flatMap((l) => l.findingIds)),
    forgotten = all.filter((f) => isReq(f) && PRICEABLE.includes(f.category) && !priced.has(f.id));
  return [
    ...forgotten.slice(0, 8).map((f) => `Exigence sans ligne de prix, à rattacher ou à chiffrer : ${lcFirst(f.title)}.`),
    ...(forgotten.length > 8
      ? [
          `${plural(forgotten.length - 8, 'autre exigence', 'autres exigences')} sans ligne de prix : ${listFr(forgotten.slice(8, 24).map((f) => f.code))}.`,
        ]
      : []),
  ];
}
/** Durée ferme du contrat, telle que le dossier la donne. */
export function contractOf(all: PlanFinding[]): { months: number; renewal: number; finding: PlanFinding } | null {
  for (const f of saidByClient(all)) if (f.value?.kind === 'duree') return { months: f.value.months, renewal: f.value.renewal, finding: f };
  for (const f of saidByClient(all).filter((x) => x.category !== 'contexte')) {
    const l = contractLength(f.statement);
    if (l) return { ...l, finding: f };
  }
  return null;
}
/** Maintenance ou assistance demandée dans la durée : un service, pas une fonction du logiciel. La garantie n'en est pas un. */
export const isUpkeep = (norm: string): boolean =>
  /maintenance (?:corrective|evolutive|applicative|adaptative|preventive|et (?:le |l')?(?:support|assistance))|tierce maintenance|\btma\b|support (?:telephonique|(?:aux |des )?utilisateurs?|applicatif|de niveau|technique)|assistance (?:aux|des|telephonique|fonctionnelle)/.test(
    norm,
  ) && !/\bgarantie\b|assistance (?:a|pendant) la recette|\bvsr\b/.test(norm);
/**
 * Service récurrent d'une offre mixte : aucun, la seule maintenance de ce que le projet livre, ou l'exploitation d'un parc décrit par le client.
 * Maintenir l'application livrée n'appelle ni prise en charge d'un existant, ni exploitation de serveurs.
 */
export const runScope = (all: PlanFinding[]): 'aucun' | 'livre' | 'complet' =>
  ['incidents_mois', 'demandes_mois', 'applications', 'applications_critiques', 'serveurs'].some((d) => vol(all, d)) && hasRun(all)
    ? 'complet'
    : RUN_TEXT.test(runText(all))
      ? 'complet'
      : hasRun(all)
        ? 'livre'
        : 'aucun';
const RUN_TEXT =
    /infogerance|maintien en condition|\bmco\b|exploitation (?:de|des|du|courante|quotidienne)|astreinte|supervis\w+|centre de services|niveaux? 2/,
  runText = (all: PlanFinding[]) => clientText(saidByClient(all).filter((f) => f.category !== 'contexte'));
/** Rubriques du catalogue utiles à la maintenance de l'application livrée. */
export const OWN_SERVICES = new Set(['Applications', 'Support', 'Pilotage', 'Réversibilité']);
export const hasRun = (all: PlanFinding[]): boolean =>
  ['incidents_mois', 'demandes_mois', 'applications_critiques'].some((d) => vol(all, d)) ||
  RUN_TEXT.test(runText(all)) ||
  saidByClient(all).some((f) => f.category !== 'contexte' && isUpkeep(normalize(f.statement)));
/** Inducteurs du chiffrage MCO, avec leur provenance. */
export function runParams(findings: PlanFinding[]): Param[] {
  const all = saidByClient(findings);
  const from = (key: string, label: string, unit: string): Param => {
    const v = vol(all, key);
    return {
      key,
      label,
      unit,
      value: v?.value ?? null,
      status: v ? (v.deduced ? 'hypothese' : 'dossier') : 'absent',
      source: v ? v.statement : null,
      findingId: v?.id ?? null,
      note: v?.deduced
        ? 'Déduit du dossier et accepté en revue, à confirmer avec le client'
        : v?.others.length
          ? `Le dossier donne aussi ${listFr(v.others.map((x) => num(x)))} : la valeur la plus élevée est retenue tant que le client n’a pas tranché`
          : v?.min
            ? `Fourchette de ${num(v.min)} à ${num(v.value)} dans le dossier : la valeur haute est retenue`
            : null,
    };
  };
  const apps = vol(all, 'applications'),
    crit = vol(all, 'applications_critiques'),
    contract = contractOf(all);
  const on = (re: RegExp) => all.find((f) => f.category !== 'contexte' && re.test(normalize(f.statement)));
  // « Le service fonctionne sans astreinte », « les usines tournent 24 h sur 24 » n'en demandent pas.
  const ast = all.find((f) => {
      const n = normalize(f.statement);
      return (
        f.category !== 'contexte' &&
        !clientHours(n) &&
        (/24 ?(h|heures)? ?(sur|\/) ?24/.test(n) || (/astreinte/.test(n) && !/\b(?:sans|ni|aucune?|pas) (?:d')?(?:[a-z]+ )?astreinte/.test(n)))
      );
    }),
    site = on(/present sur (le )?site/),
    stay = site && normalize(site.statement).match(/(\d+|une?|deux|trois|quatre|cinq) jours?(?: ouvres?)? par (semaine|mois)/);
  const often = stay ? (({ un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5 } as Record<string, number>)[stay[1]!] ?? +stay[1]!) : null,
    stayDays = often === null ? null : stay![2] === 'mois' ? often : round((often * 52) / 12, 1);
  const open = all
      .flatMap((f) => {
        const c = f.category === 'contexte' ? null : f.value?.kind === 'plage' ? f.value : coverage(normalize(f.statement));
        return c ? [{ c, f }] : [];
      })
      .sort((a, b) => (b.c.full ? 0 : (b.c.hours ?? 0)) - (a.c.full ? 0 : (a.c.hours ?? 0))),
    wide = open.find((x) => !x.c.full),
    hours = wide?.c.hours ?? null;
  return [
    from('applications', 'Applications', 'applications'),
    from('applications_critiques', 'Applications critiques', 'applications'),
    {
      key: 'applications_standard',
      label: 'Autres applications',
      unit: 'applications',
      value: standardApps(apps?.value ?? null, crit?.value ?? null),
      status: apps ? 'dossier' : 'absent',
      source: null,
      findingId: apps?.id ?? null,
      note: apps ? (crit ? `Calcul : ${num(apps.value)} applications moins ${num(crit.value)} critiques` : apps.statement) : null,
    },
    from('serveurs', 'Serveurs', 'serveurs'),
    from('environnements', 'Environnements', 'environnements'),
    from('bases_oracle', 'Bases Oracle', 'bases'),
    from('bases_sqlserver', 'Bases SQL Server', 'bases'),
    from('incidents_mois', 'Incidents', 'par mois'),
    from('demandes_mois', 'Demandes de service', 'par mois'),
    from('sites', 'Sites', 'sites'),
    {
      key: 'plage_service',
      label: 'Heures au-delà de la plage standard',
      unit: 'par semaine',
      value: hours === null ? (open.length ? 0 : null) : Math.max(0, hours - STANDARD_WEEK),
      status: open.length ? 'dossier' : 'absent',
      source: (wide ?? open[0])?.f.statement ?? null,
      findingId: (wide ?? open[0])?.f.id ?? null,
      note:
        hours !== null
          ? `${wide!.c.label} : ${num(hours)} h couvertes par semaine, pour ${STANDARD_WEEK} h comprises dans le catalogue (8 h à 18 h, du lundi au vendredi)`
          : open.length
            ? 'Couverture continue : portée par l’astreinte'
            : 'Plage de service non précisée par le client',
    },
    {
      key: 'astreinte',
      label: 'Astreinte exigée',
      unit: 'oui = 1',
      value: ast ? 1 : null,
      status: ast ? 'dossier' : 'absent',
      source: ast?.statement ?? null,
      findingId: ast?.id ?? null,
      note: null,
    },
    {
      key: 'forfait',
      label: 'Service au forfait',
      unit: 'unité',
      value: 1,
      status: 'dossier',
      source: null,
      findingId: null,
      note: 'Service demandé, sans unité de volume',
    },
    {
      key: 'presence_site',
      label: 'Présence sur site du responsable',
      unit: 'jours par mois',
      value: stayDays,
      status: stayDays === null ? 'absent' : 'dossier',
      source: site?.statement ?? null,
      findingId: site?.id ?? null,
      note:
        stay && stay[2] === 'semaine'
          ? `« ${stay[0]} » dans le dossier, soit ${num(stayDays)} jours par mois`
          : site && stayDays === null
            ? 'Présence demandée, fréquence non précisée par le client'
            : null,
    },
    {
      key: 'duree_contrat',
      label: 'Durée du contrat',
      unit: 'mois',
      value: contract?.months ?? null,
      status: contract ? 'dossier' : 'absent',
      source: contract?.finding.statement ?? null,
      findingId: contract?.finding.id ?? null,
      note: contract
        ? contract.renewal
          ? `Durée ferme. Reconduction possible de ${num(contract.renewal)} mois, non comprise dans le prix`
          : null
        : 'Durée non trouvée dans le dossier : le total est calculé sur 12 mois et ne peut pas être soumis en l’état',
    },
  ];
}
export const standardApps = (apps: number | null, critical: number | null): number | null =>
  apps === null ? null : Math.max(0, apps - (critical ?? 0));
/** Volumes relus dans le dossier, sans effacer ce qu'une personne a saisi. Un écart entre les deux est écrit dans la note. */
export function refreshParams(fresh: Param[], prior: Param[]): Param[] {
  const old = new Map(prior.map((p) => [p.key, p]));
  return fresh.map((p) => {
    const o = old.get(p.key);
    if (!o?.by) return p;
    const differs = p.status === 'dossier' && p.value !== null && p.value !== o.value,
      said = `Le dossier indique ${num(p.value)}.`;
    return differs && !o.note?.includes(said) ? { ...o, note: `${o.note ?? ''} ${said}`.trim() } : o;
  });
}
const NEEDED: Record<string, RegExp> = {
  bases_oracle: /oracle/,
  bases_sqlserver: /sql server/,
  astreinte: /astreinte|24 ?(h|heures)/,
  presence_site: /present sur le site/,
  environnements: /environnements?/,
};

export function buildManagedService(input: PricingInput, given?: Param[]): DraftEstimate {
  const { findings: all } = input,
    params = given ?? runParams(all),
    text = clientText(all),
    by = new Map(params.map((p) => [p.key, p])),
    lines: DraftLine[] = [];
  const phase: Record<LineNature, string> = { transition: 'Prise en charge', recurrent: 'Service récurrent', ponctuel: 'Interventions ponctuelles' };
  for (const s of input.services) {
    const p = by.get(s.driver);
    if (NEEDED[s.driver] && !NEEDED[s.driver]!.test(text) && (p?.value ?? null) === null) continue;
    if (s.category === 'Réversibilité' && !/reversibilite/.test(text)) continue;
    // Une plage standard ou non précisée n'ajoute pas de présence ; la question au client est posée par l'analyse.
    if ((s.driver === 'plage_service' || s.driver === 'astreinte') && !p?.value) continue;
    const q = p?.value ?? null,
      topics = normalize(`${s.name} ${s.description}`);
    const linked = all
      .filter(
        (f) =>
          isReq(f) &&
          f.topics.some(
            (t) =>
              (t === 'bdd' && /bases/.test(topics)) ||
              (t === 'support' && /incident|demande/.test(topics)) ||
              (t === 'supervision' && /supervis/.test(topics)) ||
              (t === 'continuite' && /sauvegarde/.test(topics)) ||
              (t === 'securite' && /correctif|vulnerab/.test(topics)) ||
              (t === 'gouvernance' && /pilotage|comite/.test(topics)) ||
              (t === 'transition' && s.nature === 'transition') ||
              (t === 'reversibilite' && /reversib/.test(topics)),
          ),
      )
      .map((f) => f.id);
    lines.push({
      phase: phase[s.nature],
      lot: s.category,
      family: s.nature === 'transition' ? 'transition' : 'service',
      title: s.name,
      description: s.description,
      nature: s.nature,
      profileKey: s.profileKey,
      seniority: s.seniority,
      headcount: 1,
      driver: p ? `${p.label.toLowerCase()} (${p.unit})` : s.driver,
      quantity: q,
      low: round(s.low * (q ?? 0), 2),
      likely: round(s.likely * (q ?? 0), 2),
      high: round(s.high * (q ?? 0), 2),
      assumptions: [
        `Service ${s.code} du catalogue : ${num(s.likely)} j par unité${s.nature === 'recurrent' ? ' et par mois' : ''} (${num(s.low)} à ${num(s.high)}).`,
        ...(p?.status === 'hypothese'
          ? [`Quantité retenue par hypothèse : ${p.note ?? num(q)}.`]
          : p?.source && q !== null
            ? [`Quantité tirée du dossier : ${truncate(p.source, 140)}`]
            : []),
      ],
      risks: s.nature === 'transition' ? ['Documentation existante incomplète'].filter(() => /incomplete|sortant/.test(text)) : [],
      deliverables: [],
      dependsOn: [],
      findingIds: linked,
      confidence: q === null ? 'basse' : p?.status === 'hypothese' ? 'basse' : 'moyenne',
      missing: q === null ? `${p?.label ?? s.driver} : quantité absente du dossier` : null,
      source: `svc:${s.code}`,
    });
  }
  const missing = params.filter(
    (p) =>
      p.value === null && (p.key === 'duree_contrat' || p.key === 'plage_service' || lines.some((l) => l.driver.startsWith(p.label.toLowerCase()))),
  );
  return {
    lines,
    factors: rateFactors(all, lines),
    params,
    assumptions: [
      ...assumptionsFrom(all, input.lessons),
      ...missing.map((p): Assumption => ({
        text: `${p.label} : donnée absente du dossier, à confirmer avant tout engagement.`,
        origin: 'regles',
        status: 'a_valider',
      })),
    ],
    horizonMonths: by.get('duree_contrat')?.value ?? 12,
    warnings: uncovered(all, lines),
  };
}

/** Position tenue par le chiffrage sur un point ouvert : ce que le prix retient vraiment. */
const position = (f: PlanFinding): string =>
  f.category !== 'contradiction'
    ? `${f.title} : point ouvert, sans effet sur le prix tant qu’il n’est pas précisé.`
    : f.value?.kind === 'volume'
      ? `${f.title} : le prix retient ${num(f.value.value)}, la valeur la plus élevée, tant que le client n’a pas tranché.`
      : f.value?.kind === 'sla'
        ? `${f.title} : l’engagement le plus strict est retenu tant que le client n’a pas tranché.`
        : `${f.title} : point à trancher avec le client, sans effet sur le prix à ce stade.`;
function assumptionsFrom(all: PlanFinding[], lessons: Lesson[] = []): Assumption[] {
  const of = (test: (f: PlanFinding) => boolean) => all.filter(test),
    cut = (list: PlanFinding[], max = 12) =>
      `${listFr(list.slice(0, max).map((f) => lcFirst(f.title.replace(/^Hors périmètre : /, ''))))}${list.length > max ? `, et ${plural(list.length - max, 'autre')}` : ''}`,
    note = (text: string, origin = 'regles', findingId?: string): Assumption => ({ text, origin, findingId, status: 'a_valider' });
  const wished = of((f) => isRequirement(f) && f.obligation === 'souhaite' && PRICEABLE.includes(f.category)),
    loose = of((f) => isRequirement(f) && f.obligation === 'information' && PRICEABLE.includes(f.category)),
    out = of((f) => f.category === 'exclusion'),
    guesses = of((f) => isGuess(f) && f.nature !== 'recommandation');
  return [
    ...(out.length ? [note(`Non compris dans le prix, à la demande du client : ${cut(out)}.`)] : []),
    ...(wished.length ? [note(`Demandes souhaitées, non comprises dans le prix et à proposer en option : ${cut(wished)}.`)] : []),
    ...(loose.length
      ? [
          note(
            `${plural(loose.length, 'phrase du dossier est relevée', 'phrases du dossier sont relevées')} pour information et ${loose.length > 1 ? 'ne sont pas chiffrées' : 'n’est pas chiffrée'} : ${listFr(loose.slice(0, 12).map((f) => f.code))}. À qualifier dans l’analyse si elles engagent le cabinet.`,
          ),
        ]
      : []),
    ...guesses
      .slice(0, 8)
      .map((f) =>
        note(
          /^Hypothèse/.test(f.title)
            ? `${f.title}. ${f.statement}`
            : `Hypothèse de l’analyse, à confirmer et sans ligne de prix : ${lcFirst(f.title)}.`,
          'regles',
          f.id,
        ),
      ),
    ...lessons.slice(0, 8).map((l) => note(`Enseignement d’une affaire passée, à vérifier dans les charges : ${truncate(l.title, 180)}.`, 'rex')),
    ...of((f) => ['contradiction', 'ambiguite', 'manquant'].includes(f.category) && f.priority !== 'P4')
      .slice(0, 14)
      .map((f) => note(position(f), 'regles', f.id)),
  ];
}

/** Cotation des facteurs de complexité. Sans élément du dossier, un facteur reste neutre et le dit. */
export function rateFactors(all: PlanFinding[], lines: DraftLine[]): FactorRating[] {
  const text = clientText(all),
    req = all.filter(isReq),
    of = (re: RegExp) =>
      saidByClient(all)
        .filter((f) => re.test(normalize(f.statement)))
        .slice(0, 6),
    ids = (f: PlanFinding[]) => f.map((x) => x.id);
  const functional = req.filter((f) => f.category === 'fonctionnel'),
    complex = functional.filter((f) => complexityOf(f) === 'complexe'),
    systems = systemsIn(text).filter((s) => !/Entra|Active/.test(s)),
    open = all.filter((f) => ['ambiguite', 'contradiction', 'manquant'].includes(f.category));
  const hard = [
    [/(sans|hors) connexion/, 'fonctionnement sans connexion'],
    [/temps reel/, 'alertes en temps réel'],
    [/predicti|machine learning/, 'modèle prédictif'],
    [/kubernetes|openshift/, 'plateforme de conteneurs'],
    [/nfc|qr code/, 'lecture NFC et QR code'],
  ]
    .filter(([re]) => (re as RegExp).test(text))
    .map(([, l]) => l as string);
  const certs = certificationsIn(text).filter((c) => /27001|HDS|Sec/.test(c)),
    secs = req.filter((f) => f.category === 'securite' || f.category === 'reglementaire');
  const avail = slaOf(all, 'disponibilite')?.value ?? 0,
    cont = /24 ?(h|heures)? ?(sur|\/) ?24|24\/7/.test(text),
    back = [slaOf(all, 'retablissement', 'bloquant') ?? slaOf(all, 'retablissement'), slaOf(all, 'rto')].filter((x) => x !== null),
    hoursOf = (v: { value: number; unit: string }) => v.value * ({ min: 1 / 60, h: 1, ho: 1, jo: 8, j: 24 }[v.unit] ?? 1),
    best = back.length ? back.reduce((a, b) => (hoursOf(b) < hoursOf(a) ? b : a)) : null,
    fast = !!best && best.unit !== 'jo' && hoursOf(best) <= 4;
  // Un service peu exigeant coûte moins : 95 % de disponibilité et un rétablissement en un jour ouvré ne se tiennent pas avec la même équipe que 99,9 % et 4 heures.
  const relaxed =
      !cont && !fast && (avail > 0 || !!best) && (!avail || avail < 99) && (!best || best.unit === 'jo' || best.unit === 'j' || hoursOf(best) >= 24),
    commitments = listFr(
      [
        avail ? `disponibilité ${String(avail).replace('.', ',')} %` : '',
        best ? `rétablissement en ${String(best.value).replace('.', ',')}${UNIT_LABEL[best.unit]}` : '',
        cont ? 'couverture 24 h sur 24' : '',
      ].filter(Boolean),
    );
  const cap = text.match(/penalites? sont plafonnees? a (\d+)/)?.[1],
    date = (role: string) => all.flatMap((f) => (f.value?.kind === 'date' && f.value.role === role ? [f.value.day] : []))[0],
    start = date('demarrage'),
    live = date('mise_en_service'),
    months = start && live ? Math.round(diffDays(start, live) / 30.4) : null,
    load = lines.reduce((n, l) => n + (l.nature === 'ponctuel' ? l.likely : 0), 0);
  const r = (key: FactorKey, level: number, justification: string, f: PlanFinding[] = []): FactorRating => ({
    key,
    level,
    justification,
    findingIds: ids(f),
    applied: level !== 2,
    origin: 'regles',
  });
  const neutral = (key: FactorKey) => r(key, 2, 'Aucun élément du dossier ne justifie un ajustement.');
  const out: FactorRating[] = [
    complex.length >= 3 || functional.length >= 12
      ? r(
          'fonctionnelle',
          functional.length >= 25 || complex.length >= 8 ? 4 : 3,
          `${functional.length} exigences fonctionnelles, dont ${complex.length} classées complexes.`,
          complex,
        )
      : neutral('fonctionnelle'),
    hard.length >= 2
      ? r('technique', hard.length >= 4 ? 4 : 3, `Contraintes cumulées : ${listFr(hard)}.`, of(/connexion|temps reel|predicti|kubernetes|nfc/))
      : neutral('technique'),
    systems.length
      ? r(
          'integration',
          systems.length >= 3 ? 4 : systems.length === 2 ? 3 : 2,
          `${plural(systems.length, 'système')} à interfacer : ${listFr(systems)}${/plateforme d'api/.test(text) ? ', avec passage imposé par la plateforme d’API du client' : ''}.`,
          of(/gmao|sap|arcgis|servicenow|salesforce|api/),
        )
      : neutral('integration'),
    /documentation[^.]*incomplete|obsolete|sur papier|non documente|de 20(0\d|1[0-5])\b/.test(text)
      ? r(
          'existant',
          /incomplete|obsolete/.test(text) ? 4 : 3,
          /incomplete/.test(text)
            ? 'La documentation d’exploitation est signalée comme incomplète par le client.'
            : 'L’existant repose sur des pratiques anciennes ou peu outillées.',
          of(/incomplete|obsolete|papier|de 20(0\d|1[0-5])\b/),
        )
      : neutral('existant'),
    secs.length >= 3 || certs.length
      ? r(
          'securite',
          /secnumcloud|hds/.test(text) || secs.length >= 6 ? 4 : 3,
          `${plural(secs.length, 'exigence')} de sécurité ou de conformité${certs.length ? `, avec ${listFr(certs)}` : ''}.`,
          secs.slice(0, 6),
        )
      : neutral('securite'),
    /prestataire (sortant|en place|dont le contrat)|plateforme d'api|environnement de test/.test(text)
      ? r(
          'dependances',
          3,
          /sortant|en place|dont le contrat/.test(text)
            ? 'La prise en charge dépend du prestataire en place.'
            : 'Les échanges dépendent d’une plateforme et d’équipes du client.',
          of(/sortant|en place|dont le contrat|plateforme d'api/),
        )
      : neutral('dependances'),
    open.length >= 4
      ? r(
          'incertitude',
          open.length >= 9 ? 4 : 3,
          `${open.length} points restent ouverts : contradictions, ambiguïtés ou informations manquantes.`,
          open.slice(0, 6),
        )
      : neutral('incertitude'),
    /predicti|machine learning/.test(text)
      ? r('realisation', 3, 'Un modèle prédictif dépend de la qualité de l’historique, non vérifiée à ce stade.', of(/predicti|machine learning/))
      : neutral('realisation'),
    months && load / (months * 18) > 5
      ? r(
          'planning',
          load / (months * 18) > 9 ? 4 : 3,
          `${num(load)} jours à réaliser en ${months} mois supposent en moyenne ${num(load / (months * 18))} personnes à temps plein, avec des lots en parallèle.`,
          of(/mise en service|demarre/),
        )
      : neutral('planning'),
    cont || fast || avail >= 99.7
      ? r(
          'criticite',
          avail >= 99.9 || cont || (!!best && hoursOf(best) <= 2) ? 4 : 3,
          `Service sensible : ${commitments}.`,
          req.filter((f) => f.category === 'sla').slice(0, 5),
        )
      : relaxed
        ? r('criticite', 1, `Engagements modérés : ${commitments}.`, req.filter((f) => f.category === 'sla').slice(0, 5))
        : neutral('criticite'),
    /penalit/.test(text)
      ? r('contrat', cap && +cap >= 10 ? 4 : 3, `Engagements assortis de pénalités${cap ? `, plafonnées à ${cap} %` : ''}.`, of(/penalit/))
      : neutral('contrat'),
    {
      key: 'competences',
      level: 2,
      justification: 'À évaluer par les responsables d’activité selon le plan de charge du cabinet.',
      findingIds: [],
      applied: false,
      origin: 'regles',
    },
  ];
  return out;
}
/** Effet cumulé des facteurs retenus sur une famille de travaux, plafonné. */
/** Une charge certaine (basse, probable et haute égales) n'est pas majorée : c'est un volume fixé, pas une estimation. */
export const isFixed = (l: { lowDays: number; baseDays: number; highDays: number }): boolean => l.lowDays === l.baseDays && l.baseDays === l.highDays;
export function factorEffect(
  family: string,
  factors: FactorRating[],
  scale: Record<number, number> = FACTOR_SCALE,
  cap = FACTOR_CAP,
): { pct: number; detail: { key: FactorKey; pct: number }[]; capped: boolean } {
  const detail = factors
    .filter((f) => f.applied && f.justification.trim().length > 9 && FACTORS[f.key].families.includes(family))
    .map((f) => ({ key: f.key, pct: scale[f.level] ?? 0 }))
    .filter((d) => d.pct !== 0);
  const raw = detail.reduce((n, d) => n + d.pct, 0);
  return { pct: Math.min(cap, raw), detail, capped: raw > cap };
}

export interface PricedLine {
  nature: LineNature;
  days: number;
  lowDays: number;
  baseDays: number;
  highDays: number;
  dailyRate: number | null;
  dailyCost: number | null;
  missing: string | null;
  lot: string;
  phase: string;
  profileName?: string | null;
  factorPct: number;
}
export interface Totals {
  days: number;
  oneOff: number;
  transition: number;
  monthly: number;
  recurring: number;
  sell: number;
  cost: number | null;
  margin: number | null;
  marginRate: number | null;
  adjustment: number;
  adjustmentDays: number;
  lines: number;
  incomplete: number;
  byLot: { label: string; days: number; sell: number }[];
  byProfile: { label: string; days: number; sell: number }[];
  averageRate: number | null;
}
/** Récapitulatif. Une ligne récurrente porte une charge mensuelle, multipliée par la durée. Le coût n'est donné que s'il est connu pour toutes les lignes. */
export function totalize(lines: PricedLine[], months: number, adjustment?: { days: number; amount: number } | null): Totals {
  const mult = (l: PricedLine) => (l.nature === 'recurrent' ? months : 1),
    sell = (l: PricedLine) => lineAmount(l, months),
    sum = (f: (l: PricedLine) => number, ls = lines) => ls.reduce((n, l) => n + f(l), 0);
  const incomplete = lines.filter((l) => l.missing || (l.days > 0 && l.dailyRate === null)).length,
    costed = lines.every((l) => l.days === 0 || l.dailyCost !== null),
    adj = Math.round(adjustment?.amount ?? 0),
    total = sum(sell) + adj,
    base = costed ? sum((l) => l.days * (l.dailyCost ?? 0) * mult(l)) : null,
    worked = sum((l) => l.days * mult(l));
  // Une provision pour aléas correspond à des jours qui seront probablement travaillés : elle porte un coût, sans quoi la marge serait surestimée.
  // Arrondi comme dans le classeur exporté : la marge et son taux découlent des montants affichés.
  const cost = base === null ? null : Math.round(base + (worked ? Math.round(((adjustment?.days ?? 0) * base) / worked) : 0));
  const group = (key: (l: PricedLine) => string) =>
    [...Map.groupBy(lines, key)]
      .map(([label, ls]) => ({
        label,
        days: round(
          sum((l) => l.days * mult(l), ls),
          1,
        ),
        sell: sum(sell, ls),
      }))
      .filter((g) => g.days > 0);
  const days = sum((l) => l.days * mult(l));
  return {
    days: round(days, 1),
    oneOff: sum(
      sell,
      lines.filter((l) => l.nature === 'ponctuel'),
    ),
    transition: sum(
      sell,
      lines.filter((l) => l.nature === 'transition'),
    ),
    monthly: sum(
      (l) => lineAmount(l, 1),
      lines.filter((l) => l.nature === 'recurrent'),
    ),
    recurring: sum(
      sell,
      lines.filter((l) => l.nature === 'recurrent'),
    ),
    sell: total,
    cost,
    margin: cost === null ? null : Math.round(total - cost),
    marginRate: cost === null || !total ? null : (total - cost) / total,
    adjustment: adj,
    adjustmentDays: round(adjustment?.days ?? 0, 1),
    lines: lines.length,
    incomplete,
    byLot: group((l) => l.lot || l.phase),
    byProfile: group((l) => l.profileName ?? 'Profil à définir').sort((a, b) => b.sell - a.sell),
    averageRate: days ? (total - adj) / days : null,
  };
}
