import { expect, test } from '@playwright/test';
import { env, expectInbox, row, sendMail, signIn } from './helpers';

test('nouvel onglet : Ctrl+clic sur une conversation, clic molette sur un dossier ; l’onglet d’origine ne bouge pas', async ({ page, context }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const subject = `onglet ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  const before = page.url();

  const [tab] = await Promise.all([context.waitForEvent('page'), row(page, subject).click({ modifiers: ['ControlOrMeta'] })]);
  await tab.waitForLoadState();
  expect(new URL(tab.url()).pathname).toMatch(/^\/mail\/inbox\/[^/]+$/);
  await expect(tab.getByRole('heading', { name: subject })).toBeVisible(); // même session : connecté d'emblée
  await tab.close();
  expect(page.url()).toBe(before);
  await expect(page.getByRole('heading', { name: subject })).toBeHidden();

  const archive = page.getByRole('navigation', { name: 'Dossiers' }).getByRole('button', { name: /Archivés/ });
  const [tab2] = await Promise.all([context.waitForEvent('page'), archive.click({ button: 'middle' })]);
  await tab2.waitForLoadState();
  expect(new URL(tab2.url()).pathname).toBe('/mail/archive');
  await tab2.close();
  expect(page.url()).toBe(before);
});
