alter table public.workout_session_exercises add column next_workout_action text
  check (next_workout_action in ('increase_weight','decrease_weight_more_reps'));

create function public.set_workout_action(
  p_session_id uuid, p_item_id uuid, p_session_revision integer, p_item_revision integer, p_action text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  parent public.workout_sessions;
  item public.workout_session_exercises;

begin
  if auth.uid() is null or auth.jwt()->>'client_id' is not null then raise exception 'first_party_only'; end if;
  select * into parent from public.workout_sessions
    where id=p_session_id and user_id=auth.uid() and kind='strength' and status='in_progress'
      and revision=p_session_revision for update;
  if not found then raise exception 'exercise_conflict'; end if;
  update public.workout_session_exercises set next_workout_action=p_action, revision=revision+1
    where id=p_item_id and session_id=parent.id and user_id=auth.uid() and revision=p_item_revision
    returning * into item;
  if not found then raise exception 'exercise_conflict'; end if;
  update public.workout_sessions set revision=revision+1 where id=parent.id and user_id=auth.uid()
    returning * into strict parent;
  return jsonb_build_object('session',parent,'item',item);
end $$;
revoke all on function public.set_workout_action(uuid,uuid,integer,integer,text) from public,anon;
grant execute on function public.set_workout_action(uuid,uuid,integer,integer,text) to authenticated;

-- Preserve the connector's pre-migration payload, including historical snapshots.
create or replace function private.connector_strength_session(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select (to_jsonb(s)-'user_id') || jsonb_build_object('exercises',coalesce((
 select jsonb_agg((to_jsonb(e)-'user_id'-'display_name_override'-'next_workout_action')||jsonb_build_object('sets',coalesce((
 select jsonb_agg(to_jsonb(st)-'user_id' order by st.position) from public.workout_sets st where st.session_exercise_id=e.id and st.user_id=auth.uid()),'[]'::jsonb)) order by e.position)
 from public.workout_session_exercises e where e.session_id=s.id and e.user_id=auth.uid()),'[]'::jsonb),
 'sources',coalesce((select jsonb_agg(jsonb_build_object('source_system',i.source_system,'source_workout_id',i.source_workout_id)) from private.connector_workout_imports i where i.session_id=s.id and i.user_id=auth.uid()),'[]'::jsonb))
 from public.workout_sessions s where s.id=p_id and s.user_id=auth.uid();
$$;

-- Rank eligible performances before reading the action. A null action consumes older reminders.
create function public.workout_previous_action(p_exercise_id uuid, p_before date, p_exclude_session_id uuid default null)
returns table (session_id uuid, performed_on date, set_id uuid, set_position integer,
  kind text, load_kg numeric, reps integer, next_workout_action text)
language sql security invoker set search_path = ''
as $$
  with latest as (
    select se.id, se.next_workout_action, s.id as session_id, s.performed_on from public.workout_session_exercises se
    join public.workout_sessions s on s.id = se.session_id and s.user_id = se.user_id
    where se.user_id = (select auth.uid()) and se.exercise_id = p_exercise_id
      and s.status = 'completed' and s.performed_on <= p_before
      and (p_exclude_session_id is null or s.id <> p_exclude_session_id)
      and se.status <> 'skipped'
      and exists (select from public.workout_sets w where w.session_exercise_id=se.id and w.kind='work')
    order by s.performed_on desc, s.created_at desc, s.id desc, se.position desc limit 1
  )
  select latest.session_id, latest.performed_on, ws.id, ws.position, ws.kind, ws.load_kg, ws.reps, latest.next_workout_action
    from latest join public.workout_sets ws on ws.session_exercise_id = latest.id
    order by ws.position;
$$;
revoke all on function public.workout_previous_action(uuid, date, uuid) from public,anon;
grant execute on function public.workout_previous_action(uuid, date, uuid) to authenticated;
