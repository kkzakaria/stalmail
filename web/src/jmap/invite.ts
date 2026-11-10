// Invitation reçue dans un message (iTIP/iMIP) : que faire de l'évènement lu par CalendarEvent/parse. Fonctions pures.
// Sûreté : un courriel ne touche qu'un maître isOrigin:false dont l'organisateur concorde et n'est pas moi ; une
// annulation ne cible que si l'expéditeur est cet organisateur (et seulement sur un clic : Stalwart applique déjà lui-même
// les annulations authentifiées). Tout le reste (forgé, transféré, ambigu, une seule occurrence, périmé) n'écrit rien.
import { defaultReminder, myParticipantId, myStatus, reminderAlerts, type CalEvent, type NewEvent, type PartStat, type Participant } from './calendar';
import type { BodyPart, FullEmail } from './mail';

export type ParsedEvent = CalEvent & { method?: string; recurrenceId?: string | null };
export type InviteAction =
  | { kind: 'none' }
  | { kind: 'info' }
  | { kind: 'reply'; key: string; masterId: string | null; status: PartStat | null } // masterId null → création
  | { kind: 'cancelled'; ids: string[] }; // maîtres que « Retirer de l'agenda » marquerait (vide : rien à proposer)

export const calendarPart = (e: FullEmail): BodyPart | undefined => e.attachments?.find((p) => p.type.toLowerCase() === 'text/calendar' && !!p.blobId);

const lower = (a?: string | null) => (a ?? '').toLowerCase();

// Organisé par moi : organisateur, ou participant propriétaire, à l'une de mes adresses.
export function organizedByMe(ev: Pick<CalEvent, 'organizerCalendarAddress' | 'participants'>, identities: string[]): boolean {
  const mine = new Set(identities.map(lower));
  return mine.has(lower(ev.organizerCalendarAddress))
    || Object.values(ev.participants ?? {}).some((p) => p.roles?.owner && mine.has(lower(p.calendarAddress)));
}

export function inviteAction(p: ParsedEvent | undefined, masters: CalEvent[], identities: string[], from: string): InviteAction {
  const method = lower(p?.method);
  if (!p || (method !== 'request' && method !== 'cancel')) return { kind: 'none' };
  const organizer = lower(p.organizerCalendarAddress);
  // Une seule occurrence (recurrenceId, vérifié sur Stalwart 1.0.3) : jamais appliquée à toute la série.
  if (!organizer || p.recurrenceId || organizedByMe(p, identities)) return { kind: 'info' };
  // Maître que je n'organise pas, du même organisateur (isOrigin absent : traité comme le mien).
  const theirs = (m: CalEvent) => m.isOrigin === false && lower(m.organizerCalendarAddress) === organizer && !organizedByMe(m, identities);
  if (method === 'cancel') {
    // Vieille annulation rouverte après une nouvelle invitation : périmée.
    if (masters.some((m) => (p.sequence ?? 0) < (m.sequence ?? 0))) return { kind: 'info' };
    // Annulation d'un autre expéditeur que l'organisateur : information seule, ni libellé d'annulation ni bouton.
    if (lower(from) !== organizer.replace(/^mailto:/, '')) return { kind: 'info' };
    return { kind: 'cancelled', ids: masters.filter((m) => theirs(m) && m.status !== 'cancelled').map((m) => m.id) };
  }
  if (!myParticipantId(p, identities) || !masters.every(theirs) || masters.some((m) => m.status === 'cancelled')) return { kind: 'info' };
  const [m] = [...masters].sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    kind: 'reply', masterId: m?.id ?? null,
    key: (m && myParticipantId(m, identities)) ?? myParticipantId(p, identities)!,
    status: (m && myStatus(m, identities)) ?? myStatus(p, identities),
  };
}

// Champs repris de l'invitation, rien d'autre (sendTo, x-props, métadonnées serveur, iCalendar… sont écartés).
// sequence : le REPLY doit porter celle de l'invitation (RFC 5546) ; recurrenceOverrides : occurrences déplacées ou
// retirées par l'organisateur, réduites à OVERRIDE_FIELDS (pas de participants ni d'organisateur par occurrence).
const EVENT_FIELDS = ['uid', 'title', 'description', 'locations', 'start', 'duration', 'timeZone', 'showWithoutTime', 'recurrenceRule', 'status', 'sequence'] as const;
const OVERRIDE_FIELDS = ['start', 'duration', 'title', 'description', 'locations', 'showWithoutTime', 'status', 'excluded'];
const pick = (o: object, keys: readonly string[]) => Object.fromEntries(Object.entries(o).filter(([k, v]) => keys.includes(k) && v !== undefined && v !== null));

// Participants réduits à l'essentiel ; propriétaire seulement sur l'entrée de l'organisateur.
function participantsOf(p: ParsedEvent): Record<string, Participant> {
  const organizer = lower(p.organizerCalendarAddress);
  return Object.fromEntries(Object.entries(p.participants ?? {}).filter(([, x]) => x.calendarAddress).map(([k, x]) => [k, {
    ...pick(x, ['calendarAddress', 'name', 'participationStatus', 'expectReply']),
    roles: lower(x.calendarAddress) === organizer ? { owner: true, attendee: true } : { attendee: true },
  } as Participant]));
}

// Accepté ou peut-être : un seul rappel (le mien s'il existe déjà, sinon le défaut) ; refusé : aucun.
// Les alertes d'une invitation ne sont jamais reprises : l'expéditeur imposerait ses rappels (nombre, action « email »).
export const replyAlerts = (status: PartStat, allDay: boolean, existing?: CalEvent['alerts']): Partial<NewEvent> =>
  status === 'declined' ? {} : { alerts: Object.keys(existing ?? {}).length ? existing : reminderAlerts(defaultReminder(allDay)), useDefaultAlerts: false };

export function eventToCreate(p: ParsedEvent, key: string, status: PartStat): NewEvent {
  const ev = pick(p, EVENT_FIELDS) as NewEvent;
  const overrides = (p as { recurrenceOverrides?: Record<string, object> | null }).recurrenceOverrides;
  if (overrides) Object.assign(ev, { recurrenceOverrides: Object.fromEntries(Object.entries(overrides).map(([k, o]) => [k, pick(o, OVERRIDE_FIELDS)])) });
  ev.organizerCalendarAddress = p.organizerCalendarAddress;
  ev.participants = participantsOf(p);
  if (ev.participants[key]) ev.participants[key].participationStatus = status;
  return { ...ev, ...replyAlerts(status, !!p.showWithoutTime) };
}
