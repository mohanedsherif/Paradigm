import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation();
  return (
    <aside className={`calendar-app-sidebar ${open ? 'calendar-app-sidebar--open' : ''}`} aria-label={t('calendar.sidebar.navigationAria')}>
      <button className="calendar-create-primary" type="button" onClick={onCreate}>
        <span aria-hidden="true">＋</span> {t('calendar.sidebar.create')}
      </button>
      <MiniCalendar selectedDate={selectedDate} eventDateKeys={eventDateKeys} onSelect={onSelectDate} />
      <section className="calendar-list">
        <h3>{t('calendar.sidebar.myCalendars')}</h3>
        {CALENDAR_CATEGORIES.map((category) => (
          <label key={category.id}>
            <input type="checkbox" checked={enabledCategories.has(category.id)} onChange={() => onToggleCategory(category.id)} />
            <span className={`calendar-list__dot calendar-list__dot--${category.id}`} aria-hidden="true" />
            <span>{t(`calendar.categories.${category.id}`, category.label)}</span>
          </label>
        ))}
      </section>
      <button className="calendar-sidebar-close calendar-mobile-only" type="button" onClick={onClose}>{t('calendar.sidebar.close')}</button>
    </aside>
  );
}
