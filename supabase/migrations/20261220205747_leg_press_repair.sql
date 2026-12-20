-- Operator-only, opt-in repair. Applying the migration never changes workout data.
create table private.leg_repairs (
 item_id uuid not null, original jsonb not null, repaired jsonb not null,
 created_at timestamptz not null default clock_timestamp(), restored_at timestamptz
);
create unique index leg_active_repair on private.leg_repairs(item_id) where restored_at is null;
revoke all on private.leg_repairs from public,anon,authenticated,service_role;

create function private.leg_snapshot(p_item uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('item',e,'session',s,'template',t,'slot',a,'sets',
   (select jsonb_agg(w order by w.position) from public.workout_sets w where w.session_exercise_id=e.id))
 from public.workout_session_exercises e join public.workout_sessions s on s.id=e.session_id
 join public.workout_templates t on t.id=s.template_id
 join public.workout_template_exercises a on a.template_id=t.id and a.position=e.position
 where e.id=p_item;
$$;

create function private.repair_leg(p_item uuid,p_leg uuid,p_expected text) returns void
language plpgsql set search_path='' as $$
declare
 src jsonb; dst jsonb; saved private.leg_repairs; owner_id uuid;
 goal jsonb:='{"load_kg":125,"reps_min":15,"reps_max":15}';
 leg public.training_exercises;
begin
 lock table public.training_exercises,public.workout_templates,public.workout_template_exercises,
   public.workout_sessions,public.workout_session_exercises,public.workout_sets in share row exclusive mode;
 src:=private.leg_snapshot(p_item);
 select * into saved from private.leg_repairs where item_id=p_item and restored_at is null;
 if found then
   if saved.repaired=src and src#>>'{item,exercise_id}'=p_leg::text then return; end if;
   raise exception 'leg source changed';
 end if;
 if src is null or p_expected is null or md5(src::text)<>p_expected then raise exception 'leg source changed'; end if;
 owner_id:=(src#>>'{item,user_id}')::uuid;
 select * into leg from public.training_exercises where id=p_leg and user_id=owner_id and archived_at is null;
 if not found or leg.name<>'לחיצת רגליים (leg press)' or
   not exists(select from public.workout_template_exercises a join public.workout_templates t on a.template_id=t.id
     where a.exercise_id=p_leg and t.name='B — פלג גוף תחתון' and t.archived_at is null and t.user_id=owner_id)
   or src#>>'{template,name}'<>'C — פול באדי' or src#>>'{template,archived_at}' is not null
   or src#>>'{session,performed_on}'<>'2026-12-20' or src#>>'{session,status}' not in ('completed','in_progress')
   or src#>>'{item,exercise_name}'<>'האק סקוואט (hack squat)' or src#>>'{item,display_name_override}' is not null
   or src#>>'{item,position}'<>'0' or src#>>'{item,exercise_id}'<>src#>>'{slot,exercise_id}'
   or src#>>'{slot,rest_seconds}'<>'60'
   or (leg.load_mode,leg.weight_basis,leg.reps_basis) is distinct from
      (src#>>'{item,load_mode}',src#>>'{item,weight_basis}',src#>>'{item,reps_basis}')
   or jsonb_array_length(src->'sets') is distinct from 3
   or exists(select from jsonb_array_elements(src->'sets') with ordinality w(row_data,n)
     where not (row_data @> jsonb_build_object('position',n-1,'kind','work','load_kg',125,'reps',15)))
 then raise exception 'unexpected leg data'; end if;
 update public.workout_template_exercises set exercise_id=p_leg,target_sets=jsonb_build_array(goal,goal,goal)
   where id=(src#>>'{slot,id}')::uuid;
 update public.workout_templates set revision=revision+1 where id=(src#>>'{template,id}')::uuid;
 update public.workout_session_exercises set exercise_id=p_leg,exercise_name=leg.name,revision=revision+1 where id=p_item;
 update public.workout_sessions set revision=revision+1 where id=(src#>>'{session,id}')::uuid;
 dst:=private.leg_snapshot(p_item);
 if dst->'sets' is distinct from src->'sets' then raise exception 'sets changed'; end if;
 insert into private.leg_repairs(item_id,original,repaired) values(p_item,src,dst);
end $$;

create function private.restore_leg(p_item uuid) returns void
language plpgsql set search_path='' as $$
declare saved private.leg_repairs;
begin
 lock table public.workout_templates,public.workout_template_exercises,public.workout_sessions,
   public.workout_session_exercises,public.workout_sets in share row exclusive mode;
 select * into strict saved from private.leg_repairs where item_id=p_item and restored_at is null;
 if saved.repaired is distinct from private.leg_snapshot(p_item) then raise exception 'leg data changed'; end if;
 update public.workout_template_exercises set exercise_id=(saved.original#>>'{slot,exercise_id}')::uuid,
   target_sets=saved.original#>'{slot,target_sets}' where id=(saved.original#>>'{slot,id}')::uuid;
 update public.workout_templates set revision=revision+1 where id=(saved.original#>>'{template,id}')::uuid;
 update public.workout_session_exercises set exercise_id=(saved.original#>>'{item,exercise_id}')::uuid,
   exercise_name=saved.original#>>'{item,exercise_name}',revision=revision+1 where id=p_item;
 update public.workout_sessions set revision=revision+1 where id=(saved.original#>>'{session,id}')::uuid;
 update private.leg_repairs set restored_at=clock_timestamp() where item_id=p_item and restored_at is null;
end $$;
revoke all on function private.leg_snapshot(uuid),private.repair_leg(uuid,uuid,text),private.restore_leg(uuid)
 from public,anon,authenticated,service_role;
