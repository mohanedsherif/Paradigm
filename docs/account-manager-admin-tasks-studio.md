# Account Manager Admin Tasks Studio Update

This note documents the Studio-style update for:

- `/account-manager-admin/tasks`

## What Changed

- Replaced the old simple table view with a Studio Admin-style task command center.
- Added a command hero with summary cards for:
  - visible work
  - active open tasks
  - overdue tasks
  - high-priority tasks
- Added a filter bar for:
  - search
  - assignee
  - priority
  - quick assign-task action
- Added a left control-room panel with:
  - overdue focus
  - high-priority focus
  - review focus
  - active/completed/cancelled/archived views
  - account-manager capacity shortcuts
- Added a central production queue with Studio-like rows showing:
  - task number
  - title
  - client/event context
  - task type
  - due date
  - overdue warning
  - progress bar
  - status
  - priority
  - assignee
- Added a right-side task properties panel with:
  - status
  - assignee
  - priority
  - deadline
  - progress
  - estimated effort
  - instructions
  - task type
  - direct view action

## Files Changed

- `departments/account-management/frontend/pages/AccountManagerAdminTeamPages.jsx`
- `app/frontend/styles.css`

## Verification

Run:

```bash
npm.cmd run build
```
