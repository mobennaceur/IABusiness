/** Scénario 1 : forfait multi-activités, du dossier brut à la clôture. Scénarios 7 et 8 : PowerPoint, REX réutilisé. */
import JSZip from 'jszip';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { today } from '../../src/shared/dates.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { analyse, approve, audit, biz, contribute, gate, openTender, REX, RULES, to } from '../parcours.ts';

let b: Bench, c: Client, id: string, tender: Awaited<ReturnType<typeof openTender>>, findings: any[], versionId: string, deckId: string;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());

it('relève dans le dossier les informations de l’affaire, sans en inventer', async () => {
  tender = await openTender(b);
  ({ c, id } = tender);
  const { hints, sources, client } = tender.read;
  expect(client).toBeNull();
  expect(hints).toMatchObject({
    name: 'Refonte du portail famille',
    clientName: 'Ville de Saint-Aubrac',
    reference: '2027-DSI-08',
    serviceType: 'forfait',
    budget: 420_000,
    questionsDay: tender.d.questions,
    dueDay: tender.d.due,
    dueTime: '12:00',
    defenseDay: tender.d.defense,
  });
  expect(sources.remise.excerpt).toContain('au plus tard');
});
it('garde l’affaire en qualification tant qu’aucune décision n’est prise', async () => {
  const r = await refusal(to(c, id, 'analyse'));
  expect(r.status).toBe(409);
  expect(r.message).toContain('décision de répondre');
});
it('rattache chaque fait à un extrait exact du dossier et n’attribue aucune hypothèse au client', async () => {
  findings = await analyse(b, c, id);
  const passages = new Map(
      (
        await b.db.q<any>(
          `select p.id, p.text from passages p join document_versions v on v.id = p.version_id join documents d on d.id = v.document_id where d.affair_id = $1`,
          [id],
        )
      ).map((p) => [p.id, p.text as string]),
    ),
    facts = findings.filter((f) => f.nature === 'fait'),
    others = findings.filter((f) => f.nature !== 'fait');
  expect(facts.length).toBeGreaterThan(30);
  for (const f of facts) {
    expect(passages.get(f.sourcePassageId) ?? '', f.title).toContain(f.sourceExcerpt);
    expect(f.sourceVerified && f.sourceDocument, f.title).toBeTruthy();
  }
  for (const f of others) expect(['deduction', 'hypothese', 'recommandation', 'a_confirmer'], f.title).toContain(f.nature);
  expect(others.every((f) => f.obligation !== 'obligatoire')).toBe(true);
  expect(findings.some((f) => f.category === 'fonctionnel' && /Parents séparés/.test(f.title))).toBe(true);
  expect(findings.filter((f) => f.value?.kind === 'sla').map((f) => f.value.scope)).toEqual(
    expect.arrayContaining(['bloquant', 'majeur', 'mineur', 'global']),
  );
});
it('refuse de passer aux contributions tant qu’une condition éliminatoire n’est pas revue', async () => {
  const el = findings.find((f) => f.category === 'eliminatoire');
  await c.post(`/affaires/${id}/constats/revue`, { ids: [el.id], status: 'propose' });
  expect((await refusal(to(c, id, 'contribution', { waive: ['eliminatoires'], reason: 'Dérogation demandée par le commercial' }))).status).toBe(409);
  await c.post(`/affaires/${id}/constats/revue`, { ids: [el.id], status: 'accepte' });
});
it('génère un plan propre au dossier, réparti sur plusieurs activités', async () => {
  const { work } = await contribute(
    b,
    c,
    id,
    (d, t) =>
      `${d.title} pour la Ville de Saint-Aubrac.\n\n${t.title} : réponse détaillée sur la base du cahier des charges. Portail famille pour 5 200 familles, 23 écoles et 9 crèches, FranceConnect pour les usagers, Active Directory pour les agents, export mensuel vers Ciril Finances.\n\n- Bloquante : prise en charge en 30 minutes, rétablissement en 4 heures\n- Disponibilité mensuelle de 99,5 %\n- Trois environnements : intégration, préproduction et production`,
  );
  expect(new Set(work.map((t) => t.activityId).filter(Boolean)).size).toBeGreaterThanOrEqual(4);
  const titles = work.map((t) => t.title).join('\n');
  expect(titles).toMatch(/5\s?200/);
  expect(titles).toMatch(/Ciril|FranceConnect/);
  expect(titles).toMatch(/conformité RGPD et ISO 27001/);
  expect(titles, 'HDS n’est qu’une question à poser au client').not.toMatch(/HDS/);
  expect(work.every((t) => t.deliverables.length > 0 && t.acceptance.length > 0)).toBe(true);
  expect(work.some((t) => /^(Compléter|Rédiger la réponse technique|Analyser les exigences)/.test(t.title))).toBe(false);
});
it('laisse préparer un prix pendant l’audit, sans pouvoir le soumettre avant sa clôture', async () => {
  await gate(c, id, 'revue');
  await to(c, id, 'audit');
  await c.post(`/affaires/${id}/chiffrages`, RULES);
  await b.idle();
  const draft = (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0],
    early = await refusal(c.post(`/affaires/${id}/chiffrages/${draft.id}/soumission`, {}));
  expect(early.status).toBe(409);
  expect(early.message).toContain('audit');
  expect((await refusal(to(c, id, 'chiffrage'))).status).toBe(409);
  const r = await audit(b, c, id, 'Marchetti');
  expect(r.audits).toHaveLength(1);
  expect(r.live.score).toBeGreaterThan(0);
  await to(c, id, 'chiffrage');
});
it('chiffre à partir de la grille et des volumes du dossier, avec les lignes à compléter signalées', async () => {
  await c.post(`/affaires/${id}/chiffrages`, RULES);
  await b.idle();
  const v = (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0],
    full = await c.get<any>(`/affaires/${id}/chiffrages/${v.id}`),
    rates = new Set((await b.db.q<any>(`select daily_rate from rates where rate_card_id = $1`, [full.rateCardId])).map((r) => r.dailyRate));
  versionId = v.id;
  expect(full.lines.length).toBeGreaterThan(15);
  for (const l of full.lines) {
    if (l.dailyRate !== null) expect(rates, `${l.title} : TJM hors grille`).toContain(l.dailyRate);
    expect(l.missing || l.baseDays > 0, l.title).toBeTruthy();
  }
  expect(full.lines.some((l: any) => /5\s?200|reprise/i.test(`${l.title} ${l.driver}`))).toBe(true);
  for (const l of full.lines.filter((x: any) => x.missing))
    await c.patch(`/affaires/${id}/chiffrages/${versionId}/lignes/${l.id}`, {
      quantity: 4,
      lowDays: 0.5,
      baseDays: 1,
      highDays: 2,
      assumptions: [...l.assumptions, 'Volume retenu avec le responsable d’activité, à confirmer au cadrage.'],
    });
  await c.post(`/affaires/${id}/chiffrages/${versionId}/soumission`, { note: 'Prix ferme sur le périmètre du cahier des charges.' });
  await to(c, id, 'validation');
});
it('refuse au demandeur d’approuver son prix et suit le circuit jusqu’au bout', async () => {
  expect((await refusal(to(c, id, 'proposition'))).status).toBe(409);
  const own = await b.db.one<any>(
    `select s.id from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1 and s.status = 'a_decider' limit 1`,
    [id],
  );
  expect((await refusal(c.post(`/validations/${own!.id}/decision`, { decision: 'approuve' }))).status).toBe(404);
  const steps = await approve(b, id);
  expect(steps.length).toBeGreaterThanOrEqual(2);
  expect(steps.map((s) => s.by)).not.toContain('Roussel');
  expect((await c.get<any[]>(`/affaires/${id}/chiffrages`))[0].status).toBe('approuve');
  await to(c, id, 'proposition');
});
it('compose un PowerPoint exploitable à partir des contributions validées et du prix approuvé', async () => {
  await c.post(`/affaires/${id}/propositions`, RULES);
  await b.idle();
  const { decks } = await c.get<any>(`/affaires/${id}/propositions`);
  deckId = decks[0].id;
  const d = await c.get<any>(`/affaires/${id}/propositions/${deckId}`),
    price = (await c.get<any>(`/affaires/${id}/chiffrages/${versionId}`)).totals.sell;
  expect(d.slides.length).toBeGreaterThan(12);
  expect(d.issues.filter((x: any) => x.level === 'bloquant' || x.blocking)).toEqual([]);
  const file = await c.bytes(`/affaires/${id}/propositions/${deckId}/fichier`),
    zip = await JSZip.loadAsync(file.bytes),
    slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)),
    text = (await Promise.all(slides.map((n) => zip.file(n)!.async('string')))).join('\n').replace(/<[^>]+>/g, ' ');
  expect(file.name).toMatch(/\.pptx$/);
  expect(slides).toHaveLength(d.slides.length);
  expect(text).toContain('Saint-Aubrac');
  expect(text.replace(/[\s\u00a0\u202f]/g, '')).toContain(String(Math.round(price)));
});
it('ne touche qu’à la diapositive demandée et garde l’ancienne version', async () => {
  const before = await c.get<any>(`/affaires/${id}/propositions/${deckId}`),
    i = before.slides.findIndex((s: any) => ['points', 'colonnes', 'etapes', 'texte'].includes(s.kind) && s.sources.length),
    s = before.slides[i],
    url = `/affaires/${id}/propositions/${deckId}/diapositives/${s.id}`;
  await c.patch(url, { title: 'Titre relu par le commercial' });
  const edited = await c.get<any>(`/affaires/${id}/propositions/${deckId}`);
  expect(edited.slides[i]).toMatchObject({ title: 'Titre relu par le commercial', origin: 'humain', revision: s.revision + 1 });
  await c.post(`${url}/regeneration`, {});
  const again = await c.get<any>(`/affaires/${id}/propositions/${deckId}`);
  expect(again.slides[i].history.some((h: any) => h.title === 'Titre relu par le commercial')).toBe(true);
  for (const [k, x] of again.slides.entries()) if (k !== i) expect(x.content).toEqual(before.slides[k].content);
  const price = before.slides.find((x: any) => x.kind === 'prix');
  expect(
    (
      await refusal(
        c.patch(`/affaires/${id}/propositions/${deckId}/diapositives/${price.id}`, {
          content: { ...price.content, total: price.content.total - 10_000 },
        }),
      )
    ).status,
  ).toBe(403);
});
it('demande la validation de la proposition, puis enregistre la remise et le résultat', async () => {
  expect((await refusal(to(c, id, 'remise'))).status).toBe(409);
  await c.post(`/affaires/${id}/propositions/${deckId}/soumission`);
  await approve(b, id);
  expect((await c.get<any>(`/affaires/${id}/propositions/${deckId}`)).status).toBe('valide');
  await to(c, id, 'remise');
  await c.post(`/affaires/${id}/remise`, { at: new Date().toISOString(), channel: 'Plateforme de dématérialisation' });
  await to(c, id, 'resultat');
  expect((await refusal(to(c, id, 'rex'))).status).toBe(409);
  await c.post(`/affaires/${id}/resultat`, { outcome: 'gagnee', on: today(), note: 'Première au classement.' });
  await to(c, id, 'rex');
});
it('interdit de clôturer sans retour d’expérience complet', async () => {
  expect((await refusal(to(c, id, 'cloture'))).status).toBe(409);
  expect((await refusal(c.put(`/affaires/${id}/rex`, { answers: { motif: 'Note technique' }, complete: true }))).status).toBe(400);
  const { published } = await c.put<any>(`/affaires/${id}/rex`, { answers: REX, complete: true });
  expect(published).toBeGreaterThanOrEqual(5);
  expect((await b.db.q<any>(`select title from knowledge where affair_id = $1`, [id])).map((k) => k.title).join(' ')).not.toMatch(/rien à signaler/i);
  await to(c, id, 'cloture');
  expect((await refusal(c.patch(`/affaires/${id}`, { name: 'Nom changé après clôture' }))).status).toBe(409);
});
it('propose les enseignements de cette affaire dans une nouvelle affaire comparable', async () => {
  const next = await openTender(b, 'Ferrand');
  await analyse(b, next.c, next.id);
  const uses = await next.c.get<any[]>(`/affaires/${next.id}/connaissance`),
    mine = uses.filter((u) => u.sourceAffairId === id);
  expect(mine.length).toBeGreaterThan(0);
  expect(mine[0].fit).toBeTruthy();
  expect(mine[0].sourceLabel).toContain(tender.reference);
  expect((await refusal(next.c.post(`/affaires/${next.id}/connaissance/${mine[0].id}`, { decision: 'ecartee' }))).status).toBe(400);
  await next.c.post(`/affaires/${next.id}/connaissance/${mine[0].id}`, { decision: 'retenue' });
  const found = await next.c.get<any[]>(`/connaissance?q=${encodeURIComponent('reprise des données familles')}`);
  expect(found.some((k) => k.affairId === id)).toBe(true);
  expect(biz(1) > today()).toBe(true);
});
