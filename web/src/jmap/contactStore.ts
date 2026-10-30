// Cache JMAP des contacts (JSContact) et des correspondants (adresses déjà vues dans le courrier).
// Synchronisation par ContactCard/changes ; les écritures sont suivies d'un sync (pas de mise à jour optimiste).
import { useSyncExternalStore } from 'react';
import { JmapError, result, type Client, type Invocation } from './client';
import { CARD_PROPS, type Card, type NewCard } from './contacts';
import type { Address, Roles } from './mail';

export interface Correspondent { email: string; name: string; sent: number; received: number }
export interface ContactState { status: 'idle' | 'loading' | 'ready' | 'error' | 'off'; cards: Card[]; addressBookId: string; correspondents: Correspondent[] }
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }
type SetResult = { created?: Record<string, { id: string }>; notCreated?: Record<string, { type: string }>; notUpdated?: Record<string, { type: string }>; notDestroyed?: Record<string, { type: string }> };

const BATCH = 100;
const MAIL_LIMIT = 500;
const OPTS = { contacts: true };
const initial = (): ContactState => ({ status: 'idle', cards: [], addressBookId: '', correspondents: [] });

export function createContactStore(client: Pick<Client, 'request' | 'session'>) {
  let state = initial();
  const listeners = new Set<() => void>();
  let cardState = '';
  let gen = 0; // incrémenté par reset() : les réponses d'une session précédente sont ignorées
  let syncing: Promise<void> | null = null;
  let queued: Promise<void> | null = null;
  let loading: Promise<void> | null = null;

  const set = (patch: Partial<ContactState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const call = (calls: Invocation[]) => client.request(calls, OPTS);
  // Stalwart tronque en silence un /get au-delà de maxObjectsInGet (500) : tout /get est borné par cette valeur.
  const maxGet = () => client.session()?.maxObjectsInGet || 500;
  const ensureOk = (r: SetResult) => {
    const bad = Object.values({ ...r.notCreated, ...r.notUpdated, ...r.notDestroyed })[0];
    if (bad) throw new JmapError(bad.type);
  };

  // Un seul chargement à la fois : les appels concurrents partagent la promesse (sinon carnets en double).
  function load(): Promise<void> {
    if (loading) return loading;
    const p: Promise<void> = loadOnce().finally(() => {
      if (loading === p) loading = null;
    });
    return (loading = p);
  }

  async function loadOnce(retries = 3): Promise<void> {
    if (!client.session()?.contacts) return set({ status: 'off' });
    const g = gen;
    set({ status: 'loading' });
    try {
      const max = maxGet();
      const page = (position: number): Invocation[] => [
        ['ContactCard/query', { position, limit: max }, 'q'],
        ['ContactCard/get', { '#ids': { resultOf: 'q', name: 'ContactCard/query', path: '/ids' }, properties: CARD_PROPS }, 'c'],
      ];
      const r = await call([['AddressBook/get', { ids: null }, 'a'], ...page(0)]);
      let book = result<{ list: { id: string; isDefault: boolean }[] }>(r, 'a').list.find((b) => b.isDefault)?.id;
      if (!book) {
        const created = result<{ created: Record<string, { id: string }> }>(await call([['AddressBook/set', { create: { b: { name: 'Contacts', isDefault: true } } }, 's']]), 's');
        book = created.created.b.id;
      }
      const c = result<{ list: Card[]; state: string }>(r, 'c');
      const cards = [...c.list];
      // Pages suivantes ; carnet modifié entre deux pages (positions décalées) : on recommence, 3 fois au plus.
      const q0 = result<{ ids: string[]; queryState: string }>(r, 'q');
      for (let n = q0.ids.length, pos = n; n === max; pos += n) {
        const rp = await call(page(pos));
        const q = result<{ ids: string[]; queryState: string }>(rp, 'q');
        if (g !== gen) return;
        if (q.queryState !== q0.queryState) return retries ? loadOnce(retries - 1) : set({ status: 'error' });
        n = q.ids.length;
        cards.push(...result<{ list: Card[] }>(rp, 'c').list);
      }
      if (g !== gen) return;
      cardState = c.state;
      set({ status: 'ready', cards, addressBookId: book });
    } catch {
      if (g === gen) set({ status: 'error' });
    }
  }

  async function syncOnce() {
    if (state.status === 'off') return;
    if (loading) await loading;
    if (!cardState) return load();
    const g = gen;
    try {
      let cards = state.cards;
      for (let more = true; more; ) {
        const r = await call([['ContactCard/changes', { sinceState: cardState, maxChanges: maxGet() }, 'h']]);
        const ch = result<Changes>(r, 'h');
        const ids = [...ch.created, ...ch.updated];
        const fetched = ids.length ? result<{ list: Card[] }>(await call([['ContactCard/get', { ids, properties: CARD_PROPS }, 'g']]), 'g').list : [];
        if (g !== gen) return;
        const gone = new Set([...ch.destroyed, ...ids]);
        cards = [...cards.filter((c) => !gone.has(c.id)), ...fetched];
        cardState = ch.newState;
        more = ch.hasMoreChanges;
        set({ cards });
      }
    } catch (e) {
      if (g !== gen) return;
      if (e instanceof JmapError && e.type === 'cannotCalculateChanges') await load();
      // Erreur transitoire : état conservé, le prochain évènement push réessaie.
    }
  }

  // Une seule synchronisation à la fois ; les appels pendant l'une d'elles partagent une seule relance ensuite.
  function sync(): Promise<void> {
    if (syncing) {
      if (!queued) {
        const q: Promise<void> = syncing.then(() => {
          if (queued === q) queued = null;
          return sync();
        });
        queued = q;
      }
      return queued;
    }
    const p: Promise<void> = syncOnce().finally(() => {
      if (syncing === p) syncing = null;
    });
    return (syncing = p);
  }

  // Adresses vues dans les envoyés (destinataires) et le reste du courrier (expéditeurs), sur le compte actif.
  async function loadCorrespondents(roles: Roles, me: string) {
    const g = gen;
    const query = (filter: object, props: string[]): Invocation[] => [
      ['Email/query', { filter, sort: [{ property: 'receivedAt', isAscending: false }], limit: Math.min(MAIL_LIMIT, maxGet()) }, 'q'],
      ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: props }, 'e'],
    ];
    try {
      const out = roles.sent;
      const skip = [roles.junk, roles.trash, roles.sent, roles.drafts].filter((x): x is string => !!x);
      const [s, rc] = await Promise.all([
        out ? client.request(query({ inMailbox: out }, ['to', 'cc', 'bcc'])) : Promise.resolve([]),
        client.request(query(skip.length ? { inMailboxOtherThan: skip } : {}, ['from'])),
      ]);
      if (g !== gen) return;
      const found = new Map<string, Correspondent>();
      const count = (lists: (Address[] | null | undefined)[], key: 'sent' | 'received') => {
        const seen = new Set<string>(); // une fois par message
        for (const a of lists.flatMap((l) => l ?? [])) {
          const email = a.email.toLowerCase();
          if (email === me.toLowerCase() || seen.has(email)) continue;
          seen.add(email);
          const c = found.get(email) ?? { email, name: '', sent: 0, received: 0 };
          c.name ||= a.name ?? '';
          c[key]++;
          found.set(email, c);
        }
      };
      if (out) for (const m of result<{ list: Record<string, Address[] | null>[] }>(s, 'e').list) count([m.to, m.cc, m.bcc], 'sent');
      for (const m of result<{ list: Record<string, Address[] | null>[] }>(rc, 'e').list) count([m.from], 'received');
      set({ correspondents: [...found.values()] });
    } catch {
      // Sans correspondants : pas de suggestions, rien de bloquant.
    }
  }

  async function create(cards: NewCard[]) {
    const book = state.addressBookId;
    if (!book) throw new JmapError('noAddressBook');
    const ids: string[] = [];
    try {
      for (let i = 0; i < cards.length; i += BATCH) {
        const create = Object.fromEntries(cards.slice(i, i + BATCH).map((c, j) => [`c${j}`, { ...c, addressBookIds: { [book]: true } }]));
        const r = result<SetResult>(await call([['ContactCard/set', { create }, 's']]), 's');
        ensureOk(r);
        ids.push(...Object.values(r.created ?? {}).map((c) => c.id));
      }
    } finally {
      await sync(); // les lots déjà créés apparaissent même si un lot suivant échoue
    }
    return ids;
  }

  // Patch JMAP : propriétés entières ou chemins (members/<uid>).
  async function update(id: string, patch: Record<string, unknown>) {
    ensureOk(result<SetResult>(await call([['ContactCard/set', { update: { [id]: patch } }, 's']]), 's'));
    await sync();
  }

  // Plusieurs patchs (import) : lots de BATCH par ContactCard/set, un seul sync à la fin, même après un échec.
  async function updateMany(patches: Record<string, Record<string, unknown>>) {
    const all = Object.entries(patches);
    if (!all.length) return;
    try {
      for (let i = 0; i < all.length; i += BATCH) {
        ensureOk(result<SetResult>(await call([['ContactCard/set', { update: Object.fromEntries(all.slice(i, i + BATCH)) }, 's']]), 's'));
      }
    } finally {
      await sync();
    }
  }

  async function destroy(ids: string[]) {
    ensureOk(result<SetResult>(await call([['ContactCard/set', { destroy: ids }, 's']]), 's'));
    await sync();
  }

  function reset() {
    gen++;
    cardState = '';
    syncing = null;
    queued = null;
    loading = null;
    state = initial();
    listeners.forEach((l) => l());
  }

  return {
    getState: () => state,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    load, sync, loadCorrespondents, create, update, updateMany, destroy, reset,
  };
}

export type ContactStore = ReturnType<typeof createContactStore>;
export const useContacts = (s: ContactStore) => useSyncExternalStore(s.subscribe, s.getState);
