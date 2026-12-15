// Modèle et conversions pures : expéditeurs bloqués/sûrs, règles simples, réponse automatique.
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
]);
export const isFreeMail = (domain: string): boolean => FREE.has(domain.trim().toLowerCase());

// adresse exacte, ou domaine et sous-domaines si l'entrée commence par '@'
export function matchesSender(entry: string, email: string): boolean {
  const e = entry.toLowerCase(), m = email.toLowerCase();
  if (e[0] !== '@') return e === m;
  const d = m.slice(m.lastIndexOf('@') + 1);
  return d === e.slice(1) || d.endsWith('.' + e.slice(1));
}

export function conflict(entry: string, other: SenderEntry[]): { same: SenderEntry } | { coveredBy: SenderEntry } | null {
  const same = other.find((o) => o.address === entry);
  if (same) return { same };
  const coveredBy = other.find((o) => o.address[0] === '@' && matchesSender(o.address, entry));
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

// null = hors du sous-ensemble modifiable (« créée ailleurs »)
export function ruleToForm(r: MailRule): RuleForm | null {
  const c = r.conditions ?? {}, a = r.actions ?? {};
  if (Object.keys(c).some((k) => !['matchAll', 'matchAny', 'matchNone'].includes(k))) return null;
  if (!empty(c.matchAny) || !empty(c.matchNone)) return null;
  const all = Object.values((c.matchAll ?? {}) as Record<string, Record<string, unknown>>);
  if (all.length !== 1) return null;
  const t = all[0];
  if (!t || typeof t !== 'object') return null;
  const type = t['@type'] as string;
  if (!Object.hasOwn(FIELD, type)) return null;
  const field = FIELD[type];
  const op = t.operator as string;
  if (!(field === 'subject' ? ['contains', 'is'] : ['is', 'contains', 'domain']).includes(op)) return null;
  const values = keysOf(t.values);
  if (!values.length) return null;

  for (const k of Object.keys(a)) if (!['moveTo', 'copyTo', 'addKeywords'].includes(k) && !empty(a[k])) return null;
  const move = keysOf(a.moveTo), labels = keysOf(a.copyTo), kw = keysOf(a.addKeywords);
  if (move.length > 1 || kw.some((k) => k !== '$seen' && k !== '$flagged')) return null;
  if (!move.length && !labels.length && !kw.length) return null;
  return {
    name: r.name, field, op: op as Op, values, moveTo: move[0] ?? null, labels,
    seen: kw.includes(KEYWORDS.seen), flag: kw.includes(KEYWORDS.flag),
  };
}

export function formToRule(f: RuleForm): Pick<MailRule, 'name' | 'conditions' | 'actions'> {
  const actions: Record<string, unknown> = {};
  if (f.moveTo) actions.moveTo = set([f.moveTo]);
  if (f.labels.length) actions.copyTo = set(f.labels); // l'essai (Task 0) : copyTo garde le message dans la boîte de réception
  const kw = [f.seen && KEYWORDS.seen, f.flag && KEYWORDS.flag].filter(Boolean) as string[];
  if (kw.length) actions.addKeywords = set(kw);
  return {
    name: f.name,
    conditions: { matchAll: { '0': { '@type': TYPE[f.field], operator: f.op, values: set(f.values) } } },
    actions,
  };
}

export function summarize(f: RuleForm, boxName: (id: string) => string | null): string {
  const who = { from: "l'expéditeur", to: 'un destinataire', subject: "l'objet" }[f.field];
  const op = f.field === 'subject' && f.op === 'is' ? 'est exactement'
    : { is: 'est', contains: 'contient', domain: 'est du domaine' }[f.op];
  const box = (id: string) => `« ${boxName(id) ?? 'dossier supprimé'} »`;
  const acts = [
    f.moveTo && `ranger dans ${box(f.moveTo)}`,
    ...f.labels.map((id) => `ajouter l'étiquette ${box(id)}`),
    f.seen && 'marquer comme lu',
    f.flag && 'ajouter aux favoris',
  ].filter(Boolean);
  return `Si ${who} ${op} ${f.values.join(' ou ')} alors ${acts.join(', ')}`;
}

export const nextPosition = (rules: MailRule[]): number =>
  rules.length ? Math.max(...rules.map((r) => r.position)) + 10 : 0;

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
