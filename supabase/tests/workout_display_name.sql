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
 perform public.start_workout(t,s,current_date,false);
 select id into strict a from public.workout_session_exercises where session_id=s and position=0;
 r := public.rename_workout_exercise(s,a,1,1,'  Alias  ');
 if r#>>'{item,display_name_override}' is distinct from 'Alias' or r#>>'{item,exercise_name}' <> 'Row'
   or r#>>'{session,revision}' <> '2' or r#>>'{item,revision}' <> '2'
   or exists(select from public.workout_session_exercises where position=1 and display_name_override is not null)
   then raise exception 'wrong snapshot'; end if;
 perform set_config('test.session',s::text,true);
 begin perform public.rename_workout_exercise(s,a,1,1,'overwrite'); raise exception 'stale parent';
 exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
 begin perform public.rename_workout_exercise(s,a,2,1,'overwrite'); raise exception 'stale item';
 exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
 foreach bad in array array['  ',E'x\ny',repeat('x',121)] loop
   begin perform public.rename_workout_exercise(s,a,2,2,bad); raise exception 'accepted invalid input';
   exception when raise_exception then if sqlerrm <> 'invalid_name' then raise; end if; end;
 end loop;
 perform set_config('request.jwt.claims',(claims || jsonb_build_object('client_id',gen_random_uuid()))::text,true);
 begin perform public.rename_workout_exercise(s,a,2,2,null); raise exception 'oauth allowed';
 exception when raise_exception then if sqlerrm <> 'first_party_only' then raise; end if; end;
 perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
 begin perform public.rename_workout_exercise(s,a,2,2,null); raise exception 'other user allowed';
 exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
 perform set_config('request.jwt.claims',claims::text,true);
 update public.workout_sessions set status='completed' where id=s;
 begin perform public.rename_workout_exercise(s,a,2,2,null); raise exception 'closed session allowed';
 exception when raise_exception then if sqlerrm <> 'exercise_conflict' then raise; end if; end;
end $$;
reset role;
do $$ begin
 if private.connector_session(current_setting('test.session')::uuid)::text like '%display_name_override%'
 then raise exception 'leaked display name'; end if;
end $$;
rollback;
