// Spike jetable. Node >= 22. Usage : node spikes/jmap-spike.mjs [selftest]
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

const BASE = process.env.STALWART_URL ?? 'http://127.0.0.1:8080';
const USER = process.env.ALICE ?? 'alice@example.test';
const PASS = process.env.ALICE_PASS ?? 'alice-dev-password';
const REDIRECT = process.env.REDIRECT ?? 'https://mail.example.test';

// parseSSE : accumule des chunks texte, renvoie les évènements complets.
export function createSSEParser(onEvent) {
  let buf = '';
  return (chunk) => {
    buf += chunk.replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = { event: 'message', data: '' };
      for (const line of block.split('\n')) {
        if (line.startsWith(':')) continue;
        const [k, ...rest] = line.split(':'); const v = rest.join(':').replace(/^ /, '');
        if (k === 'event') ev.event = v;
        else if (k === 'data') ev.data += (ev.data ? '\n' : '') + v;
      }
      onEvent(ev);
    }
  };
}

function selftest() {
  const got = [];
  const feed = createSSEParser((e) => got.push(e));
  feed('event: state\ndata: {"a"'); feed(':1}\n\nevent: ping\ndata: {}\n'); feed('\n');
  assert.deepEqual(got, [
    { event: 'state', data: '{"a":1}' },
    { event: 'ping', data: '{}' },
  ]);
  console.log('selftest OK');
}
if (process.argv[2] === 'selftest') { selftest(); process.exit(0); }

const local = (u) => { const x = new URL(u, BASE); return BASE + x.pathname + x.search; };
const b64url = (b) => Buffer.from(b).toString('base64url');

async function login(user, pass) {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  const r = await fetch(`${BASE}/api/auth`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'authCode', accountName: user, accountSecret: pass,
      clientId: 'stalmail-web', redirectUri: REDIRECT,
      codeChallenge: challenge, codeChallengeMethod: 'S256' }),
  });
  const auth = await r.json().catch(() => ({}));
  console.log('api/auth', r.status, auth.type, auth.type ? '' : JSON.stringify(auth));
  if (auth.type !== 'authenticated') return { ok: false, status: r.status, auth };
  const t = await fetch(`${BASE}/auth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: auth.client_code ?? auth.clientCode,
      code_verifier: verifier, redirect_uri: REDIRECT, client_id: 'stalmail-web' }),
  });
  const tok = await t.json();
  console.log('auth/token', t.status, Object.keys(tok), 'expires_in', tok.expires_in, t.ok ? '' : JSON.stringify(tok));
  return { ok: t.ok, tok };
}

async function jmap(token, calls) {
  const s = await (await fetch(`${BASE}/.well-known/jmap`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const accountId = s.primaryAccounts['urn:ietf:params:jmap:mail'];
  const withAcc = calls.map(([m, a, id]) => [m, { accountId, ...a }, id]);
  const r = await fetch(local(s.apiUrl), {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: withAcc }),
  });
  return { session: s, res: await r.json() };
}

async function push(token, url, ms) {
  const ctl = new AbortController(); const events = [];
  const timer = setTimeout(() => ctl.abort(), ms);
  const u = local(url.replace('{types}', 'Email,Mailbox').replace('{closeafter}', 'no').replace('{ping}', '5'));
  try {
    const r = await fetch(u, { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, signal: ctl.signal });
    console.log('eventsource', r.status, r.headers.get('content-type'));
    const feed = createSSEParser((e) => { events.push(e); console.log('SSE', e.event, e.data.slice(0, 160)); });
    const dec = new TextDecoder();
    for await (const chunk of r.body) feed(dec.decode(chunk, { stream: true }));
    console.log('stream ended by server');
  } catch (e) { if (e.name !== 'AbortError') console.log('stream error:', e.cause?.code ?? e.message); }
  finally { clearTimeout(timer); }
  return events;
}

async function main() {
  const bad = await login(USER, 'mauvais-mot-de-passe');
  assert.equal(bad.ok, false);
  const { ok, tok } = await login(USER, PASS);
  assert.ok(ok, 'login réel échoué');

  const q = await jmap(tok.access_token, [
    ['Email/query', { filter: { hasKeyword: '$pinned' }, collapseThreads: true, limit: 50 }, 'p'],
    ['Email/query', { filter: { notKeyword: '$pinned' }, collapseThreads: true, limit: 50,
      sort: [{ property: 'receivedAt', isAscending: false }] }, 'r'],
    ['Email/query', { filter: { hasKeyword: '$flagged' }, collapseThreads: true }, 'f'],
  ]);
  console.log(JSON.stringify(q.res.methodResponses));

  console.log(`push: écoute ${process.env.LISTEN_MS ?? 20000} ms`);
  const events = await push(tok.access_token, q.session.eventSourceUrl, +(process.env.LISTEN_MS ?? 20000));
  console.log('events reçus', events.length, events.map((e) => e.event).join(','));
}
// Mode keywords : prouve que hasKeyword / notKeyword + collapseThreads filtrent réellement.
async function keywords() {
  const { execFileSync } = await import('node:child_process');
  const tag = Date.now().toString(36);
  const subjects = ['pin', 'flag', 'plain'].map((k) => `kw-${k}-${tag}`);
  for (const s of subjects) execFileSync('python3', ['spikes/send-mail.py', USER, s]);
  const { ok, tok } = await login(USER, PASS);
  assert.ok(ok, 'login réel échoué');
  const t = tok.access_token;
  let ids = {};
  for (let i = 0; i < 20 && Object.keys(ids).length < 3; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const { res } = await jmap(t, [
      ['Email/query', { filter: { text: tag } }, 'q'],
      ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['subject'] }, 'g'],
    ]);
    ids = Object.fromEntries(res.methodResponses[1][1].list.map((e) => [e.subject.split('-')[1], e.id]));
  }
  assert.deepEqual(Object.keys(ids).sort(), ['flag', 'pin', 'plain'], 'les 3 mails de test ne sont pas arrivés');
  const set = await jmap(t, [['Email/set', { update: {
    [ids.pin]: { 'keywords/$pinned': true }, [ids.flag]: { 'keywords/$flagged': true } } }, 's']]);
  assert.equal(Object.keys(set.res.methodResponses[0][1].updated ?? {}).length, 2, 'Email/set keywords');
  const { res } = await jmap(t, [
    ['Email/query', { filter: { operator: 'AND', conditions: [{ text: tag }, { hasKeyword: '$pinned' }] }, collapseThreads: true }, 'p'],
    ['Email/query', { filter: { operator: 'AND', conditions: [{ text: tag }, { notKeyword: '$pinned' }] }, collapseThreads: true,
      sort: [{ property: 'receivedAt', isAscending: false }] }, 'r'],
    ['Email/query', { filter: { operator: 'AND', conditions: [{ text: tag }, { hasKeyword: '$flagged' }] }, collapseThreads: true }, 'f'],
  ]);
  const got = Object.fromEntries(res.methodResponses.map(([, r, id]) => [id, [...r.ids].sort()]));
  assert.deepEqual(got.p, [ids.pin], 'hasKeyword $pinned');
  assert.deepEqual(got.r, [ids.flag, ids.plain].sort(), 'notKeyword $pinned');
  assert.deepEqual(got.f, [ids.flag], 'hasKeyword $flagged');
  console.log('keywords OK', JSON.stringify(got));
}
if (process.argv[2] === 'keywords') await keywords(); else await main();
