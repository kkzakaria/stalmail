// Anniversaires des contacts recopiés dans l'agenda « Anniversaires » (géré par stalmail, lecture seule). Fonctions pures.
// uid dérivé du contact et de la clé de l'entrée : deux appareils écrivent le même évènement ; les doublons se nettoient.
import { t } from '../strings';
import { BIRTHDAY_MARK, type Cal, type CalEvent, type NewEvent, type RecurrenceRule } from './calendar';
import { byId, fullName, type Card, type NewCard } from './contacts';

type Day = { day: number; month: number; year?: number };
const PREFIX = 'stalmail-anniv:';
const MAX = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (y: number) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export const birthdayUid = (cardUid: string, key: string) => `${PREFIX}${cardUid}:${key}`;
// Clé après le dernier « : » (l'uid du contact en contient souvent : urn:uuid:…).
export function cardUidOf(eventUid: string): string | null {
  if (!eventUid.startsWith(PREFIX)) return null;
  return eventUid.slice(PREFIX.length, eventUid.lastIndexOf(':')) || null;
}
export const isBirthdayCalendar = (c: Cal) => c.description === BIRTHDAY_MARK;

// Jour et mois existants (29/02 compris) ; année gardée seulement si la date existe cette année-là.
export function validDay(d: Partial<Day>): Day | null {
  const { day, month, year } = d;
  if (!Number.isInteger(month) || month! < 1 || month! > 12 || !Number.isInteger(day) || day! < 1 || day! > MAX[month! - 1]) return null;
  const okYear = Number.isInteger(year) && year! >= 1 && year! <= 9999 && !(month === 2 && day === 29 && !leap(year!));
  return { day: day!, month: month!, ...(okYear && { year }) };
}

type Entry = NonNullable<Card['anniversaries']>[string];
function dayOf(date: Entry['date']): Day | null {
  if (date['@type'] === 'Timestamp') {
    const d = new Date((date as { utc: string }).utc);
    return isNaN(d.getTime()) ? null : validDay({ day: d.getUTCDate(), month: d.getUTCMonth() + 1, year: d.getUTCFullYear() });
  }
  return validDay(date as Day);
}

const titleOf = (kind: string | undefined, name: string) =>
  kind === 'birth' ? t.calendar.birthday(name) : kind === 'wedding' ? t.calendar.wedding(name) : t.calendar.anniversary(name);

// Journée entière annuelle, rappel par défaut de l'agenda (la veille à 9 h). Sans année : 2000 (bissextile).
// 29 février : dernier jour de février, donc le 28 les autres années (le serveur ne produirait rien).
export function birthdayEvents(card: Card): NewEvent[] {
  return Object.entries(card.anniversaries ?? {}).flatMap(([key, a]) => {
    const d = a?.date && dayOf(a.date);
    if (!d) return [];
    const recurrenceRule: RecurrenceRule = { '@type': 'RecurrenceRule', frequency: 'yearly', ...(d.month === 2 && d.day === 29 && { byMonth: ['2'], byMonthDay: [-1] }) };
    return [{
      uid: birthdayUid(card.uid, key), title: titleOf(a.kind, fullName(card)), showWithoutTime: true,
      start: `${pad(d.year ?? 2000, 4)}-${pad(d.month)}-${pad(d.day)}T00:00:00`, duration: 'P1D', recurrenceRule, useDefaultAlerts: true,
    }];
  });
}

// Ce dont dépendent les évènements (uid, nom affiché, dates) : une liste de cartes réémise à l'identique ne relance rien.
export const birthdayKey = (cards: Card[]) =>
  cards.map((c) => JSON.stringify([c.uid, fullName(c), c.anniversaries ?? null])).sort().join('\n');

export interface BirthdayPlan { create: NewEvent[]; update: Record<string, Record<string, unknown>>; destroy: string[] }

// Le serveur relit la règle sans @type : seules fréquence et filtres comptent.
const ruleKey = (r?: RecurrenceRule | null) => JSON.stringify([r?.frequency, r?.byMonth ?? null, r?.byMonthDay ?? null]);

export function planBirthdays(cards: Card[], existing: CalEvent[]): BirthdayPlan {
  const wanted = new Map(cards.flatMap(birthdayEvents).map((e) => [e.uid, e]));
  const plan: BirthdayPlan = { create: [], update: {}, destroy: [] };
  const byUid = new Map<string, CalEvent[]>();
  for (const e of existing) if (cardUidOf(e.uid)) byUid.set(e.uid, [...(byUid.get(e.uid) ?? []), e]);
  for (const [uid, list] of byUid) {
    const [keep, ...dups] = [...list].sort(byId);
    plan.destroy.push(...dups.map((e) => e.id));
    const w = wanted.get(uid);
    if (!w) {
      plan.destroy.push(keep.id);
      continue;
    }
    const patch: Record<string, unknown> = {};
    if (keep.title !== w.title) patch.title = w.title;
    if (keep.start !== w.start) patch.start = w.start;
    if (ruleKey(keep.recurrenceRule) !== ruleKey(w.recurrenceRule)) patch.recurrenceRule = w.recurrenceRule;
    if (Object.keys(patch).length) plan.update[keep.id] = patch;
  }
  plan.create = [...wanted.values()].filter((e) => !byUid.has(e.uid));
  return plan;
}

const birthKey = (c: NewCard) => Object.entries(c.anniversaries ?? {}).find(([, a]) => a?.kind === 'birth')?.[0];

export function birthdayOf(card: NewCard): Day | null {
  const k = birthKey(card);
  return k ? dayOf(card.anniversaries![k].date) : null;
}

// Map entière (les autres entrées gardées) : un chemin anniversaries/<clé> serait refusé quand la map est absente.
export function birthdayPatch(card: NewCard, b: Day | null): Partial<NewCard> {
  const all = { ...card.anniversaries };
  const k = birthKey(card);
  if (b) {
    const date = { '@type': 'PartialDate' as const, ...(b.year && { year: b.year }), month: b.month, day: b.day };
    // Autres propriétés de l'entrée (place, propriétés inconnues d'un client CardDAV) gardées.
    all[k ?? (all.birth ? 'birth1' : 'birth')] = { ...(k && all[k]), '@type': 'Anniversary', kind: 'birth', date };
  } else if (k) delete all[k];
  return { anniversaries: Object.keys(all).length ? all : null };
}
