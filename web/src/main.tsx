import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createAuth } from './jmap/auth';
import { createClient } from './jmap/client';
import { createStore } from './jmap/store';
import './mail.css';

const origin = window.location.origin;
const auth = createAuth({ origin });
const client = createClient({ origin, auth });
const store = createStore(client);
window.addEventListener('storage', (e) => auth.onStorage(e.key, e.newValue));

// Session existante : on renouvelle avant le premier rendu (pas d'écran de connexion fugace).
if (auth.hasStoredSession()) await auth.getAccessToken();
createRoot(document.getElementById('root')!).render(<App auth={auth} client={client} store={store} />);
