import { useTranslation } from 'react-i18next';
import { rangeTitle } from './calendarUtils.js';

function Icon({ name }) {
  const paths = {
    menu: 'M4 7h16M4 12h16M4 17h16',
    previous: 'm15 18-6-6 6-6',
    next: 'm9 18 6-6-6-6',
    search: 'm21 21-4.35-4.35m2.35-5.65a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
    settings: 'M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5ZM19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.12 2.12-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.04 1.56V20.3h-3v-.08a1.7 1.7 0 0 0-1.04-1.56A1.7 1.7 0 0 0 8.78 19l-.06.06-2.12-2.12.06-.06A1.7 1.7 0 0 0 7 15a1.7 1.7 0 0 0-1.56-1.04H5.3v-3h.14A1.7 1.7 0 0 0 7 9.92a1.7 1.7 0 0 0-.34-1.88L6.6 8l2.12-2.12.06.06a1.7 1.7 0 0 0 1.88.34A1.7 1.7 0 0 0 11.7 4.7V4.6h3v.1a1.7 1.7 0 0 0 1.04 1.58 1.7 1.7 0 0 0 1.88-.34l.06-.06L19.8 8l-.06.04a1.7 1.7 0 0 0-.34 1.88 1.7 1.7 0 0 0 1.56 1.04h.14v3h-.14A1.7 1.7 0 0 0 19.4 15Z',
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d={paths[name]} /></svg>;
}

export function CalendarHeader({
  date,
  view,
  locale,
  searchOpen,
  searchQuery,
  onSearchChange,
  onToggleSearch,
  onToday,
  onNavigate,
  onView,
  onToggleSidebar,
  onToggleTasks,
}) {
  const { t } = useTranslation();
  const viewLabels = {
    day: t('calendar.header.views.day'),
    week: t('calendar.header.views.week'),
    month: t('calendar.header.views.month'),
    agenda: t('calendar.header.views.agenda'),
  };
  const navigationUnit = view === 'agenda' ? t('calendar.header.units.schedulePeriod') : t(`calendar.header.units.${view}`);
  return (
    <header className="calendar-app-header">
      <div className="calendar-app-header__identity">
        <button className="calendar-icon-button calendar-mobile-only" type="button" onClick={onToggleSidebar} aria-label={t('calendar.header.openSidebar')}>
          <Icon name="menu" />
        </button>
        <span className="calendar-app-mark" aria-hidden="true">30</span>
        <strong>{t('calendar.header.title')}</strong>
      </div>
      <div className="calendar-app-header__navigation">
        <button className="calendar-today-button" type="button" onClick={onToday}>{t('calendar.header.today')}</button>
        <button className="calendar-icon-button" type="button" onClick={() => onNavigate(-1)} aria-label={t('calendar.header.previous', { unit: navigationUnit })}>
          <Icon name="previous" />
        </button>
        <button className="calendar-icon-button" type="button" onClick={() => onNavigate(1)} aria-label={t('calendar.header.next', { unit: navigationUnit })}>
          <Icon name="next" />
        </button>
        <h2>{rangeTitle(date, view, locale)}</h2>
      </div>
      <div className="calendar-app-header__actions">
        <div className={`calendar-search ${searchOpen ? 'calendar-search--open' : ''}`}>
          {searchOpen ? (
            <input autoFocus value={searchQuery} onChange={(event) => onSearchChange(event.target.value)} placeholder={t('calendar.header.search')} aria-label={t('calendar.header.search')} />
          ) : null}
          <button className="calendar-icon-button" type="button" onClick={onToggleSearch} aria-label={searchOpen ? t('calendar.header.closeSearch') : t('calendar.header.search')}>
            <Icon name="search" />
          </button>
        </div>
        <label className="calendar-view-select">
          <span className="sr-only">{t('calendar.header.viewLabel')}</span>
          <select value={view} onChange={(event) => onView(event.target.value)}>
            {Object.entries(viewLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button className="calendar-icon-button calendar-desktop-only" type="button" onClick={onToggleTasks} aria-label={t('calendar.header.toggleTasks')} title={t('calendar.header.toggleTasks')}>
          <Icon name="settings" />
        </button>
      </div>
    </header>
  );
}
