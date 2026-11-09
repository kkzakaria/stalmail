process.env.TZ = 'Europe/Paris';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SRC = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
type Handler = (e: Record<string, unknown>) => void;

function load(opts: { index?: unknown; windows?: number } = {}) {
  const handlers: Record<string, Handler> = {};
  const files = new Map<string, string>();
  if (opts.index) files.set('/__alerts.json', JSON.stringify(opts.index));
  const cache = {
    match: async (k: string) => (files.has(k) ? new Response(files.get(k)) : undefined),
    put: async (k: string, r: Response) => void files.set(k, await r.text()),
  };
  const windows = Array.from({ length: opts.windows ?? 0 }, () => ({ focus: vi.fn(async () => {}), postMessage: vi.fn() }));
  const self = {
    addEventListener: (type: string, h: Handler) => (handlers[type] = h),
    skipWaiting: vi.fn(),
    registration: { showNotification: vi.fn(async () => {}) },
    clients: { claim: vi.fn(async () => {}), matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => null) },
    caches: { open: async () => cache },
  };
  runInNewContext(SRC, { self, Response });
  // Évènement simulé : la promesse passée à waitUntil est attendue par le test.
  const fire = async (type: string, extra: Record<string, unknown>) => {
    let p: Promise<unknown> = Promise.resolve();
    handlers[type]({ ...extra, waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
  };
  const push = (msg: unknown) => fire('push', { data: { json: () => msg } });
  return { self, files, windows, push, fire, handlers };
}

const labels = { reminder: 'Rappel d’agenda', verified: 'Rappels activés' };
const alert = (recurrenceId: string | null) => ({ '@type': 'CalendarAlert', accountId: 'b', calendarEventId: 'd', uid: 'u', recurrenceId, alertId: 'a' });

describe('sw.js', () => {
  it('installation et activation immédiates, aucun fetch', () => {
    const w = load();
    expect(Object.keys(w.handlers).sort()).toEqual(['activate', 'install', 'notificationclick', 'push']);
  });

  it('occurrence venue de New York : heure du navigateur (Paris), suffixe de la ville', async () => {
    const w = load({ index: { labels, events: { d: { title: 'Point', start: '2026-11-03T09:00:00', utcStart: '2026-11-03T14:00:00Z', timeZone: 'America/New_York', allDay: false } } } });
    await w.push(alert('2026-11-24T09:00:00'));
    expect(w.self.registration.showNotification).toHaveBeenCalledWith('Point', expect.objectContaining({
      body: 'mardi 24 novembre 2026 à 15:00 (New York)', tag: 'stalmail-alert:d:2026-11-24T09:00:00:a', data: { url: '/agenda?event=d' },
    }));
  });

  it('hebdomadaire de 10 h après le changement d’heure : 10:00', async () => {
    const w = load({ index: { labels, events: { d: { title: 'P', start: '2026-10-19T10:00:00', utcStart: '2026-10-19T08:00:00Z', timeZone: 'Europe/Paris', allDay: false } } } });
    await w.push(alert('2026-10-26T10:00:00'));
    expect(w.self.registration.showNotification).toHaveBeenCalledWith('P', expect.objectContaining({ body: 'lundi 26 octobre 2026 à 10:00' }));
  });

  it('maître sans recurrenceId : corps depuis utcStart', async () => {
    const w = load({ index: { labels, events: { d: { title: 'Point', start: '2026-11-24T09:00:00', utcStart: '2026-11-24T14:00:00Z', timeZone: 'America/New_York', allDay: false } } } });
    await w.push(alert(null));
    expect(w.self.registration.showNotification).toHaveBeenCalledWith('Point', expect.objectContaining({ body: 'mardi 24 novembre 2026 à 15:00 (New York)', tag: 'stalmail-alert:d::a' }));
  });

  it('journée entière : date flottante seule', async () => {
    const w = load({ index: { labels, events: { d: { title: 'Anniversaire', start: '2000-12-03T00:00:00', timeZone: null, allDay: true } } } });
    await w.push(alert('2026-12-03T00:00:00'));
    expect(w.self.registration.showNotification).toHaveBeenCalledWith('Anniversaire', expect.objectContaining({ body: 'jeudi 3 décembre 2026' }));
  });

  it('évènement absent de l’index : titre labels.reminder, sans corps', async () => {
    const w = load({ index: { labels, events: {} } });
    await w.push(alert(null));
    const [title, o] = w.self.registration.showNotification.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(title).toBe(labels.reminder);
    expect(o.body).toBeUndefined();
    expect(o.tag).toBe('stalmail-alert:d::a');
  });

  it('PushVerification : code stocké, transmis aux pages, notification (iOS)', async () => {
    const w = load({ index: { labels, events: {} }, windows: 1 });
    await w.push({ '@type': 'PushVerification', pushSubscriptionId: 'p1', verificationCode: 'k' });
    expect(JSON.parse(w.files.get('/__verify.json')!)).toEqual({ id: 'p1', code: 'k' });
    expect(w.windows[0].postMessage).toHaveBeenCalledWith({ type: 'push-verification', id: 'p1', code: 'k' });
    expect(w.self.registration.showNotification).toHaveBeenCalledWith(labels.verified, expect.anything());
  });

  it('push illisible : une notification quand même (iOS)', async () => {
    const w = load({ index: { labels, events: {} } });
    await w.fire('push', { data: { json: () => { throw new Error('x'); } } });
    expect(w.self.registration.showNotification).toHaveBeenCalledWith(labels.reminder, expect.anything());
  });

  it('clic : fenêtre existante (même non contrôlée) mise au premier plan et dirigée', async () => {
    const w = load({ windows: 1 });
    const close = vi.fn();
    await w.fire('notificationclick', { notification: { data: { url: '/agenda?event=d' }, close } });
    expect(close).toHaveBeenCalled();
    expect(w.self.clients.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(w.windows[0].focus).toHaveBeenCalled();
    expect(w.windows[0].postMessage).toHaveBeenCalledWith({ type: 'open', url: '/agenda?event=d' });
    expect(w.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it('clic sans fenêtre : ouverture', async () => {
    const w = load();
    await w.fire('notificationclick', { notification: { data: { url: '/agenda?event=d' }, close: vi.fn() } });
    expect(w.self.clients.openWindow).toHaveBeenCalledWith('/agenda?event=d');
  });
});
