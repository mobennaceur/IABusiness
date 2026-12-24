import { Check, ShieldQuestion, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Permission } from '@shared/permissions.ts';
import { api } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { Button, Checkbox, cx, Field, Modal, Notice, Textarea } from '../ui/index.tsx';

/** Conditions de sortie de l'étape. Chaque condition renvoie à l'endroit où elle se règle, sauf si l'on s'y trouve déjà (`here`). Un point de contrôle se coche ici. */
export function Gates({
  gates,
  base,
  here,
  waive,
  onWaive,
  onGo,
  edit,
}: {
  gates: any[];
  base: string;
  here?: string;
  waive?: string[];
  onWaive?(v: string[]): void;
  onGo?(): void;
  /** La personne peut cocher les points de contrôle. */ edit?: boolean;
}) {
  const check = useAct((b: { key: string; done: boolean }) => api.post(`${base}/points`, b));
  return (
    <ul className="divide-y divide-filet">
      {gates.map((g) => (
        <li key={g.key} className="flex items-start gap-3 py-2.5">
          <span
            className={cx(
              'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full',
              g.ok ? 'bg-succes-vif text-white' : 'bg-critique-fond text-critique',
            )}
          >
            {g.ok ? <Check size={12} strokeWidth={3} aria-hidden /> : <X size={12} strokeWidth={2.6} aria-hidden />}
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block font-medium">
              {g.label}
              <span className="sr-only">{g.ok ? ', remplie' : ', non remplie'}</span>
            </span>
            <span className="block text-xs text-gris">{g.detail}</span>
            {!g.ok && onWaive && g.waivable && (
              <Checkbox
                className="mt-1.5"
                label="Passer outre par dérogation"
                checked={waive!.includes(g.key)}
                onChange={(e) => onWaive(e.target.checked ? [...waive!, g.key] : waive!.filter((x) => x !== g.key))}
              />
            )}
          </span>
          {g.manual && edit ? (
            <Button small busy={check.isPending} onClick={() => check.mutate({ key: g.key.replace(/^manuel:/, ''), done: !g.ok })}>
              {g.ok ? 'Décocher' : 'Cocher'}
            </Button>
          ) : (
            !g.ok &&
            !g.manual &&
            g.tab !== here && (
              <Link to={`${base}/${g.tab}`} onClick={onGo} className="lien text-xs font-medium whitespace-nowrap">
                Traiter
              </Link>
            )
          )}
        </li>
      ))}
    </ul>
  );
}
/** Validation demandée par l'étape elle-même : la demande part d'ici, la décision se prend dans les validations. */
export function StepApproval({ a, can }: { a: any; can(...p: Permission[]): boolean }) {
  const act = useAct(() => api.post(`/affaires/${a.id}/etape/validation`), { done: 'Validation demandée' }),
    gate = a.gates.find((g: any) => g.key === 'validations');
  if (!a.stepApprovals?.length || !can('affaire.modifier') || !gate || gate.ok || /attente/.test(gate.detail)) return null;
  return (
    <Notice
      className="mt-3"
      title="Cette étape se termine par une validation"
      actions={
        <Button small icon={ShieldQuestion} busy={act.isPending} onClick={() => act.mutate()}>
          Demander la validation
        </Button>
      }
    >
      {a.stepApprovals.map((x: any) => x.label).join(', ')}.
    </Notice>
  );
}
export function StageModal({ a: live, can, onClose }: { a: any; can(...p: Permission[]): boolean; onClose(): void }) {
  // Figée à l'ouverture : le passage enregistré, l'affaire change d'étape avant que la fenêtre se ferme, et la dernière étape n'en a pas de suivante.
  const [a] = useState(live),
    next = a.flow.find((s: any) => s.key === a.next),
    missing = a.gates.filter((g: any) => !g.ok),
    hard = missing.filter((g: any) => !g.waivable),
    [waive, setWaive] = useState<string[]>([]),
    [reason, setReason] = useState(''),
    derog = can('affaire.deroger'),
    left = missing.filter((g: any) => !waive.includes(g.key)).length;
  const act = useAct(() => api.post(`/affaires/${a.id}/etape`, { to: a.next, waive, ...(reason ? { reason } : {}) }), {
    done: next.phase === 'cloture' ? 'Affaire clôturée' : `Affaire passée à l’étape « ${next.label} »`,
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`De « ${a.stepLabel} » à « ${next.label} »`}
      footer={
        <>
          <Button onClick={onClose}>Fermer</Button>
          <Button
            kind="primaire"
            busy={act.isPending}
            disabled={left > 0 || (missing.length > 0 && reason.trim().length < 10)}
            onClick={() => act.mutate()}
          >
            {missing.length && !left ? 'Passer avec dérogation' : `Passer à « ${next.label} »`}
          </Button>
        </>
      }
    >
      {next.description && <p className="mb-2 text-sm text-gris">{next.description}</p>}
      {a.gates.length ? (
        <Gates
          gates={a.gates}
          base={`/affaires/${a.id}`}
          waive={waive}
          onWaive={derog ? setWaive : undefined}
          onGo={onClose}
          edit={can('affaire.modifier')}
        />
      ) : (
        <p className="text-sm">Aucune condition ne retient l’affaire à cette étape.</p>
      )}
      {missing.length > 0 && !derog && (
        <p className="mt-3 text-sm text-gris">Une direction peut franchir l’étape par dérogation, sauf pour les conditions impératives.</p>
      )}
      {hard.length > 0 && derog && (
        <p className="mt-3 text-sm text-gris">
          {hard.length > 1 ? 'Certaines conditions sont impératives : elles' : `« ${hard[0].label} » est une condition impérative : elle`} ne{' '}
          {hard.length > 1 ? 'peuvent' : 'peut'} pas faire l’objet d’une dérogation.
        </p>
      )}
      {waive.length > 0 && (
        <Field className="mt-3" label="Motif de la dérogation" hint="Votre nom et ce motif sont inscrits au journal de l’affaire.">
          {(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      )}
    </Modal>
  );
}
