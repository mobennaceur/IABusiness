/** Comparaison entre ce que le client exige et ce que l'entreprise a écrit savoir tenir : engagements chiffrés et compétences. Calcul pur. */
import { SENIORITIES } from '@shared/domain.ts';
import type { Verdict } from '@shared/offers.ts';
import { certificationsIn, technologiesIn } from './analysis/rules.ts';
import { coverage, monthsAfter, slaValues, UNIT_LABEL, weaker, type SlaValue } from './analysis/values.ts';
import { skillFit } from './matching.ts';
import { normalize } from './text.ts';

/* ---------- Engagements ---------- */
/** Durée de garantie annoncée, en mois. La retenue de garantie, la garantie bancaire et la garantie de temps de rétablissement n'en sont pas une. */
export const warranty = (norm: string): number | null =>
  /retenue de garantie/.test(norm)
    ? null
    : monthsAfter(norm, /\bgaranties?\b(?! (?:bancaire|financiere|a premiere demande|de temps|de paiement|decennale))/);
/** Corriger une vulnérabilité en trois jours ne dit rien du temps de rétablissement après un incident : les deux ne se comparent pas. */
const aimed = <T extends { metric: string; scope: string }>(norm: string, v: T): T =>
  v.metric === 'retablissement' && /\bvulnerabilites?\b|\bfailles?\b|\bcve\b/.test(norm) && !/\b(?:incidents?|anomalies?|pannes?)\b/.test(norm)
    ? { ...v, scope: 'vulnerabilite' }
    : v;
export interface Commitment {
  metric: string;
  scope: string;
  value: number;
  unit: string;
  offerId: string;
  offer: string;
  place: string;
  page: number | null;
  excerpt: string;
}
export interface Asked {
  id: string;
  code: string;
  title: string;
  obligation: string;
  value: any;
  statement?: string;
}
/** Engagements chiffrés écrits dans une offre publiée. */
export function commitmentsIn(text: string, from: Omit<Commitment, 'metric' | 'scope' | 'value' | 'unit' | 'excerpt'>): Commitment[] {
  return text.split(/(?<=[.;!?])\s+|\n/).flatMap((s) => {
    const n = normalize(s),
      range = coverage(n),
      months = warranty(n);
    return [
      ...(months ? [{ ...from, metric: 'garantie', scope: 'global', value: months, unit: 'mois', excerpt: s.trim() }] : []),
      ...slaValues(n)
        .map((v) => aimed(n, v))
        .map((v) => ({ ...from, metric: v.metric as string, scope: v.scope, value: v.value, unit: v.unit as string, excerpt: s.trim() })),
      ...(range?.hours ? [{ ...from, metric: 'plage', scope: 'global', value: range.hours, unit: 'h/sem', excerpt: s.trim() }] : []),
    ];
  });
}
export { measured, METRIC_LABEL, SCOPE_LABEL, VERDICTS, type Verdict } from '@shared/offers.ts';
export interface Comparison {
  findingId: string;
  code: string;
  title: string;
  obligation: string;
  metric: string;
  scope: string;
  asked: string;
  verdict: Verdict;
  best: (Commitment & { text: string }) | null;
}
const show = (metric: string, value: number, unit: string) =>
  metric === 'garantie'
    ? `${value} mois`
    : metric === 'plage'
      ? value >= 168
        ? '24 h sur 24'
        : `${value} h par semaine`
      : `${String(value).replace('.', ',')}${UNIT_LABEL[unit] ?? ` ${unit}`}`;
type Wanted = SlaValue | { kind: 'plage'; hours: number } | { kind: 'garantie'; months: number };
/** « Prise en charge 15 min, rétablissement 1 h » : la valeur retenue sur l'exigence, puis les autres que sa phrase contient. Une exigence n'est tenue que si toutes le sont. */
function wanted(a: Asked): Wanted[] {
  const n = normalize(a.statement ?? ''),
    months = warranty(n),
    held: Wanted[] = months ? [{ kind: 'garantie', months }] : [],
    raw = a.value as Wanted | null,
    first = raw?.kind === 'sla' ? aimed(n, raw) : raw;
  if (first?.kind !== 'sla' && first?.kind !== 'plage') return held;
  const hours = coverage(n),
    more: Wanted[] = [...held, ...slaValues(n).map((v) => aimed(n, v)), ...(hours?.hours ? [{ kind: 'plage' as const, hours: hours.hours }] : [])],
    key = (v: Wanted) => (v.kind === 'sla' ? `${v.metric}|${v.scope}` : v.kind),
    seen = new Set([key(first)]);
  return [first, ...more.filter((v) => !seen.has(key(v)) && !!seen.add(key(v)))];
}
/** Le meilleur engagement est celui qu'aucun autre ne dépasse. Un engagement pris sans préciser le type d'incident vaut pour tous. */
export function compareCommitments(asked: Asked[], ours: Commitment[]): Comparison[] {
  return asked.flatMap((a) =>
    wanted(a).map((v): Comparison => {
      const metric = v.kind === 'sla' ? v.metric : v.kind,
        scope = v.kind === 'sla' ? v.scope : 'global',
        value = v.kind === 'plage' ? v.hours : v.kind === 'garantie' ? v.months : v.value,
        unit = v.kind === 'plage' ? 'h/sem' : v.kind === 'garantie' ? 'mois' : v.unit,
        less = (x: Commitment, y: { value: number; unit: string }) =>
          metric === 'plage' || metric === 'garantie' ? (x.value < y.value ? 'oui' : null) : weaker(metric, y, x);
      const pool = ours.filter(
          (o) =>
            o.metric === metric &&
            (o.scope === scope ||
              (![scope as string, o.scope].includes('vulnerabilite') && (o.scope === 'global' || (scope === 'global' && o.scope !== 'demande')))),
        ),
        best =
          pool.sort((x, y) => (less(x, y) === 'oui' ? 1 : less(y, x) === 'oui' ? -1 : Number(y.scope === scope) - Number(x.scope === scope)))[0] ??
          null,
        gap = best ? less(best, { value, unit }) : null;
      return {
        findingId: a.id,
        code: a.code,
        title: a.title,
        obligation: a.obligation,
        metric,
        scope,
        asked: show(metric, value, unit),
        verdict: !best ? 'non_documente' : gap === 'oui' ? 'insuffisant' : gap === 'base' ? 'a_verifier' : 'tenu',
        best: best ? { ...best, text: show(metric, best.value, best.unit) } : null,
      };
    }),
  );
}

/* ---------- Compétences ---------- */
/** Produits et outils que l'analyse ne nomme pas elle-même, mais qui demandent une compétence. */
const MORE: [RegExp, string][] = [
  [/service ?now/, 'ServiceNow'],
  [/\bsap\b/, 'SAP'],
  [/salesforce/, 'Salesforce'],
  [/keycloak/, 'Keycloak'],
  [/mulesoft/, 'MuleSoft'],
  [/talend/, 'Talend'],
  [/\bnifi\b/, 'Apache NiFi'],
  [/rabbitmq/, 'RabbitMQ'],
  [/\bredis\b/, 'Redis'],
  [/elastic ?search/, 'Elasticsearch'],
  [/hyper-?v\b/, 'Hyper-V'],
  [/e-business suite|oracle ebs/, 'Oracle E-Business Suite'],
  [/peoplesoft/, 'PeopleSoft'],
  [/oracle fusion|fusion cloud/, 'Oracle Fusion'],
  [/citrix/, 'Citrix'],
  [/dynamics 365/, 'Dynamics 365'],
  [/sharepoint/, 'SharePoint'],
  [/power (?:apps|platform|automate)/, 'Power Platform'],
  [/typescript/, 'TypeScript'],
  [/\bvue(?:\.js|js)\b/, 'Vue.js'],
  [/spring boot/, 'Spring Boot'],
  [/\bcobol\b/, 'COBOL'],
  [/tableau software/, 'Tableau'],
  [/\bqlik/, 'Qlik'],
  [/data ?guard/, 'Data Guard'],
  [/maximo/, 'IBM Maximo'],
  [/dynatrace/, 'Dynatrace'],
  [/datadog/, 'Datadog'],
  [/zabbix/, 'Zabbix'],
  [/\bnutanix/, 'Nutanix'],
  [/openstack/, 'OpenStack'],
  [/\babap\b/, 'ABAP'],
  [/react native/, 'React Native'],
  [/xamarin/, 'Xamarin'],
];
const skillsIn = (norm: string): string[] => [...new Set([...technologiesIn(norm), ...MORE.filter(([re]) => re.test(norm)).map(([, name]) => name)])];
export interface SkillAsked {
  name: string;
  required: boolean;
  codes: string[];
  from: 'exigence' | 'mission' | 'offre';
  kind: 'competence' | 'certification';
}
/** Technologies et certifications demandées par le dossier. Une technologie citée comme l'existant du client compte comme souhaitée. */
export function skillsAsked(
  findings: { code: string; category: string; obligation: string; title: string; statement: string }[],
  missions: { skills: { name: string; required: boolean }[]; certifications: string[] }[] = [],
): SkillAsked[] {
  const out = new Map<string, SkillAsked>(),
    put = (name: string, required: boolean, code: string | null, from: SkillAsked['from'], kind: SkillAsked['kind']) => {
      const k = normalize(name),
        hit = out.get(k);
      if (hit) {
        hit.required ||= required;
        if (code && !hit.codes.includes(code)) hit.codes.push(code);
      } else out.set(k, { name, required, codes: code ? [code] : [], from, kind });
    };
  for (const f of findings) {
    if (['contexte', 'exclusion', 'budget', 'critere', 'planning'].includes(f.category)) continue;
    const n = normalize(`${f.title}. ${f.statement}`),
      must = f.obligation === 'obligatoire' && ['competence', 'technique', 'architecture', 'securite', 'eliminatoire'].includes(f.category);
    for (const t of skillsIn(n)) put(t, must, f.code, 'exigence', 'competence');
    for (const c of certificationsIn(n)) put(c, must, f.code, 'exigence', 'certification');
  }
  for (const m of missions) {
    for (const s of m.skills) put(s.name, s.required, null, 'mission', 'competence');
    for (const c of m.certifications) put(c, true, null, 'mission', 'certification');
  }
  return [...out.values()];
}
export interface Holder {
  id: string;
  name: string;
  kind: 'collaborateur' | 'consultant';
  skills: string[];
  certifications: string[];
  availability: 'confirmee' | 'declaree' | 'inconnue' | 'interne';
  availableFrom: string | null;
  seniority?: keyof typeof SENIORITIES;
}
export interface SkillCover {
  name: string;
  required: boolean;
  codes: string[];
  kind: SkillAsked['kind'];
  from: SkillAsked['from'];
  holders: { id: string; name: string; kind: Holder['kind']; fit: number; via: string | null; availability: Holder['availability'] }[];
  state: 'couverte' | 'a_confirmer' | 'approchee' | 'manquante';
}
/** Qui possède chaque compétence demandée. « À confirmer » : des personnes l'ont, mais aucune disponibilité n'est confirmée. */
export function coverSkills(asked: SkillAsked[], people: Holder[], startOn: string | null): SkillCover[] {
  return asked
    .map((a): SkillCover => {
      const holders = people
          .flatMap((p) => {
            const f = skillFit(a.name, a.kind === 'certification' ? [...p.certifications, ...p.skills] : p.skills);
            return f.score >= 0.4
              ? [
                  {
                    id: p.id,
                    name: p.name,
                    kind: p.kind,
                    fit: f.score,
                    via: f.via ?? null,
                    availability: p.availability,
                    late: !!(startOn && p.availableFrom && p.availableFrom > startOn),
                  },
                ]
              : [];
          })
          .sort((x, y) => y.fit - x.fit || rank[x.availability] - rank[y.availability]),
        sure = holders.filter((h) => h.fit >= 0.85);
      return {
        ...a,
        holders: holders.slice(0, 12).map(({ late: _l, ...h }) => h),
        state: !sure.length
          ? holders.length
            ? 'approchee'
            : 'manquante'
          : sure.some((h) => !h.late && (h.availability === 'confirmee' || h.availability === 'interne'))
            ? 'couverte'
            : 'a_confirmer',
      };
    })
    .sort((a, b) => order[a.state] - order[b.state] || Number(b.required) - Number(a.required) || a.name.localeCompare(b.name));
}
const rank = { interne: 0, confirmee: 0, declaree: 1, inconnue: 2 } as const,
  order = { manquante: 0, approchee: 1, a_confirmer: 2, couverte: 3 } as const;
