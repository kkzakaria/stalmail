import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { env, expectInbox, logout, signIn } from './helpers';

test('PWA : manifeste installable (nom, affichage autonome, icônes servies) ; couleur de barre selon le thème', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const res = await page.request.get(href!);
  expect(res.headers()['content-type']).toContain('application/manifest+json');
  const m = await res.json();
  expect(m).toMatchObject({ name: 'stalmail', start_url: '/', display: 'standalone' });
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const i of m.icons) expect((await page.request.get(i.src)).status()).toBe(200);
  expect((await page.request.get((await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'))!)).status()).toBe(200);

  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: /Sombre/ }).click();
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#0e0f12');
  await expect(page.locator('meta[name="theme-color"]').last()).toHaveAttribute('content', '#0e0f12');
});

test('PWA : service worker des rappels servi sans cache, enregistré à la connexion, stockage effacé à la déconnexion ; CSP inchangée', async ({ page }) => {
  const sw = await page.request.get('/sw.js');
  expect(sw.status()).toBe(200);
  expect(sw.headers()['content-type']).toMatch(/javascript/);
  expect(sw.headers()['cache-control']).toBe('no-cache');

  const caddy = readFileSync(new URL('../../Caddyfile', import.meta.url), 'utf8');
  const csp = /Content-Security-Policy "([^"]+)"/.exec(caddy)![1];
  const res = await page.goto('/');
  expect(res!.headers()['content-security-policy']).toBe(csp);

  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/')))).toBe(true);
  // Index des rappels écrit une fois l'agenda chargé.
  await expect.poll(() => page.evaluate(() => caches.has('stalmail-alerts'))).toBe(true);
  await logout(page);
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
  await expect.poll(() => page.evaluate(() => caches.has('stalmail-alerts'))).toBe(false);
});
