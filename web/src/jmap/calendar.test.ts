process.env.TZ = 'Europe/Paris';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { t } from '../strings';
import {
  alertText, changedProps, defaultReminder, durationMinutes, EVENT_PROPS, fromEvent, isoDuration, myParticipantId, myStatus, newForm, OCC_PROPS,
  participantsFor, reminderOf, REMINDERS_ALLDAY, REMINDERS_TIMED, toEvent, zonedToUtc,
  type CalEvent, type EventForm, type NewEvent, type Repeat,
} from './calendar';

const ME = 'mailto:alice@a.fr';
const form = (extra: Partial<EventForm> = {}): EventForm => ({
  title: 'Point', allDay: false, date: '2026-11-24', endDate: '2026-11-24', startTime: '09:00', endTime: '10:30',
  location: '', description: '', repeat: 'none', reminder: 'm15', invitees: '', ...extra,
});
const ctx = { timeZone: 'Europe/Paris', me: ME };
const saved = (e: NewEvent): CalEvent => ({ ...e, id: 'e1', calendarIds: { c: true } });

describe('toEvent', () => {
  it('hebdomadaire horaire : recurrenceRule au singulier, durée, fuseau, rappel', () => {
    const e = toEvent(form({ repeat: 'weekly' }), ctx);
    expect(e.recurrenceRule).toEqual({ '@type': 'RecurrenceRule', frequency: 'weekly' });
    expect(e).not.toHaveProperty('recurrenceRules');
    expect(e.start).toBe('2026-11-24T09:00:00');
    expect(e.duration).toBe('PT1H30M');
    expect(e.timeZone).toBe('Europe/Paris');
    expect(e.alerts?.a.trigger.offset).toBe('-PT15M');
    expect(e.alerts?.a).toEqual({ '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT15M', relativeTo: 'start' }, action: 'display' });
    expect(e.uid.startsWith('urn:uuid:')).toBe(true);
  });
  it('journée entière du 3 au 5 décembre : fin incluse, date flottante, sans fuseau, la veille à 9 h', () => {
    const e = toEvent(form({ allDay: true, date: '2026-12-03', endDate: '2026-12-05', reminder: defaultReminder(true) }), ctx);
    expect(e.showWithoutTime).toBe(true);
    expect(e.start).toBe('2026-12-03T00:00:00');
    expect(e.duration).toBe('P3D');
    expect(e.timeZone).toBeUndefined();
    expect(e.alerts?.a.trigger.offset).toBe('-PT15H');
  });
  it('soirée de 22 h à 1 h : la durée passe minuit', () => {
    const e = toEvent(form({ startTime: '22:00', endDate: '2026-11-25', endTime: '01:00' }), ctx);
    expect(e.duration).toBe('PT3H');
    expect(fromEvent(saved(e))).toMatchObject({ date: '2026-11-24', endDate: '2026-11-25', startTime: '22:00', endTime: '01:00' });
  });
  it('fuseau et uid de l\'évènement existant conservés', () => {
    const existing = saved({ ...toEvent(form(), ctx), uid: 'u-1', timeZone: 'America/New_York' });
    const e = toEvent(form(), { ...ctx, existing });
    expect(e.uid).toBe('u-1');
    expect(e.timeZone).toBe('America/New_York');
  });
  it('deux invités : organisateur et participants par calendarAddress', () => {
    const e = toEvent(form({ invitees: 'Bob <bob@b.fr>, carol@c.fr' }), ctx);
    expect(e.organizerCalendarAddress).toBe(ME);
    const parts = Object.values(e.participants!);
    expect(parts.map((p) => p.calendarAddress).sort()).toEqual([ME, 'mailto:bob@b.fr', 'mailto:carol@c.fr']);
    for (const p of parts) { expect(p).not.toHaveProperty('email'); expect(p).not.toHaveProperty('sendTo'); }
  });
  it('sans invités : ni participants ni organisateur', () => {
    const e = toEvent(form(), ctx);
    expect(e.participants).toBeUndefined();
    expect(e.organizerCalendarAddress).toBeUndefined();
  });
  it('invités retirés d\'un évènement existant : effacés (null)', () => {
    const existing = saved(toEvent(form({ invitees: 'bob@b.fr' }), ctx));
    const e = toEvent(form(), { ...ctx, existing });
    expect(e.participants).toBeNull();
    expect(e.organizerCalendarAddress).toBeNull();
  });
});

// Fin calculée comme le serveur (RFC 8984) : jours nominaux en heure murale, puis partie horaire exacte.
const serverEnd = (e: NewEvent) => {
  const days = /P(\d+)D/.exec(e.duration!)?.[1] ?? '0';
  const d = new Date(`${e.start}Z`); d.setUTCDate(d.getUTCDate() + Number(days));
  return new Date(Date.parse(zonedToUtc(d.toISOString().slice(0, 19), e.timeZone!)) + (durationMinutes(e.duration!) - Number(days) * 1440) * 60_000).toISOString().replace('.000', '');
};

describe('toEvent à travers un changement d\'heure (Europe/Paris)', () => {
  it.each([
    ['vendredi → lundi, heure d\'hiver', '2026-10-23', '09:00', '2026-10-26', '09:00', 'P3D', '2026-10-26T08:00:00Z'],
    ['soirée qui traverse 3 h le 25 octobre', '2026-10-24', '22:00', '2026-10-25', '04:00', 'PT7H', '2026-10-25T03:00:00Z'],
    ['vendredi → lundi, heure d\'été', '2027-03-26', '09:00', '2027-03-29', '10:30', 'P3DT1H30M', '2027-03-29T08:30:00Z'],
    ['soirée qui traverse 2 h le 28 mars', '2027-03-27', '22:00', '2027-03-28', '04:00', 'PT5H', '2027-03-28T02:00:00Z'],
  ])('%s', (_, date, startTime, endDate, endTime, duration, utcEnd) => {
    const f = form({ date, startTime, endDate, endTime });
    const e = toEvent(f, ctx);
    expect(e.duration).toBe(duration);
    expect(serverEnd(e)).toBe(utcEnd);
    expect(fromEvent(saved(e))).toEqual(f);
  });
  it('durée exacte en heures venue d\'un autre client : fin murale juste', () =>
    expect(fromEvent(saved({ uid: 'u', start: '2026-10-23T09:00:00', duration: 'PT72H', timeZone: 'Europe/Paris' }))).toMatchObject({ endDate: '2026-10-26', endTime: '08:00' }));
});

describe('toEvent sans identité d\'agenda (me null)', () => {
  const existing = saved(toEvent(form({ invitees: 'bob@b.fr' }), ctx));
  it('évènement existant : participants et organisateur jamais écrits', () => {
    const e = toEvent(form({ title: 'Autre', invitees: 'bob@b.fr' }), { ...ctx, me: null, existing });
    expect(e).not.toHaveProperty('participants');
    expect(e).not.toHaveProperty('organizerCalendarAddress');
    expect(e.title).toBe('Autre');
  });
  it('invités ajoutés ou retirés, ou nouvel évènement avec invités : erreur', () => {
    expect(() => toEvent(form({ invitees: 'bob@b.fr' }), { ...ctx, me: null })).toThrow(t.calendar.errNoIdentity);
    expect(() => toEvent(form({ invitees: '' }), { ...ctx, me: null, existing })).toThrow(t.calendar.errNoIdentity);
    expect(() => toEvent(form({ invitees: 'bob@b.fr, c@c.fr' }), { ...ctx, me: null, existing })).toThrow(t.calendar.errNoIdentity);
  });
  it('nouvel évènement sans invités : accepté', () => expect(toEvent(form(), { ...ctx, me: null })).not.toHaveProperty('participants'));
});

describe('fromEvent ∘ toEvent', () => {
  const repeats: Repeat[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
  it.each(repeats)('répétition %s', (repeat) => {
    const f = form({ repeat });
    expect(fromEvent(saved(toEvent(f, ctx)))).toEqual(f);
  });
  it.each(REMINDERS_TIMED)('rappel horaire %s', (reminder) => {
    const f = form({ reminder });
    expect(fromEvent(saved(toEvent(f, ctx)))).toEqual(f);
  });
  it.each(REMINDERS_ALLDAY)('rappel journée entière %s', (reminder) => {
    const f = form({ allDay: true, date: '2026-12-03', endDate: '2026-12-05', startTime: '09:00', endTime: '10:00', reminder });
    expect(fromEvent(saved(toEvent(f, ctx)))).toEqual(f);
  });
  it('règle avec byDay : custom, conservée à l\'identique', () => {
    const rule = { '@type': 'RecurrenceRule' as const, frequency: 'weekly' as const, byDay: [{ '@type': 'NDay', day: 'mo' }] };
    const existing = saved({ ...toEvent(form(), ctx), recurrenceRule: rule });
    const f = fromEvent(existing);
    expect(f.repeat).toBe('custom');
    expect(toEvent(f, { ...ctx, existing }).recurrenceRule).toEqual(rule);
    expect(toEvent({ ...f, repeat: 'daily' }, { ...ctx, existing }).recurrenceRule).toEqual({ '@type': 'RecurrenceRule', frequency: 'daily' });
    expect(fromEvent({ ...existing, recurrenceRule: { '@type': 'RecurrenceRule', frequency: 'weekly', interval: 2 } }).repeat).toBe('custom');
  });
  it('rappel hors liste : custom, conservé', () => {
    const alerts = { x: { '@type': 'Alert' as const, trigger: { '@type': 'OffsetTrigger' as const, offset: '-PT2H' }, action: 'display' as const } };
    const existing = saved({ ...toEvent(form(), ctx), alerts });
    expect(reminderOf(existing)).toBe('custom');
    expect(toEvent(fromEvent(existing), { ...ctx, existing }).alerts).toEqual(alerts);
    expect(reminderOf({ ...existing, alerts: null })).toBe('none');
  });
  it('journée entière du 3 au 5 : fin incluse dans le formulaire', () => {
    const ev = saved({ uid: 'u', start: '2026-12-03T00:00:00', duration: 'P3D', showWithoutTime: true });
    expect(fromEvent(ev)).toMatchObject({ allDay: true, date: '2026-12-03', endDate: '2026-12-05' });
  });
});

describe('newForm', () => {
  it('heure ronde suivante, 1 h, rappel par défaut, sans répétition', () => {
    expect(newForm('2026-11-24', new Date(2026, 10, 6, 14, 20))).toEqual(form({ title: '', startTime: '15:00', endTime: '16:00', reminder: 'm15' }));
  });
});

describe('participantsFor', () => {
  it('liste vide → null', () => expect(participantsFor([], ME)).toBeNull());
  it('moi propriétaire et accepté, invités en attente de réponse', () => {
    const p = participantsFor(['bob@b.fr'], ME)!;
    const vals = Object.values(p);
    expect(vals).toContainEqual({ calendarAddress: ME, roles: { owner: true, attendee: true }, participationStatus: 'accepted' });
    expect(vals).toContainEqual({ calendarAddress: 'mailto:bob@b.fr', roles: { attendee: true }, expectReply: true, participationStatus: 'needs-action' });
  });
  it('garde la clé et le statut d\'un invité présent, retire une adresse ôtée', () => {
    const existing = {
      me: { calendarAddress: ME, roles: { owner: true as const, attendee: true as const }, participationStatus: 'accepted' as const },
      k7: { calendarAddress: 'mailto:Bob@b.fr', roles: { attendee: true as const }, participationStatus: 'accepted' as const },
      p1: { calendarAddress: 'mailto:old@o.fr', roles: { attendee: true as const }, participationStatus: 'needs-action' as const },
    };
    const p = participantsFor(['bob@b.fr', 'new@n.fr'], ME, existing)!;
    expect(p.k7.participationStatus).toBe('accepted');
    expect(p.me.calendarAddress).toBe(ME);
    expect(Object.values(p).map((x) => x.calendarAddress)).not.toContain('mailto:old@o.fr');
    expect(Object.keys(p)).toHaveLength(3);
    expect(Object.values(p).find((x) => x.calendarAddress === 'mailto:new@n.fr')?.participationStatus).toBe('needs-action');
  });
});

describe('myStatus / myParticipantId', () => {
  const ev = saved({ uid: 'u', start: '2026-11-24T09:00:00', participants: { k: { calendarAddress: 'mailto:Bob@X.fr', participationStatus: 'declined' } } });
  it('adresse comparée sans casse', () => {
    expect(myStatus(ev, ['mailto:bob@x.fr'])).toBe('declined');
    expect(myParticipantId(ev, ['mailto:bob@x.fr'])).toBe('k');
    expect(myStatus(ev, ['mailto:z@x.fr'])).toBeNull();
  });
});

describe('durées', () => {
  it('durationMinutes / isoDuration', () => {
    expect(durationMinutes('P1DT2H30M')).toBe(1590);
    expect(durationMinutes('P1W')).toBe(10080);
    expect(durationMinutes('-PT15H')).toBe(-900);
    expect(isoDuration(90)).toBe('PT1H30M');
    expect(isoDuration(0)).toBe('PT0S');
    expect(isoDuration(60)).toBe('PT1H');
  });
});

describe('zonedToUtc', () => {
  it('New York', () => expect(zonedToUtc('2026-11-24T09:00:00', 'America/New_York')).toBe('2026-11-24T14:00:00Z'));
  it('passage à l\'heure d\'hiver à Paris : 10 h reste 10 h', () => {
    expect(zonedToUtc('2026-10-24T10:00:00', 'Europe/Paris')).toBe('2026-10-24T08:00:00Z');
    expect(zonedToUtc('2026-10-26T10:00:00', 'Europe/Paris')).toBe('2026-10-26T09:00:00Z');
  });
});

describe.each(['Europe/Paris', 'America/New_York'])('zonedToUtc aux changements d\'heure (RFC 5545), navigateur %s', (tz) => {
  const prev = process.env.TZ;
  beforeAll(() => { process.env.TZ = tz; });
  afterAll(() => { process.env.TZ = prev; });
  it.each([
    ['inexistante, New York', '2027-03-14T02:30:00', 'America/New_York', '2027-03-14T07:30:00Z'],
    ['inexistante, Paris', '2027-03-28T02:30:00', 'Europe/Paris', '2027-03-28T01:30:00Z'],
    ['ambiguë, New York', '2026-11-01T01:30:00', 'America/New_York', '2026-11-01T05:30:00Z'],
    ['ambiguë, Paris', '2026-10-25T02:30:00', 'Europe/Paris', '2026-10-25T00:30:00Z'],
    ['ordinaire, Paris', '2026-10-25T04:00:00', 'Europe/Paris', '2026-10-25T03:00:00Z'],
  ])('%s', (_, local, zone, utc) => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(tz);
    expect(zonedToUtc(local, zone)).toBe(utc);
  });
});

describe('alertText', () => {
  it('autre fuseau : heure du navigateur, suffixe de la ville', () =>
    expect(alertText('Point', { utc: '2026-11-24T14:00:00Z', timeZone: 'America/New_York' })).toEqual({ title: 'Point', body: 'mardi 24 novembre 2026 à 15:00 (New York)' }));
  it('même fuseau : sans suffixe', () =>
    expect(alertText('Point', { utc: '2026-11-24T14:00:00Z', timeZone: 'Europe/Paris' }).body).toBe('mardi 24 novembre 2026 à 15:00'));
  it('hebdomadaire de 10 h : 10 h avant et après le changement d\'heure', () => {
    expect(alertText('P', { utc: zonedToUtc('2026-10-19T10:00:00', 'Europe/Paris'), timeZone: 'Europe/Paris' }).body).toBe('lundi 19 octobre 2026 à 10:00');
    expect(alertText('P', { utc: zonedToUtc('2026-10-26T10:00:00', 'Europe/Paris'), timeZone: 'Europe/Paris' }).body).toBe('lundi 26 octobre 2026 à 10:00');
  });
  it('journée entière : date seule', () => expect(alertText('Point', { day: '2026-12-03' }).body).toBe('jeudi 3 décembre 2026'));
  it('titre vide', () => expect(alertText('', { day: '2026-12-03' }).title).toBe(t.calendar.untitled));
});

describe('propriétés demandées', () => {
  it('utcStart et duration compris', () => {
    expect(EVENT_PROPS).toContain('utcStart');
    expect(EVENT_PROPS).toContain('recurrenceRule');
    expect(OCC_PROPS).toContain('duration');
    expect(OCC_PROPS).toContain('baseEventId');
  });
});

describe('changedProps', () => {
  // Évènement tel que le serveur le rend : clés dans un autre ordre, valeurs absentes plutôt que null.
  const server = (e: NewEvent): CalEvent => JSON.parse(JSON.stringify({ ...saved(e), participants: Object.fromEntries(Object.entries(e.participants ?? {}).reverse()) }));
  const existing = server(toEvent(form({ invitees: 'bob@b.fr', location: 'Salle' }), ctx));
  it('inchangé → aucun patch', () => {
    expect(changedProps(toEvent(fromEvent(existing), { ...ctx, existing }), existing)).toEqual({});
  });
  it('rappel seul → alerts seul', () => {
    const patch = changedProps(toEvent({ ...fromEvent(existing), reminder: 'h1' }, { ...ctx, existing }), existing);
    expect(Object.keys(patch)).toEqual(['alerts']);
  });
});
