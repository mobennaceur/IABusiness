import { ArrowRight, FileText, PenLine } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { addBusinessDays, formatDay, today } from '@shared/dates.ts';
import { DOC_KINDS, type DocKind } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { AffairFields, bodyOf, formOf, type AffairForm } from '../affair/form.tsx';
import { api } from '../lib/api.ts';
import { useAct, useSession, useToast } from '../lib/hooks.tsx';
import { Body, Button, Checkbox, cx, FileDrop, Notice, PageHeader } from '../ui/index.tsx';

/** Création d'une affaire : on dépose le dossier, l'application relève ce qui est écrit, la personne vérifie et complète. */
export function NewAffair() {
  const go = useNavigate(), toast = useToast(), { can, me } = useSession(), [files, setFiles] = useState<File[]>([]), [read, setRead] = useState<any>(null), [manual, setManual] = useState(false), [f, set] = useState<AffairForm>(() => formOf({ receivedOn: today() })), [analyse, setAnalyse] = useState(true), [step, setStep] = useState<string | null>(null);
  const lecture = useAct((list: File[]) => { const b = new FormData(); for (const x of list) b.append('fichiers', x); return api.upload<any>('/lecture-consultation', b); }, { onDone(r, list) { const h = r.hints ?? {}; setFiles(list); setRead(r); set((v) => ({ ...v, name: h.name ?? v.name, clientId: r.client?.id ?? v.clientId, consultationRef: h.reference ?? v.consultationRef, consultationType: h.consultationType ?? v.consultationType, serviceType: h.serviceType ?? v.serviceType, estimatedBudget: h.budget ?? v.estimatedBudget, questionsDueOn: h.questionsDay ?? v.questionsDueOn, dueDay: h.dueDay ?? v.dueDay, dueTime: h.dueTime ?? v.dueTime, defenseOn: h.defenseDay ?? v.defenseOn })); } });
  const create = useAct(async () => {
    setStep('Création de l’affaire');
    const a = await api.post<any>('/affaires', bodyOf(f));
    try {
      if (files.length) { setStep(`Import de ${plural(files.length, 'document')}`); const b = new FormData(); for (const x of files) b.append('fichiers', x); await api.upload(`/affaires/${a.id}/documents`, b); if (analyse) { setStep('Lancement de l’analyse'); await api.post(`/affaires/${a.id}/analyses`, { engine: 'auto' }); } }
    } catch (e: any) { toast({ tone: 'erreur', text: `Affaire créée, mais l’import a échoué : ${e.message}` }); return { ...a, partial: true }; }
    return a;
  }, { done: (r) => `Affaire ${r.reference} créée`, onDone: (r) => go(files.length ? `/affaires/${r.id}/${r.partial ? 'documents' : 'analyse'}` : `/affaires/${r.id}/documents`) });
  const ready = read || manual, tight = f.dueDay && f.dueDay < addBusinessDays(today(), 5), missing = [f.name.trim().length < 3 && 'le nom', !f.clientId && 'le client', !f.dueDay && 'la date de remise'].filter(Boolean) as string[];
  return <><PageHeader title="Nouvelle affaire" intro={ready ? 'Vérifiez ce qui a été relevé, complétez ce qui manque.' : 'Déposez le dossier reçu du client, ou saisissez les informations à la main.'} />
    <Body className="max-w-5xl">{!ready ? <div className="grid gap-6 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"><FileDrop multiple busy={lecture.isPending} accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv" onFiles={(x) => lecture.mutate(x)}>Cahier des charges, règlement, annexes : PDF, Word, Excel, PowerPoint ou texte.<br />Rien n’est enregistré tant que l’affaire n’est pas créée.</FileDrop><div className="flex flex-col items-start justify-center gap-2 rounded-md bg-fond px-6 py-6"><PenLine size={20} className="text-brume" aria-hidden /><p className="font-bold">Sans document</p><p className="text-sm text-gris">Pour une demande arrivée par téléphone, ou un dossier attendu plus tard.</p><Button onClick={() => setManual(true)}>Saisir à la main</Button></div></div> : <form className="space-y-7" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      {read && <section className="rounded-md bg-fond px-4 py-3"><h2 className="text-base">Dossier lu</h2><ul className="mt-1.5 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{read.files.map((x: any) => <li key={x.name} className="flex items-start gap-2"><FileText size={15} className="mt-0.5 shrink-0 text-brume" aria-hidden /><span className="min-w-0"><span className="block truncate font-semibold">{x.name}</span><span className={cx('text-xs', x.error ? 'text-critique' : 'text-gris')}>{x.error ?? `${DOC_KINDS[x.kind as DocKind]}, ${x.pages ? plural(x.pages, 'page') : plural(x.passages, 'passage')}`}</span></span></li>)}</ul>{!read.client && <p className="mt-2 text-sm">Aucun client du référentiel n’est nommé dans le dossier : choisissez-le ou créez sa fiche.</p>}</section>}
      <AffairFields f={f} set={set} sources={sourcesOf(read)} editOwner={can('affaire.modifier.toutes')} suggest={read && !read.client ? read.hints?.clientName : undefined} />
      {tight && <Notice tone="attention" title={f.dueDay < today() ? 'La date de remise est passée' : 'Délai court'}>{f.dueDay < today() ? `Le ${formatDay(f.dueDay)} est antérieur à aujourd’hui.` : `Remise le ${formatDay(f.dueDay)} : le plan de travail signalera les tâches qui ne tiennent pas.`}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-filet pt-4">{files.length > 0 ? <Checkbox label="Lancer l’analyse dès la création" hint="Claude s’il est disponible, sinon le moteur de règles." checked={analyse} onChange={(e) => setAnalyse(e.target.checked)} /> : <span className="text-sm text-gris">L’affaire sera portée par {me.firstName} {me.lastName}{f.ownerId && f.ownerId !== me.id ? ', sauf choix contraire ci-dessus' : ''}.</span>}<div className="flex items-center gap-3">{missing.length > 0 && <span className="text-sm text-gris">Il manque {missing.join(', ').replace(/, ([^,]*)$/, ' et $1')}.</span>}<Button onClick={() => { setRead(null); setManual(false); setFiles([]); }}>Recommencer</Button><Button type="submit" kind="primaire" icon={ArrowRight} busy={create.isPending} disabled={f.name.trim().length < 3 || !f.clientId}>{create.isPending ? (step ?? 'Création') : 'Créer l’affaire'}</Button></div></div>
    </form>}</Body></>;
}
const sourcesOf = (r: any) => ({ remise: r?.sources?.remise, questions: r?.sources?.questions, soutenance: r?.sources?.soutenance, budget: r?.sources?.budget });
