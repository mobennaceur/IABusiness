/** Édition structurée d'une diapositive : chaque forme a ses champs, le placement reste au moteur de mise en page. */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { SlideContent, SlideKind } from '@engine/deck/model.ts';
import { euros } from '@shared/format.ts';
import { Button, Checkbox, Field, IconButton, Input, Textarea } from '../ui/index.tsx';

interface Col {
  key: string;
  label: string;
  type?: 'texte' | 'long' | 'lignes' | 'date' | 'case' | 'montant' | 'fixe';
  optional?: boolean;
  wide?: boolean;
}
interface Part {
  path: string[];
  label?: string;
  rows?: { cols: Col[]; blank: any; max: number; add: string; fixed?: boolean };
  field?: Col;
}
const rows = (path: string, label: string | undefined, cols: Col[], blank: any, max: number, add: string, fixed = false): Part => ({
    path: [path],
    label,
    rows: { cols, blank, max, add, fixed },
  }),
  field = (path: string, label: string, type: Col['type'] = 'texte', optional = true): Part => ({
    path: path.split('.'),
    field: { key: '', label, type, optional },
  });
const PAIR: Col[] = [
  { key: 'text', label: 'Intitulé' },
  { key: 'detail', label: 'Détail', type: 'long', optional: true, wide: true },
];
export const SPEC: Record<SlideKind, Part[]> = {
  couverture: [field('subtitle', 'Sous-titre'), field('reference', 'Référence'), field('date', 'Date')],
  sommaire: [],
  intercalaire: [field('subtitle', 'Sous-titre')],
  cloture: [field('subtitle', 'Sous-titre')],
  points: [rows('items', undefined, PAIR, { text: '', detail: '' }, 24, 'Ajouter un point')],
  colonnes: [
    rows(
      'columns',
      undefined,
      [
        { key: 'title', label: 'Titre' },
        { key: 'items', label: 'Éléments, un par ligne', type: 'lignes', wide: true },
      ],
      { title: '', items: [] },
      4,
      'Ajouter une colonne',
    ),
  ],
  chiffres: [
    rows(
      'items',
      'Chiffres',
      [
        { key: 'value', label: 'Valeur' },
        { key: 'label', label: 'Légende', wide: true },
      ],
      { value: '', label: '' },
      6,
      'Ajouter un chiffre',
    ),
    rows('points', 'Points associés', PAIR, { text: '', detail: '' }, 6, 'Ajouter un point'),
  ],
  couches: [
    rows(
      'layers',
      undefined,
      [
        { key: 'name', label: 'Couche' },
        { key: 'items', label: 'Composants, un par ligne', type: 'lignes', wide: true },
        { key: 'external', label: 'Hors périmètre', type: 'case' },
      ],
      { name: '', items: [] },
      7,
      'Ajouter une couche',
    ),
  ],
  etapes: [
    rows(
      'steps',
      undefined,
      [
        { key: 'title', label: 'Étape' },
        { key: 'when', label: 'Période', optional: true },
        { key: 'items', label: 'Contenu, une ligne par élément', type: 'lignes', wide: true },
      ],
      { title: '', when: '', items: [] },
      8,
      'Ajouter une étape',
    ),
  ],
  calendrier: [
    rows(
      'phases',
      'Phases',
      [
        { key: 'label', label: 'Phase', wide: true },
        { key: 'start', label: 'Début', type: 'date' },
        { key: 'end', label: 'Fin', type: 'date' },
        { key: 'group', label: 'Groupe', optional: true },
      ],
      { label: '', start: '', end: '' },
      24,
      'Ajouter une phase',
    ),
    rows(
      'milestones',
      'Jalons',
      [
        { key: 'label', label: 'Jalon', wide: true },
        { key: 'day', label: 'Date', type: 'date' },
      ],
      { label: '', day: '' },
      10,
      'Ajouter un jalon',
    ),
  ],
  gouvernance: [
    field('client.roles', 'Rôles côté client, un par ligne', 'lignes'),
    field('firm.roles', 'Rôles côté cabinet, un par ligne', 'lignes'),
    rows(
      'bodies',
      'Instances',
      [
        { key: 'name', label: 'Instance' },
        { key: 'frequency', label: 'Fréquence' },
        { key: 'purpose', label: 'Objet', wide: true },
      ],
      { name: '', frequency: '', purpose: '' },
      5,
      'Ajouter une instance',
    ),
  ],
  equipe: [
    rows(
      'members',
      undefined,
      [
        { key: 'role', label: 'Rôle' },
        { key: 'name', label: 'Nom', optional: true },
        { key: 'profile', label: 'Profil', type: 'long', wide: true },
      ],
      { role: '', name: '', profile: '' },
      12,
      'Ajouter une personne',
    ),
  ],
  tableau: [],
  graphique: [],
  prix: [
    rows(
      'lines',
      'Lignes de prix, montants issus du chiffrage',
      [
        { key: 'label', label: 'Prestation', type: 'fixe', wide: true },
        { key: 'detail', label: 'Précision', type: 'fixe' },
        { key: 'amount', label: 'Montant', type: 'montant' },
      ],
      {},
      20,
      '',
      true,
    ),
    field('totalLabel', 'Intitulé du total', 'fixe', false),
    field('notes', 'Conditions, une par ligne', 'lignes'),
  ],
};
export const BLANK: Record<string, () => SlideContent> = {
  points: () => ({ kind: 'points', items: [{ text: 'Premier point' }] }),
  colonnes: () => ({
    kind: 'colonnes',
    columns: [
      { title: 'Première colonne', items: ['Élément'] },
      { title: 'Seconde colonne', items: ['Élément'] },
    ],
  }),
  chiffres: () => ({ kind: 'chiffres', items: [{ value: '0', label: 'Légende' }] }),
  couches: () => ({
    kind: 'couches',
    layers: [
      { name: 'Accès', items: ['Composant'] },
      { name: 'Services', items: ['Composant'] },
    ],
  }),
  etapes: () => ({
    kind: 'etapes',
    steps: [
      { title: 'Première étape', items: [] },
      { title: 'Deuxième étape', items: [] },
    ],
  }),
  equipe: () => ({ kind: 'equipe', members: [{ role: 'Rôle', profile: 'Profil' }] }),
  tableau: () => ({ kind: 'tableau', columns: ['Colonne 1', 'Colonne 2'], rows: [['', '']] }),
  intercalaire: () => ({ kind: 'intercalaire' }),
};
const read = (o: any, path: string[]) => path.reduce((x, k) => x?.[k], o),
  write = (o: any, [k, ...rest]: string[], v: unknown): any => ({ ...o, [k!]: rest.length ? write(o?.[k!] ?? {}, rest, v) : v });
/** Retire les champs vides facultatifs avant envoi. */
export function clean(c: any): any {
  const strip = (x: any): any =>
    Array.isArray(x)
      ? x
          .map(strip)
          .filter((y) =>
            typeof y === 'string'
              ? y.trim()
              : y && typeof y === 'object'
                ? Object.values(y).some((z) => (Array.isArray(z) ? z.length : typeof z === 'string' ? z.trim() : z))
                : true,
          )
      : x && typeof x === 'object'
        ? Object.fromEntries(
            Object.entries(x)
              .map(([k, v]) => [k, strip(v)])
              .filter(([, v]) => v !== '' && v !== null && v !== undefined),
          )
        : typeof x === 'string'
          ? x.trim()
          : x;
  const out = c.kind === 'tableau' ? { ...c, rows: c.rows.filter((r: string[]) => r.some((x) => x.trim())) } : strip(c);
  if (c.kind === 'chiffres' && !out.points?.length) delete out.points;
  if (c.kind === 'calendrier') out.milestones ??= [];
  if (c.kind === 'prix') out.notes ??= [];
  for (const [k, key] of [
    ['colonnes', 'columns'],
    ['etapes', 'steps'],
    ['couches', 'layers'],
  ] as const)
    if (c.kind === k) out[key] = (out[key] ?? []).map((x: any) => ({ ...x, items: x.items ?? [] }));
  if (c.kind === 'gouvernance') for (const side of ['client', 'firm']) out[side] = { name: c[side]?.name ?? '', roles: out[side]?.roles ?? [] };
  if (c.kind === 'gouvernance') out.bodies = (out.bodies ?? []).map((b: any) => ({ frequency: '', purpose: '', ...b }));
  if (c.kind === 'equipe') out.members = (out.members ?? []).map((m: any) => ({ profile: '', ...m }));
  if (c.kind === 'chiffres') out.items = (out.items ?? []).map((m: any) => ({ label: '', ...m }));
  if (c.kind === 'couverture') out.subtitle ??= '';
  return out;
}
export function SlideForm({ value, onChange }: { value: any; onChange(v: any): void }) {
  if (value.kind === 'tableau') return <Grid value={value} onChange={onChange} />;
  const parts = SPEC[value.kind as SlideKind];
  return (
    <div className="space-y-5">
      {parts.map((p) =>
        p.field ? (
          <Field key={p.path.join('.')} label={p.field.label} optional={p.field.optional}>
            {(id) => <Cell id={id} col={p.field!} value={read(value, p.path)} onChange={(v) => onChange(write(value, p.path, v))} />}
          </Field>
        ) : (
          <Rows key={p.path.join('.')} part={p} list={read(value, p.path) ?? []} onChange={(v) => onChange(write(value, p.path, v))} />
        ),
      )}
      {!parts.length && <p className="text-sm text-gris">Le contenu de cette diapositive est établi automatiquement.</p>}
    </div>
  );
}
function Rows({ part, list, onChange }: { part: Part; list: any[]; onChange(v: any[]): void }) {
  const r = part.rows!,
    move = (i: number, d: number) => {
      const n = [...list];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      onChange(n);
    };
  return (
    <fieldset>
      {part.label && <legend className="mb-1.5 text-sm font-medium">{part.label}</legend>}
      <ul className="space-y-2.5">
        {list.map((x, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-md bg-fond p-2.5">
            <div className="grid gap-2 sm:grid-cols-6">
              {r.cols.map((c) => (
                <label
                  key={c.key}
                  className={
                    c.wide
                      ? 'sm:col-span-6'
                      : c.type === 'case'
                        ? 'sm:col-span-6'
                        : r.cols.filter((y) => !y.wide).length > 1
                          ? 'sm:col-span-3'
                          : 'sm:col-span-6'
                  }
                >
                  {c.type !== 'case' && (
                    <span className="mb-0.5 block text-xs text-gris">
                      {c.label}
                      {c.optional && ' (facultatif)'}
                    </span>
                  )}
                  <Cell col={c} value={x[c.key]} onChange={(v) => onChange(list.map((y, k) => (k === i ? { ...y, [c.key]: v } : y)))} />
                </label>
              ))}
            </div>
            {!r.fixed && (
              <div className="flex flex-col">
                <IconButton small icon={ArrowUp} label="Monter" disabled={!i} onClick={() => move(i, -1)} />
                <IconButton small icon={ArrowDown} label="Descendre" disabled={i === list.length - 1} onClick={() => move(i, 1)} />
                <IconButton small icon={Trash2} label="Retirer" disabled={list.length < 2} onClick={() => onChange(list.filter((_, k) => k !== i))} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {!r.fixed && list.length < r.max && (
        <Button small className="mt-2" icon={Plus} onClick={() => onChange([...list, { ...r.blank }])}>
          {r.add}
        </Button>
      )}
    </fieldset>
  );
}
function Cell({ col, value, onChange, id }: { col: Col; value: any; onChange(v: any): void; id?: string }) {
  if (col.type === 'lignes')
    return (
      <Textarea
        id={id}
        rows={Math.min(8, Math.max(2, (value?.length ?? 0) + 1))}
        className="min-h-12"
        value={(value ?? []).join('\n')}
        onChange={(e) => onChange(e.target.value.split('\n'))}
      />
    );
  if (col.type === 'long') return <Textarea id={id} rows={2} className="min-h-12" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  if (col.type === 'case') return <Checkbox label={col.label} checked={!!value} onChange={(e) => onChange(e.target.checked || undefined)} />;
  if (col.type === 'fixe')
    return (
      <span id={id} className="block py-1.5">
        {value || 'Sans précision'}
      </span>
    );
  if (col.type === 'montant') return <span className="chiffres block py-1.5 font-medium">{euros(value)}</span>;
  return <Input id={id} type={col.type === 'date' ? 'date' : 'text'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
}
function Grid({ value, onChange }: { value: any; onChange(v: any): void }) {
  const n = value.columns.length,
    set = (r: number, c: number, v: string) =>
      onChange(
        r < 0
          ? { ...value, columns: value.columns.map((x: string, k: number) => (k === c ? v : x)) }
          : {
              ...value,
              rows: value.rows.map((row: string[], i: number) =>
                i === r ? Array.from({ length: n }, (_, k) => (k === c ? v : (row[k] ?? ''))) : row,
              ),
            },
      );
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem]">
          <thead>
            <tr>
              {value.columns.map((x: string, c: number) => (
                <th key={c} className="p-0.5">
                  <Input aria-label={`Titre de la colonne ${c + 1}`} className="font-bold" value={x} onChange={(e) => set(-1, c, e.target.value)} />
                </th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {value.rows.map((row: string[], r: number) => (
              <tr key={r}>
                {Array.from({ length: n }, (_, c) => (
                  <td key={c} className="p-0.5">
                    <Input aria-label={`Ligne ${r + 1}, ${value.columns[c]}`} value={row[c] ?? ''} onChange={(e) => set(r, c, e.target.value)} />
                  </td>
                ))}
                <td>
                  <IconButton
                    small
                    icon={Trash2}
                    label={`Retirer la ligne ${r + 1}`}
                    onClick={() => onChange({ ...value, rows: value.rows.filter((_: any, i: number) => i !== r) })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button small icon={Plus} onClick={() => onChange({ ...value, rows: [...value.rows, Array(n).fill('')] })}>
          Ajouter une ligne
        </Button>
        {n < 6 && (
          <Button
            small
            icon={Plus}
            onClick={() => onChange({ ...value, columns: [...value.columns, `Colonne ${n + 1}`], rows: value.rows.map((r: string[]) => [...r, '']) })}
          >
            Ajouter une colonne
          </Button>
        )}
        {n > 1 && (
          <Button
            small
            onClick={() => onChange({ ...value, columns: value.columns.slice(0, -1), rows: value.rows.map((r: string[]) => r.slice(0, n - 1)) })}
          >
            Retirer la dernière colonne
          </Button>
        )}
        <Checkbox
          label="Dernière ligne en total"
          checked={!!value.total}
          onChange={(e) => onChange({ ...value, total: e.target.checked || undefined })}
        />
      </div>
    </div>
  );
}
