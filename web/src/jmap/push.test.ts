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

describe('startPush', () => {
  it('appelle onChange sur un évènement state et remplit le gabarit d’URL', async () => {
    const stream = controlledStream();
    const urls: string[] = [];
    let changes = 0;
    const push = startPush({
      url: () => 'https://m/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}',
      authed: async (u) => (urls.push(u), new Response(stream.body)),
      onChange: () => changes++,
      sleep: () => new Promise(() => {}),
    });
    await tick();
    stream.push('event: state\ndata: {"@type":"StateChange","changed":{"a":{"Email":"s1"}}}\n\n');
    await tick();
    expect(urls[0]).toBe('https://m/jmap/eventsource/?types=Email,Mailbox&closeafter=no&ping=30');
    expect(changes).toBe(1);
    push.stop();
  });

  it('se reconnecte après une coupure, avec backoff, puis rattrape (onChange)', async () => {
    const s1 = controlledStream();
    const s2 = controlledStream();
    const queue = [s1, s2];
    const delays: number[] = [];
    let changes = 0;
    const push = startPush({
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
    expect(changes).toBe(1); // rattrapage après reconnexion
    push.stop();
  });

  it('le chien de garde coupe un flux muet après 2 × l’intervalle annoncé', async () => {
    const stream = controlledStream();
    const armed: number[] = [];
    let fire: (() => void) | null = null;
    const push = startPush({
      url: () => 'u',
      authed: async (_u, init) => {
        init?.signal?.addEventListener('abort', () => stream.error());
        return new Response(stream.body);
      },
      onChange: () => {},
      sleep: () => new Promise(() => {}),
      setTimer: (fn, ms) => (armed.push(ms), (fire = fn), 0),
      clearTimer: () => {},
    });
    await tick();
    stream.push('event: ping\ndata: {"interval":30000}\n\n');
    await tick();
    expect(armed.at(-1)).toBe(60000);
    fire!();
    await tick();
    push.stop();
  });

  it('stop() interrompt et ne relance plus', async () => {
    let calls = 0;
    const push = startPush({ url: () => 'u', authed: async () => (calls++, new Response(controlledStream().body)), onChange: () => {}, sleep: async () => {} });
    await tick();
    push.stop();
    await tick(); await tick();
    expect(calls).toBe(1);
  });
});
