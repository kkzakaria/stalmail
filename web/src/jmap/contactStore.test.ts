import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import type { Card } from './contacts';
import { createContactStore } from './contactStore';

type Args = Record<string, any>;
const card = (id: string, email = `${id}@x.fr`): Card => ({ id, uid: `u-${id}`, addressBookIds: { b1: true }, emails: { e: { address: email } } });
const nc = (n: number) => ({ uid: `u${n}` });

// Faux serveur : cartes en mémoire, état = version incrémentée à chaque modification.
function fake(opts: { books?: { id: string; isDefault: boolean }[]; contacts?: boolean } = {}) {
  const db = new Map<string, Card>();
  const log: { method: string; args: Args; using?: boolean }[] = [];
  let books = opts.books ?? [{ id: 'b1', isDefault: true }];
  let version = 1;
  let changes: { created: string[]; updated: string[]; destroyed: string[] } = { created: [], updated: [], destroyed: [] };
  let cannot = false;
  let n = 0;
  const sent: Args[] = [];
  const received: Args[] = [];
  const handle = (method: string, a: Args, id: string): Invocation => {
    switch (method) {
      case 'AddressBook/get': return [method, { list: books, state: 'A' }, id];
      case 'AddressBook/set': books = [{ id: 'nb', isDefault: true }]; return [method, { created: { [Object.keys(a.create)[0]]: { id: 'nb' } } }, id];
      case 'ContactCard/get': {
        const ids: string[] = a.ids ?? [...db.keys()];
        return [method, { list: ids.flatMap((i) => db.get(i) ?? []), state: `S${version}` }, id];
      }
      case 'ContactCard/changes':
        if (cannot) return ['error', { type: 'cannotCalculateChanges' }, id];
        return [method, { newState: `S${version}`, hasMoreChanges: false, ...changes }, id];
      case 'ContactCard/set': {
        const created: Record<string, { id: string }> = {};
        for (const [k, v] of Object.entries<Args>(a.create ?? {})) { const cid = `n${++n}`; db.set(cid, { ...v, id: cid } as Card); created[k] = { id: cid }; changes.created.push(cid); }
        for (const d of a.destroy ?? []) db.delete(d);
        version++;
        return [method, { created, destroyed: a.destroy }, id];
      }
      case 'Email/query': return [method, { ids: [a.filter.inMailbox ? 'sent' : 'recv'] }, id];
      case 'Email/get': return [method, { list: a['#ids'].path ? (a.properties.includes('to') ? sent : received) : [] }, id];
    }
    throw new Error(method);
  };
  const client = {
    session: () => ({ contacts: opts.contacts ?? true }) as any,
    request: async (calls: Invocation[], o?: { contacts?: boolean }) => {
      calls.forEach(([m, a]) => log.push({ method: m, args: a, using: o?.contacts }));
      return calls.map(([m, a, id]) => handle(m, a, id));
    },
  };
  return {
    client, log, db, sent, received,
    setChanges: (c: Partial<typeof changes>) => { version++; changes = { created: [], updated: [], destroyed: [], ...c }; },
    cannot: () => { cannot = true; },
  };
}

describe('contactStore', () => {
  it('load : cartes et carnet par défaut', async () => {
    const f = fake();
    f.db.set('c1', card('c1'));
    const s = createContactStore(f.client);
    await s.load();
    expect(s.getState()).toMatchObject({ status: 'ready', addressBookId: 'b1', cards: [{ id: 'c1' }] });
    expect(f.log.every((l) => l.using)).toBe(true);
  });

  it('load : crée le carnet s’il n’y en a pas de par défaut', async () => {
    const f = fake({ books: [] });
    const s = createContactStore(f.client);
    await s.load();
    expect(f.log.map((l) => l.method)).toContain('AddressBook/set');
    expect(s.getState().addressBookId).toBe('nb');
  });

  it('session sans contacts : off, aucun appel', async () => {
    const f = fake({ contacts: false });
    const s = createContactStore(f.client);
    await s.load();
    expect(s.getState().status).toBe('off');
    expect(f.log).toHaveLength(0);
  });

  it('sync applique created/updated/destroyed', async () => {
    const f = fake();
    f.db.set('c1', card('c1'));
    f.db.set('c2', card('c2'));
    const s = createContactStore(f.client);
    await s.load();
    f.db.delete('c1');
    f.db.set('c2', card('c2', 'neuf@x.fr'));
    f.db.set('c3', card('c3'));
    f.setChanges({ created: ['c3'], updated: ['c2'], destroyed: ['c1'] });
    await s.sync();
    const cards = s.getState().cards;
    expect(cards.map((c) => c.id).sort()).toEqual(['c2', 'c3']);
    expect(cards.find((c) => c.id === 'c2')!.emails!.e.address).toBe('neuf@x.fr');
  });

  it('cannotCalculateChanges : rechargement complet', async () => {
    const f = fake();
    f.db.set('c1', card('c1'));
    const s = createContactStore(f.client);
    await s.load();
    f.db.set('c2', card('c2'));
    f.cannot();
    await s.sync();
    expect(s.getState().cards).toHaveLength(2);
  });

  it('create : lots de 100 dans le carnet par défaut', async () => {
    const f = fake();
    const s = createContactStore(f.client);
    await s.load();
    const ids = await s.create(Array.from({ length: 250 }, (_, i) => nc(i)));
    const sets = f.log.filter((l) => l.method === 'ContactCard/set');
    expect(sets.map((l) => Object.keys(l.args.create).length)).toEqual([100, 100, 50]);
    expect(Object.values<Args>(sets[0].args.create)[0].addressBookIds).toEqual({ b1: true });
    expect(ids).toHaveLength(250);
    expect(s.getState().cards).toHaveLength(250);
  });

  it('destroy retire les cartes', async () => {
    const f = fake();
    f.db.set('c1', card('c1'));
    const s = createContactStore(f.client);
    await s.load();
    f.setChanges({ destroyed: ['c1'] });
    await s.destroy(['c1']);
    expect(s.getState().cards).toHaveLength(0);
  });

  it('loadCorrespondents : fusion de casse, me exclu', async () => {
    const f = fake();
    f.sent.push({ to: [{ name: 'Bob', email: 'B@x.fr' }, { email: 'me@x.fr' }], cc: null, bcc: null }, { to: [{ email: 'b@x.fr' }], cc: null, bcc: null });
    f.received.push({ from: [{ name: 'Bob', email: 'b@x.fr' }] }, { from: [{ email: 'ME@x.fr' }] });
    const s = createContactStore(f.client);
    await s.loadCorrespondents({ sent: 's', junk: 'j', trash: 't', drafts: 'd' }, 'me@x.fr');
    expect(s.getState().correspondents).toEqual([{ email: 'b@x.fr', name: 'Bob', sent: 2, received: 1 }]);
    expect(f.log.every((l) => !l.using)).toBe(true);
  });
});
