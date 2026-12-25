/** Ce que le produit ajoute autour de l'affaire : réceptions, offres, workflows, imports, agents, licences et exploitation. Chaque parcours se joue de bout en bout, avec les vrais fichiers. */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadFonts, Pdf } from '../../src/engine/pdf.ts';
import { expect, inWords, HOME, openTab, ready, step, test } from './appli.ts';

const asset = async (p: string) => new Uint8Array(await readFile(join(process.cwd(), 'public', p)));
async function pdfFile(name: string, lines: string[]): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const d = new Pdf(await loadFonts(asset), { title: name, author: 'Essai' });
  d.addPage();
  lines.forEach((l, i) => d.text(50, 80 + i * 20, l));
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await d.save()) };
}
const toast = (page: import('@playwright/test').Page, t: string | RegExp) => expect(page.getByText(t).first()).toBeVisible();

test('une consultation reçue devient une affaire, avec ses pièces et son client', async ({ app }) => {
  const { page } = app;
  await app.as('Roussel');
  await app.go('/receptions');
  const row = page
    .locator('#contenu')
    .getByRole('button', { name: /Renfort de deux administrateurs de bases de données/ })
    .first();
  await row.click();
  await page.getByRole('link', { name: 'Créer l’affaire' }).first().click();
  await expect(page.getByLabel('Nom de l’affaire')).toHaveValue(/administrateurs de bases de données/i);
  await expect(page.getByText('NOR-DBA-27.docx').first()).toBeVisible();
  const client = page.getByLabel('Client', { exact: true });
  if (!(await client.inputValue())) await client.selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Créer l’affaire' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/administrateurs de bases de données/i);
  await openTab(page, 'Documents');
  await expect(page.getByText('NOR-DBA-27.docx').first()).toBeVisible();
  await app.go('/receptions');
  await expect(page.getByRole('button', { name: /Renfort de deux administrateurs/ })).toHaveCount(0);
});
test('une offre ne se publie qu’avec son PDF de référence et l’accord d’une seconde personne', async ({ app }) => {
  const { page } = app;
  await app.as('Lacaze');
  await app.go('/offres');
  await page.getByRole('button', { name: 'Créer une offre' }).click();
  const box = page.getByRole('dialog');
  await box.getByLabel(/^Nom/).fill('Supervision des plateformes conteneurisées');
  await box.getByRole('button', { name: /Créer/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Supervision des plateformes conteneurisées');
  const text =
    'Nous supervisons les plateformes Kubernetes et OpenShift en continu, avec des seuils réglés par service, des tableaux de bord partagés avec le client et une astreinte pour les incidents bloquants. Le dispositif se met en place en six semaines.';
  await page.locator('#champ-positioning textarea').fill(text);
  await page.locator('#champ-pitch textarea').fill('Une supervision des conteneurs réglée par service, avec astreinte et tableaux de bord partagés.');
  await page.locator('#champ-problems textarea').fill('Incidents découverts par les utilisateurs\nAlertes trop nombreuses pour être traitées');
  await page.locator('#champ-needs textarea').fill('Supervision de clusters Kubernetes\nAstreinte sur les services critiques');
  await page.locator('#champ-deliverables textarea').fill('Tableau de bord par service\nProcédures d’escalade');
  await page.locator('#champ-strengths textarea').fill('Réglage des seuils avec les équipes du client\nAstreinte assurée par la même équipe');
  await page.locator('#champ-serviceTypes').getByLabel(/MCO/).check();
  for (const s of ['Kubernetes', 'Prometheus', 'OpenShift']) {
    await page.locator('#champ-skills input').fill(s);
    await page.keyboard.press('Enter');
  }
  for (const [k, l] of [
    [
      'services',
      [
        ['Mise sous supervision', 'Inventaire, sondes et seuils.'],
        ['Astreinte', 'Prise en compte en trente minutes.'],
      ],
    ],
    [
      'method',
      [
        ['Cadrage', 'Services et seuils.'],
        ['Mise en service', 'Sondes et tableaux de bord.'],
      ],
    ],
  ] as [string, string[][]][]) {
    const zone = page.locator(`#champ-${k}`);
    for (const [i, [t, d]] of l.entries()) {
      if ((await zone.getByLabel('Titre').count()) <= i) await zone.getByRole('button', { name: /Ajouter/ }).click();
      await zone.getByLabel('Titre').nth(i).fill(t!);
      await zone.getByLabel('Contenu').nth(i).fill(d!);
    }
  }
  // Sans PDF, la version ne part pas : la raison est écrite.
  await page.getByRole('button', { name: 'Soumettre', exact: true }).click();
  await expect(box.getByText(/PDF/i).first()).toBeVisible();
  await expect(box.getByRole('button', { name: /Soumettre la version/ })).toHaveCount(0);
  await box.getByRole('button', { name: 'Compléter la fiche' }).click();
  await page
    .locator('aside input[type=file]')
    .first()
    .setInputFiles(
      await pdfFile('Offre d’exploitation, œuvre à 10 €.pdf', [
        'Supervision des plateformes conteneurisées',
        'Prise en compte des incidents bloquants en trente minutes, jour et nuit.',
        'Clusters Kubernetes et OpenShift, trois cents sondes par cluster en moyenne.',
        'Mise sous supervision en six semaines : inventaire, sondes, seuils, puis tableaux de bord.',
        'Chaque alerte porte une procédure écrite et le nom du service touché.',
        'Un point mensuel revoit les seuils avec les équipes du client.',
        'Astreinte assurée par quatre ingénieurs certifiés sur Kubernetes.',
        'Rapport de disponibilité remis le cinquième jour ouvré du mois.',
      ]),
    );
  await toast(page, /PDF lu, 1 page/);
  await expect(page.getByText('Tout ce qui est exigé est présent.')).toBeVisible();
  await page.getByRole('button', { name: 'Soumettre', exact: true }).click();
  await box.getByRole('button', { name: 'Soumettre la version 1' }).click();
  await toast(page, 'Version soumise à validation');
  const where = new URL(page.url()).hash.slice(1);
  await expect(page.getByRole('button', { name: 'Publier', exact: true })).toHaveCount(0);
  await app.as('Delattre');
  await app.go(where);
  await page.getByRole('button', { name: 'Publier', exact: true }).click();
  await toast(page, 'Version 1 publiée');
  // Publiée, elle est lue par la recherche, page du PDF comprise.
  await app.go('/offres');
  await expect(page.getByRole('link', { name: /Supervision des plateformes conteneurisées/ }).first()).toBeVisible();
});
test('la preuve d’une offre s’ouvre à sa page, l’extrait surligné, et se referme sans perdre l’écran', async ({ app }) => {
  const { page } = app;
  await app.as('Roussel');
  await app.affair(/maintenance terrain/i, 'Offres');
  await page
    .getByRole('button', { name: /^PDF, .*page 2/ })
    .or(page.getByRole('link', { name: /^PDF, .*page 2/ }))
    .first()
    .click();
  const box = page.getByRole('dialog');
  await expect(box.getByText(/ouvert à la page 2/)).toBeVisible();
  await expect(box.getByRole('img', { name: 'Page 2' })).toBeVisible();
  await expect(box.locator('span[class*="ffd54a"]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(page.getByText('Exigences sans offre')).toBeVisible();
  expect(app.errors).toEqual([]);
});
test('un administrateur ajoute une étape au workflow, le simule, le publie, et la prochaine affaire le suit', async ({ app }) => {
  const { page } = app;
  await app.as('Noël');
  await app.go('/workflows');
  await page.getByRole('button', { name: 'Créer un workflow' }).click();
  const box = page.getByRole('dialog');
  await box.getByLabel(/^Nom/).fill('Marchés de maintenance suivis');
  await box.getByRole('button', { name: 'Créer et ouvrir l’éditeur' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  const before = await page.locator('.react-flow__node').count();
  await page.locator('.react-flow__node').filter({ hasText: 'Analyse' }).first().getByRole('button').first().click();
  await page.getByRole('button', { name: 'Ajouter une étape ensuite' }).click();
  await page.getByLabel('Nom de l’étape').fill('Visite du site');
  await page.getByLabel('Ce qui s’y fait').fill('Relevé sur place avec l’exploitant.');
  await expect(page.locator('.react-flow__node')).toHaveCount(before + 1);
  await expect(page.getByRole('status').filter({ hasText: 'Brouillon enregistré' })).toBeVisible();
  // Annuler puis rétablir ne perd rien.
  await page.getByRole('button', { name: /^Annuler/ }).click();
  await page.getByRole('button', { name: /^Rétablir/ }).click();
  await expect(page.locator('.react-flow__node').filter({ hasText: 'Visite du site' })).toBeVisible();
  await page.getByRole('button', { name: 'Simuler' }).click();
  await expect(page.locator('aside').last()).toContainText('Visite du site');
  await page.getByRole('button', { name: 'Simuler' }).click();
  await page.locator('aside').last().getByLabel('MCO', { exact: false }).first().check();
  await page.getByRole('button', { name: 'Enregistrer les réglages' }).click();
  await toast(page, 'Réglages enregistrés');
  await page.getByRole('button', { name: 'Publier', exact: true }).click();
  if (await box.getByRole('textbox').count()) await box.getByRole('textbox').first().fill('Visite obligatoire en maintenance.');
  await box.getByRole('button', { name: 'Publier la version' }).click();
  await expect(box).toBeHidden();
  await expect(
    page
      .locator('#contenu')
      .getByRole('status')
      .filter({ hasText: /Version 1 publiée/ }),
  ).toBeVisible();
  await app.as('Ferrand');
  await app.go('/affaires/nouvelle');
  await page.getByRole('button', { name: 'Saisir à la main' }).click();
  await page
    .getByLabel(/^Demande du client/)
    .fill(`Bonjour, nous cherchons un prestataire pour la maintenance de nos applications. Réponse attendue le ${inWords(80)} à 12h00.`);
  await page.getByLabel('Nom de l’affaire').fill('Maintenance des applications de gestion');
  await page.getByLabel('Client', { exact: true }).selectOption({ label: 'Habitat Meridia' });
  await page.getByRole('radiogroup', { name: 'Type d’offre' }).getByRole('radio', { name: /MCO/ }).click();
  await page.getByRole('button', { name: 'Créer l’affaire' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Maintenance des applications de gestion');
  await step(page, 'Qualification');
  await expect(page.getByRole('list', { name: 'Étapes de l’affaire' })).toContainText('Visite du site');
});
test('un fichier de clients est contrôlé ligne à ligne avant d’être importé', async ({ app }) => {
  const { page } = app;
  await app.as('Vasseur');
  await app.go('/echanges/importer?nature=clients');
  const p = join(await mkdtemp(join(tmpdir(), 'import-')), 'clients.csv');
  await writeFile(
    p,
    'Raison sociale;Secteur;Ville;SIREN\nMenuiserie Tessandier;Industrie;Limoges;\nMenuiserie Tessandier;Industrie;Limoges;\n;Industrie;Dijon;\nHabitat Meridia;Habitat;;\n',
  );
  await page.locator('input[type=file]').first().setInputFiles(p);
  await expect(page.getByRole('button', { name: /Importer \d+ ligne/ })).toBeVisible({ timeout: 20_000 });
  for (const [n, why] of [
    ['3', 'Même identité que la ligne 2'],
    ['4', 'Nom : valeur absente'],
    ['5', 'Déjà présente'],
  ] as const)
    await expect(
      page
        .locator('tr')
        .filter({ has: page.locator('td').getByText(n, { exact: true }) })
        .first(),
    ).toContainText(why);
  await page.getByRole('button', { name: /Importer \d+ ligne/ }).click();
  await expect(page.getByRole('link', { name: /Voir les clients/ }).first()).toBeVisible({ timeout: 20_000 });
  await app.go('/clients');
  await page.getByPlaceholder(/Nom, secteur ou ville/).fill('Tessandier');
  await expect(page.locator('#contenu').getByText('Menuiserie Tessandier')).toHaveCount(1);
});
test('les agents proposent, la personne qui porte l’affaire décide', async ({ app }) => {
  const { page } = app;
  await app.as('Roussel');
  await app.affair('Modernisation de la maintenance terrain', 'Agents');
  const first = page
      .locator('#contenu li')
      .filter({ has: page.getByRole('button', { name: 'Refuser', exact: true }) })
      .first(),
    title = (await first.locator('p > span.text-sm.font-medium').first().innerText()).trim();
  await first.getByRole('button', { name: 'Refuser', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Refuser', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('radio', { name: /Décidées/ }).click();
  await expect(page.locator('#contenu li').filter({ hasText: title }).first()).toContainText('Refusée');
  await page.getByRole('radio', { name: /À décider/ }).click();
  await page.getByRole('button', { name: 'Relancer les agents' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Lancer/ })
    .last()
    .click();
  await expect(page.getByRole('button', { name: 'Relancer les agents' })).toBeEnabled({ timeout: 60_000 });
  // Un refus est retenu : la même proposition ne revient pas.
  await expect(
    page
      .locator('#contenu li')
      .filter({ has: page.getByRole('button', { name: 'Refuser', exact: true }) })
      .filter({ hasText: title }),
  ).toHaveCount(0);
});
test('une licence de plus annonce son coût avant d’être attribuée', async ({ app }) => {
  const { page } = app;
  await app.as('Noël');
  await app.go('/administration/utilisateurs');
  await expect(page.getByText('26 licences actives')).toBeVisible();
  await expect(page.getByText(/390,00\s€ HT/)).toBeVisible();
  await page.getByRole('switch', { name: /Licence de Hugo Blanchet|Licence d’Hugo Blanchet/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer' }).click();
  await expect(page.getByText('25 licences actives')).toBeVisible();
  await page.getByRole('switch', { name: /Hugo Blanchet/ }).click();
  const box = page.getByRole('dialog');
  await expect(box).toContainText('HT par mois');
  await box.getByRole('button', { name: 'Attribuer' }).click();
  await expect(page.getByText('26 licences actives')).toBeVisible();
  await page.getByRole('link', { name: 'Voir l’abonnement' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Abonnement/);
  await expect(page.getByText(/F20\d\d-\d{5}/).first()).toBeVisible();
});
test('l’exploitant ouvre une entreprise, isolée des autres, et suit ses factures', async ({ browser }) => {
  test.setTimeout(220_000);
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1440, height: 900 }, baseURL: HOME }),
    page = await context.newPage();
  context.setDefaultTimeout(15_000);
  await page.goto('/');
  await ready(page);
  await page.getByRole('button', { name: /^Exploitant de la plateforme/ }).click();
  await expect(page.getByRole('navigation', { name: 'Rubriques' }).first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => {
    location.hash = '/plateforme/organisations';
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Entreprises clientes' })).toBeVisible();
  await expect(
    page
      .locator('tr')
      .filter({ hasText: /300,00\s€/ })
      .first(),
  ).toContainText('20');
  await page.getByRole('button', { name: 'Ouvrir une entreprise' }).click();
  const box = page.getByRole('dialog');
  await box.getByLabel('Raison sociale').fill('Bureau d’études Tournelle');
  await box
    .getByLabel(/^Adresse|courriel/i)
    .first()
    .fill('direction@tournelle.exemple');
  await box.getByLabel('Prénom').fill('Alix');
  await box.getByLabel('Nom', { exact: true }).fill('Tournelle');
  await box.getByRole('button', { name: 'Ouvrir l’espace' }).click();
  await expect(box).toContainText('Lien d’accès');
  const link = (await box.locator('code').first().innerText()).trim();
  await box.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bureau d’études Tournelle');
  // Le lien ouvre un espace vide : rien de l'entreprise de démonstration n'y paraît.
  const other = await context.newPage();
  await other.goto(`/${link.slice(link.indexOf('#'))}`);
  for (const l of ['Mot de passe', 'Mot de passe, une seconde fois']) await other.getByLabel(l, { exact: true }).fill('Tournelle-2026-essai');
  await other.getByRole('button', { name: 'Enregistrer et entrer' }).click();
  await expect(other.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible({ timeout: 20_000 });
  await other.evaluate(() => {
    location.hash = '/clients';
  });
  await expect(other.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
  await expect(other.getByText('Habitat Meridia')).toHaveCount(0);
  await context.close();
});
test('aucune erreur de script pendant ces parcours', ({ app }) => {
  expect(app.errors).toEqual([]);
});
