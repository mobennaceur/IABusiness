import AxeBuilder from '@axe-core/playwright';
import { expect, test, type App } from './appli.ts';

const PAGES: [string, string[]][] = [
  ['Roussel', ['/', '/receptions', '/mes-affaires', '/portefeuille', '/taches', '/calendrier', '/calendrier?vue=liste', '/chiffrages', '/validations', '/agents', '/offres', '/connaissances', '/competences', '/clients', '/statistiques', '/affaires/nouvelle', '/echanges', '/echanges/exporter', '/profil', '/profil/securite', '/profil/courriels', '/profil/droits', '/aide', '/demonstration']],
  ['Lacaze', ['/', '/offres?vue=miennes', '/staffing', '/equipe', '/competences?vue=matrice', '/taches']], ['Leclerc', ['/', '/taches']],
  ['Vasseur', ['/', '/portefeuille?vue=etapes', '/statistiques', '/agents/supervision', '/staffing']],
  ['Noël', ['/administration/utilisateurs', '/administration/roles', '/administration/connexion', '/administration/organisation', '/administration/chiffrage', '/administration/grilles', '/administration/modeles', '/administration/circuits', '/administration/reglages', '/administration/ia', '/administration/cles', '/administration/journal', '/administration/travaux', '/administration/donnees', '/administration/donnees?vue=conservation', '/administration/donnees?vue=personnes', '/administration/donnees?vue=registre', '/workflows', '/connecteurs', '/connecteurs/nouveau/microsoft365', '/abonnement']],
];
const TABS: [string, RegExp, string[]][] = [
  ['Roussel', /Modernisation de la maintenance terrain/, ['synthese', 'documents', 'analyse', 'indicateurs', 'offres', 'agents', 'workflow', 'taches', 'taches?vue=workflow', 'calendrier', 'audit', 'validation', 'rex', 'journal']], ['Roussel', /Supervision des bornes/, ['audit']], ['Roussel', /Refonte de l’extranet/, ['chiffrage', 'validation']], ['Kessler', /Renfort de l’équipe/, ['staffing']], ['Ferrand', /Maintien en condition/, ['proposition', 'chiffrage']],
];
async function visit(app: App, each: (where: string) => Promise<void>) {
  for (const [who, routes] of PAGES) { await app.as(who); for (const r of routes) { await app.go(r); await settle(app); await each(`${who} ${r}`); } }
  for (const [who, name, tabs] of TABS) { await app.as(who); await app.affair(name); const base = new URL(app.page.url()).hash.slice(1).split('/').slice(0, 3).join('/'); for (const t of tabs) { await app.go(`${base}/${t}`); await settle(app); await each(`${who} ${name.source} ${t}`); } }
}
const settle = async ({ page }: App) => { await page.waitForTimeout(250); await expect(page.locator('#contenu [role=status][aria-label=Chargement]')).toHaveCount(0); await page.waitForTimeout(350); };

test('aucun défaut d’accessibilité grave sur les écrans principaux (WCAG 2.1 AA)', async ({ app }) => {
  test.setTimeout(560_000); const found = new Map<string, Set<string>>();
  await visit(app, async (where) => { const { violations } = await new AxeBuilder({ page: app.page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('.react-flow__minimap').analyze(); for (const v of violations) for (const n of v.nodes) { const k = `${v.id} : ${n.html.slice(0, 150)} ${(n.any[0]?.message ?? n.all[0]?.message ?? '').slice(0, 160)}`; found.set(k, (found.get(k) ?? new Set()).add(where)); } });
  expect([...found].map(([k, w]) => `${k}\n      ${[...w].slice(0, 3).join(' ; ')}`)).toEqual([]);
});
test('rien ne déborde sur un téléphone ni sur une tablette', async ({ app }) => {
  test.setTimeout(560_000); const wide: string[] = [];
  await visit(app, async (where) => {
    for (const [width, height] of [[390, 844], [820, 1180]] as const) {
      await app.page.setViewportSize({ width, height }); await app.page.waitForTimeout(200);
      const over = await app.page.evaluate(() => { const c = document.getElementById('contenu')!; return Math.max(document.documentElement.scrollWidth - innerWidth, c.scrollWidth - c.clientWidth); });
      if (over > 1) wide.push(`${where} à ${width} : ${over} px`);
    }
    await app.page.setViewportSize({ width: 1440, height: 900 });
  });
  expect(wide).toEqual([]);
});
test('une saisie en cours ne se perd pas', async ({ app }) => {
  const { page } = app; await app.as('Roussel'); await app.affair(/plateforme de données/i, 'Tâches'); await page.locator('#contenu').getByRole('button', { name: /^T\d+/ }).first().click(); await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  const title = page.getByLabel('Intitulé', { exact: true }).first(), ask = page.getByRole('dialog', { name: 'Fermer sans enregistrer' }); await title.fill('Intitulé repris au milieu de la saisie');
  await page.mouse.click(4, 450); await expect(title).toHaveValue('Intitulé repris au milieu de la saisie'); await page.keyboard.press('Escape'); await expect(ask).toBeVisible(); await ask.getByRole('button', { name: 'Annuler' }).click(); await expect(title).toHaveValue('Intitulé repris au milieu de la saisie');
  await page.keyboard.press('Escape'); await ask.getByRole('button', { name: 'Fermer sans enregistrer' }).click(); await expect(title).toHaveCount(0); await page.keyboard.press('Escape');
  // Un brouillon de livrable part au serveur dès la fermeture, sans attendre la pause de frappe.
  await app.as('Garrel'); await app.affair(/plateforme de données/i, 'Tâches'); await page.locator('#contenu').getByRole('button', { name: /^T07/ }).first().click(); await page.getByRole('button', { name: /^(?:Rédiger|Ouvrir)$/ }).first().click(); const text = page.getByLabel('Contenu'); await text.fill('Texte tapé juste avant de fermer la fenêtre.'); await page.keyboard.press('Escape'); await expect(text).toHaveCount(0);
  await page.getByRole('button', { name: 'Rédiger' }).first().click(); await expect(page.getByLabel('Contenu')).toHaveValue('Texte tapé juste avant de fermer la fenêtre.'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
});
