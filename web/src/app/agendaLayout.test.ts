process.env.TZ = 'Europe/Paris';
import { describe, expect, it } from 'vitest';
import type { Cal, CalEvent, Occurrence } from '../jmap/calendar';
import { placeOccurrences } from './agendaLayout';

const cal = (o: Partial<Cal> = {}): Cal => ({ id: 'c', name: 'Agenda', description: null, color: null, isVisible: true, isDefault: true, timeZone: 'Europe/Paris', sortOrder: 0, ...o });
const occ = (o: Partial<Occurrence>): Occurrence => ({ id: 'o', baseEventId: null, start: '', utcStart: '', utcEnd: '', calendarIds: { c: true }, recurrenceId: null, ...o });
const timed = (id: string, utcStart: string, utcEnd: string, o: Partial<Occurrence> = {}) => occ({ id, utcStart, utcEnd, ...o });
const ctx = (o: Partial<{ calendars: Cal[]; events: CalEvent[]; identities: string[] }> = {}) => ({ calendars: [cal()], events: [], identities: ['mailto:alice@example.test'], ...o });

describe('placeOccurrences', () => {
  it('passé : terminé avant maintenant ; journée entière : jusqu’à la fin de son dernier jour', () => {
    const now = new Date('2026-11-24T10:30:00Z');
    const items = [timed('fini', '2026-11-24T09:00:00Z', '2026-11-24T10:00:00Z'), timed('encours', '2026-11-24T10:00:00Z', '2026-11-24T11:00:00Z'),
      occ({ id: 'hier', showWithoutTime: true, start: '2026-11-23T00:00:00', duration: 'P1D', utcStart: '2026-11-23T00:00:00Z', utcEnd: '2026-11-24T00:00:00Z' }),
      occ({ id: 'jour', showWithoutTime: true, start: '2026-11-24T00:00:00', duration: 'P1D', utcStart: '2026-11-24T00:00:00Z', utcEnd: '2026-11-25T00:00:00Z' })];
    const m = placeOccurrences(items, ['2026-11-23', '2026-11-24'], { ...ctx(), now });
    const past = (d: string) => Object.fromEntries(m.get(d)!.map((p) => [p.occ.id, p.past]));
    expect(past('2026-11-24')).toEqual({ fini: true, encours: false, jour: false });
    expect(past('2026-11-23')).toEqual({ hier: true });
  });

  it('jour et minutes en heure du navigateur (invitation de New York à 9 h → 15 h à Paris)', () => {
    const m = placeOccurrences([timed('a', '2026-11-24T14:00:00Z', '2026-11-24T15:00:00Z')], ['2026-11-23', '2026-11-24'], ctx());
    expect(m.get('2026-11-23')).toEqual([]);
    expect(m.get('2026-11-24')).toMatchObject([{ day: '2026-11-24', allDay: false, startMin: 900, endMin: 960, col: 0, cols: 1, color: 'var(--accent)', muted: false }]);
  });

  it('hebdomadaire de 10 h : reste à 10 h de part et d’autre du passage à l’heure d’hiver', () => {
    const items = [timed('w1', '2026-10-19T08:00:00Z', '2026-10-19T09:00:00Z'), timed('w2', '2026-10-26T09:00:00Z', '2026-10-26T10:00:00Z')];
    const m = placeOccurrences(items, ['2026-10-19', '2026-10-26'], ctx());
    expect(m.get('2026-10-19')![0]).toMatchObject({ startMin: 600, endMin: 660 });
    expect(m.get('2026-10-26')![0]).toMatchObject({ startMin: 600, endMin: 660 });
  });

  it('soirée de 22 h à 1 h : deux jours', () => {
    const m = placeOccurrences([timed('s', '2026-11-24T21:00:00Z', '2026-11-25T00:00:00Z')], ['2026-11-24', '2026-11-25', '2026-11-26'], ctx());
    expect(m.get('2026-11-24')![0]).toMatchObject({ startMin: 1320, endMin: 1440 });
    expect(m.get('2026-11-25')![0]).toMatchObject({ startMin: 0, endMin: 60 });
    expect(m.get('2026-11-26')).toEqual([]);
  });

  it('journée entière du 3 au 5 : chaque jour, quel que soit le fuseau', () => {
    const a = occ({ id: 'j', showWithoutTime: true, start: '2026-12-03T00:00:00', duration: 'P3D', utcStart: '2026-12-03T05:00:00Z', utcEnd: '2026-12-06T05:00:00Z' });
    const m = placeOccurrences([a], ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'], ctx());
    expect([...m].filter(([, v]) => v.length).map(([d]) => d)).toEqual(['2026-12-03', '2026-12-04', '2026-12-05']);
    expect(m.get('2026-12-04')![0]).toMatchObject({ allDay: true, startMin: 0, endMin: 1440 });
  });

  it('chevauchements : colonnes gloutonnes', () => {
    const items = [timed('a', '2026-11-24T09:00:00Z', '2026-11-24T10:00:00Z'), timed('b', '2026-11-24T09:30:00Z', '2026-11-24T10:30:00Z'), timed('c', '2026-11-24T12:00:00Z', '2026-11-24T13:00:00Z')];
    const day = placeOccurrences(items, ['2026-11-24'], ctx()).get('2026-11-24')!;
    expect(day.map((p) => [p.occ.id, p.col, p.cols])).toEqual([['a', 0, 2], ['b', 1, 2], ['c', 0, 1]]);
  });

  it('agenda masqué écarté ; couleur de l’agenda', () => {
    const items = [timed('a', '2026-11-24T09:00:00Z', '2026-11-24T10:00:00Z', { calendarIds: { h: true } }), timed('b', '2026-11-24T11:00:00Z', '2026-11-24T12:00:00Z', { calendarIds: { r: true } })];
    const day = placeOccurrences(items, ['2026-11-24'], ctx({ calendars: [cal({ id: 'h', isVisible: false }), cal({ id: 'r', color: '#e11d48' })] })).get('2026-11-24')!;
    expect(day.map((p) => [p.occ.id, p.color])).toEqual([['b', '#e11d48']]);
  });

  it('muted : annulé, ou maître refusé (maître par baseEventId ?? id)', () => {
    const master: CalEvent = { id: 'm', uid: 'u', calendarIds: { c: true }, start: '2026-11-24T10:00:00', participants: { p: { calendarAddress: 'mailto:Alice@example.test', participationStatus: 'declined' } } };
    const items = [
      timed('x', '2026-11-24T09:00:00Z', '2026-11-24T10:00:00Z', { baseEventId: 'm' }),
      timed('m', '2026-11-25T09:00:00Z', '2026-11-25T10:00:00Z'),
      timed('k', '2026-11-26T09:00:00Z', '2026-11-26T10:00:00Z', { status: 'cancelled' }),
      timed('n', '2026-11-27T09:00:00Z', '2026-11-27T10:00:00Z'),
    ];
    const m = placeOccurrences(items, ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'], ctx({ events: [master] }));
    expect([...m.values()].flat().map((p) => [p.occ.id, p.muted])).toEqual([['x', true], ['m', true], ['k', true], ['n', false]]);
  });
});
