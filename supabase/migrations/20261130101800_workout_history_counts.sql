create function public.workout_history_counts(p_sessions uuid[])
returns table(session_id uuid, recorded bigint, targets bigint)
language sql stable security invoker set search_path = '' as $$
  select e.session_id,
    sum((select count(*) from public.workout_sets s where s.session_exercise_id = e.id))::bigint,
    sum(greatest(1, jsonb_array_length(e.target_sets)))
  from public.workout_session_exercises e
  where e.session_id = any(p_sessions) and cardinality(p_sessions) <= 20
    and e.user_id = (select auth.uid())
  group by e.session_id
$$;
revoke all on function public.workout_history_counts(uuid[]) from public, anon;
grant execute on function public.workout_history_counts(uuid[]) to authenticated;
