import { defineConfig } from '@playwright/test';

/** Moteur essayé : Chrome par défaut, `webkit` pour Safari, `firefox`. */
const engine = (process.env.NAVIGATEUR ?? 'chromium') as 'chromium' | 'webkit' | 'firefox';

/** Parcours joués dans un vrai navigateur, sur la version publiée (API et base dans le navigateur). `npm run build:pages` doit précéder. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 12_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    browserName: engine,
    baseURL: 'http://127.0.0.1:4173/',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    launchOptions: process.env.CHROME && engine === 'chromium' ? { executablePath: process.env.CHROME } : {},
  },
  webServer: {
    command: 'npx vite preview --outDir dist-pages --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: true,
  },
});
