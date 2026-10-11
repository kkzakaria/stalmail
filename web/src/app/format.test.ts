import { describe, expect, it } from 'vitest';
import { formatSize, headDate, isoDay, listDate } from './format';

describe('listDate', () => {
  const now = new Date(2026, 9, 2, 18, 0);
  it('aujourd\'hui : heure', () => expect(listDate(new Date(2026, 9, 2, 9, 5).toISOString(), now)).toBe('09:05'));
  it('cette année : jour et mois', () => expect(listDate(new Date(2026, 5, 8, 12).toISOString(), now)).toBe('8 juin'));
  it('année précédente : date courte', () => expect(listDate(new Date(2025, 5, 8, 12).toISOString(), now)).toBe('08/06/2025'));
});

describe('isoDay / formatSize', () => {
  it('jour local au format YYYY-MM-DD', () => expect(isoDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'));
  it.each([[512, '512 o'], [2048, '2 Ko'], [1_572_864, '1,5 Mo']])('%d → %s', (n, s) => expect(formatSize(n)).toBe(s));
});

describe('headDate (en-tête de message sur téléphone)', () => {
  const now = new Date('2026-10-09T15:00:00');
  it('même jour : heure seule', () => expect(headDate('2026-10-09T09:38:00', now)).toBe('09:38'));
  it('même année : jour, mois court et heure', () => expect(headDate('2026-10-08T09:38:00', now)).toMatch(/^8 oct\.?,? 09:38$/));
  it('autre année : date courte', () => expect(headDate('2025-10-09T09:38:00', now)).toBe('09/10/2025'));
});
