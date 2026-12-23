import { z } from 'zod';
import { checkSignature, extension, mimeOf } from '@engine/documents/parse.ts';
import { newId, sha256 } from '../kernel/crypto.ts';
import { conflict, invalid, notFound } from '../kernel/errors.ts';
import { journal } from '../kernel/journal.ts';
import { file, patchOf, route, type Route } from '../kernel/route.ts';
import { listAffairs } from './affairs.ts';

const text = (n: number) => z.string().trim().max(n).nullish();
const input = z.object({ name: z.string().trim().min(2, 'nom attendu').max(140), sector: text(80), sizeLabel: text(80), city: text(80), website: z.string().trim().url('adresse complète attendue, avec https://').max(200).nullish().or(z.literal('')), description: text(2000), notes: text(4000) });
const contact = z.object({ name: z.string().trim().min(2).max(120), role: text(120), email: z.string().trim().email('adresse invalide').nullish().or(z.literal('')), phone: text(40), notes: text(600) });
const clientById = async (db: any, id: string) => { const c = await db.one(`select * from clients where id = $1`, [id]); if (!c) throw notFound('Client'); return c; };

export const clientRoutes: Route[] = [
  route({
    method: 'GET', path: '/clients', tag: 'Clients', summary: 'Lister les clients', access: { profil: ['client.voir', 'affaire.creer'] },
    handler: (c) => c.db.q(`select c.*, (select count(*)::int from affairs a where a.client_id = c.id) as affairs, (select count(*)::int from affairs a where a.client_id = c.id and a.outcome = 'gagnee') as won, (select count(*)::int from affairs a where a.client_id = c.id and a.outcome in ('gagnee', 'perdue')) as decided, (select max(a.created_at) from affairs a where a.client_id = c.id) as last_affair_at from clients c order by c.name`),
  }),
  route({
    method: 'POST', path: '/clients', tag: 'Clients', summary: 'Créer un client', access: { profil: 'client.gerer' }, body: input,
    async handler(c) {
      if (await c.db.one(`select 1 from clients where lower(name) = lower($1)`, [c.body.name])) throw conflict('Un client porte déjà ce nom.');
      const id = newId('cli');
      await c.db.insert('clients', { ...c.body, website: c.body.website || null, id, createdBy: c.user.id });
      await journal(c.db, c.user, { action: 'creer', objectType: 'client', objectId: id, summary: `Client créé : ${c.body.name}` }, c.requestId);
      return { id };
    },
  }),
  route({
    method: 'GET', path: '/clients/:clientId', tag: 'Clients', summary: 'Consulter une fiche client', access: { profil: 'client.voir' },
    async handler(c) {
      const client = await clientById(c.db, c.params.clientId!), contacts = await c.db.q(`select * from client_contacts where client_id = $1 order by name`, [client.id]), affairs = await listAffairs(c, 'a.client_id = $1', [client.id], 'a.created_at desc');
      const lessons = await c.db.q(`select k.id, k.kind, k.title, k.body, k.source_label, k.affair_id from knowledge k join affairs a on a.id = k.affair_id where a.client_id = $1 and k.status = 'publie' and k.confidentiality = 'standard' order by k.created_at desc limit 20`, [client.id]);
      return { ...client, contacts, affairs, lessons };
    },
  }),
  route({
    method: 'PATCH', path: '/clients/:clientId', tag: 'Clients', summary: 'Modifier un client', access: { profil: 'client.gerer' }, body: input.partial(),
    async handler(c) {
      const before = await clientById(c.db, c.params.clientId!), b = patchOf(c);
      if (b.name && (await c.db.one(`select 1 from clients where lower(name) = lower($1) and id <> $2`, [b.name, before.id]))) throw conflict('Un client porte déjà ce nom.');
      await c.db.update('clients', before.id, { ...b, ...(b.website === '' ? { website: null } : {}), updatedAt: new Date().toISOString() });
      await journal(c.db, c.user, { action: 'modifier', objectType: 'client', objectId: before.id, summary: `Client modifié : ${before.name}`, details: b }, c.requestId);
    },
  }),
  route({ method: 'POST', path: '/clients/:clientId/contacts', tag: 'Clients', summary: 'Ajouter un contact', access: { profil: 'client.gerer' }, body: contact, async handler(c) { await clientById(c.db, c.params.clientId!); const id = newId('ctc'); await c.db.insert('client_contacts', { ...c.body, email: c.body.email || null, id, clientId: c.params.clientId }); return { id }; } }),
  route({ method: 'DELETE', path: '/clients/:clientId/contacts/:contactId', tag: 'Clients', summary: 'Retirer un contact', access: { profil: 'client.gerer' }, async handler(c) { if (!(await c.db.remove('client_contacts', { id: c.params.contactId, clientId: c.params.clientId }))) throw notFound('Contact'); } }),
  route({
    method: 'POST', path: '/clients/:clientId/logo', tag: 'Clients', summary: 'Déposer un logo, avec sa provenance', access: { profil: 'client.gerer' }, upload: true,
    async handler(c) {
      const client = await clientById(c.db, c.params.clientId!), form = await c.request.formData(), f = form.get('fichier'), source = String(form.get('source') ?? '').trim();
      if (!(f instanceof File)) throw invalid('Aucun fichier reçu.');
      if (source.length < 5) throw invalid('Indiquez la provenance du logo : site officiel, charte transmise par le client…');
      if (!['png', 'jpg', 'jpeg', 'svg', 'webp'].includes(extension(f.name))) throw invalid('Formats acceptés pour un logo : PNG, JPG, SVG, WEBP.');
      if (f.size > 2_000_000) throw invalid('Le logo dépasse 2 Mo.');
      const bytes = new Uint8Array(await f.arrayBuffer());
      checkSignature(f.name, bytes);
      if (extension(f.name) === 'svg' && /<script|on\w+\s*=|javascript:|<foreignObject/i.test(new TextDecoder().decode(bytes))) throw invalid('Ce SVG contient du code actif. Exportez une version simple ou un PNG.');
      const documentId = newId('doc'), key = await c.host.blobs.put(c.db, bytes);
      await c.db.insert('documents', { id: documentId, scope: 'client', clientId: client.id, kind: 'autre', name: `Logo ${client.name}`, createdBy: c.user.id });
      await c.db.insert('document_versions', { id: newId('ver'), documentId, version: 1, fileName: f.name, mime: mimeOf(f.name), size: bytes.length, sha256: await sha256(bytes), blobKey: key, parseStatus: 'sans_objet', createdBy: c.user.id });
      await c.db.update('clients', client.id, { logoDocumentId: documentId, logoSource: source, logoStatus: 'a_valider', logoValidatedBy: null, logoValidatedAt: null });
      await journal(c.db, c.user, { action: 'logo', objectType: 'client', objectId: client.id, summary: `Logo déposé pour ${client.name}, provenance : ${source}` }, c.requestId);
    },
  }),
  route({
    method: 'POST', path: '/clients/:clientId/logo/validation', tag: 'Clients', summary: 'Valider ou retirer un logo', access: { profil: 'client.logo.valider' }, body: z.object({ accept: z.boolean() }),
    async handler(c) {
      const client = await clientById(c.db, c.params.clientId!);
      if (!client.logoDocumentId) throw conflict('Aucun logo déposé.');
      await c.db.update('clients', client.id, c.body.accept ? { logoStatus: 'valide', logoValidatedBy: c.user.id, logoValidatedAt: new Date().toISOString() } : { logoStatus: 'absent', logoDocumentId: null, logoSource: null });
      await journal(c.db, c.user, { action: 'logo', objectType: 'client', objectId: client.id, summary: c.body.accept ? `Logo validé pour ${client.name}` : `Logo retiré pour ${client.name}` }, c.requestId);
    },
  }),
  route({
    method: 'GET', path: '/clients/:clientId/logo', tag: 'Clients', summary: 'Lire le logo', access: 'connecte',
    async handler(c) {
      const v = await c.db.one<any>(`select v.blob_key, v.file_name, v.mime from clients c join document_versions v on v.document_id = c.logo_document_id where c.id = $1 order by v.version desc limit 1`, [c.params.clientId]);
      if (!v) throw notFound('Logo');
      return file(await c.host.blobs.get(c.db, v.blobKey), v.fileName, v.mime, true);
    },
  }),
];
