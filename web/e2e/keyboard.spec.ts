import { expect, test } from '@playwright/test';
import { env, expectInbox, row, sendMail, signIn } from './helpers';

test('parcours au clavier seul : j/k, flèches, Entrée, archiver, aller aux archives, recherche (spec §8.2 scénario 6)', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const a = `clavier-a ${Date.now()}`;
  const b = `clavier-b ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), a);
  await expect(row(page, a)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_100); // receivedAt est à la seconde : b doit être strictement plus récent que a
  sendMail(env('E2E_ALICE_EMAIL'), b);
  await expect(row(page, b)).toBeVisible({ timeout: 15_000 });

  await page.keyboard.press('j'); // le plus récent en premier
  await expect(page.getByRole('heading', { name: b })).toBeVisible();
  await page.keyboard.press('j');
  await expect(page.getByRole('heading', { name: a })).toBeVisible();
  await page.keyboard.press('k');
  await expect(page.getByRole('heading', { name: b })).toBeVisible();
  await expect(row(page, b)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(row(page, a)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: a })).toBeVisible();

  await page.keyboard.press('e');
  await expect(row(page, a)).toHaveCount(0);
  await expect(page.getByRole('status').getByText('Conversation archivée')).toBeVisible();

  await page.keyboard.press('g');
  await page.keyboard.press('a');
  await expect(page.getByRole('heading', { name: 'Archivés' })).toBeVisible();
  await expect(row(page, a)).toBeVisible();

  await page.keyboard.press('/');
  await expect(page.getByLabel('Rechercher dans les messages')).toBeFocused();
});

test('rédiger et envoyer au clavier : c, Tab, Ctrl+Entrée (spec §8.2 scénario 6)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stalmail.sendDelay', '0'));
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const subject = `clavier-envoi ${Date.now()}`;
  await page.keyboard.press('c');
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await expect(c.getByLabel('À', { exact: true })).toBeFocused();
  await page.keyboard.type(env('E2E_ALICE_EMAIL'));
  await page.keyboard.press('Tab');
  await expect(c.getByLabel('Objet')).toBeFocused();
  await page.keyboard.type(subject);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Envoyé au clavier.');
  await page.keyboard.press('Control+Enter');
  await expect(c).toHaveCount(0);
  await expect(row(page, subject)).toBeVisible({ timeout: 20_000 });
});
