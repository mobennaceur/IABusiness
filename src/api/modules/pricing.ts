/** Chiffrage : versions, lignes, facteurs, inducteurs, échanges Excel et soumission. Un TJM ne vient que d'une grille, d'un profil retenu ou d'une saisie signée. */
import { z } from 'zod';
import {
  CONFIDENCES,
  ESTIMATE_STATUSES,
  FACTORS,
  LINE_NATURES,
  SENIORITIES,
  WORK_FAMILIES,
  type Confidence,
  type EstimateStatus,
  type FactorKey,
  type LineNature,
  type Seniority,
  type WorkFamily,
} from '@shared/domain.ts';
import { formatDateTime, formatDay } from '@shared/dates.ts';
import { euros, lineAmount, num, plural, round } from '@shared/format.ts';
import { PRICING_SYSTEM, pricingSchema, inert, attr, packed } from '@engine/ai/prompts.ts';
import {
  buildFixedPrice,
  buildManagedService,
  factorEffect,
  isFixed,
  OWN_SERVICES,
  refreshParams,
  runParams,
  runScope,
  standardApps,
  totalize,
  uncovered,
  type Assumption,
  type DraftLine,
  type FactorRating,
  type Param,
  type Totals,
} from '@engine/pricing/build.ts';
import { simulate } from '@engine/pricing/simulate.ts';
import { normalize, truncate } from '@engine/text.ts';
import { writeWorkbook, type Cell, type Style } from '@engine/xlsx.ts';
import { newId } from '../kernel/crypto.ts';
import type { Db } from '../kernel/db.ts';
import { conflict, forbidden, invalid, notFound } from '../kernel/errors.ts';
import { enqueue, FatalJobError, type JobHandler } from '../kernel/jobs.ts';
import { journal, SYSTEM } from '../kernel/journal.ts';
import { meter } from '../kernel/tenancy.ts';
import { demand, notify, settle } from '../kernel/notify.ts';
import { file, patchOf, route, type Ctx, type Host, type Route } from '../kernel/route.ts';
import { affairName } from './affairs.ts';
import { orRules } from './ai/gateway.ts';
import { MODES } from './analysis.ts';
import { effects, startApproval } from './approvals.ts';
import { firm, loadFindings, PERSON, setting, thresholds } from './common.ts';
import { storeVersion } from './documents.ts';
import { retainedLessons } from './knowledge.ts';
import { completeGate, followDocument, reopenGate } from './lifecycle.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NO_RATE = 'Aucun tarif dans la grille pour ce profil et cette séniorité';

/* ---------- Grilles tarifaires ---------- */
interface Rate {
  dailyRate: number;
  dailyCost: number | null;
  source: string;
}
interface Book {
  cardId: string | null;
  cardName: string | null;
  rates: Map<string, Rate>;
  profiles: Map<string, { id: string; key: string; name: string; activityId: string | null }>;
  byKey: Map<string, { id: string; key: string; name: string; activityId: string | null }>;
}
/** Grille applicable : celle du client, sinon celle de la division, sinon la grille générale, à condition d'être en cours de validité. */
export async function rateBook(db: Db, affair: { clientId: string; divisionId: string | null }, cardId?: string | null): Promise<Book> {
  const cards = await db.q<any>(
    `select * from rate_cards where active and valid_from <= current_date and (valid_to is null or valid_to >= current_date) and (client_id is null or client_id = $1) and (division_id is null or division_id = $2) order by (client_id is not null) desc, (division_id is not null) desc, valid_from desc`,
    [affair.clientId, affair.divisionId],
  );
  const card = (cardId && cards.find((c) => c.id === cardId)) || cards[0] || null,
    list = await db.q<any>(`select id, key, name, activity_id from profiles where active order by position`),
    rows = card ? await db.q<any>(`select profile_id, seniority, daily_rate, daily_cost from rates where rate_card_id = $1`, [card.id]) : [];
  return {
    cardId: card?.id ?? null,
    cardName: card?.name ?? null,
    rates: new Map(
      rows.map((r) => [`${r.profileId}|${r.seniority}`, { dailyRate: r.dailyRate, dailyCost: r.dailyCost, source: `Grille « ${card.name} »` }]),
    ),
    profiles: new Map(list.map((p) => [p.id, p])),
    byKey: new Map(list.map((p) => [p.key, p])),
  };
}
const usableCards = (db: Db, a: { clientId: string; divisionId: string | null }) =>
  db.q(
    `select id, name, source, valid_from, valid_to, client_id, division_id from rate_cards where active and valid_from <= current_date and (valid_to is null or valid_to >= current_date) and (client_id is null or client_id = $1) and (division_id is null or division_id = $2) order by (client_id is not null) desc, (division_id is not null) desc, valid_from desc`,
    [a.clientId, a.divisionId],
  );

/* ---------- Calcul ---------- */
interface Scale {
  scale: Record<number, number>;
  cap: number;
}
const scaleOf = (db: Db) => setting<Scale>(db, 'facteurs');
const daysWith = (l: { family: string; lowDays: number; baseDays: number; highDays: number }, factors: FactorRating[], s: Scale) => {
  const e = isFixed(l) ? { pct: 0 } : factorEffect(l.family, factors, s.scale, s.cap);
  return { pct: e.pct, days: round(l.baseDays * (1 + e.pct / 100), 2) };
};

export async function recompute(db: Db, versionId: string): Promise<Totals> {
  const v = (await db.one<any>(`select * from estimate_versions where id = $1`, [versionId]))!,
    s = await scaleOf(db),
    lines = await db.q<any>(
      `select l.*, p.name as profile_name from estimate_lines l left join profiles p on p.id = l.profile_id where version_id = $1 order by position`,
      [versionId],
    );
  for (const l of lines) {
    const { pct: p, days } = daysWith(l, v.factors, s);
    if (p !== l.factorPct || days !== l.days) {
      await db.update('estimate_lines', l.id, { factorPct: p, days });
      l.factorPct = p;
      l.days = days;
    }
  }
  const sold = lines.reduce((n, l) => n + l.days * (l.nature === 'recurrent' ? v.horizonMonths : 1), 0),
    revenue = lines.reduce((n, l) => n + lineAmount(l, v.horizonMonths), 0);
  let adjustment = v.adjustment as null | { mode: 'p50' | 'p80' | 'p90' | 'montant'; days: number; amount: number; reason: string; by?: string };
  if (adjustment && adjustment.mode !== 'montant') {
    const sim = dispersion(lines, v.horizonMonths),
      target = sim?.[adjustment.mode],
      d = target === undefined ? 0 : Math.max(0, target - sold);
    adjustment = { ...adjustment, days: round(d, 1), amount: Math.round(sold ? (d * revenue) / sold : 0) };
  }
  // Un montant saisi à la main représente aussi du travail : sans jours, il gonflerait la marge. Une remise, elle, ne retire aucun travail.
  else if (adjustment) adjustment = { ...adjustment, days: adjustment.amount > 0 && revenue ? round((adjustment.amount * sold) / revenue, 1) : 0 };
  const totals = totalize(lines, v.horizonMonths, adjustment);
  await db.update('estimate_versions', versionId, { totals, adjustment, updatedAt: new Date().toISOString() });
  return totals;
}
/** Dispersion en jours, facteurs compris : chaque ligne est tirée entre sa charge basse et sa charge haute. */
const dispersion = (lines: any[], months: number) =>
  simulate(
    lines
      .filter((l) => l.days > 0)
      .map((l) => {
        const k = (1 + l.factorPct / 100) * (l.nature === 'recurrent' ? months : 1);
        return { low: Math.min(l.lowDays, l.baseDays) * k, likely: l.baseDays * k, high: Math.max(l.highDays, l.baseDays) * k };
      }),
  );

const rowOf = (l: DraftLine, book: Book, position: number, origin: string): Record<string, unknown> => {
  const p = book.byKey.get(l.profileKey),
    r = p ? book.rates.get(`${p.id}|${l.seniority}`) : undefined;
  return {
    position,
    phase: l.phase,
    lot: l.lot,
    family: l.family,
    title: l.title,
    description: l.description,
    nature: l.nature,
    profileId: p?.id ?? null,
    seniority: l.seniority,
    headcount: l.headcount,
    driver: l.driver,
    quantity: l.quantity,
    lowDays: l.low,
    baseDays: l.likely,
    highDays: l.high,
    dailyRate: r?.dailyRate ?? null,
    dailyCost: r?.dailyCost ?? null,
    rateSource: r?.source ?? null,
    confidence: l.confidence,
    assumptions: l.assumptions,
    risks: l.risks,
    deliverables: l.deliverables,
    dependsOn: l.dependsOn,
    findingIds: l.findingIds,
    missing: l.missing ?? (r ? null : NO_RATE),
    origin,
    sourceKey: l.source,
  };
};
/** Régie : le prix découle des profils retenus, à leur TJM proposé. */
async function missionLines(db: Db, affairId: string, book: Book, billable: number): Promise<Record<string, unknown>[]> {
  const rows = await db.q<any>(
      `select m.id, m.title, m.headcount, m.duration_months, m.rate_ceiling, m.start_on, m.seniority as wanted, x.proposed_rate, x.status, x.id as candidacy_id, k.first_name, k.last_name, k.seniority, k.availability from missions m left join candidacies x on x.mission_id = m.id and x.status in ('shortlist', 'en_validation', 'valide') left join consultants k on k.id = x.consultant_id where m.affair_id = $1 order by m.position, case x.status when 'valide' then 0 when 'en_validation' then 1 else 2 end, x.score desc`,
      [affairId],
    ),
    out: Record<string, unknown>[] = [];
  for (const [, list] of Map.groupBy(rows, (r) => r.id as string)) {
    const m = list[0],
      chosen = list.filter((x) => x.firstName).slice(0, m.headcount);
    for (let i = 0; i < m.headcount; i++) {
      const k = chosen[i],
        q = m.durationMonths ?? null,
        d = q === null ? 0 : round(q * billable, 1),
        miss =
          [
            q === null ? 'Durée de la mission absente du dossier' : null,
            !k ? 'Aucun profil retenu pour ce poste' : k.proposedRate === null ? 'TJM du profil non renseigné' : null,
          ]
            .filter(Boolean)
            .join('. ') || null;
      out.push({
        phase: 'Mission',
        lot: m.title,
        family: 'mission',
        title: k ? `${m.title} : ${k.firstName} ${k.lastName}` : `${m.title} : poste ${i + 1} à pourvoir`,
        description: m.startOn ? `Démarrage prévu le ${formatDay(m.startOn, 'long')}.` : 'Date de démarrage à fixer avec le client.',
        nature: 'ponctuel',
        profileId: null,
        seniority: k?.seniority ?? m.wanted ?? 'confirme',
        headcount: 1,
        driver: 'mois',
        quantity: q,
        lowDays: d,
        baseDays: d,
        highDays: d,
        dailyRate: k?.proposedRate ?? null,
        dailyCost: null,
        rateSource: k?.proposedRate
          ? `TJM proposé pour ${k.firstName} ${k.lastName}${k.status === 'valide' ? ', profil validé' : ', profil en cours de validation'}`
          : null,
        confidence: k?.status === 'valide' ? 'haute' : 'moyenne',
        assumptions: [
          `${num(billable)} jours facturables par mois (réglage du cabinet).`,
          ...(m.rateCeiling ? [`Plafond du client : ${euros(m.rateCeiling)} par jour.`] : []),
        ],
        risks:
          k && m.rateCeiling && k.proposedRate > m.rateCeiling
            ? [`TJM proposé supérieur au plafond de ${euros(k.proposedRate - m.rateCeiling)}`]
            : [],
        deliverables: [],
        dependsOn: [],
        findingIds: [],
        missing: miss,
        origin: 'regles',
        sourceKey: k ? `cand:${k.candidacyId}` : `poste:${m.id}:${i}`,
      });
    }
  }
  void book;
  return out;
}

/** Clés des lignes qu'une personne a retirées : un recalcul ne les ramène pas. */
const droppedKeys = (v: any): Set<string> => new Set((v.dropped as any[]).map((x) => x.sourceKey).filter(Boolean));
/** Remet des lignes retirées telles qu'elles étaient. Si le volume dont elles dépendent a changé depuis, leur charge le suit. */
async function putBack(c: Ctx<any, any>, v: any, ids: string[]): Promise<void> {
  const back = (v.dropped as any[]).filter((x) => ids.includes(x.id)),
    current = await c.db.q<any>(`select position, source_key from estimate_lines where version_id = $1`, [v.id]),
    drivers = new Map((await c.db.q<any>(`select code, driver from service_catalog`)).map((s) => [`svc:${s.code}`, s.driver as string])),
    said = v.params as Param[];
  if (!back.length) throw notFound('Ligne retirée');
  let position = current.reduce((n, l) => Math.max(n, l.position), -1) + 1;
  for (const { versionId: _v, ...l } of back) {
    if (l.sourceKey && current.some((x) => x.sourceKey === l.sourceKey)) throw conflict(`« ${l.title} » est déjà au chiffrage.`);
    const now = drivers.has(l.sourceKey) ? (said.find((p) => p.key === drivers.get(l.sourceKey))?.value ?? null) : null,
      k = now && l.quantity && !l.locked ? now / l.quantity : 1;
    await c.db.insert('estimate_lines', {
      ...l,
      id: newId('lig'),
      versionId: v.id,
      position: position++,
      ...(k !== 1 ? { quantity: now, lowDays: round(l.lowDays * k, 2), baseDays: round(l.baseDays * k, 2), highDays: round(l.highDays * k, 2) } : {}),
    });
  }
}

const loadRefs = async (db: Db) => ({
  refs: await db.q<any>(`select * from effort_references where active order by position`),
  services: await db.q<any>(`select * from service_catalog where active order by position`),
});
const lotKey = (s: string) => normalize(s.replace(/^lot \d+\s*[,:.]?\s*/i, ''));

export async function generateEstimate(
  host: Host,
  affairId: string,
  o: { engine: string; userId: string | null; versionId?: string | null; lots?: string[]; params?: Param[] },
  report: (p: number, s: string) => Promise<void> = async () => {},
): Promise<string> {
  const db = host.db,
    a = await affairName(db, affairId),
    findings = await loadFindings(db, affairId),
    book = await rateBook(db, a),
    t0 = await thresholds(db);
  if (!book.cardId) throw new FatalJobError('Aucune grille tarifaire en cours de validité. Le chiffrage ne peut pas être valorisé sans elle.');
  const managed = a.serviceType === 'mco',
    staffing = a.serviceType === 'regie',
    scope = a.serviceType === 'hybride' ? runScope(findings) : 'aucun',
    mixed = scope !== 'aucun',
    own = scope === 'livre';
  if (!staffing && !findings.length) throw new FatalJobError('Aucune exigence exploitable : lancez l’analyse ou saisissez des exigences.');
  await report(20, managed ? 'Lecture du catalogue de services' : 'Construction des lots');
  const { refs, services } = await loadRefs(db),
    prior = o.versionId ? await db.one<any>(`select * from estimate_versions where id = $1 and affair_id = $2`, [o.versionId, affairId]) : null,
    input = { findings, refs, services, clientName: a.clientName, lessons: await retainedLessons(db, affairId) };
  // Les volumes sont relus dans le dossier à chaque calcul ; ceux qu'une personne a saisis sont gardés.
  const read =
    managed || mixed
      ? runParams(findings).map((p): Param =>
          own && ['applications', 'applications_standard'].includes(p.key)
            ? { ...p, value: 1, status: 'hypothese', note: 'Application livrée par le projet : le dossier n’en cite aucune autre' }
            : p,
        )
      : [];
  const params = managed || mixed ? refreshParams(read, (prior?.params as Param[]) ?? []) : undefined;
  let base = managed
    ? buildManagedService(input, params)
    : staffing
      ? {
          lines: [] as DraftLine[],
          factors: [] as FactorRating[],
          params: [] as Param[],
          assumptions: [] as Assumption[],
          horizonMonths: 12,
          warnings: [] as string[],
        }
      : buildFixedPrice(input);
  if (!managed && !staffing && !mixed && base.params.length) {
    base.params = refreshParams(base.params, (prior?.params as Param[]) ?? []);
    base.horizonMonths = base.params.find((p) => p.key === 'duree_contrat')?.value ?? base.horizonMonths;
  }
  // Offre mixte : les travaux au forfait et le service récurrent se chiffrent côte à côte, sur la durée du contrat.
  if (mixed) {
    const run = buildManagedService(
        own
          ? {
              ...input,
              services: services.filter((s) => OWN_SERVICES.has(s.category) && s.nature !== 'transition' && s.driver !== 'applications_critiques'),
            }
          : input,
        params,
      ),
      build = base.lines.filter((l) => l.nature !== 'recurrent'),
      lines = [...build, ...run.lines],
      seen = new Set(base.assumptions.map((x) => normalize(x.text)));
    base = {
      lines,
      factors: base.factors,
      params: run.params,
      assumptions: [...base.assumptions, ...run.assumptions.filter((x) => !seen.has(normalize(x.text)))],
      horizonMonths: run.horizonMonths,
      warnings: uncovered(findings, lines),
    };
  }
  let rows: Record<string, unknown>[] = staffing ? await missionLines(db, affairId, book, t0.billableDaysPerMonth) : [],
    origin = 'regles',
    model: string | null = null;
  if (staffing && !rows.length) throw new FatalJobError('Aucune mission décrite : extrayez les missions avant de chiffrer.');
  if (a.serviceType === 'hybride') rows = await missionLines(db, affairId, book, t0.billableDaysPerMonth);
  const drafts: { line: DraftLine; origin: string }[] = base.lines.map((line) => ({ line, origin: 'regles' }));
  let fallback: string | null = null;
  if (!staffing) {
    const deep = await orRules(host, o.engine, 'chiffrage', async () => {
      await report(40, 'Plan d’activité proposé par le modèle');
      const codes = new Map(findings.map((f) => [f.code, f.id])),
        refKeys = new Map(refs.map((r) => [r.key, r])),
        r = await host.ai.run(db, {
          purpose: 'chiffrage',
          system: PRICING_SYSTEM,
          schema: pricingSchema,
          effort: 'high',
          affairId,
          userId: o.userId,
          context: `<exigences client="${attr(a.clientName)}">\n${findings.map((f) => `${f.code} [${f.category}, ${f.obligation}] ${inert(f.title)} : ${inert(f.statement)}`).join('\n')}\n</exigences>\n<profils>${packed([...book.byKey.values()].map((p) => ({ cle: p.key, nom: p.name })))}</profils>\n<abaques>${packed(refs.map((x) => ({ cle: x.key, libelle: x.label, unite: x.unit, bas: x.low, probable: x.likely, haut: x.high })))}</abaques>${input.lessons.length ? `\n<enseignements>\n${input.lessons.map((l) => `${inert(l.title)} : ${inert(l.content)}`).join('\n')}\n</enseignements>` : ''}${managed || mixed ? `\n<catalogue>${packed(services.map((s) => ({ code: s.code, nom: s.name, inducteur: s.driver, nature: s.nature, bas: s.low, probable: s.likely, haut: s.high })))}</catalogue>\n<inducteurs>${packed(base.params)}</inducteurs>` : ''}`,
          prompt: `Affaire : ${a.name}. Type d'offre : ${a.serviceType}.\nProposition du moteur de règles, à compléter ou à corriger :\n${JSON.stringify(base.lines.map((l) => ({ lot: l.lot, titre: l.title, jours: l.likely, manque: l.missing })))}`,
        });
      // Le modèle choisit et décrit le travail. La charge d'un service vient du catalogue et du volume lu, jamais de lui : sans volume, la ligne reste à compléter.
      const made = r.data.lignes.map((l): { line: DraftLine; origin: string } => {
        const ref = l.abaque ? refKeys.get(l.abaque) : null,
          service = l.service ? services.find((x) => x.code === l.service) : null,
          param = service ? base.params.find((p) => p.key === service.driver) : null,
          q = param?.value ?? null,
          notes: string[] = [];
        let [low, likely, high] = [l.jours_bas, l.jours_probable, l.jours_haut].sort((x, y) => x - y) as [number, number, number];
        const known = book.byKey.has(l.profil),
          said = likely,
          strange = !!ref && !service && likely > 0 && (likely < ref.low || likely > ref.high);
        if (service) {
          [low, likely, high] = [service.low, service.likely, service.high].map((x: number) => round(x * (q ?? 0), 2)) as [number, number, number];
          notes.push(
            `Service ${service.code} du catalogue : ${num(service.likely)} j par unité (${num(service.low)} à ${num(service.high)}).${q !== null && Math.abs(said - likely) > 0.2 * Math.max(said, likely) ? ` Le modèle proposait ${num(said)} j ; la charge retenue vient du catalogue.` : ''}`,
          );
          if (param?.status === 'hypothese') notes.push(`Quantité retenue par hypothèse : ${param.note ?? num(q)}.`);
          else if (param?.source && q !== null) notes.push(`Quantité tirée du dossier : ${truncate(param.source, 140)}`);
        } else if (ref)
          notes.push(
            `Abaque « ${ref.label} » : ${num(ref.low)} à ${num(ref.high)} j ${ref.unit}.${strange ? ` La ligne compte ${num(likely)} j : écart à justifier par le responsable d’activité.` : ''}`,
          );
        else notes.push('Charge estimée par le modèle, sans abaque : à confirmer par le responsable d’activité.');
        return {
          origin: 'claude',
          line: {
            phase: l.phase,
            lot: l.lot,
            family: l.famille,
            title: l.titre,
            description: l.description,
            nature: l.nature,
            profileKey: known ? l.profil : (ref?.profileKey ?? l.profil),
            seniority: l.seniorite,
            headcount: l.effectif,
            driver: service ? service.driver : (ref?.unit ?? 'estimation'),
            quantity: q,
            low,
            likely,
            high,
            assumptions: [...notes, ...l.hypotheses],
            risks: l.risques,
            deliverables: l.livrables,
            dependsOn: l.depend_de,
            findingIds: l.constats.map((x) => codes.get(x.trim())).filter((x): x is string => !!x),
            confidence: (!ref && !service) || strange || (service && (q === null || param?.status === 'hypothese')) ? 'basse' : l.confiance,
            missing: service && q === null ? `${param?.label ?? service.driver} : quantité absente du dossier` : l.manque,
            source: service ? `svc:${service.code}` : null,
          },
        };
      });
      const rated = r.data.facteurs
        .filter((f) => f.niveau === 2 || f.justification.trim().length > 9)
        .map((f): FactorRating => ({
          key: f.facteur,
          level: f.niveau,
          justification: f.justification,
          findingIds: f.constats.map((x) => codes.get(x)).filter((x): x is string => !!x),
          applied: f.niveau !== 2,
          origin: 'claude',
        }));
      model = r.model;
      origin = 'claude';
      drafts.splice(0, drafts.length, ...made);
      base = {
        ...base,
        factors: base.factors.map((f) => rated.find((x) => x.key === f.key) ?? f),
        assumptions: [...base.assumptions, ...r.data.hypotheses.map((text): Assumption => ({ text, origin: 'claude', status: 'a_valider' }))],
      };
    });
    fallback = deep.reason;
  }
  await report(75, 'Valorisation par la grille tarifaire');
  rows = [...drafts.map((d, i) => rowOf(d.line, book, i, d.origin)), ...rows].map((r, position) => ({ ...r, position }));
  return db.tx(async (t) => {
    let versionId: string,
      note = '';
    // L'état est relu ici, sous verrou : pendant le calcul, la version a pu être soumise ou approuvée. Un contenu figé ne se réécrit pas.
    let target = prior ? await t.one<any>(`select * from estimate_versions where id = $1 for update`, [prior.id]) : null;
    if (target && target.status !== 'brouillon') {
      const copy = await forkVersion(t, target.id, o.userId, `Recalcul de la version ${target.version}, figée pendant le calcul`);
      note = `La version ${target.version} a été figée pendant le calcul : elle n’a pas changé, le résultat est dans la version ${copy.version}.`;
      target = await t.one<any>(`select * from estimate_versions where id = $1`, [copy.id]);
    }
    if (target) {
      versionId = target.id;
      const wanted = o.lots?.length ? new Set(o.lots.map(lotKey)) : null,
        current = await t.q<any>(`select * from estimate_lines where version_id = $1 order by position`, [versionId]),
        dropped = droppedKeys(target);
      const twin = (k: any, r: Record<string, unknown>) =>
        (k.sourceKey && k.sourceKey === r.sourceKey) || ((!k.sourceKey || !r.sourceKey) && normalize(k.title) === normalize(String(r.title)));
      const keep = current.filter((l) => l.locked || l.origin === 'humain' || l.origin === 'import' || (wanted && !wanted.has(lotKey(l.lot)))),
        due = rows.filter((r) => (!wanted || wanted.has(lotKey(String(r.lot)))) && !keep.some((k) => twin(k, r))),
        fresh = due.filter((r) => !dropped.has(String(r.sourceKey)));
      await t.q(`delete from estimate_lines where version_id = $1 and not (id = any($2::text[]))`, [versionId, keep.map((k) => k.id)]);
      await t.insert(
        'estimate_lines',
        fresh.map((r) => ({ id: newId('lig'), versionId, ...r })),
      );
      const all = await t.q<any>(`select id, lot, phase from estimate_lines where version_id = $1`, [versionId]),
        order = [...new Set([...current.map((l) => lotKey(l.lot)), ...rows.map((r) => lotKey(String(r.lot)))])];
      for (const [i, l] of all
        .map((l, k) => ({ l, k }))
        .sort((x, y) => order.indexOf(lotKey(x.l.lot)) - order.indexOf(lotKey(y.l.lot)) || x.k - y.k)
        .entries())
        await t.update('estimate_lines', l.l.id, { position: i });
      // Les hypothèses que personne n'a validées suivent le nouveau calcul ; celles qui ont été validées ou saisies restent.
      const mine = (target.factors as FactorRating[]).filter((f) => f.origin === 'humain'),
        held = wanted
          ? (target.assumptions as Assumption[])
          : (target.assumptions as Assumption[]).filter((x) => x.status === 'validee' || x.origin === 'humain'),
        texts = new Set(held.map((x) => normalize(x.text))),
        term = (list: Param[]) => list.find((p) => p.key === 'duree_contrat')?.value ?? null;
      const months = term(base.params),
        next = wanted
          ? []
          : [...base.assumptions, ...base.warnings.map((text): Assumption => ({ text, origin: 'regles', status: 'a_valider' }))].filter(
              (x) => !texts.has(normalize(x.text)),
            );
      await t.update('estimate_versions', versionId, {
        factors: wanted ? target.factors : base.factors.map((f) => mine.find((x) => x.key === f.key) ?? f),
        params: base.params.length ? base.params : target.params,
        ...(months !== null && months !== term(target.params as Param[]) ? { horizonMonths: months } : {}),
        assumptions: [...held, ...next],
      });
      const totals = await recompute(t, versionId),
        absent = due.length - fresh.length;
      await journal(t, SYSTEM, {
        action: 'regenerer',
        objectType: 'chiffrage',
        objectId: versionId,
        affairId,
        summary: `Chiffrage V${target.version} régénéré${wanted ? ` sur ${plural(wanted.size, 'lot')}` : ''} : ${plural(keep.length, 'ligne conservée', 'lignes conservées')}, ${plural(fresh.length, 'ligne recalculée', 'lignes recalculées')}${absent ? `, ${plural(absent, 'ligne retirée par l’équipe, laissée', 'lignes retirées par l’équipe, laissées')} de côté` : ''}`,
        details: { montant: totals.sell, modele: model },
      });
    } else {
      const { estimateId, version } = await openEstimate(t, a, affairId, o.userId);
      versionId = newId('chv');
      await t.insert('estimate_versions', {
        id: versionId,
        estimateId,
        affairId,
        version,
        origin,
        rateCardId: book.cardId,
        horizonMonths: staffing ? 12 : base.horizonMonths,
        assumptions: [...base.assumptions, ...base.warnings.map((text): Assumption => ({ text, origin: 'regles', status: 'a_valider' }))],
        factors: base.factors,
        params: base.params,
        createdBy: o.userId,
      });
      await t.insert(
        'estimate_lines',
        rows.map((r) => ({ id: newId('lig'), versionId, ...r })),
      );
      const totals = await recompute(t, versionId);
      await journal(t, SYSTEM, {
        action: 'chiffrer',
        objectType: 'chiffrage',
        objectId: versionId,
        affairId,
        summary: `Chiffrage V${version} : ${plural(rows.length, 'ligne')}, ${num(totals.days)} jours${totals.incomplete ? `, ${plural(totals.incomplete, 'ligne')} à compléter` : ''}`,
        details: { montant: totals.sell, grille: book.cardName, moteur: origin, modele: model, ...(fallback ? { repli: fallback } : {}) },
      });
    }
    await notify(t, [o.userId], {
      kind: 'chiffrage',
      title: `Chiffrage prêt sur ${a.reference}`,
      body: [note || a.name, fallback].filter(Boolean).join('. '),
      link: `/affaires/${affairId}/chiffrage`,
      affairId,
    });
    return versionId;
  });
}
export const pricingJobs: Record<string, JobHandler> = {
  chiffrage: async (host, job, report) => {
    await generateEstimate(
      host,
      job.affairId!,
      { engine: job.payload.engine, userId: job.createdBy, versionId: job.payload.versionId, lots: job.payload.lots },
      report,
    );
  },
};

/** Réserve le numéro de la version suivante, et ouvre le chiffrage de l'affaire s'il n'existe pas. */
async function openEstimate(
  db: Db,
  a: { serviceType: string },
  affairId: string,
  userId: string | null,
): Promise<{ estimateId: string; version: number }> {
  const e = await db.one<any>(`select * from estimates where affair_id = $1 order by created_at limit 1 for update`, [affairId]),
    estimateId = e?.id ?? newId('chf'),
    version = (e?.currentVersion ?? 0) + 1;
  if (e) await db.update('estimates', estimateId, { currentVersion: version });
  else
    await db.insert('estimates', {
      id: estimateId,
      affairId,
      label: 'Offre de référence',
      kind: a.serviceType,
      currentVersion: version,
      createdBy: userId,
    });
  return { estimateId, version };
}
/** Copie une version figée dans un nouveau brouillon. L'original n'est jamais modifié. */
export async function forkVersion(
  db: Db,
  versionId: string,
  userId: string | null,
  note: string | null,
): Promise<{ id: string; version: number; lines: Map<string, string> }> {
  const v = (await db.one<any>(`select * from estimate_versions where id = $1 for update`, [versionId]))!,
    e = (await db.one<any>(`select * from estimates where id = $1 for update`, [v.estimateId]))!,
    id = newId('chv'),
    version = e.currentVersion + 1,
    lines = new Map<string, string>();
  await db.insert('estimate_versions', {
    id,
    estimateId: v.estimateId,
    affairId: v.affairId,
    version,
    baseVersionId: v.id,
    origin: 'humain',
    note,
    rateCardId: v.rateCardId,
    horizonMonths: v.horizonMonths,
    assumptions: v.assumptions,
    factors: v.factors,
    risks: v.risks,
    params: v.params,
    dropped: v.dropped,
    adjustment: v.adjustment,
    totals: v.totals,
    createdBy: userId,
  });
  await db.insert(
    'estimate_lines',
    (await db.q<any>(`select * from estimate_lines where version_id = $1 order by position`, [versionId])).map((l) => {
      const copy = newId('lig');
      lines.set(l.id, copy);
      return { ...l, id: copy, versionId: id };
    }),
  );
  await db.update('estimates', e.id, { currentVersion: version });
  return { id, version, lines };
}
/** Un calcul en cours peut encore changer la version : rien ne se soumet ni ne s'adopte avant sa fin. */
async function settled(c: Ctx<any, any>, v: any): Promise<void> {
  if (await c.db.one(`select 1 from jobs where affair_id = $1 and type = 'chiffrage' and status in ('en_attente', 'en_cours')`, [c.affair.id]))
    throw conflict('Un calcul est en cours sur ce chiffrage. Attendez son résultat avant de le soumettre.');
  const other = await c.db.one<any>(`select version from estimate_versions where estimate_id = $1 and id <> $2 and status = 'soumis'`, [
    v.estimateId,
    v.id,
  ]);
  if (other)
    throw conflict(
      `La version ${other.version} est déjà en validation : attendez la décision, ou retirez la demande, avant d’engager une autre version.`,
    );
  if (
    (v.params as Param[]).some((p) => p.key === 'duree_contrat' && p.value === null) &&
    (await c.db.one(`select 1 from estimate_lines where version_id = $1 and nature = 'recurrent' and days > 0`, [v.id]))
  )
    throw conflict(
      'La durée du contrat n’est pas connue : le service récurrent ne peut pas être engagé sur une durée supposée. Renseignez-la dans les volumes du service.',
    );
}

/* ---------- Lecture ---------- */
const hideCost = (t: Totals): Partial<Totals> => ({ ...t, cost: null, margin: null, marginRate: null });
async function readVersion(c: Ctx<any, any>, id: string): Promise<any> {
  const v = await c.db.one<any>(
    `select v.*, ${PERSON('u', 'author')}, r.name as rate_card_name from estimate_versions v left join users u on u.id = v.created_by left join rate_cards r on r.id = v.rate_card_id where v.id = $1 and v.affair_id = $2`,
    [id, c.affair.id],
  );
  if (!v) throw notFound('Chiffrage');
  return v;
}
const linesOf = (db: Db, versionId: string) =>
  db.q<any>(
    `select l.*, p.name as profile_name, p.key as profile_key, p.activity_id, ac.name as activity_name, ac.color as activity_color from estimate_lines l left join profiles p on p.id = l.profile_id left join activities ac on ac.id = p.activity_id where l.version_id = $1 order by l.position`,
    [versionId],
  );
/** Version modifiable, tenue sous verrou jusqu'à la fin de l'écriture : deux personnes qui touchent deux lignes au même moment passent l'une après l'autre, et le total compte les deux. */
const editable = async (c: Ctx<any, any>, id: string) => {
  await c.db.q(`select 1 from estimate_versions where id = $1 and affair_id = $2 for update`, [id, c.affair.id]);
  const v = await readVersion(c, id);
  if (v.status !== 'brouillon')
    throw conflict(
      `La version ${v.version} est figée (${ESTIMATE_STATUSES[v.status as EstimateStatus].toLowerCase()}). Reprenez-la dans une nouvelle version.`,
    );
  return v;
};
/** Un responsable d'activité ne modifie que les lignes de son activité ; celui qui porte l'affaire les modifie toutes. */
async function mayEdit(c: Ctx<any, any>, line: { profileId: string | null } | null): Promise<void> {
  if (c.reach === 'pilotage' && (c.relation.owner || c.relation.member || c.user.permissions.has('affaire.modifier.toutes'))) return;
  const act = line?.profileId ? (await c.db.one<any>(`select activity_id from profiles where id = $1`, [line.profileId]))?.activityId : null;
  if (act && c.user.leads.includes(act)) return;
  throw forbidden('Cette ligne relève d’une autre activité.');
}
export function riskOf(factors: FactorRating[]): { level: 'faible' | 'moyen' | 'eleve'; complexity: number } {
  const on = factors.filter((f) => f.applied && f.level > 2),
    high = on.filter((f) => f.level >= 4).length;
  return {
    level: high >= 3 ? 'eleve' : high >= 1 || on.length >= 5 ? 'moyen' : 'faible',
    complexity: on.length ? round(on.reduce((n, f) => n + f.level, 0) / on.length, 1) : 2,
  };
}
/** Écart avec la dernière version passée par un circuit : sous le seuil et sans dégradation de marge, une version corrective peut être adoptée sans nouveau circuit. Les corrections successives se cumulent, puisque la référence ne bouge pas. */
async function changeFrom(
  db: Db,
  v: any,
): Promise<{ approvedId: string; approvedVersion: number; amountPct: number; minor: boolean; why: string } | null> {
  const p = await db.one<any>(
    `select v.id, v.version, v.totals, v.horizon_months from estimate_versions v join approvals a on a.object_type = 'chiffrage' and a.object_id = v.id and a.status = 'approuve' where v.estimate_id = $1 and v.id <> $2 and exists (select 1 from estimate_versions x where x.estimate_id = $1 and x.status = 'approuve') order by a.finished_at desc limit 1`,
    [v.estimateId, v.id],
  );
  if (!p) return null;
  const t = await thresholds(db),
    here = new Set((await db.q<any>(`select distinct lot from estimate_lines where version_id = $1`, [v.id])).map((x) => lotKey(x.lot))),
    gone = (await db.q<any>(`select distinct lot from estimate_lines where version_id = $1`, [p.id])).filter((x) => !here.has(lotKey(x.lot))),
    amountPct = p.totals.sell ? ((v.totals.sell - p.totals.sell) / p.totals.sell) * 100 : 100,
    lots = new Set((await db.q<any>(`select distinct lot from estimate_lines where version_id = $1`, [p.id])).map((x) => lotKey(x.lot))),
    added = (await db.q<any>(`select distinct lot from estimate_lines where version_id = $1`, [v.id])).filter((x) => !lots.has(lotKey(x.lot))),
    loss = p.totals.marginRate !== null && v.totals.marginRate !== null ? p.totals.marginRate - v.totals.marginRate : 0;
  const why =
    Math.abs(amountPct) > t.revalidationPct
      ? `le montant évolue de ${num(round(amountPct, 1))} %, au-delà du seuil de ${num(t.revalidationPct)} %`
      : added.length
        ? `un lot a été ajouté (${added[0].lot})`
        : gone.length
          ? `un lot a été retiré (${gone[0].lot})`
          : loss > 0.01
            ? 'la marge baisse de plus d’un point'
            : p.horizonMonths !== v.horizonMonths
              ? 'la durée d’engagement change'
              : '';
  return { approvedId: p.id, approvedVersion: p.version, amountPct: round(amountPct, 2), minor: !why, why };
}
const lineInput = z.object({
  phase: z.string().trim().max(80).default(''),
  lot: z.string().trim().min(1).max(100),
  family: z.enum(Object.keys(WORK_FAMILIES) as [WorkFamily, ...WorkFamily[]]),
  title: z.string().trim().min(4).max(180),
  description: z.string().trim().min(10, 'décrivez le travail à réaliser').max(1500),
  nature: z.enum(Object.keys(LINE_NATURES) as [LineNature, ...LineNature[]]).default('ponctuel'),
  profileId: z.string().nullish(),
  seniority: z.enum(Object.keys(SENIORITIES) as [Seniority, ...Seniority[]]).default('confirme'),
  headcount: z.number().min(0.1).max(50).default(1),
  driver: z.string().trim().max(120).nullish(),
  quantity: z.number().min(0).nullish(),
  lowDays: z.number().min(0).max(20000),
  baseDays: z.number().min(0).max(20000),
  highDays: z.number().min(0).max(20000),
  confidence: z.enum(Object.keys(CONFIDENCES) as [Confidence, ...Confidence[]]).default('moyenne'),
  assumptions: z.array(z.string().trim().min(3).max(400)).max(12).default([]),
  risks: z.array(z.string().trim().max(300)).max(8).default([]),
  deliverables: z.array(z.string().trim().max(200)).max(8).default([]),
  dependsOn: z.array(z.string().trim().min(3).max(200)).max(12).default([]),
  findingIds: z.array(z.string()).max(100).default([]),
  dailyRate: z.number().positive().max(5000).nullish(),
  dailyCost: z.number().positive().max(5000).nullish(),
  rateReason: z.string().trim().max(200).optional(),
  locked: z.boolean().optional(),
});
const ordered = (l: { lowDays: number; baseDays: number; highDays: number }) => {
  if (!(l.lowDays <= l.baseDays && l.baseDays <= l.highDays))
    throw invalid('La charge basse doit être inférieure à la charge probable, elle-même inférieure à la charge haute.');
};

export const pricingRoutes: Route[] = [
  route({
    method: 'POST',
    path: '/affaires/:affairId/chiffrages',
    tag: 'Chiffrage',
    summary: 'Construire un chiffrage, ou en régénérer des lots',
    access: { affaire: 'chiffrage.modifier' },
    body: z.object({ engine: z.enum(MODES).default('auto'), versionId: z.string().nullish(), lots: z.array(z.string()).max(40).optional() }),
    async handler(c) {
      if (c.affair.stage === 'qualification') throw conflict('L’affaire est encore en qualification : l’analyse doit précéder le chiffrage.');
      if (c.reach !== 'pilotage') throw forbidden('La construction du chiffrage revient à celui qui porte l’affaire.');
      if (await c.db.one(`select 1 from jobs where affair_id = $1 and type = 'chiffrage' and status in ('en_attente', 'en_cours')`, [c.affair.id]))
        throw conflict('Un chiffrage est déjà en cours de calcul.');
      if (c.body.lots?.length && !c.body.versionId) throw invalid('Précisez la version à régénérer.');
      if (c.body.versionId) await editable(c, c.body.versionId);
      return { jobId: await enqueue(c.db, 'chiffrage', c.body, { affairId: c.affair.id, userId: c.user.id }) };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/chiffrages',
    tag: 'Chiffrage',
    summary: 'Lister les versions de chiffrage',
    access: { affaire: 'chiffrage.voir' },
    async handler(c) {
      const rows = await c.db.q<any>(
          `select v.id, v.version, v.status, v.origin, v.note, v.totals, v.horizon_months, v.created_at, v.updated_at, v.submitted_at, v.approved_at, v.base_version_id, ${PERSON('u', 'author')} from estimate_versions v left join users u on u.id = v.created_by where v.affair_id = $1 order by v.version desc`,
          [c.affair.id],
        ),
        costs = c.can('chiffrage.couts.voir');
      return rows.map((v) => ({ ...v, totals: costs ? v.totals : hideCost(v.totals) }));
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/chiffrages/:versionId',
    tag: 'Chiffrage',
    summary: 'Lire une version complète',
    access: { affaire: 'chiffrage.voir' },
    async handler(c) {
      const v = await readVersion(c, c.params.versionId!),
        lines = await linesOf(c.db, v.id),
        costs = c.can('chiffrage.couts.voir'),
        s = await scaleOf(c.db),
        codes = new Map((await c.db.q<any>(`select id, code, title from findings where affair_id = $1`, [c.affair.id])).map((f) => [f.id, f])),
        steer =
          c.reach === 'pilotage' &&
          c.can('chiffrage.modifier') &&
          (c.relation.owner || c.relation.member || c.user.permissions.has('affaire.modifier.toutes'));
      const cards = await usableCards(c.db, c.affair as any),
        profiles = await c.db.q<any>(
          `select p.id, p.key, p.name, p.activity_id, coalesce((select jsonb_object_agg(r.seniority, r.daily_rate) from rates r where r.profile_id = p.id and r.rate_card_id = $1), '{}') as rates from profiles p where p.active order by p.position`,
          [v.rateCardId],
        );
      return {
        ...v,
        totals: costs ? v.totals : hideCost(v.totals),
        costsVisible: costs,
        dropped: (v.dropped as any[]).map((l) => ({
          id: l.id,
          title: l.title,
          lot: l.lot,
          nature: l.nature,
          days: l.days,
          amount: lineAmount(l, v.horizonMonths),
        })),
        risk: riskOf(v.factors),
        dispersion: dispersion(lines, v.horizonMonths),
        ...(costs
          ? {
              minMargin: (await thresholds(c.db)).minMarginRate,
              belowMargin: v.totals.marginRate !== null && v.totals.marginRate < (await thresholds(c.db)).minMarginRate,
            }
          : {}),
        // Exigences que le client a modifiées depuis ce calcul : le prix ne les a pas encore reprises.
        outdated:
          v.status === 'brouillon'
            ? await c.db.q(
                `select code, title from findings where affair_id = $1 and superseded is not null and (superseded->>'at')::timestamptz > $2 and status <> 'rejete' order by code`,
                [c.affair.id, v.createdAt],
              )
            : [],
        change:
          v.status === 'brouillon'
            ? await changeFrom(c.db, v).then((x) => (x && !costs && x.why.startsWith('la marge') ? { ...x, why: 'la marge évolue' } : x))
            : null,
        scale: s,
        cards,
        profiles,
        canSteer: steer && v.status === 'brouillon',
        lines: lines.map((l) => ({
          ...l,
          dailyCost: costs ? l.dailyCost : null,
          findings: l.findingIds.map((id: string) => codes.get(id)).filter(Boolean),
          factors: isFixed(l) ? [] : factorEffect(l.family, v.factors, s.scale, s.cap).detail,
          canEdit: v.status === 'brouillon' && c.can('chiffrage.modifier') && (steer || (!!l.activityId && c.user.leads.includes(l.activityId))),
        })),
        factors: (v.factors as FactorRating[]).map((f) => ({
          ...f,
          label: FACTORS[f.key].label,
          question: FACTORS[f.key].question,
          families: FACTORS[f.key].families,
          findings: f.findingIds.map((id) => codes.get(id)).filter(Boolean),
        })),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/chiffrages/import',
    tag: 'Chiffrage',
    summary: 'Créer un chiffrage depuis un classeur du cabinet',
    access: { affaire: 'chiffrage.modifier' },
    upload: { fichier: 'Classeur .xlsx du cabinet.' },
    async handler(c) {
      if (c.affair.stage === 'qualification') throw conflict('L’affaire est encore en qualification : l’analyse doit précéder le chiffrage.');
      if (c.reach !== 'pilotage') throw forbidden('La construction du chiffrage revient à celui qui porte l’affaire.');
      const f = (await c.request.formData()).get('fichier');
      if (!(f instanceof File)) throw invalid('Aucun fichier reçu.');
      const r = await importOwn(c, f.name, new Uint8Array(await f.arrayBuffer()));
      await journal(
        c.db,
        c.user,
        {
          action: 'importer',
          objectType: 'chiffrage',
          objectId: r.id,
          affairId: c.affair.id,
          summary: `Chiffrage V${r.version} créé depuis « ${f.name} » : ${plural(r.added, 'ligne')}`,
          details: { avertissements: r.warnings },
        },
        c.requestId,
      );
      return r;
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/chiffrages/:versionId/copie',
    tag: 'Chiffrage',
    summary: 'Reprendre une version dans un nouveau brouillon',
    access: { affaire: 'chiffrage.modifier' },
    body: z.object({ note: z.string().trim().max(400).optional() }),
    async handler(c) {
      const v = await readVersion(c, c.params.versionId!);
      if (c.reach !== 'pilotage') throw forbidden();
      const r = await forkVersion(c.db, v.id, c.user.id, c.body.note ?? `Reprise de la version ${v.version}`);
      await journal(
        c.db,
        c.user,
        {
          action: 'copier',
          objectType: 'chiffrage',
          objectId: r.id,
          affairId: c.affair.id,
          summary: `Version ${r.version} ouverte à partir de la version ${v.version}`,
          details: c.body,
        },
        c.requestId,
      );
      return { id: r.id, version: r.version };
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId/chiffrages/:versionId',
    tag: 'Chiffrage',
    summary: 'Régler la durée, la grille, la prudence, les hypothèses',
    access: { affaire: 'chiffrage.modifier' },
    body: z
      .object({
        note: z.string().trim().max(400).nullable(),
        horizonMonths: z.number().int().min(1).max(120),
        rateCardId: z.string(),
        assumptions: z
          .array(
            z.object({
              text: z.string().trim().min(3).max(500),
              origin: z.string().default('humain'),
              findingId: z.string().nullish(),
              status: z.enum(['a_valider', 'validee']),
            }),
          )
          .max(80),
        adjustment: z
          .object({
            mode: z.enum(['p50', 'p80', 'p90', 'montant']),
            amount: z.number().min(-10_000_000).max(10_000_000).default(0),
            days: z.number().default(0),
            reason: z.string().trim().min(8, 'justifiez l’ajustement').max(400),
          })
          .nullable(),
        restoreLines: z.array(z.string()).min(1).max(200),
      })
      .partial(),
    async handler(c) {
      const v = await editable(c, c.params.versionId!),
        b = patchOf(c);
      await mayEdit(c, null);
      const { restoreLines, ...set } = b,
        who = `${c.user.firstName} ${c.user.lastName}`;
      if (set.adjustment) set.adjustment = { ...set.adjustment, by: who };
      // La durée réglée ici est la même que celle des volumes : un recalcul ne doit pas revenir à l'ancienne.
      const params =
        (v.params as Param[]).some((p) => p.key === 'duree_contrat') && set.horizonMonths && set.horizonMonths !== v.horizonMonths
          ? {
              params: (v.params as Param[]).map((p) =>
                p.key === 'duree_contrat'
                  ? { ...p, value: set.horizonMonths, status: 'hypothese' as const, by: who, note: `Durée fixée par ${who}` }
                  : p,
              ),
            }
          : {};
      await c.db.update('estimate_versions', v.id, {
        ...set,
        ...params,
        ...(restoreLines ? { dropped: (v.dropped as any[]).filter((x) => !restoreLines.includes(x.id)) } : {}),
      });
      if (restoreLines) await putBack(c, v, restoreLines);
      if (b.rateCardId && b.rateCardId !== v.rateCardId) {
        const book = await rateBook(c.db, c.affair as any, b.rateCardId);
        if (book.cardId !== b.rateCardId) throw invalid('Cette grille n’est pas utilisable pour ce client ou n’est plus valide.');
        for (const l of await c.db.q<any>(
          `select * from estimate_lines where version_id = $1 and (rate_source like 'Grille %' or rate_source is null) and profile_id is not null`,
          [v.id],
        )) {
          const r = book.rates.get(`${l.profileId}|${l.seniority}`);
          await c.db.update('estimate_lines', l.id, {
            dailyRate: r?.dailyRate ?? null,
            dailyCost: r?.dailyCost ?? null,
            rateSource: r?.source ?? null,
            missing: r ? (l.missing === NO_RATE ? null : l.missing) : (l.missing ?? NO_RATE),
          });
        }
      }
      const t = await recompute(c.db, v.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'modifier',
          objectType: 'chiffrage',
          objectId: v.id,
          affairId: c.affair.id,
          summary: `Chiffrage V${v.version} : ${Object.keys(b)
            .map(
              (k) =>
                ({
                  note: 'note',
                  horizonMonths: 'durée',
                  rateCardId: 'grille tarifaire',
                  assumptions: 'hypothèses',
                  adjustment: 'niveau de prudence',
                  restoreLines: 'lignes retirées remises en place',
                })[k] ?? k,
            )
            .join(', ')}`,
          details: { ...b, montant: t.sell },
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'PUT',
    path: '/affaires/:affairId/chiffrages/:versionId/facteurs',
    tag: 'Chiffrage',
    summary: 'Coter les facteurs de complexité',
    access: { affaire: 'chiffrage.modifier' },
    body: z.object({
      factors: z
        .array(
          z.object({
            key: z.enum(Object.keys(FACTORS) as [FactorKey, ...FactorKey[]]),
            level: z.number().int().min(1).max(5),
            justification: z.string().trim().max(800),
            applied: z.boolean(),
          }),
        )
        .min(1)
        .max(12),
    }),
    async handler(c) {
      const v = await editable(c, c.params.versionId!),
        old = new Map((v.factors as FactorRating[]).map((f) => [f.key, f]));
      if (c.reach === 'contribution') throw forbidden();
      for (const f of c.body.factors)
        if (f.level !== 2 && f.applied && f.justification.length < 10)
          throw invalid(`« ${FACTORS[f.key].label} » : un ajustement doit être justifié.`);
      const next = (v.factors as FactorRating[]).map((f) => {
          const n = c.body.factors.find((x) => x.key === f.key);
          return n && (n.level !== f.level || n.justification !== f.justification || n.applied !== f.applied)
            ? { ...f, ...n, origin: 'humain' as const }
            : f;
        }),
        added = c.body.factors.filter((f) => !old.has(f.key)).map((f) => ({ ...f, findingIds: [], origin: 'humain' as const }));
      await c.db.update('estimate_versions', v.id, { factors: [...next, ...added] });
      const before = v.totals.sell,
        t = await recompute(c.db, v.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'coter',
          objectType: 'chiffrage',
          objectId: v.id,
          affairId: c.affair.id,
          summary: `Facteurs de complexité modifiés sur la V${v.version} : ${euros(before)} vers ${euros(t.sell)}`,
          details: { facteurs: c.body.factors },
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'PUT',
    path: '/affaires/:affairId/chiffrages/:versionId/inducteurs',
    tag: 'Chiffrage',
    summary: 'Renseigner les volumes d’un service récurrent',
    access: { affaire: 'chiffrage.modifier' },
    body: z.object({
      params: z
        .array(
          z.object({
            key: z.string(),
            value: z.number().min(0).nullable(),
            status: z.enum(['dossier', 'hypothese', 'absent']),
            note: z.string().trim().max(400).nullable(),
          }),
        )
        .min(1)
        .max(30),
    }),
    async handler(c) {
      const v = await editable(c, c.params.versionId!),
        findings = await loadFindings(c.db, c.affair.id),
        known = (v.params as Param[]).length ? (v.params as Param[]) : runParams(findings),
        who = `${c.user.firstName} ${c.user.lastName}`;
      await mayEdit(c, null);
      let params = known.map((p): Param => {
        const n = c.body.params.find((x) => x.key === p.key);
        if (!n || (n.value === p.value && n.note === p.note)) return p;
        if (n.value === null) return { ...p, value: null, status: 'absent', note: null, by: who };
        if (n.value === p.value) return { ...p, note: n.note };
        if (!n.note || n.note.length < 8) throw invalid(`« ${p.label} » : indiquez d’où vient la valeur saisie.`);
        return {
          ...p,
          value: n.value,
          status: n.status === 'dossier' ? 'dossier' : 'hypothese',
          note: n.note,
          source: n.status === 'dossier' ? n.note : p.source,
          by: who,
        };
      });
      const was = new Map(known.map((p) => [p.key, p.value])),
        valueOf = (k: string) => params.find((p) => p.key === k)?.value ?? null,
        moved = (k: string) => valueOf(k) !== (was.get(k) ?? null);
      // Les autres applications se déduisent du total et des critiques, tant que personne n'a fixé leur nombre.
      if ((moved('applications') || moved('applications_critiques')) && !moved('applications_standard'))
        params = params.map((p) =>
          p.key === 'applications_standard' && !p.by
            ? {
                ...p,
                value: standardApps(valueOf('applications'), valueOf('applications_critiques')),
                status: valueOf('applications') === null ? 'absent' : 'hypothese',
                note: `Calcul : ${num(valueOf('applications'))} applications moins ${num(valueOf('applications_critiques') ?? 0)} critiques`,
              }
            : p,
        );
      const { refs, services } = await loadRefs(c.db),
        changed = new Set(params.map((p) => p.key).filter(moved)),
        fresh = buildManagedService({ findings, refs, services, clientName: '' }, params),
        book = await rateBook(c.db, c.affair as any, v.rateCardId),
        current = await c.db.q<any>(`select * from estimate_lines where version_id = $1 order by position`, [v.id]),
        dropped = droppedKeys(v),
        catalogued = current.some((l) => l.sourceKey?.startsWith('svc:')) || !current.some((l) => l.origin === 'claude');
      const report = { updated: 0, added: [] as string[], kept: [] as string[], removed: [] as string[] };
      let position = current.reduce((n, l) => Math.max(n, l.position), -1) + 1;
      // Seules les lignes liées à un volume modifié bougent. Une ligne retirée ne revient pas, une ligne verrouillée garde sa charge.
      for (const s of services.filter((x) => changed.has(x.driver))) {
        const key = `svc:${s.code}`,
          old = current.find((l) => l.sourceKey === key) ?? current.find((l) => !l.sourceKey && normalize(l.title) === normalize(s.name)),
          line = fresh.lines.find((l) => l.source === key),
          row = line && rowOf(line, book, old?.position ?? position, 'regles'),
          before = was.get(s.driver) ?? null,
          now = valueOf(s.driver);
        if (old?.locked) report.kept.push(old.title);
        else if (old) {
          // Une charge calée par Claude garde son calage : elle suit le volume en proportion.
          const k = old.origin === 'claude' && before && now ? now / before : null,
            load =
              k !== null
                ? { quantity: now, lowDays: round(old.lowDays * k, 2), baseDays: round(old.baseDays * k, 2), highDays: round(old.highDays * k, 2) }
                : row
                  ? {
                      quantity: row.quantity,
                      lowDays: row.lowDays,
                      baseDays: row.baseDays,
                      highDays: row.highDays,
                      assumptions: row.assumptions,
                      confidence: row.confidence,
                    }
                  : { quantity: now, lowDays: 0, baseDays: 0, highDays: 0 };
          await c.db.update('estimate_lines', old.id, {
            ...load,
            sourceKey: key,
            missing: row?.missing ?? (old.dailyRate === null ? NO_RATE : null),
          });
          report.updated++;
        } else if (dropped.has(key)) report.removed.push(s.name);
        else if (row && now !== null && catalogued) {
          await c.db.insert('estimate_lines', { id: newId('lig'), versionId: v.id, ...row });
          position++;
          report.added.push(s.name);
        }
      }
      const months = changed.has('duree_contrat') ? valueOf('duree_contrat') : null,
        about = (x: Assumption) => params.some((p) => x.text.startsWith(`${p.label} : `)),
        absent = params.filter(
          (p) => p.value === null && (p.key === 'duree_contrat' || fresh.lines.some((l) => l.driver.startsWith(p.label.toLowerCase()))),
        );
      const notes: Assumption[] = [
          ...params
            .filter((p) => p.status === 'hypothese' && p.by)
            .map((p): Assumption => ({
              text: `${p.label} : ${num(p.value)} ${p.unit}, valeur retenue par hypothèse. ${p.note}`,
              origin: 'humain',
              status: 'a_valider',
            })),
          ...absent.map((p): Assumption => ({
            text: `${p.label} : donnée absente du dossier, à confirmer avant tout engagement.`,
            origin: 'regles',
            status: 'a_valider',
          })),
        ],
        said = new Set(notes.map((x) => x.text));
      await c.db.update('estimate_versions', v.id, {
        params,
        ...(months ? { horizonMonths: months } : {}),
        assumptions: [
          ...(v.assumptions as Assumption[]).filter(
            (x) => said.has(x.text) || !(about(x) && / : donnée absente du dossier|, valeur retenue par hypothèse\. /.test(x.text)),
          ),
          ...notes.filter((x) => !(v.assumptions as Assumption[]).some((y) => y.text === x.text)),
        ],
      });
      const t = await recompute(c.db, v.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'renseigner',
          objectType: 'chiffrage',
          objectId: v.id,
          affairId: c.affair.id,
          summary: `Volumes du service modifiés sur la V${v.version} : ${[...changed].map((k) => params.find((p) => p.key === k)!.label.toLowerCase()).join(', ') || 'provenance'}`,
          details: { volumes: c.body.params, montant: t.sell, bilan: report },
        },
        c.requestId,
      );
      return report;
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/chiffrages/:versionId/lignes',
    tag: 'Chiffrage',
    summary: 'Ajouter une ligne',
    access: { affaire: 'chiffrage.modifier' },
    body: lineInput,
    async handler(c) {
      const v = await editable(c, c.params.versionId!);
      await mayEdit(c, { profileId: c.body.profileId ?? null });
      ordered(c.body);
      const id = newId('lig'),
        position = ((await c.db.one<any>(`select max(position) as n from estimate_lines where version_id = $1`, [v.id]))?.n ?? -1) + 1,
        { rateReason, ...b } = c.body;
      await c.db.insert('estimate_lines', {
        ...b,
        ...(await ratePatch(c, v, b, rateReason)),
        id,
        versionId: v.id,
        position,
        origin: 'humain',
        locked: true,
      });
      await recompute(c.db, v.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'ajouter',
          objectType: 'chiffrage',
          objectId: v.id,
          affairId: c.affair.id,
          summary: `Ligne ajoutée à la V${v.version} : ${b.title}, ${num(b.baseDays)} j`,
        },
        c.requestId,
      );
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/affaires/:affairId/chiffrages/:versionId/lignes/:lineId',
    tag: 'Chiffrage',
    summary: 'Modifier une ligne',
    access: { affaire: 'chiffrage.modifier' },
    body: lineInput.partial(),
    async handler(c) {
      const v = await editable(c, c.params.versionId!),
        l = await c.db.one<any>(`select * from estimate_lines where id = $1 and version_id = $2`, [c.params.lineId, v.id]),
        { rateReason, ...b } = patchOf(c);
      if (!l) throw notFound('Ligne');
      await mayEdit(c, l);
      if (b.dailyCost !== undefined && !c.can('chiffrage.couts.voir')) throw forbidden('Vous ne pouvez pas modifier un coût interne.');
      ordered({ ...l, ...b });
      const rate =
          'dailyRate' in b || 'profileId' in b || 'seniority' in b ? await ratePatch(c, v, { ...l, ...b, dailyRate: b.dailyRate }, rateReason) : {},
        /* Un volume sans charge ne débloque rien : la ligne vaudrait 0 €. */ filled =
          l.missing && l.missing !== NO_RATE && b.baseDays > 0 ? { missing: null } : {},
        content = Object.keys(b).some((k) => k !== 'locked');
      await c.db.update('estimate_lines', l.id, { ...b, ...filled, ...rate, ...(content ? { origin: 'humain', locked: b.locked ?? true } : {}) });
      // Les autres lignes la citent par son intitulé : elles suivent le changement de nom.
      if (b.title && b.title !== l.title)
        for (const x of await c.db.q<any>(`select id, depends_on from estimate_lines where version_id = $1 and depends_on @> $2::jsonb`, [
          v.id,
          JSON.stringify([l.title]),
        ]))
          await c.db.update('estimate_lines', x.id, { dependsOn: x.dependsOn.map((t: string) => (t === l.title ? b.title : t)) });
      await recompute(c.db, v.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'modifier',
          objectType: 'chiffrage',
          objectId: v.id,
          affairId: c.affair.id,
          summary: `Ligne modifiée sur la V${v.version} : ${l.title}`,
          details: { avant: Object.fromEntries(Object.keys(b).map((k) => [k, l[k]])), apres: b, motif: rateReason },
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'DELETE',
    path: '/affaires/:affairId/chiffrages/:versionId/lignes/:lineId',
    tag: 'Chiffrage',
    summary: 'Retirer une ligne',
    access: { affaire: 'chiffrage.modifier' },
    async handler(c) {
      const v = await editable(c, c.params.versionId!),
        l = await c.db.one<any>(`select * from estimate_lines where id = $1 and version_id = $2`, [c.params.lineId, v.id]);
      if (!l) throw notFound('Ligne');
      await mayEdit(c, l);
      await c.db.remove('estimate_lines', l.id);
      await c.db.update('estimate_versions', v.id, { dropped: [...v.dropped, l] });
      await recompute(c.db, v.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'retirer',
          objectType: 'chiffrage',
          objectId: v.id,
          affairId: c.affair.id,
          summary: `Ligne retirée de la V${v.version} : ${l.title}, ${num(l.days)} j`,
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/chiffrages/:versionId/comparaison',
    tag: 'Chiffrage',
    summary: 'Comparer deux versions',
    access: { affaire: 'chiffrage.voir' },
    query: z.object({ avec: z.string() }),
    async handler(c) {
      const [b, a] = [await readVersion(c, c.params.versionId!), await readVersion(c, c.query.avec)],
        costs = c.can('chiffrage.couts.voir'),
        la = await linesOf(c.db, a.id),
        lb = await linesOf(c.db, b.id),
        key = (l: any) => `${lotKey(l.lot)}|${normalize(l.title)}`,
        ma = new Map(la.map((l) => [key(l), l])),
        mb = new Map(lb.map((l) => [key(l), l])),
        amount = (l: any, m: number) => (l ? lineAmount(l, m) : 0);
      const rows = [...new Set([...ma.keys(), ...mb.keys()])]
        .map((k) => {
          const x = ma.get(k),
            y = mb.get(k);
          return {
            lot: (y ?? x).lot,
            title: (y ?? x).title,
            change: !x
              ? 'ajoutee'
              : !y
                ? 'retiree'
                : x.days !== y.days || x.dailyRate !== y.dailyRate || x.seniority !== y.seniority || x.profileId !== y.profileId
                  ? 'modifiee'
                  : 'identique',
            before: x ? { days: x.days, dailyRate: x.dailyRate, profile: x.profileName, seniority: x.seniority } : null,
            after: y ? { days: y.days, dailyRate: y.dailyRate, profile: y.profileName, seniority: y.seniority } : null,
            delta: Math.round(amount(y, b.horizonMonths) - amount(x, a.horizonMonths)),
          };
        })
        .filter((r) => r.change !== 'identique')
        .sort((p, q) => Math.abs(q.delta) - Math.abs(p.delta));
      return {
        from: { id: a.id, version: a.version, totals: costs ? a.totals : hideCost(a.totals) },
        to: { id: b.id, version: b.version, totals: costs ? b.totals : hideCost(b.totals) },
        rows,
        factors: (b.factors as FactorRating[])
          .map((f) => ({
            key: f.key,
            label: FACTORS[f.key].label,
            before: (a.factors as FactorRating[]).find((x) => x.key === f.key)?.level ?? 2,
            after: f.level,
          }))
          .filter((f) => f.before !== f.after),
      };
    },
  }),
  route({
    method: 'GET',
    path: '/affaires/:affairId/chiffrages/:versionId/export',
    tag: 'Chiffrage',
    summary: 'Exporter en Excel',
    access: { affaire: 'chiffrage.voir' },
    async handler(c) {
      const v = await readVersion(c, c.params.versionId!),
        a = await affairName(c.db, c.affair.id);
      await meter(c.db, 'exports');
      return file(await estimateWorkbook(c.db, v.id, c.can('chiffrage.couts.voir')), `${a.reference} Chiffrage V${v.version}.xlsx`, XLSX);
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/chiffrages/:versionId/import',
    tag: 'Chiffrage',
    summary: 'Reprendre un classeur Excel modifié',
    access: { affaire: 'chiffrage.modifier' },
    upload: { fichier: 'Classeur exporté par Adjugo, puis modifié.' },
    async handler(c) {
      const v = await readVersion(c, c.params.versionId!),
        f = (await c.request.formData()).get('fichier');
      if (c.reach !== 'pilotage') throw forbidden();
      if (!(f instanceof File)) throw invalid('Aucun fichier reçu.');
      const r = await importWorkbook(c, v, f.name, new Uint8Array(await f.arrayBuffer()));
      await journal(
        c.db,
        c.user,
        {
          action: 'importer',
          objectType: 'chiffrage',
          objectId: r.id,
          affairId: c.affair.id,
          summary: `Version ${r.version} créée depuis « ${f.name} » : ${plural(r.changed, 'ligne modifiée', 'lignes modifiées')}, ${plural(r.added, 'ligne ajoutée', 'lignes ajoutées')}, ${plural(r.removed, 'ligne retirée', 'lignes retirées')}`,
          details: { avertissements: r.warnings },
        },
        c.requestId,
      );
      return r;
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/chiffrages/:versionId/soumission',
    tag: 'Chiffrage',
    summary: 'Soumettre au circuit de validation',
    access: { affaire: 'chiffrage.modifier' },
    body: z.object({ note: z.string().trim().max(600).optional() }),
    async handler(c) {
      const v = await editable(c, c.params.versionId!);
      if (c.reach !== 'pilotage') throw forbidden('La soumission revient à celui qui porte l’affaire.');
      if (['qualification', 'analyse', 'contribution', 'staffing', 'audit'].includes(c.affair.stage))
        throw conflict('Le chiffrage se soumet après la clôture de l’audit qualité. Vous pouvez continuer à le préparer.');
      const lines = await linesOf(c.db, v.id),
        bad = lines.filter((l) => l.missing || (l.days > 0 && l.dailyRate === null)),
        t = v.totals as Totals;
      if (!lines.length || !t.sell) throw invalid('Ce chiffrage est vide.');
      await settled(c, v);
      if (bad.length)
        throw conflict(
          `${plural(bad.length, 'ligne')} à compléter avant soumission : ${bad
            .slice(0, 3)
            .map((l) => l.title)
            .join(' ; ')}${bad.length > 3 ? '…' : ''}`,
        );
      const risk = riskOf(v.factors),
        change = await changeFrom(c.db, v);
      await c.db.update('estimate_versions', v.id, { status: 'soumis', submittedAt: new Date().toISOString(), note: c.body.note ?? v.note });
      const id = await startApproval(c, {
        type: 'chiffrage',
        objectId: v.id,
        summary: `Version ${v.version} : ${euros(t.sell)}, ${num(t.days + (t.adjustmentDays ?? 0))} jours${t.adjustmentDays ? ` dont ${num(t.adjustmentDays)} de provision` : ''}${change ? `. Révision de la version ${change.approvedVersion} : ${change.why || 'écart mineur'}` : ''}`,
        context: {
          amount: t.sell,
          marginRate: t.marginRate,
          serviceType: c.affair.serviceType,
          divisionId: c.affair.divisionId,
          riskLevel: risk.level,
          complexity: risk.complexity,
          activityIds: [...new Set(lines.map((l) => l.activityId).filter(Boolean))],
          ownerId: c.affair.ownerId,
        },
      });
      return { id };
    },
  }),
  route({
    method: 'POST',
    path: '/affaires/:affairId/chiffrages/:versionId/adoption',
    tag: 'Chiffrage',
    summary: 'Adopter une correction mineure sans nouveau circuit',
    access: { affaire: 'chiffrage.modifier' },
    body: z.object({ reason: z.string().trim().min(10, 'expliquez la correction').max(600) }),
    async handler(c) {
      const v = await editable(c, c.params.versionId!),
        change = await changeFrom(c.db, v),
        lines = await linesOf(c.db, v.id);
      if (c.reach !== 'pilotage') throw forbidden();
      if (c.affair.submittedAt) throw conflict('L’offre a été remise au client : un nouveau prix passe par le circuit complet.');
      await settled(c, v);
      if (!change) throw conflict('Aucune version n’a encore été approuvée : le circuit complet s’applique.');
      if (!change.minor) throw conflict(`Une nouvelle validation est nécessaire : ${change.why}.`);
      if (lines.some((l) => l.missing || (l.days > 0 && l.dailyRate === null))) throw conflict('Des lignes restent à compléter.');
      await approveVersion(c, v.id);
      await journal(
        c.db,
        c.user,
        {
          action: 'adopter',
          objectType: 'chiffrage',
          objectId: v.id,
          affairId: c.affair.id,
          summary: `Version ${v.version} adoptée sans nouveau circuit : écart de ${num(change.amountPct)} % avec la version ${change.approvedVersion}`,
          details: c.body,
        },
        c.requestId,
      );
      await notify(
        c.db,
        (
          await c.db.q<any>(
            `select distinct s.decided_by from approvals a join approval_steps s on s.approval_id = a.id where a.object_type = 'chiffrage' and a.object_id = $1 and s.decided_by is not null`,
            [change.approvedId],
          )
        ).map((x) => x.decidedBy),
        {
          kind: 'chiffrage',
          title: `Correction mineure du chiffrage sur ${c.affair.reference}`,
          body: `${c.body.reason} Écart : ${num(change.amountPct)} %.`,
          link: `/affaires/${c.affair.id}/chiffrage`,
          affairId: c.affair.id,
        },
        c.user.id,
      );
    },
  }),
];
/** TJM : pris dans la grille. Une valeur différente exige un motif et porte le nom de son auteur. */
async function ratePatch(
  c: Ctx<any, any>,
  v: any,
  l: { profileId?: string | null; seniority: string; dailyRate?: number | null; dailyCost?: number | null; missing?: string | null },
  reason?: string,
): Promise<Record<string, unknown>> {
  const book = await rateBook(c.db, c.affair as any, v.rateCardId),
    g = l.profileId ? book.rates.get(`${l.profileId}|${l.seniority}`) : undefined,
    clear = l.missing === NO_RATE ? { missing: null } : {};
  if (l.dailyRate && l.dailyRate !== g?.dailyRate) {
    if (!reason || reason.length < 5)
      throw invalid(`Ce TJM ne figure pas dans la grille${g ? ` (${euros(g.dailyRate)})` : ''} : indiquez son origine.`);
    return {
      ...clear,
      dailyRate: l.dailyRate,
      dailyCost: g?.dailyCost ?? null,
      rateSource: `Saisi par ${c.user.firstName} ${c.user.lastName} : ${reason}`,
    };
  }
  return g
    ? { ...clear, dailyRate: g.dailyRate, dailyCost: g.dailyCost, rateSource: g.source }
    : { dailyRate: null, dailyCost: null, rateSource: null, missing: l.missing ?? NO_RATE };
}

/** Effets de l'approbation : l'ancienne version est remplacée, le classeur est archivé dans l'affaire, une proposition au prix périmé repasse en brouillon. */
async function approveVersion(c: { db: Db; host: Host; user: Ctx['user']; requestId: string }, versionId: string): Promise<void> {
  const { db } = c,
    v = (await db.one<any>(`select * from estimate_versions where id = $1 for update`, [versionId]))!,
    now = new Date().toISOString(),
    a = await affairName(db, v.affairId),
    sent = (await db.one<any>(`select submitted_at from affairs where id = $1`, [v.affairId]))?.submittedAt;
  await db.q(`update estimate_versions set status = 'remplace' where estimate_id = $1 and status = 'approuve' and id <> $2`, [v.estimateId, v.id]);
  await db.update('estimate_versions', v.id, { status: 'approuve', approvedAt: now });
  await db.update('estimates', v.estimateId, { approvedVersionId: v.id });
  await completeGate(db, v.affairId, 'validation', c.user.id);
  await db.q(
    `update tasks set status = 'validee', progress = 100, completed_at = now(), validated_at = now(), validated_by = $2, updated_at = now() where affair_id = $1 and family = 'Chiffrage' and kind = 'tache' and status not in ('validee', 'annulee')`,
    [v.affairId, c.user.id],
  );
  const name = `${a.reference} Chiffrage V${v.version}.xlsx`,
    bytes = await estimateWorkbook(db, v.id, false),
    old = await db.one<any>(
      `select id, current_version from documents where affair_id = $1 and kind = 'chiffrage' and deleted_at is null order by created_at limit 1`,
      [v.affairId],
    ),
    documentId = old?.id ?? newId('doc'),
    version = (old?.currentVersion ?? 0) + 1;
  if (old) await db.update('documents', old.id, { currentVersion: version });
  else
    await db.insert('documents', {
      id: documentId,
      scope: 'affaire',
      affairId: v.affairId,
      kind: 'chiffrage',
      name: 'Chiffrage approuvé',
      currentVersion: version,
      createdBy: c.user.id,
    });
  await storeVersion({ db, host: c.host, userId: c.user.id }, { documentId, version, fileName: name, bytes });
  // Une proposition remise au client ne bouge plus : un prix négocié ensuite donne lieu à une nouvelle proposition.
  const stale = sent
    ? []
    : await db.q<any>(
        `update decks set status = 'brouillon', validated_at = null, validated_by = null where affair_id = $1 and status in ('soumis', 'valide') and estimate_version_id is distinct from $2 returning id, version`,
        [v.affairId, v.id],
      );
  if (stale.length) {
    for (const old of await db.q<any>(
      `update approvals set status = 'annule', finished_at = now() where object_type = 'proposition' and object_id = any($1::text[]) and status = 'en_cours' returning id`,
      [stale.map((d) => d.id)],
    ))
      await settle(db, demand(old.id));
    await reopenGate(db, v.affairId, ['proposition']);
    await followDocument(db, v.affairId, 'proposition', 'en_cours');
    await notify(db, [a.ownerId], {
      kind: 'proposition',
      title: `La proposition de ${a.reference} doit reprendre le nouveau prix`,
      body: `Chiffrage V${v.version} approuvé`,
      link: `/affaires/${v.affairId}/proposition`,
      affairId: v.affairId,
    });
  }
}
effects.chiffrage = async (c, a, outcome) => {
  if (outcome === 'approuve') return approveVersion(c, a.objectId);
  await c.db.update('estimate_versions', a.objectId, { status: outcome === 'refuse' ? 'refuse' : 'a_corriger' });
  await followDocument(c.db, a.affairId, 'chiffrage', 'en_cours');
};

/* ---------- Classeur Excel ---------- */
const H: Style = { bold: true, color: 'FFFFFF', fill: '0D2A4A', wrap: true, valign: 'center' },
  T: Style = { wrap: true, border: 'bas' },
  N: Style = { border: 'bas', align: 'right', format: '#,##0.0' },
  E: Style = { border: 'bas', align: 'right', format: '#,##0 "€"' },
  IN: Style = { ...N, color: '1F4FA3', fill: 'F4F6FA' },
  P: Style = { border: 'bas', align: 'right', format: '0.0%' },
  B = { bold: true, border: 'haut' as const, borderColor: '0D2A4A' };
const COLS = [
  'Réf.',
  'Lot',
  'Phase',
  'Activité',
  'Description',
  'Nature',
  'Profil',
  'Séniorité',
  'Charge basse (j)',
  'Charge probable (j)',
  'Charge haute (j)',
  'Facteurs',
  'Charge retenue (j)',
  'TJM',
  'Origine du TJM',
  'Montant',
  'Hypothèses',
  'Risques',
  'Confiance',
];
export async function estimateWorkbook(db: Db, versionId: string, withCosts: boolean): Promise<Uint8Array> {
  const v = (await db.one<any>(
      `select v.*, r.name as card from estimate_versions v left join rate_cards r on r.id = v.rate_card_id where v.id = $1`,
      [versionId],
    ))!,
    lines = await linesOf(db, versionId),
    a = await affairName(db, v.affairId),
    s = await scaleOf(db),
    t = v.totals as Totals,
    first = 6,
    last = first + lines.length - 1,
    months = `Synthèse!$B$9`,
    /** Un chiffrage repris avec ses seuls totaux n'a pas de ligne : une formule sur un détail vide ramènerait ses montants à zéro. */ live =
      lines.length > 0;
  const detail: (Cell | string | null)[][] = [
    [{ v: `${a.reference}. Détail du chiffrage, version ${v.version}`, s: { bold: true, size: 14 } }],
    [
      {
        v: `Les cellules bleues se modifient. Le fichier peut être réimporté dans Adjugo : la colonne « Réf. » sert au rapprochement, ne la changez pas.${live ? '' : ' Ce chiffrage a été repris avec ses seuls totaux, sans détail.'}`,
        s: { color: '4F6378' },
      },
    ],
    [],
    [],
    [...COLS, ...(withCosts ? ['Coût journalier', 'Coût total'] : [])].map((x) => ({ v: x, s: H })),
  ];
  for (const [i, l] of lines.entries()) {
    const r = first + i,
      k = l.nature === 'recurrent' ? `*${months}` : '',
      days = round(l.days, 2),
      mult = l.nature === 'recurrent' ? v.horizonMonths : 1;
    detail.push([
      { v: l.id, s: { ...T, color: '81A4BF', size: 8 } },
      { v: l.lot, s: T },
      { v: l.phase, s: T },
      { v: l.title, s: { ...T, bold: true } },
      { v: l.description, s: T },
      { v: LINE_NATURES[l.nature as LineNature], s: T },
      { v: l.profileName ?? 'À définir', s: T },
      { v: SENIORITIES[l.seniority as Seniority], s: T },
      { v: l.lowDays, s: IN },
      { v: l.baseDays, s: IN },
      { v: l.highDays, s: IN },
      { v: l.factorPct / 100, s: P },
      { v: days, f: `ROUND(J${r}*(1+L${r}),2)`, s: N },
      { v: l.dailyRate, s: { ...IN, format: '#,##0 "€"' } },
      { v: l.rateSource ?? l.missing ?? '', s: T },
      { v: lineAmount({ ...l, days }, v.horizonMonths), f: `ROUND(M${r}*N${r},0)${k}`, s: E },
      { v: l.assumptions.join('\n'), s: T },
      { v: l.risks.join('\n'), s: T },
      { v: CONFIDENCES[l.confidence as Confidence], s: T },
      ...(withCosts
        ? [
            { v: l.dailyCost, s: E },
            { v: l.dailyCost === null ? null : round(days * l.dailyCost * mult, 2), f: `IF(T${r}="","",M${r}*T${r}${k})`, s: E },
          ]
        : []),
    ]);
  }
  const range = (col: string) => `'Détail'!$${col}$${first}:$${col}$${Math.max(first, last)}`,
    cell = (v: number | null, f: string, s: Style): Cell => (live || !f.includes("'Détail'") ? { v, f, s } : { v, s }),
    row = (label: string, f: string, value: number | null, s: Style = E): Cell[] => [{ v: label, s: T }, cell(value, f, s)];
  // SUMIF confond majuscules et minuscules, et lit « * » ou « > » comme des consignes : un lot se compare à l'identique. Une ligne sans lot compte sous sa phase, comme à l'écran.
  const lots = t.byLot.map((x) => x.label),
    adj = v.adjustment as any,
    worked = `(SUMIF(${range('F')},"Récurrent",${range('M')})*$B$9+SUMIF(${range('F')},"<>Récurrent",${range('M')}))`,
    known = t.cost !== null,
    base = !known
      ? 0
      : !live
        ? t.cost!
        : round(
            lines.reduce((n, l) => n + l.days * (l.dailyCost ?? 0) * (l.nature === 'recurrent' ? v.horizonMonths : 1), 0),
            2,
          ),
    synth: (Cell | string | null)[][] = [
      [{ v: `${a.reference}. ${a.name}`, s: { bold: true, size: 14 } }],
      [
        {
          v: `${a.clientName}. Chiffrage version ${v.version}, ${ESTIMATE_STATUSES[v.status as EstimateStatus].toLowerCase()}. Montants hors taxes.`,
          s: { color: '4F6378' },
        },
      ],
      [],
      [{ v: 'Récapitulatif', s: { bold: true, size: 12 } }],
      row('Interventions ponctuelles', `SUMIF(${range('F')},"Ponctuel",${range('P')})`, t.oneOff),
      row('Transition', `SUMIF(${range('F')},"Transition",${range('P')})`, t.transition),
      row('Service récurrent sur la durée', `SUMIF(${range('F')},"Récurrent",${range('P')})`, t.recurring),
      row(adj ? `Ajustement : ${adj.reason}` : 'Ajustement', String(t.adjustment), t.adjustment),
      [
        { v: 'Durée du service (mois)', s: T },
        { v: v.horizonMonths, s: { ...IN, format: '0' } },
      ],
      [
        { v: 'Total hors taxes', s: { ...B } },
        { v: t.sell, f: 'SUM(B5:B8)', s: { ...B, align: 'right', format: '#,##0 "€"' } },
      ], // Le coût comprend celui de la provision : ses jours seront probablement travaillés. Un coût inconnu ne vaut pas zéro.
      ...(withCosts
        ? known
          ? [
              row('Coût des lignes', `SUM(${range('U')})`, base),
              row(
                `Coût de la provision (${num(t.adjustmentDays ?? 0)} j au coût moyen)`,
                `IF(${worked}=0,0,ROUND(${t.adjustmentDays ?? 0}*B11/${worked},0))`,
                Math.round((t.cost ?? 0) - base),
              ),
              row('Coût de revient', 'ROUND(B11+B12,0)', t.cost),
              row('Marge', 'IF(B10=0,"",(B10-B13)/B10)', t.marginRate, P),
            ]
          : [
              [
                { v: 'Coût de revient', s: T },
                { v: 'Non calculable : coût interne inconnu sur au moins une ligne', s: { ...T, color: '4F6378' } },
              ] as Cell[],
            ]
        : []),
      [],
      [{ v: 'Répartition par lot', s: { bold: true, size: 12 } }],
      ['Lot', 'Montant', 'Part'].map((x) => ({ v: x, s: H })),
      ...lots.map((l, i): Cell[] => {
        const r = (withCosts ? (known ? 18 : 15) : 14) + i,
          x = t.byLot[i]!;
        return [
          { v: l, s: T },
          cell(
            x.sell,
            `SUMPRODUCT(EXACT(${range('B')},A${r})*${range('P')})+SUMPRODUCT((${range('B')}="")*EXACT(${range('C')},A${r})*${range('P')})`,
            E,
          ),
          { v: t.sell ? x.sell / t.sell : 0, f: `IF($B$10=0,0,B${r}/$B$10)`, s: P },
        ];
      }),
      [],
      [
        {
          v: `Grille tarifaire : ${v.card ?? 'non définie'}. Export du ${formatDateTime(new Date().toISOString())}.`,
          s: { color: '4F6378', wrap: true },
        },
      ],
    ];
  const hyp: Cell[][] = [
    [{ v: 'Hypothèses et points à confirmer', s: { bold: true, size: 14 } }],
    [],
    ['Hypothèse', 'Origine', 'Statut'].map((x) => ({ v: x, s: H })),
    ...(v.assumptions as Assumption[]).map((x) => [
      { v: x.text, s: T },
      { v: x.origin === 'humain' ? 'Saisie' : x.origin === 'claude' ? 'Claude' : 'Moteur de règles', s: T },
      { v: x.status === 'validee' ? 'Validée' : 'À valider', s: T },
    ]),
  ];
  const fac: Cell[][] = [
    [{ v: 'Facteurs de complexité', s: { bold: true, size: 14 } }],
    [],
    ['Facteur', 'Niveau', 'Effet', 'Appliqué', 'Justification'].map((x) => ({ v: x, s: H })),
    ...(v.factors as FactorRating[]).map((f) => [
      { v: FACTORS[f.key].label, s: T },
      { v: f.level, s: { ...T, align: 'right' as const } },
      { v: (s.scale[f.level] ?? 0) / 100, s: P },
      { v: f.applied ? 'Oui' : 'Non', s: T },
      { v: f.justification, s: T },
    ]),
  ];
  return writeWorkbook(
    [
      { name: 'Synthèse', widths: [58, 20, 12], rows: synth, landscape: false, tab: '0D2A4A' },
      {
        name: 'Détail',
        widths: [9, 24, 18, 40, 50, 12, 24, 11, 10, 10, 10, 9, 10, 10, 28, 14, 48, 36, 11, ...(withCosts ? [12, 14] : [])],
        rows: detail,
        freeze: 5,
        filter: `A5:${withCosts ? 'U' : 'S'}${Math.max(first, last)}`,
        tab: '1A3A5C',
      },
      { name: 'Hypothèses', widths: [100, 18, 14], rows: hyp, freeze: 3 },
      { name: 'Facteurs', widths: [32, 9, 9, 10, 90], rows: fac, freeze: 3 },
    ],
    { title: `Chiffrage ${a.reference} V${v.version}`, author: (await firm(db)).name },
  );
}
interface Imported {
  id: string;
  version: number;
  changed: number;
  added: number;
  removed: number;
  warnings: string[];
}
const cellNumber = (x: unknown): number | null => {
  if (typeof x === 'number') return x;
  if (typeof x !== 'string' || !x.trim()) return null;
  const n = Number(x.replace(/[^\d,.-]/g, '').replace(',', '.'));
  return Number.isNaN(n) || !/\d/.test(x) ? null : n;
};
const labelled = <T extends string>(o: Record<T, string>, s: unknown) =>
  (Object.entries(o) as [T, string][]).find(([, l]) => normalize(l) === normalize(String(s ?? '')))?.[0];
async function importWorkbook(c: Ctx<any, any>, v: any, fileName: string, bytes: Uint8Array): Promise<Imported> {
  const sheets = await c.host.read.workbook(bytes).catch((e) => {
      throw invalid(e.message);
    }),
    sheet =
      sheets.find((s) => /d[ée]tail/i.test(s.name) && s.rows.some((r) => r.includes('Réf.'))) ??
      sheets.find((s) => s.rows.some((r) => r.includes('Réf.'))),
    h = sheet?.rows.findIndex((r) => r.includes('Réf.') && r.includes('Activité')) ?? -1;
  // Un classeur qui ne vient pas de Adjugo est repris en entier dans une nouvelle version.
  if (!sheet || h < 0) return importOwn(c, fileName, bytes, v.id);
  const at = Object.fromEntries(COLS.map((k) => [k, sheet.rows[h]!.indexOf(k)])),
    need = ['Réf.', 'Lot', 'Activité', 'Charge probable (j)', 'TJM'].filter((k) => at[k]! < 0);
  if (need.length) throw invalid(`Colonnes absentes : ${need.join(', ')}.`);
  const book = await rateBook(c.db, c.affair as any, v.rateCardId),
    byName = new Map([...book.profiles.values()].map((p) => [normalize(p.name), p])),
    warnings: string[] = [];
  const fork = await forkVersion(c.db, v.id, c.user.id, `Import de « ${fileName} »`),
    copy = new Map((await c.db.q<any>(`select * from estimate_lines where version_id = $1`, [fork.id])).map((l) => [l.id, l])),
    byRef = new Map([...fork.lines].map(([old, id]) => [old, copy.get(id)]));
  let changed = 0,
    added = 0,
    position = copy.size;
  const seen = new Set<string>();
  for (const [i, r] of sheet.rows.slice(h + 1).entries()) {
    const g = (k: string) => (at[k]! < 0 ? null : (r[at[k]!] ?? null)),
      title = String(g('Activité') ?? '').trim(),
      line = h + i + 2;
    if (!title) continue;
    const old = byRef.get(String(g('Réf.') ?? '')),
      base = cellNumber(g('Charge probable (j)')),
      low = cellNumber(g('Charge basse (j)')) ?? base,
      high = cellNumber(g('Charge haute (j)')) ?? base,
      rate = cellNumber(g('TJM')),
      p = byName.get(normalize(String(g('Profil') ?? ''))),
      sen = labelled(SENIORITIES, g('Séniorité')) ?? old?.seniority ?? 'confirme',
      nature = labelled(LINE_NATURES, g('Nature')) ?? old?.nature ?? 'ponctuel';
    if (base === null || base < 0) {
      warnings.push(`Ligne ${line} : charge probable illisible, ligne ignorée`);
      if (old) seen.add(old.id);
      continue;
    }
    const grid = p ? book.rates.get(`${p.id}|${sen}`) : undefined,
      lo = Math.min(low!, base),
      hi = Math.max(high!, base),
      sameRate = !!old && rate === old.dailyRate,
      moved = !!old && ((!!p && p.id !== old.profileId) || sen !== old.seniority);
    // Le profil a changé et le TJM non : le tarif suit la grille du nouveau profil, sauf s'il avait été saisi à la main.
    const follow = moved && sameRate && grid && !/^Saisi/.test(old.rateSource ?? '');
    if (follow && grid.dailyRate !== rate)
      warnings.push(`Ligne ${line} : le profil a changé, le TJM passe de ${euros(rate)} à ${euros(grid.dailyRate)}, tarif de la grille`);
    if (moved && sameRate && !grid)
      warnings.push(`Ligne ${line} : aucun tarif dans la grille pour ce profil, le TJM de ${euros(rate)} est gardé, à justifier`);
    const rates = follow
      ? { dailyRate: grid.dailyRate, dailyCost: grid.dailyCost, rateSource: grid.source }
      : sameRate && !moved
        ? {}
        : rate && rate > 0
          ? {
              dailyRate: rate,
              dailyCost: grid?.dailyCost ?? (moved ? null : (old?.dailyCost ?? null)),
              rateSource: grid?.dailyRate === rate ? grid.source : `Saisi par ${c.user.firstName} ${c.user.lastName} : fichier « ${fileName} »`,
            }
          : { dailyRate: grid?.dailyRate ?? null, dailyCost: grid?.dailyCost ?? null, rateSource: grid?.source ?? null };
    if (rate && grid && rate !== grid.dailyRate && !sameRate)
      warnings.push(`Ligne ${line} : TJM de ${euros(rate)}, la grille indique ${euros(grid.dailyRate)}`);
    const row = {
      title,
      description: String(g('Description') ?? old?.description ?? ''),
      lot: String(g('Lot') ?? ''),
      phase: String(g('Phase') ?? ''),
      nature,
      seniority: sen,
      profileId: p?.id ?? old?.profileId ?? null,
      lowDays: lo,
      baseDays: base,
      highDays: hi,
    };
    if (old) {
      seen.add(old.id);
      if (Object.keys(rates).length || Object.entries(row).some(([k, x]) => (old as any)[k] !== x)) {
        changed++;
        await c.db.update('estimate_lines', old.id, {
          ...row,
          ...rates,
          origin: 'import',
          locked: true,
          ...(base > 0 && old.missing && old.missing !== NO_RATE ? { missing: null } : {}),
          ...((rates as any).dailyRate && old.missing === NO_RATE ? { missing: null } : {}),
        });
      }
    } else {
      added++;
      if (!p) warnings.push(`Ligne ${line} : profil « ${String(g('Profil') ?? '')} » inconnu du référentiel`);
      await c.db.insert('estimate_lines', {
        id: newId('lig'),
        versionId: fork.id,
        position: position++,
        family: familyOf(`${title} ${row.phase}`),
        headcount: 1,
        assumptions: String(g('Hypothèses') ?? '')
          .split('\n')
          .filter(Boolean),
        confidence: labelled(CONFIDENCES, g('Confiance')) ?? 'moyenne',
        ...row,
        ...rates,
        missing: (rates as any).dailyRate ? null : NO_RATE,
        origin: 'import',
        locked: true,
      });
    }
  }
  const gone = [...copy.values()].filter((l) => !seen.has(l.id));
  if (gone.length) {
    await c.db.q(`delete from estimate_lines where id = any($1::text[])`, [gone.map((l) => l.id)]);
    await c.db.update('estimate_versions', fork.id, { dropped: [...v.dropped, ...gone] });
  }
  // La durée est une cellule modifiable de la synthèse : elle compte autant qu'une charge.
  const term = sheets.flatMap((s) => s.rows).find((r) => String(r[0] ?? '').startsWith('Durée du service')),
    months = cellNumber(term?.[1]),
    longer = months !== null && Number.isInteger(months) && months >= 1 && months <= 120 && months !== v.horizonMonths;
  if (longer) {
    const who = `${c.user.firstName} ${c.user.lastName}`;
    await c.db.update('estimate_versions', fork.id, {
      horizonMonths: months,
      params: (v.params as Param[]).map((p) =>
        p.key === 'duree_contrat'
          ? { ...p, value: months, status: 'hypothese' as const, by: who, note: `Durée reprise de « ${fileName} » par ${who}` }
          : p,
      ),
    });
    warnings.push(`Durée du service : ${v.horizonMonths} mois remplacés par ${months} mois`);
  }
  if (!changed && !added && !gone.length && !longer) throw invalid('Ce classeur est identique à la version en cours.');
  await recompute(c.db, fork.id);
  return { id: fork.id, version: fork.version, changed, added, removed: gone.length, warnings };
}
/** Famille de travaux devinée à l'intitulé : elle ne sert qu'à appliquer les facteurs de complexité, et se corrige sur la ligne. */
function familyOf(text: string): WorkFamily {
  const t = normalize(text),
    rules: [RegExp, WorkFamily][] = [
      [/recette|test|qualification/, 'test'],
      [/pilotage|gestion de projet|chef de projet|direction de projet|pmo|comite/, 'pilotage'],
      [/reprise|migration de donnees/, 'reprise'],
      [/interface|integration|flux|\bapi\b|connecteur/, 'integration'],
      [/architect|dossier technique/, 'architecture'],
      [/secur|rgpd|authentif/, 'securite'],
      [/donnees|decisionnel|tableau de bord|\bbi\b/, 'data'],
      [/infra|heberg|environnement|cloud|serveur|reseau/, 'infrastructure'],
      [/deploiement|formation|accompagnement/, 'deploiement'],
      [/prise en charge|transition|reversibilite/, 'transition'],
      [/support|astreinte|exploitation|supervision|maintien/, 'service'],
    ];
  return rules.find(([re]) => re.test(t))?.[1] ?? 'fonctionnel';
}
const OWN: [string, RegExp][] = [
  ['title', /^(?:activites?|taches?|libelles?|designations?|prestations?|intitules?|travaux|postes?|elements?|livrables?)\b/],
  ['base', /^(?:charges?(?! (?:basse|haute|min|max))|jours?|nb\.? ?(?:de )?jours?|nombre de jours|j\/?h|jh|quantites?|qte|effort)\b/],
  ['low', /^(?:charge )?(?:basse?|min\w*|optimiste)\b/],
  ['high', /^(?:charge )?(?:haute?|max\w*|pessimiste)\b/],
  ['rate', /^(?:tjm|taux(?: journalier)?|prix unitaire|p\.?u\.?|tarif)\b/],
  ['profile', /^(?:profils?|roles?|ressources?|competences?|metiers?)\b/],
  ['lot', /^(?:lots?|chantiers?|rubriques?|modules?|domaines?)\b/],
  ['phase', /^(?:phases?|etapes?)\b/],
  ['seniority', /^(?:seniorites?|niveaux?|experience)\b/],
  ['description', /^(?:descriptions?|details?|commentaires?|contenu)\b/],
  ['assumptions', /^(?:hypotheses?|remarques?|notes?)\b/],
];
/** Reprend un classeur du cabinet : les colonnes sont reconnues à leur intitulé. Rien n'est complété à la place de son auteur. */
async function importOwn(c: Ctx<any, any>, fileName: string, bytes: Uint8Array, baseId?: string): Promise<Imported> {
  const sheets = await c.host.read.workbook(bytes).catch((e) => {
      throw invalid(e.message);
    }),
    warnings: string[] = [];
  const found = sheets
    .flatMap((sheet) =>
      sheet.rows.slice(0, 40).map((r, h) => {
        const at: Record<string, number> = {};
        for (const [k, cell] of r.entries()) {
          const key = OWN.find(([, re]) => re.test(normalize(String(cell ?? ''))))?.[0];
          if (key && !(key in at)) at[key] = k;
        }
        return { sheet, h, at, n: Object.keys(at).length };
      }),
    )
    .filter((x) => 'title' in x.at && 'base' in x.at)
    .sort((a, b) => b.n - a.n)[0];
  if (!found)
    throw invalid(
      'Aucun tableau de chiffrage reconnu. Il faut au moins une colonne d’activité (« Activité », « Tâche », « Prestation ») et une colonne de charge (« Charge », « Jours »).',
    );
  const { sheet, h, at } = found,
    a = await affairName(c.db, c.affair.id),
    book = await rateBook(c.db, c.affair as any),
    profiles = [...book.profiles.values()].map((p) => ({ p, n: normalize(p.name) })),
    rows: Record<string, unknown>[] = [];
  let lot = '';
  for (const [i, r] of sheet.rows.slice(h + 1).entries()) {
    const g = (k: string) => (k in at ? (r[at[k]!] ?? null) : null),
      text = (k: string) => String(g(k) ?? '').trim(),
      title = text('title'),
      base = cellNumber(g('base')),
      line = h + i + 2;
    if (text('lot')) lot = text('lot');
    if (!title || /^(?:sous-)?total\b/.test(normalize(title))) continue;
    // Une ligne sans charge ni tarif est un titre de rubrique.
    if (base === null) {
      if (!('lot' in at) && cellNumber(g('rate')) === null) lot = title;
      else warnings.push(`Ligne ${line} : charge absente, ligne ignorée (${title})`);
      continue;
    }
    if (base < 0) {
      warnings.push(`Ligne ${line} : charge négative, ligne ignorée (${title})`);
      continue;
    }
    const wanted = normalize(text('profile')),
      p = wanted ? (profiles.find((x) => x.n === wanted) ?? profiles.find((x) => x.n.includes(wanted) || wanted.includes(x.n)))?.p : undefined,
      sen = labelled(SENIORITIES, g('seniority')) ?? (/senior/.test(wanted) ? 'senior' : /junior/.test(wanted) ? 'junior' : 'confirme'),
      grid = p ? book.rates.get(`${p.id}|${sen}`) : undefined,
      rate = cellNumber(g('rate'));
    if (wanted && !p) warnings.push(`Ligne ${line} : profil « ${text('profile')} » inconnu du référentiel`);
    if (rate && grid && rate !== grid.dailyRate) warnings.push(`Ligne ${line} : TJM de ${euros(rate)}, la grille indique ${euros(grid.dailyRate)}`);
    const low = cellNumber(g('low')),
      high = cellNumber(g('high')),
      daily = rate && rate > 0 ? rate : (grid?.dailyRate ?? null);
    rows.push({
      position: rows.length,
      phase: text('phase'),
      lot: lot || 'Lot unique',
      family: familyOf(`${title} ${text('phase')} ${lot}`),
      title: title.slice(0, 180),
      description: text('description') || title,
      nature: 'ponctuel',
      profileId: p?.id ?? null,
      seniority: sen,
      headcount: 1,
      driver: null,
      quantity: null,
      lowDays: Math.min(low ?? base, base),
      baseDays: base,
      highDays: Math.max(high ?? base, base),
      dailyRate: daily,
      dailyCost: grid?.dailyCost ?? null,
      rateSource:
        rate && rate !== grid?.dailyRate ? `Saisi par ${c.user.firstName} ${c.user.lastName} : fichier « ${fileName} »` : (grid?.source ?? null),
      confidence: 'basse',
      assumptions: [`Charge reprise de « ${fileName} », ligne ${line}.`, ...text('assumptions').split('\n').filter(Boolean)],
      risks: [],
      deliverables: [],
      dependsOn: [],
      findingIds: [],
      missing: daily === null ? NO_RATE : null,
      origin: 'import',
      locked: true,
    });
  }
  if (!rows.length) throw invalid('Le tableau reconnu ne contient aucune ligne chiffrée.');
  if (!rows.some((r) => r.lowDays !== r.highDays))
    warnings.push('Aucune fourchette dans le classeur : les charges sont tenues pour fermes, sans facteur de complexité ni provision calculée.');
  const { estimateId, version } = await openEstimate(c.db, a, c.affair.id, c.user.id),
    id = newId('chv'),
    findings = await loadFindings(c.db, c.affair.id),
    from = baseId ? await c.db.one<any>(`select * from estimate_versions where id = $1`, [baseId]) : null,
    built = a.serviceType === 'mco' ? null : buildFixedPrice({ findings, refs: [], services: [], clientName: a.clientName });
  await c.db.insert('estimate_versions', {
    id,
    estimateId,
    affairId: c.affair.id,
    version,
    baseVersionId: baseId ?? null,
    origin: 'import',
    note: `Import de « ${fileName} »`,
    rateCardId: book.cardId,
    horizonMonths: from?.horizonMonths ?? 12,
    assumptions: from?.assumptions ?? [],
    factors: from?.factors ?? built?.factors ?? [],
    params: from?.params ?? [],
    createdBy: c.user.id,
  });
  await c.db.insert(
    'estimate_lines',
    rows.map((r) => ({ id: newId('lig'), versionId: id, ...r })),
  );
  await recompute(c.db, id);
  return { id, version, changed: 0, added: rows.length, removed: 0, warnings };
}
