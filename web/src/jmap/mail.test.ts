import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { applyPatch, dateBounds, inView, inversePatch, listCalls, listConditions, parseList, patchFor, rolesOf, type Action, type EmailState, type ListParams, type Mailbox } from './mail';

const mb = (id: string, role: string | null): Mailbox => ({ id, name: id, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });
const ROLES = rolesOf([mb('in', 'inbox'), mb('ar', 'archive'), mb('jk', 'junk'), mb('tr', 'trash'), mb('se', 'sent'), mb('lb', null)]);
const params = (p: Partial<ListParams> = {}): ListParams => ({ view: { kind: 'folder', folder: 'inbox' }, chip: 'all', date: { id: 'all' }, sort: 'desc', ...p });
const em = (mailboxIds: Record<string, boolean>, keywords: Record<string, boolean> = {}): EmailState => ({ id: 'e', mailboxIds, keywords });

describe('rolesOf', () => {
  it('rôle => id', () => expect(ROLES).toMatchObject({ inbox: 'in', archive: 'ar', junk: 'jk', trash: 'tr', sent: 'se' }));
});

describe('dateBounds (jour local, UTC sans fraction)', () => {
  const now = new Date(2026, 9, 2, 15, 30);
  const day = (d: number) => new Date(2026, 9, d).toISOString().replace(/\.\d{3}Z$/, 'Z');
  it.each([
    [{ id: 'today' as const }, { after: day(2) }],
    [{ id: 'yesterday' as const }, { after: day(1), before: day(2) }],
    [{ id: '7d' as const }, { after: new Date(2026, 8, 26).toISOString().replace(/\.\d{3}Z$/, 'Z') }],
    [{ id: 'custom' as const, from: '2026-10-01', to: '2026-10-01' }, { after: day(1), before: day(2) }],
    [{ id: 'all' as const }, {}],
  ])('%o', (f, expected) => expect(dateBounds(f, now)).toEqual(expected));
});

describe('listConditions', () => {
  it('dossier : inMailbox du rôle', () => expect(listConditions(params(), ROLES)).toEqual([{ inMailbox: 'in' }]));
  it('dossier absent (Archive pas encore créée) : null', () =>
    expect(listConditions(params({ view: { kind: 'folder', folder: 'archive' } }), rolesOf([mb('in', 'inbox')]))).toBeNull());
  it('favoris, étiquette, recherche : hors corbeille et indésirables', () => {
    const out = { inMailboxOtherThan: ['tr', 'jk'] };
    expect(listConditions(params({ view: { kind: 'folder', folder: 'starred' } }), ROLES)).toEqual([{ hasKeyword: '$flagged' }, out]);
    expect(listConditions(params({ view: { kind: 'label', id: 'lb' } }), ROLES)).toEqual([{ inMailbox: 'lb' }, out]);
    expect(listConditions(params({ view: { kind: 'search', q: 'devis' } }), ROLES)).toEqual([{ text: 'devis' }, out]);
  });
  it('filtres rapides et période', () => {
    expect(listConditions(params({ chip: 'unread' }), ROLES)).toEqual([{ inMailbox: 'in' }, { notKeyword: '$seen' }]);
    expect(listConditions(params({ chip: 'flagged', date: { id: 'custom', to: '2026-10-01' } }), ROLES, new Date(2026, 9, 2))).toEqual([
      { inMailbox: 'in' },
      { hasKeyword: '$flagged' },
      { before: new Date(2026, 9, 2).toISOString().replace(/\.\d{3}Z$/, 'Z') },
    ]);
  });
});

describe('listCalls / parseList', () => {
  it('première page : épinglés puis autres (notKeyword), chacun avec Email/get et Thread/get', () => {
    const calls = listCalls([{ inMailbox: 'in' }], 'desc', 0);
    expect(calls.map((c) => c[2])).toEqual(['p', 'pg', 'pt', 'o', 'og', 'ot']);
    expect(calls[0][1]).toMatchObject({ collapseThreads: true, filter: { operator: 'AND', conditions: [{ inMailbox: 'in' }, { hasKeyword: '$pinned' }] } });
    expect(calls[3][1]).toMatchObject({ position: 0, limit: 50, calculateTotal: true, sort: [{ property: 'receivedAt', isAscending: false }], filter: { conditions: [{ inMailbox: 'in' }, { notKeyword: '$pinned' }] } });
    expect(calls[5][1]).toEqual({ '#ids': { resultOf: 'og', name: 'Email/get', path: '/list/*/threadId' } });
  });
  it('pages suivantes : seulement les autres', () => expect(listCalls([], 'asc', 50).map((c) => c[2])).toEqual(['o', 'og', 'ot']));
  it('dédoublonne par fil et ordonne selon la requête', () => {
    const e = (id: string, threadId: string) => ({ id, threadId, mailboxIds: {}, keywords: {}, subject: id, from: null, to: null, receivedAt: '', preview: '', hasAttachment: false });
    const r: Invocation[] = [
      ['Email/query', { ids: ['p1'] }, 'p'],
      ['Email/get', { list: [e('p1', 'T1')], state: 'S' }, 'pg'],
      ['Thread/get', { list: [{ id: 'T1', emailIds: ['o1', 'p1'] }] }, 'pt'],
      ['Email/query', { ids: ['o2', 'o1'], total: 7 }, 'o'],
      ['Email/get', { list: [e('o1', 'T1'), e('o2', 'T2')], state: 'S' }, 'og'],
      ['Thread/get', { list: [{ id: 'T1', emailIds: ['o1', 'p1'] }, { id: 'T2', emailIds: ['o2'] }] }, 'ot'],
    ];
    const p = parseList(r, 0);
    expect(p.pinned.map((i) => [i.id, i.emailIds])).toEqual([['p1', ['o1', 'p1']]]);
    expect(p.others.map((i) => i.id)).toEqual(['o2']);
    expect(p).toMatchObject({ total: 7, fetched: 2, emailState: 'S' });
  });
});

describe('patchFor (écart n° 6)', () => {
  const run = (a: Action, e: EmailState, lead = true) => patchFor(a, e, ROLES, lead);
  it('archiver : retire la réception seulement ; la copie envoyée ne bouge pas', () => {
    expect(run({ type: 'archive' }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/in': null, 'mailboxIds/ar': true });
    expect(run({ type: 'archive' }, em({ se: true }))).toBeNull();
  });
  it('supprimer / spam : remplacent toutes les boîtes', () => {
    expect(run({ type: 'trash' }, em({ in: true, lb: true }))).toEqual({ mailboxIds: { tr: true } });
    expect(run({ type: 'trash' }, em({ tr: true }))).toBeNull();
    expect(run({ type: 'spam' }, em({ in: true }))).toEqual({ mailboxIds: { jk: true }, 'keywords/$junk': true, 'keywords/$notjunk': null });
  });
  it('restaurer : vers la réception, $notjunk depuis les indésirables', () => {
    expect(run({ type: 'inbox' }, em({ jk: true }))).toEqual({ 'mailboxIds/jk': null, 'mailboxIds/in': true, 'keywords/$notjunk': true, 'keywords/$junk': null });
    expect(run({ type: 'inbox' }, em({ ar: true, lb: true }))).toEqual({ 'mailboxIds/ar': null, 'mailboxIds/in': true });
    expect(run({ type: 'inbox' }, em({ in: true }))).toBeNull();
  });
  it('lu : tous les emails ; non lu : le représentatif seulement', () => {
    expect(run({ type: 'seen', on: true }, em({ in: true }), false)).toEqual({ 'keywords/$seen': true });
    expect(run({ type: 'seen', on: true }, em({ in: true }, { $seen: true }))).toBeNull();
    expect(run({ type: 'seen', on: false }, em({ in: true }, { $seen: true }), false)).toBeNull();
    expect(run({ type: 'seen', on: false }, em({ in: true }, { $seen: true }))).toEqual({ 'keywords/$seen': null });
  });
  it('favori / épingle : posés sur le représentatif, retirés de tous', () => {
    expect(run({ type: 'flag', on: true }, em({ in: true }), false)).toBeNull();
    expect(run({ type: 'flag', on: true }, em({ in: true }))).toEqual({ 'keywords/$flagged': true });
    expect(run({ type: 'pin', on: false }, em({ in: true }, { $pinned: true }), false)).toEqual({ 'keywords/$pinned': null });
  });
  it('étiquettes : ajout hors corbeille/indésirables ; retrait de la seule boîte => Archive', () => {
    expect(run({ type: 'label', id: 'lb', on: true }, em({ in: true }))).toEqual({ 'mailboxIds/lb': true });
    expect(run({ type: 'label', id: 'lb', on: true }, em({ tr: true }))).toBeNull();
    expect(run({ type: 'label', id: 'lb', on: false }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/lb': null });
    expect(run({ type: 'label', id: 'lb', on: false }, em({ lb: true }))).toEqual({ mailboxIds: { ar: true } });
  });
});

describe('inversePatch (issue #10) : seuls les chemins modifiés, avec leur valeur d’avant', () => {
  it('chemins', () => {
    const e = em({ in: true }, { $seen: true });
    expect(inversePatch({ 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$seen': null }, e)).toEqual({ 'mailboxIds/in': true, 'mailboxIds/ar': null, 'keywords/$seen': true });
  });
  it('chemin qui ne change rien (mot-clé déjà présent) : rien à défaire (issue #13)', () => {
    expect(inversePatch({ 'keywords/$junk': true, 'mailboxIds/jk': true }, em({ jk: true }, { $junk: true }))).toEqual({});
    expect(inversePatch({ 'keywords/$seen': null }, em({ in: true }))).toEqual({});
  });
  it('remplacement complet → chemins des seules boîtes qui changent', () => {
    expect(inversePatch({ mailboxIds: { tr: true } }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/in': true, 'mailboxIds/lb': true, 'mailboxIds/tr': null });
    expect(inversePatch({ mailboxIds: { in: true } }, em({ in: true }))).toEqual({});
  });
});

describe('applyPatch / inView', () => {
  it('applique chemins et remplacements', () => {
    const e = applyPatch(em({ in: true }, { $seen: true }), { 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$flagged': true });
    expect(e).toEqual({ id: 'e', mailboxIds: { ar: true }, keywords: { $seen: true, $flagged: true } });
    expect(applyPatch(e, { mailboxIds: { tr: true } }).mailboxIds).toEqual({ tr: true });
  });
  it('appartenance à la vue', () => {
    expect(inView(em({ ar: true }), { kind: 'folder', folder: 'inbox' }, ROLES)).toBe(false);
    expect(inView(em({ in: true }, { $flagged: true }), { kind: 'folder', folder: 'starred' }, ROLES)).toBe(true);
    expect(inView(em({ tr: true }, { $flagged: true }), { kind: 'folder', folder: 'starred' }, ROLES)).toBe(false);
    expect(inView(em({ lb: true, ar: true }), { kind: 'label', id: 'lb' }, ROLES)).toBe(true);
    expect(inView(em({ jk: true }), { kind: 'search', q: 'x' }, ROLES)).toBe(false);
  });
});
