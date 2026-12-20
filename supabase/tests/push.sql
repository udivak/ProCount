begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
set local role authenticated;
insert into public.push_preferences(settings) values ('{"times":{},"training":{}}');
insert into public.push_devices(id,endpoint,keys) values ('33333333-3333-4333-8333-333333333333','https://web.push.apple.com/example','{"auth":"x","p256dh":"y"}');
do $$
begin
 begin update public.push_preferences set settings='{"times":5,"training":{}}';
 raise exception 'invalid times'; exception when check_violation then null; end;
 begin update public.push_preferences set settings='{"training":{"22222222-2222-4222-8222-222222222222":{}}}';
 raise exception 'foreign template accepted'; exception when insufficient_privilege then null; end;
 begin perform public.claim_push('33333333-3333-4333-8333-333333333333','first',current_date,'12:00');
 raise exception 'client claimed'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","client_id":"oauth"}',true);
 if exists(select from public.push_devices) or exists(select from public.push_preferences) then raise exception 'oauth read'; end if;
 begin insert into public.push_devices(endpoint,keys) values('https://web.push.apple.com/other','{"auth":"x","p256dh":"y"}');
 raise exception 'oauth write'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
 if exists(select from public.push_devices) or exists(select from public.push_preferences) then raise exception 'foreign read'; end if;
end $$;
set local role service_role;
do $$
declare d uuid:='33333333-3333-4333-8333-333333333333'; k uuid;
begin
 k:=public.claim_push(d,'first',current_date,'12:00');
 if k is null or public.claim_push(d,'first',current_date,'12:00') is not null then raise exception 'duplicate delivery'; end if;
 perform public.finish_push(k,'accepted');
 if public.claim_push(d,'first',current_date,'12:00') is not null then raise exception 'accepted twice'; end if;
 if public.claim_push(d,'second',current_date,'17:00') is null then raise exception 'other slot blocked'; end if;
end $$;
rollback;
