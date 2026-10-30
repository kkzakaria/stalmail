import { describe, expect, it } from 'vitest';
import type { Card } from './contacts';
import type { Correspondent } from './contactStore';
import { pick, suggest } from './suggest';

const card = (id: string, name: string, emails: string[], extra: Partial<Card> = {}): Card =>
  ({ id, uid: `u-${id}`, addressBookIds: { b: true }, name: { full: name }, emails: Object.fromEntries(emails.map((a, i) => [`e${i}`, { address: a }])), ...extra });
const corr = (email: string, name: string, sent: number): Correspondent => ({ email, name, sent, received: 0 });

const cards = [
  card('1', 'Amélie Roux', ['amelie@x.fr']),
  card('2', 'Thomas Amblard', ['thomas@y.fr']),
  card('3', 'Samuel Petit', ['sp@z.fr']),
];

describe('suggest', () => {
  it('préfixe de mot, sans accent, pas de sous-chaîne dans le nom', () => {
    expect(suggest('am', cards, [], []).map((s) => s.name)).toEqual(['Amélie Roux', 'Thomas Amblard']);
    expect(suggest('amelie', cards, [], []).map((s) => s.name)).toEqual(['Amélie Roux']);
    expect(suggest('', cards, [], [])).toEqual([]);
  });
  it('contact sans e-mail (téléphone seul) jamais proposé, ni comme membre de groupe', () => {
    const tel = card('9', 'Amandine Tel', [], { phones: { p: { number: '06 00' } } });
    const g = card('g', 'Amis', [], { kind: 'group', members: { 'u-9': true, 'u-1': true } });
    expect(suggest('am', [...cards, tel, g], [], []).map((s) => [s.name, s.members?.length])).toEqual([['Amélie Roux', undefined], ['Thomas Amblard', undefined], ['Amis', 1]]);
  });
  it('mots du nom découpés aussi sur - \' . @ _', () => {
    const r = suggest('paul', [card('7', 'Jean-Paul Roux', ['jp@x.fr']), card('8', "Anne d'Arc", ['ad@x.fr'])], [], []);
    expect(r.map((s) => s.name)).toEqual(['Jean-Paul Roux']);
    expect(suggest('arc', [card('8', "Anne d'Arc", ['ad@x.fr'])], [], []).map((s) => s.name)).toEqual(["Anne d'Arc"]);
  });
  it('une ligne par adresse', () => {
    const r = suggest('paul', [card('4', 'Paul', ['a@x.fr', 'b@x.fr'])], [], []);
    expect(r.map((s) => s.email)).toEqual(['a@x.fr', 'b@x.fr']);
    expect(new Set(r.map((s) => s.key)).size).toBe(2);
  });
  it('ordre : favoris, contacts, groupes, récents', () => {
    const fav = card('5', 'Zoé Am', ['zoe@x.fr'], { keywords: { favorite: true } });
    const grp = card('6', 'Amis', [], { kind: 'group', members: { 'u-1': true, 'u-3': true } });
    const r = suggest('am', [...cards, fav, grp], [corr('new@q.fr', 'Amy', 2)], []);
    expect(r.map((s) => s.kind)).toEqual(['contact', 'contact', 'contact', 'group', 'recent']);
    expect(r[0].name).toBe('Zoé Am');
    expect(r[0].favorite).toBe(true);
    expect(r[3]).toMatchObject({ email: '', name: 'Amis' });
    expect(r[3].members?.map((m) => m.email)).toEqual(['amelie@x.fr', 'sp@z.fr']);
  });
  it('groupe sans membre ayant un e-mail : ignoré ; membre sans e-mail : sauté', () => {
    const noMail = card('7', 'Vide', []);
    const g1 = card('8', 'Clients', [], { kind: 'group', members: { 'u-7': true } });
    const g2 = card('9', 'Clients2', [], { kind: 'group', members: { 'u-7': true, 'u-1': true } });
    const r = suggest('clients', [...cards, noMail, g1, g2], [], []);
    expect(r.map((s) => s.name)).toEqual(['Clients2']);
    expect(r[0].members).toHaveLength(1);
  });
  it('récents : sent>0, absents du carnet, triés par sent', () => {
    const r = suggest('a', cards.slice(0, 1), [
      corr('amelie@x.fr', 'Amélie', 9), corr('a1@q.fr', 'A1', 1), corr('a2@q.fr', 'A2', 5), corr('a3@q.fr', 'A3', 0),
    ], []);
    expect(r.filter((s) => s.kind === 'recent').map((s) => s.email)).toEqual(['a2@q.fr', 'a1@q.fr']);
  });
  it('exclude et limit', () => {
    expect(suggest('am', cards, [], ['amelie@x.fr']).map((s) => s.email)).toEqual(['thomas@y.fr']);
    expect(suggest('am', cards, [], [], 1)).toHaveLength(1);
  });

  it('pick : une adresse complète tapée n’est pas remplacée par une suggestion qui la contient', () => {
    const list = suggest('ann@ex.fr', [card('9', 'Jo Ann', ['joann@ex.fr'])], [], []);
    expect(list.map((s) => s.email)).toEqual(['joann@ex.fr']);
    expect(pick('ann@ex.fr', list, 0, false)).toBeNull();
    expect(pick('ann@ex.fr', list, 0, true)).toBe(list[0]); // choisie avec ↑/↓
    expect(pick('ann', list, 0, false)).toBe(list[0]);
    const both = suggest('ann@ex.fr', [card('9', 'Jo Ann', ['joann@ex.fr']), card('10', 'Ann', ['Ann@ex.fr'])], [], []);
    expect(pick('ANN@ex.fr', both, 0, false)?.email).toBe('ann@ex.fr');
  });
});
