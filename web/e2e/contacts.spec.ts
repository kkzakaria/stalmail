import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { env, expectInbox, jmap, row, sendMail, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

// Carte créée côté serveur dans le carnet par défaut (créé s'il manque, comme le webmail).
async function createCard(name: string, email: string, extra: Record<string, unknown> = {}): Promise<string> {
  const books = (await jmap([['AddressBook/get', { ids: null }, 'a']]))[0][1].list as { id: string; isDefault: boolean }[];
  let book = (books.find((b) => b.isDefault) ?? books[0])?.id;
  if (!book) book = (await jmap([['AddressBook/set', { create: { b: { name: 'Contacts', isDefault: true } } }, 's']]))[0][1].created.b.id;
  const r = await jmap([['ContactCard/set', { create: { c: { uid: `urn:uuid:${crypto.randomUUID()}`, addressBookIds: { [book!]: true }, name: { full: name }, emails: { e: { address: email } }, ...extra } } }, 's']]);
  expect(r[0][1].created?.c?.id).toBeTruthy();
  return r[0][1].created.c.id;
}

const PROPS = ['name', 'emails', 'phones', 'notes', 'organizations', 'keywords', 'vCard'];
const getCard = async (id: string) => (await jmap([['ContactCard/get', { ids: [id], properties: PROPS }, 'g']]))[0][1].list[0] as Record<string, any> | undefined;

async function openContacts(page: Page) {
  await page.getByRole('navigation', { name: 'Espaces' }).getByRole('button', { name: 'Contacts' }).click();
}
const contactList = (page: Page) => page.getByRole('list', { name: 'Contacts' });
async function openContact(page: Page, name: string) {
  await openContacts(page);
  await contactList(page).getByText(name, { exact: true }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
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

test('auto-complétion : une adresse complète tapée n’est pas remplacée par une suggestion qui la contient', async ({ page }) => {
  const stamp = Date.now();
  await createCard(`Jo Ann ${stamp}`, `joann.${stamp}@ex.test`);
  await start(page);
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  const to = c.getByLabel('À', { exact: true });
  await to.pressSequentially(`ann.${stamp}@ex.test`);
  await expect(c.getByRole('option', { name: new RegExp(`Jo Ann ${stamp}`) })).toBeVisible();
  await to.press('Enter');
  await expect(c.locator('.chip')).toHaveCount(1);
  await expect(c.locator('.chip')).toHaveAttribute('title', `ann.${stamp}@ex.test`);
  // ↓ puis Entrée : la suggestion choisie explicitement est prise.
  await to.pressSequentially(`ann.${stamp}@ex.test`);
  await to.press('ArrowDown');
  await to.press('Enter');
  await expect(c.locator('.chip').nth(1)).toHaveAttribute('title', `joann.${stamp}@ex.test`);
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

test('carnet : créer un contact à 2 e-mails et 1 téléphone par le formulaire', async ({ page }) => {
  const stamp = Date.now();
  const name = `Créé Form ${stamp}`;
  const [e1, e2] = [`un.${stamp}@ex.test`, `deux.${stamp}@ex.test`];
  await start(page);
  await openContacts(page);
  await page.getByRole('button', { name: 'Nouveau contact' }).click();
  const f = page.getByRole('dialog', { name: 'Nouveau contact' });
  await f.getByLabel('Nom complet').fill(name);
  await f.getByLabel('E-mail 1', { exact: true }).fill(e1);
  await f.getByRole('button', { name: 'Ajouter : E-mail' }).click();
  await f.getByLabel('E-mail 2', { exact: true }).fill(e2);
  await f.getByLabel('Téléphone 1', { exact: true }).fill('+33 6 11 22 33 44');
  await f.getByRole('button', { name: 'Créer le contact' }).click();
  await expect(f).toHaveCount(0);
  await expect(contactList(page).getByText(name, { exact: true })).toBeVisible();
  const sheet = page.locator('.ct-detail');
  await expect(sheet.getByText(e1)).toBeVisible();
  await expect(sheet.getByText(e2)).toBeVisible();
  const all = (await jmap([['ContactCard/get', { ids: null, properties: ['name', 'emails', 'phones'] }, 'g']]))[0][1].list as Record<string, any>[];
  const card = all.find((c) => c.name?.full === name);
  expect(Object.values(card!.emails).map((e: any) => e.address).sort()).toEqual([e2, e1].sort());
  expect(Object.values(card!.phones).map((p: any) => p.number)).toEqual(['+33 6 11 22 33 44']);
});

test('carnet : modifier le téléphone ne change que phones (notes posées par JMAP intactes)', async ({ page }) => {
  const stamp = Date.now();
  const name = `Modif Tel ${stamp}`;
  const id = await createCard(name, `tel.${stamp}@ex.test`, { phones: { k1: { number: '01 02 03 04 05' } }, notes: { x: { note: 'note JMAP' } }, organizations: { o: { name: 'Atelier' } } });
  const before = await getCard(id);
  await start(page);
  await openContact(page, name);
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  const f = page.getByRole('dialog', { name: 'Modifier le contact' });
  await f.getByLabel('Téléphone 1', { exact: true }).fill('09 87 65 43 21');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status').getByText('Contact mis à jour')).toBeVisible();
  const after = await getCard(id);
  expect(Object.values(after!.phones).map((p: any) => p.number)).toEqual(['09 87 65 43 21']);
  expect({ ...after, phones: before!.phones }).toEqual(before);
});

test('carnet : favori, couleur, suppression', async ({ page }) => {
  const stamp = Date.now();
  const name = `Fiche ${stamp}`;
  const id = await createCard(name, `fiche.${stamp}@ex.test`);
  await start(page);
  await openContact(page, name);
  await page.getByRole('button', { name: 'Ajouter aux favoris' }).click();
  await expect(page.getByRole('button', { name: 'Retirer des favoris' })).toHaveAttribute('aria-pressed', 'true');
  expect((await getCard(id))!.keywords).toEqual({ favorite: true });
  await page.getByRole('button', { name: 'Filtres' }).click();
  await page.getByRole('menuitemradio', { name: /^Favoris/ }).click();
  await expect(page.locator('.ct-activef')).toContainText('Favoris');
  await expect(contactList(page).getByText(name, { exact: true })).toBeVisible();

  // Échap avec la palette ouverte : seule la palette se ferme, la fiche reste.
  await page.getByRole('button', { name: 'Personnaliser l’avatar' }).click();
  await expect(page.getByRole('dialog', { name: 'Personnaliser l’avatar' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Personnaliser l’avatar' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  // Échap annule : une couleur saisie puis abandonnée n'est pas enregistrée.
  await page.getByRole('button', { name: 'Personnaliser l’avatar' }).click();
  const pal = page.getByRole('dialog', { name: 'Personnaliser l’avatar' });
  await pal.getByRole('button', { name: /Personnalisée/ }).click();
  await pal.getByRole('textbox', { name: 'Personnalisée' }).fill('#123456');
  await page.keyboard.press('Escape');
  await expect(pal).toHaveCount(0);
  await page.waitForTimeout(1000); // une écriture éventuelle aurait eu le temps de partir
  expect(((await getCard(id))!.vCard?.properties ?? []).find((p: string[]) => p[0] === 'x-stalmail-color')).toBeUndefined();
  await page.getByRole('button', { name: 'Personnaliser l’avatar' }).click();
  const swatch = page.getByRole('dialog', { name: 'Personnaliser l’avatar' }).locator('.ct-sw:not(.on)').first();
  const color = (await swatch.getAttribute('title'))!;
  await swatch.click();
  await expect.poll(async () => ((await getCard(id))!.vCard?.properties ?? []).find((p: string[]) => p[0] === 'x-stalmail-color')?.[3]).toBe(color);

  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(contactList(page).getByText(name, { exact: true })).toHaveCount(0);
  expect(await getCard(id)).toBeUndefined();
});

test('carnet : « Écrire » ouvre la rédaction avec la pastille du contact', async ({ page }) => {
  const stamp = Date.now();
  const name = `Ecrire ${stamp}`;
  await createCard(name, `ecrire.${stamp}@ex.test`);
  await start(page);
  await openContact(page, name);
  await page.getByRole('button', { name: 'Écrire', exact: true }).click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await expect(c.locator('.chip', { hasText: name })).toBeVisible();
});

test('groupes : créer, ajouter depuis la sélection, écrire au groupe, supprimer sans toucher aux contacts', async ({ page }) => {
  const stamp = Date.now();
  const group = `Clients ${stamp}`;
  const [n1, n2] = [`Membre Un ${stamp}`, `Membre Deux ${stamp}`];
  const ids = [await createCard(n1, `un.${stamp}@ex.test`), await createCard(n2, `deux.${stamp}@ex.test`)];
  const uids = (await jmap([['ContactCard/get', { ids, properties: ['uid'] }, 'g']]))[0][1].list.map((c: { uid: string }) => c.uid).sort();
  const groupCard = async () => ((await jmap([['ContactCard/get', { ids: null, properties: ['name', 'kind', 'members'] }, 'g']]))[0][1].list as Record<string, any>[])
    .find((c) => c.kind === 'group' && c.name?.full === group);
  await start(page);
  await openContacts(page);

  await page.getByRole('tab', { name: /Groupes/ }).click();
  await page.getByRole('button', { name: 'Nouveau groupe' }).click();
  const title = page.getByRole('textbox', { name: 'Nom du groupe' });
  await expect(title).toBeFocused();
  await title.fill(group);
  await title.press('Enter');
  await expect(page.getByRole('status').getByText('Groupe renommé')).toBeVisible();
  await expect.poll(async () => (await groupCard())?.kind).toBe('group');

  await page.getByRole('tab', { name: /Contacts/ }).click();
  for (const n of [n1, n2]) await page.getByRole('button', { name: `Sélectionner ${n}` }).click();
  await page.getByRole('button', { name: 'Ajouter à un groupe' }).click();
  await page.getByRole('menuitemradio', { name: group }).click();
  await expect.poll(async () => Object.keys((await groupCard())?.members ?? {}).sort()).toEqual(uids);
  await page.keyboard.press('Escape'); // ferme le menu des groupes
  await expect(page.getByRole('menu')).toHaveCount(0);

  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await c.getByLabel('À', { exact: true }).pressSequentially('cli');
  await c.getByRole('option', { name: new RegExp(group) }).click();
  await expect(c.locator('.chip', { hasText: n1 })).toBeVisible();
  await expect(c.locator('.chip', { hasText: n2 })).toBeVisible();
  await c.getByRole('button', { name: 'Fermer', exact: true }).click();

  await page.getByRole('tab', { name: /Groupes/ }).click();
  await page.getByRole('list', { name: 'Groupes' }).getByText(group, { exact: true }).click();
  await page.getByRole('button', { name: 'Supprimer le groupe' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('list', { name: 'Groupes' }).getByText(group, { exact: true })).toHaveCount(0);
  expect(await groupCard()).toBeUndefined();
  expect((await jmap([['ContactCard/get', { ids, properties: ['uid'] }, 'g']]))[0][1].list).toHaveLength(2);
});

test('formulaire : groupe créé à la volée puis « Créer le contact » directement — le contact en est membre', async ({ page }) => {
  const stamp = Date.now();
  const [name, group] = [`Volée ${stamp}`, `Volée groupe ${stamp}`];
  await start(page);
  await openContacts(page);
  await page.getByRole('button', { name: 'Nouveau contact' }).click();
  const f = page.getByRole('dialog', { name: 'Nouveau contact' });
  await f.getByLabel('Nom complet').fill(name);
  await f.getByLabel('E-mail 1', { exact: true }).fill(`volee.${stamp}@ex.test`);
  await f.getByRole('button', { name: 'Nouveau groupe' }).click();
  await f.getByRole('textbox', { name: 'Nom du groupe' }).fill(group);
  await f.getByRole('button', { name: 'Créer le contact' }).click(); // la perte du focus lance la création du groupe
  await expect(f).toHaveCount(0);
  const all = async () => (await jmap([['ContactCard/get', { ids: null, properties: ['uid', 'name', 'kind', 'members'] }, 'g']]))[0][1].list as Record<string, any>[];
  await expect.poll(async () => {
    const l = await all();
    const uid = l.find((c) => c.name?.full === name)?.uid;
    return !!uid && !!l.find((c) => c.kind === 'group' && c.name?.full === group)?.members?.[uid];
  }).toBe(true);
});

test('suggestions : un correspondant fréquent est proposé, ajouté au carnet, et sa fiche liste ses conversations', async ({ page }) => {
  const stamp = Date.now();
  const bob = `totp+bob${stamp}@example.test`; // sous-adresse d'un compte local : livrée localement, aucun rebond externe
  await start(page);
  for (const n of [1, 2]) {
    await page.getByRole('button', { name: 'Nouveau message' }).first().click();
    const c = page.getByRole('dialog', { name: 'Rédaction' });
    await c.getByLabel('À', { exact: true }).fill(bob + ',');
    await c.getByLabel('Objet').fill(`sugg ${n} ${stamp}`);
    await c.getByRole('button', { name: 'Envoyer' }).click();
    await expect(c).toHaveCount(0);
  }
  await page.reload(); // les correspondants sont chargés au démarrage
  await expectInbox(page);
  await openContacts(page);
  await page.getByRole('button', { name: 'Filtres' }).click();
  await page.getByRole('menuitemradio', { name: /Suggestions/ }).click();
  const add = page.getByRole('button', { name: `Ajouter aux contacts ${bob}` });
  await expect(add).toBeVisible({ timeout: 15_000 });
  await add.click();
  await expect(add).toHaveCount(0);
  const cards = (await jmap([['ContactCard/get', { ids: null, properties: ['emails'] }, 'g']]))[0][1].list as Record<string, any>[];
  expect(cards.some((c) => Object.values<any>(c.emails ?? {}).some((e) => e.address === bob))).toBe(true);
  await page.getByRole('button', { name: 'Retirer le filtre' }).click();
  await contactList(page).getByText(bob, { exact: true }).first().click();
  const convs = page.locator('.ct-conv');
  await expect(convs).toHaveCount(2, { timeout: 15_000 });
  await convs.first().click();
  await expect(page).toHaveURL(/\/search\?q=.*thread=/);
});

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const allCards = async () => (await jmap([['ContactCard/get', { ids: null, properties: ['uid', 'name', 'kind', 'members', 'emails', 'phones', 'notes'] }, 'g']]))[0][1].list as Record<string, any>[];
const byMail = (l: Record<string, any>[], email: string) => l.find((c) => Object.values<any>(c.emails ?? {}).some((e) => e.address === email));
async function importFile(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await page.getByRole('button', { name: 'Importer / exporter' }).click();
  await page.getByRole('menuitem', { name: 'Importer un fichier (.vcf, .csv)' }).click();
  const d = page.getByRole('dialog', { name: 'Importer des contacts' });
  await d.locator('input[type=file]').setInputFiles(file);
  return d;
}

test('import Gmail (.vcf) : validation contact par contact, libellé → groupe, réimport sans doublon ; export de la sélection', async ({ page }) => {
  const id = await createCard('Amélie Test', 'amelie.import@ex.test', { notes: { n: { note: 'note du carnet' } } });
  await start(page);
  await openContacts(page);

  let d = await importFile(page, fixture('google.vcf'));
  const sum = d.locator('.ct-imp-sum');
  await expect(sum).toContainText('2 nouveaux'); // contact sans e-mail importé (téléphone seul)
  await expect(sum).toContainText('1 à valider');
  await expect(sum).not.toContainText('sans e-mail');
  await expect(d.getByText('+ +33 6 11 22 33 44')).toBeVisible();
  await d.getByRole('checkbox', { name: 'Amélie Test' }).uncheck();
  await d.getByRole('button', { name: 'Importer 2 · mettre à jour 0' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(async () => {
    const l = await allCards();
    const chloe = byMail(l, 'chloe.import@ex.test');
    return !!chloe && !!l.find((c) => c.kind === 'group' && c.name?.full === 'Famille')?.members?.[chloe.uid];
  }).toBe(true);
  expect((await getCard(id))!.phones).toBeFalsy();

  d = await importFile(page, fixture('google.vcf'));
  await expect(sum).toContainText('0 nouveau');
  await expect(sum).toContainText('1 à valider');
  await expect(sum).toContainText('2 identiques'); // « Sans Adresse » reconnu par son téléphone
  await expect(d.getByRole('checkbox', { name: 'Amélie Test' })).toBeChecked();
  await d.getByRole('button', { name: 'Importer 0 · mettre à jour 1' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(async () => Object.values<any>((await getCard(id))!.phones ?? {}).map((p) => p.number)).toEqual(['+33 6 11 22 33 44']);
  expect((await getCard(id))!.notes).toEqual({ n: { note: 'note du carnet' } });
  expect((await allCards()).filter((c) => byMail([c], 'chloe.import@ex.test'))).toHaveLength(1);
  expect((await allCards()).filter((c) => c.kind === 'group' && /mycontacts/i.test(c.name?.full ?? ''))).toEqual([]);

  await page.getByRole('button', { name: 'Sélectionner Chloé Martin' }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter la sélection (.vcf)' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toBe('contacts.vcf');
  const text = readFileSync((await file.path())!, 'utf8');
  expect(text).toContain('BEGIN:VCARD');
  expect(text).toContain('chloe.import@ex.test');
});

test('import Gmail (.csv Google et Outlook) : nouveau et complément ; CSV inconnu signalé', async ({ page }) => {
  const id = await createCard('Bruno Test', 'bruno.import@ex.test');
  await start(page);
  await openContacts(page);

  let d = await importFile(page, { name: 'autre.csv', mimeType: 'text/csv', buffer: Buffer.from('First Name,Last Name,Courriel\nJean,Dupont,jean@ex.test\n') });
  await expect(d.getByText('Ni adresse e-mail ni téléphone reconnus dans ce fichier', { exact: false })).toBeVisible();
  await d.getByRole('button', { name: 'Fermer' }).click();

  d = await importFile(page, fixture('google.csv'));
  const sum = d.locator('.ct-imp-sum');
  await expect(sum).toContainText('2 nouveaux');
  await expect(sum).toContainText('1 à valider');
  await d.getByRole('button', { name: 'Importer 2 · mettre à jour 1' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(async () => Object.values<any>((await getCard(id))!.phones ?? {}).map((p) => p.number)).toEqual(['+33 6 55 44 33 22']);
  const l = await allCards();
  expect(l.find((c) => c.kind === 'group' && c.name?.full === 'Amis')?.members?.[byMail(l, 'denise.import@ex.test')!.uid]).toBe(true);

  // CSV Outlook de Google : contact sans e-mail (numéro en colonne et en débordement dans les notes), libellés automatiques ignorés.
  const outlook = 'First Name,Last Name,Notes,E-mail Address,Mobile Phone,Categories\r\nOlga,Outlook,"Téléphone (Mobile): 06 70 70 70 71\n",,06 70 70 70 70,Importés le 01/01/2020;Collègues;myContacts\r\n';
  d = await importFile(page, { name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from(outlook) });
  await expect(sum).toContainText('1 nouveau');
  await d.getByRole('button', { name: 'Importer 1 · mettre à jour 0' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(async () => {
    const all = await allCards();
    const olga = all.find((c) => c.name?.full === 'Olga Outlook');
    return [Object.values<any>(olga?.phones ?? {}).map((p) => p.number), !!all.find((c) => c.kind === 'group' && c.name?.full === 'Collègues')?.members?.[olga?.uid]];
  }).toEqual([['06 70 70 70 70', '06 70 70 70 71'], true]);
  expect((await allCards()).filter((c) => c.kind === 'group' && /^Importés le/.test(c.name?.full ?? ''))).toEqual([]);
  // Liste : un contact sans e-mail montre son numéro ; sa fiche n'offre pas « Écrire ».
  await contactList(page).getByText('Olga Outlook', { exact: true }).click();
  await expect(contactList(page).locator('.ct-row-tx', { hasText: 'Olga Outlook' })).toContainText('06 70 70 70 70');
  await expect(page.getByRole('button', { name: 'Écrire', exact: true })).toBeDisabled();
});

test('« Importer dans… » un groupe : contact existant et nouveau y entrent, rien d’autre n’est touché', async ({ page }) => {
  const stamp = Date.now();
  const [group, old, neu] = [`Cible ${stamp}`, `old.${stamp}@ex.test`, `neu.${stamp}@ex.test`];
  const book = (await jmap([['AddressBook/get', { ids: null }, 'a']]))[0][1].list.find((b: { isDefault: boolean }) => b.isDefault).id;
  await jmap([['ContactCard/set', { create: { g: { uid: `urn:uuid:${crypto.randomUUID()}`, kind: 'group', addressBookIds: { [book]: true }, name: { full: group }, members: {} } } }, 's']]);
  const id = await createCard(`Ancien ${stamp}`, old, { notes: { n: { note: 'garde' } } });
  await start(page);
  await openContacts(page);
  await page.getByRole('button', { name: 'Importer / exporter' }).click();
  await page.getByRole('menuitemradio', { name: group }).click();
  const d = page.getByRole('dialog', { name: `Importer dans « ${group} »` });
  const vcf = ['BEGIN:VCARD', 'VERSION:3.0', `FN:Ancien ${stamp}`, `EMAIL:${old}`, 'END:VCARD', 'BEGIN:VCARD', 'VERSION:3.0', `FN:Nouveau ${stamp}`, `EMAIL:${neu}`, 'END:VCARD'].join('\r\n');
  await d.locator('input[type=file]').setInputFiles({ name: 'g.vcf', mimeType: 'text/vcard', buffer: Buffer.from(vcf) });
  const sum = d.locator('.ct-imp-sum');
  await expect(sum).toContainText('1 nouveau');
  await expect(sum).toContainText('1 à valider');
  await expect(sum).toContainText('2 appartenances à un groupe ajoutées');
  await d.getByRole('button', { name: 'Importer 1 · mettre à jour 1' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(async () => {
    const l = await allCards();
    const g = l.find((c) => c.kind === 'group' && c.name?.full === group);
    return [old, neu].every((e) => !!g?.members?.[byMail(l, e)?.uid]);
  }).toBe(true);
  expect((await getCard(id))!.notes).toEqual({ n: { note: 'garde' } });
});

test('carnet long : la fiche ouverte par un lien amène sa ligne à l’écran (liste virtualisée)', async ({ page }) => {
  const book = (await jmap([['AddressBook/get', { ids: null }, 'a']]))[0][1].list.find((b: { isDefault: boolean }) => b.isDefault).id;
  const stamp = Date.now();
  const create = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`c${i}`, { uid: `urn:uuid:${crypto.randomUUID()}`, addressBookIds: { [book]: true }, name: { full: `Zz Défilement ${stamp} ${String(i).padStart(2, '0')}` }, phones: { p: { number: `07 00 00 ${String(i).padStart(2, '0')} 00` } } }]));
  const r = await jmap([['ContactCard/set', { create }, 's']]);
  const last = r[0][1].created.c79.id as string;
  await start(page);
  await page.goto(`/contacts/${encodeURIComponent(last)}`);
  const name = `Zz Défilement ${stamp} 79`;
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(contactList(page).locator('.ct-row.active')).toBeInViewport();
  await expect(contactList(page).locator('.ct-row.active')).toContainText(name);
});
