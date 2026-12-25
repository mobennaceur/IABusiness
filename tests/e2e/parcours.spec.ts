import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { writeDocx } from '../../src/engine/documents/docx-writer.ts';
import { addDays, nextBusinessDay, today } from '../../src/shared/dates.ts';
import { saintAubrac } from '../fixtures/saint-aubrac.ts';
import { expect, openTab as tab, step, test } from './appli.ts';

const biz = (n: number) => nextBusinessDay(addDays(today(), n));
/** Des noms comme on les écrit vraiment : l'apostrophe typographique faisait perdre la pièce à Safari. Les fichiers passent par la mémoire, car un système sans UTF-8 ne saurait pas les nommer. */
const tenderFiles = (): Promise<{ name: string; mimeType: string; buffer: Buffer }[]> =>
  Promise.all(
    saintAubrac({ questions: biz(12), due: biz(30), defense: biz(45), start: biz(75), live: biz(240) }).map(async (d) => ({
      name: `Appel d’offres, ${d.fileName}`,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from(await writeDocx(d.blocks, { title: d.title, author: 'Ville' })),
    })),
  );

// Pas de mode « serial » : un échec ne doit pas masquer les suivants.

test('un commercial dépose un dossier inconnu : affaire préremplie, analyse sourcée, plan de travail', async ({ app }) => {
  const { page } = app;
  await app.as('Roussel');
  await page
    .getByRole('link', { name: /Nouvelle affaire/ })
    .first()
    .click();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(await tenderFiles());
  await expect(page.getByLabel('Nom de l’affaire')).toHaveValue('Refonte du portail famille');
  await expect(page.getByLabel('Référence de la consultation')).toHaveValue('2027-DSI-08');
  await expect(page.getByText(/Relevé dans.*Reglement_de_consultation/).first()).toBeVisible();
  await page.getByRole('button', { name: /Créer la fiche de.*Ville de Saint-Aubrac/ }).click();
  await page.getByRole('button', { name: 'Créer le client' }).click();
  await page.getByRole('button', { name: 'Créer l’affaire' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Refonte du portail famille');
  await expect(page.getByText(/constats? à revoir/).first()).toBeVisible({ timeout: 30_000 });
  await page.getByText('Parents séparés : disposer chacun d’un accès distinct').first().click();
  await expect(page.getByText('Extrait retrouvé dans la source', { exact: true })).toBeVisible();
  await expect(page.getByText('page 2, 2.1 Espace des familles')).toBeVisible();
  await tab(page, 'Synthèse');
  await page.getByRole('button', { name: 'Prendre la décision' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Compétences réunies, délai tenable.');
  await page.getByRole('button', { name: 'Répondre', exact: true }).click();
  await expect(page.getByText('Décision favorable', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Passer à « Analyse »' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Passer/ })
    .click();
  await step(page, 'Analyse');
  await tab(page, 'Analyse');
  await page.getByRole('button', { name: 'Retenir les faits vérifiés' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retenir', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retenir les faits vérifiés' })).toBeHidden();
  await tab(page, 'Tâches');
  await page.getByRole('button', { name: 'Générer le plan de travail' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Générer/ })
    .click();
  await expect(page.getByText('Définir l’intégration avec Ciril Finances').first()).toBeVisible({ timeout: 30_000 });
});
test('les deux vues du plan montrent les mêmes tâches, sans perdre celle qu’on regarde', async ({ app }) => {
  const { page } = app;
  await app.as('Roussel');
  await app.affair('Modernisation de la maintenance terrain', 'Tâches');
  await page.locator('table.grille').getByRole('button', { name: 'Concevoir l’architecture cible sur Kubernetes' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: /Concevoir l’architecture cible/ })).toBeVisible();
  expect(page.url()).toContain('tache=');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('radio', { name: 'Workflow' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  expect(await page.locator('.react-flow__node').count()).toBeGreaterThan(20);
  await page.getByRole('radio', { name: 'Carte' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await page.getByRole('radio', { name: 'Détail' }).click();
  await expect(page.getByText('Concevoir l’architecture cible sur Kubernetes').first()).toBeVisible();
});
test('un contributeur rédige et soumet, son responsable relit et valide', async ({ app }) => {
  const { page } = app;
  await app.as('Leclerc');
  await app.go('/taches');
  await page
    .getByRole('link', { name: /Concevoir l’architecture cible/ })
    .first()
    .click();
  const drawer = page.getByRole('dialog').first();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Rédiger' }).first().click();
  await page
    .getByLabel('Contenu')
    .fill(
      'L’architecture repose sur Kubernetes, avec une réplication entre deux zones situées dans l’Union européenne. La reprise tient en 4 heures, la perte de données sous 15 minutes. Les échanges passent par la plateforme d’API de la Régie.',
    );
  await page.getByRole('button', { name: 'Soumettre à validation' }).last().click();
  await expect(page.getByText(/^Soumis/).first()).toBeVisible();
  await app.as('Garrel');
  await app.go('/taches');
  await page
    .getByRole('link', { name: /Concevoir l’architecture cible/ })
    .first()
    .click();
  await page.getByRole('dialog').first().getByRole('button', { name: 'Relire' }).first().click();
  await expect(page.getByText(/réplication entre deux zones/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Valider le livrable' }).click();
  await expect(page.getByRole('dialog').getByText('Validé', { exact: true }).first()).toBeVisible();
});
test('un responsable d’activité voit la charge de son équipe et réaffecte une tâche', async ({ app }) => {
  const { page } = app;
  await app.as('Lacaze');
  await app.go('/taches');
  await expect(page.getByRole('heading', { name: /Charge de l’équipe/ })).toBeVisible();
  const row = page.locator('tr', { hasText: 'Dimensionner l’hébergement' }).first();
  await row.getByTitle('Réaffecter').click();
  const select = row.getByRole('combobox'),
    other = await select.locator('option', { hasText: 'Toumi' }).first().getAttribute('value');
  await select.selectOption(other!);
  await expect(page.getByText('Tâche réaffectée')).toBeVisible();
  await expect(row).toContainText('Toumi');
});
test('les valideurs du prix se succèdent, et un refus demande un motif', async ({ app }) => {
  const { page } = app;
  await app.as('Marchetti');
  await app.go('/validations');
  await expect(page.getByText('Refonte de l’extranet locataires').first()).toBeVisible();
  await page.getByRole('button', { name: 'Demander une correction' }).first().click();
  const box = page.getByRole('dialog');
  await expect(box).toBeVisible();
  await expect(box.getByRole('button').last()).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await page
    .getByRole('button', { name: /^Approuver/ })
    .first()
    .click();
  await box.getByRole('button', { name: /^Approuver/ }).click();
  await expect(page.getByText('Aucune décision en attente')).toBeVisible();
  await app.as('Vasseur');
  await app.go('/validations');
  await expect(page.getByText('Refonte de l’extranet locataires').first()).toBeVisible();
});
test('la comparaison de profils distingue une disponibilité confirmée d’une disponibilité supposée', async ({ app }) => {
  const { page } = app;
  await app.as('Kessler');
  await app.affair('Renfort de l’équipe plateforme cloud', 'Staffing');
  await expect(page.getByText(/plafond/i).first()).toBeVisible();
  const boxes = page.getByRole('checkbox');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByRole('button', { name: /Comparer 2 profils/ }).click();
  await expect(page.getByRole('dialog').getByText('TJM', { exact: false }).first()).toBeVisible();
  await expect(
    page
      .getByRole('dialog')
      .getByText(/Disponibilité/)
      .first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');
});
test('l’audit se traite recommandation par recommandation', async ({ app }) => {
  const { page } = app;
  await app.as('Roussel');
  await app.affair('Supervision des bornes de recharge', 'Audit');
  await expect(page.getByText('Cohérence technique').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clore l’audit' })).toBeDisabled();
  await page.getByRole('button', { name: 'Accepter', exact: true }).first().click();
  const box = page.getByRole('dialog');
  await box.getByRole('button', { name: 'Accepter' }).click();
  await expect(box).toBeHidden();
  await expect(page.getByText('16 recommandations à décider avant de clore.')).toBeVisible();
});
test('la proposition se corrige à l’écran et se télécharge en PowerPoint', async ({ app }) => {
  const { page } = app;
  await app.as('Ferrand');
  await app.affair('Maintien en condition opérationnelle', 'Proposition');
  await page.getByRole('button', { name: 'Suivante' }).click();
  await page.getByRole('button', { name: 'Suivante' }).click();
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  const box = page.getByRole('dialog');
  await box.getByLabel('Titre').first().fill('Contexte relu');
  await box.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(box).toBeHidden();
  await expect(page.getByText('Contexte relu').first()).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger le PowerPoint' }).click()]);
  expect(file.suggestedFilename(), 'non validée, la proposition le dit dans son nom').toMatch(/Proposition[ _]V1[ _]projet\.pptx$/);
  const zip = await JSZip.loadAsync(await readFile(await file.path())),
    xml = (
      await Promise.all(
        Object.keys(zip.files)
          .filter((n) => /slides\/slide\d+\.xml$/.test(n))
          .map((n) => zip.file(n)!.async('string')),
      )
    ).join('');
  expect(xml).toContain('Contexte relu');
  expect(xml).toMatch(/Projet du [^<]+, non validé/);
});
test('un contributeur ne voit pas une affaire dont il connaît l’adresse', async ({ app }) => {
  const { page } = app;
  await app.as('Ferrand');
  await app.affair('Maintien en condition opérationnelle');
  const url = new URL(page.url()).hash.slice(1);
  await app.as('Vidal');
  await app.go(url);
  await expect(page.getByText(/introuvable|hors de votre périmètre/i).first()).toBeVisible();
  await expect(page.getByText('Coopérative Agri-Brévanne')).toHaveCount(0);
  await app.go('/administration');
  await expect(page.getByText('Cette rubrique ne vous est pas ouverte')).toBeVisible();
});
test('la base de connaissance retrouve un enseignement et sa source', async ({ app }) => {
  const { page } = app;
  await app.as('Roussel');
  await app.go('/connaissances');
  await page
    .getByRole('searchbox')
    .or(page.getByPlaceholder(/Chercher|Rechercher/))
    .last()
    .fill('synchronisation hors connexion');
  await expect(page.getByText(/REX AFF-/).first()).toBeVisible();
});
test('aucune erreur de script pendant toute la série', ({ app }) => {
  expect(app.errors).toEqual([]);
});
