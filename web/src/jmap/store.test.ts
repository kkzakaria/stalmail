import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { createStore } from './store';

// Faux serveur JMAP piloté par méthode : chaque test fournit les réponses.
function fakeClient(handlers: Record<string, (args: Record<string, unknown>) => Record<string, unknown> | ['error', Record<string, unknown>]>) {
  const log: string[] = [];
  return {
    log,
    request: async (calls: Invocation[]) =>
      calls.map(([m, args, id]): Invocation => {
        log.push(m);
        const r = handlers[m](args);
        return Array.isArray(r) ? [r[0], r[1], id] : [m, r, id];
      }),
  };
}
const MAILBOXES = [{ id: 'mb-in', name: 'Inbox', role: 'inbox', unreadEmails: 1, totalEmails: 1 }];
const email = (id: string) => ({ id, threadId: 't' + id, subject: 'S' + id, from: [{ email: 'b@x' }], receivedAt: '2026-10-01T00:00:00Z', preview: '', keywords: {} });

describe('store', () => {
  it('load : boîtes puis 50 derniers fils de la réception, états mémorisés', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': (a) => (expect(a).toMatchObject({ filter: { inMailbox: 'mb-in' }, collapseThreads: true, limit: 50 }), { ids: ['e1'] }),
      'Email/get': () => ({ list: [email('e1')], state: 'E1' }),
    });
    const s = createStore(c);
    await s.load();
    expect(s.getState()).toMatchObject({ status: 'ready', mailboxes: MAILBOXES, inbox: [email('e1')] });
  });

  it('sync sans changement : aucun rechargement', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: [] }),
      'Email/get': () => ({ list: [], state: 'E1' }),
      'Mailbox/changes': () => ({ newState: 'M1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
      'Email/changes': () => ({ newState: 'E1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    c.log.length = 0;
    await s.sync();
    expect(c.log).toEqual(['Mailbox/changes', 'Email/changes']);
  });

  it('sync avec nouveaux emails : la liste de réception est rechargée', async () => {
    let ids = ['e1'];
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids }),
      'Email/get': () => ({ list: ids.map(email), state: 'E2' }),
      'Mailbox/changes': () => ({ newState: 'M2', created: [], updated: ['mb-in'], destroyed: [], hasMoreChanges: false }),
      'Email/changes': () => ({ newState: 'E2', created: ['e2'], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    ids = ['e2', 'e1'];
    await s.sync();
    expect(s.getState().inbox.map((e) => e.id)).toEqual(['e2', 'e1']);
  });

  it('cannotCalculateChanges : rechargement complet', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: [] }),
      'Email/get': () => ({ list: [], state: 'E1' }),
      'Mailbox/changes': () => ['error', { type: 'cannotCalculateChanges' }],
      'Email/changes': () => ({ newState: 'E1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    c.log.length = 0;
    await s.sync();
    expect(c.log).toContain('Mailbox/get');
    expect(c.log).toContain('Email/query');
  });

  it('des sync simultanées sont regroupées', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: [] }),
      'Email/get': () => ({ list: [], state: 'E1' }),
      'Mailbox/changes': () => ({ newState: 'M1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
      'Email/changes': () => ({ newState: 'E1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    c.log.length = 0;
    await Promise.all([s.sync(), s.sync(), s.sync()]);
    expect(c.log.filter((m) => m === 'Email/changes').length).toBeLessThanOrEqual(2);
  });

  it('erreur de chargement : statut error et message', async () => {
    const c = { request: async () => { throw new Error('boom'); } };
    const s = createStore(c);
    await s.load();
    expect(s.getState()).toMatchObject({ status: 'error', error: 'boom' });
  });

  it('hasMoreChanges : sync boucle jusqu\'à épuisement', async () => {
    let calls = 0;
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: [] }),
      'Email/get': () => ({ list: [], state: 'E1' }),
      'Mailbox/changes': () => ({ newState: 'M1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
      'Email/changes': (a) => {
        calls++;
        expect(a.sinceState).toBe(calls === 1 ? 'E1' : 'E2');
        return { newState: 'E' + (calls + 1), created: [], updated: [], destroyed: [], hasMoreChanges: calls === 1 };
      },
    });
    const s = createStore(c);
    await s.load();
    await s.sync();
    expect(calls).toBe(2);
  });

  it('sync : erreur transitoire avalée, état intact, la suivante réessaie', async () => {
    let fail = true;
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: ['e1'] }),
      'Email/get': () => ({ list: [email('e1')], state: 'E1' }),
      'Mailbox/changes': () => {
        if (fail) throw new Error('réseau');
        return { newState: 'M1', created: [], updated: [], destroyed: [], hasMoreChanges: false };
      },
      'Email/changes': () => ({ newState: 'E1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    const before = s.getState();
    await expect(s.sync()).resolves.toBeUndefined();
    expect(s.getState()).toBe(before);
    fail = false;
    c.log.length = 0;
    await s.sync();
    expect(c.log).toEqual(['Mailbox/changes', 'Email/changes']);
  });

  it('reset() revient à idle, vide les données et oublie les états', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: ['e1'] }),
      'Email/get': () => ({ list: [email('e1')], state: 'E1' }),
    });
    const s = createStore(c);
    await s.load();
    s.reset();
    expect(s.getState()).toEqual({ status: 'idle', mailboxes: [], inbox: [], error: undefined });
    c.log.length = 0;
    await s.sync(); // états oubliés : sync repart d'un load complet
    expect(c.log).toContain('Mailbox/get');
    expect(s.getState().inbox).toEqual([email('e1')]);
  });
});
