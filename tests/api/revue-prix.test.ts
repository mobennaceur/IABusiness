/** Défauts de prix prouvés par la revue métier. Chaque cas reprend le dossier ou les gestes qui l'avaient mis en évidence. */
import { expect, it } from 'vitest';
import { AiGateway } from '../../src/api/modules/ai/gateway.ts';
import type { Client } from '../../src/api/client.ts';
import { readWorkbook, writeWorkbook, type SheetData } from '../../src/engine/xlsx.ts';
import { lineAmount } from '../../src/shared/format.ts';
import { openZip } from '../../src/engine/documents/ooxml.ts';
import { bench, refusal, type Bench } from '../banc.ts';
import { fakeClaude } from '../faux-claude.ts';
import { analyse, approve, biz, form, openText, price, RULES, textFile, to } from '../parcours.ts';

const on = (name: string, run: (b: Bench) => Promise<void>, o: Parameters<typeof bench>[0] = {}) =>
  it(name, async () => {
    const b = await bench(o);
    try {
      await run(b);
    } finally {
      await b.close();
    }
  });
const last = async (c: Client, id: string) => (await c.get<any[]>(`/affaires/${id}/chiffrages`))[0],
  param = (v: any, k: string) => v.params.find((p: any) => p.key === k),
  copy = async (c: Client, id: string, from: string) => {
    await c.post(`/affaires/${id}/chiffrages/${from}/copie`, {});
    return last(c, id);
  };
const line = (o: object = {}) => ({
  phase: 'Réalisation',
  lot: 'Portail',
  famille: 'fonctionnel',
  titre: 'Parcours de paiement',
  description: 'Paiement en ligne par carte et prélèvement.',
  nature: 'ponctuel',
  profil: 'developpeur',
  seniorite: 'senior',
  effectif: 1,
  jours_bas: 6,
  jours_probable: 9,
  jours_haut: 14,
  abaque: null,
  service: null,
  hypotheses: ['Prestataire de paiement choisi par le client.'],
  risques: [],
  livrables: [],
  depend_de: [],
  constats: [],
  confiance: 'moyenne',
  manque: null,
  ...o,
});

const RUN = (o: { duration?: string; more?: string } = {}) =>
  `# Infogérance de la Coopérative du Val\n\n## 1. Périmètre\nLe périmètre comprend 26 applications, dont 5 applications critiques.\nL'infrastructure comprend 142 serveurs virtuels, 6 bases de données Oracle et 4 bases SQL Server.\nLe volume constaté est de 300 incidents par mois et de 100 demandes de service par mois.\n\n## 2. Services attendus\n- Le prestataire doit assurer la supervision des serveurs et des applications critiques.\n${o.more ?? ''}\n\n## 3. Modalités\n${o.duration ?? 'Le contrat est conclu pour 36 mois.'}\n`;

on('lit une durée de contrat écrite en années, et refuse de soumettre un service dont la durée est inconnue', async (b) => {
  const { id, c } = await openText(b, 'Ferrand', {
    name: 'Infogérance quatre ans',
    client: 'Coopérative du Val',
    service: 'mco',
    division: 'INF',
    text: RUN({ duration: 'Le marché est conclu pour une durée de 4 ans fermes.' }),
  });
  await analyse(b, c, id);
  const v = await price(b, c, id);
  expect(v.horizonMonths).toBe(48);
  expect(param(v, 'duree_contrat')).toMatchObject({ value: 48, status: 'dossier' });
  expect(Math.abs(v.totals.sell - (v.totals.monthly * 48 + v.totals.transition + v.totals.oneOff + (v.totals.adjustment ?? 0)))).toBeLessThan(48);
  const mute = await openText(b, 'Ferrand', {
    name: 'Infogérance sans durée',
    client: 'Coopérative du Val',
    service: 'mco',
    division: 'INF',
    text: RUN({ duration: 'Les offres sont à remettre sur la plateforme.' }),
  });
  await analyse(b, mute.c, mute.id);
  const w = await price(b, mute.c, mute.id);
  await b.db.update('affairs', mute.id, { stage: 'chiffrage' });
  expect((await refusal(mute.c.post(`/affaires/${mute.id}/chiffrages/${w.id}/soumission`, {}))).message).toMatch(/durée du contrat/i);
});
on('affiche des lignes dont la somme fait le total, au mois comme sur la durée', async (b) => {
  const c = await b.as('Vasseur'),
    versions = await b.db.q<any>(
      `select v.id, v.affair_id from estimate_versions v where exists (select 1 from estimate_lines l where l.version_id = v.id)`,
    ),
    add = (l: any[], f: (x: any) => number) => l.reduce((n, x) => n + f(x), 0);
  let monthly = 0;
  expect(versions.length).toBeGreaterThanOrEqual(2);
  for (const { id, affairId } of versions) {
    const v = await c.get<any>(`/affaires/${affairId}/chiffrages/${id}`),
      amount = (l: any) => lineAmount(l, v.horizonMonths),
      runs = v.lines.filter((l: any) => l.nature === 'recurrent');
    expect(add(v.lines, amount) + v.totals.adjustment, id).toBe(v.totals.sell);
    expect(add(v.totals.byLot, (x) => x.sell) + v.totals.adjustment, id).toBe(v.totals.sell);
    expect(v.totals.monthly, id).toBe(add(runs, (l) => lineAmount(l, 1)));
    expect(v.totals.recurring, id).toBe(v.totals.monthly * v.horizonMonths);
    monthly += v.totals.monthly;
  }
  expect(monthly, 'une redevance au moins').toBeGreaterThan(0);
});
on('ne chiffre ni ne planifie ce que le client exclut', async (b) => {
  const T = (more: string) =>
    `# Portail des usagers\n\n## 1. Exigences fonctionnelles\nLe portail doit permettre à l'usager de consulter ses demandes.\nLa solution comprend 3 environnements : recette, préproduction et production.\n${more}\n\n## 2. Modalités\nLes offres sont à remettre au plus tard le ${'vendredi 12 mars 2027'} à 12h00.\n`;
  const out =
      "Le fonctionnement hors connexion n'est pas demandé.\nLa reprise des données de l'ancien outil est exclue du marché.\nL'interface avec SAP est hors périmètre du présent marché.\nLa formation des 240 agents n'est pas à la charge du titulaire.",
    got: any[] = [];
  for (const [name, more] of [
    ['Portail simple', ''],
    ['Portail avec exclusions', out],
  ]) {
    const { id, c } = await openText(b, 'Roussel', {
      name: name!,
      client: 'Ville de Montclair',
      service: 'forfait',
      division: 'APP',
      text: T(more!),
    });
    const f = await analyse(b, c, id),
      v = await price(b, c, id);
    await to(c, id, 'contribution');
    await c.post(`/affaires/${id}/plan`, { ...RULES, mode: 'creer' });
    await b.idle();
    got.push({ f, v, t: (await c.get<any>(`/affaires/${id}/taches`)).tasks.map((x: any) => x.title) });
  }
  expect(got[1].v.totals.sell).toBe(got[0].v.totals.sell);
  expect(got[1].v.lines.map((l: any) => l.title)).toEqual(got[0].v.lines.map((l: any) => l.title));
  expect(got[1].f.filter((x: any) => x.category === 'exclusion').length).toBe(4);
  expect(got[1].t.join(' ')).not.toMatch(/SAP|reprise|formation|hors connexion/i);
  expect(got[1].v.assumptions.map((a: any) => a.text).join(' ')).toMatch(/Non compris dans le prix/);
});
on('chiffre l’exploitation d’une offre hybride sur sa durée', async (b) => {
  const { id, c } = await openText(b, 'Ferrand', {
    name: 'Refonte et exploitation',
    client: 'Régie des Eaux de Montval',
    service: 'hybride',
    division: 'INF',
    text: RUN().replace('## 2.', "## 1 bis. Exigences fonctionnelles\nLe portail doit permettre à l'abonné de consulter ses factures.\n\n## 2."),
  });
  await analyse(b, c, id);
  const v = await price(b, c, id);
  expect(v.horizonMonths).toBe(36);
  expect(v.totals.monthly).toBeGreaterThan(0);
  expect(v.lines.some((l: any) => l.nature === 'ponctuel' && /factures/i.test(l.title))).toBe(true);
  expect(v.lines.some((l: any) => l.nature === 'recurrent' && /serveurs/i.test(l.title))).toBe(true);
});
on('retient la valeur la plus exigeante quand deux documents se contredisent, et le prix la suit', async (b) => {
  const { id, c } = await openText(b, 'Ferrand', {
    name: 'Deux documents',
    client: 'Coopérative du Val',
    service: 'mco',
    division: 'INF',
    text: RUN(),
    fileName: 'CCTP.txt',
  });
  await c.upload(
    `/affaires/${id}/documents`,
    form([
      textFile(
        "# Annexe technique\n\n## 1. Inventaire\nL'infrastructure comprend 210 serveurs virtuels.\nLe volume constaté est de 480 incidents par mois.\n",
        'Annexe technique.txt',
      ),
    ]),
  );
  await b.idle();
  const f = await analyse(b, c, id);
  expect(
    f
      .filter((x) => x.category === 'contradiction')
      .map((x) => x.title)
      .sort(),
  ).toEqual(['Incidents par mois : 300 ou 480', 'Serveurs : 142 ou 210']);
  const v = await price(b, c, id);
  expect(param(v, 'serveurs').value).toBe(210);
  expect(param(v, 'incidents_mois').value).toBe(480);
});

on('garde la durée, les retraits et les intitulés d’une personne quand un volume est renseigné', async (b) => {
  const c = await b.as('Ferrand'),
    id = (await b.affair('009')).id,
    v0 = await price(b, c, id),
    url = `/affaires/${id}/chiffrages/${v0.id}`,
    read = () => c.get<any>(url),
    ask = (n: number) =>
      c.put<any>(`${url}/inducteurs`, {
        params: [{ key: 'demandes_mois', value: n, status: 'hypothese', note: 'Ratio de trois contrats comparables' }],
      });
  await c.patch(url, { horizonMonths: 48 });
  await ask(260);
  expect((await read()).horizonMonths).toBe(48);
  const onCall = (await read()).lines.find((l: any) => /astreinte/i.test(l.title));
  await c.del(`${url}/lignes/${onCall.id}`);
  await ask(270);
  expect((await read()).lines.some((l: any) => /astreinte/i.test(l.title))).toBe(false);
  const servers = (await read()).lines.find((l: any) => /surveillance des serveurs/i.test(l.title));
  await c.patch(`${url}/lignes/${servers.id}`, { title: 'Exploitation 24/7 des 142 serveurs VMware' });
  await ask(280);
  const v = await read(),
    pos = v.lines.map((l: any) => l.position);
  expect(v.lines.filter((l: any) => l.quantity === 142 && /serveurs/i.test(l.title) && /exploitation/i.test(l.title)).length).toBe(1);
  expect(new Set(pos).size).toBe(pos.length);
  // Une ligne retirée se remet telle qu'elle était, à la demande.
  expect(v.dropped.map((l: any) => l.title)).toEqual([onCall.title]);
  await c.patch(url, { restoreLines: [v.dropped[0].id] });
  const w = await read();
  expect(w.lines.find((l: any) => l.title === onCall.title)).toMatchObject({ days: onCall.days, dailyRate: onCall.dailyRate });
  expect(w.dropped).toEqual([]);
});
on(
  'n’ajoute pas le catalogue aux lignes de Claude quand un volume est renseigné',
  async (b) => {
    const c = await b.as('Ferrand'),
      id = (await b.affair('009')).id;
    await c.post(`/affaires/${id}/chiffrages`, { engine: 'claude' });
    await b.idle();
    const v = await last(c, id),
      url = `/affaires/${id}/chiffrages/${v.id}`,
      before = await c.get<any>(url);
    expect(before.lines.length).toBe(2);
    await c.put(`${url}/inducteurs`, {
      params: [{ key: 'demandes_mois', value: 260, status: 'hypothese', note: 'Ratio de trois contrats comparables' }],
    });
    const after = await c.get<any>(url);
    expect(after.lines.length).toBe(2);
    expect(after.lines.every((l: any) => l.origin === 'claude')).toBe(true);
  },
  {
    ai: new AiGateway(
      'sk-ant-test',
      false,
      fakeClaude(() => ({
        json: {
          lignes: [
            line({ nature: 'recurrent', titre: 'Exploitation des 142 serveurs', profil: 'ingenieur_systeme' }),
            line({ nature: 'recurrent', titre: 'Pilotage et comités', profil: 'responsable_service' }),
          ],
          facteurs: [],
          hypotheses: [],
        },
      })).options,
    ),
  },
);
on('ne débloque pas une ligne sans charge', async (b) => {
  const c = await b.as('Roussel'),
    id = (await b.affair('012')).id,
    v = await price(b, c, id),
    l = v.lines.find((x: any) => /incidents? attendu/i.test(x.missing ?? '')),
    url = `/affaires/${id}/chiffrages/${v.id}`;
  await c.patch(`${url}/lignes/${l.id}`, { quantity: 40 });
  expect((await c.get<any>(url)).lines.find((x: any) => x.id === l.id).missing).toBe(l.missing);
  await c.patch(`${url}/lignes/${l.id}`, { lowDays: 10, baseDays: 12, highDays: 16 });
  expect((await c.get<any>(url)).lines.find((x: any) => x.id === l.id).missing).toBeNull();
});

const rowOf = (d: SheetData, k: string) => {
    const head = d.rows.findIndex((r) => r.includes('Réf.') && r.includes('Activité')),
      col = d.rows[head]!.indexOf(k);
    return { head, col };
  },
  detail = (s: SheetData[]) => s.find((x) => x.name === 'Détail')!,
  send = async (c: Client, url: string, s: SheetData[]) => {
    const f = new FormData();
    f.append(
      'fichier',
      new File(
        [
          (await writeWorkbook(
            s.map((x) => ({ name: x.name, widths: [], rows: x.rows })),
            { title: 'x', author: 't' },
          )) as BlobPart,
        ],
        'retour.xlsx',
      ),
    );
    return c.upload<any>(`${url}/import`, f);
  };
on('reprend du classeur la durée et le profil, et le dit', async (b) => {
  const c = await b.as('Ferrand'),
    chief = await b.as('Delattre'),
    id = (await b.affair('009')).id,
    v = await price(b, c, id),
    url = `/affaires/${id}/chiffrages/${v.id}`,
    sheets = async () => readWorkbook((await c.bytes(`${url}/export`)).bytes);
  let s = await sheets();
  const months = s.find((x) => x.name === 'Synthèse')!.rows.find((r) => r[0] === 'Durée du service (mois)')!;
  months[1] = 48;
  const r = await send(c, url, s);
  expect(r.warnings.join(' ')).toMatch(/36 mois remplacés par 48 mois/);
  expect((await c.get<any>(`/affaires/${id}/chiffrages/${r.id}`)).horizonMonths).toBe(48);
  s = await sheets();
  const d = detail(s),
    row = d.rows.find((x) => x[rowOf(d, 'Activité').col] === 'Pilotage du service et comités')!,
    old = row[rowOf(d, 'TJM').col];
  row[rowOf(d, 'Profil').col] = 'Directeur de projet';
  row[rowOf(d, 'Séniorité').col] = 'Expert';
  const q = await send(c, url, s),
    l = (await chief.get<any>(`/affaires/${id}/chiffrages/${q.id}`)).lines.find((x: any) => x.title === 'Pilotage du service et comités');
  expect(q.warnings.join(' ')).toMatch(/profil a changé/);
  expect(l.dailyRate).toBeGreaterThan(old as number);
  expect(l.dailyRate).toBeGreaterThan(l.dailyCost);
});
on('écrit dans le classeur le coût de la provision, et « Non calculable » quand un coût manque', async (b) => {
  const c = await b.as('Ferrand'),
    chief = await b.as('Delattre'),
    id = (await b.affair('009')).id,
    v = await price(b, c, id),
    url = `/affaires/${id}/chiffrages/${v.id}`;
  await c.put(`${url}/inducteurs`, {
    params: [{ key: 'demandes_mois', value: 260, status: 'hypothese', note: 'Ratio de trois contrats comparables' }],
  });
  await c.patch(url, { adjustment: { mode: 'p80', reason: 'Documentation incomplète, prix calé sur un niveau prudent' } });
  const t = (await chief.get<any>(url)).totals,
    s = await readWorkbook((await chief.bytes(`${url}/export`)).bytes),
    all = s.flatMap((x) => x.rows),
    cost = all.find((r) => /^Coût de revient/.test(String(r[0] ?? '')))!,
    provision = all.find((r) => /co[uû]t de la provision/i.test(r.map(String).join(' ')))!;
  expect(provision, 'le coût de la provision a sa ligne').toBeTruthy();
  expect(Math.abs((cost.find((x) => typeof x === 'number') as number) - t.cost)).toBeLessThan(3);
  const k = await b.as('Kessler'),
    r = (await b.affair('013')).id,
    w = await price(b, k, r),
    book = await readWorkbook((await chief.bytes(`/affaires/${r}/chiffrages/${w.id}/export`)).bytes);
  expect(
    book
      .flatMap((x) => x.rows)
      .flat()
      .some((x) => /^Non calculable/.test(String(x))),
  ).toBe(true);
});

on('compare toute correction à la dernière version passée par le circuit', async (b) => {
  const c = await b.as('Roussel'),
    id = (await b.affair('010')).id,
    url = `/affaires/${id}/chiffrages`;
  await approve(b, id);
  let v = await last(c, id);
  const start = v.totals.sell,
    seen: string[] = [];
  for (let i = 0; i < 3; i++) {
    v = await copy(c, id, v.id);
    const d = await c.get<any>(`${url}/${v.id}`),
      l = d.lines.filter((x: any) => x.dailyRate && x.nature === 'ponctuel').sort((x: any, y: any) => y.days - x.days)[0],
      more = (d.totals.sell * 0.03) / l.dailyRate / (1 + l.factorPct / 100);
    await c.patch(`${url}/${v.id}/lignes/${l.id}`, { lowDays: l.lowDays + more, baseDays: l.baseDays + more, highDays: l.highDays + more });
    seen.push(
      await c.post(`${url}/${v.id}/adoption`, { reason: 'Charge complétée après relecture.' }).then(
        () => 'adoptée',
        (e: any) => e.message,
      ),
    );
    v = await last(c, id);
  }
  expect(seen[0]).toBe('adoptée');
  expect(seen[1]).toMatch(/nouvelle validation est nécessaire/);
  const inForce = (await c.get<any[]>(url)).find((x) => x.status === 'approuve');
  expect(inForce.totals.sell / start).toBeLessThan(1.05);
});
on('donne la même marge à une provision en montant et à la même provision en P80', async (b) => {
  const c = await b.as('Roussel'),
    chief = await b.as('Marchetti'),
    id = (await b.affair('010')).id,
    url = `/affaires/${id}/chiffrages`;
  await approve(b, id);
  const v = await copy(c, id, (await last(c, id)).id),
    t1 = (await chief.get<any>(`${url}/${v.id}`)).totals;
  await c.patch(`${url}/${v.id}`, { adjustment: { mode: 'montant', amount: t1.adjustment, days: 0, reason: 'Même provision, saisie en montant' } });
  const t2 = (await chief.get<any>(`${url}/${v.id}`)).totals;
  expect(t1.adjustment).toBeGreaterThan(0);
  expect(t2.sell).toBe(t1.sell);
  expect(Math.abs(t2.marginRate - t1.marginRate)).toBeLessThan(0.002);
});
on('n’engage qu’une version de prix à la fois', async (b) => {
  const c = await b.as('Roussel'),
    id = (await b.affair('010')).id,
    url = `/affaires/${id}/chiffrages`,
    v2 = await copy(c, id, (await last(c, id)).id);
  expect((await refusal(c.post(`${url}/${v2.id}/soumission`, {}))).message).toMatch(/déjà en validation/);
});

let free!: () => void;
const gate = new Promise<void>((r) => {
    free = r;
  }),
  slow = fakeClaude(() => ({ json: { lignes: [line()], facteurs: [], hypotheses: [] } })),
  real = slow.options.fetch;
let called = false;
on(
  'ne réécrit jamais une version figée pendant que Claude calculait',
  async (b) => {
    const c = await b.as('Roussel'),
      id = (await b.affair('010')).id,
      url = `/affaires/${id}/chiffrages`;
    await approve(b, id);
    const v2 = await copy(c, id, (await last(c, id)).id),
      before = await c.get<any>(`${url}/${v2.id}`);
    try {
      await c.post(url, { engine: 'claude', versionId: v2.id });
      for (let i = 0; i < 100 && !called; i++) await new Promise((r) => setTimeout(r, 30));
      expect(called).toBe(true);
      expect((await refusal(c.post(`${url}/${v2.id}/soumission`, {}))).message).toMatch(/calcul est en cours/);
      // Le verrou de soumission contourné, la réécriture reste impossible : le résultat ouvre une nouvelle version.
      await b.db.update('estimate_versions', v2.id, { status: 'approuve', approvedAt: new Date().toISOString() });
    } finally {
      free();
    }
    await b.idle();
    const after = await c.get<any>(`${url}/${v2.id}`);
    expect(after.status).toBe('approuve');
    expect(after.lines.length).toBe(before.lines.length);
    expect(after.totals.sell).toBe(before.totals.sell);
    expect((await last(c, id)).version).toBe(v2.version + 1);
  },
  {
    ai: new AiGateway('sk-ant-test', false, {
      ...slow.options,
      fetch: (async (u: any, i: any) => {
        called = true;
        await gate;
        return real(u, i);
      }) as any,
    }),
  },
);

on('fige le prix et la proposition une fois l’offre remise', async (b) => {
  const c = await b.as('Ferrand'),
    id = (await b.affair('009')).id,
    url = `/affaires/${id}/chiffrages`,
    deck = (await c.get<any>(`/affaires/${id}/propositions`)).decks[0];
  await c.post(`/affaires/${id}/propositions/${deck.id}/soumission`);
  await approve(b, id);
  await to(c, id, 'remise');
  await c.post(`/affaires/${id}/remise`, { at: new Date().toISOString(), channel: 'Plateforme de dématérialisation' });
  await to(c, id, 'resultat');
  const v = (await c.get<any[]>(url)).find((x) => x.status === 'approuve'),
    w = await copy(c, id, v.id);
  expect((await refusal(c.post(`${url}/${w.id}/adoption`, { reason: 'Correction après envoi au client.' }))).status).toBe(409);
  const sent = await c.get<any>(`/affaires/${id}/propositions/${deck.id}`);
  expect(sent.status).toBe('valide');
  expect((await refusal(c.patch(`/affaires/${id}/propositions/${deck.id}/diapositives/${sent.slides[1].id}`, { title: 'Titre revu' }))).status).toBe(
    409,
  );
});
on(
  'ne présente jamais une hypothèse comme une exigence, ni dans le prix ni dans le plan',
  async (b) => {
    const { id, c } = await openText(b, 'Roussel', {
      name: 'Portail',
      client: 'Ville de Montclair',
      service: 'forfait',
      division: 'APP',
      text: `# Portail\n\n## 1. Exigences\nLe portail doit permettre à l'usager de consulter ses demandes.\n\n## 2. Modalités\nLes offres sont à remettre au plus tard le ${biz(40)} à 12h00.\n`,
    });
    await c.post(`/affaires/${id}/decision`, { decision: 'go', reason: 'Périmètre maîtrisé.' });
    await to(c, id, 'analyse');
    await c.post(`/affaires/${id}/analyses`, { engine: 'claude' });
    await b.idle();
    const f = await c.get<any[]>(`/affaires/${id}/constats`);
    expect(f.find((x) => x.nature === 'hypothese').obligation).toBe('information');
    expect(
      (
        await refusal(
          c.post(`/affaires/${id}/constats`, {
            category: 'fonctionnel',
            nature: 'hypothese',
            obligation: 'obligatoire',
            title: 'Signature électronique',
            statement: 'Nous supposons que la signature électronique sera demandée.',
            priority: 'P1',
          }),
        )
      ).status,
    ).toBe(400);
    await c.post(`/affaires/${id}/constats/revue`, { ids: f.map((x) => x.id), status: 'accepte' });
    const v = await price(b, c, id);
    expect(v.lines.map((l: any) => l.title).join(' ')).not.toMatch(/mobile|recommandation/i);
    expect(v.assumptions.some((a: any) => /à confirmer et sans ligne de prix/.test(a.text) && /mobile/i.test(a.text))).toBe(true);
  },
  {
    ai: new AiGateway(
      'sk-ant-test',
      false,
      fakeClaude((body) =>
        /analyses un dossier/.test(body.system[0].text)
          ? {
              json: {
                synthese: [],
                constats: [
                  {
                    categorie: 'fonctionnel',
                    nature: 'fait',
                    obligation: 'obligatoire',
                    titre: 'Consulter ses demandes',
                    enonce: 'L’usager consulte ses demandes.',
                    priorite: 'P2',
                    poids: null,
                    passage: 'p2',
                    extrait: "Le portail doit permettre à l'usager de consulter ses demandes.",
                    confiance: 'haute',
                    question: null,
                  },
                  {
                    categorie: 'fonctionnel',
                    nature: 'hypothese',
                    obligation: 'obligatoire',
                    titre: 'Application mobile hors connexion',
                    enonce: 'Les agents auront probablement besoin d’une application mobile fonctionnant hors connexion.',
                    priorite: 'P2',
                    poids: null,
                    passage: null,
                    extrait: null,
                    confiance: 'moyenne',
                    question: null,
                  },
                ],
              },
            }
          : { json: { avis: [] } },
      ).options,
    ),
  },
);
on('exporte un chiffrage repris sans son détail avec ses montants, sans formule qui les remettrait à zéro', async (b) => {
  const [bare] = await b.db.q<any>(
      'select v.id, v.affair_id, v.totals from estimate_versions v where not exists (select 1 from estimate_lines l where l.version_id = v.id) order by v.id limit 1',
    ),
    c = await b.as('Garnier'),
    { bytes } = await c.bytes(`/affaires/${bare.affairId}/chiffrages/${bare.id}/export`);
  const zip = await openZip(bytes),
    xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
  expect(xml).toContain('<f>SUM(B5:B8)</f>');
  expect(xml).not.toMatch(/<f>[^<]*Détail/);
  const total = (await readWorkbook(bytes))[0]!.rows.find((r) => r[0] === 'Total hors taxes')![1];
  expect(total).toBe(bare.totals.sell);
  expect(total).toBeGreaterThan(0);
});
