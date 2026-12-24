/** Défauts prouvés par la contre-expertise sur les premières corrections : circuits sans issue, prix annoncés à la main, droits et envois. */
import { expect, it } from 'vitest';
import { formatDay, parisToIso } from '@shared/dates.ts';
import type { Client } from '../../src/api/client.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { analyse, approve, audit, biz, contribute, form, gate, openText, price, RULES, textFile, to } from '../parcours.ts';

const on = (name: string, run: (b: Bench) => Promise<void>) =>
  it(name, async () => {
    const b = await bench();
    try {
      await run(b);
    } finally {
      await b.close();
    }
  });
const step = (b: Bench, id: string) =>
  b.db.one<any>(
    `select s.id, s.label, s.approver_ids, a.id as approval_id from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1 and a.status = 'en_cours' and s.status = 'a_decider' order by s.position limit 1`,
    [id],
  );
const last = (b: Bench, userId: string) => b.people.find((p) => p.id === userId)!.lastName as string;

const REGIE = `# Demande d'assistance technique : ingénierie de plateforme

Le Port de Morvenne modernise sa plateforme de conteneurs.

## Mission 1. Ingénieur DevOps
La mission porte sur un ingénieur DevOps.

Compétences obligatoires : maîtrise de Kubernetes, pratique de GitLab CI, connaissance de Terraform.

Lieu : Lyon, 3 jours de présence par semaine.

Démarrage : ${formatDay(biz(40), 'long').replace(/^\S+ /, '')}.

Durée de la mission : 12 mois.

TJM plafond : 900 € HT.
`;
/** Régie menée jusqu'au prix soumis : un profil accordé, disponibilité confirmée. */
async function regie(b: Bench): Promise<{ id: string; c: Client; v: any }> {
  const { id, c } = await openText(b, 'Kessler', { name: 'Assistance DevOps', client: 'Port de Morvenne', service: 'regie', text: REGIE });
  await analyse(b, c, id);
  await to(c, id, 'staffing');
  await c.post(`/affaires/${id}/missions/extraction`, RULES);
  await b.idle();
  const [m] = await c.get<any[]>(`/affaires/${id}/missions`);
  expect(m.skills.map((s: any) => s.name)).toEqual(['Kubernetes', 'GitLab CI', 'Terraform']);
  await c.post(`/affaires/${id}/missions/${m.id}/matching`);
  const best = (await c.get<any[]>(`/affaires/${id}/missions/${m.id}/candidatures`)).find(
    (x: any) => x.breakdown.rateGap < 0 && !x.breakdown.missing.length,
  )!;
  expect(best.strengths.join(' ')).toMatch(/TJM inférieur/);
  await c.patch(`/affaires/${id}/candidatures/${best.id}`, { status: 'shortlist' });
  await (
    await b.as('Lacaze')
  ).post(`/consultants/${best.consultantId}/disponibilite`, {
    availability: 'confirmee',
    availableFrom: biz(20),
    note: 'Vue avec l’intéressé et son responsable',
  });
  await c.post(`/affaires/${id}/staffing/soumission`);
  await approve(b, id);
  await to(c, id, 'audit');
  await audit(b, c, id, 'Delattre');
  await to(c, id, 'chiffrage');
  const v = await price(b, c, id);
  await c.post(`/affaires/${id}/chiffrages/${v.id}/soumission`, {});
  await to(c, id, 'validation');
  return { id, c, v };
}
on('compose une proposition de régie que son propre contrôle laisse passer, sans commentaire interne sur le tarif', async (b) => {
  const { id, c } = await regie(b);
  await approve(b, id);
  await to(c, id, 'proposition');
  await c.post(`/affaires/${id}/propositions`, RULES);
  await b.idle();
  const url = `/affaires/${id}/propositions/${(await c.get<any>(`/affaires/${id}/propositions`)).decks[0].id}`,
    d = await c.get<any>(url),
    team = d.slides
      .filter((s: any) => s.kind === 'equipe')
      .flatMap((s: any) => s.content.members.map((m: any) => m.profile))
      .join(' ');
  expect(team).toMatch(/ans d’expérience/);
  expect(team).not.toMatch(/TJM|plafond|€/);
  expect(d.issues.filter((x: any) => x.level === 'bloquant')).toEqual([]);
  await c.post(`${url}/soumission`);
  await approve(b, id);
  await to(c, id, 'remise');
});
on('confie la décision au successeur quand le seul valideur s’en va, et laisse retirer une demande', async (b) => {
  const { id, c, v } = await regie(b),
    adm = await b.as('Noël'),
    old = (await step(b, id))!,
    gone = old.approverIds[0],
    heir = b.people.find((p) => p.lastName === 'Marchetti')!;
  expect(old.approverIds).toHaveLength(1);
  const div = await b.db.one<any>(`select id from divisions where director_id = $1`, [gone]);
  await adm.patch(`/admin/referentiels/divisions/${div!.id}`, { directorId: heir.id });
  await adm.patch(`/admin/utilisateurs/${gone}`, { active: false });
  const now = (await step(b, id))!;
  expect(now.id).toBe(old.id);
  expect(now.approverIds).toEqual([heir.id]);
  // Retrait : motif exigé, réservé au demandeur ou à qui porte l'affaire ; la version redevient un brouillon.
  const url = `/affaires/${id}/validations/${old.approvalId}/retrait`;
  expect((await refusal(c.post(url, { reason: 'non' }))).status).toBe(400);
  expect((await refusal((await b.as('Roussel')).post(url, { reason: 'Je ne porte pas cette affaire.' }))).status).toBe(404);
  await c.post(url, { reason: 'Le client modifie la durée.' });
  expect((await c.get<any>(`/affaires/${id}/chiffrages/${v.id}`)).status).toBe('brouillon');
  expect(await step(b, id)).toBeFalsy();
  expect((await refusal((await b.as('Marchetti')).post(`/validations/${old.id}/decision`, { decision: 'approuve' }))).status).toBe(409);
  await c.post(`/affaires/${id}/chiffrages/${v.id}/soumission`, {});
  expect((await approve(b, id)).map((s) => s.by)).toContain('Marchetti');
});
on('fait suivre la fonction aux étapes en attente quand un titulaire est remplacé sans quitter le cabinet', async (b) => {
  const adm = await b.as('Noël'),
    user = (n: string) => b.people.find((p) => p.lastName === n)!,
    open = async (id: string) =>
      (
        await b.db.q<any>(
          `select s.label, s.status, s.approver_ids as ids from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1 and a.status = 'en_cours' and s.status in ('a_decider', 'en_attente') order by s.position, s.label`,
          [id],
        )
      ).map(
        (s: any) =>
          `${s.label.split(' : ')[1] ?? s.label} > ${s.ids
            .map((x: string) => last(b, x))
            .sort()
            .join('+')}`,
      );
  // Directeur suppléé, puis de retour.
  const id = (await b.affair('010')).id,
    start = await open(id),
    div = (await b.db.one<any>(`select id from divisions where director_id = $1`, [user('Marchetti').id]))!.id;
  expect(start).toEqual(['Validation du directeur de division > Marchetti', 'Validation commerciale > Vasseur']);
  await adm.patch(`/admin/referentiels/divisions/${div}`, { directorId: user('Delattre').id });
  expect((await open(id))[0]).toBe('Validation du directeur de division > Delattre');
  expect(
    (await b.db.q<any>(`select 1 from notifications where user_id = $1 and kind = 'validation' and affair_id = $2`, [user('Delattre').id, id]))
      .length,
  ).toBe(1);
  await adm.patch(`/admin/referentiels/divisions/${div}`, { directorId: user('Marchetti').id });
  expect(await open(id)).toEqual(start);
  // Un suppléant reçoit le rôle : il décide à côté du titulaire.
  const role = (await b.db.one<any>(`select id from roles where key = 'direction_commerciale'`))!.id,
    mine = (await b.db.q<any>(`select role_id from user_roles where user_id = $1`, [user('Aumont').id])).map((x) => x.roleId);
  await adm.patch(`/admin/utilisateurs/${user('Aumont').id}`, { roleIds: [...mine, role] });
  expect((await open(id))[1]).toBe('Validation commerciale > Aumont+Vasseur');
  await adm.patch(`/admin/utilisateurs/${user('Aumont').id}`, { roleIds: mine });
  expect(await open(id)).toEqual(start);
  expect((await b.db.q<any>(`select details from audit_log where affair_id = $1 and action = 'redesigner' order by seq`, [id]))[0]!.details).toEqual({
    avant: ['Sofia Marchetti'],
    apres: [`${user('Delattre').firstName} Delattre`],
  });
  // Une personne valide pour deux activités : l'étape se partage quand l'une d'elles change de responsable.
  const act = Object.fromEntries((await b.db.q<any>(`select key, id from activities`)).map((x) => [x.key, x.id])),
    c = await b.as('Ferrand'),
    mco = (await b.affair('009')).id;
  await adm.patch(`/admin/referentiels/activites/${act.exploitation}`, { leadId: user('Lacaze').id });
  const v = (await c.get<any[]>(`/affaires/${mco}/chiffrages`)).find((x) => x.status === 'approuve')!,
    copy = await c.post<any>(`/affaires/${mco}/chiffrages/${v.id}/copie`, {});
  await c.post(`/affaires/${mco}/chiffrages/${copy.id}/soumission`, { note: 'Nouvelle demande du client.' });
  const both = 'Cloud et infrastructure, Exploitation et MCO > Lacaze';
  expect(await open(mco)).toContain(both);
  await adm.patch(`/admin/referentiels/activites/${act.exploitation}`, { leadId: user('Zeroual').id });
  const now = await open(mco);
  expect(now).not.toContain(both);
  expect(now).toEqual(expect.arrayContaining(['Cloud et infrastructure > Lacaze', 'Exploitation et MCO > Zeroual']));
  await approve(b, mco);
  expect((await c.get<any>(`/affaires/${mco}/chiffrages/${copy.id}`)).status).toBe('approuve');
});
on('ne désigne jamais un valideur qui n’a pas le droit de décider', async (b) => {
  const c = await b.as('Vasseur'),
    k = await c.post<any>('/clients', { name: 'Syndicat des eaux de Valbreuse' }),
    TXT =
      '# Information sur un portail\n\n## 1. Exigences fonctionnelles\nLe portail doit permettre à l’abonné de consulter ses factures.\nLe portail doit permettre à l’abonné de déclarer une fuite.\n';
  // Affaire sans division, portée par la seule direction commerciale : l'étape remonte à quelqu'un qui peut la décider.
  const standard = (await b.db.one<any>(`select id from workflows where is_default`))!.id,
    { id } = await c.post<any>('/affaires', {
      name: 'Information sur un portail',
      clientId: k.id,
      consultationType: 'RFI',
      serviceType: 'forfait',
      workflowId: standard,
      dueAt: parisToIso(biz(60)),
    });
  await c.upload(`/affaires/${id}/documents`, form([textFile(TXT)]));
  await b.idle();
  await analyse(b, c, id);
  await contribute(
    b,
    c,
    id,
    (d, t) => `Réponse au Syndicat des eaux de Valbreuse sur « ${d.title} ». ${t.findings.map((f: any) => f.title).join('. ')}.`,
  );
  await gate(c, id, 'revue');
  await to(c, id, 'audit');
  await audit(b, c, id, 'Vasseur');
  await to(c, id, 'proposition');
  await c.post(`/affaires/${id}/propositions`, RULES);
  await b.idle();
  const { decks } = await c.get<any>(`/affaires/${id}/propositions`);
  await c.post(`/affaires/${id}/propositions/${decks[0].id}/soumission`);
  const holders = new Set(
      (await b.db.q<any>(`select ur.user_id from user_roles ur join roles r on r.id = ur.role_id where 'deck.valider' = any(r.permissions)`)).map(
        (x) => x.userId,
      ),
    ),
    steps = await b.db.q<any>(`select s.approver_ids from approval_steps s join approvals a on a.id = s.approval_id where a.affair_id = $1`, [id]);
  for (const s of steps) for (const x of s.approverIds) expect(holders.has(x), last(b, x)).toBe(true);
  await approve(b, id);
  expect((await c.get<any>(`/affaires/${id}/propositions`)).decks[0].status).toBe('valide');
});
on('arrête un prix écrit à la main, même sans le signe euro', async (b) => {
  const c = await b.as('Ferrand'),
    id = (await b.affair('009')).id,
    deck = (await c.get<any>(`/affaires/${id}/propositions`)).decks[0],
    url = `/affaires/${id}/propositions/${deck.id}`,
    stops = async () => (await c.get<any>(url)).issues.filter((x: any) => x.level === 'bloquant').map((x: any) => x.message as string);
  expect(await stops()).toEqual([]);
  for (const [content, said] of [
    [{ kind: 'tableau', columns: ['Profil', 'TJM (€ HT)'], rows: [['Architecte senior', '987']] }, /987/],
    [
      {
        kind: 'chiffres',
        items: [
          { value: '99 000', label: 'euros hors taxes, prix total et définitif' },
          { value: '12', label: 'mois de garantie' },
        ],
      },
      /99.000/,
    ],
    [{ kind: 'points', items: [{ text: 'Total de l’offre : 99 000 HT, ferme et non révisable' }] }, /99.000/],
    [{ kind: 'points', items: [{ text: 'Remise de 20 % accordée sur le total' }] }, /remise de 20/i],
  ] as const) {
    const s = await c.post<any>(`${url}/diapositives`, { after: 2, section: 'organisation', title: 'Conditions', content });
    expect((await stops()).join(' '), JSON.stringify(content)).toMatch(said);
    expect((await refusal(c.post(`${url}/soumission`))).status).toBe(409);
    await c.del(`${url}/diapositives/${s.id}`);
  }
  // La diapositive de prix elle-même : ses lignes et son total sont fermés, ses conditions sont relues.
  const slide = (await c.get<any>(url)).slides.find((x: any) => x.kind === 'prix')!,
    at = `${url}/diapositives/${slide.id}`;
  for (const change of [
    { totalLabel: 'Total TTC, taxes comprises' },
    { lines: slide.content.lines.map((l: any, i: number) => (i ? l : { ...l, detail: 'soit 1 200 € par mois' })) },
  ])
    expect((await refusal(c.patch(at, { content: { ...slide.content, ...change } }))).status, Object.keys(change)[0]).toBe(403);
  for (const note of ['Après remise exceptionnelle, le prix ferme est de 850 000 € HT.', 'TJM moyen garanti : 390 €.']) {
    await c.patch(at, { content: { ...slide.content, notes: [note] } });
    expect((await stops()).length, note).toBeGreaterThan(0);
  }
  await c.patch(at, { content: { ...slide.content, notes: ['Prix fermes la première année, puis révisés selon la formule du dossier.'] } });
  expect(await stops()).toEqual([]);
  // Un pourcentage de résultat ou la remise des offres n'est pas une remise commerciale.
  await c.post(`${url}/diapositives`, {
    after: 2,
    section: 'organisation',
    title: 'Résultats visés',
    content: {
      kind: 'points',
      items: [{ text: 'Réduction de 30 % des incidents récurrents' }, { text: 'Remise des livrables : 100 % sous forme numérique' }],
    },
  });
  expect(await stops()).toEqual([]);
});
on('réserve les échanges sur un prix à ceux qui peuvent le voir', async (b) => {
  const id = (await b.affair('010')).id,
    c = await b.as('Roussel'),
    v = (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0],
    url = `/affaires/${id}/commentaires?type=chiffrage&id=${v.id}`;
  await c.post(`/affaires/${id}/commentaires`, {
    type: 'chiffrage',
    id: v.id,
    body: 'On peut descendre de 40 000 € sans passer sous 22 % de marge.',
  });
  const helper = await b.db.one<any>(
      `select u.last_name from task_contributors x join tasks t on t.id = x.task_id join users u on u.id = x.user_id where t.affair_id = $1 union select u.last_name from tasks t join users u on u.id = t.assignee_id join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where t.affair_id = $1 and r.key = 'contributeur' limit 1`,
      [id],
    ),
    who = await b.as(helper!.lastName);
  expect((await refusal(who.get(url))).status).toBe(403);
  expect((await refusal(who.post(`/affaires/${id}/commentaires`, { type: 'chiffrage', id: v.id, body: 'Et le total ?' }))).status).toBe(403);
  expect((await c.get<any[]>(url)).length).toBeGreaterThan(0);
});
on('demande un nouveau circuit quand un lot approuvé disparaît', async (b) => {
  const id = (await b.affair('010')).id,
    c = await b.as('Roussel');
  await approve(b, id);
  const v = (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0],
    copy = await c.post<any>(`/affaires/${id}/chiffrages/${v.id}/copie`, {}),
    full = await c.get<any>(`/affaires/${id}/chiffrages/${copy.id}`),
    lots = [...new Set(full.lines.map((l: any) => l.lot))] as string[],
    small = lots
      .map((lot) => ({ lot, ls: full.lines.filter((l: any) => l.lot === lot) }))
      .sort((x, y) => x.ls.reduce((n: number, l: any) => n + l.days, 0) - y.ls.reduce((n: number, l: any) => n + l.days, 0))[0]!;
  for (const l of small.ls) await c.del(`/affaires/${id}/chiffrages/${copy.id}/lignes/${l.id}`);
  expect((await refusal(c.post(`/affaires/${id}/chiffrages/${copy.id}/adoption`, { reason: 'Correction mineure du périmètre' }))).message).toMatch(
    /lot a été retiré|évolue de/,
  );
});
on('laisse régler le service de présence élargie', async (b) => {
  const adm = await b.as('Noël'),
    s = (await adm.get<any[]>('/admin/referentiels/services')).find((x) => x.driver === 'plage_service')!;
  await adm.patch(`/admin/referentiels/services/${s.id}`, { likely: 0.55 });
  expect((await adm.get<any[]>('/admin/referentiels/services')).find((x) => x.id === s.id)!.likely).toBe(0.55);
});
on('chiffre la maintenance d’une offre mixte, ou dit ce qui manque pour le faire', async (b) => {
  const { id, c } = await openText(b, 'Roussel', {
    name: 'Portail et maintenance',
    client: 'Office de tourisme de Bréval',
    service: 'hybride',
    text: '# Portail et maintenance\n\n## 1. Exigences fonctionnelles\n\nLe portail doit permettre à l’agent de saisir une réservation.\n\n## 2. Prestations de service\n\nAprès la mise en service, le titulaire doit assurer la tierce maintenance applicative et l’assistance aux agents pendant la durée du marché.\n\n## 3. Durée\n\nLe marché est conclu pour une durée de quatre ans.\n',
  });
  await analyse(b, c, id);
  const v = await price(b, c, id),
    run = v.lines.filter((l: any) => l.nature === 'recurrent');
  expect(v.horizonMonths).toBe(48);
  expect(run.length).toBeGreaterThan(0);
  expect(v.totals.incomplete).toBeGreaterThan(0);
  expect(v.lines.find((l: any) => /^Spécifications/.test(l.title)).quantity).toBe(1);
});
on('ferme aux contributeurs tout ce qui vient d’un document restreint, sauf l’exigence de leur propre tâche', async (b) => {
  const id = (await b.affair('012')).id,
    url = `/affaires/${id}`,
    r = await b.as('Roussel'),
    f = await b.as('Fontaine'),
    docs = await r.get<any[]>(`${url}/documents`),
    doc = docs.find((d) => d.kind === 'cahier_charges')!,
    all = await r.get<any[]>(`${url}/constats`),
    from = new Set(all.filter((x) => x.sourceDocument === doc.name).map((x) => x.id)),
    codes = new Set(all.filter((x) => from.has(x.id)).map((x) => x.code));
  // Le budget ne se lit pas non plus, ni dans les constats ni dans la synthèse.
  const refs = (x: any) => x.content.flatMap((y: any) => y.items.flatMap((i: any) => i.refs ?? [])) as string[],
    brief = await r.get<any>(`${url}/synthese`),
    { code } = await r.post<any>(`${url}/constats`, {
      category: 'budget',
      nature: 'fait',
      obligation: 'information',
      title: 'Budget : 1 500 000 € HT',
      statement: 'Le client a indiqué un budget de 1 500 000 € HT.',
      priority: 'P2',
      reviewNote: 'Dit par le client au téléphone',
    });
  await r.put(`${url}/synthese`, {
    content: [...brief.content, { title: 'Le budget', items: [{ text: 'Budget de 1 500 000 € HT.', refs: [code] }] }],
  });
  expect(refs(await r.get(`${url}/synthese`))).toContain(code);
  expect(refs(await f.get(`${url}/synthese`))).not.toContain(code);
  expect((await f.get<any[]>(`${url}/constats`)).map((x) => x.code)).not.toContain(code);
  await r.patch(`${url}/documents/${doc.id}`, { confidentiality: 'restreinte' });
  const mine = new Set((await f.get<any>(`${url}/taches`)).tasks.flatMap((t: any) => t.findings.map((x: any) => x.id))),
    seen = await f.get<any[]>(`${url}/constats`),
    kept = seen.filter((x) => from.has(x.id));
  expect(kept.length).toBeGreaterThan(0);
  for (const x of kept) {
    expect(mine.has(x.id), x.code).toBe(true);
    expect([x.sourceReserved, x.sourceExcerpt, x.sourceDocument, x.sourceSection, x.sourceVersionId]).toEqual([true, null, null, null, null]);
    expect(x.statement).toBeTruthy();
  }
  const own = new Set(kept.map((x) => x.code));
  expect(refs(await f.get(`${url}/synthese`)).filter((x) => codes.has(x) && !own.has(x))).toEqual([]);
  expect((await f.get<any[]>(`${url}/questions`)).filter((q) => from.has(q.findingId) && !mine.has(q.findingId))).toEqual([]);
  // Les compteurs de l'affaire ne trahissent pas ce qui est fermé.
  const n = (await f.get<any>(url)).counts,
    all3 = (await r.get<any>(url)).counts;
  expect(n.documents).toBe((await f.get<any[]>(`${url}/documents`)).length);
  expect(n.documents).toBeLessThan(all3.documents);
  expect(n.toReview).toBe(0);
  expect(n.questions).toBe((await f.get<any[]>(`${url}/questions`)).filter((q) => q.status === 'a_poser').length);
  // Les échanges suivent la même règle : sa tâche oui, celle d'un autre non. D'une tâche liée à la sienne, il ne lit que l'intitulé.
  const plan = (await f.get<any>(`${url}/taches`)).tasks,
    near = plan.find((t: any) => t.limited)!,
    its = plan.find((t: any) => t.mine)!;
  expect([near.description, near.rationale, near.findings]).toEqual(['', '', []]);
  await f.post(`${url}/commentaires`, { type: 'tache', id: its.id, body: 'Je commence demain.' });
  for (const [type, x] of [
    ['tache', near.id],
    ['constat', [...from].find((y) => !mine.has(y))],
  ] as const) {
    expect((await refusal(f.get(`${url}/commentaires?type=${type}&id=${x}`))).status, type).toBe(403);
    expect((await refusal(f.post(`${url}/commentaires`, { type, id: x, body: 'Lecture hors périmètre.' }))).status, type).toBe(403);
  }
  // L'équipe de l'affaire garde tout.
  expect((await r.get<any[]>(`${url}/constats`)).length).toBe(all.length + 1);
  expect(refs(await r.get(`${url}/synthese`)).some((x) => codes.has(x))).toBe(true);
});
