import { expect, test } from '@playwright/test';

/** Le moteur local est partagé entre les onglets : effacer les données depuis l'un ne doit pas laisser l'autre en panne. */
test('réinitialiser la démonstration depuis un onglet laisse l’autre utilisable', async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1440, height: 900 }, baseURL: 'http://127.0.0.1:4190/' }), one = await context.newPage(), choice = (p: typeof one) => p.getByText(/compte de démonstration/i).first();
  await one.goto('/'); await expect(choice(one)).toBeVisible({ timeout: 80_000 });
  await one.locator('main li button', { hasText: 'Roussel' }).click(); await expect(one.locator('#contenu')).toBeVisible();
  // Chaque onglet a sa session : deux rôles se montrent côte à côte.
  const two = await context.newPage(), enter = async () => { await two.locator('main li button', { hasText: 'Kessler' }).click(); await expect(two.locator('#contenu')).toBeVisible(); };
  await two.goto('/'); await expect(choice(two)).toBeVisible(); await enter();

  await one.getByRole('button', { name: 'Réinitialiser la démonstration' }).click();
  await one.getByRole('dialog').getByRole('button', { name: /effacer|réinitialiser/i }).click();
  await expect(choice(one)).toBeVisible({ timeout: 80_000 });
  await one.locator('main li button', { hasText: 'Roussel' }).click(); await expect(one.locator('#contenu')).toBeVisible();

  // La session du second onglet a disparu avec la base : il revient au choix du compte, puis fonctionne.
  await two.evaluate(() => { location.hash = '/portefeuille'; });
  await expect(choice(two)).toBeVisible({ timeout: 30_000 }); await enter();
  await two.evaluate(() => { location.hash = '/portefeuille?etat=toutes'; });
  await expect(two.getByRole('heading', { level: 1, name: 'Portefeuille des offres' })).toBeVisible(); await expect(two.locator('table tbody tr').first()).toBeVisible();
  await context.close();
});
