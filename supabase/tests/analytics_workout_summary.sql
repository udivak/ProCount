-- Local fixture. Position and kind are independent cuts of recorded strength sets.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
insert into public.workout_templates(id, user_id, name, position, kind) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111','Strength',0,'strength'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','11111111-1111-4111-8111-111111111111','Swim',1,'swimming');
insert into public.training_exercises(id, user_id, name, muscle_group, load_mode, weight_basis, reps_basis)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','11111111-1111-4111-8111-111111111111','Press','chest','external','per_hand','per_side');
insert into public.workout_sessions(id, user_id, template_id, template_name, performed_on, status, partial, kind)
select v.session_id::uuid, '11111111-1111-4111-8111-111111111111', t.id, t.name, v.day::date, v.status, v.partial, t.kind
from (values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1','strength','2026-10-21','completed',true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','swimming','2026-10-21','completed',false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3','swimming','2026-10-22','completed',false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4','swimming','2026-10-23','completed',false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5','strength','2026-10-24','in_progress',false)
) v(session_id, kind, day, status, partial)
join public.workout_templates t on t.kind = v.kind and t.user_id = '11111111-1111-4111-8111-111111111111';
insert into public.workout_session_exercises(id, user_id, session_id, exercise_id, position, exercise_name, muscle_group, load_mode, weight_basis, reps_basis, target_sets, rest_seconds)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2','11111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',0,'Press','chest','external','per_hand','per_side',
  '[{"reps_min":8},{"reps_min":8},{"reps_min":8}]',60);
insert into public.workout_sets(id, user_id, session_exercise_id, position, kind, load_kg, reps)
select gen_random_uuid(), '11111111-1111-4111-8111-111111111111','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2', pos, kind, 20, 8
from (values (0,'work'), (1,'work'), (3,'warmup')) v(pos,kind);
insert into public.workout_swim_details(session_id,user_id,duration_seconds,distance_m) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','11111111-1111-4111-8111-111111111111',120,100),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3','11111111-1111-4111-8111-111111111111',300,300),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4','11111111-1111-4111-8111-111111111111',200,null);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
do $$
declare j jsonb; h record;
begin
  j := public.analytics_workout_summary('2026-10-21','2026-10-21');
  if not j @> '{"sessions":2,"workout_days":1,"partial_sessions":1}' then raise exception 'two workouts on one date: %',j; end if;
  select * into h from public.analytics_workout_history(array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid]);
  if (h.targets,h.target_positions_recorded,h.additional_sets,h.work_sets,h.warmup_sets,h.recorded)
    is distinct from (3::bigint,2::bigint,1::bigint,2::bigint,1::bigint,3::bigint) then
    raise exception 'history targets and actual sets: %',h;
  end if;
  j := public.analytics_workout_summary('2026-10-21','2026-10-22');
  if not j->'swimming' @> '{"sessions":2,"duration_seconds":420,"distance_m":400,"sessions_with_distance":2,"pace_seconds_per_100m":105}' then
    raise exception 'weighted swimming pace: %',j;
  end if;
  j := public.analytics_workout_summary('2026-10-21','2026-10-24');
  if not j @> '{"sessions":4,"workout_days":3,"strength":{"sessions":1,"target_sets":3,"target_positions_recorded":2,"additional_sets":1,"work_sets":2,"warmup_sets":1},"swimming":{"sessions":3,"duration_seconds":620,"distance_m":400,"sessions_with_distance":2,"pace_seconds_per_100m":105}}' then
    raise exception 'third swim with no distance and default status: %',j;
  end if;
  j := public.analytics_workout_summary('2026-10-23','2026-10-23');
  if not j->'swimming' @> '{"sessions":1,"distance_m":0,"sessions_with_distance":0,"pace_seconds_per_100m":null}' then
    raise exception 'swim with unknown distance: %',j;
  end if;
  update public.workout_session_exercises set target_sets = '[]';
  select * into h from public.analytics_workout_history(array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid]);
  if (h.targets,h.target_positions_recorded,h.additional_sets) is distinct from (1::bigint,1::bigint,2::bigint) then
    raise exception 'the first set of an added exercise uses its default target slot: %', h;
  end if;
  perform public.set_swim_workout_status(gen_random_uuid(),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',1,'cancelled');
  j := public.analytics_workout_summary('2026-10-21','2026-10-24');
  if not j @> '{"sessions":3,"workout_days":2,"swimming":{"duration_seconds":320,"distance_m":100,"pace_seconds_per_100m":120}}' then
    raise exception 'cancelled swim counted: %',j;
  end if;
  perform public.set_swim_workout_status(gen_random_uuid(),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',2,'completed');
  perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","client_id":"33333333-3333-4333-8333-333333333333"}',true);
  if not public.analytics_workout_summary('2026-10-21','2026-10-24') @> '{"sessions":4,"swimming":{"pace_seconds_per_100m":105}}' then
    raise exception 'restored swim not seen by OAuth read';
  end if;
  perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
  if not public.analytics_workout_summary('2026-10-21','2026-10-24') @> '{"sessions":0,"workout_days":0}' then
    raise exception 'other user can read summary';
  end if;
  if exists(select from public.analytics_workout_history(array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid])) then
    raise exception 'other user can read history';
  end if;
end;
$$;
rollback;
