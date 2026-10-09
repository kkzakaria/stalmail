import { expect, test } from '@playwright/test';
import { env, expectInbox, jmap, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('réglages de l’appareil : accent, densité et délai d’envoi gardés après rechargement ; images distantes affichées d’emblée si le blocage est retiré', async ({ page }) => {
  const subject = `images-auto ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, { html: '<p>Bonjour</p><img alt="distante" src="https://example.com/x.png">' });
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Réglages' });

  await nav.getByRole('button', { name: /Apparence/ }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await page.getByRole('button', { name: 'Accent #1f8a5b' }).click();
  await page.getByRole('radio', { name: 'Confort' }).click();
  await nav.getByRole('button', { name: /Rédaction/ }).click();
  await page.getByRole('radio', { name: '30 s' }).click();
  await nav.getByRole('button', { name: /Confidentialité/ }).click();
  await expect(page.getByRole('link', { name: /Mot de passe et validation en deux étapes/ })).toHaveAttribute('href', 'https://localhost:8443/account/');
  await page.getByRole('switch', { name: 'Bloquer les images distantes' }).click();
  await expect(page.getByRole('switch', { name: 'Bloquer les images distantes' })).toHaveAttribute('aria-checked', 'false');

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Bloquer les images distantes' })).toHaveAttribute('aria-checked', 'false');
  const kept = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), getComputedStyle(document.documentElement).getPropertyValue('--row-pad-y').trim(), localStorage.getItem('stalmail.sendDelay')]);
  expect(kept).toEqual(['#1f8a5b', '13px', '30']);

  await page.getByRole('button', { name: 'Fermer les réglages' }).click();
  await expectInbox(page);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  const frame = page.frameLocator('iframe[title="Contenu du message"]');
  await expect(frame.locator('img[alt="distante"]')).toHaveAttribute('src', 'https://example.com/x.png');
  await expect(page.getByRole('button', { name: 'Afficher les images' })).toHaveCount(0);
});

test('polices auto-hébergées : Onest chargée depuis le webmail, police changée dans Apparence, aucune requête externe', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== new URL(page.url() || env('E2E_BASE_URL')).origin) external.push(r.url());
  });
  const woff2: string[] = [];
  page.on('response', (r) => {
    if (r.status() === 200 && new URL(r.url()).pathname.endsWith('.woff2')) woff2.push(r.url());
  });
  await page.reload();
  await expectInbox(page);
  await page.evaluate(() => document.fonts.ready);
  expect(woff2.some((u) => u.includes('/onest-'))).toBe(true);
  expect(await page.evaluate(() => document.fonts.check('14px "Onest Variable"'))).toBe(true);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Apparence/ }).click();
  await page.getByLabel('Police de l’interface').selectOption('inter');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"Inter Tight Variable"/);
  await expect.poll(() => page.evaluate(() => document.fonts.check('14px "Inter Tight Variable"'))).toBe(true);
  await expect.poll(() => woff2.some((u) => u.includes('/inter-tight-'))).toBe(true);
  expect(external).toEqual([]);
});

// Identité d'alice remise par défaut (nom = adresse) : les autres scénarios ne dépendent pas de ce test.
async function resetIdentity() {
  const ids = (await jmap([['Identity/get', {}, 'g']]))[0][1].list.filter((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'));
  const update = Object.fromEntries(ids.map((i: { id: string; email: string }) => [i.id, { name: i.email, replyTo: null, htmlSignature: '', textSignature: '' }]));
  const r = await jmap([['Identity/set', { update }, 's']]);
  expect(r[0][1].notUpdated ?? null).toBeNull(); // remise à zéro vérifiée : les autres scénarios en dépendent
}

test('profil et signature : enregistrés sur le serveur, repris à l’envoi', async ({ page }) => {
  test.setTimeout(60_000);
  const subject = `profil ${Date.now()}`;
  try {
    await page.evaluate(() => localStorage.setItem('stalmail.sendDelay', '0'));
    await page.getByRole('button', { name: 'Menu du compte' }).click();
    await page.getByRole('button', { name: 'Réglages' }).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    const name = page.getByLabel('Nom affiché');
    await name.fill('Alice Martin');
    await name.press('Enter');
    await expect(page.getByRole('status').getByText('Réglage enregistré')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menu du compte' })).toContainText('Alice Martin');
    const reply = page.getByLabel('Adresse de réponse');
    await reply.fill('pas-une-adresse');
    await reply.press('Enter');
    await expect(page.getByText('Cette adresse n’est pas valide.')).toBeVisible();
    await reply.fill('reponses@example.test');
    await reply.press('Enter');
    await expect(page.getByText('Cette adresse n’est pas valide.')).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Rédaction/ }).click();
    const sig = page.getByRole('textbox', { name: 'Signature' });
    await sig.fill('Alice — Studio Martin');
    await sig.blur();
    await expect(page.getByRole('status').getByText('Réglage enregistré')).toBeVisible();

    await page.getByRole('button', { name: 'Fermer les réglages' }).click();
    await page.getByRole('button', { name: 'Nouveau message' }).first().click();
    const c = page.getByRole('dialog', { name: 'Rédaction' });
    await c.getByLabel('À', { exact: true }).fill(env('E2E_ALICE_EMAIL'));
    await c.getByLabel('Objet').fill(subject);
    await c.getByRole('textbox', { name: 'Corps du message' }).fill('Bonjour');
    await c.getByRole('button', { name: 'Signature' }).click();
    await expect(c.getByText('Alice — Studio Martin')).toBeVisible();
    await c.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();

    await expect
      .poll(async () => {
        const r = await jmap([
          ['Email/query', { filter: { subject } }, 'q'],
          ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['from', 'replyTo', 'preview'] }, 'g'],
        ]);
        const e = r[1][1].list[0];
        return e && [e.from[0].name, e.replyTo?.[0]?.email, e.preview.includes('Alice — Studio Martin')];
      })
      .toEqual(['Alice Martin', 'reponses@example.test', true]);
  } finally {
    await resetIdentity();
  }
});

test('signature : une image collée (capture d’écran) est insérée', async ({ page }) => {
  try {
    await page.goto('/settings/compose');
    const sig = page.getByRole('textbox', { name: 'Signature' });
    await sig.click();
    await sig.evaluate((el) => {
      // PNG 1×1 transparent
      const b = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([b], 'capture.png', { type: 'image/png' }));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(sig.locator('img[src^="data:image/png"]')).toHaveCount(1);
  } finally {
    await resetIdentity();
  }
});

test('réglages au clavier : titre de section focalisé, segments au motif radio (flèches)', async ({ page }) => {
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Apparence/ }).click();
  await expect(page.getByRole('heading', { name: 'Apparence', level: 3 })).toBeFocused();
  const normal = page.getByRole('radio', { name: 'Normale' });
  await expect(normal).toHaveAttribute('tabindex', '0');
  await expect(page.getByRole('radio', { name: 'Confort' })).toHaveAttribute('tabindex', '-1');
  await normal.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Confort' })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Confort' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(normal).toHaveAttribute('aria-checked', 'true');
});

test('réglage changé dans un onglet : appliqué dans l’autre sans rechargement', async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto('/');
  await expectInbox(other);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Apparence/ }).click();
  await page.getByRole('button', { name: 'Accent #c2417a' }).click();
  await expect.poll(() => other.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#c2417a');
  await page.getByRole('button', { name: 'Accent #2a6fdb' }).click();
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu du compte' });
  await menu.getByRole('button', { name: 'Sombre' }).click();
  await expect.poll(() => other.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await menu.getByRole('button', { name: 'Clair' }).click();
  await expect.poll(() => other.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  await other.close();
});

test('profil : saisie enregistrée en quittant les réglages sans quitter le champ', async ({ page }) => {
  try {
    await page.getByRole('button', { name: 'Menu du compte' }).click();
    await page.getByRole('button', { name: 'Réglages' }).click();
    await page.getByLabel('Nom affiché').fill('Alice Départ');
    await page.evaluate(() => history.back()); // retour navigateur : le champ n'a pas perdu le focus avant le démontage
    await expectInbox(page);
    await expect
      .poll(async () => (await jmap([['Identity/get', {}, 'g']]))[0][1].list.find((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'))?.name)
      .toBe('Alice Départ');
  } finally {
    await resetIdentity();
  }
});

test('profil : valeur rétablie après un enregistrement, puis fermeture — la dernière saisie est gardée', async ({ page }) => {
  try {
    await page.getByRole('button', { name: 'Menu du compte' }).click();
    await page.getByRole('button', { name: 'Réglages' }).click();
    const name = page.getByLabel('Nom affiché');
    await name.fill('Alice C');
    await name.press('Enter');
    await expect(page.getByRole('status').getByText('Réglage enregistré')).toBeVisible();
    await name.fill('Alice B');
    await page.evaluate(() => history.back());
    await expectInbox(page);
    await expect
      .poll(async () => (await jmap([['Identity/get', {}, 'g']]))[0][1].list.find((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'))?.name)
      .toBe('Alice B');
  } finally {
    await resetIdentity();
  }
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { name: 'Aide et raccourcis', level: 2 })).toBeVisible();
  await expect(page.getByLabel('Rechercher un raccourci ou une action…')).toBeFocused(); // focus déplacé à l'ouverture
  await expect(page.getByRole('heading', { name: 'Aide et raccourcis' })).toHaveCount(1); // un seul titre
  // Échap ferme d'abord le menu du compte, l'aide reste ouverte.
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu du compte' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByText(/^stalmail · version \d+\.\d+\.\d+$/)).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('corbeille');
  await expect(page.locator('.kbd-row')).toHaveCount(1);
  await expect(page.locator('.kbd-row')).toContainText('Corbeille');
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('zzz');
  await expect(page.getByText('Aucun résultat pour « zzz »')).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').blur();
  await page.keyboard.press('Escape');
  await expectInbox(page);
});

test.describe('mobile 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('téléphone : l’avatar ouvre le menu du compte en feuille (réglages, aide, déconnexion)', async ({ page }) => {
    const avatar = page.getByRole('button', { name: 'Compte' });
    await avatar.click();
    const sheet = page.getByRole('dialog', { name: 'Menu du compte' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(env('E2E_ALICE_EMAIL'))).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(avatar).toBeFocused(); // focus rendu
    await avatar.click();
    await sheet.getByRole('button', { name: 'Aide' }).click();
    await expect(page).toHaveURL(/\/help$/);
    await page.goto('/');
    await expectInbox(page);
    await page.getByRole('button', { name: 'Compte' }).click();
    await sheet.getByRole('button', { name: 'Se déconnecter de cet appareil' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
  });

  test('téléphone : l’ouverture de la feuille ne fait pas bouger l’écran principal', async ({ page }) => {
    const top = () => page.locator('.list-top').evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    // Position de l'en-tête relevée à chaque image pendant l'animation de la feuille.
    const drift = page.evaluate(
      () =>
        new Promise<number>((done) => {
          const el = document.querySelector('.list-top')!;
          const y0 = el.getBoundingClientRect().top;
          let max = 0;
          const t0 = performance.now();
          const tick = () => {
            max = Math.max(max, Math.abs(el.getBoundingClientRect().top - y0));
            if (performance.now() - t0 < 600) requestAnimationFrame(tick);
            else done(max);
          };
          requestAnimationFrame(tick);
        }),
    );
    await page.getByRole('button', { name: 'Compte' }).click();
    expect(await drift).toBe(0);
    expect(await top()).toBe(before);
  });

  test('téléphone : ouvrir les réglages met le focus sur la catégorie courante', async ({ page }) => {
    await page.getByRole('button', { name: 'Compte' }).click();
    await page.getByRole('dialog', { name: 'Menu du compte' }).getByRole('button', { name: 'Réglages' }).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Profil/ })).toBeFocused();
  });
});
