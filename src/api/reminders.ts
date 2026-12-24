/** Rappels par courriel : les notifications non lues, réunies en un message au rythme choisi par chacun. */
import { BRAND } from '@shared/brand.ts';
import { dayOf, timeOf, today } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import { mailChoice, MAIL_TOPICS } from '@shared/letters.ts';
import { loadPrincipal, openNotice } from './kernel/access.ts';
import type { Host } from './kernel/core.ts';
import { canMail, postMail } from './kernel/mail.ts';

const DAILY_FROM = 8,
  MAX = 25;
export async function sendReminders(host: Host, now = new Date()): Promise<number> {
  const { db } = host;
  if (!(await canMail(host, db))) return 0;
  const people = await db.q<any>(
      `select u.id, u.first_name, u.email, u.preferences, (select max(n.mailed_at) from notifications n where n.user_id = u.id) as last_at from users u where u.active and u.preferences->'courriels'->>'rythme' in ('heure', 'jour')`,
    ),
    hour = Number(timeOf(now.toISOString()).slice(0, 2));
  let sent = 0;
  for (const p of people) {
    const c = mailChoice(p.preferences),
      kinds = c.sujets.flatMap((s) => [...MAIL_TOPICS[s].kinds]);
    if (c.rythme === 'jour' && (hour < DAILY_FROM || (p.lastAt && dayOf(p.lastAt) === today()))) continue;
    // Au-delà de trois jours, une notification ancienne n'apprend plus rien : elle reste dans l'application.
    const who = await loadPrincipal(db, p.id);
    if (!who) continue;
    const args: unknown[] = [p.id, kinds],
      list = await db.q<any>(
        `select n.id, n.title, n.body from notifications n where n.user_id = $1 and n.read_at is null and n.mailed_at is null and n.kind = any($2::text[]) and n.created_at > now() - interval '3 days' and ${openNotice(who, args)} order by n.created_at desc`,
        args,
      );
    if (!list.length) continue;
    const more = list.length - MAX,
      body = [
        `Bonjour ${p.firstName},`,
        ...list.slice(0, MAX).map((n) => [n.title, n.body].filter(Boolean).join('\n')),
        more > 0 ? `Et ${plural(more, 'autre notification', 'autres notifications')} dans l’application.` : null,
        'Le rythme de ces messages se règle dans votre profil.',
      ]
        .filter(Boolean)
        .join('\n\n');
    await db.tx(async (t) => {
      await postMail(host, t, {
        to: p.email,
        userId: p.id,
        kind: 'synthese',
        subject: list.length === 1 ? list[0].title : `${BRAND.name} : ${plural(list.length, 'notification à lire', 'notifications à lire')}`,
        body,
        link: `${host.origin}/#/`,
      });
      await t.q(`update notifications set mailed_at = now() where id = any($1::text[])`, [list.map((n) => n.id)]);
    });
    sent++;
  }
  return sent;
}
