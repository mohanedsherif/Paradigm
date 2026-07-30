import { CALENDAR_CATEGORIES } from './calendarUtils.js';
import { MiniCalendar } from './MiniCalendar.jsx';

export function CalendarSidebar({
  open,
  selectedDate,
  eventDateKeys,
  enabledCategories,
  onCreate,
  onSelectDate,
  onToggleCategory,
  onClose,
}) {
  return (
    <aside className={`calendar-app-sidebar ${open ? 'calendar-app-sidebar--open' : ''}`} aria-label="Calendar navigation">
      <button className="calendar-create-primary" type="button" onClick={onCreate}>
        <span aria-hidden="true">＋</span> Create
      </button>
      <MiniCalendar selectedDate={selectedDate} eventDateKeys={eventDateKeys} onSelect={onSelectDate} />
      <section className="calendar-list">
        <h3>My calendars</h3>
        {CALENDAR_CATEGORIES.map((category) => (
          <label key={category.id}>
            <input type="checkbox" checked={enabledCategories.has(category.id)} onChange={() => onToggleCategory(category.id)} />
            <span className={`calendar-list__dot calendar-list__dot--${category.id}`} aria-hidden="true" />
            <span>{category.label}</span>
          </label>
        ))}
      </section>
      <button className="calendar-sidebar-close calendar-mobile-only" type="button" onClick={onClose}>Close</button>
    </aside>
  );
}

