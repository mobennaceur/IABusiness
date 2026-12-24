/** Aller et retour d'une sauvegarde, par les mêmes routes que l'écran. */
import JSZip from 'jszip';
import type { Client } from '../src/api/client.ts';
import type { Bench } from './banc.ts';

export async function backupOf(b: Bench, c: Client): Promise<Uint8Array> {
  const { id } = await c.post<any>('/admin/sauvegardes');
  await b.idle();
  return (await c.bytes(`/admin/sauvegardes/${id}/fichier`)).bytes;
}
/** Envoie l'archive par morceaux et rend l'identifiant de l'envoi. */
export async function sendArchive(c: Client, bytes: Uint8Array): Promise<string> {
  const { id, part } = await c.post<any>('/admin/restaurations', { name: 'sauvegarde.zip', size: bytes.length });
  for (let i = 0; i * part < bytes.length; i++) {
    const f = new FormData();
    f.append('morceau', new File([bytes.slice(i * part, (i + 1) * part)], 'morceau'));
    await c.upload(`/admin/restaurations/${id}/morceaux/${i}`, f, 'PUT');
  }
  return id;
}
export async function restoreFrom(b: Bench, c: Client, bytes: Uint8Array, firm = b.host.tenant.name): Promise<string> {
  const id = await sendArchive(c, bytes);
  await c.post(`/admin/restaurations/${id}/lancement`, { confirmation: firm });
  await b.idle();
  return id;
}
/** Reprend une archive avec un autre outil, après avoir changé ses tables. Le compte des lignes suit. */
export async function rewrite(bytes: Uint8Array, change: (tables: Record<string, any[]>, manifest: any) => void): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes),
    names = Object.keys(zip.files).filter((n) => n.startsWith('donnees/')),
    tables: Record<string, any[]> = {},
    json = async (n: string) => JSON.parse(await zip.file(n)!.async('string'));
  for (const n of names)
    tables[n.slice(8, -6)] = (await zip.file(n)!.async('string'))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  const manifest = await json('adjugo.json'),
    end = await json('fin.json');
  change(tables, manifest);
  for (const n of names) if (!tables[n.slice(8, -6)]) zip.remove(n);
  for (const [t, rows] of Object.entries(tables)) {
    zip.file(`donnees/${t}.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n'));
    end.lignes[t] = rows.length;
  }
  zip.file('adjugo.json', JSON.stringify(manifest));
  zip.file('fin.json', JSON.stringify(end));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
