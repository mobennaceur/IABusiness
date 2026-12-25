import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';

/** Une seule session de navigateur pour toute la série : la base de démonstration vit dans IndexedDB et met une vingtaine de secondes à se créer. */
export interface App {
  page: Page;
  as(lastName: string): Promise<void>;
  go(route: string): Promise<void>;
  affair(name: string | RegExp, tab?: string): Promise<void>;
  tab(name: string): Promise<void>;
  errors: string[];
}
export const HOME = 'http://127.0.0.1:4173/';
/** Jour situé dans `n` jours, pour un champ de date, puis en toutes lettres comme dans un courriel : les parcours restent valables quel que soit le jour où ils tournent. */
export const inDays = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
export const inWords = (n: number): string =>
  new Date(Date.now() + n * 86_400_000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** L'entrée de la démonstration est prête quand le choix du profil s'affiche. */
export const ready = (page: Page, timeout = 100_000) => expect(page.getByRole('heading', { name: 'Entrer avec un profil' })).toBeVisible({ timeout });
const arrived = async (page: Page) => {
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
  await expect(page.locator('#contenu').getByRole('heading', { level: 1 })).toBeVisible();
};
/** Ouvre un compte depuis l'entrée. Un rôle porté par plusieurs personnes déplie sa liste. */
export async function enter(page: Page, lastName: string): Promise<void> {
  const direct = page.getByRole('button', { name: new RegExp(`${lastName}(?!\\p{L})`, 'u') });
  if (!(await direct.count()))
    for (const more of await page.getByRole('button', { name: /^Autres comptes/ }).all()) {
      await more.click();
      if (await page.getByRole('menuitem', { name: new RegExp(lastName) }).count()) {
        await page.getByRole('menuitem', { name: new RegExp(lastName) }).click();
        return arrived(page);
      }
      await page.keyboard.press('Escape');
    }
  await direct.first().click();
  await arrived(page);
}
/** Onglet d'une affaire, y compris ceux rangés sous « Plus » quand la largeur manque. */
export async function openTab(page: Page, name: string): Promise<void> {
  const bar = page.getByRole('navigation', { name: 'Rubriques de l’affaire' }),
    link = bar.getByRole('link', { name: new RegExp(`^${name}`) });
  if (await link.count()) return link.first().click();
  await page.locator('nav[aria-label="Rubriques de l’affaire"] + div button').first().click();
  await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click();
}
/** Étape en cours, lue sur le parcours de l'affaire. */
export const step = (page: Page, name: string) =>
  expect(page.getByRole('list', { name: 'Étapes de l’affaire' }).locator('[aria-current=step]')).toContainText(name);
export const test = base.extend<object, { app: App }>({
  app: [
    async ({ browser }, use) => {
      const context: BrowserContext = await browser.newContext({
          locale: 'fr-FR',
          timezoneId: 'Europe/Paris',
          viewport: { width: 1440, height: 900 },
          acceptDownloads: true,
          baseURL: HOME,
        }),
        page = await context.newPage(),
        errors: string[] = [];
      // Le moteur de Safari signale comme une erreur une mesure de taille remise à l'image suivante. Rien ne s'interrompt ; tout autre message compte.
      const note = (m: string) => {
        if (!m.startsWith('ResizeObserver loop')) errors.push(m);
      };
      page.on('pageerror', (e) => note(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') note(m.text());
      });
      await page.goto('/');
      await ready(page);
      let current = '';
      const go = async (route: string) => {
        await page.evaluate((r) => {
          location.hash = r;
        }, route);
        await expect(page.locator('#contenu')).toBeVisible();
      };
      const as = async (lastName: string) => {
        for (let i = 0; i < 4 && (await page.locator('dialog[open]').count()); i++) await page.keyboard.press('Escape');
        if (current === lastName) return;
        if (current) {
          await page.locator('header').first().locator('button[aria-haspopup=menu]').last().click();
          await page.getByRole('menuitem', { name: 'Changer de profil' }).click();
          await ready(page, 15_000);
        }
        await enter(page, lastName);
        current = lastName;
        await expect(page.locator('header').first()).toContainText(lastName);
      };
      await use({
        page,
        as,
        go,
        errors,
        tab: (n) => openTab(page, n),
        async affair(name, tab) {
          await go('/portefeuille?etat=toutes');
          await page.locator('#contenu').getByRole('link', { name }).first().click();
          await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
          if (tab) await openTab(page, tab);
        },
      });
      await context.close();
    },
    { scope: 'worker', timeout: 140_000 },
  ],
});
export { expect };
