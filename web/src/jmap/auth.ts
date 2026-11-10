// Authentification OAuth (spec §5) : /api/auth + PKCE (contrat Stalwart 1.0 : `query` OAuth, `state`, code lu dans
// `location`), échange du code, renouvellement proactif. Le refresh token change à chaque renouvellement ;
// Stalwart tolère un token en retard d'une génération, mais un token de deux générations en retard révoque toute
// la session : d'où la relecture de `storage` avant chaque refresh (ne pas la garder en mémoire).
export const CLIENT_ID = 'stalmail-web';
export const REFRESH_KEY = 'stalmail.refresh';
const SCOPES = 'urn:ietf:params:oauth:scope:mail urn:ietf:params:oauth:scope:contacts urn:ietf:params:oauth:scope:calendars';
const RETRY_MS = 30_000;
const MAX_TIMER_MS = 2 ** 31 - 1;

export type LoginResult =
  | { kind: 'ok' }
  | { kind: 'mfa'; submit: (code: string) => Promise<LoginResult> }
  | { kind: 'invalid' }
  | { kind: 'rate-limited' }
  | { kind: 'error'; message: string };

export interface AuthDeps {
  origin: string;
  fetch?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export type Auth = ReturnType<typeof createAuth>;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

export function createAuth(deps: AuthDeps) {
  const http = deps.fetch ?? fetch.bind(globalThis);
  const storage = deps.storage ?? localStorage;
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const redirectUri = deps.origin;
  let access: { token: string; expiresAt: number } | null = null;
  let timer: unknown = null;
  let refreshing: Promise<boolean> | null = null;
  let generation = 0; // incrémentée par clearSession : une réponse d'une génération révolue est ignorée
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function schedule(ms: number) {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => void refresh(), Math.max(0, ms));
  }

  function clearSession(onlyIfToken?: string) {
    generation++;
    if (timer !== null) clearTimer(timer);
    timer = null;
    access = null;
    // après un refus, ne pas effacer un token qu'un autre onglet vient d'écrire
    if (onlyIfToken === undefined || storage.getItem(REFRESH_KEY) === onlyIfToken) storage.removeItem(REFRESH_KEY);
    emit();
  }

  async function tokenRequest(params: Record<string, string>): Promise<'ok' | 'denied' | 'error' | 'stale'> {
    const gen = generation;
    let res: Response;
    try {
      res = await http(`${deps.origin}/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
      });
    } catch {
      return gen !== generation ? 'stale' : 'error';
    }
    const body = await res.json().catch(() => ({}));
    if (gen !== generation) return 'stale';
    // seuls 400/401 sont un refus ; 429, 408, 404 (proxy en mise à jour)… sont transitoires
    if (!res.ok || typeof body.access_token !== 'string') return res.status === 400 || res.status === 401 ? 'denied' : 'error';
    const ttl = Number.isFinite(body.expires_in) && body.expires_in > 0 ? body.expires_in : 3600;
    access = { token: body.access_token, expiresAt: now() + ttl * 1000 };
    if (typeof body.refresh_token === 'string') storage.setItem(REFRESH_KEY, body.refresh_token);
    schedule(Math.min(Math.max(ttl - 60, ttl / 2) * 1000, MAX_TIMER_MS));
    emit();
    return 'ok';
  }

  function refresh(): Promise<boolean> {
    refreshing ??= (async () => {
      const stored = storage.getItem(REFRESH_KEY); // relu à chaque fois : un autre onglet a pu le changer
      if (!stored) {
        if (access) clearSession();
        return false;
      }
      const r = await tokenRequest({ grant_type: 'refresh_token', refresh_token: stored });
      if (r === 'denied') clearSession(stored);
      if (r === 'error') schedule(RETRY_MS);
      return r === 'ok';
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function login(email: string, password: string): Promise<LoginResult> {
    const { verifier, challenge } = await pkcePair();
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const query = new URLSearchParams({
      client_id: CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', state,
      code_challenge: challenge, code_challenge_method: 'S256', scope: SCOPES,
    }).toString();
    let secret: string | null = password; // libéré dès que le code est obtenu (spec §5.5)
    const attempt = async (mfaToken?: string): Promise<LoginResult> => {
      if (secret === null) return { kind: 'error', message: 'expired' };
      let res: Response;
      try {
        res = await http(`${deps.origin}/api/auth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'authCode', accountName: email, accountSecret: secret, mfaToken, query, consent: true,
          }),
        });
      } catch {
        return { kind: 'error', message: 'network' };
      }
      if (res.status === 429) return { kind: 'rate-limited' };
      const body = await res.json().catch(() => ({}));
      switch (body.type) {
        case 'mfaRequired':
          return { kind: 'mfa', submit: (code) => attempt(code) };
        case 'failure':
          return { kind: 'invalid' };
        case 'authenticated': {
          secret = null;
          let loc: URL;
          try {
            loc = new URL(body.location);
          } catch {
            return { kind: 'error', message: 'location' };
          }
          const code = loc.searchParams.get('code');
          const ru = new URL(redirectUri);
          if (loc.origin !== ru.origin || loc.pathname !== ru.pathname || loc.searchParams.get('state') !== state || !code)
            return { kind: 'error', message: 'location' };
          const r = await tokenRequest({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
          return r === 'ok' ? { kind: 'ok' } : { kind: 'error', message: r };
        }
        case 'redirect': // refus côté Stalwart (invalid_scope, access_denied…) : le motif est dans `location`
          try {
            return { kind: 'error', message: new URL(body.location, redirectUri).searchParams.get('error') ?? 'redirect' };
          } catch {
            return { kind: 'error', message: 'location' };
          }
        case 'expired': // mot de passe du compte expiré (Stalwart)
          return { kind: 'error', message: 'password-expired' };
        case 'consentRequired':
          return { kind: 'error', message: body.type };
        default:
          return { kind: 'error', message: `HTTP ${res.status}` };
      }
    };
    return attempt();
  }

  return {
    login,
    async getAccessToken(): Promise<string | null> {
      if (access && access.expiresAt - now() > 30_000) return access.token;
      return (await refresh()) ? (access?.token ?? null) : null;
    },
    handleUnauthorized(): Promise<boolean> {
      if (access) access.expiresAt = 0; // forcer le renouvellement sans se déconnecter si le réseau échoue
      return refresh();
    },
    logout: () => clearSession(),
    isAuthenticated: () => access !== null,
    hasStoredSession: () => storage.getItem(REFRESH_KEY) !== null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onStorage(key: string | null, newValue: string | null) {
      if (key !== REFRESH_KEY && key !== null) return;
      if (newValue === null && access) clearSession();
      else emit(); // hasStoredSession a pu changer (page de connexion, session stockée effacée ou écrite ailleurs)
    },
  };
}
