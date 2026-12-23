import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { api, setToken } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { Mark } from '../shell/Mark.tsx';
import { Button, cx, Field, Input, Notice } from '../ui/index.tsx';

const ROLES: { key: string; title: string; does: string }[] = [
  { key: 'commercial', title: 'Commercial', does: 'Porte l’affaire, de la réception du dossier à la remise.' },
  { key: 'responsable_activite', title: 'Responsable d’activité', does: 'Répartit les tâches de son expertise, valide et chiffre.' },
  { key: 'contributeur', title: 'Contributeur', does: 'Rédige les livrables qui lui sont confiés.' },
  { key: 'directeur_division', title: 'Directeur de division', does: 'Arbitre les priorités et valide les chiffrages.' },
  { key: 'direction_commerciale', title: 'Direction commerciale', does: 'Suit le portefeuille et valide les offres.' },
  { key: 'autorite_financiere', title: 'Autorité financière', does: 'Se prononce au-delà des seuils.' },
  { key: 'administrateur', title: 'Administrateur', does: 'Règle les rôles, les circuits, les grilles et l’IA.' },
];
/** Compte le plus parlant pour découvrir chaque rôle : celui qui a du travail en cours dans la démonstration. */
const FIRST: Record<string, string> = { commercial: 'Roussel', responsable_activite: 'Garrel', contributeur: 'Fontaine', directeur_division: 'Marchetti', direction_commerciale: 'Vasseur', autorite_financiere: 'Garnier', administrateur: 'Noël' };
export function Login({ state, onDone }: { state: any; onDone(): void }) {
  const [v, set] = useState({ email: '', password: '' }), [role, setRole] = useState('commercial');
  const enter = useAct((b: any) => api.post('/session', b), { onDone: (r) => { if (r?.token) setToken(r.token); onDone(); }, silent: true }), demo = useAct((userId: string) => api.post('/session/demonstration', { userId }), { onDone: (r) => { if (r?.token) setToken(r.token); onDone(); } });
  const people = (state.accounts ?? []).filter((a: any) => a.roleKey === role).sort((a: any, b: any) => +(b.lastName === FIRST[role]) - +(a.lastName === FIRST[role]));
  return <main className="flex min-h-dvh flex-col lg:flex-row">
    <section className="sur-nuit flex flex-col justify-between bg-nuit px-6 py-8 text-white lg:w-[38%] lg:max-w-xl lg:px-12 lg:py-12">
      <div className="flex items-center gap-3"><Mark size={34} /><span className="etroit text-xl font-bold">BidOps</span></div>
      <div className="my-8 lg:my-0"><h1 className="max-w-[16ch] text-2xl lg:text-[2.5rem] lg:leading-[1.08]">De l’appel d’offres à la proposition remise</h1><p className="mt-4 max-w-[46ch] text-brume">Chaque exigence garde sa source, chaque tâche son responsable, chaque prix sa justification.</p><Chevrons /></div>
      <p className="text-xs text-brume/80">{state.firm?.name}{state.firm?.tagline ? `, ${state.firm.tagline.toLowerCase()}` : ''}. Version {state.version}.</p>
    </section>
    <section className="flex flex-1 items-center justify-center px-6 py-8 lg:px-12"><div className="w-full max-w-2xl">
      {state.demo ? <>
        <h2 className="text-xl">Choisir un compte de démonstration</h2>
        <p className="mt-1 max-w-[62ch] text-sm text-gris">Les personnes, clients, tarifs et affaires sont fictifs. Changer de compte montre ce que chaque rôle voit et peut décider.{state.mode === 'navigateur' && ' Les données restent dans ce navigateur : ne saisissez rien de confidentiel.'}</p>
        <div className="mt-5 grid gap-6 md:grid-cols-[15rem_1fr]">
          <div role="radiogroup" aria-label="Rôle" className="flex flex-col">{ROLES.map((r) => <button key={r.key} type="button" role="radio" aria-checked={role === r.key} onClick={() => setRole(r.key)} className={cx('min-h-9 rounded-sm px-3 text-left text-sm font-semibold', role === r.key ? 'bg-marine text-white' : 'text-nuit hover:bg-givre')}>{r.title}</button>)}</div>
          <div><p className="mb-2 text-sm text-gris">{ROLES.find((r) => r.key === role)!.does}</p><ul className="max-h-[22rem] overflow-y-auto border-t border-filet">{people.map((p: any) => <li key={p.id} className="border-b border-filet"><button type="button" disabled={demo.isPending} onClick={() => demo.mutate(p.id)} className="group flex w-full items-center justify-between gap-3 px-2 py-2.5 text-left hover:bg-fond"><span><span className="block font-semibold">{p.firstName} {p.lastName}</span><span className="block text-xs text-gris">{p.jobTitle}</span></span><ArrowRight size={16} className="text-brume transition-transform group-hover:translate-x-0.5 group-hover:text-acier" aria-hidden /></button></li>)}</ul></div>
        </div>
      </> : <form className="mx-auto max-w-sm" onSubmit={(e) => { e.preventDefault(); enter.mutate(v); }}>
        <h2 className="text-xl">Se connecter</h2>
        <div className="mt-5 space-y-4"><Field label="Adresse électronique">{(id) => <Input id={id} type="email" autoComplete="username" required value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} />}</Field><Field label="Mot de passe">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} />}</Field>{enter.error && <Notice tone="critique">{enter.error.message}</Notice>}<Button kind="primaire" type="submit" busy={enter.isPending} className="w-full">Se connecter</Button></div>
      </form>}
    </div></section>
  </main>;
}
/** Première connexion avec un mot de passe attribué par quelqu'un d'autre : rien ne s'ouvre avant qu'il soit remplacé. */
export function FirstPassword({ name, onDone, onLeave }: { name: string; onDone(): void; onLeave(): void }) {
  const [v, set] = useState({ current: '', next: '', again: '' }), act = useAct(() => api.put('/moi/mot-de-passe', { current: v.current, next: v.next }), { silent: true, onDone }), differs = v.again.length > 0 && v.again !== v.next;
  return <main id="contenu" className="flex min-h-dvh items-center justify-center bg-fond px-5 py-10"><form className="w-full max-w-md rounded-md bg-white p-6 ring-1 ring-filet sm:p-8" onSubmit={(e) => { e.preventDefault(); act.mutate(); }}>
    <h1 className="text-xl">Choisissez votre mot de passe</h1>
    <p className="mt-1 text-sm text-gris">Bonjour {name}. Votre mot de passe actuel a été attribué par un administrateur : remplacez-le pour entrer.</p>
    <div className="mt-5 space-y-4">
      <Field label="Mot de passe provisoire">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={v.current} onChange={(e) => set({ ...v, current: e.target.value })} />}</Field>
      <Field label="Nouveau mot de passe" hint="Douze caractères au moins.">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={v.next} onChange={(e) => set({ ...v, next: e.target.value })} />}</Field>
      <Field label="Nouveau mot de passe, une seconde fois">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={v.again} onChange={(e) => set({ ...v, again: e.target.value })} />}</Field>
      {differs && <Notice tone="attention">Les deux saisies diffèrent.</Notice>}{act.error && <Notice tone="critique">{(act.error as Error).message}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-3"><Button onClick={onLeave}>Se déconnecter</Button><Button kind="primaire" type="submit" busy={act.isPending} disabled={!v.current || v.next.length < 12 || v.again !== v.next}>Enregistrer et entrer</Button></div>
    </div>
  </form></main>;
}
const STEPS = ['Dossier', 'Exigences', 'Contributions', 'Audit', 'Prix', 'Validation', 'Remise'];
const Chevrons = () => <svg viewBox="0 0 420 74" className="mt-8 w-full max-w-md" aria-hidden>{STEPS.map((s, i) => <g key={s}><path d={`M${i * 59} 26h${49}l9 11-9 11h-49${i ? 'l9-11' : ''}z`} fill={i === 6 ? '#fff' : i === 5 ? '#4A9AD9' : '#81A4BF'} fillOpacity={i > 4 ? 1 : 0.35 + i * 0.13} /><text x={i * 59 + 30} y={i % 2 ? 66 : 17} textAnchor="middle" fontSize="11" fill="#c3d3e1">{s}</text></g>)}</svg>;
