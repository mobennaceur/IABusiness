/** Jira Cloud : tickets créés à partir des tâches, avancement relu. */
import { base64 } from './microsoft.ts';
import { remote, RemoteError, walk, type Remote } from './http.ts';

export interface JiraSettings {
  site: string;
  account: string;
  token: string;
  project: string;
  type: string;
}
export function jira(net: typeof fetch, s: JiraSettings): Remote {
  return remote({
    name: 'Jira',
    net,
    base: s.site.replace(/\/+$/, ''),
    auth: async () => ({ authorization: `Basic ${base64(new TextEncoder().encode(`${s.account}:${s.token}`))}` }),
    explain: (status, b) =>
      status === 404 && /project/i.test(b?.errorMessages?.[0] ?? '')
        ? `Jira ne trouve pas le projet ${s.project}, ou le compte n’y a pas accès.`
        : null,
  });
}
/** Texte mis au format attendu par Jira. */
const doc = (text: string) => ({
  type: 'doc',
  version: 1,
  content: text
    .split(/\n+/)
    .filter((l) => l.trim())
    .map((l) => ({ type: 'paragraph', content: [{ type: 'text', text: l }] })),
});
export interface Issue {
  summary: string;
  description: string;
  due: string | null;
  person: string | null;
  labels: string[];
}
const fieldsOf = (i: Issue) => ({
  summary: i.summary.slice(0, 250),
  description: doc(i.description),
  ...(i.due ? { duedate: i.due } : {}),
  ...(i.person ? { assignee: { accountId: i.person } } : {}),
  labels: i.labels,
});
export async function checkJira(g: Remote, s: JiraSettings): Promise<string> {
  const me = await g.call('GET', '/rest/api/3/myself'),
    p = await g.call('GET', `/rest/api/3/project/${encodeURIComponent(s.project)}`),
    type = (p.issueTypes ?? []).find((t: any) => t.name.toLowerCase() === s.type.toLowerCase());
  if (!type)
    throw new RemoteError(
      404,
      `Le projet ${s.project} n’a pas de type « ${s.type} ». Types trouvés : ${(p.issueTypes ?? []).map((t: any) => t.name).join(', ')}.`,
    );
  return `Connexion établie sur « ${p.name} », avec le compte ${me.displayName}`;
}
export const createIssue = (g: Remote, s: JiraSettings, i: Issue): Promise<{ id: string; key: string }> =>
  g.call('POST', '/rest/api/3/issue', { json: { fields: { project: { key: s.project }, issuetype: { name: s.type }, ...fieldsOf(i) } } });
export const updateIssue = (g: Remote, key: string, i: Issue): Promise<null> =>
  g.call('PUT', `/rest/api/3/issue/${key}`, { json: { fields: fieldsOf(i) } });
export interface IssueState {
  key: string;
  category: 'new' | 'indeterminate' | 'done';
  status: string;
}
export async function issueStates(g: Remote, keys: string[]): Promise<IssueState[]> {
  const out: IssueState[] = [];
  for (let i = 0; i < keys.length; i += 80) {
    const url = `/rest/api/3/search/jql?jql=${encodeURIComponent(`key in (${keys.slice(i, i + 80).join(',')})`)}&fields=status&maxResults=100`;
    out.push(
      ...(
        await walk<any>(url, 80, async (at) => {
          const r = await g.call('GET', at);
          return { rows: r.issues ?? [], next: r.nextPageToken && `${url}&nextPageToken=${encodeURIComponent(r.nextPageToken)}` };
        })
      ).map((x) => ({ key: x.key, category: x.fields.status.statusCategory.key, status: x.fields.status.name })),
    );
  }
  return out;
}
/** Fait avancer un ticket jusqu'à une catégorie d'état. Faux : le workflow du projet n'offre pas ce passage. */
export async function moveIssue(g: Remote, key: string, to: IssueState['category']): Promise<boolean> {
  const t = ((await g.call('GET', `/rest/api/3/issue/${key}/transitions`)).transitions ?? []).find((x: any) => x.to?.statusCategory?.key === to);
  if (!t) return false;
  await g.call('POST', `/rest/api/3/issue/${key}/transitions`, { json: { transition: { id: t.id } } });
  return true;
}
export const accountIdOf = async (g: Remote, project: string, email: string): Promise<string | null> => {
  const r: any[] = await g.call(
    'GET',
    `/rest/api/3/user/assignable/search?project=${encodeURIComponent(project)}&query=${encodeURIComponent(email)}`,
  );
  return r?.length === 1 ? r[0].accountId : (r?.find((x) => x.emailAddress?.toLowerCase() === email.toLowerCase())?.accountId ?? null);
};
