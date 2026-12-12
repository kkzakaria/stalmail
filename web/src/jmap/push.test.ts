import { describe, expect, it } from 'vitest';
import { createSseParser, startPush } from './push';

describe('createSseParser', () => {
  it('recolle un évènement coupé entre deux morceaux', () => {
    const got: unknown[] = [];
    const feed = createSseParser((e) => got.push(e));
    feed('event: state\ndata: {"a"');
    feed(':1}\n\nevent: ping\ndata: {}\n');
    feed('\n');
    expect(got).toEqual([{ event: 'state', data: '{"a":1}' }, { event: 'ping', data: '{}' }]);
  });

  it('gère un \\r\\n coupé entre deux morceaux sans créer de ligne vide', () => {
    const got: unknown[] = [];
    const feed = createSseParser((e) => got.push(e));
    feed('event: state\r');
    feed('\ndata: x\r\n\r\n');
    expect(got).toEqual([{ event: 'state', data: 'x' }]);
  });

  it('ignore les commentaires et concatène les data multiples', () => {
    const got: unknown[] = [];
    createSseParser((e) => got.push(e))(': keepalive\ndata: a\ndata: b\n\n');
    expect(got).toEqual([{ event: 'message', data: 'a\nb' }]);
  });
});

// Flux contrôlé par le test : push(chunk) puis end().
function controlledStream() {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
  const enc = new TextEncoder();
  return { body, push: (s: string) => ctl.enqueue(enc.encode(s)), end: () => ctl.close(), error: () => ctl.error(new Error('reset')) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const MAIL = 'Email,Mailbox,ContactCard';

describe('startPush', () => {
  it('appelle onChange sur un évènement state et remplit le gabarit d’URL', async () => {
    const stream = controlledStream();
    const urls: string[] = [];
    let changes = 0;
    const push = startPush({
      types: MAIL,
      url: () => 'https://m/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}',
      authed: async (u) => (urls.push(u), new Response(stream.body)),
      onChange: () => changes++,
      sleep: () => new Promise(() => {}),
    });
    await tick();
    stream.push('event: state\ndata: {"@type":"StateChange","changed":{"a":{"Email":"s1"}}}\n\n');
    await tick();
    expect(urls[0]).toBe('https://m/jmap/eventsource/?types=Email,Mailbox,ContactCard&closeafter=no&ping=30');
    expect(changes).toBe(2); // rattrapage à la connexion + évènement state
    push.stop();
  });

  it('se reconnecte après une coupure, avec backoff, puis rattrape (onChange)', async () => {
    const s1 = controlledStream();
    const s2 = controlledStream();
    const queue = [s1, s2];
    const delays: number[] = [];
    let changes = 0;
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async () => new Response(queue.shift()!.body),
      onChange: () => changes++,
      sleep: async (ms) => void delays.push(ms),
      random: () => 1,
    });
    await tick();
    s1.end(); // fin du flux (redémarrage du serveur)
    for (let i = 0; i < 5; i++) await tick();
    expect(delays).toEqual([1000]);
    expect(changes).toBe(2); // rattrapage à chaque connexion (première, puis reconnexion)
    push.stop();
  });

  it('onReconnect : appelé à chaque réouverture du flux, jamais à la première connexion', async () => {
    const s1 = controlledStream();
    const s2 = controlledStream();
    const queue = [s1, s2];
    let reconnects = 0;
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async () => new Response(queue.shift()!.body),
      onChange: () => {},
      onReconnect: () => reconnects++,
      sleep: async () => {},
      random: () => 1,
    });
    await tick();
    expect(reconnects).toBe(0);
    s1.end(); // service web redémarré par une mise à jour
    for (let i = 0; i < 5; i++) await tick();
    expect(reconnects).toBe(1);
    push.stop();
  });

  it('rattrape dès la première connexion (changement survenu pendant l’ouverture du flux)', async () => {
    let changes = 0;
    const push = startPush({ types: MAIL, url: () => 'u', authed: async () => new Response(controlledStream().body), onChange: () => changes++, sleep: () => new Promise(() => {}) });
    await tick();
    expect(changes).toBe(1);
    push.stop();
  });

  it('le chien de garde coupe un flux muet après 2 × l’intervalle annoncé, puis reconnecte', async () => {
    const stream = controlledStream();
    const armed: number[] = [];
    let fire: (() => void) | null = null;
    let calls = 0;
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async (_u, init) => {
        calls++;
        if (calls > 1) return new Promise<Response>(() => {});
        init?.signal?.addEventListener('abort', () => stream.error());
        return new Response(stream.body);
      },
      onChange: () => {},
      sleep: async () => {},
      setTimer: (fn, ms) => (armed.push(ms), (fire = fn), 0),
      clearTimer: () => {},
    });
    await tick();
    stream.push('event: ping\ndata: {"interval":10000}\n\n');
    await tick();
    expect(armed.at(-1)).toBe(20000);
    expect(calls).toBe(1);
    fire!();
    for (let i = 0; i < 5; i++) await tick();
    expect(calls).toBe(2);
    push.stop();
  });

  it('stop() interrompt et ne relance plus', async () => {
    let calls = 0;
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async (_u, init) => {
        calls++;
        const s = controlledStream();
        init?.signal?.addEventListener('abort', () => s.error());
        return new Response(s.body);
      },
      onChange: () => {},
      sleep: async () => {},
    });
    await tick();
    expect(calls).toBe(1);
    push.stop();
    for (let i = 0; i < 5; i++) await tick();
    expect(calls).toBe(1);
  });

  it('un ping mal formé ne reconnecte pas et la connexion n’est coupée qu’à stop()', async () => {
    const stream = controlledStream();
    let calls = 0;
    let signal: AbortSignal | undefined;
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async (_u, init) => {
        calls++;
        signal = init?.signal ?? undefined;
        return new Response(stream.body);
      },
      onChange: () => {},
      sleep: async () => {},
    });
    await tick();
    stream.push('event: ping\ndata: {oops\n\n');
    for (let i = 0; i < 3; i++) await tick();
    expect(calls).toBe(1);
    expect(signal!.aborted).toBe(false);
    push.stop();
    expect(signal!.aborted).toBe(true);
  });

  it('rattrape aussi quand la première connexion a échoué', async () => {
    let calls = 0;
    let changes = 0;
    let first: AbortSignal | undefined;
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async (_u, init) => {
        if (++calls === 1) {
          first = init?.signal ?? undefined;
          return new Response('', { status: 503 });
        }
        return new Response(controlledStream().body);
      },
      onChange: () => changes++,
      sleep: async () => {},
      random: () => 1,
    });
    for (let i = 0; i < 5; i++) await tick();
    expect(calls).toBe(2);
    expect(changes).toBe(1);
    expect(first!.aborted).toBe(true); // pas de connexion laissée ouverte après un échec
    push.stop();
  });

  it('une connexion acceptée puis fermée aussitôt ne remet pas le backoff à zéro', async () => {
    const delays: number[] = [];
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async () => new Response(''), // 200 puis fin immédiate, sans évènement
      onChange: () => {},
      sleep: async (ms) => {
        delays.push(ms);
        if (delays.length >= 3) push.stop();
      },
      random: () => 1,
    });
    for (let i = 0; i < 20; i++) await tick();
    expect(delays).toEqual([1000, 2000, 4000]);
  });

  it('types de l’agenda ajoutés à l’URL quand le compte en a un', async () => {
    const urls: string[] = [];
    const push = startPush({
      types: `${MAIL},Calendar,CalendarEvent,CalendarAlert`,
      url: () => 'https://m/e/?types={types}&closeafter={closeafter}&ping={ping}',
      authed: async (u) => (urls.push(u), new Response(controlledStream().body)),
      onChange: () => {},
      sleep: () => new Promise(() => {}),
    });
    await tick();
    expect(urls[0]).toBe('https://m/e/?types=Email,Mailbox,ContactCard,Calendar,CalendarEvent,CalendarAlert&closeafter=no&ping=30');
    push.stop();
  });

  it('calendarAlert : rappel transmis à onCalendarAlert, sans onChange ; data illisible ignorée', async () => {
    const stream = controlledStream();
    const alerts: unknown[] = [];
    let changes = 0;
    const push = startPush({
      types: MAIL,
      url: () => 'u',
      authed: async () => new Response(stream.body),
      onChange: () => changes++,
      onCalendarAlert: (a) => alerts.push(a),
      sleep: () => new Promise(() => {}),
    });
    await tick();
    stream.push('event: calendarAlert\ndata: {"@type":"CalendarAlert","accountId":"b","calendarEventId":"d","uid":"8c1f@stalmail","recurrenceId":null,"alertId":"a1"}\n\n');
    stream.push('event: calendarAlert\ndata: {oops\n\n');
    await tick();
    expect(alerts).toEqual([{ calendarEventId: 'd', uid: '8c1f@stalmail', recurrenceId: null, alertId: 'a1' }]);
    expect(changes).toBe(1); // le seul rattrapage de la connexion
    push.stop();
  });

describe('startPush URL vide', () => {
  it('ne fait aucune requête et attend avec backoff', async () => {
    const delays: number[] = [];
    let calls = 0;
    const push = startPush({
      types: MAIL,
      url: () => '',
      authed: async () => (calls++, new Response('x')),
      onChange: () => {},
      sleep: async (ms) => {
        delays.push(ms);
        if (delays.length >= 3) push.stop();
      },
    });
    await tick();
    await tick();
    expect(calls).toBe(0);
    expect(delays.length).toBeGreaterThanOrEqual(3);
    expect(delays[2]).toBeGreaterThan(delays[0]);
  });
});
});
