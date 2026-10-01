// Cache JMAP (spec §6) : boîtes + liste de la réception, synchronisés par /changes.
// ponytail: liste invalidée et rechargée en entier à chaque changement d'Email ; fusion fine au plan 4 si besoin.
import { useSyncExternalStore } from 'react';
import { JmapError, result, type Client } from './client';

export interface Mailbox { id: string; name: string; role: string | null; unreadEmails: number; totalEmails: number }
export interface EmailSummary {
  id: string;
  threadId: string;
  subject: string;
  from: { name?: string; email: string }[] | null;
  receivedAt: string;
  preview: string;
  keywords: Record<string, boolean>;
}
export interface StoreState { status: 'idle' | 'loading' | 'ready' | 'error'; mailboxes: Mailbox[]; inbox: EmailSummary[]; error?: string }

const MAILBOX_PROPS = ['id', 'name', 'role', 'unreadEmails', 'totalEmails'];
const EMAIL_PROPS = ['id', 'threadId', 'subject', 'from', 'receivedAt', 'preview', 'keywords'];
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;

export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], inbox: [] };
  const states: { Mailbox?: string; Email?: string } = {};
  const listeners = new Set<() => void>();
  let syncing: Promise<void> | null = null;
  let again = false;
  let gen = 0; // incrémenté par reset() : les réponses d'une session précédente sont ignorées
  const set = (patch: Partial<StoreState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  async function loadMailboxes() {
    const r = await client.request([['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm']]);
    const { list, state: s } = result<{ list: Mailbox[]; state: string }>(r, 'm');
    return { list, state: s };
  }

  async function loadInbox(mailboxes: Mailbox[]) {
    const inbox = mailboxes.find((m) => m.role === 'inbox');
    // Sans boîte de réception on récupère quand même l'état Email (ids: []) pour que /changes reste utilisable.
    const r = await client.request(
      inbox
        ? [
            ['Email/query', { filter: { inMailbox: inbox.id }, sort: [{ property: 'receivedAt', isAscending: false }], collapseThreads: true, limit: 50 }, 'q'],
            ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: EMAIL_PROPS }, 'g'],
          ]
        : [['Email/get', { ids: [], properties: EMAIL_PROPS }, 'g']],
    );
    const { list, state: s } = result<{ list: EmailSummary[]; state: string }>(r, 'g');
    return { list, state: s };
  }

  async function load() {
    const g = gen;
    set({ status: 'loading', error: undefined });
    try {
      const mb = await loadMailboxes();
      const em = await loadInbox(mb.list);
      if (g !== gen) return;
      states.Mailbox = mb.state;
      states.Email = em.state;
      set({ status: 'ready', mailboxes: mb.list, inbox: em.list });
    } catch (e) {
      if (g !== gen) return;
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function syncOnce() {
    if (!states.Mailbox || !states.Email) return load();
    const g = gen;
    try {
      const r = await client.request([
        ['Mailbox/changes', { sinceState: states.Mailbox, maxChanges: 500 }, 'mc'],
        ['Email/changes', { sinceState: states.Email, maxChanges: 500 }, 'ec'],
      ]);
      const mc = result<Changes>(r, 'mc');
      const ec = result<Changes>(r, 'ec');
      const changed = (c: Changes) => c.created.length + c.updated.length + c.destroyed.length > 0;
      const mailboxChanged = changed(mc);
      const emailChanged = changed(ec);
      const next = { Mailbox: mc.newState, Email: ec.newState };
      let { mailboxes, inbox } = state;
      if (mailboxChanged) {
        const mb = await loadMailboxes();
        mailboxes = mb.list;
        next.Mailbox = mb.state;
      }
      if (mailboxChanged || emailChanged) {
        const em = await loadInbox(mailboxes);
        inbox = em.list;
        next.Email = em.state;
      }
      if (g !== gen) return;
      // États avancés seulement une fois les rechargements réussis : sinon le prochain sync rejoue la différence.
      states.Mailbox = next.Mailbox;
      states.Email = next.Email;
      if (mailboxChanged || emailChanged) set({ mailboxes, inbox });
      if (mc.hasMoreChanges || ec.hasMoreChanges) again = true;
    } catch (e) {
      if (g !== gen) return;
      if (e instanceof JmapError && e.type === 'cannotCalculateChanges') return load();
      // Erreur transitoire (réseau, 5xx) : état conservé, le prochain événement push réessaie.
    }
  }

  function sync(): Promise<void> {
    if (syncing) {
      again = true;
      return syncing;
    }
    syncing = (async () => {
      do {
        again = false;
        await syncOnce();
      } while (again);
    })().finally(() => {
      syncing = null;
    });
    return syncing;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    sync,
    reset() {
      gen++;
      delete states.Mailbox;
      delete states.Email;
      set({ status: 'idle', mailboxes: [], inbox: [], error: undefined });
    },
  };
}

export const useStore = (store: Store) => useSyncExternalStore(store.subscribe, store.getState);
