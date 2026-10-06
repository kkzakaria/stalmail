// Compte actif de cet onglet (sessionStorage) : repris au rechargement, oublié à la déconnexion.
import type { Client } from '../jmap/client';

const KEY = 'stalmail.account';

export function restoreAccount(client: Pick<Client, 'setAccount'>) {
  try {
    const id = sessionStorage.getItem(KEY);
    if (id) client.setAccount(id);
  } catch {
    // stockage indisponible : compte principal
  }
}

export function rememberAccount(id: string | null) {
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {
    // stockage indisponible : compte gardé jusqu'au rechargement
  }
}
