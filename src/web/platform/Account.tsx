/** Sécurité du compte d'exploitation. */
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { renderSVG } from 'uqr';
import { useAct } from '../lib/hooks.tsx';
import { Body, Button, Card, Field, Input, Modal, Notice, PageHeader, Tag } from '../ui/index.tsx';
import { desk, useOperator } from './lib.tsx';
import { NewPassword } from './Platform.tsx';

export function Account() {
  const { me, local } = useOperator(), [s, setS] = useState<{ secret: string; uri: string } | null>(null), [code, setCode] = useState(''), start = useAct(() => desk.post<any>('/plateforme/moi/double-authentification'), { onDone: setS }), confirm = useAct(() => desk.post('/plateforme/moi/double-authentification/confirmation', { code }), { done: 'Double authentification active', silent: true, onDone: () => { setS(null); setCode(''); } });
  return <><PageHeader title="Sécurité du compte" intro={me.email} /><Body className="max-w-3xl space-y-5">{local ? <Notice title="Compte de démonstration">Il n’a ni mot de passe ni double authentification.</Notice> : <><Card title="Mot de passe"><div className="max-w-sm"><NewPassword onDone={() => {}} /></div></Card><Card title="Double authentification" actions={<Tag tone={me.secondFactor ? 'succes' : 'attention'}>{me.secondFactor ? 'Active' : 'Inactive'}</Tag>}><p className="mb-4 text-sm text-gris">Ce compte peut suspendre une entreprise ou émettre une facture : un second facteur est vivement conseillé.</p><Button kind={me.secondFactor ? 'secondaire' : 'primaire'} icon={ShieldCheck} busy={start.isPending} onClick={() => start.mutate()}>{me.secondFactor ? 'Changer de téléphone' : 'Activer'}</Button></Card></>}</Body>
    {s && <Modal open onClose={() => setS(null)} title="Activer la double authentification" footer={<><Button onClick={() => setS(null)}>Annuler</Button><Button kind="primaire" busy={confirm.isPending} disabled={code.replace(/\s/g, '').length !== 6} onClick={() => confirm.mutate()}>Vérifier et activer</Button></>}><div className="grid items-center gap-5 sm:grid-cols-[11rem_1fr]"><div role="img" aria-label="Code QR à lire avec l’application" className="mx-auto w-44" dangerouslySetInnerHTML={{ __html: renderSVG(s.uri, { border: 1 }) }} /><div className="space-y-4"><p className="text-sm">Lisez ce code avec votre application, ou saisissez la clé : <code className="mt-1 block rounded-sm bg-fond px-2.5 py-1.5 break-all">{s.secret.match(/.{1,4}/g)!.join(' ')}</code></p><Field label="Code à six chiffres" error={confirm.error?.message}>{(id) => <Input id={id} inputMode="numeric" autoFocus maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />}</Field></div></div></Modal>}</>;
}
