-- Isolated/local database only. All fixtures roll back.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
alter table public.workout_session_exercises add constraint test_reject_snapshot check (exercise_name <> 'Fail snapshot');
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
set local role authenticated;

do $$
declare
  v_existing uuid := gen_random_uuid();
  v_archived uuid := gen_random_uuid();
  v_new uuid := gen_random_uuid();
  v_rejected uuid := gen_random_uuid();
  v_template uuid := gen_random_uuid();
  v_session uuid := gen_random_uuid();
  v_existing_item uuid := gen_random_uuid();
  v_new_item uuid := gen_random_uuid();
  v_result jsonb;
  v_swim jsonb;
  v_values jsonb := '{"name":"  Assisted Pull-up  ","muscle_group":"Back","equipment":" ","load_mode":"assisted","weight_basis":"total","reps_basis":"per_side","notes":"  Keep control  "}';
begin
  insert into public.training_exercises(id, name, muscle_group) values (v_existing, 'Row', 'Back');
  insert into public.training_exercises(id, name, muscle_group, archived_at) values (v_archived, 'Archived', 'Back', now());
  perform public.save_workout_template(v_template, 'Test Strength', 0, null, '[]', 0);
  perform public.start_workout(v_template, v_session, current_date, false);

  v_result := public.add_workout_session_exercise(v_session, v_existing_item, v_existing);
  if v_result->'item'->>'id' is distinct from v_existing_item::text
    or v_result->'item'->'target_sets' is distinct from '[]'::jsonb
    or v_result->'item'->>'position' is distinct from '0'
    or v_result->'session'->>'revision' is distinct from '2'
    or public.add_workout_session_exercise(v_session, v_existing_item, v_existing) is distinct from v_result then
    raise exception 'existing exercise insertion or retry failed';
  end if;
  begin
    perform public.add_workout_session_exercise(v_session, gen_random_uuid(), v_existing);
    raise exception 'duplicate catalog exercise accepted';
  exception when raise_exception then if sqlerrm <> 'exercise_already_added' then raise; end if; end;
  begin
    perform public.add_workout_session_exercise(v_session, gen_random_uuid(), v_archived);
    raise exception 'archived exercise accepted';
  exception when raise_exception then if sqlerrm <> 'exercise_unavailable' then raise; end if; end;

  v_result := public.add_workout_session_exercise(v_session, v_new_item, v_new, v_values);
  if v_result->'item'->>'position' is distinct from '1'
    or v_result->'item'->>'exercise_name' is distinct from 'Assisted Pull-up'
    or v_result->'item'->>'notes' is distinct from 'Keep control'
    or v_result->'item'->>'load_mode' is distinct from 'assisted'
    or v_result->'item'->>'reps_basis' is distinct from 'per_side'
    or v_result->'item'->'equipment' is distinct from 'null'::jsonb
    or v_result->'exercise'->>'id' is distinct from v_new::text
    or public.add_workout_session_exercise(v_session, v_new_item, v_new, v_values) is distinct from v_result then
    raise exception 'new exercise insertion or retry failed';
  end if;
  begin
    perform public.add_workout_session_exercise(v_session, v_new_item, v_new, v_values || '{"name":"Changed"}');
    raise exception 'changed retry accepted';
  exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
  begin
    perform public.add_workout_session_exercise(v_session, gen_random_uuid(), v_rejected, v_values || '{"name":"Fail snapshot"}');
    raise exception 'snapshot failure was not triggered';
  exception when check_violation then null; end;
  if exists(select 1 from public.training_exercises where id = v_rejected) then
    raise exception 'snapshot failure left a catalog record';
  end if;

  perform public.save_workout_set(gen_random_uuid(), v_new_item, 0, 'work', 12.5, 8, null, 0);
  if (select count(*) from public.workout_session_exercises where session_id = v_session) <> 2
    or not exists(select 1 from public.workout_sets where session_exercise_id = v_new_item and reps = 8)
    or exists(select 1 from public.workout_template_exercises where template_id = v_template) then
    raise exception 'session set or template isolation failed';
  end if;

  perform public.set_workout_exercise_status(v_new_item, 'skipped', (select revision from public.workout_session_exercises where id = v_new_item));
  perform public.set_workout_exercise_status(v_new_item, 'pending', (select revision from public.workout_session_exercises where id = v_new_item));
  if (select status from public.workout_session_exercises where id = v_new_item) <> 'pending' then raise exception 'could not resume skipped exercise'; end if;
  perform public.save_workout_set(gen_random_uuid(), v_new_item, 1, 'work', 10, 8, null, 0);
  if (select recorded from public.workout_history_counts(array[v_session])) is distinct from 2 then raise exception 'history omitted extra set'; end if;
  perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
  if exists(select from public.workout_history_counts(array[v_session])) then raise exception 'history permissions'; end if;
  begin
    perform public.add_workout_session_exercise(v_session, gen_random_uuid(), gen_random_uuid(), v_values);
    raise exception 'other user accepted';
  exception when raise_exception then if sqlerrm <> 'workout_not_editable' then raise; end if; end;
  perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","client_id":"33333333-3333-4333-8333-333333333333"}',true);
  begin
    perform public.add_workout_session_exercise(v_session, gen_random_uuid(), gen_random_uuid(), v_values);
    raise exception 'OAuth client accepted';
  exception when raise_exception then if sqlerrm <> 'first_party_only' then raise; end if; end;
  perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);

  update public.workout_sessions set status = 'completed', revision = revision + 1 where id = v_session;
  begin
    perform public.add_workout_session_exercise(v_session, gen_random_uuid(), gen_random_uuid(), v_values);
    raise exception 'completed workout accepted';
  exception when raise_exception then if sqlerrm <> 'workout_not_editable' then raise; end if; end;
  v_swim := public.save_swim_workout(gen_random_uuid(), gen_random_uuid(), 0, current_date,
    '{"duration_seconds":900}', null, 'Asia/Jerusalem');
  begin
    perform public.add_workout_session_exercise((v_swim->'session'->>'id')::uuid, gen_random_uuid(), gen_random_uuid(), v_values);
    raise exception 'swimming workout accepted';
  exception when raise_exception then if sqlerrm <> 'workout_not_editable' then raise; end if; end;
  if (select count(*) from public.training_exercises) <> 3 then raise exception 'rejected writes left a catalog record'; end if;
  raise notice 'PASS: session exercise add, atomic catalog write, retry, duplicate, sets, RLS, OAuth, completed and swimming sessions';
end
$$;
rollback;
