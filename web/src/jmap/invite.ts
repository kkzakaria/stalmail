// Invitation reçue dans un message (iTIP/iMIP) : que faire de l'évènement lu par CalendarEvent/parse. Fonctions pures.
// Sûreté : un courriel ne modifie qu'un maître isOrigin:false dont l'organisateur concorde ; une annulation n'est écrite
// que si l'expéditeur est cet organisateur. Tout le reste (forgé, transféré, ambigu) n'écrit rien.
import { defaultReminder, myParticipantId, myStatus, reminderAlerts, type CalEvent, type NewEvent, type PartStat } from './calendar';
import type { BodyPart, FullEmail } from './mail';

export type ParsedEvent = CalEvent & { method?: string };
export type InviteAction =
  | { kind: 'none' }
  | { kind: 'info' }
  | { kind: 'reply'; key: string; masterId: string | null; status: PartStat | null } // masterId null → création
  | { kind: 'cancelled'; ids: string[] }; // maîtres à marquer (vide : rien à écrire)

export const calendarPart = (e: FullEmail): BodyPart | undefined => e.attachments?.find((p) => p.type.toLowerCase() === 'text/calendar' && !!p.blobId);

const lower = (a?: string | null) => (a ?? '').toLowerCase();

export function inviteAction(p: ParsedEvent | undefined, masters: CalEvent[], identities: string[], from: string): InviteAction {
  const method = lower(p?.method);
  if (!p || (method !== 'request' && method !== 'cancel')) return { kind: 'none' };
  const organizer = lower(p.organizerCalendarAddress);
  // Maître que je n'organise pas, du même organisateur (isOrigin absent : traité comme le mien).
  const theirs = (m: CalEvent) => m.isOrigin === false && !!organizer && lower(m.organizerCalendarAddress) === organizer;
  if (method === 'cancel') {
    const byOrganizer = !!organizer && lower(from) === organizer.replace(/^mailto:/, '');
    return { kind: 'cancelled', ids: byOrganizer ? masters.filter((m) => theirs(m) && m.status !== 'cancelled').map((m) => m.id) : [] };
  }
  if (!organizer || !myParticipantId(p, identities) || !masters.every(theirs)) return { kind: 'info' };
  const [m] = [...masters].sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    kind: 'reply', masterId: m?.id ?? null,
    key: (m && myParticipantId(m, identities)) ?? myParticipantId(p, identities)!,
    status: (m && myStatus(m, identities)) ?? myStatus(p, identities),
  };
}

// Propriétés posées par le serveur (nulles dans un évènement lu par parse) ou propres au message.
const DROP = ['method', 'id', 'iCalendar', 'isOrigin', 'isDraft', 'baseEventId', 'calendarIds', 'utcStart', 'utcEnd'];

export function eventToCreate(p: ParsedEvent, key: string, status: PartStat): NewEvent {
  const ev = Object.fromEntries(Object.entries(p).filter(([k]) => !DROP.includes(k))) as NewEvent;
  ev.participants = { ...ev.participants, [key]: { ...ev.participants?.[key], participationStatus: status } };
  if (!Object.keys(p.alerts ?? {}).length) ev.alerts = reminderAlerts(defaultReminder(!!p.showWithoutTime));
  ev.useDefaultAlerts = false; // un seul rappel : celui de l'invitation, sinon le défaut
  return ev;
}
