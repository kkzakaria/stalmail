process.env.TZ = 'Europe/Paris';
import { describe, expect, it } from 'vitest';
import { alertIndex, alertTag, b64urlToBytes, pushSupport, subscriptionPlan, type RemoteSub } from './webpush';
import type { Cal, CalEvent } from './calendar';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const env = (e: Partial<Parameters<typeof pushSupport>[0]> = {}) =>
  pushSupport({ ua: CHROME, maxTouchPoints: 0, standalone: false, hasSw: true, hasPush: true, permission: 'default', vapidKey: 'AQID', ...e });

describe('pushSupport', () => {
  it('iPhone hors écran d’accueil', () => expect(env({ ua: IPHONE, maxTouchPoints: 5, hasPush: false })).toBe('ios-install'));
  it('iPhone sur l’écran d’accueil, permission non demandée', () => expect(env({ ua: IPHONE, maxTouchPoints: 5, standalone: true })).toBe('ok'));
  it('iPad « Macintosh » tactile hors écran d’accueil', () => expect(env({ ua: MAC, maxTouchPoints: 5 })).toBe('ios-install'));
  it('Mac de bureau : pas iOS', () => expect(env({ ua: MAC })).toBe('ok'));
  it('sans PushManager', () => expect(env({ hasPush: false })).toBe('unsupported'));
  it('sans service worker', () => expect(env({ hasSw: false })).toBe('unsupported'));
  it('sans clé VAPID', () => expect(env({ vapidKey: null })).toBe('no-server'));
  it('clé VAPID vide', () => expect(env({ vapidKey: '' })).toBe('no-server'));
  it('refusée', () => expect(env({ permission: 'denied' })).toBe('denied'));
});

describe('b64urlToBytes', () => {
  it('sans remplissage', () => expect([...b64urlToBytes('AQID')]).toEqual([1, 2, 3]));
  it('- et _', () => expect([...b64urlToBytes('-_8')]).toEqual([0xfb, 0xff]));
  it('longueur quelconque', () => expect([...b64urlToBytes('AQ')]).toEqual([1]));
});

describe('subscriptionPlan', () => {
  const now = new Date('2026-11-09T10:00:00Z');
  const sub = (s: Partial<RemoteSub>): RemoteSub => ({ id: 'p1', deviceClientId: 'dev', url: 'https://push/x', expires: '2026-11-12T10:00:00Z', verificationCode: null, ...s });
  it('aucune : création', () => expect(subscriptionPlan([], 'dev', 'https://push/x', now, null)).toEqual({ destroy: [], create: true, verify: null, renew: null }));
  it('la mienne vérifiée, même url : renouvellement', () =>
    expect(subscriptionPlan([sub({ verificationCode: 'c' })], 'dev', 'https://push/x', now, null)).toEqual({ destroy: [], create: false, verify: null, renew: 'p1' }));
  it('non vérifiée, code en attente pour son id : vérification et renouvellement, rien de détruit', () =>
    expect(subscriptionPlan([sub({})], 'dev', 'https://push/x', now, { id: 'p1', code: 'k' })).toEqual({ destroy: [], create: false, verify: { id: 'p1', code: 'k' }, renew: 'p1' }));
  it('code périmé (id qui n’est à aucun de mes abonnements) : ignoré, l’abonnement non vérifié est gardé', () =>
    expect(subscriptionPlan([sub({})], 'dev', 'https://push/x', now, { id: 'p0', code: 'k' })).toEqual({ destroy: [], create: false, verify: null, renew: null }));
  it('code périmé, aucun abonnement : création', () =>
    expect(subscriptionPlan([], 'dev', 'https://push/x', now, { id: 'p0', code: 'k' })).toEqual({ destroy: [], create: true, verify: null, renew: null }));
  it('url changée : détruite et recréée', () =>
    expect(subscriptionPlan([sub({ verificationCode: 'c' })], 'dev', 'https://push/y', now, null)).toEqual({ destroy: ['p1'], create: true, verify: null, renew: null }));
  it('non vérifiée sans code : détruite et recréée', () =>
    expect(subscriptionPlan([sub({})], 'dev', 'https://push/x', now, null)).toEqual({ destroy: ['p1'], create: true, verify: null, renew: null }));
  it('un autre appareil n’est jamais détruit', () =>
    expect(subscriptionPlan([sub({ id: 'o', deviceClientId: 'other', url: '' })], 'dev', 'https://push/x', now, null)).toEqual({ destroy: [], create: true, verify: null, renew: null }));
  it('doublons de cet appareil : seule la bonne est gardée', () =>
    expect(subscriptionPlan([sub({ verificationCode: 'c' }), sub({ id: 'p2', url: '' })], 'dev', 'https://push/x', now, null)).toEqual({ destroy: ['p2'], create: false, verify: null, renew: 'p1' }));
  it('expirée : recréée', () =>
    expect(subscriptionPlan([sub({ verificationCode: 'c', expires: '2026-11-09T09:00:00Z' })], 'dev', 'https://push/x', now, null)).toEqual({ destroy: ['p1'], create: true, verify: null, renew: null }));
});

describe('alertIndex', () => {
  const cal = (c: Partial<Cal>): Cal => ({ id: 'c', name: 'A', description: null, color: null, isVisible: true, isDefault: true, timeZone: 'Europe/Paris', sortOrder: 0, ...c });
  const ev = (e: Partial<CalEvent>): CalEvent => ({ id: 'e', uid: 'u', calendarIds: { c: true }, start: '2026-11-24T09:00:00', timeZone: 'Europe/Paris', utcStart: '2026-11-24T08:00:00Z', ...e });
  const labels = { reminder: 'Rappel', verified: 'Activés' };
  const alert = { a: { '@type': 'Alert' as const, trigger: { '@type': 'OffsetTrigger' as const, offset: '-PT15M' }, action: 'display' as const } };
  it('sans alerte : absent ; avec alerte : présent', () => {
    const i = alertIndex([ev({ id: 'x' }), ev({ id: 'y', title: 'Point', alerts: alert })], [cal({})], labels);
    expect(i.labels).toEqual(labels);
    expect(Object.keys(i.events)).toEqual(['y']);
    expect(i.events.y).toEqual({ title: 'Point', utcStart: '2026-11-24T08:00:00Z', start: '2026-11-24T09:00:00', timeZone: 'Europe/Paris', allDay: false });
  });
  it('anniversaire : alertes par défaut de l’agenda', () => {
    const b = ev({ id: 'b', title: 'Anniversaire de Léa', calendarIds: { k: true }, start: '2000-03-14T00:00:00', timeZone: null, utcStart: '2000-03-14T00:00:00Z', showWithoutTime: true, useDefaultAlerts: true });
    const i = alertIndex([b, ev({ id: 'n', useDefaultAlerts: true })], [cal({}), cal({ id: 'k', isDefault: false, defaultAlertsWithoutTime: alert })], labels);
    expect(Object.keys(i.events)).toEqual(['b']);
    expect(i.events.b).toMatchObject({ utcStart: '2000-03-14T00:00:00Z', timeZone: null, allDay: true });
  });
  it('alerte par courriel seulement : absent', () => {
    const mail = { a: { ...alert.a, action: 'email' as const } };
    expect(alertIndex([ev({ alerts: mail })], [cal({})], labels).events).toEqual({});
  });
  it('sans titre', () => expect(alertIndex([ev({ alerts: alert })], [cal({})], labels).events.e.title).toBe('(Sans titre)'));
});

it('alertTag', () => {
  expect(alertTag({ calendarEventId: 'd', uid: 'u', recurrenceId: '2026-11-24T09:00:00', alertId: 'a' })).toBe('stalmail-alert:d:2026-11-24T09:00:00:a');
  expect(alertTag({ calendarEventId: 'd', uid: 'u', recurrenceId: null, alertId: 'a' })).toBe('stalmail-alert:d::a');
});
