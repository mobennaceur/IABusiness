/** Microsoft Graph, avec les droits de l'application : fichiers, agenda, courrier, Planner, annuaire. */
import { clientToken, remote, RemoteError, walk, type Remote } from './http.ts';

export const GRAPH = 'https://graph.microsoft.com/v1.0',
  LOGIN = 'https://login.microsoftonline.com';
export interface GraphIdentity {
  key: string;
  tenant: string;
  client: string;
  secret: string;
}
export function graph(net: typeof fetch, id: GraphIdentity): Remote {
  return remote({
    name: 'Microsoft 365',
    net,
    base: GRAPH,
    auth: async (fresh) => ({
      authorization: `Bearer ${(await clientToken(net, id.key, 'Microsoft 365', `${LOGIN}/${encodeURIComponent(id.tenant)}/oauth2/v2.0/token`, { client_id: id.client, client_secret: id.secret, scope: 'https://graph.microsoft.com/.default' }, fresh)).value}`,
    }),
    explain(status, b) {
      const code = String(b?.error?.code ?? ''),
        text = String(b?.error?.message ?? '')
          .replace(/\s+/g, ' ')
          .slice(0, 200);
      if (status === 403)
        return `Microsoft 365 refuse l’accès : il manque un droit d’application, ou son consentement d’administrateur.${text ? ` Message reçu : ${text}` : ''}`;
      if (status === 404 && /MailboxNotEnabledForRESTAPI|ErrorInvalidUser|Request_ResourceNotFound/i.test(code))
        return 'Cette adresse ne correspond à aucune boîte de votre annuaire.';
      return null;
    },
  });
}
/** Lit toutes les pages d'une liste, avec une limite pour ne pas boucler sur un annuaire entier. */
export const pages = <T = any>(g: Remote, url: string, max = 2000, headers?: Record<string, string>): Promise<T[]> =>
  walk<T>(url, max, async (at) => {
    const r = await g.call('GET', at, { headers });
    return { rows: r?.value ?? [], next: r?.['@odata.nextLink'] };
  });
const seg = (path: string) => path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
/** Caractères refusés par SharePoint dans un nom. */
export const safeName = (s: string): string =>
  s
    .replace(/["*:<>?/\\|#%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120) || 'Sans titre';

/* ---------- Fichiers ---------- */
export interface DriveItem {
  id: string;
  name: string;
  size: number;
  folder: boolean;
  url: string | null;
  stamp: string;
  changedAt: string | null;
  changedBy: string | null;
  mime: string | null;
}
const itemOf = (x: any): DriveItem => ({
  id: x.id,
  name: x.name,
  size: x.size ?? 0,
  folder: !!x.folder,
  url: x.webUrl ?? null,
  stamp: x.cTag ?? x.eTag ?? '',
  changedAt: x.lastModifiedDateTime ?? null,
  changedBy: x.lastModifiedBy?.user?.displayName ?? null,
  mime: x.file?.mimeType ?? null,
});
export interface DriveTarget {
  place: 'sharepoint' | 'onedrive';
  site?: string;
  library?: string;
  person?: string;
}
export async function driveOf(g: Remote, t: DriveTarget): Promise<{ id: string; name: string; url: string | null }> {
  if (t.place === 'onedrive') {
    const d = await g.call('GET', `/users/${encodeURIComponent(t.person ?? '')}/drive?$select=id,name,webUrl`);
    return { id: d.id, name: `OneDrive de ${t.person}`, url: d.webUrl ?? null };
  }
  let u: URL;
  try {
    u = new URL(t.site ?? '');
  } catch {
    throw new RemoteError(0, 'L’adresse du site SharePoint est illisible.');
  }
  const path = seg(decodeURIComponent(u.pathname)),
    site = await g.call('GET', `/sites/${u.hostname}${path ? `:/${path}` : ''}?$select=id,displayName,webUrl`);
  if (!t.library) {
    const d = await g.call('GET', `/sites/${site.id}/drive?$select=id,name,webUrl`);
    return { id: d.id, name: `${site.displayName}, ${d.name}`, url: d.webUrl ?? null };
  }
  const list = await pages(g, `/sites/${site.id}/drives?$select=id,name,webUrl`),
    d = list.find((x) => x.name.toLowerCase() === t.library!.toLowerCase());
  if (!d)
    throw new RemoteError(
      404,
      `Le site n’a pas de bibliothèque « ${t.library} ». Bibliothèques trouvées : ${list.map((x) => x.name).join(', ') || 'aucune'}.`,
    );
  return { id: d.id, name: `${site.displayName}, ${d.name}`, url: d.webUrl ?? null };
}
/** Dossier désigné par son chemin, créé s'il manque. */
export async function folderAt(g: Remote, drive: string, path: string): Promise<DriveItem> {
  let at = itemOf(await g.call('GET', `/drives/${drive}/root?$select=id,name,webUrl,folder`));
  for (const name of path
    .split('/')
    .map((x) => x.trim())
    .filter(Boolean))
    at = await subfolder(g, drive, at.id, name);
  return at;
}
export async function subfolder(g: Remote, drive: string, parent: string, name: string): Promise<DriveItem> {
  const clean = safeName(name),
    found = await g.call('GET', `/drives/${drive}/items/${parent}:/${encodeURIComponent(clean)}`, { absent: [404] });
  if (found) return itemOf(found);
  try {
    return itemOf(
      await g.call('POST', `/drives/${drive}/items/${parent}/children`, {
        json: { name: clean, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' },
      }),
    );
  } catch (e) {
    // Un autre traitement vient de le créer.
    if (e instanceof RemoteError && e.remote === 409)
      return itemOf(await g.call('GET', `/drives/${drive}/items/${parent}:/${encodeURIComponent(clean)}`));
    throw e;
  }
}
export const childrenOf = async (g: Remote, drive: string, folder: string): Promise<DriveItem[]> =>
  (await pages(g, `/drives/${drive}/items/${folder}/children?$top=200`)).map(itemOf);
export const itemAt = async (g: Remote, drive: string, id: string): Promise<DriveItem | null> => {
  const x = await g.call('GET', `/drives/${drive}/items/${id}`, { absent: [404] });
  return x ? itemOf(x) : null;
};
export const download = (g: Remote, drive: string, id: string): Promise<Uint8Array> =>
  g.call('GET', `/drives/${drive}/items/${id}/content`, { binary: true });
/** Un dépôt du même nom crée une nouvelle version dans SharePoint, l'ancienne reste dans son historique. */
export const upload = async (g: Remote, drive: string, folder: string, name: string, bytes: Uint8Array, type: string): Promise<DriveItem> =>
  itemOf(
    await g.call(
      'PUT',
      `/drives/${drive}/items/${folder}:/${encodeURIComponent(safeName(name))}:/content?@microsoft.graph.conflictBehavior=replace`,
      { bytes, type },
    ),
  );

/* ---------- Agenda ---------- */
export interface CalendarEntry {
  subject: string;
  body: string;
  start: string;
  end: string;
  allDay: boolean;
  reminderMinutes: number;
  key: string;
}
const eventBody = (e: CalendarEntry) => ({
  subject: e.subject,
  body: { contentType: 'text', content: e.body },
  start: { dateTime: e.start, timeZone: 'UTC' },
  end: { dateTime: e.end, timeZone: 'UTC' },
  isAllDay: e.allDay,
  isReminderOn: true,
  reminderMinutesBeforeStart: e.reminderMinutes,
  showAs: 'free',
});
export const createEvent = (g: Remote, mailbox: string, e: CalendarEntry): Promise<{ id: string; webLink?: string }> =>
  g.call('POST', `/users/${encodeURIComponent(mailbox)}/events`, { json: { ...eventBody(e), transactionId: e.key } });
export const updateEvent = (g: Remote, mailbox: string, id: string, e: CalendarEntry): Promise<{ id: string } | null> =>
  g.call('PATCH', `/users/${encodeURIComponent(mailbox)}/events/${id}`, { json: eventBody(e), absent: [404] });
export const deleteEvent = (g: Remote, mailbox: string, id: string): Promise<null> =>
  g.call('DELETE', `/users/${encodeURIComponent(mailbox)}/events/${id}`, { absent: [404] });

/* ---------- Courrier ---------- */
export const base64 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const sendMail = (
  g: Remote,
  mailbox: string,
  m: {
    to: string;
    subject: string;
    html?: string;
    text: string;
    replyTo?: string;
    attachments?: { name: string; type: string; bytes: Uint8Array }[];
  },
): Promise<null> =>
  g.call('POST', `/users/${encodeURIComponent(mailbox)}/sendMail`, {
    json: {
      message: {
        subject: m.subject,
        body: { contentType: m.html ? 'HTML' : 'Text', content: m.html ?? m.text },
        toRecipients: [{ emailAddress: { address: m.to } }],
        ...(m.replyTo ? { replyTo: [{ emailAddress: { address: m.replyTo } }] } : {}),
        attachments: (m.attachments ?? []).map((a) => ({
          '@odata.type': '#microsoft.graph.fileAttachment',
          name: a.name,
          contentType: a.type,
          contentBytes: base64(a.bytes),
        })),
      },
      saveToSentItems: true,
    },
  });
export interface Mail365 {
  id: string;
  internetMessageId: string;
  subject: string;
  from: string;
  receivedAt: string;
  preview: string;
  attachments: boolean;
  url: string | null;
}
export async function mailsSince(g: Remote, mailbox: string, since: string, max = 50): Promise<Mail365[]> {
  const rows = await pages(
    g,
    `/users/${encodeURIComponent(mailbox)}/mailFolders/inbox/messages?$filter=${encodeURIComponent(`receivedDateTime gt ${since}`)}&$orderby=receivedDateTime&$top=25&$select=id,internetMessageId,subject,from,receivedDateTime,bodyPreview,hasAttachments,webLink`,
    max,
  );
  return rows.map((m) => ({
    id: m.id,
    internetMessageId: m.internetMessageId ?? m.id,
    subject: m.subject || 'Message sans objet',
    from: [m.from?.emailAddress?.name, m.from?.emailAddress?.address].filter(Boolean).join(', '),
    receivedAt: m.receivedDateTime,
    preview: m.bodyPreview ?? '',
    attachments: !!m.hasAttachments,
    url: m.webLink ?? null,
  }));
}
export async function attachmentsOf(
  g: Remote,
  mailbox: string,
  message: string,
  maxBytes: number,
): Promise<{ name: string; type: string; bytes: Uint8Array }[]> {
  const at = `/users/${encodeURIComponent(mailbox)}/messages/${message}/attachments`,
    list = await pages(g, `${at}?$select=id,name,contentType,size,isInline`),
    out = [];
  for (const a of list)
    if (!a.isInline && a.size <= maxBytes && /fileAttachment$/.test(a['@odata.type'] ?? 'fileAttachment'))
      out.push({
        name: a.name as string,
        type: (a.contentType ?? 'application/octet-stream') as string,
        bytes: (await g.call('GET', `${at}/${a.id}/$value`, { binary: true })) as Uint8Array,
      });
  return out;
}

/* ---------- Planner ---------- */
export interface PlannerTask {
  id: string;
  etag: string;
  title: string;
  percent: number;
  due: string | null;
}
const plannerOf = (x: any): PlannerTask => ({
  id: x.id,
  etag: x['@odata.etag'] ?? '',
  title: x.title,
  percent: x.percentComplete ?? 0,
  due: x.dueDateTime ?? null,
});
export const planTasks = async (g: Remote, plan: string): Promise<PlannerTask[]> =>
  (await pages(g, `/planner/plans/${encodeURIComponent(plan)}/tasks`)).map(plannerOf);
export const planBuckets = (g: Remote, plan: string): Promise<{ id: string; name: string }[]> =>
  pages(g, `/planner/plans/${encodeURIComponent(plan)}/buckets`);
export interface PlannerInput {
  title: string;
  due: string | null;
  percent?: number;
  person?: string | null;
  priority?: number;
}
const plannerBody = (t: PlannerInput) => ({
  title: t.title.slice(0, 255),
  dueDateTime: t.due,
  ...(t.percent !== undefined ? { percentComplete: t.percent } : {}),
  ...(t.priority !== undefined ? { priority: t.priority } : {}),
  ...(t.person ? { assignments: { [t.person]: { '@odata.type': '#microsoft.graph.plannerAssignment', orderHint: ' !' } } } : {}),
});
export async function createPlannerTask(g: Remote, plan: string, bucket: string | null, t: PlannerInput, note: string): Promise<PlannerTask> {
  const x = plannerOf(await g.call('POST', '/planner/tasks', { json: { planId: plan, ...(bucket ? { bucketId: bucket } : {}), ...plannerBody(t) } }));
  // La description vit dans un objet à part, qui porte sa propre version.
  const d = await g.call('GET', `/planner/tasks/${x.id}/details`, { absent: [404] });
  if (d)
    await g.call('PATCH', `/planner/tasks/${x.id}/details`, {
      headers: { 'if-match': d['@odata.etag'] },
      json: { description: note.slice(0, 8000), previewType: 'description' },
      absent: [409, 412],
    });
  return x;
}
export const updatePlannerTask = (g: Remote, id: string, etag: string, t: PlannerInput): Promise<null> =>
  g.call('PATCH', `/planner/tasks/${id}`, { headers: { 'if-match': etag }, json: plannerBody(t), absent: [404, 409, 412] });

/* ---------- Annuaire ---------- */
export interface DirectoryPerson {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  jobTitle: string | null;
  department: string | null;
  active: boolean;
}
const PERSON = '$select=id,givenName,surname,displayName,mail,userPrincipalName,jobTitle,department,accountEnabled';
const personOf = (u: any): DirectoryPerson => {
  const [first, ...rest] = String(u.displayName ?? '').split(' ');
  return {
    id: u.id,
    firstName: u.givenName || first || '',
    lastName: u.surname || rest.join(' ') || '',
    email: String(u.mail ?? u.userPrincipalName ?? '').toLowerCase(),
    jobTitle: u.jobTitle ?? null,
    department: u.department ?? null,
    active: u.accountEnabled !== false,
  };
};
export async function directory(g: Remote, group: string | null): Promise<DirectoryPerson[]> {
  const rows = group
    ? await pages(g, `/groups/${encodeURIComponent(group)}/transitiveMembers/microsoft.graph.user?${PERSON}&$top=100`, 5000)
    : await pages(g, `/users?$filter=${encodeURIComponent("userType eq 'Member'")}&${PERSON}&$top=100`, 5000);
  return rows.map(personOf).filter((p) => p.email.includes('@') && (p.firstName || p.lastName));
}
export const userIdOf = async (g: Remote, email: string): Promise<string | null> =>
  (await g.call('GET', `/users/${encodeURIComponent(email)}?$select=id`, { absent: [404] }))?.id ?? null;
export const photoOf = (g: Remote, id: string): Promise<Uint8Array | null> =>
  g.call('GET', `/users/${id}/photos/240x240/$value`, { binary: true, absent: [404] });
