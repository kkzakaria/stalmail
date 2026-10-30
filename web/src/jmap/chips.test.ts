import { describe, expect, it } from 'vitest';
import { joinChips, splitRecipients } from './chips';

describe('chips', () => {
  it('splitRecipients : virgule et point-virgule hors guillemets', () => {
    expect(splitRecipients('"Roux, A" <a@x.fr>; b@y.fr')).toEqual(['"Roux, A" <a@x.fr>', 'b@y.fr']);
    expect(splitRecipients('a@x.fr, ')).toEqual(['a@x.fr', '']); // la dernière partie est le texte en cours
  });
  it('joinChips', () => {
    expect(joinChips(['a@x.fr'], 'bo')).toBe('a@x.fr, bo');
    expect(joinChips(['a@x.fr', 'b@y.fr'], '')).toBe('a@x.fr, b@y.fr');
    expect(joinChips([], 'bo')).toBe('bo');
  });
});
