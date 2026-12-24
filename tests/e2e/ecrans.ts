import type { Page } from '@playwright/test';

/** Écrans parcourus par les essais : un compte, puis ses adresses. */
export const PAGES: [string, string[]][] = [
  [
    'Roussel',
    [
      '/',
      '/receptions',
      '/mes-affaires',
      '/portefeuille',
      '/taches',
      '/calendrier',
      '/calendrier?vue=liste',
      '/chiffrages',
      '/validations',
      '/agents',
      '/offres',
      '/connaissances',
      '/competences',
      '/clients',
      '/statistiques',
      '/affaires/nouvelle',
      '/echanges',
      '/echanges/exporter',
      '/profil',
      '/profil/securite',
      '/profil/courriels',
      '/profil/droits',
      '/aide',
      '/demonstration',
    ],
  ],
  ['Lacaze', ['/', '/offres?vue=miennes', '/staffing', '/equipe', '/competences?vue=matrice', '/taches']],
  ['Leclerc', ['/', '/taches']],
  ['Vasseur', ['/', '/portefeuille?vue=etapes', '/statistiques', '/agents/supervision', '/staffing']],
  [
    'Noël',
    [
      '/administration/utilisateurs',
      '/administration/roles',
      '/administration/connexion',
      '/administration/organisation',
      '/administration/chiffrage',
      '/administration/grilles',
      '/administration/modeles',
      '/administration/circuits',
      '/administration/reglages',
      '/administration/ia',
      '/administration/cles',
      '/administration/journal',
      '/administration/travaux',
      '/administration/donnees',
      '/administration/donnees?vue=conservation',
      '/administration/donnees?vue=personnes',
      '/administration/donnees?vue=registre',
      '/workflows',
      '/connecteurs',
      '/connecteurs/nouveau/microsoft365',
      '/abonnement',
    ],
  ],
];
/** Rubriques d'une affaire, désignée par son nom. */
export const TABS: [string, RegExp, string[]][] = [
  [
    'Roussel',
    /Modernisation de la maintenance terrain/,
    [
      'synthese',
      'documents',
      'analyse',
      'indicateurs',
      'offres',
      'agents',
      'workflow',
      'taches',
      'taches?vue=workflow',
      'calendrier',
      'audit',
      'validation',
      'rex',
      'journal',
    ],
  ],
  ['Roussel', /Supervision des bornes/, ['audit']],
  ['Roussel', /Refonte de l’extranet/, ['chiffrage', 'validation']],
  ['Kessler', /Renfort de l’équipe/, ['staffing']],
  ['Ferrand', /Maintien en condition/, ['proposition', 'chiffrage']],
];
/** Console de l'exploitant. */
export const CONSOLE = [
  '/plateforme',
  '/plateforme/organisations',
  '/plateforme/factures',
  '/plateforme/supervision',
  '/plateforme/reglages',
  '/plateforme/equipe',
  '/plateforme/journal',
];
/** Valeurs qu'un défaut de programme laisse à l'écran. Les champs de saisie et le code affiché ne comptent pas. */
export const misread = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('#contenu') ?? document.body,
      found: string[] = [],
      walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = (n.textContent ?? '').trim(),
        at = n.parentElement;
      if (!t || !at || at.closest('code, pre, textarea, script, style') || !at.getClientRects().length) continue;
      if (/\bundefined\b|\bNaN\b|\[object \w+\]|\bInfinity\b|\bInvalid Date\b|^null$/.test(t)) found.push(t.slice(0, 90));
    }
    return found;
  });
