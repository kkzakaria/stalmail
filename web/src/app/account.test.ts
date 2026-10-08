// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { rememberAccount, restoreAccount } from './account';

describe('compte actif de l’onglet', () => {
  it('retenu, repris au rechargement, oublié à la déconnexion', () => {
    const chosen: string[] = [];
    const client = { setAccount: (id: string) => void chosen.push(id) };
    restoreAccount(client);
    expect(chosen).toEqual([]); // rien de retenu : compte principal
    rememberAccount('grp');
    restoreAccount(client);
    expect(chosen).toEqual(['grp']);
    rememberAccount(null);
    restoreAccount(client);
    expect(chosen).toEqual(['grp']);
    expect(sessionStorage.getItem('stalmail.account')).toBeNull();
  });
});
