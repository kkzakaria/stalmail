import { expect, test } from '@playwright/test';
import { env, expectInbox, signIn } from './helpers';

test('session sans le scope agenda : reconnexion demandée une fois', async ({ page }) => {
  // Jeton comme avant l'agenda : le scope calendars est retiré de la demande d'autorisation.
  await page.route('**/api/auth', async (route) => {
    const body = route.request().postDataJSON();
    const q = new URLSearchParams(body.query);
    q.set('scope', q.get('scope')!.replace(' urn:ietf:params:oauth:scope:calendars', ''));
    await route.continue({ postData: JSON.stringify({ ...body, query: q.toString() }) });
  });
  const toast = page.getByRole('status').getByText('reconnectez-vous');
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await expect(toast).toBeVisible();

  // Une fois par appareil : plus rien après un rechargement.
  await page.reload();
  await expectInbox(page);
  await page.waitForTimeout(2000);
  await expect(toast).toBeHidden();

  // Proposition remise à zéro pour tester l'action : « Se reconnecter » ramène à l'écran de connexion.
  await page.evaluate(() => localStorage.removeItem('stalmail.calendarRelogin'));
  await page.reload();
  await page.getByRole('status').getByRole('button', { name: 'Se reconnecter' }).click();
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible();

  // Connexion normale (scope calendars) : agenda actif, aucune proposition.
  await page.unroute('**/api/auth');
  await page.evaluate(() => localStorage.removeItem('stalmail.calendarRelogin'));
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.waitForTimeout(2000);
  await expect(toast).toBeHidden();
});
