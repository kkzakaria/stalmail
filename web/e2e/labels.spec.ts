import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, jmap, roleId, row, sendMail, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

test.beforeEach(async ({ page }) => {
  await signIn(page, alice(), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('étiqueter un fil de deux messages : les deux emails reçoivent l’étiquette (spec §8.2 scénario 4)', async ({ page }) => {
  const id = `etq-${Date.now()}`;
  const subject = `étiquette ${id}`;
  const name = `Projet ${id}`;
  sendMail(alice(), subject, { messageId: `${id}@e2e.test` });
  // la réponse n'est rattachée au fil que si le message parent est déjà livré
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  sendMail(alice(), `Re: ${subject}`, { inReplyTo: `${id}@e2e.test` });
  const r = row(page, subject);
  await expect(r).toContainText('· 2', { timeout: 20_000 });
  await r.click();
  await page.getByRole('button', { name: 'Ajouter une étiquette' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nouvelle étiquette' }).click();
  await page.getByLabel('Nom de l’étiquette').fill(name);
  await page.getByRole('button', { name: 'Créer' }).click();
  await expect(page.getByRole('navigation', { name: 'Étiquettes' }).getByRole('button', { name })).toBeVisible();
  await expect.poll(async () => {
    const label = (await jmap([['Mailbox/query', { filter: { name } }, 'q']]))[0][1].ids[0];
    const emails = await emailsBySubject(subject);
    return !!label && emails.length === 2 && emails.every((e) => e.mailboxIds[label]);
  }).toBe(true);
});

test('sélection multiple : archiver deux conversations', async ({ page }) => {
  const a = `lot-a ${Date.now()}`;
  const b = `lot-b ${Date.now()}`;
  // envois espacés : deux soumissions coup sur coup ne sont pas livrées dans le délai du test
  sendMail(alice(), a);
  await expect(row(page, a)).toBeVisible({ timeout: 15_000 });
  sendMail(alice(), b);
  await expect(row(page, b)).toBeVisible({ timeout: 15_000 });
  await row(page, a).hover();
  await row(page, a).getByRole('button', { name: 'Sélectionner' }).click();
  await row(page, b).click(); // en mode sélection, un clic coche la ligne
  const bar = page.getByRole('toolbar', { name: 'Actions sur la sélection' });
  await expect(bar).toContainText('2 sélectionnés');
  await bar.getByRole('button', { name: 'Archiver' }).click();
  await expect(row(page, a)).toHaveCount(0);
  await expect(row(page, b)).toHaveCount(0);
  const archive = await roleId('archive');
  await expect.poll(async () => [...(await emailsBySubject(a)), ...(await emailsBySubject(b))].every((e) => !!archive && e.mailboxIds[archive])).toBe(true);
});

test('menu contextuel : mettre en favori', async ({ page }) => {
  const subject = `contexte ${Date.now()}`;
  sendMail(alice(), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click({ button: 'right' });
  await page.getByRole('dialog').getByRole('button', { name: 'Mettre en favori' }).click();
  await expect.poll(async () => (await emailsBySubject(subject))[0]?.keywords.$flagged ?? false).toBe(true);
});

test('corbeille : restaurer ou supprimer définitivement, ni favori ni épingle ni étiquette', async ({ page }) => {
  const subject = `définitif ${Date.now()}`;
  sendMail(alice(), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).hover();
  await row(page, subject).getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('navigation', { name: 'Dossiers' }).getByRole('button', { name: 'Corbeille' }).click();
  await expect(page.getByRole('heading', { name: 'Corbeille' })).toBeVisible();
  await row(page, subject).hover();
  await expect(row(page, subject).getByRole('button', { name: 'Restaurer' })).toBeVisible();
  for (const name of ['Mettre en favori', 'Épingler', 'Étiqueter']) await expect(row(page, subject).getByRole('button', { name })).toHaveCount(0);
  await expect(row(page, subject).getByRole('button', { name: 'Supprimer définitivement' })).toHaveCSS('color', 'rgb(214, 73, 59)');
  await row(page, subject).getByRole('button', { name: 'Supprimer définitivement' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(row(page, subject)).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).length).toBe(0);
});

test('réglages → étiquettes : renommer, puis supprimer sans perdre le message (il passe dans Archivés)', async ({ page }) => {
  const id = `reg-${Date.now()}`;
  const subject = `étiquette réglages ${id}`;
  const name = `Devis ${id}`;
  sendMail(alice(), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  const [{ id: emailId }] = await emailsBySubject(subject);
  // Étiquette créée sur le serveur, message déplacé dedans (il n'est plus que sous l'étiquette).
  const created = await jmap([['Mailbox/set', { create: { l: { name, isSubscribed: true } } }, 's']]);
  const labelId = created[0][1].created.l.id;
  await jmap([['Email/set', { update: { [emailId]: { mailboxIds: { [labelId]: true } } } }, 'u']]);

  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Étiquettes/ }).click();
  // Nom déjà pris : message précis, le nom d'origine revient.
  const field = page.getByLabel(`Renommer « ${name} »`);
  const taken = `Pris ${id}`;
  await jmap([['Mailbox/set', { create: { t: { name: taken } } }, 't']]);
  await field.fill(taken);
  await field.press('Enter');
  await expect(page.getByRole('status').getByText(`Une étiquette « ${taken} » existe déjà.`)).toBeVisible();
  await expect(field).toHaveValue(name);
  await field.fill(`${name} validés`);
  await field.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Étiquettes' }).getByRole('button', { name: `${name} validés` })).toBeVisible();

  await page.getByRole('button', { name: `Supprimer « ${name} validés »` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('status').getByText(`Étiquette « ${name} validés » supprimée`)).toBeVisible();
  const archive = (await roleId('archive'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).map((e) => e.mailboxIds)).toEqual([{ [archive]: true }]);
  expect((await jmap([['Mailbox/get', { ids: [labelId] }, 'g']]))[0][1].notFound).toEqual([labelId]);
});

test('barre latérale : « + » crée une étiquette sans quitter la boîte', async ({ page }) => {
  const name = `Barre ${Date.now()}`;
  const section = page.getByRole('navigation', { name: 'Étiquettes' });
  await section.hover();
  await section.getByRole('button', { name: 'Nouvelle étiquette' }).click();
  await page.getByRole('dialog', { name: 'Nouvelle étiquette' }).getByLabel('Nom de l’étiquette').fill(name);
  await page.getByRole('dialog', { name: 'Nouvelle étiquette' }).getByRole('button', { name: 'Créer' }).click();
  const more = section.getByRole('button', { name: /de plus$/ }); // plus de 5 étiquettes : liste repliée
  if (await more.count()) await more.click();
  await expect(section.getByRole('button', { name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Boîte de réception' })).toBeVisible();
  const boxes = (await jmap([['Mailbox/get', { ids: null, properties: ['name'] }, 'm']]))[0][1].list as { name: string }[];
  expect(boxes.some((b) => b.name === name)).toBe(true);
});

test('barre latérale : clic droit sur une étiquette → supprimer, après confirmation', async ({ page }) => {
  const name = `Clic droit ${Date.now()}`;
  await jmap([['Mailbox/set', { create: { l: { name, isSubscribed: true } } }, 's']]);
  const section = page.getByRole('navigation', { name: 'Étiquettes' });
  const more = section.getByRole('button', { name: /de plus$/ });
  await expect(section.getByRole('button', { name }).or(more)).toBeVisible({ timeout: 15_000 });
  if (await more.count()) await more.click();
  await section.getByRole('button', { name }).click({ button: 'right' });
  await page.getByRole('dialog').getByRole('button', { name: `Supprimer « ${name} »` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(section.getByRole('button', { name })).toHaveCount(0);
  const boxes = (await jmap([['Mailbox/get', { ids: null, properties: ['name'] }, 'm']]))[0][1].list as { name: string }[];
  expect(boxes.some((b) => b.name === name)).toBe(false);
});

test('barre latérale : après un appui long sans clic, le clic suivant ouvre l’étiquette', async ({ page }) => {
  const name = `Appui long ${Date.now()}`;
  await jmap([['Mailbox/set', { create: { l: { name, isSubscribed: true } } }, 's']]);
  const section = page.getByRole('navigation', { name: 'Étiquettes' });
  const more = section.getByRole('button', { name: /de plus$/ });
  await expect(section.getByRole('button', { name }).or(more)).toBeVisible({ timeout: 15_000 });
  if (await more.count()) await more.click();
  const label = section.getByRole('button', { name });
  await label.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 });
  await expect(page.getByRole('dialog').getByRole('button', { name: `Supprimer « ${name} »` })).toBeVisible();
  await label.dispatchEvent('pointercancel', { pointerType: 'touch' }); // doigt relevé sans clic
  await page.keyboard.press('Escape');
  await label.click();
  await expect(label).toHaveAttribute('aria-current', 'page');
});
