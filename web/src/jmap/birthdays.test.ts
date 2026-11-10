import { describe, expect, it } from 'vitest';
import type { CalEvent } from './calendar';
import type { Card } from './contacts';
import { birthdayEvents, birthdayKey, birthdayOf, birthdayPatch, birthdayUid, cardUidOf, isBirthdayCalendar, planBirthdays } from './birthdays';

const UID = 'urn:uuid:1b2c';
const card = (o: Partial<Card> = {}): Card => ({
  id: 'c1', uid: UID, addressBookIds: { b: true }, name: { full: 'Amélie Roux' },
  anniversaries: { k1: { '@type': 'Anniversary', kind: 'birth', date: { '@type': 'PartialDate', year: 1990, month: 3, day: 14 } } }, ...o,
});
// Évènement tel que le serveur le relit (recurrenceRule sans @type).
const existing = (id: string, uid: string, o: Partial<CalEvent> = {}): CalEvent => ({
  id, uid, calendarIds: { kb: true }, title: 'Anniversaire d’Amélie Roux', start: '1990-03-14T00:00:00', duration: 'P1D', showWithoutTime: true,
  recurrenceRule: { frequency: 'yearly' } as CalEvent['recurrenceRule'], useDefaultAlerts: true, ...o,
});

describe('anniversaires des contacts', () => {
  it('date complète : journée entière annuelle, rappels par défaut de l’agenda, uid dérivé', () => {
    expect(birthdayEvents(card())).toEqual([{
      uid: `stalmail-anniv:${UID}:k1`, title: 'Anniversaire d’Amélie Roux', showWithoutTime: true, start: '1990-03-14T00:00:00', duration: 'P1D',
      recurrenceRule: { '@type': 'RecurrenceRule', frequency: 'yearly' }, useDefaultAlerts: true,
    }]);
  });

  it('cardUidOf : inverse de birthdayUid (uid du contact contenant des « : ») ; hors préfixe → null', () => {
    expect(cardUidOf(birthdayUid(UID, 'k1'))).toBe(UID);
    expect(cardUidOf(UID)).toBeNull();
    expect(cardUidOf('stalmail-anniv::k1')).toBeNull();
  });

  it('29 février : dernier jour de février chaque année (Review Focus 5)', () => {
    const [e] = birthdayEvents(card({ anniversaries: { b: { kind: 'birth', date: { year: 2000, month: 2, day: 29 } } } }));
    expect(e.start).toBe('2000-02-29T00:00:00');
    expect(e.recurrenceRule).toEqual({ '@type': 'RecurrenceRule', frequency: 'yearly', byMonth: ['2'], byMonthDay: [-1] });
  });

  it('sans année → 2000 ; 29 février d’une année non bissextile → 2000', () => {
    expect(birthdayEvents(card({ anniversaries: { b: { kind: 'birth', date: { month: 3, day: 14 } } } }))[0].start).toBe('2000-03-14T00:00:00');
    expect(birthdayEvents(card({ anniversaries: { b: { kind: 'birth', date: { year: 1990, month: 2, day: 29 } } } }))[0].start).toBe('2000-02-29T00:00:00');
  });

  it('Timestamp → date UTC ; mariage et autres dates : titres propres ; sans jour ou mois → rien', () => {
    const evs = birthdayEvents(card({
      name: { full: 'Paul' },
      anniversaries: {
        w: { kind: 'wedding', date: { '@type': 'Timestamp', utc: '2015-06-20T23:30:00Z' } },
        o: { kind: 'death', date: { month: 1, day: 2 } },
        x: { kind: 'birth', date: { year: 1990, month: 3 } },
        y: { kind: 'birth', date: { month: 2, day: 30 } },
      },
    }));
    expect(evs.map((e) => [e.uid.split(':').pop(), e.title, e.start])).toEqual([
      ['w', 'Anniversaire de mariage de Paul', '2015-06-20T00:00:00'],
      ['o', 'Date anniversaire de Paul', '2000-01-02T00:00:00'],
    ]);
  });

  it('plan : rien d’existant → create', () => {
    expect(planBirthdays([card()], [])).toEqual({ create: birthdayEvents(card()), update: {}, destroy: [] });
  });

  it('plan : évènement identique (relu sans @type) → rien ; nom changé → titre seul', () => {
    const e = existing('e1', birthdayUid(UID, 'k1'));
    expect(planBirthdays([card()], [e])).toEqual({ create: [], update: {}, destroy: [] });
    expect(planBirthdays([card({ name: { full: 'Paul' } })], [e]).update).toEqual({ e1: { title: 'Anniversaire de Paul' } });
  });

  it('plan : carte ou entrée disparue → destroy ; uid étranger jamais touché', () => {
    const e = existing('e1', birthdayUid(UID, 'k1'));
    const foreign = existing('e2', 'urn:uuid:autre');
    expect(planBirthdays([], [e, foreign])).toEqual({ create: [], update: {}, destroy: ['e1'] });
    expect(planBirthdays([card({ anniversaries: null })], [e, foreign]).destroy).toEqual(['e1']);
  });

  it('plan : deux maîtres du même uid (deux appareils) → le plus petit id gardé (Review Focus 5)', () => {
    const u = birthdayUid(UID, 'k1');
    expect(planBirthdays([card()], [existing('b10', u), existing('b9', u), existing('ba', u)])).toEqual({ create: [], update: {}, destroy: ['ba', 'b10'] });
  });

  it('plan : date changée → start et règle', () => {
    const c = card({ anniversaries: { k1: { kind: 'birth', date: { year: 2000, month: 2, day: 29 } } } });
    expect(planBirthdays([c], [existing('e1', birthdayUid(UID, 'k1'))]).update).toEqual({
      e1: { start: '2000-02-29T00:00:00', recurrenceRule: { '@type': 'RecurrenceRule', frequency: 'yearly', byMonth: ['2'], byMonthDay: [-1] } },
    });
  });

  it('birthdayOf / birthdayPatch : seule l’entrée birth change, mariage gardé', () => {
    const c = card({ anniversaries: { ...card().anniversaries, w: { kind: 'wedding', date: { month: 6, day: 20 } } } });
    expect(birthdayOf(c)).toEqual({ day: 14, month: 3, year: 1990 });
    expect(birthdayPatch(c, { day: 1, month: 2 })).toEqual({
      anniversaries: { k1: { '@type': 'Anniversary', kind: 'birth', date: { '@type': 'PartialDate', month: 2, day: 1 } }, w: { kind: 'wedding', date: { month: 6, day: 20 } } },
    });
    expect(birthdayPatch(c, null)).toEqual({ anniversaries: { w: { kind: 'wedding', date: { month: 6, day: 20 } } } });
    expect(birthdayPatch(card(), null)).toEqual({ anniversaries: null });
    expect(birthdayPatch({ uid: 'n' }, { day: 14, month: 3, year: 1990 }).anniversaries).toEqual({
      birth: { '@type': 'Anniversary', kind: 'birth', date: { '@type': 'PartialDate', year: 1990, month: 3, day: 14 } },
    });
  });

  it('isBirthdayCalendar : marqueur dans la description', () => {
    const c = { id: 'k', name: 'Anniversaires', description: 'stalmail:birthdays', color: null, isVisible: true, isDefault: false, timeZone: null, sortOrder: 0 };
    expect(isBirthdayCalendar(c)).toBe(true);
    expect(isBirthdayCalendar({ ...c, description: null })).toBe(false);
  });

  it('birthdayPatch : les autres propriétés de l’entrée birth sont gardées (place, inconnues)', () => {
    const c = card({ anniversaries: {
      k1: { '@type': 'Anniversary', kind: 'birth', date: { year: 1990, month: 3, day: 14 }, place: { full: 'Lyon' }, 'x:extra': 1 } as never,
      w: { kind: 'wedding', date: { month: 6, day: 20 } },
    } });
    expect(birthdayPatch(c, { day: 2, month: 4 }).anniversaries).toEqual({
      k1: { '@type': 'Anniversary', kind: 'birth', date: { '@type': 'PartialDate', month: 4, day: 2 }, place: { full: 'Lyon' }, 'x:extra': 1 },
      w: { kind: 'wedding', date: { month: 6, day: 20 } },
    });
  });

  it('birthdayKey : même contenu (tableau neuf, autre ordre, autre champ) → même clé ; nom ou date changés → autre clé', () => {
    const a = card(), b = card({ id: 'c2', uid: 'u2', name: { full: 'Paul' } });
    const k = birthdayKey([a, b]);
    expect(birthdayKey([{ ...b }, { ...a, phones: { p: { number: '01' } } }])).toBe(k);
    expect(birthdayKey([a, { ...b, name: { full: 'Pierre' } }])).not.toBe(k);
    expect(birthdayKey([a, { ...b, anniversaries: { x: { kind: 'birth', date: { month: 1, day: 1 } } } }])).not.toBe(k);
  });
});
