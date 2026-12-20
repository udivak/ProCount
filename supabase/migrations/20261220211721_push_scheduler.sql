-- Install prerequisites, but leave all dispatch disabled until explicitly scheduled.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;
create function private.push_tick() returns bigint language plpgsql security invoker set search_path='' as $$
declare
  minute_key text:=to_char(now() at time zone 'Asia/Jerusalem','HH24:MI');
  token text;
  origin text;
begin
  if not exists(
    select from public.push_preferences p join public.push_devices d using(user_id)
    where exists(select from jsonb_each_text(p.settings->'times') v where v.value=minute_key)
       or exists(select from jsonb_each(p.settings->'training') v where v.value->>'time'=minute_key)
  ) then return null; end if;
  select decrypted_secret into strict token from vault.decrypted_secrets where name='procount_push_token';
  select decrypted_secret into strict origin from vault.decrypted_secrets where name='procount_push_origin';
  if origin !~ '^https://[a-z0-9]+[.]supabase[.]co$' or length(token)<32 then
    raise exception 'invalid notification configuration';
  end if;
  return net.http_post(url:=origin||'/functions/v1/notifications',
    headers:=jsonb_build_object('Content-Type','application/json','x-push-secret',token),
    body:='{"action":"cron"}'::jsonb,timeout_milliseconds:=25000);
end $$;
revoke all on function private.push_tick() from public,authenticated,anon,service_role;
