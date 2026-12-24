/** Plateforme de dossiers de compétences : adaptateur réel face à un serveur de test, sans connexion simulée quand rien n'est configuré. */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench,
  admin: Client,
  lead: Client,
  server: Server,
  base: string,
  id = '',
  mode = 'ok';
const seen: string[] = [];
const profil = (id: string, o: object = {}) => ({
  id,
  prenom: 'Inès',
  nom: `Test-${id}`,
  intitule: 'Ingénieure DevOps',
  seniorite: 'senior',
  annees_experience: 9,
  ville: 'Lyon',
  competences: [{ nom: 'Kubernetes', annees: 5 }],
  disponibilite: { statut: 'declaree', a_partir_du: '2027-02-01', source: 'Plan de charge' },
  ...o,
});
beforeAll(async () => {
  b = await bench();
  admin = await b.as('Noël');
  lead = await b.as('Lacaze');
  server = createServer((q, r) => {
    seen.push(`${q.url} ${q.headers.authorization ?? ''}`);
    const send = (s: number, x: unknown) => {
      r.writeHead(s, { 'content-type': 'application/json' });
      r.end(typeof x === 'string' ? x : JSON.stringify(x));
    };
    if (mode === 'interdit') return send(403, {});
    if (mode === 'illisible') return send(200, '<html>');
    if (q.url === '/v1/etat') return send(200, { statut: 'ok', version: '2.4' });
    if (mode === 'hors-contrat') return send(200, { profils: [{ id: 1 }] });
    return send(
      200,
      q.url!.includes('page=1')
        ? {
            profils: [
              profil('a1', { tjm: 720 }),
              profil('a2', { disponibilite: { statut: 'confirmee', a_partir_du: '2027-01-11', source: 'Manager' } }),
            ],
            page_suivante: 2,
          }
        : { profils: [profil('b1')], page_suivante: null },
    );
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => {
  server.close();
  await b.close();
});
const count = async () => (await b.db.one<any>(`select count(*)::int as n from consultants where source = 'plateforme'`))!.n;
const sync = async () => {
  await admin.post(`/connecteurs/${id}/synchronisations/consultants`);
  await b.idle();
  return (await admin.get<any>(`/connecteurs/${id}/historique`)).runs[0];
};

it('dit clairement qu’elle n’est pas connectée tant qu’aucune adresse n’est réglée', async () => {
  const r = await refusal(lead.post('/consultants/synchronisation'));
  expect(r.status).toBe(503);
  expect(r.message).toContain('n’est pas connecté');
  expect(await count()).toBe(0);
  expect((await admin.get<any>('/connecteurs')).connections).toEqual([]);
  expect(await lead.get('/connecteurs/usages')).toEqual({});
});
it('refuse une adresse sans chiffrement et garde le secret pour elle', async () => {
  expect((await refusal(admin.post('/connecteurs', { kind: 'competences', settings: { adresse: 'http://competences.exemple' } }))).status).toBe(400);
  ({ id } = await admin.post<any>('/connecteurs', { kind: 'competences', settings: { adresse: base }, secrets: { secret: 'jeton-plateforme' } }));
  const shown = JSON.stringify(await admin.get('/connecteurs'));
  expect(shown).not.toContain('jeton-plateforme');
  expect(shown).toContain('"secrets":["secret"]');
  expect((await admin.post<any>(`/connecteurs/${id}/essai`)).checks).toMatchObject([{ ok: true, message: 'Connexion établie, version 2.4' }]);
  expect(seen.at(-1)).toBe('/v1/etat Bearer jeton-plateforme');
});
it('importe les profils sur plusieurs pages, sans TJM inventé ni disponibilité confirmée d’office', async () => {
  expect(await lead.post('/consultants/synchronisation')).toMatchObject({ created: 3, updated: 0 });
  const rows = await b.db.q<any>(
    `select external_ref, daily_rate, availability, availability_by from consultants where source = 'plateforme' order by external_ref`,
  );
  expect(rows.map((r) => [r.externalRef, r.dailyRate])).toEqual([
    ['a1', 720],
    ['a2', null],
    ['b1', null],
  ]);
  expect(rows.every((r) => r.availability === 'declaree' && !r.availabilityBy)).toBe(true);
  const a2 = async () =>
    (await b.db.one<any>(`select id, availability, availability_by, availability_note from consultants where external_ref = 'a2'`))!;
  expect((await a2()).availabilityNote).toContain('Annoncée confirmée');
  expect(await sync()).toMatchObject({ status: 'terminee', readCount: 3, createdCount: 0, updatedCount: 3 });
  // Confirmée ici par une personne, elle le reste tant que la date annoncée ne change pas.
  await lead.post(`/consultants/${(await a2()).id}/disponibilite`, {
    availability: 'confirmee',
    availableFrom: '2027-01-11',
    note: 'Vérifiée avec son manager',
  });
  await lead.post('/consultants/synchronisation');
  expect(await a2()).toMatchObject({ availability: 'confirmee', availabilityNote: 'Vérifiée avec son manager' });
});
it('n’enregistre rien quand la plateforme refuse, répond mal ou sort du contrat', async () => {
  for (const [m, text] of [
    ['interdit', 'droit manque'],
    ['illisible', 'JSON'],
    ['hors-contrat', 'contrat'],
  ] as const) {
    mode = m;
    const r = await refusal(lead.post('/consultants/synchronisation'));
    expect(r.status, m).toBe(502);
    expect(r.message, m).toContain(text);
  }
  expect(await count()).toBe(3);
  mode = 'ok';
});
