/** Une affaire restreinte ne se devine nulle part, et un contributeur ne lit aucun montant : toutes les routes de lecture sont appelées, compte par compte. */
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUTES } from '../../src/api/app.ts';
import type { Client } from '../../src/api/client.ts';
import { addDays, today } from '../../src/shared/dates.ts';
import { EXPORTS } from '../../src/shared/exports.ts';
import { bench, type Bench } from '../banc.ts';

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b?.close());
const raw = (u: Client, path: string): Promise<Response> => (u as any).raw('GET', path);
/** Le texte d'une réponse, documents bureautiques compris. */
async function text(r: Response): Promise<string> {
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (!/openxmlformats|zip/.test(r.headers.get('content-type') ?? '')) return new TextDecoder().decode(bytes);
  const z = await JSZip.loadAsync(bytes);
  return (
    await Promise.all(
      Object.values(z.files)
        .filter((f) => /\.xml$/.test(f.name))
        .map((f) => f.async('string')),
    )
  )
    .join('\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
const around = `du=${addDays(today(), -60)}&au=${addDays(today(), 59)}`,
  reads = ROUTES.filter((r) => r.method === 'GET' && !r.external && !/plateforme|sso|sauvegarde/.test(r.path)).map((r) => r.path);
/** Paramètres sans lesquels une route refuse la lecture, ou ne montre pas tout. */
const VARIANTS: Record<string, string[]> = {
  '/calendrier': [`?${around}`],
  '/calendrier/fichier': [`?${around}`],
  '/contributions': ['?vue=miennes', '?vue=activite', '?vue=suivies', '?vue=toutes'],
  '/affaires': ['?etat=toutes'],
  '/pilotage': ['?vue=personnel', '?vue=activite', '?vue=division', '?vue=global'],
  '/validations': ['', '?vue=toutes', '?vue=decidees'],
};
const lists = reads.filter((p) => !p.includes(':')).flatMap((p) => (VARIANTS[p] ?? ['']).map((q) => p + q)),
  exported = Object.keys(EXPORTS).flatMap((k) => ['csv', 'xlsx'].map((f) => `/exports/${k}?format=${f}`));

describe('affaire devenue restreinte', () => {
  it('disparaît des listes, des avis, du journal, des travaux et des fichiers de qui n’y est pas lié', async () => {
    const boss = await b.as('Vasseur'),
      admin = await b.as('Noël'),
      a = (await b.db.one<any>(
        `select a.*, (select count(*) from tasks t where t.affair_id = a.id) as n from affairs a where a.confidentiality = 'standard' order by n desc limit 1`,
      ))!,
      at = { affairId: a.id };
    // Chaque trace que l'application sait laisser, avec le nom ou la référence dedans.
    await b.db.insert('jobs', {
      id: 'tra_secret',
      type: 'analyse',
      ...at,
      status: 'echec',
      step: `Lecture de ${a.name}`,
      error: `${a.reference} : pièce illisible`,
    });
    await b.db.insert('ai_calls', { id: 'app_secret', ...at, purpose: 'extraction', model: 'm', promptVersion: '1', status: 'ok' });
    await b.db.insert('connections', { id: 'cnx_secret', kind: 'webhook', name: 'Essai', status: 'operationnelle' });
    await b.db.insert('connection_runs', {
      id: 'syn_secret',
      connectionId: 'cnx_secret',
      task: 'plan',
      status: 'terminee',
      lines: [
        { ok: true, text: `${a.reference}, ${a.name} : à jour` },
        { ok: true, text: 'Rien d’autre' },
      ],
    });
    await b.db.insert('deliveries', {
      id: 'liv_secret',
      connectionId: 'cnx_secret',
      event: 'affaire.etape',
      ...at,
      payload: { resume: `${a.name} avance` },
      status: 'livree',
    });
    await b.db.insert('imports', { id: 'imp_secret', kind: 'plan', ...at, fileName: `${a.name}.xlsx`, status: 'importe' });
    await b.db.insert('intake', {
      id: 'rec_secret',
      source: 'courriel',
      externalId: 'x1',
      title: a.name,
      status: 'convertie',
      ...at,
      files: [{ key: 'absente', name: `${a.name}.pdf`, type: 'application/pdf', size: 1 }],
    });
    await boss.patch(`/affaires/${a.id}`, { confidentiality: 'restreinte' });
    await b.idle();

    const words = [a.id, a.reference, a.name, a.consultationRef].filter(Boolean) as string[],
      leaks: string[] = [];
    let outside = 0,
      calls = 0;
    for (const p of b.people) {
      const u = await b.as(p.lastName);
      if ((await raw(u, `/affaires/${a.id}`)).status === 200) continue;
      outside++;
      const extra = [
        ...exported,
        ...words.slice(1).map((w) => `/recherche?q=${encodeURIComponent(w)}`),
        '/connecteurs/cnx_secret/historique',
        '/receptions/rec_secret/fichiers/0',
        `/admin/journal?q=${encodeURIComponent(a.name.slice(0, 24))}`,
        `/admin/journal?affaire=${a.id}`,
        '/admin/journal?limite=500',
        ...b.people.slice(0, 6).map((x) => `/admin/utilisateurs/${x.id}/donnees`),
        ...reads.filter((x) => (x.match(/:/g) ?? []).length === 1 && x.startsWith('/affaires/:affairId')).map((x) => x.replace(':affairId', a.id)),
      ];
      for (const path of [...lists, ...extra]) {
        calls++;
        const r = await raw(u, path);
        if (!r.ok) continue;
        const t = await text(r),
          hit = words.find((w) => t.includes(w));
        if (hit || (path.includes(a.id) && t !== '[]')) leaks.push(`${p.lastName} lit « ${hit ?? r.status} » sur ${path}`);
      }
      const me = await u.get<any>('/moi'),
        notes = await u.get<any[]>('/notifications');
      expect(me.counters.unread, p.lastName).toBeGreaterThanOrEqual(notes.filter((n) => !n.readAt).length);
    }
    expect(leaks).toEqual([]);
    expect(outside).toBeGreaterThan(8);
    expect(calls).toBeGreaterThan(1500);

    // La trace, elle, reste : une ligne tue garde son auteur, sa date et son empreinte, et la chaîne se vérifie toujours.
    const log = await admin.get<any[]>('/admin/journal?limite=500'),
      hidden = log.filter((l) => l.summary === 'Affaire à diffusion restreinte');
    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden[0]).toMatchObject({ reference: null, affairId: null, hash: expect.any(String), actorLabel: expect.any(String) });
    expect((await admin.get<any>('/admin/journal/integrite')).valid).toBe(true);
    expect((await admin.get<any[]>('/admin/travaux')).find((j) => j.id === 'tra_secret')).toMatchObject({
      reference: null,
      step: 'Affaire à diffusion restreinte',
      status: 'echec',
    });
    const past = await admin.get<any>('/connecteurs/cnx_secret/historique');
    expect(past.runs[0].lines.map((l: any) => l.text)).toEqual(['Affaire à diffusion restreinte', 'Rien d’autre']);
    // Qui la porte ou peut voir les affaires restreintes la retrouve partout.
    expect((await boss.get<any[]>('/affaires?etat=toutes')).some((x) => x.id === a.id)).toBe(true);
  }, 400_000);
  it('ne laisse à la supervision des agents que les missions ouvertes à la personne, et compte les autres', async () => {
    for (const who of ['Marchetti', 'Delattre', 'Aumont', 'Noël']) {
      const u = await b.as(who),
        mine = new Set((await u.get<any[]>('/affaires?etat=toutes')).map((a) => a.id)),
        s = await u.get<any>('/agents/supervision?jours=365');
      expect(
        s.runs.filter((r: any) => r.affairId && !mine.has(r.affairId)),
        who,
      ).toEqual([]);
      expect(s.runs.length + s.elsewhere, who).toBe(s.agents.reduce((n: number, x: any) => n + x.runs, 0));
    }
  });
});

describe('montants', () => {
  it('un contributeur n’en lit aucun, budget du client compris, sur les affaires où il travaille', async () => {
    // Montants rendus uniques : une coïncidence avec un compteur ou une heure est impossible.
    let n = 731_000;
    const secrets = new Map<string, string>(),
      mark = async (table: string, id: string, set: string, what: string) => {
        const v = ++n * 7;
        await b.db.q(`update ${table} set ${set} where id = $1`, [id, v]);
        secrets.set(String(v), what);
      };
    for (const a of await b.db.q<any>(`select id, reference, awarded_amount from affairs`)) {
      await mark('affairs', a.id, 'estimated_budget = $2::float8', `budget de ${a.reference}`);
      if (a.awardedAmount) await mark('affairs', a.id, 'awarded_amount = $2::float8', `montant attribué de ${a.reference}`);
    }
    for (const v of await b.db.q<any>(`select v.id, a.reference from estimate_versions v join affairs a on a.id = v.affair_id`))
      await mark('estimate_versions', v.id, `totals = jsonb_set(totals, '{sell}', to_jsonb($2::numeric))`, `prix de ${v.reference}`);
    const writers = b.people.filter((p) => p.roles.length === 1 && p.roles[0] === 'contributeur'),
      leaks: string[] = [];
    expect(writers.length).toBeGreaterThan(5);
    const own = reads.filter((p) => p.startsWith('/affaires/:affairId') && (p.match(/:/g) ?? []).length === 1);
    for (const p of writers) {
      const u = await b.as(p.lastName),
        list = await u.get<any[]>('/affaires?etat=toutes');
      for (const path of [...lists, ...exported, ...list.flatMap((a) => own.map((x) => x.replace(':affairId', a.id)))]) {
        const r = await raw(u, path);
        if (!r.ok) continue;
        const t = (await text(r)).replace(/(\d)[\s  ](?=\d{3})/g, '$1'),
          hit = [...secrets].find(([v]) => t.includes(v));
        if (hit) leaks.push(`${p.lastName} lit le ${hit[1]} sur ${path}`);
      }
    }
    expect(leaks).toEqual([]);
  }, 400_000);
  it('un export de référentiel tait les montants à qui n’a pas le droit de prix', async () => {
    const admin = await b.as('Noël'),
      boss = await b.as('Vasseur'),
      head = async (u: Client) => (await text(await raw(u, '/exports/historique?format=csv'))).split('\n').slice(0, 12).join('\n');
    expect(await head(admin)).not.toMatch(/Montant|Budget/);
    expect(await head(boss)).toMatch(/Montant/);
  });
});

describe('dates et comptes', () => {
  it('refuse une réception ou une décision datée du futur, et une décision antérieure à la remise', async () => {
    const boss = await b.as('Vasseur'),
      client = (await b.db.one<any>(`select id from clients order by name limit 1`))!,
      base = { name: 'Affaire de contrôle', clientId: client.id, consultationType: 'RFP', serviceType: 'forfait' };
    await expect(boss.post('/affaires', { ...base, receivedOn: addDays(today(), 5) })).rejects.toThrow('La date de réception est dans le futur');
    await expect(boss.post('/affaires', { ...base, receivedOn: today() })).resolves.toMatchObject({ id: expect.any(String) });
    const a = (await b.db.one<any>(
      `select id, submitted_at from affairs where stage = 'resultat' and outcome is null and state = 'active' and submitted_at is not null limit 1`,
    ))!;
    await expect(boss.post(`/affaires/${a.id}/resultat`, { outcome: 'perdue', on: addDays(today(), 3) })).rejects.toThrow('dans le futur');
    await expect(boss.post(`/affaires/${a.id}/resultat`, { outcome: 'perdue', on: addDays(String(a.submittedAt).slice(0, 10), -5) })).rejects.toThrow(
      'précéder la remise',
    );
  });
  it('retire des offres en attente celle dont la décision vient d’arriver', async () => {
    const boss = await b.as('Vasseur'),
      read = async () => {
        const d = await boss.get<any>('/pilotage/direction'),
          last = d.stock.at(-1);
        return {
          waiting: d.kpis.waiting,
          stock: last.waiting,
          worth: d.forecast.worth,
          stake: (await boss.get<any>('/pilotage?vue=global')).kpis.stake,
          d,
        };
      };
    const a = (await b.db.one<any>(`select id from affairs where stage = 'resultat' and outcome is null and state = 'active' limit 1`))!,
      before = await read();
    await boss.post(`/affaires/${a.id}/resultat`, { outcome: 'perdue', on: today(), note: 'Essai' });
    const after = await read();
    expect(after.waiting).toBe(before.waiting - 1);
    expect(after.stock).toBe(after.waiting);
    expect(after.stake).toBe(after.worth);
    expect(after.d.status.filter((s: any) => s.ids.includes(a.id)).map((s: any) => s.key)).toHaveLength(1);
  });
});
