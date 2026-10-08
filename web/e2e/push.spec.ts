import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { env, expectInbox, messages, sendMail, signIn } from './helpers';

test('un mail reçu apparaît sans rechargement', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const subject = `push ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  await expect(messages(page).getByText(subject)).toBeVisible({ timeout: 15_000 });
});

test('arrivée : toast « Nouveau message » qui ouvre la conversation ; notifications système activables', async ({ page }) => {
  // Chromium sans interface refuse les notifications : API simulée, autorisation accordée à la demande.
  await page.addInitScript(() => {
    class FakeNotification {
      static permission: NotificationPermission = 'default';
      static requestPermission = async () => (FakeNotification.permission = 'granted');
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification });
  });
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  // Liste chargée avant l'envoi : un message déjà présent au chargement n'est pas une « arrivée ».
  await expect(messages(page).getByRole('option').first()).toBeVisible();
  const subject = `arrivée ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  const toast = page.getByRole('status');
  await expect(toast.getByText(`Nouveau message — ${env('E2E_ALICE_EMAIL')}`)).toBeVisible({ timeout: 15_000 });
  await toast.getByRole('button', { name: 'Ouvrir' }).click();
  await expect(page.getByRole('heading', { name: subject })).toBeVisible();

  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Notifications/ }).click();
  const sw = page.getByRole('switch', { name: 'Notifications système' });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stalmail.prefs')!).notify)).toBe(true);
});

test('arrivées rapprochées : le toast donne leur total au lieu de remplacer la première', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await expect(messages(page).getByRole('option').first()).toBeVisible();
  const stamp = Date.now();
  sendMail(env('E2E_ALICE_EMAIL'), `rafale-a ${stamp}`);
  await expect(page.getByRole('status').getByText(/^Nouveau message — /)).toBeVisible({ timeout: 15_000 });
  sendMail(env('E2E_ALICE_EMAIL'), `rafale-b ${stamp}`);
  await expect(page.getByRole('status').getByText('2 nouveaux messages')).toBeVisible({ timeout: 15_000 });
});

test('arrivée ouverte depuis le toast : la suivante n’est pas cumulée avec elle', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await expect(messages(page).getByRole('option').first()).toBeVisible();
  const stamp = Date.now();
  sendMail(env('E2E_ALICE_EMAIL'), `vu-a ${stamp}`);
  const toast = page.getByRole('status');
  await expect(toast.getByText(/^Nouveau message — /)).toBeVisible({ timeout: 15_000 });
  await toast.getByRole('button', { name: 'Ouvrir' }).click();
  sendMail(env('E2E_ALICE_EMAIL'), `vu-b ${stamp}`);
  await expect(messages(page).getByText(`vu-b ${stamp}`)).toBeVisible({ timeout: 15_000 });
  await expect(toast.getByText(/^Nouveau message — /)).toBeVisible();
  await expect(toast.getByText(/nouveaux messages/)).toHaveCount(0);
});

test('après un redémarrage de Stalwart, le push reprend et rattrape', async ({ page }) => {
  test.setTimeout(180_000); // restart bloquant (≤ 60 s) + reprise SMTP (≤ 60 s) + push (≤ 60 s)
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  execFileSync('docker', ['compose', '-p', env('COMPOSE_PROJECT_NAME'), 'restart', 'stalwart'], { cwd: env('E2E_INSTALL_DIR'), timeout: 60_000 });
  const subject = `après redémarrage ${Date.now()}`;
  await expect.poll(() => { try { sendMail(env('E2E_ALICE_EMAIL'), subject); return true; } catch { return false; } }, { timeout: 60_000 }).toBe(true);
  await expect(messages(page).getByText(subject)).toBeVisible({ timeout: 60_000 });
});
