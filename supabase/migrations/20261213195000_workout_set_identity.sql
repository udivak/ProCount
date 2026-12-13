create or replace function public.save_workout_set(p_id uuid, p_session_exercise_id uuid, p_position integer,
  p_kind text, p_load_kg numeric, p_reps integer, p_note text, p_expected_revision integer default 0)
returns public.workout_sets
language plpgsql security invoker set search_path = ''
as $$
declare
  v_row public.workout_sets;
  v_mode text;
begin
  select se.load_mode into v_mode from public.workout_session_exercises se
    join public.workout_sessions s on s.id = se.session_id and s.user_id = se.user_id
    where se.id = p_session_exercise_id and se.user_id = (select auth.uid()) and s.status <> 'cancelled' for update of s;
  if v_mode is null or p_reps < 1 or p_kind not in ('work', 'warmup') or p_position < 0
    or p_load_kg < 0 or (v_mode <> 'bodyweight' and p_load_kg is null) then
    raise exception 'invalid_set';
  end if;
  if p_expected_revision = 0 then
    insert into public.workout_sets(id, session_exercise_id, position, kind, load_kg, reps, note)
      values (p_id, p_session_exercise_id, p_position, p_kind, p_load_kg, p_reps, p_note)
      on conflict (id) do nothing returning * into v_row;
    if v_row.id is null then
      select * into v_row from public.workout_sets where id = p_id and session_exercise_id = p_session_exercise_id and user_id = (select auth.uid());
      if v_row.id is null then raise exception 'set_conflict'; end if;
    end if;
  else
    update public.workout_sets set position = p_position, kind = p_kind, load_kg = p_load_kg,
      reps = p_reps, note = p_note, revision = revision + 1
      where id = p_id and session_exercise_id = p_session_exercise_id and user_id = (select auth.uid()) and revision = p_expected_revision
      returning * into v_row;
    if v_row.id is null then raise exception 'set_conflict'; end if;
  end if;
  return v_row;
end;
$$;
