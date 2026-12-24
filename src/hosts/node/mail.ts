/** Envoi par SMTP. Fonctionne avec Microsoft 365, Google Workspace, un relais interne ou un service d'envoi. */
import { createTransport } from 'nodemailer';
import { BRAND } from '@shared/brand.ts';
import type { Mailer } from '../../api/kernel/core.ts';

export function smtpMailer(url: string, from: string): Mailer {
  const transport = createTransport({ url, connectionTimeout: 15_000, socketTimeout: 30_000 });
  return {
    ready: true,
    from,
    async send(m) {
      await transport.sendMail({
        from: { name: BRAND.name, address: from },
        to: m.to,
        replyTo: m.replyTo,
        subject: m.subject,
        text: m.text,
        html: m.html,
        attachments: m.attachments?.map((a) => ({ filename: a.name, contentType: a.type, content: Buffer.from(a.bytes) })),
      });
    },
  };
}
