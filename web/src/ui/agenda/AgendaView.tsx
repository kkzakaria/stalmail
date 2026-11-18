// Module Agenda (maquette design/mail-views.jsx : CalendarView) : barre d'outils, vues Mois / Semaine / Agenda, feuille d'évènement.
import { useEffect, useMemo, useState } from 'react';
import { addDays, monthGrid, rangeOf, utcBounds, type AgendaView as View } from '../../app/agendaDates';
import { placeOccurrences } from '../../app/agendaLayout';
import { isoDay } from '../../app/format';
import { navigate, type Route } from '../../app/route';
import { useMedia } from '../../app/useMedia';
import { cardUidOf } from '../../jmap/birthdays';
import { changedProps, fromEvent, myStatus, newForm, reminderAlerts, toEvent, type CalEvent, type EventForm, type Occurrence, type Reminder } from '../../jmap/calendar';
import type { CalendarState, CalendarStore } from '../../jmap/calendarStore';
import type { Suggestion } from '../../jmap/suggest';
import { t } from '../../strings';
import { ConfirmModal } from '../Modal';
import { Icon } from '../icons';
import { AgendaList } from './AgendaList';
import { EventEditor } from './EventEditor';
import { EventSheet } from './EventSheet';
import { MonthGrid } from './MonthGrid';
import { WeekGrid } from './WeekGrid';

type AgendaRoute = Extract<Route, { name: 'agenda' }>;
const VIEWS: View[] = ['month', 'week', 'list'];
const STEP: Record<View, number> = { month: 0, week: 7, list: 30 };

const monthTitle = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayTitle = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const utcDate = (day: string) => new Date(`${day}T00:00:00Z`);
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Mois voisin : le 1er, pour ne pas sauter février depuis un 31.
const shiftMonth = (day: string, n: number) => {
  const d = utcDate(`${day.slice(0, 8)}01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

export function AgendaView({ store, state, route, onLogout, onOpenNav, suggest, onToast, beforeReminder = async () => true, contactId = () => undefined }: {
  store: CalendarStore; state: CalendarState; route: AgendaRoute; onLogout: () => void; onOpenNav: () => void;
  suggest: (q: string, exclude: string[]) => Suggestion[]; onToast: (msg: string) => void; beforeReminder?: () => Promise<boolean>;
  contactId?: (cardUid: string) => string | undefined; // contact d'un évènement de l'agenda Anniversaires
}) {
  const phone = useMedia('(max-width: 639px)'); // rupture de @container app
  const view = route.view ?? (phone ? 'list' : 'week');
  // Horloge à la minute : grise les évènements qui se terminent et suit le changement de jour, page restée ouverte.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const today = isoDay(now);
  const date = route.date ?? today;
  const { first, last } = rangeOf(view, date);
  const { after, before } = utcBounds(first, last);
  const ready = state.status === 'ready';
  // Occurrence cliquée : ses dates à elle dans la feuille (la route ne porte que l'id du maître).
  const [picked, setPicked] = useState<Occurrence | null>(null);
  const [editing, setEditing] = useState<{ init: EventForm; event?: CalEvent } | null>(null);
  const [deleting, setDeleting] = useState<CalEvent | null>(null);

  useEffect(() => {
    if (ready) void store.showRange(after, before);
  }, [store, ready, after, before]);

  const days = useMemo(() => {
    if (view === 'month') return monthGrid(date);
    return Array.from({ length: view === 'week' ? 7 : 30 }, (_, i) => addDays(first, i));
  }, [view, date, first]);
  const items = state.range?.after === after && state.range.before === before ? state.range.items : [];
  const placed = useMemo(() => placeOccurrences(items, days, { ...state, now }), [items, days, state, now]);

  const go = (r: Partial<AgendaRoute>) => navigate({ name: 'agenda', view, date, ...r });
  const step = (dir: 1 | -1) => go({ date: view === 'month' ? shiftMonth(date, dir) : addDays(date, dir * STEP[view]) });
  const open = (o: Occurrence) => {
    setPicked(o);
    navigate({ ...route, event: o.baseEventId ?? o.id });
  };
  const close = () => navigate({ ...route, event: undefined });

  const title = view === 'month' ? monthTitle.format(utcDate(date)) : dayTitle.formatRange(utcDate(first), utcDate(last));
  const master = route.event ? state.events.find((e) => e.id === route.event) : undefined;
  // Série entière : le maître seulement ; l'agenda Anniversaires est en lecture seule (on modifie le contact).
  const writable = !!master && !master.calendarIds[state.birthdaysId];
  const mine = writable && master.isOrigin !== false;
  const cardId = master && !writable ? contactId(cardUidOf(master.uid) ?? '') : undefined;

  const save = async (f: EventForm) => {
    const existing = editing?.event;
    const ev = toEvent(f, { timeZone: browserZone(), me: state.identities[0] ?? null, existing });
    if (!existing) await store.create(ev);
    else {
      const patch = changedProps(ev, existing);
      if (Object.keys(patch).length) await store.update(existing.id, patch);
    }
    setEditing(null);
  };
  // Évènement d'un autre organisateur : rappel privé, aucun message (iTIP) envoyé.
  const setReminder = async (ev: CalEvent, r: Reminder) => {
    if (r !== 'none' && !(await beforeReminder())) return;
    try {
      // useDefaultAlerts à true : le serveur ignorerait alerts (draft §5.2).
      await store.update(ev.id, { alerts: reminderAlerts(r, ev.alerts), useDefaultAlerts: false }, { send: false });
      onToast(t.calendar.reminderSaved);
    } catch {
      onToast(t.calendar.saveFailed);
    }
  };
  const remove = async (ev: CalEvent) => {
    setDeleting(null);
    try {
      // Annulé par l'organisateur : retrait local, sans « refus » envoyé pour une réunion qui n'a plus lieu.
      await store.destroy(ev.id, { send: ev.status !== 'cancelled' });
      close();
    } catch {
      onToast(t.calendar.deleteFailed);
    }
  };
  const deleteText = (ev: CalEvent) => {
    const org = ev.organizerCalendarAddress?.toLowerCase();
    const guests = Object.values(ev.participants ?? {}).some((p) => p.calendarAddress && p.calendarAddress.toLowerCase() !== org);
    // Invité ayant accepté (ou peut-être) : Stalwart envoie un refus à l'organisateur (rien pour « en attente » ou « refusé »).
    const declines = !mine && ev.status !== 'cancelled' && ['accepted', 'tentative'].includes(myStatus(ev, state.identities) ?? '');
    return [ev.recurrenceRule ? t.calendar.seriesDelete : t.calendar.deleteText, mine && guests ? t.calendar.guestsNotified : '', declines ? t.calendar.organizerNotified : ''].filter(Boolean).join(' ');
  };
  const occ = route.event ? [picked, ...items].find((o) => o && (o.baseEventId ?? o.id) === route.event) ?? undefined : undefined;

  let body;
  if (state.status === 'off') {
    body = (
      <div className="ag-empty">
        <p>{t.calendar.relogin}</p>
        <button type="button" className="btn-primary" onClick={onLogout}>{t.calendar.reloginAction}</button>
      </div>
    );
  } else if (state.status === 'error' || state.range?.status === 'error') {
    body = (
      <div className="ag-empty">
        <p>{t.calendar.loadFailed}</p>
        <button type="button" className="btn-soft" onClick={() => (state.status === 'error' ? void store.load() : void store.showRange(after, before))}>{t.calendar.retry}</button>
      </div>
    );
  } else if (!ready) {
    body = <div className="ag-empty"><p>{t.calendar.loading}</p></div>;
  } else if (view === 'month') {
    body = <MonthGrid days={days} month={date.slice(0, 7)} today={today} placed={placed} onOpen={open} onMore={(day) => go({ view: 'list', date: day })} />;
  } else if (view === 'week') {
    body = <WeekGrid days={days} today={today} placed={placed} onOpen={open} />;
  } else {
    body = <AgendaList days={days} today={today} placed={placed} onOpen={open} />;
  }

  return (
    <section className="cal" aria-label={t.calendar.title}>
      <div className="cal-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} title={t.nav.menu} onClick={onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        <button type="button" className="icon-btn sm" aria-label={t.calendar.prev} title={t.calendar.prev} onClick={() => step(-1)}>
          <Icon name="chevLeft" size={18} />
        </button>
        <h2>{title}</h2>
        <button type="button" className="icon-btn sm" aria-label={t.calendar.next} title={t.calendar.next} onClick={() => step(1)}>
          <Icon name="chevRight" size={18} />
        </button>
        <button type="button" className="chip cal-today" onClick={() => go({ date: undefined })}>{t.calendar.today}</button>
        <div className="cal-views" role="tablist" aria-label={t.calendar.viewsLabel}>
          {VIEWS.map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={'ct-tab' + (view === v ? ' on' : '')} onClick={() => go({ view: v })}>
              {t.calendar.views[v]}
            </button>
          ))}
        </div>
        {ready && state.mainId && (
          <button type="button" className="btn-primary cal-new" onClick={() => setEditing({ init: newForm(date, new Date()) })}>
            <Icon name="plus" size={15} />{t.calendar.newEvent}
          </button>
        )}
      </div>
      {body}
      {route.event && !editing && !deleting && (master || occ || ready) && (
        <EventSheet event={master} occ={occ} identities={state.identities} onClose={close}
          onEdit={mine ? () => setEditing({ init: fromEvent(master), event: master }) : undefined}
          onDelete={writable ? () => setDeleting(master) : undefined}
          onReminder={writable && !mine ? (r) => setReminder(master, r) : undefined}
          onEditContact={cardId ? () => navigate({ name: 'contacts', tab: 'contacts', id: cardId }) : undefined} />
      )}
      {editing && <EventEditor init={editing.init} event={editing.event} onSave={save} onClose={() => setEditing(null)} suggest={suggest} beforeReminder={beforeReminder} />}
      {deleting && (
        <ConfirmModal icon="trash2" title={t.calendar.deleteTitle(deleting.title || t.calendar.untitled)} text={deleteText(deleting)} cancel={t.calendar.cancel} confirm={t.calendar.delete}
          onCancel={() => setDeleting(null)} onConfirm={() => void remove(deleting)} />
      )}
    </section>
  );
}
