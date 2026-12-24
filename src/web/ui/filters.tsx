/** Filtres secondaires d'une liste : un seul bouton, un volet, et les filtres posés visibles en pastilles qui se retirent d'un clic. */
import { SlidersHorizontal, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, Count } from './base.tsx';
import { Field, Select } from './form.tsx';
import { Drawer } from './overlay.tsx';

/** Filtre posé, retiré d'un clic. L'appelant rend ensuite la main au bouton « Filtrer » : la pastille disparaît, et le clavier repartirait du haut de la page. */
export const Chip = ({ name, value, onRemove }: { name: string; value: string; onRemove(): void }) => (
  <button
    type="button"
    title={`Retirer le filtre ${name.toLowerCase()}`}
    aria-label={`Retirer le filtre ${name.toLowerCase()} : ${value}`}
    onClick={onRemove}
    className="inline-flex min-h-[1.875rem] max-w-64 items-center gap-1.5 rounded-sm bg-barre-actif pr-2 pl-3 text-sm font-medium text-white hover:bg-barre"
  >
    <span className="truncate">{value}</span>
    <X size={14} strokeWidth={2.2} className="shrink-0" aria-hidden />
  </button>
);
export interface FilterDef {
  key: string;
  label: string;
  empty?: string;
  options: Record<string, string> | [string, string][];
}
export function Filters({
  items,
  value,
  onChange,
  title = 'Filtrer la liste',
  keep = 0,
}: {
  items: (FilterDef | false | null | undefined)[];
  value(key: string): string;
  onChange(v: Record<string, string>): void;
  title?: string;
  /** Filtres que « Effacer » laisse en place, en tête de liste. */ keep?: number;
}) {
  const [open, set] = useState(false),
    opener = useRef<HTMLButtonElement>(null),
    defs = items.filter((x): x is FilterDef => !!x),
    list = (d: FilterDef) => (Array.isArray(d.options) ? d.options : Object.entries(d.options)),
    on = defs.filter((d) => value(d.key)),
    free = defs.slice(keep);
  return (
    <>
      <Button ref={opener} icon={SlidersHorizontal} aria-haspopup="dialog" onClick={() => set(true)}>
        Filtrer{on.length > 0 && <Count value={on.length} />}
      </Button>
      {on.map((d) => (
        <Chip
          key={d.key}
          name={d.label}
          value={list(d).find(([k]) => k === value(d.key))?.[1] ?? value(d.key)}
          onRemove={() => {
            onChange({ [d.key]: '' });
            opener.current?.focus();
          }}
        />
      ))}
      <Drawer
        open={open}
        onClose={() => set(false)}
        label={title}
        title={<h2 className="text-lg">{title}</h2>}
        footer={
          <>
            <Button disabled={!free.some((d) => value(d.key))} onClick={() => onChange(Object.fromEntries(free.map((d) => [d.key, ''])))}>
              Effacer les filtres
            </Button>
            <Button kind="primaire" onClick={() => set(false)}>
              Voir le résultat
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {defs.map((d) => (
            <Field key={d.key} label={d.label}>
              {(id) => (
                <Select
                  id={id}
                  empty={d.empty ?? 'Sans filtre'}
                  value={value(d.key)}
                  onChange={(e) => onChange({ [d.key]: e.target.value })}
                  options={d.options}
                />
              )}
            </Field>
          ))}
        </div>
      </Drawer>
    </>
  );
}
