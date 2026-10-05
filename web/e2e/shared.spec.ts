import { expect, test } from '@playwright/test';
import { env, expectInbox, jmap, row, sendMail, signIn } from './helpers';

const GROUP = 'equipe@example.test';

test('compte de groupe : bascule, arrivée en direct, envoi au nom du groupe, gardé au rechargement, retour au compte personnel', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.evaluate(() => localStorage.setItem('stalmail.sendDelay', '0'));
  const account = page.getByRole('button', { name: 'Menu du compte' });

  await account.click();
  await page.getByRole('button', { name: `Passer au compte ${GROUP}` }).click();
  await expect(page.getByRole('status').getByText(`Compte actif : ${GROUP}`)).toBeVisible();
  await expect(account).toContainText(GROUP);
  await expectInbox(page);

  const inbound = `groupe ${Date.now()}`;
  sendMail(GROUP, inbound);
  await expect(row(page, inbound)).toBeVisible({ timeout: 20_000 }); // push : les groupes sont sur le flux

  const outbound = `depuis le groupe ${Date.now()}`;
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await c.getByLabel('À', { exact: true }).fill(env('E2E_ALICE_EMAIL'));
  await c.getByLabel('Objet').fill(outbound);
  await c.getByRole('textbox', { name: 'Corps du message' }).fill('Bonjour de l’équipe');
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  // Reçu dans le compte personnel d'alice, expédié par l'adresse du groupe.
  await expect
    .poll(async () => {
      const r = await jmap([
        ['Email/query', { filter: { subject: outbound } }, 'q'],
        ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['from'] }, 'g'],
      ]);
      return r[1][1].list.map((e: { from: { email: string }[] }) => e.from[0].email);
    }, { timeout: 20_000 })
    .toContain(GROUP);

  await page.reload();
  await expect(account).toContainText(GROUP);
  await expect(row(page, inbound)).toBeVisible();

  await account.click();
  await page.getByRole('button', { name: `Passer au compte ${env('E2E_ALICE_EMAIL')}` }).click();
  await expect(account).toContainText(env('E2E_ALICE_EMAIL'));
  await expect(row(page, inbound)).toHaveCount(0);
});
