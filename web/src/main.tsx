import { createRoot } from 'react-dom/client';
import { restoreAccount } from './app/account';
import { App } from './app/App';
import { createAuth } from './jmap/auth';
import { createClient } from './jmap/client';
import { createCalendarStore } from './jmap/calendarStore';
import { createContactStore } from './jmap/contactStore';
import { createStore } from './jmap/store';
import { applyAppearance, getPrefs } from './app/prefs';
import { applyTheme, getTheme } from './app/theme';
// Polices auto-hébergées (spec §7 Vie privée) : fichiers woff2 copiés dans dist/, sous-ensembles chargés à la demande.
import '@fontsource-variable/onest';
import '@fontsource-variable/inter-tight';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/newsreader/wght-italic.css'; // vraie italique (sinon italique synthétique)
import '@fontsource-variable/geist-mono';
import './mail.css';

const origin = window.location.origin;
const auth = createAuth({ origin });
const client = createClient({ origin, auth });
const store = createStore(client);
const contacts = createContactStore(client);
const calendar = createCalendarStore(client);
restoreAccount(client);
window.addEventListener('storage', (e) => auth.onStorage(e.key, e.newValue));

applyTheme(getTheme()); // avant l'attente : pas de thème erroné pendant le renouvellement
applyAppearance(getPrefs());

// Session existante : on renouvelle avant le premier rendu (pas d'écran de connexion fugace).
// Borné à 3 s : si le serveur ne répond pas, on rend quand même (auth.subscribe re-rendra à la fin du renouvellement).
if (auth.hasStoredSession()) await Promise.race([auth.getAccessToken(), new Promise((r) => setTimeout(r, 3000))]);
createRoot(document.getElementById('root')!).render(<App auth={auth} client={client} store={store} contacts={contacts} calendar={calendar} />);
