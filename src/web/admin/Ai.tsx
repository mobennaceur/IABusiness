/** Intelligence artificielle : fournisseurs, modèle par fonction, budget, recherche par le sens, et le détail de chaque appel. */
import { Pencil, Plus, RefreshCw, Save, Trash2, Zap } from 'lucide-react';
import { useState } from 'react';
import { CALLS } from '@shared/models.ts';
import { formatDateTime } from '@shared/dates.ts';
import { listFr, num, plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useAct, useApi, useToast } from '../lib/hooks.tsx';
import { KeyField } from '../pages/KeyField.tsx';
import {
  Button,
  Card,
  Checkbox,
  cx,
  Field,
  IconButton,
  Input,
  Loader,
  Menu,
  Meter,
  Modal,
  Notice,
  NumberInput,
  Scroll,
  Select,
  Switch,
  Tag,
  useAsk,
} from '../ui/index.tsx';

const usd = (n: number | null | undefined) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: (n ?? 0) < 1 ? 3 : 2 }).format(n ?? 0);
export const MODELS: Record<string, string> = {
  'claude-fable-5-2': 'Claude Fable 5.2',
  'claude-opus-5-6': 'Claude Opus 5.6',
  'claude-sonnet-5-6': 'Claude Sonnet 5.6',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
};
const SOURCES: Record<string, string> = {
  document: 'Dossiers de consultation',
  offre: 'Offres et leurs PDF',
  connaissance: 'Enseignements',
  consultant: 'Vivier',
  reponse: 'Réponses validées',
};
export function Ai() {
  const q = useApi<any>('/admin/ia'),
    p = useApi<any>('/admin/ia/fournisseurs'),
    test = useAct(() => api.post<any>('/admin/ia/essai'), {
      done: (r) => `Réponse reçue de ${MODELS[r.model] ?? r.model} en ${num(r.ms / 1000)} s`,
      refresh: ['/admin/ia'],
    });
  return (
    <Loader query={q} lines={9}>
      {(d) => (
        <div className="space-y-5">
          <Card
            title="Moteur en service"
            actions={
              <>
                <Tag tone={d.ready ? 'succes' : 'neutre'}>{d.ready ? 'Modèle relié' : 'Moteur de règles'}</Tag>
                {d.ready && (
                  <Button small icon={Zap} busy={test.isPending} onClick={() => test.mutate()}>
                    Essayer
                  </Button>
                )}
              </>
            }
            intro="Sans modèle, des règles écrites font l’analyse, le plan, l’audit et le chiffrage. Un contenu rédigé par un modèle porte toujours sa mention. Aucun modèle ne décide d’un droit, d’une validation ou d’un tarif."
          >
            <KeyField status={d} />
          </Card>
          <Providers q={p} />
          <Routes key={JSON.stringify(d.settings)} d={d} providers={p.data?.providers ?? []} />
          <SearchIndex providers={p.data?.providers ?? []} current={d.settings.embeddings ?? null} />
          <Usage d={d} />
        </div>
      )}
    </Loader>
  );
}
function Providers({ q }: { q: any }) {
  const [edit, setEdit] = useState<any>(null),
    ask = useAsk(),
    toast = useToast(),
    drop = useAct((id: string) => api.del(`/admin/ia/fournisseurs/${id}`), { done: 'Fournisseur retiré' }),
    on = useAct((x: any) => api.patch(`/admin/ia/fournisseurs/${x.id}`, { active: !x.active }), {
      done: (_r, x) => (x.active ? 'Fournisseur suspendu' : 'Fournisseur réactivé'),
    }),
    test = useAct((x: { id: string; model: string }) => api.post<any>(`/admin/ia/fournisseurs/${x.id}/essai`, { model: x.model }), {
      onDone: (r) => toast({ tone: r.ok ? 'succes' : 'erreur', text: r.message }),
    });
  return (
    <Card
      title="Fournisseurs de modèles"
      intro="Anthropic, OpenAI, Mistral AI, Azure, ou un modèle hébergé chez vous au même format. Les clés sont chiffrées et ne sont jamais réaffichées."
      actions={
        q.data?.vault && (
          <Button icon={Plus} onClick={() => setEdit({})}>
            Ajouter
          </Button>
        )
      }
    >
      <Loader query={q} lines={3}>
        {(d) => (
          <>
            {!d.vault && (
              <Notice tone="attention" title="Aucun fournisseur ne peut être enregistré ici">
                Cet espace n’a pas de serveur pour garder une clé. Sur une installation, le coffre s’ouvre avec la variable ADJUGO_SECRET_KEY.
              </Notice>
            )}
            {d.providers.length > 0 ? (
              <ul className="liste">
                {d.providers.map((x: any) => (
                  <li
                    key={x.id}
                    className={cx(
                      'flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-filet py-3.5',
                      !x.active && 'opacity-60',
                    )}
                  >
                    <div className="min-w-0 flex-[1_1_22rem]">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {x.name}
                        <Tag tone={!x.active ? 'neutre' : x.checkError ? 'critique' : x.checkedAt ? 'succes' : 'attention'}>
                          {!x.active ? 'Suspendu' : x.checkError ? 'En erreur' : x.checkedAt ? 'Vérifié' : 'À essayer'}
                        </Tag>
                      </p>
                      <p className="text-xs text-gris">
                        {d.kinds[x.kind]}
                        {x.baseUrl ? `, ${x.baseUrl}` : ''}
                        {x.hasKey ? '' : ', sans clé'}
                      </p>
                      <p className="mt-1 text-xs">{x.models.length ? listFr(x.models.map((m: any) => m.id)) : 'Aucun modèle déclaré'}</p>
                      {x.uses.length > 0 && <p className="mt-1 text-xs text-gris">Sert à : {listFr(x.uses.map((u: string) => u.toLowerCase()))}.</p>}
                      {x.checkError && <p className="mt-1 text-xs text-critique">{x.checkError}</p>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {x.models.length > 0 && (
                        <Menu
                          small
                          label={test.isPending && test.variables?.id === x.id ? 'Essai en cours' : 'Essayer'}
                          items={x.models.map((m: any) => ({ label: m.id, icon: Zap, run: () => test.mutate({ id: x.id, model: m.id }) }))}
                        />
                      )}
                      <Button small onClick={() => on.mutate(x)}>
                        {x.active ? 'Suspendre' : 'Réactiver'}
                      </Button>
                      <IconButton small icon={Pencil} label={`Modifier ${x.name}`} onClick={() => setEdit(x)} />
                      <IconButton
                        small
                        icon={Trash2}
                        label={`Retirer ${x.name}`}
                        onClick={async () => {
                          if (
                            (await ask({
                              title: `Retirer « ${x.name} »`,
                              action: 'Retirer',
                              danger: true,
                              body: 'Sa clé est effacée. Les fonctions qui l’emploient doivent d’abord être réglées sur un autre modèle.',
                            })) !== null
                          )
                            drop.mutate(x.id);
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              d.vault && (
                <p className="text-sm text-gris">Aucun fournisseur propre à votre entreprise. Celui de la plateforme sert, s’il est réglé.</p>
              )
            )}
            {edit && <ProviderModal x={edit} d={d} onClose={() => setEdit(null)} />}
          </>
        )}
      </Loader>
    </Card>
  );
}
function ProviderModal({ x, d, onClose }: { x: any; d: any; onClose(): void }) {
  const none = { id: '', input: null as number | null, output: null as number | null, embeddings: false },
    [v, set] = useState({
      name: x.name ?? '',
      kind: x.kind ?? 'openai',
      baseUrl: x.baseUrl ?? '',
      apiVersion: x.apiVersion ?? '',
      key: '',
      models: (x.models?.length ? x.models : [none]) as (typeof none)[],
    }),
    up = (i: number, p: Partial<typeof none>) => set({ ...v, models: v.models.map((m, n) => (n === i ? { ...m, ...p } : m)) });
  const act = useAct(
    () => {
      const b = {
        name: v.name.trim(),
        kind: v.kind,
        baseUrl: v.baseUrl.trim() || null,
        apiVersion: v.apiVersion.trim() || null,
        ...(v.key ? { key: v.key } : {}),
        models: v.models
          .filter((m) => m.id.trim())
          .map((m) => ({ id: m.id.trim(), input: m.input ?? 0, output: m.output ?? 0, ...(m.embeddings ? { embeddings: true } : {}) })),
      };
      return x.id ? api.patch(`/admin/ia/fournisseurs/${x.id}`, b) : api.post('/admin/ia/fournisseurs', b);
    },
    { done: x.id ? 'Fournisseur modifié' : 'Fournisseur ajouté. Essayez un de ses modèles.', onDone: onClose },
  );
  return (
    <Modal
      wide
      open
      onClose={onClose}
      title={x.id ? `Modifier ${x.name}` : 'Ajouter un fournisseur'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button kind="primaire" busy={act.isPending} disabled={v.name.trim().length < 2} onClick={() => act.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!x.id && (
          <Field label="Partir d’un service connu" className="sm:col-span-2">
            {(id) => (
              <Select
                id={id}
                empty="Saisie libre"
                defaultValue=""
                onChange={(e) => {
                  const s = d.presets[Number(e.target.value)];
                  if (s) set({ ...v, name: s.label, kind: s.kind, baseUrl: s.baseUrl });
                }}
                options={d.presets.map((s: any, i: number) => [String(i), s.label])}
              />
            )}
          </Field>
        )}
        <Field label="Nom">{(id) => <Input id={id} value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} />}</Field>
        <Field label="Format des échanges">
          {(id) => <Select id={id} value={v.kind} onChange={(e) => set({ ...v, kind: e.target.value })} options={d.kinds} />}
        </Field>
        <Field
          label="Adresse du service"
          optional={v.kind === 'anthropic'}
          hint={v.kind === 'anthropic' ? 'Vide : api.anthropic.com.' : 'Adresse de base, sans le nom de l’opération.'}
        >
          {(id) => <Input id={id} type="url" value={v.baseUrl} onChange={(e) => set({ ...v, baseUrl: e.target.value })} />}
        </Field>
        {v.kind === 'azure' ? (
          <Field label="Version de l’API">
            {(id) => <Input id={id} value={v.apiVersion} onChange={(e) => set({ ...v, apiVersion: e.target.value })} />}
          </Field>
        ) : (
          <span className="max-sm:hidden" />
        )}
        <Field
          label="Clé d’API"
          className="sm:col-span-2"
          hint={x.hasKey ? 'Une clé est enregistrée. Laissez vide pour la garder.' : 'Chiffrée à l’enregistrement, jamais réaffichée.'}
        >
          {(id) => <Input id={id} type="password" autoComplete="off" value={v.key} onChange={(e) => set({ ...v, key: e.target.value.trim() })} />}
        </Field>
      </div>
      <fieldset className="mt-5">
        <legend className="mb-1 text-sm font-medium">Modèles</legend>
        <p className="mb-3 text-xs text-gris">
          Identifiant exact chez le fournisseur, et prix en dollars par million de jetons lus et produits. Le prix sert au suivi du budget.
        </p>
        <ul className="space-y-2.5">
          {v.models.map((m, i) => (
            <li key={i} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_6rem_9rem_2.25rem]">
              <Input aria-label={`Modèle ${i + 1}`} placeholder="Identifiant" value={m.id} onChange={(e) => up(i, { id: e.target.value })} />
              <NumberInput
                aria-label={`Prix des jetons lus, modèle ${i + 1}`}
                placeholder="Lus"
                step="0.01"
                min={0}
                value={m.input}
                onValue={(n) => up(i, { input: n })}
              />
              <NumberInput
                aria-label={`Prix des jetons produits, modèle ${i + 1}`}
                placeholder="Produits"
                step="0.01"
                min={0}
                value={m.output}
                onValue={(n) => up(i, { output: n })}
              />
              <Checkbox label="Vecteurs" checked={!!m.embeddings} onChange={() => up(i, { embeddings: !m.embeddings })} />
              <IconButton
                small
                icon={Trash2}
                label={`Retirer le modèle ${m.id || i + 1}`}
                disabled={v.models.length === 1}
                onClick={() => set({ ...v, models: v.models.filter((_, n) => n !== i) })}
              />
            </li>
          ))}
        </ul>
        <Button small icon={Plus} className="mt-3" onClick={() => set({ ...v, models: [...v.models, none] })}>
          Ajouter un modèle
        </Button>
      </fieldset>
    </Modal>
  );
}
/** Un modèle par fonction : celui de la plateforme par défaut, ou celui d'un fournisseur de l'entreprise. */
function Routes({ d, providers }: { d: any; providers: any[] }) {
  const [s, set] = useState<any>(d.settings),
    act = useAct(() => api.put('/admin/reglages/ia', s), { done: 'Réglages de l’IA enregistrés' }),
    dirty = JSON.stringify(s) !== JSON.stringify(d.settings),
    own = providers
      .filter((p) => p.active)
      .flatMap((p) =>
        p.models
          .filter((m: any) => !m.embeddings)
          .map((m: any) => ({ value: `${p.id}|${m.id}`, label: `${m.id}, ${p.name}`, price: [m.input, m.output] })),
      );
  const pick = (k: string, v: string) => {
    const routes = { ...(s.routes ?? {}) };
    if (v.includes('|')) {
      const [provider, model] = v.split('|');
      routes[k] = { provider, model };
      set({ ...s, routes });
    } else {
      delete routes[k];
      set({ ...s, routes, models: { ...s.models, [k]: v } });
    }
  };
  return (
    <Card
      title="Modèle par fonction et budget"
      actions={
        <Button kind="primaire" icon={Save} busy={act.isPending} disabled={!dirty} onClick={() => act.mutate()}>
          Enregistrer
        </Button>
      }
    >
      <div className="mb-5 flex flex-wrap items-start gap-x-10 gap-y-4">
        <Switch label="Autoriser l’usage d’un modèle" checked={s.enabled} onChange={(enabled) => set({ ...s, enabled })} />
        <Field label="Budget mensuel, en dollars" hint="Au-delà, les règles écrites prennent le relais.">
          {(id) => (
            <NumberInput id={id} className="w-32" min={0} value={s.monthlyBudgetUsd} onValue={(x) => set({ ...s, monthlyBudgetUsd: x ?? 0 })} />
          )}
        </Field>
      </div>
      <Scroll>
        <table className="grille min-w-[34rem]">
          <thead>
            <tr>
              <th>Fonction</th>
              <th className="w-80">Modèle</th>
              <th className="num">Prix par million de jetons, lus puis produits</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(d.purposes as Record<string, string>).map(([k, l]) => {
              const r = s.routes?.[k],
                value = r ? `${r.provider}|${r.model}` : s.models[k],
                price = r ? own.find((o) => o.value === value)?.price : s.prices[s.models[k]];
              return (
                <tr key={k}>
                  <td data-titre className="font-medium">
                    {l}
                  </td>
                  <td>
                    <Select
                      aria-label={`Modèle pour ${l}`}
                      value={value}
                      onChange={(e) => pick(k, e.target.value)}
                      options={[
                        ...Object.keys(s.prices).map((x) => [x, MODELS[x] ?? x] as [string, string]),
                        ...own.map((o) => [o.value, o.label] as [string, string]),
                      ]}
                    />
                  </td>
                  <td className="num">{price ? `${num(price[0], 2)} $ et ${num(price[1], 2)} $` : 'Prix non renseigné'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Scroll>
    </Card>
  );
}
function SearchIndex({ providers, current }: { providers: any[]; current: { provider: string; model: string } | null }) {
  const q = useApi<any>('/admin/index', { refetchInterval: (x) => (x.state.data?.waiting ? 4000 : 60_000) }),
    again = useAct(() => api.post<any>('/admin/index'), { done: (r) => `${plural(r.sources, 'source')} remise${r.sources > 1 ? 's' : ''} en file` }),
    choose = useAct(
      (v: string) => {
        const [provider, model] = v.split('|');
        return api.put('/admin/ia/recherche', v ? { provider, model } : { provider: null, model: null });
      },
      { done: 'Modèle de recherche changé, l’index se reconstruit' },
    ),
    own = providers
      .filter((p) => p.active)
      .flatMap((p) => p.models.filter((m: any) => m.embeddings).map((m: any) => [`${p.id}|${m.id}`, `${m.id}, ${p.name}`] as [string, string]));
  return (
    <Card
      title="Recherche par le sens"
      intro="Le modèle livré travaille sur place : aucun texte ne sort de l’installation. Un modèle de vecteurs externe reçoit, lui, le texte de chaque passage."
      actions={
        <Button small icon={RefreshCw} busy={again.isPending} onClick={() => again.mutate()}>
          Reconstruire l’index
        </Button>
      }
    >
      <Field label="Modèle" className="mb-4 max-w-md">
        {(id) => (
          <Select
            id={id}
            value={current ? `${current.provider}|${current.model}` : ''}
            onChange={(e) => choose.mutate(e.target.value)}
            options={[['', 'Modèle livré, français'], ...own]}
          />
        )}
      </Field>
      <Loader query={q} lines={3}>
        {(d) => (
          <>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
              {d.kinds.map((k: any) => (
                <div key={k.kind}>
                  <dt className="text-xs text-gris">{SOURCES[k.kind] ?? k.kind}</dt>
                  <dd className="chiffres text-lg font-bold">{num(k.entries, 0)}</dd>
                  <dd className="text-xs text-gris">{plural(k.sources, 'source')}</dd>
                </div>
              ))}
            </dl>
            {d.paused && (
              <Notice tone="attention" title="Recherche par le sens en pause">
                {d.paused} La recherche continue par les mots.
              </Notice>
            )}
            {d.waiting > 0 && (
              <p className="mt-4 text-sm text-gris" role="status">
                {plural(d.waiting, 'source en attente', 'sources en attente')} d’indexation.
              </p>
            )}
          </>
        )}
      </Loader>
    </Card>
  );
}
function Usage({ d }: { d: any }) {
  const budget = d.budgetUsd;
  return (
    <Card title="Consommation du mois">
      <div className="mb-5 max-w-md">
        <p className="flex justify-between text-sm">
          <span className="chiffres font-medium">{usd(d.spentUsd)}</span>
          <span className="chiffres text-gris">sur {usd(budget)}</span>
        </p>
        {budget < d.settings.monthlyBudgetUsd && (
          <p className="mt-1 text-xs text-gris">Limite de votre abonnement, plus basse que votre budget de {usd(d.settings.monthlyBudgetUsd)}.</p>
        )}
        <Meter
          value={budget ? (d.spentUsd / budget) * 100 : 0}
          label="Budget consommé"
          className="mt-1.5"
          tone={budget && d.spentUsd / budget > 0.8 ? 'bg-attention' : 'bg-succes-vif'}
        />
      </div>
      {d.usage.length ? (
        <Scroll>
          <table className="grille min-w-[44rem]">
            <thead>
              <tr>
                <th>Fonction</th>
                <th>Modèle</th>
                <th className="num">Appels</th>
                <th className="num">Échecs</th>
                <th className="num">Jetons lus</th>
                <th className="num">Jetons produits</th>
                <th className="num">Durée moyenne</th>
                <th className="num">Coût</th>
              </tr>
            </thead>
            <tbody>
              {d.usage.map((u: any) => (
                <tr key={u.purpose + u.model}>
                  <td data-titre className="font-medium">
                    {CALLS[u.purpose] ?? u.purpose}
                  </td>
                  <td>{MODELS[u.model] ?? u.model}</td>
                  <td className="num">{u.calls}</td>
                  <td className="num">{u.failures || ''}</td>
                  <td className="num">
                    {num(u.inputTokens, 0)}
                    {u.cachedTokens ? <span className="block text-xs text-gris">dont {num(u.cachedTokens, 0)} en cache</span> : ''}
                  </td>
                  <td className="num">{num(u.outputTokens, 0)}</td>
                  <td className="num">{num((u.avgMs ?? 0) / 1000)} s</td>
                  <td className="num font-medium">{usd(u.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      ) : (
        <p className="text-sm text-gris">Aucun appel à un modèle ce mois-ci.</p>
      )}
      {d.recent.length > 0 && (
        <details className="mt-5 border-t border-filet pt-4">
          <summary className="text-sm font-medium">Derniers appels</summary>
          <div className="mt-3">
            <Scroll>
              <table className="grille min-w-[52rem]">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Fonction</th>
                    <th>Affaire</th>
                    <th>Personne</th>
                    <th>Modèle et consigne</th>
                    <th>État</th>
                    <th className="num">Coût</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recent.map((r: any) => (
                    <tr key={r.id}>
                      <td className="chiffres whitespace-nowrap">{formatDateTime(r.at)}</td>
                      <td data-titre>{CALLS[r.purpose] ?? r.purpose}</td>
                      <td className="chiffres">{r.reference}</td>
                      <td>{r.person ? `${r.person.firstName} ${r.person.lastName}` : ''}</td>
                      <td className="text-xs">
                        {MODELS[r.model] ?? r.model}
                        <span className="block text-gris">consigne {r.promptVersion}</span>
                      </td>
                      <td>
                        {r.status === 'ok' ? (
                          <Tag tone="succes">Réussi</Tag>
                        ) : (
                          <>
                            <Tag tone="critique">Échec</Tag>
                            <span className="block max-w-56 text-xs text-gris">{r.error}</span>
                          </>
                        )}
                      </td>
                      <td className="num">{usd(r.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          </div>
        </details>
      )}
    </Card>
  );
}
