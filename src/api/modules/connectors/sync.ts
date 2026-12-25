/** Synchronisations : ce que chaque usage lit, écrit et relit. Chaque passage laisse un compte rendu ligne à ligne. */
import { CRM_MOMENTS, type CrmMoment, type Use } from '@shared/connectors.ts';
import { addDays, dayOf, today } from '@shared/dates.ts';
import { TASK_STATUSES, type TaskStatus } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import { normalize } from '@engine/text.ts';
import { isArchive } from '@engine/documents/archive.ts';
import { unread } from '@engine/documents/parse.ts';
import { fetchProfiles } from '../../integrations/competences.ts';
import type { Deal } from '../../integrations/crm.ts';
import { accountIdOf, createIssue, issueStates, moveIssue, updateIssue } from '../../integrations/jira.ts';
import {
  attachmentsOf,
  childrenOf,
  createEvent,
  createPlannerTask,
  deleteEvent,
  directory,
  download,
  driveOf,
  folderAt,
  mailsSince,
  photoOf,
  planBuckets,
  planTasks,
  safeName,
  subfolder,
  updateEvent,
  updatePlannerTask,
  upload,
  userIdOf,
  type CalendarEntry,
  type DriveItem,
} from '../../integrations/microsoft.ts';
import { firmTask } from '../../kernel/access.ts';
import { keepFile } from '../../kernel/blobs.ts';
import type { Host } from '../../kernel/core.ts';
import { newId, sha256 } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { AppError } from '../../kernel/errors.ts';
import { journal, SYSTEM } from '../../kernel/journal.ts';
import { notify } from '../../kernel/notify.ts';
import { openAffair } from '../affairs.ts';
import { addArchive, addDocument, MAX_UPLOAD } from '../documents.ts';
import { importProfiles } from '../staffing.ts';
import { receive } from './intake.ts';
import {
  crmOf,
  dropLink,
  graphOf,
  jiraOf,
  jiraSettings,
  linkBack,
  linkOf,
  linksOf,
  openRow,
  platformOf,
  readyFor,
  saveLink,
  type Opened,
} from './store.ts';

export class Report {
  read = 0;
  created = 0;
  updated = 0;
  skipped = 0;
  failed = 0;
  lines: { ok: boolean; text: string }[] = [];
  cursor: any = undefined;
  note(text: string, ok = true): void {
    if (this.lines.length < 200) this.lines.push({ ok, text: text.slice(0, 300) });
  }
  fail(text: string, e: unknown): void {
    this.failed++;
    this.note(`${text} : ${e instanceof AppError ? e.message : String((e as Error)?.message ?? e)}`, false);
  }
  get message(): string {
    return (
      [
        this.created && plural(this.created, 'élément créé', 'éléments créés'),
        this.updated && plural(this.updated, 'mis à jour', 'mis à jour'),
        this.failed && plural(this.failed, 'échec'),
      ]
        .filter(Boolean)
        .join(', ') || 'Rien de nouveau'
    );
  }
}
export interface SyncContext {
  host: Host;
  db: Db;
  conn: Opened;
  cursor: any;
  out: Report;
  progress(percent: number, step: string): Promise<void>;
}
type Sync = (x: SyncContext) => Promise<void>;
/** Affaires en cours qui peuvent sortir par cette connexion. */
const openAffairs = (x: SyncContext) =>
  x.db.q<any>(
    `select a.*, c.name as client_name, u.email as owner_email from affairs a join clients c on c.id = a.client_id join users u on u.id = a.owner_id where a.state = 'active' and a.closed_at is null and ($1 or a.confidentiality <> 'restreinte') order by a.created_at`,
    [x.conn.confidential],
  );
const linkTo = (host: Host, path: string) => `${host.origin}/#${path}`;

/* ---------- CRM ---------- */
const openStage = (x: SyncContext, d: Deal) => {
  const wanted = x.conn
    .get('etapes')
    .split(',')
    .map((s) => normalize(s.trim()))
    .filter(Boolean);
  return d.state === 'ouverte' && (!wanted.length || wanted.includes(normalize(d.stage)));
};
export async function clientNamed(db: Db, name: string, create: boolean): Promise<string | null> {
  const wanted = normalize(name),
    found = (await db.q<{ id: string; name: string }>(`select id, name from clients`)).find((c) => normalize(c.name) === wanted);
  if (found) return found.id;
  if (!create) return null;
  const id = newId('cli');
  await db.insert('clients', { id, name: name.slice(0, 140) });
  await journal(db, SYSTEM, { action: 'creer', objectType: 'client', objectId: id, summary: `Client créé depuis le CRM : ${name}` });
  return id;
}
const opportunites: Sync = async (x) => {
  const { conn, db, host, out } = x,
    crm = crmOf(host, conn),
    deals = await crm.deals(x.cursor?.at ?? null),
    snapshot = (d: Deal) => ({
      nom: d.name,
      etape: d.stage,
      etat: d.state,
      montant: d.amount,
      cloture: d.closeOn,
      compte: d.account,
      suivi: d.owner,
    });
  out.read = deals.length;
  for (const [i, d] of deals.entries()) {
    if (i % 20 === 0) await x.progress(10 + (80 * i) / deals.length, 'Lecture des opportunités');
    try {
      const link = await linkBack(db, conn.id, 'affaire', d.id);
      if (link) {
        await db.update('external_links', link.id, { data: snapshot(d), externalUrl: d.url ?? link.externalUrl, syncedAt: new Date().toISOString() });
        out.updated++;
        continue;
      }
      if (!openStage(x, d)) {
        out.skipped++;
        continue;
      }
      const owner = d.owner
        ? await db.one<{ id: string }>(
            `select u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where lower(u.email) = $1 and u.active and 'affaire.creer' = any(r.permissions) limit 1`,
            [d.owner],
          )
        : null;
      if (
        conn.get('arrivee') === 'affaire' &&
        owner &&
        d.account &&
        !(await db.one(`select 1 from intake where source = $1 and external_id = $2`, [conn.id, d.id]))
      ) {
        await db.tx(async (t) => {
          const { id, reference } = await openAffair(host, t, SYSTEM, {
            name: d.name.slice(0, 160).padEnd(3, '.'),
            clientId: (await clientNamed(t, d.account!, true))!,
            ownerId: owner.id,
            consultationType: conn.get('consultation') as 'RFP',
            serviceType: conn.get('prestation') as 'forfait',
            priority: 'P3',
            confidentiality: 'standard',
            estimatedBudget: d.amount && d.amount > 0 ? d.amount : null,
            summary: d.summary?.slice(0, 4000) ?? null,
            dueAt: d.closeOn && d.closeOn >= today() ? `${d.closeOn}T16:00:00.000Z` : null,
          });
          await saveLink(t, {
            connectionId: conn.id,
            objectType: 'affaire',
            objectId: id,
            affairId: id,
            externalId: d.id,
            externalUrl: d.url,
            data: snapshot(d),
          });
          out.created++;
          out.note(`${reference} ouverte pour « ${d.name} »`);
        });
        continue;
      }
      const r = await receive(host, {
        connectionId: conn.id,
        source: conn.id,
        externalId: d.id,
        externalUrl: d.url,
        title: d.name,
        clientName: d.account,
        sender: d.owner,
        summary: d.summary,
        amount: d.amount,
        dueAt: d.closeOn ? `${d.closeOn}T16:00:00.000Z` : null,
        receivedAt: d.updatedAt,
        data: { opportunite: snapshot(d) },
      });
      if (r.state === 'creee') {
        out.created++;
        out.note(`« ${d.name} » placée en réception`);
      } else if (r.state === 'actualisee') out.updated++;
      else out.skipped++;
    } catch (e) {
      out.fail(`« ${d.name} »`, e);
    }
  }
  out.cursor = { at: deals.at(-1)?.updatedAt ?? x.cursor?.at ?? null };
};
const comptes: Sync = async (x) => {
  const { conn, db, out } = x,
    list = await crmOf(x.host, conn).accounts(x.cursor?.at ?? null),
    create = conn.get('creerClients') === 'oui';
  out.read = list.length;
  for (const a of list)
    try {
      await db.tx(async (t) => {
        const known = await linkBack(t, conn.id, 'client', a.id),
          before = known ? null : await clientNamed(t, a.name, false),
          id = known?.objectId ?? before ?? (create ? await clientNamed(t, a.name, true) : null);
        if (!id) {
          out.skipped++;
          return;
        }
        const c = (await t.one<any>(`select sector, city, website from clients where id = $1`, [id]))!,
          site = a.website ? (/^https?:\/\//i.test(a.website) ? a.website : `https://${a.website}`) : null;
        // Une valeur déjà saisie ici ne se remplace pas.
        const fill = Object.fromEntries(Object.entries({ sector: a.sector, city: a.city, website: site }).filter(([k, v]) => v && !c[k]));
        if (Object.keys(fill).length) await t.update('clients', id, { ...fill, updatedAt: new Date().toISOString() });
        await saveLink(t, { connectionId: conn.id, objectType: 'client', objectId: id, externalId: a.id, externalUrl: a.url });
        if (!known && !before) {
          out.created++;
          out.note(`Fiche créée : ${a.name}`);
        } else if (Object.keys(fill).length) {
          out.updated++;
          out.note(`Fiche complétée : ${a.name}`);
        } else out.skipped++;
      });
    } catch (e) {
      out.fail(a.name, e);
    }
  out.cursor = { at: list.at(-1)?.updatedAt ?? x.cursor?.at ?? null };
};
export function momentOf(a: { outcome: string | null; state: string; submittedAt: string | null; stage: string }): CrmMoment {
  return a.outcome === 'gagnee'
    ? 'gagnee'
    : a.outcome === 'perdue'
      ? 'perdue'
      : a.outcome || a.state === 'abandonnee'
        ? 'sans_suite'
        : a.submittedAt
          ? 'remise'
          : a.stage === 'qualification'
            ? 'qualification'
            : 'reponse';
}
const retour: Sync = async (x) => {
  const { conn, db, out } = x,
    crm = crmOf(x.host, conn),
    stages = conn.map('correspondance');
  for (const l of await linksOf(db, conn.id, 'affaire')) {
    const a = await db.one<any>(
      `select a.*, (select (totals->>'sell')::float8 from estimate_versions v where v.affair_id = a.id and v.status = 'approuve' order by v.created_at desc limit 1) as sell from affairs a where a.id = $1`,
      [l.objectId],
    );
    if (!a || (a.confidentiality === 'restreinte' && !conn.confidential)) {
      out.skipped++;
      continue;
    }
    out.read++;
    const moment = momentOf(a),
      amount = a.awardedAmount ?? a.sell ?? undefined,
      patch = {
        ...(stages[moment] ? { stage: stages[moment] } : {}),
        ...(amount !== undefined ? { amount } : {}),
        ...(crm.closes && (moment === 'gagnee' || moment === 'perdue')
          ? { result: moment as 'gagnee' | 'perdue', note: `${a.reference}, ${CRM_MOMENTS[moment].toLowerCase()}` }
          : {}),
      },
      stamp = await sha256(JSON.stringify(patch));
    if (!Object.keys(patch).length || l.stamp === stamp) {
      out.skipped++;
      continue;
    }
    try {
      await crm.update(l.externalId, patch);
      await db.update('external_links', l.id, { stamp, syncedAt: new Date().toISOString() });
      out.updated++;
      out.note(
        `${a.reference} : ${[patch.stage && `étape « ${patch.stage} »`, amount !== undefined && 'montant', patch.result && `opportunité close, ${CRM_MOMENTS[moment].toLowerCase()}`].filter(Boolean).join(', ')}`,
      );
    } catch (e) {
      out.fail(a.reference, e);
    }
  }
};

/* ---------- SharePoint et OneDrive ---------- */
export const driveTarget = (c: Opened) => ({
  place: (c.get('depot') || 'sharepoint') as 'sharepoint' | 'onedrive',
  site: c.get('site'),
  library: c.get('bibliotheque') || undefined,
  person: c.get('personne'),
});
export const folderName = (a: { reference: string; name: string; clientName: string }) => safeName(`${a.reference} ${a.clientName} ${a.name}`);
/** Dossier d'une affaire : retrouvé par son lien, sinon créé sous le dossier racine. */
export async function affairFolder(
  host: Host,
  conn: Opened,
  a: { id: string; reference: string; name: string; clientName: string },
): Promise<{ drive: string; folder: string; url: string | null; created: boolean }> {
  const known = await linkOf(host.db, conn.id, 'dossier', a.id);
  if (known) return { drive: known.data.drive, folder: known.externalId, url: known.externalUrl, created: false };
  const g = graphOf(host, conn),
    drive = await driveOf(g, driveTarget(conn)),
    root = await folderAt(g, drive.id, conn.get('dossier')),
    f = await subfolder(g, drive.id, root.id, folderName(a));
  await saveLink(host.db, {
    connectionId: conn.id,
    objectType: 'dossier',
    objectId: a.id,
    affairId: a.id,
    externalId: f.id,
    externalUrl: f.url,
    data: { drive: drive.id, nom: f.name, emplacement: drive.name },
  });
  return { drive: drive.id, folder: f.id, url: f.url, created: true };
}
export type FileState = 'nouveau' | 'modifie' | 'importe' | 'depose';
/** Compare le dossier distant à ce que l'affaire contient déjà. */
export async function remoteFiles(
  host: Host,
  conn: Opened,
  affairId: string,
  at: { drive: string; folder: string },
): Promise<(DriveItem & { state: FileState; documentId: string | null })[]> {
  const items = (await childrenOf(graphOf(host, conn), at.drive, at.folder)).filter((i) => !i.folder),
    known = await host.db.q<any>(`select * from external_links where connection_id = $1 and affair_id = $2 and object_type in ('fichier', 'depot')`, [
      conn.id,
      affairId,
    ]);
  return items.map((i) => {
    const l = known.find((k) => k.externalId === i.id);
    return {
      ...i,
      documentId: l?.objectType === 'fichier' ? l.objectId : null,
      state: !l ? 'nouveau' : l.stamp !== i.stamp ? 'modifie' : l.objectType === 'depot' ? 'depose' : 'importe',
    };
  });
}
export async function importRemote(
  host: Host,
  conn: Opened,
  affairId: string,
  drive: string,
  i: DriveItem & { documentId: string | null },
  actor: Parameters<typeof addDocument>[2],
): Promise<void> {
  if (i.size > MAX_UPLOAD) throw new AppError(413, 'taille', 'le fichier dépasse 40 Mo');
  const bytes = await download(graphOf(host, conn), drive, i.id);
  await host.db.tx(async (t) => {
    if (isArchive(i.name)) {
      // Une archive déposée se verse pièce par pièce ; le lien suit la première, pour ne pas la relire tant qu'elle ne change pas.
      const parts = await addArchive(host, t, actor, { affairId, fileName: i.name, bytes, from: 'SharePoint' }),
        first =
          parts.find((x) => x.id)?.id ??
          i.documentId ??
          (await t.one<any>(`select id from documents where affair_id = $1 and deleted_at is null order by created_at limit 1`, [affairId]))?.id;
      if (first)
        await saveLink(t, {
          connectionId: conn.id,
          objectType: 'fichier',
          objectId: first,
          affairId,
          externalId: i.id,
          externalUrl: i.url,
          stamp: i.stamp,
          data: { nom: i.name, pieces: parts.filter((x) => x.id).length, laissees: parts.filter((x) => !x.id).map((x) => x.name) },
        });
      return;
    }
    const replaces = i.documentId
      ? await t.one<any>(
          `select id, current_version from documents where id = $1 and deleted_at is null and kind not in ('chiffrage', 'proposition')`,
          [i.documentId],
        )
      : null;
    const d = await addDocument(host, t, actor, { affairId, fileName: i.name, bytes, replaces, from: 'SharePoint' });
    await saveLink(t, {
      connectionId: conn.id,
      objectType: 'fichier',
      objectId: d.id,
      affairId,
      externalId: i.id,
      externalUrl: i.url,
      stamp: i.stamp,
      data: { nom: i.name },
    });
  });
}
const steps = (path: string) =>
  path
    .split('/')
    .map((s) => normalize(s.trim()))
    .filter(Boolean);
/** Une consultation déposée ne pèse pas plus que ce qu'une réception peut garder d'un coup. */
const ARRIVAL_MAX = 200 * 1024 * 1024;
/** Dossier d'arrivée : un sous-dossier, ou un fichier seul, vaut une consultation. Il est relu tant que personne ne l'a triée. */
const arrivals: Sync = async (x) => {
  const { host, conn, db, out } = x,
    path = conn.get('arrivees');
  if (!steps(path).length) return;
  const here = steps(path),
    ours = steps(conn.get('dossier'));
  if (here.join('/') === ours.join('/')) {
    out.fail('Dossier des nouvelles consultations', new Error('il doit être différent du dossier racine des affaires'));
    return;
  }
  const g = graphOf(host, conn),
    drive = await driveOf(g, driveTarget(conn)),
    root = await folderAt(g, drive.id, path),
    inside = ours.length > here.length && here.every((s, i) => ours[i] === s) ? ours[here.length] : null;
  for (const i of await childrenOf(g, drive.id, root.id))
    try {
      // Le dossier des affaires peut se trouver sous celui des arrivées : ce qu'il contient n'arrive pas.
      if (i.folder && inside === normalize(i.name)) continue;
      const files = i.folder ? (await childrenOf(g, drive.id, i.id)).filter((f) => !f.folder) : [i];
      if (!files.length) continue;
      const mark = await sha256(
          files
            .map((f) => `${f.id}:${f.stamp}`)
            .sort()
            .join('|'),
        ),
        old = await db.one<any>(`select status, data->>'empreinte' as mark from intake where source = $1 and external_id = $2`, [conn.id, i.id]);
      out.read++;
      if (old && (old.status !== 'a_traiter' || old.mark === mark)) {
        out.skipped++;
        continue;
      }
      const pieces: { name: string; type: string; bytes: Uint8Array }[] = [],
        left: string[] = [];
      let size = 0;
      for (const f of files) {
        if (!isArchive(f.name) && unread(f.name)) {
          left.push(f.name);
          continue;
        }
        if (f.size > MAX_UPLOAD || size + f.size > ARRIVAL_MAX) {
          left.push(`${f.name} (trop volumineux)`);
          continue;
        }
        size += f.size;
        pieces.push({ name: f.name, type: f.mime ?? '', bytes: await download(g, drive.id, f.id) });
      }
      const title = i.folder ? i.name : i.name.replace(/\.[^.]+$/, ''),
        r = await receive(host, {
          connectionId: conn.id,
          source: conn.id,
          externalId: i.id,
          externalUrl: i.url,
          title,
          sender: i.changedBy,
          receivedAt: i.changedAt ?? undefined,
          files: pieces,
          left,
          data: { empreinte: mark },
        });
      if (r.state === 'creee') {
        out.created++;
        out.note(`« ${title} » placée en réception, ${plural(pieces.length, 'pièce')}`);
      } else {
        out.updated++;
        out.note(`« ${title} » mise à jour`);
      }
    } catch (e) {
      out.fail(`« ${i.name} »`, e);
    }
};
const fichiers: Sync = async (x) => {
  await x.progress(3, 'Nouvelles consultations');
  await arrivals(x);
  const { host, conn, db, out } = x,
    list = await openAffairs(x),
    auto = conn.get('reprise') === 'oui';
  for (const [i, a] of list.entries()) {
    await x.progress(5 + (90 * i) / Math.max(1, list.length), `Dossier ${a.reference}`);
    try {
      const at = await affairFolder(host, conn, a);
      if (at.created) {
        out.created++;
        out.note(`Dossier créé pour ${a.reference}`);
      }
      const files = (await remoteFiles(host, conn, a.id, at)).filter((f) => f.state === 'nouveau' || f.state === 'modifie');
      out.read += files.length;
      let taken = 0;
      for (const f of files) {
        const why = isArchive(f.name) ? null : unread(f.name);
        if (!auto || why) {
          out.skipped++;
          if (auto && why) out.note(`${a.reference} : ${f.name} laissé, ${why.charAt(0).toLowerCase()}${why.slice(1)}`);
          continue;
        }
        try {
          await importRemote(host, conn, a.id, at.drive, f, SYSTEM);
          taken++;
          out[f.documentId ? 'updated' : 'created']++;
          out.note(`${a.reference} : ${f.name} ${f.documentId ? 'mis à jour' : 'importé'}`);
        } catch (e) {
          // Un contenu déjà présent n'est pas une erreur : le lien est posé pour ne plus le relire.
          if (e instanceof AppError && e.code === 'conflit') {
            const twin = await db.one<any>(
              `select d.id from documents d join document_versions v on v.document_id = d.id and v.version = d.current_version where d.affair_id = $1 and d.deleted_at is null and lower(v.file_name) = lower($2) limit 1`,
              [a.id, f.name],
            );
            if (twin)
              await saveLink(db, {
                connectionId: conn.id,
                objectType: 'fichier',
                objectId: twin.id,
                affairId: a.id,
                externalId: f.id,
                externalUrl: f.url,
                stamp: f.stamp,
                data: { nom: f.name },
              });
            out.skipped++;
          } else out.fail(`${a.reference}, ${f.name}`, e);
        }
      }
      if (taken)
        await notify(db, [a.ownerId], {
          kind: 'document',
          title: `${plural(taken, 'pièce reprise', 'pièces reprises')} du dossier partagé sur ${a.reference}`,
          body: a.name,
          link: `/affaires/${a.id}/documents`,
          affairId: a.id,
        });
    } catch (e) {
      out.fail(a.reference, e);
    }
  }
};
/** Dépose des fichiers dans le dossier de l'affaire. */
export async function depositFiles(
  host: Host,
  conn: Opened,
  a: { id: string; reference: string; name: string; clientName: string },
  files: { name: string; type: string; bytes: Uint8Array; key: string }[],
): Promise<{ name: string; url: string | null }[]> {
  const at = await affairFolder(host, conn, a),
    g = graphOf(host, conn),
    out = [];
  for (const f of files) {
    const i = await upload(g, at.drive, at.folder, f.name, f.bytes, f.type);
    await saveLink(host.db, {
      connectionId: conn.id,
      objectType: 'depot',
      objectId: f.key,
      affairId: a.id,
      externalId: i.id,
      externalUrl: i.url,
      stamp: i.stamp,
      data: { nom: i.name },
    });
    out.push({ name: i.name, url: i.url });
  }
  return out;
}

/* ---------- Agenda ---------- */
const midnight = (d: string) => `${d}T00:00:00`;
const agenda: Sync = async (x) => {
  const { host, conn, db, out } = x,
    g = graphOf(host, conn),
    wanted = new Map<string, { mailbox: string; affairId: string; entry: Omit<CalendarEntry, 'key'> }>(),
    rows = await openAffairs(x);
  const allDay = (d: string, subject: string, body: string) => ({
    subject,
    body,
    start: midnight(d),
    end: midnight(addDays(d, 1)),
    allDay: true,
    reminderMinutes: 900,
  });
  for (const a of rows) {
    const head = `${a.reference}, ${a.clientName}`,
      body = `${a.name}\n${linkTo(host, `/affaires/${a.id}`)}`;
    if (a.dueAt && !a.submittedAt && dayOf(a.dueAt) >= today()) {
      const end = new Date(a.dueAt);
      wanted.set(`${a.id}:remise`, {
        mailbox: a.ownerEmail,
        affairId: a.id,
        entry: {
          subject: `Remise de l’offre : ${head}`,
          body,
          start: new Date(+end - 30 * 60_000).toISOString().slice(0, 19),
          end: end.toISOString().slice(0, 19),
          allDay: false,
          reminderMinutes: 1440,
        },
      });
    }
    if (a.questionsDueOn && a.questionsDueOn >= today())
      wanted.set(`${a.id}:questions`, {
        mailbox: a.ownerEmail,
        affairId: a.id,
        entry: allDay(a.questionsDueOn, `Dernier jour des questions : ${head}`, body),
      });
    if (a.defenseOn && a.defenseOn >= today())
      wanted.set(`${a.id}:soutenance`, { mailbox: a.ownerEmail, affairId: a.id, entry: allDay(a.defenseOn, `Soutenance : ${head}`, body) });
  }
  if (conn.get('agendaTaches') === 'oui' && rows.length)
    for (const t of await db.q<any>(
      `select t.id, t.code, t.title, t.due_on, t.affair_id, a.reference, u.email from tasks t join affairs a on a.id = t.affair_id join users u on u.id = t.assignee_id and u.active where t.affair_id = any($1::text[]) and ${firmTask('t')} and t.status not in ('validee', 'annulee') and t.due_on >= $2 and t.gate is null`,
      [rows.map((r) => r.id), today()],
    ))
      wanted.set(`${t.id}:tache`, {
        mailbox: t.email,
        affairId: t.affairId,
        entry: allDay(t.dueOn, `${t.reference}, ${t.code} : ${t.title}`, linkTo(host, `/affaires/${t.affairId}/taches?tache=${t.id}`)),
      });
  const links = new Map((await linksOf(db, conn.id, 'agenda')).map((l) => [l.objectId, l]));
  out.read = wanted.size;
  for (const [key, w] of wanted)
    try {
      const link = links.get(key),
        stamp = await sha256(JSON.stringify([w.mailbox, w.entry]));
      links.delete(key);
      if (link?.stamp === stamp) {
        out.skipped++;
        continue;
      }
      if (link && link.data.boite !== w.mailbox) {
        await deleteEvent(g, link.data.boite, link.externalId);
        await dropLink(db, link.id);
      }
      const same = link && link.data.boite === w.mailbox ? await updateEvent(g, w.mailbox, link.externalId, { ...w.entry, key }) : null;
      const e = same ?? (await createEvent(g, w.mailbox, { ...w.entry, key: `${key}:${stamp.slice(0, 12)}` }));
      await saveLink(db, {
        connectionId: conn.id,
        objectType: 'agenda',
        objectId: key,
        affairId: w.affairId,
        externalId: e.id,
        stamp,
        data: { boite: w.mailbox, objet: w.entry.subject, fin: w.entry.end },
      });
      out[same ? 'updated' : 'created']++;
      out.note(`${w.entry.subject}, dans l’agenda de ${w.mailbox}`);
    } catch (e) {
      out.fail(w.entry.subject, e);
    }
  // Une date retirée ou une affaire arrêtée libère l'agenda ; un rendez-vous passé y reste.
  for (const l of links.values())
    try {
      if (l.data.fin > new Date().toISOString().slice(0, 19)) {
        await deleteEvent(g, l.data.boite, l.externalId);
        out.updated++;
        out.note(`Retiré : ${l.data.objet}`);
      }
      await dropLink(db, l.id);
    } catch (e) {
      out.fail(l.data.objet, e);
    }
};

/* ---------- Boîte des consultations ---------- */
const reception: Sync = async (x) => {
  const { host, conn, out } = x,
    g = graphOf(host, conn),
    box = conn.get('boiteReception'),
    since = x.cursor?.at ?? `${addDays(today(), -7)}T00:00:00Z`,
    mails = await mailsSince(g, box, since);
  out.read = mails.length;
  let last = since;
  for (const m of mails) {
    try {
      const files = m.attachments ? await attachmentsOf(g, box, m.id, MAX_UPLOAD) : [];
      const r = await receive(host, {
        connectionId: conn.id,
        source: conn.id,
        externalId: m.internetMessageId,
        externalUrl: m.url,
        title: m.subject.replace(/^\s*(?:(?:re|tr|fw|fwd)\s*:\s*)+/i, ''),
        sender: m.from,
        summary: m.preview,
        receivedAt: m.receivedAt,
        files,
      });
      if (r.state === 'creee') {
        out.created++;
        out.note(`« ${m.subject} », ${plural(files.length, 'pièce jointe', 'pièces jointes')}`);
      } else out.skipped++;
      last = m.receivedAt;
      // Le message en échec sera relu au prochain passage : le repère n'avance pas au-delà.
    } catch (e) {
      out.fail(`« ${m.subject} »`, e);
      break;
    }
  }
  out.cursor = { at: last };
};

/* ---------- Tâches chez Planner ou Jira ---------- */
const DONE = new Set(['validee', 'annulee']);
interface Outside {
  create(t: any, person: string | null): Promise<{ id: string; url: string | null }>;
  update(t: any, id: string, person: string | null, ref: any): Promise<boolean>;
  states(ids: string[]): Promise<Map<string, { state: 'a_faire' | 'en_cours' | 'terminee'; ref?: any }>>;
  close(id: string, ref: any): Promise<boolean>;
  person(email: string): Promise<string | null>;
}
async function outsideOf(x: SyncContext): Promise<Outside> {
  const { host, conn } = x,
    text = (t: any) =>
      [
        t.description,
        t.rationale && `Origine : ${t.rationale}`,
        `Affaire : ${t.reference}, ${t.affairName}`,
        linkTo(host, `/affaires/${t.affairId}/taches?tache=${t.id}`),
      ]
        .filter(Boolean)
        .join('\n'),
    title = (t: any) => `${t.reference}, ${t.code} : ${t.title}`;
  if (conn.kind === 'jira') {
    const g = jiraOf(host, conn),
      s = jiraSettings(conn),
      issue = (t: any, person: string | null) => ({
        summary: title(t),
        description: text(t),
        due: t.dueOn,
        person,
        labels: ['adjugo', t.reference.replace(/\s+/g, '-')],
      });
    return {
      person: (email) => accountIdOf(g, s.project, email),
      async create(t, p) {
        const i = await createIssue(g, s, issue(t, p));
        return { id: i.key, url: `${s.site.replace(/\/+$/, '')}/browse/${i.key}` };
      },
      async update(t, id, p) {
        await updateIssue(g, id, issue(t, p));
        return true;
      },
      states: async (ids) =>
        new Map(
          (ids.length ? await issueStates(g, ids) : []).map((i) => [
            i.key,
            { state: i.category === 'done' ? 'terminee' : i.category === 'indeterminate' ? 'en_cours' : 'a_faire' },
          ]),
        ),
      close: (id) => moveIssue(g, id, 'done'),
    };
  }
  const g = graphOf(host, conn),
    plan = conn.get('plan'),
    bucket = conn.get('compartiment') || (await planBuckets(g, plan))[0]?.id || null,
    input = (t: any, person: string | null) => ({
      title: title(t),
      due: t.dueOn ? `${t.dueOn}T16:00:00Z` : null,
      person,
      priority: ({ P1: 1, P2: 3, P3: 5, P4: 9 } as Record<string, number>)[t.priority] ?? 5,
    });
  return {
    person: (email) => userIdOf(g, email),
    async create(t, p) {
      const i = await createPlannerTask(g, plan, bucket, input(t, p), text(t));
      return { id: i.id, url: `https://planner.cloud.microsoft/webui/plan/${encodeURIComponent(plan)}/view/board/task/${encodeURIComponent(i.id)}` };
    },
    async update(t, id, p, ref) {
      if (!ref?.etag) return false;
      await updatePlannerTask(g, id, ref.etag, input(t, p));
      return true;
    },
    states: async () =>
      new Map(
        (await planTasks(g, plan)).map((t) => [
          t.id,
          { state: t.percent >= 100 ? 'terminee' : t.percent > 0 ? 'en_cours' : 'a_faire', ref: { etag: t.etag } },
        ]),
      ),
    async close(id, ref) {
      if (!ref?.etag) return false;
      await g.call('PATCH', `/planner/tasks/${id}`, { headers: { 'if-match': ref.etag }, json: { percentComplete: 100 }, absent: [404, 409, 412] });
      return true;
    },
  };
}
const taches: Sync = async (x) => {
  const { db, conn, out } = x,
    far = await outsideOf(x),
    name = conn.kind === 'jira' ? 'Jira' : 'Planner',
    links = new Map((await linksOf(db, conn.id, 'tache')).map((l) => [l.objectId, l])),
    affairs = (await openAffairs(x)).map((a) => a.id);
  const rows = await db.q<any>(
    `select t.*, a.reference, a.name as affair_name, a.owner_id, u.email, ac.lead_id from tasks t join affairs a on a.id = t.affair_id left join users u on u.id = t.assignee_id left join activities ac on ac.id = t.activity_id where t.affair_id = any($1::text[]) and ${firmTask('t')} and t.gate is null and t.kind <> 'jalon' and (t.status not in ('validee', 'annulee') or t.id = any($2::text[])) order by a.created_at, t.position`,
    [affairs, [...links.keys()]],
  );
  out.read = rows.length;
  const states = await far.states([...links.values()].map((l) => l.externalId)),
    people = new Map<string, string | null>();
  const personOf = async (email: string | null) => {
    if (!email) return null;
    if (!people.has(email)) people.set(email, await far.person(email).catch(() => null));
    return people.get(email)!;
  };
  for (const [i, t] of rows.entries()) {
    if (i % 10 === 0) await x.progress(5 + (90 * i) / Math.max(1, rows.length), `Tâches vers ${name}`);
    const link = links.get(t.id),
      label = `${t.reference}, ${t.code}`;
    try {
      const there = link ? states.get(link.externalId) : undefined;
      if (link && !there) {
        if (!DONE.has(t.status)) {
          await dropLink(db, link.id);
          out.skipped++;
          out.note(`${label} : supprimée chez ${name}, elle ne sera plus suivie`);
        }
        continue;
      }
      // L'avancement se relit d'abord. « Terminé » chez l'éditeur veut dire « à valider » ici : la validation reste une décision humaine.
      const reached: TaskStatus | null = !there
        ? null
        : there.state === 'terminee' && ['a_faire', 'en_cours'].includes(t.status)
          ? 'a_valider'
          : there.state === 'en_cours' && t.status === 'a_faire'
            ? 'en_cours'
            : null;
      if (reached && link!.data.etat !== there!.state) {
        await db.tx(async (w) => {
          await w.update('tasks', t.id, {
            status: reached,
            updatedAt: new Date().toISOString(),
            ...(reached === 'a_valider' ? { progress: Math.max(t.progress, 90) } : {}),
          });
          await journal(w, SYSTEM, {
            action: 'statut',
            objectType: 'tache',
            objectId: t.id,
            affairId: t.affairId,
            summary: `Tâche ${t.code} : ${TASK_STATUSES[t.status as TaskStatus].toLowerCase()} vers ${TASK_STATUSES[reached].toLowerCase()}, avancement relevé dans ${name}`,
          });
          if (reached === 'a_valider')
            await notify(w, [t.leadId ?? t.ownerId], {
              kind: 'validation',
              title: `${t.code} à valider sur ${t.reference}`,
              body: `${t.title}, terminée dans ${name}`,
              link: `/affaires/${t.affairId}/taches?tache=${t.id}`,
              affairId: t.affairId,
              awaits: `tache:${t.id}`,
            });
        });
        t.status = reached;
        out.updated++;
        out.note(`${label} : ${TASK_STATUSES[reached].toLowerCase()}, relevé dans ${name}`);
      }
      const person = await personOf(t.email),
        stamp = await sha256(JSON.stringify([t.title, t.description, t.dueOn, t.priority, person, DONE.has(t.status)]));
      if (!link) {
        if (DONE.has(t.status)) continue;
        const made = await far.create(t, person);
        await saveLink(db, {
          connectionId: conn.id,
          objectType: 'tache',
          objectId: t.id,
          affairId: t.affairId,
          externalId: made.id,
          externalUrl: made.url,
          stamp,
          data: { etat: 'a_faire' },
        });
        out.created++;
        out.note(`${label} créée dans ${name}${t.email && !person ? `, sans responsable : ${t.email} n’y a pas de compte` : ''}`);
        continue;
      }
      let kept = there!.state;
      if (link.stamp !== stamp) {
        if (DONE.has(t.status)) {
          if (there!.state !== 'terminee' && (await far.close(link.externalId, there!.ref))) kept = 'terminee';
        } else await far.update(t, link.externalId, person, there!.ref);
        out.updated++;
      } else out.skipped++;
      await saveLink(db, {
        connectionId: conn.id,
        objectType: 'tache',
        objectId: t.id,
        affairId: t.affairId,
        externalId: link.externalId,
        externalUrl: link.externalUrl,
        stamp,
        data: { etat: kept },
      });
    } catch (e) {
      out.fail(label, e);
    }
  }
};

/* ---------- Annuaire ---------- */
const annuaire: Sync = async (x) => {
  const { host, conn, db, out } = x,
    g = graphOf(host, conn),
    people = await directory(g, conn.get('groupe') || null),
    links = await linksOf(db, conn.id, 'utilisateur'),
    admins = (
      await db.q<{ id: string }>(
        `select distinct u.id from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.active and 'admin.utilisateurs' = any(r.permissions)`,
      )
    ).map((u) => u.id);
  out.read = people.length;
  for (const p of people)
    try {
      const u = await db.one<any>(`select * from users where id = $1 or lower(email) = $2 limit 1`, [
        links.find((l) => l.externalId === p.id)?.objectId ?? '',
        p.email,
      ]);
      if (!u) continue;
      if (!links.some((l) => l.objectId === u.id))
        await saveLink(db, { connectionId: conn.id, objectType: 'utilisateur', objectId: u.id, externalId: p.id });
      if (!p.active && u.active) {
        const close = conn.get('departs') === 'fermer',
          who = `${u.firstName} ${u.lastName}`;
        if (close)
          await db.tx(async (t) => {
            await t.update('users', u.id, { active: false, licensed: false });
            await t.q(`update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, [u.id]);
            await journal(t, SYSTEM, {
              action: 'desactiver',
              objectType: 'utilisateur',
              objectId: u.id,
              summary: `Compte de ${who} fermé : il est désactivé dans l’annuaire`,
            });
          });
        await notify(db, admins, {
          kind: 'alerte',
          title: close ? `Compte de ${who} fermé` : `${who} n’est plus actif dans l’annuaire`,
          body: close ? 'Le compte est désactivé dans l’annuaire de l’entreprise.' : 'Fermez son compte ici pour libérer sa licence.',
          link: '/administration/utilisateurs',
          dedupe: `depart-${u.id}`,
        });
        out.updated++;
        out.note(close ? `Compte fermé : ${who}` : `Départ signalé : ${who}`);
        continue;
      }
      const fill: Record<string, unknown> = {};
      if (p.jobTitle && p.jobTitle !== u.jobTitle) fill.jobTitle = p.jobTitle;
      if (!u.photoKey && p.active) {
        const photo = await photoOf(g, p.id).catch(() => null);
        if (photo?.length) fill.photoKey = await keepFile(host, db, photo);
      }
      if (Object.keys(fill).length) {
        await db.update('users', u.id, fill);
        out.updated++;
        out.note(`${u.firstName} ${u.lastName} : ${[fill.jobTitle && 'fonction', fill.photoKey && 'photo'].filter(Boolean).join(' et ')}`);
      } else out.skipped++;
    } catch (e) {
      out.fail(p.email, e);
    }
};
const consultants: Sync = async (x) => {
  const list = await fetchProfiles(platformOf(x.host, x.conn));
  const r = await x.db.tx((t) => importProfiles(t, list));
  Object.assign(x.out, { read: list.length, created: r.created, updated: r.updated });
};

export const SYNCS: Partial<Record<Use, Sync>> = { opportunites, comptes, retour, fichiers, agenda, reception, taches, annuaire, consultants };
/** Première connexion prête pour un usage, ouverte. */
export async function opened(host: Host, use: Use): Promise<Opened | null> {
  const [r] = await readyFor(host.db, use);
  return r ? openRow(host, r) : null;
}
