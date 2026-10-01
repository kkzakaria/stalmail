import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { env, expectInbox, sendMail, signIn } from './helpers';

test('un mail reçu apparaît sans rechargement', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const subject = `push ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  await expect(page.getByRole('list', { name: 'Messages' }).getByText(subject)).toBeVisible({ timeout: 15_000 });
});

test('après un redémarrage de Stalwart, le push reprend et rattrape', async ({ page }) => {
  test.setTimeout(180_000); // restart bloquant (≤ 60 s) + reprise SMTP (≤ 60 s) + push (≤ 60 s)
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  execFileSync('docker', ['compose', '-p', env('COMPOSE_PROJECT_NAME'), 'restart', 'stalwart'], { cwd: env('E2E_INSTALL_DIR'), timeout: 60_000 });
  const subject = `après redémarrage ${Date.now()}`;
  await expect.poll(() => { try { sendMail(env('E2E_ALICE_EMAIL'), subject); return true; } catch { return false; } }, { timeout: 60_000 }).toBe(true);
  await expect(page.getByRole('list', { name: 'Messages' }).getByText(subject)).toBeVisible({ timeout: 60_000 });
});
