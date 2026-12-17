-- Run against an isolated copy of the seven reviewed sessions.
begin;
create temporary table original_sets as select * from public.workout_sets;
\ir ../maintenance/split_press.sql
do $$
declare x public.training_exercises; n int; d date;
begin
 for x in select * from public.training_exercises where name in ('לחיצת חזה','לחיצת חזה אקסצנטרית') loop
   perform set_config('request.jwt.claims',jsonb_build_object('sub',x.user_id)::text,true);
   select count(*) into n from public.workout_sets w join public.workout_session_exercises e on e.id=w.session_exercise_id where e.exercise_id=x.id;
   select performed_on into d from public.workout_previous_action(x.id,'2026-12-17',null) limit 1;
   if (x.name='לחיצת חזה' and (n<>15 or d is distinct from date '2026-12-17'))
      or (x.name<>'לחיצת חזה' and (n<>6 or d is distinct from date '2026-12-13'))
      then raise exception 'unexpected counts or dates'; end if;
 end loop;
 if exists(table original_sets except table public.workout_sets) then raise exception 'sets changed'; end if;
end $$;
\ir ../maintenance/restore_press.sql
do $$ begin
 if exists(select from public.training_exercises where name='לחיצת חזה אקסצנטרית')
    or exists(table original_sets except table public.workout_sets) then raise exception 'restore failed'; end if;
end $$;
rollback;
