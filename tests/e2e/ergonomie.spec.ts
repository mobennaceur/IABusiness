import AxeBuilder from '@axe-core/playwright';
import { expect, test, type App } from './appli.ts';

const PAGES: [string, string[]][] = [
  ['Roussel', ['/', '/mes-affaires', '/portefeuille', '/contributions', '/chiffrages', '/validations', '/connaissance', '/clients', '/reporting', '/affaires/nouvelle']],
  ['Vasseur', ['/', '/portefeuille?vue=etapes', '/reporting', '/staffing']],
  ['Noël', ['/administration/utilisateurs', '/administration/roles', '/administration/organisation', '/administration/chiffrage', '/administration/grilles', '/administration/modeles', '/administration/circuits', '/administration/reglages', '/administration/ia', '/administration/integrations', '/administration/journal', '/administration/travaux', '/administration/donnees']],
];
const TABS: [string, RegExp, string[]][] = [
  ['Roussel', /Modernisation de la maintenance terrain/, ['synthese', 'documents', 'analyse', 'taches', 'taches?vue=workflow', 'timeline', 'audit', 'validation', 'rex', 'journal']], ['Roussel', /Supervision des bornes/, ['audit']], ['Roussel', /Refonte de l’extranet/, ['chiffrage', 'validation']], ['Kessler', /Renfort de l’équipe/, ['staffing']], ['Ferrand', /Maintien en condition/, ['proposition', 'chiffrage']],
];
async function visit(app: App, each: (where: string) => Promise<void>) {
  for (const [who, routes] of PAGES) { await app.as(who); for (const r of routes) { await app.go(r); await settle(app); await each(`${who} ${r}`); } }
  for (const [who, name, tabs] of TABS) { await app.as(who); await app.affair(name); const base = new URL(app.page.url()).hash.slice(1).split('/').slice(0, 3).join('/'); for (const t of tabs) { await app.go(`${base}/${t}`); await settle(app); await each(`${who} ${name.source} ${t}`); } }
}
const settle = async ({ page }: App) => { await page.waitForTimeout(250); await expect(page.locator('#contenu [data-attente]')).toHaveCount(0); await page.waitForTimeout(250); };

test('aucun défaut d’accessibilité grave sur les écrans principaux (WCAG 2.1 AA)', async ({ app }) => {
  test.setTimeout(420_000); const found = new Map<string, Set<string>>();
  await visit(app, async (where) => { const { violations } = await new AxeBuilder({ page: app.page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('.react-flow__minimap').analyze(); for (const v of violations) for (const n of v.nodes) { const k = `${v.id} : ${n.html.slice(0, 150)} ${(n.any[0]?.message ?? n.all[0]?.message ?? '').slice(0, 160)}`; found.set(k, (found.get(k) ?? new Set()).add(where)); } });
  expect([...found].map(([k, w]) => `${k}\n      ${[...w].slice(0, 3).join(' ; ')}`)).toEqual([]);
});
test('rien ne déborde sur un téléphone ni sur une tablette', async ({ app }) => {
  test.setTimeout(420_000); const wide: string[] = [];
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
