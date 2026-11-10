// Vue Semaine : bandeau des journées entières, heures de 0 à 24, défilement initial à 7 h.
import { useLayoutEffect, useRef } from 'react';
import { localDay } from '../../app/agendaDates';
import type { Placed } from '../../app/agendaLayout';
import { timeOf } from '../../app/format';
import type { Occurrence } from '../../jmap/calendar';
import { t } from '../../strings';
import { evClass, evStyle } from './MonthGrid';

const HOUR = 48; // px par heure
const head = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' });
const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function WeekGrid({ days, today, placed, onOpen }: { days: string[]; today: string; placed: Map<string, Placed[]>; onOpen: (o: Occurrence) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7 * HOUR;
  }, []);
  const label = (p: Placed) => p.occ.title || t.calendar.untitled;
  return (
    <div className="cal-week">
      <div className="cal-wk-row cal-wk-head">
        <div />
        {days.map((d) => (
          <div key={d} className={'cal-wk-day' + (d === today ? ' today' : '')}>
            {head.format(new Date(`${d}T00:00:00Z`))} <b className="dnum">{Number(d.slice(8))}</b>
          </div>
        ))}
      </div>
      <div className="cal-wk-row cal-wk-allday">
        <div className="cal-wk-hour">{t.calendar.allDay}</div>
        {days.map((d) => (
          <div key={d} className="cal-wk-col">
            {(placed.get(d) ?? []).filter((p) => p.allDay).map((p) => (
              <button key={p.occ.id} type="button" className={evClass(p)} style={evStyle(p)} title={label(p)} onClick={() => onOpen(p.occ)}>{label(p)}</button>
            ))}
          </div>
        ))}
      </div>
      <div ref={scroller} className="cal-wk-body scroll">
        <div className="cal-wk-row" style={{ height: 24 * HOUR }}>
          <div className="cal-wk-hours">
            {HOURS.map((h) => <div key={h} className="cal-wk-hour" style={{ top: h * HOUR }}>{h ? `${String(h).padStart(2, '0')}:00` : ''}</div>)}
          </div>
          {days.map((d) => (
            <div key={d} className={'cal-wk-col cal-wk-slots' + (d === today ? ' today' : '')} data-day={d}>
              {(placed.get(d) ?? []).filter((p) => !p.allDay).map((p) => (
                <button
                  key={p.occ.id}
                  type="button"
                  className={evClass(p) + ' cal-wk-ev'}
                  title={label(p)}
                  style={{
                    ...evStyle(p),
                    top: (p.startMin / 60) * HOUR,
                    height: Math.max(((p.endMin - p.startMin) / 60) * HOUR, 20),
                    left: `${(p.col / p.cols) * 100}%`,
                    width: `${100 / p.cols}%`,
                  }}
                  onClick={() => onOpen(p.occ)}
                >
                  <b>{label(p)}</b>
                  {localDay(p.occ.utcStart) === d && <span>{timeOf(p.occ.utcStart)}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
