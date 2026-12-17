-- Execute as a single statement. The checksum covers the reviewed raw rows, including IDs and revisions.
do $$
declare
  original jsonb;
  repaired jsonb;
  regular public.training_exercises;
  eccentric uuid;
  c uuid;
begin
  lock table public.training_exercises, public.workout_templates, public.workout_template_exercises,
    public.workout_sessions, public.workout_session_exercises, public.workout_sets in share row exclusive mode;
  original := private.press_snapshot();
  if md5(original::text) is distinct from '82b2cfbbac711d6524e1a9bfa27ae87a'
    then raise exception 'press source changed'; end if;
  insert into private.press_backup(original) values (original);
  select * into strict regular from public.training_exercises where name='לחיצת חזה';
  select id into strict c from public.workout_templates
    where user_id=regular.user_id and name='C — פול באדי' and revision=2 and archived_at is null;
  insert into public.training_exercises(user_id,name,muscle_group,load_mode,weight_basis,reps_basis)
    values (regular.user_id,'לחיצת חזה אקסצנטרית',regular.muscle_group,regular.load_mode,regular.weight_basis,regular.reps_basis)
    returning id into eccentric;
  update public.workout_template_exercises set exercise_id=eccentric, target_sets=
    '[{"load_kg":10,"reps_min":15,"reps_max":15},{"load_kg":7.5,"reps_min":15,"reps_max":15},{"load_kg":5,"reps_min":15,"reps_max":15}]'
    where template_id=c and exercise_id=regular.id and position=3 and rest_seconds=60;
  if not found then raise exception 'unexpected C'; end if;
  update public.workout_templates set revision=revision+1 where id=c;
  with changed as (
    update public.workout_session_exercises e
      set exercise_id=eccentric, exercise_name='לחיצת חזה אקסצנטרית', revision=e.revision+1
      from public.workout_sessions s where s.id=e.session_id and s.template_id=c and e.exercise_id=regular.id
      and s.performed_on in ('2026-11-29','2026-12-13') returning e.session_id
  )
  update public.workout_sessions set revision=revision+1 where id in (select session_id from changed);
  repaired := private.press_snapshot();
  if repaired->'workout_sets' is distinct from original->'workout_sets'
    or (select count(*) from public.workout_sets w join public.workout_session_exercises e
        on e.id=w.session_exercise_id where e.exercise_id=eccentric)<>6
    then raise exception 'unexpected press history'; end if;
  update private.press_backup set repaired=private.press_snapshot() where singleton;
end $$;
