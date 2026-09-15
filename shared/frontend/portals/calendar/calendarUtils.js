import {
  addDays,
  addHours,
  addMonths,
  addWeeks,
  endOfMonth,
  endOfWeek,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';

export const CALENDAR_VIEWS = ['day', 'week', 'month', 'agenda'];

export const CALENDAR_CATEGORIES = [
  { id: 'event', label: 'Events' },
  { id: 'task', label: 'Tasks' },
  { id: 'deadline', label: 'Deadlines' },
  { id: 'meeting', label: 'Meetings' },
  { id: 'personal', label: 'Personal' },
];

export const CALENDAR_COLOR_TOKENS = {
  event: 'var(--calendar-event-event)',
  task: 'var(--calendar-event-task)',
  deadline: 'var(--calendar-event-deadline)',
  meeting: 'var(--calendar-event-meeting)',
  personal: 'var(--calendar-event-personal)',
  completed: 'var(--calendar-event-completed)',
  urgent: 'var(--calendar-event-urgent)',
};

export function asList(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.employees)) return payload.employees;
  if (Array.isArray(payload.tasks)) return payload.tasks;
  if (Array.isArray(payload.items)) return payload.items;
  if (Array.isArray(payload.results)) return payload.results;
  return [];
}

export function toDate(value) {
  if (!value) return null;
  const plainDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = plainDate
    ? new Date(Number(plainDate[1]), Number(plainDate[2]) - 1, Number(plainDate[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toDateKey(value) {
  const date = toDate(value);
  return date ? format(date, 'yyyy-MM-dd') : '';
}

export function toDateTimeInput(value) {
  const date = toDate(value);
  return date ? format(date, "yyyy-MM-dd'T'HH:mm") : '';
}

export function formatEventRange(event, locale, t) {
  const translate = t || ((key, fallback) => fallback);
  const start = toDate(event.start || event.date);
  const end = toDate(event.end);
  if (!start) return translate('calendar.dateRange.noDate', 'No date');
  const dateFormatter = new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' });
  if (event.allDay) return `${dateFormatter.format(start)} · ${translate('calendar.dateRange.allDay', 'All day')}`;
  const timeFormatter = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  return `${dateFormatter.format(start)} · ${timeFormatter.format(start)}${end ? ` – ${timeFormatter.format(end)}` : ''}`;
}

export function formatReminder(reminderMinutes, t) {
  const translate = t || ((key, fallback) => fallback);
  if (reminderMinutes === '' || reminderMinutes === null || reminderMinutes === undefined) return translate('calendar.reminder.none', 'No reminder');
  const minutes = Number(reminderMinutes);
  if (!Number.isFinite(minutes)) return translate('calendar.reminder.none', 'No reminder');
  if (minutes === 0) return translate('calendar.reminder.atEventTime', 'At event time');
  if (minutes === 5) return translate('calendar.reminder.min5', '5 minutes before');
  if (minutes === 10) return translate('calendar.reminder.min10', '10 minutes before');
  if (minutes === 30) return translate('calendar.reminder.min30', '30 minutes before');
  if (minutes === 60) return translate('calendar.reminder.hour1', '1 hour before');
  if (minutes === 1440) return translate('calendar.reminder.day1', '1 day before');
  return translate('calendar.reminder.minutesBefore', `${minutes} minutes before`, { count: minutes });
}

export function visibleRange(date, view) {
  if (view === 'day') return { start: startOfDay(date), end: addDays(startOfDay(date), 1) };
  if (view === 'week') {
    const start = startOfWeek(date, { weekStartsOn: 0 });
    return { start, end: addWeeks(start, 1) };
  }
  if (view === 'month') {
    return {
      start: startOfWeek(startOfMonth(date), { weekStartsOn: 0 }),
      end: addDays(endOfWeek(endOfMonth(date), { weekStartsOn: 0 }), 1),
    };
  }
  return { start: startOfDay(date), end: addMonths(startOfDay(date), 1) };
}

export function navigateDate(date, view, direction) {
  const previous = direction < 0;
  if (view === 'day') return previous ? subDays(date, 1) : addDays(date, 1);
  if (view === 'month') return previous ? subMonths(date, 1) : addMonths(date, 1);
  if (view === 'agenda') return previous ? subMonths(date, 1) : addMonths(date, 1);
  return previous ? subWeeks(date, 1) : addWeeks(date, 1);
}

export function rangeTitle(date, view, locale) {
  if (view === 'day') {
    return new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(date);
  }
  if (view === 'week') {
    const start = startOfWeek(date, { weekStartsOn: 0 });
    const end = addDays(start, 6);
    const sameMonth = start.getMonth() === end.getMonth();
    const first = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(start);
    const last = new Intl.DateTimeFormat(locale, { month: sameMonth ? undefined : 'short', day: 'numeric', year: 'numeric' }).format(end);
    return `${first} – ${last}`;
  }
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date);
}

export function addDefaultHour(date = new Date()) {
  const start = new Date(date);
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15);
  return { start, end: addHours(start, 1) };
}

export function categoryFor(event) {
  if (event.completed) return 'completed';
  if (event.source === 'task' || event.source === 'todo') {
    return event.tone === 'urgent' ? 'deadline' : 'task';
  }
  const type = String(event.eventType || event.raw?.event_type || event.raw?.eventType || '').toLowerCase();
  return ['deadline', 'meeting', 'personal'].includes(type) ? type : event.source === 'personal' ? 'personal' : 'event';
}

export function colorFor(event) {
  if (event.completed) return CALENDAR_COLOR_TOKENS.completed;
  return CALENDAR_COLOR_TOKENS[categoryFor(event)] || CALENDAR_COLOR_TOKENS.event;
}

export function isTypingTarget(target) {
  return Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));
}

