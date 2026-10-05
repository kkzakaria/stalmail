import { expect, test } from '@playwright/test';
import { env, expectInbox, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('réglages de l’appareil : accent, densité et délai d’envoi gardés après rechargement ; images distantes affichées d’emblée si le blocage est retiré', async ({ page }) => {
  const subject = `images-auto ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, { html: '<p>Bonjour</p><img alt="distante" src="https://example.com/x.png">' });
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Réglages' });

  await nav.getByRole('button', { name: /Apparence/ }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await page.getByRole('button', { name: 'Accent #1f8a5b' }).click();
  await page.getByRole('radio', { name: 'Confort' }).click();
  await nav.getByRole('button', { name: /Rédaction/ }).click();
  await page.getByRole('radio', { name: '30 s' }).click();
  await nav.getByRole('button', { name: /Confidentialité/ }).click();
  await expect(page.getByRole('link', { name: /Mot de passe et validation en deux étapes/ })).toHaveAttribute('href', 'https://localhost:8443/account/');
  await page.getByRole('switch', { name: 'Bloquer les images distantes' }).click();
  await expect(page.getByRole('switch', { name: 'Bloquer les images distantes' })).toHaveAttribute('aria-checked', 'false');

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Bloquer les images distantes' })).toHaveAttribute('aria-checked', 'false');
  const kept = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), getComputedStyle(document.documentElement).getPropertyValue('--row-pad-y').trim(), localStorage.getItem('stalmail.sendDelay')]);
  expect(kept).toEqual(['#1f8a5b', '13px', '30']);

  await page.getByRole('button', { name: 'Fermer les réglages' }).click();
  await expectInbox(page);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  const frame = page.frameLocator('iframe[title="Contenu du message"]');
  await expect(frame.locator('img[alt="distante"]')).toHaveAttribute('src', 'https://example.com/x.png');
  await expect(page.getByRole('button', { name: 'Afficher les images' })).toHaveCount(0);
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { name: 'Aide et raccourcis', level: 2 })).toBeVisible();
  await expect(page.getByText(/^stalmail · version \d+\.\d+\.\d+$/)).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('corbeille');
  await expect(page.locator('.kbd-row')).toHaveCount(1);
  await expect(page.locator('.kbd-row')).toContainText('Corbeille');
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('zzz');
  await expect(page.getByText('Aucun résultat pour « zzz »')).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').blur();
  await page.keyboard.press('Escape');
  await expectInbox(page);
});
