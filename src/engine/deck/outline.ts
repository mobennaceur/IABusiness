/** Construit le plan du deck à partir des contributions validées, du dossier et du chiffrage approuvé. La structure suit le contenu disponible et le poids des critères. */
import { SECTIONS, type Section, type ServiceType } from '@shared/domain.ts';
import { findDates, formatDay, type Day } from '@shared/dates.ts';
import { cents, euros, num, plural, withArticle } from '@shared/format.ts';
import { isGuess, type PlanFinding } from '../planning/packages.ts';
import { containment, normalize, sentences, stems, truncate } from '../text.ts';
import type { SlideContent, SlideDraft } from './model.ts';

export interface Contribution {
  id: string;
  title: string;
  section: string | null;
  content: string;
  taskCode: string;
}
export interface OutlineInput {
  affairName: string;
  clientName: string;
  reference: string | null;
  serviceType: ServiceType;
  dueDay: Day | null;
  firmName: string;
  /** Activité du cabinet, sur la page de clôture. */ firmLine?: string;
  findings: PlanFinding[];
  contributions: Contribution[];
  estimate: {
    id: string;
    label: string;
    version: number;
    total: number;
    lots: { label: string; sell: number; /** Lot fait de charges mensuelles seulement. */ recurring?: boolean }[];
    /** Lignes approuvées d'une régie : elles seules portent le TJM annoncé au client. */ rates?: {
      mission: string;
      name: string;
      rate: number | null;
    }[];
    transition: number;
    monthly: number;
    oneOff: number;
    months: number;
    assumptions: string[];
  } | null;
  staff: { mission: string; name: string; title: string; years: number; strengths: string[]; rate: number | null; confirmed?: boolean }[];
}

/* ---------- Texte structuré vers contenu de diapositive ---------- */
type Node =
  { t: 'h'; text: string } | { t: 'li'; text: string } | { t: 'ol'; text: string } | { t: 'p'; text: string } | { t: 'table'; rows: string[][] };
export function parseMarkdown(md: string): Node[] {
  const out: Node[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ t: 'p', text: para.join(' ') });
    para = [];
  };
  for (const raw of md.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) {
      flush();
      continue;
    }
    const h = l.match(/^#{1,6}\s+(.*)/),
      li = l.match(/^[-*•]\s+(.*)/),
      ol = l.match(/^\d+[.)]\s+(.*)/);
    if (h) {
      flush();
      out.push({ t: 'h', text: h[1]! });
    } else if (li) {
      flush();
      out.push({ t: 'li', text: li[1]! });
    } else if (ol) {
      flush();
      out.push({ t: 'ol', text: ol[1]! });
    } else if (l.startsWith('|')) {
      flush();
      const cells = l
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim().replace(/\*\*/g, ''));
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      const last = out.at(-1);
      if (last?.t === 'table') last.rows.push(cells);
      else out.push({ t: 'table', rows: [cells] });
    } else para.push(l);
  }
  flush();
  return out;
}
const plain = (s: string) => s.replace(/\*\*/g, '').trim();
/** « Intitulé : explication » devient deux niveaux de lecture. */
const pair = (s: string): { text: string; detail?: string } => {
  const m = plain(s).match(/^([^:.]{3,60}?)\s*:\s+(.+)$/s);
  return m ? { text: m[1]!, detail: m[2]!.replace(/^./, (c) => c.toUpperCase()) } : { text: plain(s) };
};
const list = (s: string) =>
  s
    .split(/\s*[,;]\s*|\s+et\s+/)
    .map((x) => x.trim().replace(/\.$/, ''))
    .filter((x) => x.length > 1);
export function condense(paragraphs: string[], max = 5): { text: string; detail?: string }[] {
  return paragraphs
    .map((p) => {
      const s = sentences(plain(p));
      return { text: truncate(s[0] ?? '', 200), n: (/\d/.test(p) ? 1 : 0) + s.length * 0.1 };
    })
    .filter((x) => x.text.length > 20)
    .slice(0, max)
    .map((x) => ({ text: x.text }));
}

function toSlides(c: Contribution, input: OutlineInput): { title: string; content: SlideContent }[] {
  const nodes = parseMarkdown(c.content),
    groups: { title: string; nodes: Node[] }[] = [];
  for (const n of nodes) {
    if (n.t === 'h') groups.push({ title: plain(n.text), nodes: [] });
    else {
      if (!groups.length) groups.push({ title: c.title, nodes: [] });
      groups.at(-1)!.nodes.push(n);
    }
  }
  const out: { title: string; content: SlideContent }[] = [];
  for (const g of groups) {
    const lis = g.nodes.filter((n): n is Extract<Node, { t: 'li' }> => n.t === 'li').map((n) => pair(n.text)),
      ols = g.nodes.filter((n): n is Extract<Node, { t: 'ol' }> => n.t === 'ol').map((n) => pair(n.text)),
      ps = g.nodes.filter((n): n is Extract<Node, { t: 'p' }> => n.t === 'p').map((n) => n.text),
      key = normalize(g.title);
    for (const t of g.nodes)
      if (t.t === 'table' && t.rows.length > 1)
        out.push({ title: g.title, content: { kind: 'tableau', columns: t.rows[0]!.slice(0, 6), rows: t.rows.slice(1).map((r) => r.slice(0, 6)) } });
    const dated = lis.map((l) => ({ l, d: findDates(l.detail ?? '') })).filter((x) => x.d.length >= 2);
    if (dated.length >= 2 && dated.length >= lis.length * 0.5) {
      const marks = lis.map((l) => ({ l, d: findDates(l.detail ?? '') })).filter((x) => x.d.length === 1);
      out.push({
        title: g.title,
        content: {
          kind: 'calendrier',
          phases: dated.map((x) => ({ label: x.l.text, start: x.d[0]!.day, end: x.d[1]!.day, group: x.l.detail!.match(/\(([^)]+)\)/)?.[1] })),
          milestones: marks.map((x) => ({ label: x.l.text, day: x.d[0]!.day })).slice(0, 7),
        },
      });
    } else if (c.section === 'gouvernance' && lis.filter((l) => /comite|revue|instance|point/.test(normalize(l.text))).length >= 2) {
      const bodies = lis
          .filter((l) => /comite|revue|instance|point/.test(normalize(l.text)) && l.detail)
          .map((l) => {
            const [freq, ...rest] = l.detail!.split(/[.;,]\s*/);
            return {
              name: l.text,
              frequency: freq ?? '',
              purpose:
                rest
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .join(', ')
                  .replace(/\.$/, '') ||
                (freq ?? ''),
            };
          })
          .slice(0, 5),
        side = (re: RegExp) =>
          list(lis.find((l) => re.test(normalize(l.text)))?.detail ?? '')
            .slice(0, 5)
            .map((x) => x.replace(/^./, (k) => k.toUpperCase()));
      out.push({
        title: g.title,
        content: {
          kind: 'gouvernance',
          client: { name: input.clientName, roles: side(/client|cote (regie|cooperative|banque|mutuelle)|maitrise d'ouvrage/) },
          firm: { name: input.firmName, roles: side(/cabinet|prestataire|notre/) },
          bodies,
        },
      });
    } else if (
      c.section === 'architecture' &&
      lis.filter((l) => l.detail && list(l.detail).length >= 2 && l.detail.length < 160).length >= 3 &&
      /couche|vue|architecture|composant/.test(key)
    ) {
      out.push({
        title: g.title,
        content: {
          kind: 'couches',
          layers: lis
            .filter((l) => l.detail)
            .slice(0, 6)
            .map((l) => ({
              name: l.text.replace(/\s*\(externe\)/i, ''),
              items: list(l.detail!)
                .slice(0, 6)
                .map((x) => truncate(x, 40)),
              external: /externe|systemes? (du|de la|client)/.test(normalize(l.text)) || undefined,
            })),
        },
      });
    } else if (c.section === 'organisation' && /equipe|profil|intervenant|\bcv\b|presentation/.test(key) && lis.filter((l) => l.detail).length >= 2)
      out.push({
        title: g.title,
        content: {
          kind: 'equipe',
          members: lis
            .filter((l) => l.detail)
            .slice(0, 9)
            .map((l) => ({ role: l.text, profile: truncate(l.detail!, 200) })),
        },
      });
    else if (ols.length >= 2)
      out.push({
        title: g.title,
        content: {
          kind: 'etapes',
          steps: ols.slice(0, 8).map((s) => {
            const when = s.detail?.match(/^\(([^)]+)\)\s*/) ?? s.text.match(/\(([^)]+)\)$/);
            return {
              title: s.text.replace(/\s*\([^)]*\)$/, ''),
              when: when?.[1],
              items: s.detail
                ? s.detail
                    .replace(/^\([^)]+\)\s*/, '')
                    .split(/(?<=[.;])\s+/)
                    .map((x) => x.replace(/[.;]$/, ''))
                    .filter(Boolean)
                    .slice(0, 4)
                : [],
            };
          }),
        },
      });
    else if (lis.length)
      out.push({
        title: g.title,
        content: {
          kind: 'points',
          items: lis.slice(0, 12).map((l) => ({ text: truncate(l.text, 150), detail: l.detail && truncate(l.detail, 420) })),
        },
      });
    else if (ps.length) {
      const items = condense(ps);
      if (items.length) out.push({ title: g.title, content: { kind: 'points', items } });
    }
  }
  return out;
}

/** Chiffres du dossier, pour ouvrir la partie contexte sur des faits. Un objectif n'est pas une situation : « 55 % de locataires connectés » visés ne se présentent pas comme acquis. */
function keyFigures(f: PlanFinding[]): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (const x of f.filter((y) => y.category === 'contexte'))
    for (const m of x.statement.matchAll(
      /(?<![\d.,])(\d{1,3}(?:[\s\u00A0]\d{3})+|\d+(?:[.,]\d+)?)\s*(%|équivalents? temps plein|heures|ETP)?\s*((?:de |d’|d'|en )?[a-zà-ÿ][^.,;:(\d]{3,80})/gi,
    )) {
      const unit = m[2] ? (/équivalent|ETP/i.test(m[2]) ? ' ETP' : m[2] === '%' ? ' %' : ' h') : '',
        v = m[1]!.trim(),
        label = m[3]!
          .split(/\s(?:et|mais|dont|soit|alors|puis|ou)\s/)[0]!
          .trim()
          .replace(/(?:\s+(?:et|sur|dont|réparti(?:e?s)?|situé(?:e?s)?|dans|de|à|en|par|pour|sous))+$/, '')
          .trim();
      // « 22 % des locataires l’utilisent » : hors de son paragraphe, on ne sait plus ce qui est utilisé.
      if (
        /^(19|20)\d\d$/.test(v) ||
        label.length < 4 ||
        /s\s+(?:l[’']|les? |la )[a-zà-ÿ]+(?:ent|aient)$/.test(label) ||
        out.some((o) => o.value === v + unit)
      )
        continue;
      // « La direction informatique compte 14 personnes » : seul sur une diapositive, « 14 personnes » ne dit plus lesquelles.
      const who = /^(?:personnes|agents|salariés|collaborateurs)$/.test(label)
          ? x.statement.match(/^(La |Le |Les |L[’'])([^.,;]{3,34}?)\s(?:compte|comprend|emploie|réunit)\b/)
          : null,
        at = who ? ({ La: 'à la ', Le: 'au ', Les: 'aux ' }[who[1]!.trim()] ?? 'à l’') : '';
      out.push({ value: v + unit, label: truncate(who ? `${label} ${at}${who[2]}` : label, 60) });
    }
  for (const x of f)
    if (x.category === 'volumetrie' && !isGuess(x) && x.value?.kind === 'volume' && out.length < 4) {
      const u = x.value.unit,
        size = !!u && /^[A-Z]o$/.test(u),
        v = num(x.value.value) + (size ? ` ${u}` : '');
      if (!out.some((o) => o.value.replace(/\s/g, '') === v.replace(/\s/g, '')))
        out.push({ value: v, label: `${x.value.label.toLowerCase()}${u && !size ? ` ${u}` : ''}` });
    }
  return out.sort((a, b) => +/%|ETP|h$/.test(b.value) - +/%|ETP|h$/.test(a.value)).slice(0, 4);
}

const ORDER: Section[] = [
  'contexte',
  'enjeux',
  'solution',
  'data',
  'architecture',
  'securite',
  'support',
  'engagements',
  'methode',
  'planning',
  'transition',
  'organisation',
  'gouvernance',
  'livrables',
  'risques',
  'references',
  'hypotheses',
  'chiffrage',
];
const TITLES: Partial<Record<Section, string>> = {
  risques: 'Risques et mesures',
  hypotheses: 'Hypothèses et réserves',
  livrables: 'Livrables remis',
};

export function buildOutline(i: OutlineInput): SlideDraft[] {
  const slides: SlideDraft[] = [],
    add = (section: Section | null, title: string, content: SlideContent, sources: SlideDraft['sources'] = []) =>
      slides.push({ kind: content.kind, section, title: truncate(title, 70), content, sources });
  const src = (c: Contribution) => [{ type: 'livrable', id: c.id, label: `${c.taskCode} ${c.title}` }],
    by = (s: Section) => i.contributions.filter((c) => c.section === s && c.content.trim().length > 40);
  add(null, i.affairName, {
    kind: 'couverture',
    subtitle: `Proposition pour ${withArticle(i.clientName)}`,
    reference: i.reference ? `Consultation ${i.reference}` : undefined,
    date: i.dueDay ? formatDay(i.dueDay, 'long').replace(/^\S+ /, '') : undefined,
  });
  add(null, 'Sommaire', { kind: 'sommaire' });
  for (const c of by('synthese')) for (const s of toSlides(c, i)) add('synthese', s.title === c.title ? 'Synthèse' : s.title, s.content, src(c));

  const criteria = i.findings.filter((f) => f.category === 'critere'),
    weight = (s: Section) =>
      Math.max(0, ...criteria.map((c) => (containment(stems(SECTIONS[s]), new Set(stems(`${c.title} ${c.statement}`))) > 0.4 ? (c.weight ?? 0) : 0)));
  // Le fil logique est conservé ; seules les parties de solution remontent si un critère fort les vise.
  const fixed = new Set<Section>(['contexte', 'enjeux', 'hypotheses', 'chiffrage', 'references', 'risques']),
    order = [...ORDER].sort((a, b) =>
      fixed.has(a) || fixed.has(b)
        ? ORDER.indexOf(a) - ORDER.indexOf(b)
        : Math.sign(weight(b) - weight(a)) * +(Math.abs(weight(b) - weight(a)) >= 15) || ORDER.indexOf(a) - ORDER.indexOf(b),
    );
  for (const s of order) {
    if (s === 'chiffrage' || s === 'hypotheses') continue;
    const cs = by(s);
    if (s === 'contexte' && cs.length) {
      const fig = keyFigures(i.findings),
        first = toSlides(cs[0]!, i)[0];
      if (fig.length >= 3) {
        const pts = first?.content.kind === 'points' ? first.content.items.slice(0, 3) : undefined;
        add(s, 'Situation de départ', { kind: 'chiffres', items: fig, points: pts }, src(cs[0]!));
      }
    }
    for (const c of cs)
      toSlides(c, i).forEach((x, k) => {
        if (s === 'contexte' && k === 0 && slides.at(-1)?.content.kind === 'chiffres' && x.content.kind === 'points') {
          if (x.content.items.length > 3) add(s, 'Lecture du besoin', { kind: 'points', items: x.content.items.slice(3) }, src(c));
          return;
        }
        add(s, x.title === c.title ? (TITLES[s] ?? c.title) : x.title, x.content, src(c));
      });
    if (s === 'livrables' && !cs.length) {
      const l = i.findings.filter(
        (f) => f.category === 'livrable' && f.obligation === 'obligatoire' && /plan|dossier|cahier|support|rapport|document/.test(normalize(f.title)),
      );
      if (l.length > 2)
        add(
          'livrables',
          'Livrables remis',
          { kind: 'points', items: l.slice(0, 10).map((f) => ({ text: truncate(f.title, 140) })) },
          l.map((f) => ({ type: 'exigence', id: f.id, label: f.code })),
        );
    }
    if (s === 'organisation' && i.staff.length)
      for (const [m, people] of Map.groupBy(i.staff, (x) => x.mission))
        add('organisation', truncate(m, 60), {
          kind: 'equipe',
          members: people.map((x) => ({
            role: x.title,
            name: x.name,
            profile: `${x.years} ans d’expérience. ${x.strengths
              .filter((t) => !/\bTJM\b|€|plafond/.test(t))
              .slice(0, 2)
              .join('. ')}`.trim(),
          })),
        });
  }
  const hyp = by('hypotheses');
  for (const c of hyp) for (const s of toSlides(c, i)) add('hypotheses', s.title === c.title ? 'Hypothèses et réserves' : s.title, s.content, src(c));
  if (!hyp.length && i.estimate?.assumptions.length)
    add('hypotheses', 'Hypothèses et réserves', { kind: 'points', items: i.estimate.assumptions.slice(0, 7).map((t) => pair(truncate(t, 260))) });
  if (i.estimate) {
    const e = i.estimate,
      source = [{ type: 'chiffrage', id: e.id, label: `${e.label}, version ${e.version}` }];
    if (i.serviceType === 'regie' && e.rates?.length)
      add(
        'chiffrage',
        'Conditions financières',
        {
          kind: 'tableau',
          columns: ['Mission', 'Intervenant', 'TJM HT'],
          rows: e.rates.map((r) => [r.mission, r.name, r.rate ? euros(r.rate) : 'À confirmer']),
        },
        source,
      );
    // Le détail remis au client s'additionne : la provision pour aléas est déjà répartie dans chaque montant.
    const notes = e.assumptions.slice(0, 4).map((a) => truncate(a, 150));
    if (i.serviceType === 'mco' && e.monthly)
      add(
        'chiffrage',
        'Structure du prix',
        {
          kind: 'prix',
          lines: [
            ...(e.transition ? [{ label: 'Prise en charge', detail: 'une fois', amount: e.transition }] : []),
            {
              label: 'Service récurrent',
              detail: `${Number.isInteger(e.monthly) ? euros(e.monthly) : cents(e.monthly * 100)} par mois pendant ${e.months} mois`,
              amount: e.monthly * e.months,
            },
            ...(e.oneOff ? [{ label: 'Interventions ponctuelles', amount: e.oneOff }] : []),
          ],
          total: e.total,
          totalLabel: `Total sur ${e.months} mois HT`,
          notes,
        },
        source,
      );
    // Un forfait garde ses lots, même s'il comprend un service récurrent : celui-ci est un lot parmi d'autres, sur sa durée.
    else if (i.serviceType !== 'regie')
      add(
        'chiffrage',
        'Prix par lot',
        {
          kind: 'prix',
          lines: e.lots.map((l) => ({
            label: l.label,
            ...(l.recurring ? { detail: `${euros(Math.round(l.sell / e.months))} par mois pendant ${e.months} mois` } : {}),
            amount: l.sell,
          })),
          total: e.total,
          totalLabel: e.lots.some((l) => l.recurring) ? `Total HT, service compris sur ${e.months} mois` : 'Total forfaitaire HT',
          notes,
        },
        source,
      );
  }
  add(null, 'Merci de votre attention', { kind: 'cloture', subtitle: [i.firmName, i.firmLine].filter(Boolean).join(', ') });
  return slides;
}
/** Tout le texte d'une diapositive, détails, cellules et notes compris : c'est lui que le client lira. */
export function fullText(c: unknown): string {
  if (typeof c === 'string') return c;
  if (typeof c === 'number') return String(c);
  if (Array.isArray(c)) return c.map(fullText).filter(Boolean).join('\n');
  return c && typeof c === 'object'
    ? Object.entries(c)
        .filter(([k]) => k !== 'kind')
        .map(([, v]) => fullText(v))
        .filter(Boolean)
        .join('\n')
    : '';
}
/** Récapitulatif lisible d'une diapositive, pour les listes et l'historique. */
export function summarize(c: SlideContent): string {
  switch (c.kind) {
    case 'points':
      return c.items.map((i) => i.text).join(' ; ');
    case 'colonnes':
      return c.columns.map((x) => x.title).join(' ; ');
    case 'chiffres':
      return c.items.map((i) => `${i.value} ${i.label}`).join(' ; ');
    case 'couches':
      return c.layers.map((l) => l.name).join(' ; ');
    case 'etapes':
      return c.steps.map((s) => s.title).join(' ; ');
    case 'calendrier':
      return plural(c.phases.length, 'phase');
    case 'gouvernance':
      return c.bodies.map((b) => b.name).join(' ; ');
    case 'equipe':
      return c.members.map((m) => m.name ?? m.role).join(' ; ');
    case 'tableau':
      return `${plural(c.rows.length, 'ligne')} : ${c.columns.join(', ')}`;
    case 'prix':
      return `${plural(c.lines.length, 'ligne')}, total ${num(c.total)} €`;
    default:
      return 'subtitle' in c ? (c.subtitle ?? '') : '';
  }
}
