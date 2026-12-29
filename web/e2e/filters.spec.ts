import { expect, test, type Page } from '@playwright/test';
import { emailsBySubject, env, expectInbox, jmap, roleId, row, sendFromDomain, sendMail, sendSpam, signIn, uploadBlob } from './helpers';

// Les scénarios suivants (règles, rappel de la liste) dépendent d'un état propre : nettoyage avant et après.
async function clean() {
  for (const o of ['x:BlockedSender', 'x:SafeSender', 'x:MailRule']) {
    const ids = (await jmap([[`${o}/get`, { ids: null }, 'g']]))[0][1].list.map((e: { id: string }) => e.id);
    if (ids.length) await jmap([[`${o}/set`, { destroy: ids }, 's']]);
  }
  const scripts = (await jmap([['SieveScript/get', { ids: null }, 'g']]))[0][1].list.filter((s: { name: string }) => s.name !== 'managed');
  for (const s of scripts) {
    if (s.isActive) await jmap([['SieveScript/set', { onSuccessDeactivateScript: true }, 'd']]);
    await jmap([['SieveScript/set', { destroy: [s.id] }, 'x']]);
  }
  // L'activation d'un script personnel désactive « managed » : on le réactive.
  const all = (await jmap([['SieveScript/get', { ids: null }, 'g']]))[0][1].list;
  const managed = all.find((s: { name: string }) => s.name === 'managed');
  if (managed && !all.some((s: { isActive: boolean }) => s.isActive)) await jmap([['SieveScript/set', { update: { [managed.id]: { isActive: true } } }, 'a']]);
  await jmap([['VacationResponse/set', { update: { singleton: { isEnabled: false, fromDate: null, toDate: null, subject: null, textBody: null, htmlBody: null } } }, 'v']]);
}

test.beforeEach(clean);
test.afterEach(clean);

async function openFilters(page: Page) {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Tri et alertes/ }).click();
  await expect(page).toHaveURL(/\/settings\/filters$/);
}
const card = (page: Page, name: string) => page.getByRole('region', { name });

test('listes : ajouter, refuser l’invalide, exclusion mutuelle', async ({ page }) => {
  await openFilters(page);
  const blocked = card(page, 'Expéditeurs bloqués'), safe = card(page, 'Expéditeurs sûrs');
  await blocked.getByLabel('Adresse ou @domaine').fill('Promo@Exemple.COM');
  await blocked.getByRole('button', { name: 'Bloquer' }).click();
  await expect(blocked.getByText('promo@exemple.com', { exact: true })).toBeVisible();

  await blocked.getByLabel('Adresse ou @domaine').fill('promo');
  await blocked.getByRole('button', { name: 'Bloquer' }).click();
  await expect(blocked.getByText('Adresse ou @domaine invalide')).toBeVisible();

  await safe.getByLabel('Adresse ou @domaine').fill('promo@exemple.com');
  await safe.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByText(/retiré des expéditeurs bloqués/i)).toBeVisible();
  await expect(safe.getByText('promo@exemple.com', { exact: true })).toBeVisible();
  await expect(blocked.getByText('promo@exemple.com', { exact: true })).toHaveCount(0);

  const b = (await jmap([['x:BlockedSender/get', { ids: null }, 'g']]))[0][1].list;
  const s = (await jmap([['x:SafeSender/get', { ids: null }, 'g']]))[0][1].list;
  expect(b).toEqual([]);
  expect(s.map((e: { address: string }) => e.address)).toEqual(['promo@exemple.com']);
});

test('listes : deux retraits de suite, les deux entrées disparaissent', async ({ page }) => {
  await jmap([['x:BlockedSender/set', { create: { a: { address: 'un@exemple.com' }, b: { address: 'deux@exemple.com' } } }, 's']]);
  await openFilters(page);
  const blocked = card(page, 'Expéditeurs bloqués');
  await expect(blocked.getByText('un@exemple.com', { exact: true })).toBeVisible();
  await blocked.getByRole('button', { name: 'Retirer un@exemple.com' }).click();
  await blocked.getByRole('button', { name: 'Retirer deux@exemple.com' }).click(); // sans attendre le premier retour
  await expect(blocked.getByText('@exemple.com')).toHaveCount(0);
  await expect.poll(async () => (await jmap([['x:BlockedSender/get', { ids: null }, 'g']]))[0][1].list).toEqual([]);
});

test('réponse automatique : enregistrée, fin avant début refusée', async ({ page }) => {
  await openFilters(page);
  const c = card(page, 'Réponse automatique');
  await c.getByRole('switch', { name: 'Répondre automatiquement' }).click();
  await c.getByLabel('Début').fill('2026-12-22');
  await c.getByLabel('Fin').fill('2026-12-20');
  await c.getByLabel('Objet').fill('Absent jusqu’au 5 janvier');
  await c.getByLabel('Message').fill('Je suis absent.');
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(c.getByText('La date de fin précède celle de début.')).toBeVisible();
  const v0 = (await jmap([['VacationResponse/get', { ids: ['singleton'] }, 'g']]))[0][1].list[0];
  expect(v0.isEnabled).toBe(false);

  await c.getByLabel('Fin').fill('2027-01-05');
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Réponse automatique enregistrée')).toBeVisible();
  const v = (await jmap([['VacationResponse/get', { ids: ['singleton'] }, 'g']]))[0][1].list[0];
  expect(v).toMatchObject({ isEnabled: true, subject: 'Absent jusqu’au 5 janvier', textBody: 'Je suis absent.' });
  const d = (s: string) => new Date(s);
  expect([d(v.fromDate).getFullYear(), d(v.fromDate).getMonth(), d(v.fromDate).getDate()]).toEqual([2026, 11, 22]);
  expect([d(v.toDate).getFullYear(), d(v.toDate).getMonth(), d(v.toDate).getDate(), d(v.toDate).getHours()]).toEqual([2027, 0, 5, 23]);
});

test('carte indisponible : les autres cartes restent utilisables', async ({ page }) => {
  await page.route((u) => /\/jmap\/?$/.test(u.pathname), async (route) => {
    if (route.request().method() !== 'POST' || !route.request().postData()?.includes('x:MailRule/get')) return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    body.methodResponses = body.methodResponses.map((m: [string, unknown, string]) => (m[0] === 'x:MailRule/get' ? ['error', { type: 'forbidden' }, m[2]] : m));
    await route.fulfill({ response: res, json: body });
  });
  await openFilters(page);
  await expect(card(page, 'Règles').getByText(/indisponible/)).toBeVisible();
  const blocked = card(page, 'Expéditeurs bloqués');
  await blocked.getByLabel('Adresse ou @domaine').fill('a@b.fr');
  await blocked.getByRole('button', { name: 'Bloquer' }).click();
  await expect(blocked.getByText('a@b.fr', { exact: true })).toBeVisible();
});

test('script Sieve personnel : avertissement', async ({ page }) => {
  const blobId = await uploadBlob('application/sieve', 'keep;\n');
  const r = await jmap([['SieveScript/set', { create: { s: { name: 'perso', blobId } }, onSuccessActivateScript: '#s' }, 'c']]);
  expect(r[0][1].created?.s).toBeTruthy();
  await openFilters(page);
  await expect(page.getByText(/script Sieve personnel/i)).toBeVisible();
});

test('règle créée ailleurs : lecture seule, désactivation sans perte', async ({ page }) => {
  const r = await jmap([['x:MailRule/set', { create: { n: { name: 'Pièces jointes', isEnabled: true, position: 0, conditions: { matchAll: { '0': { '@type': 'HasAttachment' } } }, actions: { addKeywords: { perso: true } } } } }, 'c']]);
  const id = r[0][1].created.n.id;
  const get = async () => (await jmap([['x:MailRule/get', { ids: [id] }, 'g']]))[0][1].list[0];
  const before = await get();
  await openFilters(page);
  const c = card(page, 'Règles');
  await expect(c.getByText('Créée ailleurs')).toBeVisible();
  await expect(c.getByRole('button', { name: /Modifier/ })).toHaveCount(0);
  await c.getByRole('switch', { name: /Pièces jointes/ }).click();
  await expect(c.getByRole('switch', { name: /Pièces jointes/ })).toHaveAttribute('aria-checked', 'false');
  const after = await get();
  expect(after.isEnabled).toBe(false);
  expect(after.conditions).toEqual(before.conditions);
  expect(after.actions).toEqual(before.actions);
});

test('règle : objet contient → étiquette + lu, puis modification', async ({ page }) => {
  const ts = Date.now(), word = `regle-e2e-${ts}`, label = `Étiq ${ts}`;
  const created = await jmap([['Mailbox/set', { create: { l: { name: label, isSubscribed: true } } }, 's']]);
  const labelId = created[0][1].created.l.id;
  try {
    await openFilters(page);
    const c = card(page, 'Règles');
    await c.getByRole('button', { name: 'Nouvelle règle' }).click();
    const d = page.getByRole('dialog', { name: 'Nouvelle règle' });
    await d.getByLabel('Si', { exact: true }).selectOption('subject');
    await d.getByLabel('Opérateur').selectOption('contains');
    await d.getByLabel('Valeurs').fill(word);
    await d.getByRole('checkbox', { name: label }).check();
    await d.getByRole('checkbox', { name: 'Marquer comme lu' }).check();
    await d.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(c.getByText(new RegExp(`l'objet contient ${word} alors ajouter l'étiquette « ${label} », marquer comme lu`))).toBeVisible();

    sendMail(env('E2E_ALICE_EMAIL'), `${word} test`);
    await expect.poll(async () => {
      const m = await emailsBySubject(`${word} test`);
      return m.length === 1 && !!m[0].keywords.$seen && !!m[0].mailboxIds[labelId];
    }, { timeout: 30_000 }).toBe(true);

    await c.getByRole('button', { name: /^Modifier/ }).click();
    const e = page.getByRole('dialog', { name: 'Modifier la règle' });
    await expect(e.getByLabel('Valeurs')).toHaveValue(word);
    await expect(e.getByRole('checkbox', { name: label })).toBeChecked();
    await e.getByRole('checkbox', { name: 'Marquer comme lu' }).uncheck();
    await e.getByRole('checkbox', { name: 'Ajouter aux favoris' }).check();
    await e.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(c.getByText(/ajouter aux favoris/)).toBeVisible();
  } finally {
    await jmap([['Mailbox/set', { destroy: [labelId], onDestroyRemoveEmails: true }, 'd']]);
  }
});

test('règle : une action au moins, valeurs validées', async ({ page }) => {
  await openFilters(page);
  await card(page, 'Règles').getByRole('button', { name: 'Nouvelle règle' }).click();
  const d = page.getByRole('dialog', { name: 'Nouvelle règle' });
  await d.getByLabel('Valeurs').fill('pas-une-adresse');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d.getByText(/adresse invalide/i)).toBeVisible();
  await d.getByLabel('Valeurs').fill('a@b.fr');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d.getByText('Choisissez au moins une action.')).toBeVisible();
});

// --- Actions sur un message (bloquer, toujours accepter, filtrer) ---

const bob = () => ({ email: env('E2E_BOB_EMAIL'), password: env('E2E_BOB_PASSWORD') });
const list = async (o: string) => (await jmap([[`${o}/get`, { ids: null }, 'g']]))[0][1].list.map((e: { address: string }) => e.address);

async function openMessage(page: Page, subject: string) {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await row(page, subject).click();
  await expect(page.getByRole('region', { name: subject })).toBeVisible();
}
const more = (page: Page) => page.getByRole('button', { name: 'Plus d’actions' }).click();

test('bloquer depuis un message : pas de choix de domaine pour son propre domaine, puis envoi suivant en Indésirables', async ({ page }) => {
  const ts = Date.now(), subject = `bloc-e2e-${ts}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, {}, bob());
  await openMessage(page, subject);
  await more(page);
  await page.getByRole('button', { name: 'Bloquer l’expéditeur' }).click();
  const d = page.getByRole('dialog', { name: 'Bloquer l’expéditeur' });
  await expect(d.getByRole('radio', { name: /cette adresse/i })).toBeChecked();
  await expect(d.getByRole('radio', { name: /tout le domaine/i })).toHaveCount(0);
  await expect(d.getByText(/prochains messages .* Indésirables.*cette conversation/)).toBeVisible();
  await d.getByRole('button', { name: 'Bloquer', exact: true }).click();
  await expect(page.getByRole('status').getByText('Expéditeur bloqué')).toBeVisible();
  await expect(row(page, subject)).toHaveCount(0);
  expect(await list('x:BlockedSender')).toEqual([env('E2E_BOB_EMAIL')]);

  const next = `bloc-suite-e2e-${ts}`;
  sendMail(env('E2E_ALICE_EMAIL'), next, {}, bob());
  const junk = (await roleId('junk'))!;
  await expect.poll(async () => {
    const m = await emailsBySubject(next);
    return m.length === 1 && !!m[0].mailboxIds[junk!] && !!m[0].keywords.$junk;
  }, { timeout: 30_000 }).toBe(true);
});

test('bloquer puis Annuler : liste vide, message revenu en boîte de réception', async ({ page }) => {
  const subject = `annul-e2e-${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, {}, bob());
  await openMessage(page, subject);
  await more(page);
  await page.getByRole('button', { name: 'Bloquer l’expéditeur' }).click();
  await page.getByRole('dialog', { name: 'Bloquer l’expéditeur' }).getByRole('button', { name: 'Bloquer', exact: true }).click();
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(async () => (await jmap([['x:BlockedSender/get', { ids: null }, 'g']]))[0][1].list).toEqual([]);
  const inbox = await roleId('inbox');
  await expect.poll(async () => {
    const m = await emailsBySubject(subject);
    return m.length === 1 && !!m[0].mailboxIds[inbox!] && !m[0].keywords.$junk;
  }, { timeout: 20_000 }).toBe(true);
});

test('toujours accepter : de Indésirables vers la boîte de réception, bob devient sûr', async ({ page }) => {
  const subject = `accept-e2e-${Date.now()}`;
  await jmap([['x:BlockedSender/set', { create: { b: { address: env('E2E_BOB_EMAIL') } } }, 'c']]);
  sendMail(env('E2E_ALICE_EMAIL'), subject, {}, bob());
  const junk = (await roleId('junk'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).some((m) => m.mailboxIds[junk!]), { timeout: 30_000 }).toBe(true);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('navigation').getByText('Indésirables').first().click();
  await row(page, subject).click();
  await more(page);
  await page.getByRole('button', { name: 'Toujours accepter cet expéditeur' }).click();
  await expect(page.getByRole('status').getByText('Expéditeur accepté')).toBeVisible();
  expect(await list('x:SafeSender')).toEqual([env('E2E_BOB_EMAIL')]);
  expect(await list('x:BlockedSender')).toEqual([]);
  const inbox = await roleId('inbox');
  await expect.poll(async () => (await emailsBySubject(subject)).some((m) => m.mailboxIds[inbox!]), { timeout: 20_000 }).toBe(true);
});

test('réglages : échange bloqué ↔ sûr annulable', async ({ page }) => {
  const addr = 'echange@exemple.com';
  await jmap([['x:SafeSender/set', { create: { s: { address: addr } } }, 'c']]);
  await openFilters(page);
  const blocked = card(page, 'Expéditeurs bloqués'), safe = card(page, 'Expéditeurs sûrs');
  await expect(safe.getByText(addr, { exact: true })).toBeVisible();
  await blocked.getByLabel('Adresse ou @domaine').fill(addr);
  await blocked.getByRole('button', { name: 'Bloquer', exact: true }).click();
  const toast = page.locator('.toast');
  await expect(toast.getByText('Retiré des expéditeurs sûrs')).toBeVisible();
  await expect.poll(() => list('x:BlockedSender')).toEqual([addr]);
  await expect.poll(() => list('x:SafeSender')).toEqual([]);
  await toast.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect.poll(() => list('x:SafeSender')).toEqual([addr]);
  await expect.poll(() => list('x:BlockedSender')).toEqual([]);
  await expect(safe.getByText(addr, { exact: true })).toBeVisible();
  await expect(blocked.getByText(addr, { exact: true })).toHaveCount(0);
});

test('carte des expéditeurs : relance après échange partiel, entrée déjà retirée ailleurs → succès', async ({ page }) => {
  const addr = 'partiel@exemple.com';
  await jmap([['x:BlockedSender/set', { create: { n: { address: addr } } }, 'c']]);
  const sf = (await jmap([['x:SafeSender/set', { create: { n: { address: addr } } }, 'c']]))[0][1].created.n.id as string;
  await openFilters(page);
  const blocked = card(page, 'Expéditeurs bloqués'), safe = card(page, 'Expéditeurs sûrs');
  await expect(safe.getByText(addr, { exact: true })).toBeVisible();
  await expect(blocked.getByText(addr, { exact: true })).toBeVisible();
  await jmap([['x:SafeSender/set', { destroy: [sf] }, 'd']]); // retirée ailleurs, la page ne le sait pas
  await blocked.getByLabel('Adresse ou @domaine').fill(addr);
  await blocked.getByRole('button', { name: 'Bloquer', exact: true }).click();
  await expect(safe.getByText(addr, { exact: true })).toHaveCount(0);
  await expect(blocked.getByText(addr, { exact: true })).toBeVisible();
  await expect(page.getByText('Enregistrement impossible. Votre saisie est conservée, réessayez.')).toHaveCount(0);
  expect(await list('x:BlockedSender')).toEqual([addr]);
  expect(await list('x:SafeSender')).toEqual([]);
});

test('carte des expéditeurs : échange interrompu puis relance', async ({ page }) => {
  const addr = 'interrompu@exemple.com';
  await jmap([['x:SafeSender/set', { create: { s: { address: addr } } }, 'c']]);
  await openFilters(page);
  const blocked = card(page, 'Expéditeurs bloqués'), safe = card(page, 'Expéditeurs sûrs');
  await expect(safe.getByText(addr, { exact: true })).toBeVisible();
  let fail = true;
  const handler = async (route: import('@playwright/test').Route) => {
    const data = route.request().postData() ?? '';
    if (fail && route.request().method() === 'POST' && data.includes('x:SafeSender/set') && data.includes('destroy')) return route.fulfill({ status: 500, contentType: 'text/plain', body: 'boom' });
    return route.continue();
  };
  await page.route((u) => /\/jmap\/?$/.test(u.pathname), handler);
  await blocked.getByLabel('Adresse ou @domaine').fill(addr);
  await blocked.getByRole('button', { name: 'Bloquer', exact: true }).click();
  await expect(page.getByText('Enregistrement impossible. Votre saisie est conservée, réessayez.')).toBeVisible();
  await expect(blocked.getByText(addr, { exact: true })).toBeVisible();
  await expect(safe.getByText(addr, { exact: true })).toBeVisible();
  fail = false;
  await blocked.getByLabel('Adresse ou @domaine').fill(addr);
  await blocked.getByRole('button', { name: 'Bloquer', exact: true }).click();
  await expect(safe.getByText(addr, { exact: true })).toHaveCount(0);
  await expect.poll(() => list('x:BlockedSender')).toEqual([addr]);
  await expect.poll(() => list('x:SafeSender')).toEqual([]);
});

test('bloquer tout le domaine : @domaine bloqué, conversation dans Indésirables', async ({ page }) => {
  const subject = `domaine-e2e-${Date.now()}`;
  sendFromDomain(env('E2E_ALICE_EMAIL'), subject, 'info@external.test');
  // Un envoi anonyme est classé en Indésirables par le serveur : on le remet en boîte de réception comme un message légitime.
  const [inbox, junk] = [(await roleId('inbox'))!, (await roleId('junk'))!];
  await expect.poll(async () => (await emailsBySubject(subject)).length, { timeout: 30_000 }).toBe(1);
  const m = (await emailsBySubject(subject))[0];
  await jmap([['Email/set', { update: { [m.id]: { mailboxIds: { [inbox]: true }, keywords: {} } } }, 'u']]);
  await openMessage(page, subject);
  await more(page);
  await page.getByRole('button', { name: 'Bloquer l’expéditeur', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Bloquer l’expéditeur' });
  await d.getByRole('radio', { name: /tout le domaine/i }).check();
  await d.getByRole('button', { name: 'Bloquer', exact: true }).click();
  await expect(page.locator('.toast').getByText('Expéditeur bloqué')).toBeVisible();
  expect(await list('x:BlockedSender')).toEqual(['@external.test']);
  await expect.poll(async () => (await emailsBySubject(subject)).some((x) => x.mailboxIds[junk]), { timeout: 20_000 }).toBe(true);
});

test('menu de ligne : Bloquer et Filtrer présents pour un tiers, absents pour ses propres messages', async ({ page }) => {
  const ts = Date.now(), theirs = `menu-tiers-e2e-${ts}`, mine = `menu-moi-e2e-${ts}`;
  sendMail(env('E2E_ALICE_EMAIL'), theirs, {}, bob());
  sendMail(env('E2E_ALICE_EMAIL'), mine);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await row(page, theirs).click({ button: 'right' });
  await expect(page.getByRole('button', { name: 'Bloquer l’expéditeur', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filtrer les messages similaires', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await row(page, mine).click({ button: 'right' });
  await expect(page.getByRole('button', { name: 'Bloquer l’expéditeur', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filtrer les messages similaires', exact: true })).toHaveCount(0);
});

test('confirmations Bloquer et Toujours accepter : avertissement Sieve', async ({ page }) => {
  const blobId = await uploadBlob('application/sieve', 'keep;\n');
  const r = await jmap([['SieveScript/set', { create: { s: { name: 'perso', blobId } }, onSuccessActivateScript: '#s' }, 'c']]);
  expect(r[0][1].created?.s).toBeTruthy();
  const subject = `sieve-e2e-${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, {}, bob());
  await openMessage(page, subject);
  await more(page);
  await page.getByRole('button', { name: 'Bloquer l’expéditeur', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Bloquer l’expéditeur' });
  await expect(d.getByText(/script Sieve personnel/i)).toBeVisible();
  await d.getByRole('button', { name: 'Annuler', exact: true }).click();
  const spam = `sieve-spam-e2e-${Date.now()}`;
  sendSpam(env('E2E_ALICE_EMAIL'), spam);
  const junk = (await roleId('junk'))!;
  await expect.poll(async () => (await emailsBySubject(spam)).some((m) => m.mailboxIds[junk]), { timeout: 30_000 }).toBe(true);
  await page.getByRole('navigation').getByText('Indésirables').first().click();
  await row(page, spam).click();
  await more(page);
  await page.getByRole('button', { name: 'Toujours accepter cet expéditeur', exact: true }).click();
  await expect(page.getByRole('alertdialog', { name: 'Toujours accepter cet expéditeur' }).getByText(/script Sieve personnel/i)).toBeVisible();
});

test('filtrer les messages similaires : éditeur prérempli avec l’expéditeur', async ({ page }) => {
  const subject = `filtre-e2e-${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, {}, bob());
  await openMessage(page, subject);
  await more(page);
  await page.getByRole('button', { name: 'Filtrer les messages similaires' }).click();
  await expect(page).toHaveURL(/\/settings\/filters$/);
  const d = page.getByRole('dialog', { name: 'Nouvelle règle' });
  await expect(d.getByLabel('Valeurs')).toHaveValue(env('E2E_BOB_EMAIL'));
});

test('bandeau : réponse automatique active, désactivable, ou programmée', async ({ page }) => {
  await openFilters(page);
  const c = card(page, 'Réponse automatique');
  await c.getByRole('switch', { name: 'Répondre automatiquement' }).click();
  await c.getByLabel('Objet').fill('Absent');
  await c.getByLabel('Message').fill('Je suis absent.');
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Réponse automatique enregistrée')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer les réglages' }).click();
  const banner = page.getByRole('status').filter({ hasText: 'Réponse automatique active' });
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Désactiver la réponse automatique', exact: true }).click();
  await expect(banner).toHaveCount(0);
  const v = (await jmap([['VacationResponse/get', { ids: ['singleton'] }, 'g']]))[0][1].list[0];
  expect(v.isEnabled).toBe(false);
  expect(v.textBody).toBe('Je suis absent.');

  // Début à J+2 : programmée
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Tri et alertes/ }).click();
  await c.getByRole('switch', { name: 'Répondre automatiquement' }).click();
  const d = new Date(Date.now() + 2 * 86_400_000);
  await c.getByLabel('Début').fill(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Réponse automatique enregistrée')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer les réglages' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Réponse automatique programmée à partir du' })).toBeVisible();
});

// --- Transfert ---

const perf = () => ({ email: env('E2E_PERF_EMAIL'), password: env('E2E_PERF_PASSWORD') });
const rulesOf = async () => (await jmap([['x:MailRule/get', { ids: null }, 'g']]))[0][1].list;
const arrived = (subject: string, as?: { email: string; password: string }) =>
  expect.poll(async () => (await emailsBySubject(subject, as)).length, { timeout: 30_000 }).toBeGreaterThan(0);
const fwd = (page: Page) => card(page, 'Transfert');

// Remplit la carte ; `keep` faux décoche la copie. N'enregistre pas.
async function fillForward(page: Page, to: string, keep = true) {
  const c = fwd(page);
  await c.getByRole('switch', { name: 'Transférer tous mes messages' }).click();
  await c.getByLabel('À', { exact: true }).fill(to);
  if (!keep) await c.getByRole('switch', { name: 'Garder une copie dans cette boîte' }).click();
}
async function enableForward(page: Page, to: string, keep = true) {
  await fillForward(page, to, keep);
  await fwd(page).getByRole('button', { name: 'Enregistrer' }).click();
  const d = page.getByRole('alertdialog');
  await expect(d.getByText(`Tous vos messages seront transférés à ${to}.`)).toBeVisible();
  await d.getByRole('button', { name: 'Transférer' }).click();
  await expect(page.getByText('Transfert enregistré')).toBeVisible();
}
const guarded = (name: string, subject: string, to: string) => ({
  name, isEnabled: true, position: 100,
  conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'contains', values: { [subject]: true } } }, matchNone: { '0': { '@type': 'SpamScore', percent: 50 } } },
  actions: { redirect: { addresses: { [to]: true }, keepCopy: true } },
});

test('transfert global vers bob, copie gardée : chez bob et chez alice, absent de la liste des règles', async ({ page }) => {
  await openFilters(page);
  await enableForward(page, env('E2E_BOB_EMAIL'));
  await expect(card(page, 'Règles').getByText('Aucune règle pour le moment.')).toBeVisible();
  const s = `fwd-e2e-${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), s, {}, perf());
  await arrived(s, bob());
  await arrived(s);
  const [r] = await rulesOf();
  expect(r.actions.redirect).toMatchObject({ addresses: { [env('E2E_BOB_EMAIL')]: true }, keepCopy: true });
});

test('transfert sans copie : chez bob seulement', async ({ page }) => {
  await openFilters(page);
  await enableForward(page, env('E2E_BOB_EMAIL'), false);
  const s = `fwd-nocopy-e2e-${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), s, {}, perf());
  await arrived(s, bob());
  expect(await emailsBySubject(s)).toEqual([]);
});

test('transfert désactivé : la règle reste, rien ne part', async ({ page }) => {
  await openFilters(page);
  await enableForward(page, env('E2E_BOB_EMAIL'));
  await fwd(page).getByRole('switch', { name: 'Transférer tous mes messages' }).click();
  await fwd(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Transfert enregistré').last()).toBeVisible();
  await expect.poll(async () => (await rulesOf())[0].isEnabled).toBe(false);
  expect((await rulesOf())[0].actions.redirect.addresses).toEqual({ [env('E2E_BOB_EMAIL')]: true });
  const s = `fwd-off-e2e-${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), s, {}, perf());
  await arrived(s);
  expect(await emailsBySubject(s, bob())).toEqual([]);
});

test('transfert global : le spam n’est jamais transféré', async ({ page }) => {
  await openFilters(page);
  await enableForward(page, env('E2E_BOB_EMAIL'));
  const ts = Date.now(), spam = `fwd-spam-e2e-${ts}`, ok = `fwd-ok-e2e-${ts}`;
  sendSpam(env('E2E_ALICE_EMAIL'), spam);
  sendMail(env('E2E_ALICE_EMAIL'), ok, {}, perf());
  await arrived(ok, bob());
  const junk = (await roleId('junk'))!;
  await expect.poll(async () => (await emailsBySubject(spam)).some((m) => m.mailboxIds[junk!]), { timeout: 30_000 }).toBe(true);
  expect(await emailsBySubject(spam, bob())).toEqual([]);
});

test('transfert : adresses de l’utilisateur refusées, rien créé', async ({ page }) => {
  await openFilters(page);
  const c = fwd(page);
  for (const mine of [env('E2E_ALICE_EMAIL'), `postmaster@${env('E2E_ALICE_EMAIL').split('@')[1]}`]) {
    await fillForward(page, mine);
    await c.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(c.getByText(/vos adresses/)).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await c.getByRole('switch', { name: 'Transférer tous mes messages' }).click(); // éteint pour le tour suivant
  }
  expect(await rulesOf()).toEqual([]);
});

test('transfert : au plus 5 transferts actifs', async ({ page }) => {
  const ts = Date.now(), bobMail = env('E2E_BOB_EMAIL');
  const r = await jmap([['x:MailRule/set', { create: Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`r${i}`, guarded(`Fwd ${i}`, `zz-${ts}-${i}`, bobMail)])) }, 'c']]);
  expect(Object.keys(r[0][1].created)).toHaveLength(5);
  await openFilters(page);
  const c = fwd(page);
  await fillForward(page, bobMail);
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(c.getByText(/Au plus 5 transferts actifs/)).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await rulesOf()).toHaveLength(5);

  const rules = card(page, 'Règles');
  await rules.getByRole('switch', { name: /Fwd 1/ }).click();
  await expect(rules.getByRole('switch', { name: /Fwd 1/ })).toHaveAttribute('aria-checked', 'false');
  await rules.getByRole('switch', { name: /Fwd 1/ }).click(); // 4 actives + 1 : accepté
  await expect(rules.getByRole('switch', { name: /Fwd 1/ })).toHaveAttribute('aria-checked', 'true');
  await rules.getByRole('switch', { name: /Fwd 1/ }).click();
  await expect(rules.getByRole('switch', { name: /Fwd 1/ })).toHaveAttribute('aria-checked', 'false');
  await c.getByRole('button', { name: 'Enregistrer' }).click(); // 4 actives : le transfert global passe
  await page.getByRole('alertdialog').getByRole('button', { name: 'Transférer' }).click();
  await expect(page.getByText('Transfert enregistré')).toBeVisible();
  await rules.getByRole('switch', { name: /Fwd 1/ }).click(); // 5 actives dont le global : refusé
  await expect(rules.getByText(/Au plus 5 transferts actifs/)).toBeVisible();
  await expect(rules.getByRole('switch', { name: /Fwd 1/ })).toHaveAttribute('aria-checked', 'false');
});

test('transfert : droit retiré (forbidden), saisie gardée', async ({ page }) => {
  await page.route((u) => /\/jmap\/?$/.test(u.pathname), async (route) => {
    if (route.request().method() !== 'POST' || !route.request().postData()?.includes('x:MailRule/set')) return route.continue();
    await route.fulfill({ json: { methodResponses: [['x:MailRule/set', { created: null, notCreated: { n: { type: 'forbidden' } } }, route.request().postDataJSON().methodCalls[0][2]]], sessionState: 's' } });
  });
  await openFilters(page);
  await fillForward(page, env('E2E_BOB_EMAIL'));
  await fwd(page).getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Transférer' }).click();
  await expect(fwd(page).getByText(/administrateur/)).toBeVisible();
  await expect(fwd(page).getByLabel('À', { exact: true })).toHaveValue(env('E2E_BOB_EMAIL'));
  expect(await rulesOf()).toEqual([]);
});

test('transfert : échec HTTP affiché en français', async ({ page }) => {
  await page.route((u) => /\/jmap\/?$/.test(u.pathname), async (route) => {
    if (route.request().method() !== 'POST' || !route.request().postData()?.includes('x:MailRule/set')) return route.continue();
    await route.fulfill({ status: 400, contentType: 'text/plain', body: 'bad request' });
  });
  await openFilters(page);
  await fillForward(page, env('E2E_BOB_EMAIL'));
  await fwd(page).getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Transférer' }).click();
  await expect(fwd(page).getByText('Enregistrement impossible. Votre saisie est conservée, réessayez.')).toBeVisible();
  await expect(page.getByText(/HTTP 400/)).toHaveCount(0);
  expect(await rulesOf()).toEqual([]);
});

const UNSAVED = 'Modification non enregistrée — cliquez sur Enregistrer.';

test('réponse automatique : note non enregistrée tant que l’interrupteur diffère', async ({ page }) => {
  await openFilters(page);
  const c = card(page, 'Réponse automatique');
  const sw = c.getByRole('switch', { name: 'Répondre automatiquement' });
  await sw.click();
  await expect(c.getByText(UNSAVED)).toBeVisible();
  await sw.click();
  await expect(c.getByText(UNSAVED)).toHaveCount(0);
  await sw.click();
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Réponse automatique enregistrée')).toBeVisible();
  await expect(c.getByText(UNSAVED)).toHaveCount(0);
});

test('transfert : note non enregistrée tant que l’interrupteur diffère', async ({ page }) => {
  await openFilters(page);
  const c = fwd(page);
  const sw = c.getByRole('switch', { name: 'Transférer tous mes messages' });
  await sw.click();
  await expect(c.getByText(UNSAVED)).toBeVisible();
  await sw.click();
  await expect(c.getByText(UNSAVED)).toHaveCount(0);
  await enableForward(page, env('E2E_BOB_EMAIL'));
  await expect(c.getByText(UNSAVED)).toHaveCount(0);
});

test('transfert : note de perte sur la carte sans copie', async ({ page }) => {
  await openFilters(page);
  const c = fwd(page);
  const loss = c.getByText('Si un transfert échoue (adresse erronée, boîte refusée), le message sera perdu sans avertissement.');
  await expect(loss).toHaveCount(0);
  await c.getByRole('switch', { name: 'Garder une copie dans cette boîte' }).click();
  await expect(loss).toBeVisible();
});

// --- Action « transférer à » dans l'éditeur de règle ---

// actions renvoyées par le serveur avec leurs valeurs par défaut (false, null, {}) : seules les non vides comptent
const nonEmpty = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] != null && o[k] !== false && !(typeof o[k] === 'object' && !Object.keys(o[k] as object).length));

async function newForwardRule(page: Page, word: string, to: string) {
  await card(page, 'Règles').getByRole('button', { name: 'Nouvelle règle' }).click();
  const d = page.getByRole('dialog', { name: 'Nouvelle règle' });
  await d.getByLabel('Si', { exact: true }).selectOption('subject');
  await d.getByLabel('Opérateur').selectOption('contains');
  await d.getByLabel('Valeurs').fill(word);
  await d.getByRole('checkbox', { name: 'Transférer à' }).check();
  await d.getByLabel('Adresse de transfert').fill(to);
  return d;
}

test('règle transférer à : chez bob et chez alice, résumé, exception spam écrite', async ({ page }) => {
  const word = `regle-fwd-e2e-${Date.now()}`, bobMail = env('E2E_BOB_EMAIL');
  await openFilters(page);
  const d = await newForwardRule(page, word, bobMail);
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(card(page, 'Règles').getByText(`l'objet contient ${word} alors transférer à ${bobMail}`)).toBeVisible();
  const [r] = await rulesOf();
  expect(r.actions.redirect).toMatchObject({ addresses: { [bobMail]: true }, keepCopy: true });
  expect(r.conditions.matchNone['0']).toMatchObject({ '@type': 'SpamScore', percent: 50 });
  const s = `${word} test`;
  sendMail(env('E2E_ALICE_EMAIL'), s, {}, perf());
  await arrived(s, bob());
  await arrived(s);
});

test('règle transférer à : plafond relevé côté serveur (deux transferts partent)', async ({ page }) => {
  const word = `regle-max-e2e-${Date.now()}`, bobMail = env('E2E_BOB_EMAIL'), perfMail = env('E2E_PERF_EMAIL');
  await jmap([['x:MailRule/set', { create: {
    g: { name: 'Transfert', isEnabled: true, position: 0, conditions: { matchAll: {}, matchNone: { '0': { '@type': 'SpamScore', percent: 50 } } }, actions: { redirect: { addresses: { [perfMail]: true }, keepCopy: true } } },
    b: guarded('Vers bob', word, bobMail),
  } }, 'c']]);
  await openFilters(page);
  const s = `${word} test`;
  sendMail(env('E2E_ALICE_EMAIL'), s); // alice à elle-même : l'expéditeur n'est ni perf ni bob (l'authentification SMTP du compte « totp » exige le code)
  await arrived(s, bob());
  await arrived(s, perf());
});

test('règle transférer à : copie décochée, les autres actions sont désactivées et non écrites', async ({ page }) => {
  const ts = Date.now(), word = `regle-nocopy-e2e-${ts}`, label = `Étiq ${ts}`;
  const labelId = (await jmap([['Mailbox/set', { create: { l: { name: label, isSubscribed: true } } }, 's']]))[0][1].created.l.id;
  try {
    await openFilters(page);
    const d = await newForwardRule(page, word, env('E2E_BOB_EMAIL'));
    await d.getByRole('checkbox', { name: label }).check();
    await d.getByRole('checkbox', { name: 'Marquer comme lu' }).check();
    await d.getByRole('checkbox', { name: 'Garder une copie' }).uncheck();
    for (const c of [d.getByLabel('Ranger dans'), d.getByRole('checkbox', { name: label }), d.getByRole('checkbox', { name: 'Marquer comme lu' }), d.getByRole('checkbox', { name: 'Ajouter aux favoris' })]) await expect(c).toBeDisabled();
    await d.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(card(page, 'Règles').getByText(/sans garder de copie/)).toBeVisible();
    const [r] = await rulesOf();
    expect(nonEmpty(r.actions)).toEqual(['redirect']);
    expect(r.actions.redirect.keepCopy).toBe(false);
  } finally {
    await jmap([['Mailbox/set', { destroy: [labelId], onDestroyRemoveEmails: true }, 'd']]);
  }
});

test('règle transférer à : seule action, adresse validée', async ({ page }) => {
  await openFilters(page);
  const d = await newForwardRule(page, 'x-e2e', env('E2E_ALICE_EMAIL'));
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d.getByText(/vos adresses/)).toBeVisible();
  await d.getByLabel('Adresse de transfert').fill('pas-une-adresse');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d.getByText('Adresse invalide')).toBeVisible();
  expect(await rulesOf()).toEqual([]);
});

test('règle transférer à : ouverte, renommée, enregistrée, le transfert est intact', async ({ page }) => {
  const word = `regle-edit-e2e-${Date.now()}`, bobMail = env('E2E_BOB_EMAIL');
  const id = (await jmap([['x:MailRule/set', { create: { n: guarded('Vers bob', word, bobMail) } }, 'c']]))[0][1].created.n.id;
  await openFilters(page);
  const c = card(page, 'Règles');
  await c.getByRole('button', { name: /^Modifier/ }).click();
  const e = page.getByRole('dialog', { name: 'Modifier la règle' });
  await expect(e.getByRole('checkbox', { name: 'Transférer à' })).toBeChecked();
  await expect(e.getByLabel('Adresse de transfert')).toHaveValue(bobMail);
  await e.getByLabel('Nom de la règle').fill('Vers bob renommée');
  await e.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(c.getByText('Vers bob renommée')).toBeVisible();
  const r = (await jmap([['x:MailRule/get', { ids: [id] }, 'g']]))[0][1].list[0];
  expect(r.name).toBe('Vers bob renommée');
  expect(r.actions.redirect).toMatchObject({ addresses: { [bobMail]: true }, keepCopy: true });
  expect(r.conditions.matchNone['0']).toMatchObject({ '@type': 'SpamScore', percent: 50 });
});

test('règle transférer à : au plus 5 transferts actifs, sans rien écrire', async ({ page }) => {
  const ts = Date.now(), bobMail = env('E2E_BOB_EMAIL');
  await jmap([['x:MailRule/set', { create: Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`r${i}`, guarded(`Fwd ${i}`, `zz-${ts}-${i}`, bobMail)])) }, 'c']]);
  await openFilters(page);
  const d = await newForwardRule(page, `plafond-e2e-${ts}`, bobMail);
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d.getByText(/Au plus 5 transferts actifs/)).toBeVisible();
  expect(await rulesOf()).toHaveLength(5);
});

test('règles créées ailleurs : deux adresses, ou sans exception spam : lecture seule, désactivation sans perte', async ({ page }) => {
  const ts = Date.now(), bobMail = env('E2E_BOB_EMAIL'), perfMail = env('E2E_PERF_EMAIL');
  const two: Record<string, any> = guarded('Deux adresses', `zz-${ts}-a`, bobMail);
  two.actions.redirect.addresses = { [bobMail]: true, [perfMail]: true };
  const bare: Record<string, any> = guarded('Sans exception', `zz-${ts}-b`, bobMail);
  bare.conditions.matchNone = {};
  const created = (await jmap([['x:MailRule/set', { create: { a: two, b: bare } }, 'c']]))[0][1].created;
  const get = async (id: string) => (await jmap([['x:MailRule/get', { ids: [id] }, 'g']]))[0][1].list[0];
  const before = await get(created.a.id);
  await openFilters(page);
  const c = card(page, 'Règles');
  await expect(c.getByText('Créée ailleurs')).toHaveCount(2);
  await expect(c.getByRole('button', { name: /Modifier/ })).toHaveCount(0);
  await c.getByRole('switch', { name: /Deux adresses/ }).click();
  await expect(c.getByRole('switch', { name: /Deux adresses/ })).toHaveAttribute('aria-checked', 'false');
  const after = await get(created.a.id);
  expect(after.isEnabled).toBe(false);
  expect(after.conditions).toEqual(before.conditions);
  expect(after.actions).toEqual(before.actions);
});

test('transfert : Enregistrer sans changement ne redemande pas la confirmation, un changement d’adresse oui', async ({ page }) => {
  await openFilters(page);
  await enableForward(page, env('E2E_BOB_EMAIL'));
  const c = fwd(page);
  await expect(page.getByText('Transfert enregistré')).toHaveCount(0, { timeout: 15_000 }); // le toast de l'activation a disparu
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Transfert enregistré')).toBeVisible(); // enregistré sans dialogue
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await c.getByLabel('À', { exact: true }).fill(env('E2E_PERF_EMAIL'));
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('alertdialog').getByText(`Tous vos messages seront transférés à ${env('E2E_PERF_EMAIL')}.`)).toBeVisible();
});

// --- Rappels de transfert ---

test('rappel : transfert global affiché avec la réponse automatique, désactivable sans toucher à l’adresse', async ({ page }) => {
  const bobMail = env('E2E_BOB_EMAIL');
  await jmap([['VacationResponse/set', { update: { singleton: { isEnabled: true, subject: 'Absent', textBody: 'Je suis absent.' } } }, 'v']]);
  await jmap([['x:MailRule/set', { create: { g: { name: 'Transfert', isEnabled: true, position: 0, conditions: { matchAll: {}, matchNone: { '0': { '@type': 'SpamScore', percent: 50 } } }, actions: { redirect: { addresses: { [bobMail]: true }, keepCopy: true } } } } }, 'c']]);
  // la création de la règle régénère le script `managed` : attendre que la réponse automatique soit de nouveau lue active
  await expect.poll(async () => (await jmap([['VacationResponse/get', { ids: ['singleton'] }, 'g']]))[0][1].list[0]?.isEnabled).toBe(true);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const vac = page.getByRole('status').filter({ hasText: 'Réponse automatique active' });
  const banner = page.getByRole('status').filter({ hasText: `Vos messages sont transférés à ${bobMail}` });
  await expect(vac).toBeVisible();
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Arrêter le transfert', exact: true }).click();
  await expect(banner).toHaveCount(0);
  await expect(vac).toBeVisible();
  const [r] = await rulesOf();
  expect(r.isEnabled).toBe(false);
  expect(r.actions.redirect.addresses).toEqual({ [bobMail]: true });
});

const globalRule = (to: string) => ({ name: 'Transfert', isEnabled: true, position: 0, conditions: { matchAll: {}, matchNone: { '0': { '@type': 'SpamScore', percent: 50 } } }, actions: { redirect: { addresses: { [to]: true }, keepCopy: true } } });
const vacationOf = async () => (await jmap([['VacationResponse/get', { ids: ['singleton'] }, 'g']]))[0][1].list[0];

test('rappel : boutons explicites, transfert arrêté puis rétabli par Annuler', async ({ page }) => {
  const bobMail = env('E2E_BOB_EMAIL'), perfMail = env('E2E_PERF_EMAIL');
  await jmap([['VacationResponse/set', { update: { singleton: { isEnabled: true, subject: 'Absent', textBody: 'Je suis absent.' } } }, 'v']]);
  await jmap([['x:MailRule/set', { create: { g: globalRule(bobMail) } }, 'c']]);
  await expect.poll(async () => (await vacationOf()).isEnabled).toBe(true);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const vac = page.getByRole('status').filter({ hasText: 'Réponse automatique active' });
  const banner = page.getByRole('status').filter({ hasText: `Vos messages sont transférés à ${bobMail}` });
  await expect(vac.getByRole('button', { name: 'Désactiver la réponse automatique', exact: true })).toBeVisible();
  await banner.getByRole('button', { name: 'Arrêter le transfert', exact: true }).click();
  const toast = page.locator('.toast');
  await expect(toast).toContainText('Transfert arrêté');
  await expect(banner).toHaveCount(0);
  await expect(vac).toBeVisible();
  // l'adresse change entre l'arrêt et « Annuler » : seul l'interrupteur est réécrit
  const [r] = await rulesOf();
  await jmap([['x:MailRule/set', { update: { [r.id]: { 'actions/redirect/addresses': { [perfMail]: true } } } }, 'u']]);
  await toast.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: `Vos messages sont transférés à ${perfMail}` })).toBeVisible();
  const [after] = await rulesOf();
  expect(after.isEnabled).toBe(true);
  expect(after.actions.redirect.addresses).toEqual({ [perfMail]: true });
  expect((await vacationOf()).isEnabled).toBe(true);
});

test('rappel : Arrêter le transfert refusé (forbidden) → message du droit retiré', async ({ page }) => {
  await jmap([['x:MailRule/set', { create: { g: globalRule(env('E2E_BOB_EMAIL')) } }, 'c']]);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const banner = page.getByRole('status').filter({ hasText: 'Vos messages sont transférés à' });
  await expect(banner).toBeVisible();
  await page.route((u) => /\/jmap\/?$/.test(u.pathname), async (route) => {
    if (route.request().method() !== 'POST' || !route.request().postData()?.includes('x:MailRule/set')) return route.continue();
    const id = Object.keys(route.request().postDataJSON().methodCalls[0][1].update ?? {})[0];
    await route.fulfill({ json: { methodResponses: [['x:MailRule/set', { updated: null, notUpdated: { [id]: { type: 'forbidden' } } }, route.request().postDataJSON().methodCalls[0][2]]], sessionState: 's' } });
  });
  await banner.getByRole('button', { name: 'Arrêter le transfert', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Votre administrateur n’a pas autorisé le transfert pour ce compte.');
});

test('rappel : réponse automatique désactivée puis rétablie par Annuler', async ({ page }) => {
  await jmap([['VacationResponse/set', { update: { singleton: { isEnabled: true, subject: 'Absent', textBody: 'Je suis absent.' } } }, 'v']]);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const vac = page.getByRole('status').filter({ hasText: 'Réponse automatique active' });
  await vac.getByRole('button', { name: 'Désactiver la réponse automatique', exact: true }).click();
  const toast = page.locator('.toast');
  await expect(toast).toContainText('Réponse automatique désactivée');
  await expect(vac).toHaveCount(0);
  await jmap([['VacationResponse/set', { update: { singleton: { textBody: 'Texte modifié.' } } }, 'v']]);
  await toast.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(vac).toBeVisible();
  const v = await vacationOf();
  expect(v.isEnabled).toBe(true);
  expect(v.textBody).toBe('Texte modifié.');
});

test('rappel : une règle qui transfère, « Voir » ouvre Tri et alertes', async ({ page }) => {
  await jmap([['x:MailRule/set', { create: { r: guarded('Vers bob', 'rappel-e2e', env('E2E_BOB_EMAIL')) } }, 'c']]);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const banner = page.getByRole('status').filter({ hasText: '1 règle transfère certains de vos messages' });
  await expect(banner).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Vos messages sont transférés' })).toHaveCount(0);
  await banner.getByRole('button', { name: 'Voir' }).click();
  await expect(page).toHaveURL(/\/settings\/filters$/);
});

test('rappel : masqué sur un compte partagé, relu au retour sur le compte principal', async ({ page }) => {
  const bobMail = env('E2E_BOB_EMAIL'), group = 'equipe@example.test';
  await jmap([['x:MailRule/set', { create: { g: { name: 'Transfert', isEnabled: true, position: 0, conditions: { matchAll: {}, matchNone: { '0': { '@type': 'SpamScore', percent: 50 } } }, actions: { redirect: { addresses: { [bobMail]: true }, keepCopy: true } } } } }, 'c']]);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const banner = page.getByRole('status').filter({ hasText: `Vos messages sont transférés à ${bobMail}` });
  await expect(banner).toBeVisible();
  const account = page.getByRole('button', { name: 'Menu du compte' });
  await account.click();
  await page.getByRole('button', { name: `Passer au compte ${group}` }).click();
  await expect(account).toContainText(group);
  await expectInbox(page);
  await expect(banner).toHaveCount(0);
  await account.click();
  await page.getByRole('button', { name: `Passer au compte ${env('E2E_ALICE_EMAIL')}` }).click();
  await expect(banner).toBeVisible();
});

// --- Éditeur : étiquette supprimée, modification concurrente (1.6.1) ---

const subjectRule = (name: string, word: string, actions: Record<string, unknown>, guard = false) => ({
  name, isEnabled: true, position: 100,
  conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'contains', values: { [word]: true } } }, ...(guard ? { matchNone: { '0': { '@type': 'SpamScore', percent: 50 } } } : {}) },
  actions,
});

test('éditeur : étiquette supprimée décochable', async ({ page }) => {
  const ts = Date.now(), word = `regle-del-e2e-${ts}`;
  const labelId = (await jmap([['Mailbox/set', { create: { l: { name: `Étiq ${ts}`, isSubscribed: true } } }, 's']]))[0][1].created.l.id;
  const id = (await jmap([['x:MailRule/set', { create: { n: subjectRule('Étiquette', word, { copyTo: { [labelId]: true } }) } }, 'c']]))[0][1].created.n.id;
  await jmap([['Mailbox/set', { destroy: [labelId], onDestroyRemoveEmails: true }, 'd']]);
  await expect.poll(async () => (await jmap([['Mailbox/get', { ids: [labelId] }, 'g']]))[0][1].notFound).toEqual([labelId]);
  // E était la seule étiquette du compte : aucune mailbox sans rôle ne subsiste
  expect((await jmap([['Mailbox/get', { ids: null, properties: ['role'] }, 'g']]))[0][1].list.filter((m: { role: string | null }) => !m.role)).toEqual([]);
  await openFilters(page);
  const c = card(page, 'Règles');
  await c.getByRole('button', { name: /^Modifier/ }).click();
  const e = page.getByRole('dialog', { name: 'Modifier la règle' });
  const ghost = e.getByRole('checkbox', { name: 'Étiquette supprimée' });
  await expect(ghost).toBeChecked();
  await expect(e.getByRole('group', { name: 'Ajouter l’étiquette' }).getByRole('checkbox')).toHaveCount(1);
  await ghost.uncheck();
  await e.getByRole('checkbox', { name: 'Marquer comme lu' }).check();
  await e.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(c.getByText(/marquer comme lu/)).toBeVisible();
  const r = (await jmap([['x:MailRule/get', { ids: [id] }, 'g']]))[0][1].list[0];
  expect(nonEmpty(r.actions)).toEqual(['addKeywords']);
  expect(Object.keys(r.actions.copyTo ?? {})).toEqual([]);
});

test('éditeur : règle qui copie vers la boîte de réception → nom du dossier', async ({ page }) => {
  const word = `regle-inbox-e2e-${Date.now()}`;
  await jmap([['x:MailRule/set', { create: { n: subjectRule('Vers réception', word, { copyTo: { [(await roleId('inbox'))!]: true } }) } }, 'c']]);
  await openFilters(page);
  await card(page, 'Règles').getByRole('button', { name: /^Modifier/ }).click();
  const e = page.getByRole('dialog', { name: 'Modifier la règle' });
  await expect(e.getByRole('checkbox', { name: 'Boîte de réception' })).toBeChecked();
  await expect(e.getByText('Étiquette supprimée')).toHaveCount(0);
});

test('éditeur : règle modifiée ailleurs, rien n’est écrasé', async ({ page }) => {
  const word = `regle-conc-e2e-${Date.now()}`;
  const id = (await jmap([['x:MailRule/set', { create: { n: subjectRule('Avant', word, { addKeywords: { $seen: true } }) } }, 'c']]))[0][1].created.n.id;
  await openFilters(page);
  const c = card(page, 'Règles');
  await c.getByRole('button', { name: /^Modifier/ }).click();
  const e = page.getByRole('dialog', { name: 'Modifier la règle' });
  await expect(e.getByLabel('Valeurs')).toHaveValue(word);
  await jmap([['x:MailRule/set', { update: { [id]: { name: 'Ailleurs' } } }, 'u']]);
  await e.getByRole('checkbox', { name: 'Ajouter aux favoris' }).check();
  await e.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(e.getByRole('alert')).toHaveText('Cette règle a été modifiée ailleurs entre-temps. Fermez-la et rouvrez-la.');
  const get = async () => (await jmap([['x:MailRule/get', { ids: [id] }, 'g']]))[0][1].list[0];
  expect((await get()).name).toBe('Ailleurs');
  expect(nonEmpty((await get()).actions.addKeywords ?? {})).toEqual(['$seen']);
  await e.getByRole('button', { name: 'Annuler' }).click();
  await c.getByRole('button', { name: /^Modifier/ }).click();
  const e2 = page.getByRole('dialog', { name: 'Modifier la règle' });
  await expect(e2.getByLabel('Nom de la règle')).toHaveValue('Ailleurs');
  await e2.getByRole('checkbox', { name: 'Ajouter aux favoris' }).check();
  await e2.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(c.getByText(/ajouter aux favoris/)).toBeVisible();
  expect(Object.keys((await get()).actions.addKeywords).sort()).toEqual(['$flagged', '$seen']);
});

test('éditeur : deux enregistrements de suite sans faux positif', async ({ page }) => {
  const word = `regle-deux-e2e-${Date.now()}`;
  await jmap([['x:MailRule/set', { create: { n: subjectRule('Deux', word, { addKeywords: { $seen: true } }) } }, 'c']]);
  await openFilters(page);
  const c = card(page, 'Règles');
  for (const [name, on] of [['Ajouter aux favoris', true], ['Marquer comme lu', false]] as const) {
    await c.getByRole('button', { name: /^Modifier/ }).click();
    const e = page.getByRole('dialog', { name: 'Modifier la règle' });
    await e.getByRole('checkbox', { name }).setChecked(on);
    await e.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(e).toBeHidden();
  }
  const [r] = await rulesOf();
  expect(nonEmpty(r.actions.addKeywords)).toEqual(['$flagged']);
});

test('éditeur : transfert ajouté à une règle 1.5.0', async ({ page }) => {
  const ts = Date.now(), word = `regle-150-e2e-${ts}`, bobMail = env('E2E_BOB_EMAIL');
  const junk = (await roleId('junk'))!;
  const id = (await jmap([['x:MailRule/set', { create: { n: subjectRule('Rangement', word, { moveTo: { [junk]: true } }) } }, 'c']]))[0][1].created.n.id;
  await openFilters(page);
  const c = card(page, 'Règles');
  await c.getByRole('button', { name: /^Modifier/ }).click();
  const e = page.getByRole('dialog', { name: 'Modifier la règle' });
  await e.getByRole('checkbox', { name: 'Transférer à' }).check();
  await e.getByLabel('Adresse de transfert').fill(bobMail);
  await e.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(c.getByText(new RegExp(`transférer à ${bobMail}`))).toBeVisible();
  const r = (await jmap([['x:MailRule/get', { ids: [id] }, 'g']]))[0][1].list[0];
  expect(r.actions.redirect).toMatchObject({ addresses: { [bobMail]: true }, keepCopy: true });
  expect(Object.keys(r.actions.moveTo)).toEqual([junk]);
  expect(r.conditions.matchNone['0']).toMatchObject({ '@type': 'SpamScore', percent: 50 });
});

test('éditeur : copie retirée', async ({ page }) => {
  const ts = Date.now(), word = `regle-copie-e2e-${ts}`, bobMail = env('E2E_BOB_EMAIL');
  const labelId = (await jmap([['Mailbox/set', { create: { l: { name: `Étiq ${ts}`, isSubscribed: true } } }, 's']]))[0][1].created.l.id;
  try {
    const id = (await jmap([['x:MailRule/set', { create: { n: subjectRule('Vers bob', word, { redirect: { addresses: { [bobMail]: true }, keepCopy: true }, copyTo: { [labelId]: true } }, true) } }, 'c']]))[0][1].created.n.id;
    await openFilters(page);
    const c = card(page, 'Règles');
    await c.getByRole('button', { name: /^Modifier/ }).click();
    const e = page.getByRole('dialog', { name: 'Modifier la règle' });
    await e.getByRole('checkbox', { name: 'Garder une copie' }).uncheck();
    for (const x of [e.getByLabel('Ranger dans'), e.getByRole('checkbox', { name: `Étiq ${ts}` }), e.getByRole('checkbox', { name: 'Marquer comme lu' })]) await expect(x).toBeDisabled();
    await e.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(c.getByText(/sans garder de copie/)).toBeVisible();
    const r = (await jmap([['x:MailRule/get', { ids: [id] }, 'g']]))[0][1].list[0];
    expect(r.actions.redirect.keepCopy).toBe(false);
    expect(nonEmpty(r.actions)).toEqual(['redirect']);
  } finally {
    await jmap([['Mailbox/set', { destroy: [labelId], onDestroyRemoveEmails: true }, 'd']]);
  }
});

// --- 1.7.1 : cartes à jour après « Annuler », confirmation conservée, note annoncée ---

async function gotoFilters(page: Page) {
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Tri et alertes/ }).click();
  await expect(page).toHaveURL(/\/settings\/filters$/);
}

test('Annuler depuis Tri et alertes ouvert : carte Transfert à jour, saisie de la réponse automatique conservée', async ({ page }) => {
  await jmap([['VacationResponse/set', { update: { singleton: { isEnabled: true, subject: 'Absent', textBody: 'Je suis absent.' } } }, 'v']]);
  await jmap([['x:MailRule/set', { create: { g: globalRule(env('E2E_BOB_EMAIL')) } }, 'c']]);
  await expect.poll(async () => (await vacationOf()).isEnabled).toBe(true);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('status').filter({ hasText: 'Vos messages sont transférés' }).getByRole('button', { name: 'Arrêter le transfert', exact: true }).click();
  const toast = page.locator('.toast');
  await expect(toast).toContainText('Transfert arrêté');
  await gotoFilters(page);
  await expect(fwd(page).getByRole('switch', { name: 'Transférer tous mes messages' })).toHaveAttribute('aria-checked', 'false');
  await card(page, 'Réponse automatique').getByLabel('Objet').fill('Saisie en cours');
  await toast.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(fwd(page).getByRole('switch', { name: 'Transférer tous mes messages' })).toHaveAttribute('aria-checked', 'true');
  await expect(fwd(page).getByText('Modification non enregistrée')).toHaveCount(0);
  await expect(card(page, 'Réponse automatique').getByLabel('Objet')).toHaveValue('Saisie en cours');
});

test('Annuler depuis Tri et alertes ouvert : carte Réponse automatique à jour, saisie du transfert conservée', async ({ page }) => {
  await jmap([['VacationResponse/set', { update: { singleton: { isEnabled: true, subject: 'Absent', textBody: 'Je suis absent.' } } }, 'v']]);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('status').filter({ hasText: 'Réponse automatique active' }).getByRole('button', { name: 'Désactiver la réponse automatique', exact: true }).click();
  const toast = page.locator('.toast');
  await expect(toast).toContainText('Réponse automatique désactivée');
  await gotoFilters(page);
  const vac = card(page, 'Réponse automatique');
  await expect(vac.getByRole('switch', { name: 'Répondre automatiquement' })).toHaveAttribute('aria-checked', 'false');
  await fwd(page).getByLabel('À', { exact: true }).fill('saisie@example.test');
  await toast.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(vac.getByRole('switch', { name: 'Répondre automatiquement' })).toHaveAttribute('aria-checked', 'true');
  await expect(vac.getByText('Modification non enregistrée')).toHaveCount(0);
  await expect(fwd(page).getByLabel('À', { exact: true })).toHaveValue('saisie@example.test');
});

test('note Modification non enregistrée annoncée', async ({ page }) => {
  await openFilters(page);
  await fwd(page).getByRole('switch', { name: 'Transférer tous mes messages' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Modification non enregistrée' })).toBeVisible();
});

test('transfert : confirmation conservée quand la relecture change la règle visée', async ({ page }) => {
  const bobMail = env('E2E_BOB_EMAIL'), perfMail = env('E2E_PERF_EMAIL'), dest = 'dest-e2e@example.test';
  const created = (await jmap([['x:MailRule/set', { create: { a: { ...globalRule(perfMail), isEnabled: false, position: 0 }, b: { ...globalRule(bobMail), position: 1 } } }, 'c']]))[0][1].created;
  await openFilters(page);
  const c = fwd(page);
  await expect(c.getByLabel('À', { exact: true })).toHaveValue(bobMail);
  await jmap([['x:MailRule/set', { update: { [created.b.id]: { isEnabled: false }, [created.a.id]: { isEnabled: true } } }, 'u']]);
  await c.getByLabel('À', { exact: true }).fill(dest);
  await c.getByRole('button', { name: 'Enregistrer' }).click();
  const d = page.getByRole('alertdialog');
  await expect(d.getByText(`Tous vos messages seront transférés à ${dest}.`)).toBeVisible();
  await page.waitForTimeout(500); // laisser un éventuel remontage se produire
  await expect(d).toBeVisible();
  await d.getByRole('button', { name: 'Transférer' }).click();
  await expect(page.getByText('Transfert enregistré')).toBeVisible();
  await expect.poll(async () => (await rulesOf()).filter((r: { isEnabled: boolean }) => r.isEnabled).map((r: any) => Object.keys(r.actions.redirect.addresses)[0])).toEqual([dest]);
});
