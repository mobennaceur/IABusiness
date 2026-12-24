import { useState } from 'react';
import { Link } from 'react-router';
import { cents } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { Button, Checkbox, Field, Input, Notice } from '../ui/index.tsx';
import { EntryCard, PublicFrame, type PublicState } from './Entry.tsx';

/** Ouverture d'un essai en ligne. L'espace est créé tout de suite ; le lien d'accès part par courriel. */
export function Signup({ state }: { state: PublicState }) {
  const [v, set] = useState({ company: '', firstName: '', lastName: '', email: '', sector: '', accept: false }), [done, setDone] = useState(false), act = useAct(() => api.post('/inscription', { ...v, sector: v.sector || null }), { silent: true, onDone: () => setDone(true) }), field = (k: 'company' | 'firstName' | 'lastName' | 'email' | 'sector') => (id: string) => <Input id={id} type={k === 'email' ? 'email' : 'text'} required={k !== 'sector'} autoComplete={{ company: 'organization', firstName: 'given-name', lastName: 'family-name', email: 'email', sector: 'off' }[k]} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />;
  return <PublicFrame state={state} narrow><EntryCard title="Ouvrir un essai" intro={done ? undefined : `Trente jours, toutes les fonctions, sans moyen de paiement.${state.licenceCents ? ` Ensuite ${cents(state.licenceCents)} hors taxes par utilisateur et par mois, si vous commandez.` : ''}`}>{done ? <Notice tone="succes" title="Votre espace est prêt">Un lien d’accès vient de partir vers {v.email}. Il est valable sept jours.</Notice> : <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); act.mutate(); }}><Field label="Entreprise">{field('company')}</Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Prénom">{field('firstName')}</Field><Field label="Nom">{field('lastName')}</Field></div><Field label="Adresse professionnelle">{field('email')}</Field><Field label="Secteur" optional>{field('sector')}</Field><Checkbox checked={v.accept} onChange={(e) => set({ ...v, accept: e.target.checked })} label="J’accepte les conditions d’utilisation et le traitement de ces informations pour ouvrir l’espace." />{act.error && <Notice tone="critique">{act.error.message}</Notice>}<Button kind="primaire" type="submit" className="w-full" busy={act.isPending} disabled={!v.accept}>Ouvrir l’espace</Button></form>}<p className="mt-4 text-sm"><Link to="/connexion" className="text-accent hover:underline">J’ai déjà un compte</Link></p></EntryCard></PublicFrame>;
}
