// Vue Mois : semaines du lundi au dimanche, trois évènements par case puis « +N ».
import type { CSSProperties } from 'react';
import { localDay } from '../../app/agendaDates';
import type { Placed } from '../../app/agendaLayout';
import { timeOf } from '../../app/format';
import type { Occurrence } from '../../jmap/calendar';
import { t } from '../../strings';

const MAX = 3;
const dow = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' });

export const evStyle = (p: Placed) => ({ '--c': p.color }) as CSSProperties;
export const evClass = (p: Placed) => 'cal-ev' + (p.muted ? ' muted' : '') + (p.past ? ' past' : '');

export function MonthGrid({ days, month, today, placed, onOpen, onMore }: { days: string[]; month: string; today: string; placed: Map<string, Placed[]>; onOpen: (o: Occurrence) => void; onMore: (day: string) => void }) {
  return (
    <div className="cal-grid">
      <div className="cal-dow">
        {days.slice(0, 7).map((d) => <div key={d}>{dow.format(new Date(`${d}T00:00:00Z`))}</div>)}
      </div>
      <div className="cal-cells scroll">
        {days.map((day) => {
          const list = placed.get(day) ?? [];
          const extra = Math.max(0, list.length - MAX);
          return (
            <div key={day} className={'cal-cell' + (day.slice(0, 7) !== month ? ' dim' : '') + (day === today ? ' today' : '')} data-day={day}>
              <span className="dnum">{Number(day.slice(8))}</span>
              {list.slice(0, MAX).map((p) => (
                <button key={p.occ.id} type="button" className={evClass(p)} style={evStyle(p)} title={p.occ.title || t.calendar.untitled} onClick={() => onOpen(p.occ)}>
                  {!p.allDay && localDay(p.occ.utcStart) === day && <b className="cal-ev-t">{timeOf(p.occ.utcStart)}</b>}
                  {p.occ.title || t.calendar.untitled}
                </button>
              ))}
              {extra > 0 && (
                <button type="button" className="cal-more" aria-label={t.calendar.moreLabel(extra)} title={t.calendar.moreLabel(extra)} onClick={() => onMore(day)}>
                  {t.calendar.more(extra)}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
