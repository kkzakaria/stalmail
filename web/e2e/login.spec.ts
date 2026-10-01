import { expect, test } from '@playwright/test';
import { env, expectInbox, signIn, totp } from './helpers';

test('connexion par mot de passe puis déconnexion', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('button', { name: 'Se déconnecter de cet appareil' }).click();
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('stalmail.refresh'))).toBeNull();
});

test('mot de passe incorrect : message, sans connexion', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), 'mauvais-mot-de-passe');
  await expect(page.getByRole('alert')).toContainText('Adresse ou mot de passe incorrect.');
});

test('compte avec 2FA : code faux refusé, code TOTP accepté', async ({ page }) => {
  await signIn(page, env('E2E_TOTP_EMAIL'), env('E2E_TOTP_PASSWORD'));
  await page.getByLabel('Code de vérification').fill('000000');
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expect(page.getByRole('alert')).toContainText('Code de vérification incorrect.');
  await page.getByLabel('Code de vérification').fill(totp(env('E2E_TOTP_SECRET')));
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expectInbox(page);
});

test('rechargement : la session est conservée sans repasser par la connexion', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.reload();
  await expectInbox(page);
  await expect(page.getByLabel('Adresse e-mail')).toHaveCount(0);
});

test('deux onglets : une déconnexion dans l’un déconnecte l’autre', async ({ context }) => {
  const a = await context.newPage();
  await signIn(a, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(a);
  const b = await context.newPage();
  await b.goto('/');
  await expectInbox(b);
  await a.getByRole('button', { name: 'Se déconnecter de cet appareil' }).click();
  await expect(b.getByLabel('Adresse e-mail')).toBeVisible();
});
