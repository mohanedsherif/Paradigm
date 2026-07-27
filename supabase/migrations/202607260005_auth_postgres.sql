-- P0 authentication migration. The application keeps opaque HttpOnly session
-- tokens, but all identity/session state is now persisted in PostgreSQL.
alter type public.user_status add value if not exists 'INACTIVE';
alter type public.user_status add value if not exists 'SUSPENDED';

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists password_hash text;
alter table public.profiles add column if not exists last_login_at timestamptz;

create unique index if not exists profiles_email_lower_unique_idx on public.profiles (lower(email));
create unique index if not exists profiles_username_lower_unique_idx on public.profiles (lower(username)) where username is not null;
create index if not exists profiles_role_id_idx on public.profiles(role_id);
create index if not exists security_sessions_profile_id_idx on public.security_sessions(profile_id);
create index if not exists security_sessions_active_expiry_idx on public.security_sessions(expires_at) where revoked_at is null;

alter table public.security_sessions enable row level security;
