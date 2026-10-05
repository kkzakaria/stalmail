import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, roleId, row, sendMail, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stalmail.sendDelay', '0'));
  await signIn(page, alice(), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('réponse rapide dans un fil : la réponse part avec les en-têtes du fil', async ({ page }) => {
  const id = `rep-${Date.now()}`;
  const subject = `question ${id}`;
  sendMail(alice(), subject, { messageId: `${id}@e2e.test` });
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  await page.getByRole('button', { name: /^Répondre à .+…$/ }).click();
  await page.getByLabel('Votre réponse').fill('Bien reçu, merci.');
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  const sent = (await roleId('sent'))!;
  await expect.poll(async () => {
    const emails = await emailsBySubject(subject);
    return emails.some((e) => e.mailboxIds[sent]) && new Set(emails.map((e) => e.threadId)).size === 1;
  }, { timeout: 20_000 }).toBe(true);
});

test('transférer : l’éditeur reprend la pièce jointe, le message transféré la contient', async ({ page }) => {
  const subject = `transfert ${Date.now()}`;
  sendMail(alice(), subject, { attachment: { name: 'devis.pdf', content: 'PDF e2e' } });
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  await page.getByRole('button', { name: 'Transférer' }).click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await expect(c.getByLabel('Objet')).toHaveValue(`Fwd: ${subject}`);
  await expect(c.getByText('devis.pdf')).toBeVisible();
  await c.getByLabel('À', { exact: true }).fill(alice());
  await c.getByRole('button', { name: 'Envoyer' }).click();
  // Le filtre « sujet » de Stalwart ignore le préfixe « Fwd: » : on cherche le sujet de base.
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.subject.startsWith('Fwd: ') && e.hasAttachment), { timeout: 20_000 }).toBe(true);
});

test('réponse rapide : le texte saisi est conservé en changeant de fil', async ({ page }) => {
  const a = `fil-a ${Date.now()}`;
  const b = `fil-b ${Date.now()}`;
  sendMail(alice(), a);
  sendMail(alice(), b);
  await expect(row(page, a)).toBeVisible({ timeout: 15_000 });
  await expect(row(page, b)).toBeVisible({ timeout: 15_000 });
  await row(page, a).click();
  await page.getByRole('button', { name: /^Répondre à .+…$/ }).click();
  await page.getByLabel('Votre réponse').fill('brouillon A');
  await row(page, b).click();
  await expect(page.getByLabel('Votre réponse')).toHaveCount(0);
  await row(page, a).click();
  await expect(page.getByLabel('Votre réponse')).toHaveValue('brouillon A');
});
