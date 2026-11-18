import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client, Invocation } from '../jmap/client';
import type { Cal, CalEvent, Occurrence } from '../jmap/calendar';
import { disableReminders, dueAlerts, ensureSubscription, forgetReminders, getReminders, notifyAlert, reminderPrompt, startMissedCheck, writeAlertIndex } from './reminders';

const ENDPOINT = 'https://push.example/abc';

function setup(opts: { subs?: unknown[]; verify?: { id: string; code: string } } = {}) {
  const unsubscribe = vi.fn(async () => true);
  const browserSub = { endpoint: ENDPOINT, unsubscribe, options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer }, toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'P', auth: 'A' } }) };
  const subscribe = vi.fn(async () => browserSub);
  const registration = { pushManager: { getSubscription: vi.fn(async () => browserSub), subscribe }, showNotification: vi.fn(async () => {}) };
  const files = new Map<string, string>();
  if (opts.verify) files.set('/__verify.json', JSON.stringify(opts.verify));
  const cache = {
    match: vi.fn(async (k: string) => (files.has(k) ? new Response(files.get(k)) : undefined)),
    put: vi.fn(async (k: string, r: Response) => void files.set(k, await r.text())),
    delete: vi.fn(async (k: string) => files.delete(k)),
  };
  const caches = { open: vi.fn(async () => cache), delete: vi.fn(async () => true) };
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('caches', caches);
  vi.stubGlobal('navigator', {
    userAgent: 'Chrome', maxTouchPoints: 0,
    serviceWorker: { register: vi.fn(async () => registration), ready: Promise.resolve(registration), getRegistration: vi.fn(async () => registration), addEventListener: vi.fn(), startMessages: vi.fn() },
  });
  vi.stubGlobal('Notification', { permission: 'granted' });
  const calls: { calls: Invocation[]; opts: unknown }[] = [];
  const request = vi.fn(async (c: Invocation[], o: unknown) => {
    calls.push({ calls: c, opts: o });
    return c.map(([m, args, id]): Invocation => {
      if (m === 'PushSubscription/get') return [m, { list: args.ids ? [{ id: 'p1', deviceClientId: store.get('stalmail.deviceId'), expires: '2026-11-16T10:00:00Z' }] : opts.subs ?? [] }, id];
      return [m, { created: args.create ? { s: { id: 'p9', expires: '2026-11-16T10:00:00Z' } } : null, updated: args.update ? { p1: null } : null, destroyed: args.destroy ?? null }, id];
    });
  });
  const client = { request, session: () => ({ vapidKey: 'AQID' }) } as unknown as Client;
  return { client, calls, unsubscribe, subscribe, caches, cache, files, store, registration };
}

// Horloge figée : les échéances des abonnements de test (2026-11-16) ne doivent pas passer avec le calendrier réel.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-10T10:00:00Z') });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('forgetReminders', () => {
  it('désabonne le navigateur et efface le stockage du service worker, sans aucun appel JMAP', async () => {
    const t = setup();
    t.store.set('stalmail.pushSub', '{"id":"p1"}');
    await forgetReminders();
    expect(t.unsubscribe).toHaveBeenCalled();
    expect(t.caches.delete).toHaveBeenCalledWith('stalmail-alerts');
    expect(t.client.request).not.toHaveBeenCalled();
    expect(t.store.has('stalmail.pushSub')).toBe(false);
    expect(getReminders()).toEqual({ status: 'off', until: null });
  });
});

describe('disableReminders', () => {
  it('détruit les abonnements de cet appareil sur le serveur (sans accountId), puis oublie', async () => {
    const t = setup();
    t.store.set('stalmail.deviceId', 'dev');
    const subs = [{ id: 'p1', deviceClientId: 'dev', expires: null }, { id: 'o', deviceClientId: 'other', expires: null }];
    t.client.request = vi.fn(async (c: Invocation[], o?: unknown) => {
      t.calls.push({ calls: c, opts: o });
      return c.map(([m, , id]): Invocation => [m, m.endsWith('/get') ? { list: subs } : { destroyed: ['p1'] }, id]);
    }) as Client['request'];
    await disableReminders(t.client);
    const set = t.calls.flatMap((x) => x.calls.map((c) => ({ c, opts: x.opts }))).find((x) => x.c[0] === 'PushSubscription/set')!;
    expect(set.c[1]).toEqual({ destroy: ['p1'] });
    expect(set.opts).toEqual({ noAccount: true });
    expect(t.unsubscribe).toHaveBeenCalled();
    expect(t.caches.delete).toHaveBeenCalledWith('stalmail-alerts');
  });
  it('serveur muet : borné à 3 s, oublie quand même', async () => {
    vi.useFakeTimers();
    const t = setup();
    t.client.request = vi.fn(() => new Promise<Invocation[]>(() => {})) as Client['request'];
    const done = disableReminders(t.client);
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(t.unsubscribe).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('ensureSubscription', () => {
  it('aucun abonnement : création avec clés et types, sans accountId', async () => {
    const t = setup();
    await ensureSubscription(t.client);
    const set = t.calls.flatMap((x) => x.calls).find((c) => c[0] === 'PushSubscription/set')!;
    const create = (set[1].create as Record<string, Record<string, unknown>>).s;
    expect(create).toMatchObject({ deviceClientId: t.store.get('stalmail.deviceId'), url: ENDPOINT, keys: { p256dh: 'P', auth: 'A' }, types: ['CalendarAlert'] });
    expect(t.calls.every((x) => (x.opts as { noAccount: boolean }).noAccount)).toBe(true);
    expect(JSON.parse(t.store.get('stalmail.pushSub')!)).toEqual({ id: 'p9', url: ENDPOINT, code: null });
    expect(getReminders()).toEqual({ status: 'pending', until: '2026-11-16T10:00:00Z' }); // en attente de vérification
  });
  it('code de vérification en attente : update {verificationCode}, pas de création', async () => {
    const t = setup({ verify: { id: 'p1', code: 'k' }, subs: [{ id: 'p1', deviceClientId: 'dev', expires: '2026-11-12T10:00:00Z', verificationCode: null }] });
    t.store.set('stalmail.deviceId', 'dev');
    t.store.set('stalmail.pushSub', JSON.stringify({ id: 'p1', url: ENDPOINT, code: null }));
    await ensureSubscription(t.client);
    const set = t.calls.flatMap((x) => x.calls).find((c) => c[0] === 'PushSubscription/set')!;
    expect(set[1].create).toBeUndefined();
    expect((set[1].update as Record<string, Record<string, unknown>>).p1).toMatchObject({ verificationCode: 'k' });
    expect(JSON.parse(t.store.get('stalmail.pushSub')!).code).toBe('k');
    expect(t.files.has('/__verify.json')).toBe(false);
    expect(getReminders()).toEqual({ status: 'active', until: '2026-11-16T10:00:00Z' });
  });
});

describe('ensureSubscription : codes périmés ou refusés', () => {
  const unverified = [{ id: 'p1', deviceClientId: 'dev', expires: '2026-11-12T10:00:00Z', verificationCode: null }];
  it('code pour une id qui n’est à aucun de mes abonnements : ignoré et effacé, rien de détruit ni créé', async () => {
    const t = setup({ verify: { id: 'p0', code: 'old' }, subs: unverified });
    t.store.set('stalmail.deviceId', 'dev');
    t.store.set('stalmail.pushSub', JSON.stringify({ id: 'p1', url: ENDPOINT, code: null }));
    await ensureSubscription(t.client);
    expect(t.calls.flatMap((x) => x.calls).some((c) => c[0] === 'PushSubscription/set')).toBe(false);
    expect(t.files.has('/__verify.json')).toBe(false);
    expect(JSON.parse(t.store.get('stalmail.pushSub')!).id).toBe('p1');
  });
  it('code refusé par le serveur : erreur, code effacé', async () => {
    const t = setup({ verify: { id: 'p1', code: 'bad' }, subs: unverified });
    t.store.set('stalmail.deviceId', 'dev');
    t.store.set('stalmail.pushSub', JSON.stringify({ id: 'p1', url: ENDPOINT, code: null }));
    const base = t.client.request;
    t.client.request = vi.fn(async (c: Invocation[], o?: unknown) => {
      const r = await base(c, o as never);
      return r.map((x): Invocation => (x[0] === 'PushSubscription/set' ? [x[0], { notUpdated: { p1: { type: 'invalidProperties' } } }, x[2]] : x));
    }) as Client['request'];
    await ensureSubscription(t.client);
    expect(getReminders().status).toBe('error');
    expect(t.files.has('/__verify.json')).toBe(false);
    expect(JSON.parse(t.store.get('stalmail.pushSub')!).code).toBeNull();
  });
});

it('writeAlertIndex : stockage du service worker, clé /__alerts.json', async () => {
  const t = setup();
  await writeAlertIndex({ labels: { reminder: 'R', verified: 'V' }, events: {} });
  expect(t.caches.open).toHaveBeenCalledWith('stalmail-alerts');
  expect(JSON.parse(t.files.get('/__alerts.json')!)).toEqual({ labels: { reminder: 'R', verified: 'V' }, events: {} });
});

describe('notifyAlert', () => {
  const alert = { calendarEventId: 'd', uid: 'u', recurrenceId: null, alertId: 'a' };
  const ev = { id: 'd', uid: 'u', calendarIds: { c: true as const }, title: 'Dentiste', start: '2026-11-10T10:00:00', timeZone: 'Europe/Paris', utcStart: '2026-11-10T09:00:00Z' };
  it('autorisée, rappels actifs, page masquée : notification du service worker seule, tag commun, rappel noté montré', async () => {
    const t = setup({ verify: { id: 'p1', code: 'k' }, subs: [{ id: 'p1', deviceClientId: 'dev', expires: '2026-11-12T10:00:00Z', verificationCode: null }] });
    t.store.set('stalmail.deviceId', 'dev');
    t.store.set('stalmail.pushSub', JSON.stringify({ id: 'p1', url: ENDPOINT, code: null }));
    await ensureSubscription(t.client);
    expect(getReminders().status).toBe('active');
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    const toast = vi.fn();
    await notifyAlert(alert, ev, () => {}, toast);
    expect(t.registration.showNotification).toHaveBeenCalledWith('Dentiste', expect.objectContaining({ tag: 'stalmail-alert:d::a', data: { url: '/agenda?event=d' } }));
    expect(toast).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(Object.keys(JSON.parse(t.files.get('/__shown.json') ?? '{}'))).toEqual(['stalmail-alert:d::a']));
  });
  it('autorisée, page à l’écran : bandeau en plus de la notification (Windows peut la masquer)', async () => {
    const t = setup();
    const toast = vi.fn();
    await notifyAlert(alert, ev, () => {}, toast);
    expect(toast).toHaveBeenCalledWith('Dentiste', expect.stringContaining('10 novembre 2026'));
    expect(t.registration.showNotification).toHaveBeenCalledWith('Dentiste', expect.objectContaining({ tag: 'stalmail-alert:d::a' }));
  });
  it('autorisée, rappels inactifs : la page notifie quand même (même tag)', async () => {
    const t = setup();
    await forgetReminders();
    await notifyAlert(alert, ev, () => {}, vi.fn());
    expect(t.registration.showNotification).toHaveBeenCalledWith('Dentiste', expect.objectContaining({ tag: 'stalmail-alert:d::a' }));
  });
  it('refusée : toast, aucune notification', async () => {
    const t = setup();
    vi.stubGlobal('Notification', { permission: 'denied' });
    const toast = vi.fn();
    await notifyAlert(alert, ev, () => {}, toast);
    expect(toast).toHaveBeenCalledWith('Dentiste', expect.stringContaining('10 novembre 2026'));
    expect(t.registration.showNotification).not.toHaveBeenCalled();
  });
  it('sans service worker enregistré : Notification construite', async () => {
    const t = setup();
    (navigator.serviceWorker.getRegistration as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const made: unknown[] = [];
    vi.stubGlobal('Notification', Object.assign(function (this: unknown, title: string, o: unknown) { made.push([title, o]); }, { permission: 'granted' }));
    await notifyAlert(alert, ev, () => {}, vi.fn());
    expect(made).toEqual([['Dentiste', expect.objectContaining({ tag: 'stalmail-alert:d::a' })]]);
    expect(t.registration.showNotification).not.toHaveBeenCalled();
  });
});

describe('attente de vérification', () => {
  it('après un rechargement (code périmé, le mien attend) : « pending », échéance relue de mon abonnement', async () => {
    const t = setup({ verify: { id: 'p0', code: 'old' }, subs: [{ id: 'p1', deviceClientId: 'dev', expires: '2026-11-12T10:00:00Z', verificationCode: null }] });
    t.store.set('stalmail.deviceId', 'dev');
    t.store.set('stalmail.pushSub', JSON.stringify({ id: 'p1', url: ENDPOINT, code: null }));
    await forgetReminders(); // état du module remis à zéro, comme au chargement de la page
    t.store.set('stalmail.pushSub', JSON.stringify({ id: 'p1', url: ENDPOINT, code: null }));
    await ensureSubscription(t.client);
    expect(t.calls.flatMap((x) => x.calls).some((c) => c[0] === 'PushSubscription/set')).toBe(false);
    expect(getReminders()).toEqual({ status: 'pending', until: '2026-11-12T10:00:00Z' });
  });
});

describe('reminderPrompt', () => {
  it('permission jamais donnée : autorisation proposée une seule fois par appareil', async () => {
    setup();
    vi.stubGlobal('Notification', { permission: 'default' });
    await forgetReminders(); // état 'off'
    expect(reminderPrompt()).toBe('allow');
    expect(reminderPrompt()).toBeNull();
  });
  it('déjà autorisée ou en attente : rien', async () => {
    const t = setup();
    await ensureSubscription(t.client); // création → pending
    expect(getReminders().status).toBe('pending');
    expect(reminderPrompt()).toBeNull();
    expect(t.store.has('stalmail.remindersAsked')).toBe(false);
  });
});

describe('rappels manqués', () => {
  const cal: Cal = { id: 'c', name: 'Agenda', description: null, color: null, isVisible: true, isDefault: true, timeZone: null, sortOrder: 0, defaultAlertsWithoutTime: { b: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT15H' }, action: 'display' } } };
  const alerts = (offset: string, action: 'display' | 'email' = 'display') => ({ a: { '@type': 'Alert' as const, trigger: { '@type': 'OffsetTrigger' as const, offset, relativeTo: 'start' as const }, action } });
  const ev = (id: string, o: Partial<CalEvent> = {}): CalEvent => ({ id, uid: `u-${id}`, calendarIds: { c: true }, title: id, start: '', ...o });
  const occ = (id: string, utcStart: string, o: Partial<Occurrence> = {}): Occurrence => ({ id, baseEventId: null, start: '', utcStart, utcEnd: utcStart, calendarIds: { c: true }, recurrenceId: null, ...o });
  const at = (iso: string) => Date.parse(iso);

  it('dueAlerts : heure du rappel dans la fenêtre, occurrence par occurrence, alertes par défaut, « email » ignoré', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'UTC';
    try {
      const events = [ev('m', { alerts: alerts('-PT5M') }), ev('r', { alerts: alerts('-PT15M') }), ev('e', { alerts: alerts('-PT5M', 'email') }), ev('b', { useDefaultAlerts: true, showWithoutTime: true })];
      const occs = [
        occ('m', '2026-11-17T12:25:00Z'), // 12 h 20 : dedans
        occ('m-old', '2026-11-17T10:00:00Z', { baseEventId: 'm', recurrenceId: '2026-11-17T10:00:00' }), // 9 h 55 : avant
        occ('r1', '2026-11-17T12:30:00Z', { baseEventId: 'r', recurrenceId: '2026-11-17T12:30:00' }), // 12 h 15 : dedans
        occ('e', '2026-11-17T12:20:00Z'),
        occ('b', '', { showWithoutTime: true, start: '2026-11-18T00:00:00' }), // veille 9 h : avant
      ];
      expect(dueAlerts(occs, events, [cal], at('2026-11-17T11:30:00Z'), at('2026-11-17T12:28:00Z'))).toEqual([
        { calendarEventId: 'm', uid: 'u-m', recurrenceId: null, alertId: 'a' },
        { calendarEventId: 'r', uid: 'u-r', recurrenceId: '2026-11-17T12:30:00', alertId: 'a' },
      ]);
      expect(dueAlerts(occs.slice(4), events, [cal], at('2026-11-17T08:30:00Z'), at('2026-11-17T09:30:00Z'))).toEqual([{ calendarEventId: 'b', uid: 'u-b', recurrenceId: null, alertId: 'b' }]);
    } finally {
      process.env.TZ = tz;
    }
  });

  it('startMissedCheck : un bandeau par rappel non montré de la dernière heure, une seule fois, puis au réveil', async () => {
    vi.useFakeTimers({ now: at('2026-11-17T12:30:00Z') });
    try {
      const t = setup();
      t.files.set('/__shown.json', JSON.stringify({ 'stalmail-alert:vu::a': at('2026-11-17T12:10:00Z') }));
      const events = [ev('x', { alerts: alerts('-PT15M') }), ev('vu', { alerts: alerts('-PT15M') }), ev('tard', { alerts: alerts('-PT5M') })];
      const occs = [occ('x', '2026-11-17T12:25:00Z'), occ('vu', '2026-11-17T12:25:00Z'), occ('tard', '2026-11-17T12:34:00Z')]; // tard : 12 h 29, encore attendu
      const occurrences = vi.fn(async () => occs);
      const show = vi.fn();
      const stop = startMissedCheck({ occurrences, calendar: () => ({ status: 'ready', events, calendars: [cal] }), show });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(show.mock.calls).toEqual([[{ calendarEventId: 'x', uid: 'u-x', recurrenceId: null, alertId: 'a' }, events[0]]]);
      expect(occurrences).toHaveBeenCalledWith('2026-11-16T11:30:15Z', '2026-11-25T12:30:15Z');
      // Réveil : l'horloge saute de 10 min ; le rappel déjà signalé ne revient pas.
      vi.setSystemTime(at('2026-11-17T12:40:20Z'));
      await vi.advanceTimersByTimeAsync(60_000 + 15_000);
      expect(occurrences).toHaveBeenCalledTimes(2);
      expect(show.mock.calls.map(([a]) => a.calendarEventId)).toEqual(['x', 'tard']);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
