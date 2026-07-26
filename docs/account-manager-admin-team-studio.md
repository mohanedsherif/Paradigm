# Account Manager Admin Team Studio Queue

## What changed

- Reworked `/account-manager-admin/team` to match the `/studio-admin/tasks` command-center layout more directly.
- Replaced the old team-card dashboard with the same Studio-style structure:
  - KPI hero at the top
  - filter bar under the hero
  - left control-room sidebar
  - center queue rows
  - right selected-member properties panel
- Switched the filter row to the same shared `studio-toolbar` class used by Studio Admin tasks.
- Added team filters for:
  - search
  - workload state
  - quick reset
- Added focus cards for:
  - at-capacity members
  - members with overdue tasks
  - available members
  - event owners
- Added queue rows for each Account Manager with:
  - initials avatar
  - name and email
  - role
  - workload state
  - workload percentage
  - active task count
  - overdue task count
  - client and event ownership count
  - capacity progress bar
- Added a right-side detail panel for the selected Account Manager with:
  - email and availability
  - workload state
  - capacity
  - workload score
  - active tasks
  - overdue tasks
  - active clients and events
  - Studio requests and package reviews
  - capacity formula
  - latest activity
- Kept actions to view the member profile and assign a task.
- Added a bottom `studio-done-tasks` style band for ready/available Account Managers, mirroring the completed-work band on Studio Admin tasks.

## Files changed

- `departments/account-management/frontend/pages/AccountManagerAdminTeamPages.jsx`
- `app/frontend/styles.css`

## Verification

Run:

```bash
npm.cmd run build
```
