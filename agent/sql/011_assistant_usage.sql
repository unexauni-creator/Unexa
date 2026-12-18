-- How many messages each student sent to the Unexa assistant per day (the daily limit lives in server/assistant.js).
-- Run once in Supabase → SQL Editor.
create table if not exists public.assistant_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  count integer not null default 0,
  primary key (user_id, day)
);
alter table public.assistant_usage enable row level security;
drop policy if exists "own usage" on public.assistant_usage;
create policy "own usage" on public.assistant_usage for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
