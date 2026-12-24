/** Sécurité du compte d'exploitation. */
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { SecondFactorSteps } from '../entry/SecondFactor.tsx';
import { useAct } from '../lib/hooks.tsx';
import { Body, Button, Card, Field, Input, Modal, Notice, PageHeader, Tag } from '../ui/index.tsx';
import { desk, useOperator } from './lib.tsx';
import { NewPassword } from './Platform.tsx';

const CALLS = {
  prepare: (password: string) => desk.post('/plateforme/moi/double-authentification', { password }),
  confirm: (code: string) => desk.post('/plateforme/moi/double-authentification/confirmation', { code }),
};
export function Account() {
  const { me, local } = useOperator(),
    [open, setOpen] = useState<'activer' | 'retirer' | null>(null),
    close = () => setOpen(null);
  return (
    <>
      <PageHeader title="Sécurité du compte" intro={me.email} />
      <Body className="max-w-3xl space-y-5">
        {local ? (
          <Notice title="Compte de démonstration">Il n’a ni mot de passe ni double authentification.</Notice>
        ) : (
          <>
            <Card title="Mot de passe">
              <div className="max-w-sm">
                <NewPassword onDone={() => {}} />
              </div>
            </Card>
            <Card
              title="Double authentification"
              actions={<Tag tone={me.secondFactor ? 'succes' : 'attention'}>{me.secondFactor ? 'Active' : 'Inactive'}</Tag>}
            >
              <p className="mb-4 text-sm text-gris">
                Ce compte peut suspendre une entreprise ou émettre une facture : un second facteur est vivement conseillé.
                {me.secondFactor && ' Pour changer de téléphone, retirez-la puis activez-la de nouveau.'}
              </p>
              {me.secondFactor ? (
                <Button icon={ShieldOff} onClick={() => setOpen('retirer')}>
                  Retirer
                </Button>
              ) : (
                <Button kind="primaire" icon={ShieldCheck} onClick={() => setOpen('activer')}>
                  Activer
                </Button>
              )}
            </Card>
          </>
        )}
      </Body>
      {open === 'activer' && (
        <Modal open onClose={close} title="Activer la double authentification">
          <SecondFactorSteps calls={CALLS} onDone={close} onCancel={close} cancel="Annuler" />
        </Modal>
      )}
      {open === 'retirer' && <Remove onClose={close} />}
    </>
  );
}
function Remove({ onClose }: { onClose(): void }) {
  const [v, set] = useState({ password: '', code: '' }),
    act = useAct(() => desk.del('/plateforme/moi/double-authentification', v), {
      done: 'Double authentification retirée',
      silent: true,
      onDone: onClose,
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Retirer la double authentification"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="danger" busy={act.isPending} disabled={!v.password || !v.code.trim()} onClick={() => act.mutate()}>
            Retirer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Votre mot de passe">
          {(id) => (
            <Input
              id={id}
              type="password"
              autoComplete="current-password"
              autoFocus
              value={v.password}
              onChange={(e) => set({ ...v, password: e.target.value })}
            />
          )}
        </Field>
        <Field label="Code de vérification" hint="Six chiffres de votre application, ou un code de secours.">
          {(id) => <Input id={id} autoComplete="one-time-code" value={v.code} onChange={(e) => set({ ...v, code: e.target.value })} />}
        </Field>
        {act.error && <Notice tone="critique">{act.error.message}</Notice>}
      </div>
    </Modal>
  );
}
