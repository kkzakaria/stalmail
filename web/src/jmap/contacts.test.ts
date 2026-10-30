import { describe, expect, it } from 'vitest';
import { emailsOf, fullName, isFavorite, isGroup, membersOf, newUid, norm, FAVORITE, type Card } from './contacts';

const card = (uid: string, extra: Partial<Card> = {}): Card => ({ id: uid, uid, addressBookIds: { a: true }, ...extra });

describe('contacts', () => {
  it('norm : sans diacritiques, minuscules', () => expect(norm('Amélie')).toBe('amelie'));
  it('fullName : composants, repli sur le premier e-mail', () => {
    expect(fullName({ uid: 'u', name: { components: [{ kind: 'given', value: 'Amélie' }, { kind: 'surname', value: 'Roux' }] } })).toBe('Amélie Roux');
    expect(fullName({ uid: 'u', name: { full: 'A B' } })).toBe('A B');
    expect(fullName({ uid: 'u', emails: { e: { address: 'x@a.fr' } } })).toBe('x@a.fr');
  });
  it('emailsOf met en minuscules', () => expect(emailsOf({ uid: 'u', emails: { a: { address: 'A@B.fr' }, b: { address: 'c@d.fr' } } })).toEqual(['a@b.fr', 'c@d.fr']));
  it('groupes et favoris', () => {
    expect(isGroup({ uid: 'u', kind: 'group' })).toBe(true);
    expect(isFavorite({ uid: 'u', keywords: { [FAVORITE]: true } })).toBe(true);
    expect(isFavorite({ uid: 'u' })).toBe(false);
  });
  it('membersOf ignore un uid inconnu', () => {
    const a = card('u1');
    const g = card('g', { kind: 'group', members: { u1: true, inconnu: true } });
    expect(membersOf(g, [a, g])).toEqual([a]);
  });
  it('newUid', () => expect(newUid().startsWith('urn:uuid:')).toBe(true));
});
