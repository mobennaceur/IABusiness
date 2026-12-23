/**
 * Plan d'activité chiffrable, tiré des exigences retenues et des référentiels du cabinet.
 * Aucune charge ne sort de nulle part : chaque ligne cite l'abaque ou le service du catalogue utilisé, sa quantité et la source de cette quantité.
 * Une quantité absente du dossier reste vide et bloque la ligne ; elle n'est jamais inventée.
 */
import { FACTORS, type Confidence, type FactorKey, type LineNature, type Seniority, type WorkFamily } from '@shared/domain.ts';
import { diffDays } from '@shared/dates.ts';
import { lcFirst, listFr, num, plural, round } from '@shared/format.ts';
import { certificationsIn, systemsIn, technologiesIn, traineesOf } from '../analysis/rules.ts';
import type { PlanFinding } from '../planning/packages.ts';
import { normalize, truncate } from '../text.ts';

export interface EffortRef { key: string; label: string; family: WorkFamily; unit: string; low: number; likely: number; high: number; profileKey: string; seniority: Seniority; source: string }
export interface ServiceItem { code: string; name: string; category: string; description: string; driver: string; nature: LineNature; low: number; likely: number; high: number; profileKey: string; seniority: Seniority; source: string }
export interface DraftLine {
  phase: string; lot: string; family: WorkFamily; title: string; description: string; nature: LineNature; profileKey: string; seniority: Seniority; headcount: number;
  driver: string; quantity: number | null; low: number; likely: number; high: number; assumptions: string[]; risks: string[]; deliverables: string[]; dependsOn: string[]; findingIds: string[]; confidence: Confidence; missing: string | null;
}
export interface FactorRating { key: FactorKey; level: number; justification: string; findingIds: string[]; applied: boolean; origin: 'regles' | 'claude' | 'humain' }
export interface Param { key: string; label: string; unit: string; value: number | null; status: 'dossier' | 'hypothese' | 'absent'; source: string | null; findingId: string | null; note: string | null }
export interface Assumption { text: string; origin: string; findingId?: string | null; status: 'a_valider' | 'validee' }
export interface PricingInput { findings: PlanFinding[]; refs: EffortRef[]; services: ServiceItem[]; clientName: string }
export interface DraftEstimate { lines: DraftLine[]; factors: FactorRating[]; params: Param[]; assumptions: Assumption[]; horizonMonths: number; warnings: string[] }

/** Effet en % d'un niveau de facteur. Réglable en administration. */
export const FACTOR_SCALE: Record<number, number> = { 1: -5, 2: 0, 3: 6, 4: 12, 5: 20 };
export const FACTOR_CAP = 40;

const vol = (f: PlanFinding[], driver: string) => { const x = f.find((y) => y.category === 'volumetrie' && y.value?.kind === 'volume' && y.value.driver === driver); return x?.value?.kind === 'volume' ? { value: x.value.value, id: x.id, title: x.title, statement: x.statement } : null; };
const isReq = (f: PlanFinding) => !['contexte', 'objectif', 'critere', 'ambiguite', 'contradiction', 'manquant', 'risque', 'volumetrie', 'budget', 'eliminatoire'].includes(f.category);
export function complexityOf(f: PlanFinding): 'simple' | 'moyenne' | 'complexe' {
  const t = normalize(f.statement), clauses = (t.match(/,| et | puis /g) ?? []).length;
  if (/(sans|hors) connexion|synchron|temps reel|parametrable|moteur|optimis|glisser|signature|regles de gestion|workflow|multi-|payer en ligne|paiement|prelevement|relancer? automatique|suivre [^.]* jusqu/.test(t) || clauses >= 5) return 'complexe';
  if (/\b(export|consulter|afficher|joindre|telecharger|imprimer|rechercher)\b/.test(t) && clauses < 4) return 'simple';
  return 'moyenne';
}

export function buildFixedPrice(input: PricingInput): DraftEstimate {
  const { findings: all } = input, req = all.filter(isReq), text = normalize(all.map((f) => f.statement).join(' \n ')), lines: DraftLine[] = [], warnings: string[] = [];
  const ref = new Map(input.refs.map((r) => [r.key, r]));
  const add = (key: string, l: Partial<DraftLine> & Pick<DraftLine, 'phase' | 'lot' | 'title' | 'description'>, quantity: number | null, qSource: string, missing?: string) => {
    const r = ref.get(key);
    if (!r) { warnings.push(`Abaque « ${key} » absent du référentiel : « ${l.title} » n’a pas été chiffré.`); return; }
    const q = quantity ?? 0;
    lines.push({
      family: r.family, nature: 'ponctuel', profileKey: r.profileKey, seniority: r.seniority, headcount: 1, driver: r.unit, quantity, low: round(r.low * q, 1), likely: round(r.likely * q, 1), high: round(r.high * q, 1),
      risks: [], deliverables: [], dependsOn: [], findingIds: [], confidence: 'moyenne', missing: quantity === null ? (missing ?? 'Quantité absente du dossier') : null,
      ...l, assumptions: [`Abaque « ${r.label} » : ${num(r.low)} à ${num(r.high)} j, ${num(r.likely)} j le plus probable, ${r.unit}. ${qSource}`, ...(l.assumptions ?? [])],
    });
  };
  const wished = req.filter((f) => f.category === 'fonctionnel' && f.obligation === 'souhaite'), functional = req.filter((f) => f.category === 'fonctionnel' && f.obligation !== 'souhaite'), isMobile = (f: PlanFinding) => f.topics[0] === 'mobile' || /sans connexion|mobile/.test(normalize(f.statement)) || (/technicien/.test(normalize(f.statement)) && /mobile/.test(text) && !/portail/.test(normalize(f.statement)));
  const data = functional.filter((f) => ['data', 'ia'].includes(f.topics[0] ?? '')), mobile = functional.filter((f) => !data.includes(f) && isMobile(f)), web = functional.filter((f) => !data.includes(f) && !mobile.includes(f));
  let n = 0;
  const lot = (name: string) => `Lot ${++n}, ${name}`;

  const app = (name: string, list: PlanFinding[], prefix: string) => {
    if (!list.length) return;
    const L = lot(name), complex = list.filter((f) => complexityOf(f) === 'complexe'), rest = list.filter((f) => !complex.includes(f)), title = name.replace(/^./, (c) => c.toUpperCase());
    add('specification', { phase: 'Conception', lot: L, title: `Spécifications détaillées : ${name}`, description: `Règles de gestion, parcours et critères d’acceptation des ${list.length} fonctions du lot, validés avec les utilisateurs référents.`, findingIds: list.map((f) => f.id), deliverables: ['Spécifications fonctionnelles détaillées'], confidence: 'haute' }, list.length, `${plural(list.length, 'exigence retenue', 'exigences retenues')}.`);
    for (const f of complex) {
      const offline = /(sans|hors) connexion|synchron/.test(normalize(f.statement)) && ref.has('synchro_hors_ligne');
      add(offline ? 'synchro_hors_ligne' : `${prefix}_complexe`, { phase: 'Réalisation', lot: L, title: f.title, description: truncate(f.statement, 260), findingIds: [f.id], dependsOn: [`Spécifications détaillées : ${name}`], confidence: offline ? 'basse' : 'moyenne', risks: offline ? ['Conflits de synchronisation entre plusieurs saisies sur le même équipement'] : [] }, 1, 'Fonction classée complexe.');
    }
    const simple = rest.filter((f) => complexityOf(f) === 'simple'), medium = rest.filter((f) => !simple.includes(f));
    if (medium.length) add(`${prefix}_moyenne`, { phase: 'Réalisation', lot: L, title: medium.length === 1 ? medium[0]!.title : `${title} : ${listFr(medium.slice(0, 3).map((f) => truncate(lcFirst(f.title), 46)))}`, description: `Développement et tests unitaires de : ${medium.map((f) => lcFirst(f.title)).join(' ; ')}.`, findingIds: medium.map((f) => f.id), dependsOn: [`Spécifications détaillées : ${name}`] }, medium.length, `${plural(medium.length, 'fonction')} de complexité moyenne.`);
    if (simple.length) add(`${prefix}_simple`, { phase: 'Réalisation', lot: L, title: simple.length === 1 ? simple[0]!.title : `${title} : ${listFr(simple.slice(0, 3).map((f) => truncate(lcFirst(f.title), 46)))}`, description: `Développement et tests unitaires de : ${simple.map((f) => lcFirst(f.title)).join(' ; ')}.`, findingIds: simple.map((f) => f.id), dependsOn: [`Spécifications détaillées : ${name}`], confidence: 'haute' }, simple.length, `${plural(simple.length, 'fonction simple', 'fonctions simples')}.`);
  };
  app('application mobile', mobile, 'mobile');
  app(/portail/.test(text) ? 'portail web' : 'application', web, 'fonction');
  const access = req.filter((f) => /rgaa|accessibilite/.test(normalize(f.statement)) && f.obligation === 'obligatoire');
  if (access.length && lines.length) add('accessibilite', { phase: 'Réalisation', lot: lines.at(-1)!.lot, title: `Accessibilité${/\baa\b/.test(text) ? ' au niveau AA du RGAA' : ' numérique'}`, description: 'Règles de conception, contrôle à chaque itération, audit de conformité et corrections avant l’ouverture.', findingIds: access.map((f) => f.id), deliverables: ['Déclaration d’accessibilité'] }, 1, 'Une application à rendre conforme.');

  const dash = data.filter((f) => f.topics[0] === 'data'), ia = req.filter((f) => f.topics.includes('ia') && f.obligation === 'obligatoire'), reports = vol(all, 'rapports'), takeover = req.filter((f) => /reprise de|reprise des donnees|remplacer l'infocentre/.test(normalize(f.statement)) && f.category !== 'sla' && !/reprise d'activite/.test(normalize(f.statement)));
  if (dash.length || ia.length || takeover.length) {
    const L = lot('données');
    if (dash.length) { const axes = dash.map((f) => f.statement).join(' ').match(/sur (.+?)(?:\.|$)/)?.[1]?.split(/,| et /).filter((x) => x.trim().length > 3).length; add('tableau_de_bord', { phase: 'Réalisation', lot: L, title: 'Modèle de données et tableaux de bord de pilotage', description: `Alimentation, modèle et restitutions pour : ${listFr(dash.map((f) => truncate(lcFirst(f.title), 90)))}.`, findingIds: dash.map((f) => f.id), deliverables: ['Dictionnaire des indicateurs'] }, reports?.value ?? axes ?? null, reports ? `${reports.title}, relevé dans le dossier.` : axes ? `${plural(axes, 'domaine de restitution cité', 'domaines de restitution cités')} dans l’exigence.` : '', 'Nombre de tableaux de bord absent du dossier'); }
    if (ia.length) add('modele_predictif', { phase: 'Réalisation', lot: L, title: truncate(ia[0]!.title, 90), description: `${truncate(ia[0]!.statement, 240)} Comprend la préparation des données, l’entraînement, l’évaluation et la mise à disposition du résultat.`, findingIds: ia.map((f) => f.id), confidence: 'basse', risks: ['Qualité de l’historique insuffisante pour atteindre la performance visée'], assumptions: ['Le seuil de performance est fixé avec le client après une première itération.'] }, 1, 'Un cas d’usage demandé.');
    if (takeover.length) { const v = vol(all, 'enregistrements'); add('reprise_donnees', { phase: 'Intégration et recette', lot: L, title: `Reprise de l’historique${v ? ` : ${num(v.value)} enregistrements` : ''}`, description: 'Extraction, contrôle de qualité, transformation, deux répétitions à blanc et chargement définitif, avec rapport de complétude.', findingIds: takeover.map((f) => f.id), confidence: 'basse', risks: ['Hétérogénéité des données source'], deliverables: ['Rapport de reprise'], assumptions: ['Le client fournit les extractions et corrige les anomalies de fond.'] }, 1, 'Une source de données à reprendre.'); }
  }
  const systems = systemsIn(text).filter((s) => !/Entra|Active Directory|FranceConnect/.test(s));
  if (systems.length) {
    const L = lot('intégration'), src = req.filter((f) => f.topics.includes('integration'));
    for (const s of systems) add('interface', { phase: 'Réalisation', lot: L, title: `Interface avec ${s}`, description: `Contrat d’échange, transformation, reprise sur erreur et supervision des flux avec ${s}${/plateforme d'api/.test(text) ? ', par la plateforme d’API du client' : ''}.`, findingIds: src.filter((f) => systemsIn(normalize(f.statement)).includes(s)).map((f) => f.id), risks: ['Disponibilité des équipes et des environnements du client'], assumptions: ['Un environnement de test du système tiers est mis à disposition par le client.'], deliverables: ['Contrat d’interface'] }, 1, 'Un système nommé dans le dossier.');
  }
  const infra = req.filter((f) => ['architecture'].includes(f.category) || f.topics.some((t) => ['cloud', 'conteneurs', 'continuite'].includes(t)));
  if (infra.length) {
    const L = lot('architecture et hébergement'), env = vol(all, 'environnements'), tech = technologiesIn(text).filter((t) => /Kube|Open|AWS|Azure|OCI|Google/.test(t));
    add('architecture', { phase: 'Conception', lot: L, title: `Architecture de la solution${tech.length ? ` sur ${listFr(tech.slice(0, 2))}` : ''}`, description: 'Architecture logique, technique et de sécurité, dossier d’architecture, validation avec les équipes du client.', findingIds: infra.map((f) => f.id), deliverables: ['Dossier d’architecture technique'], confidence: 'haute' }, 1, 'Une solution à concevoir.');
    add('environnement', { phase: 'Réalisation', lot: L, title: `Construction des environnements${env ? ` (${env.value})` : ''} en infrastructure as code`, description: 'Réseau, plateforme, stockage, supervision et chaînes de déploiement, décrits et rejoués par code.', findingIds: env ? [env.id] : [], dependsOn: ['Architecture de la solution'] }, env?.value ?? null, env ? `${env.title}, relevé dans le dossier.` : '', 'Nombre d’environnements absent du dossier');
    if (/\brto\b|\brpo\b|reprise d'activite/.test(text)) add('reprise_activite', { phase: 'Réalisation', lot: L, title: 'Reprise d’activité : réplication, bascule et exercice', description: 'Mise en place de la réplication, automatisation de la bascule, exercice de reprise chronométré avant mise en service.', findingIds: req.filter((f) => f.topics.includes('continuite')).map((f) => f.id), deliverables: ['Procès-verbal d’exercice de reprise'] }, 1, 'Un plan de reprise demandé.');
  }
  const sec = req.filter((f) => (f.category === 'securite' || f.category === 'reglementaire') && !access.includes(f));
  if (sec.length) {
    const L = lot('sécurité et conformité'), sso = sec.filter((f) => /authentification|annuaire|sso|multifacteur/.test(normalize(f.statement))), dpia = sec.filter((f) => /rgpd|analyse d'impact|donnees personnelles/.test(normalize(f.statement))), pen = sec.filter((f) => /intrusion|pentest/.test(normalize(f.statement))), rest = sec.filter((f) => ![...sso, ...dpia, ...pen].includes(f));
    if (sso.length) add('identite', { phase: 'Réalisation', lot: L, title: /annuaire|entra|active directory|\bsso\b/.test(text) ? `Raccordement à l’annuaire${/entra/.test(text) ? ' Entra ID' : ''} et authentification multifacteur` : 'Authentification des utilisateurs', description: truncate(sso.map((f) => f.statement).join(' '), 260), findingIds: sso.map((f) => f.id) }, 1, 'Un dispositif d’authentification à mettre en place.');
    if (rest.length) add('mesure_securite', { phase: 'Réalisation', lot: L, title: `Mesures de sécurité : ${listFr(rest.slice(0, 2).map((f) => truncate(lcFirst(f.title), 60)))}`, description: `Mise en œuvre et preuve de conformité pour : ${rest.map((f) => lcFirst(f.title)).join(' ; ')}.`, findingIds: rest.map((f) => f.id) }, rest.length, `${plural(rest.length, 'mesure demandée', 'mesures demandées')}.`);
    if (dpia.length) add('analyse_impact', { phase: 'Conception', lot: L, title: 'Analyse d’impact sur la protection des données', description: 'Description des traitements, évaluation des risques pour les personnes, mesures et avis du délégué à la protection des données du client.', findingIds: dpia.map((f) => f.id), deliverables: ['Analyse d’impact'] }, 1, 'Un traitement à analyser.');
    if (pen.length) add('test_intrusion', { phase: 'Intégration et recette', lot: L, title: 'Préparation du test d’intrusion et correction des vulnérabilités', description: 'Cadrage avec l’organisme indépendant, assistance pendant les tests, corrections et contre-visite.', findingIds: pen.map((f) => f.id), assumptions: ['La prestation de l’organisme indépendant est un achat distinct, non compris dans cette ligne.'] }, 1, 'Un test exigé avant la mise en production.');
  }
  const users = traineesOf(all), sites = vol(all, 'sites'), change = req.filter((f) => f.topics.includes('changement') || f.topics.includes('deploiement'));
  if (change.length) {
    const L = lot('déploiement et accompagnement');
    if (sites || /site|agence/.test(text)) add('deploiement_site', { phase: 'Déploiement', lot: L, title: `Déploiement par site${/pilote/.test(text) ? ', du pilote à la généralisation' : ''}`, description: 'Préparation du site, bascule, présence auprès des équipes et bilan avant le site suivant.', findingIds: change.map((f) => f.id), risks: ['Disponibilité des équipes pendant l’exploitation'] }, sites?.value ?? null, sites ? `${sites.title}, relevé dans le dossier.` : '', 'Nombre de sites absent du dossier');
    if (change.some((f) => f.topics.includes('changement'))) add('formation', { phase: 'Déploiement', lot: L, title: `Formation ${users ? `de ${users.label}` : 'des utilisateurs'}`, description: 'Conception des supports, animation des sessions par groupes de douze et évaluation à chaud.', findingIds: change.filter((f) => f.topics.includes('changement')).map((f) => f.id), deliverables: ['Supports de formation'], assumptions: ['Douze participants par session, une demi-journée par session.'] }, users ? Math.ceil(users.value / 12) : null, users ? `${users.label.replace(/^./, (c) => c.toUpperCase())}, soit ${plural(Math.ceil(users.value / 12), 'session')}.` : '', 'Nombre de personnes à former absent du dossier');
  }
  // Lignes proportionnelles : la base est la charge des lignes citées, le taux vient des abaques.
  const build = lines.filter((l) => l.phase === 'Réalisation'), sum = (ls: DraftLine[], k: 'low' | 'likely' | 'high') => ls.reduce((t, l) => t + l[k], 0);
  const share = (key: string, base: DraftLine[], what: string, l: Pick<DraftLine, 'phase' | 'lot' | 'title' | 'description'> & Partial<DraftLine>) => {
    const r = ref.get(key), b = sum(base, 'likely');
    if (!r || !b) return;
    lines.push({ family: r.family, nature: 'ponctuel', profileKey: r.profileKey, seniority: r.seniority, headcount: 1, driver: r.unit, quantity: round(b, 1), low: round((b * r.low) / 100, 1), likely: round((b * r.likely) / 100, 1), high: round((b * r.high) / 100, 1), risks: [], deliverables: [], dependsOn: [], findingIds: [], confidence: 'moyenne', missing: null, ...l, assumptions: [`Abaque « ${r.label} » : ${num(r.low)} à ${num(r.high)} %, ${num(r.likely)} % retenus, appliqués à ${num(b)} j de ${what}.`, ...(l.assumptions ?? [])] });
  };
  const T = 'Pilotage et recette';
  share('recette_part', build, 'réalisation', { phase: 'Intégration et recette', lot: T, title: 'Recette d’intégration, de performance et assistance à la recette du client', description: 'Campagnes de tests de bout en bout, tests de charge, tenue du registre d’anomalies et accompagnement de la vérification d’aptitude.', deliverables: ['Cahier de recette', 'Procès-verbaux'], findingIds: req.filter((f) => f.topics.includes('recette')).map((f) => f.id) });
  if (/garantie/.test(text)) share('garantie_part', build, 'réalisation', { phase: 'Garantie', lot: T, title: `Garantie${text.match(/garantie[^.]*?(\d+) mois/) ? ` de ${text.match(/garantie[^.]*?(\d+) mois/)![1]} mois` : ''} : correction des anomalies`, description: 'Diagnostic, correction et livraison des anomalies relevant de la garantie contractuelle.', findingIds: all.filter((f) => /garantie/.test(normalize(f.statement))).map((f) => f.id) });
  share('pilotage_part', [...lines], 'charge totale', { phase: 'Pilotage', lot: T, title: 'Direction de projet, planification et gestion des risques', description: 'Pilotage des lots, suivi des engagements, préparation des comités et gestion des évolutions de périmètre.', deliverables: ['Rapports d’avancement', 'Plan d’assurance qualité'], findingIds: all.filter((f) => f.topics.includes('gouvernance') && isReq(f)).map((f) => f.id) });
  if (/pris en charge en moins|astreinte|support doit/.test(text)) {
    const s = input.services.find((x) => x.driver === 'incidents_mois'), i = vol(all, 'incidents_mois');
    if (s) lines.push({ phase: 'Service', lot: 'Service après mise en production', family: 'service', title: 'Support et traitement des incidents après mise en production', description: s.description, nature: 'recurrent', profileKey: s.profileKey, seniority: s.seniority, headcount: 1, driver: 'par incident et par mois', quantity: i?.value ?? null, low: round(s.low * (i?.value ?? 0), 2), likely: round(s.likely * (i?.value ?? 0), 2), high: round(s.high * (i?.value ?? 0), 2), assumptions: [`Service ${s.code} du catalogue : ${num(s.likely)} j par incident.`], risks: ['Pénalités de service'], deliverables: [], dependsOn: [], findingIds: req.filter((f) => f.category === 'sla').map((f) => f.id), confidence: 'basse', missing: i ? null : 'Volume d’incidents attendu absent du dossier' });
  }
  // Contrôle de couverture : une exigence obligatoire qui n'alimente aucune ligne est signalée, jamais passée sous silence.
  const priced = new Set(lines.flatMap((l) => l.findingIds)), forgotten = req.filter((f) => f.obligation === 'obligatoire' && ['fonctionnel', 'technique', 'securite', 'reglementaire', 'architecture'].includes(f.category) && !priced.has(f.id));
  for (const f of forgotten.slice(0, 8)) warnings.push(`Exigence sans ligne de prix, à rattacher ou à chiffrer : ${lcFirst(f.title)}.`);
  const options: Assumption[] = wished.length ? [{ text: `Fonctions souhaitées, non comprises dans le prix et à proposer en option : ${listFr(wished.map((f) => lcFirst(f.title)))}.`, origin: 'regles', status: 'a_valider' }] : [];
  return { lines, factors: rateFactors(all, lines), params: [], assumptions: [...options, ...assumptionsFrom(all)], horizonMonths: 12, warnings };
}

/** Inducteurs du chiffrage MCO, avec leur provenance. */
export function runParams(all: PlanFinding[]): Param[] {
  const from = (key: string, label: string, unit: string): Param => { const v = vol(all, key); return { key, label, unit, value: v?.value ?? null, status: v ? 'dossier' : 'absent', source: v ? v.statement : null, findingId: v?.id ?? null, note: null }; };
  const apps = vol(all, 'applications'), crit = vol(all, 'applications_critiques');
  const months = all.map((f) => normalize(f.statement).match(/(?:conclu|contrat|marche|duree)[^.]*?(\d+) mois/)).find(Boolean)?.[1], contract = all.find((f) => /(?:conclu|contrat|marche|duree)[^.]*?\d+ mois/.test(normalize(f.statement)));
  const on = (re: RegExp) => all.find((f) => re.test(normalize(f.statement)));
  const ast = on(/astreinte|24 ?(h|heures)? ?(sur|\/) ?24/), site = on(/present sur (le )?site/), stay = site && normalize(site.statement).match(/(\d+|une?|deux|trois|quatre|cinq) jours?(?: ouvres?)? par (semaine|mois)/);
  const often = stay ? ({ un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5 } as Record<string, number>)[stay[1]!] ?? +stay[1]! : null, stayDays = often === null ? null : stay![2] === 'mois' ? often : round((often * 52) / 12, 1);
  return [
    from('applications', 'Applications', 'applications'), from('applications_critiques', 'Applications critiques', 'applications'),
    { key: 'applications_standard', label: 'Autres applications', unit: 'applications', value: apps && crit ? apps.value - crit.value : apps?.value ?? null, status: apps ? 'dossier' : 'absent', source: null, findingId: apps?.id ?? null, note: apps ? (crit ? `Calcul : ${num(apps.value)} applications moins ${num(crit.value)} critiques` : apps.statement) : null },
    from('serveurs', 'Serveurs', 'serveurs'), from('environnements', 'Environnements', 'environnements'), from('bases_oracle', 'Bases Oracle', 'bases'), from('bases_sqlserver', 'Bases SQL Server', 'bases'), from('incidents_mois', 'Incidents', 'par mois'), from('demandes_mois', 'Demandes de service', 'par mois'), from('sites', 'Sites', 'sites'),
    { key: 'astreinte', label: 'Astreinte exigée', unit: 'oui = 1', value: ast ? 1 : null, status: ast ? 'dossier' : 'absent', source: ast?.statement ?? null, findingId: ast?.id ?? null, note: null },
    { key: 'forfait', label: 'Service au forfait', unit: 'unité', value: 1, status: 'dossier', source: null, findingId: null, note: 'Service demandé, sans unité de volume' },
    { key: 'presence_site', label: 'Présence sur site du responsable', unit: 'jours par mois', value: stayDays, status: stayDays === null ? 'absent' : 'dossier', source: site?.statement ?? null, findingId: site?.id ?? null, note: stay && stay[2] === 'semaine' ? `« ${stay[0]} » dans le dossier, soit ${num(stayDays)} jours par mois` : site && stayDays === null ? 'Présence demandée, fréquence non précisée par le client' : null },
    { key: 'duree_contrat', label: 'Durée du contrat', unit: 'mois', value: months ? +months : null, status: months ? 'dossier' : 'absent', source: contract?.statement ?? null, findingId: contract?.id ?? null, note: null },
  ];
}
const NEEDED: Record<string, RegExp> = { bases_oracle: /oracle/, bases_sqlserver: /sql server/, astreinte: /astreinte|24 ?(h|heures)/, presence_site: /present sur le site/ };

export function buildManagedService(input: PricingInput, given?: Param[]): DraftEstimate {
  const { findings: all } = input, params = given ?? runParams(all), text = normalize(all.map((f) => f.statement).join(' \n ')), by = new Map(params.map((p) => [p.key, p])), lines: DraftLine[] = [];
  const phase: Record<LineNature, string> = { transition: 'Prise en charge', recurrent: 'Service récurrent', ponctuel: 'Interventions ponctuelles' };
  for (const s of input.services) {
    const p = by.get(s.driver);
    if (NEEDED[s.driver] && !NEEDED[s.driver]!.test(text) && (p?.value ?? null) === null) continue;
    if (s.category === 'Réversibilité' && !/reversibilite/.test(text)) continue;
    const q = p?.value ?? null, topics = normalize(`${s.name} ${s.description}`);
    const linked = all.filter((f) => isReq(f) && f.topics.some((t) => (t === 'bdd' && /bases/.test(topics)) || (t === 'support' && /incident|demande/.test(topics)) || (t === 'supervision' && /supervis/.test(topics)) || (t === 'continuite' && /sauvegarde/.test(topics)) || (t === 'securite' && /correctif|vulnerab/.test(topics)) || (t === 'gouvernance' && /pilotage|comite/.test(topics)) || (t === 'transition' && s.nature === 'transition') || (t === 'reversibilite' && /reversib/.test(topics)))).map((f) => f.id);
    lines.push({
      phase: phase[s.nature], lot: s.category, family: s.nature === 'transition' ? 'transition' : 'service', title: s.name, description: s.description, nature: s.nature, profileKey: s.profileKey, seniority: s.seniority, headcount: 1, driver: p ? `${p.label.toLowerCase()} (${p.unit})` : s.driver, quantity: q,
      low: round(s.low * (q ?? 0), 2), likely: round(s.likely * (q ?? 0), 2), high: round(s.high * (q ?? 0), 2),
      assumptions: [`Service ${s.code} du catalogue : ${num(s.likely)} j par unité${s.nature === 'recurrent' ? ' et par mois' : ''} (${num(s.low)} à ${num(s.high)}).`, ...(p?.status === 'hypothese' ? [`Quantité retenue par hypothèse : ${p.note ?? num(q)}.`] : p?.source && q !== null ? [`Quantité tirée du dossier : ${truncate(p.source, 140)}`] : [])],
      risks: s.nature === 'transition' ? ['Documentation existante incomplète'].filter(() => /incomplete|sortant/.test(text)) : [], deliverables: [], dependsOn: [], findingIds: linked, confidence: q === null ? 'basse' : p?.status === 'hypothese' ? 'basse' : 'moyenne', missing: q === null ? `${p?.label ?? s.driver} : quantité absente du dossier` : null,
    });
  }
  const missing = params.filter((p) => p.value === null && lines.some((l) => l.driver.startsWith(p.label.toLowerCase())));
  return { lines, factors: rateFactors(all, lines), params, assumptions: [...assumptionsFrom(all), ...missing.map((p): Assumption => ({ text: `${p.label} : donnée absente du dossier, à confirmer avant tout engagement.`, origin: 'regles', status: 'a_valider' }))], horizonMonths: by.get('duree_contrat')?.value ?? 12, warnings: [] };
}

function assumptionsFrom(all: PlanFinding[]): Assumption[] {
  return all.filter((f) => ['contradiction', 'ambiguite', 'manquant'].includes(f.category) && f.priority !== 'P4').slice(0, 14).map((f) => ({ text: f.category === 'contradiction' ? `${f.title} : la valeur la plus exigeante est retenue tant que le client n’a pas tranché.` : `${f.title} : point ouvert, sans effet sur le prix tant qu’il n’est pas précisé.`, origin: 'regles', findingId: f.id, status: 'a_valider' as const }));
}

/** Cotation des facteurs de complexité. Sans élément du dossier, un facteur reste neutre et le dit. */
export function rateFactors(all: PlanFinding[], lines: DraftLine[]): FactorRating[] {
  const text = normalize(all.map((f) => f.statement).join(' \n ')), req = all.filter(isReq), of = (re: RegExp) => all.filter((f) => re.test(normalize(f.statement))).slice(0, 6), ids = (f: PlanFinding[]) => f.map((x) => x.id);
  const functional = req.filter((f) => f.category === 'fonctionnel'), complex = functional.filter((f) => complexityOf(f) === 'complexe'), systems = systemsIn(text).filter((s) => !/Entra|Active/.test(s)), open = all.filter((f) => ['ambiguite', 'contradiction', 'manquant'].includes(f.category));
  const hard = [[/(sans|hors) connexion/, 'fonctionnement sans connexion'], [/temps reel/, 'alertes en temps réel'], [/predicti|machine learning/, 'modèle prédictif'], [/kubernetes|openshift/, 'plateforme de conteneurs'], [/nfc|qr code/, 'lecture NFC et QR code']].filter(([re]) => (re as RegExp).test(text)).map(([, l]) => l as string);
  const certs = certificationsIn(text).filter((c) => /27001|HDS|Sec/.test(c)), secs = req.filter((f) => f.category === 'securite' || f.category === 'reglementaire');
  const avail = all.flatMap((f) => (f.value?.kind === 'sla' && f.value.metric === 'disponibilite' ? [f.value.value] : [])).reduce((a, b) => Math.max(a, b), 0), cont = /24 ?(h|heures)? ?(sur|\/) ?24|24\/7/.test(text), fast = /retablissement[^.]*4 heures|rto[^.]*4 heures/.test(text);
  const cap = text.match(/penalites? sont plafonnees? a (\d+)/)?.[1], date = (role: string) => all.flatMap((f) => (f.value?.kind === 'date' && f.value.role === role ? [f.value.day] : []))[0], start = date('demarrage'), live = date('mise_en_service'), months = start && live ? Math.round(diffDays(start, live) / 30.4) : null, load = lines.reduce((n, l) => n + (l.nature === 'ponctuel' ? l.likely : 0), 0);
  const r = (key: FactorKey, level: number, justification: string, f: PlanFinding[] = []): FactorRating => ({ key, level, justification, findingIds: ids(f), applied: level !== 2, origin: 'regles' });
  const neutral = (key: FactorKey) => r(key, 2, 'Aucun élément du dossier ne justifie un ajustement.');
  const out: FactorRating[] = [
    complex.length >= 3 || functional.length >= 12 ? r('fonctionnelle', functional.length >= 25 || complex.length >= 8 ? 4 : 3, `${functional.length} exigences fonctionnelles, dont ${complex.length} classées complexes.`, complex) : neutral('fonctionnelle'),
    hard.length >= 2 ? r('technique', hard.length >= 4 ? 4 : 3, `Contraintes cumulées : ${listFr(hard)}.`, of(/connexion|temps reel|predicti|kubernetes|nfc/)) : neutral('technique'),
    systems.length ? r('integration', systems.length >= 3 ? 4 : systems.length === 2 ? 3 : 2, `${plural(systems.length, 'système')} à interfacer : ${listFr(systems)}${/plateforme d'api/.test(text) ? ', avec passage imposé par la plateforme d’API du client' : ''}.`, of(/gmao|sap|arcgis|servicenow|salesforce|api/)) : neutral('integration'),
    /documentation[^.]*incomplete|obsolete|sur papier|non documente|de 20(0\d|1[0-5])\b/.test(text) ? r('existant', /incomplete|obsolete/.test(text) ? 4 : 3, /incomplete/.test(text) ? 'La documentation d’exploitation est signalée comme incomplète par le client.' : 'L’existant repose sur des pratiques anciennes ou peu outillées.', of(/incomplete|obsolete|papier|de 20(0\d|1[0-5])\b/)) : neutral('existant'),
    secs.length >= 3 || certs.length ? r('securite', /secnumcloud|hds/.test(text) || secs.length >= 6 ? 4 : 3, `${plural(secs.length, 'exigence')} de sécurité ou de conformité${certs.length ? `, avec ${listFr(certs)}` : ''}.`, secs.slice(0, 6)) : neutral('securite'),
    /prestataire (sortant|en place|dont le contrat)|plateforme d'api|environnement de test/.test(text) ? r('dependances', 3, /sortant|en place|dont le contrat/.test(text) ? 'La prise en charge dépend du prestataire en place.' : 'Les échanges dépendent d’une plateforme et d’équipes du client.', of(/sortant|en place|dont le contrat|plateforme d'api/)) : neutral('dependances'),
    open.length >= 4 ? r('incertitude', open.length >= 9 ? 4 : 3, `${open.length} points restent ouverts : contradictions, ambiguïtés ou informations manquantes.`, open.slice(0, 6)) : neutral('incertitude'),
    /predicti|machine learning/.test(text) ? r('realisation', 3, 'Un modèle prédictif dépend de la qualité de l’historique, non vérifiée à ce stade.', of(/predicti|machine learning/)) : neutral('realisation'),
    months && load / (months * 18) > 5 ? r('planning', load / (months * 18) > 9 ? 4 : 3, `${num(load)} jours à réaliser en ${months} mois supposent en moyenne ${num(load / (months * 18))} personnes à temps plein, avec des lots en parallèle.`, of(/mise en service|demarre/)) : neutral('planning'),
    cont || fast || avail >= 99.7 ? r('criticite', avail >= 99.9 || cont ? 4 : 3, `Service sensible : ${listFr([avail ? `disponibilité ${String(avail).replace('.', ',')} %` : '', fast ? 'rétablissement en 4 heures' : '', cont ? 'couverture 24 h sur 24' : ''].filter(Boolean))}.`, all.filter((f) => f.category === 'sla').slice(0, 5)) : neutral('criticite'),
    /penalit/.test(text) ? r('contrat', cap && +cap >= 10 ? 4 : 3, `Engagements assortis de pénalités${cap ? `, plafonnées à ${cap} %` : ''}.`, of(/penalit/)) : neutral('contrat'),
    { key: 'competences', level: 2, justification: 'À évaluer par les responsables d’activité selon le plan de charge du cabinet.', findingIds: [], applied: false, origin: 'regles' },
  ];
  return out;
}
/** Effet cumulé des facteurs retenus sur une famille de travaux, plafonné. */
/** Une charge certaine (basse, probable et haute égales) n'est pas majorée : c'est un volume fixé, pas une estimation. */
export const isFixed = (l: { lowDays: number; baseDays: number; highDays: number }): boolean => l.lowDays === l.baseDays && l.baseDays === l.highDays;
export function factorEffect(family: string, factors: FactorRating[], scale: Record<number, number> = FACTOR_SCALE, cap = FACTOR_CAP): { pct: number; detail: { key: FactorKey; pct: number }[]; capped: boolean } {
  const detail = factors.filter((f) => f.applied && f.justification.trim().length > 9 && FACTORS[f.key].families.includes(family)).map((f) => ({ key: f.key, pct: scale[f.level] ?? 0 })).filter((d) => d.pct !== 0);
  const raw = detail.reduce((n, d) => n + d.pct, 0);
  return { pct: Math.min(cap, raw), detail, capped: raw > cap };
}

export interface PricedLine { nature: LineNature; days: number; lowDays: number; baseDays: number; highDays: number; dailyRate: number | null; dailyCost: number | null; missing: string | null; lot: string; phase: string; profileName?: string | null; factorPct: number }
export interface Totals {
  days: number; oneOff: number; transition: number; monthly: number; recurring: number; sell: number; cost: number | null; margin: number | null; marginRate: number | null; adjustment: number; adjustmentDays: number;
  lines: number; incomplete: number; byLot: { label: string; days: number; sell: number }[]; byProfile: { label: string; days: number; sell: number }[]; averageRate: number | null;
}
/** Récapitulatif. Une ligne récurrente porte une charge mensuelle, multipliée par la durée. Le coût n'est donné que s'il est connu pour toutes les lignes. */
export function totalize(lines: PricedLine[], months: number, adjustment?: { days: number; amount: number } | null): Totals {
  const mult = (l: PricedLine) => (l.nature === 'recurrent' ? months : 1), sell = (l: PricedLine) => l.days * (l.dailyRate ?? 0) * mult(l), sum = (f: (l: PricedLine) => number, ls = lines) => ls.reduce((n, l) => n + f(l), 0);
  const incomplete = lines.filter((l) => l.missing || (l.days > 0 && l.dailyRate === null)).length, costed = lines.every((l) => l.days === 0 || l.dailyCost !== null), adj = adjustment?.amount ?? 0, total = sum(sell) + adj, base = costed ? sum((l) => l.days * (l.dailyCost ?? 0) * mult(l)) : null, worked = sum((l) => l.days * mult(l));
  // Une provision pour aléas correspond à des jours qui seront probablement travaillés : elle porte un coût, sans quoi la marge serait surestimée.
  const cost = base === null ? null : base + (worked ? ((adjustment?.days ?? 0) * base) / worked : 0);
  const group = (key: (l: PricedLine) => string) => [...Map.groupBy(lines, key)].map(([label, ls]) => ({ label, days: round(sum((l) => l.days * mult(l), ls), 1), sell: Math.round(sum(sell, ls)) })).filter((g) => g.days > 0);
  const days = sum((l) => l.days * mult(l));
  return {
    days: round(days, 1), oneOff: Math.round(sum(sell, lines.filter((l) => l.nature === 'ponctuel'))), transition: Math.round(sum(sell, lines.filter((l) => l.nature === 'transition'))), monthly: Math.round(sum((l) => l.days * (l.dailyRate ?? 0), lines.filter((l) => l.nature === 'recurrent'))), recurring: Math.round(sum(sell, lines.filter((l) => l.nature === 'recurrent'))),
    sell: Math.round(total), cost: cost === null ? null : Math.round(cost), margin: cost === null ? null : Math.round(total - cost), marginRate: cost === null || !total ? null : (total - cost) / total, adjustment: Math.round(adj), adjustmentDays: round(adjustment?.days ?? 0, 1),
    lines: lines.length, incomplete, byLot: group((l) => l.lot || l.phase), byProfile: group((l) => l.profileName ?? 'Profil à définir').sort((a, b) => b.sell - a.sell), averageRate: days ? (total - adj) / days : null,
  };
}
