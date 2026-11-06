import { describe, expect, it } from 'vitest';
import type { CalEvent } from './calendar';
import { calendarPart, eventToCreate, inviteAction, type ParsedEvent } from './invite';
import type { BodyPart, FullEmail } from './mail';

const ME = ['mailto:bob@b.fr'];
const ORG = 'mailto:Alice@a.fr';
const part = (type: string, blobId: string | null = 'b1'): BodyPart => ({ partId: '1', blobId, size: 1, name: null, type, charset: null, disposition: null, cid: null });
const parsed = (o: Partial<ParsedEvent> = {}): ParsedEvent => ({
  id: null as unknown as string, uid: 'u1', calendarIds: null as unknown as Record<string, true>, method: 'request', title: 'Réunion',
  start: '2026-11-20T10:00:00', duration: 'PT1H', timeZone: 'Europe/Paris', organizerCalendarAddress: ORG,
  participants: {
    o: { calendarAddress: ORG, roles: { owner: true }, participationStatus: 'accepted' },
    b: { calendarAddress: 'mailto:bob@b.fr', roles: { attendee: true }, participationStatus: 'needs-action' },
  },
  ...o,
});
const master = (id: string, o: Partial<CalEvent> = {}): CalEvent => ({
  ...parsed(), method: undefined, id, calendarIds: { k1: true }, isOrigin: false,
  participants: { x: { calendarAddress: 'mailto:BOB@b.fr', participationStatus: 'tentative' } }, ...o,
} as CalEvent);

describe('calendarPart', () => {
  it('text/calendar trouvé à côté d’application/ics', () => {
    const email = { attachments: [part('application/ics', 'ics'), part('text/calendar', 'cal')] } as FullEmail;
    expect(calendarPart(email)?.blobId).toBe('cal');
    expect(calendarPart({ attachments: [part('text/calendar', null)] } as FullEmail)).toBeUndefined();
  });
});

describe('inviteAction', () => {
  it('request, moi participant, aucun maître → reply, création', () => {
    expect(inviteAction(parsed(), [], ME, 'alice@a.fr')).toEqual({ kind: 'reply', key: 'b', masterId: null, status: 'needs-action' });
  });

  it('maître isOrigin:false, même organisateur (casse ignorée) → reply sur le plus petit id, sa clé, son statut', () => {
    const ms = [master('e9'), master('e2', { organizerCalendarAddress: 'mailto:alice@A.FR' })];
    expect(inviteAction(parsed(), ms, ME, 'alice@a.fr')).toEqual({ kind: 'reply', key: 'x', masterId: 'e2', status: 'tentative' });
  });

  // Review Focus 4 : courriel forgé ou ambigu → aucune écriture.
  it('sans method, ou method inconnue → none', () => {
    expect(inviteAction(parsed({ method: undefined }), [], ME, 'alice@a.fr')).toEqual({ kind: 'none' });
    expect(inviteAction(parsed({ method: 'publish' }), [], ME, 'alice@a.fr')).toEqual({ kind: 'none' });
    expect(inviteAction(undefined, [], ME, 'alice@a.fr')).toEqual({ kind: 'none' });
  });

  it('request où je ne figure pas (invitation transférée) → info', () => {
    expect(inviteAction(parsed(), [], ['mailto:carol@c.fr'], 'alice@a.fr')).toEqual({ kind: 'info' });
  });

  it('request portant l’uid d’un évènement que j’organise → info', () => {
    expect(inviteAction(parsed(), [master('e1', { isOrigin: true })], ME, 'alice@a.fr')).toEqual({ kind: 'info' });
  });

  it('request d’un autre organisateur que celui du maître → info', () => {
    expect(inviteAction(parsed({ organizerCalendarAddress: 'mailto:mallory@m.fr' }), [master('e1')], ME, 'mallory@m.fr')).toEqual({ kind: 'info' });
  });

  it('cancel envoyé par l’organisateur → ids des maîtres non encore annulés', () => {
    const ms = [master('e1'), master('e2', { status: 'cancelled' })];
    expect(inviteAction(parsed({ method: 'cancel' }), ms, ME, 'ALICE@a.fr')).toEqual({ kind: 'cancelled', ids: ['e1'] });
  });

  it('cancel dont l’expéditeur n’est pas l’organisateur → ids vide', () => {
    expect(inviteAction(parsed({ method: 'cancel' }), [master('e1')], ME, 'mallory@m.fr')).toEqual({ kind: 'cancelled', ids: [] });
  });

  it('cancel sur un maître que j’organise → ids vide', () => {
    expect(inviteAction(parsed({ method: 'cancel' }), [master('e1', { isOrigin: true })], ME, 'alice@a.fr')).toEqual({ kind: 'cancelled', ids: [] });
  });
});

describe('eventToCreate', () => {
  it('sans method ni id, statut posé, rappel par défaut', () => {
    const ev = eventToCreate({ ...parsed(), iCalendar: 'x', isOrigin: null } as unknown as ParsedEvent, 'b', 'accepted');
    expect(ev).not.toHaveProperty('method');
    expect(ev).not.toHaveProperty('id');
    expect(ev).not.toHaveProperty('iCalendar');
    expect(ev).not.toHaveProperty('isOrigin');
    expect(ev.participants!.b.participationStatus).toBe('accepted');
    expect(ev.participants!.o.participationStatus).toBe('accepted');
    expect(ev.alerts!.a.trigger.offset).toBe('-PT15M');
    expect(ev.useDefaultAlerts).toBe(false);
  });

  it('journée entière : la veille à 9 h ; alertes de l’invitation gardées', () => {
    expect(eventToCreate(parsed({ showWithoutTime: true }), 'b', 'tentative').alerts!.a.trigger.offset).toBe('-PT15H');
    const own = { z: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT5M' }, action: 'display' } } as CalEvent['alerts'];
    expect(eventToCreate(parsed({ alerts: own }), 'b', 'accepted').alerts).toEqual(own);
  });
});
