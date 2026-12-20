-- Synthetic data. Run on a disposable database only.
begin;
do $$
declare
 u uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 h uuid:=gen_random_uuid(); l uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
 e uuid:=gen_random_uuid(); old_id uuid:=gen_random_uuid(); before_row jsonb; after_row jsonb;
 targets jsonb:='[{"load_kg":42.5,"reps_min":10,"reps_max":10},{"load_kg":40,"reps_min":10,"reps_max":10},{"load_kg":37.5,"reps_min":10,"reps_max":10}]';
begin
 insert into auth.users(id) values(u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 insert into public.training_exercises(id,name,muscle_group) values(h,'האק סקוואט (hack squat)','רגליים'),(l,'לחיצת רגליים (leg press)','רגליים');
 insert into public.workout_templates(id,name,revision) values(c,'C — פול באדי',3),(b,'B — פלג גוף תחתון',2);
 insert into public.workout_template_exercises(template_id,exercise_id,position,target_sets) values(c,h,0,targets),(b,l,0,'[{"load_kg":105}]');
 insert into public.workout_sessions(id,template_id,template_name,performed_on,status) values(s,c,'C — פול באדי','2026-12-20','in_progress'),(old_id,c,'C — פול באדי','2026-12-13','completed');
 insert into public.workout_session_exercises(id,session_id,exercise_id,position,exercise_name,muscle_group,load_mode,weight_basis,reps_basis,target_sets,rest_seconds)
 select case when sid=s then e else gen_random_uuid() end,sid,h,0,'האק סקוואט (hack squat)','רגליים','external','total','total',targets,60 from unnest(array[s,old_id]) sid;
 insert into public.workout_sets(id,session_exercise_id,position,load_kg,reps,note) select gen_random_uuid(),e,n,125,15,'keep' from generate_series(0,2)n;
 before_row:=private.leg_snapshot(e);
 begin
   update public.workout_templates set revision=4 where id=c;
   perform private.repair_leg(e,l,md5(before_row::text));
   raise exception 'stale accepted';
 exception when raise_exception then if sqlerrm <> 'leg source changed' then raise; end if; end;
 begin
   insert into public.workout_sets(id,session_exercise_id,position,load_kg,reps) values(gen_random_uuid(),e,3,125,15);
   perform private.repair_leg(e,l,md5(private.leg_snapshot(e)::text));
   raise exception 'extra set accepted';
 exception when raise_exception then if sqlerrm <> 'unexpected leg data' then raise; end if; end;
 perform private.repair_leg(e,l,md5(before_row::text));
 after_row:=private.leg_snapshot(e);
 perform private.repair_leg(e,l,md5(before_row::text));
 if after_row is distinct from private.leg_snapshot(e) or before_row->'sets' is distinct from after_row->'sets'
   or (select exercise_id from public.workout_session_exercises where id=e)<>l
   or (select exercise_id from public.workout_session_exercises where session_id=old_id)<>h
   or (select target_sets from public.workout_template_exercises where template_id=b)<>'[{"load_kg":105}]'::jsonb
   or not exists(select from public.workout_template_exercises where template_id=c and exercise_id=l and rest_seconds=60 and
     target_sets=jsonb_build_array('{"load_kg":125,"reps_min":15,"reps_max":15}'::jsonb,'{"load_kg":125,"reps_min":15,"reps_max":15}'::jsonb,'{"load_kg":125,"reps_min":15,"reps_max":15}'::jsonb))
 then raise exception 'invalid repair'; end if;
 begin
   update public.workout_sets set reps=9 where session_exercise_id=e;
   perform private.restore_leg(e);
   raise exception 'unsafe restore';
 exception when raise_exception then if sqlerrm <> 'leg data changed' then raise; end if; end;
 perform private.restore_leg(e);
 if (select exercise_id from public.workout_session_exercises where id=e)<>h or
   (select target_sets from public.workout_template_exercises where template_id=c)<>targets then raise exception 'restore failed'; end if;
 update public.workout_sessions set status='completed' where id=s;
 perform private.repair_leg(e,l,md5(private.leg_snapshot(e)::text));
 if not exists(select from public.workout_previous_action(l,'2026-12-21') where set_position=1 and reps=15 and load_kg=125) then raise exception 'history missing'; end if;
 perform public.start_workout(c,gen_random_uuid(),'2026-12-21',false);
 if not exists(select from public.workout_session_exercises where session_id<>s and exercise_id=l and target_sets->0->>'load_kg'='125') then raise exception 'wrong future template'; end if;
end $$;
rollback;
