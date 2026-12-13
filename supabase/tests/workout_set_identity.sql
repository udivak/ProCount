begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
set local role authenticated;
do $$
declare
 t uuid := gen_random_uuid(); s uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
 x uuid := gen_random_uuid(); y uuid := gen_random_uuid(); k uuid := gen_random_uuid();
begin
 insert into public.training_exercises(id,name,muscle_group) values(x,'Row','Back'),(y,'Pull','Back');
 perform public.save_workout_template(t,'Test',0,null,'[]',0);
 perform public.start_workout(t,s,current_date,false);
 perform public.add_workout_session_exercise(s,a,x);
 perform public.add_workout_session_exercise(s,b,y);
 perform public.save_workout_set(k,a,0,'work',10,8,null,0);
 begin
   perform public.save_workout_set(k,b,0,'work',10,9,null,1);
   raise exception 'edited a set through another occurrence';
 exception when raise_exception then if sqlerrm <> 'set_conflict' then raise; end if; end;
 begin
   perform public.save_workout_set(k,b,1,'work',10,9,null,0);
   raise exception 'accepted wrong occurrence on retry';
 exception when raise_exception then if sqlerrm <> 'set_conflict' then raise; end if; end;
 begin
   perform public.save_workout_set(gen_random_uuid(),a,0,'work',10,9,null,0);
   raise exception 'occupied slot accepted';
 exception when unique_violation then null; end;
 begin
   perform public.save_workout_set(k,a,0,'work',10,9,null,2);
   raise exception 'stale edit accepted';
 exception when raise_exception then if sqlerrm <> 'set_conflict' then raise; end if; end;
 update public.workout_sessions set status='cancelled' where id=s;
 begin
   perform public.save_workout_set(k,a,0,'work',10,9,null,1);
   raise exception 'cancelled session edited';
 exception when raise_exception then if sqlerrm <> 'invalid_set' then raise; end if; end;
end $$;
rollback;
