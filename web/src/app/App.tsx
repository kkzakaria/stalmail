import { useSyncExternalStore } from 'react';
import type { Auth } from '../jmap/auth';
import type { Client } from '../jmap/client';
import type { Store } from '../jmap/store';
import { Inbox } from '../ui/Inbox';
import { Login } from '../ui/Login';

export function App({ auth, client, store }: { auth: Auth; client: Client; store: Store }) {
  const authenticated = useSyncExternalStore(auth.subscribe, auth.isAuthenticated);
  return authenticated ? <Inbox store={store} client={client} onLogout={auth.logout} /> : <Login auth={auth} />;
}
