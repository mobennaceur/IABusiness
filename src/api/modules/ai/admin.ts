/** Fournisseurs de modèles propres à une entreprise : clés au coffre, modèles et prix, essai réel. */
import { z } from 'zod';
import { fromFloats, type Embedder } from '@engine/semantic.ts';
import { newId } from '../../kernel/crypto.ts';
import { AppError, conflict, invalid, notFound } from '../../kernel/errors.ts';
import { journal } from '../../kernel/journal.ts';
import { outboundUrl } from '../../kernel/outbound.ts';
import { patchOf, route, type Ctx, type Route } from '../../kernel/route.ts';
import { embedders, rebuildIndex } from '../search.ts';
import { PURPOSES, type AiSettings, type ProviderModel } from './gateway.ts';
import { explain } from './providers.ts';

export const PROVIDER_KINDS = { anthropic: 'Anthropic (Claude)', openai: 'API compatible OpenAI', azure: 'Azure OpenAI' } as const;
/** Adresses connues, proposées à la saisie. Un autre service au même format s'ajoute en donnant son adresse. */
export const PRESETS = [
  { label: 'Anthropic', kind: 'anthropic', baseUrl: '' },
  { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1' },
  { label: 'Mistral AI', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1' },
  { label: 'Azure OpenAI', kind: 'azure', baseUrl: 'https://VOTRE-RESSOURCE.openai.azure.com' },
  { label: 'Ollama ou vLLM, sur votre réseau', kind: 'openai', baseUrl: 'https://modele.votre-reseau.fr/v1' },
];
const models = z
  .array(
    z.object({
      id: z.string().trim().min(1).max(200),
      input: z.number().min(0).max(1000).default(0),
      output: z.number().min(0).max(1000).default(0),
      embeddings: z.boolean().optional(),
    }),
  )
  .max(40);
const input = z.object({
  name: z.string().trim().min(2).max(80),
  kind: z.enum(Object.keys(PROVIDER_KINDS) as [keyof typeof PROVIDER_KINDS, ...(keyof typeof PROVIDER_KINDS)[]]),
  baseUrl: z.string().trim().max(300).nullish(),
  apiVersion: z.string().trim().max(40).nullish(),
  key: z.string().trim().max(600).nullish().describe('Clé d’API, gardée chiffrée et jamais relue'),
  models,
  active: z.boolean(),
});
const access = { profil: 'admin.ia' as const },
  tag = 'Intelligence artificielle',
  of = async (c: Ctx<any, any>) => {
    const p = await c.db.one<any>(`select * from ai_providers where id = $1`, [c.params.id]);
    if (!p) throw notFound('Fournisseur');
    return p;
  };
const settingsOf = async (c: Pick<Ctx, 'db'>): Promise<AiSettings> => (await c.db.one<any>(`select value from settings where key = 'ia'`))!.value;
/** Usages qui passent par ce fournisseur. */
const usesOf = (s: AiSettings, id: string): string[] => [
  ...Object.entries(s.routes ?? {})
    .filter(([, r]) => r?.provider === id)
    .map(([k]) => PURPOSES[k as keyof typeof PURPOSES]),
  ...(s.embeddings?.provider === id ? ['Recherche par le sens'] : []),
];

export const aiRoutes: Route[] = [
  route({
    method: 'GET',
    path: '/admin/ia/fournisseurs',
    tag,
    summary: 'Fournisseurs de modèles de l’entreprise',
    access,
    async handler(c) {
      const s = await settingsOf(c);
      return {
        vault: c.host.vault.ready,
        presets: PRESETS,
        kinds: PROVIDER_KINDS,
        providers: (
          await c.db.q<any>(
            `select id, name, kind, base_url, api_version, secret is not null as has_key, models, active, checked_at, check_error from ai_providers order by name`,
          )
        ).map((p) => ({ ...p, uses: usesOf(s, p.id) })),
      };
    },
  }),
  route({
    method: 'POST',
    path: '/admin/ia/fournisseurs',
    tag,
    summary: 'Ajouter un fournisseur',
    access,
    body: input.partial({ active: true }),
    async handler(c) {
      const { key, baseUrl, ...b } = c.body,
        url = baseUrl ? outboundUrl(baseUrl) : null;
      if (b.kind !== 'anthropic' && !url) throw invalid('Indiquez l’adresse du service.');
      const id = newId('fia');
      await c.db.insert('ai_providers', { id, ...b, baseUrl: url, secret: key ? await c.host.vault.seal(key) : null, createdBy: c.user.id });
      await journal(
        c.db,
        c.user,
        {
          action: 'creer',
          objectType: 'fournisseur_ia',
          objectId: id,
          summary: `Fournisseur de modèles ajouté : ${b.name}`,
          details: { type: b.kind, adresse: url, cle: !!key },
        },
        c.requestId,
      );
      return { id };
    },
  }),
  route({
    method: 'PATCH',
    path: '/admin/ia/fournisseurs/:id',
    tag,
    summary: 'Modifier un fournisseur',
    access,
    body: input.partial(),
    async handler(c) {
      const p = await of(c),
        { key, baseUrl, ...b } = patchOf(c),
        url = baseUrl ? outboundUrl(baseUrl) : baseUrl,
        moved = baseUrl !== undefined && (url ?? null) !== p.baseUrl;
      if (moved && p.secret && !key) throw invalid('L’adresse change : saisissez de nouveau la clé. L’ancienne ne part pas vers un autre service.');
      if (b.active === false && usesOf(await settingsOf(c), p.id).length)
        throw conflict('Ce fournisseur sert encore à un usage. Changez d’abord le réglage des modèles.');
      await c.db.update('ai_providers', p.id, {
        ...b,
        ...(baseUrl !== undefined ? { baseUrl: url ?? null } : {}),
        ...(key !== undefined ? { secret: key ? await c.host.vault.seal(key as string) : null } : {}),
        updatedAt: new Date().toISOString(),
        checkedAt: null,
        checkError: null,
      });
      await journal(
        c.db,
        c.user,
        {
          action: 'modifier',
          objectType: 'fournisseur_ia',
          objectId: p.id,
          summary: `Fournisseur de modèles modifié : ${b.name ?? p.name}`,
          details: { champs: [...Object.keys(b), ...(baseUrl !== undefined ? ['adresse'] : []), ...(key !== undefined ? ['clé'] : [])] },
        },
        c.requestId,
      );
    },
  }),
  route({
    method: 'DELETE',
    path: '/admin/ia/fournisseurs/:id',
    tag,
    summary: 'Retirer un fournisseur',
    access,
    async handler(c) {
      const p = await of(c),
        uses = usesOf(await settingsOf(c), p.id);
      if (uses.length) throw conflict(`Ce fournisseur sert encore à : ${uses.join(', ')}.`);
      await c.db.remove('ai_providers', p.id);
      await journal(
        c.db,
        c.user,
        { action: 'supprimer', objectType: 'fournisseur_ia', objectId: p.id, summary: `Fournisseur de modèles retiré : ${p.name}` },
        c.requestId,
      );
    },
  }),
  route({
    external: true,
    method: 'POST',
    path: '/admin/ia/fournisseurs/:id/essai',
    tag,
    summary: 'Essayer un modèle par un appel réel',
    access,
    body: z.object({ model: z.string().trim().min(1).max(200) }),
    async handler(c) {
      const p = await of(c),
        m = (p.models as ProviderModel[]).find((x) => x.id === c.body.model),
        at = Date.now(),
        done = async (error: string | null) => {
          await c.db.update('ai_providers', p.id, { checkedAt: new Date().toISOString(), checkError: error });
          return {
            ok: !error,
            message: error ?? `Réponse reçue en ${((Date.now() - at) / 1000).toFixed(1).replace('.', ',')} s`,
            ms: Date.now() - at,
          };
        };
      try {
        const provider = await c.host.ai.open(p);
        if (m?.embeddings) {
          if (!provider.embed) throw new AppError(400, 'ia_erreur', 'Ce fournisseur ne propose pas de vecteurs.');
          const {
            vectors: [v],
          } = await provider.embed(['essai de connexion'], m.id);
          return await done(v?.length ? null : 'Le modèle n’a rendu aucun vecteur.');
        }
        const r = await provider.call({
          model: c.body.model,
          system: 'Réponds en français, en un mot.',
          messages: [{ role: 'user', content: [{ type: 'text', text: 'Écris le mot « prêt ».' }] }],
          maxTokens: 300,
          effort: 'low',
        });
        return await done(r.text.trim() ? null : 'Le modèle a répondu sans texte.');
      } catch (e: any) {
        const x = e instanceof AppError ? e : explain(e, p.name);
        return done(x.message);
      }
    },
  }),
  route({
    method: 'PUT',
    path: '/admin/ia/recherche',
    tag,
    summary: 'Choisir le modèle de la recherche par le sens',
    access,
    body: z.object({ provider: z.string().nullable(), model: z.string().trim().max(200).nullable() }),
    async handler(c) {
      const s = await settingsOf(c),
        next = c.body.provider && c.body.model ? { provider: c.body.provider, model: c.body.model } : null;
      if (next && !(await c.db.one(`select 1 from ai_providers where id = $1 and active`, [next.provider]))) throw invalid('Fournisseur inconnu.');
      await c.db.q(`update settings set value = $1 where key = 'ia'`, [JSON.stringify({ ...s, embeddings: next })]);
      const sources = await rebuildIndex(c.db);
      await journal(
        c.db,
        c.user,
        {
          action: 'modifier',
          objectType: 'reglage',
          summary: next ? `Recherche par le sens confiée au modèle ${next.model}` : 'Recherche par le sens ramenée au modèle livré',
          details: { sources },
        },
        c.requestId,
      );
      return { sources };
    },
  }),
];
/** Modèle de vecteurs choisi par l'entreprise. Sans réglage, le modèle livré travaille sur place et aucun texte ne sort. */
embedders.choose = async (host): Promise<Embedder | null> => {
  const s = (await host.db.one<{ value: AiSettings }>(`select value from settings where key = 'ia'`))?.value,
    chosen = s?.enabled ? s.embeddings : null;
  if (!chosen) return null;
  const p = await host.db.one<any>(`select * from ai_providers where id = $1 and active`, [chosen.provider]);
  if (!p) return null;
  return {
    id: `${p.id}/${chosen.model}`,
    async embed(texts) {
      return texts.length ? (await host.ai.embed(host.db, p, chosen.model, texts)).map(fromFloats) : [];
    },
  };
};
