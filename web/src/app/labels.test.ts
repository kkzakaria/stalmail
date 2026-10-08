// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Mailbox } from '../jmap/mail';
import { colorFor, PALETTE } from '../ui/bits';
import { labelsOf, loadLabelColors, removeLabelColor, saveLabelColor } from './labels';

const mb = (id: string, role: string | null, name: string): Mailbox => ({ id, name, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });

describe('étiquettes (spec §6 : boîtes sans rôle, couleur hash(nom) + surcharge locale)', () => {
  it('couleur stable, dans la palette', () => {
    expect(colorFor('Projets')).toBe(colorFor('Projets'));
    expect(PALETTE).toContain(colorFor('Projets'));
  });
  it('boîtes sans rôle, triées par nom, surcharge locale prioritaire', () => {
    expect(labelsOf([mb('in', 'inbox', 'Inbox'), mb('b', null, 'Zèbre'), mb('a', null, 'Achats')], { b: '#000000' })).toEqual([
      { id: 'a', name: 'Achats', color: colorFor('Achats') },
      { id: 'b', name: 'Zèbre', color: '#000000' },
    ]);
  });
  it('couleurs propres à chaque compte ; couleur d’une étiquette supprimée oubliée', () => {
    localStorage.clear();
    const mine = saveLabelColor(loadLabelColors(), 'h', '#111111');
    const group = saveLabelColor(loadLabelColors('f'), 'h', '#222222', 'f');
    expect([loadLabelColors().h, loadLabelColors('f').h]).toEqual(['#111111', '#222222']);
    expect(removeLabelColor(mine, 'h')).toEqual({});
    expect(loadLabelColors()).toEqual({});
    expect(loadLabelColors('f')).toEqual(group);
  });
});
