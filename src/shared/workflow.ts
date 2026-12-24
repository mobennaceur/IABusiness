/**
 * Workflows : un graphe d'étapes, de passages conditionnels, de validations et d'actions automatiques, décrit en données.
 * Le même code contrôle le graphe dans l'éditeur, le simule et le fait avancer sur le serveur.
 */
import {
  CONFIDENTIALITIES,
  CONSULTATION_TYPES,
  OUTCOMES,
  PRIORITIES,
  RESOLVERS,
  SERVICE_TYPES,
  STAGES,
  type Priority,
  type Stage,
} from './domain.ts';
import { listFr, num } from './format.ts';

/** Responsable d'une étape, valideur ou destinataire : une fonction, un rôle de l'entreprise ou une personne. */
export type Assignee = keyof typeof RESOLVERS | `role:${string}` | `user:${string}`;

/* ---------- Conditions de sortie d'une étape ---------- */
export interface GateSpec {
  label: string;
  help: string;
  tab: string;
  /** Une dérogation ne la lève jamais. */ hard?: boolean;
  param?: { label: string; unit: string; default: number; min: number; max: number };
  /** Libellé écrit par l'entreprise, coché par une personne. */ manual?: boolean;
}
export const GATES = {
  go: { label: 'Décision de répondre', help: 'La décision favorable est enregistrée et motivée.', tab: 'synthese', hard: true },
  echeance: { label: 'Date limite de remise', help: 'La date limite est renseignée dans le dossier.', tab: 'synthese' },
  documents: { label: 'Dossier de consultation', help: 'Au moins un document du client est importé.', tab: 'documents' },
  analyse: { label: 'Analyse du dossier', help: 'L’analyse est terminée, ou des exigences sont saisies.', tab: 'analyse', hard: true },
  eliminatoires: { label: 'Conditions éliminatoires revues', help: 'Une personne a relu chaque condition éliminatoire.', tab: 'analyse', hard: true },
  obligatoires: { label: 'Exigences obligatoires revues', help: 'Une personne a relu chaque exigence obligatoire.', tab: 'analyse' },
  score_couverture: {
    label: 'Couverture des exigences',
    help: 'La part des exigences couvertes atteint le seuil choisi.',
    tab: 'analyse',
    param: { label: 'Couverture minimale', unit: '%', default: 80, min: 10, max: 100 },
  },
  offres: { label: 'Offres à mobiliser décidées', help: 'Chaque offre recommandée est retenue ou écartée.', tab: 'offres' },
  plan: { label: 'Plan de travail', help: 'Le plan contient au moins une tâche.', tab: 'taches', hard: true },
  contributions: { label: 'Contributions validées', help: 'Toutes les contributions attendues sont validées.', tab: 'taches' },
  couverture: { label: 'Exigences obligatoires couvertes', help: 'Chaque exigence obligatoire est rattachée à une contribution.', tab: 'analyse' },
  taches_etape: { label: 'Tâches de l’étape terminées', help: 'Les tâches créées par le workflow à cette étape sont validées.', tab: 'taches' },
  equipe: {
    label: 'Équipe de réponse constituée',
    help: 'L’affaire compte assez de membres.',
    tab: 'synthese',
    param: { label: 'Membres attendus', unit: 'personnes', default: 2, min: 1, max: 30 },
  },
  missions: { label: 'Missions décrites', help: 'Au moins une mission est décrite.', tab: 'staffing', hard: true },
  shortlist: { label: 'Shortlist constituée', help: 'Chaque poste a un profil retenu.', tab: 'staffing' },
  disponibilites: { label: 'Disponibilités confirmées', help: 'Aucun profil retenu n’a une disponibilité supposée.', tab: 'staffing', hard: true },
  accord_profils: { label: 'Profils validés en interne', help: 'Le circuit de validation des profils a abouti.', tab: 'validation' },
  audit: { label: 'Audit qualité clos', help: 'Le dernier audit est clos et porte sur le dossier actuel.', tab: 'audit', hard: true },
  bloquantes: { label: 'Anomalies bloquantes levées', help: 'Aucune anomalie bloquante ne reste ouverte.', tab: 'audit' },
  score_audit: {
    label: 'Score d’audit atteint',
    help: 'Le score du dernier audit atteint le seuil choisi.',
    tab: 'audit',
    param: { label: 'Score minimal', unit: 'sur 100', default: 70, min: 10, max: 100 },
  },
  soumis: { label: 'Chiffrage soumis à validation', help: 'Une version du chiffrage est soumise.', tab: 'chiffrage', hard: true },
  approuve: { label: 'Chiffrage approuvé', help: 'Le circuit de validation du prix a abouti.', tab: 'validation', hard: true },
  deck: { label: 'Proposition validée', help: 'La proposition est validée.', tab: 'proposition', hard: true },
  prix: {
    label: 'Prix identique au chiffrage approuvé',
    help: 'La proposition reprend la dernière version approuvée.',
    tab: 'proposition',
    hard: true,
  },
  audit_a_jour: { label: 'Contributions auditées', help: 'Aucune contribution n’a été validée depuis l’audit.', tab: 'audit' },
  propositions_ia: { label: 'Propositions des agents décidées', help: 'Aucune proposition d’agent n’attend de décision.', tab: 'agents' },
  delai: {
    label: 'Délai restant suffisant',
    help: 'Il reste assez de jours ouvrés avant la remise.',
    tab: 'synthese',
    param: { label: 'Délai minimal', unit: 'jours ouvrés', default: 3, min: 1, max: 60 },
  },
  remise: { label: 'Remise enregistrée', help: 'La date et le canal de dépôt sont enregistrés.', tab: 'synthese', hard: true },
  resultat: { label: 'Résultat de la consultation', help: 'Le résultat est renseigné.', tab: 'synthese', hard: true },
  rex: { label: 'Retour d’expérience complet', help: 'Toutes les réponses sont données et validées.', tab: 'rex', hard: true },
  manuel: { label: 'Point de contrôle', help: 'Une personne coche ce point quand il est fait.', tab: 'synthese', manual: true },
} satisfies Record<string, GateSpec>;
export type GateKey = keyof typeof GATES;
export const gateSpec = (k: GateKey): GateSpec => GATES[k];
export interface GateRule {
  key: GateKey;
  /** Une dérogation ne la lève pas. */ required: boolean;
  param?: number;
  /** Point de contrôle : son texte, et ce qui l'identifie. */ id?: string;
  label?: string;
}
export const gateId = (g: GateRule): string => (g.key === 'manuel' ? `manuel:${g.id}` : g.key);

/* ---------- Passages conditionnels ---------- */
export interface FactSpec {
  label: string;
  kind: 'choix' | 'liste' | 'nombre' | 'oui_non';
  options?: Record<string, string>;
  /** Liste tenue par l'entreprise. */ source?: 'divisions' | 'activites';
  unit?: string;
}
export const FACTS = {
  type_offre: { label: 'Type d’offre', kind: 'choix', options: SERVICE_TYPES },
  type_consultation: { label: 'Type de consultation', kind: 'choix', options: { RFI: 'RFI', RFP: 'RFP', RFQ: 'RFQ' } },
  priorite: { label: 'Priorité', kind: 'choix', options: PRIORITIES },
  confidentialite: { label: 'Diffusion', kind: 'choix', options: CONFIDENTIALITIES },
  division: { label: 'Division', kind: 'choix', source: 'divisions' },
  activites: { label: 'Activités mobilisées', kind: 'liste', source: 'activites' },
  montant: { label: 'Montant chiffré, ou budget estimé', kind: 'nombre', unit: '€' },
  jours_restants: { label: 'Jours ouvrés avant la remise', kind: 'nombre', unit: 'jours' },
  eliminatoires: { label: 'Conditions éliminatoires', kind: 'nombre', unit: '' },
  risque: { label: 'Niveau de risque du chiffrage', kind: 'choix', options: { faible: 'Faible', moyen: 'Moyen', eleve: 'Élevé' } },
  couverture: { label: 'Couverture des exigences', kind: 'nombre', unit: '%' },
  chances: { label: 'Chances de succès estimées', kind: 'nombre', unit: '%' },
  score_audit: { label: 'Score du dernier audit', kind: 'nombre', unit: 'sur 100' },
  nouveau_client: { label: 'Première affaire avec ce client', kind: 'oui_non' },
  resultat: { label: 'Résultat', kind: 'choix', options: OUTCOMES },
} satisfies Record<string, FactSpec>;
export type FactKey = keyof typeof FACTS;
export const factSpec = (k: FactKey): FactSpec => FACTS[k];
export type Facts = Partial<Record<FactKey, string | number | boolean | string[] | null>>;
export type Op = 'parmi' | 'hors' | 'min' | 'max' | 'vrai' | 'faux';
export interface Test {
  fact: FactKey;
  op: Op;
  value?: string[] | number;
}
export interface Condition {
  mode: 'toutes' | 'une';
  tests: Test[];
}
/** Un fait inconnu ne vérifie jamais une condition : le passage par défaut s'applique alors. */
export function holds(t: Test, f: Facts): boolean {
  const v = f[t.fact];
  if (t.op === 'vrai') return v === true;
  if (t.op === 'faux') return v === false;
  if (v === null || v === undefined || (Array.isArray(v) && !v.length)) return false;
  if (t.op === 'min') return Number(v) >= Number(t.value);
  if (t.op === 'max') return Number(v) <= Number(t.value);
  const wanted = (t.value ?? []) as string[],
    hit = Array.isArray(v) ? v.some((x) => wanted.includes(x)) : wanted.includes(String(v));
  return t.op === 'parmi' ? hit : !hit;
}
export const satisfied = (c: Condition | null | undefined, f: Facts): boolean =>
  !c?.tests.length || (c.mode === 'une' ? c.tests.some((t) => holds(t, f)) : c.tests.every((t) => holds(t, f)));
export function readTest(t: Test, names: Record<string, string> = {}): string {
  const s = factSpec(t.fact),
    label = s.label.toLowerCase(),
    values = Array.isArray(t.value)
      ? listFr(t.value.map((v) => (s.options?.[v] ?? names[v] ?? v).toLowerCase())).replace(/ et (?=[^ ]*$)/, ' ou ')
      : `${num(Number(t.value))}${s.unit ? ` ${s.unit}` : ''}`;
  return t.op === 'vrai'
    ? label
    : t.op === 'faux'
      ? `${label} : non`
      : `${label} ${{ parmi: ':', hors: 'autre que', min: 'à partir de', max: 'jusqu’à' }[t.op]} ${values}`;
}
export const readCondition = (c: Condition | null | undefined, names?: Record<string, string>): string =>
  c?.tests.length ? c.tests.map((t) => readTest(t, names)).join(c.mode === 'une' ? ' ou ' : ' et ') : 'par défaut';

/* ---------- Actions automatiques ---------- */
export type StepAction =
  | {
      kind: 'tache';
      title: string;
      description?: string;
      assignee: Assignee | null;
      activityId?: string | null;
      priority: Priority;
      dueDays: number;
      deliverable?: string;
    }
  | { kind: 'agent'; agent: string; instruction?: string }
  | { kind: 'notification'; to: Assignee[]; title: string; body?: string; email?: boolean }
  | { kind: 'webhook'; event: string; /** Connexion visée ; absente : tous les webhooks sortants. */ connectionId?: string | null };
export const ACTION_KINDS: Record<StepAction['kind'], { label: string; help: string }> = {
  tache: { label: 'Créer une tâche', help: 'Une tâche s’ajoute au plan de l’affaire, affectée et datée.' },
  agent: { label: 'Faire intervenir un agent', help: 'L’agent travaille sur le dossier. Ses propositions attendent une décision humaine.' },
  notification: { label: 'Prévenir', help: 'Une notification part dans l’application, et par courriel si vous le demandez.' },
  webhook: { label: 'Appeler un système externe', help: 'Un message part vers un webhook, un canal Teams ou Slack déclaré dans les connecteurs.' },
};
export interface ApprovalRule {
  label: string;
  by: Assignee;
}

/* ---------- Graphe ---------- */
export interface WorkflowStep {
  key: string;
  /** Phase métier : elle rattache l'étape aux indicateurs et aux écrans de l'application. */
  phase: Stage;
  label: string;
  description?: string;
  owner: Assignee;
  /** Jours ouvrés accordés, comptés depuis l'entrée dans l'étape, ou à rebours de la date de remise. */
  delay: { days: number; from: 'entree' | 'remise' } | null;
  gates: GateRule[];
  approvals: ApprovalRule[];
  /** Le passage se fait de lui-même quand tout est rempli. */
  auto: boolean;
  onEnter: StepAction[];
  onLeave: StepAction[];
  onLate: StepAction[];
  x: number;
  y: number;
}
export interface WorkflowLink {
  id: string;
  from: string;
  to: string;
  when: Condition | null;
  label?: string;
}
export interface WorkflowGraph {
  start: string;
  steps: WorkflowStep[];
  links: WorkflowLink[];
}
export interface Applies {
  serviceTypes?: string[];
  consultationTypes?: string[];
  divisionIds?: string[];
  minAmount?: number | null;
}

/** Le workflow vise-t-il cette affaire ? Tous ses critères doivent être réunis ; sans critère, il se choisit à la main. */
export function targets(
  x: Applies,
  a: { serviceType: string; consultationType: string; divisionId?: string | null; estimatedBudget?: number | null },
): boolean {
  const checks = [
    x.serviceTypes?.length ? x.serviceTypes.includes(a.serviceType) : null,
    x.consultationTypes?.length ? x.consultationTypes.includes(a.consultationType) : null,
    x.divisionIds?.length ? !!a.divisionId && x.divisionIds.includes(a.divisionId) : null,
    x.minAmount ? (a.estimatedBudget ?? 0) >= x.minAmount : null,
  ].filter((c) => c !== null);
  return checks.length > 0 && checks.every(Boolean);
}

export const stepOf = (g: WorkflowGraph, key: string | null | undefined): WorkflowStep | undefined => g.steps.find((s) => s.key === key);
/** Passages qui partent d'une étape : les conditionnels d'abord, dans leur ordre, puis celui qui s'applique par défaut. */
export const linksFrom = (g: WorkflowGraph, key: string): WorkflowLink[] => {
  const l = g.links.filter((x) => x.from === key);
  return [...l.filter((x) => x.when?.tests.length), ...l.filter((x) => !x.when?.tests.length)];
};
export const nextLink = (g: WorkflowGraph, key: string, f: Facts): WorkflowLink | undefined => linksFrom(g, key).find((l) => satisfied(l.when, f));
/** Parcours prévu à partir d'une étape, avec ce que l'on sait aujourd'hui. */
export function pathFrom(g: WorkflowGraph, from: string, f: Facts): string[] {
  const out: string[] = [];
  for (let key: string | undefined = from; key && !out.includes(key); key = nextLink(g, key, f)?.to)
    if (stepOf(g, key)) out.push(key);
    else break;
  return out;
}
/** Parcours complet d'une affaire : le chemin attendu, ou les étapes réellement franchies quand elle s'en est écartée. */
export function flowOf(g: WorkflowGraph, current: string, visited: string[], f: Facts): string[] {
  const plan = pathFrom(g, g.start, f);
  if (plan.includes(current)) return plan;
  const past = [...new Set(visited)].filter((k) => k !== current && stepOf(g, k)),
    cut = visited.lastIndexOf(current),
    before = cut < 0 ? past : [...new Set(visited.slice(0, cut))].filter((k) => k !== current && stepOf(g, k));
  return [...before, ...pathFrom(g, current, f).filter((k) => !before.includes(k))];
}

/* ---------- Contrôles perdus d'un workflow à l'autre ---------- */
/** Faits arrêtés à l'ouverture de l'affaire. Les autres bougent : un passage qui en dépend peut toujours être pris. */
const SETTLED = new Set<FactKey>(['type_offre', 'type_consultation', 'division', 'nouveau_client']);
const verdict = (c: Condition, f: Facts, known: (k: FactKey) => boolean): boolean | null => {
  const r = c.tests.map((t) => (known(t.fact) ? holds(t, f) : null));
  return c.mode === 'une' ? (r.includes(true) ? true : r.includes(null) ? null : false) : r.includes(false) ? false : r.includes(null) ? null : true;
};
interface Control {
  id: string;
  label: string;
  param?: number;
}
/** Condition obligatoire, ou accord demandé à quelqu'un : ce qui arrête une affaire à cette étape. */
const controlsOf = (s: WorkflowStep): Control[] => [
  ...s.gates.filter((g) => g.required).map((g) => ({ id: gateId(g), label: g.label || gateSpec(g.key).label, param: g.param })),
  ...s.approvals.map((a) => ({ id: `accord:${a.by}`, label: a.label })),
];
/** Phases que l'affaire peut atteindre depuis une étape sans avoir passé ce contrôle. */
function exposed(g: WorkflowGraph, from: string, c: Control, f: Facts, known: (k: FactKey) => boolean): Set<Stage> {
  const seen = new Set<string>(),
    out = new Set<Stage>(),
    todo = [from];
  while (todo.length) {
    const k = todo.pop()!,
      s = stepOf(g, k);
    if (!s || seen.has(k)) continue;
    seen.add(k);
    out.add(s.phase);
    // Le seuil d'une condition est un minimum : plus bas, ce n'est plus le même contrôle.
    if (controlsOf(s).some((x) => x.id === c.id && (c.param === undefined || (x.param ?? 0) >= c.param))) continue;
    for (const l of linksFrom(g, k)) {
      const v = l.when?.tests.length ? verdict(l.when, f, known) : true;
      if (v !== false) todo.push(l.to);
      if (v === true) break;
    }
  }
  return out;
}
/**
 * Contrôles que l'affaire perdrait en passant d'un graphe à l'autre : retirés, rendus facultatifs, abaissés, reculés, ou placés là où elle ne passera pas.
 * On compare ce que chaque graphe garantit avant chaque phase, avec les faits d'aujourd'hui puis avec les seuls faits qui ne changeront plus.
 * `later` : les faits d'après, quand c'est l'affaire qui change et non son workflow.
 */
export function weakened(before: WorkflowGraph, from: string, after: WorkflowGraph, to: string, f: Facts, later: Facts = f): string[] {
  const out = new Map<string, string>(),
    reach = (g: WorkflowGraph, k: string, seen = new Set<string>()): Set<string> => {
      if (stepOf(g, k) && !seen.has(k)) {
        seen.add(k);
        for (const l of linksFrom(g, k)) reach(g, l.to, seen);
      }
      return seen;
    };
  const phases = Object.keys(STAGES) as Stage[];
  for (const k of reach(before, from))
    for (const c of controlsOf(stepOf(before, k)!))
      for (const known of [() => true, (x: FactKey) => SETTLED.has(x)]) {
        const old = exposed(before, from, c, f, known),
          now = exposed(after, to, c, later, known);
        if (phases.some((p) => !old.has(p) && now.has(p))) out.set(c.id, c.label);
      }
  return [...out.values()];
}

/* ---------- Contrôle ---------- */
export interface Issue {
  level: 'bloquant' | 'avertissement';
  message: string;
  step?: string;
  link?: string;
}
export function checkGraph(g: WorkflowGraph): Issue[] {
  const out: Issue[] = [],
    bad = (message: string, at: Partial<Issue> = {}) => out.push({ level: 'bloquant', message, ...at }),
    warn = (message: string, at: Partial<Issue> = {}) => out.push({ level: 'avertissement', message, ...at });
  const keys = new Set<string>(),
    name = (k: string) => stepOf(g, k)?.label ?? k;
  if (!g.steps.length) return [{ level: 'bloquant', message: 'Le workflow est vide.' }];
  for (const s of g.steps) {
    if (keys.has(s.key)) bad(`Deux étapes portent l’identifiant « ${s.key} ».`, { step: s.key });
    keys.add(s.key);
    if (!/^[a-z0-9_]{2,40}$/.test(s.key)) bad(`Identifiant d’étape incorrect : « ${s.key} ».`, { step: s.key });
    if (s.label.trim().length < 2) bad('Une étape n’a pas de nom.', { step: s.key });
    for (const r of s.gates) {
      const spec = GATES[r.key] as GateSpec | undefined;
      if (!spec) {
        bad(`« ${s.label} » utilise une condition inconnue.`, { step: s.key });
        continue;
      }
      if (spec.param && (r.param === undefined || r.param < spec.param.min || r.param > spec.param.max))
        bad(`« ${s.label} » : le seuil de « ${spec.label.toLowerCase()} » doit être compris entre ${spec.param.min} et ${spec.param.max}.`, {
          step: s.key,
        });
      if (r.key === 'manuel' && (!r.id || !r.label || r.label.trim().length < 3))
        bad(`« ${s.label} » : un point de contrôle n’a pas de texte.`, { step: s.key });
    }
    if (new Set(s.gates.map(gateId)).size !== s.gates.length) bad(`« ${s.label} » demande deux fois la même condition.`, { step: s.key });
    for (const a of [...s.onEnter, ...s.onLeave, ...s.onLate]) {
      if (a.kind === 'tache' && a.title.trim().length < 3) bad(`« ${s.label} » : une tâche automatique n’a pas de titre.`, { step: s.key });
      if (a.kind === 'notification' && (!a.to.length || a.title.trim().length < 3))
        bad(`« ${s.label} » : une notification n’a pas de destinataire ou pas de titre.`, { step: s.key });
      if (a.kind === 'agent' && !a.agent) bad(`« ${s.label} » : choisissez l’agent à faire intervenir.`, { step: s.key });
    }
    if (s.onLate.length && !s.delay) warn(`« ${s.label} » prévoit des actions en cas de retard, sans délai fixé.`, { step: s.key });
    if (s.auto && !s.gates.length && !s.approvals.length && s.phase !== 'cloture')
      warn(`« ${s.label} » se franchit dès l’entrée : elle est automatique et n’a aucune condition.`, { step: s.key });
  }
  if (!stepOf(g, g.start)) bad('Désignez l’étape de départ.');
  for (const l of g.links) {
    if (!stepOf(g, l.from) || !stepOf(g, l.to)) bad('Un passage relie une étape supprimée.', { link: l.id });
    if (l.from === l.to) bad(`« ${name(l.from)} » boucle sur elle-même.`, { link: l.id });
    for (const t of l.when?.tests ?? [])
      if (
        !FACTS[t.fact] ||
        (['parmi', 'hors'].includes(t.op) && !(t.value as string[])?.length) ||
        (['min', 'max'].includes(t.op) && !Number.isFinite(t.value as number))
      )
        bad(`Le passage de « ${name(l.from)} » à « ${name(l.to)} » a une condition incomplète.`, { link: l.id });
  }
  if (out.some((i) => i.level === 'bloquant')) return out;

  const reach = (from: string, skip?: (s: WorkflowStep) => boolean): Set<string> => {
    const seen = new Set<string>(),
      todo = [from];
    while (todo.length) {
      const k = todo.pop()!;
      if (seen.has(k) || skip?.(stepOf(g, k)!)) continue;
      seen.add(k);
      todo.push(...linksFrom(g, k).map((l) => l.to));
    }
    return seen;
  };
  const all = reach(g.start),
    ends = g.steps.filter((s) => s.phase === 'cloture');
  if (ends.length !== 1) bad('Le workflow se termine par une seule étape de clôture.');
  for (const s of g.steps) {
    const links = linksFrom(g, s.key);
    if (!all.has(s.key)) bad(`« ${s.label} » n’est jamais atteinte.`, { step: s.key });
    if (s.phase === 'cloture') {
      if (links.length) bad('Rien ne suit la clôture.', { step: s.key });
      continue;
    }
    if (!links.length) bad(`« ${s.label} » n’a pas de suite.`, { step: s.key });
    else if (links.filter((l) => !l.when?.tests.length).length !== 1)
      bad(`« ${s.label} » doit avoir un seul passage par défaut, suivi quand aucune condition n’est remplie.`, { step: s.key });
    else if (ends[0] && !reach(s.key).has(ends[0].key)) bad(`Depuis « ${s.label} », la clôture n’est jamais atteinte.`, { step: s.key });
  }
  // Un passage en avant qui revient sur ses pas ferait tourner l'affaire sans fin. Le retour en arrière existe, motivé, hors du graphe.
  const loop = (() => {
    const state = new Map<string, 1 | 2>(),
      visit = (k: string): string | null => {
        if (state.get(k) === 1) return k;
        if (state.get(k) === 2) return null;
        state.set(k, 1);
        for (const l of linksFrom(g, k)) {
          const r = visit(l.to);
          if (r) return r;
        }
        state.set(k, 2);
        return null;
      };
    return visit(g.start);
  })();
  if (loop)
    bad(`Les passages tournent en rond autour de « ${name(loop)} ». Un retour en arrière se fait à la main, avec un motif : ne le dessinez pas.`, {
      step: loop,
    });
  // Trois règles ne se négocient pas : une offre se dépose, un résultat se note, et aucune affaire ne se ferme sans retour d'expérience.
  for (const [phase, key, why] of [
    ['remise', 'remise', 'la date et le canal de dépôt'],
    ['resultat', 'resultat', 'le résultat de la consultation'],
    ['rex', 'rex', 'le retour d’expérience'],
  ] as const) {
    const holder = g.steps.filter((s) => s.phase === phase && s.gates.some((x) => x.key === key && x.required));
    if (!holder.length) bad(`Il manque une étape « ${STAGES[phase].label} » qui exige ${why}.`);
    else if (ends[0] && reach(g.start, (s) => holder.includes(s)).has(ends[0].key))
      bad(`Un parcours atteint la clôture sans passer par « ${holder[0]!.label} ».`);
  }
  const drop = g.steps.find((s) => s.phase === 'remise');
  if (drop) {
    if (reach(g.start, (s) => s.gates.some((x) => x.key === 'go' && x.required)).has(drop.key))
      warn('Une offre peut partir sans décision de répondre enregistrée.');
    if (
      reach(g.start, (s) => s.gates.some((x) => x.key === 'approuve' && x.required)).has(drop.key) &&
      !g.links.some((l) => l.when?.tests.some((t) => t.fact === 'type_consultation'))
    )
      warn('Une offre peut partir sans prix approuvé.');
    if (reach(g.start, (s) => s.gates.some((x) => x.key === 'audit' && x.required)).has(drop.key))
      warn('Une offre peut partir sans audit qualité clos.');
  }
  return out;
}

/* ---------- Workflow livré ---------- */
const G = (key: GateKey, param?: number): GateRule => ({ key, required: !!gateSpec(key).hard, ...(param === undefined ? {} : { param }) });
/** Reprend le parcours de réponse décrit au cahier des charges : une régie passe par le staffing, une RFI n'est pas chiffrée. */
export function standardGraph(): WorkflowGraph {
  /** Ligne, puis colonne : le parcours se lit de haut en bas. */
  const place: Partial<Record<Stage, [number, number]>> = {
    qualification: [0, 1],
    analyse: [1, 1],
    contribution: [2, 0],
    staffing: [2, 2],
    audit: [3, 1],
    chiffrage: [4, 0],
    validation: [5, 0],
    proposition: [6, 1],
    remise: [7, 1],
    resultat: [8, 1],
    rex: [9, 1],
    cloture: [10, 1],
  };
  const gates: Partial<Record<Stage, GateRule[]>> = {
    qualification: [G('go'), G('echeance'), G('documents')],
    analyse: [G('analyse'), G('eliminatoires'), G('obligatoires')],
    contribution: [G('plan'), G('contributions'), G('couverture')],
    staffing: [G('missions'), G('shortlist'), G('disponibilites'), G('accord_profils')],
    audit: [G('audit'), G('bloquantes')],
    chiffrage: [G('soumis')],
    validation: [G('approuve')],
    proposition: [G('deck'), G('prix'), G('audit_a_jour'), G('disponibilites')],
    remise: [G('remise')],
    resultat: [G('resultat')],
    rex: [G('rex')],
  };
  const steps = (Object.keys(STAGES) as Stage[]).map((phase): WorkflowStep => ({
    key: phase,
    phase,
    label: STAGES[phase].label,
    description: `${STAGES[phase].doing}.`,
    owner: phase === 'validation' ? 'direction_commerciale' : 'commercial',
    delay: null,
    gates: gates[phase] ?? [],
    approvals: [],
    auto: false,
    onEnter: [],
    onLeave: [],
    onLate: [],
    x: place[phase]![1] * 272,
    y: place[phase]![0] * 140,
  }));
  const link = (from: Stage, to: Stage, when: Condition | null = null, label?: string): WorkflowLink => ({
      id: `${from}_${to}`,
      from,
      to,
      when,
      ...(label ? { label } : {}),
    }),
    only = (fact: FactKey, value: string): Condition => ({ mode: 'toutes', tests: [{ fact, op: 'parmi', value: [value] }] });
  return {
    start: 'qualification',
    steps,
    links: [
      link('qualification', 'analyse'),
      link('analyse', 'staffing', only('type_offre', 'regie'), 'Régie'),
      link('analyse', 'contribution'),
      link('contribution', 'audit'),
      link('staffing', 'audit'),
      link('audit', 'proposition', only('type_consultation', 'RFI'), 'RFI, sans prix'),
      link('audit', 'chiffrage'),
      link('chiffrage', 'validation'),
      link('validation', 'proposition'),
      link('proposition', 'remise'),
      link('remise', 'resultat'),
      link('resultat', 'rex'),
      link('rex', 'cloture'),
    ],
  };
}
/** Ordre naturel des phases : il dit si un passage avance ou revient en arrière, quel que soit le graphe. */
export const PHASE_ORDER = Object.keys(STAGES) as Stage[];
export { CONSULTATION_TYPES };
