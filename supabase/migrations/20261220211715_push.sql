-- Device registrations are private even to read-only OAuth clients.
create table public.push_preferences (
 user_id uuid primary key default auth.uid() references auth.users on delete cascade,
 settings jsonb not null check(jsonb_typeof(settings)='object' and octet_length(settings::text)<=16384),
 constraint schedule_objects check (jsonb_typeof(settings->'times') is not distinct from 'object'
   and jsonb_typeof(settings->'training') is not distinct from 'object')
);
create table public.push_devices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users on delete cascade,
 endpoint text not null unique check(endpoint like 'https://%' and length(endpoint)<=4096),
 keys jsonb not null check(jsonb_typeof(keys)='object' and keys ?& array['auth','p256dh'] and octet_length(keys::text)<=1024)
);
create index push_devices_user on public.push_devices(user_id);
alter table public.push_preferences enable row level security;
alter table public.push_devices enable row level security;
revoke all on public.push_preferences,public.push_devices from public,anon,authenticated;
grant select,insert,update,delete on public.push_preferences,public.push_devices to authenticated,service_role;
create policy account_preferences on public.push_preferences for all to authenticated
 using (user_id=(select auth.uid()) and (select auth.jwt()->>'client_id') is null)
 with check (user_id=(select auth.uid()) and (select auth.jwt()->>'client_id') is null);
create policy account_device on public.push_devices for all to authenticated
 using (user_id=(select auth.uid()) and (select auth.jwt()->>'client_id') is null)
 with check (user_id=(select auth.uid()) and (select auth.jwt()->>'client_id') is null);

create function private.check_push_templates() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select from jsonb_object_keys(new.settings->'training') as k(id)
    where not exists(select from public.workout_templates t where t.user_id=new.user_id and t.id::text=k.id and t.archived_at is null))
 then raise insufficient_privilege; end if;
 return new;
end $$;
create trigger validate_templates before insert or update on public.push_preferences
 for each row execute function private.check_push_templates();

-- No message bodies or device secrets in the audit log. A lost response leaves the
-- claim in place. Replaying it could send a second notification.
create table private.push_deliveries (
 id uuid primary key default gen_random_uuid(),
 device uuid not null references public.push_devices on delete cascade,
 rule text not null, local_day date not null, local_time time not null,
 outcome text not null default 'claimed' check(outcome in ('claimed','accepted','failed','unknown')),
 created_at timestamptz not null default now(),
 unique(device,rule,local_day,local_time)
);
revoke all on private.push_deliveries from public,anon,authenticated;
grant usage on schema private to service_role;
grant select,insert,update,delete on private.push_deliveries to service_role;
create function public.claim_push(p_device uuid,p_rule text,p_day date,p_time time)
returns uuid language sql security invoker set search_path='' as $$
 insert into private.push_deliveries(device,rule,local_day,local_time)
 values(p_device,p_rule,p_day,p_time) on conflict do nothing returning id
$$;
create function public.finish_push(p_id uuid,p_outcome text)
returns void language sql security invoker set search_path='' as $$
 update private.push_deliveries set outcome=p_outcome where id=p_id and outcome='claimed'
$$;
revoke all on function public.claim_push(uuid,text,date,time),public.finish_push(uuid,text) from public,anon,authenticated;
grant execute on function public.claim_push(uuid,text,date,time),public.finish_push(uuid,text) to service_role;
notify pgrst,'reload schema';
