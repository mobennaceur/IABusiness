import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';

/** Une seule session de navigateur pour toute la série : la base de démonstration vit dans IndexedDB et met une dizaine de secondes à se créer. */
export interface App { page: Page; as(lastName: string): Promise<void>; go(route: string): Promise<void>; affair(name: string | RegExp, tab?: string): Promise<void>; errors: string[] }
const ROLES = ['Commercial', 'Responsable d’activité', 'Contributeur', 'Directeur de division', 'Direction commerciale', 'Autorité financière', 'Administrateur'];
export const test = base.extend<object, { app: App }>({
  app: [async ({ browser }, use) => {
    const context: BrowserContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1440, height: 900 }, acceptDownloads: true, baseURL: 'http://127.0.0.1:4190/' }), page = await context.newPage(), errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('/'); await expect(page.getByText(/compte de démonstration/i).first()).toBeVisible({ timeout: 80_000 });
    let current = '';
    const go = async (route: string) => { await page.evaluate((r) => { location.hash = r; }, route); await expect(page.locator('#contenu')).toBeVisible(); };
    const as = async (lastName: string) => {
      for (let i = 0; i < 4 && (await page.locator('dialog[open]').count()); i++) await page.keyboard.press('Escape');
      if (current === lastName) return;
      if (current) { await page.getByLabel('Changer de compte').click(); await expect(page.getByText(/compte de démonstration/i).first()).toBeVisible(); }
      for (const r of ROLES) { await page.getByRole('radio', { name: r, exact: true }).click(); const b = page.locator('main li button', { hasText: lastName }); if (await b.count()) { await b.first().click(); current = lastName; break; } }
      await expect(page.locator('#contenu')).toBeVisible(); expect(current, `compte ${lastName}`).toBe(lastName);
    };
    await use({ page, as, go, errors, async affair(name, tab) { await go('/portefeuille?etat=toutes'); await page.locator('table').getByRole('link', { name }).first().click(); await expect(page.getByRole('heading', { level: 1 })).toContainText(name); if (tab) await page.getByRole('navigation', { name: 'Rubriques de l’affaire' }).getByRole('link', { name: new RegExp(`^${tab}`) }).click(); } });
    await context.close();
  }, { scope: 'worker', timeout: 120_000 }],
});
export { expect };
