import { useId } from 'react';

// A date and a time picked separately, with the same look as <Input>.
// value / onChange use the same "YYYY-MM-DDTHH:mm" text as <input type="datetime-local">,
// so pages that used datetime-local keep working unchanged.
// Why not datetime-local: its pop-up calendar stays open after a date is clicked (it waits
// for a time), and on the dark theme its icon was hard to see. A plain date picker closes
// by itself as soon as a date is chosen.
const FIELD =
  'block w-full rounded-xl border border-line bg-ink-900/60 px-4 py-3 text-sm text-white outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15';

export default function DateTimeInput({ label, value = '', onChange, required, defaultTime = '23:59', className = '' }) {
  const id = useId();
  const [date = '', time = ''] = value ? value.split('T') : [];

  // onChange receives an event-like object so callers can keep writing e.target.value.
  const emit = (nextDate, nextTime) => onChange?.({ target: { value: nextDate ? `${nextDate}T${nextTime || defaultTime}` : '' } });

  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="mb-2 block text-sm font-semibold text-slate-100">
          {label}
        </label>
      )}
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
        <input id={id} type="date" className={FIELD} value={date} required={required} onChange={(e) => emit(e.target.value, time)} />
        <input type="time" aria-label={label ? `${label} time` : 'Time'} className={FIELD} value={date ? time : ''} disabled={!date} onChange={(e) => emit(date, e.target.value)} />
      </div>
    </div>
  );
}
