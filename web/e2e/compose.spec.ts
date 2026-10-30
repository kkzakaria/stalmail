import { expect, test, type Page } from '@playwright/test';
import { emailsBySubject, env, expectInbox, jmap, roleId, row, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

async function start(page: Page, delay: '0' | '10') {
  await page.addInitScript((d) => localStorage.setItem('stalmail.sendDelay', d), delay);
  await signIn(page, alice(), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
}

async function write(page: Page, subject: string) {
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await c.getByLabel('À', { exact: true }).fill(alice());
  await c.getByLabel('Objet').fill(subject);
  await c.getByRole('textbox', { name: 'Corps du message' }).fill('Bonjour depuis stalmail');
  return c;
}

test('rédiger et envoyer : le message arrive et une copie va dans Envoyés (spec §8.2 scénario 3)', async ({ page }) => {
  await start(page, '0');
  const subject = `envoi ${Date.now()}`;
  const c = await write(page, subject);
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(c).toHaveCount(0);
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  await expect(row(page, subject)).toBeVisible({ timeout: 20_000 });
  const sent = (await roleId('sent'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.mailboxIds[sent] && !e.keywords.$draft)).toBe(true);
});

test('annuler pendant le délai : rien n’est envoyé, le brouillon revient dans l’éditeur', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, '10');
  const subject = `annulé ${Date.now()}`;
  const c = await write(page, subject);
  // sendAt = envoi + délai (10 s) : 5 s d'avance écarte les envois immédiats des autres scénarios.
  const t0 = new Date(Date.now() + 5000).toISOString();
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
  // La soumission est annulée côté serveur (undoStatus « canceled ») : plus besoin d'attendre la fin du délai.
  const statuses = async () =>
    (await jmap([['EmailSubmission/get', { ids: null }, 'g']]))[0][1].list
      .filter((x: { sendAt: string }) => x.sendAt >= t0)
      .map((x: { undoStatus: string }) => x.undoStatus);
  await expect.poll(statuses).toContain('canceled');
  expect(await statuses()).not.toContain('final');
  const drafts = (await roleId('drafts'))!;
  const inbox = (await roleId('inbox'))!;
  const emails = await emailsBySubject(subject);
  expect(emails.some((e) => e.mailboxIds[inbox])).toBe(false);
  expect(emails.some((e) => e.mailboxIds[drafts] && e.keywords.$draft)).toBe(true);
});

test('brouillon enregistré automatiquement, rouvert depuis Brouillons', async ({ page }) => {
  await start(page, '0');
  const subject = `brouillon ${Date.now()}`;
  const c = await write(page, subject);
  const drafts = (await roleId('drafts'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.mailboxIds[drafts]), { timeout: 15_000 }).toBe(true);
  await c.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('status').getByText('Brouillon enregistré')).toBeVisible();
  await page.getByRole('navigation', { name: 'Dossiers' }).getByRole('button', { name: 'Brouillons' }).click();
  await row(page, subject).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
});

test('brouillon rouvert puis vidé : supprimé à la fermeture (issue #12)', async ({ page }) => {
  await start(page, '0');
  const subject = `à vider ${Date.now()}`;
  const c = await write(page, subject);
  const drafts = (await roleId('drafts'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.mailboxIds[drafts]), { timeout: 15_000 }).toBe(true);
  await c.getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('navigation', { name: 'Dossiers' }).getByRole('button', { name: 'Brouillons' }).click();
  await row(page, subject).click();
  const d = page.getByRole('dialog', { name: 'Rédaction' });
  await d.getByLabel('À', { exact: true }).fill('');
  await d.getByLabel('À', { exact: true }).press('Backspace'); // retire la pastille du destinataire
  await d.getByLabel('Objet').fill('');
  await d.getByRole('textbox', { name: 'Corps du message' }).fill('');
  await d.getByRole('button', { name: 'Fermer' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).length, { timeout: 15_000 }).toBe(0);
});

test('fermer l’éditeur rend le focus au bouton d’origine', async ({ page }) => {
  await start(page, '0');
  const b = page.getByRole('complementary', { name: 'Navigation' }).getByRole('button', { name: 'Nouveau message' });
  await b.click();
  await page.getByRole('dialog', { name: 'Rédaction' }).getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' })).toHaveCount(0);
  await expect(b).toBeFocused();
});

test('destinataire non valide, puis un seul éditeur à la fois', async ({ page }) => {
  await start(page, '0');
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await c.getByLabel('À', { exact: true }).fill('pas une adresse');
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(c.getByText('Adresse non valide : pas une adresse')).toBeVisible();
  await page.getByRole('complementary', { name: 'Navigation' }).getByRole('button', { name: 'Nouveau message' }).click();
  await expect(page.getByRole('status').getByText('Un message est déjà en cours de rédaction')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Rédaction' })).toHaveCount(1);
});

test('plusieurs destinataires : le champ l’indique, les deux reçoivent le message', async ({ page }) => {
  await start(page, '0');
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  const to = c.getByLabel('À', { exact: true });
  await expect(to).toHaveAttribute('placeholder', /,/);
  const subject = `deux destinataires ${Date.now()}`;
  await to.fill(`${alice()}, Alice Deux <${alice()}>`);
  await c.getByLabel('Objet').fill(subject);
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  await expect
    .poll(async () => {
      const r = await jmap([
        ['Email/query', { filter: { subject } }, 'q'],
        ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['to'] }, 'g'],
      ]);
      return r[1][1].list[0]?.to?.length;
    })
    .toBe(2);
});
