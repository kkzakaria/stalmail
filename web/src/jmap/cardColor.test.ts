import { describe, expect, it } from 'vitest';
import { colorOf, colorPatch, CT_COLORS } from './cardColor';
import type { Card } from './contacts';

const card = (o: Partial<Card> = {}): Card => ({ id: 'c1', uid: 'urn:uuid:1', addressBookIds: { b: true }, ...o });

describe('couleur des contacts (vCard.properties)', () => {
  it('sans couleur : stable pour un même uid, prise dans la palette', () => {
    expect(colorOf(card())).toBe(colorOf(card({ id: 'autre' })));
    expect(CT_COLORS).toContain(colorOf(card()));
  });

  it('lit x-stalmail-color', () => {
    expect(colorOf(card({ vCard: { properties: [['x-stalmail-color', {}, 'unknown', '#123456']] } }))).toBe('#123456');
  });

  it('colorPatch remplace la couleur et garde une entrée étrangère', () => {
    const c = card({ vCard: { properties: [['x-autre', {}, 'text', 'garde'], ['x-stalmail-color', {}, 'unknown', '#000000']] } });
    expect(colorPatch(c, '#abcdef')).toEqual({
      vCard: { properties: [['x-autre', {}, 'text', 'garde'], ['x-stalmail-color', {}, 'unknown', '#abcdef']] },
    });
  });
});
