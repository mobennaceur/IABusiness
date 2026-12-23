/**
 * Actionne chaque bouton de chaque écran avec les comptes qui y ont accès, remplit et valide chaque fenêtre, et relève les écrans cassés et les erreurs de script.
 * Compter une heure, d'où le lancement sur demande : `ARPENTE=1 npm run test:e2e -- arpente`. `ARPENTE=15` limite à quinze actions par écran.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';

const LIMIT = process.env.ARPENTE === '1' ? 60 : +(process.env.ARPENTE ?? 0), DEPTH = 3, SITE = 'http://127.0.0.1:4190/';
test.describe.configure({ timeout: 900_000 });

const TABS = ['documents', 'analyse', 'taches', 'timeline', 'audit', 'chiffrage', 'validation', 'proposition', 'rex', 'journal', 'synthese'], ADMIN = ['utilisateurs', 'roles', 'organisation', 'chiffrage', 'grilles', 'modeles', 'circuits', 'reglages', 'ia', 'integrations', 'travaux', 'journal', 'donnees'];
/** Compte, puis écrans. « 012/taches » désigne une rubrique de l'affaire AFF-2026-012. Une préparation peut précéder, pour partir d'un brouillon. */
const PLAN: [who: string, screens: string[], before?: string[]][] = [
  ['Roussel', ['/', '/mes-affaires', '/portefeuille', '/contributions', '/staffing', '/chiffrages', '/validations', '/connaissance', '/clients', '/reporting', '/affaires/nouvelle', ...['010', '011', '012', '015'].flatMap((n) => TABS.map((t) => `${n}/${t}`))]],
  ['Roussel', ['012/chiffrage'], ['Établir le chiffrage', 'Chiffrer']], ['Roussel', ['010/proposition'], ['Composer la proposition', 'Composer']], ['Kessler', ['013/chiffrage'], ['Établir le chiffrage', 'Chiffrer']],
  ['Ferrand', TABS.map((t) => `009/${t}`)], ['Kessler', [...TABS, 'staffing'].map((t) => `013/${t}`)], ['Lacaze', ['/', '/contributions', '/staffing?vue=vivier', '/validations', '012/taches', '013/staffing']], ['Fontaine', ['/', '/contributions', '012/taches', '012/documents']],
  ['Marchetti', ['/', '/validations', '/staffing', '/connaissance', '/clients', '010/validation', '010/audit']], ['Vasseur', ['/validations', '/reporting', '/connaissance', '/clients', '011/audit']], ['Noël', ADMIN.map((k) => `/administration/${k}`)],
];
/** Ces boutons quittent l'écran ou effacent la base : ils ont leurs propres tests. */
const SKIP = /réinitialiser la démonstration|effacer|restaurer une sauvegarde/i, PRESSABLE = 'button, [role=menuitem], [role=radio], summary';
const options = { locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1440, height: 1000 }, acceptDownloads: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) };
const root = () => document.querySelector('[role=menu]') ?? [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('#contenu')!;

/** Boutons visibles de la fenêtre du dessus, un seul par famille : « Modifier X » et « Modifier Y » comptent pour un. */
const buttons = (p: Page) => p.evaluate(([top, sel]) => {
  const at: Element = new Function(`return (${top})()`)(), seen = new Map<string, string>();
  for (const e of at.querySelectorAll<HTMLElement>(sel!)) { const name = (e.getAttribute('aria-label') ?? e.innerText).replace(/\s+/g, ' ').trim(), key = name.replace(/«[^»]*»/g, '«»').replace(/\d[\d\s.,]*/g, '#').replace(/^(Retirer|Modifier|Déplacer|Ouvrir|Dupliquer|Réaffecter|Voir|Supprimer|Écarter|Télécharger) .*/, '$1'); if (name && e.getBoundingClientRect().width && !seen.has(key)) seen.set(key, name); }
  return { page: at.id === 'contenu', list: [...seen] };
}, [String(root), PRESSABLE] as const);
const press = (p: Page, name: string) => p.evaluate(([top, sel, name]) => {
  const at: Element = new Function(`return (${top})()`)(), e = [...at.querySelectorAll<HTMLButtonElement>(sel!)].find((x) => x.getBoundingClientRect().width && (x.getAttribute('aria-label') ?? x.innerText).replace(/\s+/g, ' ').trim() === name);
  if (!e) return 'absent'; if (e.disabled) return 'inactif'; e.scrollIntoView({ block: 'center' }); e.click(); return 'ok';
}, [String(root), PRESSABLE, name] as const);
/** Remplit ce qui est vide. Sans rien à remplir, change un nombre ou coche une case, pour réveiller un bouton inactif. */
const fill = (p: Page) => p.evaluate((top) => {
  const at: Element = new Function(`return (${top})()`)(), all = [...at.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')].filter((e) => e.getBoundingClientRect().width && !e.disabled && !['file', 'search'].includes(e.type));
  const put = (e: HTMLElement, v: string) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value')!.set!.call(e, v); for (const k of ['input', 'change']) e.dispatchEvent(new Event(k, { bubbles: true })); };
  const kind: Record<string, string> = { date: '2027-02-15', time: '10:00', number: '3', email: 'controle@exemple.fr', url: 'https://exemple.fr', password: 'Controle-2026-arpente' }; let n = 0;
  for (const e of all) { if (e.value || ['checkbox', 'radio'].includes(e.type)) continue; const v = e instanceof HTMLSelectElement ? [...e.options].find((o) => o.value)?.value : (kind[e.type] ?? (/numeric|decimal/.test(e.inputMode) ? '3' : 'Texte de contrôle')); if (v) { put(e, v); n++; } }
  if (!n) { const e = all.find((x) => /^\d+$/.test(x.value) && x.type !== 'checkbox'), c = all.find((x) => x.type === 'checkbox' && !(x as HTMLInputElement).checked); if (e) put(e, String(+e.value + 1)); c?.click(); }
}, String(root));

let seed = '';
test.beforeAll(async () => {
  seed = mkdtempSync(join(tmpdir(), 'bidops-arpente-')); const c = await chromium.launchPersistentContext(seed, options), p = await c.newPage();
  await p.goto(SITE); await expect(p.getByText(/compte de démonstration/i).first()).toBeVisible({ timeout: 120_000 }); await p.waitForTimeout(2_000); await c.close();
});
test.afterAll(() => rmSync(seed, { recursive: true, force: true }));

for (const [who, screens, before] of LIMIT ? PLAN : []) for (const screen of screens) test(`${who}, ${screen}${before ? ', depuis un brouillon' : ''}`, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bidops-ecran-')); cpSync(seed, dir, { recursive: true, filter: (f) => !/Singleton/.test(f) });
  const c = await chromium.launchPersistentContext(dir, options), p = await c.newPage(), faults: string[] = []; let path: string[] = [];
  p.on('pageerror', (e) => faults.push(`${path.join(' > ')} : ${e.message}`)); p.on('dialog', (d) => void d.dismiss());
  try {
    await p.goto(SITE); for (const r of ['Commercial', 'Responsable d’activité', 'Contributeur', 'Directeur de division', 'Direction commerciale', 'Autorité financière', 'Administrateur']) { await p.getByRole('radio', { name: r, exact: true }).click({ timeout: 60_000 }); const b = p.locator('main li button', { hasText: who }); if (await b.count()) { await b.first().click(); break; } } await expect(p.locator('#contenu')).toBeVisible();
    const goto = (h: string) => p.evaluate((x) => { location.hash = x; }, h), number = /^(\d{3})\/(.*)$/.exec(screen); let route = screen;
    if (number) { await goto('/portefeuille?etat=toutes'); route = `${(await p.locator('table tr', { hasText: `AFF-2026-${number[1]}` }).locator('a').first().getAttribute('href'))!.slice(1)}/${number[2]}`; }
    const home = async () => { for (let i = 0; i < 4 && (await p.locator('dialog[open]').count()); i++) await p.keyboard.press('Escape'); await goto('/recherche-vide'); await goto(route); await p.waitForTimeout(150); await p.waitForFunction(() => !document.querySelector('#contenu [aria-label="Chargement"]'), null, { timeout: 15_000 }).catch(() => {}); await p.waitForFunction(() => (document.querySelector('#contenu') as HTMLElement).innerText.length > 40, null, { timeout: 15_000 }).catch(() => {}); await p.waitForTimeout(200); };
    if (before) { await home(); for (const n of before) await expect.poll(() => press(p, n), { timeout: 20_000 }).toBe('ok'); await p.waitForTimeout(8_000); }
    const queue: string[][] = [[]], done = new Set<string>(); let n = 0;
    for (; queue.length && n < LIMIT; n++) {
      path = queue.shift()!; await home(); let state = 'ok';
      for (const [i, name] of path.entries()) { const last = i === path.length - 1; if (i) await fill(p); state = await press(p, name); if (state === 'inactif') { await fill(p); await p.waitForTimeout(120); state = await press(p, name); } if (state === 'absent' && last && i) { await home(); state = await press(p, name); } if (state === 'inactif') break; await p.waitForTimeout(last ? 700 : 350); }
      if (await p.getByText('Cet écran ne s’est pas affiché').count()) { faults.push(`${path.join(' > ')} : écran cassé`); await p.reload(); await expect(p.locator('#contenu')).toBeVisible(); continue; }
      if (state !== 'ok' || path.length >= DEPTH) continue;
      const { page, list } = await buttons(p); for (const [key, name] of list) { const id = page ? key : `${path.join(' > ')} > ${key}`; if (done.has(id) || SKIP.test(name) || (!page && /^(Fermer|Annuler)$/.test(name))) continue; done.add(id); queue.push(page ? [name] : [...path, name]); }
    }
    test.info().annotations.push({ type: 'actions', description: String(n) }); console.log(`${who}, ${screen} : ${n} actions${queue.length ? `, ${queue.length} laissées` : ''}`);
    expect(faults).toEqual([]);
  } finally { await c.close(); rmSync(dir, { recursive: true, force: true }); }
});
