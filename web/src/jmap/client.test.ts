import { describe, expect, it } from 'vitest';
import { createClient, JmapError, localize, result, type Invocation } from './client';

const ORIGIN = 'https://mail.a.fr:8444';
const SESSION = {
  apiUrl: 'https://mail.a.fr/jmap/',
  eventSourceUrl: 'https://mail.a.fr/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}',
  downloadUrl: 'https://mail.a.fr/jmap/download/{accountId}/{blobId}/{name}?accept={type}',
  uploadUrl: 'https://mail.a.fr/jmap/upload/{accountId}/',
  primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acc1' },
  username: 'alice@a.fr',
};
function authStub(tokens: (string | null)[], refreshOk = true) {
  let refreshes = 0;
  return {
    getAccessToken: async () => tokens.shift() ?? null,
    handleUnauthorized: async () => (refreshes++, refreshOk),
    refreshes: () => refreshes,
  };
}
function server(handler: (url: string, init: RequestInit) => Response) {
  const seen: { url: string; auth: string | null; body?: unknown }[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    seen.push({ url, auth: new Headers(init.headers).get('Authorization'), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return handler(url, init);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, seen };
}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

describe('localize', () => {
  it('garde chemin, gabarits et requête, et vise l’origine du webmail (avec son port)', () => {
    expect(localize(SESSION.downloadUrl, ORIGIN)).toBe('https://mail.a.fr:8444/jmap/download/{accountId}/{blobId}/{name}?accept={type}');
    expect(localize(SESSION.eventSourceUrl, ORIGIN)).toBe('https://mail.a.fr:8444/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}');
  });
});

describe('comptes partagés', () => {
  const MAIL = { 'urn:ietf:params:jmap:mail': {} };
  const SHARED = {
    ...SESSION,
    accounts: {
      acc1: { name: 'alice@a.fr', isPersonal: true, isReadOnly: false, accountCapabilities: MAIL },
      grp: { name: 'equipe@a.fr', isPersonal: false, isReadOnly: false, accountCapabilities: MAIL },
      cal: { name: 'agenda', isPersonal: false, isReadOnly: true, accountCapabilities: { 'urn:ietf:params:jmap:calendars': {} } },
    },
  };
  it('liste des comptes de courrier (compte principal d’abord) ; changer de compte change accountId des appels', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SHARED) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T', 'T']), fetch: s.fetch });
    await c.loadSession();
    expect(c.session()!.accounts).toEqual([
      { id: 'acc1', name: 'alice@a.fr', isPersonal: true },
      { id: 'grp', name: 'equipe@a.fr', isPersonal: false },
    ]);
    c.setAccount('grp');
    await c.request([['Mailbox/get', { ids: null }, 'm']]);
    const body = s.seen.at(-1)!.body as { methodCalls: Invocation[] };
    expect(body.methodCalls[0][1]).toMatchObject({ accountId: 'grp' });
    expect(c.session()!.primaryAccountId).toBe('acc1');
  });
  it('compte choisi absent de la session (accès retiré) : retour au compte principal', async () => {
    const s = server(() => json(SHARED));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: s.fetch });
    c.setAccount('disparu');
    expect((await c.loadSession()).accountId).toBe('acc1');
  });
});

describe('agenda', () => {
  const CAL = 'urn:ietf:params:jmap:calendars';
  const VAPID = 'urn:ietf:params:jmap:webpush-vapid';
  const MAIL = { 'urn:ietf:params:jmap:mail': {} };
  const WITH = {
    ...SESSION,
    capabilities: { [VAPID]: { applicationServerKey: 'BAbc' } },
    accounts: {
      acc1: { name: 'alice@a.fr', isPersonal: true, accountCapabilities: { ...MAIL, [CAL]: {} } },
      grp: { name: 'equipe@a.fr', isPersonal: false, accountCapabilities: MAIL },
    },
  };
  it('calendars et vapidKey lus dans la session ; absents : false et null', async () => {
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch: server(() => json(WITH)).fetch });
    expect(await c.loadSession()).toMatchObject({ calendars: true, vapidKey: 'BAbc' });
    const d = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(SESSION)).fetch });
    expect(await d.loadSession()).toMatchObject({ calendars: false, vapidKey: null });
  });
  it('sieve : capacité du compte principal', async () => {
    const SV = 'urn:ietf:params:jmap:sieve';
    const withSieve = { ...WITH, accounts: { ...WITH.accounts, acc1: { ...WITH.accounts.acc1, accountCapabilities: { ...MAIL, [SV]: {} } } } };
    const c = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(withSieve)).fetch });
    expect((await c.loadSession()).sieve).toBe(true);
    const d = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(WITH)).fetch });
    expect((await d.loadSession()).sieve).toBe(false);
  });
  it('calendars : compte principal et deux URN agenda même avec un compte partagé actif ; noAccount : pas d’accountId', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(WITH) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T', 'T']), fetch: s.fetch });
    await c.loadSession();
    c.setAccount('grp');
    await c.request([['CalendarEvent/get', {}, 'e']], { calendars: true });
    const b = s.seen.at(-1)!.body as { using: string[]; methodCalls: Invocation[] };
    expect(b.methodCalls[0][1]).toMatchObject({ accountId: 'acc1' });
    expect(b.using).toEqual(expect.arrayContaining([CAL, `${CAL}:parse`]));
    await c.request([['PushSubscription/get', {}, 'p']], { noAccount: true });
    expect((s.seen.at(-1)!.body as { methodCalls: Invocation[] }).methodCalls[0][1]).not.toHaveProperty('accountId');
  });
});

describe('request', () => {
  it('session sans compte mail : erreur explicite, rien en cache', async () => {
    const s = server(() => json({ ...SESSION, primaryAccounts: {} }));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: s.fetch });
    await expect(c.request([])).rejects.toMatchObject({ type: 'session' });
    expect(c.session()).toBeNull();
  });

  it('limite de requêtes simultanées (400 de Stalwart) : rejouée, une autre 400 non', async () => {
    const busy = () => json({ type: 'urn:ietf:params:jmap:error:limit', status: 400, detail: 'The request exceeds the maximum number of concurrent requests.' }, 400);
    let n = 0;
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : n++ < 2 ? busy() : json({ methodResponses: [['Identity/get', { list: [] }, 'i']] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(Array(9).fill('T')), fetch: s.fetch });
    expect(await c.request([['Identity/get', {}, 'i']])).toEqual([['Identity/get', { list: [] }, 'i']]);
    expect(n).toBe(3);
    const bad = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : json({ type: 'urn:ietf:params:jmap:error:notRequest', status: 400 }, 400)));
    const c2 = createClient({ origin: ORIGIN, auth: authStub(Array(9).fill('T')), fetch: bad.fetch });
    await expect(c2.request([['Identity/get', {}, 'i']])).rejects.toMatchObject({ type: 'http' });
    expect(bad.seen.filter((x) => x.url === `${ORIGIN}/jmap/`)).toHaveLength(1);
  });

  it('charge la session une fois, ajoute accountId et le Bearer', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : json({ methodResponses: [['Mailbox/get', { list: [] }, 'm']] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T']), fetch: s.fetch });
    await c.request([['Mailbox/get', { ids: null }, 'm']]);
    await c.request([['Mailbox/get', { ids: null }, 'm']]);
    expect(s.seen.filter((x) => x.url.endsWith('/.well-known/jmap'))).toHaveLength(1);
    const call = s.seen.find((x) => x.url === `${ORIGIN}/jmap/`)!;
    expect(call.auth).toBe('Bearer T');
    expect((call.body as { methodCalls: Invocation[] }).methodCalls[0][1]).toEqual({ accountId: 'acc1', ids: null });
    expect(c.session()!.username).toBe('alice@a.fr');
  });

  it('sur 401 : un renouvellement puis rejeu avec le nouveau token', async () => {
    let first = true;
    const s = server((url) => {
      if (url.endsWith('/.well-known/jmap')) return json(SESSION);
      if (first) { first = false; return json({}, 401); }
      return json({ methodResponses: [] });
    });
    const auth = authStub(['T1', 'T1', 'T2']);
    const c = createClient({ origin: ORIGIN, auth, fetch: s.fetch });
    await c.request([]);
    expect(auth.refreshes()).toBe(1);
    expect(s.seen.at(-1)!.auth).toBe('Bearer T2');
  });

  it('401 persistant : une seule tentative de renouvellement puis JmapError unauthenticated', async () => {
    const s = server(() => json({}, 401));
    const auth = authStub(['T', 'T', 'T', 'T']);
    const c = createClient({ origin: ORIGIN, auth, fetch: s.fetch });
    await expect(c.loadSession()).rejects.toMatchObject({ type: 'unauthenticated' });
    expect(auth.refreshes()).toBe(1);
  });

  it('pas de token : JmapError unauthenticated sans appel réseau', async () => {
    const s = server(() => json({}));
    const c = createClient({ origin: ORIGIN, auth: authStub([null]), fetch: s.fetch });
    await expect(c.loadSession()).rejects.toBeInstanceOf(JmapError);
    expect(s.seen).toHaveLength(0);
  });
});

describe('result', () => {
  it('renvoie les arguments de la réponse ou lève l’erreur JMAP', () => {
    const r: Invocation[] = [['Email/get', { list: [1] }, 'g'], ['error', { type: 'cannotCalculateChanges' }, 'c']];
    expect(result<{ list: number[] }>(r, 'g').list).toEqual([1]);
    expect(() => result(r, 'c')).toThrow(expect.objectContaining({ type: 'cannotCalculateChanges' }));
  });

  it('reset() oublie la session : la requête suivante la recharge', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T', 'T']), fetch: s.fetch });
    await c.request([]);
    c.reset();
    expect(c.session()).toBeNull();
    await c.request([]);
    expect(s.seen.filter((x) => x.url.endsWith('/.well-known/jmap'))).toHaveLength(2);
  });
});

describe('caps', () => {
  it('ajoute la capacité à using et vise le compte principal même si un compte partagé est choisi', async () => {
    const MAIL = { 'urn:ietf:params:jmap:mail': {} };
    const SHARED = { ...SESSION, accounts: { acc1: { name: 'a', isPersonal: true, accountCapabilities: MAIL }, grp: { name: 'g', accountCapabilities: MAIL } } };
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SHARED) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T']), fetch: s.fetch });
    await c.loadSession();
    c.setAccount('grp');
    await c.request([['x:BlockedSender/get', { ids: null }, 'b']], { caps: ['urn:stalwart:jmap'] });
    const body = s.seen.at(-1)!.body as { using: string[]; methodCalls: Invocation[] };
    expect(body.using).toContain('urn:stalwart:jmap');
    expect(body.methodCalls[0][1]).toMatchObject({ accountId: 'acc1' });
  });
  it('download { primary: true } : télécharge sur le compte principal', async () => {
    const MAIL = { 'urn:ietf:params:jmap:mail': {} };
    const SHARED = { ...SESSION, accounts: { acc1: { name: 'a', isPersonal: true, accountCapabilities: MAIL }, grp: { name: 'g', accountCapabilities: MAIL } } };
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SHARED) : new Response('x')));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T']), fetch: s.fetch });
    await c.loadSession();
    c.setAccount('grp');
    await c.download('B', 'script.siv', 'application/sieve', { primary: true });
    expect(s.seen.at(-1)!.url).toContain('/download/acc1/B/');
    await c.download('B', 'script.siv', 'application/sieve');
    expect(s.seen.at(-1)!.url).toContain('/download/grp/B/');
  });
});

describe('download', () => {
  it('remplit le gabarit downloadUrl (encodé) sur l’origine du webmail, avec le Bearer', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : new Response('blob!')));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch: s.fetch });
    const blob = await c.download('B 1', 'a b.pdf', 'application/pdf');
    expect(await blob.text()).toBe('blob!');
    const call = s.seen.at(-1)!;
    expect(call.url).toBe(`${ORIGIN}/jmap/download/acc1/B%201/a%20b.pdf?accept=application%2Fpdf`);
    expect(call.auth).toBe('Bearer T');
  });
});

describe('upload et session', () => {
  it('téléverse le contenu brut sur uploadUrl (origine du webmail), avec le Bearer et le type', async () => {
    let sent: { url: string; type: string | null; body: unknown } | undefined;
    const fetch = (async (url: string, init: RequestInit = {}) => {
      if (url.endsWith('/.well-known/jmap')) return json(SESSION);
      sent = { url, type: new Headers(init.headers).get('Content-Type'), body: init.body };
      return json({ accountId: 'acc1', blobId: 'B1', type: 'image/png', size: 3 });
    }) as unknown as typeof globalThis.fetch;
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch });
    const blob = new Blob(['abc'], { type: 'image/png' });
    expect(await c.upload(blob)).toMatchObject({ blobId: 'B1', type: 'image/png', size: 3 });
    expect(sent).toMatchObject({ url: `${ORIGIN}/jmap/upload/acc1/`, type: 'image/png', body: blob });
  });

  // Faux XMLHttpRequest : chaque envoi est rangé dans sent ; le test décide de sa réponse (progress, respond, fail).
  function fakeXhr() {
    const sent: FakeXhr[] = [];
    class FakeXhr {
      headers: Record<string, string> = {};
      url = '';
      body: unknown;
      status = 0;
      responseText = '';
      aborted = false;
      upload: { onprogress: ((e: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open(_m: string, url: string) { this.url = url; }
      setRequestHeader(k: string, v: string) { this.headers[k] = v; }
      send(body: unknown) { this.body = body; sent.push(this); }
      abort() { this.aborted = true; this.onabort?.(); }
      progress(loaded: number, total: number) { this.upload.onprogress?.({ loaded, total, lengthComputable: true }); }
      respond(status: number, body: unknown) { this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); }
    }
    return { sent, xhr: () => new FakeXhr() as unknown as XMLHttpRequest };
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const sessionOnly = server(() => json(SESSION)).fetch;

  it('avec onProgress : XMLHttpRequest, avancement, Bearer et type, résultat JSON', async () => {
    const x = fakeXhr();
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch: sessionOnly, xhr: x.xhr });
    const seen: [number, number][] = [];
    const blob = new Blob(['abc'], { type: 'application/pdf' });
    const p = c.upload(blob, { onProgress: (l, t) => seen.push([l, t]) });
    await tick();
    const r = x.sent[0];
    expect(r).toMatchObject({ url: `${ORIGIN}/jmap/upload/acc1/`, headers: { Authorization: 'Bearer T', 'Content-Type': 'application/pdf' }, body: blob });
    r.progress(1, 3);
    r.progress(3, 3);
    r.respond(201, { blobId: 'B1', type: 'application/pdf', size: 3 });
    expect(await p).toMatchObject({ blobId: 'B1', size: 3 });
    expect(seen).toEqual([[1, 3], [3, 3]]);
  });

  it('XHR : 401 → un renouvellement puis rejeu avec le nouveau jeton ; second 401 → unauthenticated', async () => {
    const x = fakeXhr();
    const auth = authStub(['T', 'OLD', 'NEW']);
    const c = createClient({ origin: ORIGIN, auth, fetch: sessionOnly, xhr: x.xhr });
    const p = c.upload(new Blob(['a']), { onProgress: () => {} });
    await tick();
    x.sent[0].respond(401, {});
    await tick();
    const second = x.sent[1];
    expect(second.headers).toMatchObject({ Authorization: 'Bearer NEW', 'Content-Type': 'application/octet-stream' });
    second.respond(200, { blobId: 'B2', type: 'application/octet-stream', size: 1 });
    expect((await p).blobId).toBe('B2');
    expect(auth.refreshes()).toBe(1);

    const y = fakeXhr();
    const d = createClient({ origin: ORIGIN, auth: authStub(['T', 'A', 'B']), fetch: sessionOnly, xhr: y.xhr });
    const q = d.upload(new Blob(['a']), { onProgress: () => {} });
    await tick();
    y.sent[0].respond(401, {});
    await tick();
    y.sent[1].respond(401, {});
    await expect(q).rejects.toMatchObject({ type: 'unauthenticated' });
  });

  it('XHR : erreur HTTP et erreur réseau → JmapError upload', async () => {
    const x = fakeXhr();
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T']), fetch: sessionOnly, xhr: x.xhr });
    const p = c.upload(new Blob(['a']), { onProgress: () => {} });
    await tick();
    x.sent[0].respond(413, {});
    await expect(p).rejects.toMatchObject({ type: 'upload', message: 'HTTP 413' });
    const q = c.upload(new Blob(['a']), { onProgress: () => {} });
    await tick();
    x.sent[1].onerror?.();
    await expect(q).rejects.toBeInstanceOf(JmapError);
  });

  it('XHR : signal → abort de la requête et rejet AbortError ; signal déjà levé → aucun envoi', async () => {
    const x = fakeXhr();
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T']), fetch: sessionOnly, xhr: x.xhr });
    const ctrl = new AbortController();
    const p = c.upload(new Blob(['a']), { signal: ctrl.signal });
    await tick();
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(x.sent[0].aborted).toBe(true);
    await expect(c.upload(new Blob(['a']), { signal: ctrl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(x.sent).toHaveLength(1);
  });

  it('XHR : open/send qui lève → rejet, et le signal n’est plus écouté', async () => {
    const x = fakeXhr();
    let r: ReturnType<typeof x.xhr> | undefined;
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch: sessionOnly, xhr: () => {
      r = x.xhr();
      r.send = () => { throw new Error('boom'); };
      return r;
    } });
    const ctrl = new AbortController();
    await expect(c.upload(new Blob(['a']), { signal: ctrl.signal })).rejects.toThrow('boom');
    ctrl.abort();
    expect((r as unknown as { aborted: boolean }).aborted).toBe(false);
  });

  it('maxSizeUpload lu dans les capacités, 50 Mo par défaut', async () => {
    const withCaps = { ...SESSION, capabilities: { 'urn:ietf:params:jmap:core': { maxSizeUpload: 1234 } } };
    const a = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(withCaps)).fetch });
    expect((await a.loadSession()).maxSizeUpload).toBe(1234);
    const b = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(SESSION)).fetch });
    expect((await b.loadSession()).maxSizeUpload).toBe(50_000_000);
  });

  it('les requêtes annoncent la capacité d’envoi', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch: s.fetch });
    await c.request([]);
    expect((s.seen.at(-1)!.body as { using: string[] }).using).toContain('urn:ietf:params:jmap:submission');
  });
});

describe('contacts', () => {
  const CT = 'urn:ietf:params:jmap:contacts';
  const WITH = {
    ...SESSION,
    accounts: {
      acc1: { name: 'alice@a.fr', isPersonal: true, accountCapabilities: { 'urn:ietf:params:jmap:mail': {}, [CT]: {} } },
      grp: { name: 'equipe@a.fr', isPersonal: false, accountCapabilities: { 'urn:ietf:params:jmap:mail': {} } },
    },
  };
  it('contacts: true vise le compte principal même si un compte partagé est actif, et annonce la capacité', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(WITH) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T', 'T']), fetch: s.fetch });
    await c.loadSession();
    c.setAccount('grp');
    await c.request([['ContactCard/get', { ids: null }, 'c']], { contacts: true });
    const body = s.seen.at(-1)!.body as { using: string[]; methodCalls: Invocation[] };
    expect(body.using).toContain(CT);
    expect(body.methodCalls[0][1]).toMatchObject({ accountId: 'acc1' });
    await c.request([['Mailbox/get', { ids: null }, 'm']]);
    const mail = s.seen.at(-1)!.body as { using: string[]; methodCalls: Invocation[] };
    expect(mail.using).not.toContain(CT);
    expect(mail.methodCalls[0][1]).toMatchObject({ accountId: 'grp' });
  });
  it('session.contacts reflète la capacité du compte principal', async () => {
    const a = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(WITH)).fetch });
    expect((await a.loadSession()).contacts).toBe(true);
    const none = { ...WITH, accounts: { acc1: { name: 'a', isPersonal: true, accountCapabilities: { 'urn:ietf:params:jmap:mail': {} } } } };
    const b = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(none)).fetch });
    expect((await b.loadSession()).contacts).toBe(false);
  });
});
