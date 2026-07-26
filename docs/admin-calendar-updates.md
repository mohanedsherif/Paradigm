# Admin Calendar Updates

This note documents the calendar changes made for the shared portal calendar, including `/admin/calendar` and employee calendar routes such as `/studio/calendar`, `/manager/calendar`, `/marketing/calendar`, and account-management calendars.

## What Changed

- The admin calendar now shows the task list returned by `/api/admin/tasks` instead of hiding tasks that are not assigned to the logged-in admin.
- Task API responses are enriched with assignee display fields, so calendar filters and task details can show real employee names.
- The desktop calendar layout now uses three columns:
  - employee filters and planner form on the left
  - main calendar in the center
  - to-do agenda on the right
- The layout still collapses into stacked sections on smaller screens.
- The default calendar view is now `Day`, closer to Google Calendar's time-grid workflow.
- Every employee role gets the same calendar surface for their own assigned tasks and personal reminders.
- Admin users can still view/filter all returned employee tasks and assign tasks from the calendar.

## Calendar Interactions

- Select or drag across an empty time slot on the calendar to open a Google Calendar-style create popup.
- Use the `Create` button in the left sidebar as a fallback way to open the same popup.
- Click a calendar task to open a details dialog.
- The details dialog shows:
  - task title
  - date/time
  - assignee
  - status
  - department
  - description/details when available
- For admin tasks, the dialog can update:
  - assignee
  - due date
  - status
- Dragging a task to another date updates its due date through the existing task update API.

## Planner Form

The create popup can create:

- Personal reminders
- Assigned admin tasks when the logged-in user is an admin

For assigned admin tasks, choose:

- title
- employee
- start date/time
- priority
- optional note

The task is saved through `/api/admin/tasks`. The current backend task model stores task due dates, so the date is persisted for tasks.

For personal reminders, choose:

- title
- start date/time
- end date/time
- optional note

Personal reminders are saved in browser local storage and appear on the calendar.

The old always-visible planner form was removed from the left sidebar. The calendar now behaves more like Google Calendar: choose time first on the calendar, then fill in the popup with `Add title`, `Event`/`Task` tabs, time fields, note, and save action.

## To-Do List

- The right-side to-do form now accepts a date and time.
- To-do items are saved as personal reminders.
- Personal to-dos can be checked off.
- Personal to-dos can be removed.
- Personal reminders and to-dos are included when the `Everyone` filter is selected.

## Drag And Resize

- Personal reminders can be dragged to a new time/date.
- Personal reminders can be resized with the mouse.
- Assigned tasks can be dragged to a new date.
- Assigned tasks can be resized on the calendar; resizing writes `startAt` and `endAt` alongside the existing due date fields when the portal update route accepts them.
- Selecting a range in day/week views pre-fills the reminder start and end time in the create popup.

## Google-Like UI Pass

The calendar was adjusted again to better match the supplied Google Calendar references:

- Day view is the default.
- The calendar time grid is taller and uses a day-schedule workflow.
- The create popup is compact and dark, with:
  - `Add title`
  - `Event` and `Task` tabs
  - start/end time row
  - note row
  - footer calendar owner and save button
- The right panel now reads as a task panel with `Add task`.
- The popup close button remains inside the top-right header.

## Assignee Colors

Calendar tasks now receive deterministic colors by assignee/employee:

- each employee gets a stable color based on their assignee id
- event items use a blue event color
- task items use an amber task color
- the create popup changes accent color when switching between `Event` and `Task`
- urgent tasks stay red
- completed tasks stay green
- archived/muted tasks stay gray
- employee filter avatars use the same assignee color
- right-side task cards use the same color as a left border

## Current Limitation

Older tasks may only have date-level scheduling through `dueDate` and `deadline` until they are moved or resized in the calendar.

This means:

- personal reminders support exact start/end times
- assigned tasks can store exact start/end times after calendar drag or resize
- task time persistence still depends on that portal's backend update route accepting `startAt` and `endAt`

To make task scheduling fully time-based everywhere, every department task API should explicitly support `startAt` and `endAt`.

## Popup Bug Fix

After the create popup was added, two issues were fixed:

- The modal close button now uses its own `calendar-modal-close` style, so it stays in the popup header instead of inheriting the absolute-positioned to-do delete button style.
- Selecting a full day in month view now creates a one-hour reminder range starting at that date/time instead of pre-filling `12:00 AM` to the next day's `12:00 AM`.

## Files Changed

- `shared/frontend/portals/CalendarPage.jsx`
- `app/frontend/styles.css`
- `shared/backend/services/portalData.service.js`

## Verification

Verified with:

```bash
npm.cmd run build
```

Also checked `/admin/calendar` in a headless browser and confirmed:

- calendar tasks render
- employee filters show real names
- task detail modal opens
- assignment controls render
- create popup renders
- datetime inputs render
- no horizontal overflow on desktop
