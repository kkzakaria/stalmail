import { expect, test, type Page } from '@playwright/test';
import { env, expectInbox, jmap, row, sendMail, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

// Carte créée côté serveur dans le carnet par défaut (créé s'il manque, comme le webmail).
async function createCard(name: string, email: string) {
  const books = (await jmap([['AddressBook/get', { ids: null }, 'a']]))[0][1].list as { id: string; isDefault: boolean }[];
  let book = (books.find((b) => b.isDefault) ?? books[0])?.id;
  if (!book) book = (await jmap([['AddressBook/set', { create: { b: { name: 'Contacts', isDefault: true } } }, 's']]))[0][1].created.b.id;
  const r = await jmap([['ContactCard/set', { create: { c: { uid: `urn:uuid:${crypto.randomUUID()}`, addressBookIds: { [book!]: true }, name: { full: name }, emails: { e: { address: email } } } } }, 's']]);
  expect(r[0][1].created?.c?.id).toBeTruthy();
}

async function start(page: Page) {
  await page.addInitScript(() => localStorage.setItem('stalmail.sendDelay', '0'));
  await signIn(page, alice(), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
}

test('auto-complétion : contact créé par JMAP proposé, pastille, envoi', async ({ page }) => {
  await createCard('Amélie Test', alice());
  await start(page);
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  const to = c.getByLabel('À', { exact: true });
  await to.pressSequentially('amé');
  await expect(c.getByRole('option', { name: /Amélie Test/ })).toBeVisible();
  await to.press('Enter');
  await expect(c.locator('.chip', { hasText: 'Amélie Test' })).toBeVisible();
  await to.pressSequentially('pas-une-adresse,');
  const bad = c.locator('.chip', { hasText: 'pas-une-adresse' });
  await expect(bad).toHaveAttribute('aria-invalid', 'true');
  const subject = `pastilles ${Date.now()}`;
  await c.getByLabel('Objet').fill(subject);
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(c.getByText('Adresse non valide : pas-une-adresse')).toBeVisible();
  await to.press('Backspace');
  await expect(bad).toHaveCount(0);
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  await expect(row(page, subject)).toBeVisible({ timeout: 20_000 });
});

test('répondre dans l’éditeur : le destinataire est prérempli en pastille', async ({ page }) => {
  await start(page);
  const subject = `réponse pastille ${Date.now()}`;
  sendMail(alice(), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  await page.getByRole('button', { name: /^Répondre à .+…$/ }).click();
  await page.getByRole('button', { name: 'Ouvrir dans l’éditeur' }).click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await expect(c.locator('.chip', { hasText: alice() })).toBeVisible();
  await expect(c.getByLabel('À', { exact: true })).toHaveValue('');
});
