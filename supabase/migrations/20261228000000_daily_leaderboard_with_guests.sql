-- The Daily Challenge leaderboard, shown with a player's results.
--
-- Players are shown by an icon only: the first letter of their email, or "?"
-- for a guest. So the function below returns that one letter and never a name,
-- an email or an id. (The version it replaces returned display_name, which
-- defaults to the part of the email before the @.)
--
-- DEPLOY ORDER: run this BEFORE deploying the code that uses it. That is safe:
-- nothing in today's code calls daily_leaderboard. It is also safe to re-run.

-- ---------------------------------------------------------------------------
-- Guests' results
-- ---------------------------------------------------------------------------

-- Kept apart from daily_results, whose rows all belong to an account and feed
-- its streak. guest_id is a random id the browser makes up for that one day, so
-- it can't be used to follow a guest from day to day. It is also the only proof
-- that a row is theirs, so it must never be returned to anyone.
create table if not exists public.guest_daily_results (
  date_key    text not null,
  guest_id    uuid not null,
  total_score int  not null,
  rounds      jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (date_key, guest_id)
);

-- Only /api/submit-daily (service role) touches this table. RLS on with no
-- policy already blocks the browser keys; the revoke says so outright.
alter table public.guest_daily_results enable row level security;
revoke all on public.guest_daily_results from public, anon, authenticated;
grant select, insert, delete on public.guest_daily_results to service_role;

-- Records a guest's Daily, whose score /api/submit-daily has already worked out
-- for itself. A second submission with the same id does nothing.
--
-- Unlike an account's, these can be sent by anyone without signing in, so there
-- is a daily limit, far above any real number of guests, on how much a script
-- could fill the database with. Past it, submissions are ignored.
create or replace function public.submit_guest_daily_run(
  p_guest_id    uuid,
  p_date_key    text,
  p_total_score int,
  p_rounds      jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.guest_daily_results (date_key, guest_id, total_score, rounds)
  select p_date_key, p_guest_id, p_total_score, p_rounds
  where (select count(*) from public.guest_daily_results g where g.date_key = p_date_key) < 20000
  on conflict (date_key, guest_id) do nothing;
$$;

revoke execute on function public.submit_guest_daily_run(uuid, text, int, jsonb) from public, anon, authenticated;
grant execute on function public.submit_guest_daily_run(uuid, text, int, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- The leaderboard
-- ---------------------------------------------------------------------------

-- Dropped rather than replaced: the columns and parameters are different.
drop function if exists public.daily_leaderboard(text);
drop function if exists public.daily_leaderboard(text, uuid);

-- One day's top 10, plus the caller's own row if it is further down. Equal
-- scores share a place. `initial` is null for a guest, and `players` is how many
-- people are on the whole board.
--
-- The caller's row is found by their session or, for a guest, by the id their
-- browser made up. It is listed first among equal scores, so a tie at the
-- bottom of the top 10 doesn't push it out of sight.
--
-- Only for today and yesterday (Eastern), which covers a run that ends just
-- after midnight. For any older day it returns nothing: otherwise anyone could
-- list every day a letter has played, back to before there was a leaderboard.
create function public.daily_leaderboard(p_date_key text, p_guest_id uuid default null)
returns table (place int, initial text, total_score int, is_you boolean, players int)
language sql
stable
security definer
set search_path = ''
as $$
  with board as (
    select upper(nullif(left(u.email, 1), '')) as initial,
           d.total_score,
           d.created_at,
           coalesce(d.user_id = auth.uid(), false) as is_you
      from public.daily_results d
      join auth.users u on u.id = d.user_id
     where d.date_key = p_date_key
    union all
    select null,
           g.total_score,
           g.created_at,
           coalesce(g.guest_id = p_guest_id, false)
      from public.guest_daily_results g
     where g.date_key = p_date_key
  ),
  placed as (
    select b.*,
           rank() over (order by b.total_score desc) as place,
           row_number() over (order by b.total_score desc, b.is_you desc, b.created_at) as line,
           count(*) over () as players
      from board b
  )
  select p.place::int, p.initial, p.total_score, p.is_you, p.players::int
    from placed p
   where p_date_key >= to_char((now() at time zone 'America/New_York')::date - 1, 'YYYY-MM-DD')
     and (p.line <= 10 or p.is_you)
   order by p.line;
$$;

-- Meant to be public, unlike the other security definer functions: guests see
-- the board too. Supabase's Security Advisor will list it for that reason.
revoke execute on function public.daily_leaderboard(text, uuid) from public;
grant execute on function public.daily_leaderboard(text, uuid) to anon, authenticated, service_role;

-- So PostgREST sees the new functions right away.
notify pgrst, 'reload schema';
