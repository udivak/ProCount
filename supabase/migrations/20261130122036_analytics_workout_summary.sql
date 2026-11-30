-- History and period summaries share the same position and set-kind rules.
-- An exercise added mid-session has one default slot, as in the workout screen.
create function private.analytics_workout_set_counts(p_sessions uuid[])
returns table (session_id uuid, recorded bigint, targets bigint, target_positions_recorded bigint,
  additional_sets bigint, work_sets bigint, warmup_sets bigint)
language sql stable security invoker set search_path = ''
as $$
  with per_exercise as (
    select e.session_id, greatest(1, jsonb_array_length(e.target_sets)) as targets,
      count(s.id) as recorded,
      count(s.id) filter (where s.position < greatest(1, jsonb_array_length(e.target_sets))) as target_positions_recorded,
      count(s.id) filter (where s.kind = 'work') as work_sets,
      count(s.id) filter (where s.kind = 'warmup') as warmup_sets
    from public.workout_session_exercises e
    left join public.workout_sets s on s.session_exercise_id = e.id and s.user_id = e.user_id
    where e.session_id = any(p_sessions) and e.user_id = (select auth.uid())
    group by e.id
  )
  select e.session_id, sum(e.recorded)::bigint, sum(e.targets)::bigint, sum(e.target_positions_recorded)::bigint,
    sum(e.recorded - e.target_positions_recorded)::bigint, sum(e.work_sets)::bigint, sum(e.warmup_sets)::bigint
  from per_exercise e
  group by e.session_id;
$$;
revoke all on function private.analytics_workout_set_counts(uuid[]) from public, anon;
grant execute on function private.analytics_workout_set_counts(uuid[]) to authenticated;

create function public.analytics_workout_history(p_sessions uuid[])
returns table (session_id uuid, recorded bigint, targets bigint, target_positions_recorded bigint,
  additional_sets bigint, work_sets bigint, warmup_sets bigint)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_sessions is null or cardinality(p_sessions) > 20 then
    raise exception using errcode = '22023', message = 'invalid_workout_history_page';
  end if;
  return query select * from private.analytics_workout_set_counts(p_sessions);
end;
$$;
revoke all on function public.analytics_workout_history(uuid[]) from public, anon;
grant execute on function public.analytics_workout_history(uuid[]) to authenticated;

create function public.analytics_workout_summary(p_from date, p_to date, p_status text default 'completed')
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from > p_to or p_to - p_from >= 366 then
    raise exception using errcode = '22023', message = 'invalid_workout_range';
  end if;
  if p_status is null or p_status not in ('completed', 'in_progress', 'cancelled', 'all') then
    raise exception using errcode = '22023', message = 'invalid_workout_status';
  end if;

  with sessions as materialized (
    select id, user_id, performed_on, kind, partial
    from public.workout_sessions
    where user_id = (select auth.uid()) and performed_on between p_from and p_to
      and (p_status = 'all' or status = p_status)
  ), sets as (
    select c.* from private.analytics_workout_set_counts(
      array(select id from sessions where kind = 'strength')
    ) c
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'range_days', p_to - p_from + 1, 'status', p_status,
    'sessions', count(*), 'workout_days', count(distinct w.performed_on),
    'partial_sessions', count(*) filter (where w.partial),
    'strength', jsonb_build_object(
      'sessions', count(*) filter (where w.kind = 'strength'),
      'workout_days', count(distinct w.performed_on) filter (where w.kind = 'strength'),
      'partial_sessions', count(*) filter (where w.kind = 'strength' and w.partial),
      'recorded_sets', coalesce(sum(c.recorded), 0), 'target_sets', coalesce(sum(c.targets), 0),
      'target_positions_recorded', coalesce(sum(c.target_positions_recorded), 0),
      'additional_sets', coalesce(sum(c.additional_sets), 0), 'work_sets', coalesce(sum(c.work_sets), 0),
      'warmup_sets', coalesce(sum(c.warmup_sets), 0)
    ),
    'swimming', jsonb_build_object(
      'sessions', count(*) filter (where w.kind = 'swimming'),
      'workout_days', count(distinct w.performed_on) filter (where w.kind = 'swimming'),
      'duration_seconds', coalesce(sum(s.duration_seconds), 0),
      'distance_m', coalesce(sum(s.distance_m), 0), 'sessions_with_distance', count(s.distance_m),
      'pace_seconds_per_100m', round(
        100.0 * sum(s.duration_seconds) filter (where s.distance_m is not null) / nullif(sum(s.distance_m), 0), 2
      )
    )
  ) into v_result
  from sessions w
  left join sets c on c.session_id = w.id
  left join public.workout_swim_details s on w.kind = 'swimming' and s.session_id = w.id and s.user_id = w.user_id;
  return v_result;
end;
$$;
revoke all on function public.analytics_workout_summary(date, date, text) from public, anon;
grant execute on function public.analytics_workout_summary(date, date, text) to authenticated;
