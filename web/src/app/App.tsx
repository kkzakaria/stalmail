import { useEffect, useSyncExternalStore } from 'react';
import type { Auth } from '../jmap/auth';
import type { Client } from '../jmap/client';
import type { ContactStore } from '../jmap/contactStore';
import type { Store } from '../jmap/store';
import { rememberAccount } from './account';
import { Login } from '../ui/Login';
import { MailApp } from './MailApp';

export function App({ auth, client, store, contacts }: { auth: Auth; client: Client; store: Store; contacts: ContactStore }) {
  const authenticated = useSyncExternalStore(auth.subscribe, auth.isAuthenticated);
  // Déconnexion (manuelle, invalid_grant, autre onglet) : on oublie session et données de l'ancien compte.
  useEffect(() => {
    if (!authenticated) {
      client.reset();
      store.reset();
      contacts.reset();
      rememberAccount(null);
    }
  }, [authenticated, client, store, contacts]);
  return authenticated ? <MailApp client={client} store={store} contacts={contacts} onLogout={auth.logout} /> : <Login auth={auth} />;
}
