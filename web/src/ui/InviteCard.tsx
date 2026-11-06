// Encart d'invitation d'un message (pièce text/calendar) : titre, date, lieu, organisateur ; Accepter / Peut-être / Refuser.
// Agit sur le compte principal seulement. Textes de l'invitation en texte React seulement (jamais de HTML).
import { useEffect, useState } from 'react';
import { alertText, zonedToUtc, type CalEvent, type PartStat } from '../jmap/calendar';
import { useCalendar, type CalendarStore } from '../jmap/calendarStore';
import { calendarPart, inviteAction, type InviteAction, type ParsedEvent } from '../jmap/invite';
import type { FullEmail } from '../jmap/mail';
import { t } from '../strings';
import { Icon } from './icons';

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const bare = (a?: string | null) => (a ?? '').replace(/^mailto:/i, '');
const CHOICES: [PartStat, string][] = [['accepted', t.calendar.inviteAccept], ['tentative', t.calendar.inviteMaybe], ['declined', t.calendar.inviteDecline]];

interface Loaded { p: ParsedEvent; master?: CalEvent; action: InviteAction }

export function InviteCard({ email, calendar, shared }: { email: FullEmail; calendar: CalendarStore; shared: boolean }) {
  const cal = useCalendar(calendar);
  const blobId = calendarPart(email)?.blobId ?? null;
  const ready = cal.status === 'ready';
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replied, setReplied] = useState(false);
  const from = email.from?.[0]?.email ?? '';

  useEffect(() => {
    if (!blobId || shared || !ready) return;
    let alive = true;
    (async () => {
      const p = await calendar.parse(blobId);
      // Serveur interrogé, jamais le magasin seul : l'auto-ajout de l'invitation peut précéder le sync.
      const masters = p ? await calendar.lookupUid(p.uid) : [];
      const action = inviteAction(p, masters, calendar.getState().identities, from);
      if (!alive || !p) return;
      const masterId = action.kind === 'reply' ? action.masterId : null;
      setLoaded({ p, master: masters.find((m) => m.id === masterId) ?? masters[0], action });
      if (action.kind === 'cancelled' && action.ids.length) await calendar.markCancelled(action.ids);
    })().catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [blobId, shared, ready, calendar, from]);

  if (!blobId || cal.status === 'off') return null;
  if (shared) return <div className="invite-card"><p className="invite-note">{t.calendar.inviteShared}</p></div>;
  if (failed) return <div className="invite-card"><p className="msg-error" role="alert">{t.calendar.inviteFailed}</p></div>;
  if (!loaded || loaded.action.kind === 'none') return null;
  const { p, master, action } = loaded;
  const when = alertText(p.title, p.showWithoutTime
    ? { day: p.start.slice(0, 10) }
    : { utc: master?.utcStart ?? zonedToUtc(p.start, p.timeZone || browserZone()), timeZone: p.timeZone });
  const location = Object.values(p.locations ?? {})[0]?.name;
  const organizer = p.organizerCalendarAddress?.toLowerCase();
  const orgName = Object.values(p.participants ?? {}).find((x) => x.calendarAddress?.toLowerCase() === organizer)?.name;
  const cancelled = action.kind === 'cancelled';

  const reply = async (status: PartStat) => {
    setBusy(true);
    try {
      await calendar.respond(p, status);
      setLoaded({ ...loaded, action: { ...action, status } as InviteAction });
      setReplied(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="invite-card" aria-label={t.calendar.invite}>
      <Icon name="calendar" size={18} className="ico" />
      <div className="invite-main">
        <b className={cancelled ? 'muted' : undefined}>{when.title}</b>
        <span className="invite-when">{when.body}</span>
        {location && <span>{location}</span>}
        {organizer && <span className="invite-org">{t.calendar.organizer} : {orgName ? `${orgName} <${bare(organizer)}>` : bare(organizer)}</span>}
        {cancelled && <span className="ev-badge">{t.calendar.inviteCancelled}</span>}
        {action.kind === 'reply' && (
          <div className="invite-actions" role="group" aria-label={t.calendar.inviteReplyLabel}>
            {CHOICES.map(([s, label]) => (
              <button key={s} type="button" className="btn-soft" aria-pressed={action.status === s} disabled={busy} onClick={() => void reply(s)}>{label}</button>
            ))}
            {replied && <span className="invite-note" role="status">{t.calendar.inviteReplied}</span>}
          </div>
        )}
      </div>
    </section>
  );
}
