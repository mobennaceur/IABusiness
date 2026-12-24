import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  resolve: { alias: { '@shared': at('src/shared'), '@engine': at('src/engine'), '@api': at('src/api'), '@web': at('src/web') } },
  define: { __HOST__: '"serveur"', __VERSION__: '"test"' },
  test: {
    include: ['tests/{unit,api,host}/**/*.test.ts'],
    globalSetup: 'tests/socle.ts',
    pool: 'forks',
    maxWorkers: 2,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
