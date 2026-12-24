import { ArrowRight, FileText, FolderOpen, PenLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { addBusinessDays, dayOf, formatDay, today } from '@shared/dates.ts';
import { DOC_KINDS, type DocKind } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { targets } from '@shared/workflow.ts';
import { ACCEPT, typedFile } from '../affair/Documents.tsx';
import { AffairFields, bodyOf, formOf, type AffairForm } from '../affair/form.tsx';
import { api } from '../lib/api.ts';
import { useAct, useApi, useDownload, useSession, useToast } from '../lib/hooks.tsx';
import { Body, Button, Card, Checkbox, cx, Field, FileDrop, Loader, Notice, PageHeader, Section, Select, Skeleton, Textarea } from '../ui/index.tsx';

/** Création d'une affaire : on dépose le dossier, l'application relève ce qui est écrit, la personne vérifie et complète. */
export function NewAffair() {
  const go = useNavigate(),
    toast = useToast(),
    { can, me } = useSession(),
    [files, setFiles] = useState<File[]>([]),
    [read, setRead] = useState<any>(null),
    [manual, setManual] = useState(false),
    [f, set] = useState<AffairForm>(() => formOf({ receivedOn: today() })),
    [typed, setTyped] = useState(''),
    [analyse, setAnalyse] = useState(true),
    sent = typed.trim().length >= 20 ? [...files, typedFile(typed)] : files,
    [step, setStep] = useState<string | null>(null);
  const lecture = useAct(
    (list: File[]) => {
      const b = new FormData();
      for (const x of list) b.append('fichiers', x);
      return api.upload<any>('/lecture-consultation', b);
    },
    {
      onDone(r, list) {
        const h = r.hints ?? {};
        setFiles(list);
        setRead(r);
        set((v) => ({
          ...v,
          name: h.name ?? v.name,
          clientId: r.client?.id ?? v.clientId,
          consultationRef: h.reference ?? v.consultationRef,
          consultationType: h.consultationType ?? v.consultationType,
          serviceType: h.serviceType ?? v.serviceType,
          estimatedBudget: h.budget ?? v.estimatedBudget,
          questionsDueOn: h.questionsDay ?? v.questionsDueOn,
          dueDay: h.dueDay ?? v.dueDay,
          dueTime: h.dueTime ?? v.dueTime,
          defenseOn: h.defenseDay ?? v.defenseOn,
        }));
      },
    },
  );
  const [p] = useSearchParams(),
    from = p.get('reception'),
    box = useApi<any[]>(from ? '/receptions' : null),
    got = box.data?.find((r) => r.id === from),
    taken = useRef(false),
    flows = useApi<any[]>('/workflows'),
    [flow, setFlow] = useState('');
  // Une réception apporte son titre, ses dates et ses pièces. Ce que le dossier dit l'emporte sur l'annonce ; la personne a le dernier mot.
  useEffect(() => {
    if (!got || taken.current) return;
    taken.current = true;
    const base = formOf({ receivedOn: dayOf(got.receivedAt), dueAt: got.dueAt, estimatedBudget: got.amount, summary: got.summary, name: got.title });
    set(base);
    if (!got.files.length) {
      setRead({ files: [], hints: { clientName: got.clientName }, client: null });
      return;
    }
    void Promise.all(got.files.map(async (x: any) => new File([(await api.blob(`/receptions/${got.id}/fichiers/${x.rank}`)).blob], x.name)))
      .then((l) => lecture.mutate(l))
      .catch((e) => {
        toast({ tone: 'erreur', text: e.message });
        setManual(true);
      });
  }, [got]);
  const auto =
    flows.data?.find((w) => !w.isDefault && w.live && !w.archivedAt && targets(w.applies, { ...f, divisionId: f.divisionId || me.divisionId })) ??
    flows.data?.find((w) => w.isDefault);
  const samples = useApi<{ key: string; title: string; detail: string; files: string[] }[]>('/exemples', { staleTime: Infinity }),
    download = useDownload();
  const sample = useAct(
      (x: { key: string; files: string[] }) =>
        Promise.all(x.files.map(async (name, i) => new File([(await api.blob(`/exemples/${x.key}/${i}`)).blob], name))),
      { onDone: (list) => lecture.mutate(list) },
    ),
    busy = sample.isPending || lecture.isPending;
  const create = useAct(
    async () => {
      setStep('Création de l’affaire');
      const a = await api.post<any>('/affaires', { ...bodyOf(f), ...(flow ? { workflowId: flow } : {}), ...(got ? { receptionId: got.id } : {}) });
      try {
        if (got) {
          if (got.files.length && analyse) {
            setStep('Lancement de l’analyse');
            await api.post(`/affaires/${a.id}/analyses`, { engine: 'auto' });
          }
        } else if (sent.length) {
          setStep(`Import de ${plural(sent.length, 'document')}`);
          const b = new FormData();
          for (const x of sent) b.append('fichiers', x);
          if (!files.length) b.append('nature', 'echange');
          await api.upload(`/affaires/${a.id}/documents`, b);
          if (analyse) {
            setStep('Lancement de l’analyse');
            await api.post(`/affaires/${a.id}/analyses`, { engine: 'auto' });
          }
        }
      } catch (e: any) {
        toast({ tone: 'erreur', text: `Affaire créée, mais l’import a échoué : ${e.message}` });
        return { ...a, partial: true };
      }
      return a;
    },
    {
      done: (r) => `Affaire ${r.reference} créée`,
      onDone: (r) =>
        go(sent.length || got?.files.length ? `/affaires/${r.id}/${r.partial ? 'documents' : 'analyse'}` : `/affaires/${r.id}/documents`),
    },
  );
  const ready = read || manual,
    tight = f.dueDay && f.dueDay < addBusinessDays(today(), 5),
    missing = [f.name.trim().length < 3 && 'le nom', !f.clientId && 'le client', !f.dueDay && 'la date de remise'].filter(Boolean) as string[];
  return (
    <>
      <PageHeader
        title="Nouvelle affaire"
        intro={
          got
            ? `Depuis la réception de « ${got.title} ». Ses pièces rejoignent l’affaire à la création.`
            : read
              ? 'Vérifiez ce qui a été relevé, complétez ce qui manque.'
              : manual
                ? 'Le nom et le client suffisent pour ouvrir l’affaire. Le reste se complète ensuite.'
                : 'Déposez le dossier reçu du client, ou saisissez les informations à la main.'
        }
      />
      <Body className="max-w-5xl space-y-5">
        {from && box.data && (!got || got.status !== 'a_traiter') ? (
          <Notice
            tone="attention"
            title="Cette réception a déjà été traitée"
            actions={
              <Button small to="/receptions">
                Voir les réceptions
              </Button>
            }
          />
        ) : from && !ready ? (
          <Loader query={box}>
            {() => (
              <>
                <p role="status" className="text-sm text-gris">
                  Lecture des pièces reçues
                </p>
                <Skeleton lines={7} />
              </>
            )}
          </Loader>
        ) : !ready ? (
          <div className="grid gap-5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card as="div">
              <FileDrop multiple busy={lecture.isPending} accept={ACCEPT} onFiles={(x) => lecture.mutate(x)}>
                Cahier des charges, règlement, annexes : PDF, Word, Excel, PowerPoint, texte, ou le dossier entier en ZIP.
                <br />
                Rien n’est enregistré tant que l’affaire n’est pas créée.
              </FileDrop>
            </Card>
            <Card as="div" className="flex flex-col items-start justify-center gap-2">
              <PenLine size={20} className="text-brume" aria-hidden />
              <p className="font-bold">Sans document</p>
              <p className="text-sm text-gris">Pour une demande arrivée par courriel ou par téléphone, ou un dossier attendu plus tard.</p>
              <Button onClick={() => setManual(true)}>Saisir à la main</Button>
            </Card>
            {!!samples.data?.length && (
              <Section
                className="md:col-span-2"
                title="Dossiers d’essai"
                intro="Des consultations fictives, que personne n’a encore traitées. Ouvrez-en une pour dérouler le parcours, du cahier des charges à la proposition."
              >
                <ul className="liste">
                  {samples.data.map((x) => (
                    <li key={x.key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-filet py-3">
                      <div className="min-w-0 flex-1 basis-80">
                        <p className="font-medium">{x.title}</p>
                        <p className="text-sm text-gris">{x.detail}</p>
                        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                          {x.files.map((n, i) => (
                            <button
                              key={n}
                              type="button"
                              className="inline-flex items-center gap-1 text-accent hover:underline"
                              title="Télécharger"
                              onClick={() => download(`/exemples/${x.key}/${i}`)}
                            >
                              <FileText size={12} aria-hidden />
                              {n}
                            </button>
                          ))}
                        </p>
                      </div>
                      <Button icon={FolderOpen} busy={busy && sample.variables?.key === x.key} disabled={busy} onClick={() => sample.mutate(x)}>
                        Ouvrir ce dossier
                      </Button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </div>
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            {read && read.files.length > 0 && (
              <Card title="Dossier lu">
                <ul className="mt-1.5 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {read.files.map((x: any) => (
                    <li key={x.name} className="flex items-start gap-2">
                      <FileText size={15} className="mt-0.5 shrink-0 text-brume" aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{x.name}</span>
                        <span className={cx('text-xs', x.error ? 'text-critique' : 'text-gris')}>
                          {x.error ??
                            `${DOC_KINDS[x.kind as DocKind]}, ${x.pages ? plural(x.pages, 'page') : x.passages ? plural(x.passages, 'passage') : 'joint sans être lu'}`}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                {!read.client && (
                  <p className="mt-2 text-sm">Aucun client du référentiel n’est nommé dans le dossier : choisissez-le ou créez sa fiche.</p>
                )}
              </Card>
            )}
            {read?.hints?.applicationDay && (
              <Notice title="Consultation en deux temps">
                Les candidatures sont à déposer avant le {formatDay(read.hints.applicationDay)}
                {read.hints.applicationTime ? ` à ${read.hints.applicationTime.replace(':', ' h ')}` : ''}. La date de remise ci-dessous est celle des
                offres.
              </Notice>
            )}
            {manual && !got && (
              <Card as="div">
                <Field
                  label="Demande du client"
                  optional
                  hint="Courriel reçu, notes d’appel. Ce texte devient une pièce du dossier, que l’analyse lit et cite."
                >
                  {(id) => <Textarea id={id} rows={6} value={typed} onChange={(e) => setTyped(e.target.value)} />}
                </Field>
              </Card>
            )}
            <AffairFields
              f={f}
              set={set}
              sources={sourcesOf(read)}
              editOwner={can('affaire.modifier.toutes')}
              suggest={read && !read.client ? (read.hints?.clientName ?? got?.clientName) : undefined}
              extra={
                flows.data &&
                flows.data.length > 1 && (
                  <Field label="Workflow" hint={flow ? 'Choisi à la main.' : auto ? `D’après la consultation : « ${auto.name} ».` : undefined}>
                    {(id) => (
                      <Select
                        id={id}
                        empty="D’après la consultation"
                        value={flow}
                        onChange={(e) => setFlow(e.target.value)}
                        options={flows.data!.filter((w) => w.live && !w.archivedAt).map((w) => [w.id, w.name] as [string, string])}
                      />
                    )}
                  </Field>
                )
              }
            />
            {tight && (
              <Notice tone="attention" title={f.dueDay < today() ? 'La date de remise est passée' : 'Délai court'}>
                {f.dueDay < today()
                  ? `Le ${formatDay(f.dueDay)} est antérieur à aujourd’hui.`
                  : `Remise le ${formatDay(f.dueDay)} : le plan de travail signalera les tâches qui ne tiennent pas.`}
              </Notice>
            )}
            <Card as="div" className="flex flex-wrap items-center justify-between gap-3">
              {sent.length > 0 || got?.files.length ? (
                <Checkbox
                  label="Lancer l’analyse dès la création"
                  hint="Claude s’il est disponible, sinon le moteur de règles."
                  checked={analyse}
                  onChange={(e) => setAnalyse(e.target.checked)}
                />
              ) : (
                <span className="text-sm text-gris">
                  L’affaire sera portée par {me.firstName} {me.lastName}
                  {f.ownerId && f.ownerId !== me.id ? ', sauf choix contraire ci-dessus' : ''}.
                </span>
              )}
              <div className="flex items-center gap-3">
                {missing.length > 0 && <span className="text-sm text-gris">Il manque {missing.join(', ').replace(/, ([^,]*)$/, ' et $1')}.</span>}
                <Button
                  onClick={() => {
                    if (got) {
                      go('/receptions');
                      return;
                    }
                    setRead(null);
                    setManual(false);
                    setFiles([]);
                    setTyped('');
                  }}
                >
                  {got ? 'Revenir aux réceptions' : 'Recommencer'}
                </Button>
                <Button type="submit" kind="primaire" icon={ArrowRight} busy={create.isPending} disabled={f.name.trim().length < 3 || !f.clientId}>
                  {create.isPending ? (step ?? 'Création') : 'Créer l’affaire'}
                </Button>
              </div>
            </Card>
          </form>
        )}
      </Body>
    </>
  );
}
const sourcesOf = (r: any) => ({
  remise: r?.sources?.remise,
  questions: r?.sources?.questions,
  soutenance: r?.sources?.soutenance,
  budget: r?.sources?.budget,
});
