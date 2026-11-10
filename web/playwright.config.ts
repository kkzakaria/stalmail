import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: 0,
  workers: 1, // le test de redémarrage coupe Stalwart : aucun autre test ne doit tourner en parallèle
  use: { baseURL: process.env.E2E_BASE_URL ?? 'https://localhost', ignoreHTTPSErrors: true, trace: 'retain-on-failure' },
  // Service worker (rappels) : Chromium refuse d'enregistrer un script servi avec un certificat non reconnu (TLS interne
  // de localhost), ignoreHTTPSErrors ne s'y applique pas ; le drapeau de lancement, si.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--ignore-certificate-errors'] } } }],
});
