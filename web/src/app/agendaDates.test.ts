process.env.TZ = 'Europe/Paris';
import { describe, expect, it } from 'vitest';
import type { Occurrence } from '../jmap/calendar';
import { addDays, daysCovered, localDay, monthGrid, rangeOf, utcBounds, weekStart } from './agendaDates';

const occ = (o: Partial<Occurrence>): Occurrence => ({
  id: 'o', baseEventId: null, start: '', utcStart: '', utcEnd: '', calendarIds: { c: true }, recurrenceId: null, ...o,
});

describe('agendaDates', () => {
  it('addDays traverse le changement d\'heure', () => {
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('weekStart : lundi', () => {
    expect(weekStart('2026-10-28')).toBe('2026-10-26');
    expect(weekStart('2026-11-01')).toBe('2026-10-26');
    expect(weekStart('2026-10-26')).toBe('2026-10-26');
  });
  it('semaine du 26 octobre : 7 colonnes justes', () => {
    const { first, last } = rangeOf('week', '2026-10-29');
    expect([first, last]).toEqual(['2026-10-26', '2026-11-01']);
    expect(Array.from({ length: 7 }, (_, i) => addDays(first, i))).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
  });
  it('monthGrid : 35 ou 42 jours, lundi → dimanche', () => {
    const june = monthGrid('2026-06-08');
    expect(june[0]).toBe('2026-06-01');
    expect(june).toHaveLength(35);
    expect(monthGrid('2026-11-06')[0]).toBe('2026-10-26');
    expect(monthGrid('2026-11-06')).toHaveLength(42);
    expect(monthGrid('2027-02-10')).toHaveLength(35); // février 2027 tient en 4 semaines exactes
  });
  it('rangeOf', () => {
    expect(rangeOf('list', '2026-11-06')).toEqual({ first: '2026-11-06', last: '2026-12-05' });
    expect(rangeOf('month', '2026-11-06')).toEqual({ first: '2026-10-26', last: '2026-12-06' });
  });
  it('utcBounds : minuits locaux en Z', () => {
    expect(utcBounds('2026-10-26', '2026-11-01')).toEqual({ after: '2026-10-25T23:00:00Z', before: '2026-11-01T23:00:00Z' });
    expect(utcBounds('2026-10-19', '2026-10-25')).toEqual({ after: '2026-10-18T22:00:00Z', before: '2026-10-25T23:00:00Z' });
  });
  it('localDay', () => expect(localDay('2026-11-24T23:30:00Z')).toBe('2026-11-25'));
  it('daysCovered : journée entière d\'un agenda new-yorkais, jours flottants', () =>
    expect(daysCovered(occ({ start: '2026-12-03T00:00:00', duration: 'P3D', showWithoutTime: true, utcStart: '2026-12-03T05:00:00Z', utcEnd: '2026-12-06T05:00:00Z' })))
      .toEqual(['2026-12-03', '2026-12-04', '2026-12-05']));
  it('daysCovered : horaire de 22 h à 1 h sur 2 jours, fin à minuit exclue', () => {
    expect(daysCovered(occ({ start: '2026-11-24T22:00:00', utcStart: '2026-11-24T21:00:00Z', utcEnd: '2026-11-25T00:00:00Z' }))).toEqual(['2026-11-24', '2026-11-25']);
    expect(daysCovered(occ({ start: '2026-11-24T22:00:00', utcStart: '2026-11-24T21:00:00Z', utcEnd: '2026-11-24T23:00:00Z' }))).toEqual(['2026-11-24']);
    expect(daysCovered(occ({ start: '2026-11-24T22:00:00', utcStart: '2026-11-24T21:00:00Z', utcEnd: '2026-11-24T21:00:00Z' }))).toEqual(['2026-11-24']);
  });
});
