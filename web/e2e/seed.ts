// Courrier de masse pour le protocole de performance (spec §8.3) : N messages créés en réception d'un compte,
// par lots Email/set (500 objets au plus par appel, limite JMAP de Stalwart), en JMAP Basic sur l'API locale.
const BATCH = 500;
const CALLS = 4; // appels par requête (maxCallsInRequest 16, maxSizeRequest 10 Mo)

export async function seed(email: string, password: string, count: number) {
  const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:18080';
  const auth = 'Basic ' + Buffer.from(`${email}:${password}`).toString('base64');
  const session = await (await fetch(`${api}/jmap/session`, { headers: { Authorization: auth } })).json();
  const accountId = session.primaryAccounts['urn:ietf:params:jmap:mail'];
  const call = async (calls: unknown[]) => {
    const r = await fetch(`${api}/jmap/`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: calls }),
    });
    if (!r.ok) throw new Error(`seed : HTTP ${r.status}`);
    return (await r.json()).methodResponses as [string, Record<string, any>, string][];
  };
  const [[, q]] = await call([['Mailbox/query', { accountId, filter: { role: 'inbox' } }, 'q']]);
  const inbox = q.ids[0];
  // Idempotent : on ne crée que ce qui manque (relance du scénario sur la même installation).
  const [[, have]] = await call([['Email/query', { accountId, filter: { inMailbox: inbox }, limit: 0, calculateTotal: true }, 'h']]);
  const first = have.total as number;
  if (first >= count) return;
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const email1 = (i: number) => ({
    mailboxIds: { [inbox]: true },
    keywords: i % 3 ? {} : { $seen: true },
    from: [{ name: `Expéditeur ${i % 97}`, email: `expediteur${i % 97}@exemple.test` }],
    to: [{ email }],
    subject: `Message de charge n° ${i}`,
    receivedAt: new Date(t0 + i * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    bodyValues: { b: { value: `Bonjour,\n\nmessage de charge n° ${i} pour le protocole de performance.\n` } },
    textBody: [{ partId: 'b', type: 'text/plain' }],
  });
  for (let start = first; start < count; start += BATCH * CALLS) {
    const calls = [];
    for (let c = 0; c < CALLS && start + c * BATCH < count; c++) {
      const from = start + c * BATCH;
      const create = Object.fromEntries(Array.from({ length: Math.min(BATCH, count - from) }, (_, k) => [`m${from + k}`, email1(from + k)]));
      calls.push(['Email/set', { accountId, create }, `s${c}`]);
    }
    for (const [name, res] of await call(calls)) {
      if (name === 'error' || Object.keys(res.notCreated ?? {}).length) throw new Error(`seed : ${JSON.stringify(res).slice(0, 300)}`);
    }
  }
}
