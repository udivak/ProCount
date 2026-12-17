-- Owner-only snapshot for the one-time repair and guarded rollback.
create table private.press_backup (
  singleton boolean primary key default true check (singleton),
  original jsonb not null,
  repaired jsonb
);
revoke all on private.press_backup from public, anon, authenticated;
alter table private.press_backup enable row level security;

create function private.press_snapshot() returns jsonb
language sql stable security invoker set search_path='public', 'pg_temp' set timezone='UTC' as $$
with x as (select * from training_exercises where name in ('לחיצת חזה','לחיצת חזה אקסצנטרית')),
e as (select * from workout_session_exercises where exercise_id in (select id from x)),
t as (select * from workout_template_exercises where exercise_id in(select id from x))
select jsonb_build_object('training_exercises',(select jsonb_agg(x order by x.id) from x),
  'workout_templates',(select jsonb_agg(w order by w.id) from workout_templates w where id in(select template_id from t)),
  'workout_template_exercises',(select jsonb_agg(t order by t.id) from t),
  'workout_sessions',(select jsonb_agg(s order by s.id) from workout_sessions s where id in(select session_id from e)),
  'workout_session_exercises',(select jsonb_agg(to_jsonb(e) - 'next_workout_action' order by e.id) from e),
  'workout_sets',(select jsonb_agg(w order by w.id) from workout_sets w where session_exercise_id in(select id from e))) as snapshot;
$$;
revoke all on function private.press_snapshot() from public, anon, authenticated;
