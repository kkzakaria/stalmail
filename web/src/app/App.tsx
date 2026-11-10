import { useEffect, useSyncExternalStore } from 'react';
import type { Auth } from '../jmap/auth';
import type { CalendarStore } from '../jmap/calendarStore';
import type { Client } from '../jmap/client';
import type { ContactStore } from '../jmap/contactStore';
import type { Store } from '../jmap/store';
import { rememberAccount } from './account';
import { forgetReminders } from './reminders';
import { Login } from '../ui/Login';
import { MailApp } from './MailApp';

export function App({ auth, client, store, contacts, calendar }: { auth: Auth; client: Client; store: Store; contacts: ContactStore; calendar: CalendarStore }) {
  const authenticated = useSyncExternalStore(auth.subscribe, auth.isAuthenticated);
  // Déconnexion (manuelle, invalid_grant, autre onglet) : on oublie session et données de l'ancien compte.
  useEffect(() => {
    if (!authenticated) {
      client.reset();
      store.reset();
      contacts.reset();
      calendar.reset();
      rememberAccount(null);
    }
  }, [authenticated, client, store, contacts, calendar]);
  // Ni jeton ni session stockée (déconnexion, invalid_grant même après l'attente de main.tsx, autre onglet, expiration) :
  // désabonnement du navigateur, index du service worker effacé. Pas pendant un renouvellement lent au chargement
  // (session encore stockée) : l'abonnement serait recréé à chaque ouverture.
  const stored = useSyncExternalStore(auth.subscribe, auth.hasStoredSession);
  useEffect(() => {
    if (!authenticated && !stored) void forgetReminders();
  }, [authenticated, stored]);
  return authenticated ? <MailApp client={client} store={store} contacts={contacts} calendar={calendar} onLogout={auth.logout} /> : <Login auth={auth} />;
}
