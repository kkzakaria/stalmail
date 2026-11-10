// Feuille d'un évènement : date et heure (fuseau du navigateur), lieu, description, répétition, rappel, organisateur, invités.
// Textes de l'évènement en texte React seulement (jamais de HTML).
import { useRef, useState, type ReactNode } from 'react';
import { daysCovered } from '../../app/agendaDates';
import { useFocusTrap } from '../../app/useFocusTrap';
import { fromEvent, zonedToUtc, type CalEvent, type Occurrence, type Reminder } from '../../jmap/calendar';
import { t } from '../../strings';
import { Icon } from '../icons';
import { ReminderPicker } from './EventEditor';

const allDayFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'UTC' });
const timedFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const bare = (a?: string | null) => (a ?? '').replace(/^mailto:/i, '');

// Occurrence affichée : celle qui a été cliquée, sinon le maître (première occurrence, fin calculée dans son fuseau).
function occurrenceOf(ev: CalEvent | undefined, occ: Occurrence | undefined): Occurrence | null {
  if (occ) return occ;
  if (!ev || (!ev.showWithoutTime && !ev.utcStart)) return null;
  const f = fromEvent(ev);
  const utcStart = ev.utcStart ?? '';
  const utcEnd = ev.showWithoutTime ? utcStart : zonedToUtc(`${f.endDate}T${f.endTime}:00`, ev.timeZone || browserZone());
  return { id: ev.id, baseEventId: null, title: ev.title, start: ev.start, duration: ev.duration, utcStart, utcEnd, showWithoutTime: ev.showWithoutTime, calendarIds: ev.calendarIds, status: ev.status, recurrenceId: null };
}

function whenText(o: Occurrence, timeZone?: string | null) {
  if (o.showWithoutTime) {
    const days = daysCovered(o);
    return allDayFmt.formatRange(new Date(`${days[0]}T00:00:00Z`), new Date(`${days[days.length - 1]}T00:00:00Z`));
  }
  const text = timedFmt.formatRange(new Date(o.utcStart), new Date(o.utcEnd));
  return timeZone && timeZone !== browserZone() ? `${text} (${timeZone.split('/').pop()!.replace(/_/g, ' ')})` : text;
}

// onEdit / onDelete : évènement modifiable ; onReminder : évènement d'un autre organisateur, seul son rappel se change ;
// onEditContact : anniversaire d'un contact (agenda Anniversaires, lecture seule).
export function EventSheet({ event, occ, identities, onClose, onEdit, onDelete, onReminder, onEditContact }: {
  event?: CalEvent; occ?: Occurrence; identities: string[]; onClose: () => void;
  onEdit?: () => void; onDelete?: () => void; onReminder?: (r: Reminder) => Promise<void>; onEditContact?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [reminder, setReminder] = useState<Reminder | null>(null); // choisi, en attendant le sync
  useFocusTrap(ref, onClose);
  const o = occurrenceOf(event, occ);
  const f = event ? fromEvent(event) : null;
  const title = event?.title || o?.title || t.calendar.untitled;
  const organizer = event?.organizerCalendarAddress?.toLowerCase();
  const people = Object.entries(event?.participants ?? {}).filter(([, p]) => p.calendarAddress);
  const orgName = people.find(([, p]) => p.calendarAddress!.toLowerCase() === organizer)?.[1].name;
  const guests = people.filter(([, p]) => p.calendarAddress!.toLowerCase() !== organizer);
  const me = new Set(identities);
  const status = event?.status ?? o?.status;
  const row = (icon: string, label: string, value: ReactNode) => (
    <div className="ev-row">
      <Icon name={icon} size={16} className="ico" />
      <div>
        <span className="ev-k">{label}</span>
        <div className="ev-v">{value}</div>
      </div>
    </div>
  );
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div ref={ref} className="modal ev-sheet" role="dialog" aria-modal="true" aria-labelledby="ev-t" onClick={(e) => e.stopPropagation()}>
        <div className="ev-head">
          <h2 id="ev-t" className={status === 'cancelled' ? 'muted' : undefined}>{o || event ? title : t.calendar.notFound}</h2>
          <button type="button" className="icon-btn sm" onClick={onClose} aria-label={t.common.close} title={t.common.close}>
            <Icon name="x" size={17} />
          </button>
        </div>
        {status === 'cancelled' && <span className="ev-badge">{t.calendar.cancelled}</span>}
        {o && row('clock', t.calendar.when, whenText(o, event?.timeZone))}
        {f?.location && row('pin', t.calendar.location, f.location)}
        {f?.description && row('draft', t.calendar.description, <p className="ev-desc">{f.description}</p>)}
        {f && f.repeat !== 'none' && row('calendar', t.calendar.repeat, t.calendar.repeats[f.repeat])}
        {f && row('bell', t.calendar.reminder, onReminder ? (
          <ReminderPicker allDay={f.allDay} value={reminder ?? f.reminder} onChange={(r) => {
            setReminder(r);
            void onReminder(r).finally(() => setReminder(null));
          }} />
        ) : t.calendar.reminders[f.reminder])}
        {organizer && row('user', t.calendar.organizer, orgName ? `${orgName} <${bare(organizer)}>` : bare(organizer))}
        {guests.length > 0 &&
          row('users', t.calendar.guests, (
            <ul className="ev-guests">
              {guests.map(([k, p]) => (
                <li key={k} className={me.has(p.calendarAddress!.toLowerCase()) ? 'me' : undefined}>
                  <span>{p.name || bare(p.calendarAddress)}</span>
                  <small>{t.calendar.partstat[p.participationStatus ?? 'needs-action']}</small>
                </li>
              ))}
            </ul>
          ))}
        {(onEdit || onDelete || onEditContact) && (
          <div className="modal-actions">
            {onDelete && <button type="button" className="btn-soft" onClick={onDelete}>{t.calendar.delete}</button>}
            {onEdit && <button type="button" className="btn-primary" onClick={onEdit}>{t.calendar.edit}</button>}
            {onEditContact && <button type="button" className="btn-primary" onClick={onEditContact}>{t.calendar.editContact}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
