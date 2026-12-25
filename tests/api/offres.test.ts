/** Catalogue d'offres : PDF obligatoire, versions, validation par une autre personne, index, rapprochement avec une consultation. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { loadFonts, Pdf } from '../../src/engine/pdf.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { asset } from '../socle.ts';

let b: Bench, lead: Client, boss: Client, seller: Client, id: string, activity: string;
const pdf = async (lines: string[]) => {
  const d = new Pdf(await loadFonts(asset), { title: 'Offre', author: 'Essai' });
  d.addPage();
  lines.forEach((l, i) => d.text(50, 80 + i * 20, l));
  const f = new FormData();
  f.append('fichier', new File([(await d.save()) as BlobPart], 'reference.pdf'));
  return f;
};
const sheet = {
  name: 'Gestion des identités',
  positioning: 'Mise en place et exploitation d’un service d’identité commun à toutes les applications d’une organisation, du cadrage au support.',
  problems: ['Chaque application a ses propres comptes'],
  needs: ['Connexion unique', 'Double authentification'],
  method: [{ title: 'Inventaire', text: 'Applications et annuaires.' }],
  services: [{ title: 'Fédération', text: 'SAML et OpenID Connect.' }],
  skills: ['Keycloak', 'Entra ID'],
  deliverables: ['Dossier d’identité'],
};
beforeAll(async () => {
  b = await bench();
  seller = await b.as('Roussel');
  boss = await b.as('Vasseur');
  const a = await b.db.one<any>(`select a.id, u.last_name from activities a join users u on u.id = a.lead_id where a.key = 'cybersecurite'`);
  activity = a!.id;
  lead = await b.as(a!.lastName);
});
afterAll(() => b?.close());

it('livre un catalogue dont chaque offre active porte un PDF lu', async () => {
  const l = await seller.get<any[]>('/offres');
  expect(l.filter((o) => o.live).length).toBeGreaterThan(9);
  expect(l.every((o) => !o.live || (o.live.pdfName && o.live.pdfChars > 800))).toBe(true);
  expect(l.some((o) => !o.live)).toBe(false);
});
it('réserve chaque activité à son responsable', async () => {
  const other = (await b.db.one<any>(`select id from activities where key = 'mobile'`))!.id;
  expect((await refusal(lead.post('/offres', { activityId: other, content: { name: 'Hors périmètre' } }))).status).toBe(403);
  expect((await refusal(seller.post('/offres', { activityId: activity, content: { name: 'Interdite' } }))).status).toBe(403);
  id = (await lead.post<any>('/offres', { activityId: activity, content: { name: sheet.name } })).id;
  expect((await refusal(seller.get(`/offres/${id}`))).status).toBe(404);
  expect((await refusal(lead.post('/offres', { activityId: activity, content: { name: 'gestion des IDENTITÉS' } }))).message).toContain('porte déjà');
});
it('refuse de soumettre sans fiche complète ni PDF, dans l’application comme dans la base', async () => {
  const e = await refusal(lead.post(`/offres/${id}/soumission`));
  expect(e.message).toContain('le PDF de référence');
  expect(e.message).toContain('compétences nécessaires');
  const r = await lead.patch<any>(`/offres/${id}/brouillon`, sheet);
  expect(r.missing).toEqual(['le PDF de référence']);
  expect((await refusal(lead.post(`/offres/${id}/soumission`))).message).toBe('Il manque le PDF de référence.');
  await expect(b.db.q(`update offer_versions set status = 'publiee' where offer_id = $1`, [id])).rejects.toThrow(/offre_avec_pdf/);
});
it('contrôle le PDF déposé et lit son contenu', async () => {
  const fake = new FormData();
  fake.append('fichier', new File(['pas un pdf'], 'faux.pdf'));
  expect((await refusal(lead.upload(`/offres/${id}/brouillon/pdf`, fake, 'PUT'))).message).toContain('n’est pas un PDF');
  const word = new FormData();
  word.append('fichier', new File(['x'], 'offre.docx'));
  expect((await refusal(lead.upload(`/offres/${id}/brouillon/pdf`, word, 'PUT'))).message).toContain('est un PDF');
  expect((await refusal(lead.upload(`/offres/${id}/brouillon/pdf`, await pdf(['Vide']), 'PUT'))).message).toContain('numérisation');
  expect(
    (await lead.upload<any>(`/offres/${id}/brouillon/pdf`, await pdf(['Notre service d’identité, en une ligne seulement pour cet essai.']), 'PUT'))
      .warning,
  ).toContain('très peu de texte');
  const r = await lead.upload<any>(
    `/offres/${id}/brouillon/pdf`,
    await pdf([
      'Fédération des identités avec Keycloak et Entra ID.',
      'Le portail d’accès unique est exploité en continu.',
      'Chaque départ d’un agent ferme ses comptes sous une heure, dans toutes les applications raccordées.',
      'Un second facteur protège les administrateurs, avec une clé physique remise en main propre.',
    ]),
    'PUT',
  );
  expect(r).toMatchObject({ pages: 1, warning: null });
});
it('fait valider par une autre personne, avec un motif en cas de renvoi', async () => {
  await lead.post(`/offres/${id}/soumission`, { note: 'Première version' });
  expect((await refusal(lead.patch(`/offres/${id}/brouillon`, { pitch: 'Trop tard' }))).message).toContain('attend sa validation');
  expect((await refusal(lead.post(`/offres/${id}/decision`, { decision: 'publier' }))).status).toBe(403);
  expect((await refusal(boss.post(`/offres/${id}/decision`, { decision: 'refuser' }))).message).toContain('à corriger');
  await boss.post(`/offres/${id}/decision`, { decision: 'refuser', note: 'Précisez les délais' });
  let o = await lead.get<any>(`/offres/${id}`);
  expect(o.versions[0]).toMatchObject({ status: 'refusee', decisionNote: 'Précisez les délais' });
  await lead.patch(`/offres/${id}/brouillon`, { pitch: 'Un accès unique, ouvert en six semaines.' });
  await lead.post(`/offres/${id}/soumission`, { note: 'Délais précisés' });
  await boss.post(`/offres/${id}/decision`, { decision: 'publier' });
  await b.idle();
  o = await seller.get<any>(`/offres/${id}`);
  expect(o).toMatchObject({ status: 'active', live: { number: 1 }, editable: false });
});
it('alimente la recherche avec la fiche et le PDF publiés, jamais avec un brouillon', async () => {
  const seen = async (q: string) => (await seller.get<any[]>(`/recherche?q=${encodeURIComponent(q)}&sources=offre`)).filter((h) => h.refId === id);
  expect((await seen('clé physique pour les administrateurs'))[0]).toMatchObject({ kind: 'offre', page: 1, place: 'PDF de référence' });
  await lead.post(`/offres/${id}/version`);
  await lead.patch(`/offres/${id}/brouillon`, { strengths: ['Jeton biométrique inédit'] });
  await b.idle();
  expect((await seen('jeton biométrique inédit')).some((h) => /biométrique/.test(h.excerpt))).toBe(false);
  const o = await lead.get<any>(`/offres/${id}`);
  expect(o.open).toMatchObject({ number: 2, pdf: true });
  await lead.del(`/offres/${id}/brouillon`);
});
it('retire de la recherche une offre archivée', async () => {
  await lead.patch(`/offres/${id}`, { archived: true });
  await b.idle();
  expect(await b.db.one(`select count(*)::int as n from search_index where ref_id = $1`, [id])).toEqual({ n: 0 });
  await lead.patch(`/offres/${id}`, { archived: false });
  await b.idle();
  expect((await b.db.one<any>(`select count(*)::int as n from search_index where ref_id = $1`, [id]))!.n).toBeGreaterThan(4);
});
it('recommande des offres à une consultation, preuve et page à l’appui, et signale les écarts', async () => {
  const a = await b.affair('012'),
    r = await seller.get<any>(`/affaires/${a.id}/offres`),
    names = r.matches.map((m: any) => m.name);
  expect(names).toEqual(
    expect.arrayContaining(['Applications mobiles de terrain', 'Applications métier sur mesure', 'Sécurité opérationnelle et conformité']),
  );
  expect(names).not.toContain('Prévision et intelligence artificielle appliquée');
  const mobile = r.matches.find((m: any) => m.name === 'Applications mobiles de terrain'),
    proof = mobile.coverage.find((c: any) => /terminaux mobiles/.test(c.title));
  expect(proof).toMatchObject({ level: 'couverte', evidence: { source: 'pdf', place: 'PDF, Sécurité des terminaux' } });
  expect(proof.evidence.page).toBeGreaterThan(0);
  expect(proof.evidence.excerpt).toMatch(/chiffré.*s’efface à distance/);
  // Une demande en deux parts dont une seule est traitée : « en partie », et la part qui manque est nommée.
  const board = r.matches
    .flatMap((m: any) => m.coverage)
    .find((c: any) => /comité opérationnel hebdomadaire/.test(c.title) && c.level === 'partielle');
  expect(board.note).toBe('Reste à prouver : comité opérationnel hebdomadaire');
  // L'extrait affiché vient mot pour mot du PDF.
  const text = (await b.db.q<any>(`select text from offer_passages where version_id = $1`, [mobile.versionId]))
    .map((x) => x.text)
    .join(' ')
    .replace(/\s+/g, ' ');
  expect(text).toContain(proof.evidence.excerpt.replace(/…$/, '').replace(/\s+/g, ' '));
  expect(r.uncovered.length).toBeGreaterThan(0);
  expect(mobile.gaps.length).toBeGreaterThan(0);
});
it('garde la décision humaine quand la recherche est relancée', async () => {
  const a = await b.affair('012'),
    before = (await seller.get<any>(`/affaires/${a.id}/offres`)).matches,
    kept = before[0],
    out = before[1];
  await seller.patch(`/affaires/${a.id}/offres/${kept.id}`, { decision: 'retenue' });
  await seller.patch(`/affaires/${a.id}/offres/${out.id}`, { decision: 'ecartee', note: 'Déjà couverte par une autre' });
  await seller.post(`/affaires/${a.id}/offres/recherche`);
  await b.idle();
  const after = (await seller.get<any>(`/affaires/${a.id}/offres`)).matches;
  expect(after.find((m: any) => m.offerId === kept.offerId).decision).toBe('retenue');
  expect(after.find((m: any) => m.offerId === out.offerId)).toMatchObject({ decision: 'ecartee', decisionNote: 'Déjà couverte par une autre' });
});
it('compare une offre qui vient d’être publiée aux réponses en cours, et prévient qui les porte', async () => {
  const a = await b.affair('012'),
    had = (await b.db.q<any>(`select offer_id from offer_matches where affair_id = $1`, [a.id])).map((x) => x.offerId);
  expect(had.length).toBeGreaterThan(0);
  // Une offre retirée des propositions puis remise au catalogue revient d'elle-même.
  const target = (await b.db.one<any>(
      `select m.offer_id, v.name from offer_matches m join offer_versions v on v.id = m.version_id where m.affair_id = $1 and m.decision = 'suggeree' order by m.score desc limit 1`,
      [a.id],
    ))!,
    boss = await b.as('Vasseur');
  await boss.patch(`/offres/${target.offerId}`, { archived: true });
  await b.idle();
  expect(
    await b.db.one(`select 1 from offer_matches where affair_id = $1 and offer_id = $2 and decision = 'suggeree'`, [a.id, target.offerId]),
  ).toBeFalsy();
  await boss.patch(`/offres/${target.offerId}`, { archived: false });
  await b.idle();
  expect(await b.db.one(`select 1 from offer_matches where affair_id = $1 and offer_id = $2`, [a.id, target.offerId])).toBeTruthy();
  expect(
    await b.db.one<any>(`select body from notifications where user_id = $1 and kind = 'offre' and affair_id = $2 order by created_at desc limit 1`, [
      a.ownerId,
      a.id,
    ]),
  ).toMatchObject({ body: expect.stringContaining(target.name) });
});
it('ne laisse voir dans la recherche que ce que la personne peut ouvrir', async () => {
  const hidden = await b.affair('013'),
    someone = await b.as('Girard').catch(() => null);
  if (someone)
    expect(
      (await someone.get<any[]>('/recherche?q=consultant&sources=document,consultant')).every(
        (h) => h.kind !== 'consultant' && h.affairId !== hidden.id,
      ),
    ).toBe(true);
  const contributor = (await b.db.one<any>(
      `select u.last_name from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.key = 'contributeur' order by u.last_name limit 1`,
    ))!.lastName,
    c = await b.as(contributor),
    hits = await c.get<any[]>('/recherche?q=budget%20pr%C3%A9visionnel%20et%20p%C3%A9nalit%C3%A9s&limite=50'),
    restricted = new Set((await b.db.q<any>(`select id from documents where confidentiality <> 'standard'`)).map((x) => x.id));
  expect(hits.some((h) => restricted.has(h.refId))).toBe(false);
  expect(hits.some((h) => h.kind === 'consultant')).toBe(false);
});
