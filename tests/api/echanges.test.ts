/** Imports et exports : tous les formats, contrôles ligne à ligne, doublons, droits, et aller-retour d'un fichier produit ici. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import { IMPORTS, type ImportKind } from '../../src/shared/imports.ts';
import { EXPORTS } from '../../src/shared/exports.ts';
import { reportDocx, type Report } from '../../src/engine/report.ts';
import { readTables } from '../../src/engine/tabular.ts';
import { readWorkbook, writeWorkbook } from '../../src/engine/xlsx.ts';
import { parseDocument } from '../../src/engine/documents/parse.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, admin: Client, boss: Client, cloud: Client, sales: Client;
beforeAll(async () => {
  b = await bench();
  admin = await b.as('Noël');
  boss = await b.as('Vasseur');
  cloud = await b.as('Lacaze');
  sales = await b.as('Roussel');
});
afterAll(() => b.close());
const send = (
  c: Client,
  nature: ImportKind,
  name: string,
  content: string | Uint8Array,
  more: Record<string, string> = {},
  pieces: File[] = [],
): Promise<any> => {
  const f = new FormData();
  f.set('nature', nature);
  f.set('fichier', new File([content as BlobPart], name));
  for (const [k, v] of Object.entries(more)) f.set(k, v);
  for (const p of pieces) f.append('pieces', p);
  return c.post('/imports', f);
};
const bytesOf = async (who: string, path: string) => {
  const u = b.people.find((p) => p.lastName === who),
    r = await b.api.request('http://adjugo.local/api/session/demonstration', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: u.id }),
    }),
    token = r.headers.get('set-cookie')!.match(/adjugo_session=([^;]+)/)![1]!,
    x = await b.api.request(`http://adjugo.local/api${path}`, { headers: { cookie: `adjugo_session=${token}` } });
  return { status: x.status, type: x.headers.get('content-type'), bytes: new Uint8Array(await x.arrayBuffer()) };
};

describe('imports', () => {
  it('reconnaît les colonnes sous d’autres noms, signale chaque erreur et n’écrit que les lignes valides', async () => {
    const csv =
      'Technologie;Famille;Pôle;Commentaire\r\nTemporal;Orchestration;Cloud et infrastructure;"Moteur de workflows ; durable"\r\nKubernetes;Conteneurs;;déjà là\r\ntemporal;Doublon;;\r\nVault;Sécurité;Activité inconnue;\r\n;Sans nom;;\r\n';
    const r = await send(admin, 'competences', 'referentiel.csv', csv);
    expect(r.mapping).toEqual({ name: 0, category: 1, activity: 2, description: 3 });
    expect(r.review.counts).toEqual({ nouvelle: 1, existante: 1, doublon: 1, erreur: 2 });
    expect(r.review.lines.filter((l: any) => l.state === 'erreur').map((l: any) => [l.line, l.messages[0]])).toEqual([
      [5, 'Activité « Activité inconnue » introuvable'],
      [6, 'Compétence : valeur absente'],
    ]);
    expect(await b.db.one(`select 1 from skills where name = 'Temporal'`)).toBeUndefined();
    const done = await admin.post<any>(`/imports/${r.id}/application`, { duplicates: 'completer' });
    expect(done).toMatchObject({ created: 1, updated: 1, ignored: 1, failed: 2 });
    expect(await b.db.one(`select category, description from skills where name = 'Temporal'`)).toEqual({
      category: 'Orchestration',
      description: 'Moteur de workflows ; durable',
    });
    expect((await b.db.one<any>(`select description from skills where name = 'Kubernetes'`))!.description).toBe('déjà là');
    expect((await refusal(admin.post(`/imports/${r.id}/application`, {}))).status).toBe(409);
    const [sheet] = await readWorkbook((await bytesOf('Noël', `/imports/${r.id}/rejets`)).bytes);
    expect(sheet!.rows.map((x) => x[0])).toEqual(['Ligne', 4, 5, 6]);
  });
  it('lit un CSV d’un ancien tableur, et laisse désigner une colonne non reconnue', async () => {
    const latin = Uint8Array.from('Soci\xe9t\xe9,Activit\xe9 principale,Ville\n"Verrerie du Lac, SA",Industrie,Annecy\n', (c) => c.charCodeAt(0)),
      r = await send(sales, 'clients', 'clients.csv', latin);
    expect(r.review.lines[0]).toMatchObject({ state: 'nouvelle', label: 'Verrerie du Lac, SA' });
    const odd = await send(sales, 'clients', 'x.csv', 'Dénomination;Ville\nScierie Brun;Gap\n');
    expect(odd.review.missing).toEqual(['Nom']);
    expect((await refusal(sales.post(`/imports/${odd.id}/application`, {}))).status).toBe(400);
    const fixed = await sales.put<any>(`/imports/${odd.id}/correspondance`, { mapping: { ...odd.mapping, name: 0 } });
    expect(fixed.review).toMatchObject({ missing: [], ready: 1 });
    expect(await sales.post(`/imports/${odd.id}/application`, {})).toMatchObject({ created: 1 });
    expect(await b.db.one(`select city from clients where name = 'Scierie Brun'`)).toEqual({ city: 'Gap' });
  });
  it('fournit un modèle que l’application relit sans retouche, pour chaque nature', async () => {
    for (const kind of Object.keys(IMPORTS) as ImportKind[]) {
      const t = await bytesOf('Noël', `/imports/modeles/${kind}`),
        [sheet] = await readWorkbook(t.bytes);
      expect(sheet!.rows[0], kind).toEqual(IMPORTS[kind].columns.map((c) => c.label));
      const who = kind === 'consultants' ? cloud : ['plan', 'offres', 'historique'].includes(kind) ? boss : admin,
        a = await b.affair('012'),
        r = await send(who, kind, `${kind}.xlsx`, t.bytes, kind === 'plan' ? { affaire: a.id } : {});
      expect(Object.keys(r.mapping).sort(), kind).toEqual(IMPORTS[kind].columns.map((c) => c.key).sort());
      // Seules des références propres à l'exemple peuvent manquer : une activité, un compte, un rôle.
      for (const l of r.review.lines)
        for (const m of l.messages) expect(m, kind).toMatch(/introuvable|sera créée|brouillon|licence|absent des pièces|Sans montant/);
    }
  });
  it('rattache le PDF de chaque offre et garde en brouillon celles qui n’en ont pas', async () => {
    const pdf = (await bytesOf('Vasseur', '/exports/offres?format=pdf')).bytes,
      csv =
        'Nom;Activité;Description;Compétences;PDF\nSupervision managée;Cloud et infrastructure;Supervision de bout en bout;Grafana ; Prometheus;supervision.pdf\nSauvegarde managée;Cloud et infrastructure;Sauvegardes testées;;\n'.replace(
          'Grafana ; Prometheus',
          '"Grafana ; Prometheus"',
        );
    const r = await send(cloud, 'offres', 'offres.csv', csv, {}, [new File([pdf as BlobPart], 'Supervision.pdf', { type: 'application/pdf' })]);
    expect(r.attachments).toEqual(['Supervision.pdf']);
    expect(await cloud.post(`/imports/${r.id}/application`, {})).toMatchObject({ created: 2, failed: 0 });
    const rows = await b.db.q<any>(
      `select v.name, v.status, v.pdf_name, v.skills from offer_versions v where v.name like '%managée' and v.name like 'S%' order by v.name desc`,
    );
    expect(rows).toEqual([
      { name: 'Supervision managée', status: 'brouillon', pdfName: 'Supervision.pdf', skills: ['Grafana', 'Prometheus'] },
      { name: 'Sauvegarde managée', status: 'brouillon', pdfName: null, skills: [] },
    ]);
    const other = await send(cloud, 'offres', 'autre.csv', 'Nom;Activité\nOffre d’ailleurs;AMOA et conseil\n');
    expect(await cloud.post(`/imports/${other.id}/application`, {}).catch((e: any) => ({ failed: e.status }))).toMatchObject({
      failed: expect.any(Number),
    });
    expect(await b.db.one(`select 1 from offer_versions where name = 'Offre d’ailleurs'`)).toBeUndefined();
  });
  it('nourrit la prévision avec les consultations passées, dates et montants à la française', async () => {
    const before = (await boss.get<any>('/previsions/qualite')).sample,
      csv =
        'Affaire;Client;Statut;CA;Prestation;Date de décision;Date de remise\nSupervision réseau;Ville de Tournelles;Closed Won;1 250 000 €;Infogérance;15/03/2026;20/02/2026\nRefonte intranet;Mutuelle Concordance;perdu;80k;Forfait;2026-04-02;2026-05-01\n';
    const r = await send(boss, 'historique', 'passé.csv', csv);
    expect(r.review.counts).toMatchObject({ nouvelle: 1, erreur: 1 });
    expect(r.review.lines.find((l: any) => l.state === 'erreur').messages).toEqual(['La décision précède la remise']);
    await boss.post(`/imports/${r.id}/application`, {});
    expect(await b.db.one(`select outcome, amount, service_type, decided_on from past_deals where label = 'Supervision réseau'`)).toEqual({
      outcome: 'gagnee',
      amount: 1_250_000,
      serviceType: 'mco',
      decidedOn: '2026-03-15',
    });
    expect((await boss.get<any>('/previsions/qualite')).sample).toBe(before + 1);
  });
  it('reprend un plan de travail depuis un tableau Word, dans une affaire visible seulement', async () => {
    const a = await b.affair('012'),
      doc: Report = {
        title: 'Plan',
        firm: 'x',
        author: 'x',
        date: '2026-12-24',
        blocks: [
          { t: 'p', text: 'Plan proposé' },
          {
            t: 'table',
            head: ['Titre', 'Assigné à', 'Date limite', 'Importance'],
            rows: [
              ['Relire les annexes', 'sarah.leclerc@orvelane.exemple', '12/01/2027', 'Haute'],
              ['Préparer la soutenance', 'personne@ailleurs.exemple', '14/01/2027', 'Normale'],
            ],
          },
        ],
      },
      docx = await reportDocx(doc);
    expect((await readTables('plan.docx', docx))[0]!.rows).toHaveLength(3);
    const r = await send(sales, 'plan', 'plan.docx', docx, { affaire: a.id });
    expect(r.review.counts).toMatchObject({ nouvelle: 1, erreur: 1 });
    expect(await sales.post(`/imports/${r.id}/application`, {})).toMatchObject({ created: 1 });
    expect(await b.db.one(`select priority, due_on, rationale from tasks where affair_id = $1 and title = 'Relire les annexes'`, [a.id])).toEqual({
      priority: 'P2',
      dueOn: '2027-01-12',
      rationale: 'Reprise du plan « plan.docx »',
    });
    const hidden = (await b.db.one<any>(`select id from affairs where confidentiality = 'restreinte' limit 1`))!;
    expect((await refusal(send(sales, 'plan', 'plan.docx', docx, { affaire: hidden.id }))).status).toBe(404);
  });
  it('explique pourquoi un fichier ne convient pas, et suit les droits de la donnée visée', async () => {
    const pdf = (await bytesOf('Vasseur', '/exports/portefeuille?format=pdf')).bytes;
    expect((await refusal(send(admin, 'clients', 'liste.pdf', pdf))).message).toContain('structure d’un tableau');
    expect((await refusal(send(admin, 'clients', 'vide.csv', 'Couleur;Forme\nbleu;rond\n'))).message).toContain('Aucune colonne attendue');
    expect((await refusal(send(admin, 'clients', 'faux.xlsx', 'pas un classeur'))).status).toBe(400);
    const hand = await b.as('Leclerc');
    expect((await refusal(send(hand, 'collaborateurs', 'c.csv', 'Prénom;Nom\nA;B\n'))).status).toBe(403);
    const mine = await send(admin, 'clients', 'a.csv', 'Nom\nTest de droits\n');
    expect((await refusal(hand.get(`/imports/${mine.id}`))).status).toBe(403);
  });
  it('ouvre des comptes sans licence par défaut, avec une invitation', async () => {
    const r = await send(
      admin,
      'collaborateurs',
      'equipe.xlsx',
      await writeWorkbook(
        [
          {
            name: 'Équipe',
            widths: [10],
            rows: [
              ['Prénom', 'Nom', 'Email', 'Poste', 'Rôle', 'Activité'],
              ['Lina', 'Morel', 'lina.morel@orvelane.exemple', 'Développeuse', 'Contributeur', 'Développement logiciel'],
              ['Marc', 'Delattre', 'marc.delattre@orvelane.exemple', 'Directeur', 'Directeur de division', null],
            ],
          },
        ],
        { title: 'x', author: 'x' },
      ),
    );
    expect(r.review.counts).toMatchObject({ nouvelle: 1, existante: 1 });
    await admin.post(`/imports/${r.id}/application`, {});
    expect(await b.db.one(`select licensed, password_hash, job_title from users where email = 'lina.morel@orvelane.exemple'`)).toEqual({
      licensed: false,
      passwordHash: null,
      jobTitle: 'Développeuse',
    });
    expect(await b.db.one(`select kind from outbox where recipient = 'lina.morel@orvelane.exemple'`)).toEqual({ kind: 'invitation' });
  });
  it('découpe une réponse passée en parties à relire', async () => {
    const body =
        'Nous assurons la reprise du service en trois étapes, avec un responsable de transition, un plan de transfert des connaissances et un point hebdomadaire jusqu’à la réception. Chaque étape a sa recette.',
      docx = await reportDocx({
        title: 'Mémoire',
        firm: 'x',
        author: 'x',
        date: '2026-01-01',
        blocks: [
          { t: 'h1', text: 'Transition du service' },
          { t: 'p', text: body },
          { t: 'h1', text: 'Court' },
          { t: 'p', text: 'Trop bref.' },
        ],
      }),
      f = new FormData();
    f.append('fichiers', new File([docx as BlobPart], 'memoire-2025.docx'));
    expect(await boss.post<any>('/connaissance/documents', f)).toMatchObject([{ created: 1 }]);
    expect(await b.db.one(`select title, status, source_label from knowledge where source_label like 'Document,%'`)).toEqual({
      title: 'Transition du service',
      status: 'propose',
      sourceLabel: 'Document, memoire-2025.docx',
    });
  });
});

describe('exports', () => {
  it('produit chaque document dans chacun de ses formats, lisible par un autre outil', async () => {
    const a = await b.affair('012');
    for (const [key, d] of Object.entries(EXPORTS))
      for (const f of d.formats) {
        const who = key === 'equipe' ? 'Lacaze' : 'Vasseur',
          r = await bytesOf(who, `${d.affair ? `/affaires/${a.id}/rapports` : '/exports'}/${key}?format=${f}`),
          name = `${key}.${f}`;
        expect(r.status, name).toBe(200);
        expect(r.bytes.length, name).toBeGreaterThan(60);
        if (f === 'csv') expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(r.bytes).startsWith('\ufeff'), name).toBe(true);
        else if (f === 'xlsx') expect((await readWorkbook(r.bytes)).length, name).toBeGreaterThan(0);
        else {
          const read = (await parseDocument(name, r.bytes)).passages.map((x) => x.text);
          expect(read.length, name).toBeGreaterThan(0);
          // Devant un auditoire : ni numéro interne, ni phrase coupée.
          if (f === 'pptx')
            for (const x of read) {
              expect(x, name).not.toMatch(/\bAFF-\d{4}-\d{3}|(?:^|[\s(;])[CT]\d{2,3}(?=[,\s;:)]|$)/);
              expect(x, name).not.toMatch(/…(?:$|\n)/);
            }
        }
      }
  });
  it('refuse un format non prévu, un document inconnu et un profil sans droit', async () => {
    expect((await bytesOf('Vasseur', '/exports/historique?format=pdf')).status).toBe(400);
    expect((await bytesOf('Vasseur', '/exports/inconnu')).status).toBe(404);
    expect((await bytesOf('Leclerc', '/exports/direction')).status).toBe(403);
    expect((await bytesOf('Leclerc', '/exports/portefeuille')).status).toBe(403);
    const a = await b.affair('012');
    expect((await bytesOf('Leclerc', `/affaires/${a.id}/rapports/analyse`)).status).toBe(403);
  });
  it('n’écrit pas un tarif que la personne ne voit pas, ni une formule venue d’un champ libre', async () => {
    const text = async (who: string) => new TextDecoder().decode((await bytesOf(who, '/exports/consultants?format=csv')).bytes);
    expect(await text('Vasseur')).toContain('TJM');
    const role = await b.db.one<any>(`select r.id from roles r where r.key = 'responsable_activite'`);
    await b.db.q(`update roles set permissions = array_remove(permissions, 'staffing.tjm.voir') where id = $1`, [role!.id]);
    expect(await text('Lacaze')).not.toContain('TJM');
    await b.db.q(`insert into clients (id, name) values ('cli_formule', '=HYPERLINK("https://pirate.exemple")')`);
    expect(new TextDecoder().decode((await bytesOf('Vasseur', '/exports/clients?format=csv')).bytes)).toContain(
      `"'=HYPERLINK(""https://pirate.exemple"")"`,
    );
  });
});
