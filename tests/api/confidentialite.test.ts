/** Données personnelles, rappels par courriel, calendrier et annuaire. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '../../src/api/client.ts';
import type { Mail } from '../../src/api/kernel/core.ts';
import { newId } from '../../src/api/kernel/crypto.ts';
import { sweep } from '../../src/api/modules/privacy.ts';
import { sendReminders } from '../../src/api/reminders.ts';
import { addDays, today } from '../../src/shared/dates.ts';
import { bench, refusal, type Bench } from '../banc.ts';

let b: Bench, admin: Client, lead: Client, sales: Client, writer: Client; const letters: Mail[] = [];
beforeAll(async () => { b = await bench({ core: { mail: { ready: true, from: 'adjugo@exemple.fr', async send(m) { letters.push(m); } } } }); [admin, lead, sales, writer] = await Promise.all(['Noël', 'Lacaze', 'Roussel', 'Leclerc'].map((n) => b.as(n))) as [Client, Client, Client, Client]; });
afterAll(() => b?.close());
const id = (n: string) => b.people.find((p) => p.lastName === n).id as string;

describe('demandes des personnes', () => {
  it('remet à chacun ses données, et à lui seul', async () => {
    const { bytes, name } = await writer.bytes('/moi/donnees'), d = JSON.parse(new TextDecoder().decode(bytes)); expect(name).toContain('Mes donnees');
    expect(d.compte).toMatchObject({ lastName: 'Leclerc', email: expect.stringContaining('@') }); expect(d.taches.length).toBeGreaterThan(0); expect(d.competences.length).toBeGreaterThan(0); expect(JSON.stringify(d)).not.toMatch(/passwordHash|totpSecret/);
    expect((await refusal(writer.bytes(`/admin/utilisateurs/${id('Roussel')}/donnees`))).status).toBe(403);
    const other = JSON.parse(new TextDecoder().decode((await admin.bytes(`/admin/utilisateurs/${id('Roussel')}/donnees`)).bytes)); expect(other.compte.lastName).toBe('Roussel');
  });
  it('anonymise un compte fermé sans toucher à son travail', async () => {
    const roleIds = [(await admin.get<any[]>('/admin/roles')).find((r) => r.key === 'contributeur').id], made = await admin.post<any>('/admin/utilisateurs', { email: 'depart@orvelane.exemple', firstName: 'Paule', lastName: 'Départ', jobTitle: 'Consultante', roleIds });
    const [t] = await b.db.q<any>(`select t.id, t.affair_id from tasks t join affairs a on a.id = t.affair_id where t.status = 'validee' limit 1`); await b.db.update('tasks', t.id, { assigneeId: made.id });
    expect((await refusal(admin.post(`/admin/utilisateurs/${made.id}/anonymisation`, { confirmation: 'Départ' }))).message).toContain('Désactivez');
    await admin.patch(`/admin/utilisateurs/${made.id}`, { active: false }); expect((await refusal(admin.post(`/admin/utilisateurs/${made.id}/anonymisation`, { confirmation: 'autre' }))).message).toContain('Recopiez');
    await admin.post(`/admin/utilisateurs/${made.id}/anonymisation`, { confirmation: 'départ' });
    const u = (await b.db.one<any>(`select * from users where id = $1`, [made.id]))!; expect(u).toMatchObject({ firstName: 'Ancien', lastName: 'collaborateur 1', phone: null, passwordHash: null, licensed: false }); expect(u.email).toMatch(/@anonyme\.invalid$/);
    expect((await b.db.one<any>(`select assignee_id from tasks where id = $1`, [t.id]))!.assigneeId).toBe(made.id); expect((await refusal(admin.post(`/admin/utilisateurs/${made.id}/anonymisation`, { confirmation: 'x' }))).status).toBe(409);
    expect((await refusal(lead.post(`/admin/utilisateurs/${made.id}/anonymisation`, { confirmation: 'x' }))).status).toBe(403);
  });
  it('efface un profil du vivier, ou masque celui qu’une mission a retenu', async () => {
    const used = (await b.db.one<any>(`select consultant_id as id from candidacies where status in ('shortlist', 'en_validation', 'valide') limit 1`))?.id, free = (await b.db.one<any>(`select id from consultants k where not exists (select 1 from candidacies c where c.consultant_id = k.id and c.status in ('shortlist', 'en_validation', 'valide')) limit 1`))!.id;
    const file = JSON.parse(new TextDecoder().decode((await lead.bytes(`/consultants/${free}/donnees`)).bytes)); expect(file.profil.skills.length).toBeGreaterThan(0);
    expect(await lead.post('/consultants/effacement', { ids: [free, ...(used ? [used] : [])] })).toEqual({ deleted: 1, masked: used ? 1 : 0 }); expect(await b.db.one(`select 1 from consultants where id = $1`, [free])).toBeFalsy();
    if (used) expect(await b.db.one(`select first_name, skills, daily_rate, active from consultants where id = $1`, [used])).toEqual({ firstName: 'Profil', skills: [], dailyRate: null, active: false });
    expect((await refusal(writer.post('/consultants/effacement', { ids: [free] }))).status).toBe(403);
  });
});
describe('conservation', () => {
  it('efface les traces échues, une fois par jour, et rien d’autre', async () => {
    const old = `now() - interval '400 days'`; await b.db.q(`insert into notifications (id, user_id, kind, title, created_at) values ('ntf_vieux', $1, 'tache', 'Ancienne', ${old})`, [id('Leclerc')]); await b.db.q(`insert into outbox (id, recipient, kind, subject, body, created_at) values ('msg_vieux', 'x@y.fr', 'avis', 's', 'b', ${old})`); await b.db.q(`insert into sessions (id, user_id, created_at, last_seen_at, expires_at) values ('ses_vieux', $1, ${old}, ${old}, ${old})`, [id('Leclerc')]);
    const affairs = (await b.db.one<any>(`select count(*)::int as n from affairs`))!.n; await b.db.q(`delete from settings where key = 'menage'`);
    const r = (await sweep(b.host))!; expect(r).toMatchObject({ courriels: 1, sessions: 1 }); expect(r.avis).toBeGreaterThan(0); expect(await sweep(b.host)).toBeNull();
    expect((await b.db.one<any>(`select count(*)::int as n from affairs`))!.n).toBe(affairs); expect(await b.db.one(`select 1 from notifications where id = 'ntf_vieux'`)).toBeFalsy();
  });
  it('propose les affaires closes depuis longtemps et ne supprime que sur confirmation', async () => {
    const [a] = await b.db.q<any>(`select id, reference from affairs where closed_at is not null order by closed_at limit 1`); await b.db.q(`update affairs set closed_at = now() - interval '70 months' where id = $1`, [a.id]);
    const before = await admin.get<any>('/admin/confidentialite'); expect(before.due.affairs.map((x: any) => x.id)).toEqual([a.id]); expect(before.register.length).toBeGreaterThan(4); expect(before.recipients.some((x: any) => x.role.includes('courriels'))).toBe(true);
    const live = (await b.db.one<any>(`select id from affairs where closed_at is null limit 1`))!.id;
    expect((await refusal(admin.post('/admin/confidentialite/affaires', { ids: [a.id], confirmation: 'oui' }))).status).toBe(400); expect((await refusal(admin.post('/admin/confidentialite/affaires', { ids: [a.id, live], confirmation: 'SUPPRIMER' }))).status).toBe(409);
    const files = (await b.db.one<any>(`select count(*)::int as n from blobs`))!.n; expect(await admin.post('/admin/confidentialite/affaires', { ids: [a.id], confirmation: 'supprimer' })).toEqual({ deleted: 1 });
    expect(await b.db.one(`select 1 from affairs where id = $1`, [a.id])).toBeFalsy(); expect(await b.db.one(`select 1 from tasks where affair_id = $1`, [a.id])).toBeFalsy(); expect((await b.db.one<any>(`select count(*)::int as n from blobs`))!.n).toBeLessThanOrEqual(files);
    expect((await b.db.one<any>(`select summary from audit_log where action = 'supprimer' and object_id = $1`, [a.id]))!.summary).toContain(a.reference); expect((await admin.get<any>('/admin/journal/integrite')).valid).toBe(true);
    await admin.put('/admin/reglages/conservation', { avisJours: 90, tracesJours: 200, affairesMois: 48, vivierMois: 24 }); expect((await admin.get<any>('/admin/confidentialite')).retention.affairesMois).toBe(48); expect((await refusal(admin.put('/admin/reglages/conservation', { avisJours: 1, tracesJours: 200, affairesMois: 48, vivierMois: 24 }))).status).toBe(400);
  });
});
describe('rappels par courriel', () => {
  it('ne part qu’à qui l’a demandé, sur les sujets choisis, une seule fois', async () => {
    await b.db.q(`delete from notifications`); const put = (who: string, kind: string, title: string) => b.db.insert('notifications', { id: newId('ntf'), userId: id(who), kind, title });
    await put('Leclerc', 'tache', 'Nouvelle tâche T09'); await put('Leclerc', 'analyse', 'Analyse terminée'); await put('Roussel', 'tache', 'Tâche pour Roussel');
    expect(await sendReminders(b.host)).toBe(0); await writer.patch('/moi', { preferences: { courriels: { rythme: 'heure', sujets: ['taches'] } } });
    letters.length = 0; expect(await sendReminders(b.host)).toBe(1); await b.idle(); expect(letters).toHaveLength(1); expect(letters[0]).toMatchObject({ subject: 'Nouvelle tâche T09' }); expect(letters[0]!.text).not.toContain('Analyse terminée');
    expect(await sendReminders(b.host)).toBe(0); await put('Leclerc', 'echeance', 'Contribution attendue demain'); await put('Leclerc', 'relance', 'Relance'); expect(await sendReminders(b.host)).toBe(1); await b.idle(); expect(letters[1]!.subject).toContain('2 notifications');
  });
  it('attend 8 heures et un seul passage par jour en rythme quotidien', async () => {
    await b.db.q(`delete from notifications`); await writer.patch('/moi', { preferences: { courriels: { rythme: 'jour', sujets: ['taches'] } } }); const put = () => b.db.insert('notifications', { id: newId('ntf'), userId: id('Leclerc'), kind: 'tache', title: 'Du matin' }); await put();
    const at = (h: string) => new Date(`${today()}T${h}:00+01:00`); expect(await sendReminders(b.host, at('06:30'))).toBe(0); expect(await sendReminders(b.host, at('09:30'))).toBe(1); await put(); expect(await sendReminders(b.host, at('11:30'))).toBe(0);
    expect((await refusal(writer.patch('/moi', { preferences: { courriels: { rythme: 'minute', sujets: [] } } }))).status).toBe(400);
  });
});
describe('calendrier et annuaire', () => {
  it('réunit les échéances visibles et les exporte en iCalendar', async () => {
    const from = addDays(today(), -20), to = addDays(today(), 60), all = await sales.get<any>(`/calendrier?du=${from}&au=${to}`), events = all.events ?? all; expect(new Set(events.map((e: any) => e.kind)).size).toBeGreaterThan(2);
    const { bytes, name } = await sales.bytes(`/calendrier/fichier?du=${from}&au=${to}&miennes=oui`), ics = new TextDecoder().decode(bytes); expect(name).toMatch(/\.ics$/); expect(ics.startsWith('BEGIN:VCALENDAR')).toBe(true); expect(ics).toContain('BEGIN:VEVENT'); expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect((await refusal(sales.get(`/calendrier?du=${from}&au=${addDays(today(), 400)}`))).status).toBe(400);
  });
  it('montre à tous qui fait quoi, sans donnée réservée', async () => { const list = await writer.get<any[]>('/annuaire'); expect(list.length).toBeGreaterThan(20); expect(JSON.stringify(list)).not.toMatch(/passwordHash|dailyRate|preferences/); });
});
