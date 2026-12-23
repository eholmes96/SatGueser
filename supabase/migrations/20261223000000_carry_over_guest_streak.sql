-- Carries a guest's Daily streak over to their account.
--
-- Streaks built while signed out live only in localStorage, so the first Daily
-- an account recorded started again at 1. /api/submit-daily now passes the
-- guest's prior days as p_prior_streak, honoured only while the account has
-- never recorded a Daily (last_daily_date_key is null), which makes it
-- once-only.
--
-- DEPLOY ORDER: run this BEFORE deploying the code that sends p_prior_streak.
-- That is safe: the parameter has a default, so today's code keeps working.
--
-- This file includes everything in 20261130000000; if that one hasn't been run,
-- skip it. NEVER run 20261130000000 after this one: it would bring the
-- 4-argument version back alongside this one, and PostgREST would reject
-- ordinary submissions as ambiguous (PGRST203). If that happens, run this file
-- again. It is safe to re-run.

-- Dropped first: `create or replace` with an extra parameter would add an
-- overload rather than replace, which is the same ambiguity.
drop function if exists public.submit_daily_run(uuid, text, int, jsonb);

create or replace function public.submit_daily_run(
  p_user_id     uuid,
  p_date_key    text,
  p_total_score int,
  p_rounds      jsonb,
  p_prior_streak int default 0
)
returns table (current_streak int, best_streak int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted int;
  v_last text;
  v_cur  int;
  v_best int;
  v_next int;
begin
  -- Insert the verified result. The unique (user_id, date_key) constraint from
  -- the init migration makes a second submission for the same day a no-op.
  insert into public.daily_results (user_id, date_key, total_score, rounds)
  values (p_user_id, p_date_key, p_total_score, p_rounds)
  on conflict (user_id, date_key) do nothing;
  get diagnostics v_inserted = row_count;

  -- Locked so two concurrent submissions for the same player can't both read
  -- the old streak and race each other's update.
  select p.last_daily_date_key, p.current_streak, p.best_streak
    into v_last, v_cur, v_best
    from public.profiles p
   where p.id = p_user_id
     for update;

  -- Leave the streak untouched and report the current values back for: a
  -- duplicate submission (nothing inserted), a player with no profile row
  -- (`not found` refers to the select above), or a day no later than the one
  -- the streak already counts (the late row is still kept in daily_results).
  if v_inserted = 0
     or not found
     or (v_last is not null and to_date(p_date_key, 'YYYY-MM-DD') <= to_date(v_last, 'YYYY-MM-DD')) then
    current_streak := coalesce(v_cur, 0);
    best_streak    := coalesce(v_best, 0);
    return next;
    return;
  end if;

  if v_last is null then
    -- This account's first recorded Daily: the guest days before it count.
    v_next := greatest(coalesce(p_prior_streak, 0), 0) + 1;
  -- Consecutive if the previous completion was the calendar day immediately
  -- before this one (matches the client's previousDateKey math in easternDate).
  elsif v_last = to_char((to_date(p_date_key, 'YYYY-MM-DD') - 1), 'YYYY-MM-DD') then
    v_next := coalesce(v_cur, 0) + 1;
  else
    v_next := 1;
  end if;

  update public.profiles
     set current_streak      = v_next,
         best_streak         = greatest(coalesce(v_best, 0), v_next),
         last_daily_date_key = p_date_key
   where id = p_user_id;

  current_streak := v_next;
  best_streak    := greatest(coalesce(v_best, 0), v_next);
  return next;
end;
$$;

revoke all on function public.submit_daily_run(uuid, text, int, jsonb, int) from public, anon, authenticated;
grant execute on function public.submit_daily_run(uuid, text, int, jsonb, int) to service_role;

-- So PostgREST sees the new signature right away.
notify pgrst, 'reload schema';
