import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, roleId, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('archiver puis annuler : vérifié côté serveur (spec §8.2 scénario 4)', async ({ page }) => {
  const subject = `archive ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  const r = row(page, subject);
  await expect(r).toBeVisible({ timeout: 15_000 });
  await r.hover();
  await r.getByRole('button', { name: 'Archiver' }).click();
  await expect(r).toHaveCount(0);
  await expect.poll(async () => {
    const [e] = await emailsBySubject(subject);
    const archive = await roleId('archive');
    return !!archive && !!e?.mailboxIds[archive];
  }).toBe(true);
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect(r).toBeVisible();
  const inbox = (await roleId('inbox'))!;
  await expect.poll(async () => (await emailsBySubject(subject))[0]?.mailboxIds[inbox] ?? false).toBe(true);
});

test('recherche plein texte', async ({ page }) => {
  const word = `zebre${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), `recherche ${word}`);
  await expect(row(page, word)).toBeVisible({ timeout: 15_000 });
  const search = page.getByLabel('Rechercher dans les messages');
  // l'indexation plein texte est asynchrone : on relance la recherche jusqu'au résultat
  await expect(async () => {
    await search.fill('');
    await search.fill(word);
    await expect(page).toHaveURL(new RegExp(`/search\\?q=${word}`));
    await expect(page.getByRole('heading', { name: `Recherche : ${word}` })).toBeVisible();
    await expect(row(page, word)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
});
