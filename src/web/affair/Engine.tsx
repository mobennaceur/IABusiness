import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '../lib/hooks.tsx';
import { Button, Modal, Segmented } from '../ui/index.tsx';
import { KeyField } from '../pages/KeyField.tsx';

export type EngineChoice = 'auto' | 'claude' | 'regles';
/** Choix du moteur avant un traitement : règles déterministes ou modèle Claude, avec ce que chacun fait. */
export function EngineModal({
  title,
  what,
  action,
  onRun,
  onClose,
  busy,
  children,
}: {
  title: string;
  what: { regles: string; claude: string };
  action: string;
  onRun(e: EngineChoice): void;
  onClose(): void;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  const st = useApi<any>('/ia/etat'),
    ready = !!st.data?.ready,
    [engine, set] = useState<'claude' | 'regles' | null>(null),
    chosen = engine ?? (ready ? 'claude' : 'regles');
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            kind="primaire"
            icon={chosen === 'claude' ? Sparkles : undefined}
            busy={busy}
            disabled={chosen === 'claude' && !ready}
            onClick={() => onRun(chosen)}
          >
            {action}
          </Button>
        </>
      }
    >
      <Segmented
        label="Moteur"
        value={chosen}
        onChange={(v) => set(v)}
        options={[
          ['claude', 'Claude'],
          ['regles', 'Moteur de règles'],
        ]}
      />
      <p className="mt-3 text-sm">{what[chosen]}</p>
      {chosen === 'claude' && !ready && (
        <div className="mt-3">
          <KeyField status={st.data} />
        </div>
      )}
      {children && <div className="mt-4">{children}</div>}
    </Modal>
  );
}
