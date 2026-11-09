// Agenda JMAP (JSCalendar « bis », draft -33) : types, formulaire ↔ évènement, durées et fuseaux. Fonctions pures.
// Pièges du serveur : recurrenceRule au singulier (recurrenceRules est ignoré sans erreur), adresses en calendarAddress « mailto: ».
import { t } from '../strings';
import { parseRecipients, formatRecipients } from './compose';

export interface Cal {
  id: string; name: string; description: string | null; color: string | null; isVisible: boolean; isDefault: boolean; timeZone: string | null; sortOrder: number;
  defaultAlertsWithTime?: Record<string, Alert> | null; defaultAlertsWithoutTime?: Record<string, Alert> | null; // appliquées si useDefaultAlerts
}
export type PartStat = 'needs-action' | 'accepted' | 'declined' | 'tentative';
export interface Participant { calendarAddress?: string; name?: string; roles?: Record<string, true>; participationStatus?: PartStat; expectReply?: boolean }
export interface Alert { '@type': 'Alert'; trigger: { '@type': 'OffsetTrigger'; offset: string; relativeTo?: 'start' }; action: 'display' | 'email' }
export interface RecurrenceRule { '@type': 'RecurrenceRule'; frequency: 'daily' | 'weekly' | 'monthly' | 'yearly'; interval?: number; byMonth?: string[]; byMonthDay?: number[]; [k: string]: unknown }
export interface CalEvent {
  id: string; uid: string; calendarIds: Record<string, true>; title?: string; description?: string;
  locations?: Record<string, { name?: string }> | null; start: string; duration?: string; timeZone?: string | null;
  utcStart?: string; showWithoutTime?: boolean; recurrenceRule?: RecurrenceRule | null; alerts?: Record<string, Alert> | null;
  useDefaultAlerts?: boolean; participants?: Record<string, Participant> | null; organizerCalendarAddress?: string | null;
  status?: 'confirmed' | 'tentative' | 'cancelled'; isOrigin?: boolean; sequence?: number;
}
export type NewEvent = Omit<CalEvent, 'id' | 'calendarIds' | 'utcStart'>;
export interface Occurrence { id: string; baseEventId: string | null; title?: string; start: string; duration?: string; utcStart: string; utcEnd: string; showWithoutTime?: boolean; calendarIds: Record<string, true>; status?: CalEvent['status']; recurrenceId: string | null }

export const EVENT_PROPS = ['id', 'uid', 'calendarIds', 'title', 'description', 'locations', 'start', 'duration', 'timeZone', 'utcStart',
  'showWithoutTime', 'recurrenceRule', 'alerts', 'useDefaultAlerts', 'participants', 'organizerCalendarAddress', 'status', 'isOrigin', 'sequence'];
export const OCC_PROPS = ['id', 'baseEventId', 'title', 'start', 'duration', 'utcStart', 'utcEnd', 'showWithoutTime', 'calendarIds', 'status', 'recurrenceId'];
export const BIRTHDAY_MARK = 'stalmail:birthdays';
export const BIRTHDAY_CALENDAR = 'Anniversaires';

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
export type Reminder = 'none' | 'at' | 'm5' | 'm15' | 'm30' | 'h1' | 'd1' | 'day9' | 'eve9' | 'd2_9' | 'w1_9' | 'custom';
// Décalage par rapport au début ; journée entière : le début est minuit, « -PT15H » est donc la veille à 9 h.
const OFFSETS: Partial<Record<Reminder, string>> = {
  at: 'PT0S', m5: '-PT5M', m15: '-PT15M', m30: '-PT30M', h1: '-PT1H', d1: '-P1D',
  day9: 'PT9H', eve9: '-PT15H', d2_9: '-P1DT15H', w1_9: '-P6DT15H',
};
export const REMINDERS_TIMED: Reminder[] = ['none', 'at', 'm5', 'm15', 'm30', 'h1', 'd1'];
export const REMINDERS_ALLDAY: Reminder[] = ['none', 'day9', 'eve9', 'd2_9', 'w1_9'];
export const defaultReminder = (allDay: boolean): Reminder => (allDay ? 'eve9' : 'm15');

export function reminderAlerts(r: Reminder, existing?: CalEvent['alerts']): CalEvent['alerts'] {
  if (r === 'custom') return existing;
  const offset = OFFSETS[r];
  return offset ? { a: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset, relativeTo: 'start' }, action: 'display' } } : null;
}

// Un seul rappel « display » relatif au début, d'un décalage de la liste ; tout le reste est « custom » (conservé tel quel).
export function reminderOf(ev: CalEvent): Reminder {
  const alerts = Object.values(ev.alerts ?? {});
  if (!alerts.length) return 'none';
  const [a] = alerts;
  if (alerts.length > 1 || a.action !== 'display' || a.trigger['@type'] !== 'OffsetTrigger' || (a.trigger.relativeTo ?? 'start') !== 'start') return 'custom';
  const m = durationMinutes(a.trigger.offset);
  return (ev.showWithoutTime ? REMINDERS_ALLDAY : REMINDERS_TIMED).find((r) => OFFSETS[r] !== undefined && durationMinutes(OFFSETS[r]!) === m) ?? 'custom';
}

export interface EventForm { title: string; allDay: boolean; date: string; endDate: string; startTime: string; endTime: string; location: string; description: string; repeat: Repeat; reminder: Reminder; invitees: string /* chaîne du RecipientField */ }

// Heure locale « AAAA-MM-JJTHH:MM:SS » ↔ millisecondes, comptées comme en UTC (aucun changement d'heure).
const wallMs = (local: string) => Date.parse(`${local.slice(0, 19)}Z`);
const wall = (ms: number) => new Date(ms).toISOString().slice(0, 19);
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export function newForm(day: string, now: Date): EventForm {
  const h = Math.min(now.getHours() + 1, 23);
  const end = wall(wallMs(`${day}T${pad(h)}:00:00`) + 3_600_000);
  return {
    title: '', allDay: false, date: day, endDate: end.slice(0, 10), startTime: `${pad(h)}:00`, endTime: end.slice(11, 16),
    location: '', description: '', repeat: 'none', reminder: defaultReminder(false), invitees: '',
  };
}

function repeatOf(rule: RecurrenceRule | null | undefined): Repeat {
  if (!rule) return 'none';
  const simple = Object.keys(rule).every((k) => k === '@type' || k === 'frequency' || (k === 'interval' && rule.interval === 1));
  return simple ? rule.frequency : 'custom';
}

const bare = (address?: string) => (address ?? '').replace(/^mailto:/i, '');

// Heures lues dans le fuseau de l'évènement (start est déjà une heure locale de ce fuseau).
export function fromEvent(ev: CalEvent): EventForm {
  const allDay = !!ev.showWithoutTime;
  let end: string;
  if (allDay) end = wall(wallMs(ev.start) + (Math.max(durationMinutes(ev.duration ?? 'P1D'), 1440) - 1440) * 60_000);
  else {
    // RFC 8984 : jours nominaux (heure murale), puis heures et minutes exactes ; sans fuseau (flottant), tout est mural.
    const tz = ev.timeZone || 'UTC';
    const { days, mins } = parseDuration(ev.duration ?? 'PT0S');
    const at = zonedMs(wall(wallMs(ev.start) + days * DAY), tz) + mins * 60_000;
    end = wall(at + tzOffset(at, tz));
  }
  const invitees = Object.values(ev.participants ?? {})
    .filter((p) => !p.roles?.owner && p.calendarAddress && p.calendarAddress.toLowerCase() !== ev.organizerCalendarAddress?.toLowerCase())
    .map((p) => (p.name ? { name: p.name, email: bare(p.calendarAddress) } : { email: bare(p.calendarAddress) }));
  return {
    title: ev.title ?? '', allDay, date: ev.start.slice(0, 10), endDate: end.slice(0, 10),
    // Journée entière : heures neutres, reprises si l'on décoche « journée entière ».
    startTime: allDay ? '09:00' : ev.start.slice(11, 16), endTime: allDay ? '10:00' : end.slice(11, 16),
    location: Object.values(ev.locations ?? {})[0]?.name ?? '', description: ev.description ?? '',
    repeat: repeatOf(ev.recurrenceRule), reminder: reminderOf(ev), invitees: formatRecipients(invitees),
  };
}

// Comparaison sans ordre des clés (le serveur ne rend pas les objets dans l'ordre écrit) ; absent = null.
const canon = (v: unknown) => JSON.stringify(v ?? null, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
// Patch d'une modification : propriétés changées seulement (rien d'envoyé aux invités pour un évènement inchangé).
export function changedProps(ev: NewEvent, existing: CalEvent): Partial<NewEvent> {
  return Object.fromEntries(Object.entries(ev).filter(([k, v]) => k !== 'uid' && canon(v) !== canon(existing[k as keyof CalEvent])));
}

export function toEvent(f: EventForm, ctx: { timeZone: string; me: string | null; existing?: CalEvent }): NewEvent {
  const { existing, me } = ctx;
  const ev: NewEvent = { uid: existing?.uid ?? `urn:uuid:${crypto.randomUUID()}`, title: f.title, description: f.description, start: '' };
  if (f.allDay) {
    const days = Math.max(1, Math.round((wallMs(`${f.endDate}T00:00:00`) - wallMs(`${f.date}T00:00:00`)) / DAY) + 1);
    Object.assign(ev, { showWithoutTime: true, start: `${f.date}T00:00:00`, duration: `P${days}D` });
    if (existing?.timeZone) ev.timeZone = null;
  } else {
    const start = `${f.date}T${f.startTime}:00`;
    const timeZone = existing?.timeZone ?? ctx.timeZone;
    // Durée nominale : jours du calendrier (la fin garde son heure murale), puis le reste en temps exact dans le fuseau
    // (une soirée qui traverse le changement d'heure dure 1 h de plus ou de moins que l'écart des heures murales).
    const days = Math.max(0, (wallMs(`${f.endDate}T00:00:00`) - wallMs(`${f.date}T00:00:00`)) / DAY - (f.endTime < f.startTime ? 1 : 0));
    const mid = wall(wallMs(start) + days * DAY);
    const mins = Math.max(0, Math.round((zonedMs(`${f.endDate}T${f.endTime}:00`, timeZone) - zonedMs(mid, timeZone)) / 60_000));
    const duration = days ? `P${days}D${mins ? isoDuration(mins).slice(1) : ''}` : isoDuration(mins);
    Object.assign(ev, { showWithoutTime: false, start, duration, timeZone });
  }
  const loc = f.location.trim();
  const locKey = Object.keys(existing?.locations ?? {})[0] ?? 'l';
  if (loc) ev.locations = { [locKey]: { ...existing?.locations?.[locKey], name: loc } };
  else if (existing?.locations) ev.locations = null;
  ev.recurrenceRule = f.repeat === 'custom' ? existing?.recurrenceRule ?? null : f.repeat === 'none' ? null : { '@type': 'RecurrenceRule', frequency: f.repeat };
  ev.alerts = reminderAlerts(f.reminder, existing?.alerts) ?? null;
  ev.useDefaultAlerts = false; // un seul rappel : celui du formulaire
  const emails = parseRecipients(f.invitees).valid.map((a) => a.email);
  if (me) {
    const participants = participantsFor(emails, me, existing?.participants);
    if (participants) Object.assign(ev, { participants, organizerCalendarAddress: me });
    else if (existing?.participants || existing?.organizerCalendarAddress) Object.assign(ev, { participants: null, organizerCalendarAddress: null });
  } else {
    // Identité d'agenda inconnue : ne jamais écrire les participants (un null partirait en annulation chez chaque invité).
    const same = (a: string[], b: string[]) => a.map((x) => x.toLowerCase()).sort().join() === b.map((x) => x.toLowerCase()).sort().join();
    const before = existing ? parseRecipients(fromEvent(existing).invitees).valid.map((a) => a.email) : [];
    if (!same(emails, before)) throw new Error(t.calendar.errNoIdentity);
  }
  return ev;
}

// Moi propriétaire et accepté, puis chaque invité ; un participant déjà présent garde sa clé et son statut.
export function participantsFor(emails: string[], me: string, existing?: Record<string, Participant> | null): Record<string, Participant> | null {
  if (!emails.length) return null;
  const old = new Map(Object.entries(existing ?? {}).map(([k, p]) => [(p.calendarAddress ?? '').toLowerCase(), [k, p] as const]));
  const wanted = [me, ...emails.map((e) => `mailto:${e}`)].filter((a, i, all) => all.findIndex((b) => b.toLowerCase() === a.toLowerCase()) === i);
  const out: Record<string, Participant> = {};
  const taken = new Set(Object.keys(existing ?? {}));
  wanted.forEach((address, i) => {
    const [oldKey, prev] = old.get(address.toLowerCase()) ?? [];
    let key = oldKey ?? `p${i}`;
    for (let n = i; !oldKey && taken.has(key); ) key = `p${++n}`;
    taken.add(key);
    const fresh: Participant = i === 0
      ? { calendarAddress: me, roles: { owner: true, attendee: true }, participationStatus: 'accepted' }
      : { calendarAddress: address, roles: { attendee: true }, expectReply: true, participationStatus: 'needs-action' };
    out[key] = prev ? { ...prev, ...fresh, participationStatus: prev.participationStatus ?? fresh.participationStatus } : fresh;
  });
  return out;
}

export function myParticipantId(ev: CalEvent, identities: string[]): string | null {
  const mine = new Set(identities.map((a) => a.toLowerCase()));
  return Object.entries(ev.participants ?? {}).find(([, p]) => mine.has((p.calendarAddress ?? '').toLowerCase()))?.[0] ?? null;
}

export function myStatus(ev: CalEvent, identities: string[]): PartStat | null {
  const id = myParticipantId(ev, identities);
  return id ? ev.participants![id].participationStatus ?? 'needs-action' : null;
}

// Durée ISO 8601 (semaines, jours, heures, minutes, secondes ; signe permis pour les décalages de rappel).
function parseDuration(iso: string): { neg: boolean; days: number; mins: number } {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return { neg: false, days: 0, mins: 0 };
  const [w, d, h, min, s] = m.slice(2).map((x) => Number(x ?? 0));
  return { neg: m[1] === '-', days: w * 7 + d, mins: h * 60 + min + Math.floor(s / 60) };
}
export const durationMinutes = (iso: string): number => {
  const { neg, days, mins } = parseDuration(iso);
  const total = days * 1440 + mins;
  return neg ? -total : total;
};
// Partie horaire seule (exacte en RFC 8984) ; toEvent la préfixe des jours nominaux.
export const isoDuration = (minutes: number): string => {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return minutes ? `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}` : 'PT0S';
};

// Décalage (ms) du fuseau à l'instant donné, lu par Intl.
function tzOffset(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms);
  const v = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second')) - Math.floor(ms / 1000) * 1000;
}

// RFC 5545 §3.3.5 : heure ambiguë (retour à l'heure d'hiver) → première occurrence ; heure inexistante (passage à l'heure
// d'été) → avancée de la durée du saut, soit l'heure murale lue avec le décalage d'avant le changement.
// ponytail: décalages pris à ±1 jour, faux si deux changements d'heure tombent à moins d'un jour l'un de l'autre.
function zonedMs(local: string, timeZone: string): number {
  const guess = wallMs(local);
  const before = guess - tzOffset(guess - DAY, timeZone), after = guess - tzOffset(guess + DAY, timeZone);
  const valid = [before, after].filter((ms) => ms + tzOffset(ms, timeZone) === guess);
  return valid.length ? Math.min(...valid) : before;
}
export function zonedToUtc(local: string, timeZone: string): string {
  return `${new Date(zonedMs(local, timeZone)).toISOString().slice(0, 19)}Z`;
}

export function alertText(title: string | undefined, at: { utc: string; timeZone?: string | null } | { day: string }): { title: string; body: string } {
  let body: string;
  if ('day' in at) {
    const [y, m, d] = at.day.split('-').map(Number);
    body = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
  } else {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    body = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: browser }).format(new Date(at.utc));
    if (at.timeZone && at.timeZone !== browser) body += ` (${at.timeZone.split('/').pop()!.replace(/_/g, ' ')})`;
  }
  return { title: title || t.calendar.untitled, body };
}
