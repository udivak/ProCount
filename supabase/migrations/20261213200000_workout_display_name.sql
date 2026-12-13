alter table public.workout_session_exercises add column display_name_override text
  check (char_length(display_name_override) between 1 and 120
    and display_name_override !~ E'[[:cntrl:]\u2028\u2029]' and display_name_override !~ '^[[:space:]]|[[:space:]]$');

create function public.rename_workout_exercise(
  p_session_id uuid, p_item_id uuid, p_session_revision integer, p_item_revision integer, p_name text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  parent public.workout_sessions;
  item public.workout_session_exercises;
  label text := btrim(p_name);
begin
  if auth.uid() is null or auth.jwt()->>'client_id' is not null then raise exception 'first_party_only'; end if;
  if char_length(label) not between 1 and 120 or label ~ E'[[:cntrl:]\u2028\u2029]' or label ~ '^[[:space:]]|[[:space:]]$'
    then raise exception 'invalid_name'; end if;

  select * into parent from public.workout_sessions
    where id=p_session_id and user_id=auth.uid() and kind='strength' and status='in_progress'
      and revision=p_session_revision for update;
  if not found then raise exception 'exercise_conflict'; end if;
  update public.workout_session_exercises set display_name_override=label, revision=revision+1
    where id=p_item_id and session_id=parent.id and user_id=auth.uid() and revision=p_item_revision
    returning * into item;
  if not found then raise exception 'exercise_conflict'; end if;
  update public.workout_sessions set revision=revision+1 where id=parent.id and user_id=auth.uid()
    returning * into strict parent;
  return jsonb_build_object('session',parent,'item',item);
end $$;
revoke all on function public.rename_workout_exercise(uuid,uuid,integer,integer,text) from public,anon;
grant execute on function public.rename_workout_exercise(uuid,uuid,integer,integer,text) to authenticated;

-- Preserve the connector's pre-migration payload, including historical snapshots.
create or replace function private.connector_strength_session(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select (to_jsonb(s)-'user_id') || jsonb_build_object('exercises',coalesce((
 select jsonb_agg((to_jsonb(e)-'user_id'-'display_name_override')||jsonb_build_object('sets',coalesce((
 select jsonb_agg(to_jsonb(st)-'user_id' order by st.position) from public.workout_sets st where st.session_exercise_id=e.id and st.user_id=auth.uid()),'[]'::jsonb)) order by e.position)
 from public.workout_session_exercises e where e.session_id=s.id and e.user_id=auth.uid()),'[]'::jsonb),
 'sources',coalesce((select jsonb_agg(jsonb_build_object('source_system',i.source_system,'source_workout_id',i.source_workout_id)) from private.connector_workout_imports i where i.session_id=s.id and i.user_id=auth.uid()),'[]'::jsonb))
 from public.workout_sessions s where s.id=p_id and s.user_id=auth.uid();
$$;
