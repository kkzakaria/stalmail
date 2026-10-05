import { describe, expect, it } from 'vitest';
import { toastFor, viewActions } from './actions';

describe('actions selon le dossier (écart n° 6)', () => {
  it('réception : archiver, supprimer, spam', () =>
    expect(viewActions({ name: 'folder', folder: 'inbox' })).toMatchObject({ primary: { a: { type: 'archive' } }, del: { a: { type: 'trash' } }, spam: { a: { type: 'spam' } } }));
  it('archivés, indésirables, corbeille : retour à la réception ; corbeille : suppression définitive', () => {
    expect(viewActions({ name: 'folder', folder: 'archive' }).primary).toMatchObject({ a: { type: 'inbox' }, label: 'Déplacer vers la réception' });
    expect(viewActions({ name: 'folder', folder: 'junk' })).toMatchObject({ primary: { label: 'Ce n’est pas un spam' }, spam: null });
    expect(viewActions({ name: 'folder', folder: 'trash' })).toMatchObject({ primary: { label: 'Restaurer' }, del: { a: { type: 'destroy' } }, spam: null });
  });
  it('messages de toast', () => {
    expect(toastFor({ type: 'archive' }, 1, [])).toBe('Conversation archivée');
    expect(toastFor({ type: 'trash' }, 3, [])).toBe('3 conversations supprimées');
    expect(toastFor({ type: 'label', id: 'l', on: true }, 1, [{ id: 'l', name: 'Projets', color: '#000' }])).toBe('Étiquette « Projets » mise à jour');
    expect(toastFor({ type: 'seen', on: true }, 1, [])).toBeNull();
  });
});
