alter table public.workout_templates drop constraint workout_templates_kind_check,
  add constraint workout_templates_kind_check check (kind in ('strength', 'swimming', 'walking'));
alter table public.workout_sessions drop constraint workout_sessions_kind_check,
  add constraint workout_sessions_kind_check check (kind in ('strength', 'swimming', 'walking'));

create unique index workout_one_walk_template on public.workout_templates(user_id) where kind = 'walking';

create table public.workout_walk_details (
  session_id uuid primary key,
  user_id uuid not null,
  environment text not null check (environment in ('outdoor', 'treadmill')),
  distance_m integer not null check (distance_m between 1 and 100000),
  duration_seconds numeric not null check (duration_seconds between 0.6 and 86400 and mod(duration_seconds, 0.6) = 0),
  unique (session_id, user_id),
  foreign key (session_id, user_id) references public.workout_sessions(id, user_id) on delete cascade
);

alter table public.workout_walk_details enable row level security;
create policy "own walking reads" on public.workout_walk_details for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.workout_walk_details from public, anon, authenticated;
grant select on public.workout_walk_details to authenticated;

-- A walk is immutable through this create-only RPC. Its session UUID is also
-- the retry key. The parent and details are inserted in the same transaction.
create function private.save_walk_workout(p_session_id uuid, p_date date, p_environment text,
  p_distance_m integer, p_duration_seconds numeric, p_timezone text, p_allow_same_day boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  walk_template public.workout_templates;
  walk_session public.workout_sessions;
  walk_details public.workout_walk_details;
  previous_allow text := current_setting('procount.allow_same_day', true);
begin
  if owner_id is null or auth.jwt()->>'client_id' is not null then
    raise exception using errcode = '42501', message = 'first_party_only';
  end if;
  if p_session_id is null or p_timezone is null or length(p_timezone) > 100
    or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception using errcode = '22023', message = 'invalid_walk';
  end if;
  if p_date is null or not isfinite(p_date) or p_date > (now() at time zone p_timezone)::date
    or p_environment is null or p_environment not in ('outdoor', 'treadmill')
    or p_distance_m is null or p_distance_m not between 1 and 100000
    or p_duration_seconds is null or p_duration_seconds not between 0.6 and 86400
    or mod(p_duration_seconds, 0.6) <> 0 then
    raise exception using errcode = '22023', message = 'invalid_walk';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('walk:' || p_session_id::text, 0));
  select * into walk_session from public.workout_sessions
    where id = p_session_id and user_id = owner_id;
  if found then
    select * into walk_details from public.workout_walk_details
      where session_id = p_session_id and user_id = owner_id;
    if not found or walk_session.kind <> 'walking' or walk_session.performed_on <> p_date
      or walk_details.environment <> p_environment or walk_details.distance_m <> p_distance_m
      or walk_details.duration_seconds <> p_duration_seconds then
      raise exception using errcode = '22023', message = 'walk_request_conflict';
    end if;
  else
    insert into public.workout_templates(user_id, name, position, kind)
      values (owner_id, 'הליכה', 0, 'walking')
      on conflict (user_id) where kind = 'walking' do update set name = workout_templates.name
      returning * into walk_template;
    perform set_config('procount.allow_same_day', coalesce(p_allow_same_day, false)::text, true);
    insert into public.workout_sessions(id, user_id, template_id, template_name, performed_on, status, kind)
      values (p_session_id, owner_id, walk_template.id, walk_template.name, p_date, 'completed', 'walking')
      returning * into walk_session;
    perform set_config('procount.allow_same_day', coalesce(previous_allow, 'false'), true);
    insert into public.workout_walk_details(session_id, user_id, environment, distance_m, duration_seconds)
      values (p_session_id, owner_id, p_environment, p_distance_m, p_duration_seconds)
      returning * into walk_details;
  end if;

  return jsonb_build_object('session', to_jsonb(walk_session),
    'walk', to_jsonb(walk_details) - 'user_id');
end;
$$;
revoke all on function private.save_walk_workout(uuid, date, text, integer, numeric, text, boolean) from public, anon;
grant execute on function private.save_walk_workout(uuid, date, text, integer, numeric, text, boolean) to authenticated;

create function public.save_walk_workout(p_session_id uuid, p_date date, p_environment text,
  p_distance_m integer, p_duration_seconds numeric, p_timezone text, p_allow_same_day boolean default false)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.save_walk_workout(p_session_id, p_date, p_environment, p_distance_m, p_duration_seconds, p_timezone, p_allow_same_day);
$$;
revoke all on function public.save_walk_workout(uuid, date, text, integer, numeric, text, boolean) from public, anon;
grant execute on function public.save_walk_workout(uuid, date, text, integer, numeric, text, boolean) to authenticated;

-- Preserve the existing strength-only entry points for cardio sessions.
create or replace function public.start_workout(p_template_id uuid,p_session_id uuid,p_performed_on date,p_retroactive boolean default false)
returns public.workout_sessions language plpgsql security invoker set search_path='' as $$ begin
 if exists(select 1 from public.workout_templates where id=p_template_id and kind <> 'strength') then raise exception 'swimming_requires_dedicated_form'; end if;
 return public.start_strength_workout(p_template_id,p_session_id,p_performed_on,p_retroactive);
end $$;

create or replace function public.save_workout_template(p_id uuid,p_name text,p_position integer,p_preferred_day integer,p_items jsonb,p_expected_revision integer default 0)
returns public.workout_templates language plpgsql security invoker set search_path='' as $$ begin
 if exists(select 1 from public.workout_templates where id=p_id and kind <> 'strength') then raise exception 'swimming_requires_dedicated_form'; end if;
 return public.save_strength_workout_template(p_id,p_name,p_position,p_preferred_day,p_items,p_expected_revision);
end $$;

create or replace function private.connector_write(p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$ begin
 if p_action in ('add_completed_workout_exercise','delete_food_entry') then return private.connector_repair(p_request_id,p_action,p_payload); end if;
 if p_action='create_food' then return private.connector_create_food(p_request_id,p_payload); end if;
 if (p_action='workouts' and exists(select 1 from public.workout_templates where id=(p_payload->>'template_id')::uuid and user_id=auth.uid() and kind <> 'strength'))
  or (p_action='save_workout_template' and exists(select 1 from public.workout_templates where id=(p_payload->>'id')::uuid and user_id=auth.uid() and kind <> 'strength'))
  or (p_action in ('update_workout_session','set_workout_session_status') and exists(select 1 from public.workout_sessions where id=(p_payload->>'session_id')::uuid and user_id=auth.uid() and kind <> 'strength'))
  then raise exception 'swimming_write_not_supported'; end if;
 return private.connector_write_strength(p_request_id,p_action,p_payload);
end $$;

create or replace function private.connector_session(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select private.connector_strength_session(p_id) || jsonb_build_object('swim',(
  select to_jsonb(d)-'user_id'-'session_id' from public.workout_swim_details d where d.session_id=p_id and d.user_id=auth.uid())) || coalesce((
  select jsonb_build_object('walk', to_jsonb(d) - 'user_id' - 'session_id') from public.workout_walk_details d
    where d.session_id = p_id and d.user_id = auth.uid()), '{}'::jsonb);
$$;

create or replace function public.analytics_workout_summary(p_from date, p_to date, p_status text default 'completed')
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from > p_to or p_to - p_from >= 366 then
    raise exception using errcode = '22023', message = 'invalid_workout_range';
  end if;
  if p_status is null or p_status not in ('completed', 'in_progress', 'cancelled', 'all') then
    raise exception using errcode = '22023', message = 'invalid_workout_status';
  end if;

  with sessions as materialized (
    select id, user_id, performed_on, kind, partial
    from public.workout_sessions
    where user_id = (select auth.uid()) and performed_on between p_from and p_to
      and (p_status = 'all' or status = p_status)
  ), sets as (
    select c.* from private.analytics_workout_set_counts(
      array(select id from sessions where kind = 'strength')
    ) c
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'range_days', p_to - p_from + 1, 'status', p_status,
    'sessions', count(*), 'workout_days', count(distinct w.performed_on),
    'partial_sessions', count(*) filter (where w.partial),
    'strength', jsonb_build_object(
      'sessions', count(*) filter (where w.kind = 'strength'),
      'workout_days', count(distinct w.performed_on) filter (where w.kind = 'strength'),
      'partial_sessions', count(*) filter (where w.kind = 'strength' and w.partial),
      'recorded_sets', coalesce(sum(c.recorded), 0), 'target_sets', coalesce(sum(c.targets), 0),
      'target_positions_recorded', coalesce(sum(c.target_positions_recorded), 0),
      'additional_sets', coalesce(sum(c.additional_sets), 0), 'work_sets', coalesce(sum(c.work_sets), 0),
      'warmup_sets', coalesce(sum(c.warmup_sets), 0)
    ),
    'swimming', jsonb_build_object(
      'sessions', count(*) filter (where w.kind = 'swimming'),
      'workout_days', count(distinct w.performed_on) filter (where w.kind = 'swimming'),
      'duration_seconds', coalesce(sum(s.duration_seconds), 0),
      'distance_m', coalesce(sum(s.distance_m), 0), 'sessions_with_distance', count(s.distance_m),
      'pace_seconds_per_100m', round(
        100.0 * sum(s.duration_seconds) filter (where s.distance_m is not null) / nullif(sum(s.distance_m), 0), 2
      )
    ),
    'walking', jsonb_build_object(
      'sessions', count(*) filter (where w.kind = 'walking'),
      'workout_days', count(distinct w.performed_on) filter (where w.kind = 'walking'),
      'duration_seconds', coalesce(sum(d.duration_seconds), 0),
      'distance_m', coalesce(sum(d.distance_m), 0)
    )
  ) into v_result
  from sessions w
  left join sets c on c.session_id = w.id
  left join public.workout_swim_details s on w.kind = 'swimming' and s.session_id = w.id and s.user_id = w.user_id
  left join public.workout_walk_details d on w.kind = 'walking' and d.session_id = w.id and d.user_id = w.user_id;
  return v_result;
end;
$$;

notify pgrst, 'reload schema';
