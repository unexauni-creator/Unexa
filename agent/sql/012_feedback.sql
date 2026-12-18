-- Feedback about Unexa that students give in the assistant chat, and who in the team may read it.
-- Run once in Supabase → SQL Editor. Then make yourself an admin (last lines: put YOUR email there yourself).

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;
drop policy if exists "see own admin row" on public.admins;
create policy "see own admin row" on public.admins for select using (auth.uid() = user_id);

create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  source text not null default 'assistant',
  about text,
  sentiment text,
  rating smallint check (rating between 1 and 5),
  summary text,
  quote text
);
alter table public.feedback enable row level security;
-- students can only add their own feedback; only admins can read it
drop policy if exists "add own feedback" on public.feedback;
create policy "add own feedback" on public.feedback for insert with check (auth.uid() = user_id);
drop policy if exists "admins read feedback" on public.feedback;
create policy "admins read feedback" on public.feedback for select using (exists (select 1 from public.admins a where a.user_id = auth.uid()));
drop policy if exists "admins delete feedback" on public.feedback;
create policy "admins delete feedback" on public.feedback for delete using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- make yourself an admin: replace the email with the one you sign in to Unexa with
-- insert into public.admins (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;
