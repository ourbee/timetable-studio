-- Timetable Studio — database schema (Stage 1)
-- Run this in the Supabase SQL Editor. Safe to run more than once.

-- A simple key/value table for app-wide settings and small saved values.
-- Later stages add their own tables; this one stays for settings.
create table if not exists settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- Row Level Security: enabled with NO policies. That means the public
-- "anon" key can neither read nor write anything. The app talks to the
-- database only from its own server using the service-role key (which
-- bypasses RLS), and the server checks the passphrase before writing.
alter table settings enable row level security;
