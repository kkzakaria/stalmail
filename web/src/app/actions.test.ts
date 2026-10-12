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
  it('grille par dossier : favori, épingle et étiquettes seulement là où on garde le message', () => {
    const g = (folder: 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash') => {
      const v = viewActions({ name: 'folder', folder });
      return [v.organize, v.primary?.a.type ?? null, v.del.a.type, v.spam?.a.type ?? null];
    };
    expect(g('inbox')).toEqual([true, 'archive', 'trash', 'spam']);
    expect(g('sent')).toEqual([true, null, 'trash', null]);
    expect(g('archive')).toEqual([true, 'inbox', 'trash', 'spam']);
    expect(g('drafts')).toEqual([false, null, 'destroy', null]);
    expect(g('junk')).toEqual([false, 'inbox', 'trash', null]);
    expect(g('trash')).toEqual([false, 'inbox', 'destroy', null]);
    expect(viewActions({ name: 'folder', folder: 'drafts' }).del.label).toBe('Supprimer le brouillon');
    expect(viewActions({ name: 'search', q: 'x' })).toMatchObject({ organize: true, primary: { a: { type: 'archive' } } });
    expect(viewActions({ name: 'label', id: 'l' })).toMatchObject({ organize: true, primary: { a: { type: 'archive' } } });
  });
  it('messages de toast', () => {
    expect(toastFor({ type: 'archive' }, 1, [])).toBe('Conversation archivée');
    expect(toastFor({ type: 'trash' }, 3, [])).toBe('3 conversations supprimées');
    expect(toastFor({ type: 'label', id: 'l', on: true }, 1, [{ id: 'l', name: 'Projets', color: '#000' }])).toBe('Étiquette « Projets » mise à jour');
    expect(toastFor({ type: 'seen', on: true }, 1, [])).toBeNull();
  });
});
