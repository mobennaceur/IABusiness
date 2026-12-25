import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ORIGINS, type Origin } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct } from '../lib/hooks.tsx';
import { Button, Empty, Input, Modal, Tag, Textarea } from '../ui/index.tsx';
import { useAffair } from './Affair.tsx';

/** Origine d'un contenu. Ce qu'écrit un modèle est signalé partout ; ce que calcule une règle ne l'est que dans la fiche de détail (« full »). */
export const OriginTag = ({ origin, full }: { origin: Origin | string | null | undefined; full?: boolean }) => {
  const o = ORIGINS[origin as Origin];
  return o && origin !== 'humain' && (origin !== 'regles' || full) ? (
    <Tag tone={origin === 'claude' || origin === 'agent' ? 'info' : 'neutre'} title={o.help}>
      {o.label}
    </Tag>
  ) : null;
};
/** Synthèse exécutive : chaque affirmation renvoie aux constats sur lesquels elle repose. */
export function Brief({ brief }: { brief: any }) {
  const { base, can, open } = useAffair(),
    [edit, setEdit] = useState(false);
  if (!brief.content?.length)
    return (
      <Empty title="La synthèse sera établie par l’analyse du dossier" action={<Button to={`${base}/documents`}>Ouvrir les documents</Button>}>
        Importez les pièces de la consultation, puis lancez l’analyse. Chaque point de la synthèse renverra à la phrase du dossier dont il est tiré.
      </Empty>
    );
  return (
    <div>
      <div className="gap-10 md:columns-2">
        {brief.content.map((s: any) => (
          <div key={s.title} className="mb-5 break-inside-avoid">
            <h3 className="mb-1">{s.title}</h3>
            <ul className="space-y-1.5 text-sm">
              {s.items.map((i: any, k: number) => (
                <li key={k} className="max-w-[70ch] leading-[1.55]">
                  {i.text}{' '}
                  {i.refs?.length > 0 && (
                    <span className="chiffres text-[11px] whitespace-nowrap text-gris">
                      {i.refs.slice(0, 4).map((r: string, n: number) => (
                        <span key={r}>
                          {n > 0 && ', '}
                          <Link to={`${base}/analyse?constat=${r}`} title="Voir la source" className="text-accent hover:underline">
                            {r}
                          </Link>
                        </span>
                      ))}
                      {i.refs.length > 4 && ` et ${plural(i.refs.length - 4, 'autre')}`}
                    </span>
                  )}
                  {i.doubt && (
                    <>
                      {' '}
                      <Tag
                        tone="attention"
                        title={
                          i.doubt === 'source'
                            ? 'Phrase écrite par le modèle, qu’aucun constat n’appuie'
                            : 'Un chiffre de cette phrase ne figure dans aucun des constats cités'
                        }
                      >
                        {i.doubt === 'source' ? 'Sans source' : 'Chiffre à vérifier'}
                      </Tag>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <OriginTag origin={brief.origin} />
        {brief.origin !== 'humain' && <span className="text-xs text-gris">Les codes renvoient aux constats et à leur extrait source.</span>}
        {can('analyse.revoir') && open && (
          <Button small kind="discret" icon={Pencil} onClick={() => setEdit(true)}>
            Réécrire
          </Button>
        )}
      </div>
      {edit && <EditBrief brief={brief} onClose={() => setEdit(false)} />}
    </div>
  );
}
function EditBrief({ brief, onClose }: { brief: any; onClose(): void }) {
  const { a } = useAffair(),
    [v, set] = useState<{ title: string; text: string; refs: string[][] }[]>(
      brief.content.map((s: any) => ({
        title: s.title,
        text: s.items.map((i: any) => i.text).join('\n'),
        refs: s.items.map((i: any) => i.refs ?? []),
      })),
    ),
    before = new Map<string, string[]>(brief.content.flatMap((s: any) => s.items.map((i: any) => [i.text, i.refs ?? []])));
  const act = useAct(
    () =>
      api.put(`/affaires/${a.id}/synthese`, {
        content: v
          .filter((s) => s.title.trim() && s.text.trim())
          .map((s, k) => ({
            title: s.title,
            items: s.text
              .split('\n')
              .map((t) => t.trim())
              .filter(Boolean)
              .map((text, i) => ({ text, refs: before.get(text) ?? v[k]!.refs[i] ?? [] })),
          })),
      }),
    { done: 'Synthèse enregistrée dans une nouvelle version', onDone: onClose },
  );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title="Réécrire la synthèse"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} onClick={() => act.mutate()}>
            Enregistrer une nouvelle version
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-gris">Une ligne par point. Les renvois aux constats sont conservés à leur place.</p>
      <div className="space-y-4">
        {v.map((s, i) => (
          <div key={i} className="space-y-1.5">
            <Input
              aria-label="Titre de la rubrique"
              className="font-bold"
              value={s.title}
              onChange={(e) => set(v.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))}
            />
            <Textarea
              aria-label={`Contenu de ${s.title}`}
              rows={Math.min(9, s.text.split('\n').length + 2)}
              value={s.text}
              onChange={(e) => set(v.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))}
            />
          </div>
        ))}
        <Button small onClick={() => set([...v, { title: '', text: '', refs: [] }])}>
          Ajouter une rubrique
        </Button>
      </div>
    </Modal>
  );
}
