/** File des courriels : un envoi n'est jamais fait dans la requête qui le demande. Sans serveur d'envoi configuré, le message reste lisible en administration avec son lien. */
import { BRAND } from '@shared/brand.ts';
import type { Core, Host, Mailer } from './core.ts';
import { newId } from './crypto.ts';
import type { Db } from './db.ts';
import { enqueue } from './jobs.ts';
import { meter } from './tenancy.ts';

export interface Letter {
  to: string;
  userId?: string | null;
  kind: 'invitation' | 'reinitialisation' | 'avis' | 'synthese' | 'facturation' | 'alerte';
  subject: string;
  body: string;
  link?: string | null;
}
/** Boîte propre à une entreprise, ouverte par le module des connecteurs. Elle passe avant le serveur d'envoi commun. */
export const tenantMail: { ready?(db: Db): Promise<boolean>; open?(host: Host): Promise<Mailer | null> } = {};
export const canMail = async (core: Pick<Core, 'mail'>, db: Db): Promise<boolean> => core.mail.ready || !!(await tenantMail.ready?.(db));
export async function postMail(core: Pick<Core, 'mail'>, db: Db, l: Letter): Promise<{ id: string; sent: boolean }> {
  const id = newId('msg'),
    ready = await canMail(core, db);
  await db.insert('outbox', {
    id,
    recipient: l.to,
    userId: l.userId ?? null,
    kind: l.kind,
    subject: l.subject,
    body: l.body,
    link: l.link ?? null,
    status: ready ? 'en_attente' : 'sans_envoi',
  });
  if (ready) await enqueue(db, 'courriel', { id }, { maxAttempts: 5 });
  return { id, sent: ready };
}
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Mise en page sobre, lisible sans images et dans un client ancien. */
export function letterHtml(subject: string, body: string, link: string | null, firm: string): string {
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.55">${escape(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#e8eff9;padding:28px 12px;font-family:Roboto,Arial,sans-serif;color:#1c1b2b"><table role="presentation" align="center" width="560" style="max-width:100%;background:#fff;border-radius:4px"><tr><td style="padding:24px 28px 8px;font-size:17px;font-weight:700">${escape(subject)}</td></tr><tr><td style="padding:4px 28px 8px;font-size:14px">${paragraphs}${link ? `<p style="margin:18px 0"><a href="${escape(link)}" style="background:#3423c2;color:#fff;text-decoration:none;padding:10px 18px;border-radius:4px;display:inline-block;font-weight:600">Ouvrir ${BRAND.name}</a></p><p style="margin:0 0 14px;font-size:12px;color:#5f5e70">Si le bouton ne répond pas : ${escape(link)}</p>` : ''}</td></tr><tr><td style="padding:10px 28px 22px;font-size:12px;color:#5f5e70">Envoyé par ${BRAND.name} pour ${escape(firm)}.</td></tr></table></body></html>`;
}
export async function sendLetter(host: Host, id: string): Promise<void> {
  const m = await host.db.one<any>(`select * from outbox where id = $1 and status in ('en_attente', 'echec')`, [id]);
  if (!m) return;
  try {
    await ((await tenantMail.open?.(host)) ?? host.mail).send({
      to: m.recipient,
      subject: m.subject,
      text: `${m.body}${m.link ? `\n\n${m.link}` : ''}`,
      html: letterHtml(m.subject, m.body, m.link, host.tenant.name),
    });
    await host.db.q(`update outbox set status = 'envoye', sent_at = now(), attempts = attempts + 1, error = null where id = $1`, [id]);
    await meter(host.db, 'messages');
  } catch (e: any) {
    await host.db.q(`update outbox set status = 'echec', attempts = attempts + 1, error = $2 where id = $1`, [
      id,
      String(e?.message ?? e).slice(0, 400),
    ]);
    throw e;
  }
}
