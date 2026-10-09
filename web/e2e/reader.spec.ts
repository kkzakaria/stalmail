import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, jmap, messages, roleId, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('mail HTML : assaini, images distantes bloquées puis affichées sur demande', async ({ page }) => {
  const subject = `html ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, {
    html: '<p>Bonjour <b>lecteur</b></p><img alt="distante" src="https://example.com/x.png"><script>parent.document.title="pwned"</script><a href="javascript:alert(1)">piège</a>',
  });
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  await expect(page.getByRole('heading', { name: subject })).toBeVisible();
  const frame = page.frameLocator('iframe[title="Contenu du message"]');
  await expect(frame.getByText('lecteur')).toBeVisible();
  await expect(frame.locator('script')).toHaveCount(0);
  await expect(frame.locator('img[alt="distante"]')).not.toHaveAttribute('src', /.+/);
  await expect(frame.locator('a', { hasText: 'piège' })).not.toHaveAttribute('href', /javascript/);
  expect(await page.title()).not.toBe('pwned');
  await page.getByRole('button', { name: 'Afficher les images' }).click();
  await expect(frame.locator('img[alt="distante"]')).toHaveAttribute('src', 'https://example.com/x.png');
});

test('fil de deux messages : lu à l’ouverture, puis marqué non lu', async ({ page }) => {
  const id = `fil-${Date.now()}`;
  const subject = `fil ${id}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, { messageId: `${id}@e2e.test` });
  // la réponse n'est rattachée au fil que si le message parent est déjà livré
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  sendMail(env('E2E_ALICE_EMAIL'), `Re: ${subject}`, { inReplyTo: `${id}@e2e.test` });
  const r = row(page, subject);
  await expect(r).toContainText('· 2', { timeout: 20_000 });
  await r.click();
  await expect(page.getByText('2 messages')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect.poll(async () => (await emailsBySubject(subject)).every((e) => e.keywords.$seen)).toBe(true);
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('button', { name: 'Marquer comme non lu' }).click();
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => !e.keywords.$seen)).toBe(true);
});

test.describe('mobile 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('le retour navigateur ferme la lecture (spec §8.2 scénario 5)', async ({ page }) => {
    const subject = `mobile ${Date.now()}`;
    sendMail(env('E2E_ALICE_EMAIL'), subject);
    await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
    await row(page, subject).click();
    await expect(page.getByRole('heading', { name: subject })).toBeVisible();
    await expect(messages(page)).toBeHidden();
    await page.goBack();
    await expect(messages(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: subject })).toBeHidden();
    await expect(page).not.toHaveURL(/\/mail\/inbox\/.+/);
  });

  test('en-tête replié : adresse longue tronquée, date courte, rien ne se chevauche', async ({ page }) => {
    const subject = `entete ${Date.now()}`;
    const [[, set]] = await jmap([['Email/set', { create: { m: {
      mailboxIds: { [(await roleId('inbox'))!]: true },
      keywords: {},
      from: [{ email: 'postmaster-administrateur-systeme@getstalmail.com' }], // longue, sans nom affiché
      to: [{ email: env('E2E_ALICE_EMAIL') }],
      subject,
      bodyValues: { b: { value: 'e2e' } },
      textBody: [{ partId: 'b', type: 'text/plain' }],
    } } }, 's']]);
    expect(set.created?.m).toBeTruthy();
    await page.reload();
    await expectInbox(page);
    await row(page, subject).click();
    await page.locator('.msg-head').click(); // un message non lu s'ouvre : on replie l'en-tête
    const head = page.locator('.msg.collapsed .msg-head');
    const nm = head.locator('.nm');
    const when = head.locator('.when');
    await expect(when).toHaveText(/^\d{2}:\d{2}$/, { useInnerText: true });
    await expect(nm).toHaveCSS('overflow-x', 'hidden');
    await expect(nm).toHaveCSS('text-overflow', 'ellipsis');
    expect(await nm.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true); // l'adresse déborde vraiment
    const [n, w] = [await nm.boundingBox(), await when.boundingBox()];
    expect(n!.x + n!.width).toBeLessThanOrEqual(w!.x);
    await head.click(); // ouvert : même balisage, même date courte
    await expect(page.locator('.msg:not(.collapsed) .msg-head .when')).toHaveText(/^\d{2}:\d{2}$/, { useInnerText: true });
  });
});
