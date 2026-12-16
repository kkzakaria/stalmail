// Cache JMAP du courrier (spec §6) : boîtes, liste courante (cache par paramètres), fil ouvert.
// Synchronisation par /changes ; actions optimistes ; « Annuler » renvoie le correctif inverse, calculé sur l'état relu avant l'action.
import { useSyncExternalStore } from 'react';
import { JmapError, result, type Client, type Invocation } from './client';
import { matchesSender } from './filters';
import {
  applyPatch,
  inView,
  inversePatch,
  listCalls,
  listConditions,
  listKey,
  MAILBOX_PROPS,
  PAGE,
  parseList,
  patchFor,
  rolesOf,
  setResult,
  threadCalls,
  type Action,
  type Address,
  type EmailState,
  type FullEmail,
  type ListItem,
  type ListParams,
  type Mailbox,
  type Patch,
} from './mail';

export interface ListState {
  key: string;
  params: ListParams;
  items: ListItem[];
  next: number; // position de la prochaine page des « autres »
  total: number; // nombre total des « autres » (calculateTotal)
  status: 'loading' | 'ready' | 'error';
  loadingMore: boolean;
}
export interface ThreadState { id: string; emails: FullEmail[]; status: 'loading' | 'ready' | 'error' }
export interface StoreState { status: 'idle' | 'loading' | 'ready' | 'error'; error?: string; mailboxes: Mailbox[]; list: ListState | null; thread: ThreadState | null }
export type Undo = () => Promise<void>;
export interface NewMail { id: string; threadId: string; from: Address[] | null; subject: string | null }
const ANNOUNCE_MAX = 50; // après une longue coupure, on n'énumère pas des centaines d'arrivées
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;
const LABEL_PAGE = 500;

export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], list: null, thread: null };
  const listeners = new Set<() => void>();
  const newMail = new Set<(list: NewMail[]) => void>();
  const cache = new Map<string, ListState>();
  const states: { Mailbox?: string; Email?: string } = {};
  let gen = 0; // incrémenté par reset() : les réponses d'une session précédente sont ignorées
  let pending = 0; // actions en cours : la synchronisation attend leur fin
  let actions = 0; // actions démarrées : un rechargement calculé avant une action ne doit pas écraser son état optimiste
  let archiving: Promise<void> | null = null;
  let syncing: Promise<void> | null = null;
  let again = false;
  const created: string[] = []; // arrivées relevées pendant la synchronisation en cours

  const set = (patch: Partial<StoreState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const setList = (l: ListState) => {
    cache.set(l.key, l);
    if (state.list?.key === l.key) set({ list: l });
  };
  const roles = () => rolesOf(state.mailboxes);
  const empty = (params: ListParams, status: ListState['status']): ListState => ({ key: listKey(params), params, items: [], next: 0, total: 0, status, loadingMore: false });

  async function loadMailboxes() {
    const r = await client.request([['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm']]);
    return result<{ list: Mailbox[]; state: string }>(r, 'm');
  }

  async function load() {
    const g = gen;
    set({ status: 'loading', error: undefined });
    try {
      const mb = await loadMailboxes();
      if (g !== gen) return;
      states.Mailbox = mb.state;
      set({ status: 'ready', mailboxes: mb.list });
    } catch (e) {
      if (g === gen) set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function fetchPage(params: ListParams, position: number, limit: number) {
    const c = listConditions(params, roles());
    if (!c) return { items: [] as ListItem[], total: 0, fetched: 0, emailState: undefined };
    const p = parseList(await client.request(listCalls(c, params.sort, position, limit)), position);
    return { items: [...p.pinned, ...p.others], total: p.total, fetched: p.fetched, emailState: p.emailState };
  }

  // Recharge le début de la liste (au moins autant de fils que déjà chargés). false : échec, l'ancienne liste reste.
  async function refreshList(params: ListParams): Promise<boolean> {
    const g = gen;
    const key = listKey(params);
    const a0 = actions;
    try {
      const p = await fetchPage(params, 0, Math.max(PAGE, cache.get(key)?.next ?? 0));
      if (g !== gen) return false;
      if (a0 !== actions && cache.get(key)?.status === 'ready') return false; // l'action rejouera la différence à sa fin
      states.Email ??= p.emailState;
      setList({ key, params, items: p.items, next: p.fetched, total: p.total, status: 'ready', loadingMore: false });
      return true;
    } catch {
      if (g !== gen) return false;
      const cur = cache.get(key);
      if (!cur || cur.status !== 'ready') setList(empty(params, 'error'));
      return false;
    }
  }

  async function showList(params: ListParams) {
    const key = listKey(params);
    if (state.list?.key === key) return;
    set({ list: cache.get(key) ?? empty(params, 'loading') });
    await refreshList(params);
  }

  async function retryList() {
    const l = state.list;
    if (!l) return;
    setList({ ...l, status: 'loading' });
    await refreshList(l.params);
  }

  async function loadMore() {
    const l = state.list;
    if (!l || l.status !== 'ready' || l.loadingMore || l.next >= l.total) return;
    const g = gen;
    setList({ ...l, loadingMore: true });
    try {
      const p = await fetchPage(l.params, l.next, PAGE);
      if (g !== gen) return;
      const cur = cache.get(l.key) ?? l;
      const known = new Set(cur.items.map((i) => i.threadId)); // écart n° 2 : aussi d'une page à l'autre
      setList({ ...cur, items: [...cur.items, ...p.items.filter((i) => !known.has(i.threadId))], next: cur.next + p.fetched, total: p.total, loadingMore: false });
    } catch {
      if (g === gen) setList({ ...(cache.get(l.key) ?? l), loadingMore: false });
    }
  }

  async function reloadThread(id: string): Promise<boolean> {
    const g = gen;
    const a0 = actions;
    try {
      const r = await client.request(threadCalls(id));
      if (g !== gen || state.thread?.id !== id) return false;
      if (a0 !== actions && state.thread.status === 'ready') return false;
      const ids = result<{ list: { emailIds: string[] }[] }>(r, 't').list[0]?.emailIds ?? [];
      const byId = new Map(result<{ list: FullEmail[] }>(r, 'e').list.map((e) => [e.id, e]));
      const emails = ids.flatMap((x) => byId.get(x) ?? []);
      set({ thread: { id, emails, status: emails.length ? 'ready' : 'error' } });
      return true;
    } catch {
      if (g === gen && state.thread?.id === id && state.thread.status === 'loading') set({ thread: { id, emails: [], status: 'error' } });
      return false;
    }
  }

  async function openThread(id: string) {
    if (state.thread?.id === id && state.thread.status !== 'error') return;
    set({ thread: { id, emails: [], status: 'loading' } });
    await reloadThread(id);
    const t = state.thread;
    if (t?.id === id && t.emails.some((e) => !e.keywords.$seen)) await act({ type: 'seen', on: true }, [id]).catch(() => undefined);
  }

  function closeThread() {
    if (state.thread) set({ thread: null });
  }

  // Fils visés → emails, et email représentatif de chaque fil : la ligne de la liste, sinon le dernier email (écart n° 5).
  function targets(threadIds: string[]) {
    const emails = new Map<string, string[]>();
    const t = state.thread;
    if (t && threadIds.includes(t.id) && t.emails.length) emails.set(t.id, t.emails.map((e) => e.id));
    const rows = new Map((state.list?.items ?? []).map((i) => [i.threadId, i]));
    const leads = new Set<string>();
    for (const id of threadIds) {
      const row = rows.get(id);
      if (row && !emails.has(id)) emails.set(id, row.emailIds);
      const ids = emails.get(id);
      if (ids?.length) leads.add(row?.id ?? ids[ids.length - 1]);
    }
    return { emailIds: [...emails.values()].flat(), leads };
  }

  function optimistic(a: Action, threadIds: string[], leads: Set<string>) {
    const rl = roles();
    const patch = <T extends EmailState>(e: T): T => {
      const p = a.type === 'destroy' ? null : patchFor(a, e, rl, leads.has(e.id));
      return p ? applyPatch(e, p) : e;
    };
    const l = state.list;
    if (l)
      setList({
        ...l,
        items: l.items.flatMap((i) => {
          if (!threadIds.includes(i.threadId)) return [i];
          if (a.type === 'destroy') return [];
          const next = patch(i);
          return inView(next, l.params.view, rl) ? [next] : [];
        }),
      });
    const t = state.thread;
    if (t && threadIds.includes(t.id)) set({ thread: { ...t, emails: t.emails.map(patch) } });
  }

  // Une seule création à la fois : des actions concurrentes partagent la même requête.
  async function ensureArchive(): Promise<string> {
    const have = roles().archive;
    if (have) return have;
    archiving ??= (async () => {
      const r = await client.request([
        ['Mailbox/set', { create: { ar: { name: 'Archive', role: 'archive' } } }, 's'],
        ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm'],
      ]);
      setResult(r, 's');
      const mb = result<{ list: Mailbox[]; state: string }>(r, 'm');
      states.Mailbox = mb.state;
      set({ mailboxes: mb.list });
    })().finally(() => (archiving = null));
    await archiving;
    return roles().archive!;
  }

  // `only` : l'action ne touche que les messages de cet expéditeur, jamais ceux de l'utilisateur (`except`).
  async function act(a: Action, threadIds: string[], only?: { from: string; except: string[] }): Promise<Undo | null> {
    const { emailIds, leads } = targets(threadIds);
    if (!emailIds.length) return null;
    const g = gen;
    const before = { list: state.list, thread: state.thread };
    const restore = () => {
      if (g !== gen) return;
      if (before.list && state.list?.key === before.list.key) setList(before.list);
      if (before.thread && state.thread?.id === before.thread.id) set({ thread: before.thread });
    };
    pending++;
    actions++;
    if (!only) optimistic(a, threadIds, leads); // avec `only`, le push met la liste à jour
    try {
      if (a.type === 'destroy') {
        // Seulement les emails du dossier affiché : un brouillon de réponse ne détruit pas le message reçu du même fil.
        const view = before.list?.params.view;
        const r = await client.request([['Email/get', { ids: emailIds, properties: ['mailboxIds', 'keywords'] }, 'g']]);
        const got = result<{ list: EmailState[]; state: string }>(r, 'g');
        const doomed = view ? got.list.filter((e) => inView(e, view, roles())).map((e) => e.id) : [];
        // Rien à détruire (vue inconnue, emails déplacés entre-temps) : échec visible, le catch remet les lignes.
        if (!doomed.length) throw new JmapError('nothingToDestroy');
        if (g !== gen) throw new JmapError('accountChanged');
        // ifInState : un email déplacé entre la lecture et la destruction fait échouer l'ensemble (stateMismatch).
        setResult(await client.request([['Email/set', { ifInState: got.state, destroy: doomed }, 'd']]), 'd');
        return null;
      }
      if (a.type === 'archive' || (a.type === 'label' && !a.on)) await ensureArchive();
      const rl = roles();
      const props = only ? ['mailboxIds', 'keywords', 'from'] : ['mailboxIds', 'keywords'];
      const r = await client.request([['Email/get', { ids: emailIds, properties: props }, 'g']]);
      const update: Record<string, Patch> = {};
      const snapshot: Record<string, Patch> = {};
      const mine = only?.except.map((x) => x.toLowerCase());
      for (const e of result<{ list: (EmailState & { from?: Address[] | null })[] }>(r, 'g').list) {
        if (only) {
          const senders = e.from ?? [];
          if (!senders.some((f) => matchesSender(only.from, f.email)) || senders.some((f) => mine!.includes(f.email.toLowerCase()))) continue;
        }
        const p = patchFor(a, e, rl, leads.has(e.id));
        if (!p) continue;
        update[e.id] = p;
        const inv = inversePatch(p, e);
        if (Object.keys(inv).length) snapshot[e.id] = inv;
      }
      if (!Object.keys(update).length) {
        restore();
        return null;
      }
      if (g !== gen) throw new JmapError('accountChanged'); // les ids sont ceux de l'ancien compte
      setResult(await client.request([['Email/set', { update }, 's']]), 's');
      return async () => {
        if (g !== gen) throw new JmapError('accountChanged');
        setResult(await client.request([['Email/set', { update: snapshot }, 'u']]), 'u');
        await sync();
      };
    } catch (e) {
      restore();
      throw e;
    } finally {
      if (g === gen) {
        pending--; // une action d'une session précédente a été remise à zéro par reset()
        void sync();
      }
    }
  }

  // Abonnée : sinon les clients IMAP la masquent (Stalwart crée les boîtes non abonnées).
  async function createLabel(name: string): Promise<string> {
    const r = await client.request([
      ['Mailbox/set', { create: { l: { name, isSubscribed: true } } }, 's'],
      ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm'],
    ]);
    const id = setResult(r, 's').created?.l?.id;
    if (!id) throw new JmapError('notCreated', name);
    const mb = result<{ list: Mailbox[]; state: string }>(r, 'm');
    states.Mailbox = mb.state;
    set({ mailboxes: mb.list });
    return id;
  }

  // Réglages → Étiquettes. Les boîtes sont relues dans la même requête (compteurs, ordre, noms).
  async function setMailboxes(calls: Invocation[]) {
    const r = await client.request([...calls, ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm']]);
    for (const [, , id] of calls) setResult(r, id);
    const mb = result<{ list: Mailbox[]; state: string }>(r, 'm');
    states.Mailbox = mb.state;
    set({ mailboxes: mb.list });
  }

  const renameLabel = (id: string, name: string) => setMailboxes([['Mailbox/set', { update: { [id]: { name } } }, 's']]);

  // Supprimer une étiquette ne supprime aucun message : ceux qui n'étaient que sous elle passent dans Archivés,
  // puis la boîte est détruite (onDestroyRemoveEmails ne retire alors plus que l'étiquette).
  async function deleteLabel(id: string) {
    if (state.mailboxes.some((m) => m.parentId === id)) throw new JmapError('mailboxHasChild', id);
    const g = gen;
    const same = () => {
      if (g !== gen) throw new JmapError('accountChanged', id); // les ids sont ceux de l'ancien compte
    };
    await ensureArchive();
    same();
    const archive = roles().archive!;
    // Messages déplacés par lots, chacun vérifié (setResult) avant de détruire : la boîte n'est détruite que vide
    // (sans onDestroyRemoveEmails), donc un message arrivé entre-temps fait échouer la destruction au lieu d'être perdu.
    let last = '';
    for (;;) {
      same();
      const r = await client.request([
        ['Email/query', { filter: { inMailbox: id }, position: 0, limit: LABEL_PAGE }, 'lq'],
        ['Email/get', { '#ids': { resultOf: 'lq', name: 'Email/query', path: '/ids' }, properties: ['mailboxIds'] }, 'lg'],
      ]);
      const list = result<{ list: EmailState[] }>(r, 'lg').list;
      if (!list.length) break;
      if (list[0].id === last) throw new JmapError('noProgress', id); // le lot précédent n'a rien retiré : pas de boucle infinie
      last = list[0].id;
      const update = Object.fromEntries(
        list.map((e) => [e.id, Object.keys(e.mailboxIds).filter((k) => e.mailboxIds[k]).length === 1 ? { [`mailboxIds/${archive}`]: true, [`mailboxIds/${id}`]: null } : { [`mailboxIds/${id}`]: null }]),
      );
      same();
      setResult(await client.request([['Email/set', { update }, 'a']]), 'a');
    }
    same();
    await setMailboxes([['Mailbox/set', { destroy: [id] }, 's']]);
    void sync();
  }

  // Arrivées (spec §7.4 Notifications) : emails créés depuis le dernier état, non lus, en réception.
  async function announce(ids: string[]) {
    const inbox = roles().inbox;
    if (!inbox || !newMail.size) return;
    const g = gen;
    let list: NewMail[];
    try {
      const r = await client.request([['Email/get', { ids: ids.slice(-ANNOUNCE_MAX), properties: ['id', 'threadId', 'from', 'subject', 'mailboxIds', 'keywords'] }, 'n']]);
      list = result<{ list: (NewMail & EmailState)[] }>(r, 'n').list.filter((e) => e.mailboxIds[inbox] && !e.keywords.$seen && !e.keywords.$draft).map(({ id, threadId, from, subject }) => ({ id, threadId, from, subject }));
    } catch {
      return; // annonce perdue : la liste, elle, est à jour
    }
    if (g !== gen || !list.length) return; // session terminée pendant la requête : arrivées de l'ancien compte ignorées
    for (const l of newMail) {
      try {
        l(list);
      } catch {
        // un écouteur défaillant ne prive pas les autres
      }
    }
  }

  async function syncOnce() {
    if (!states.Mailbox) return load();
    if (pending > 0) return; // reprise à la fin de l'action (finally → sync)
    const g = gen;
    try {
      const calls: Invocation[] = [['Mailbox/changes', { sinceState: states.Mailbox, maxChanges: 500 }, 'mc']];
      if (states.Email) calls.push(['Email/changes', { sinceState: states.Email, maxChanges: 500 }, 'ec']);
      const r = await client.request(calls);
      if (pending > 0) return; // une action a démarré pendant la requête : son état optimiste ne doit pas être écrasé
      const mc = result<Changes>(r, 'mc');
      const ec = states.Email ? result<Changes>(r, 'ec') : null;
      const changed = (c: Changes | null) => !!c && c.created.length + c.updated.length + c.destroyed.length > 0;
      let mailboxState = mc.newState;
      if (changed(mc)) {
        const mb = await loadMailboxes();
        if (g !== gen || pending > 0) return;
        mailboxState = mb.state;
        set({ mailboxes: mb.list });
      }
      let ok = true;
      if (changed(ec)) {
        const l = state.list;
        for (const k of [...cache.keys()]) if (k !== l?.key) cache.delete(k);
        if (l) ok = await refreshList(l.params);
        if (state.thread && !(await reloadThread(state.thread.id))) ok = false;
      }
      if (g !== gen) return;
      // États avancés seulement une fois les rechargements réussis : sinon le prochain sync rejoue la différence.
      states.Mailbox = mailboxState;
      if (ec && ok) states.Email = ec.newState;
      if (ec && ok) created.push(...ec.created); // annoncés une seule fois, à la fin de la synchronisation
      if (ok && (mc.hasMoreChanges || ec?.hasMoreChanges)) again = true; // sinon : boucle serrée tant que les rechargements échouent
    } catch (e) {
      if (g !== gen) return;
      if (e instanceof JmapError && e.type === 'cannotCalculateChanges') {
        delete states.Email;
        cache.clear();
        await load();
        const l = state.list;
        if (l) await refreshList(l.params);
        if (state.thread) await reloadThread(state.thread.id);
      }
      // Erreur transitoire (réseau, 5xx) : état conservé, le prochain évènement push réessaie.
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
        // Plusieurs pages de changements (hasMoreChanges) : une seule annonce pour toutes les arrivées, quand il n'y a plus rien à rejouer.
        if (!again && created.length) await announce(created.splice(0));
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
    onNewMail(listener: (list: NewMail[]) => void) {
      newMail.add(listener);
      return () => void newMail.delete(listener);
    },
    load,
    showList,
    retryList,
    loadMore,
    openThread,
    closeThread,
    act,
    ensureArchive,
    createLabel,
    renameLabel,
    deleteLabel,
    sync,
    reset() {
      gen++;
      created.length = 0;
      pending = 0;
      archiving = null;
      cache.clear();
      delete states.Mailbox;
      delete states.Email;
      set({ status: 'idle', mailboxes: [], list: null, thread: null, error: undefined });
    },
  };
}

export const useStore = (store: Store) => useSyncExternalStore(store.subscribe, store.getState);
