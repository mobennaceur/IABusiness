import { expect, test } from '@playwright/test';
import { enter, HOME, ready } from './appli.ts';

/** Le moteur local est partagé entre les onglets : effacer les données depuis l'un ne doit pas laisser l'autre en panne. */
test('réinitialiser la démonstration depuis un onglet laisse l’autre utilisable', async ({ browser }) => {
  test.setTimeout(200_000);
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1440, height: 900 }, baseURL: HOME }),
    one = await context.newPage(),
    two = await context.newPage();
  await one.goto('/');
  await ready(one);
  await enter(one, 'Roussel');
  // Chaque onglet a sa session : deux rôles se montrent côte à côte.
  await two.goto('/');
  await ready(two);
  await enter(two, 'Kessler');
  await expect(one.locator('header').first()).toContainText('Roussel');

  await one.locator('header').first().locator('button[aria-haspopup=menu]').last().click();
  await one.getByRole('menuitem', { name: 'Réinitialiser la démonstration' }).click();
  await one.getByRole('dialog').getByRole('button', { name: 'Effacer et recommencer' }).click();
  await ready(one);
  await enter(one, 'Roussel');

  // La session du second onglet a disparu avec la base : il revient au choix du profil, puis fonctionne.
  await two.evaluate(() => {
    location.hash = '/portefeuille';
  });
  await ready(two, 40_000);
  await enter(two, 'Kessler');
  await two.evaluate(() => {
    location.hash = '/portefeuille?etat=toutes';
  });
  await expect(two.getByRole('heading', { level: 1, name: 'Portefeuille' })).toBeVisible();
  await expect(two.locator('#contenu').getByRole('link', { name: 'Renfort de l’équipe plateforme cloud' }).first()).toBeVisible();
  await context.close();
});
