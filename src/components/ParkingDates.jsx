import { useRef, useState } from 'react';
import { localDateValue } from '../../shared/insuranceExpiry.js';
import { getLang, t } from '../lib/i18n.js';

const asDate = value => new Date(`${value}T12:00:00`);

export default function ParkingDates({ today, from, to, maxDays, disabled, onChange }) {
  const dialog = useRef(null);
  const trigger = useRef(null);
  const [month, setMonth] = useState(() => asDate(`${from.slice(0, 7)}-01`));
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(null);
  const [choosingEnd, setChoosingEnd] = useState(false);
  const locale = getLang() === 'hi' ? 'hi-IN' : 'en-IN';
  const format = options => new Intl.DateTimeFormat(locale, options);
  const summary = format({ day: 'numeric', month: 'short', year: 'numeric' }).formatRange(asDate(from), asDate(to));
  const latestEnd = asDate(start);
  if (maxDays > 0) latestEnd.setDate(latestEnd.getDate() + maxDays - 1);
  const lastDate = choosingEnd && maxDays > 0 ? localDateValue(latestEnd) : null;
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const moveMonth = step => setMonth(new Date(year, monthIndex + step, 1, 12));
  const close = () => dialog.current.close();
  const pick = date => {
    if (choosingEnd && date >= start) {
      setEnd(date);
      setChoosingEnd(false);
    } else {
      setStart(date);
      setEnd(null);
      setChoosingEnd(true);
    }
  };

  return <div>
    <label htmlFor="parking-dates">{t('Parking dates')}</label>
    <button ref={trigger} id="parking-dates" type="button" className="machine-owner-trigger" aria-haspopup="dialog"
      disabled={disabled} onClick={() => {
        setMonth(asDate(`${from.slice(0, 7)}-01`));
        setStart(from);
        setEnd(null);
        setChoosingEnd(false);
        dialog.current.showModal();
      }}>{summary}<svg className="machine-owner-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
    <dialog ref={dialog} className="equipment-filter-dialog parking-date-dialog" aria-labelledby="parking-date-title"
      onClose={() => trigger.current?.focus({ preventScroll: true })} onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}>
      <header className="equipment-filter-heading">
        <h2 id="parking-date-title">{t('Parking dates')}</h2>
        <button type="button" className="equipment-filter-close" aria-label={t('Close')} onClick={close}>×</button>
      </header>
      <div className="parking-calendar">
        <p className="hint" aria-live="polite">{t(choosingEnd ? 'Select the end date.' : 'Select the start date.')}</p>
        <div className="row between">
          <button type="button" className="btn small" aria-label={t('Previous month')} disabled={localDateValue(month).slice(0, 7) <= today.slice(0, 7)} onClick={() => moveMonth(-1)}>‹</button>
          <strong aria-live="polite">{format({ month: 'long', year: 'numeric' }).format(month)}</strong>
          <button type="button" className="btn small" aria-label={t('Next month')} disabled={lastDate != null && localDateValue(month).slice(0, 7) >= lastDate.slice(0, 7)} onClick={() => moveMonth(1)}>›</button>
        </div>
        <div className="parking-calendar-grid" role="group" aria-label={t('Parking dates')}>
          {Array.from({ length: 7 }, (_, day) => <span key={`weekday-${day}`}>{format({ weekday: 'short' }).format(new Date(2024, 0, day + 7))}</span>)}
          {Array.from({ length: days }, (_, index) => {
            const day = new Date(year, monthIndex, index + 1, 12);
            const date = localDateValue(day);
            const selected = date >= start && date <= (end || start);
            return <button key={date} type="button" style={index === 0 ? { gridColumnStart: month.getDay() + 1 } : undefined}
              aria-label={format({ dateStyle: 'full' }).format(day)} aria-pressed={selected}
              disabled={date < today || (lastDate != null && date > lastDate)} onClick={() => pick(date)}>{day.getDate()}</button>;
          })}
        </div>
      </div>
      <button type="button" className="btn primary block" disabled={!end} onClick={() => {
        onChange(start, end);
        close();
      }}>{t('Apply dates')}</button>
    </dialog>
  </div>;
}
