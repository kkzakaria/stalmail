// Module Agenda (maquette design/mail-views.jsx : CalendarView) : barre d'outils, vues Mois / Semaine / Agenda, feuille d'évènement.
import { useEffect, useMemo, useState } from 'react';
import { addDays, monthGrid, rangeOf, utcBounds, type AgendaView as View } from '../../app/agendaDates';
import { placeOccurrences } from '../../app/agendaLayout';
import { isoDay } from '../../app/format';
import { navigate, type Route } from '../../app/route';
import { useMedia } from '../../app/useMedia';
import type { Occurrence } from '../../jmap/calendar';
import type { CalendarState, CalendarStore } from '../../jmap/calendarStore';
import { t } from '../../strings';
import { Icon } from '../icons';
import { AgendaList } from './AgendaList';
import { EventSheet } from './EventSheet';
import { MonthGrid } from './MonthGrid';
import { WeekGrid } from './WeekGrid';

type AgendaRoute = Extract<Route, { name: 'agenda' }>;
const VIEWS: View[] = ['month', 'week', 'list'];
const STEP: Record<View, number> = { month: 0, week: 7, list: 30 };

const monthTitle = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayTitle = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const utcDate = (day: string) => new Date(`${day}T00:00:00Z`);

// Mois voisin : le 1er, pour ne pas sauter février depuis un 31.
const shiftMonth = (day: string, n: number) => {
  const d = utcDate(`${day.slice(0, 8)}01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

export function AgendaView({ store, state, route, onLogout, onOpenNav }: { store: CalendarStore; state: CalendarState; route: AgendaRoute; onLogout: () => void; onOpenNav: () => void }) {
  const phone = useMedia('(max-width: 639px)'); // rupture de @container app
  const view = route.view ?? (phone ? 'list' : 'week');
  const today = isoDay(new Date());
  const date = route.date ?? today;
  const { first, last } = rangeOf(view, date);
  const { after, before } = utcBounds(first, last);
  const ready = state.status === 'ready';
  // Occurrence cliquée : ses dates à elle dans la feuille (la route ne porte que l'id du maître).
  const [picked, setPicked] = useState<Occurrence | null>(null);

  useEffect(() => {
    if (ready) void store.showRange(after, before);
  }, [store, ready, after, before]);

  const days = useMemo(() => {
    if (view === 'month') return monthGrid(date);
    return Array.from({ length: view === 'week' ? 7 : 30 }, (_, i) => addDays(first, i));
  }, [view, date, first]);
  const items = state.range?.after === after && state.range.before === before ? state.range.items : [];
  const placed = useMemo(() => placeOccurrences(items, days, state), [items, days, state]);

  const go = (r: Partial<AgendaRoute>) => navigate({ name: 'agenda', view, date, ...r });
  const step = (dir: 1 | -1) => go({ date: view === 'month' ? shiftMonth(date, dir) : addDays(date, dir * STEP[view]) });
  const open = (o: Occurrence) => {
    setPicked(o);
    navigate({ ...route, event: o.baseEventId ?? o.id });
  };
  const close = () => navigate({ ...route, event: undefined });

  const title = view === 'month' ? monthTitle.format(utcDate(date)) : dayTitle.formatRange(utcDate(first), utcDate(last));
  const master = route.event ? state.events.find((e) => e.id === route.event) : undefined;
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
      </div>
      {body}
      {route.event && (master || occ || ready) && <EventSheet event={master} occ={occ} identities={state.identities} onClose={close} />}
    </section>
  );
}
