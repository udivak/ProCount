-- Local fixture. All data rolls back.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);

do $$
declare
  walk_day date := (now() at time zone 'Asia/Jerusalem')::date - 2;
  outdoor_id uuid := gen_random_uuid();
  treadmill_id uuid := gen_random_uuid();
  outdoor jsonb;
  treadmill jsonb;
  summary jsonb;
begin
  outdoor := public.save_walk_workout(outdoor_id, walk_day, 'outdoor', 6000, 3000, 'Asia/Jerusalem');
  if outdoor is distinct from public.save_walk_workout(outdoor_id, walk_day, 'outdoor', 6000, 3000, 'Asia/Jerusalem') then
    raise exception 'retry returned different data';
  end if;
  begin
    perform public.save_walk_workout(treadmill_id, walk_day, 'treadmill', 3750, 2400.6, 'Asia/Jerusalem');
    raise exception 'same-day walk was accepted without confirmation';
  exception when raise_exception then
    if sqlerrm <> 'possible_duplicate_workout' then raise; end if;
  end;
  treadmill := public.save_walk_workout(treadmill_id, walk_day, 'treadmill', 3750, 2400.6, 'Asia/Jerusalem', true);
  if treadmill->'session'->>'template_id' is distinct from outdoor->'session'->>'template_id' then
    raise exception 'walking template was duplicated';
  end if;
  if not exists (
    select 1
    from public.workout_sessions s join public.workout_walk_details d on d.session_id = s.id
    where s.id = outdoor_id and s.kind = 'walking' and s.status = 'completed' and s.performed_on = walk_day
      and d.environment = 'outdoor' and d.distance_m = 6000 and d.duration_seconds = 3000
  ) then raise exception 'outdoor walk missing from history'; end if;
  if not exists (
    select 1
    from public.workout_sessions s join public.workout_walk_details d on d.session_id = s.id
    where s.id = treadmill_id and s.kind = 'walking' and s.status = 'completed' and s.performed_on = walk_day
      and d.environment = 'treadmill' and d.distance_m = 3750 and d.duration_seconds = 2400.6
  ) then raise exception 'treadmill walk missing from history'; end if;

  summary := public.analytics_workout_summary(walk_day, walk_day);
  if summary->'sessions' is distinct from '2'::jsonb or summary->'workout_days' is distinct from '1'::jsonb
    or summary->'walking' is distinct from '{"sessions":2,"workout_days":1,"distance_m":9750,"duration_seconds":5400.6}'::jsonb
    or summary->'strength'->'sessions' is distinct from '0'::jsonb or summary->'swimming'->'sessions' is distinct from '0'::jsonb then
    raise exception 'incorrect walking summary: %', summary;
  end if;

  begin
    perform public.save_walk_workout(outdoor_id, walk_day, 'treadmill', 6000, 3000, 'Asia/Jerusalem');
    raise exception 'changed retry was accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'walk_request_conflict' then raise; end if;
  end;
  begin
    perform public.save_walk_workout(gen_random_uuid(), walk_day + 3, 'outdoor', 6000, 3000, 'Asia/Jerusalem');
    raise exception 'future walk was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_walk_workout(gen_random_uuid(), walk_day, 'outdoor', 0, 3000, 'Asia/Jerusalem');
    raise exception 'zero distance was accepted';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.workout_sessions where kind = 'walking') <> 2 then
    raise exception 'invalid request partially persisted';
  end if;

  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","client_id":"33333333-3333-4333-8333-333333333333"}', true);
  begin
    perform public.save_walk_workout(gen_random_uuid(), walk_day, 'outdoor', 6000, 3000, 'Asia/Jerusalem');
    raise exception 'OAuth client used the first-party RPC';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
  if exists (select 1 from public.workout_walk_details where session_id = outdoor_id) then
    raise exception 'another user read walking details';
  end if;
  begin
    perform public.save_walk_workout(outdoor_id, walk_day, 'outdoor', 6000, 3000, 'Asia/Jerusalem');
    raise exception 'another user reused the walk identity';
  exception when unique_violation then null;
  end;
  if exists (select 1 from public.workout_templates where kind = 'walking') then
    raise exception 'failed cross-user save left a template';
  end if;
  raise notice 'PASS: retroactive walking, retry, same-day sessions, summary, validation, atomic rollback and ownership';
end $$;
rollback;
