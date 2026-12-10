import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, call } from './api';

const reply = (status: number, body?: unknown) =>
  vi.fn().mockResolvedValue({ ok: status < 400, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });

afterEach(() => vi.unstubAllGlobals());

describe('call', () => {
  it('envoie du JSON, le cookie de même origine, et un corps vide {} sur POST', async () => {
    const f = reply(204);
    vi.stubGlobal('fetch', f);
    await call('POST', '/done');
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/setup/api/done');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{}');
  });
  it('429 : ApiError avec retryAfter', async () => {
    vi.stubGlobal('fetch', reply(429, { error: 'trop d’essais', retryAfter: 30 }));
    const e = await call('POST', '/login', { code: 'x' }).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 429, retryAfter: 30 });
  });
  it('409 : le corps reste disponible', async () => {
    vi.stubGlobal('fetch', reply(409, { error: 'non', a: '', ip: '1.2.3.4' }));
    const e = await call('POST', '/domain', {}).catch((x) => x);
    expect(e.body.ip).toBe('1.2.3.4');
  });
  it('GET : pas de corps, JSON rendu', async () => {
    const f = reply(200, { step: 'domain' });
    vi.stubGlobal('fetch', f);
    expect(await call('GET', '/state')).toEqual({ step: 'domain' });
    expect(f.mock.calls[0][1].body).toBeUndefined();
  });
});
