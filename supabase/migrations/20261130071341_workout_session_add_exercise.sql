create function public.add_workout_session_exercise(
  p_session_id uuid, p_item_id uuid, p_exercise_id uuid, p_new_exercise jsonb default null
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.workout_sessions;
  v_exercise public.training_exercises;
  v_item public.workout_session_exercises;
  v_position integer;
  v_name text := btrim(p_new_exercise->>'name');
  v_group text := btrim(p_new_exercise->>'muscle_group');
  v_equipment text := nullif(btrim(p_new_exercise->>'equipment'), '');
  v_notes text := nullif(btrim(p_new_exercise->>'notes'), '');
  v_load_mode text := p_new_exercise->>'load_mode';
  v_weight_basis text := p_new_exercise->>'weight_basis';
  v_reps_basis text := p_new_exercise->>'reps_basis';
begin
  if v_user_id is null or auth.jwt()->>'client_id' is not null then
    raise exception 'first_party_only';
  end if;
  if p_item_id is null or p_exercise_id is null or p_session_id is null then
    raise exception 'invalid_exercise';
  end if;

  -- Serialize position allocation, duplicate checks and revision changes with other session writes.
  select * into v_session from public.workout_sessions
    where id = p_session_id and user_id = v_user_id and kind = 'strength' for update;
  if not found then raise exception 'workout_not_editable'; end if;

  select * into v_item from public.workout_session_exercises where id = p_item_id and user_id = v_user_id;
  if found then
    if v_item.session_id <> p_session_id or v_item.exercise_id <> p_exercise_id or
      (p_new_exercise is not null and row(v_item.exercise_name, v_item.muscle_group, v_item.equipment,
        v_item.notes, v_item.load_mode, v_item.weight_basis, v_item.reps_basis)
        is distinct from row(v_name, v_group, v_equipment, v_notes, v_load_mode, v_weight_basis, v_reps_basis)) then
      raise exception 'exercise_conflict';
    end if;
    select * into v_exercise from public.training_exercises where id = p_exercise_id and user_id = v_user_id;
    return jsonb_build_object('session', to_jsonb(v_session), 'exercise', to_jsonb(v_exercise), 'item', to_jsonb(v_item));
  end if;
  if v_session.status <> 'in_progress' then raise exception 'workout_not_editable'; end if;
  if exists (select 1 from public.workout_session_exercises
    where session_id = p_session_id and user_id = v_user_id and exercise_id = p_exercise_id) then
    raise exception 'exercise_already_added';
  end if;

  if p_new_exercise is null then
    select * into v_exercise from public.training_exercises
      where id = p_exercise_id and user_id = v_user_id and archived_at is null for share;
    if not found then raise exception 'exercise_unavailable'; end if;
  else
    if jsonb_typeof(p_new_exercise) <> 'object' or coalesce(length(v_name), 0) not between 1 and 120
      or coalesce(length(v_group), 0) not between 1 and 80
      or coalesce(v_load_mode, '') not in ('external', 'bodyweight', 'assisted')
      or coalesce(v_weight_basis, '') not in ('total', 'per_hand')
      or coalesce(v_reps_basis, '') not in ('total', 'per_side') then
      raise exception 'invalid_exercise';
    end if;
    insert into public.training_exercises(id, user_id, name, muscle_group, equipment, notes, load_mode, weight_basis, reps_basis)
      values (p_exercise_id, v_user_id, v_name, v_group, v_equipment, v_notes, v_load_mode, v_weight_basis, v_reps_basis)
      returning * into v_exercise;
  end if;

  select coalesce(max(position) + 1, 0) into v_position from public.workout_session_exercises
    where session_id = p_session_id and user_id = v_user_id;
  insert into public.workout_session_exercises(id, user_id, session_id, exercise_id, position,
    exercise_name, muscle_group, equipment, load_mode, weight_basis, reps_basis, target_sets, rest_seconds, notes)
    values (p_item_id, v_user_id, p_session_id, p_exercise_id, v_position, v_exercise.name,
      v_exercise.muscle_group, v_exercise.equipment, v_exercise.load_mode, v_exercise.weight_basis,
      v_exercise.reps_basis, '[]'::jsonb, 60, v_exercise.notes)
    returning * into v_item;

  update public.workout_sessions set revision = revision + 1
    where id = p_session_id and user_id = v_user_id returning * into v_session;
  return jsonb_build_object('session', to_jsonb(v_session), 'exercise', to_jsonb(v_exercise), 'item', to_jsonb(v_item));
end;
$$;
revoke all on function public.add_workout_session_exercise(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.add_workout_session_exercise(uuid, uuid, uuid, jsonb) to authenticated;
