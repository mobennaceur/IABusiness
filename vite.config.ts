import { defineConfig } from 'vite';
export default defineConfig({ base: './', worker: { format: 'es' }, optimizeDeps: { exclude: ['@electric-sql/pglite'] }, build: { target: 'es2022', rollupOptions: { input: 'lab.html' }, outDir: '/tmp/lab/dist', emptyOutDir: true } });
