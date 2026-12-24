/** Événements sortants : tirés du journal, mis en forme, signés, livrés avec reprise. */
import { BRAND } from '@shared/brand.ts';
import { formatDay } from '@shared/dates.ts';
import { OUTCOMES, STAGES, TASK_STATUSES, type Stage, type TaskStatus } from '@shared/domain.ts';
import { eventOf, EVENTS } from '@shared/events.ts';
import { RemoteError } from '../../integrations/http.ts';
import type { Core, Host } from '../../kernel/core.ts';
import { newId } from '../../kernel/crypto.ts';
import type { Db } from '../../kernel/db.ts';
import { recordError } from '../../kernel/incidents.ts';
import { enqueue, FatalJobError } from '../../kernel/jobs.ts';
import { runners } from '../workflow-engine.ts';
import { openConnection, rowOf, type Opened, type Row } from './store.ts';

export interface EventPayload {
  evenement: string;
  le: string;
  resume: string;
  par: string | null;
  entreprise: { id: string; nom: string };
  affaire?: {
    id: string;
    reference: string;
    nom: string;
    client: string;
    etape: string | null;
    phase: string;
    etat: string;
    resultat: string | null;
    echeance: string | null;
    priorite: string;
    responsable: { nom: string; courriel: string };
    lien: string;
  };
  tache?: {
    id: string;
    code: string;
    titre: string;
    statut: string;
    echeance: string | null;
    responsable: { nom: string; courriel: string } | null;
    lien: string;
  };
  objet: { type: string; id: string | null };
}
/** Ce qu'un système externe reçoit. Ni montant, ni TJM, ni contenu de document : le lien mène à l'application, qui applique les droits. */
export async function payloadOf(
  host: Host,
  db: Db,
  e: { event: string; at: string; summary: string; actor: string | null; objectType: string; objectId: string | null; affairId: string | null },
): Promise<{ payload: EventPayload; restricted: boolean }> {
  const a = e.affairId
    ? await db.one<any>(
        `select a.*, c.name as client, u.first_name, u.last_name, u.email, (select h.step_label from stage_history h where h.affair_id = a.id order by h.at desc limit 1) as step_label from affairs a join clients c on c.id = a.client_id join users u on u.id = a.owner_id where a.id = $1`,
        [e.affairId],
      )
    : null;
  const t =
      e.objectType === 'tache' && e.objectId
        ? await db.one<any>(`select t.*, u.first_name, u.last_name, u.email from tasks t left join users u on u.id = t.assignee_id where t.id = $1`, [
            e.objectId,
          ])
        : null,
    at = (p: string) => `${host.origin}/#${p}`;
  return {
    restricted: a?.confidentiality === 'restreinte',
    payload: {
      evenement: e.event,
      le: e.at,
      resume: e.summary,
      par: e.actor,
      entreprise: { id: host.tenant.id, nom: host.tenant.name },
      objet: { type: e.objectType, id: e.objectId },
      ...(a
        ? {
            affaire: {
              id: a.id,
              reference: a.reference,
              nom: a.name,
              client: a.client,
              etape: a.stepLabel,
              phase: a.stage,
              etat: a.state,
              resultat: a.outcome,
              echeance: a.dueAt,
              priorite: a.priority,
              responsable: { nom: `${a.firstName} ${a.lastName}`, courriel: a.email },
              lien: at(`/affaires/${a.id}`),
            },
          }
        : {}),
      ...(t
        ? {
            tache: {
              id: t.id,
              code: t.code,
              titre: t.title,
              statut: t.status,
              echeance: t.dueOn,
              responsable: t.email ? { nom: `${t.firstName} ${t.lastName}`, courriel: t.email } : null,
              lien: at(`/affaires/${t.affairId}/taches?tache=${t.id}`),
            },
          }
        : {}),
    },
  };
}
const post = async (db: Db, connection: string, payload: EventPayload): Promise<void> => {
  const id = newId('env');
  await db.insert('deliveries', { id, connectionId: connection, event: payload.evenement, affairId: payload.affaire?.id ?? null, payload });
  await enqueue(db, 'livraison', { id }, { maxAttempts: 6 });
};
/** Traite un lot d'événements en attente. Faux : la file est vide. */
export async function drainEvents(core: Core): Promise<boolean> {
  const due = `claimed_at is null or claimed_at < now() - interval '5 minutes'`,
    next = await core.platform.one<{ tenantId: string }>(`select tenant_id from event_queue where ${due} order by at limit 1`);
  if (!next) return false;
  const host = await core.at(next.tenantId);
  // Pris hors de la transaction : un lot en échec attend cinq minutes au lieu de revenir aussitôt.
  const rows = await host.db.q<any>(
    `update event_queue set claimed_at = now() where id in (select id from event_queue where ${due} order by at limit 50 for update skip locked) returning *`,
  );
  await host.db
    .tx(async (t) => {
      const targets = await t.q<Row>(`select * from connections where status = 'operationnelle' and jsonb_array_length(events) > 0`);
      for (const e of rows.sort((a, b) => a.at.localeCompare(b.at))) {
        const event = eventOf(e.action, e.objectType),
          to = event ? targets.filter((c) => c.events.includes(event)) : [];
        if (!to.length) continue;
        const { payload, restricted } = await payloadOf(host, t, { ...e, event: event! });
        for (const c of to) if (!restricted || c.settings.restreintes === 'oui') await post(t, c.id, payload);
      }
      await t.q(`delete from event_queue where id = any($1::text[])`, [rows.map((r) => r.id)]);
    })
    .catch((e) => recordError(core, { source: 'travail', place: 'Événements sortants', error: e, tenant: next.tenantId }));
  return true;
}

/* ---------- Mise en forme ---------- */
const stateOf = (p: EventPayload): [string, string][] => [
  ...(p.affaire
    ? ([
        ['Affaire', `${p.affaire.reference}, ${p.affaire.nom}`],
        ['Client', p.affaire.client],
        ['Étape', p.affaire.etape ?? STAGES[p.affaire.phase as Stage]?.label ?? p.affaire.phase],
      ] as [string, string][])
    : []),
  ...(p.affaire?.resultat ? [['Résultat', OUTCOMES[p.affaire.resultat as keyof typeof OUTCOMES] ?? p.affaire.resultat] as [string, string]] : []),
  ...(p.tache
    ? ([
        ['Tâche', `${p.tache.code}, ${p.tache.titre}`],
        ['Statut', TASK_STATUSES[p.tache.statut as TaskStatus] ?? p.tache.statut],
        ...(p.tache.responsable ? [['Responsable', p.tache.responsable.nom]] : []),
        ...(p.tache.echeance ? [['Échéance', formatDay(p.tache.echeance)]] : []),
      ] as [string, string][])
    : p.affaire?.echeance
      ? [['Remise', formatDay(p.affaire.echeance.slice(0, 10))] as [string, string]]
      : []),
];
const titleOf = (p: EventPayload): string =>
  (EVENTS as Record<string, { label: string }>)[p.evenement]?.label ?? (p.evenement === 'essai' ? 'Essai de connexion' : p.evenement);
export function teamsCard(p: EventPayload): object {
  const link = p.tache?.lien ?? p.affaire?.lien;
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            { type: 'TextBlock', text: titleOf(p), weight: 'Bolder', size: 'Medium', wrap: true },
            { type: 'TextBlock', text: p.resume, wrap: true, spacing: 'Small' },
            ...(stateOf(p).length ? [{ type: 'FactSet', facts: stateOf(p).map(([title, value]) => ({ title, value })) }] : []),
            ...(p.par ? [{ type: 'TextBlock', text: `Par ${p.par}`, isSubtle: true, size: 'Small', wrap: true }] : []),
          ],
          ...(link ? { actions: [{ type: 'Action.OpenUrl', title: `Ouvrir dans ${BRAND.name}`, url: link }] } : {}),
        },
      },
    ],
  };
}
const mrkdwn = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function slackMessage(p: EventPayload): object {
  const link = p.tache?.lien ?? p.affaire?.lien;
  return {
    text: `${titleOf(p)} : ${p.resume}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `*${mrkdwn(titleOf(p))}*\n${mrkdwn(p.resume)}` } },
      ...(stateOf(p).length
        ? [
            {
              type: 'section',
              fields: stateOf(p)
                .slice(0, 10)
                .map(([k, v]) => ({ type: 'mrkdwn', text: `*${k}*\n${mrkdwn(v)}` })),
            },
          ]
        : []),
      ...(link
        ? [{ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: `Ouvrir dans ${BRAND.name}` }, url: link }] }]
        : []),
    ],
  };
}
/** Signature d'un appel : HMAC-SHA256 de « horodatage.corps ». */
export async function sign(key: string, body: string, at = Math.floor(Date.now() / 1000)): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
    mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${at}.${body}`)));
  return `t=${at},v1=${Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
/** Vérifie une signature reçue, avec cinq minutes de tolérance sur l'horloge. */
export async function verifySignature(key: string, body: string, header: string | null): Promise<boolean> {
  const at = Number(header?.match(/(?:^|,)\s*t=(\d+)/)?.[1]),
    given = header?.match(/v1=([0-9a-f]{64})/)?.[1];
  if (!at || !given || Math.abs(Date.now() / 1000 - at) > 300) return false;
  const wanted = (await sign(key, body, at)).split('v1=')[1]!;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= wanted.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
/** Envoie un message par une connexion et rend la réponse obtenue. */
export async function send(host: Host, c: Opened, p: EventPayload, delivery: string): Promise<{ status: number; ms: number }> {
  const at = Date.now(),
    body = JSON.stringify(c.kind === 'teams' ? teamsCard(p) : c.kind === 'slack' ? slackMessage(p) : p),
    url = c.kind === 'webhook' ? c.get('adresse') : c.secret('adresse'),
    headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': `${BRAND.name}/${host.version}` };
  if (c.kind === 'webhook')
    Object.assign(headers, {
      'x-adjugo-evenement': p.evenement,
      'x-adjugo-livraison': delivery,
      'x-adjugo-signature': await sign(c.secret('signature'), body),
    });
  let r: Response;
  try {
    r = await host.net(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch (e: any) {
    throw new RemoteError(
      0,
      e?.name === 'TimeoutError'
        ? 'Aucune réponse en 15 secondes.'
        : (e?.cause?.code ?? e?.code) === 'EADRESSE'
          ? String(e.cause?.message ?? e.message)
          : 'Adresse injoignable.',
    );
  }
  const text = (await r.text().catch(() => '')).slice(0, 300);
  if (!r.ok) throw new RemoteError(r.status, `Réponse ${r.status}${text ? ` : ${text.replace(/\s+/g, ' ')}` : ''}`);
  return { status: r.status, ms: Date.now() - at };
}
export async function deliver(host: Host, id: string, last: boolean): Promise<void> {
  const d = await host.db.one<any>(`select * from deliveries where id = $1 and status <> 'livree'`, [id]);
  if (!d) return;
  const conn = await rowOf(host.db, d.connectionId).catch(() => null);
  if (!conn || conn.status === 'suspendue') {
    await host.db.update('deliveries', id, { status: 'echec', responseExcerpt: 'Connexion suspendue ou supprimée.' });
    return;
  }
  try {
    const r = await send(host, await openConnection(host, conn.id), d.payload, id);
    await host.db.update('deliveries', id, {
      status: 'livree',
      attempts: d.attempts + 1,
      responseStatus: r.status,
      durationMs: r.ms,
      responseExcerpt: null,
      deliveredAt: new Date().toISOString(),
    });
  } catch (e: any) {
    // Une adresse supprimée chez le destinataire ne reviendra pas : inutile d'insister.
    const gone = e instanceof RemoteError && [404, 410].includes(e.remote),
      over = last || gone;
    await host.db.update('deliveries', id, {
      status: over ? 'echec' : 'en_attente',
      attempts: d.attempts + 1,
      responseStatus: e instanceof RemoteError && e.remote ? e.remote : null,
      responseExcerpt: String(e?.message ?? e).slice(0, 300),
    });
    if (over)
      await host.db.q(`update connections set last_error = $2 where id = $1`, [
        conn.id,
        `Dernier envoi en échec : ${String(e?.message ?? e).slice(0, 200)}`,
      ]);
    if (gone) throw new FatalJobError(String(e.message));
    throw e;
  }
}
/** Étape de workflow : l'événement nommé part vers la connexion choisie, à défaut vers tous les webhooks sortants. */
runners.webhook = async ({ host, db, affair, step, actor }, x) => {
  const to = await db.q<Row>(
    `select * from connections where status = 'operationnelle' and case when $1::text is null then kind = 'webhook' else id = $1 and kind in ('webhook', 'teams', 'slack') end`,
    [x.connectionId ?? null],
  );
  if (!to.length) throw new Error(x.connectionId ? 'la connexion choisie n’est pas opérationnelle' : 'aucun webhook sortant opérationnel');
  const { payload, restricted } = await payloadOf(host, db, {
      event: x.event,
      at: new Date().toISOString(),
      summary: `Étape « ${step.label} »`,
      actor: 'label' in actor ? actor.label : `${actor.firstName} ${actor.lastName}`,
      objectType: 'affaire',
      objectId: affair.id,
      affairId: affair.id,
    }),
    open = to.filter((c) => !restricted || c.settings.restreintes === 'oui');
  for (const c of open) await post(db, c.id, payload);
  if (!open.length) throw new Error('affaire restreinte : aucune connexion n’est autorisée à la transmettre');
  return `« ${x.event} » envoyé à ${open.map((c) => c.name).join(', ')}`;
};
