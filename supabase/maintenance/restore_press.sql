-- Only before further edits. Preserve monotone revisions so stale clients must reload.
do $$
declare
  backup private.press_backup;
  eccentric uuid;
begin
  lock table public.training_exercises, public.workout_templates, public.workout_template_exercises,
    public.workout_sessions, public.workout_session_exercises, public.workout_sets in share row exclusive mode;
  select * into strict backup from private.press_backup where singleton;
  if private.press_snapshot() is distinct from backup.repaired then raise exception 'review newer data'; end if;
  select id into strict eccentric from public.training_exercises where name='לחיצת חזה אקסצנטרית';
  with changed as (
    update public.workout_session_exercises e set exercise_id=b.exercise_id, exercise_name=b.exercise_name, revision=e.revision+1
      from jsonb_populate_recordset(null::public.workout_session_exercises,backup.original->'workout_session_exercises') b
      where e.id=b.id and e.exercise_id=eccentric returning e.session_id
  )
  update public.workout_sessions set revision=revision+1 where id in (select session_id from changed);
  with changed as (
    update public.workout_template_exercises e set exercise_id=b.exercise_id, target_sets=b.target_sets
      from jsonb_populate_recordset(null::public.workout_template_exercises,backup.original->'workout_template_exercises') b
      where e.id=b.id and e.exercise_id=eccentric returning e.template_id
  )
  update public.workout_templates set revision=revision+1 where id in (select template_id from changed);
  delete from public.training_exercises where id=eccentric;
end $$;
