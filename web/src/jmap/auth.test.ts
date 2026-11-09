import { describe, expect, it } from 'vitest';
import { createAuth, pkcePair, REFRESH_KEY } from './auth';

type Reply = { status?: number; json: unknown };
function fakeServer(routes: Record<string, (body: Record<string, string>) => Reply>) {
  const calls: { path: string; body: Record<string, string> }[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const raw = init?.body;
    const body = raw instanceof URLSearchParams ? Object.fromEntries(raw) : JSON.parse(String(raw));
    calls.push({ path, body });
    const r = routes[path](body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}
function memoryStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), map: m };
}
function timers() {
  const pending: { fn: () => void; ms: number }[] = [];
  const cleared = new Set<unknown>();
  return {
    pending,
    live: () => pending.map((_, i) => i).filter((i) => !cleared.has(i)),
    setTimer: (fn: () => void, ms: number) => (pending.push({ fn, ms }), pending.length - 1),
    clearTimer: (h: unknown) => void cleared.add(h),
  };
}
const ORIGIN = 'https://mail.a.fr:8444';
// Réponse 1.0 : le code revient dans `location`, avec le state envoyé dans `query`.
const authed = (code: string) => (b: Record<string, string>) => ({
  json: { type: 'authenticated', location: `${ORIGIN}?code=${code}&state=${new URLSearchParams(b.query).get('state')}&iss=x` },
});
const token = (extra: Record<string, unknown> = {}) => ({ json: { access_token: 'AT1', token_type: 'Bearer', expires_in: 3600, ...extra } });

describe('pkcePair', () => {
  it('produit un challenge S256 du verifier, en base64url', async () => {
    const { verifier, challenge } = await pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    expect(challenge).toBe(Buffer.from(digest).toString('base64url'));
  });
});

describe('login', () => {
  it('échange le code avec le même PKCE et stocke le refresh token', async () => {
    const s = fakeServer({
      '/api/auth': (b) => (authed('C1')(b)),
      '/auth/token': () => token({ refresh_token: 'RT1' }),
    });
    const storage = memoryStorage();
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    expect(await auth.login('alice@a.fr', 'pw')).toEqual({ kind: 'ok' });
    const [a, tk] = s.calls;
    expect(a.body).toMatchObject({ type: 'authCode', accountName: 'alice@a.fr', accountSecret: 'pw', consent: true });
    const q = new URLSearchParams(a.body.query);
    expect(Object.fromEntries(q)).toMatchObject({
      client_id: 'stalmail-web', redirect_uri: ORIGIN, response_type: 'code', code_challenge_method: 'S256',
      scope: 'urn:ietf:params:oauth:scope:mail urn:ietf:params:oauth:scope:contacts urn:ietf:params:oauth:scope:calendars',
    });
    expect(q.get('state')).toMatch(/.+/);
    expect(tk.body).toMatchObject({ grant_type: 'authorization_code', code: 'C1', client_id: 'stalmail-web', redirect_uri: ORIGIN });
    const expected = Buffer.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tk.body.code_verifier)))).toString('base64url');
    expect(q.get('code_challenge')).toBe(expected);
    expect(storage.map.get(REFRESH_KEY)).toBe('RT1');
    expect(await auth.getAccessToken()).toBe('AT1');
    expect([...storage.map.values()].join()).not.toContain('pw');
  });

  it('demande le code TOTP puis le transmet comme mfaToken', async () => {
    let step = 0;
    const s = fakeServer({
      '/api/auth': (b) => (step++ === 0 ? { json: { type: 'mfaRequired' } } : b.mfaToken === '123456' ? authed('C2')(b) : { json: { type: 'failure' } }),
      '/auth/token': () => token({ refresh_token: 'RT2' }),
    });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage(), ...timers() });
    const r = await auth.login('totp@a.fr', 'pw');
    expect(r.kind).toBe('mfa');
    if (r.kind !== 'mfa') return;
    expect(await r.submit('123456')).toEqual({ kind: 'ok' });
    expect(s.calls[1].body).toMatchObject({ mfaToken: '123456', accountSecret: 'pw' });
  });

  it('distingue identifiants invalides et trop de tentatives', async () => {
    const invalid = fakeServer({ '/api/auth': () => ({ json: { type: 'failure' } }) });
    const limited = fakeServer({ '/api/auth': () => ({ status: 429, json: {} }) });
    expect(await createAuth({ origin: ORIGIN, fetch: invalid.fetch, storage: memoryStorage(), ...timers() }).login('a', 'b')).toEqual({ kind: 'invalid' });
    expect(await createAuth({ origin: ORIGIN, fetch: limited.fetch, storage: memoryStorage(), ...timers() }).login('a', 'b')).toEqual({ kind: 'rate-limited' });
  });
});

describe('renouvellement', () => {
  it('programme le renouvellement à expires_in − 60 s et conserve le refresh token absent de la réponse', async () => {
    const tm = timers();
    const s = fakeServer({
      '/api/auth': (b) => (authed('C')(b)),
      '/auth/token': (b) => (b.grant_type === 'authorization_code' ? token({ refresh_token: 'RT1' }) : { json: { access_token: 'AT2', expires_in: 3600 } }),
    });
    const storage = memoryStorage();
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...tm });
    await auth.login('a', 'b');
    expect(tm.pending.at(-1)!.ms).toBe(3540_000);
    tm.pending.at(-1)!.fn();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.calls.at(-1)!.body).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'RT1', client_id: 'stalmail-web' });
    expect(await auth.getAccessToken()).toBe('AT2');
    expect(storage.map.get(REFRESH_KEY)).toBe('RT1');
  });

  it('remplace le refresh token quand Stalwart en émet un nouveau (rotation des 4 derniers jours)', async () => {
    const s = fakeServer({ '/auth/token': () => token({ refresh_token: 'RT-NEW' }) });
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT-OLD' });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    expect(await auth.getAccessToken()).toBe('AT1');
    expect(storage.map.get(REFRESH_KEY)).toBe('RT-NEW');
  });

  it('relit le refresh token stocké avant chaque renouvellement (un autre onglet a pu le changer)', async () => {
    const s = fakeServer({ '/auth/token': () => token() });
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT-A' });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    storage.setItem(REFRESH_KEY, 'RT-B');
    await auth.getAccessToken();
    expect(s.calls[0].body.refresh_token).toBe('RT-B');
  });

  it('invalid_grant efface la session et prévient les abonnés', async () => {
    const s = fakeServer({ '/auth/token': () => ({ status: 400, json: { error: 'invalid_grant' } }) });
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    let notified = 0;
    auth.subscribe(() => notified++);
    expect(await auth.getAccessToken()).toBeNull();
    expect(storage.map.has(REFRESH_KEY)).toBe(false);
    expect(notified).toBeGreaterThan(0);
  });

  it('une erreur réseau garde la session et réessaie 30 s plus tard', async () => {
    const tm = timers();
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const failing = (async () => { throw new TypeError('network'); }) as unknown as typeof fetch;
    const auth = createAuth({ origin: ORIGIN, fetch: failing, storage, ...tm });
    expect(await auth.getAccessToken()).toBeNull();
    expect(storage.map.get(REFRESH_KEY)).toBe('RT');
    expect(tm.pending.at(-1)!.ms).toBe(30_000);
  });

  it('des renouvellements simultanés ne font qu’une requête', async () => {
    const s = fakeServer({ '/auth/token': () => token() });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...timers() });
    await Promise.all([auth.getAccessToken(), auth.getAccessToken(), auth.handleUnauthorized()]);
    expect(s.calls).toHaveLength(1);
  });
});

describe('session et onglets', () => {
  it('une déconnexion dans un autre onglet déconnecte celui-ci', async () => {
    const s = fakeServer({ '/auth/token': () => token() });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...timers() });
    await auth.getAccessToken();
    expect(auth.isAuthenticated()).toBe(true);
    auth.onStorage(REFRESH_KEY, null);
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('page de connexion (sans jeton) : la session effacée par un autre onglet prévient les abonnés', () => {
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const auth = createAuth({ origin: ORIGIN, fetch: fakeServer({}).fetch, storage, ...timers() });
    let notified = 0;
    auth.subscribe(() => notified++);
    storage.map.delete(REFRESH_KEY); // écrit par l'autre onglet
    auth.onStorage(REFRESH_KEY, null);
    expect(notified).toBe(1);
    expect(auth.hasStoredSession()).toBe(false);
    auth.onStorage('autre.cle', null);
    expect(notified).toBe(1);
  });

  it('un renouvellement dans un autre onglet garde celui-ci connecté', async () => {
    const s = fakeServer({ '/auth/token': () => token() });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...timers() });
    await auth.getAccessToken();
    auth.onStorage(REFRESH_KEY, 'new-token');
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('logout efface le refresh token', async () => {
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const auth = createAuth({ origin: ORIGIN, fetch: fakeServer({}).fetch, storage, ...timers() });
    expect(auth.hasStoredSession()).toBe(true);
    auth.logout();
    expect(auth.hasStoredSession()).toBe(false);
  });
});

function gated(reply: () => Response) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const fetch = (async () => { await gate; return reply(); }) as unknown as typeof globalThis.fetch;
  return { fetch, release };
}

describe('correctifs de revue', () => {
  it('logout pendant un renouvellement en cours ne ressuscite pas la session', async () => {
    const tm = timers();
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const g = gated(() => new Response(JSON.stringify({ access_token: 'AT', expires_in: 3600, refresh_token: 'RT-X' })));
    const auth = createAuth({ origin: ORIGIN, fetch: g.fetch, storage, ...tm });
    const p = auth.getAccessToken();
    auth.logout();
    g.release();
    expect(await p).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
    expect(storage.map.has(REFRESH_KEY)).toBe(false);
    expect(tm.live()).toEqual([]);
  });

  it.each([429, 408, 404, 503])('HTTP %i sur /auth/token garde la session et réessaie 30 s plus tard', async (status) => {
    const tm = timers();
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const s = fakeServer({ '/auth/token': () => ({ status, json: {} }) });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...tm });
    expect(await auth.getAccessToken()).toBeNull();
    expect(storage.map.get(REFRESH_KEY)).toBe('RT');
    expect(tm.pending.at(-1)!.ms).toBe(30_000);
  });

  it('expires_in absent : renouvellement à 3540 s', async () => {
    const tm = timers();
    const s = fakeServer({ '/auth/token': () => ({ json: { access_token: 'A' } }) });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...tm });
    expect(await auth.getAccessToken()).toBe('A');
    expect(tm.pending.at(-1)!.ms).toBe(3540_000);
  });

  it('expires_in court (30 s) : renouvellement à 15 s, jamais 0 ms', async () => {
    const tm = timers();
    const s = fakeServer({ '/auth/token': () => token({ expires_in: 30 }) });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...tm });
    await auth.getAccessToken();
    expect(tm.pending.at(-1)!.ms).toBe(15_000);
  });

  it('expires_in énorme : délai plafonné à 2^31 − 1 ms', async () => {
    const tm = timers();
    const s = fakeServer({ '/auth/token': () => token({ expires_in: 10_000_000 }) });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...tm });
    await auth.getAccessToken();
    expect(tm.pending.at(-1)!.ms).toBe(2 ** 31 - 1);
  });

  it('le mot de passe est libéré après connexion : submit rejoué = erreur sans requête', async () => {
    let step = 0;
    const s = fakeServer({
      '/api/auth': (b) => (step++ === 0 ? { json: { type: 'mfaRequired' } } : authed('C')(b)),
      '/auth/token': () => token({ refresh_token: 'R' }),
    });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage(), ...timers() });
    const r = await auth.login('a', 'pw');
    if (r.kind !== 'mfa') throw new Error('mfa attendu');
    expect(await r.submit('1')).toEqual({ kind: 'ok' });
    const n = s.calls.length;
    expect(await r.submit('1')).toEqual({ kind: 'error', message: 'expired' });
    expect(s.calls).toHaveLength(n);
  });

  it('invalid_grant ne supprime pas un refresh token posé entre-temps par un autre onglet', async () => {
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT-OLD' });
    const g = gated(() => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    const auth = createAuth({ origin: ORIGIN, fetch: g.fetch, storage, ...timers() });
    const p = auth.getAccessToken();
    storage.setItem(REFRESH_KEY, 'RT-OTHER');
    g.release();
    expect(await p).toBeNull();
    expect(storage.map.get(REFRESH_KEY)).toBe('RT-OTHER');
  });

  it('handleUnauthorized sur erreur réseau ne déconnecte pas', async () => {
    let n = 0;
    const ok = fakeServer({ '/auth/token': () => token() }).fetch;
    const f = (async (...a: Parameters<typeof fetch>) => { if (n++ === 0) return ok(...a); throw new TypeError('network'); }) as typeof fetch;
    const auth = createAuth({ origin: ORIGIN, fetch: f, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...timers() });
    await auth.getAccessToken();
    expect(await auth.handleUnauthorized()).toBe(false);
    expect(auth.isAuthenticated()).toBe(true);
  });

  it.each([
    ['state différent', (_b: Record<string, string>) => ({ json: { type: 'authenticated', location: `${ORIGIN}?code=C&state=autre` } })],
    ['hors de redirectUri', (b: Record<string, string>) => ({ json: { type: 'authenticated', location: `https://evil.test/?code=C&state=${new URLSearchParams(b.query).get('state')}` } })],
    ['location absente', () => ({ json: { type: 'authenticated' } })],
  ])('location invalide (%s) : erreur sans appeler /auth/token', async (_n, route) => {
    const s = fakeServer({ '/api/auth': route });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage(), ...timers() });
    expect((await auth.login('a', 'b')).kind).toBe('error');
    expect(s.calls).toHaveLength(1);
  });

  it.each([
    ['redirect', { type: 'redirect', location: `${ORIGIN}?error=invalid_scope&error_description=x` }, 'invalid_scope'],
    ['redirect mal formé', { type: 'redirect', location: 'http://[' }, 'location'],
    ['consentRequired', { type: 'consentRequired', token: 't' }, 'consentRequired'],
    ['expired', { type: 'expired' }, 'password-expired'],
  ])('réponse %s : erreur', async (_n, json, message) => {
    const s = fakeServer({ '/api/auth': () => ({ json }) });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage(), ...timers() });
    expect(await auth.login('a', 'b')).toEqual({ kind: 'error', message });
    expect(s.calls).toHaveLength(1);
  });

  it('HTTP 400 : erreur HTTP 400', async () => {
    const s = fakeServer({ '/api/auth': () => ({ status: 400, json: { title: 'Invalid parameters' } }) });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage(), ...timers() });
    expect(await auth.login('a', 'b')).toEqual({ kind: 'error', message: 'HTTP 400' });
  });

  it('jeton non migré (invalid_grant) : un seul appel, session effacée', async () => {
    const s = fakeServer({ '/auth/token': () => ({ status: 400, json: { error: 'invalid_grant' } }) });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'OLD' }), ...timers() });
    expect(await auth.getAccessToken()).toBeNull();
    expect(s.calls).toHaveLength(1);
    expect(auth.hasStoredSession()).toBe(false);
  });

  it('logout pendant un renouvellement qui échoue (réseau) ne laisse aucun timer', async () => {
    const tm = timers();
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    let fail!: () => void;
    const f = (() => new Promise((_, rej) => (fail = () => rej(new TypeError('network'))))) as unknown as typeof fetch;
    const auth = createAuth({ origin: ORIGIN, fetch: f, storage, ...tm });
    const p = auth.getAccessToken();
    auth.logout();
    fail();
    expect(await p).toBeNull();
    expect(tm.live()).toEqual([]);
  });

  it('un mauvais code TOTP peut être corrigé avec le même submit', async () => {
    const s = fakeServer({
      '/api/auth': (b) => (b.mfaToken === undefined ? { json: { type: 'mfaRequired' } } : b.mfaToken === '123456' ? authed('C')(b) : { json: { type: 'failure' } }),
      '/auth/token': () => token({ refresh_token: 'R' }),
    });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage(), ...timers() });
    const r = await auth.login('a', 'pw');
    if (r.kind !== 'mfa') throw new Error('mfa attendu');
    expect(await r.submit('000000')).toEqual({ kind: 'invalid' });
    expect(await r.submit('123456')).toEqual({ kind: 'ok' });
    expect(s.calls[2].body).toMatchObject({ accountSecret: 'pw' });
  });
});
