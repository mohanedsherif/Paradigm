-- Calendar and todo permissions were introduced after the original role
-- import.  Existing PostgreSQL roles therefore had permission records but no
-- corresponding role_permissions rows, causing /api/calendar/events and
-- /api/todos to return 403 for otherwise authorized portal users.
--
-- Keep this migration additive and idempotent: it repairs live deployments
-- without changing user assignments or removing any administrator overrides.
insert into public.permissions (key, description) values
  ('calendar.read', 'Read calendar events'),
  ('calendar.create', 'Create calendar events'),
  ('calendar.update', 'Update calendar events'),
  ('calendar.delete', 'Delete calendar events'),
  ('todos.read', 'Read todos'),
  ('todos.create', 'Create todos'),
  ('todos.update', 'Update todos'),
  ('todos.complete', 'Complete todos'),
  ('todos.assign', 'Assign todos'),
  ('tasks.reopen', 'Reopen completed tasks')
on conflict (key) do nothing;

with grants(role_key, permission_key) as (
  values
    ('studio', 'calendar.read'),
    ('studio', 'calendar.create'),
    ('studio', 'calendar.update'),
    ('studio', 'todos.read'),
    ('studio', 'todos.create'),
    ('studio', 'todos.update'),
    ('studio', 'todos.complete'),

    ('studio_admin', 'calendar.read'),
    ('studio_admin', 'calendar.create'),
    ('studio_admin', 'calendar.update'),
    ('studio_admin', 'calendar.delete'),
    ('studio_admin', 'todos.read'),
    ('studio_admin', 'todos.create'),
    ('studio_admin', 'todos.update'),
    ('studio_admin', 'todos.complete'),
    ('studio_admin', 'todos.assign'),
    ('studio_admin', 'tasks.reopen'),

    ('manager', 'calendar.read'),
    ('manager', 'calendar.create'),
    ('manager', 'calendar.update'),
    ('manager', 'calendar.delete'),
    ('manager', 'todos.read'),
    ('manager', 'todos.create'),
    ('manager', 'todos.update'),
    ('manager', 'todos.complete'),
    ('manager', 'todos.assign'),
    ('manager', 'tasks.reopen'),

    ('account_manager', 'calendar.read'),
    ('account_manager', 'calendar.create'),
    ('account_manager', 'calendar.update'),
    ('account_manager', 'todos.read'),
    ('account_manager', 'todos.create'),
    ('account_manager', 'todos.update'),
    ('account_manager', 'todos.complete'),

    -- PostgreSQL role permissions are direct, so mirror the application's
    -- account_manager inheritance for the admin role.
    ('account_manager_admin', 'calendar.read'),
    ('account_manager_admin', 'calendar.create'),
    ('account_manager_admin', 'calendar.update'),
    ('account_manager_admin', 'todos.read'),
    ('account_manager_admin', 'todos.create'),
    ('account_manager_admin', 'todos.update'),
    ('account_manager_admin', 'todos.complete')
)
insert into public.role_permissions (role_id, permission_id)
select roles.id, permissions.id
from grants
join public.roles on roles.key = grants.role_key
join public.permissions on permissions.key = grants.permission_key
on conflict do nothing;
