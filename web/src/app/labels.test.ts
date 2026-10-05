import { describe, expect, it } from 'vitest';
import type { Mailbox } from '../jmap/mail';
import { colorFor, PALETTE } from '../ui/bits';
import { labelsOf } from './labels';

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
});
