/** Fuites et détournements relevés par la revue de sécurité : chaque cas a d'abord été reproduit, puis fermé. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { plainSvg } from '../../src/api/modules/clients.ts';
import type { Client } from '../../src/api/client.ts';
import { bench, refusal, type Bench } from './../banc.ts';
import { approve, RULES } from '../parcours.ts';

let b: Bench, contributor: Client, owner: Client;
beforeAll(async () => {
  b = await bench();
  contributor = await b.as('Leclerc');
  owner = await b.as('Ferrand');
});
afterAll(() => b.close());
const upload = (nature: string, documentId?: string) => {
  const f = new FormData();
  f.append('fichiers', new File(['Le titulaire assure une astreinte sans supplément.'], 'cctp_v2.txt', { type: 'text/plain' }));
  f.append('nature', nature);
  if (documentId) f.append('documentId', documentId);
  return f;
};

it('ne livre le prix d’une affaire à un contributeur ni par les validations, ni par la proposition archivée, ni par le journal', async () => {
  const id = (await b.affair('009')).id,
    deck = (await owner.get<any>(`/affaires/${id}/propositions`)).decks[0],
    sell = (await owner.get<any[]>(`/affaires/${id}/chiffrages`))[0].totals.sell as number;
  await owner.post(`/affaires/${id}/propositions/${deck.id}/soumission`);
  const seen = JSON.stringify(await contributor.get(`/affaires/${id}/validations`));
  expect(seen).not.toContain(String(Math.round(sell)));
  await approve(b, id);
  const doc = await b.db.one<any>(`select id from documents where affair_id = $1 and kind = 'proposition'`, [id]);
  expect((await refusal(contributor.get(`/affaires/${id}/documents/${doc.id}/fichier`))).status).toBe(403);
  expect((await contributor.get<any[]>(`/affaires/${id}/documents`)).some((d) => ['proposition', 'chiffrage'].includes(d.kind))).toBe(false);
  expect((await refusal(contributor.get(`/affaires/${id}/journal`))).status).toBe(403);
});
it('masque coûts et marge dans le journal d’affaire à qui ne les voit pas', async () => {
  const id = (await b.affair('010')).id,
    boss = await b.as('Marchetti'),
    sales = await b.as('Roussel');
  await approve(b, id);
  const v = (await sales.get<any[]>(`/affaires/${id}/chiffrages`))[0],
    copy = await sales.post<any>(`/affaires/${id}/chiffrages/${v.id}/copie`, {}),
    line = (await boss.get<any>(`/affaires/${id}/chiffrages/${copy.id}`)).lines.find((l: any) => l.dailyCost);
  await boss.patch(`/affaires/${id}/chiffrages/${copy.id}/lignes/${line.id}`, { dailyCost: line.dailyCost + 37 });
  const text = JSON.stringify(await sales.get(`/affaires/${id}/journal`));
  expect(text).not.toContain(`"dailyCost":${line.dailyCost + 37}`);
  expect(JSON.stringify(await boss.get(`/affaires/${id}/journal`))).toContain(`"dailyCost":${line.dailyCost + 37}`);
});
it('ne laisse pas un contributeur remplacer le dossier du client ni un document archivé', async () => {
  const id = (await b.affair('012')).id,
    writer = await b.as('Fontaine'),
    tender =
      (await b.db.one<any>(`select id from documents where affair_id = $1 and kind = 'cctp' limit 1`, [id])) ??
      (await b.db.one<any>(`select id from documents where affair_id = $1 and kind not in ('livrable') order by created_at limit 1`, [id]));
  expect((await refusal(writer.upload(`/affaires/${id}/documents`, upload('livrable', tender.id)))).status).toBe(403);
  const nine = (await b.affair('009')).id,
    priced = await b.db.one<any>(`select id from documents where affair_id = $1 and kind = 'chiffrage'`, [nine]);
  expect((await refusal(owner.upload(`/affaires/${nine}/documents`, upload('livrable', priced.id)))).status).toBeGreaterThanOrEqual(403);
});
it('réserve la validation d’une contribution au responsable de son activité', async () => {
  const id = (await b.affair('012')).id,
    { tasks } = await (await b.as('Roussel')).get<any>(`/affaires/${id}/taches`),
    t = tasks.find((x: any) => x.activity?.name === 'Développement logiciel' && x.deliverables.some((d: any) => d.section)),
    stranger = await b.as('Garrel');
  expect((await refusal(stranger.post(`/affaires/${id}/taches/${t.id}/statut`, { status: 'validee' }))).status).toBe(403);
});
it('refuse de rattacher à une tâche le constat d’une affaire restreinte', async () => {
  const id = (await b.affair('012')).id,
    hidden = await b.db.one<any>(`select id from findings where affair_id = $1 limit 1`, [(await b.affair('014')).id]),
    c = await b.as('Roussel');
  expect((await refusal(c.post(`/affaires/${id}/taches`, { title: 'Tâche de contrôle', findingIds: [hidden.id] }))).status).toBeGreaterThanOrEqual(
    400,
  );
});
it('ne montre pas une affaire restreinte dans les compteurs d’un client', async () => {
  const list = await owner.get<any[]>('/clients'),
    k = list.find((x) => /Portelune/.test(x.name));
  expect(k.affairs).toBe(0);
  expect(k.lastAffairAt ?? null).toBeNull();
});
it('calcule prix, budget et volumes selon la relation à l’affaire', async () => {
  const id = (await b.affair('012')).id,
    writer = await b.as('Fontaine'),
    row = (await writer.get<any[]>('/affaires')).find((a) => a.id === id);
  expect(row.estimatedBudget ?? null).toBeNull();
  expect(row.amount ?? null).toBeNull();
  expect((await writer.get<any>('/pilotage?vue=personnel')).kpis?.budget ?? null).toBeNull();
});
it('ne permet pas de prendre un compte plus puissant que le sien', async () => {
  const admin = await b.as('Noël'),
    role = await admin.post<any>('/admin/roles', { name: 'Gestion des comptes', permissions: ['admin.utilisateurs'] }),
    person = b.people.find((p) => p.lastName === 'Mercier'),
    chief = b.people.find((p) => p.lastName === 'Vasseur');
  await admin.patch(`/admin/utilisateurs/${person.id}`, { roleIds: [role.id] });
  const clerk = await b.as('Mercier');
  expect((await refusal(clerk.post(`/admin/utilisateurs/${chief.id}/mot-de-passe`))).status).toBe(403);
});
it('oublie le jeton d’une intégration dont l’adresse change, et refuse les adresses internes', async () => {
  const admin = await b.as('Noël'),
    { id } = await admin.post<any>('/connecteurs', {
      kind: 'competences',
      settings: { adresse: 'https://competences.exemple.fr/api' },
      secrets: { secret: 'jeton-de-test' },
    }),
    url = `/connecteurs/${id}`,
    held = async () => (await admin.get<any>('/connecteurs')).connections.find((x: any) => x.id === id).secrets;
  expect(await held()).toEqual(['secret']);
  await admin.patch(url, { settings: { adresse: 'https://autre.exemple.fr/api' } });
  expect(await held()).toEqual([]);
  for (const bad of [
    'http://localhost.attaquant.exemple',
    'http://localhost@attaquant.exemple',
    'https://169.254.169.254',
    'https://qui:quoi@competences.exemple.fr',
  ])
    expect((await refusal(admin.patch(url, { settings: { adresse: bad } }))).status, bad).toBe(400);
});
it('n’accepte ni connexion postée par un formulaire étranger, ni logo porteur de code, ni site web en javascript:', async () => {
  const r = await b.api.request('http://adjugo.local/api/session', {
    method: 'POST',
    headers: { 'content-type': 'text/plain', origin: 'https://ailleurs.exemple' },
    body: '{"email":"a@b.fr","password":"x"}',
  });
  expect(r.status).toBe(415);
  const svg = (x: string) => plainSvg(new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${x}</svg>`));
  expect(svg('<rect width="10" height="10" fill="#0D2A4A"/>')).toBe(true);
  expect(svg('<defs><linearGradient id="g"/></defs><path fill="url(#g)" d="M0 0h9v9z"/>')).toBe(true);
  for (const bad of [
    '<script>1</script>',
    '<x:script>1</x:script>',
    '<g onload="1"/>',
    '<a href="javascript:1"><path/></a>',
    '<image href="https://ailleurs.exemple/x.png"/>',
    '<foreignObject/>',
    '<style>@import url(https://x)</style>',
  ])
    expect(svg(bad), bad).toBe(false);
  expect((await refusal(owner.post('/clients', { name: 'Client de contrôle', website: 'javascript:alert(1)' }))).status).toBe(400);
});
void RULES;
