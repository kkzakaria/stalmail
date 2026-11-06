// Vue Agenda (liste) : jours de la plage qui ont des évènements ; « Aucun évènement » si tous sont vides.
import type { Placed } from '../../app/agendaLayout';
import { timeOf } from '../../app/format';
import type { Occurrence } from '../../jmap/calendar';
import { t } from '../../strings';
import { evClass, evStyle } from './MonthGrid';

const dayHead = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export function AgendaList({ days, today, placed, onOpen }: { days: string[]; today: string; placed: Map<string, Placed[]>; onOpen: (o: Occurrence) => void }) {
  const full = days.filter((d) => placed.get(d)?.length);
  if (!full.length) return <div className="ag-empty"><p>{t.calendar.empty}</p></div>;
  return (
    <div className="cal-list scroll">
      {full.map((d) => (
        <section key={d} className={'cal-list-day' + (d === today ? ' today' : '')} data-day={d}>
          <h3>{dayHead.format(new Date(`${d}T00:00:00Z`))}</h3>
          {placed.get(d)!.map((p) => (
            <button key={p.occ.id} type="button" className={evClass(p) + ' cal-list-ev'} style={evStyle(p)} onClick={() => onOpen(p.occ)}>
              <span className="cal-list-t">{p.allDay ? t.calendar.allDay : `${timeOf(p.occ.utcStart)} – ${timeOf(p.occ.utcEnd)}`}</span>
              <b>{p.occ.title || t.calendar.untitled}</b>
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
