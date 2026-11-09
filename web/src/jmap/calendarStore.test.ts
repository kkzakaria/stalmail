import { describe, expect, it, vi } from 'vitest';
import { JmapError, type Invocation } from './client';
import type { Cal, CalEvent } from './calendar';
import type { Card } from './contacts';
import { birthdayUid } from './birthdays';
import type { ParsedEvent } from './invite';
import { createCalendarStore } from './calendarStore';

type Args = Record<string, any>;
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const cal = (id: string, o: Partial<Cal> = {}): Cal => ({ id, name: id, description: null, color: null, isVisible: true, isDefault: false, timeZone: 'Europe/Paris', sortOrder: 0, ...o });
const ev = (id: string): CalEvent => ({ id, uid: `u-${id}`, calendarIds: { k1: true }, title: id, start: '2026-11-06T10:00:00', duration: 'PT1H', timeZone: 'Europe/Paris' });
const tick = () => new Promise((r) => setTimeout(r, 0));

// Faux serveur : évènements en mémoire, états incrémentés à chaque changement annoncé par setChanges.
function fake(opts: { calendars?: Cal[]; enabled?: boolean } = {}) {
  const db = new Map<string, CalEvent>();
  const log: { method: string; args: Args; calendars?: boolean }[] = [];
  let calendars = opts.calendars ?? [cal('k1', { isDefault: true })];
  let version = 1;
  let changes: { created: string[]; updated: string[]; destroyed: string[] } = { created: [], updated: [], destroyed: [] };
  let calChanges: string[] = [];
  let cannot = false;
  let calGetError = '';
  let httpError = false;
  let queried: string[] = [];
  const blobs = new Map<string, unknown>();
  let n = 0;
  const handle = (method: string, a: Args, id: string): Invocation => {
    switch (method) {
      case 'Calendar/get':
        if (calGetError) return ['error', { type: calGetError }, id];
        return [method, { list: calendars, state: `C${version}` }, id];
      case 'Calendar/set': {
        const created: Record<string, { id: string }> = {};
        for (const [k, v] of Object.entries<Args>(a.create ?? {})) {
          calendars = calendars.map((c) => ({ ...c, isDefault: a.onSuccessSetIsDefault ? false : c.isDefault }));
          calendars.push(cal('nk', { ...v, isDefault: a.onSuccessSetIsDefault === `#${k}` }));
          created[k] = { id: 'nk' };
        }
        for (const [cid, p] of Object.entries<Args>(a.update ?? {})) calendars = calendars.map((c) => (c.id === cid ? { ...c, ...p } : c));
        const destroyed: string[] = a.destroy ?? [];
        calendars = calendars.filter((c) => !destroyed.includes(c.id));
        return [method, { created, updated: a.update, destroyed }, id];
      }
      case 'ParticipantIdentity/get': return [method, { list: [{ id: 'p0', calendarAddress: 'mailto:Alice@a.fr', isDefault: true }] }, id];
      case 'Identity/get': return [method, { list: [{ id: 'i0', email: 'alice@a.fr' }, { id: 'i1', email: 'postmaster@a.fr' }] }, id];
      case 'CalendarEvent/query': {
        const all = [...db.keys()];
        queried = a.filter?.uid ? all.filter((k) => db.get(k)!.uid === a.filter.uid) : all.slice(a.position ?? 0, (a.position ?? 0) + (a.limit ?? all.length));
        return [method, { ids: queried, position: a.position ?? 0, queryState: `Q${db.size}` }, id];
      }
      case 'CalendarEvent/get': {
        const ids: string[] = a['#ids'] ? queried : a.ids;
        if (ids.length > 500) return ['error', { type: 'requestTooLarge' }, id];
        return [method, { list: ids.flatMap((i) => db.get(i) ?? []), state: `E${version}` }, id];
      }
      case 'CalendarEvent/parse':
        return [method, { parsed: Object.fromEntries((a.blobIds as string[]).filter((b) => blobs.has(b)).map((b) => [b, blobs.get(b)])) }, id];
      case 'CalendarEvent/changes':
        if (cannot) return ['error', { type: 'cannotCalculateChanges' }, id];
        return [method, { newState: `E${version}`, hasMoreChanges: false, ...changes }, id];
      case 'Calendar/changes':
        return [method, { newState: `C${version}`, hasMoreChanges: false, created: [], updated: calChanges, destroyed: [] }, id];
      case 'CalendarEvent/set': {
        const created: Record<string, { id: string }> = {};
        const notCreated: Record<string, { type: string }> = {};
        for (const [k, v] of Object.entries<Args>(a.create ?? {})) {
          if (v.title?.includes('BAD')) { notCreated[k] = { type: 'invalidProperties' }; continue; }
          const cid = `n${++n}`;
          db.set(cid, { ...v, id: cid } as CalEvent);
          created[k] = { id: cid };
        }
        if (a.update?.bad) return [method, { notUpdated: { bad: { type: 'invalidPatch' } } }, id];
        const notDestroyed = Object.fromEntries((a.destroy ?? []).filter((d: string) => !db.delete(d)).map((d: string) => [d, { type: 'notFound' }]));
        return [method, { created, notCreated, notDestroyed }, id];
      }
    }
    throw new Error(method);
  };
  const client = {
    session: () => ({ calendars: opts.enabled ?? true, maxObjectsInGet: 500 }) as any,
    request: async (calls: Invocation[], o?: { calendars?: boolean }) => {
      if (httpError) throw new JmapError('http', 'HTTP 500');
      calls.forEach(([m, a]) => log.push({ method: m, args: a, calendars: o?.calendars }));
      return calls.map(([m, a, id]) => handle(m, a, id));
    },
  };
  return {
    client, log, db, blobs,
    get calendars() { return calendars; },
    calls: (m: string) => log.filter((l) => l.method === m),
    setChanges: (c: Partial<typeof changes>, cals: string[] = []) => { version++; changes = { created: [], updated: [], destroyed: [], ...c }; calChanges = cals; },
    cannot: () => { cannot = true; },
    calGetError: (t: string) => { calGetError = t; },
    httpError: () => { httpError = true; },
  };
}

describe('calendarStore', () => {
  it('load : agendas, agenda principal, évènements et identités', async () => {
    const f = fake();
    f.db.set('e1', ev('e1'));
    const s = createCalendarStore(f.client);
    await s.load();
    expect(s.getState()).toMatchObject({ status: 'ready', mainId: 'k1', birthdaysId: '', events: [{ id: 'e1' }] });
    expect(s.getState().identities).toEqual(['mailto:alice@a.fr', 'mailto:postmaster@a.fr']);
    expect(f.log.every((l) => l.calendars)).toBe(true);
    expect(f.calls('Calendar/set')).toHaveLength(0);
  });

  it('load : agenda sans fuseau → fuseau du navigateur', async () => {
    const f = fake({ calendars: [cal('k1', { isDefault: true, timeZone: null })] });
    const s = createCalendarStore(f.client);
    await s.load();
    expect(f.calls('Calendar/set')[0].args.update).toEqual({ k1: { timeZone: TZ } });
    expect(s.getState().calendars[0].timeZone).toBe(TZ);
  });

  it('load : aucun agenda par défaut → création, désigné par onSuccessSetIsDefault', async () => {
    const f = fake({ calendars: [] });
    const s = createCalendarStore(f.client);
    await s.load();
    const set = f.calls('Calendar/set')[0].args;
    expect(set.create).toEqual({ c: { name: 'Agenda', timeZone: TZ } });
    expect(set.onSuccessSetIsDefault).toBe('#c');
    expect(s.getState()).toMatchObject({ status: 'ready', mainId: 'nk' });
  });

  it('load : agenda des anniversaires reconnu à sa description', async () => {
    const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: 'stalmail:birthdays' })] });
    const s = createCalendarStore(f.client);
    await s.load();
    expect(s.getState().birthdaysId).toBe('k2');
  });

  it('session sans agenda → off, sans aucun appel', async () => {
    const f = fake({ enabled: false });
    const s = createCalendarStore(f.client);
    await s.load();
    expect(s.getState().status).toBe('off');
    expect(f.log).toHaveLength(0);
  });

  it.each(['forbidden', 'unknownMethod'])('Calendar/get en erreur %s → off', async (type) => {
    const f = fake();
    f.calGetError(type);
    const s = createCalendarStore(f.client);
    await s.load();
    expect(s.getState().status).toBe('off');
  });

  it('Calendar/get en erreur serverFail → error (transitoire, pas de reconnexion)', async () => {
    const f = fake();
    f.calGetError('serverFail');
    const s = createCalendarStore(f.client);
    await s.load();
    expect(s.getState().status).toBe('error');
  });

  it('load et sync simultanés au démarrage : un seul Calendar/get, même si le chargement finit off', async () => {
    for (const err of ['', 'unknownMethod']) {
      const f = fake();
      if (err) f.calGetError(err);
      const s = createCalendarStore(f.client);
      await Promise.all([s.load(), s.sync()]);
      expect(f.calls('Calendar/get')).toHaveLength(1);
      expect(s.getState().status).toBe(err ? 'off' : 'ready');
    }
  });

  it('HTTP 500 → error', async () => {
    const f = fake();
    f.httpError();
    const s = createCalendarStore(f.client);
    await s.load();
    expect(s.getState().status).toBe('error');
  });

  it('load : 520 évènements en 2 pages', async () => {
    const f = fake();
    for (let i = 0; i < 520; i++) f.db.set(`e${i}`, ev(`e${i}`));
    const s = createCalendarStore(f.client);
    await s.load();
    expect(s.getState().events).toHaveLength(520);
    expect(f.calls('CalendarEvent/query').map((l) => l.args.position)).toEqual([0, 500]);
  });

  it('sync sans changement : aucun query, /get ni Calendar/get', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    await s.showRange('2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z');
    f.log.length = 0;
    let renders = 0;
    s.subscribe(() => renders++);
    await s.sync();
    expect(f.log.map((l) => l.method).sort()).toEqual(['Calendar/changes', 'CalendarEvent/changes']);
    expect(renders).toBe(0);
  });

  it('sync : créés, modifiés, détruits appliqués, puis la plage est relue', async () => {
    const f = fake();
    f.db.set('e1', ev('e1'));
    f.db.set('e2', ev('e2'));
    const s = createCalendarStore(f.client);
    await s.load();
    await s.showRange('2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z');
    f.db.set('e3', ev('e3'));
    f.db.set('e1', { ...ev('e1'), title: 'neuf' });
    f.db.delete('e2');
    f.setChanges({ created: ['e3'], updated: ['e1'], destroyed: ['e2'] }, ['k1']);
    f.log.length = 0;
    await s.sync();
    expect(s.getState().events.map((e) => [e.id, e.title]).sort()).toEqual([['e1', 'neuf'], ['e3', 'e3']]);
    expect(f.calls('Calendar/get')).toHaveLength(1);
    expect(f.calls('CalendarEvent/query')[0].args).toMatchObject({ filter: { after: '2026-11-01T00:00:00Z' }, expandRecurrences: true });
  });

  it('sync : cannotCalculateChanges → rechargement', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    f.cannot();
    f.db.set('e9', ev('e9'));
    await s.sync();
    expect(s.getState().events.map((e) => e.id)).toEqual(['e9']);
  });

  it('showRange : expandRecurrences, after, before, fuseau du navigateur', async () => {
    const f = fake();
    f.db.set('e1', ev('e1'));
    const s = createCalendarStore(f.client);
    await s.load();
    await s.showRange('2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z');
    expect(f.calls('CalendarEvent/query').at(-1)!.args).toMatchObject({ filter: { after: '2026-11-01T00:00:00Z', before: '2026-12-01T00:00:00Z' }, expandRecurrences: true, timeZone: TZ, limit: 500 });
    expect(f.calls('CalendarEvent/get').at(-1)!.args.properties).toContain('baseEventId');
    expect(s.getState().range).toMatchObject({ status: 'ready', items: [{ id: 'e1' }] });
  });

  it('deux showRange : seule la seconde reste', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    const base = f.client.request;
    // La première plage répond après la seconde.
    f.client.request = async (c, o) => ((c[0][1] as Args).filter?.after === '2026-10-01T00:00:00Z' && (await tick()), base(c, o));
    const a = s.showRange('2026-10-01T00:00:00Z', '2026-11-01T00:00:00Z');
    const b = s.showRange('2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z');
    await Promise.all([a, b]);
    await tick();
    expect(s.getState().range).toMatchObject({ after: '2026-11-01T00:00:00Z', status: 'ready' });
  });

  it('create : sendSchedulingMessages et agenda principal', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    const { id: _, calendarIds: __, ...body } = ev('x');
    const id = await s.create(body);
    const set = f.calls('CalendarEvent/set')[0].args;
    expect(set.sendSchedulingMessages).toBe(true);
    expect(Object.values<Args>(set.create)[0].calendarIds).toEqual({ k1: true });
    expect(id).toBe('n1');
  });

  it('update : send false transmis ; refus → JmapError', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    await s.update('e1', { alerts: null }, { send: false });
    expect(f.calls('CalendarEvent/set')[0].args).toMatchObject({ update: { e1: { alerts: null } }, sendSchedulingMessages: false });
    await expect(s.update('bad', {})).rejects.toMatchObject({ type: 'invalidPatch' });
    expect(f.calls('CalendarEvent/set')[1].args.sendSchedulingMessages).toBe(true);
  });

  it('destroy : send par défaut, send false transmis (retrait local d\'un évènement annulé)', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    f.db.set('e1', ev('e1'));
    f.db.set('e2', ev('e2'));
    await s.destroy('e1');
    await s.destroy('e2', { send: false });
    const sets = f.calls('CalendarEvent/set').map((c) => c.args);
    expect(sets[0]).toMatchObject({ destroy: ['e1'], sendSchedulingMessages: true });
    expect(sets[1]).toMatchObject({ destroy: ['e2'], sendSchedulingMessages: false });
  });

  it('lookupUid : filtre uid sur le serveur, maîtres absents du magasin compris', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    f.db.set('e7', { ...ev('e7'), uid: 'abc' });
    const found = await s.lookupUid('abc');
    expect(f.calls('CalendarEvent/query').at(-1)!.args.filter).toEqual({ uid: 'abc' });
    expect(found.map((e) => e.id)).toEqual(['e7']);
    expect(s.getState().events).toHaveLength(0);
  });

  // Invitation reçue : alice (ParticipantIdentity mailto:Alice@a.fr) invitée par org@o.fr.
  const invite = (o: Partial<ParsedEvent> = {}): ParsedEvent => ({
    id: null as unknown as string, calendarIds: null as unknown as Record<string, true>, uid: 'inv', method: 'request', title: 'Réunion',
    start: '2026-11-20T10:00:00', duration: 'PT1H', timeZone: 'Europe/Paris', organizerCalendarAddress: 'mailto:org@o.fr',
    participants: { o: { calendarAddress: 'mailto:org@o.fr' }, a: { calendarAddress: 'mailto:alice@a.fr', participationStatus: 'needs-action' } }, ...o,
  });
  const copy = (o: Partial<CalEvent> = {}): CalEvent => ({ ...invite(), method: undefined, id: 'm1', calendarIds: { k1: true }, isOrigin: false,
    participants: { k: { calendarAddress: 'mailto:alice@a.fr', participationStatus: 'needs-action' } }, ...o } as CalEvent);

  it('parse : premier évènement du blob ; blob illisible → undefined', async () => {
    const f = fake();
    f.blobs.set('b1', [invite(), invite({ uid: 'other' })]);
    const s = createCalendarStore(f.client);
    expect((await s.parse('b1'))?.uid).toBe('inv');
    expect(f.calls('CalendarEvent/parse')[0]).toMatchObject({ args: { blobIds: ['b1'] }, calendars: true });
    expect(await s.parse('b2')).toBeUndefined();
  });

  it('respond : maître sur le serveur mais absent du magasin → update (avec le rappel par défaut), jamais create', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    f.db.set('m1', copy()); // auto-ajouté par le serveur, pas encore synchronisé
    expect(s.getState().events).toHaveLength(0);
    await s.respond(invite(), 'accepted');
    const sets = f.calls('CalendarEvent/set');
    expect(sets).toHaveLength(1);
    expect(sets[0].args.create).toBeUndefined();
    expect(sets[0].args.sendSchedulingMessages).toBe(true);
    const patch = sets[0].args.update.m1;
    expect(patch['participants/k/participationStatus']).toBe('accepted');
    expect(patch.alerts.a.trigger.offset).toBe('-PT15M');
    expect(patch.useDefaultAlerts).toBe(false);
  });

  it('respond : maître avec un rappel → statut seul', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    f.db.set('m1', copy({ alerts: { z: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT1H' }, action: 'display' } } }));
    await s.respond(invite(), 'declined');
    expect(f.calls('CalendarEvent/set')[0].args.update.m1).toEqual({ 'participants/k/participationStatus': 'declined' });
  });

  it('respond : refus sur un maître sans rappel → statut seul, aucun rappel ajouté', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    f.db.set('m1', copy());
    await s.respond(invite(), 'declined');
    expect(f.calls('CalendarEvent/set')[0].args.update.m1).toEqual({ 'participants/k/participationStatus': 'declined' });
  });

  it('respond : invitation dont l’organisateur est moi → notOrganizer, aucune écriture', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    await expect(s.respond(invite({ organizerCalendarAddress: 'mailto:ALICE@a.fr' }), 'accepted')).rejects.toMatchObject({ type: 'notOrganizer' });
    await expect(s.respond(invite({ participants: { a: { calendarAddress: 'mailto:alice@a.fr', roles: { owner: true } } } }), 'accepted')).rejects.toMatchObject({ type: 'notOrganizer' });
    expect(f.calls('CalendarEvent/set')).toHaveLength(0);
  });

  it('respond : aucun maître → create avec sendSchedulingMessages', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    await s.respond(invite(), 'tentative');
    const set = f.calls('CalendarEvent/set')[0].args;
    expect(set.sendSchedulingMessages).toBe(true);
    const created = Object.values<Args>(set.create)[0];
    expect(created).toMatchObject({ uid: 'inv', calendarIds: { k1: true }, participants: { a: { participationStatus: 'tentative' } } });
    expect(created).not.toHaveProperty('method');
    expect(created).not.toHaveProperty('id');
  });

  it('respond : maître devenu le mien entre l’affichage et le clic → notOrganizer, aucune écriture', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    f.db.set('m1', copy({ isOrigin: true }));
    await expect(s.respond(invite(), 'accepted')).rejects.toMatchObject({ type: 'notOrganizer' });
    expect(f.calls('CalendarEvent/set')).toHaveLength(0);
  });

  it('markCancelled : status cancelled sans message envoyé', async () => {
    const f = fake();
    const s = createCalendarStore(f.client);
    await s.load();
    await s.markCancelled(['m1']);
    expect(f.calls('CalendarEvent/set')[0].args).toMatchObject({ update: { m1: { status: 'cancelled' } }, sendSchedulingMessages: false });
  });

  describe('syncBirthdays', () => {
    const MARK = 'stalmail:birthdays';
    const person = (i: number, o: Partial<Card> = {}): Card => ({
      id: `c${i}`, uid: `u${i}`, addressBookIds: { b: true }, name: { full: `P${i}` }, anniversaries: { k: { kind: 'birth', date: { month: 3, day: 14 } } }, ...o,
    });
    const bday = (id: string, cardUid: string, k: string): CalEvent => ({
      id, uid: birthdayUid(cardUid, 'k'), calendarIds: { [k]: true }, title: 'x', start: '2000-03-14T00:00:00', showWithoutTime: true, duration: 'P1D',
      recurrenceRule: { frequency: 'yearly' } as CalEvent['recurrenceRule'],
    });

    it('aucun agenda marqué → création (description, rappel la veille à 9 h), puis évènements dedans', async () => {
      const f = fake();
      const s = createCalendarStore(f.client);
      await s.load();
      await s.syncBirthdays([person(1)]);
      const c = f.calls('Calendar/set')[0].args.create;
      expect(Object.values<Args>(c)[0]).toEqual({
        name: 'Anniversaires', description: MARK, color: '#d97757', timeZone: TZ,
        defaultAlertsWithoutTime: { a: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT15H', relativeTo: 'start' }, action: 'display' } },
      });
      const set = f.calls('CalendarEvent/set')[0].args;
      expect(Object.values<Args>(set.create)).toEqual([expect.objectContaining({ uid: birthdayUid('u1', 'k'), calendarIds: { nk: true } })]);
    });

    it('deux agendas marqués → le second détruit avec ses évènements ; plan sur le premier, après un sync', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k10', { description: MARK }), cal('k2', { description: MARK })] });
      f.db.set('e1', bday('e1', 'u1', 'k2'));
      f.db.set('e2', bday('e2', 'gone', 'k2'));
      const s = createCalendarStore(f.client);
      await s.load();
      expect(s.getState().birthdaysId).toBe('k2');
      f.log.length = 0;
      await s.syncBirthdays([person(1)]);
      expect(f.calls('Calendar/set')[0].args).toEqual({ destroy: ['k10'], onDestroyRemoveEvents: true });
      const order = f.log.map((l) => l.method);
      expect(order.indexOf('CalendarEvent/changes')).toBeGreaterThan(-1);
      expect(order.indexOf('CalendarEvent/changes')).toBeLessThan(order.indexOf('CalendarEvent/set'));
      const set = f.calls('CalendarEvent/set')[0].args;
      expect(set.destroy).toEqual(['e2']);
      expect(set.update).toEqual({ e1: { title: 'Anniversaire de P1' } });
      expect(set.create).toEqual({});
    });

    it('destroy en notFound, un notCreated : les autres lots passent, aucune exception, console.warn', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      f.db.set('e9', bday('e9', 'gone', 'k2'));
      const s = createCalendarStore(f.client);
      await s.load();
      f.db.delete('e9'); // supprimé entre-temps par un autre appareil
      await s.syncBirthdays([person(0, { name: { full: 'BAD' } }), ...Array.from({ length: 100 }, (_, i) => person(i + 1))]);
      const sets = f.calls('CalendarEvent/set').map((c) => c.args);
      expect(sets).toHaveLength(2);
      expect(sets.reduce((n, a) => n + Object.keys(a.create ?? {}).length + (a.destroy ?? []).length, 0)).toBe(102);
      expect(f.db.size).toBe(100);
      expect(warn).toHaveBeenCalledTimes(1);
      f.httpError();
      await expect(s.syncBirthdays([])).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(2);
      warn.mockRestore();
    });

    it('appels simultanés : une exécution à la fois, la dernière liste l’emporte', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      const s = createCalendarStore(f.client);
      await s.load();
      const first = s.syncBirthdays([person(1)]);
      await Promise.resolve(); // la première exécution a commencé
      await Promise.all([first, s.syncBirthdays([person(2)]), s.syncBirthdays([person(3)])]);
      const uids = f.calls('CalendarEvent/set').flatMap((c) => Object.values<Args>(c.args.create ?? {}).map((e) => e.uid));
      expect(uids).toEqual([birthdayUid('u1', 'k'), birthdayUid('u3', 'k')]);
    });

    it('cartes réémises à l’identique (tableau neuf) : aucun nouveau passage ; changées : un passage', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      f.db.set('b1', { ...bday('b1', 'u1', 'k2'), title: 'Anniversaire de P1' }); // état déjà conforme
      const s = createCalendarStore(f.client);
      await s.load();
      await s.syncBirthdays([person(1)]);
      const n = f.log.length;
      await s.syncBirthdays([person(1)]);
      await s.syncBirthdays([{ ...person(1), phones: { p: { number: '01' } } }]);
      expect(f.log.length).toBe(n);
      await s.syncBirthdays([person(1, { name: { full: 'Autre' } })]);
      expect(f.log.length).toBeGreaterThan(n);
    });

    it('passage refusé : la même liste réessaie', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      const s = createCalendarStore(f.client);
      await s.load();
      const bad = [person(1, { name: { full: 'BAD' } })];
      await s.syncBirthdays(bad);
      expect(warn).toHaveBeenCalledTimes(1);
      await s.syncBirthdays(bad);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(f.calls('CalendarEvent/set')).toHaveLength(2);
      warn.mockRestore();
    });

    it('reset : la liste en attente d’un compte précédent n’est pas rejouée', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      const s = createCalendarStore(f.client);
      await s.load();
      const first = s.syncBirthdays([person(1)]);
      await Promise.resolve(); // la première exécution a commencé
      const queued = s.syncBirthdays([person(2)]);
      s.reset();
      await Promise.all([first, queued]);
      const uids = f.calls('CalendarEvent/set').flatMap((c) => Object.values<Args>(c.args.create ?? {}).map((e) => e.uid));
      expect(uids).not.toContain(birthdayUid('u2', 'k'));
      // La dernière liste est oubliée aussi : un sync du nouveau compte ne la rejoue pas.
      await s.load();
      f.setChanges({}, ['k2']);
      await s.sync();
      await tick();
      expect(f.calls('CalendarEvent/set').flatMap((c) => Object.values<Args>(c.args.create ?? {}).map((e) => e.uid))).not.toContain(birthdayUid('u2', 'k'));
    });

    it('mêmes cartes, mais deux agendas marqués dans l’état : un passage détruit le doublon', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      const s = createCalendarStore(f.client);
      await s.load();
      await s.syncBirthdays([person(1)]);
      f.calendars.push(cal('k3', { description: MARK })); // créé en même temps par un autre appareil
      f.setChanges({}, ['k3']);
      await s.sync();
      f.log.length = 0;
      await s.syncBirthdays([person(1)]);
      expect(f.calls('Calendar/set')[0].args).toEqual({ destroy: ['k3'], onDestroyRemoveEvents: true });
    });

    it('mêmes cartes, mais évènement en double dans l’état : un passage le détruit ; état conforme : aucun appel', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      const ok = { ...bday('b1', 'u1', 'k2'), title: 'Anniversaire de P1' };
      f.db.set('b1', ok);
      const s = createCalendarStore(f.client);
      await s.load();
      await s.syncBirthdays([person(1)]);
      expect(f.calls('CalendarEvent/set')).toHaveLength(0); // déjà conforme
      f.db.set('b2', { ...ok, id: 'b2' }); // même uid écrit par un autre appareil
      f.setChanges({ created: ['b2'] });
      await s.sync();
      f.log.length = 0;
      await s.syncBirthdays([person(1)]);
      expect(f.calls('CalendarEvent/set')[0].args.destroy).toEqual(['b2']);
      f.db.delete('b2');
      f.setChanges({ destroyed: ['b2'] });
      await s.sync();
      f.log.length = 0;
      await s.syncBirthdays([person(1)]);
      expect(f.log).toHaveLength(0);
    });

    it('cartes réémises d’abord, doublon distant reçu ensuite par le sync de l’agenda : un passage le retire', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      const ok = { ...bday('b1', 'u1', 'k2'), title: 'Anniversaire de P1' };
      f.db.set('b1', ok);
      const s = createCalendarStore(f.client);
      await s.load();
      await s.syncBirthdays([person(1)]); // push : contacts d'abord, agenda pas encore à jour
      f.log.length = 0;
      f.db.set('b2', { ...ok, id: 'b2' });
      f.setChanges({ created: ['b2'] });
      await s.sync(); // le doublon arrive par l'agenda
      await tick();
      expect(f.calls('CalendarEvent/set')[0]?.args.destroy).toEqual(['b2']);
    });

    it('serveur qui ne converge jamais : pas de passage à chaque push, un seul quand l’agenda change', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true }), cal('k2', { description: MARK })] });
      const s = createCalendarStore(f.client);
      await s.load();
      await s.syncBirthdays([person(1)]); // créé, mais jamais renvoyé dans l'état (faux serveur sans changes)
      expect(f.calls('CalendarEvent/set')).toHaveLength(1);
      for (let i = 0; i < 3; i++) await s.syncBirthdays([person(1)]); // pushs sans changement d'agenda
      await s.sync();
      await tick();
      expect(f.calls('CalendarEvent/set')).toHaveLength(1);
      f.setChanges({}, ['k2']); // l'agenda change : un nouvel essai
      await s.sync();
      await tick();
      expect(f.calls('CalendarEvent/set')).toHaveLength(2);
      await s.syncBirthdays([person(1)]);
      expect(f.calls('CalendarEvent/set')).toHaveLength(2);
    });

    it('agenda par défaut portant le marqueur : ignoré, l’état reste conforme (aucun appel)', async () => {
      const f = fake({ calendars: [cal('k1', { isDefault: true, description: MARK }), cal('k2', { description: MARK })] });
      f.db.set('b1', { ...bday('b1', 'u1', 'k2'), title: 'Anniversaire de P1' });
      const s = createCalendarStore(f.client);
      await s.load();
      f.log.length = 0;
      await s.syncBirthdays([person(1)]);
      expect(f.log).toHaveLength(0);
    });
  });
});
