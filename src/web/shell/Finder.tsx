import { Briefcase, Building2, FileText, Layers, Library, Search, UserSearch, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi, useDebounced, useSession } from '../lib/hooks.tsx';
import { cx } from '../ui/index.tsx';
import { useNav } from './nav.ts';

interface Hit {
  key: string;
  group: string;
  title: string;
  sub?: string;
  to: string;
  icon: LucideIcon;
}
const KIND: Record<string, { group: string; icon: LucideIcon; to(h: any): string | null }> = {
  offre: { group: 'Catalogue d’offres', icon: Layers, to: (h) => (h.id ? `/offres/${h.id}` : '/offres') },
  connaissance: { group: 'Connaissances', icon: Library, to: () => '/connaissances' },
  document: { group: 'Documents', icon: FileText, to: (h) => (h.affairId ? `/affaires/${h.affairId}/documents` : null) },
  reponse: { group: 'Réponses rédigées', icon: FileText, to: (h) => (h.affairId ? `/affaires/${h.affairId}/taches` : null) },
  consultant: { group: 'Vivier', icon: UserSearch, to: () => '/staffing' },
};
/** Recherche globale, Ctrl ou Cmd + K : pages, affaires, clients, puis le contenu des offres, des documents et des connaissances. */
export function Finder() {
  const [q, set] = useState(''),
    [open, setOpen] = useState(false),
    [at, setAt] = useState(0),
    word = useDebounced(q.trim(), 200),
    box = useRef<HTMLInputElement>(null),
    go = useNavigate(),
    nav = useNav(),
    { can } = useSession(),
    live = open && word.length > 1;
  const affairs = useApi<any[]>(live ? `/affaires?q=${encodeURIComponent(word)}` : null),
    clients = useApi<any[]>(live && can('client.voir') ? '/clients' : null, { staleTime: 60_000 }),
    deep = useApi<any>(live && word.length > 3 ? `/recherche?q=${encodeURIComponent(word)}&limite=8` : null, { retry: false });
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        box.current?.focus();
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);
  const hits = useMemo<Hit[]>(() => {
    if (!live) return [];
    const flat = (s: string) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase(),
      k = flat(word),
      out: Hit[] = [];
    for (const p of nav.flatMap((g) => g.items))
      if (flat(p.label).includes(k)) out.push({ key: p.to, group: 'Pages', title: p.label, to: p.to, icon: p.icon });
    for (const a of (affairs.data ?? []).slice(0, 6))
      out.push({
        key: a.id,
        group: 'Affaires',
        title: a.name,
        sub: `${a.client.name}, ${a.reference}, ${a.stepLabel?.toLowerCase() ?? ''}`,
        to: `/affaires/${a.id}`,
        icon: Briefcase,
      });
    for (const c of (clients.data ?? []).filter((c) => flat(c.name).includes(k)).slice(0, 3))
      out.push({
        key: c.id,
        group: 'Clients',
        title: c.name,
        sub: [c.sector, c.city].filter(Boolean).join(', '),
        to: `/clients/${c.id}`,
        icon: Building2,
      });
    for (const h of deep.data?.results ?? deep.data ?? []) {
      const t = KIND[h.kind],
        to = t?.to(h);
      if (t && to)
        out.push({
          key: `${h.kind}${h.id}${h.excerpt?.slice(0, 20)}`,
          group: t.group,
          title: h.label ?? h.title,
          sub: h.excerpt ?? h.text,
          to,
          icon: t.icon,
        });
    }
    return out.slice(0, 14);
  }, [live, word, nav, affairs.data, clients.data, deep.data]);
  const pick = (h: Hit) => {
      set('');
      setOpen(false);
      box.current?.blur();
      go(h.to);
    },
    busy = affairs.isFetching || deep.isFetching;
  return (
    <div className="relative px-3">
      <Search size={14} className="pointer-events-none absolute top-1/2 right-6 -translate-y-1/2 text-barre-texte" aria-hidden />
      <input
        ref={box}
        type="search"
        role="combobox"
        aria-expanded={live}
        aria-controls="trouver"
        aria-label="Chercher une affaire, un client, une offre ou un document"
        placeholder="Rechercher…"
        title="Ctrl + K"
        className="h-9 w-full rounded-sm border border-[#34334a] bg-barre-creux pr-8 pl-3 text-sm text-white outline-none placeholder:text-barre-texte/80 hover:border-[#4b4a63] focus:border-[#8fb8ff] [&::-webkit-search-cancel-button]:hidden"
        value={q}
        onChange={(e) => {
          set(e.target.value);
          setOpen(true);
          setAt(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 160)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setAt(Math.min(hits.length - 1, at + 1));
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setAt(Math.max(0, at - 1));
          }
          if (e.key === 'Enter' && hits[at]) pick(hits[at]);
          if (e.key === 'Escape') {
            set('');
            box.current?.blur();
          }
        }}
      />
      {live && (
        <div
          id="trouver"
          role="listbox"
          className="absolute top-full left-3 z-50 mt-1.5 max-h-[70vh] w-[min(30rem,calc(100vw-1.5rem))] overflow-y-auto rounded-md bg-white py-2 text-encre shadow-flottant"
        >
          {hits.map((h, i) => (
            <div key={h.key + i}>
              {h.group !== hits[i - 1]?.group && <p className="px-4 pt-2 pb-1 text-xs text-gris">{h.group}</p>}
              <button
                type="button"
                role="option"
                aria-selected={i === at}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(h);
                }}
                onMouseEnter={() => setAt(i)}
                className={cx('flex w-full items-start gap-3 px-4 py-2 text-left', i === at && 'bg-voile')}
              >
                <h.icon size={16} strokeWidth={1.8} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{h.title}</span>
                  {h.sub && <span className="block truncate text-xs text-gris">{h.sub}</span>}
                </span>
              </button>
            </div>
          ))}
          {!hits.length && (
            <p className="px-4 py-2 text-sm text-gris">{busy ? 'Recherche en cours…' : 'Rien ne correspond dans ce que vous pouvez voir.'}</p>
          )}
        </div>
      )}
    </div>
  );
}
