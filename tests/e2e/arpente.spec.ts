/**
 * Actionne chaque bouton de chaque écran avec les comptes qui y ont accès, remplit et valide chaque fenêtre, et relève les écrans cassés et les erreurs de script.
 * Compter une heure, d'où le lancement sur demande : `ARPENTE=1 npm run test:e2e -- arpente`. `ARPENTE=15` limite à quinze actions par écran.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import { enter, HOME, ready } from './appli.ts';
import { CONSOLE, misread, PAGES, TABS } from './ecrans.ts';

const LIMIT = process.env.ARPENTE === '1' ? 60 : +(process.env.ARPENTE ?? 0),
  DEPTH = 3;
test.describe.configure({ timeout: 900_000 });

/** Compte, puis écrans. Une rubrique d'affaire s'écrit « nom de l'affaire | rubrique ». Une préparation peut précéder, pour partir d'un brouillon. */
const PLAN: [who: string, screens: string[], before?: string[]][] = [
  ...PAGES,
  ...TABS.map(([who, name, tabs]): [string, string[]] => [who, tabs.map((t) => `${name.source} | ${t}`)]),
  ['Marchetti', ['/', '/validations', '/statistiques', '/clients']],
  ['Garnier', ['/', '/validations', '/chiffrages']],
  ['Kessler', ['Renfort de l’équipe | chiffrage', 'Renfort de l’équipe | analyse']],
  ['Exploitant', CONSOLE],
];
/** Ces boutons quittent l'écran ou effacent la base : ils ont leurs propres tests. */
const SKIP = /réinitialiser la démonstration|effacer|restaurer une sauvegarde/i,
  PRESSABLE = 'button, [role=menuitem], [role=radio], summary';
const options = {
  locale: 'fr-FR',
  timezoneId: 'Europe/Paris',
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
};
const root = () =>
  document.querySelector('[role=menu]') ?? [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('#contenu')!;

/** Boutons visibles de la fenêtre du dessus, un seul par famille : « Modifier X » et « Modifier Y » comptent pour un. */
const buttons = (p: Page) =>
  p.evaluate(
    ([top, sel]) => {
      const at: Element = new Function(`return (${top})()`)(),
        seen = new Map<string, string>();
      for (const e of at.querySelectorAll<HTMLElement>(sel!)) {
        const name = (e.getAttribute('aria-label') ?? e.innerText).replace(/\s+/g, ' ').trim(),
          key = name
            .replace(/«[^»]*»/g, '«»')
            .replace(/\d[\d\s.,]*/g, '#')
            .replace(/^(Retirer|Modifier|Déplacer|Ouvrir|Dupliquer|Réaffecter|Voir|Supprimer|Écarter|Télécharger) .*/, '$1');
        if (name && e.getBoundingClientRect().width && !seen.has(key)) seen.set(key, name);
      }
      return { page: at.id === 'contenu', list: [...seen] };
    },
    [String(root), PRESSABLE] as const,
  );
const press = (p: Page, name: string) =>
  p.evaluate(
    ([top, sel, name]) => {
      const at: Element = new Function(`return (${top})()`)(),
        e = [...at.querySelectorAll<HTMLButtonElement>(sel!)].find(
          (x) => x.getBoundingClientRect().width && (x.getAttribute('aria-label') ?? x.innerText).replace(/\s+/g, ' ').trim() === name,
        );
      if (!e) return 'absent';
      if (e.disabled) return 'inactif';
      e.scrollIntoView({ block: 'center' });
      e.click();
      return 'ok';
    },
    [String(root), PRESSABLE, name] as const,
  );
/** Remplit ce qui est vide. Sans rien à remplir, change un nombre ou coche une case, pour réveiller un bouton inactif. */
const fill = (p: Page) =>
  p.evaluate((top) => {
    const at: Element = new Function(`return (${top})()`)(),
      all = [...at.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')].filter(
        (e) => e.getBoundingClientRect().width && !e.disabled && !['file', 'search'].includes(e.type),
      );
    const put = (e: HTMLElement, v: string) => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value')!.set!.call(e, v);
      for (const k of ['input', 'change']) e.dispatchEvent(new Event(k, { bubbles: true }));
    };
    const kind: Record<string, string> = {
      date: '2027-02-15',
      time: '10:00',
      number: '3',
      email: 'controle@exemple.fr',
      url: 'https://exemple.fr',
      password: 'Controle-2026-arpente',
    };
    let n = 0;
    for (const e of all) {
      if (e.value || ['checkbox', 'radio'].includes(e.type)) continue;
      const v =
        e instanceof HTMLSelectElement
          ? [...e.options].find((o) => o.value)?.value
          : (kind[e.type] ?? (/numeric|decimal/.test(e.inputMode) ? '3' : 'Texte de contrôle'));
      if (v) {
        put(e, v);
        n++;
      }
    }
    if (!n) {
      const e = all.find((x) => /^\d+$/.test(x.value) && x.type !== 'checkbox'),
        c = all.find((x) => x.type === 'checkbox' && !(x as HTMLInputElement).checked);
      if (e) put(e, String(+e.value + 1));
      c?.click();
    }
  }, String(root));

let seed = '';
test.beforeAll(async () => {
  seed = mkdtempSync(join(tmpdir(), 'adjugo-arpente-'));
  const c = await chromium.launchPersistentContext(seed, options),
    p = await c.newPage();
  await p.goto(HOME);
  await ready(p, 160_000);
  await p.waitForTimeout(2_000);
  await c.close();
});
test.afterAll(() => rmSync(seed, { recursive: true, force: true }));

for (const [who, screens, before] of LIMIT ? PLAN : [])
  for (const screen of screens)
    test(`${who}, ${screen}${before ? ', depuis un brouillon' : ''}`, async () => {
      const dir = mkdtempSync(join(tmpdir(), 'adjugo-ecran-'));
      cpSync(seed, dir, { recursive: true, filter: (f) => !/Singleton/.test(f) });
      const c = await chromium.launchPersistentContext(dir, options),
        p = await c.newPage(),
        faults: string[] = [];
      let path: string[] = [];
      p.on('pageerror', (e) => faults.push(`${path.join(' > ')} : ${e.message}`));
      p.on('dialog', (d) => void d.dismiss());
      try {
        await p.goto(HOME);
        await ready(p);
        if (who === 'Exploitant') {
          await p.getByRole('button', { name: /^Exploitant de la plateforme/ }).click();
          await expect(p.getByRole('navigation', { name: 'Rubriques' }).first()).toBeVisible({ timeout: 20_000 });
        } else await enter(p, who);
        const goto = (h: string) =>
            p.evaluate((x) => {
              location.hash = x;
            }, h),
          [affair, tab] = screen.split(' | ');
        let route = screen;
        if (tab) {
          await goto('/portefeuille?etat=toutes');
          const link = p
            .locator('#contenu')
            .getByRole('link', { name: new RegExp(affair!) })
            .first();
          await expect(link).toBeVisible();
          route = `${(await link.getAttribute('href'))!.slice(1).split('/').slice(0, 3).join('/')}/${tab}`;
        }
        const home = async () => {
          for (let i = 0; i < 4 && (await p.locator('dialog[open]').count()); i++) await p.keyboard.press('Escape');
          await goto('/aide');
          await goto(route);
          await p.waitForTimeout(150);
          await p.waitForFunction(() => !document.querySelector('#contenu [aria-label="Chargement"]'), null, { timeout: 15_000 }).catch(() => {});
          await p
            .waitForFunction(() => (document.querySelector('#contenu') as HTMLElement).innerText.length > 40, null, { timeout: 15_000 })
            .catch(() => {});
          await p.waitForTimeout(200);
        };
        if (before) {
          await home();
          for (const n of before) await expect.poll(() => press(p, n), { timeout: 20_000 }).toBe('ok');
          await p.waitForTimeout(8_000);
        }
        const queue: string[][] = [[]],
          done = new Set<string>();
        let n = 0;
        for (; queue.length && n < LIMIT; n++) {
          path = queue.shift()!;
          await home();
          let state = 'ok';
          for (const [i, name] of path.entries()) {
            const last = i === path.length - 1;
            if (i) await fill(p);
            state = await press(p, name);
            if (state === 'inactif') {
              await fill(p);
              await p.waitForTimeout(120);
              state = await press(p, name);
            }
            if (state === 'absent' && last && i) {
              await home();
              state = await press(p, name);
            }
            if (state === 'inactif') break;
            await p.waitForTimeout(last ? 700 : 350);
          }
          if (await p.getByText('Cet écran ne s’est pas affiché').count()) {
            faults.push(`${path.join(' > ')} : écran cassé`);
            await p.reload();
            await expect(p.locator('#contenu')).toBeVisible();
            continue;
          }
          for (const t of await misread(p)) faults.push(`${path.join(' > ') || 'à l’ouverture'} : affiche « ${t} »`);
          if (state !== 'ok' || path.length >= DEPTH) continue;
          const { page, list } = await buttons(p);
          for (const [key, name] of list) {
            const id = page ? key : `${path.join(' > ')} > ${key}`;
            if (done.has(id) || SKIP.test(name) || (!page && /^(Fermer|Annuler)$/.test(name))) continue;
            done.add(id);
            queue.push(page ? [name] : [...path, name]);
          }
        }
        test.info().annotations.push({ type: 'actions', description: String(n) });
        console.log(`${who}, ${screen} : ${n} actions${queue.length ? `, ${queue.length} laissées` : ''}`);
        expect(faults).toEqual([]);
      } finally {
        await c.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
