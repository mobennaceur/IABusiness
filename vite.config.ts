import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url)),
  server = process.env.VITE_HOST === 'server';
export default defineConfig({
  // Chemins relatifs : la même compilation se sert depuis un sous-dossier (GitHub Pages) ou une racine.
  base: './',
  plugins: [react({ jsxImportSource: '@web/jsx' }), tailwind()],
  resolve: { alias: { '@shared': at('src/shared'), '@engine': at('src/engine'), '@api': at('src/api'), '@web': at('src/web') } },
  define: { __HOST__: JSON.stringify(server ? 'serveur' : 'navigateur'), __VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  server: { port: 5173, proxy: server ? { '/api': 'http://127.0.0.1:8080' } : undefined },
  build: {
    target: 'es2023',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'icones', test: /node_modules[\\/]lucide-react/ },
            { name: 'socle', test: /node_modules[\\/](react|react-dom|react-router|scheduler|@tanstack)[\\/]/ },
          ],
        },
      },
    },
  },
});
