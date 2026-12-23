import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { STAGES, stepTo, type Stage } from '@shared/domain.ts';
import type { Permission } from '@shared/permissions.ts';
import { api } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { Button, Checkbox, cx, Field, Modal, Textarea } from '../ui/index.tsx';

/** Conditions de sortie de l'étape. Chaque condition renvoie à l'endroit où elle se règle, sauf si l'on s'y trouve déjà (`here`). */
export function Gates({ gates, base, here, waive, onWaive, onGo }: { gates: any[]; base: string; here?: string; waive?: string[]; onWaive?(v: string[]): void; onGo?(): void }) {
  return <ul className="border-t border-filet">{gates.map((g) => <li key={g.key} className="flex items-start gap-2.5 border-b border-filet py-2"><span className={cx('mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full', g.ok ? 'bg-succes text-white' : 'bg-white text-critique ring-1 ring-critique/60')}>{g.ok ? <Check size={12} strokeWidth={3} aria-hidden /> : <X size={11} strokeWidth={3} aria-hidden />}</span><span className="min-w-0 flex-1 text-sm"><span className="block font-semibold">{g.label}<span className="sr-only">{g.ok ? ', remplie' : ', non remplie'}</span></span><span className="block text-xs text-gris">{g.detail}</span>{!g.ok && onWaive && g.waivable && <Checkbox className="mt-1" label="Passer outre par dérogation" checked={waive!.includes(g.key)} onChange={(e) => onWaive(e.target.checked ? [...waive!, g.key] : waive!.filter((x) => x !== g.key))} />}</span>{!g.ok && g.tab !== here && <Link to={`${base}/${g.tab}`} onClick={onGo} className="lien text-xs font-semibold whitespace-nowrap">Traiter</Link>}</li>)}</ul>;
}
export function StageModal({ a: live, can, onClose }: { a: any; can(p: Permission): boolean; onClose(): void }) {
  // Figée à l'ouverture : le passage enregistré, l'affaire change d'étape avant que la fenêtre se ferme, et la dernière étape n'en a pas de suivante.
  const [a] = useState(live), missing = a.gates.filter((g: any) => !g.ok), hard = missing.filter((g: any) => !g.waivable), [waive, setWaive] = useState<string[]>([]), [reason, setReason] = useState(''), derog = can('affaire.deroger'), to = a.next as Stage, left = missing.filter((g: any) => !waive.includes(g.key)).length;
  const act = useAct(() => api.post(`/affaires/${a.id}/etape`, { to, waive, ...(reason ? { reason } : {}) }), { done: to === 'cloture' ? 'Affaire clôturée' : `Affaire passée à l’étape ${STAGES[to].label}`, onDone: onClose });
  return <Modal open onClose={onClose} title={`De « ${STAGES[a.stage as Stage].label} » à « ${STAGES[to].label} »`} footer={<><Button onClick={onClose}>Fermer</Button><Button kind="primaire" busy={act.isPending} disabled={left > 0 || (missing.length > 0 && reason.trim().length < 10)} onClick={() => act.mutate()}>{missing.length && !left ? 'Passer avec dérogation' : stepTo(to)}</Button></>}>
    <Gates gates={a.gates} base={`/affaires/${a.id}`} waive={waive} onWaive={derog ? setWaive : undefined} onGo={onClose} />
    {missing.length > 0 && !derog && <p className="mt-3 text-sm text-gris">Une direction peut franchir l’étape par dérogation, sauf pour les conditions impératives.</p>}
    {hard.length > 0 && derog && <p className="mt-3 text-sm text-gris">{hard.length > 1 ? 'Certaines conditions sont impératives : elles' : `« ${hard[0].label} » est une condition impérative : elle`} ne {hard.length > 1 ? 'peuvent' : 'peut'} pas faire l’objet d’une dérogation.</p>}
    {waive.length > 0 && <Field className="mt-3" label="Motif de la dérogation" hint="Votre nom et ce motif sont inscrits au journal de l’affaire.">{(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>}
  </Modal>;
}
