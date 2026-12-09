import { defineConfig, type Plugin } from 'vite';
import { renameSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { setupMock } from './src/setup/devMock';

// Caddy sert /srv-setup avec try_files … /index.html : la page d'entrée doit s'appeler index.html.
const indexHtml = (): Plugin => ({
  name: 'setup-index',
  closeBundle() {
    renameSync('dist-setup/setup.html', 'dist-setup/index.html');
  },
});

// Second point d'entrée : l'assistant d'installation, servi sous /setup/ (probe.svg : sonde de la bascule).
export default defineConfig({
  base: '/setup/',
  plugins: [react(), indexHtml(), setupMock()],
  publicDir: 'setup-public',
  build: { outDir: 'dist-setup', emptyOutDir: true, rollupOptions: { input: 'setup.html' } },
});
