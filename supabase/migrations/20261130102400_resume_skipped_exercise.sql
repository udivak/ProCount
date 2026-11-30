-- Let the active workout resume a skipped exercise using the same revision and parent lock.
create or replace function public.set_workout_exercise_status(p_id uuid, p_status text, p_expected_revision integer)
returns public.workout_session_exercises
language plpgsql security invoker set search_path = '' as $$
declare
  parent public.workout_sessions;
  updated public.workout_session_exercises;
begin
  select s.* into parent
  from public.workout_sessions s
  join public.workout_session_exercises e on e.session_id = s.id and e.user_id = s.user_id
  where e.id = p_id and e.user_id = auth.uid()
  for update of s;

  if not found or parent.status = 'cancelled' or p_status is null or p_status not in ('pending', 'completed', 'skipped') then
    raise exception 'workout_not_editable';
  end if;

  update public.workout_session_exercises
  set status = p_status, revision = revision + 1
  where id = p_id and user_id = auth.uid() and revision = p_expected_revision
    and (p_status <> 'pending' or (status = 'skipped' and parent.status = 'in_progress'))
  returning * into updated;
  if not found then raise exception 'exercise_conflict'; end if;
  return updated;
end;
$$;
