/** Écrans ajoutés ou corrigés à la suite de la revue : chacun est joué comme une personne le ferait. */
import { expect, test } from './appli.ts';

test('une demande reçue par courriel devient une pièce du dossier, lue et citée', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.go('/affaires/nouvelle'); await page.getByRole('button', { name: 'Saisir à la main' }).click();
  await page.getByLabel(/^Demande du client/).fill('Bonjour, nous cherchons un prestataire pour notre portail.\n\nLe portail doit permettre à l’usager de réserver un créneau de rendez-vous.\n\nVotre réponse est attendue au plus tard le 15 février 2027 à 12h00.');
  await page.getByLabel('Nom de l’affaire').fill('Portail de rendez-vous'); await page.getByLabel('Client', { exact: true }).selectOption({ label: 'Habitat Meridia' }); await page.getByRole('button', { name: 'Créer l’affaire' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Portail de rendez-vous'); await page.getByText(/réserver un créneau de rendez-vous/i).first().click({ timeout: 30_000 }); await expect(page.getByRole('complementary').getByText('Demande du client', { exact: false }).first()).toBeVisible(); await expect(page.getByText('Extrait retrouvé dans la source', { exact: true })).toBeVisible();
  // Rien n'est encore décidé : ni plan, ni prix, ni audit ne sont proposés.
  const tab = (n: string) => page.getByRole('navigation', { name: 'Rubriques de l’affaire' }).getByRole('link', { name: new RegExp(`^${n}`) }).click();
  await tab('Tâches'); await expect(page.getByRole('button', { name: 'Générer le plan de travail' })).toBeHidden(); await expect(page.getByRole('link', { name: 'Prendre la décision de répondre' })).toBeVisible(); await tab('Chiffrage'); await expect(page.getByText(/prenez d’abord la décision de répondre/)).toBeVisible(); await expect(page.getByRole('button', { name: 'Établir le chiffrage' })).toBeHidden(); await tab('Audit'); await expect(page.getByRole('button', { name: 'Lancer l’audit' })).toBeHidden();
});
test('une ligne de prix retirée se remet telle qu’elle était', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.affair('Modernisation de la maintenance terrain', 'Chiffrage'); await page.getByRole('button', { name: 'Établir le chiffrage' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Chiffrer' }).click();
  const total = page.getByRole('region', { name: 'Synthèse du prix' }).locator('p').nth(1), title = 'Formation de 620 techniciens'; await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible({ timeout: 30_000 }); const before = await total.innerText();
  await page.getByRole('button', { name: `Retirer ${title}` }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Retirer', exact: true }).click(); await expect(page.getByRole('button', { name: title, exact: true })).toBeHidden(); await expect(total).not.toHaveText(before);
  await page.getByText('1 ligne retirée de cette version').click(); await page.getByRole('button', { name: 'Remettre' }).click(); await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible(); await expect(total).toHaveText(before);
});
test('le refus d’une anomalie bloquante se demande à une direction', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.affair('Supervision des bornes de recharge', 'Audit'); await page.getByRole('button', { name: 'Demander un refus' }).first().click(); const box = page.getByRole('dialog'), send = box.getByRole('button', { name: 'Transmettre la demande' });
  await expect(send).toBeDisabled(); await box.getByRole('textbox').fill('Lecture nocturne déjà acceptée par le client en réunion.'); await send.click(); await expect(page.getByText('En attente d’une direction.').first()).toBeVisible(); await expect(page.getByText(/Refus demandé par Camille Roussel/).first()).toBeVisible();
});
test('chaque compte arrive chez lui, même quand un autre vient de sortir d’une affaire', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.affair('Refonte de l’extranet locataires', 'Chiffrage'); expect(page.url()).toContain('/affaires/'); await app.as('Kessler'); await expect(page.getByRole('heading', { level: 1 })).toContainText('Nadia'); expect(page.url()).not.toContain('/affaires/');
  await app.as('Noël'); await expect(page.getByRole('heading', { level: 1 })).toHaveText('Administration'); await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByText('Vue d’ensemble')).toBeHidden();
});
test('un profil disponible après le démarrage demande une explication', async ({ app }) => {
  const { page } = app; await app.as('Kessler'); await app.affair('Renfort de l’équipe plateforme cloud', 'Staffing'); await expect(page.getByText('Responsabilités')).toBeVisible();
  await app.as('Lacaze'); await app.go('/staffing?vue=vivier'); await page.getByRole('button', { name: 'Grégoire Maslin' }).click(); await page.getByRole('button', { name: 'Mettre à jour la disponibilité' }).click(); const box = page.getByRole('dialog').last(); await box.getByLabel('Disponible à partir du').fill('2027-06-01'); await box.getByLabel('Vérifiée auprès de').fill('Échange avec son responsable ce jour'); await box.getByRole('button', { name: 'Enregistrer' }).click(); await expect(page.getByText('Disponibilité enregistrée')).toBeVisible();
  await app.as('Kessler'); await app.affair('Renfort de l’équipe plateforme cloud', 'Staffing'); await page.getByRole('button', { name: 'Soumettre la shortlist' }).click(); const ask = page.getByRole('dialog'); await expect(ask).toContainText('Un profil arrive après le démarrage'); await ask.getByRole('textbox').fill('Le client accepte un démarrage en juin.'); await ask.getByRole('button', { name: 'Soumettre avec cette explication' }).click(); await expect(page.getByText('Shortlist soumise à validation')).toBeVisible();
});
test('une demande de validation se retire, se corrige puis se soumet de nouveau', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.affair('Refonte de l’extranet locataires', 'Validation'); await page.getByRole('button', { name: 'Retirer la demande' }).click(); const box = page.getByRole('dialog'), send = box.getByRole('button', { name: 'Retirer la demande' });
  await expect(box).toContainText('le chiffrage redevient modifiable'); await expect(send).toBeDisabled(); await box.getByLabel('Motif').fill('Le client a retiré une agence du périmètre.'); await send.click(); await expect(page.getByText('Demande retirée')).toBeVisible(); await expect(page.getByRole('button', { name: 'Retirer la demande' })).toBeHidden();
  await page.getByRole('link', { name: 'Ouvrir le chiffrage' }).first().click(); await page.getByRole('button', { name: 'Modifier Interface avec Salesforce' }).click(); const line = page.getByRole('dialog'); await line.getByLabel('Livrables').fill('Contrat d’interface\nJeux de données de test'); await line.getByLabel('Risques').fill('Accès au bac à sable Salesforce tardif'); await line.getByRole('button', { name: 'Enregistrer' }).click(); await expect(line).toBeHidden();
  await page.getByRole('button', { name: 'Interface avec Salesforce', exact: true }).click(); await expect(page.getByText('Accès au bac à sable Salesforce tardif')).toBeVisible(); await expect(page.getByText('Jeux de données de test')).toBeVisible();
  await page.getByRole('button', { name: 'Soumettre à validation' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Soumettre', exact: true }).click(); await expect(page.getByText('En validation', { exact: true }).first()).toBeVisible();
});
test('la date de remise donnée par le client se reprend d’un geste', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.affair('Modernisation de la maintenance terrain'); const notice = page.getByText(/Le dossier donne une autre date pour la remise des offres/); await expect(page.getByRole('heading', { name: 'Dossier' })).toBeVisible(); await expect(notice).toBeHidden(); await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();
  const box = page.getByRole('dialog'), day = box.getByLabel('Remise de l’offre'), was = await day.inputValue(), later = new Date(Date.parse(`${was}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10); await day.fill(later); await box.getByRole('button', { name: 'Enregistrer' }).click(); await expect(notice).toBeVisible();
  await page.getByRole('button', { name: 'Reprendre cette date' }).click(); await expect(notice).toBeHidden();
});
test('la diapositive de prix ne laisse modifier que ses conditions', async ({ app }) => {
  const { page } = app; await app.as('Ferrand'); await app.affair('Maintien en condition opérationnelle du système d’information', 'Proposition'); await page.getByRole('button', { name: /Structure du prix/ }).first().click(); await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();
  const box = page.getByRole('dialog').last(); await expect(box.getByLabel(/^Conditions, une par ligne/)).toBeEditable(); await expect(box.getByRole('textbox', { name: /^Prestation/ })).toHaveCount(0); await expect(box.getByRole('textbox', { name: /^Intitulé du total/ })).toHaveCount(0);
});
test('un onglet ouvert avant une mise en ligne ne finit pas sur une page vide', async ({ app }) => {
  // Le fichier de l'écran a disparu du site : l'onglet se recharge une fois, puis dit ce qui se passe au lieu de tourner en rond.
  const { page } = app; await app.as('Vasseur'); await page.evaluate(() => sessionStorage.removeItem('bidops.rechargement')); let asked = 0;
  await page.route(/assets\/Reporting-[^/]*\.js/, (r) => { asked++; return r.fulfill({ status: 404, body: 'absent' }); });
  // L'écran a pu être ouvert par un parcours précédent : la page repart sans rien en mémoire.
  await app.go('/'); await page.reload(); await expect(page.locator('#contenu')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => { location.hash = '/reporting'; }); await expect(page.getByText('Une nouvelle version est en ligne')).toBeVisible({ timeout: 30_000 }); expect(asked).toBeGreaterThanOrEqual(2);
  await page.getByRole('link', { name: 'Clients' }).click(); await expect(page.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
  await page.unroute(/assets\/Reporting-[^/]*\.js/); await page.evaluate(() => { location.hash = '/reporting'; }); await expect(page.getByText('Une nouvelle version est en ligne')).toBeVisible(); await page.getByRole('button', { name: 'Recharger la page' }).click(); await expect(page.getByRole('heading', { level: 1, name: 'Reporting' })).toBeVisible({ timeout: 30_000 });
});
test('ce qui est enregistré survit à la fermeture immédiate de la page', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.go('/clients'); await page.getByRole('button', { name: 'Créer un client' }).click(); const box = page.getByRole('dialog'), name = `Syndicat des eaux ${Date.now() % 10_000}`;
  await box.getByLabel(/^Raison sociale/).fill(name); await box.getByRole('button', { name: 'Créer le client' }).click(); await expect(page.getByRole('dialog')).toBeHidden(); await page.reload(); await expect(page.getByText(name).first()).toBeVisible({ timeout: 30_000 });
});
