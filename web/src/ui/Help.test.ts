import { describe, expect, it } from 'vitest';
import { filterHelp } from './Help';

describe('filtre de l’aide', () => {
  it('sans requête : tout ; avec requête : descriptions, touches et gestes, sans accents ni casse', () => {
    expect(filterHelp('').groups).toHaveLength(4);
    expect(filterHelp('').gestures).toHaveLength(3);
    const r = filterHelp('CORBEILLE');
    expect(r.groups.flatMap((g) => g.items.map((i) => i.desc))).toEqual(['Corbeille']);
    expect(r.gestures.map((g) => g.title)).toEqual(['Glisser vers la gauche']);
    expect(filterHelp('ecrire').groups).toHaveLength(0); // « Rédiger » : pas de synonymes
    expect(filterHelp('redig').groups[0].items[0].keys).toEqual(['C']);
    expect(filterHelp('#').groups[0].items[0].desc).toBe('Supprimer');
  });
});
