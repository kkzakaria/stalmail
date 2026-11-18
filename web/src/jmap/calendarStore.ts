// Cache JMAP de l'agenda (compte principal) : agendas, évènements maîtres, identités, occurrences de la plage affichée.
// Synchronisation par CalendarEvent/changes + Calendar/changes ; écritures suivies d'un sync (pas de mise à jour optimiste).
import { useSyncExternalStore } from 'react';
import { t } from '../strings';
import { JmapError, result, type Client, type Invocation } from './client';
import { BIRTHDAY_CALENDAR, BIRTHDAY_MARK, EVENT_PROPS, OCC_PROPS, reminderAlerts, type Cal, type CalEvent, type NewEvent, type Occurrence, type PartStat } from './calendar';
import { birthdayKey, isBirthdayCalendar, planBirthdays } from './birthdays';
import { byId, type Card } from './contacts';
import { eventToCreate, inviteAction, organizedByMe, replyAlerts, type ParsedEvent } from './invite';

export interface RangeState { after: string; before: string; status: 'loading' | 'ready' | 'error'; items: Occurrence[] }
export interface CalendarState {
  status: 'idle' | 'loading' | 'ready' | 'error' | 'off'; calendars: Cal[]; mainId: string; birthdaysId: string; events: CalEvent[];
  identities: string[]; // mailto: en minuscules, défaut en premier
  range: RangeState | null;
}
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }
type SetResult = { created?: Record<string, { id: string }>; notCreated?: Record<string, { type: string }>; notUpdated?: Record<string, { type: string }>; notDestroyed?: Record<string, { type: string }> };

const OPTS = { calendars: true };
const OFF_ERRORS = ['unknownMethod', 'forbidden', 'accountNotSupportedByMethod'];
const initial = (): CalendarState => ({ status: 'idle', calendars: [], mainId: '', birthdaysId: '', events: [], identities: [], range: null });
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
// Agendas Anniversaires (doublons possibles entre appareils) : le plus petit id fait foi.
const birthdayCals = (list: Cal[]) => list.filter((c) => isBirthdayCalendar(c) && !c.isDefault).sort(byId);
const BATCH = 100;

export function createCalendarStore(client: Pick<Client, 'request' | 'session'>) {
  let state = initial();
  const listeners = new Set<() => void>();
  let eventState = '';
  let calState = '';
  let gen = 0; // incrémenté par reset() : les réponses d'une session précédente sont ignorées
  let rangeSeq = 0; // la réponse d'une plage remplacée entre-temps est ignorée
  let syncing: Promise<void> | null = null;
  let queued: Promise<void> | null = null;
  let loading: Promise<void> | null = null;
  let birthdays: Promise<void> = Promise.resolve();
  let birthdayCards: Card[] | null = null; // liste en attente de la prochaine exécution
  let birthdayLast: Card[] | null = null; // dernière liste reçue : rejouée quand l'agenda change (sync)
  let birthdayStuck: string | null = null; // passage réussi mais état non conforme : signature (cartes + états JMAP)

  const set = (patch: Partial<CalendarState>) => {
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
  const calendarsPatch = (list: Cal[]) => ({
    calendars: list,
    mainId: list.find((c) => c.isDefault)?.id ?? '',
    birthdaysId: birthdayCals(list)[0]?.id ?? '',
  });

  // Un seul chargement à la fois : les appels concurrents partagent la promesse (sinon agendas en double).
  function load(): Promise<void> {
    if (loading) return loading;
    const p: Promise<void> = loadOnce().finally(() => {
      if (loading === p) loading = null;
    });
    return (loading = p);
  }

  async function loadOnce(retries = 3): Promise<void> {
    if (!client.session()?.calendars) return set({ status: 'off' });
    const g = gen;
    set({ status: 'loading' });
    try {
      const max = maxGet();
      const page = (position: number): Invocation[] => [
        ['CalendarEvent/query', { position, limit: max }, 'q'],
        ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' }, properties: EVENT_PROPS }, 'e'],
      ];
      const r = await call([['Calendar/get', { ids: null }, 'a'], ['ParticipantIdentity/get', {}, 'p'], ['Identity/get', {}, 'i'], ...page(0)]);
      if (g !== gen) return;
      // Agenda inaccessible (jeton sans le scope calendars, capacité absente) : 'off'. Toute autre erreur est transitoire : 'error'.
      const a = r.find((x) => x[2] === 'a');
      if (a?.[0] === 'error' && OFF_ERRORS.includes(String(a[1].type))) return set({ status: 'off' });
      const cals = result<{ list: Cal[]; state: string }>(r, 'a');
      let calendars = cals.list;
      calState = cals.state;
      // Agenda par défaut absent, agendas sans fuseau (agenda neuf de Stalwart) : réparés une fois, puis relus.
      const zone = browserZone();
      const create = calendars.some((c) => c.isDefault) ? undefined : { c: { name: t.calendar.main, timeZone: zone } };
      const update = Object.fromEntries(calendars.filter((c) => !c.timeZone).map((c) => [c.id, { timeZone: zone }]));
      if (create || Object.keys(update).length) {
        const rs = await call([
          ['Calendar/set', { ...(create && { create, onSuccessSetIsDefault: '#c' }), ...(Object.keys(update).length && { update }) }, 's'],
          ['Calendar/get', { ids: null }, 'a'],
        ]);
        if (g !== gen) return;
        ensureOk(result<SetResult>(rs, 's'));
        const again = result<{ list: Cal[]; state: string }>(rs, 'a');
        calendars = again.list;
        calState = again.state;
      }
      const seen = new Set<string>();
      const identities = [
        ...[...result<{ list: { calendarAddress: string; isDefault?: boolean }[] }>(r, 'p').list]
          .sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault)).map((p) => p.calendarAddress),
        ...result<{ list: { email: string }[] }>(r, 'i').list.map((i) => `mailto:${i.email}`),
      ].map((a) => a.toLowerCase()).filter((a) => !seen.has(a) && !!seen.add(a));
      const e = result<{ list: CalEvent[]; state: string }>(r, 'e');
      const events = [...e.list];
      // Pages suivantes ; agenda modifié entre deux pages (positions décalées) : on recommence, 3 fois au plus.
      const q0 = result<{ ids: string[]; queryState: string }>(r, 'q');
      for (let n = q0.ids.length, pos = n; n === max; pos += n) {
        const rp = await call(page(pos));
        const q = result<{ ids: string[]; queryState: string }>(rp, 'q');
        if (g !== gen) return;
        if (q.queryState !== q0.queryState) return retries ? loadOnce(retries - 1) : set({ status: 'error' });
        n = q.ids.length;
        events.push(...result<{ list: CalEvent[] }>(rp, 'e').list);
      }
      if (g !== gen) return;
      eventState = e.state;
      set({ status: 'ready', ...calendarsPatch(calendars), events, identities });
    } catch {
      if (g === gen) set({ status: 'error' });
    }
  }

  async function syncOnce() {
    // Chargement en cours : on l'attend, sans en relancer un second s'il finit 'off' ou 'error' (données fraîches ou échec récent).
    const pending = loading;
    if (pending) await pending;
    if (state.status === 'off') return;
    if (!eventState) return pending ? undefined : load();
    const g = gen;
    try {
      let events = state.events;
      let touched = false;
      let calsTouched = false;
      for (let more = true; more; ) {
        const r = await call([
          ['CalendarEvent/changes', { sinceState: eventState, maxChanges: maxGet() }, 'h'],
          ['Calendar/changes', { sinceState: calState }, 'k'],
        ]);
        const ch = result<Changes>(r, 'h');
        const kc = result<Changes>(r, 'k');
        const ids = [...ch.created, ...ch.updated];
        const calsChanged = kc.created.length + kc.updated.length + kc.destroyed.length > 0;
        const [fetched, cals] = await Promise.all([
          ids.length ? call([['CalendarEvent/get', { ids, properties: EVENT_PROPS }, 'g']]).then((x) => result<{ list: CalEvent[] }>(x, 'g').list) : [],
          calsChanged ? call([['Calendar/get', { ids: null }, 'a']]).then((x) => result<{ list: Cal[] }>(x, 'a').list) : null,
        ]);
        if (g !== gen) return;
        if (ids.length || ch.destroyed.length) {
          const gone = new Set([...ch.destroyed, ...ids]);
          events = [...events.filter((e) => !gone.has(e.id)), ...fetched];
          touched = true;
        }
        eventState = ch.newState;
        calState = kc.newState;
        more = ch.hasMoreChanges || kc.hasMoreChanges;
        if (cals) calsTouched = true;
        if (ids.length || ch.destroyed.length || cals) set({ events, ...(cals && calendarsPatch(cals)) }); // rien de changé : pas de rendu
      }
      // Changement venu d'un autre appareil (doublon, agenda supprimé…) : l'agenda Anniversaires est réévalué.
      if ((touched || calsTouched) && birthdayLast) void syncBirthdays(birthdayLast);
      if (touched && state.range) await showRange(state.range.after, state.range.before);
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

  // Occurrences d'une plage, répétitions dépliées par le serveur (plage affichée, rappels manqués).
  // ponytail : au-delà de maxObjectsInGet occurrences dans une plage, tronqué ; paginer si cela arrive.
  async function occurrences(after: string, before: string): Promise<Occurrence[]> {
    const r = await call([
      ['CalendarEvent/query', { filter: { after, before }, expandRecurrences: true, timeZone: browserZone(), limit: maxGet() }, 'q'],
      ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' }, properties: OCC_PROPS }, 'o'],
    ]);
    return result<{ list: Occurrence[] }>(r, 'o').list;
  }

  // Plage affichée.
  async function showRange(after: string, before: string) {
    if (!client.session()?.calendars || state.status === 'off') return;
    const g = gen;
    const seq = ++rangeSeq;
    const same = state.range?.after === after && state.range.before === before;
    set({ range: { after, before, status: 'loading', items: same ? state.range!.items : [] } });
    try {
      const items = await occurrences(after, before);
      if (g !== gen || seq !== rangeSeq) return;
      set({ range: { after, before, status: 'ready', items } });
    } catch {
      if (g === gen && seq === rangeSeq) set({ range: { after, before, status: 'error', items: state.range?.items ?? [] } });
    }
  }

  async function write(args: Record<string, unknown>, send: boolean) {
    const r = result<SetResult>(await call([['CalendarEvent/set', { ...args, sendSchedulingMessages: send }, 's']]), 's');
    ensureOk(r);
    await sync();
    return r;
  }

  async function create(ev: NewEvent, calendarId = state.mainId) {
    if (!calendarId) throw new JmapError('noCalendar');
    const r = await write({ create: { e: { ...ev, calendarIds: { [calendarId]: true } } } }, true);
    return r.created!.e.id;
  }

  // Patch JMAP : propriétés entières ou chemins (participants/<id>/participationStatus).
  async function update(id: string, patch: Record<string, unknown>, opts: { send?: boolean } = {}) {
    await write({ update: { [id]: patch } }, opts.send ?? true);
  }

  // send false : retrait local (évènement annulé), sans réponse ni annulation envoyée.
  async function destroy(id: string, opts: { send?: boolean } = {}) {
    await write({ destroy: [id] }, opts.send ?? true);
  }

  // Évènements de cet uid sur le serveur (avant de répondre à une invitation : le magasin peut être en retard).
  async function lookupUid(uid: string): Promise<CalEvent[]> {
    const r = await call([
      ['CalendarEvent/query', { filter: { uid } }, 'q'],
      ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' }, properties: EVENT_PROPS }, 'e'],
    ]);
    return result<{ list: CalEvent[] }>(r, 'e').list;
  }

  // Pièce text/calendar d'un message (compte principal) : premier évènement du blob.
  async function parse(blobId: string): Promise<ParsedEvent | undefined> {
    const r = result<{ parsed?: Record<string, ParsedEvent[]> | null }>(await call([['CalendarEvent/parse', { blobIds: [blobId] }, 'p']]), 'p');
    return r.parsed?.[blobId]?.[0];
  }

  // Réponse à une invitation : maîtres relus sur le serveur et décision recalculée juste avant d'écrire
  // (l'auto-ajout du serveur peut avoir eu lieu, ou le maître être devenu le mien, depuis l'affichage).
  // Dernier garde-fou : jamais d'écriture qui ferait de moi l'organisateur.
  async function respond(p: ParsedEvent, status: PartStat) {
    const masters = await lookupUid(p.uid);
    const a = inviteAction(p, masters, state.identities, '');
    if (a.kind !== 'reply') throw new JmapError('notOrganizer');
    const m = masters.find((e) => e.id === a.masterId);
    if (!m) {
      const ev = eventToCreate(p, a.key, status);
      if (organizedByMe(ev, state.identities)) throw new JmapError('notOrganizer');
      await create(ev);
      return;
    }
    if (organizedByMe(m, state.identities)) throw new JmapError('notOrganizer');
    const alerts = Object.keys(m.alerts ?? {}).length ? {} : replyAlerts(status, !!m.showWithoutTime);
    await update(m.id, { [`participants/${a.key}/participationStatus`]: status, ...alerts });
  }

  // « Retirer de l'agenda » sur une annulation reçue de l'organisateur : marquage local, rien d'envoyé.
  async function markCancelled(ids: string[]) {
    for (const id of ids) await update(id, { status: 'cancelled' }, { send: false });
  }

  // Agenda Anniversaires recopié depuis les contacts. Une exécution à la fois ; les appels pendant l'une d'elles
  // n'en relancent qu'une, avec la dernière liste. Toute erreur est journalisée, jamais propagée.
  // Appelée à chaque réémission des cartes et après chaque sync qui change l'agenda ; aucun passage (ni appel) quand
  // l'état local est déjà conforme, ou quand un passage réussi n'a pas pu y mener sans que rien ait changé depuis.
  function syncBirthdays(cards: Card[]): Promise<void> {
    birthdayLast = cards;
    if (birthdaysIdle(cards)) return birthdays;
    const queued = birthdayCards !== null;
    birthdayCards = cards;
    if (!queued) birthdays = birthdays.then(() => {
      const c = birthdayCards;
      birthdayCards = null;
      return c && !birthdaysIdle(c) ? birthdaysOnce(c) : undefined; // null : vidée par reset()
    });
    return birthdays;
  }

  const birthdaySig = (cards: Card[]) => `${birthdayKey(cards)}|${eventState}|${calState}`;
  const birthdaysIdle = (cards: Card[]) => birthdaysConverged(cards) || birthdayStuck === birthdaySig(cards);

  // Calculé sur l'état local, sans appel, avec la même sélection que le passage : un seul agenda, aucune écriture à faire.
  function birthdaysConverged(cards: Card[]) {
    const cals = birthdayCals(state.calendars);
    if (cals.length !== 1) return false;
    const p = planBirthdays(cards, state.events.filter((e) => e.calendarIds[cals[0].id]));
    return !p.create.length && !p.destroy.length && !Object.keys(p.update).length;
  }

  async function birthdaysOnce(cards: Card[]) {
    const g = gen;
    let failed = false; // refus ou erreur : réessayé au prochain appel
    const warn = (what: string, detail: unknown) => {
      console.warn(`anniversaires : ${what}`, detail);
      failed = true;
    };
    try {
      await sync();
      if (g !== gen || state.status !== 'ready') return;
      const [keep, ...dups] = birthdayCals(state.calendars);
      let id: string | undefined = keep?.id;
      if (!id) {
        const create = { b: { name: BIRTHDAY_CALENDAR, description: BIRTHDAY_MARK, color: '#d97757', timeZone: browserZone(), defaultAlertsWithoutTime: reminderAlerts('eve9') } };
        const r = result<SetResult>(await call([['Calendar/set', { create }, 's']]), 's');
        id = r.created?.b?.id;
        if (!id) return warn('agenda non créé', r.notCreated);
      } else if (dups.length) {
        const r = result<SetResult>(await call([['Calendar/set', { destroy: dups.map((c) => c.id), onDestroyRemoveEvents: true }, 's']]), 's');
        const bad = Object.values(r.notDestroyed ?? {}).filter((e) => e.type !== 'notFound');
        if (bad.length) warn('doublon non supprimé', bad);
      }
      await sync(); // plan sur un état frais
      if (g !== gen) return;
      const cal = id;
      const plan = planBirthdays(cards, state.events.filter((e) => e.calendarIds[cal]));
      type Op = { k: 'create' | 'update' | 'destroy'; id: string; v?: unknown };
      const ops: Op[] = [
        ...plan.destroy.map((x): Op => ({ k: 'destroy', id: x })),
        ...Object.entries(plan.update).map(([x, v]): Op => ({ k: 'update', id: x, v })),
        ...plan.create.map((e, i): Op => ({ k: 'create', id: `b${i}`, v: { ...e, calendarIds: { [cal]: true } } })),
      ];
      for (let i = 0; i < ops.length; i += BATCH) {
        const part = ops.slice(i, i + BATCH);
        const of = (k: Op['k']) => part.filter((o) => o.k === k);
        const r = result<SetResult>(await call([['CalendarEvent/set', {
          create: Object.fromEntries(of('create').map((o) => [o.id, o.v])),
          update: Object.fromEntries(of('update').map((o) => [o.id, o.v])),
          destroy: of('destroy').map((o) => o.id),
          sendSchedulingMessages: true, // aucun participant : rien n'est envoyé
        }, 's']]), 's');
        if (g !== gen) return;
        // Évènement déjà supprimé par un autre appareil : sans conséquence.
        const bad = { ...r.notCreated, ...r.notUpdated, ...Object.fromEntries(Object.entries(r.notDestroyed ?? {}).filter(([, e]) => e.type !== 'notFound')) };
        if (Object.keys(bad).length) warn('écritures refusées', bad);
      }
      if (ops.length) await sync();
      // Toujours non conforme après un passage réussi (serveur qui ne garde pas une écriture…) : pas de nouvel essai
      // tant que ni les cartes ni l'agenda ne changent, sinon un passage à chaque push.
      if (g === gen) birthdayStuck = failed || birthdaysConverged(cards) ? null : birthdaySig(cards);
    } catch (e) {
      warn('synchronisation impossible', e);
    }
  }

  function reset() {
    gen++;
    rangeSeq++;
    eventState = '';
    calState = '';
    syncing = null;
    queued = null;
    loading = null;
    birthdayCards = null; // aucune liste d'un compte précédent rejouée
    birthdayLast = null;
    birthdayStuck = null;
    state = initial();
    listeners.forEach((l) => l());
  }

  return {
    getState: () => state,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    load, sync, showRange, occurrences, create, update, destroy, lookupUid, parse, respond, markCancelled, syncBirthdays, reset,
  };
}

export type CalendarStore = ReturnType<typeof createCalendarStore>;
export const useCalendar = (s: CalendarStore) => useSyncExternalStore(s.subscribe, s.getState);
