// Filtre par période (portage de design/mail-views.jsx : DateFilter), dates réelles via Intl.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dayLabel, isoDay } from '../app/format';
import type { DateFilter as Value, DateId } from '../jmap/mail';
import { t } from '../strings';
import { Icon } from './icons';
import { Popover, Sheet, below, type Point } from './Popover';

interface Option { id: DateId; label: string; short: string; hint: string; icon: string }

function options(now: Date): Option[] {
  const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
  return [
    { id: 'all', label: t.date.all, short: t.date.allShort, hint: '', icon: 'calendar' },
    { id: 'today', label: t.date.today, short: t.date.today, hint: dayLabel(day(0)), icon: 'sun' },
    { id: 'yesterday', label: t.date.yesterday, short: t.date.yesterday, hint: dayLabel(day(1)), icon: 'clock' },
    { id: '7d', label: t.date.d7, short: t.date.d7Short, hint: t.date.since(dayLabel(day(6))), icon: 'calendar' },
    { id: '30d', label: t.date.d30, short: t.date.d30Short, hint: t.date.since(dayLabel(day(29))), icon: 'history' },
  ];
}

const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return dayLabel(new Date(y, m - 1, d));
};

function customLabel(v: Value) {
  if (v.from && v.to) return t.date.range(parse(v.from), parse(v.to));
  if (v.from) return t.date.fromOnly(parse(v.from));
  if (v.to) return t.date.toOnly(parse(v.to));
  return t.date.customAny;
}

export function DateFilter({ value, onChange, touch }: { value: Value; onChange: (v: Value) => void; touch: boolean }) {
  const [at, setAt] = useState<Point | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const now = new Date();
  const today = isoDay(now);
  const opts = options(now);
  const cur = opts.find((o) => o.id === value.id) ?? opts[0];
  const custom = value.id === 'custom';
  const close = () => setAt(null);

  useEffect(() => {
    setFrom(value.from ?? '');
    setTo(value.to ?? '');
  }, [value, at]);

  const items = (
    <>
      {opts.map((o) => (
        <button key={o.id} type="button" className="pop-item" aria-pressed={o.id === value.id} onClick={() => { onChange({ id: o.id }); close(); }}>
          <Icon name={o.icon} size={16} className="ico" />
          {o.label}
          {o.id === value.id ? <Icon name="check" size={16} className="pop-check" /> : o.hint ? <span className="when">{o.hint}</span> : null}
        </button>
      ))}
      <div className="um-sep" />
      <div className="date-custom">
        <div className="ph dc-head">
          {t.date.custom}
          {custom && <span className="dc-summary">{customLabel(value)}</span>}
        </div>
        <label className="dc-field">
          <span>{t.date.from}</span>
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="dc-field">
          <span>{t.date.to}</span>
          <input type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="button" className="btn-primary dc-apply" disabled={!from && !to} onClick={() => { onChange({ id: 'custom', from: from || undefined, to: to || undefined }); close(); }}>
          <Icon name="check" size={15} /> {t.date.apply}
        </button>
      </div>
    </>
  );

  return (
    <div className="date-filter">
      <button
        ref={btn}
        type="button"
        className={'chip date-chip' + (value.id !== 'all' ? ' on' : '') + (at ? ' open' : '')}
        aria-haspopup="dialog"
        aria-expanded={!!at}
        aria-label={custom ? customLabel(value) : t.date.label} title={custom ? customLabel(value) : t.date.label}
        onClick={() => (at ? close() : setAt(below(btn.current!, 268)))}
      >
        <Icon name={custom ? 'calendar' : cur.icon} size={14} className="ico" />
        {custom ? t.date.allShort : cur.short}
        {custom && <span className="date-dot" />}
        <Icon name="chevDown" size={13} className={'date-caret' + (at ? ' up' : '')} />
      </button>
      {at && !touch && (
        <Popover at={at} title={t.date.period} width={252} onClose={close}>
          {items}
        </Popover>
      )}
      {at && touch && createPortal(
        <Sheet title={t.date.label} sub={t.date.sheetText} onClose={close}>
          {items}
        </Sheet>,
        document.querySelector('.app-frame') ?? document.body,
      )}
    </div>
  );
}
