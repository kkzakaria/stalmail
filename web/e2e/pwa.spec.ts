import { expect, test } from '@playwright/test';
import { env, expectInbox, signIn } from './helpers';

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
