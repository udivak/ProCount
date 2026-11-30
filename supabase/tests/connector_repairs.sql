-- Run on an isolated Supabase database. Synthetic fixtures and writes roll back.
begin;
insert into auth.users(id) values ('e1000000-0000-4000-8000-000000000001'), ('e1000000-0000-4000-8000-000000000002');
insert into auth.oauth_clients(id,client_name,registration_type,client_type,redirect_uris,grant_types,token_endpoint_auth_method)
values ('e1000000-0000-4000-8000-000000000003','repair test','manual','public','["https://example.invalid/callback"]','["authorization_code","refresh_token"]','none');
insert into public.connector_permissions(user_id,client_id,workout_edit,meals)
values ('e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000003',true,true);
insert into public.training_exercises(id,user_id,name,muscle_group,load_mode)
values ('e1000000-0000-4000-8000-000000000004','e1000000-0000-4000-8000-000000000001','Lower-back extension','back','bodyweight'),
       ('e1000000-0000-4000-8000-000000000005','e1000000-0000-4000-8000-000000000001','Pull-up','back','bodyweight');
insert into public.workout_templates(id,user_id,name)
values ('e1000000-0000-4000-8000-000000000006','e1000000-0000-4000-8000-000000000001','C');
insert into public.workout_template_exercises(user_id,template_id,exercise_id,position,target_sets)
values ('e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000006','e1000000-0000-4000-8000-000000000005',0,'[{"reps_min":8,"reps_max":10}]'),
       ('e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000006','e1000000-0000-4000-8000-000000000004',1,'[{"reps_min":10,"reps_max":10}]');
insert into public.workout_sessions(id,user_id,template_id,template_name,performed_on,completed_at,status,revision)
values ('e1000000-0000-4000-8000-000000000007','e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000006','C','2026-11-29','2026-11-29 17:30:00+00','completed',3);
insert into public.workout_session_exercises(user_id,session_id,exercise_id,position,exercise_name,muscle_group,load_mode,weight_basis,reps_basis,target_sets,rest_seconds,status)
values ('e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000007','e1000000-0000-4000-8000-000000000005',0,'Pull-up','back','bodyweight','total','total','[]',60,'completed');

select set_config('request.jwt.claims','{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated","client_id":"e1000000-0000-4000-8000-000000000003"}',true);
set local role authenticated;
do $$
declare
  session_id constant uuid := 'e1000000-0000-4000-8000-000000000007';
  catalog_id constant uuid := 'e1000000-0000-4000-8000-000000000004';
  request_id constant uuid := gen_random_uuid();
  target jsonb := jsonb_build_object('session_id',session_id);
  before_session jsonb := public.connector_read('session',target);
  payload jsonb := target || jsonb_build_object('expected_revision',3,'exercise_id',catalog_id,
    'sets','[{"reps":10,"kind":"work","load_kg":null},{"reps":10,"kind":"work","load_kg":null}]'::jsonb);
  result jsonb;
  after_session jsonb;
  occurrence jsonb;
begin
  result := public.connector_write(request_id,'add_completed_workout_exercise',payload);
  after_session := public.connector_read('session',target);
  occurrence := after_session->'exercises'->1;
  if (after_session-'revision'-'exercises') is distinct from (before_session-'revision'-'exercises')
    or after_session->>'revision' is distinct from '4' or result->>'session_revision' is distinct from '4'
    or jsonb_array_length(after_session->'exercises') is distinct from 2
    or after_session->'exercises'->0 is distinct from before_session->'exercises'->0
    or occurrence->>'exercise_name' is distinct from 'Lower-back extension'
    or occurrence->>'status' is distinct from 'completed' or occurrence->>'position' is distinct from '1'
    or occurrence->>'id' is distinct from result->>'session_exercise_id'
    or jsonb_array_length(occurrence->'sets') is distinct from 2
    or (select jsonb_agg(value->'id' order by ord) from jsonb_array_elements(occurrence->'sets') with ordinality as s(value,ord))
      is distinct from result->'set_ids' then
    raise exception 'Completed session repair did not append the expected occurrence and preserve the session';
  end if;
  if (select count(*) from public.workout_progress(catalog_id,'2026-11-29','2026-11-29',null)
      where reps=10 and load_kg is null and performed_on='2026-11-29') <> 2 then
    raise exception 'The historical sets did not appear in exercise progress';
  end if;
  if (select count(*) from public.workout_template_exercises where exercise_id=catalog_id
      and position=1 and target_sets='[{"reps_min":10,"reps_max":10}]') <> 1 then
    raise exception 'Historical correction changed the template';
  end if;
  if public.connector_write(request_id,'add_completed_workout_exercise',payload) is distinct from result
    or public.connector_read('result',jsonb_build_object('request_id',request_id))->'result' is distinct from result then
    raise exception 'The original result could not be replayed and recovered after the session revision advanced';
  end if;
  perform set_config('procount.test_workout_request',request_id::text,true);
end $$;
reset role;

insert into public.foods(id,name,unit,protein_g,calories)
values ('e1000000-0000-4000-8000-000000000011','Chicken breast','220g',68.2,363),
       ('e1000000-0000-4000-8000-000000000012','White rice','100g',2.7,130),
       ('e1000000-0000-4000-8000-000000000013','Baked sweet potato','60g',1.2,54);
insert into public.entries(user_id,eaten_on,name,grams,protein_g,calories,source,food_id,meal_type)
select 'e1000000-0000-4000-8000-000000000001','2026-11-30',name,trim(trailing 'g' from unit)::numeric,
  protein_g,calories,'saved',id,'lunch'
from public.foods cross join generate_series(1,2)
where id in ('e1000000-0000-4000-8000-000000000011','e1000000-0000-4000-8000-000000000012','e1000000-0000-4000-8000-000000000013');

set local role authenticated;
do $$
declare
  entry public.entries;
  entry_day constant date := '2026-11-30';
  payload jsonb;
  response jsonb;
  request_id uuid;
  before_day jsonb;
  after_day jsonb;
begin
  select to_jsonb(d) into before_day from public.analytics_nutrition_days(entry_day,entry_day) d;
  for entry in select distinct on (e.food_id) e.* from public.entries e where e.eaten_on=entry_day order by e.food_id,e.id loop
    request_id:=gen_random_uuid();
    payload:=jsonb_build_object('entry_id',entry.id,'entry_version',public.entry_version(entry),'confirmed',true);
    response:=public.connector_write(request_id,'delete_food_entry',payload);
    if response->'entry' is distinct from (to_jsonb(entry)-'user_id')
      or public.connector_write(request_id,'delete_food_entry',payload) is distinct from response
      or public.connector_read('result',jsonb_build_object('request_id',request_id))->'result' is distinct from response then
      raise exception 'Delete did not return, replay and recover the exact chosen journal row';
    end if;
    if exists(select 1 from public.entries where id=entry.id)
      or (select count(*) from public.entries e where e.eaten_on=entry_day and e.food_id=entry.food_id)<>1
      or not exists(select 1 from public.foods where id=entry.food_id) then
      raise exception 'Deletion affected more than the approved row';
    end if;
  end loop;
  select to_jsonb(d) into after_day from public.analytics_nutrition_days(entry_day,entry_day) d;
  if (before_day->>'calories')::numeric-(after_day->>'calories')::numeric is distinct from 547
    or (before_day->>'protein_g')::numeric-(after_day->>'protein_g')::numeric is distinct from 72.1
    or after_day->>'food_entries' is distinct from '3' then
    raise exception 'Daily nutrition does not reflect the remaining single servings: % -> %', before_day, after_day;
  end if;
  perform set_config('procount.test_food_request',request_id::text,true);
end $$;
reset role;

set local role authenticated;
do $$
declare capabilities jsonb := public.connector_read('capabilities','{}');
begin
  if capabilities->>'version' is distinct from '1.5.0'
    or not (capabilities->'actions' ?& array['add_completed_workout_exercise','delete_food_entry'])
    or capabilities->'permissions'->'workout_edit' is distinct from 'true'::jsonb
    or capabilities->'permissions'->'meals' is distinct from 'true'::jsonb then
    raise exception 'Capabilities did not advertise both actions and their existing grants';
  end if;
end $$;
reset role;

-- Additional invalid targets and exact-value/meal changes between review and approval.
insert into public.connector_permissions(user_id,client_id,workout_edit,meals)
values ('e1000000-0000-4000-8000-000000000002','e1000000-0000-4000-8000-000000000003',true,true);
insert into public.training_exercises(id,user_id,name,muscle_group,load_mode,archived_at)
values ('e1000000-0000-4000-8000-000000000021','e1000000-0000-4000-8000-000000000001','Other movement','back','external',null),
       ('e1000000-0000-4000-8000-000000000022','e1000000-0000-4000-8000-000000000001','Archived movement','back','bodyweight',now()),
       ('e1000000-0000-4000-8000-000000000023','e1000000-0000-4000-8000-000000000002','Foreign movement','back','bodyweight',null);
insert into public.workout_templates(id,user_id,name,kind)
values ('e1000000-0000-4000-8000-000000000024','e1000000-0000-4000-8000-000000000001','Pool','swimming');
insert into public.workout_sessions(id,user_id,template_id,template_name,performed_on,status,kind)
values ('e1000000-0000-4000-8000-000000000025','e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000024','Pool','2026-11-29','completed','swimming'),
       ('e1000000-0000-4000-8000-000000000026','e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000006','C','2026-11-29','cancelled','strength'),
       ('e1000000-0000-4000-8000-000000000027','e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000006','C','2026-11-28','in_progress','strength');
insert into public.entries(id,user_id,eaten_on,name,grams,protein_g,calories,source,meal_type)
values ('e1000000-0000-4000-8000-000000000031','e1000000-0000-4000-8000-000000000001','2026-11-30','legacy item',null,2.71,100.21,'manual','lunch');
insert into public.entries(id,user_id,eaten_on,protein_g,calories,source,entry_kind,water_ml)
values ('e1000000-0000-4000-8000-000000000032','e1000000-0000-4000-8000-000000000001','2026-11-30',0,0,'manual','water',250);
select set_config('procount.test_reviewed_version',public.entry_version(e),true)
  from public.entries e where id='e1000000-0000-4000-8000-000000000031';
update public.entries set protein_g=2.72,calories=100.22 where id='e1000000-0000-4000-8000-000000000031';
select set_config('procount.test_updated_version',public.entry_version(e),true)
  from public.entries e where id='e1000000-0000-4000-8000-000000000031';
update public.entries set meal_type='dinner' where id='e1000000-0000-4000-8000-000000000031';

create function pg_temp.expect_repair_rejection(action text,payload jsonb,expected_error text,request_id uuid default gen_random_uuid()) returns void
language plpgsql as $$
begin
  perform public.connector_write(request_id,action,payload);
  raise exception 'Expected % from %',expected_error,action;
exception when raise_exception then
  if sqlerrm<>expected_error then raise; end if;
end $$;

set local role authenticated;
do $$
declare
  workout constant text := 'add_completed_workout_exercise';
  deletion constant text := 'delete_food_entry';
  target jsonb := '{"session_id":"e1000000-0000-4000-8000-000000000007"}';
  before_session jsonb := public.connector_read('session',target);
  add_payload jsonb := target||'{"expected_revision":4,"exercise_id":"e1000000-0000-4000-8000-000000000021","sets":[{"kind":"work","reps":10,"load_kg":15}]}';
  entry public.entries;
  water public.entries;
  delete_payload jsonb;
  owner_claims text := current_setting('request.jwt.claims');
  affected integer;
begin
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"expected_revision":3}','session_conflict');
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"exercise_id":"e1000000-0000-4000-8000-000000000004"}','exercise_already_added');
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"exercise_id":"e1000000-0000-4000-8000-000000000022"}','exercise_unavailable');
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"exercise_id":"e1000000-0000-4000-8000-000000000023"}','exercise_unavailable');
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"session_id":"e1000000-0000-4000-8000-000000000025","expected_revision":1}','swimming_write_not_supported');
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"session_id":"e1000000-0000-4000-8000-000000000026","expected_revision":1}','workout_not_completed');
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"session_id":"e1000000-0000-4000-8000-000000000027","expected_revision":1}','workout_not_completed');
  perform pg_temp.expect_repair_rejection(workout,add_payload||'{"sets":[{"kind":"work","reps":10,"load_kg":15},{"kind":"work","reps":10,"load_kg":null}]}','invalid_set');
  perform pg_temp.expect_repair_rejection(workout,add_payload,'request_id_conflict',current_setting('procount.test_workout_request')::uuid);
  if public.connector_read('session',target) is distinct from before_session then
    raise exception 'Rejected workout correction changed the historical session';
  end if;

  select * into entry from public.entries where id='e1000000-0000-4000-8000-000000000031';
  select * into water from public.entries where id='e1000000-0000-4000-8000-000000000032';
  delete_payload:=jsonb_build_object('entry_id',entry.id,'entry_version',public.entry_version(entry),'confirmed',true);
  perform pg_temp.expect_repair_rejection(deletion,delete_payload-'confirmed','confirmation_required');
  perform pg_temp.expect_repair_rejection(deletion,delete_payload||'{"confirmed":"true"}','confirmation_required');
  perform pg_temp.expect_repair_rejection(deletion,delete_payload||jsonb_build_object('entry_id',water.id,'entry_version',public.entry_version(water)),'food_entry_not_found');
  perform pg_temp.expect_repair_rejection(deletion,delete_payload||jsonb_build_object('entry_version',current_setting('procount.test_reviewed_version')),'entry_version_conflict');
  perform pg_temp.expect_repair_rejection(deletion,delete_payload||jsonb_build_object('entry_version',current_setting('procount.test_updated_version')),'entry_version_conflict');
  if current_setting('procount.test_reviewed_version')=current_setting('procount.test_updated_version') then
    raise exception 'Changes below display precision did not change the entry version';
  end if;
  perform pg_temp.expect_repair_rejection(deletion,delete_payload,'request_id_conflict',current_setting('procount.test_food_request')::uuid);
  begin
    delete from public.entries where id=entry.id;
    get diagnostics affected = row_count;
    if affected<>0 then raise exception 'Direct OAuth deletion allowed'; end if;
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',replace(owner_claims,'000000000001','000000000002'),true);
  perform pg_temp.expect_repair_rejection(workout,add_payload,'session_not_found');
  perform pg_temp.expect_repair_rejection(deletion,delete_payload,'food_entry_not_found');
  perform set_config('request.jwt.claims',owner_claims,true);
  if (select count(*) from public.entries where id in (entry.id,water.id))<>2 then
    raise exception 'Rejected deletion removed a journal entry';
  end if;
end $$;

reset role;
update public.connector_permissions set meals=false,workout_edit=false where user_id='e1000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
declare item public.entries; request record;
begin
  select * into item from public.entries where id='e1000000-0000-4000-8000-000000000031';
  perform pg_temp.expect_repair_rejection('delete_food_entry',
    jsonb_build_object('entry_id',item.id,'entry_version',public.entry_version(item),'confirmed',true),'connector_write_not_authorized');
  perform pg_temp.expect_repair_rejection('add_completed_workout_exercise',
    '{"session_id":"e1000000-0000-4000-8000-000000000007","expected_revision":4,"exercise_id":"e1000000-0000-4000-8000-000000000021","sets":[{"kind":"work","reps":10,"load_kg":15}]}','connector_write_not_authorized');
  for request in select current_setting('procount.test_food_request') as id union all select current_setting('procount.test_workout_request') loop
    begin
      perform public.connector_read('result',jsonb_build_object('request_id',request.id));
      raise exception 'Result was visible without a current grant';
    exception when raise_exception then
      if sqlerrm<>'connector_write_not_authorized' then raise; end if;
    end;
  end loop;
end $$;
reset role;
rollback;
