/** Contenu d'une diapositive, indépendant du modèle graphique. Le même contenu produit l'aperçu et le fichier PowerPoint. */
import { z } from 'zod';

const s = (max = 400) => z.string().trim().max(max),
  item = z.object({ text: s(160).min(1), detail: s(600).optional() });
export const slideContent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('couverture'), subtitle: s(200), reference: s(120).optional(), date: s(60).optional() }),
  z.object({ kind: z.literal('sommaire') }),
  z.object({ kind: z.literal('intercalaire'), subtitle: s(200).optional() }),
  z.object({ kind: z.literal('points'), items: z.array(item).min(1).max(24) }),
  z.object({
    kind: z.literal('colonnes'),
    columns: z
      .array(z.object({ title: s(80).min(1), items: z.array(s(260).min(1)).max(12) }))
      .min(1)
      .max(4),
  }),
  z.object({
    kind: z.literal('chiffres'),
    items: z
      .array(z.object({ value: s(24).min(1), label: s(160) }))
      .min(1)
      .max(6),
    points: z.array(item).max(6).optional(),
  }),
  z.object({
    kind: z.literal('couches'),
    layers: z
      .array(z.object({ name: s(60).min(1), items: z.array(s(60).min(1)).min(1).max(8), external: z.boolean().optional() }))
      .min(2)
      .max(7),
  }),
  z.object({
    kind: z.literal('etapes'),
    steps: z
      .array(z.object({ title: s(80).min(1), when: s(60).optional(), items: z.array(s(200).min(1)).max(6) }))
      .min(2)
      .max(8),
  }),
  z.object({
    kind: z.literal('calendrier'),
    phases: z
      .array(z.object({ label: s(90).min(1), start: s(10), end: s(10), group: s(60).optional() }))
      .min(1)
      .max(24),
    milestones: z.array(z.object({ label: s(80).min(1), day: s(10) })).max(10),
  }),
  z.object({
    kind: z.literal('gouvernance'),
    client: z.object({ name: s(80), roles: z.array(s(90)).max(6) }),
    firm: z.object({ name: s(80), roles: z.array(s(90)).max(6) }),
    bodies: z
      .array(z.object({ name: s(80).min(1), frequency: s(60), purpose: s(200) }))
      .min(1)
      .max(5),
  }),
  z.object({
    kind: z.literal('equipe'),
    members: z
      .array(z.object({ role: s(80).min(1), name: s(80).optional(), profile: s(240) }))
      .min(1)
      .max(12),
  }),
  z.object({
    kind: z.literal('tableau'),
    columns: z.array(s(60)).min(1).max(6),
    rows: z.array(z.array(s(400))).max(60),
    total: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('graphique'),
    form: z.enum(['barres', 'colonnes']),
    labels: z.array(s(80).min(1)).min(1).max(24),
    series: z
      .array(z.object({ name: s(60).min(1), values: z.array(z.number().nullable()).max(24) }))
      .min(1)
      .max(3),
    unit: s(12).optional(),
    /** Valeurs déjà écrites, quand le nombre seul ne suffit pas. */ texts: z.array(s(24)).max(24).optional(),
  }),
  z.object({
    kind: z.literal('prix'),
    lines: z
      .array(z.object({ label: s(140).min(1), detail: s(200).optional(), amount: z.number() }))
      .min(1)
      .max(20),
    total: z.number(),
    totalLabel: s(80),
    notes: z.array(s(240)).max(6),
  }),
  z.object({ kind: z.literal('cloture'), subtitle: s(200).optional() }),
]);
/** Formes que l'application pose seule : l'ossature du document, les graphiques tirés des données et le prix, qui vient du chiffrage approuvé. */
export const RESERVED_KINDS = ['couverture', 'sommaire', 'intercalaire', 'graphique', 'prix', 'cloture'] as const;
const isReserved = (k: string): boolean => (RESERVED_KINDS as readonly string[]).includes(k);
/** Contenu demandé à Claude : il ne peut ni poser une couverture, ni écrire un prix. */
export const writtenContent = z.discriminatedUnion(
  'kind',
  slideContent.options.filter((o) => !isReserved(o.shape.kind.value)) as unknown as [
    (typeof slideContent.options)[3],
    ...(typeof slideContent.options)[number][],
  ],
);
export type SlideContent = z.infer<typeof slideContent>;
export type SlideKind = SlideContent['kind'];
export const SLIDE_KINDS: Record<SlideKind, string> = {
  couverture: 'Couverture',
  sommaire: 'Sommaire',
  intercalaire: 'Intercalaire',
  points: 'Points clés',
  colonnes: 'Colonnes',
  chiffres: 'Chiffres clés',
  couches: 'Architecture en couches',
  etapes: 'Étapes',
  calendrier: 'Calendrier',
  gouvernance: 'Gouvernance',
  equipe: 'Équipe',
  tableau: 'Tableau',
  graphique: 'Graphique',
  prix: 'Prix',
  cloture: 'Clôture',
};
export interface SlideDraft {
  kind: SlideKind;
  section: string | null;
  title: string;
  content: SlideContent;
  sources: { type: string; id: string; label: string }[];
  notes?: string | null;
}

/* ---------- Scène : éléments positionnés, en points ---------- */
export type SchemeColor = 'tx1' | 'bg1' | 'tx2' | 'bg2' | 'accent1' | 'accent2' | 'accent3' | 'accent4' | 'accent5' | 'accent6';
/** Rôles de couleur. Chaque modèle les associe à son propre thème, après contrôle de contraste sur le fond réel de ses diapositives. */
export type Token = 'ink' | 'strong' | 'accent' | 'soft' | 'pale' | 'paper' | 'flag' | 'onStrong';
export interface Color {
  c: Token;
  /** Part de blanc ajoutée, de 0 à 1. */ tint?: number;
}
export type Palette = Record<Token, { hex: string; scheme?: SchemeColor; tint?: number }>;
export interface Run {
  text: string;
  bold?: boolean;
  color?: Color;
  size?: number;
}
export interface Para {
  runs: Run[];
  size: number;
  align?: 'l' | 'ctr' | 'r';
  bullet?: boolean;
  before?: number;
  line?: number;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
}
export type Element =
  | (Box & { t: 'text'; paras: Para[]; anchor: 't' | 'ctr' | 'b' })
  | (Box & {
      t: 'shape';
      shape: 'rect' | 'roundRect' | 'ellipse' | 'diamond';
      fill?: Color;
      stroke?: Color;
      sw?: number;
      paras?: Para[];
      anchor?: 't' | 'ctr' | 'b';
      pad?: number;
    })
  | { t: 'line'; points: [number, number][]; color: Color; sw: number; arrow?: boolean; name: string }
  | (Box & { t: 'table'; cols: number[]; rows: { h: number; cells: { paras: Para[]; fill?: Color }[] }[] })
  | (Box & { t: 'image'; key: string });
export type LayoutRole = 'couverture' | 'intercalaire' | 'contenu' | 'cloture';
export interface Scene {
  role: LayoutRole;
  title: string;
  subtitle?: string;
  elements: Element[];
  dense: boolean;
  section: string | null;
  slideId?: string;
}
