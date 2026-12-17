import { expect, test, type Page } from '@playwright/test';
import { env, expectInbox, jmap, row, sendMail, signIn } from './helpers';

// Fuseau du navigateur fixé : « aujourd'hui » et les heures de la grille sont ceux de Paris.
test.use({ timezoneId: 'Europe/Paris' });
const ZONE = 'Europe/Paris';
const todayIn = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(d); // AAAA-MM-JJ
const created: string[] = [];

// Évènement créé côté serveur dans l'agenda par défaut (uid unique, aucun message d'invitation).
async function createEvent(ev: Record<string, unknown>): Promise<string> {
  const cals = (await jmap([['Calendar/get', { ids: null }, 'a']]))[0][1].list as { id: string; isDefault: boolean }[];
  let cal = (cals.find((c) => c.isDefault) ?? cals[0])?.id;
  if (!cal) cal = (await jmap([['Calendar/set', { create: { c: { name: 'Agenda', timeZone: ZONE } }, onSuccessSetIsDefault: '#c' }, 's']]))[0][1].created.c.id;
  const r = await jmap([['CalendarEvent/set', { create: { e: { uid: `urn:uuid:${crypto.randomUUID()}`, calendarIds: { [cal!]: true }, timeZone: ZONE, ...ev } } }, 's']]);
  const id = r[0][1].created?.e?.id;
  expect(id, JSON.stringify(r[0][1])).toBeTruthy();
  created.push(id);
  return id;
}
test.afterAll(async () => {
  if (created.length) await jmap([['CalendarEvent/set', { destroy: [...new Set(created)] }, 'd']]);
});

// Chromium sans interface : API des notifications simulée, permission fixée par le test.
const fakeNotification = (page: Page, permission: NotificationPermission) => page.addInitScript((p) => {
  class FakeNotification {
    static permission: NotificationPermission = p;
    static requestPermission = async () => FakeNotification.permission;
  }
  Object.defineProperty(window, 'Notification', { value: FakeNotification });
}, permission);

const agenda = (page: Page) => page.getByRole('region', { name: 'Agenda' });
const ev = (page: Page, title: string) => agenda(page).getByRole('button').filter({ hasText: title });

test('vues Semaine, Mois et Agenda ; feuille ; navigation', async ({ page }) => {
  const title = `Point ${crypto.randomUUID().slice(0, 8)}`;
  await createEvent({ title, start: `${todayIn()}T10:00:00`, duration: 'PT1H', locations: { l: { name: 'Salle Rivoli' } } });
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('navigation', { name: 'Espaces' }).getByRole('button', { name: 'Agenda' }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  await expect(page.getByRole('tab', { name: 'Semaine' })).toHaveAttribute('aria-selected', 'true');
  await expect(ev(page, title)).toBeVisible();
  await expect(ev(page, title)).toContainText('10:00');

  await page.getByRole('tab', { name: 'Mois' }).click();
  await expect(agenda(page).locator(`.cal-cell[data-day="${todayIn()}"]`).getByRole('button').filter({ hasText: title })).toBeVisible();
  await page.getByRole('tab', { name: 'Agenda' }).click();
  await expect(ev(page, title)).toContainText('10:00 – 11:00');

  await ev(page, title).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: title })).toBeVisible();
  await expect(sheet).toContainText('Salle Rivoli');
  await expect(page).toHaveURL(/\?event=/);
  await sheet.getByRole('button', { name: 'Fermer' }).click();
  await expect(sheet).toBeHidden();

  await page.getByRole('tab', { name: 'Semaine' }).click();
  await page.getByRole('button', { name: 'Période précédente' }).click();
  await expect(ev(page, title)).toBeHidden();
  await page.getByRole('button', { name: 'Aujourd’hui' }).click();
  await expect(ev(page, title)).toBeVisible();
});

test('un évènement annuel de 2020 apparaît l’an prochain', async ({ page }) => {
  const title = `Anniv ${crypto.randomUUID().slice(0, 8)}`;
  const md = todayIn().slice(5) === '02-29' ? '02-28' : todayIn().slice(5);
  await createEvent({ title, start: `2020-${md}T09:00:00`, duration: 'PT1H', recurrenceRule: { '@type': 'RecurrenceRule', frequency: 'yearly' } });
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const next = `${Number(todayIn().slice(0, 4)) + 1}-${md}`;
  await page.goto(`/agenda/month/${next}`);
  await expect(agenda(page).locator(`.cal-cell[data-day="${next}"]`).getByRole('button').filter({ hasText: title })).toBeVisible();
  await ev(page, title).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('Tous les ans');
});

// Évènements d'alice sur le serveur portant ce titre (maîtres, toutes propriétés).
async function byTitle(title: string): Promise<Record<string, any>[]> {
  const r = await jmap([
    ['CalendarEvent/query', { limit: 500 }, 'q'],
    ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' } }, 'g'],
  ]);
  const list = (r[1][1].list as Record<string, any>[]).filter((e) => e.title === title);
  created.push(...list.map((e) => e.id));
  return list;
}
async function openAgenda(page: Page, path = '/agenda') {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Évènement' })).toBeVisible();
}
const editor = (page: Page) => page.getByRole('dialog', { name: /évènement/ });
const offsetOf = (e: Record<string, any>) => (Object.values(e.alerts ?? {}) as { trigger: { offset: string } }[]).map((a) => a.trigger.offset);

test('créer un rendez-vous', async ({ page }) => {
  const title = `Rdv ${crypto.randomUUID().slice(0, 8)}`;
  await openAgenda(page);
  await page.getByRole('button', { name: 'Évènement' }).click();
  const d = editor(page);
  await d.getByLabel('Titre').fill(title);
  await d.getByLabel('Date de début').fill(todayIn());
  await d.getByLabel('Heure de début').fill('14:00');
  await expect(d.getByLabel('Heure de fin')).toHaveValue('15:00'); // la fin suit le début
  await d.getByLabel('Heure de fin').fill('15:30');
  await d.getByLabel('Lieu').fill('Salle Rivoli');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Semaine' })).toHaveAttribute('aria-selected', 'true');
  await expect(ev(page, title)).toContainText('14:00');

  const [e] = await byTitle(title);
  expect(e.start).toBe(`${todayIn()}T14:00:00`);
  expect(e.duration).toBe('PT1H30M');
  expect(e.timeZone).toBeTruthy();
  expect(offsetOf(e)).toEqual(['-PT15M']);
  expect(Object.values(e.locations ?? {}).map((l: any) => l.name)).toEqual(['Salle Rivoli']);
});

test('répété chaque année', async ({ page }) => {
  const title = `Annuel ${crypto.randomUUID().slice(0, 8)}`;
  const md = todayIn().slice(5) === '02-29' ? '02-28' : todayIn().slice(5);
  const day = `${todayIn().slice(0, 4)}-${md}`;
  await openAgenda(page);
  await page.getByRole('button', { name: 'Évènement' }).click();
  const d = editor(page);
  await d.getByLabel('Titre').fill(title);
  await d.getByRole('switch', { name: 'Journée entière' }).click();
  await expect(d.getByLabel('Heure de début')).toBeHidden();
  await expect(d.getByLabel('Rappel')).toHaveValue('eve9'); // remis au défaut de la journée entière
  await d.getByLabel('Date de début').fill(day);
  await d.getByLabel('Répétition').selectOption({ label: 'Tous les ans' });
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d).toBeHidden();

  const [e] = await byTitle(title);
  expect(e.recurrenceRule?.frequency).toBe('yearly');
  expect(e.recurrenceRules ?? null).toBeNull();
  expect(e.showWithoutTime).toBe(true);
  expect(offsetOf(e)).toEqual(['-PT15H']);
  const next = `${Number(day.slice(0, 4)) + 1}-${md}`;
  await page.goto(`/agenda/month/${next}`);
  await expect(agenda(page).locator(`.cal-cell[data-day="${next}"]`).getByRole('button').filter({ hasText: title })).toBeVisible();
});

test('modifier la série depuis une occurrence de l’an prochain', async ({ page }) => {
  const title = `Série ${crypto.randomUUID().slice(0, 8)}`;
  const md = todayIn().slice(5) === '02-29' ? '02-28' : todayIn().slice(5);
  const id = await createEvent({ title, start: `2020-${md}T09:00:00`, duration: 'PT1H', recurrenceRule: { '@type': 'RecurrenceRule', frequency: 'yearly' } });
  const next = `${Number(todayIn().slice(0, 4)) + 1}-${md}`;
  await openAgenda(page, `/agenda/month/${next}`);
  await ev(page, title).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Modifier' }).click();
  const d = editor(page);
  await expect(d).toContainText('Toute la série sera modifiée.');
  await expect(d.getByLabel('Date de début')).toHaveValue(`2020-${md}`); // le maître, pas l'occurrence
  await d.getByLabel('Titre').fill(`${title} bis`);
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: `${title} bis` })).toBeVisible();
  expect(await byTitle(title)).toHaveLength(0);
  const after = await byTitle(`${title} bis`);
  expect(after.map((e) => e.id)).toEqual([id]);
  expect(after[0].start).toBe(`2020-${md}T09:00:00`);
});

test('supprimer', async ({ page }) => {
  const title = `Suppr ${crypto.randomUUID().slice(0, 8)}`;
  const id = await createEvent({ title, start: `${todayIn()}T10:00:00`, duration: 'PT1H' });
  await openAgenda(page);
  await ev(page, title).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(`Supprimer « ${title} » ?`);
  await confirm.getByRole('button', { name: 'Supprimer' }).click();
  await expect(confirm).toBeHidden();
  await expect(ev(page, title)).toBeHidden();
  const r = await jmap([['CalendarEvent/get', { ids: [id] }, 'g']]);
  expect(r[0][1].notFound).toEqual([id]);
});

test('fin avant début : rien de créé', async ({ page }) => {
  const title = `Rebours ${crypto.randomUUID().slice(0, 8)}`;
  await openAgenda(page);
  await page.getByRole('button', { name: 'Évènement' }).click();
  const d = editor(page);
  await d.getByLabel('Titre').fill(title);
  await d.getByLabel('Heure de début').fill('14:00');
  await d.getByLabel('Heure de fin').fill('13:00');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d.getByRole('alert')).toHaveText('La fin est avant le début.');
  await d.getByRole('button', { name: 'Annuler' }).click();
  await expect(d).toBeHidden();
  expect(await byTitle(title)).toHaveLength(0);
});

test('invités : suggestion d’un contact, organisateur et participant', async ({ page }) => {
  const stamp = crypto.randomUUID().slice(0, 8);
  const title = `Réunion ${stamp}`;
  const bob = { email: env('E2E_BOB_EMAIL'), password: env('E2E_BOB_PASSWORD') };
  const books = (await jmap([['AddressBook/get', { ids: null }, 'a']]))[0][1].list as { id: string; isDefault: boolean }[];
  let book = (books.find((b) => b.isDefault) ?? books[0])?.id;
  if (!book) book = (await jmap([['AddressBook/set', { create: { b: { name: 'Contacts', isDefault: true } } }, 's']]))[0][1].created.b.id;
  const card = (await jmap([['ContactCard/set', { create: { c: { uid: `urn:uuid:${crypto.randomUUID()}`, addressBookIds: { [book!]: true }, name: { full: `Bob ${stamp}` }, emails: { e: { address: bob.email } } } } }, 's']]))[0][1].created.c.id;
  let uid = '';
  try {
    await openAgenda(page);
    await page.getByRole('button', { name: 'Évènement' }).click();
    const d = editor(page);
    await d.getByLabel('Titre').fill(title);
    await d.getByRole('combobox', { name: 'Invités' }).fill('bo');
    await d.getByRole('option').filter({ hasText: `Bob ${stamp}` }).click();
    await d.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(d).toBeHidden();

    const [e] = await byTitle(title);
    uid = e.uid;
    expect(e.organizerCalendarAddress).toBe(`mailto:${env('E2E_ALICE_EMAIL')}`);
    const addresses = Object.values(e.participants ?? {}).map((p: any) => p.calendarAddress);
    expect(addresses).toContain(`mailto:${bob.email}`);
    expect(addresses).toContain(`mailto:${env('E2E_ALICE_EMAIL')}`);
  } finally {
    await jmap([['ContactCard/set', { destroy: [card] }, 'd']]);
    // Invitation d'un compte local : copie ajoutée chez bob, retirée aussi.
    if (uid) {
      const r = await jmap([['CalendarEvent/query', { filter: { uid } }, 'q']], bob);
      if (r[0][1].ids?.length) await jmap([['CalendarEvent/set', { destroy: r[0][1].ids }, 'd']], bob);
    }
  }
});

test('invitation d’un autre organisateur : rappel seul, retrait d’une réunion annulée sans réponse', async ({ page }) => {
  test.slow();
  const title = `Invité ${crypto.randomUUID().slice(0, 8)}`;
  const uid = `urn:uuid:${crypto.randomUUID()}`;
  const bob = { email: env('E2E_BOB_EMAIL'), password: env('E2E_BOB_PASSWORD') };
  const alice = env('E2E_ALICE_EMAIL');
  // Demain : Stalwart n'envoie aucune invitation pour un évènement déjà passé.
  const day = new Date(Date.parse(`${todayIn()}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const cals = (await jmap([['Calendar/get', { ids: null }, 'a']], bob))[0][1].list as { id: string; isDefault: boolean }[];
  const cal = (cals.find((c) => c.isDefault) ?? cals[0]).id;
  const r = await jmap([['CalendarEvent/set', { sendSchedulingMessages: true, create: { e: {
    uid, calendarIds: { [cal]: true }, title, start: `${day}T16:00:00`, duration: 'PT1H', timeZone: ZONE, organizerCalendarAddress: `mailto:${bob.email}`,
    participants: { o: { calendarAddress: `mailto:${bob.email}`, roles: { owner: true, attendee: true }, participationStatus: 'accepted' }, a: { calendarAddress: `mailto:${alice}`, roles: { attendee: true }, expectReply: true, participationStatus: 'needs-action' } },
  } } }, 's']], bob);
  const bobId = r[0][1].created?.e?.id as string;
  expect(bobId, JSON.stringify(r[0][1])).toBeTruthy();
  const mine = async () => (await jmap([['CalendarEvent/query', { filter: { uid } }, 'q'], ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' } }, 'g']]))[1][1].list as Record<string, any>[];
  await expect.poll(async () => (await mine()).length, { timeout: 30_000 }).toBe(1); // copie ajoutée par l'iMIP reçu
  const [copy] = await mine();
  created.push(copy.id);
  expect(copy.isOrigin).toBe(false);
  const bobMails = async () => (await jmap([['Email/query', { filter: { text: title } }, 'q']], bob))[0][1].ids.length as number;
  try {
    await openAgenda(page, `/agenda/list/${day}`);
    await ev(page, title).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Modifier' })).toBeHidden();
    await sheet.getByLabel('Rappel').selectOption('h1');
    await expect(page.getByRole('status').getByText('Rappel enregistré')).toBeVisible();
    const [after] = await mine();
    expect(offsetOf(after)).toEqual(['-PT1H']);
    expect(after.useDefaultAlerts).toBe(false);

    // Acceptée : la supprimer enverrait un refus, la confirmation le dit.
    const key = Object.entries(copy.participants).find(([, p]: [string, any]) => p.calendarAddress === `mailto:${alice}`)![0];
    await jmap([['CalendarEvent/set', { sendSchedulingMessages: true, update: { [copy.id]: { [`participants/${key}/participationStatus`]: 'accepted' } } }, 'u']]);
    await page.reload();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('L’organisateur sera prévenu que vous ne participez pas.');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Annuler' }).click();

    // Annulée par bob : la copie d'alice passe « cancelled » ; la retirer n'envoie rien à bob (pas de refus).
    await expect.poll(bobMails, { timeout: 30_000 }).toBeGreaterThan(0); // réponse « accepté » reçue par bob
    const before = await bobMails();
    await jmap([['CalendarEvent/set', { sendSchedulingMessages: true, destroy: [bobId] }, 'd']], bob);
    await expect.poll(async () => (await mine())[0]?.status, { timeout: 30_000 }).toBe('cancelled');
    await page.reload(); // la feuille se rouvre (?event= dans l'URL), annulée
    await expect(page.getByRole('dialog')).toContainText('Annulé');
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).not.toContainText('L’organisateur sera prévenu');
    await confirm.getByRole('button', { name: 'Supprimer' }).click();
    await expect(ev(page, title)).toBeHidden();
    expect(await mine()).toHaveLength(0);
    await page.waitForTimeout(3000);
    expect(await bobMails()).toBe(before);
  } finally {
    await jmap([['CalendarEvent/set', { destroy: [bobId] }, 'd']], bob);
  }
});

test('invitation entre deux comptes locaux : répondre depuis le message, rappel, annulation', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const title = `Réunion ${crypto.randomUUID().slice(0, 8)}`;
  const bob = { email: env('E2E_BOB_EMAIL'), password: env('E2E_BOB_PASSWORD') };
  // Demain : Stalwart n'envoie aucune invitation pour un évènement déjà passé.
  const day = new Date(Date.parse(`${todayIn()}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const bySubject = async (as?: typeof bob) => (await jmap([
    ['Email/query', { filter: { subject: title } }, 'q'],
    ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['subject'] }, 'g'],
  ], as))[1][1].list.map((m: { subject: string }) => m.subject) as string[];
  const bobCopy = async () => (await jmap([['CalendarEvent/query', { filter: { uid } }, 'q'], ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' } }, 'g']], bob))[1][1].list as Record<string, any>[];
  const bobOf = (e: Record<string, any>) => Object.values(e.participants ?? {}).find((p: any) => p.calendarAddress === `mailto:${bob.email}`) as Record<string, any> | undefined;
  let uid = '';

  await openAgenda(page);
  await page.getByRole('button', { name: 'Évènement' }).click();
  const d = editor(page);
  await d.getByLabel('Titre').fill(title);
  await d.getByLabel('Date de début').fill(day);
  await d.getByLabel('Heure de début').fill('10:00');
  await d.getByRole('combobox', { name: 'Invités' }).fill(bob.email);
  await d.getByRole('combobox', { name: 'Invités' }).press('Enter');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(d).toBeHidden();
  uid = (await byTitle(title))[0].uid;

  // Bob se connecte aussitôt : la copie auto-ajoutée par le serveur peut arriver avant ou après son premier sync.
  const ctx = await browser.newContext({ timezoneId: ZONE });
  const bp = await ctx.newPage();
  await fakeNotification(bp, 'denied');
  try {
    await signIn(bp, bob.email, bob.password);
    await expectInbox(bp);
    await expect.poll(async () => (await bySubject(bob)).find((s) => s.startsWith('Invitation:')) ?? '', { timeout: 60_000 })
      .toMatch(/janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre/);
    await row(bp, title).first().click();
    const card = bp.getByRole('region', { name: 'Invitation' });
    await expect(card).toContainText(title);
    await expect(card.getByRole('button', { name: 'Accepter' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Peut-être' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Refuser' })).toBeVisible();
    await card.getByRole('button', { name: 'Accepter' }).click();
    await expect(card.getByText('Réponse envoyée')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Accepter' })).toHaveAttribute('aria-pressed', 'true');

    // Une seule copie chez bob (jamais de double ajout), acceptée, avec le rappel par défaut.
    const copies = await bobCopy();
    expect(copies).toHaveLength(1);
    expect(bobOf(copies[0])?.participationStatus).toBe('accepted');
    expect(offsetOf(copies[0])).toEqual(['-PT15M']);

    // Chez alice : bob accepté, la réponse reçue ; le rappel de bob ensuite ne lui envoie rien.
    await expect.poll(async () => bobOf((await byTitle(title))[0])?.participationStatus, { timeout: 30_000 }).toBe('accepted');
    await expect.poll(async () => (await bySubject()).length, { timeout: 30_000 }).toBeGreaterThan(0);
    const aliceMails = (await bySubject()).length;
    await bp.goto(`/agenda/list/${day}`);
    await ev(bp, title).click();
    await bp.getByRole('dialog').getByLabel('Rappel').selectOption({ label: '1 heure avant' });
    await expect(bp.getByRole('status').getByText('Rappel enregistré')).toBeVisible();
    // Premier rappel posé sur cet appareil, notifications refusées : l'écran d'aide s'ouvre par-dessus la feuille.
    await bp.getByRole('dialog', { name: 'Recevoir les rappels' }).getByRole('button', { name: 'Compris' }).click();
    expect(offsetOf((await bobCopy())[0])).toEqual(['-PT1H']);
    await bp.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();

    await page.goto(`/agenda/list/${day}`);
    await ev(page, title).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('listitem').filter({ hasText: /bob/i })).toContainText('Accepté');
    await page.waitForTimeout(3000);
    expect((await bySubject()).length).toBe(aliceMails);

    // Alice supprime : bob reçoit « Annulé: … » ; Stalwart (organisateur local) annule lui-même la copie de bob.
    await sheet.getByRole('button', { name: 'Supprimer' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
    await expect.poll(async () => (await bySubject(bob)).some((s) => s.startsWith('Annulé:')), { timeout: 60_000 }).toBe(true);
    await expect.poll(async () => (await bobCopy())[0]?.status, { timeout: 30_000 }).toBe('cancelled');
    // Annulation que le serveur n'aurait pas appliquée (expéditeur externe sans DMARC pass) : rien n'est écrit à
    // l'ouverture, « Retirer de l'agenda » marque la copie, sans message à alice.
    const [c] = await bobCopy();
    await jmap([['CalendarEvent/set', { sendSchedulingMessages: false, update: { [c.id]: { status: 'confirmed' } } }, 'u']], bob);
    const aliceBefore = (await bySubject()).length;
    await bp.goto('/');
    await expectInbox(bp);
    await row(bp, title).first().click();
    const cancelCard = bp.getByRole('region', { name: 'Invitation' }).filter({ hasText: 'Cet évènement a été annulé par l’organisateur' });
    await expect(cancelCard).toBeVisible();
    await bp.waitForTimeout(2000);
    expect((await bobCopy())[0].status).toBe('confirmed'); // ouvrir n'écrit rien
    await cancelCard.getByRole('button', { name: 'Retirer de l’agenda' }).click();
    await expect(cancelCard.getByText('Retiré de l’agenda')).toBeVisible();
    expect((await bobCopy())[0].status).toBe('cancelled');
    await bp.goto(`/agenda/week/${day}`);
    await expect(ev(bp, title)).toHaveClass(/muted/);
    await bp.waitForTimeout(2000);
    expect((await bySubject()).length).toBe(aliceBefore);
  } finally {
    await ctx.close();
    if (uid) {
      const r = await jmap([['CalendarEvent/query', { filter: { uid } }, 'q']], bob);
      if (r[0][1].ids?.length) await jmap([['CalendarEvent/set', { destroy: r[0][1].ids }, 'd']], bob);
    }
  }
});

// Évènements de cet uid dans l'agenda Anniversaires (marqué par sa description), sur le serveur.
async function birthdayCopies(uid: string): Promise<Record<string, any>[]> {
  const r = await jmap([
    ['Calendar/get', { ids: null }, 'a'],
    ['CalendarEvent/query', { filter: { uid } }, 'q'],
    ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' } }, 'g'],
  ]);
  const marked = new Set((r[0][1].list as { id: string; description: string | null; isDefault: boolean }[]).filter((c) => c.description === 'stalmail:birthdays' && !c.isDefault).map((c) => c.id));
  return (r[2][1].list as Record<string, any>[]).filter((e) => Object.keys(e.calendarIds).some((k) => marked.has(k)));
}

// Navigation dans l'application, sans rechargement (chaque chargement relance l'authentification, limitée en débit).
const go = (page: Page, url: string) => page.evaluate((u) => {
  history.pushState(null, '', u);
  dispatchEvent(new PopStateEvent('popstate'));
}, url);

test('anniversaire d’un contact', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = crypto.randomUUID().slice(0, 8);
  const name = `Bastien ${stamp}`;
  const title = `Anniversaire de ${name}`;
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);

  // Contact créé par le formulaire, né le 14 mars 1990.
  await go(page, '/contacts');
  await page.getByRole('button', { name: 'Nouveau contact' }).click();
  const f = page.getByRole('dialog', { name: 'Nouveau contact' });
  await f.getByLabel('Nom complet').fill(name);
  await f.getByLabel('Jour').selectOption('14');
  await f.getByLabel('Mois').selectOption({ label: 'mars' });
  await f.getByLabel('Année (facultative)').fill('1990');
  await f.getByRole('button', { name: 'Créer le contact' }).click();
  await expect(f).toHaveCount(0);
  await expect(page.locator('.ct-detail')).toContainText('14 mars 1990');
  const cards = (await jmap([['ContactCard/get', { ids: null, properties: ['uid', 'name', 'anniversaries'] }, 'g']]))[0][1].list as Record<string, any>[];
  const card = cards.find((c) => c.name?.full === name)!;
  expect(Object.values(card.anniversaries)).toEqual([expect.objectContaining({ kind: 'birth', date: expect.objectContaining({ year: 1990, month: 3, day: 14 }) })]);
  const uid = `stalmail-anniv:${card.uid}:${Object.keys(card.anniversaries)[0]}`;
  await expect.poll(async () => (await birthdayCopies(uid)).length, { timeout: 15_000 }).toBe(1);

  // Prochain 14 mars, vue Mois ; feuille en lecture seule, « Modifier le contact » ouvre la fiche.
  const today = todayIn();
  const next = `${Number(today.slice(0, 4)) + (today.slice(5) > '03-14' ? 1 : 0)}-03-14`;
  await go(page, `/agenda/month/${next}`);
  const cell = (day: string) => agenda(page).locator(`.cal-cell[data-day="${day}"]`).getByRole('button').filter({ hasText: title });
  await expect(cell(next)).toBeVisible();
  await cell(next).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: title })).toBeVisible();
  await expect(sheet).toContainText('La veille à 9 h');
  await expect(sheet.getByRole('button', { name: 'Supprimer' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Modifier le contact' }).click();
  await expect(page).toHaveURL(/\/contacts\//);
  await expect(page.getByRole('heading', { name })).toBeVisible();

  // Deux onglets ouverts en même temps, puis rechargés : toujours un seul évènement.
  const other = await page.context().newPage();
  await Promise.all([go(page, '/agenda'), other.goto('/agenda')]);
  await Promise.all([page.reload(), other.reload()]);
  await expect(agenda(other).getByRole('tab', { name: 'Semaine' })).toBeVisible();
  await page.waitForTimeout(3000); // laisse aux deux onglets le temps d'écrire
  await expect.poll(async () => (await birthdayCopies(uid)).length).toBe(1);
  await other.close();

  // Contact créé par JMAP, né un 29 février : le 28 les années non bissextiles.
  const books = (await jmap([['AddressBook/get', { ids: null }, 'a']]))[0][1].list as { id: string; isDefault: boolean }[];
  const book = (books.find((b) => b.isDefault) ?? books[0]).id;
  const leapName = `Lucie ${stamp}`;
  const leapUid = `urn:uuid:${crypto.randomUUID()}`;
  const r = await jmap([['ContactCard/set', { create: { c: { uid: leapUid, addressBookIds: { [book]: true }, name: { full: leapName }, anniversaries: { b: { '@type': 'Anniversary', kind: 'birth', date: { '@type': 'PartialDate', year: 2000, month: 2, day: 29 } } } } } }, 's']]);
  const leapId = r[0][1].created?.c?.id;
  expect(leapId, JSON.stringify(r[0][1])).toBeTruthy();
  let y = Number(today.slice(0, 4));
  while (y % 4 === 0 || `${y}-02-28` < today) y++; // ponytail : années séculaires ignorées (aucune avant 2100)
  await go(page, `/agenda/month/${y}-02-28`);
  await expect(agenda(page).locator(`.cal-cell[data-day="${y}-02-28"]`).getByRole('button').filter({ hasText: `Anniversaire de ${leapName}` })).toBeVisible({ timeout: 15_000 });
  await expect(agenda(page).getByRole('button').filter({ hasText: `Anniversaire de ${leapName}` })).toHaveCount(1);

  // Contact supprimé : évènement retiré du serveur et de la vue.
  await jmap([['ContactCard/set', { destroy: [leapId] }, 'd']]);
  await expect.poll(async () => (await birthdayCopies(`stalmail-anniv:${leapUid}:b`)).length, { timeout: 15_000 }).toBe(0);
  await go(page, `/contacts/${card.id}`);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect.poll(async () => (await birthdayCopies(uid)).length, { timeout: 15_000 }).toBe(0);
  await go(page, `/agenda/month/${next}`);
  await expect(agenda(page).locator('.cal-cell').first()).toBeVisible();
  await expect(cell(next)).toHaveCount(0);
});

test.describe('téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('vue Agenda par défaut', async ({ page }) => {
    await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
    await expectInbox(page);
    await page.goto('/agenda');
    await expect(page.getByRole('tab', { name: 'Agenda' })).toHaveAttribute('aria-selected', 'true');
  });
});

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

  // Sans toast, la vue Agenda propose aussi la reconnexion.
  await page.goto('/agenda');
  await expect(agenda(page).getByRole('button', { name: 'Se reconnecter' })).toBeVisible();
  // Réglages → Notifications : la ligne des rappels propose la reconnexion, pas « Inactifs ».
  await go(page, '/settings/notifications');
  const line = page.locator('.set-row').filter({ hasText: 'Rappels de l’agenda' });
  await expect(line).toContainText('Reconnectez-vous pour activer l’agenda');
  await expect(line.getByRole('button', { name: 'Se reconnecter' })).toBeVisible();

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

// Rappels (tâche 10) : Stalwart déclenche l'alerte à l'heure dite ; chaque test attend jusqu'à 2 min et demie.
test.describe('rappels', () => {
  test.slow();
  // Commence dans 2 à 3 min (minute pleine, heure de Paris), rappel 1 min avant.
  const soon = (title: string) => {
    const at = Math.ceil((Date.now() + 120_000) / 60_000) * 60_000;
    const start = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(at).replace(' ', 'T');
    return createEvent({ title, start, duration: 'PT30M', alerts: { a: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT1M', relativeTo: 'start' }, action: 'display' } } });
  };

  test('rappel reçu par l’EventSource', async ({ page }) => {
    const title = `Rappel ${crypto.randomUUID().slice(0, 8)}`;
    await fakeNotification(page, 'default');
    await soon(title);
    await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
    await expectInbox(page);
    const toast = page.getByRole('status');
    await expect(toast.getByText(title)).toBeVisible({ timeout: 150_000 });
    // Seul canal sans autorisation : gardé au-delà du délai d'un toast, et à côté d'un toast suivant.
    await page.waitForTimeout(16_000);
    const subject = `après rappel ${Date.now()}`;
    sendMail(env('E2E_ALICE_EMAIL'), subject);
    await expect(toast.getByText(`Nouveau message — ${env('E2E_ALICE_EMAIL')}`)).toBeVisible({ timeout: 15_000 });
    await expect(toast.getByText(title)).toBeVisible();
    await toast.locator('.toast').filter({ hasText: title }).getByRole('button', { name: 'Ouvrir' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: title })).toBeVisible();
  });

  test('rappel avec notifications autorisées', async ({ page }) => {
    const title = `Rappel ${crypto.randomUUID().slice(0, 8)}`;
    await fakeNotification(page, 'granted');
    await page.addInitScript(() => {
      const shown: { title: string; tag?: string }[] = [];
      (window as unknown as { shown: typeof shown }).shown = shown;
      ServiceWorkerRegistration.prototype.showNotification = async function (title: string, o?: NotificationOptions) {
        shown.push({ title, tag: o?.tag });
      };
    });
    await soon(title);
    await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
    await expectInbox(page);
    const shown = () => page.evaluate(() => (window as unknown as { shown: { title: string; tag?: string }[] }).shown.filter((s) => s.tag?.startsWith('stalmail-alert:')));
    await expect.poll(async () => (await shown()).length, { timeout: 150_000 }).toBe(1);
    expect((await shown())[0].title).toBe(title);
    // Page à l'écran : bandeau en plus (le système peut masquer la notification).
    await expect(page.getByRole('status').getByText(title)).toBeVisible();
    await page.waitForTimeout(3000);
    const after = await shown();
    expect(after, `notifications montrées : ${JSON.stringify(after)}`).toHaveLength(1);
  });

  test('rappel manqué : bandeau à l’ouverture', async ({ page }) => {
    const title = `Manqué ${crypto.randomUUID().slice(0, 8)}`;
    await fakeNotification(page, 'default');
    // Commence dans 5 à 6 min, rappel 10 min avant : passé depuis 4 à 5 min, jamais montré sur cet appareil.
    const at = Math.ceil((Date.now() + 300_000) / 60_000) * 60_000;
    const start = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(at).replace(' ', 'T');
    await createEvent({ title, start, duration: 'PT30M', alerts: { a: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT10M', relativeTo: 'start' }, action: 'display' } } });
    await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
    await expectInbox(page);
    const toast = page.getByRole('status').locator('.toast').filter({ hasText: `Rappel manqué : ${title}` });
    await expect(toast).toBeVisible({ timeout: 30_000 });
    // Une seule fois : pas de nouveau bandeau au retour au premier plan.
    await toast.getByRole('button', { name: 'Fermer le rappel' }).click();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(20_000);
    await expect(toast).toBeHidden();
  });

  test('écran d’aide', async ({ page }) => {
    const title = `Aide ${crypto.randomUUID().slice(0, 8)}`;
    await fakeNotification(page, 'denied');
    await openAgenda(page);
    await page.getByRole('button', { name: 'Évènement' }).click();
    const d = editor(page);
    await d.getByLabel('Titre').fill(title);
    await d.getByRole('button', { name: 'Enregistrer' }).click();
    const help = page.getByRole('dialog', { name: 'Recevoir les rappels' });
    await expect(help).toContainText('réglages du site');
    await expect.poll(async () => (await byTitle(title)).length).toBe(1);
    await help.getByRole('button', { name: 'Compris' }).click();
    await expect(help).toBeHidden();

    // Une seule fois par appareil : le rappel suivant ne rouvre pas l'aide.
    await page.getByRole('button', { name: 'Évènement' }).click();
    await d.getByLabel('Titre').fill(`${title} bis`);
    await d.getByRole('button', { name: 'Enregistrer' }).click();
    await expect.poll(async () => (await byTitle(`${title} bis`)).length).toBe(1);
    await page.waitForTimeout(1000);
    await expect(help).toBeHidden();

    await go(page, '/settings/notifications');
    const line = page.locator('.set-row').filter({ hasText: 'Rappels de l’agenda' });
    await expect(line).toContainText('Inactifs');
    await line.getByRole('button', { name: 'Comment faire ?' }).click();
    await expect(help).toBeVisible();
  });
});
