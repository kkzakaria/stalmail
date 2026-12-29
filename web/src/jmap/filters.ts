// Modèle et conversions pures : expéditeurs bloqués/sûrs, règles simples, réponse automatique.
import { JmapError, result, type Client, type Invocation } from './client';
import { setResult } from './mail';
import { t } from '../strings';
import { EMAIL_RE } from './compose';
export const STALWART = 'urn:stalwart:jmap';
export const VACATION = 'urn:ietf:params:jmap:vacationresponse';
export const SIEVE = 'urn:ietf:params:jmap:sieve';

export type SenderKind = 'blocked' | 'safe';
export interface SenderEntry { id: string; address: string }
export interface MailRule {
  id: string; name: string; position: number; isEnabled: boolean;
  conditions: Record<string, unknown>; actions: Record<string, unknown>;
}
export type Field = 'from' | 'to' | 'subject';
export type Op = 'is' | 'contains' | 'domain';
export interface RuleForm {
  name: string; field: Field; op: Op; values: string[];
  moveTo: string | null; labels: string[]; seen: boolean; flag: boolean;
  forward: { to: string; keepCopy: boolean } | null;
}
export interface Vacation {
  isEnabled: boolean; fromDate: string | null; toDate: string | null;
  subject: string | null; textBody: string | null; htmlBody: string | null;
}

// --- Adresses et domaines ---

// 'x@y.fr' ou '@y.fr' en minuscules ; null si invalide
export function normalizeEntry(input: string): string | null {
  const s = input.trim().toLowerCase();
  return /^[^\s@]*@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

export const senderOf = (a: { name?: string | null; email: string }): string => a.email.trim().toLowerCase();

const FREE = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'outlook.fr', 'hotmail.com', 'hotmail.fr',
  'live.com', 'live.fr', 'msn.com', 'yahoo.com', 'yahoo.fr', 'icloud.com',
  'me.com', 'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'laposte.net',
  'gmx.fr', 'gmx.com', 'proton.me', 'protonmail.com',
  'outlook.de', 'outlook.es', 'outlook.it', 'outlook.be', 'hotmail.co.uk', 'hotmail.de', 'hotmail.it', 'hotmail.es', 'hotmail.be',
  'live.co.uk', 'live.be', 'live.ca', 'yahoo.co.uk', 'yahoo.de', 'yahoo.es', 'yahoo.it', 'ymail.com', 'rocketmail.com',
  'aol.com', 'aol.fr', 'gmx.de', 'gmx.net', 'web.de', 'mail.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'zoho.com',
  'tutanota.com', 'tuta.io', 'pm.me', 'mac.com', 'neuf.fr', 'bbox.fr', 'numericable.fr', 'aliceadsl.fr', 'club-internet.fr',
  'skynet.be', 'bluewin.ch',
]);
export const isFreeMail = (domain: string): boolean => FREE.has(domain.trim().toLowerCase());

// adresse exacte, ou domaine et sous-domaines si l'entrée commence par '@'
export function matchesSender(entry: string, email: string): boolean {
  const e = entry.toLowerCase(), m = email.toLowerCase();
  if (e[0] !== '@') return e === m;
  const d = m.slice(m.lastIndexOf('@') + 1);
  return d === e.slice(1) || d.endsWith('.' + e.slice(1));
}

// Une entrée couverte par un domaine de l'autre liste n'est refusée que pour un blocage : un domaine sûr
// l'emporterait (le blocage ne ferait rien), alors qu'une adresse sûre dans un domaine bloqué est une exception valable.
export function conflict(kind: SenderKind, entry: string, other: SenderEntry[]): { same: SenderEntry } | { coveredBy: SenderEntry } | null {
  const same = other.find((o) => o.address === entry);
  if (same) return { same };
  const coveredBy = kind === 'blocked' && other.find((o) => o.address[0] === '@' && matchesSender(o.address, entry));
  return coveredBy ? { coveredBy } : null;
}

// --- Règles ---

const TYPE: Record<Field, string> = { from: 'From', to: 'ToOrCc', subject: 'Subject' };
const FIELD: Record<string, Field> = { From: 'from', ToOrCc: 'to', Subject: 'subject' };
const KEYWORDS = { seen: '$seen', flag: '$flagged' } as const;

// « vide » = absent, null, false, {} ou []
const empty = (v: unknown): boolean =>
  v == null || v === false || (Array.isArray(v) && !v.length) ||
  (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length);
const keysOf = (v: unknown): string[] =>
  v && typeof v === 'object' ? Object.entries(v as Record<string, unknown>).filter(([, x]) => x === true).map(([k]) => k) : [];
const set = (ids: string[]) => Object.fromEntries(ids.map((k) => [k, true]));

// Exception spam écrite dans toute règle qui transfère (jamais de transfert de pourriel)
export const SPAM_GUARD = { '0': { '@type': 'SpamScore', percent: 50 } };
export const FORWARD_MAX = 5;

// Comparaison champ par champ : le serveur réordonne les clés
export function isGuard(m: unknown): boolean {
  if (!m || typeof m !== 'object') return false;
  const e = Object.entries(m as Record<string, unknown>);
  if (e.length !== 1 || e[0][0] !== '0') return false;
  const g = e[0][1] as Record<string, unknown> | null;
  return !!g && typeof g === 'object' && Object.keys(g).length === 2 && g['@type'] === 'SpamScore' && g.percent === 50;
}

// une seule adresse et keepCopy booléen, sinon null
function redirectOf(r: unknown): { to: string; keepCopy: boolean } | null {
  if (!r || typeof r !== 'object') return null;
  const { addresses, keepCopy, ...rest } = r as Record<string, unknown>;
  const to = keysOf(addresses);
  if (Object.keys(rest).length || to.length !== 1 || Object.keys(addresses as object).length !== 1 || typeof keepCopy !== 'boolean') return null;
  return { to: to[0], keepCopy };
}

// null = hors du sous-ensemble modifiable (« créée ailleurs »)
export function ruleToForm(r: MailRule): RuleForm | null {
  const c = r.conditions ?? {}, a = r.actions ?? {};
  if (Object.keys(c).some((k) => !['matchAll', 'matchAny', 'matchNone'].includes(k))) return null;
  if (!empty(c.matchAny)) return null;
  const guard = isGuard(c.matchNone);
  if (!guard && !empty(c.matchNone)) return null;
  let forward: RuleForm['forward'] = null;
  if (!empty(a.redirect)) {
    forward = guard ? redirectOf(a.redirect) : null;
    if (!forward) return null;
  } else if (guard) return null;
  const all = Object.values((c.matchAll ?? {}) as Record<string, Record<string, unknown>>);
  if (all.length !== 1) return null;
  const t = all[0];
  if (!t || typeof t !== 'object') return null;
  const type = t['@type'] as string;
  if (!Object.hasOwn(FIELD, type)) return null;
  const field = FIELD[type];
  const op = t.operator as string;
  if (!(field === 'subject' ? ['contains', 'is'] : ['is', 'contains', 'domain']).includes(op)) return null;
  if (Object.keys(t).some((k) => !['@type', 'operator', 'values'].includes(k))) return null;
  const values = keysOf(t.values);
  if (!values.length || values.some((v) => v.includes(','))) return null; // la virgule sépare les valeurs dans l'éditeur : on ne peut pas la représenter

  for (const k of Object.keys(a)) if (!['moveTo', 'copyTo', 'addKeywords', 'redirect'].includes(k) && !empty(a[k])) return null;
  const move = keysOf(a.moveTo), labels = keysOf(a.copyTo), kw = keysOf(a.addKeywords);
  if (move.length > 1 || kw.some((k) => k !== '$seen' && k !== '$flagged')) return null;
  if (!move.length && !labels.length && !kw.length && !forward) return null;
  if (forward && !forward.keepCopy && (move.length || labels.length || kw.length)) return null;
  return {
    name: r.name, field, op: op as Op, values, moveTo: move[0] ?? null, labels,
    seen: kw.includes(KEYWORDS.seen), flag: kw.includes(KEYWORDS.flag), forward,
  };
}

// Valeurs saisies (séparées par des virgules) normalisées, ou message d'erreur
export function parseValues(raw: string, field: Field, op: Op): { values: string[] } | { error: string } {
  const values = raw.split(',').map((v) => v.trim()).filter(Boolean);
  if (!values.length) return { error: t.filters.editor.needValue };
  if (values.length > 64) return { error: t.filters.editor.tooMany };
  if (field === 'subject') return { values };
  if (op === 'is') {
    const bad = values.find((v) => !normalizeEntry(v) || v.startsWith('@'));
    return bad ? { error: t.filters.editor.badAddress(bad) } : { values: values.map((v) => v.toLowerCase()) };
  }
  if (op === 'domain') {
    const bad = values.find((v) => v.includes('@') || /\s/.test(v));
    return bad ? { error: t.filters.editor.badDomain(bad) } : { values: values.map((v) => v.toLowerCase()) };
  }
  return { values: values.map((v) => v.toLowerCase()) };
}

export function formToRule(f: RuleForm): Pick<MailRule, 'name' | 'conditions' | 'actions'> {
  const actions: Record<string, unknown> = {};
  if (!f.forward || f.forward.keepCopy) { // sans copie gardée, le transfert est la seule action
    if (f.moveTo) actions.moveTo = set([f.moveTo]);
    if (f.labels.length) actions.copyTo = set(f.labels); // l'essai (Task 0) : copyTo garde le message dans la boîte de réception
    const kw = [f.seen && KEYWORDS.seen, f.flag && KEYWORDS.flag].filter(Boolean) as string[];
    if (kw.length) actions.addKeywords = set(kw);
  }
  if (f.forward) actions.redirect = { addresses: set([f.forward.to]), keepCopy: f.forward.keepCopy };
  return {
    name: f.name,
    conditions: {
      matchAll: { '0': { '@type': TYPE[f.field], operator: f.op, values: set(f.values) } },
      ...(f.forward && { matchNone: SPAM_GUARD }),
    },
    actions,
  };
}

export function summarize(f: RuleForm, boxName: (id: string) => string | null): string {
  const L = t.filters.summary;
  const op = f.field === 'subject' && f.op === 'is' ? L.op.exactly : L.op[f.op];
  const box = (id: string) => `« ${boxName(id) ?? L.deleted} »`;
  const acts = [
    f.moveTo && L.moveTo(box(f.moveTo)),
    ...f.labels.map((id) => L.label(box(id))),
    f.seen && L.seen,
    f.flag && L.flag,
    f.forward && L.forward(f.forward.to),
    f.forward && !f.forward.keepCopy && L.noCopy,
  ].filter(Boolean);
  return `${t.filters.editor.if} ${L.who[f.field]} ${op} ${f.values.join(` ${L.or} `)} ${L.then} ${acts.join(', ')}`;
}

export const nextPosition = (rules: MailRule[]): number =>
  rules.length ? Math.max(...rules.map((r) => r.position)) + 10 : 0;

// --- Transfert global et plafond ---

export class ForwardMaxError extends Error {}
// La règle relue diffère de celle ouverte dans l'éditeur : rien n'est écrit.
export class ChangedElsewhereError extends Error {}
// Échange d'expéditeur interrompu : l'entrée est créée mais n'a pu être retirée de l'autre liste, ni annulée.
// L'adresse est alors dans les deux listes (la liste sûre l'emporte), jamais dans aucune.
export class PartialSwapError extends Error {
  constructor(public entry: SenderEntry) { super('échange partiel'); }
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
// Égalité de ce que l'éditeur sait écrire : ni l'ordre des clés ni les valeurs par défaut du serveur ne comptent.
export function sameForm(a: RuleForm | null, b: RuleForm | null): boolean {
  if (!a || !b) return false;
  return a.name === b.name && a.field === b.field && a.op === b.op && a.moveTo === b.moveTo && a.seen === b.seen && a.flag === b.flag
    && sameSet(a.values, b.values) && sameSet(a.labels, b.labels)
    && a.forward?.to === b.forward?.to && a.forward?.keepCopy === b.forward?.keepCopy;
}

// Erreur d'une action de transfert, en liste fermée : le détail technique (HTTP, description du serveur) reste en console.
export function forwardError(e: unknown): string {
  if (e instanceof ForwardMaxError) return t.filters.forward.max;
  if (e instanceof ChangedElsewhereError) return t.filters.editor.changedElsewhere;
  if (e instanceof JmapError && e.type === 'forbidden') return t.filters.forward.forbidden;
  console.warn(e);
  return t.filters.saveFailed;
}

export interface GlobalForward { rule: MailRule; to: string; keepCopy: boolean }

export function globalForward(rules: MailRule[]): GlobalForward | null {
  let best: GlobalForward | null = null;
  for (const rule of rules) {
    const c = rule.conditions ?? {}, a = rule.actions ?? {};
    const fw = redirectOf(a.redirect);
    if (!fw || !empty(c.matchAll) || !empty(c.matchAny) || !isGuard(c.matchNone)) continue;
    if (Object.keys(a).some((k) => k !== 'redirect' && !empty(a[k]))) continue;
    if (!best || (rule.isEnabled && !best.rule.isEnabled) || (rule.isEnabled === best.rule.isEnabled && rule.position < best.rule.position)) best = { rule, ...fw };
  }
  return best;
}

export function globalForwardRule(to: string, keepCopy: boolean, rules: MailRule[], name: string): Pick<MailRule, 'name' | 'conditions' | 'actions' | 'position'> {
  return {
    name, conditions: { matchAll: {}, matchNone: SPAM_GUARD },
    actions: { redirect: { addresses: set([to]), keepCopy } },
    position: rules.length ? Math.max(0, Math.min(...rules.map((r) => r.position)) - 10) : 0,
  };
}

export const forwardCount = (rules: MailRule[]): number =>
  rules.filter((r) => r.isEnabled).reduce((n, r) => n + keysOf((r.actions?.redirect as { addresses?: unknown } | null)?.addresses).length, 0);
// règles actives qui transfèrent (le rappel compte des règles, pas des adresses)
export const forwardRuleCount = (rules: MailRule[]): number => rules.filter((r) => forwardCount([r]) > 0).length;
export const canAddForward = (rules: MailRule[], added: number): boolean => forwardCount(rules) + added <= FORWARD_MAX;

export function parseForwardTarget(raw: string, mine: string[]): { to: string } | { error: string } {
  const s = raw.trim(), L = t.filters.forward;
  if (!EMAIL_RE.test(s)) return { error: /^@|[<>,;\s]/.test(s) ? L.single : L.invalid };
  const to = s.toLowerCase();
  return mine.some((m) => m.trim().toLowerCase() === to) ? { error: L.mine } : { to };
}

// --- Réponse automatique ---

export function vacationState(v: Vacation, now: Date): { kind: 'active' } | { kind: 'scheduled'; from: Date } | null {
  if (!v.isEnabled) return null;
  if (v.toDate && new Date(v.toDate) < now) return null;
  if (v.fromDate && new Date(v.fromDate) > now) return { kind: 'scheduled', from: new Date(v.fromDate) };
  return { kind: 'active' };
}

export const checkVacation = (v: Vacation): 'endBeforeStart' | null =>
  v.fromDate && v.toDate && new Date(v.toDate) < new Date(v.fromDate) ? 'endBeforeStart' : null;

// ponytail: ignore les commentaires /* */ ; faux positif sans gravité
export const includesManaged = (script: string): boolean =>
  /^\s*include\s+(:personal\s+|:once\s+)*"managed"\s*;/m.test(script);

// --- Appels JMAP (compte principal) ---

export interface FiltersApi {
  senders(kind: SenderKind): Promise<SenderEntry[]>;
  addSender(kind: SenderKind, address: string): Promise<SenderEntry>;
  removeSender(kind: SenderKind, id: string): Promise<void>;
  rules(): Promise<MailRule[]>;
  createRule(r: Pick<MailRule, 'name' | 'conditions' | 'actions' | 'position'>): Promise<string>;
  updateRule(id: string, patch: Partial<Pick<MailRule, 'name' | 'conditions' | 'actions' | 'isEnabled'>>): Promise<void>;
  destroyRule(id: string): Promise<void>;
  swapSender(to: SenderKind, address: string, removeId: string): Promise<SenderEntry>;
  vacation(): Promise<Vacation>;
  setVacation(patch: Partial<Vacation>): Promise<void>;
  foreignSieve(): Promise<boolean>;
}

const OBJECT: Record<SenderKind, string> = { blocked: 'x:BlockedSender', safe: 'x:SafeSender' };

export function createFiltersApi(client: Pick<Client, 'request' | 'download' | 'session' | 'loadSession'>): FiltersApi {
  const call = (calls: Invocation[], caps: string[]) => client.request(calls, { caps });
  const stalwart = (calls: Invocation[]) => call(calls, [STALWART]);

  async function list<T>(method: string, caps: string[]): Promise<T[]> {
    return result<{ list: T[] }>(await call([[method, { ids: null }, 'g']], caps), 'g').list;
  }

  return {
    senders: (kind) => list<SenderEntry>(`${OBJECT[kind]}/get`, [STALWART]),
    async addSender(kind, address) {
      const r = setResult(await stalwart([[`${OBJECT[kind]}/set`, { create: { n: { address } } }, 'c']]), 'c');
      return { id: r.created!.n.id, address };
    },
    async removeSender(kind, id) {
      try {
        setResult(await stalwart([[`${OBJECT[kind]}/set`, { destroy: [id] }, 'd']]), 'd');
      } catch (e) {
        if (!(e instanceof JmapError && e.type === 'notFound')) throw e; // déjà retirée ailleurs : but atteint
      }
    },
    async rules() {
      const all = await list<MailRule>('x:MailRule/get', [STALWART]);
      return all.sort((a, b) => a.position - b.position); // tri stable : ordre reçu à position égale
    },
    async createRule(rule) {
      return setResult(await stalwart([['x:MailRule/set', { create: { n: { ...rule, isEnabled: true } } }, 'c']]), 'c').created!.n.id;
    },
    async updateRule(id, patch) {
      setResult(await stalwart([['x:MailRule/set', { update: { [id]: patch } }, 'u']]), 'u');
    },
    async destroyRule(id) {
      setResult(await stalwart([['x:MailRule/set', { destroy: [id] }, 'd']]), 'd');
    },
    // Crée d'abord, retire ensuite : jamais l'adresse dans aucune liste.
    async swapSender(to, address, removeId) {
      const from = to === 'blocked' ? 'safe' : 'blocked';
      const created = setResult(await stalwart([[`${OBJECT[to]}/set`, { create: { n: { address } } }, 'c']]), 'c').created!.n.id;
      try {
        setResult(await stalwart([[`${OBJECT[from]}/set`, { destroy: [removeId] }, 'd']]), 'd');
      } catch (e) {
        // Déjà retiré ailleurs : le but du retrait est atteint.
        if (e instanceof JmapError && e.type === 'notFound') return { id: created, address };
        // Retrait peut-être déjà effectué (erreur ambiguë) : pas de compensation, l'adresse reste au pire dans les deux listes.
        if (!(e instanceof JmapError) || ['http', 'missingResponse', 'unauthenticated', 'serverFail', 'serverUnavailable'].includes(e.type)) throw new PartialSwapError({ id: created, address });
        try {
          setResult(await stalwart([[`${OBJECT[to]}/set`, { destroy: [created] }, 'd']]), 'd');
        } catch {
          throw new PartialSwapError({ id: created, address });
        }
        throw e;
      }
      return { id: created, address };
    },
    async vacation() {
      const r = await call([['VacationResponse/get', { ids: ['singleton'] }, 'g']], [VACATION]);
      const v = result<{ list: Partial<Vacation>[] }>(r, 'g').list[0] ?? {};
      return {
        isEnabled: !!v.isEnabled, fromDate: v.fromDate ?? null, toDate: v.toDate ?? null,
        subject: v.subject ?? null, textBody: v.textBody ?? null, htmlBody: v.htmlBody ?? null,
      };
    },
    async setVacation(patch) {
      setResult(await call([['VacationResponse/set', { update: { singleton: patch } }, 'u']], [VACATION]), 'u');
    },
    async foreignSieve() {
      if (!(client.session() ?? (await client.loadSession())).sieve) return false; // compte sans Sieve : rien à signaler
      let scripts: { name: string; isActive: boolean; blobId?: string }[];
      try {
        scripts = await list('SieveScript/get', [SIEVE]);
      } catch (e) {
        return !(e instanceof JmapError && e.type === 'forbidden'); // lecture impossible : on suppose un conflit, sauf droit refusé
      }
      const other = scripts.find((s) => s.isActive && s.name !== 'managed');
      if (!other) return false;
      try {
        return !includesManaged(await (await client.download(other.blobId!, 'script.siv', 'application/sieve', { primary: true })).text());
      } catch {
        return true; // script étranger illisible : on le suppose en conflit (spec §5.1)
      }
    },
  };
}
