-- Paradigm's browser communicates with the application API, not PostgREST.
-- Keep every private application table closed to anon/authenticated Supabase
-- clients unless a reviewed, table-specific browser policy is added later.
-- Direct PostgreSQL application access and the Supabase service role remain
-- available for trusted web and worker processes.

alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.media_categories enable row level security;
alter table public.media_embeddings enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.task_messages enable row level security;
alter table public.task_attachments enable row level security;
alter table public.task_message_reads enable row level security;
alter table public.task_checklist_items enable row level security;

revoke all on table public.roles, public.permissions, public.role_permissions,
  public.media_categories, public.media_embeddings,
  public.notification_preferences, public.task_messages, public.task_attachments,
  public.task_message_reads, public.task_checklist_items
  from anon, authenticated;

grant all on table public.roles, public.permissions, public.role_permissions,
  public.media_categories, public.media_embeddings,
  public.notification_preferences, public.task_messages, public.task_attachments,
  public.task_message_reads, public.task_checklist_items
  to service_role;
