import { useEffect, useSyncExternalStore } from 'react';
import type { Auth } from '../jmap/auth';
import type { Client } from '../jmap/client';
import type { Store } from '../jmap/store';
import { rememberAccount } from './account';
import { Login } from '../ui/Login';
import { MailApp } from './MailApp';

export function App({ auth, client, store }: { auth: Auth; client: Client; store: Store }) {
  const authenticated = useSyncExternalStore(auth.subscribe, auth.isAuthenticated);
  // Déconnexion (manuelle, invalid_grant, autre onglet) : on oublie session et données de l'ancien compte.
  useEffect(() => {
    if (!authenticated) {
      client.reset();
      store.reset();
      rememberAccount(null);
    }
  }, [authenticated, client, store]);
  return authenticated ? <MailApp client={client} store={store} onLogout={auth.logout} /> : <Login auth={auth} />;
}
