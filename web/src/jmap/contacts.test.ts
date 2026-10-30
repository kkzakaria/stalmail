import { describe, expect, it } from 'vitest';
import { emailsOf, fullName, isFavorite, isGroup, memberPatch, membersOf, newUid, photoOf, photoPatch, norm, FAVORITE, type Card } from './contacts';

const card = (uid: string, extra: Partial<Card> = {}): Card => ({ id: uid, uid, addressBookIds: { a: true }, ...extra });

describe('contacts', () => {
  it('norm : sans diacritiques, minuscules', () => expect(norm('Amélie')).toBe('amelie'));
  it('fullName : composants, repli sur le premier e-mail puis le premier téléphone', () => {
    expect(fullName({ uid: 'u', name: { components: [{ kind: 'given', value: 'Amélie' }, { kind: 'surname', value: 'Roux' }] } })).toBe('Amélie Roux');
    expect(fullName({ uid: 'u', name: { full: 'A B' } })).toBe('A B');
    expect(fullName({ uid: 'u', emails: { e: { address: 'x@a.fr' } } })).toBe('x@a.fr');
    expect(fullName({ uid: 'u', phones: { p: { number: '06 01' } } })).toBe('06 01');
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
  it('memberPatch : chemins members/<uid> (échappés), map entière si members absent', () => {
    const g = card('g', { kind: 'group', members: { a: true } });
    expect(memberPatch(g, ['b', 'x/y~z'], true)).toEqual({ 'members/b': true, 'members/x~1y~0z': true });
    expect(memberPatch(g, ['a'], false)).toEqual({ 'members/a': null });
    expect(memberPatch(card('h', { kind: 'group' }), ['a', 'b'], true)).toEqual({ members: { a: true, b: true } });
    expect(memberPatch(card('h', { kind: 'group' }), ['a'], false)).toEqual({});
  });
  it('photo : data:image seulement ; remplacée sous sa clé, retirée → null', () => {
    const g = card('g', { media: { m1: { kind: 'logo', uri: 'data:image/png;base64,A' }, p: { kind: 'photo', uri: 'https://x/y.png' } } });
    expect(photoOf(g)).toBeUndefined();
    expect(photoPatch(g, 'data:image/jpeg;base64,B')).toEqual({ media: { m1: g.media!.m1, p: { kind: 'photo', uri: 'data:image/jpeg;base64,B' } } });
    expect(photoOf({ ...g, ...photoPatch(g, 'data:image/jpeg;base64,B') } as Card)).toBe('data:image/jpeg;base64,B');
    expect(photoPatch(card('h'), 'data:image/jpeg;base64,B')).toEqual({ media: { photo: { kind: 'photo', uri: 'data:image/jpeg;base64,B' } } });
    expect(photoPatch(g, null)).toEqual({ media: { m1: g.media!.m1 } });
    expect(photoPatch(card('h', { media: { p: { kind: 'photo', uri: 'data:x' } } }), null)).toEqual({ media: null });
  });
});
