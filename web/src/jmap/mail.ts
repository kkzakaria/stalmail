// Courrier JMAP (spec §6) : filtres de liste, lots d'appels, correctifs des actions. Fonctions pures, testées sans serveur.
import type { Folder } from '../app/route';
import { JmapError, result, type Invocation } from './client';

export interface Mailbox {
  id: string;
  name: string;
  role: string | null;
  parentId: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  totalThreads: number;
  unreadThreads: number;
}
export const MAILBOX_PROPS = ['id', 'name', 'role', 'parentId', 'sortOrder', 'totalEmails', 'unreadEmails', 'totalThreads', 'unreadThreads'];

export interface Address { name?: string | null; email: string }
export type Flags = Record<string, boolean>;
export interface EmailState { id: string; mailboxIds: Flags; keywords: Flags }
export interface ListItem extends EmailState {
  threadId: string;
  emailIds: string[]; // emails du fil, du plus ancien au plus récent (Thread/get)
  subject: string | null;
  from: Address[] | null;
  to: Address[] | null;
  receivedAt: string;
  preview: string;
  hasAttachment: boolean;
}
export const LIST_PROPS = ['id', 'threadId', 'mailboxIds', 'keywords', 'from', 'to', 'subject', 'receivedAt', 'preview', 'hasAttachment'];

export interface BodyPart {
  partId: string | null;
  blobId: string | null;
  size: number;
  name: string | null;
  type: string;
  charset: string | null;
  disposition: string | null;
  cid: string | null;
}
export interface FullEmail extends EmailState {
  threadId: string;
  blobId: string;
  size: number;
  subject: string | null;
  from: Address[] | null;
  to: Address[] | null;
  cc: Address[] | null;
  bcc: Address[] | null;
  replyTo: Address[] | null;
  sentAt: string | null;
  receivedAt: string;
  preview: string;
  hasAttachment: boolean;
  messageId: string[] | null;
  inReplyTo: string[] | null;
  references: string[] | null;
  htmlBody: BodyPart[];
  textBody: BodyPart[];
  attachments: BodyPart[];
  bodyValues: Record<string, { value: string; isTruncated: boolean }>;
}
export const BODY_PROPS = [...LIST_PROPS, 'cc', 'bcc', 'replyTo', 'sentAt', 'blobId', 'size', 'messageId', 'inReplyTo', 'references', 'htmlBody', 'textBody', 'attachments', 'bodyValues'];
export const PAGE = 50;
export const MAX_BODY_BYTES = 262_144;

export type View = { kind: 'folder'; folder: Folder } | { kind: 'label'; id: string } | { kind: 'search'; q: string };
export type Chip = 'all' | 'unread' | 'flagged';
export type DateId = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'custom';
export interface DateFilter { id: DateId; from?: string; to?: string } // from / to : 'YYYY-MM-DD' (jour local), pour 'custom'
export interface ListParams { view: View; chip: Chip; date: DateFilter; sort: 'desc' | 'asc' }
export const listKey = (p: ListParams) => JSON.stringify(p);

export type Roles = Partial<Record<'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash', string>>;
export function rolesOf(mailboxes: Mailbox[]): Roles {
  const r: Record<string, string> = {};
  for (const m of mailboxes) if (m.role && !(m.role in r)) r[m.role] = m.id;
  return r;
}

const utc = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z'); // UTCDate : pas de fraction nulle (RFC 8620 §1.4)
const startOfDay = (d: Date, shift = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift);
const parseDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function dateBounds(f: DateFilter, now = new Date()): { after?: string; before?: string } {
  switch (f.id) {
    case 'today':
      return { after: utc(startOfDay(now)) };
    case 'yesterday':
      return { after: utc(startOfDay(now, -1)), before: utc(startOfDay(now)) };
    case '7d':
      return { after: utc(startOfDay(now, -6)) };
    case '30d':
      return { after: utc(startOfDay(now, -29)) };
    case 'custom': {
      const b: { after?: string; before?: string } = {};
      if (f.from) b.after = utc(parseDay(f.from));
      if (f.to) b.before = utc(startOfDay(parseDay(f.to), 1));
      return b;
    }
    default:
      return {};
  }
}

type Cond = Record<string, unknown>;

// null : la boîte du dossier n'existe pas (ex. Archive pas encore créée) → liste vide, sans requête.
export function listConditions(p: ListParams, roles: Roles, now = new Date()): Cond[] | null {
  const c: Cond[] = [];
  const v = p.view;
  if (v.kind === 'folder' && v.folder !== 'starred') {
    const id = roles[v.folder];
    if (!id) return null;
    c.push({ inMailbox: id });
  } else {
    if (v.kind === 'folder') c.push({ hasKeyword: '$flagged' });
    else if (v.kind === 'label') c.push({ inMailbox: v.id });
    else c.push({ text: v.q });
    const out = [roles.trash, roles.junk].filter((x): x is string => !!x);
    if (out.length) c.push({ inMailboxOtherThan: out });
  }
  if (p.chip === 'unread') c.push({ notKeyword: '$seen' });
  if (p.chip === 'flagged') c.push({ hasKeyword: '$flagged' });
  const { after, before } = dateBounds(p.date, now);
  if (after) c.push({ after });
  if (before) c.push({ before });
  return c;
}

const and = (c: Cond[], extra: Cond) => ({ operator: 'AND', conditions: [...c, extra] });

// Un aller-retour : épinglés (première page seulement) puis les autres ; chacun → Email/get → Thread/get (spec §6).
export function listCalls(c: Cond[], sort: 'desc' | 'asc', position: number, limit = PAGE): Invocation[] {
  const base = { sort: [{ property: 'receivedAt', isAscending: sort === 'asc' }], collapseThreads: true };
  const chain = (q: string, filter: Cond, extra: Cond): Invocation[] => [
    ['Email/query', { ...base, filter, ...extra }, q],
    ['Email/get', { '#ids': { resultOf: q, name: 'Email/query', path: '/ids' }, properties: LIST_PROPS }, q + 'g'],
    ['Thread/get', { '#ids': { resultOf: q + 'g', name: 'Email/get', path: '/list/*/threadId' } }, q + 't'],
  ];
  const others = chain('o', and(c, { notKeyword: '$pinned' }), { position, limit, calculateTotal: true });
  return position === 0 ? [...chain('p', and(c, { hasKeyword: '$pinned' }), { limit: PAGE }), ...others] : others;
}

export interface Page { pinned: ListItem[]; others: ListItem[]; total: number; fetched: number; emailState: string }

export function parseList(r: Invocation[], position: number): Page {
  const items = (q: string): ListItem[] => {
    const ids = result<{ ids: string[] }>(r, q).ids;
    const threads = new Map(result<{ list: { id: string; emailIds: string[] }[] }>(r, q + 't').list.map((t) => [t.id, t.emailIds]));
    const byId = new Map(result<{ list: Omit<ListItem, 'emailIds'>[] }>(r, q + 'g').list.map((e) => [e.id, e]));
    return ids.flatMap((id) => {
      const e = byId.get(id);
      return e ? [{ ...e, emailIds: threads.get(e.threadId) ?? [e.id] }] : [];
    });
  };
  const pinned = position === 0 ? items('p') : [];
  const seen = new Set(pinned.map((i) => i.threadId));
  const o = result<{ ids: string[]; total?: number }>(r, 'o');
  return {
    pinned,
    others: items('o').filter((i) => !seen.has(i.threadId)), // écart n° 2
    total: o.total ?? 0,
    fetched: o.ids.length,
    emailState: result<{ state: string }>(r, 'og').state,
  };
}

export function threadCalls(threadId: string): Invocation[] {
  return [
    ['Thread/get', { ids: [threadId] }, 't'],
    [
      'Email/get',
      {
        '#ids': { resultOf: 't', name: 'Thread/get', path: '/list/*/emailIds' },
        properties: BODY_PROPS,
        fetchHTMLBodyValues: true,
        fetchTextBodyValues: true,
        maxBodyValueBytes: MAX_BODY_BYTES,
      },
      'e',
    ],
  ];
}

export type Action =
  | { type: 'archive' | 'trash' | 'spam' | 'inbox' | 'destroy' }
  | { type: 'seen' | 'flag' | 'pin'; on: boolean }
  | { type: 'label'; id: string; on: boolean };
export type Patch = Record<string, unknown>;
const KEYWORD = { flag: '$flagged', pin: '$pinned' } as const;

// Correctif d'un email pour une action (écarts n° 5 et 6). lead : email représentatif du fil.
export function patchFor(a: Action, e: EmailState, roles: Roles, lead: boolean): Patch | null {
  const has = (id?: string) => !!id && !!e.mailboxIds[id];
  const boxes = Object.keys(e.mailboxIds).filter((k) => e.mailboxIds[k]);
  switch (a.type) {
    case 'archive':
      return has(roles.inbox) ? { [`mailboxIds/${roles.inbox}`]: null, [`mailboxIds/${roles.archive}`]: true } : null;
    case 'trash':
      return boxes.length === 1 && has(roles.trash) ? null : { mailboxIds: { [roles.trash!]: true } };
    case 'spam':
      return { mailboxIds: { [roles.junk!]: true }, 'keywords/$junk': true, 'keywords/$notjunk': null };
    case 'inbox': {
      const from = [roles.archive, roles.junk, roles.trash].filter((id): id is string => has(id));
      if (!from.length) return null;
      const p: Patch = Object.fromEntries(from.map((id) => [`mailboxIds/${id}`, null]));
      p[`mailboxIds/${roles.inbox}`] = true;
      if (has(roles.junk)) Object.assign(p, { 'keywords/$notjunk': true, 'keywords/$junk': null });
      return p;
    }
    case 'seen':
      if (a.on) return e.keywords.$seen ? null : { 'keywords/$seen': true };
      return lead && e.keywords.$seen ? { 'keywords/$seen': null } : null;
    case 'flag':
    case 'pin': {
      const k = KEYWORD[a.type];
      if (a.on) return lead && !e.keywords[k] ? { [`keywords/${k}`]: true } : null;
      return e.keywords[k] ? { [`keywords/${k}`]: null } : null;
    }
    case 'label':
      if (a.on) return has(roles.trash) || has(roles.junk) || has(a.id) ? null : { [`mailboxIds/${a.id}`]: true };
      if (!has(a.id)) return null;
      return boxes.length === 1 ? { mailboxIds: { [roles.archive!]: true } } : { [`mailboxIds/${a.id}`]: null };
    case 'destroy':
      return null;
  }
}

// Correctif inverse (issue #10) : seuls les chemins que le correctif change, remis à leur valeur d'avant.
// « Annuler » ne touche ainsi pas une modification faite ailleurs entre-temps.
export function inversePatch(p: Patch, e: EmailState): Patch {
  const inv: Patch = {};
  const put = (field: 'mailboxIds' | 'keywords', id: string) => (inv[`${field}/${id}`] = e[field][id] ? true : null);
  const changes = (field: 'mailboxIds' | 'keywords', id: string, v: unknown) => !!e[field][id] !== (v === true);
  for (const [k, v] of Object.entries(p)) {
    if (k === 'mailboxIds' || k === 'keywords') {
      const after = v as Flags;
      for (const id of new Set([...Object.keys(e[k]), ...Object.keys(after)])) if (!!e[k][id] !== !!after[id]) put(k, id);
    } else {
      const i = k.indexOf('/');
      const field = k.slice(0, i) as 'mailboxIds' | 'keywords';
      if (changes(field, k.slice(i + 1), v)) put(field, k.slice(i + 1)); // chemin sans effet : rien à défaire
    }
  }
  return inv;
}

export function applyPatch<T extends EmailState>(e: T, p: Patch): T {
  const next = { ...e, mailboxIds: { ...e.mailboxIds }, keywords: { ...e.keywords } };
  for (const [k, v] of Object.entries(p)) {
    if (k === 'mailboxIds' || k === 'keywords') {
      next[k] = { ...(v as Flags) };
      continue;
    }
    const i = k.indexOf('/');
    const field = k.slice(0, i) as 'mailboxIds' | 'keywords';
    const key = k.slice(i + 1);
    if (v) next[field][key] = true;
    else delete next[field][key];
  }
  return next;
}

// La ligne reste-t-elle dans la vue après l'action ? (retrait optimiste)
export function inView(e: EmailState, v: View, roles: Roles): boolean {
  const out = [roles.trash, roles.junk].some((id) => !!id && !!e.mailboxIds[id]);
  if (v.kind === 'folder') {
    if (v.folder === 'starred') return !!e.keywords.$flagged && !out;
    const id = roles[v.folder];
    return !!id && !!e.mailboxIds[id];
  }
  if (v.kind === 'label') return !!e.mailboxIds[v.id] && !out;
  return !out;
}

interface SetError { type: string; description?: string }
interface SetResponse {
  created?: Record<string, { id: string }> | null;
  notCreated?: Record<string, SetError> | null;
  notUpdated?: Record<string, SetError> | null;
  notDestroyed?: Record<string, SetError> | null;
}

export function setResult(r: Invocation[], id: string): SetResponse {
  const s = result<SetResponse>(r, id);
  const err = Object.values({ ...s.notCreated, ...s.notUpdated, ...s.notDestroyed })[0];
  if (err) throw new JmapError(err.type, err.description ?? err.type);
  return s;
}
