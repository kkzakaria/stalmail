// Authentification OAuth (spec §5) : /api/auth + PKCE, échange du code, renouvellement proactif.
// Stalwart n'émet un nouveau refresh token que dans les 4 derniers jours de validité de l'ancien
// (OidcProvider.refreshTokenRenewal) : on garde l'ancien tant qu'aucun nouveau n'est fourni.
export const CLIENT_ID = 'stalmail-web';
export const REFRESH_KEY = 'stalmail.refresh';
const RETRY_MS = 30_000;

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
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function schedule(ms: number) {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => void refresh(), Math.max(0, ms));
  }

  function clearSession() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    access = null;
    storage.removeItem(REFRESH_KEY);
    emit();
  }

  async function tokenRequest(params: Record<string, string>): Promise<'ok' | 'denied' | 'error'> {
    let res: Response;
    try {
      res = await http(`${deps.origin}/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
      });
    } catch {
      return 'error';
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || typeof body.access_token !== 'string') return res.status >= 400 && res.status < 500 ? 'denied' : 'error';
    access = { token: body.access_token, expiresAt: now() + body.expires_in * 1000 };
    if (typeof body.refresh_token === 'string') storage.setItem(REFRESH_KEY, body.refresh_token);
    schedule((body.expires_in - 60) * 1000);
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
      if (r === 'denied') clearSession();
      if (r === 'error') schedule(RETRY_MS);
      return r === 'ok';
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function login(email: string, password: string): Promise<LoginResult> {
    const { verifier, challenge } = await pkcePair();
    const attempt = async (mfaToken?: string): Promise<LoginResult> => {
      let res: Response;
      try {
        res = await http(`${deps.origin}/api/auth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'authCode', accountName: email, accountSecret: password, mfaToken,
            clientId: CLIENT_ID, redirectUri, codeChallenge: challenge, codeChallengeMethod: 'S256',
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
          const r = await tokenRequest({ grant_type: 'authorization_code', code: body.client_code, code_verifier: verifier, redirect_uri: redirectUri });
          return r === 'ok' ? { kind: 'ok' } : { kind: 'error', message: r };
        }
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
      return (await refresh()) ? access!.token : null;
    },
    handleUnauthorized(): Promise<boolean> {
      access = null;
      return refresh();
    },
    logout: clearSession,
    isAuthenticated: () => access !== null,
    hasStoredSession: () => storage.getItem(REFRESH_KEY) !== null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onStorage(key: string | null, newValue: string | null) {
      if ((key === REFRESH_KEY || key === null) && newValue === null && access) clearSession();
    },
  };
}
