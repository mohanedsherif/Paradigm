-- Extends public.notifications with the fields the notification dispatch
-- service needs: a priority for UI emphasis, a precomputed action link, an
-- idempotency key for duplicate protection (double-submit / reassignment),
-- and a small metadata bag for template variables. automation_jobs already
-- has everything needed for durable, retried email delivery (idempotency_key,
-- attempt/backoff columns) so no queue schema changes are required here.

alter table public.notifications
  add column if not exists priority text not null default 'NORMAL' check (priority in ('LOW','NORMAL','HIGH','URGENT')),
  add column if not exists action_url text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists event_key text;

-- One notification per (user, event_key): a double-submitted task assignment
-- (same task + same assignee + same assignment version) collapses to a
-- single row instead of spamming duplicates. A genuine reassignment changes
-- the assignment version baked into event_key, so it still notifies.
create unique index if not exists notifications_user_event_key_idx
  on public.notifications(user_id, event_key) where event_key is not null;

create index if not exists notifications_user_created_at_idx
  on public.notifications(user_id, created_at desc);
create index if not exists notifications_type_idx
  on public.notifications(type);
