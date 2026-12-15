import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { applyPatch, type EmailState, type ListParams, type Mailbox, type Patch } from './mail';
import { createStore } from './store';

type Args = Record<string, any>;
type Res = Record<string, unknown> | ['error', Record<string, unknown>];
type Item = EmailState & { threadId: string; subject: string; from: { email: string }[] | null; to: null; receivedAt: string; preview: string; hasAttachment: boolean };

const mb = (id: string, role: string | null, name = id): Mailbox => ({ id, name, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });
const MAILBOXES = [mb('in', 'inbox'), mb('tr', 'trash'), mb('jk', 'junk'), mb('lb', null, 'Projets')];
const item = (n: number, more: Partial<Item> = {}): Item => ({
  id: `e${n}`, threadId: `t${n}`, mailboxIds: { in: true }, keywords: {}, subject: `S${n}`, from: null, to: null,
  receivedAt: '2026-10-01T00:00:00Z', preview: '', hasAttachment: false, ...more,
});
const folder = (f: 'inbox' | 'archive' | 'trash'): ListParams => ({ view: { kind: 'folder', folder: f }, chip: 'all', date: { id: 'all' }, sort: 'desc' });
const LABEL: ListParams = { ...folder('inbox'), view: { kind: 'label', id: 'lb' } };
const noChange = (newState: string) => ({ newState, created: [], updated: [], destroyed: [], hasMoreChanges: false });

// Faux serveur JMAP : la requête « o » filtre sur inMailbox, un fil par threadId ; chaque Email/set change l'état Email.
function fakeServer(emails: Item[]) {
  const db = new Map(emails.map((e) => [e.id, e]));
  const log: { method: string; args: Args; id: string }[] = [];
  let boxes = MAILBOXES;
  let page: string[] = [];
  let thread = '';
  let version = 1;
  let fail = false;
  let gate: Promise<void> | null = null;
  let created: string[] = [];
  const inBox = (box: string) => [...db.values()].filter((e) => e.mailboxIds[box]).map((e) => e.id);
  const threadOf = (tid: string) => [...db.values()].filter((e) => e.threadId === tid).map((e) => e.id);
  const h: Record<string, (a: Args, id: string) => Res> = {
    'Mailbox/get': () => ({ list: boxes, state: 'M1' }),
    'Mailbox/set': (a) => {
      if (a.update) {
        const [bid, v] = Object.entries(a.update as Record<string, { name: string }>)[0];
        if (boxes.some((b) => b.name === v.name)) return { notUpdated: { [bid]: { type: 'invalidProperties' } } };
        boxes = boxes.map((b) => (b.id === bid ? { ...b, name: v.name } : b));
        return { updated: { [bid]: null } };
      }
      if (a.destroy) {
        const bid = (a.destroy as string[])[0];
        const inside = inBox(bid);
        if (inside.length && !a.onDestroyRemoveEmails) return { notDestroyed: { [bid]: { type: 'mailboxHasEmail' } } };
        for (const eid of inside) {
          const { [bid]: _, ...rest } = db.get(eid)!.mailboxIds;
          if (Object.keys(rest).length) db.set(eid, { ...db.get(eid)!, mailboxIds: rest });
          else db.delete(eid);
        }
        boxes = boxes.filter((b) => b.id !== bid);
        return { destroyed: [bid] };
      }
      const [k, v] = Object.entries(a.create as Record<string, { name: string; role?: string }>)[0];
      const id = v.role ?? 'new';
      boxes = [...boxes, mb(id, v.role ?? null, v.name)];
      return { created: { [k]: { id } } };
    },
    'Email/query': (a, id) => {
      if (id === 'p') return { ids: [] };
      if (id === 'lq') return { ids: (page = inBox(a.filter.inMailbox).slice(a.position, a.position + a.limit)) };
      const box = (a.filter.conditions as Args[]).find((c) => c.inMailbox)?.inMailbox ?? 'in';
      const all = inBox(box);
      const pos = a.position ?? 0;
      page = all.slice(pos, pos + a.limit);
      return { ids: page, total: all.length, position: pos };
    },
    'Email/get': (a, id) => {
      if (id === 'pg') return { list: [], state: `E${version}` };
      const ids: string[] = id === 'og' || id === 'lg' ? page : id === 'e' ? threadOf(thread) : a.ids;
      return { list: ids.flatMap((x) => db.get(x) ?? []), state: `E${version}` };
    },
    'Thread/get': (a, id) => {
      if (id === 'pt') return { list: [] };
      const tids: string[] = id === 'ot' ? [...new Set(page.map((x) => db.get(x)!.threadId))] : a.ids;
      if (id === 't') thread = tids[0];
      return { list: tids.filter((tid) => threadOf(tid).length).map((tid) => ({ id: tid, emailIds: threadOf(tid) })) };
    },
    'Email/set': (a) => {
      if (a.ifInState && a.ifInState !== `E${version}`) return ['error', { type: 'stateMismatch' }];
      const update = (a.update ?? {}) as Record<string, Patch>;
      if (fail) return { notUpdated: Object.fromEntries(Object.keys(update).map((k) => [k, { type: 'serverFail' }])) };
      for (const [eid, p] of Object.entries(update)) db.set(eid, applyPatch(db.get(eid)!, p));
      for (const eid of (a.destroy ?? []) as string[]) db.delete(eid);
      version++;
      return { updated: Object.fromEntries(Object.keys(update).map((k) => [k, null])), destroyed: a.destroy ?? [] };
    },
    'Mailbox/changes': () => noChange('M1'),
    'Email/changes': (a) => (a.sinceState === `E${version}` ? noChange(a.sinceState) : { ...noChange(`E${version}`), updated: ['x'], created: created.splice(0) }),
  };
  return {
    db,
    h,
    calls: (m: string) => log.filter((l) => l.method === m),
    bump: () => void version++,
    // Message livré par le serveur (signalé comme créé au prochain Email/changes).
    arrive(e: Item) {
      db.set(e.id, e);
      created.push(e.id);
      version++;
    },
    setFail: (on: boolean) => void (fail = on),
    hold() {
      let open!: () => void;
      gate = new Promise<void>((r) => (open = r));
      return () => {
        gate = null;
        open();
      };
    },
    request: async (calls: Invocation[]) => {
      if (gate) await gate;
      return calls.map(([m, args, id]): Invocation => {
        log.push({ method: m, args, id });
        const r = h[m](args as Args, id);
        return Array.isArray(r) ? [r[0], r[1], id] : [m, r, id];
      });
    },
  };
}

async function ready(srv: ReturnType<typeof fakeServer>, params = folder('inbox')) {
  const s = createStore(srv);
  await s.load();
  await s.showList(params);
  return s;
}
const threads = (s: ReturnType<typeof createStore>) => s.getState().list!.items.map((i) => i.threadId);

describe('nouveaux messages (notifications)', () => {
  it('signalés après synchronisation : seulement ceux arrivés non lus en réception', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    const seen: string[][] = [];
    const off = s.onNewMail((list) => seen.push(list.map((e) => e.id)));
    srv.arrive(item(2, { subject: 'Bonjour' }));
    srv.arrive(item(3, { keywords: { $seen: true } })); // déjà lu ailleurs
    srv.arrive(item(4, { mailboxIds: { jk: true } })); // indésirable
    srv.arrive(item(5, { mailboxIds: { dr: true }, keywords: { $draft: true } })); // brouillon
    await s.sync(); // l'annonce fait partie de la synchronisation : rien à attendre de plus
    expect(seen).toEqual([['e2']]);
    expect(srv.calls('Email/get').at(-1)!.args).toMatchObject({ ids: ['e2', 'e3', 'e4', 'e5'] });
    off();
    srv.arrive(item(6));
    await s.sync();
    expect(seen).toHaveLength(1);
  });

  it('sync demandée pendant l’annonce : le changement est synchronisé, pas perdu', async () => {
    const srv = fakeServer([item(1)]);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let held = false;
    const s = createStore({ request: (calls: Invocation[]) => (calls[0][2] === 'n' && (held = true) ? gate : Promise.resolve()).then(() => srv.request(calls)) });
    await s.load();
    await s.showList(folder('inbox'));
    const seen: string[] = [];
    s.onNewMail((list) => seen.push(...list.map((e) => e.id)));
    srv.arrive(item(2));
    const first = s.sync();
    await tick();
    expect(held).toBe(true);
    const before = srv.calls('Email/changes').length;
    srv.arrive(item(3));
    const second = s.sync(); // pendant l'annonce
    open();
    await Promise.all([first, second]);
    expect(srv.calls('Email/changes').length).toBe(before + 1);
    expect(seen).toEqual(['e2', 'e3']);
  });

  it('reset pendant la relecture : arrivées de l’ancienne session ignorées ; un écouteur qui lève n’empêche pas les autres', async () => {
    const srv = fakeServer([item(1)]);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let held = false;
    const s = createStore({ request: (calls: Invocation[]) => (calls[0][2] === 'n' && (held = true) ? gate : Promise.resolve()).then(() => srv.request(calls)) });
    await s.load();
    await s.showList(folder('inbox'));
    const seen: string[][] = [];
    s.onNewMail((list) => seen.push(list.map((e) => e.id)));
    srv.arrive(item(2));
    const syncing = s.sync();
    await tick();
    expect(held).toBe(true);
    s.reset();
    open();
    await syncing;
    expect(seen).toEqual([]);

    const s2 = await ready(srv);
    const got: string[][] = [];
    s2.onNewMail(() => {
      throw new Error('boom');
    });
    s2.onNewMail((list) => got.push(list.map((e) => e.id)));
    srv.arrive(item(3));
    await s2.sync();
    expect(got).toEqual([['e3']]);
  });
});

describe('étiquettes (réglages)', () => {
  it('renommer : Mailbox/set puis boîtes relues ; nom déjà pris → erreur', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    await s.renameLabel('lb', 'Clients');
    expect(srv.calls('Mailbox/set')[0].args).toEqual({ update: { lb: { name: 'Clients' } } });
    expect(s.getState().mailboxes.find((m) => m.id === 'lb')!.name).toBe('Clients');
    await expect(s.renameLabel('lb', 'Clients')).rejects.toMatchObject({ type: 'invalidProperties' });
  });
  it('supprimer : les messages seulement étiquetés vont dans Archivés, les autres gardent leurs dossiers', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { lb: true } }), item(2, { mailboxIds: { in: true, lb: true } })]);
    const s = await ready(srv);
    await s.deleteLabel('lb');
    expect(srv.db.get('e1')!.mailboxIds).toEqual({ archive: true });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ in: true });
    expect(s.getState().mailboxes.map((m) => m.id)).not.toContain('lb');
    expect(srv.calls('Mailbox/set').at(-1)!.args).toEqual({ destroy: ['lb'] });
  });
  it('supprimer : échec du déplacement → rien n’est détruit, l’étiquette et les messages restent', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { lb: true } })]);
    const s = await ready(srv);
    srv.setFail(true);
    await expect(s.deleteLabel('lb')).rejects.toBeDefined();
    expect(srv.calls('Mailbox/set').some((c) => c.args.destroy)).toBe(false);
    expect(srv.db.get('e1')!.mailboxIds).toEqual({ lb: true });
    expect(s.getState().mailboxes.map((m) => m.id)).toContain('lb');
  });
  it('supprimer : reset() pendant l’opération → accountChanged, ni destruction ni Email/set après le changement de compte', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { lb: true } })]);
    const s = await ready(srv);
    const release = srv.hold();
    const p = s.deleteLabel('lb');
    s.reset();
    release();
    await expect(p).rejects.toMatchObject({ type: 'accountChanged' });
    expect(srv.calls('Mailbox/set').some((c) => c.args.destroy)).toBe(false);
    expect(srv.calls('Email/set')).toHaveLength(0);
  });
  it('supprimer : étiquette avec sous-dossier refusée, rien n’est déplacé', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { lb: true } })]);
    srv.h['Mailbox/get'] = () => ({ list: [...MAILBOXES, { ...mb('ch', null), parentId: 'lb' }], state: 'M1' });
    const s = await ready(srv);
    await expect(s.deleteLabel('lb')).rejects.toMatchObject({ type: 'mailboxHasChild' });
    expect(srv.calls('Email/set')).toHaveLength(0);
  });
  it('création : abonnée (visible des autres clients IMAP)', async () => {
    const srv = fakeServer([]);
    const s = await ready(srv);
    await s.createLabel('Devis');
    expect(srv.calls('Mailbox/set')[0].args).toEqual({ create: { l: { name: 'Devis', isSubscribed: true } } });
  });
});

describe('store', () => {
  it('liste : fils de la vue avec les emails de chaque fil', async () => {
    const s = await ready(fakeServer([item(1), item(2)]));
    expect(s.getState().list).toMatchObject({ status: 'ready', next: 2, total: 2 });
    expect(s.getState().list!.items.map((i) => [i.threadId, i.emailIds])).toEqual([['t1', ['e1']], ['t2', ['e2']]]);
  });

  it('dossier sans boîte (Archive absente) : liste vide, aucune requête', async () => {
    const srv = fakeServer([item(1)]);
    const s = createStore(srv);
    await s.load();
    await s.showList(folder('archive'));
    expect(s.getState().list).toMatchObject({ status: 'ready', items: [] });
    expect(srv.calls('Email/query')).toHaveLength(0);
  });

  it('loadMore : page suivante à la position atteinte', async () => {
    const srv = fakeServer(Array.from({ length: 60 }, (_, i) => item(i)));
    const s = await ready(srv);
    await s.loadMore();
    expect(srv.calls('Email/query').at(-1)!.args).toMatchObject({ position: 50, limit: 50 });
    expect(s.getState().list).toMatchObject({ next: 60, total: 60 });
    expect(s.getState().list!.items).toHaveLength(60);
  });

  it('archiver : retrait immédiat, Archive créée, correctif envoyé ; Annuler renvoie l’état d’avant', async () => {
    const srv = fakeServer([item(1), item(2, { mailboxIds: { in: true, lb: true } })]);
    const s = await ready(srv);
    const release = srv.hold();
    const done = s.act({ type: 'archive' }, ['t2']);
    expect(threads(s)).toEqual(['t1']); // avant toute réponse du serveur
    release();
    const undo = await done;
    expect(srv.calls('Mailbox/set')[0].args).toEqual({ create: { ar: { name: 'Archive', role: 'archive' } } });
    expect(srv.calls('Email/set')[0].args).toEqual({ update: { e2: { 'mailboxIds/in': null, 'mailboxIds/archive': true } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ lb: true, archive: true });
    await undo!();
    expect(srv.calls('Email/set')[1].args).toEqual({ update: { e2: { 'mailboxIds/in': true, 'mailboxIds/archive': null } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ in: true, lb: true });
    expect(threads(s)).toEqual(['t1', 't2']);
  });

  it('act spam only from : seuls les messages de l’expéditeur bougent, jamais ceux de l’utilisateur', async () => {
    const mk = () => fakeServer([
      item(1, { threadId: 't', from: [{ email: 'promo@x.fr' }] }),
      item(2, { threadId: 't', from: [{ email: 'moi@x.fr' }] }),
      item(3, { threadId: 't', from: [{ email: 'Promo@X.fr' }] }),
      item(4, { threadId: 't', from: null }),
    ]);
    for (const from of ['promo@x.fr', '@x.fr']) {
      const srv = mk();
      const s = await ready(srv);
      const undo = await s.act({ type: 'spam' }, ['t'], { from, except: ['moi@x.fr'] });
      expect(srv.calls('Email/get').find((c) => c.id === 'g')!.args.properties).toContain('from');
      const spam = { mailboxIds: { jk: true }, 'keywords/$junk': true, 'keywords/$notjunk': null };
      expect(srv.calls('Email/set')[0].args).toEqual({ update: { e1: spam, e3: spam } });
      expect(srv.db.get('e2')!.mailboxIds).toEqual({ in: true });
      expect(srv.db.get('e4')!.mailboxIds).toEqual({ in: true });
      await undo!();
      expect(Object.keys(srv.calls('Email/set')[1].args.update)).toEqual(['e1', 'e3']);
      expect(srv.db.get('e1')!.mailboxIds).toEqual({ in: true });
    }
  });

  it('ensureArchive : renvoie l’id d’Archive, créée une seule fois', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    const ids = await Promise.all([s.ensureArchive(), s.ensureArchive()]);
    expect(ids).toEqual(['archive', 'archive']);
    expect(await s.ensureArchive()).toBe('archive');
    expect(srv.calls('Mailbox/set')).toHaveLength(1);
  });

  it('Annuler ne défait que l’action : une modification faite ailleurs entre-temps est conservée (issue #10)', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const s = await ready(srv);
    const undo = await s.act({ type: 'archive' }, ['t2']);
    srv.db.get('e2')!.keywords.$flagged = true; // mis en favori depuis un autre appareil
    srv.db.get('e2')!.mailboxIds.lb = true; // étiqueté ailleurs
    await undo!();
    expect(srv.db.get('e2')).toMatchObject({ mailboxIds: { in: true, lb: true }, keywords: { $flagged: true } });
  });

  it('Annuler après un changement de compte : refusé, aucun Email/set', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const s = await ready(srv);
    const undo = await s.act({ type: 'archive' }, ['t2']);
    const sets = srv.calls('Email/set').length;
    s.reset();
    await expect(undo!()).rejects.toMatchObject({ type: 'accountChanged' });
    expect(srv.calls('Email/set')).toHaveLength(sets);
  });

  it('action B pendant le rechargement qui suit l’action A : la ligne de B ne réapparaît pas', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const s = await ready(srv);
    srv.bump();
    const syncing = s.sync(); // Email/changes déjà répondu ; le rechargement de la liste va attendre
    const release = srv.hold();
    await new Promise((r) => setTimeout(r)); // la synchronisation atteint le rechargement, bloqué par la porte
    let reappeared = false;
    let removed = false;
    s.subscribe(() => {
      const has = threads(s).includes('t2');
      if (!has) removed = true;
      else if (removed) reappeared = true;
    });
    const doneB = s.act({ type: 'trash' }, ['t2']);
    expect(threads(s)).toEqual(['t1']);
    release();
    await doneB;
    await syncing;
    await s.sync();
    expect(reappeared).toBe(false);
    expect(threads(s)).toEqual(['t1']);
  });

  it('deux archivages concurrents sans boîte Archive : une seule création', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const s = await ready(srv);
    await Promise.all([s.act({ type: 'archive' }, ['t1']), s.act({ type: 'archive' }, ['t2'])]);
    expect(srv.calls('Mailbox/set')).toHaveLength(1);
  });

  it('échec du serveur : la ligne revient et l’erreur remonte', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    srv.setFail(true);
    await expect(s.act({ type: 'trash' }, ['t1'])).rejects.toMatchObject({ type: 'serverFail' });
    expect(threads(s)).toEqual(['t1']);
  });

  it('une synchronisation pendant une action attend sa fin', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    const release = srv.hold();
    const done = s.act({ type: 'flag', on: true }, ['t1']);
    void s.sync();
    expect(srv.calls('Email/changes')).toHaveLength(0);
    release();
    await done;
    await s.sync();
    expect(srv.calls('Email/changes').length).toBeGreaterThan(0);
    expect(s.getState().list!.items[0].keywords).toEqual({ $flagged: true });
  });

  it('changement d’Email : liste et fil ouvert rechargés, autres listes en cache oubliées', async () => {
    const srv = fakeServer([item(1, { keywords: { $seen: true } })]);
    const s = createStore(srv);
    await s.load();
    await s.showList(LABEL);
    await s.showList(folder('inbox'));
    await s.openThread('t1');
    srv.db.set('e2', item(2));
    srv.bump();
    await s.sync();
    expect(threads(s)).toEqual(['t1', 't2']);
    expect(srv.calls('Thread/get').filter((c) => c.id === 't')).toHaveLength(2); // ouverture + rechargement
    const shown = s.showList(LABEL);
    expect(s.getState().list!.status).toBe('loading'); // plus en cache
    await shown;
  });

  it('openThread : emails du fil dans l’ordre, les non lus sont marqués lus', async () => {
    const srv = fakeServer([item(1), item(2, { threadId: 't1', keywords: { $seen: true } })]);
    const s = createStore(srv);
    await s.load();
    await s.openThread('t1');
    expect(s.getState().thread!.emails.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(srv.calls('Email/set')[0].args).toEqual({ update: { e1: { 'keywords/$seen': true } } });
    expect(s.getState().thread!.emails[0].keywords).toEqual({ $seen: true });
  });

  it('supprimer définitivement : Email/set destroy, sans annulation', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { tr: true } })]);
    const s = await ready(srv, folder('trash'));
    expect(await s.act({ type: 'destroy' }, ['t1'])).toBeNull();
    expect(srv.calls('Email/set')[0].args).toMatchObject({ destroy: ['e1'] });
    expect(s.getState().list!.items).toEqual([]);
  });

  it('supprimer définitivement : seulement les emails du dossier affiché, pas le reste du fil', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { in: true } }), item(2, { threadId: 't1', mailboxIds: { tr: true } })]);
    const s = await ready(srv, folder('trash'));
    await s.act({ type: 'destroy' }, ['t1']);
    expect(srv.calls('Email/set')[0].args).toMatchObject({ destroy: ['e2'] });
  });

  it('supprimer définitivement sans rien à détruire : échec signalé, la ligne retirée revient', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { tr: true } })]);
    const s = await ready(srv, folder('trash'));
    srv.db.set('e1', { ...srv.db.get('e1')!, mailboxIds: { in: true } }); // déplacé ailleurs, sans changement d'état signalé
    await expect(s.act({ type: 'destroy' }, ['t1'])).rejects.toThrow('nothingToDestroy');
    expect(srv.calls('Email/set')).toHaveLength(0);
    expect(threads(s)).toEqual(['t1']);
  });

  it('supprimer définitivement : un changement entre la lecture et la destruction annule tout', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { tr: true } })]);
    const s = await ready(srv, folder('trash'));
    const get = srv.h['Email/get'];
    srv.h['Email/get'] = (a, id) => {
      const r = get(a, id);
      if (id === 'g') srv.bump(); // email modifié ailleurs juste après la lecture
      return r;
    };
    await expect(s.act({ type: 'destroy' }, ['t1'])).rejects.toThrow();
    expect(srv.db.has('e1')).toBe(true);
    expect(threads(s)).toEqual(['t1']);
  });

  it('cannotCalculateChanges : boîtes et liste rechargées', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    srv.h['Email/changes'] = () => ['error', { type: 'cannotCalculateChanges' }];
    const queries = srv.calls('Email/query').length;
    await s.sync();
    expect(srv.calls('Mailbox/get')).toHaveLength(2);
    expect(srv.calls('Email/query').length).toBeGreaterThan(queries);
  });

  it('reset : une réponse arrivée après la déconnexion est ignorée', async () => {
    const srv = fakeServer([item(1)]);
    const s = createStore(srv);
    await s.load();
    const release = srv.hold();
    const shown = s.showList(folder('inbox'));
    s.reset();
    release();
    await shown;
    expect(s.getState()).toMatchObject({ status: 'idle', list: null, mailboxes: [] });
  });
});

// Retient la première requête dont la méthode est « method » jusqu’à l’appel de la fonction renvoyée.
function holdMethod(srv: ReturnType<typeof fakeServer>) {
  const holds = new Map<string, Promise<void>>();
  return {
    client: { request: (calls: Invocation[]) => (holds.get(calls[0][0]) ?? Promise.resolve()).then(() => srv.request(calls)) },
    hold(method: string) {
      let open!: () => void;
      holds.set(method, new Promise<void>((r) => (open = r)));
      return () => {
        holds.delete(method);
        open();
      };
    },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('store : concurrence', () => {
  it('une action de l’ancienne session ne décompte pas les actions de la nouvelle', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const h = holdMethod(srv);
    const s = createStore(h.client);
    await s.load();
    await s.showList(folder('inbox'));
    const release1 = h.hold('Email/get');
    const old = s.act({ type: 'flag', on: true }, ['t1']);
    s.reset();
    await s.load();
    await s.showList(folder('inbox'));
    const release2 = h.hold('Email/get');
    const fresh = s.act({ type: 'flag', on: true }, ['t2']);
    release1();
    await expect(old).rejects.toMatchObject({ type: 'accountChanged' });
    await s.sync();
    expect(srv.calls('Email/changes')).toHaveLength(0); // l’action de la nouvelle session est toujours en cours
    release2();
    await fresh;
  });

  it('une synchronisation en vol ne réaffiche pas une ligne retirée par une action en cours', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const h = holdMethod(srv);
    const s = createStore(h.client);
    await s.load();
    await s.showList(folder('inbox'));
    srv.bump();
    const releaseSync = h.hold('Mailbox/changes');
    const syncing = s.sync();
    const releaseSet = h.hold('Email/set');
    const done = s.act({ type: 'trash' }, ['t2']);
    await tick();
    expect(threads(s)).toEqual(['t1']);
    releaseSync();
    await tick();
    expect(threads(s)).toEqual(['t1']); // pas de rechargement avant la fin de l’action
    releaseSet();
    await done;
    await syncing;
  });
});
