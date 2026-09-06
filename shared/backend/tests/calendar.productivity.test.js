import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays } from 'date-fns';
import { asList, categoryFor, formatReminder, navigateDate, visibleRange } from '../../frontend/portals/calendar/calendarUtils.js';
import { expandRecurringEvents } from '../services/phase2Persistence.service.js';

test('week navigation and visible ranges start on Sunday', () => {
  const date = new Date(2026, 6, 7, 12);
  const range = visibleRange(date, 'week');
  assert.equal(range.start.getDay(), 0);
  assert.equal(range.end.getTime() - range.start.getTime(), 7 * 86400000);
  assert.equal(navigateDate(date, 'week', 1).getDate(), 14);
});

test('month range includes complete visible weeks', () => {
  const range = visibleRange(new Date(2026, 6, 7), 'month');
  assert.equal(range.start.getDay(), 0);
  assert.equal(range.end.getDay(), 0);
  assert.ok(range.start <= new Date(2026, 6, 1));
  assert.ok(range.end > new Date(2026, 6, 31));
});

test('calendar category mapping preserves tasks and personal events', () => {
  assert.equal(categoryFor({ source: 'task' }), 'task');
  assert.equal(categoryFor({ source: 'task', tone: 'urgent' }), 'deadline');
  assert.equal(categoryFor({ source: 'personal', eventType: 'MEETING' }), 'meeting');
  assert.equal(categoryFor({ source: 'personal' }), 'personal');
});

test('calendar helpers preserve department roster and reminder values', () => {
  assert.deepEqual(asList({ employees: [{ id: 'u1', name: 'Studio Lead' }] }), [{ id: 'u1', name: 'Studio Lead' }]);
  assert.equal(formatReminder(null), 'No reminder');
  assert.equal(formatReminder(0), 'At event time');
  assert.equal(formatReminder(30), '30 minutes before');
});

test('weekly recurrence expands only occurrences in the requested range', () => {
  const seriesStart = new Date('2026-07-06T09:00:00.000Z');
  const rows = [{
    id: '11f56fc2-04a4-4e1f-82d3-c31b51817b12',
    title: 'Studio meeting',
    starts_at: seriesStart.toISOString(),
    ends_at: new Date('2026-07-06T10:00:00.000Z').toISOString(),
    recurrence_rule: { frequency: 'WEEKLY', interval: 1 },
  }];
  const occurrences = expandRecurringEvents(rows, addDays(seriesStart, 6), addDays(seriesStart, 22));
  assert.deepEqual(occurrences.map((event) => event.starts_at), [
    '2026-07-13T09:00:00.000Z',
    '2026-07-20T09:00:00.000Z',
    '2026-07-27T09:00:00.000Z',
  ]);
  assert.ok(occurrences.every((event) => event.series_id === rows[0].id));
});
