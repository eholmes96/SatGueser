-- Guards the Daily streak against an out-of-order submission.
--
-- /api/submit-daily now accepts yesterday's date for the first 15 minutes
-- after midnight Eastern, so a run that straddles midnight isn't rejected. That
-- opens a narrow race: if a player's late run for yesterday arrives AFTER
-- today's run was already recorded (two devices, both finishing within those
-- 15 minutes), the original function would treat yesterday as the latest
-- completion — resetting the streak to 1 and moving last_daily_date_key
-- backwards, which also breaks tomorrow's "consecutive" check.
--
-- Same signature, so CREATE OR REPLACE keeps the existing owner and grants;
-- they're re-asserted at the end anyway so this file is correct on its own.

create or replace function public.submit_daily_run(
  p_user_id     uuid,
  p_date_key    text,
  p_total_score int,
  p_rounds      jsonb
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

  -- Consecutive if the previous completion was the calendar day immediately
  -- before this one (matches the client's previousDateKey math in easternDate).
  if v_last = to_char((to_date(p_date_key, 'YYYY-MM-DD') - 1), 'YYYY-MM-DD') then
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

revoke all on function public.submit_daily_run(uuid, text, int, jsonb) from public;
revoke all on function public.submit_daily_run(uuid, text, int, jsonb) from anon, authenticated;
grant execute on function public.submit_daily_run(uuid, text, int, jsonb) to service_role;
