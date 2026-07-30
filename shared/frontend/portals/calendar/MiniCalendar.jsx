import { useMemo, useState } from 'react';
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, startOfMonth, startOfWeek, subMonths } from 'date-fns';

export function MiniCalendar({ selectedDate, eventDateKeys, onSelect }) {
  const [month, setMonth] = useState(() => startOfMonth(selectedDate));
  const days = useMemo(() => eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
  }), [month]);
  const today = new Date();

  function choose(day) {
    setMonth(startOfMonth(day));
    onSelect(day);
  }

  return (
    <section className="mini-calendar" aria-label="Mini calendar">
      <div className="mini-calendar__header">
        <strong>{format(month, 'MMMM yyyy')}</strong>
        <span>
          <button type="button" onClick={() => setMonth((value) => subMonths(value, 1))} aria-label="Previous month">‹</button>
          <button type="button" onClick={() => setMonth((value) => addMonths(value, 1))} aria-label="Next month">›</button>
        </span>
      </div>
      <div className="mini-calendar__weekdays" aria-hidden="true">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
      </div>
      <div className="mini-calendar__grid">
        {days.map((day) => {
          const outside = day.getMonth() !== month.getMonth();
          const hasEvents = eventDateKeys.has(format(day, 'yyyy-MM-dd'));
          return (
            <button
              type="button"
              key={day.toISOString()}
              className={[
                outside ? 'mini-calendar__day--outside' : '',
                isSameDay(day, today) ? 'mini-calendar__day--today' : '',
                isSameDay(day, selectedDate) ? 'mini-calendar__day--selected' : '',
                hasEvents ? 'mini-calendar__day--busy' : '',
              ].filter(Boolean).join(' ')}
              aria-label={format(day, 'EEEE, MMMM d, yyyy')}
              aria-pressed={isSameDay(day, selectedDate)}
              onClick={() => choose(day)}
            >
              {format(day, 'd')}
            </button>
          );
        })}
      </div>
    </section>
  );
}

