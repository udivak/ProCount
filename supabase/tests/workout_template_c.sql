-- Local rehearsal only. Raw owner rows include positions and nullable notes.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
set local role authenticated;
do $$
declare
 b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); leg uuid := gen_random_uuid(); hack uuid := gen_random_uuid();
 history uuid := gen_random_uuid(); active uuid := gen_random_uuid(); fresh uuid := gen_random_uuid();
 exercise uuid; original jsonb := '[]'; source jsonb := '[]'; backup jsonb; desired jsonb; observed jsonb;
 saved public.workout_templates;
 targets jsonb := '[{"load_kg":105,"reps_min":12,"reps_max":12},{"load_kg":105,"reps_min":12,"reps_max":12},{"load_kg":105,"reps_min":10,"reps_max":10}]';
begin
 for i in 0..8 loop
   exercise := case when i=0 then hack else gen_random_uuid() end;
   insert into public.training_exercises(id,name,muscle_group) values(exercise,case when i=0 then 'האק סקוואט (hack squat)' else 'Test '||i end,'רגליים');
   original := original || jsonb_build_object('exercise_id',exercise,'position',i*2,'rest_seconds',75,
     'target_sets','[{"reps_min":10,"reps_max":10,"load_kg":42.5}]'::jsonb,'notes',case when i=1 then 'personal' end);
 end loop;
 insert into public.training_exercises(id,name,muscle_group) values(leg,'לחיצת רגליים (leg press)','רגליים');
 source := jsonb_build_array(jsonb_build_object('exercise_id',leg,'position',0,'rest_seconds',60,'target_sets',targets,'notes','B only')) ||
   (select jsonb_agg(value order by ord) from jsonb_array_elements(original) with ordinality t(value,ord) where ord between 2 and 6);
 for version in 0..1 loop
   perform public.save_workout_template(b,'B',1,2,source,version);
   perform public.save_workout_template(c,'C',2,4,original,version);
 end loop;
 perform public.start_workout(c,history,current_date-2,true);
 update public.workout_sessions set status='completed' where id=history;
 perform public.start_workout(c,active,current_date-1,true);

 select jsonb_build_object('template',to_jsonb(t),'items',(select jsonb_agg(to_jsonb(e) order by e.position)
   from public.workout_template_exercises e where e.template_id=t.id)) into backup from public.workout_templates t where id=c;
 if backup#>>'{items,0,exercise_id}' <> hack::text or backup#>>'{items,0,notes}' is not null
   or exists(select from public.workout_template_exercises where template_id=c and exercise_id=leg)
   then raise exception 'review C before replacement'; end if;
 select jsonb_set(backup->'items','{0}',backup#>'{items,0}' ||
   jsonb_build_object('exercise_id',e.exercise_id,'target_sets',e.target_sets,'rest_seconds',e.rest_seconds))
 into strict desired from public.workout_template_exercises e join public.workout_templates t on t.id=e.template_id
 join public.training_exercises x on x.id=e.exercise_id
 where t.id=b and t.revision=2 and t.archived_at is null and e.position=0 and x.id=leg and x.archived_at is null
   and e.target_sets=targets and e.rest_seconds=60;
 saved := public.save_workout_template(c,backup#>>'{template,name}',(backup#>>'{template,position}')::int,
   (backup#>>'{template,preferred_day}')::int,desired,(backup#>>'{template,revision}')::int);
 if saved.revision<>3 then raise exception 'unexpected revision'; end if;
 begin
   perform public.save_workout_template(c,'C',2,4,original,2);
   raise exception 'accepted stale update';
 exception when raise_exception then if sqlerrm <> 'template_conflict' then raise; end if; end;
 select jsonb_agg(to_jsonb(e)-'id'-'user_id'-'template_id' order by e.position) into observed
 from public.workout_template_exercises e where template_id=c;
 if observed is distinct from jsonb_set(original,'{0}',original->0 ||
   jsonb_build_object('exercise_id',leg,'target_sets',targets,'rest_seconds',60)) then raise exception 'unintended edits'; end if;
 if (select revision from public.workout_templates where id=b)<>2 or source is distinct from
   (select jsonb_agg(to_jsonb(e)-'id'-'user_id'-'template_id' order by e.position) from public.workout_template_exercises e where template_id=b)
   then raise exception 'B changed'; end if;
 perform public.start_workout(c,fresh,current_date,false);
 if not exists(select from public.workout_session_exercises where session_id=fresh and position=0 and exercise_id=leg
   and target_sets=targets and rest_seconds=60 and notes is null) then raise exception 'new C did not inherit leg press'; end if;
 if (select count(*) from public.workout_session_exercises where session_id in (active,history) and position=0 and exercise_id=hack) <> 2
   then raise exception 'old snapshots changed'; end if;
 saved := public.save_workout_template(c,saved.name,saved.position,saved.preferred_day,backup->'items',saved.revision);
 if saved.revision<>4 or original is distinct from
   (select jsonb_agg(to_jsonb(e)-'id'-'user_id'-'template_id' order by e.position) from public.workout_template_exercises e where template_id=c)
   then raise exception 'restore failed'; end if;
 if not exists(select from public.workout_session_exercises where session_id=fresh and position=0 and exercise_id=leg)
   then raise exception 'restore rewrote session'; end if;
end $$;
rollback;
