/** Suivi des erreurs : une ligne par défaut distinct, avec son nombre d'occurrences. Le message perd ce qui varie d'un appel à l'autre. */
import type { Core } from './core.ts';
import { newId, sha256 } from './crypto.ts';

export interface Incident {
  source: 'api' | 'travail' | 'connecteur' | 'agent' | 'facturation';
  place: string;
  error: unknown;
  tenant?: string | null;
}
const generic = (s: string) =>
  s
    .replace(/\b[a-z]{2,4}_[0-9a-z]{16,}\b/g, '…')
    .replace(/'[^']{0,200}'|"[^"]{0,200}"|«[^»]{0,200}»/g, '…')
    .replace(/\d+/g, '#')
    .slice(0, 300);
export async function recordError(core: Core, i: Incident): Promise<void> {
  try {
    const e = i.error as any,
      message = generic(String(e?.message ?? e)),
      fingerprint = await sha256([i.source, i.place, message].join('\u001f'));
    const detail =
      String(e?.stack ?? '')
        .split('\n')
        .slice(1, 9)
        .map((l) => l.trim())
        .join('\n')
        .slice(0, 1500) || null;
    await core.platform.q(
      `insert into error_events (id, fingerprint, tenant_ref, source, place, message, detail) values ($1,$2,$3,$4,$5,$6,$7) on conflict (fingerprint) do update set occurrences = error_events.occurrences + 1, last_at = now(), tenant_ref = excluded.tenant_ref, resolved_at = null, resolved_by = null`,
      [newId('err'), fingerprint, i.tenant ?? null, i.source, i.place, message, detail],
    );
  } catch (e) {
    console.error('[incidents]', e);
  }
}
