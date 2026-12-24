/** Personnes : photo, ou initiales sur une teinte stable ; présence en pastille ; rôle en icône. */
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  ChevronDown,
  Handshake,
  Landmark,
  PencilRuler,
  Scale,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PRESENCES, type PresenceStatus } from '@shared/saas.ts';
import { api } from '../lib/api.ts';
import { useMaybeSession, useSession } from '../lib/hooks.tsx';
import { cx } from './base.tsx';

export const ROLE_ICONS: Record<string, LucideIcon> = {
  administrateur: ShieldCheck,
  direction_commerciale: Landmark,
  directeur_division: Building2,
  commercial: Handshake,
  responsable_activite: UsersRound,
  contributeur: PencilRuler,
  autorite_financiere: Scale,
};
/** Icône du rôle qui engage le plus, quand une personne en porte plusieurs. */
export const roleIcon = (roles: string[] | undefined): LucideIcon =>
  ROLE_ICONS[
    [
      'direction_commerciale',
      'directeur_division',
      'autorite_financiere',
      'responsable_activite',
      'commercial',
      'administrateur',
      'contributeur',
    ].find((r) => roles?.includes(r)) ?? ''
  ] ?? UserRound;
export const initials = (p: { firstName: string; lastName: string }) => `${p.firstName[0] ?? ''}${p.lastName[0] ?? ''}`.toUpperCase();
export interface Someone {
  id?: string;
  firstName: string;
  lastName: string;
  jobTitle?: string | null;
  photo?: boolean;
  photoVersion?: string | null;
  presence?: PresenceStatus;
  roles?: string[];
}

const TINTS = [
  ['#e3e0fb', '#2a1c9c'],
  ['#dcebfe', '#1552b8'],
  ['#fde1ea', '#a80c40'],
  ['#ffecd4', '#8a4a00'],
  ['#d9f3e5', '#14693f'],
  ['#ece4fd', '#5b32bd'],
  ['#d5f0ef', '#0b6464'],
] as const;
const tint = (p: Someone) => {
  let h = 7;
  for (const c of p.id ?? `${p.firstName}${p.lastName}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length]!;
};
const usePhoto = (p: Someone) =>
  useQuery({
    queryKey: [`/personnes/${p.id}/photo`, p.photoVersion ?? null],
    enabled: !!(p.photo && p.id),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: async () => URL.createObjectURL((await api.blob(`/personnes/${p.id}/photo`)).blob),
  }).data;
export const PRESENCE_TONE: Record<PresenceStatus, string> = { disponible: '#1eb16a', occupe: '#f0820a', absent: '#8c95a8' };
const SIZES = { xs: [20, 9], sm: [24, 10], md: [32, 12], lg: [44, 15], xl: [84, 28] } as const;

export function Avatar({
  person,
  size = 'md',
  presence,
  role,
  ring,
}: {
  person: Someone;
  size?: keyof typeof SIZES;
  /** Montre la pastille de présence. */ presence?: boolean;
  /** Montre l'icône de rôle. */ role?: boolean;
  ring?: string;
}) {
  const known = useMaybeSession()?.refs.people.find((x) => x.id === person.id),
    who = {
      ...known,
      ...person,
      photo: person.photo ?? known?.photo,
      presence: person.presence ?? known?.presence,
      roles: person.roles ?? known?.roles,
    } as Someone,
    src = usePhoto(who),
    [w, f] = SIZES[size],
    [bg, ink] = tint(who),
    dot = Math.max(7, Math.round(w * 0.27)),
    Icon = roleIcon(who.roles),
    name = `${who.firstName} ${who.lastName}`;
  return (
    <span
      className="relative inline-flex shrink-0"
      style={{ width: w, height: w }}
      title={presence && who.presence ? `${name}, ${PRESENCES[who.presence].toLowerCase()}` : name}
    >
      {src ? (
        <img src={src} alt="" className="size-full rounded-full object-cover" style={ring ? { boxShadow: `0 0 0 2px ${ring}` } : undefined} />
      ) : (
        <span
          aria-hidden
          className="flex size-full items-center justify-center rounded-full font-medium"
          style={{ background: bg, color: ink, fontSize: f, ...(ring ? { boxShadow: `0 0 0 2px ${ring}` } : {}) }}
        >
          {initials(who)}
        </span>
      )}
      {presence && who.presence && (
        <span
          className="absolute right-0 bottom-0 rounded-full"
          style={{
            width: dot,
            height: dot,
            background: PRESENCE_TONE[who.presence],
            boxShadow: `0 0 0 ${size === 'xl' ? 3 : 1.5}px ${ring ?? '#fff'}`,
          }}
        >
          <span className="sr-only">{PRESENCES[who.presence]}</span>
        </span>
      )}
      {role && (
        <span
          aria-hidden
          className="absolute -bottom-1 -left-1 flex items-center justify-center rounded-full bg-white text-accent shadow-carte"
          style={{ width: Math.max(16, w * 0.36), height: Math.max(16, w * 0.36) }}
        >
          <Icon size={Math.max(10, w * 0.2)} strokeWidth={2} />
        </span>
      )}
    </span>
  );
}
/** Icône du rôle, placée devant une fonction ou un nom. */
export function RoleMark({ person, className }: { person: Someone; className?: string }) {
  const roles = useMaybeSession()?.refs.people.find((x) => x.id === person.id)?.roles ?? person.roles,
    Icon = roleIcon(roles);
  return <Icon size={13} strokeWidth={2} aria-hidden className={cx('mr-1.5 inline-block align-[-2px] text-accent', className)} />;
}
export function Person({
  person,
  small,
  sub,
  bare,
  presence,
}: {
  person: Someone | null | undefined;
  small?: boolean;
  sub?: ReactNode;
  bare?: boolean;
  presence?: boolean;
}) {
  if (!person) return <span className="text-gris-clair">Non attribué</span>;
  return (
    <span className={cx('inline-flex min-w-0 items-center gap-2', small && !sub && '-my-0.5')}>
      <Avatar person={person} size={small ? 'sm' : 'md'} presence={presence} />
      {!bare && (
        <span className="min-w-0 truncate">
          {person.firstName} {person.lastName}
          {sub && <span className="block truncate text-xs text-gris">{sub}</span>}
        </span>
      )}
    </span>
  );
}
/** Équipe en avatars superposés ; au-delà, le nombre restant. */
export function Team({ people, max = 5, size = 'sm' }: { people: Someone[]; max?: number; size?: 'xs' | 'sm' | 'md' }) {
  const rest = people.length - max;
  return (
    <span
      className="inline-flex items-center"
      role="group"
      aria-label={people.map((p) => `${p.firstName} ${p.lastName}`).join(', ') || 'Aucune personne'}
    >
      {people.slice(0, max).map((p, i) => (
        <span key={p.id ?? i} className={cx('rounded-full', i > 0 && '-ml-1')}>
          <Avatar person={p} size={size} ring="#fff" />
        </span>
      ))}
      {rest > 0 && <span className="chiffres ml-1.5 text-xs text-gris">+{rest}</span>}
    </span>
  );
}

export function PersonSelect({
  value,
  onChange,
  activityId,
  empty = 'Choisir une personne',
  id,
  disabled,
  label,
}: {
  label?: string;
  value: string | null | undefined;
  onChange(v: string | null): void;
  activityId?: string | null;
  empty?: string;
  id?: string;
  disabled?: boolean;
}) {
  const { refs } = useSession(),
    near = activityId ? refs.people.filter((p) => p.activityId === activityId) : [],
    rest = refs.people.filter((p) => !near.includes(p)),
    opt = (p: (typeof rest)[number]) => (
      <option key={p.id} value={p.id}>
        {p.lastName} {p.firstName}
        {p.jobTitle ? `, ${p.jobTitle}` : ''}
        {p.presence === 'absent' ? ' (absent)' : ''}
      </option>
    );
  return (
    <select id={id} aria-label={label} disabled={disabled} className="champ" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {near.length ? (
        <>
          <optgroup label="Même activité">{near.map(opt)}</optgroup>
          <optgroup label="Autres">{rest.map(opt)}</optgroup>
        </>
      ) : (
        rest.map(opt)
      )}
    </select>
  );
}
/** Dans un tableau : la personne se lit ; la liste ne s'ouvre qu'au clic, pour qui peut réaffecter. */
export function PersonCell({
  person,
  activityId,
  editable,
  onChange,
}: {
  person: { id: string; firstName: string; lastName: string } | null | undefined;
  activityId?: string | null;
  editable: boolean;
  onChange(id: string): void;
}) {
  const [open, set] = useState(false),
    box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (open) {
      const s = box.current?.querySelector('select');
      s?.focus();
      try {
        s?.showPicker();
      } catch {
        /* ouverture manuelle */
      }
    }
  }, [open]);
  if (!editable) return <Person person={person} small />;
  return (
    <span ref={box} onBlur={() => set(false)}>
      {open ? (
        <PersonSelect
          label="Réaffecter à"
          value={person?.id}
          activityId={activityId}
          onChange={(v) => {
            set(false);
            if (v && v !== person?.id) onChange(v);
          }}
        />
      ) : (
        <button
          type="button"
          title="Réaffecter"
          onClick={() => set(true)}
          className="group/p -mx-1.5 -my-0.5 inline-flex max-w-full items-center gap-1 rounded-sm px-1.5 py-0.5 text-left hover:bg-white hover:ring-1 hover:ring-brume"
        >
          <Person person={person} small />
          <ChevronDown size={13} className="shrink-0 text-gris-clair group-hover/p:text-accent" aria-hidden />
        </button>
      )}
    </span>
  );
}
export function PeoplePicker({ value, onChange, id }: { value: string[]; onChange(v: string[]): void; id?: string }) {
  const { refs } = useSession(),
    chosen = value.map((v) => refs.people.find((p) => p.id === v)).filter((p) => !!p);
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap gap-1.5">
        {chosen.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full bg-voile py-0.5 pr-1.5 pl-0.5 text-sm">
            <Avatar person={p} size="xs" />
            {p.firstName} {p.lastName}
            <button
              type="button"
              aria-label={`Retirer ${p.firstName} ${p.lastName}`}
              className="rounded-full p-0.5 hover:bg-white"
              onClick={() => onChange(value.filter((x) => x !== p.id))}
            >
              <X size={13} />
            </button>
          </span>
        ))}
      </div>
      <select id={id} className="champ" value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
        <option value="">Ajouter une personne</option>
        {refs.people
          .filter((p) => !value.includes(p.id))
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.lastName} {p.firstName}
              {p.jobTitle ? `, ${p.jobTitle}` : ''}
            </option>
          ))}
      </select>
    </div>
  );
}
