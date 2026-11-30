create or replace function private.connector_allowed(p_action text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.connector_permissions g join auth.oauth_clients c on c.id=g.client_id
    where g.user_id=auth.uid() and g.client_id=(auth.jwt()->>'client_id')::uuid and c.deleted_at is null
      and case p_action
        when 'water' then g.water
        when 'meals' then g.meals
        when 'delete_food_entry' then g.meals
        when 'workouts' then g.workouts
        when 'create_food' then g.food_catalog
        when 'save_exercise' then g.workout_catalog
        when 'save_workout_template' then g.workout_catalog
        when 'update_workout_session' then g.workout_edit
        when 'set_workout_session_status' then g.workout_edit
        when 'add_completed_workout_exercise' then g.workout_edit
        else false end
  );
$$;

-- Invoked by the private, authorized dispatcher with the audit row locked.
create function private.connector_add_completed_exercise(p_user uuid,p_payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  session_row public.workout_sessions;
  exercise public.training_exercises;
  occurrence_id uuid;
  next_position integer;
  actual_set jsonb;
  saved_set public.workout_sets;
  set_ids jsonb := '[]';
begin
  perform private.connector_keys(p_payload,array['session_id','expected_revision','exercise_id','sets']);
  if jsonb_typeof(p_payload->'expected_revision') is distinct from 'number'
    or coalesce(p_payload->>'expected_revision','') !~ '^[1-9][0-9]*$'
    then raise exception 'invalid_revision'; end if;
  if jsonb_typeof(p_payload->'sets') is distinct from 'array' then raise exception 'invalid_sets'; end if;
  if jsonb_array_length(p_payload->'sets') not between 1 and 50 then raise exception 'invalid_sets'; end if;

  select * into session_row from public.workout_sessions
    where id=(p_payload->>'session_id')::uuid and user_id=p_user for update;
  if not found then raise exception 'session_not_found'; end if;
  if session_row.kind<>'strength' then raise exception 'swimming_write_not_supported'; end if;
  if session_row.status<>'completed' then raise exception 'workout_not_completed'; end if;
  if session_row.revision<>(p_payload->>'expected_revision')::numeric then raise exception 'session_conflict'; end if;

  select * into exercise from public.training_exercises
    where id=(p_payload->>'exercise_id')::uuid and user_id=p_user and archived_at is null for share;
  if not found then raise exception 'exercise_unavailable'; end if;
  if exists(select 1 from public.workout_session_exercises
    where session_id=session_row.id and user_id=p_user and exercise_id=exercise.id) then
    raise exception 'exercise_already_added' using hint='Read get_workout_session and edit the existing occurrence with update_workout_session.';
  end if;

  select coalesce(max(position)+1,0) into next_position from public.workout_session_exercises
    where session_id=session_row.id and user_id=p_user;
  insert into public.workout_session_exercises(user_id,session_id,exercise_id,position,exercise_name,
    muscle_group,equipment,load_mode,weight_basis,reps_basis,target_sets,rest_seconds,notes,status)
  values(p_user,session_row.id,exercise.id,next_position,exercise.name,exercise.muscle_group,
    exercise.equipment,exercise.load_mode,exercise.weight_basis,exercise.reps_basis,'[]',60,exercise.notes,'completed')
  returning id into occurrence_id;

  next_position:=0;
  for actual_set in select value from jsonb_array_elements(p_payload->'sets') loop
    perform private.connector_keys(actual_set,array['kind','reps','load_kg','note']);
    if actual_set ? 'note' and jsonb_typeof(actual_set->'note') not in ('string','null') then
      raise exception 'invalid_set';
    end if;
    perform private.connector_actual_set(actual_set,exercise.load_mode);
    saved_set:=public.save_workout_set(gen_random_uuid(),occurrence_id,next_position,
      actual_set->>'kind',(actual_set->>'load_kg')::numeric,(actual_set->>'reps')::numeric::integer,
      actual_set->>'note',0);
    set_ids:=set_ids||jsonb_build_array(saved_set.id);
    next_position:=next_position+1;
  end loop;

  update public.workout_sessions set revision=revision+1
    where id=session_row.id and user_id=p_user returning * into session_row;
  return jsonb_build_object('session_id',session_row.id,'session_revision',session_row.revision,
    'session_exercise_id',occurrence_id,'set_ids',set_ids);
end $$;
revoke all on function private.connector_add_completed_exercise(uuid,jsonb) from public,anon,authenticated;

-- PostgREST computed field. Hash exact stored values, independent of display rounding
-- and the database session's timezone. The row itself remains governed by entries RLS.
create function public.entry_version(p_entry public.entries) returns text
language sql stable strict security invoker set search_path='' as $$
  select encode(sha256(convert_to(
    (to_jsonb(p_entry)||jsonb_build_object('created_at',extract(epoch from p_entry.created_at)))::text,
    'UTF8')), 'hex');
$$;
revoke all on function public.entry_version(public.entries) from public,anon;
grant execute on function public.entry_version(public.entries) to authenticated;

create function private.connector_delete_food_entry(p_user uuid,p_payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  entry public.entries;
begin
  perform private.connector_keys(p_payload,array['entry_id','entry_version','confirmed']);
  if p_payload->'confirmed' is distinct from 'true'::jsonb then raise exception 'confirmation_required'; end if;
  if jsonb_typeof(p_payload->'entry_version') is distinct from 'string'
    or coalesce(p_payload->>'entry_version','') !~ '^[a-f0-9]{64}$' then raise exception 'invalid_entry_version'; end if;

  select * into entry from public.entries
    where id=(p_payload->>'entry_id')::uuid and user_id=p_user and entry_kind='food' for update;
  if not found then raise exception 'food_entry_not_found'; end if;
  if public.entry_version(entry)<>p_payload->>'entry_version' then
    raise exception 'entry_version_conflict' using hint='Read get_nutrition again and obtain renewed confirmation.';
  end if;
  delete from public.entries where id=entry.id and user_id=p_user returning * into entry;
  return jsonb_build_object('entry',to_jsonb(entry)-'user_id');
end $$;
revoke all on function private.connector_delete_food_entry(uuid,jsonb) from public,anon,authenticated;

create function private.connector_repair(p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  u uuid:=auth.uid();
  c uuid:=(auth.jwt()->>'client_id')::uuid;
  prior private.connector_requests;
  response jsonb;
begin
  if u is null or c is null or p_request_id is null or jsonb_typeof(p_payload) is distinct from 'object'
    or octet_length(p_payload::text)>65536 then raise exception 'invalid_request'; end if;
  if not private.connector_allowed(p_action) then raise exception 'connector_write_not_authorized'; end if;

  insert into private.connector_requests(user_id,client_id,request_id,action,payload)
    values(u,c,p_request_id,p_action,p_payload) on conflict do nothing;
  select * into prior from private.connector_requests
    where user_id=u and client_id=c and request_id=p_request_id for update;
  if prior.action<>p_action or prior.payload<>p_payload then raise exception 'request_id_conflict'; end if;
  if prior.result is not null then return prior.result; end if;

  case p_action
    when 'delete_food_entry' then response:=private.connector_delete_food_entry(u,p_payload);
    when 'add_completed_workout_exercise' then response:=private.connector_add_completed_exercise(u,p_payload);
    else raise exception 'invalid_action';
  end case;
  response:=response||jsonb_build_object('request_id',p_request_id);
  update private.connector_requests set result=response
    where user_id=u and client_id=c and request_id=p_request_id;
  return response;
end $$;
revoke all on function private.connector_repair(uuid,text,jsonb) from public,anon,authenticated;

create or replace function private.connector_write(p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 if p_action in ('add_completed_workout_exercise','delete_food_entry') then return private.connector_repair(p_request_id,p_action,p_payload); end if;
 if p_action='create_food' then return private.connector_create_food(p_request_id,p_payload); end if;
 if (p_action='workouts' and exists(select 1 from public.workout_templates where id=(p_payload->>'template_id')::uuid and user_id=auth.uid() and kind='swimming'))
  or (p_action='save_workout_template' and exists(select 1 from public.workout_templates where id=(p_payload->>'id')::uuid and user_id=auth.uid() and kind='swimming'))
  or (p_action in ('update_workout_session','set_workout_session_status') and exists(select 1 from public.workout_sessions where id=(p_payload->>'session_id')::uuid and user_id=auth.uid() and kind='swimming'))
  then raise exception 'swimming_write_not_supported'; end if;
 return private.connector_write_strength(p_request_id,p_action,p_payload);
end $$;

create or replace function private.connector_read(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c uuid:=(auth.jwt()->>'client_id')::uuid; r jsonb; req private.connector_requests;
begin
 if u is null or c is null or not exists(select 1 from auth.oauth_clients where id=c and deleted_at is null)
  or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>1024 then raise exception 'invalid_request'; end if;
 if p_action='capabilities' then
   perform private.connector_keys(p_payload,'{}');
   return jsonb_build_object('version','1.5.0','permissions',jsonb_build_object(
    'water',private.connector_allowed('water'),'meals',private.connector_allowed('meals'),'workouts',private.connector_allowed('workouts'),
    'food_catalog',private.connector_allowed('create_food'),
    'workout_catalog',private.connector_allowed('save_exercise'),'workout_edit',private.connector_allowed('update_workout_session')),
    'actions',jsonb_build_array('create_food','log_water','log_meal','log_workout','save_exercise','save_workout_template','update_workout_session','set_workout_session_status','add_completed_workout_exercise','delete_food_entry','get_workout_session','get_write_result','get_connector_capabilities'),
    'limits',jsonb_build_object('payload_bytes',65536,'exercises',50,'sets_per_exercise',50,'set_patches',250));
 elsif p_action='session' then
   perform private.connector_keys(p_payload,array['session_id']);
   r:=private.connector_session((p_payload->>'session_id')::uuid);
   if r is null then raise exception 'session_not_found'; end if;
   return r;
 elsif p_action='result' then
   perform private.connector_keys(p_payload,array['request_id']);
   select * into req from private.connector_requests where user_id=u and client_id=c and request_id=(p_payload->>'request_id')::uuid;
   if not found then return jsonb_build_object('found',false,'request_id',p_payload->>'request_id'); end if;
   if not private.connector_allowed(req.action) then raise exception 'connector_write_not_authorized'; end if;
   return jsonb_build_object('found',true,'result',req.result);
 else raise exception 'invalid_action'; end if;
end $$;
revoke all on function private.connector_read(text,jsonb) from public,anon;
grant execute on function private.connector_read(text,jsonb) to authenticated;
notify pgrst,'reload schema';
