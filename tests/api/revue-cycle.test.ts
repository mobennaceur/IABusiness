/** Défauts de parcours prouvés par la revue métier : dossier rectifié, plan régénéré, staffing, circuits, retour en arrière. */
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { formatDay, parisToIso, today } from '@shared/dates.ts';
import { sendAlerts } from '../../src/api/alerts.ts';
import type { Client } from '../../src/api/client.ts';
import { pickPolicy, planSteps } from '../../src/api/modules/approvals.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { analyse, approve, audit, biz, form, openText, price, REX, RULES, textFile, to } from '../parcours.ts';

const on = (name: string, run: (b: Bench) => Promise<void>) =>
  it(name, async () => {
    const b = await bench();
    try {
      await run(b);
    } finally {
      await b.close();
    }
  });
const V = (o: { due: string; servers: number; rate: string; incidents: number; months: number }) =>
  `# Infogérance de la Coopérative du Val\n\n## 1. Périmètre\nLe périmètre comprend 26 applications, dont 5 applications critiques.\nL'infrastructure comprend ${o.servers} serveurs virtuels, 6 bases de données Oracle et 4 bases SQL Server.\nLe volume constaté sur les douze derniers mois est de ${o.incidents} incidents par mois.\n\n## 2. Services attendus\n- Le prestataire doit assurer la supervision des serveurs et des applications critiques.\n\n## 3. Niveaux de service\nLa disponibilité mensuelle des applications critiques doit être de ${o.rate} %.\n\n## 4. Modalités\nLes offres sont à remettre au plus tard le ${o.due} à 12h00.\nLe contrat est conclu pour ${o.months} mois.\n`;
/** Remise du dossier, puis du rectificatif : comptées depuis aujourd'hui, pour que l'essai vaille à toute date. */
const DUE = biz(78),
  LATER = biz(DUE < biz(85) ? 85 : 86),
  noon = (d: string) => formatDay(d, 'long').replace(/\u00a0/g, ' ');
const first = V({ due: formatDay(DUE, 'plein'), servers: 142, rate: '99,5', incidents: 300, months: 36 }),
  second = V({ due: formatDay(LATER, 'plein'), servers: 210, rate: '99,9', incidents: 480, months: 48 });
const again = async (b: Bench, c: Client, id: string) => {
  await c.post(`/affaires/${id}/analyses`, RULES);
  await b.idle();
  return c.get<any[]>(`/affaires/${id}/constats`);
};

on('lit le rectificatif du client : les valeurs changent, l’ancienne lecture reste à côté, le reste ne bouge pas', async (b) => {
  const { id, c } = await openText(b, 'Ferrand', {
      name: 'Infogérance rectifiée',
      client: 'Coopérative du Val',
      service: 'mco',
      division: 'INF',
      text: first,
    }),
    before = await analyse(b, c, id),
    doc = (await c.get<any[]>(`/affaires/${id}/documents`))[0],
    f = new FormData();
  f.append('fichiers', textFile(second));
  f.append('documentId', doc.id);
  await c.upload(`/affaires/${id}/documents`, f);
  await b.idle();
  const after = await again(b, c, id),
    run = (await c.get<any[]>(`/affaires/${id}/analyses`))[0],
    at = (code: string) => after.find((x) => x.code === code);
  expect(after.length).toBe(before.length);
  expect(run.stats).toMatchObject({ constats: 0, disparus: 0 });
  const moved = after.filter((x) => x.superseded && x.value);
  expect(moved.map((x) => x.title.replace(/\u00a0/g, ' ')).sort()).toEqual([
    'Disponibilité mensuelle des applications critiques : 99,9 %',
    'Durée du marché : 4 ans',
    'Incidents par mois : 480',
    `Remise des offres : ${noon(LATER)} à 12 h`,
    'Serveurs : 210',
  ]);
  for (const x of moved) {
    expect(x.status).toBe('propose');
    expect(x.superseded.title).toBe(before.find((y) => y.code === x.code)!.title);
    expect(x.sourceVerified).toBe(true);
  }
  for (const t of ['Bases Oracle : 6', 'Applications : 26', 'Applications critiques : 5']) {
    const old = before.find((x) => x.title === t)!;
    expect(at(old.code)).toMatchObject({ title: t, status: 'accepte', superseded: null });
  }
  const v = await price(b, c, id);
  expect([v.horizonMonths, ...['serveurs', 'incidents_mois'].map((k) => v.params.find((p: any) => p.key === k).value)]).toEqual([48, 210, 480]);
  // La remise a changé dans le dossier : l'affaire garde sa date, l'écart se voit, et la personne qui la porte reprend celle du client.
  const fiche = () => c.get<any>(`/affaires/${id}`),
    gap = (await fiche()).dateGaps.find((g: any) => g.field === 'dueAt');
  expect(gap).toMatchObject({ day: LATER, time: '12:00' });
  expect(
    (await b.db.one<any>(`select body from notifications where affair_id = $1 and kind = 'analyse' order by created_at desc limit 1`, [id]))!.body,
  ).toContain(`autre date pour la remise des offres : ${formatDay(LATER)}`);
  await c.patch(`/affaires/${id}`, { dueAt: parisToIso(gap.day, gap.time) });
  expect((await fiche()).dateGaps).toEqual([]);
});
const zipFile = async (name: string, files: Record<string, string>) => {
  const z = new JSZip();
  for (const [k, v] of Object.entries(files)) z.file(k, v);
  return new File([(await z.generateAsync({ type: 'uint8array' })) as BlobPart], name);
};
on('verse un dossier de consultation reçu en archive, puis son rectificatif', async (b) => {
  const c = await b.as('Ferrand'),
    client = (await c.get<any[]>('/clients'))[0],
    rules = `# Règlement\nLes offres sont remises avant le ${formatDay(DUE, 'plein')} à 12 h 00.\n`,
    one = await zipFile('DCE.zip', { 'DCE/CCTP.txt': first, 'DCE/RC.txt': rules, 'DCE/plan.dwg': 'x' });
  const read = await c.upload<any>('/lecture-consultation', form([one]));
  expect(read.hints).toMatchObject({ dueDay: DUE });
  expect(read.files.map((f: any) => [f.name, !!f.error])).toEqual([
    ['plan.dwg', true],
    ['CCTP.txt', false],
    ['RC.txt', false],
  ]);
  const { id } = await c.post<any>('/affaires', {
      name: 'Dossier en archive',
      clientId: client.id,
      consultationType: 'RFP',
      serviceType: 'mco',
      dueAt: parisToIso(DUE),
    }),
    docs = async () => (await c.get<any[]>(`/affaires/${id}/documents`)).map((d) => [d.fileName, d.currentVersion, d.parseStatus]).sort();
  const put = await c.upload<any[]>(`/affaires/${id}/documents`, form([one]));
  await b.idle();
  expect(put.map((x) => [x.name, !!x.id])).toEqual([
    ['CCTP.txt', true],
    ['RC.txt', true],
    ['plan.dwg', false],
  ]);
  expect(await docs()).toEqual([
    ['CCTP.txt', 1, 'lu'],
    ['RC.txt', 1, 'lu'],
  ]);
  // Le client renvoie tout le dossier : une pièce a changé, une autre s'ajoute, la dernière est la même.
  const next = await c.upload<any[]>(
    `/affaires/${id}/documents`,
    form([await zipFile('DCE rectifié.zip', { 'CCTP.txt': second, 'RC.txt': rules, 'BPU.csv': 'poste;prix\nSupervision;' })]),
  );
  await b.idle();
  expect(next.map((x) => [x.name, x.version, x.message])).toEqual([
    ['CCTP.txt', 2, undefined],
    ['RC.txt', 0, 'Identique à une pièce déjà présente'],
    ['BPU.csv', 1, undefined],
  ]);
  expect(await docs()).toEqual([
    ['BPU.csv', 1, 'lu'],
    ['CCTP.txt', 2, 'lu'],
    ['RC.txt', 1, 'lu'],
  ]);
  const wrong = form([one]);
  wrong.append('nature', 'livrable');
  expect((await refusal(c.upload(`/affaires/${id}/documents`, wrong))).message).toContain('sans archive');
});
on('reconnaît un engagement passé d’un tableau à une phrase, et une contradiction que le client a levée', async (b) => {
  const id = (await b.affair('012')).id,
    c = await b.as('Roussel'),
    before = await c.get<any[]>(`/affaires/${id}/constats`),
    doc = (await c.get<any[]>(`/affaires/${id}/documents`)).find((x) => x.kind === 'sla')!,
    from = (metric: string) => (x: any) => x.value?.metric === metric && x.sourceDocument === doc.name && x.category === 'sla';
  const text =
      '# Annexe 3. Niveaux de service\nConsultation RTV-2027-014, version rectifiée\n# 1 Indicateurs et pénalités\nLa disponibilité mensuelle du service doit atteindre 99,95 %.\nLe délai de rétablissement (RTO) en cas de sinistre majeur du site d’hébergement est fixé à 4 heures.\n',
    f = new FormData();
  f.append('fichiers', textFile(text));
  f.append('documentId', doc.id);
  await c.upload(`/affaires/${id}/documents`, f);
  await b.idle();
  const after = await again(b, c, id),
    old = before.find(from('disponibilite'))!,
    now = after.find((x) => x.id === old.id)!;
  expect(old.value.value).toBe(99.9);
  expect(now.value.value).toBe(99.95);
  expect(now.superseded).toMatchObject({ value: { value: 99.9 } });
  expect(now.superseded.gone).toBeUndefined();
  expect(after.filter(from('disponibilite'))).toHaveLength(1);
  const clash = after.find((x) => x.category === 'contradiction' && x.value?.metric === 'rto')!;
  expect(clash.superseded).toMatchObject({ gone: true });
  expect(after.some((x) => /version rectifiée/.test(x.statement))).toBe(false);
});
on('ne recrée pas en double un constat corrigé à la main', async (b) => {
  const T =
      "# Portail\n\n## 1. Exigences\nLe portail doit permettre à l'usager de déposer une demande d'urbanisme et de suivre son instruction.\nLe portail doit permettre à l'agent de rechercher un dossier.\nLe portail doit envoyer un courriel à chaque changement d'état.\n",
    { id, c } = await openText(b, 'Roussel', { name: 'Portail', client: 'Ville de Montclair', service: 'forfait', division: 'APP', text: T }),
    f = await analyse(b, c, id),
    a = f.find((x) => /urbanisme/.test(x.statement))!,
    m = f.find((x) => /courriel/.test(x.statement))!;
  await c.patch(`/affaires/${id}/constats/${a.id}`, {
    statement: 'Le portail reçoit les permis de construire et leur suivi, hors certificats d’urbanisme (précision du client).',
  });
  await c.patch(`/affaires/${id}/constats/${m.id}`, { category: 'technique' });
  const after = await again(b, c, id);
  expect(after.length).toBe(f.length);
  expect(after.find((x) => x.id === a.id)).toMatchObject({ status: 'corrige', statement: expect.stringMatching(/permis de construire/) });
  expect(after.find((x) => x.id === m.id)).toMatchObject({ status: 'corrige', category: 'technique' });
});
on('garde les tâches réparties par un responsable quand le plan est régénéré', async (b) => {
  const id = (await b.affair('012')).id,
    c = await b.as('Roussel'),
    lead = await b.as('Diallo'),
    read = async () => (await c.get<any>(`/affaires/${id}/taches`)).tasks as any[],
    t = (await read()).find((x) => x.status === 'a_faire' && x.activity?.name === 'Data et IA'),
    me = b.people.find((p) => p.lastName === 'Diallo')!;
  await lead.patch(`/affaires/${id}/taches/${t.id}`, { title: `${t.title}, variante sur site`, assigneeId: me.id });
  await lead.post(`/affaires/${id}/commentaires`, { type: 'tache', id: t.id, body: 'Je prends cette tâche.' });
  const running = (await read()).find((x) => x.status === 'en_cours' && x.dependsOn?.length),
    n = (await read()).length;
  await c.post(`/affaires/${id}/plan`, { ...RULES, mode: 'creer' });
  await b.idle();
  const after = await read(),
    kept = after.find((x) => x.id === t.id);
  expect(kept.title).toMatch(/variante sur site$/);
  expect(kept.assignee.lastName).toBe('Diallo');
  expect(after.length).toBe(n);
  if (running) expect(after.find((x) => x.id === running.id).dependsOn).toEqual(running.dependsOn);
});
on('laisse chacun nommer, ajouter et retirer les livrables d’une tâche', async (b) => {
  const id = (await b.affair('012')).id,
    c = await b.as('Roussel'),
    read = async (t: string) => (await c.get<any>(`/affaires/${id}/taches`)).tasks.find((x: any) => x.id === t),
    t = (await c.get<any>(`/affaires/${id}/taches`)).tasks.find((x: any) => x.status === 'a_faire' && x.deliverables.length),
    d = t.deliverables[0];
  await c.patch(`/affaires/${id}/taches/${t.id}`, {
    deliverables: [
      { id: d.id, title: 'Note de cadrage revue', section: d.section },
      { title: 'Matrice de risques', section: 'risques' },
    ],
  });
  expect((await read(t.id)).deliverables.map((x: any) => x.title)).toEqual(['Note de cadrage revue', 'Matrice de risques']);
  await c.patch(`/affaires/${id}/taches/${t.id}`, { deliverables: [{ id: d.id, title: 'Note de cadrage revue', section: d.section }] });
  expect((await read(t.id)).deliverables.length).toBe(1);
});

/** Un profil présentable par poste, disponibilité confirmée par son responsable. */
async function staff(b: Bench, c: Client, id: string): Promise<{ missions: any[]; rows: (m: any) => Promise<any[]>; lead: Client }> {
  const missions = await c.get<any[]>(`/affaires/${id}/missions`),
    rows = (m: any) => c.get<any[]>(`/affaires/${id}/missions/${m.id}/candidatures`),
    lead = await b.as('Lacaze');
  for (const m of missions) {
    const list = await rows(m),
      held = list.filter((x) => x.status === 'shortlist').length;
    for (const x of list.filter((y) => y.status === 'evalue' && !y.breakdown.missing?.length).slice(0, m.headcount - held))
      await c.patch(`/affaires/${id}/candidatures/${x.id}`, { status: 'shortlist' });
    for (const x of (await rows(m)).filter((y) => y.status === 'shortlist' && y.availability !== 'confirmee'))
      await lead.post(`/consultants/${x.consultantId}/disponibilite`, {
        availability: 'confirmee',
        availableFrom: biz(20),
        note: 'Confirmée auprès de l’intéressé et de son responsable',
      });
  }
  return { missions, rows, lead };
}
on('ne présente que des profils accordés, à leur tarif approuvé et disponibles', async (b) => {
  const c = await b.as('Kessler'),
    id = (await b.affair('013')).id,
    { missions, rows, lead } = await staff(b, c, id);
  await c.post(`/affaires/${id}/staffing/soumission`);
  await approve(b, id);
  await to(c, id, 'audit');
  await audit(b, c, id, 'Delattre');
  await to(c, id, 'chiffrage');
  const v = await price(b, c, id);
  expect(v.totals.sell).toBeGreaterThan(0);
  expect(v.totals.incomplete).toBe(0);
  await c.post(`/affaires/${id}/chiffrages/${v.id}/soumission`, {});
  await to(c, id, 'validation');
  await approve(b, id);
  await to(c, id, 'proposition');
  const x = (await rows(missions[0])).find((y) => y.status === 'valide')!;
  expect((await refusal(c.patch(`/affaires/${id}/candidatures/${x.id}`, { proposedRate: 590 }))).message).toMatch(/TJM d’un profil validé/);
  await c.post(`/affaires/${id}/propositions`, RULES);
  await b.idle();
  const url = `/affaires/${id}/propositions/${(await c.get<any>(`/affaires/${id}/propositions`)).decks[0].id}`,
    deck = () => c.get<any>(url),
    slide = (await deck()).slides.find((s: any) => s.section === 'chiffrage');
  expect((await deck()).issues.filter((i: any) => i.level === 'bloquant')).toEqual([]);
  expect(
    (
      await refusal(
        c.patch(`${url}/diapositives/${slide.id}`, {
          content: { ...slide.content, rows: slide.content.rows.map((r: any[]) => [r[0], r[1], '450 €']) },
        }),
      )
    ).status,
  ).toBeGreaterThanOrEqual(403);
  // La disponibilité recule après coup : la proposition ne part plus en l'état.
  await lead.patch(`/consultants/${x.consultantId}`, { availableFrom: biz(200) });
  expect((await deck()).issues.some((i: any) => i.level === 'bloquant' && i.message.includes(x.lastName))).toBe(true);
  expect((await refusal(c.post(`${url}/soumission`))).status).toBe(409);
  await c.patch(`/affaires/${id}/candidatures/${x.id}`, { status: 'refuse', note: 'N’est plus disponible à la date prévue' });
  expect((await rows(missions[0])).find((y) => y.id === x.id)!.status).toBe('refuse');
});
on('fait valider tous les profils envoyés, et demande un motif quand une disponibilité dépasse le démarrage', async (b) => {
  const c = await b.as('Kessler'),
    id = (await b.affair('013')).id,
    { missions, rows, lead } = await staff(b, c, id),
    all = (await Promise.all(missions.map(rows))).flat().filter((x) => x.status === 'shortlist'),
    late = all[0];
  await lead.post(`/consultants/${late.consultantId}/disponibilite`, {
    availability: 'confirmee',
    availableFrom: biz(200),
    note: 'Confirmée à cette date par son responsable',
  });
  expect((await refusal(c.post(`/affaires/${id}/staffing/soumission`))).message).toMatch(/postérieure au démarrage/);
  await c.post(`/affaires/${id}/staffing/soumission`, { note: 'Le client accepte un démarrage décalé pour ce poste.' });
  const resume = (
    await b.db.q<any>(`select context->>'resume' as r from approvals where affair_id = $1 and object_type = 'staffing' and status = 'en_cours'`, [id])
  )
    .map((x) => x.r)
    .join(' ');
  for (const x of all) expect(resume).toContain(x.lastName);
  await approve(b, id);
  expect(
    (await b.db.q<any>(`select status from candidacies where affair_id = $1 and status not in ('evalue', 'refuse')`, [id])).every(
      (x) => x.status === 'valide',
    ),
  ).toBe(true);
});

on('ne sollicite pas deux fois la même personne, et trouve un valideur quand le demandeur en est un', async (b) => {
  const uid = (n: string) => b.people.find((p) => p.lastName === n)!.id as string,
    name = (id: string) => b.people.find((p) => p.id === id)!.lastName as string,
    app = (await b.db.one<any>(`select id from divisions where code = 'APP'`))!.id,
    acts = await b.db.q<any>(`select id, key from activities`),
    act = (k: string) => acts.find((a) => a.key === k)!.id;
  for (const [requester, division] of [
    ['Roussel', app],
    ['Marchetti', app],
    ['Vasseur', app],
    ['Roussel', null],
  ] as [string, string | null][]) {
    const ctx = {
        amount: 300_000,
        marginRate: 0.35,
        serviceType: 'forfait',
        riskLevel: 'faible',
        activityIds: [act('developpement'), act('cloud')],
        ownerId: uid('Roussel'),
        divisionId: division,
      } as any,
      steps = await planSteps(b.db, await pickPolicy(b.db, 'chiffrage', ctx), ctx, uid(requester)),
      who = steps.flatMap((s) => s.approverIds.map(name));
    expect(new Set(who).size, `${requester}, division ${division}`).toBe(who.length);
    expect(who).not.toContain(requester);
    expect(steps.length).toBeGreaterThanOrEqual(4);
  }
});
on('redemande audit et prix après un retour en analyse', async (b) => {
  const c = await b.as('Roussel'),
    id = (await b.affair('010')).id;
  await approve(b, id);
  await to(c, id, 'proposition');
  await to(c, id, 'analyse', { reason: 'Le client ajoute un lot par rectificatif' });
  await to(c, id, 'contribution');
  await to(c, id, 'audit');
  expect((await refusal(to(c, id, 'chiffrage'))).message).toMatch(/audit/i);
  await audit(b, c, id, 'Marchetti');
  await to(c, id, 'chiffrage');
  expect((await refusal(to(c, id, 'validation'))).status).toBe(409);
});
on('ne publie pas deux fois un enseignement déjà retenu ailleurs', async (b) => {
  const c = await b.as('Ferrand'),
    id = (await b.affair('009')).id,
    deck = (await c.get<any>(`/affaires/${id}/propositions`)).decks[0];
  await c.post(`/affaires/${id}/propositions/${deck.id}/soumission`);
  await approve(b, id);
  await to(c, id, 'remise');
  await c.post(`/affaires/${id}/remise`, { at: new Date().toISOString(), channel: 'Plateforme de dématérialisation' });
  await to(c, id, 'resultat');
  await c.post(`/affaires/${id}/resultat`, { outcome: 'perdue', on: today(), note: 'Prix second, note technique troisième.' });
  await c.put(`/affaires/${id}/rex`, { answers: REX, complete: true });
  const count = async () =>
      (await b.db.one<any>(`select count(*)::int as n, count(distinct body)::int as d from knowledge where affair_id = $1`, [id]))!,
    n = await count();
  expect(n.n).toBeGreaterThan(3);
  const one = await b.db.one<any>(`select id from knowledge where affair_id = $1 limit 1`, [id]),
    other = (await b.affair('012')).id;
  await b.db
    .insert('knowledge_uses', { id: 'usg_test', knowledgeId: one!.id, affairId: other, decision: 'retenue', reason: 'Même contexte', score: 0.5 })
    .catch(async () => {
      throw new Error(
        (await b.db.q<any>(`select column_name from information_schema.columns where table_name = 'knowledge_uses'`))
          .map((x) => x.columnName)
          .join(', '),
      );
    });
  await c.put(`/affaires/${id}/rex`, { answers: REX, complete: true });
  expect(await count()).toEqual(n);
});
on('garde parmi les offres à remettre celle qui est prête, jusqu’à l’enregistrement du dépôt', async (b) => {
  const c = await b.as('Ferrand'),
    boss = await b.as('Vasseur'),
    id = (await b.affair('009')).id,
    deck = (await c.get<any>(`/affaires/${id}/propositions`)).decks[0],
    board = () => boss.get<any>('/pilotage?vue=global'),
    { kpis: before } = await board();
  const due = async (at: string) => {
      await b.db.update('affairs', id, { dueAt: at });
      return (await c.get<any>(`/affaires/${id}`)).health;
    },
    warned = async () =>
      (
        await b.db.q<any>(
          `select n.title from notifications n join users u on u.id = n.user_id where n.affair_id = $1 and n.kind = 'alerte' and u.last_name = 'Ferrand' order by n.created_at desc`,
          [id],
        )
      ).map((n) => n.title as string);
  await c.post(`/affaires/${id}/propositions/${deck.id}/soumission`);
  await approve(b, id);
  await to(c, id, 'remise');
  expect(await due(parisToIso(biz(25)))).toMatchObject({
    level: 'maitrisee',
    summary: expect.stringMatching(/^Offre prête, à déposer avant le /),
    margin: null,
  });
  const near = await due(parisToIso(biz(1)));
  expect(near.level).toBe('risque');
  expect(near.alerts[0].title).toMatch(/^Remise (demain avant 12.h|dans 1 jour ouvré)$/);
  expect(near.alerts[0].detail).toMatch(/^Offre prête, dépôt à faire et à enregistrer/);
  const { kpis, pipeline } = await board();
  expect([kpis.open, kpis.waiting, kpis.pipeline]).toEqual([before.open, before.waiting, before.pipeline]);
  expect(pipeline.find((x: any) => x.stage === 'remise').count).toBe(1);
  // L'heure passe sans dépôt enregistré : la personne qui porte l'affaire et sa direction le savent.
  expect((await due(new Date(Date.now() - 60_000).toISOString())).summary).toMatch(/dépassée/);
  await sendAlerts(b.db);
  expect((await warned())[0]).toMatch(/remise dépassée/);
  await c.post(`/affaires/${id}/remise`, { at: new Date(Date.now() - 120_000).toISOString(), channel: 'Plateforme de dématérialisation' });
  expect((await c.get<any>(`/affaires/${id}`)).health).toMatchObject({
    level: 'terminee',
    summary: expect.stringMatching(/^Offre remise le /),
    alerts: [],
  });
  const after = (await board()).kpis;
  expect([after.open, after.waiting]).toEqual([before.open - 1, before.waiting + 1]);
  const n = (await warned()).length;
  await sendAlerts(b.db);
  expect((await warned()).length).toBe(n);
});
on('fait suivre la tâche au document soumis : plus de retard imputé à qui attend une décision', async (b) => {
  const c = await b.as('Roussel'),
    id = (await b.affair('010')).id,
    task = async (family: string) => (await c.get<any>(`/affaires/${id}/taches`)).tasks.find((t: any) => t.family === family && t.kind === 'tache'),
    list = async () =>
      (await c.get<any[]>('/contributions?vue=miennes'))
        .filter((t) => t.affair.id === id && ['a_faire', 'en_cours', 'bloquee'].includes(t.status))
        .map((t) => t.title as string)
        .join(' | ');
  // Livrée avec un prix en validation : la tâche de chiffrage attend la décision, elle ne retient plus rien.
  expect(await task('Chiffrage')).toMatchObject({ status: 'a_valider', progress: 90 });
  expect(await list()).not.toMatch(/Chiffrer/);
  await b.db.q(`update tasks set due_on = current_date - 3 where affair_id = $1 and family = 'Chiffrage' and kind = 'tache'`, [id]);
  expect((await c.get<any>(`/affaires/${id}`)).health.alerts.map((x: any) => x.kind)).not.toContain('blocage');
  const step = (await b.db.one<any>(
      `select s.id, s.approver_ids from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1 and a.status = 'en_cours' and s.status = 'a_decider' limit 1`,
      [id],
    ))!,
    boss = await b.as(b.people.find((p) => p.id === step.approverIds[0])!.lastName);
  await boss.post(`/validations/${step.id}/decision`, { decision: 'a_corriger', comment: 'Revoir la provision sur la reprise de données.' });
  expect(await task('Chiffrage')).toMatchObject({ status: 'en_cours' });
  expect(await list()).toMatch(/Chiffrer/);
  const v = (await b.db.one<any>(`select id from estimate_versions where affair_id = $1 order by version desc limit 1`, [id]))!,
    again = await c.post<any>(`/affaires/${id}/chiffrages/${v.id}/copie`, { note: 'Provision revue.' });
  await c.post(`/affaires/${id}/chiffrages/${again.id}/soumission`, { note: 'Provision revue.' });
  expect((await task('Chiffrage')).status).toBe('a_valider');
  await approve(b, id);
  expect((await task('Chiffrage')).status).toBe('validee');
});
void form;
