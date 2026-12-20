begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
set local role authenticated;
do $$
declare
 t uuid := gen_random_uuid(); s uuid := gen_random_uuid(); a uuid; x uuid := gen_random_uuid();
 r jsonb; claims jsonb := auth.jwt(); bad text;
begin
 insert into public.training_exercises(id,name,muscle_group) values(x,'Row','Back');
 perform public.save_workout_template(t,'Test',0,null,jsonb_build_array(
   jsonb_build_object('exercise_id',x,'target_sets','[{"reps_min":8,"reps_max":10,"load_kg":10}]'::jsonb,'position',0),jsonb_build_object('exercise_id',x,'target_sets','[{"reps_min":8,"reps_max":10,"load_kg":10}]'::jsonb,'position',1)),0);
 perform public.start_workout(t,s,current_date-1,false);
 select id into strict a from public.workout_session_exercises where session_id=s and position=0;
 r := public.set_workout_action(s,a,1,1,'increase_weight');
 begin perform public.set_workout_action(s,a,1,1,null); raise exception 'stale accepted';
 exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
 perform public.set_workout_action(s,a,2,2,null);
 perform public.set_workout_action(s,a,3,3,'decrease_weight_more_reps');
 insert into public.workout_sets(id,session_exercise_id,position,reps) values(gen_random_uuid(),a,0,10);
 update public.workout_sessions set status='completed' where id=s;
 s := gen_random_uuid();
 perform public.start_workout(t,s,current_date,true);
 select id into strict a from public.workout_session_exercises where session_id=s and position=0;
 insert into public.workout_sets(id,session_exercise_id,position,reps,kind) values(gen_random_uuid(),a,0,12,'warmup');
 update public.workout_sessions set status='completed' where id=s;
 for i in 1..5 loop
   if i=2 then
     update public.workout_sets set kind='work' where session_exercise_id=a;
     update public.workout_session_exercises set status='skipped' where id=a;
   elsif i=3 then update public.workout_session_exercises set status='pending' where id=a;
   elsif i=4 then update public.workout_sessions set status='cancelled' where id=s;
   elsif i=5 then update public.workout_sessions set status='completed' where id=s;
   end if;
   if (select next_workout_action from public.workout_previous_action(x,current_date,null)) is distinct from
      (case when i not in (3,5) then 'decrease_weight_more_reps' end)
     then raise exception 'reminder lifecycle %',i; end if;
 end loop;
 insert into public.workout_sets(id,session_exercise_id,position,reps,load_kg) values(gen_random_uuid(),a,1,15,125);
 t:=gen_random_uuid();
 perform public.save_workout_template(t,'Other',1,null,jsonb_build_array(
   jsonb_build_object('exercise_id',x,'target_sets','[{"reps_min":8,"reps_max":10,"load_kg":10}]'::jsonb,'position',0)),0);
 s:=gen_random_uuid();
 perform public.start_workout(t,s,current_date,true);
 if not exists(select from public.workout_previous_action(x,current_date,s) where set_position=1 and reps=15 and load_kg=125) then raise exception 'missing second slot'; end if;
 select id into strict a from public.workout_session_exercises where session_id=s;
 perform public.set_workout_action(s,a,1,1,'increase_weight_fewer_reps');
 begin
   perform public.set_workout_action(s,a,2,2,'invalid');
   raise exception 'accepted invalid';
 exception when check_violation then null; end;
 perform set_config('request.jwt.claims',(claims||'{"client_id":"oauth"}')::text,true);
 begin perform public.set_workout_action(s,a,2,2,null); raise exception 'accepted oauth';
 exception when raise_exception then if sqlerrm <> 'first_party_only' then raise; end if; end;
 perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
 begin perform public.set_workout_action(s,a,2,2,null); raise exception 'accepted foreign';
 exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
 perform set_config('request.jwt.claims',claims::text,true);
 update public.workout_sessions set status='completed' where id=s;
 begin perform public.set_workout_action(s,a,2,2,null); raise exception 'accepted closed';
 exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
end $$;
rollback;
