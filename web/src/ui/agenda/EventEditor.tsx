// Formulaire d'un évènement (spec §4.1) : créer ou modifier toute la série. Heures saisies dans le fuseau de l'évènement.
import { useRef, useState, type FormEvent } from 'react';
import { useFocusTrap } from '../../app/useFocusTrap';
import { REMINDERS_ALLDAY, REMINDERS_TIMED, defaultReminder, type CalEvent, type EventForm, type Reminder, type Repeat } from '../../jmap/calendar';
import { parseRecipients } from '../../jmap/compose';
import type { Suggestion } from '../../jmap/suggest';
import { t } from '../../strings';
import { RecipientField } from '../RecipientField';

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const REPEATS: Repeat[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];

// Un seul rappel ; « Personnalisé » (alertes venues d'ailleurs, conservées) seulement s'il est déjà là.
export function ReminderPicker({ allDay, value, onChange }: { allDay: boolean; value: Reminder; onChange: (r: Reminder) => void }) {
  const list = [...(allDay ? REMINDERS_ALLDAY : REMINDERS_TIMED), ...(value === 'custom' ? ['custom' as const] : [])];
  return (
    <select className="set-select" aria-label={t.calendar.reminder} value={value} onChange={(e) => onChange(e.target.value as Reminder)}>
      {list.map((r) => <option key={r} value={r}>{t.calendar.reminders[r]}</option>)}
    </select>
  );
}

// Heure murale « AAAA-MM-JJ », « HH:MM » ↔ millisecondes comptées en UTC (aucun changement d'heure).
const wallMs = (day: string, time: string) => Date.parse(`${day}T${time}:00Z`);

export function EventEditor({ init, event, onSave, onClose, suggest, beforeReminder = async () => true }: {
  init: EventForm;
  event?: CalEvent;
  onSave: (f: EventForm) => Promise<void>;
  onClose: () => void;
  suggest: (q: string, exclude: string[]) => Suggestion[];
  beforeReminder?: () => Promise<boolean>;
}) {
  const [f, setF] = useState(init);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useFocusTrap(ref, onClose);
  const zone = event?.timeZone && event.timeZone !== browserZone() ? event.timeZone : null;

  // Début déplacé : la fin suit, même écart.
  const moveStart = (patch: Partial<Pick<EventForm, 'date' | 'startTime'>>) => setF((x) => {
    const next = { ...x, ...patch };
    const end = wallMs(next.date, next.startTime) + wallMs(x.endDate, x.endTime) - wallMs(x.date, x.startTime);
    if (Number.isNaN(end)) return next;
    const iso = new Date(end).toISOString();
    return { ...next, endDate: iso.slice(0, 10), endTime: iso.slice(11, 16) };
  });
  // Rappel remis au défaut du nouveau mode s'il était encore le défaut de l'ancien (ou n'y existe pas) ;
  // « Aucun » et « Personnalisé » restent.
  const setAllDay = (allDay: boolean) => setF((x) => {
    const keep = x.reminder !== defaultReminder(x.allDay) && (x.reminder === 'custom' || (allDay ? REMINDERS_ALLDAY : REMINDERS_TIMED).includes(x.reminder));
    return { ...x, allDay, reminder: keep ? x.reminder : defaultReminder(allDay) };
  });
  const text = (k: 'title' | 'location' | 'description' | 'endDate' | 'endTime') => ({
    value: f[k],
    onChange: (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value })),
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const missing = !f.date || !f.endDate || (!f.allDay && (!f.startTime || !f.endTime));
    const before = f.allDay ? f.endDate < f.date : `${f.endDate}T${f.endTime}` < `${f.date}T${f.startTime}`;
    const bad = parseRecipients(f.invitees).invalid;
    const err = missing ? t.calendar.dateMissing : before ? t.calendar.endBeforeStart : bad.length ? t.compose.invalid(bad.join(', ')) : '';
    setError(err);
    if (err) return;
    setBusy(true);
    try {
      if (f.reminder !== 'none' && !(await beforeReminder())) return;
      await onSave(f);
    } catch (x) {
      // toEvent refuse de toucher aux invités sans identité d'agenda : son message est fait pour l'utilisateur.
      setError(x instanceof Error && x.message === t.calendar.errNoIdentity ? x.message : t.calendar.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const title = event ? t.calendar.editTitle : t.calendar.newTitle;
  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={ref} className="modal ctf ev-form" onSubmit={(e) => void submit(e)} role="dialog" aria-modal="true" aria-label={title} noValidate>
        <div className="modal-t">{title}</div>
        <div className="ctf-grid">
          <label className="ctf-field wide">
            <span>{t.calendar.titleLabel}</span>
            <input className="set-input" {...text('title')} />
          </label>
          <div className="ctf-field wide ev-allday">
            <span id="ev-allday">{t.calendar.allDay}</span>
            <button type="button" className={'switch' + (f.allDay ? ' on' : '')} role="switch" aria-checked={f.allDay} aria-labelledby="ev-allday" onClick={() => setAllDay(!f.allDay)}>
              <span className="switch-knob" />
            </button>
          </div>
          <label className="ctf-field">
            <span>{t.calendar.startDate}</span>
            <input type="date" className="set-input" value={f.date} onChange={(e) => moveStart({ date: e.target.value })} />
          </label>
          {!f.allDay && (
            <label className="ctf-field">
              <span>{t.calendar.startTime}</span>
              <input type="time" className="set-input" value={f.startTime} onChange={(e) => moveStart({ startTime: e.target.value })} />
            </label>
          )}
          <label className="ctf-field">
            <span>{t.calendar.endDate}</span>
            <input type="date" className="set-input" {...text('endDate')} />
          </label>
          {!f.allDay && (
            <label className="ctf-field">
              <span>{t.calendar.endTime}</span>
              <input type="time" className="set-input" {...text('endTime')} />
            </label>
          )}
          {zone && !f.allDay && <p className="ev-note wide">{t.calendar.inZone(zone.split('/').pop()!.replace(/_/g, ' '))}</p>}
          <label className="ctf-field">
            <span>{t.calendar.repeat}</span>
            <select className="set-select" value={f.repeat} onChange={(e) => setF((x) => ({ ...x, repeat: e.target.value as Repeat }))}>
              {[...REPEATS, ...(init.repeat === 'custom' ? ['custom' as const] : [])].map((r) => <option key={r} value={r}>{t.calendar.repeats[r]}</option>)}
            </select>
          </label>
          <label className="ctf-field">
            <span>{t.calendar.reminder}</span>
            <ReminderPicker allDay={f.allDay} value={f.reminder} onChange={(reminder) => setF((x) => ({ ...x, reminder }))} />
          </label>
          <label className="ctf-field wide">
            <span>{t.calendar.location}</span>
            <input className="set-input" {...text('location')} />
          </label>
          <label className="ctf-field wide">
            <span>{t.calendar.description}</span>
            <textarea className="set-input" rows={3} {...text('description')} />
          </label>
          <div className="ctf-field wide ev-rcpt">
            <RecipientField id="ev-guests" label={t.calendar.guests} value={f.invitees} onChange={(invitees) => setF((x) => ({ ...x, invitees }))} suggest={suggest} />
          </div>
        </div>
        {event?.recurrenceRule && <p className="ev-note">{t.calendar.seriesEdit}</p>}
        {error && <p className="ev-err" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onClose}>{t.calendar.cancel}</button>
          <button type="submit" className="btn-primary" disabled={busy}>{t.calendar.save}</button>
        </div>
      </form>
    </div>
  );
}
