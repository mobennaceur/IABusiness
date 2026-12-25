import { BRAND } from '@shared/brand.ts';
import type { Principal } from './access.ts';
import { sha256 } from './crypto.ts';
import type { Db } from './db.ts';

export interface JournalEntry {
  action: string;
  objectType: string;
  objectId?: string | null;
  affairId?: string | null;
  summary: string;
  details?: unknown;
}
export type Actor = Pick<Principal, 'id' | 'firstName' | 'lastName'> | { id: null; label: string };
export const SYSTEM: Actor = { id: null, label: BRAND.name };

const canonical = (v: unknown): string => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.keys(v)
    .sort()
    .filter((k) => (v as any)[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`)
    .join(',')}}`;
};
const seal = (prev: string | null, e: JournalEntry, actorId: string | null, at: string) =>
  sha256(
    [prev ?? '', at, actorId ?? '', e.action, e.objectType, e.objectId ?? '', e.affairId ?? '', e.summary, canonical(e.details ?? null)].join(
      '\u001f',
    ),
  );

/** Journal en ajout seul, tenu entreprise par entreprise. Les numéros se suivent sans trou et chaque entrée porte l'empreinte de la précédente : une ligne modifiée ou retirée se voit. */
export async function journal(db: Db, actor: Actor, e: JournalEntry, requestId?: string): Promise<void> {
  // Le verrou dure jusqu'à la fin de la transaction : hors transaction, deux écritures simultanées liraient la même empreinte précédente.
  await db.tx(async (t) => {
    await t.q(`select pg_advisory_xact_lock(712026, hashtext(current_setting('app.tenant', true)))`);
    const last = await t.one<{ seq: number; hash: string }>(`select seq, hash from audit_log order by seq desc limit 1`),
      prev = last?.hash ?? null;
    const at = new Date().toISOString(),
      details = e.details === undefined ? null : JSON.parse(JSON.stringify(e.details));
    await t.insert('audit_log', {
      seq: Number(last?.seq ?? 0) + 1,
      at,
      actorId: actor.id,
      actorLabel: 'label' in actor ? actor.label : `${actor.firstName} ${actor.lastName}`,
      action: e.action,
      objectType: e.objectType,
      objectId: e.objectId ?? null,
      affairId: e.affairId ?? null,
      summary: e.summary,
      details,
      requestId: requestId ?? null,
      prevHash: prev,
      hash: await seal(prev, { ...e, details }, actor.id, at),
    });
  });
}
/** Rejoue la chaîne d'empreintes et renvoie la première rupture éventuelle. */
export async function verifyJournal(db: Db): Promise<{ entries: number; valid: boolean; brokenAt: number | null }> {
  let prev: string | null = null,
    entries = 0,
    last = 0;
  for (;;) {
    const rows: any[] = await db.q(`select * from audit_log where seq > $1 order by seq limit 500`, [last]);
    if (!rows.length) return { entries, valid: true, brokenAt: null };
    for (const r of rows) {
      const hash: string = await seal(prev, r as JournalEntry, r.actorId, r.at);
      if (Number(r.seq) !== entries + 1 || r.prevHash !== prev || r.hash !== hash) return { entries, valid: false, brokenAt: r.seq };
      prev = r.hash;
      last = r.seq;
      entries++;
    }
  }
}

/** Recompose la chaîne après un déplacement de dates. Réservé au chargement du jeu de démonstration, avant toute utilisation. */
export async function reseal(db: Db): Promise<void> {
  const rows = await db.q<any>(`select * from audit_log order by at, seq`);
  await db.q(`delete from audit_log`);
  let prev: string | null = null;
  const out: any[] = [];
  for (const { seq: _seq, hash: _hash, prevHash: _prev, ...r } of rows) {
    const hash: string = await seal(prev, r as JournalEntry, r.actorId, r.at);
    out.push({ ...r, seq: out.length + 1, prevHash: prev, hash });
    prev = hash;
  }
  for (let i = 0; i < out.length; i += 200) await db.insert('audit_log', out.slice(i, i + 200));
}

/** Même usage pour le journal de l'exploitant : chaque entrée du chargement prend la date du fait qu'elle raconte. À passer sur la connexion propriétaire : l'exploitant, lui, ne peut qu'ajouter. */
export async function resealPlatform(db: Db, dates: Map<number, string>): Promise<void> {
  await db.q(`select set_config('app.reprise', 'oui', true)`);
  const rows = await db.q<any>(`select * from platform_log order by seq`),
    out: any[] = [];
  await db.q(`delete from platform_log`);
  let prev: string | null = null;
  for (const { hash: _hash, prevHash: _prev, ...r } of rows) {
    const at: string = dates.get(Number(r.seq)) ?? r.at,
      hash: string = await seal(prev, { ...r, affairId: r.tenantRef } as JournalEntry, r.actorId, at);
    out.push({ ...r, at, prevHash: prev, hash });
    prev = hash;
  }
  for (let i = 0; i < out.length; i += 200) await db.insert('platform_log', out.slice(i, i + 200));
}

/** Inscrit à la suite le journal d'une autre installation. Chaque entrée garde sa date et son auteur, et dit d'où elle vient ; la chaîne d'empreintes reste celle d'ici. */
export async function reinscribe(db: Db, lines: AsyncIterable<string>, origin: string): Promise<number> {
  await db.q(`select pg_advisory_xact_lock(712026, hashtext(current_setting('app.tenant', true)))`);
  const last = await db.one<{ seq: number; hash: string }>(`select seq, hash from audit_log order by seq desc limit 1`),
    start = Number(last?.seq ?? 0);
  let prev: string | null = last?.hash ?? null,
    seq = start,
    batch: any[] = [];
  for await (const l of lines) {
    const r = JSON.parse(l),
      e = {
        action: r.action,
        objectType: r.object_type,
        objectId: r.object_id,
        affairId: r.affair_id,
        summary: r.summary,
        details: {
          ...(r.details && typeof r.details === 'object' && !Array.isArray(r.details) ? r.details : r.details == null ? {} : { valeur: r.details }),
          origine: { entreprise: origin, numero: r.seq },
        },
      },
      at = new Date(r.at).toISOString(),
      hash: string = await seal(prev, e, r.actor_id, at);
    batch.push({ ...e, seq: ++seq, at, actorId: r.actor_id, actorLabel: r.actor_label, prevHash: prev, hash });
    prev = hash;
    if (batch.length >= 200) {
      await db.insert('audit_log', batch);
      batch = [];
    }
  }
  if (batch.length) await db.insert('audit_log', batch);
  return seq - start;
}

/** Journal de l'exploitant, même principe. Il désigne l'entreprise concernée sans rien dire de ses dossiers. */
export async function platformJournal(
  db: Db,
  actor: Actor,
  e: Omit<JournalEntry, 'affairId'> & { tenant?: string | null },
  requestId?: string,
): Promise<void> {
  await db.tx(async (t) => {
    await t.q(`select pg_advisory_xact_lock(712027)`);
    const last = await t.one<{ seq: number; hash: string }>(`select seq, hash from platform_log order by seq desc limit 1`),
      prev = last?.hash ?? null,
      at = new Date().toISOString(),
      details = e.details === undefined ? null : JSON.parse(JSON.stringify(e.details));
    await t.insert('platform_log', {
      seq: Number(last?.seq ?? 0) + 1,
      at,
      actorId: actor.id,
      actorLabel: 'label' in actor ? actor.label : `${actor.firstName} ${actor.lastName}`,
      action: e.action,
      objectType: e.objectType,
      objectId: e.objectId ?? null,
      tenantRef: e.tenant ?? null,
      summary: e.summary,
      details,
      requestId: requestId ?? null,
      prevHash: prev,
      hash: await seal(prev, { ...e, affairId: e.tenant, details }, actor.id, at),
    });
  });
}
