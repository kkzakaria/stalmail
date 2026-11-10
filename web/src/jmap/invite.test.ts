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

  it('cancel dont l’expéditeur n’est pas l’organisateur → info (ni libellé d’annulation ni bouton)', () => {
    expect(inviteAction(parsed({ method: 'cancel' }), [master('e1')], ME, 'mallory@m.fr')).toEqual({ kind: 'info' });
  });

  it('organisateur = une de mes adresses (invitation forgée à mon nom) → info, request comme cancel', () => {
    expect(inviteAction(parsed(), [], [...ME, 'mailto:alice@a.fr'], 'alice@a.fr')).toEqual({ kind: 'info' });
    expect(inviteAction(parsed({ method: 'cancel' }), [master('e1')], [...ME, 'mailto:alice@a.fr'], 'alice@a.fr')).toEqual({ kind: 'info' });
  });

  it('participant propriétaire = moi → info', () => {
    const p = parsed({ participants: { b: { calendarAddress: 'mailto:bob@b.fr', roles: { owner: true }, participationStatus: 'needs-action' } } });
    expect(inviteAction(p, [], ME, 'alice@a.fr')).toEqual({ kind: 'info' });
  });

  it('maître dont je suis propriétaire, même marqué isOrigin:false → info', () => {
    const m = master('e1', { participants: { x: { calendarAddress: 'mailto:bob@b.fr', roles: { owner: true } } } });
    expect(inviteAction(parsed(), [m], ME, 'alice@a.fr')).toEqual({ kind: 'info' });
  });

  it('une seule occurrence (recurrenceId) → info, request comme cancel', () => {
    expect(inviteAction(parsed({ recurrenceId: '2026-11-27T10:00:00' }), [master('e1')], ME, 'alice@a.fr')).toEqual({ kind: 'info' });
    expect(inviteAction(parsed({ method: 'cancel', recurrenceId: '2026-11-27T10:00:00' }), [master('e1')], ME, 'alice@a.fr')).toEqual({ kind: 'info' });
  });

  it('cancel d’une séquence plus ancienne que le maître → info ; même séquence → ids', () => {
    expect(inviteAction(parsed({ method: 'cancel', sequence: 1 }), [master('e1', { sequence: 2 })], ME, 'alice@a.fr')).toEqual({ kind: 'info' });
    expect(inviteAction(parsed({ method: 'cancel', sequence: 2 }), [master('e1', { sequence: 2 })], ME, 'alice@a.fr')).toEqual({ kind: 'cancelled', ids: ['e1'] });
  });

  it('request d’un évènement déjà annulé → info, aucune réponse proposée', () => {
    expect(inviteAction(parsed(), [master('e1', { status: 'cancelled' })], ME, 'alice@a.fr')).toEqual({ kind: 'info' });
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

  it('liste blanche : champs inconnus, métadonnées et sendTo écartés ; propriétaire seulement sur l’organisateur', () => {
    const p = {
      ...parsed(), sendTo: { imip: 'mailto:x@x.fr' }, isDraft: null, 'x-evil': 1, iCalendar: { properties: [] }, '@type': 'Event', version: '2.0',
      updated: '2026-11-06T12:00:00Z', privacy: 'secret', sequence: 3,
      participants: {
        o: { calendarAddress: ORG, roles: { owner: true }, sendTo: { imip: 'mailto:evil@x.fr' }, email: 'evil@x.fr', participationStatus: 'accepted' },
        b: { calendarAddress: 'mailto:bob@b.fr', roles: { owner: true, required: true }, participationStatus: 'needs-action', kind: 'individual', expectReply: true },
      },
      recurrenceOverrides: { '2026-11-27T10:00:00': { start: '2026-11-27T14:00:00', participants: { z: { calendarAddress: 'mailto:bob@b.fr', roles: { owner: true } } } } },
    } as unknown as ParsedEvent;
    const ev = eventToCreate(p, 'b', 'accepted') as Record<string, any>;
    expect(Object.keys(ev).sort()).toEqual(['alerts', 'duration', 'organizerCalendarAddress', 'participants', 'recurrenceOverrides', 'sequence', 'start', 'timeZone', 'title', 'uid', 'useDefaultAlerts']);
    expect(ev.participants).toEqual({
      o: { calendarAddress: ORG, roles: { owner: true, attendee: true }, participationStatus: 'accepted' },
      b: { calendarAddress: 'mailto:bob@b.fr', roles: { attendee: true }, participationStatus: 'accepted', expectReply: true },
    });
    expect(ev.recurrenceOverrides).toEqual({ '2026-11-27T10:00:00': { start: '2026-11-27T14:00:00' } });
  });

  it('refusé : aucun rappel, ni celui de l’invitation ni le défaut', () => {
    const own = { z: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT5M' }, action: 'display' } } as CalEvent['alerts'];
    const ev = eventToCreate(parsed({ alerts: own }), 'b', 'declined');
    expect(ev).not.toHaveProperty('alerts');
    expect(ev).not.toHaveProperty('useDefaultAlerts');
    expect(ev.participants!.b.participationStatus).toBe('declined');
  });

  it('journée entière : la veille à 9 h ; alertes de l’invitation ignorées', () => {
    expect(eventToCreate(parsed({ showWithoutTime: true }), 'b', 'tentative').alerts!.a.trigger.offset).toBe('-PT15H');
    const own = { z: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT5M' }, action: 'display' } } as CalEvent['alerts'];
    // Alertes de l'invitation ignorées (rappels imposés par l'expéditeur) : rappel par défaut, display seul.
    const imposed = { z: { '@type': 'Alert', trigger: { '@type': 'AbsoluteTrigger', when: '2026-11-20T03:00:00Z' }, action: 'email' }, y: own!.z } as unknown as CalEvent['alerts'];
    const created = eventToCreate(parsed({ alerts: imposed }), 'b', 'accepted');
    expect(Object.keys(created.alerts!)).toEqual(['a']);
    expect(created.alerts!.a).toMatchObject({ action: 'display', trigger: { offset: '-PT15M' } });
    expect(eventToCreate(parsed({ alerts: own }), 'b', 'accepted').alerts).not.toEqual(own);
  });
});
