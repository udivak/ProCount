-- Follow the user's existing date index backwards until the first missed day.
create function public.analytics_protein_streak(p_to date, p_today date)
returns integer
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_goal numeric;
  v_start date := p_to;
  v_streak integer;
begin
  if p_to is null or p_today is null or not isfinite(p_to) or not isfinite(p_today) then
    raise exception using errcode = '22023', message = 'invalid_streak_date';
  end if;

  select coalesce((select protein_goal_g from public.profile
    where user_id = v_user and protein_goal_g > 0), 160) into v_goal;

  if p_to = p_today and (
    select coalesce(sum(protein_g), 0) from public.entries
    where user_id = v_user and eaten_on = p_to and entry_kind = 'food'
  ) < v_goal then
    v_start := p_to - 1;
  end if;

  with recursive streak_days(day, count) as (
    select v_start, 0
    union all
    select d.day - 1, d.count + 1 from streak_days d
    where (select coalesce(sum(e.protein_g), 0) from public.entries e
      where e.user_id = v_user and e.eaten_on = d.day and e.entry_kind = 'food') >= v_goal
  )
  select max(count) into v_streak from streak_days;
  return v_streak;
end;
$$;

revoke all on function public.analytics_protein_streak(date, date) from public, anon;
grant execute on function public.analytics_protein_streak(date, date) to authenticated;
